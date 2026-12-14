/**
 * Native S3 sync engine.
 *
 * Deltas only: raw JSONL + manifest files are mirrored to
 * `s3://<bucket>/<prefix>/<namespace>/<relPath>` — .git, DuckDB index files
 * (*.db, *.parquet) and local caches are NEVER synced (they are rebuildable
 * or versioned separately). The engine never opens the namespace DuckDB file,
 * so it cannot fight the MCP/HTTP servers over the single-writer lock.
 *
 * Push  = upload local files that are new/changed since the last sync.
 * Pull  = download remote files missing or different locally (no deletions —
 *         S3 is treated as a backup accumulation mirror, mirroring the
 *         no-`--delete` policy of the shell scripts).
 */

import fs from "fs";
import os from "os";
import path from "path";
import { execFile as execFileCb } from "child_process";
import { promisify } from "util";
import type { RemoteObject } from "./client.js";
import type { S3Client } from "@aws-sdk/client-s3";
// PERF-004 — lazy ./client: it pulls in @aws-sdk/client-s3. This module is
// loaded statically by lifecycle (which the CLI + MCP namespace tools load),
// so the client (SDK) is deferred to the sync functions that need it.
async function loadClient(): Promise<typeof import("./client.js")> {
  return (await import("./client.js")) as typeof import("./client.js");
}
import {
  loadManifest,
  saveManifest,
  makeManifest,
  manifestFilePath,
  readManifestState,
  type S3SyncManifest,
  type FileMeta,
} from "./manifest";
import type { S3Config } from "./config";
// S3-SYNC-STOPPED-001: the syncable-file population and the freshness records.
// walk.ts carries no SDK dependency, so importing it here adds nothing to the
// CLI/MCP load path that PERF-004 deferred.
import { walkLocal, type LocalFile } from "./walk.js";
import {
  loadPushState,
  savePushRun,
  savePushState,
  type PushRunRecord,
} from "./freshness.js";
import { isPidAlive } from "../utils/pidfile";
import { createHash, randomUUID } from "crypto";
import type { PushOutcome } from "./freshness.js";
import { acquirePushRunLock } from "./run-lock.js";

/**
 * S3-GIT-008 — content identity.
 *
 * Chosen approach (why this shape):
 *  - LOCAL identity is always sha256 of the file bytes. Weak hashes were the
 *    root cause of S3-GIT-008 (size+mtimeMs alone silently equated two
 *    different payloads), so identity is cryptographic, not heuristic.
 *  - The sha256 is PERSISTED per file in the sync manifest at upload time and
 *    compared on later passes — this is the primary remote comparison and
 *    needs no network round-trips.
 *  - Remote objects are NOT fetched+hashed speculatively. The ETag serves at
 *    two strengths: (a) a single-part ETag IS the object's md5, so the md5
 *    comparison is authoritative in BOTH directions — a match against the
 *    local md5 proves byte equality, a mismatch proves divergence; (b) a
 *    multipart ETag (`<hex>-<parts>` — the dash means the hex prefix is a
 *    per-part md5 composite, NOT the object checksum) carries no comparable
 *    checksum, so it is only matched against the ETag our own manifest
 *    recorded at the last successful transfer (a version token): unchanged
 *    listed ETag + intact local identity ⇒ remote untouched; changed ETag ⇒
 *    the object was rewritten server-side and must be repaired even though
 *    we can never compare its checksum. A dash-containing ETag is therefore
 *    NEVER treated as a content checksum — equality is only ever judged
 *    against a value we recorded ourselves from the same server.
 *  - When no evidence tier can decide (no identity record, no usable ETag),
 *    the caller downloads (pull) or re-uploads (push) — a redundant transfer
 *    is the accepted cost of never equating different payloads.
 */

/** sha256 (hex) of a buffer — the local content-identity function. */
export function sha256Hex(buf: Buffer): string {
  return createHash("sha256").update(buf).digest("hex");
}

/** ETag is a usable md5 checksum only when single-part (no '-') and hex. */
function etagChecksum(etag: string | undefined): string | null {
  if (!etag) return null;
  const hex = etag.replace(/"/g, "").trim();
  if (hex.length !== 32) return null;
  if (hex.includes("-")) return null; // multipart ETag — NOT a checksum
  return /^[0-9a-fA-F]{32}$/.test(hex) ? hex.toLowerCase() : null;
}

/** md5 (hex, lowercase) of a buffer — matches a single-part S3 ETag. */
function md5Hex(buf: Buffer): string {
  return createHash("md5").update(buf).digest("hex");
}

/**
 * S3-PULL-INTEGRITY-001 — verify the bytes we just DOWNLOADED.
 *
 * The delta layer decides what to transfer from content identity; nothing
 * verified what arrived. A remote object overwritten with same-length garbage
 * was written to disk, the pull reported success, and a restore into an empty
 * root served the corrupt bytes. Every downloaded body is now checked before
 * it is allowed on disk, strongest evidence first:
 *
 *  1. LISTING SIZE — a body whose length differs from the object's listed size
 *     was truncated/extended in transit. Always available, always decisive.
 *  2. LEDGER sha256 — the hash our own push published for this path. Content
 *     authority: it is the ONLY tier that catches an object rewritten
 *     server-side, because such an object carries a self-consistent ETag
 *     (the bucket derives it from whatever bytes it now holds) and passes any
 *     md5 check. Checked FIRST, so a matching ETag can never short-circuit it.
 *  3. SINGLE-PART ETag — an ETag without a '-' is the object's md5, so the
 *     downloaded bytes' md5 must equal it. Transport/at-rest integrity for
 *     objects we have no ledger entry for.
 *  4. MANIFEST sha256 — our own local record of the bytes last synced for this
 *     path, usable only while the listing's ETag still EQUALS the ETag
 *     recorded with it: that version token is what proves the hash describes
 *     the object we just fetched. A changed token means the remote was
 *     rewritten since, so the recorded hash describes DIFFERENT bytes.
 *  5. Nothing — no ledger entry, no usable ETag and no still-valid manifest
 *     hash (fresh machine with pre-ledger data, multipart ETag, legacy
 *     record). The bytes are accepted but REPORTED as unverified: a restore
 *     that silently trusts them is how corruption becomes live memory, and a
 *     restore that refuses them cannot run on a fresh machine at all.
 */
export interface DownloadEvidence {
  /** ETag from the remote listing of the object being downloaded. */
  etag?: string;
  /** Size from the remote listing (the remote object's authoritative length). */
  size?: number;
  /**
   * sha256 published in the namespace's checksum LEDGER (`<prefix>/<ns>/
   * .s3state/checksums.json`, written by the push that uploaded the objects).
   * This is the only evidence that survives a fresh machine: the listing ETag
   * is recomputed from whatever bytes are stored now, so an object overwritten
   * server-side carries a self-consistent ETag and passes the md5 tier.
   */
  ledgerSha256?: string;
  /** sha256 recorded in our manifest at the last successful sync of this path. */
  manifestSha256?: string;
  /** ETag recorded in our manifest at that same sync (a version token). */
  manifestEtag?: string;
}

export type DownloadVerdict =
  | {
      kind: "verified";
      evidence: "etag-md5" | "ledger-sha256" | "manifest-sha256";
    }
  | { kind: "unverified"; reason: string }
  | {
      kind: "mismatch";
      evidence: "listing-size" | "etag-md5" | "ledger-sha256" | "manifest-sha256";
      expected: string;
      actual: string;
      detail: string;
    };

/** Verify one downloaded object body against the evidence we hold for it. */
export function verifyDownloadedObject(
  body: Buffer,
  evidence: DownloadEvidence,
): DownloadVerdict {
  // Tier 0 — the listing's size is free and always comparable.
  if (evidence.size !== undefined && body.length !== evidence.size) {
    return {
      kind: "mismatch",
      evidence: "listing-size",
      expected: String(evidence.size),
      actual: String(body.length),
      detail: `downloaded ${body.length} bytes but the listing says ${evidence.size}`,
    };
  }

  // Tier 1 — the published checksum ledger: our own record of what these
  // bytes were when they were uploaded. It is the only tier that survives a
  // restore onto a machine with no local state, and the only one that can
  // catch an object rewritten server-side (whose ETag is self-consistent).
  if (evidence.ledgerSha256 !== undefined) {
    const actual = sha256Hex(body);
    if (actual === evidence.ledgerSha256) {
      return { kind: "verified", evidence: "ledger-sha256" };
    }
    return {
      kind: "mismatch",
      evidence: "ledger-sha256",
      expected: evidence.ledgerSha256,
      actual,
      detail: `sha256 ${actual} != ledger ${evidence.ledgerSha256}`,
    };
  }

  // Tier 2 — a single-part ETag IS the md5 of the object.
  const checksum = etagChecksum(evidence.etag);
  if (checksum) {
    const actual = md5Hex(body);
    if (actual === checksum) return { kind: "verified", evidence: "etag-md5" };
    return {
      kind: "mismatch",
      evidence: "etag-md5",
      expected: checksum,
      actual,
      detail: `md5 ${actual} != listing ETag ${checksum}`,
    };
  }

  // Tier 3 — our own manifest hash, valid only while the version token holds.
  if (evidence.manifestSha256 !== undefined) {
    const listed = (evidence.etag ?? "").replace(/"/g, "").trim();
    const tokenHolds =
      evidence.manifestEtag !== undefined &&
      listed !== "" &&
      listed === evidence.manifestEtag.replace(/"/g, "").trim();
    if (tokenHolds) {
      const actual = sha256Hex(body);
      if (actual === evidence.manifestSha256) {
        return { kind: "verified", evidence: "manifest-sha256" };
      }
      return {
        kind: "mismatch",
        evidence: "manifest-sha256",
        expected: evidence.manifestSha256,
        actual,
        detail: `sha256 ${actual} != manifest ${evidence.manifestSha256} (remote version token unchanged)`,
      };
    }
    return {
      kind: "unverified",
      reason: `manifest hash recorded but the remote version token changed (listing=${listed || "none"} recorded=${evidence.manifestEtag ?? "none"})`,
    };
  }

  return {
    kind: "unverified",
    reason:
      listedReason(evidence) ??
      "no single-part ETag and no manifest identity for this object",
  };
}

/** Why an object carries no checksum evidence (for the loud unverified report). */
function listedReason(evidence: DownloadEvidence): string | null {
  if (evidence.etag === undefined) return "listing carries no ETag";
  const hex = evidence.etag.replace(/"/g, "").trim();
  if (hex.includes("-")) {
    return `multipart ETag (${hex.split("-")[1]} parts) is not a content checksum`;
  }
  return null;
}

/**
 * Remote identity verdict for `localBytes` vs the listed remote object.
 * Two outcomes — "same" is only ever returned when sameness is PROVEN;
 * every unproven case ("transfer") makes the caller act conservatively:
 * re-upload on push, download (repair) on pull.
 *
 * Evidence tiers, strongest first:
 *  1. USABLE md5 ETag (single-part, 32-hex, no '-'): authoritative — a match
 *     against the local md5 pins the remote bytes byte-for-byte → "same";
 *     a mismatch proves divergence → "transfer". (A dash-containing ETag is
 *     NEVER compared as a checksum: the hex prefix of `<hex>-<parts>` is a
 *     per-part md5 composite, not the object checksum.)
 *  2. Recorded ETag from our own manifest (written at the last successful
 *     transfer): a VERSION TOKEN, not a checksum. Listed ETag EQUALS it while
 *     the recorded sha256 still matches the local bytes ⇒ the object is
 *     untouched since we transferred those exact bytes → "same". Any other
 *     combination (rewritten ETag — including a multipart one we could never
 *     checksum-compare — or locally diverged bytes) → "transfer".
 *  3. Manifest sha256 identity alone (legacy pre-008 records): "same" only
 *     when the wire shows NO ETag at all; an unverifiable ETag on the wire
 *     means the object MIGHT have been rewritten since our last sync, and we
 *     have no recorded ETag to compare → repair conservatively. (One-time
 *     migration cost: the first pass after the upgrade re-transfers affected
 *     files and records their ETags, after which tier 1/2 decide.)
 */
function remoteIdentity(
  localBytes: Buffer,
  manifestMeta: FileMeta | undefined,
  remoteObj: RemoteObject,
): "same" | "transfer" {
  // Tier 1: usable (single-part) ETag as a real checksum.
  const checksum = etagChecksum(remoteObj.etag);
  if (checksum) return checksum === md5Hex(localBytes) ? "same" : "transfer";

  // Tier 2: our own recorded ETag as a version token.
  if (manifestMeta?.etag !== undefined) {
    const listed = (remoteObj.etag ?? "").replace(/"/g, "").trim();
    const identityStillHolds =
      manifestMeta.sha256 === undefined ||
      manifestMeta.sha256 === sha256Hex(localBytes);
    return listed === manifestMeta.etag && identityStillHolds
      ? "same"
      : "transfer";
  }

  // Tier 3: legacy manifest sha256 identity, only with no ETag on the wire.
  if (
    remoteObj.etag === undefined &&
    manifestMeta?.sha256 !== undefined &&
    manifestMeta.sha256 === sha256Hex(localBytes)
  ) {
    return "same";
  }
  return "transfer";
}

/**
 * S3-PULL-INTEGRITY-001 — the published checksum ledger.
 *
 * The pull verifies what it downloads, but the strongest evidence we have —
 * our own sha256 per path — lived only in `<namespacesPath>/.s3state/<ns>.json`
 * on the machine that PUSHED. A restore onto an empty root therefore had no
 * authority at all: the listing's ETag is recomputed from whatever bytes the
 * bucket holds NOW, so a same-length overwrite produces a perfectly
 * self-consistent ETag and passes any md5 tier. That is exactly the fault the
 * negative control injects.
 *
 * So the push publishes its identity record next to the data, at
 * `<prefix>/<ns>/.s3state/checksums.json` (a path walkLocal() never syncs as
 * data and computeDeltas() never downloads as a file), and every pull fetches
 * it before deciding what the download should contain. The ledger is metadata:
 * it does not change file counts, and its own upload failure is a loud push
 * failure rather than a silent gap.
 */
export const LEDGER_REL_PATH = ".s3state/checksums.json";

export interface LedgerEntry {
  sha256: string;
  size: number;
  etag?: string;
}

export interface ChecksumLedger {
  version: 1;
  ns: string;
  generatedAt: string;
  /** Missing means legacy/unknown, not complete. */
  complete?: boolean;
  unbackedPaths?: string[];
  files: Record<string, LedgerEntry>;
}

/** Remote key of a namespace's checksum ledger object. */
export function ledgerKey(cfg: S3Config, ns: string): string {
  return `${cfg.prefix}/${ns}/${LEDGER_REL_PATH}`;
}

/** Build the ledger from the identity the push just recorded in the manifest. */
export function buildLedger(
  ns: string,
  files: Record<string, FileMeta>,
  now: Date = new Date(),
): ChecksumLedger {
  const entries: Record<string, LedgerEntry> = {};
  for (const [relPath, meta] of Object.entries(files)) {
    if (meta.sha256 === undefined) continue;
    entries[relPath] = {
      sha256: meta.sha256,
      size: meta.size,
      ...(meta.etag !== undefined ? { etag: meta.etag } : {}),
    };
  }
  return {
    version: 1,
    ns,
    generatedAt: now.toISOString(),
    files: entries,
  };
}

/** Parse a downloaded ledger; null means "unusable", never "trust it anyway". */
export function parseLedger(raw: Buffer, ns: string): ChecksumLedger | null {
  try {
    const parsed = JSON.parse(raw.toString("utf-8")) as ChecksumLedger;
    if (parsed.version !== 1) return null;
    if (parsed.ns !== undefined && parsed.ns !== ns) return null;
    if (!parsed.files || typeof parsed.files !== "object") return null;
    if (parsed.complete !== undefined && typeof parsed.complete !== "boolean") return null;
    if (parsed.complete === false && (!Array.isArray(parsed.unbackedPaths) ||
        !parsed.unbackedPaths.every((p) => typeof p === "string" && p.length > 0))) return null;
    return parsed;
  } catch {
    return null;
  }
}


const CONTENT_TYPES: Record<string, string> = {
  ".jsonl": "application/x-ndjson",
  ".json": "application/json",
  ".md": "text/markdown",
  ".txt": "text/plain",
};

/**
 * S3-PULL-INTEGRITY-001 — one object the pull could not put on disk.
 *
 * `kind: "transfer"` means the GET itself failed; `kind: "verification"` means
 * the bytes arrived and were REJECTED (corrupt or truncated), so nothing was
 * written. Both are failures of the restore, not warnings: the object is named
 * and the caller exits nonzero.
 */
export interface SyncFailure {
  ns: string;
  key: string;
  relPath: string;
  /**
   * S3-PULL-COMPLETENESS-001 adds `missing`: the published checksum ledger
   * lists this path but the remote listing has no object for it. Nothing was
   * transferred and nothing local was touched — the BACKUP is incomplete.
   */
  kind: "transfer" | "verification" | "missing" | "stale" | "unpushed";
  detail: string;
}

export interface SyncStats {
  ns: string;
  direction: "push" | "pull";
  uploaded: number;
  downloaded: number;
  skipped: number;
  durationMs: number;
  /**
   * S3-PULL-INTEGRITY-001 (pull only): objects whose bytes were PROVEN equal
   * to the remote (listing size + single-part ETag md5, or a manifest sha256
   * still pinned by an unchanged ETag version token).
   */
  verified: number;
  /**
   * S3-PULL-INTEGRITY-001 (pull only): objects accepted with NO checksum
   * evidence — a fresh machine with no manifest, a multipart ETag, or a legacy
   * record. They are restored (a restore must work on a machine that has
   * nothing) but counted and reported, never silently trusted.
   */
  unverified: number;
  /** The keys behind `unverified` (same order, so the report can name them). */
  unverifiedKeys: string[];
  /** Objects that were NOT restored: transfer error or rejected bytes. */
  failed: number;
  failures: SyncFailure[];
  pushOutcome?: PushOutcome;
  unbacked?: number;
  /**
   * S3-PULL-INTEGRITY-001: state of the namespace's published checksum ledger.
   * `pushed` (push) / `present` (pull) mean the identity record was available;
   * `absent` means there was nothing to verify against (pre-ledger push, or a
   * ledger that could not be read) — the restore ran on trusted, unproven
   * bytes and says so.
   */
  checksumLedger: "pushed" | "present" | "absent";
  /**
   * S3-READ-AMPLIFICATION-002 (push only): the outcome of the bounded remote
   * prune, present only when the caller passed prune options
   * (`s3 sync <ns> push --prune-remote`).
   */
  prune?: PruneOutcome;
}

/**
 * S3-SYNC-STOPPED-001: the walk (and its exclusion rules) lives in ./walk so
 * the freshness surface can measure the same population without importing this
 * engine. Re-exported here because every existing caller imports it from
 * ./sync.
 */
export { walkLocal };
export type { LocalFile };

export function remoteKeyFor(
  cfg: S3Config,
  ns: string,
  relPath: string,
): string {
  return `${cfg.prefix}/${ns}/${relPath}`;
}

export interface SyncDeltas {
  toUpload: LocalFile[];
  toDownload: { key: string; relPath: string; size: number }[];
  skipped: number;
  /**
   * S3-GIT-008: which files the `skipped` count refers to. Only these were
   * proven present-and-identical on the remote this pass, so only these may
   * be carried forward into the saved manifest.
   */
  skippedRelPaths: string[];
}

/**
 * Compute push/pull deltas from local walk + remote listing + last manifest.
 *
 * S3-GIT-008: `localContents` (relPath → bytes, sampled by the caller at the
 * SAME moment as the walk) carries content identity. Deltas are decided by
 * content, never by size+mtime alone:
 *  - push uploads when the local bytes' identity diverges from what the
 *    manifest recorded as last-synced (same-size corruption included), or
 *    when the remote side cannot be proven current;
 *  - pull downloads when the remote side is not provably identical to the
 *    local bytes (md5 ETag hint when available; multipart '-' ETags are never
 *    trusted as checksums and force the download).
 *
 * Pure function (unit-tested offline).
 */
export function computeDeltas(
  cfg: S3Config,
  ns: string,
  local: Map<string, LocalFile>,
  remote: Map<string, RemoteObject>,
  manifest: S3SyncManifest | null,
  localContents?: Map<string, Buffer>,
): SyncDeltas {
  const prefix = `${cfg.prefix}/${ns}/`;
  const toUpload: LocalFile[] = [];
  const toDownload: { key: string; relPath: string; size: number }[] = [];
  const skippedRelPaths: string[] = [];
  let skipped = 0;

  for (const [relPath, file] of local) {
    const key = `${prefix}${relPath}`;
    const remoteObj = remote.get(key);
    const prev = manifest?.files?.[relPath];
    const content = localContents?.get(relPath);

    // ---- local-side change detection (content identity, not size+mtime) ----
    const localUnchanged =
      prev !== undefined &&
      prev.size === file.size &&
      prev.mtimeMs === file.mtimeMs &&
      (prev.sha256 === undefined ||
        (content !== undefined && prev.sha256 === sha256Hex(content)));

    if (content === undefined) {
      // No bytes available → fall back to the historical metadata-only
      // comparison (best effort, no fabricated identity).
      if (localUnchanged && remoteObj && remoteObj.size === file.size) {
        skipped++;
        skippedRelPaths.push(relPath);
      } else {
        toUpload.push(file);
      }
      continue;
    }

    if (remoteObj === undefined) {
      toUpload.push(file); // never synced remotely
      continue;
    }

    const identity = remoteIdentity(content, prev, remoteObj);
    if (identity === "same" && remoteObj.size === file.size) {
      skipped++;
      skippedRelPaths.push(relPath);
    } else {
      // Identity unknown (incl. same-size divergent content) → re-upload;
      // or identity byte-equal but metadata disagrees — refresh remote
      // metadata so the recorded size stops drifting (S3-GIT-008 probe).
      toUpload.push(file);
    }
  }

  for (const [key, obj] of remote) {
    if (!key.startsWith(prefix)) continue;
    const relPath = key.slice(prefix.length);
    // S3-PULL-INTEGRITY-001: the checksum ledger is engine metadata that lives
    // under the namespace prefix; it is fetched deliberately, never "restored"
    // as if it were one of the namespace's data files.
    if (relPath === LEDGER_REL_PATH) continue;
    const localFile = local.get(relPath);

    if (!localFile) {
      toDownload.push({ key, relPath, size: obj.size });
      continue;
    }

    const content = localContents?.get(relPath);
    if (content === undefined) {
      // No bytes available → fall back to the historical metadata-only rule
      // (size difference), never a fabricated identity.
      if (localFile.size !== obj.size) {
        toDownload.push({ key, relPath, size: obj.size });
      }
      continue;
    }
    if (remoteIdentity(content, manifest?.files?.[relPath], obj) === "same") {
      continue; // provably identical — no repair
    }
    toDownload.push({ key, relPath, size: obj.size });
  }

  return { toUpload, toDownload, skipped, skippedRelPaths };
}

export interface SyncLock {
  path: string;
}

const LOCK_STALE_MS = 10 * 60 * 1000;

/** Acquire a cross-process sync lock (one sync at a time). */
export function acquireLock(namespacesPath: string): SyncLock | null {
  const dir = path.join(namespacesPath, ".s3state");
  fs.mkdirSync(dir, { recursive: true });
  const lockPath = path.join(dir, ".lock");
  try {
    const fd = fs.openSync(lockPath, "wx");
    fs.writeSync(fd, JSON.stringify({ pid: process.pid, ts: Date.now() }));
    fs.closeSync(fd);
    return { path: lockPath };
  } catch {
    // lock exists — check staleness
    try {
      const raw = fs.readFileSync(lockPath, "utf-8");
      const data = JSON.parse(raw) as { pid: number; ts: number };
      // A lock held by a dead process is broken immediately, regardless of
      // age — a hard-killed sync never releases its lock. Guard on a valid
      // pid first: a corrupt lock (missing/NaN pid) counts as unreadable and
      // keeps the 10-min stale window below.
      if (Number.isInteger(data.pid) && data.pid > 0 && !isPidAlive(data.pid)) {
        fs.unlinkSync(lockPath);
        return acquireLock(namespacesPath);
      }
      if (Date.now() - data.ts > LOCK_STALE_MS) {
        fs.unlinkSync(lockPath);
        return acquireLock(namespacesPath);
      }
      return null;
    } catch {
      return null;
    }
  }
}

export function releaseLock(lock: SyncLock | null): void {
  if (!lock) return;
  try {
    fs.unlinkSync(lock.path);
  } catch {
    // already gone
  }
}

/** Resolve a namespace's absolute path. */
export function namespacePath(namespacesPath: string, ns: string): string {
  return path.resolve(namespacesPath, ns);
}

/**
 * Enumerate the namespaces that exist REMOTELY under the configured prefix.
 *
 * Groups object keys by their first path segment after `<prefix>/` — the
 * namespace name — so a fresh machine can discover what is restorable before
 * anything exists locally. Used by pull mode (bootstrap pull + `sync all
 * pull`); push never needs it.
 */
export async function listRemoteNamespaces(
  client: S3Client,
  cfg: S3Config,
): Promise<string[]> {
  const { listRemoteObjects } = await loadClient();
  const objects = await listRemoteObjects(client, cfg.bucket, `${cfg.prefix}/`);
  const names = new Set<string>();
  for (const key of objects.keys()) {
    const rest = key.slice(cfg.prefix.length + 1); // "<ns>/<relPath>"
    const slash = rest.indexOf("/");
    // Only count keys that carry a namespace segment AND a payload below it —
    // a bare `<prefix>/<ns>` or `<prefix>/<ns>/` (slash at the very end) is
    // not restorable data.
    if (slash > 0 && slash < rest.length - 1) names.add(rest.slice(0, slash));
  }
  return [...names].sort();
}

/**
 * Read every syncable local file's bytes at (approximately) the same moment
 * as the walk — the content side of the S3-GIT-008 identity comparison.
 * Files that vanish mid-read are simply absent (deltas fall back to
 * metadata-only for them, exactly like a vanished walk entry).
 */
export function readLocalContents(
  nsPath: string,
  local: Map<string, LocalFile>,
): Map<string, Buffer> {
  const out = new Map<string, Buffer>();
  for (const relPath of local.keys()) {
    try {
      out.set(relPath, fs.readFileSync(path.join(nsPath, relPath)));
    } catch {
      // vanished between walk and read — no identity available
    }
  }
  return out;
}

/**
 * S3-DR-HISTORY-001 — the git-history bundle layer, and what a DR restore
 * used to do with it (nothing).
 *
 * Every namespace's repo is mirrored to
 *   s3://<bucket>/<gitHistoryPrefix>/<ns>/refs/heads/<branch>/<sha>.bundle
 * (git-remote-s3; the daily wrapper and the autopush both land there), while
 * the delta layer (`prefix`) never carries .git — walkLocal() excludes it by
 * design. A fresh-machine restore therefore produced a history-less tree and
 * the README told the operator to reinit tracking by hand, even though the
 * complete history was sitting in the bucket one layer away.
 *
 * The restore here mirrors the upstream helper's own semantics:
 *   - one bundle per REF TIP; keys that are not bundles (LOCK#, *.lock,
 *     PROTECTED#, .zip, /LOCKS/) are ignored exactly like the helper's
 *     get_bundles_for_ref();
 *   - the newest bundle (LastModified) is the remote tip — list_refs in the
 *     helper sorts LastModified descending and takes the first;
 *   - bundles created by the helper are full-history (`git bundle create
 *     <file> <ref>` bundles everything reachable from the ref, no
 *     prerequisites), so fetching the newest bundle per ref restores the
 *     complete branch.
 */

/** promisified execFile for the local git calls below (never blocks the loop). */
const execFile = promisify(execFileCb) as (
  cmd: string,
  args: string[],
  opts?: { encoding?: string; maxBuffer?: number; env?: NodeJS.ProcessEnv },
) => Promise<{ stdout: string; stderr: string }>;

/** Run `git -C <dir> <args>`; a nonzero exit is the loud error, not a shrug. */
async function gitIn(dir: string, args: string[]): Promise<string> {
  const res = await execFile("git", ["-C", dir, ...args], {
    encoding: "utf-8",
    maxBuffer: 16 * 1024 * 1024,
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
  });
  return res.stdout.trim();
}

/** Bucket-root key prefix of a namespace's bundle layer (with trailing '/'). */
export function gitHistoryLayerPrefix(cfg: S3Config, ns: string): string {
  return `${cfg.gitHistoryPrefix}/${ns}/`;
}

/** One ref in the remote bundle layer, with its newest bundle. */
export interface GitHistoryRef {
  /** Full ref path, e.g. `refs/heads/main`. */
  ref: string;
  /** Tip sha — the newest bundle's filename stem (git-remote-s3 layout). */
  tipSha: string;
  /** Full S3 key of that newest bundle. */
  bundleKey: string;
  /** LastModified of the newest bundle (absent in mocked listings). */
  lastModified?: Date;
}

/** Keys that are NOT bundles, using the upstream helper's own ignore rules. */
function isHistoryBundleKey(key: string): boolean {
  if (!key.endsWith(".bundle")) return false;
  if (key.endsWith(".lock")) return false;
  if (key.includes("/LOCKS/")) return false;
  if (key.includes("PROTECTED#")) return false;
  if (key.includes("LOCK#")) return false;
  if (key.includes(".zip")) return false;
  return true;
}

/**
 * List the remote bundle layer of `ns`: newest bundle per ref. Empty array =
 * the namespace has no history prefix at all (which --with-history must
 * refuse, loudly).
 */
export async function listRemoteGitHistory(
  client: S3Client,
  cfg: S3Config,
  ns: string,
  signal?: AbortSignal,
): Promise<GitHistoryRef[]> {
  const { listRemoteObjects } = await loadClient();
  const objects = await listRemoteObjects(
    client,
    cfg.bucket,
    `${gitHistoryLayerPrefix(cfg, ns)}refs/`,
    signal,
  );
  const newest = new Map<string, GitHistoryRef>();
  for (const key of objects.keys()) {
    if (!isHistoryBundleKey(key)) continue;
    const base = key.slice(gitHistoryLayerPrefix(cfg, ns).length);
    // "<ns>/refs/heads/<branch>/<sha>.bundle" → ref + tip from the layout
    const slash = base.lastIndexOf("/");
    if (slash <= 0) continue;
    const ref = base.slice(0, slash);
    const tipSha = base.slice(slash + 1, -".bundle".length);
    if (!ref.startsWith("refs/") || !/^[0-9a-f]{7,64}$/.test(tipSha)) continue;
    const obj = objects.get(key)!;
    const prev = newest.get(ref);
    if (
      prev === undefined ||
      newerBundle(obj.lastModified, prev.lastModified, key, prev.bundleKey)
    ) {
      newest.set(ref, {
        ref,
        tipSha,
        bundleKey: key,
        ...(obj.lastModified !== undefined
          ? { lastModified: obj.lastModified }
          : {}),
      });
    }
  }
  return [...newest.values()].sort((a, b) => a.ref.localeCompare(b.ref));
}

/** Publish the checked-out branch in the git-remote-s3 bundle layout. */
async function pushGitHistory(
  client: S3Client, cfg: S3Config, ns: string, nsDir: string, signal?: AbortSignal,
): Promise<void> {
  try {
    if (!fs.existsSync(path.join(nsDir, ".git"))) throw new Error("no .git repository");
    const remote = await gitIn(nsDir, ["remote", "get-url", "s3daily"]);
    const expected = `s3://${cfg.bucket}/${gitHistoryLayerPrefix(cfg, ns).replace(/\/$/, "")}`;
    if (remote !== expected) throw new Error(`history remote mismatch: expected ${expected}, got ${remote}`);
    const ref = await gitIn(nsDir, ["symbolic-ref", "HEAD"]);
    if (!ref.startsWith("refs/heads/")) throw new Error(`unsupported HEAD ref: ${ref}`);
    const tip = await gitIn(nsDir, ["rev-parse", "--verify", `${ref}^{commit}`]);
    const refs = await listRemoteGitHistory(client, cfg, ns, signal);
    if (refs.some((item) => item.ref === ref && item.tipSha === tip)) return;
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "s3history-push-"));
    try {
      const file = path.join(tmp, "history.bundle");
      await gitIn(nsDir, ["bundle", "create", file, ref]);
      const heads = await gitIn(nsDir, ["bundle", "list-heads", file]);
      if (heads !== `${tip} ${ref}`) throw new Error("branch changed while creating history bundle; retry");
      if (signal?.aborted) throw new Error("history push aborted");
      const { putObject } = await loadClient();
      await putObject(client, cfg.bucket, `${gitHistoryLayerPrefix(cfg, ns)}${ref}/${tip}.bundle`, fs.readFileSync(file), "application/octet-stream", signal);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  } catch (error) {
    throw new Error(`[S3] push ${ns}: history REFUSED — ${error instanceof Error ? error.message : String(error)}`);
  }
}

/** "Newer" = LastModified, with a deterministic key tie-break when absent. */
function newerBundle(
  a: Date | undefined,
  b: Date | undefined,
  keyA: string,
  keyB: string,
): boolean {
  const ta = a ? a.getTime() : Number.NEGATIVE_INFINITY;
  const tb = b ? b.getTime() : Number.NEGATIVE_INFINITY;
  if (ta !== tb) return ta > tb;
  return keyA > keyB;
}

/** Which fetched ref HEAD should point at (the source's "current" branch). */
function pickHeadRef(refs: string[]): string {
  for (const candidate of ["refs/heads/main", "refs/heads/master"]) {
    if (refs.includes(candidate)) return candidate;
  }
  return [...refs].sort()[0]!;
}

export interface GitHistoryRestore {
  /** Refs restored, e.g. ["refs/heads/main"]. */
  refs: string[];
  /** Ref HEAD was pointed at after the fetch. */
  headRef: string | undefined;
  /** sha of HEAD after the restore — the remote tip. */
  headSha: string | undefined;
  /** `git rev-list --count HEAD` after the restore. */
  commits: number;
}

/** Ensure `dir` is a git repo (namespaces restore into an empty tree). */
async function ensureGitRepo(dir: string, bare = false): Promise<void> {
  if (!bare && fs.existsSync(path.join(dir, ".git"))) return;
  if (bare && fs.existsSync(path.join(dir, "HEAD"))) return;
  await gitIn(dir, ["-c", "init.defaultBranch=main", "init", ...(bare ? ["--bare"] : []), "-q"]);
}

/**
 * Fetch the newest bundle of every remote ref into `repoDir` and return what
 * landed. Works on a working-tree namespace dir AND a bare scratch repo (the
 * discard report counts commits in a bare one).
 */
async function fetchHistoryBundles(
  client: S3Client,
  cfg: S3Config,
  refs: GitHistoryRef[],
  repoDir: string,
  bare: boolean,
  signal?: AbortSignal,
): Promise<GitHistoryRestore> {
  const { getObject } = await loadClient();
  await ensureGitRepo(repoDir, bare);
  // git refuses to fetch into a non-bare repo's CHECKED-OUT branch ("refusing
  // to fetch into branch ... checked out at"), and a restored namespace dir
  // is a working tree holding the just-pulled data files. Park HEAD on a
  // scratch ref for the fetch — the ref is never created (unborn), the
  // working tree is untouched by fetch — and repoint HEAD at the restored
  // tip afterwards.
  if (!bare) {
    await gitIn(repoDir, ["symbolic-ref", "HEAD", "refs/s3-history-restore"]);
  }
  for (const r of refs) {
    const body = await getObject(client, cfg.bucket, r.bundleKey, signal);
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "s3history-"));
    try {
      const bundleFile = path.join(tmp, `${r.tipSha}.bundle`);
      fs.writeFileSync(bundleFile, body);
      // Force: the remote layer is the source of truth for a restore. Each
      // ref appears once (newest bundle), so nothing local can regress.
      await gitIn(repoDir, ["fetch", "-q", bundleFile, `+${r.ref}:${r.ref}`]);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  }
  const restoredRefs = refs.map((r) => r.ref);
  const headRef = restoredRefs.length > 0 ? pickHeadRef(restoredRefs) : undefined;
  if (headRef !== undefined) {
    await gitIn(repoDir, ["symbolic-ref", "HEAD", headRef]);
    if (!bare) {
      // Normalize the index to the restored HEAD while KEEPING the working
      // tree (mixed): the pulled data files become visible as ordinary
      // modifications/untracked files for the next autocommit.
      await gitIn(repoDir, ["reset", "-q", "--mixed", "HEAD"]);
    }
  }
  const headSha =
    headRef !== undefined ? await gitIn(repoDir, ["rev-parse", "HEAD"]) : undefined;
  const commits =
    headSha !== undefined
      ? Number(await gitIn(repoDir, ["rev-list", "--count", "HEAD"]))
      : 0;
  return { refs: restoredRefs, headRef, headSha, commits };
}

/**
 * Restore the namespace's git history from the bundle layer into `nsDir`:
 * fetched refs force-overwrite the local ones and HEAD is repointed at the
 * remote tip, so restored HEAD equals the remote tip (AC1). Throws when the
 * layer is absent — callers refuse loudly instead of restoring a
 * history-less tree (AC2).
 */
export async function restoreGitHistory(
  client: S3Client,
  cfg: S3Config,
  ns: string,
  nsDir: string,
  signal?: AbortSignal,
): Promise<GitHistoryRestore> {
  const refs = await listRemoteGitHistory(client, cfg, ns, signal);
  if (refs.length === 0) {
    throw new Error(historyLayerAbsentMessage(cfg, ns));
  }
  return fetchHistoryBundles(client, cfg, refs, nsDir, false, signal);
}

/** The loud AC2 refusal message — always names the absent layer prefix. */
function historyLayerAbsentMessage(cfg: S3Config, ns: string): string {
  return (
    `[S3] pull ${ns}: REFUSED — --with-history requested but the git-history layer is EMPTY: ` +
    `no bundle refs exist under s3://${cfg.bucket}/${gitHistoryLayerPrefix(cfg, ns)}refs/ ` +
    `(looked for <ref>/<sha>.bundle). Restoring now would silently produce a history-less tree. ` +
    `Push the namespace's git history (git-remote-s3 / duckbrain-s3-push.sh current/git), or drop --with-history for a data-only restore.`
  );
}

/**
 * Total commits the bundle layer would restore: newest bundle per ref,
 * fetched into a throwaway bare repo, `rev-list --count --all` (union across
 * refs, shared ancestors counted once). Only the restore's discard report
 * pays this — the with-history path counts the restored repo directly.
 */
export async function countRemoteHistoryCommits(
  client: S3Client,
  cfg: S3Config,
  refs: GitHistoryRef[],
  signal?: AbortSignal,
): Promise<number> {
  if (refs.length === 0) return 0;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "s3history-count-"));
  try {
    const restore = await fetchHistoryBundles(
      client, cfg, refs, tmp, true, signal,
    );
    return restore.commits;
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

/**
 * Does the local namespace repo already sit at every remote tip? Cheap
 * (rev-parse per ref, no downloads) — this is what decides whether a plain
 * pull may be silent about history.
 */
async function localHistoryAtRemoteTips(
  nsDir: string,
  refs: GitHistoryRef[],
): Promise<boolean> {
  if (refs.length === 0) return true;
  if (!fs.existsSync(path.join(nsDir, ".git"))) return false;
  for (const r of refs) {
    try {
      const local = await gitIn(nsDir, [
        "rev-parse",
        "--verify",
        "-q",
        `${r.ref}^{commit}`,
      ]);
      if (local !== r.tipSha) return false;
    } catch {
      return false; // ref absent locally — history is behind the remote
    }
  }
  return true;
}


/**
 * Content identity for a file ALREADY IN HAND (no second disk read): sha256
 * of its bytes plus the ETag the server assigned to those bytes.
 */
function fileContentsIdentity(
  body: Buffer,
  remoteEtag: string | undefined,
): Pick<FileMeta, "sha256" | "etag"> {
  return { sha256: sha256Hex(body), ...(remoteEtag ? { etag: remoteEtag } : {}) };
}

/**
 * S3-READ-AMPLIFICATION-002 — bounded remote prune on `s3 sync <ns> push`.
 *
 * After an authorized compaction (10,001 local .jsonl files → 1 parquet) the
 * push stays additive-only and the stale remote fragments persist forever,
 * keeping a wildcard read over the partition refused. The prune closes that
 * gap on the push path itself:
 *
 *   - the plan is exactly {remote objects under the namespace prefix} \
 *     {keys of a FRESH local walk built by this same run} — never a cached
 *     or stale manifest file — so an object that exists locally can never be
 *     a deletion candidate regardless of how its remote size/ETag differ;
 *   - the push's own artifacts are excluded: the published checksum ledger
 *     and every `.s3state/` sync-state file (the git-history bundles live
 *     under gitHistoryPrefix, OUTSIDE the namespace prefix, so a
 *     namespace-scoped listing can never see them);
 *   - DEFAULT (no --yes) is a DRY-RUN: the full plan is reported, nothing
 *     is deleted;
 *   - a real deletion requires BOTH --yes and --requested-by=<who> (audit
 *     trail, same convention as `s3 clear`);
 *   - above --prune-max (default DEFAULT_PRUNE_MAX) planned deletions the
 *     prune REFUSES and deletes nothing.
 */
export const DEFAULT_PRUNE_MAX = 1000;

/** Prune flags threaded from the CLI into the push. */
export interface PruneOptions {
  /** Enable the post-push prune (--prune-remote). */
  pruneRemote?: boolean;
  /** Safety bound on the deletion plan (--prune-max=N). */
  pruneMax?: number;
  /** Consent to actually delete (--yes). Absent ⇒ dry-run. */
  yes?: boolean;
  /** Who ordered the deletion (--requested-by=<who>). Required with --yes. */
  requestedBy?: string;
}

/** One object the prune would delete. */
export interface PrunePlanEntry {
  /** Full remote key. */
  key: string;
  /** Path relative to the namespace prefix. */
  relPath: string;
  /** Listed object size (bytes). */
  size: number;
}

/** The deletion plan, plus the fresh-manifest facts it was built against. */
export interface PrunePlan {
  ns: string;
  prefix: string;
  objects: PrunePlanEntry[];
  /** Sum of the planned objects' bytes. */
  totalBytes: number;
  /** Keys in the fresh local walk the plan was guarded against. */
  freshLocalObjects: number;
}

/** Outcome of one prune pass (dry-run, refusal, or real deletion). */
export interface PruneOutcome {
  plan: PrunePlan;
  /** True when nothing was deleted because --yes was absent (the default). */
  dryRun: boolean;
  /** True when the prune REFUSED (missing --requested-by, or over --prune-max). */
  refused: boolean;
  /** Why it refused (or why it stayed a dry-run); undefined when executed. */
  reason?: string;
  /** Objects actually deleted (0 for dry-run/refusal). */
  deleted: number;
  /** Full keys of the deleted objects, in deletion completion order. */
  deletedKeys: string[];
  /** Deletion calls that threw (each already logged loudly). */
  failed: number;
}

/**
 * Build the prune plan from a FRESH remote listing and a FRESH local walk.
 * Pure function (unit-tested offline).
 */
export function buildPrunePlan(
  cfg: S3Config,
  ns: string,
  remote: Map<string, RemoteObject>,
  freshLocalRelPaths: Set<string>,
): PrunePlan {
  const prefix = `${cfg.prefix}/${ns}/`;
  const objects: PrunePlanEntry[] = [];
  for (const [key, obj] of remote) {
    if (!key.startsWith(prefix)) continue;
    const relPath = key.slice(prefix.length);
    // A bare `<prefix>/<ns>` directory-marker key is not restorable data.
    if (relPath === "") continue;
    // The push's own artifacts are never candidates: the published checksum
    // ledger and every .s3state/ sync-state file. (History bundles live under
    // gitHistoryPrefix — outside this prefix — so they cannot appear here.)
    if (relPath === LEDGER_REL_PATH) continue;
    if (relPath.startsWith(".s3state/")) continue;
    // Manifest guard (FAILIF): a key whose file exists in the fresh local
    // tree is NEVER a deletion candidate — the guard is the walk of THIS
    // run, so size/ETag drift on the remote cannot manufacture a deletion.
    if (freshLocalRelPaths.has(relPath)) continue;
    objects.push({ key, relPath, size: obj.size });
  }
  objects.sort((a, b) => a.key.localeCompare(b.key));
  return {
    ns,
    prefix,
    objects,
    totalBytes: objects.reduce((acc, o) => acc + o.size, 0),
    freshLocalObjects: freshLocalRelPaths.size,
  };
}

/**
 * Run the post-push prune. The listing and the local walk are both taken
 * HERE — after the push's uploads — so the plan can never be built against
 * a stale snapshot. Deletes at most a plan within --prune-max, and only
 * with --yes plus a non-empty --requested-by.
 */
async function pruneRemoteAfterPush(
  cfg: S3Config,
  ns: string,
  client: S3Client,
  nsDir: string,
  pruneOpts: PruneOptions,
  signal?: AbortSignal,
  hooks?: SyncHooks,
): Promise<PruneOutcome> {
  const { listRemoteObjects, deleteObject } = await loadClient();
  const prefix = `${cfg.prefix}/${ns}/`;
  // Fresh local tree from THIS run (never a cached manifest file) and a
  // fresh remote listing of what the prefix holds after the push.
  const freshLocal = walkLocal(nsDir);
  const guard = new Set(freshLocal.keys());
  const remote = await listRemoteObjects(client, cfg.bucket, prefix, signal);
  const plan = buildPrunePlan(cfg, ns, remote, guard);

  const yes = pruneOpts.yes === true;
  const requestedBy = (pruneOpts.requestedBy ?? "").trim();
  const pruneMax =
    pruneOpts.pruneMax !== undefined && Number.isFinite(pruneOpts.pruneMax)
      ? Math.floor(pruneOpts.pruneMax)
      : DEFAULT_PRUNE_MAX;

  if (!yes) {
    return {
      plan,
      dryRun: true,
      refused: false,
      reason: `dry-run: ${plan.objects.length} remote object(s) absent from the fresh local manifest would be deleted — re-run with --yes --requested-by=<who> to prune`,
      deleted: 0,
      deletedKeys: [],
      failed: 0,
    };
  }
  if (!requestedBy) {
    return {
      plan,
      dryRun: false,
      refused: true,
      reason:
        "--requested-by=<who> is required with --yes for any real prune deletion (audit trail); nothing was deleted",
      deleted: 0,
      deletedKeys: [],
      failed: 0,
    };
  }
  if (plan.objects.length > pruneMax) {
    return {
      plan,
      dryRun: false,
      refused: true,
      reason: `deletion plan holds ${plan.objects.length} object(s), above --prune-max=${pruneMax} (default ${DEFAULT_PRUNE_MAX}); nothing was deleted`,
      deleted: 0,
      deletedKeys: [],
      failed: 0,
    };
  }

  const deletedKeys: string[] = [];
  let failed = 0;
  // S3-DEADLINE-001: the prune's deletions are real work — report the plan so
  // the per-namespace watchdog derives its budget from the actual remaining
  // work instead of the earlier upload count, and keep the stall window
  // re-armed per completed delete.
  hooks?.plan?.(plan.objects.length);
  await runPool(
    plan.objects,
    syncConcurrency(),
    async (entry) => {
      try {
        await deleteObject(client, cfg.bucket, entry.key, signal);
        deletedKeys.push(entry.key);
      } catch (err) {
        failed += 1;
        console.error(
          `[S3] prune ${ns}: delete FAILED for ${entry.key}: ${(err as Error).message}`,
        );
      }
    },
    (done) => hooks?.progress?.(done, plan.objects.length),
  );
  return {
    plan,
    dryRun: false,
    refused: false,
    deleted: deletedKeys.length,
    deletedKeys,
    failed,
  };
}

/** Push a single namespace's deltas to S3. */
export async function pushNamespace(
  cfg: S3Config,
  ns: string,
  namespacesPath: string,
  signal?: AbortSignal,
  hooks?: SyncHooks,
  historyOpts?: PullHistoryOptions,
  pruneOpts?: PruneOptions,
  runId?: string,
): Promise<SyncStats> {
  const start = Date.now();
  const { buildClient, listRemoteObjects, putObject } = await loadClient();
  const client = buildClient(cfg);
  const nsDir = namespacePath(namespacesPath, ns);
  // The push branch formerly discarded --with-history, leaving only data mirrored.
  if (historyOpts?.withHistory) await pushGitHistory(client, cfg, ns, nsDir, signal);
  const prefix = `${cfg.prefix}/${ns}/`;

  const [local, remote, manifest] = await Promise.all([
    Promise.resolve(walkLocal(nsDir, () => signal?.throwIfAborted())),
    listRemoteObjects(client, cfg.bucket, prefix, signal),
    Promise.resolve(loadManifest(namespacesPath, ns)),
  ]);
  const contents = readLocalContents(nsDir, local);

  const deltas = computeDeltas(
    cfg,
    ns,
    local,
    remote,
    manifest,
    contents,
  );
  let uploaded = 0;
  /**
   * S3-SYNC-STOPPED-001: a PUT that threw was warned about and then forgotten,
   * so a push that moved 9 of 10 objects still looked clean. Counting them is
   * what lets the freshness record say "this pass was not a complete push".
   */
  let failedUploads = 0;
  const failures: SyncFailure[] = [];
  /**
   * S3-GIT-008: the manifest records ONLY files whose bytes are provably on
   * the remote — either uploaded successfully in this pass, or skipped as
   * unchanged-and-confirmed (identical identity + size) against the remote
   * listing. A failed PUT must never be recorded as synced, or the next pass
   * would trust the manifest and skip the retry forever.
   */
  const syncedFiles: Record<string, FileMeta> = {};

  // S3-DEADLINE-001: transfers run in a bounded pool instead of strictly
  // sequentially. Per-object latency (~0.5 s/object to hel1) was the whole
  // RTO while the loops were serial; the pool keeps a fixed number of socket
  // round-trips in flight and reports each completion to the watchdog.
  const toUpload = deltas.toUpload;
  hooks?.plan?.(toUpload.length);
  await runPool(
    toUpload,
    syncConcurrency(),
    async (file) => {
      const content = contents.get(file.relPath);
      let body: Buffer;
      if (content !== undefined) {
        body = content;
      } else {
        try {
          body = fs.readFileSync(path.join(nsDir, file.relPath));
        } catch {
          // File vanished between the walk and the read — the namespace was
          // deleted (or the file removed) mid-push. Skip it SILENTLY: the next
          // pass must not retry it forever, and the ENOENT storm this once
          // produced (98 log lines over auger-pytest ghosts, 2026-09-21/22) is
          // noise, not signal. It is also NOT recorded in the manifest (its
          // bytes could not be confirmed anywhere).
          return;
        }
      }
      const key = remoteKeyFor(cfg, ns, file.relPath);
      if (body.length !== file.size) return; // changed after the walk; retain as unbacked
      try {
        const ext = path.extname(file.relPath).toLowerCase();
        // The PUT's own response ETag is the version token for EXACTLY the
        // bytes just uploaded (the pre-push listing's ETag may be absent or
        // stale for a fresh/changed object). Recording it is what lets later
        // passes prove remote sameness without re-uploading.
        const putEtag = await putObject(
          client,
          cfg.bucket,
          key,
          body,
          CONTENT_TYPES[ext] ?? "application/octet-stream",
          signal,
        );
        uploaded++;
        // Success ONLY here — after the PUT resolved. A failed PUT must never
        // be recorded as synced, or the next pass would trust the manifest and
        // skip the retry forever (S3-GIT-008).
        syncedFiles[file.relPath] = {
          size: file.size,
          mtimeMs: file.mtimeMs,
          ...fileContentsIdentity(body, putEtag),
        };
      } catch (err) {
        // Failed PUT: loud warn, and NOT added to syncedFiles — the next pass
        // retries this object (S3-GIT-008).
        failedUploads += 1;
        failures.push({ ns, key, relPath: file.relPath, kind: "transfer", detail: (err as Error).message });
        console.warn(
          `[S3] push ${ns}/${file.relPath} failed: ${(err as Error).message}`,
        );
      }
    },
    (done) => hooks?.progress?.(done, toUpload.length),
  );

  // Checksum-equal skips can bootstrap identity even without a manifest.
  // Metadata-only skips and opaque ETags without a prior hash cannot.
  for (const relPath of deltas.skippedRelPaths) {
    const prev = manifest?.files?.[relPath];
    const f = local.get(relPath);
    const body = contents.get(relPath);
    const obj = remote.get(remoteKeyFor(cfg, ns, relPath));
    if (f && body?.length === f.size && obj && (etagChecksum(obj.etag) || prev?.sha256)) {
      syncedFiles[relPath] = {
        size: f.size,
        mtimeMs: f.mtimeMs,
        ...fileContentsIdentity(body, obj.etag),
      };
    }
  }

  saveManifest(makeManifest(ns, syncedFiles), namespacesPath);

  // S3-PULL-INTEGRITY-001: publish the identity record next to the data, so a
  // restore onto an empty machine has something to verify against. A push that
  // cannot publish it is a FAILED push: the objects would be restorable but
  // unverifiable, and the next pull would say so at the worst possible time.
  let checksumLedger: "pushed" | "absent" = "absent";
  const key = ledgerKey(cfg, ns);
  // Every planned path needs a confirmed identity, including skipped files and
  // files that disappeared between the walk and the read.
  const unbackedPaths = [...local.keys()]
    .filter((rel) => syncedFiles[rel]?.sha256 === undefined)
    .sort();
  const ledgerComplete = unbackedPaths.length === 0 && failedUploads === 0;
  try {
    const payload = Buffer.from(
      JSON.stringify({ ...buildLedger(ns, syncedFiles), complete: ledgerComplete, unbackedPaths }),
      "utf-8",
    );
    await putObject(client, cfg.bucket, key, payload, "application/json", signal);
    checksumLedger = "pushed";
  } catch (err) {
    const detail = (err as Error).message;
    failures.push({
      ns,
      key,
      relPath: LEDGER_REL_PATH,
      kind: "transfer",
      detail,
    });
    console.error(
      `[S3] push ${ns}: checksum ledger NOT published (${detail}) — the namespace is restorable but its restore cannot be verified`,
    );
  }

  /**
   * S3-SYNC-STOPPED-001: record WHEN this host last completed a CLEAN push.
   *
   * `lastSyncAt` in the sync manifest cannot answer that — the pull writes the
   * same field, so after a restore the host looks freshly pushed. This record
   * advances only on a clean pass (every planned object uploaded and the
   * checksum ledger published); a dirty pass records the attempt and keeps the
   * previous clean time, which is exactly what "how stale is the mirror" means.
   */
  signal?.throwIfAborted();
  const pushOutcome: PushOutcome = failures.length > 0 ? "failed" : ledgerComplete ? "success" : "incomplete";
  const clean = pushOutcome === "success";
  const attemptedAt = new Date().toISOString();
  const previousPush = loadPushState(namespacesPath, ns);
  savePushState(namespacesPath, {
    version: 1,
    ns,
    lastPushAt: clean ? attemptedAt : (previousPush?.lastPushAt ?? null),
    lastPushAttemptAt: attemptedAt,
    lastPushOk: clean,
    outcome: pushOutcome,
    runId,
    uploaded,
    skipped: deltas.skipped,
    failedUploads,
    failures: failures.length - failedUploads,
    ledgerComplete: checksumLedger === "pushed" ? ledgerComplete : (previousPush?.ledgerComplete ?? null),
  });

  /**
   * S3-READ-AMPLIFICATION-002: the bounded remote prune runs AFTER the push's
   * own artifacts are published (ledger + push state), so the fresh listing
   * sees the complete prefix and the .s3state exclusions hold. The plan is
   * guarded by the fresh walk taken inside the prune itself, so even files
   * whose upload FAILED this pass (present locally, absent in syncedFiles)
   * can never be deletion candidates.
   */
  let prune: PruneOutcome | undefined;
  if (pruneOpts?.pruneRemote === true) {
    prune = await pruneRemoteAfterPush(
      cfg,
      ns,
      client,
      nsDir,
      pruneOpts,
      signal,
      hooks,
    );
    if (prune.dryRun) {
      console.log(
        `[S3] prune ${ns}: DRY-RUN — ${prune.plan.objects.length} remote object(s) absent from the fresh local manifest (${prune.plan.totalBytes} bytes) would be deleted; nothing was deleted. Re-run with --yes --requested-by=<who>.`,
      );
    } else if (prune.refused) {
      console.error(`[S3] prune ${ns}: REFUSED — ${prune.reason}`);
    } else {
      console.log(
        `[S3] prune ${ns}: deleted=${prune.deleted} failed=${prune.failed} (${prune.plan.totalBytes} bytes reclaimed, plan guarded by a fresh local manifest of ${prune.plan.freshLocalObjects} file(s))`,
      );
    }
  }

  return {
    ns,
    direction: "push",
    uploaded,
    downloaded: 0,
    skipped: deltas.skipped,
    durationMs: Date.now() - start,
    verified: 0,
    unverified: 0,
    unverifiedKeys: [],
    failed: failures.length,
    failures,
    checksumLedger,
    pushOutcome,
    unbacked: unbackedPaths.length,
    ...(prune !== undefined ? { prune } : {}),
  };
}

/**
 * S3-PULL-INTEGRITY-001: per-object messages are throttled. A bulk corruption
 * (or a large pre-ledger restore) can touch hundreds of thousands of objects;
 * one line each would bury the summary that says what happened. The COUNTS in
 * SyncStats are never throttled — only the printed lines.
 */
const MAX_OBJECT_LINES = 20;
let objectFailureLines = 0;
let objectUnverifiedLines = 0;

function logObjectFailure(message: string): void {
  objectFailureLines += 1;
  if (objectFailureLines <= MAX_OBJECT_LINES) {
    console.error(`[S3] pull ${message}`);
    if (objectFailureLines === MAX_OBJECT_LINES) {
      console.error(
        `[S3] pull: further per-object failure lines suppressed after ${MAX_OBJECT_LINES}; the summary counts and the full failure list are authoritative`,
      );
    }
  }
}

function logObjectUnverified(message: string): void {
  objectUnverifiedLines += 1;
  if (objectUnverifiedLines <= MAX_OBJECT_LINES) {
    console.warn(`[S3] pull ${message}`);
    if (objectUnverifiedLines === MAX_OBJECT_LINES) {
      console.warn(
        `[S3] pull: further per-object unverified lines suppressed after ${MAX_OBJECT_LINES}; the summary count is authoritative`,
      );
    }
  }
}

/** Reset the throttles (tests run many pulls in one process). */
export function resetPullLogThrottle(): void {
  objectFailureLines = 0;
  objectUnverifiedLines = 0;
}

/**
 * Pull-time history options (S3-DR-HISTORY-001).
 *
 * `withHistory` restores the namespace's git history from the bundle layer
 * after the data download; when the layer has no refs the pull REFUSES
 * (loudly, naming the absent prefix) instead of producing a silent
 * history-less tree. Without the flag the pull stays data-only but reports
 * how many commits the restore is discarding when the layer holds history
 * the local tree does not.
 */
export interface PullHistoryOptions {
  withHistory?: boolean;
}

/**
 * Pull a single namespace's missing/changed files from S3.
 *
 * S3-GIT-008: the delta decision carries content identity, so a same-length
 * remote update is repaired instead of being silently equated with the
 * (possibly corrupted) local copy. The saved manifest records the sha256 of
 * the bytes actually on disk after the pull.
 */
export async function pullNamespace(
  cfg: S3Config,
  ns: string,
  namespacesPath: string,
  signal?: AbortSignal,
  hooks?: SyncHooks,
  historyOpts?: PullHistoryOptions,
): Promise<SyncStats> {
  const start = Date.now();
  // Each pull gets its own throttle window (the counters are module-global so
  // the parallel pool can share them; a long-lived daemon must not run out).
  resetPullLogThrottle();
  const { buildClient, listRemoteObjects, getObject } = await loadClient();
  const client = buildClient(cfg);
  const nsDir = namespacePath(namespacesPath, ns);
  const prefix = `${cfg.prefix}/${ns}/`;

  // S3-DR-HISTORY-001 (AC2) — preflight refusal. --with-history over an
  // absent history layer is a LOUD failure naming the layer prefix, decided
  // BEFORE any byte is restored: a refusal cannot leave a "restored" tree
  // that quietly lost every commit.
  if (historyOpts?.withHistory === true) {
    const historyRefs = await listRemoteGitHistory(client, cfg, ns, signal);
    if (historyRefs.length === 0) {
      throw new Error(historyLayerAbsentMessage(cfg, ns));
    }
  }

  const [local, remote, manifest, ledger] = await Promise.all([
    Promise.resolve(walkLocal(nsDir)),
    listRemoteObjects(client, cfg.bucket, prefix, signal),
    // S3-GIT-008: the pull comparison needs the previously recorded ETags
    // (version tokens) to prove which remote objects are untouched.
    Promise.resolve(loadManifest(namespacesPath, ns)),
    // S3-PULL-INTEGRITY-001: the published identity record is the authority a
    // fresh machine otherwise lacks. Missing ledger = restore unverified (and
    // said so); unreadable ledger = same, but loudly.
    (async (): Promise<ChecksumLedger | null> => {
      const key = ledgerKey(cfg, ns);
      let raw: Buffer;
      try {
        raw = await getObject(client, cfg.bucket, key, signal);
      } catch (err) {
        const message = (err as Error).message;
        const missing = /\b(NoSuchKey|not exist|NotFound|404)\b/i.test(message);
        if (!missing) {
          console.warn(
            `[S3] pull ${ns}: checksum ledger unreadable (${message}) — downloaded bytes cannot be verified against our own record`,
          );
        }
        return null;
      }
      const parsed = parseLedger(raw, ns);
      if (!parsed) {
        console.error(
          `[S3] pull ${ns}: checksum ledger at ${key} is not a usable ledger (${raw.length} bytes) — downloaded bytes cannot be verified against our own record`,
        );
      }
      return parsed;
    })(),
  ]);
  const contents = readLocalContents(nsDir, local);
  const deltas = computeDeltas(cfg, ns, local, remote, manifest, contents);
  /**
   * S3-PULL-MANIFEST-GUARD-001 — both staleness gates below are gated on a
   * readable local sync record (`if (manifest && ...)` / `manifest ? ... :
   * []`). loadManifest collapses three different states into `null`: no file
   * (a legitimate fresh state), a torn/corrupt file, an unusable one. A null
   * manifest silently DISARMS both gates and hands the decision to the ETag
   * tier, where a locally appended, newer JSONL (different md5 than the
   * older remote object) classifies as "transfer" and is overwritten —
   * silent data loss with exit 0. A torn manifest is exactly what a crash
   * mid-write used to produce (saveManifest was a bare writeFileSync), so
   * the pull refuses up front instead:
   *
   *   corrupt — the file exists but is not a usable manifest: hard refusal
   *             naming the path, never falls through to the ETag tier.
   *   missing — no record at all. An empty tree is the normal first-pull and
   *             still restores (a restore must work on a machine that has
   *             nothing). A tree that HOLDS syncable data has no way to
   *             prove the mirror is not older than it, so it refuses like
   *             the staleness gates do.
   *
   * No override flag: this follows the S3-SYNC-STOPPED-001 precedent of
   * "observable, refusing" — the CLI's only --yes conventions guard
   * destructive verbs (clear, ghosts --sweep), and every way out here
   * (fresh-restore from an empty tree, re-establishing the manifest with a
   * push) is an explicit operator action in either direction.
   */
  const manifestState = readManifestState(namespacesPath, ns);
  const manifestGuardFailures: SyncFailure[] = [];
  if (manifestState.status === "corrupt") {
    const manifestFile = manifestFilePath(namespacesPath, ns);
    const detail = `sync manifest at ${manifestFile} is corrupt (${manifestState.error}) — it is the staleness guard for this tree, and without it a pull would decide by ETag alone and could overwrite newer local files with an older remote object; nothing was downloaded or overwritten`;
    console.error(
      `[S3] pull ${ns}: REFUSED — ${detail}. Restore the manifest file; or, if THIS tree is the one you want to keep, run \`s3 sync ${ns} push\` to re-establish the manifest; or, if the mirror is the authority, move the local namespace dir aside and pull into an empty tree.`,
    );
    manifestGuardFailures.push({
      ns,
      key: manifestFile,
      relPath: manifestFile,
      kind: "stale",
      detail,
    });
  } else if (manifestState.status === "missing" && local.size > 0) {
    const manifestFile = manifestFilePath(namespacesPath, ns);
    const detail = `sync manifest at ${manifestFile} is MISSING while ${local.size} local synced file(s) exist under ${nsDir} — the manifest is the staleness guard, and without it a pull would decide by ETag alone and could overwrite newer local files with an older remote object; nothing was downloaded or overwritten`;
    console.error(
      `[S3] pull ${ns}: REFUSED — ${detail}. To restore from the mirror, move the local namespace dir aside (or delete it) so the tree is empty and pull again; to keep this tree, run \`s3 sync ${ns} push\` first to re-establish the manifest.`,
    );
    manifestGuardFailures.push({
      ns,
      key: manifestFile,
      relPath: manifestFile,
      kind: "stale",
      detail,
    });
  }
  if (manifestGuardFailures.length > 0) {
    // Terminal pre-flight verdict, same shape as the staleness refusal below:
    // no download, no plan hook, no manifest refresh (a refused pull must not
    // record the local tree as synced — or rewrite the corrupt file itself).
    return {
      ns,
      direction: "pull",
      uploaded: 0,
      downloaded: 0,
      skipped: deltas.skipped,
      durationMs: Date.now() - start,
      verified: 0,
      unverified: 0,
      unverifiedKeys: [],
      failed: manifestGuardFailures.length,
      failures: manifestGuardFailures,
      checksumLedger: ledger ? "present" : "absent",
    };
  }
  /**
   * S3-PULL-COMPLETENESS-001: everything above verifies bytes that ARRIVE. A
   * path whose object was deleted (or never landed) remotely produces no
   * download, so the loop below never sees it and the pull used to report
   * success over an incomplete backup. The published ledger names every path
   * that is supposed to exist, so completeness is decidable here: ledger path
   * with no object in the remote listing = failure, named, exit nonzero.
   *
   * No ledger = nothing to compare. The pull then restores what the listing
   * offers and says plainly that it cannot claim completeness (the ledger is
   * engine metadata, never a data file, so it is excluded from the comparison).
   */
  const missingFromRemote: string[] = ledger
    ? Object.keys(ledger.files)
        .filter((rel) => rel !== LEDGER_REL_PATH && !remote.has(`${prefix}${rel}`))
        .sort()
    : [];
  if (ledger && ledger.complete === undefined) {
    console.warn(`[S3] pull ${ns}: legacy checksum ledger — push completeness is unknown; this pull CANNOT claim completeness.`);
  }
  if (!ledger) {
    console.warn(
      `[S3] pull ${ns}: no usable checksum ledger — the remote listing is the only evidence available, so this pull CANNOT claim completeness (a remote object that is absent is indistinguishable from one that was never pushed). Re-push the namespace to publish one.`,
    );
  }
  /**
   * S3-SYNC-STOPPED-001 (AC3) — a mirror OLDER than this tree is not a source,
   * and a pull that restores from it while reporting success is worse than one
   * that refuses: on 2026-11-05 `pull hermes` into an empty tree printed
   * "downloaded=6 skipped=0" and exited 0 while the live namespace held 8
   * files / 118 records written after the mirror's last push.
   *
   * Completeness as shipped (S3-PULL-COMPLETENESS-001) verified the ledger's
   * paths against the remote listing — but the ledger is published by the same
   * push, so a stale mirror always agrees with itself. The only evidence that
   * is not self-referential is the LOCAL tree, and here it is:
   *
   *   stale     — a local syncable file was written AFTER the last sync
   *               (manifest.lastSyncAt, or the published ledger's generatedAt
   *               on a host with no manifest). Those bytes are in no push, so
   *               a restore from this mirror cannot contain them.
   *   unpushed  — a local syncable path has no object in the remote listing at
   *               all. Nothing to verify and nothing to download; the file is
   *               local-only, which is what "the backup is behind" looks like.
   *
   * Both are pre-flight: when either fires nothing is downloaded and no
   * manifest is re-blessed, so a refused pull cannot itself look like a sync.
   */
  const MAX_STALE_NAMED = 20;
  const stalenessFailures: SyncFailure[] = [];
  const markerIso = manifest?.lastSyncAt ?? null;
  const markerMs = markerIso ? Date.parse(markerIso) : NaN;
  // GATED ON A LOCAL SYNC RECORD. Without a manifest this tree has no claim
  // about what the mirror should contain — that is the fresh-machine restore,
  // where local files are whatever the operator happened to have and the pull
  // is the authority. With a manifest the tree DOES know its last sync, so a
  // file newer than it, or absent remotely, is a named gap.
  if (manifest && Number.isFinite(markerMs)) {
    // Same millisecond-resolution rule as freshness.ts: a file written in the
    // same ms as the marker is not evidence of drift.
    const newer = [...local.entries()]
      .filter(([, f]) => Math.floor(f.mtimeMs) > markerMs)
      .map(([rel]) => rel)
      .sort();
    for (const relPath of newer.slice(0, MAX_STALE_NAMED)) {
      stalenessFailures.push({
        ns,
        key: `${prefix}${relPath}`,
        relPath,
        kind: "stale",
        detail: `written locally after the last sync (${markerIso}) — this mirror cannot contain it, so a restore from it would lose this file; nothing was written`,
      });
    }
    if (newer.length > MAX_STALE_NAMED) {
      stalenessFailures.push({
        ns,
        key: `${prefix}${newer[MAX_STALE_NAMED]}`,
        relPath: newer[MAX_STALE_NAMED],
        kind: "stale",
        detail: `${newer.length - MAX_STALE_NAMED} further local file(s) are newer than the last sync (${markerIso}); push first, then pull`,
      });
    }
  }
  const localOnly = manifest
    ? [...local.keys()]
        .filter((rel) => !remote.has(`${prefix}${rel}`))
        .sort()
    : [];
  for (const relPath of localOnly.slice(0, MAX_STALE_NAMED)) {
    stalenessFailures.push({
      ns,
      key: `${prefix}${relPath}`,
      relPath,
      kind: "unpushed",
      detail: `exists locally but has NO object in the remote listing — the mirror does not contain this file (never pushed, or the push has not reached it)`,
    });
  }
  if (localOnly.length > MAX_STALE_NAMED) {
    stalenessFailures.push({
      ns,
      key: `${prefix}${localOnly[MAX_STALE_NAMED]}`,
      relPath: localOnly[MAX_STALE_NAMED],
      kind: "unpushed",
      detail: `${localOnly.length - MAX_STALE_NAMED} further local path(s) are absent from the remote listing; push first, then pull`,
    });
  }
  const blockedByStaleness = stalenessFailures.length > 0;
  if (blockedByStaleness) {
    console.error(
      `[S3] pull ${ns}: REFUSED — the mirror is older than this tree (${stalenessFailures.length} local path(s) not represented remotely). Nothing was downloaded or overwritten; push first. Use \`s3 sync ${ns} push\` to close the gap.`,
    );
    for (const failure of stalenessFailures) {
      logObjectFailure(
        `${ns}/${failure.relPath} NOT RESTORED (${failure.kind}): ${failure.detail} [key ${failure.key}]`,
      );
    }
  }
  let downloaded = 0;
  /** relPaths whose bytes were written to disk this pass. */
  const repaired = new Set<string>();

  const toDownload = deltas.toDownload;
  hooks?.plan?.(toDownload.length);
  // S3-PULL-INTEGRITY-001: counters the caller can act on. A pull used to
  // report only `downloaded`, so a rejected/corrupt object was invisible in
  // the summary and the CLI said "0 failed".
  const failures: SyncFailure[] = [...stalenessFailures];
  if (ledger?.complete === false) {
    const paths = ledger.unbackedPaths!.length ? ledger.unbackedPaths! : [LEDGER_REL_PATH];
    for (const relPath of paths) {
      const detail = "published checksum ledger marks this backup incomplete; planned path was not backed up";
      failures.push({ ns, key: `${prefix}${relPath}`, relPath, kind: "missing", detail });
      logObjectFailure(`${ns}/${relPath} FAILED (missing): ${detail}`);
    }
  }
  const unverifiedKeys: string[] = [];
  let verified = 0;
  let unverified = 0;

  // S3-PULL-COMPLETENESS-001: the ledger knows the paths; the listing knows the
  // objects. A path in the first and not the second is a failure of the restore,
  // not a warning — and it is decided BEFORE any byte is written, so a missing
  // object can never be confused with a repair.
  for (const relPath of missingFromRemote) {
    const entry = ledger!.files[relPath];
    failures.push({
      ns,
      key: `${prefix}${relPath}`,
      relPath,
      kind: "missing",
      detail: `listed in the published checksum ledger (${entry.size} bytes, sha256 ${entry.sha256.slice(0, 12)}…) but ABSENT from the remote listing — the published backup is incomplete; nothing local was written or deleted`,
    });
    logObjectFailure(
      `${ns}/${relPath} FAILED (missing): in the checksum ledger but not in the remote listing [key ${prefix}${relPath}]`,
    );
  }

  if (blockedByStaleness) {
    // Refusal is a terminal pre-flight verdict: no download, no manifest
    // refresh (a refused pull must not record the local tree as synced).
    return {
      ns,
      direction: "pull",
      uploaded: 0,
      downloaded: 0,
      skipped: deltas.skipped,
      durationMs: Date.now() - start,
      verified: 0,
      unverified: 0,
      unverifiedKeys: [],
      failed: failures.length,
      failures,
      checksumLedger: ledger ? "present" : "absent",
    };
  }

  await runPool(
    toDownload,
    syncConcurrency(),
    async (item) => {
      let body: Buffer;
      try {
        body = await getObject(client, cfg.bucket, item.key, signal);
      } catch (err) {
        const detail = (err as Error).message;
        failures.push({
          ns,
          key: item.key,
          relPath: item.relPath,
          kind: "transfer",
          detail,
        });
        logObjectFailure(
          `${ns}/${item.relPath} FAILED (transfer): ${detail} [key ${item.key}]`,
        );
        return;
      }

      // Verify BEFORE the write: the point of the check is that corrupt bytes
      // never reach the restored tree, so there is nothing to clean up after a
      // rejection and no window in which a reader sees them.
      const prev = manifest?.files?.[item.relPath];
      const ledgerEntry = ledger?.files?.[item.relPath];
      const verdict = verifyDownloadedObject(body, {
        etag: remote.get(item.key)?.etag,
        size: remote.get(item.key)?.size ?? item.size,
        ...(ledgerEntry?.sha256 !== undefined
          ? { ledgerSha256: ledgerEntry.sha256 }
          : {}),
        ...(prev?.sha256 !== undefined ? { manifestSha256: prev.sha256 } : {}),
        ...(prev?.etag !== undefined ? { manifestEtag: prev.etag } : {}),
      });

      if (verdict.kind === "mismatch") {
        failures.push({
          ns,
          key: item.key,
          relPath: item.relPath,
          kind: "verification",
          detail: `${verdict.evidence}: ${verdict.detail}`,
        });
        const existing = fs.existsSync(path.join(nsDir, item.relPath))
          ? " (existing local file left untouched)"
          : "";
        logObjectFailure(
          `${ns}/${item.relPath} FAILED (integrity): ${verdict.evidence}: ${verdict.detail} — corrupt bytes NOT written${existing} [key ${item.key}]`,
        );
        return;
      }

      const dest = path.join(nsDir, item.relPath);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, body);
      downloaded++;
      repaired.add(item.relPath);
      if (verdict.kind === "verified") {
        verified++;
      } else {
        unverified++;
        unverifiedKeys.push(item.key);
        logObjectUnverified(
          `${ns}/${item.relPath} restored UNVERIFIED: ${verdict.reason} [key ${item.key}]`,
        );
      }
    },
    (done) => hooks?.progress?.(done, toDownload.length),
  );

  if (failures.length > 0) {
    console.error(
      `[S3] pull ${ns}: ${failures.length} object(s) NOT restored (${downloaded} restored, ${verified} verified, ${unverified} unverified)`,
    );
  }
  if (unverified > 0) {
    console.warn(
      `[S3] pull ${ns}: ${unverified} object(s) restored with NO checksum evidence (fresh machine / multipart ETag / legacy record) — bytes are trusted, not proven`,
    );
  }

  /**
   * S3-DR-HISTORY-001 — the git-history half of the restore, decided AFTER
   * the data is on disk (the data half is unchanged; .git never ships
   * through the delta layer).
   *
   *   --with-history → fetch the bundle layer into nsDir so restored HEAD
   *                    equals the remote tip (AC1).
   *   no flag        → if the layer holds refs the local tree does not sit
   *                    at, SAY what the restore is discarding, in commits
   *                    (AC3) — silent history loss is the defect this row
   *                    exists to close.
   */
  if (historyOpts?.withHistory === true) {
    const restored = await restoreGitHistory(client, cfg, ns, nsDir, signal);
    console.log(
      `[S3] pull ${ns}: git history restored from s3://${cfg.bucket}/${gitHistoryLayerPrefix(cfg, ns)} — ` +
        `${restored.refs.length} ref(s), HEAD ${restored.headRef} at ${restored.headSha?.slice(0, 12)} (${restored.commits} commit(s))`,
    );
  } else {
    // The listing is cheap (one LIST); only a layer that actually holds
    // refs the local tree lacks triggers the commit-count measurement.
    let historyRefs: GitHistoryRef[] = [];
    try {
      historyRefs = await listRemoteGitHistory(client, cfg, ns, signal);
    } catch (err) {
      console.warn(
        `[S3] pull ${ns}: git-history listing failed (${(err as Error).message}) — the discard report is skipped; the restored data is unaffected`,
      );
    }
    if (
      historyRefs.length > 0 &&
      !(await localHistoryAtRemoteTips(nsDir, historyRefs))
    ) {
      let commits = 0;
      try {
        commits = await countRemoteHistoryCommits(
          client, cfg, historyRefs, signal,
        );
      } catch (err) {
        console.warn(
          `[S3] pull ${ns}: could not measure the git history being discarded (${(err as Error).message})`,
        );
      }
      const tips = historyRefs.map((r) => `${r.ref}@${r.tipSha.slice(0, 12)}`).join(", ");
      console.log(
        `[S3] pull ${ns}: discarding git history — s3://${cfg.bucket}/${gitHistoryLayerPrefix(cfg, ns)} holds ` +
          `${commits} commit(s) across ${historyRefs.length} ref(s) (${tips}) that this restored tree does not have. ` +
          `Rerun with --with-history to restore them.`,
      );
    }
  }

  /**
   * S3-GIT-008 manifest refresh. The saved manifest now carries content
   * identity (sha256 of the bytes actually on disk — including every
   * repaired file) plus, per remote object, the ETag OBSERVED AT LIST TIME
   * for the bytes we just verified. A file whose download FAILED this pass
   * keeps its PREVIOUS manifest entry verbatim (or stays absent) — never
   * marked synced against bytes we could not obtain.
   */
  const fresh = walkLocal(nsDir);
  const freshContents = readLocalContents(nsDir, fresh);
  const files: Record<string, FileMeta> = {};
  // S3-PULL-INTEGRITY-001: a path whose object we REFUSED must not be
  // re-identified from whatever local bytes happen to be on disk — that would
  // bless corrupt content as synced and let a later pass skip the repair.
  const rejected = new Set(failures.map((f) => f.relPath));
  for (const [relPath, f] of fresh) {
    const bytes = freshContents.get(relPath);
    const key = `${prefix}${relPath}`;
    const listedEtag = remote.get(key)?.etag;
    const prev = manifest?.files?.[relPath];
    if (rejected.has(relPath)) {
      if (prev) files[relPath] = prev;
      continue;
    }
    files[relPath] = {
      size: f.size,
      mtimeMs: f.mtimeMs,
      ...(bytes ? { sha256: sha256Hex(bytes) } : {}),
      // For repaired files the listed ETag corresponds to the (freshly
      // verified) remote bytes. For untouched files keep the previously
      // recorded token; for files that FAILED to download the stale listed
      // ETag must NOT be adopted — keep the previous entry's token so the
      // next pass re-examines the object.
      ...(repaired.has(relPath)
        ? listedEtag
          ? { etag: listedEtag }
          : {}
        : prev?.etag !== undefined
          ? { etag: prev.etag }
          : {}),
    };
  }
  saveManifest(makeManifest(ns, files), namespacesPath);

  return {
    ns,
    direction: "pull",
    uploaded: 0,
    downloaded,
    skipped: deltas.skipped,
    durationMs: Date.now() - start,
    verified,
    unverified,
    unverifiedKeys,
    failed: failures.length,
    failures,
    checksumLedger: ledger ? "present" : "absent",
  };
}

/**
 * No-progress window (seconds) for ONE namespace. Default 300s; override with
 * S3_SYNC_NAMESPACE_DEADLINE_S. S3-GIT-007: a namespace whose push/pull never
 * resolves (e.g. an SDK call stuck in epoll) used to hang the whole sync-all
 * pass until the cron watchdog killed the process ~2h later, then the next
 * run cleared the stale lock and repeated the hang.
 *
 * S3-DEADLINE-001: this value is the STALL window and the deadline FLOOR, not
 * a total wall-clock cap. Used as a cap it was arithmetically impossible for
 * any namespace above ~560 objects (300s / 0.53 s per object measured against
 * Hetzner hel1) to ever complete — six live namespaces are far above that, so
 * "backed up nightly" was false for all of them. What a watchdog actually has
 * to catch is a run that stopped making progress, so the stall window is
 * re-armed on every completed object and the total allowance is derived from
 * the work (`syncDeadlineBudgetSeconds`).
 */
export function namespaceDeadlineSeconds(): number {
  const raw = process.env.S3_SYNC_NAMESPACE_DEADLINE_S;
  const parsed = raw ? Number(raw) : NaN;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 300;
}

/**
 * Measured serial transfer cost against Hetzner hel1 from one vCPU
 * (BACKUP-RESTORE-PROOF-001, 2026-11-05): 0.535 s/object push, 0.449 s/object
 * pull. The deadline budget is derived from this, so it scales with the work
 * instead of assuming every namespace looks like the one that was measured.
 */
export const MEASURED_SECONDS_PER_OBJECT = 0.53;

/**
 * Headroom over the measured cost. A restore over a slower link (a fresh
 * machine on hotel wifi) is a legitimate slow run, not a stuck one; 3x still
 * bounds a pathological namespace to hours, and the stall watchdog — not this
 * budget — is what catches a hang.
 */
const DEADLINE_BUDGET_HEADROOM = 3;

/**
 * Total per-namespace allowance (seconds) for a transfer of `workItems`
 * objects: the stall window as a floor plus the measured cost of the work,
 * with headroom. `scheduler` (258,672 syncable objects) therefore gets
 * ~114h instead of 300s; `chat-archive` (617) gets ~1,281s.
 */
export function syncDeadlineBudgetSeconds(
  workItems: number,
  stallSeconds: number = namespaceDeadlineSeconds(),
): number {
  const items = Number.isFinite(workItems) && workItems > 0 ? workItems : 0;
  return Math.max(
    stallSeconds,
    Math.ceil(stallSeconds + items * MEASURED_SECONDS_PER_OBJECT * DEADLINE_BUDGET_HEADROOM),
  );
}

/**
 * Objects transferred in parallel. The engine was strictly sequential, which
 * made the per-object latency the whole RTO: 8 sockets turns chat-archive's
 * 4.6 min restore into ~1 min on the same link. Override with
 * S3_SYNC_CONCURRENCY (clamped 1..32, default 8).
 */
export function syncConcurrency(): number {
  const raw = process.env.S3_SYNC_CONCURRENCY;
  const parsed = raw ? Number(raw) : NaN;
  if (!Number.isFinite(parsed) || parsed < 1) return 8;
  return Math.min(32, Math.floor(parsed));
}

/**
 * The two conditions a per-namespace watchdog has to enforce, tracked
 * separately because they mean different things:
 *  - STALL: nothing completed for `stallSeconds` → the transfer is stuck
 *    (S3-GIT-007's epoll hang, a black-holed endpoint). Aborts fast.
 *  - BUDGET: total elapsed exceeded the work-derived allowance → the run is
 *    progressing absurdly slowly. Aborts, but only after a compute-derived
 *    window, so it can no longer kill an honest large namespace.
 *
 * Both abort the in-flight SDK calls before the lock is released, and both
 * name the namespace and the progress made, because "sync deadline exceeded
 * after 300s" without a namespace is not an actionable error.
 */
export class NamespaceDeadline {
  /** The stall window timer — re-armed on every completed object. */
  private stallTimer: NodeJS.Timeout | undefined;
  /** The work-derived total allowance timer — armed once, never re-armed. */
  private budgetTimer: NodeJS.Timeout | undefined;
  private settled = false;
  private rejectFn!: (err: Error) => void;
  private total = 0;
  private done = 0;
  private startedAt = Date.now();
  /** Aborted when either condition fires, so the SDK cancels in-flight I/O. */
  readonly controller = new AbortController();
  /** Rejects (never resolves) when the namespace is out of time. */
  readonly failure: Promise<never>;

  constructor(
    private readonly ns: string,
    private readonly stallSeconds: number = namespaceDeadlineSeconds(),
    private readonly onTimeout: (seconds: number) => void = () => undefined,
  ) {
    this.failure = new Promise<never>((_, reject) => {
      this.rejectFn = reject;
    });
    this.armStall();
  }

  /** The number of objects to transfer is known — start the budget clock. */
  plan(total: number): void {
    if (this.settled) return;
    this.total = total;
    // S3-READ-AMPLIFICATION-002: plan() may be called again when more work is
    // discovered after the transfers (the post-push prune's deletion plan).
    // Re-arm cleanly — the previous budget timer must not survive to fire on
    // a total that no longer describes the remaining work.
    if (this.budgetTimer) clearTimeout(this.budgetTimer);
    const budget = syncDeadlineBudgetSeconds(total, this.stallSeconds);
    this.budgetTimer = this.arm(
      setTimeout(() => {
        this.fire(budget, `budget ${budget}s exhausted; ${this.done}/${this.total} objects`);
      }, budget * 1000),
    );
  }

  /** One object finished (success or failure) — the transfer is alive. */
  progress(done: number, total?: number): void {
    if (this.settled) return;
    this.done = done;
    if (total !== undefined) this.total = total;
    this.armStall();
  }

  /** Stop the clocks. Call from a `finally` — a late fire must be a no-op. */
  dispose(): void {
    this.settled = true;
    if (this.stallTimer) clearTimeout(this.stallTimer);
    if (this.budgetTimer) clearTimeout(this.budgetTimer);
    this.stallTimer = undefined;
    this.budgetTimer = undefined;
  }

  private armStall(): void {
    if (this.stallTimer) clearTimeout(this.stallTimer);
    this.stallTimer = this.arm(
      setTimeout(() => {
        this.fire(
          this.stallSeconds,
          `no progress for ${this.stallSeconds}s; ${this.done}/${this.total} objects transferred, ${Math.round((Date.now() - this.startedAt) / 1000)}s elapsed`,
        );
      }, this.stallSeconds * 1000),
    );
  }

  private arm(t: NodeJS.Timeout): NodeJS.Timeout {
    t.unref(); // don't hold the process open
    return t;
  }

  private fire(seconds: number, detail: string): void {
    if (this.settled) return;
    this.settled = true;
    if (this.stallTimer) clearTimeout(this.stallTimer);
    if (this.budgetTimer) clearTimeout(this.budgetTimer);
    this.stallTimer = undefined;
    this.budgetTimer = undefined;
    this.controller.abort(); // cancel in-flight SDK calls
    this.onTimeout(seconds);
    this.rejectFn(
      new Error(`sync deadline exceeded after ${seconds}s for namespace ${this.ns} (${detail})`),
    );
  }
}

/**
 * Hooks the engine reports its plan and its progress through. The deadline
 * needs the object count to derive a budget, and needs a heartbeat per object
 * to tell "slow" from "stuck".
 */
export interface SyncHooks {
  /** Number of objects this namespace will transfer. */
  plan?: (total: number) => void;
  /** Completed transfers so far (successes + failures). */
  progress?: (done: number, total: number) => void;
}

/**
 * Run `worker` over `items` with at most `limit` in flight, preserving the
 * per-item error isolation the sequential loops had (a worker failure is the
 * worker's own business). Progress is reported once per completed item.
 */
async function runPool<T>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<void>,
  onDone?: (done: number) => void,
): Promise<void> {
  const width = Math.max(1, Math.min(limit, items.length));
  let next = 0;
  let done = 0;
  const runners = Array.from({ length: width }, async () => {
    for (;;) {
      const index = next++;
      if (index >= items.length) return;
      try {
        await worker(items[index]);
      } finally {
        done++;
        onDone?.(done);
      }
    }
  });
  await Promise.all(runners);
}

/** Sync one namespace in the given direction (guarded by config + lock). */
export async function syncNamespace(
  cfg: S3Config,
  ns: string,
  namespacesPath: string,
  direction: "push" | "pull" = "push",
  historyOpts?: PullHistoryOptions,
  pruneOpts?: PruneOptions,
  runId?: string,
): Promise<SyncStats | null> {
  if (!cfg.enabled) {
    console.warn("[S3] sync skipped: s3.enabled is false");
    return null;
  }
  const nsDir = namespacePath(namespacesPath, ns);
  if (!fs.existsSync(nsDir)) {
    // Pull BOOTSTRAPS a namespace missing locally (fresh-machine DR restore
    // — DF-0925-07): the remote prefix is the source of truth, so the dir is
    // created and the pull proceeds. Push keeps the hard throw — there is
    // nothing local to push. Bootstrap is a DATA restore only: it never
    // touches the config namespaceMappings registry, and the pulled namespace
    // arrives without git history (see README "Fresh-machine DR restore").
    if (direction === "push") {
      throw new Error(`Namespace not found: ${ns}`);
    }
    fs.mkdirSync(nsDir, { recursive: true });
  }
  const lock = acquireLock(namespacesPath);
  if (!lock) {
    throw new Error("[S3] another sync is in progress (lock held)");
  }
  // S3-DEADLINE-001: the watchdog's signal is threaded through to every SDK
  // call so a timeout cancels the in-flight I/O before the lock is released
  // (S3-GIT-007), and the engine reports its plan + per-object progress back
  // so the stall window measures "stopped moving" instead of wall clock.
  const deadline = new NamespaceDeadline(ns, namespaceDeadlineSeconds(), (s) => {
    console.warn(`[S3] sync ${ns} timed out after ${s}s (S3-GIT-007)`);
  });
  try {
    const hooks: SyncHooks = {
      plan: (total) => deadline.plan(total),
      progress: (done, total) => deadline.progress(done, total),
    };
    const innerPromise =
      direction === "push"
        ? pushNamespace(
            cfg,
            ns,
            namespacesPath,
            deadline.controller.signal,
            hooks,
            historyOpts,
            pruneOpts,
            runId,
          )
        : pullNamespace(cfg, ns, namespacesPath, deadline.controller.signal, hooks, historyOpts);
    // Losing the race means the transfer is being aborted; its own rejection
    // must not surface as an unhandled rejection.
    innerPromise.catch(() => undefined);
    return await Promise.race([innerPromise, deadline.failure]);
  } finally {
    deadline.dispose();
    releaseLock(lock);
  }
}

/**
 * Aggregate outcome of one `sync all` pass (S3-CLI-001).
 *
 * A per-namespace failure used to be swallowed by the loop (one `console.warn`)
 * while the pass still returned its successes, so the CLI printed "complete"
 * and exited 0 after a partial push/pull. The aggregate makes the failure count
 * a first-class result: callers can report it and exit nonzero.
 *
 * `attempted` partitions into successful, incomplete and failed namespaces.
 * A returned stats object is not proof of a successful push.
 */
export interface SyncAllResult {
  /** Per-namespace stats for the namespaces that completed (unchanged shape). */
  stats: SyncStats[];
  attempted: number;
  succeeded: number;
  failed: number;
  incomplete: number;
  incompleteNamespaces: { namespace: string; unbacked: number }[];
  runId?: string;
  failures: { namespace: string; error: string }[];
}

/**
 * Sync every namespace dir under namespacesPath and return the AGGREGATE
 * outcome — successes, failure count, and every per-namespace error.
 *
 * S3-CLI-001: failures are still non-fatal for the pass (one broken namespace
 * must not abort the rest), but they are now RETURNED instead of only warned,
 * so `s3 sync all` can exit nonzero. Callers that only need the stats can use
 * `syncAllNamespaces` (the stats-only wrapper).
 */
export async function syncAllNamespacesResult(
  cfg: S3Config,
  namespacesPath: string,
  direction: "push" | "pull" = "push",
  historyOpts?: PullHistoryOptions,
): Promise<SyncAllResult> {
  if (direction === "pull") return runSyncAll(cfg, namespacesPath, direction, historyOpts);
  if (!cfg.enabled) throw new Error("[S3] sync skipped: s3.enabled is false");
  // Separate from the transfer lock: one writer to last-push-run.json, even
  // between namespace transfers. Do not create a missing source tree.
  fs.statSync(namespacesPath);
  const release = await acquirePushRunLock(namespacesPath);
  if (!release) throw new Error("[S3] another sync all push is already running");
  try {
    return await runSyncAll(cfg, namespacesPath, direction, historyOpts, randomUUID());
  } finally {
    release();
  }
}

async function runSyncAll(
  cfg: S3Config,
  namespacesPath: string,
  direction: "push" | "pull",
  historyOpts?: PullHistoryOptions,
  runId?: string,
): Promise<SyncAllResult> {
  const stats: SyncStats[] = [];
  const failures: { namespace: string; error: string }[] = [];
  const incompleteNamespaces: SyncAllResult["incompleteNamespaces"] = [];
  /**
   * S3-SYNC-STOPPED-001: `sync all push` is the scheduled job, and a schedule
   * that dies leaves no trace unless the pass itself is a record. The start
   * record carries `finishedAt: null`; only a completed pass overwrites it, so
   * `s3 status` can say "started 3h ago and never finished" instead of showing
   * the last good run and implying health.
   */
  const runStartedAt = new Date().toISOString();
  const writeRun = (record: PushRunRecord): void => savePushRun(namespacesPath, record);
  if (direction === "push") {
    console.log(`[S3] sync all push run=${runId} started`);
    writeRun({
      version: 1,
      command: "sync all push",
      startedAt: runStartedAt,
      finishedAt: null,
      runId,
      outcome: "running",
      ok: null,
      attempted: null,
      succeeded: null,
      failed: null,
      incomplete: null,
      uploaded: null,
      error: null,
    });
  }
  let localEntries: string[] = [];
  try {
    localEntries = fs
      .readdirSync(namespacesPath, { withFileTypes: true })
      .filter((e) => e.isDirectory() && !e.name.startsWith("."))
      .map((e) => e.name);
  } catch (err) {
    // A missing namespaces ROOT is the fresh-machine restore case for pull
    // (syncNamespace bootstraps root + namespace via mkdir -p). Push has
    // nothing to push without a root — keep that failure loud (rethrow).
    if (direction === "push") {
      writeRun({
        version: 1, command: "sync all push", runId, startedAt: runStartedAt,
        finishedAt: new Date().toISOString(), outcome: "failed", ok: false,
        attempted: null, succeeded: null, incomplete: null, failed: null,
        uploaded: 0, error: String(err),
      });
      throw err;
    }
  }

  let nsList = localEntries;
  if (direction === "pull") {
    // Pull enumerates the REMOTE prefix (a fresh machine has no local dirs to
    // iterate — the old local-only walk reported "0 namespaces" while
    // restoring nothing) and unions with local ones so an `all pull` also
    // refreshes namespaces that exist on both sides.
    const { buildClient } = await loadClient();
    const client = buildClient(cfg);
    const remoteNames = await listRemoteNamespaces(client, cfg);
    nsList = [...new Set([...remoteNames, ...localEntries])].sort();
  }

  for (const ns of nsList) {
    try {
      const nsStats = await syncNamespace(cfg, ns, namespacesPath, direction, historyOpts, undefined, runId);
      if (nsStats) stats.push(nsStats);
      // S3-PULL-INTEGRITY-001: per-OBJECT restore failures are namespace
      // failures. Before this they only reached a console.warn inside
      // pullNamespace, so `sync all pull` counted the namespace as succeeded
      // and the CLI printed "0 failed" over a corrupt restore.
      // S3-SYNC-STOPPED-001: a scheduled pass is only auditable if it says
      // what each namespace did while it does it — the old summary printed one
      // line after the LAST namespace, so a run that spent an hour on the
      // first three looked identical to a hung one in the journal.
      if (nsStats && direction === "push") {
        console.log(
          `[S3] push ${ns}: run=${runId} outcome=${nsStats.pushOutcome} uploaded=${nsStats.uploaded} skipped=${nsStats.skipped} failed=${nsStats.failed} unbacked=${nsStats.unbacked} in ${nsStats.durationMs}ms`,
        );
      }
      if (nsStats && nsStats.failed > 0) {
        const first = nsStats.failures[0];
        failures.push({
          namespace: ns,
          error: `${nsStats.failed} object failure(s) on ${direction} — first: ${first.key} (${first.kind}: ${first.detail})`,
        });
      } else if (nsStats?.pushOutcome === "incomplete") {
        incompleteNamespaces.push({ namespace: ns, unbacked: nsStats.unbacked ?? 0 });
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      failures.push({ namespace: ns, error: message });
      console.warn(`[S3] sync ${ns} failed: ${message}${runId ? ` (run=${runId})` : ""}`);
    }
  }
  const result = {
    stats,
    attempted: nsList.length,
    succeeded: nsList.length - failures.length - incompleteNamespaces.length,
    failed: failures.length,
    incomplete: incompleteNamespaces.length,
    incompleteNamespaces,
    runId,
    failures,
  };
  if (direction === "push") {
    const outcome = result.failed > 0 || result.attempted === 0 ? "failed"
      : result.incomplete > 0 ? "incomplete" : "success";
    writeRun({
      version: 1,
      command: "sync all push",
      startedAt: runStartedAt,
      finishedAt: new Date().toISOString(),
      runId,
      outcome,
      ok: outcome === "success",
      attempted: result.attempted,
      succeeded: result.succeeded,
      failed: result.failed,
      incomplete: result.incomplete,
      uploaded: stats.reduce((acc, s) => acc + s.uploaded, 0),
      error: failures.length > 0 ? `${failures[0].namespace}: ${failures[0].error}`
        : result.incomplete > 0 ? `${result.incomplete} namespace(s) have unbacked paths`
        : result.attempted === 0 ? "No namespaces to push" : null,
    });
    console.log(`[S3] sync all push run=${runId} outcome=${outcome}`);
  }
  return result;
}

/**
 * Sync every namespace dir under namespacesPath — stats-only view.
 *
 * Kept for existing callers/tests that only consume the per-namespace stats;
 * new code that must react to failures should use `syncAllNamespacesResult`.
 */
export async function syncAllNamespaces(
  cfg: S3Config,
  namespacesPath: string,
  direction: "push" | "pull" = "push",
  historyOpts?: PullHistoryOptions,
): Promise<SyncStats[]> {
  return (
    await syncAllNamespacesResult(cfg, namespacesPath, direction, historyOpts)
  ).stats;
}
