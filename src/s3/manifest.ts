/**
 * Per-namespace sync state (manifest).
 *
 * Stored OUTSIDE the namespace git repos (never committed): one JSON file per
 * namespace under `<namespacesPath>/.s3state/`. Tracks the last-known local
 * size + mtime per relative path so incremental syncs only touch changed files.
 */

import fs from "fs";
import path from "path";

export interface FileMeta {
  size: number;
  mtimeMs: number;
  /**
   * S3-GIT-008: sha256 (hex) of the file bytes at the last successful sync.
   * Optional so manifests written before this field existed still load; a
   * manifest without identities converges to hashed ones as files are
   * successfully pushed/pulled (metadata-only skips never FABRICATE one —
   * that would bless possibly-corrupted bytes as synced).
   */
  sha256?: string;
  /**
   * S3-GIT-008: the remote object's ETag as observed at the last successful
   * transfer. Used as a version token (NOT a checksum — multipart ETags are
   * not md5): when the listed ETag differs from the recorded one, the object
   * was rewritten since our last sync and must be re-examined, even when the
   * new ETag carries no usable checksum.
   */
  etag?: string;
}

export interface S3SyncManifest {
  version: 1;
  ns: string;
  lastSyncAt: string;
  /** relPath (e.g. "event/2026-08/current.jsonl") → local metadata at last sync */
  files: Record<string, FileMeta>;
}

export const MANIFEST_VERSION = 1 as const;

export function stateDir(namespacesPath: string): string {
  return path.join(namespacesPath, ".s3state");
}

export function manifestFilePath(namespacesPath: string, ns: string): string {
  return path.join(stateDir(namespacesPath), `${ns}.json`);
}

export function loadManifest(
  namespacesPath: string,
  ns: string,
): S3SyncManifest | null {
  const state = readManifestState(namespacesPath, ns);
  return state.status === "ok" ? state.manifest : null;
}

/**
 * S3-PULL-MANIFEST-GUARD-001: read the manifest WITHOUT collapsing distinct
 * states. loadManifest maps missing/corrupt/unusable to `null`, which is the
 * right input for delta computation but the WRONG input for a safety guard:
 * a torn manifest (crash mid-write) reads as "no guard" and silently disarms
 * the pull staleness gates. The pull guard needs to tell these apart:
 *
 *   missing — no manifest file. A legitimate fresh state (first pull).
 *   corrupt — a file exists but is not a usable manifest: unparseable JSON,
 *             valid JSON of the wrong shape/version, or an unreadable file.
 *   ok      — a manifest of the current version.
 */
export type ManifestReadState =
  | { status: "ok"; manifest: S3SyncManifest }
  | { status: "missing" }
  | { status: "corrupt"; error: string };

export function readManifestState(
  namespacesPath: string,
  ns: string,
): ManifestReadState {
  const file = manifestFilePath(namespacesPath, ns);
  let raw: string;
  try {
    raw = fs.readFileSync(file, "utf-8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code === "ENOENT") {
      return { status: "missing" };
    }
    return {
      status: "corrupt",
      error: `unreadable: ${(err as Error).message}`,
    };
  }
  let parsed: S3SyncManifest | null;
  try {
    parsed = JSON.parse(raw) as S3SyncManifest | null;
  } catch (err) {
    return { status: "corrupt", error: `JSON parse failed: ${(err as Error).message}` };
  }
  if (parsed?.version !== MANIFEST_VERSION) {
    return {
      status: "corrupt",
      error: `unsupported manifest version (${JSON.stringify(parsed?.version)})`,
    };
  }
  if (parsed.ns !== ns || typeof parsed.lastSyncAt !== "string" || !Number.isFinite(Date.parse(parsed.lastSyncAt)) ||
    !parsed.files || typeof parsed.files !== "object" || Array.isArray(parsed.files)) {
    return { status: "corrupt", error: "invalid manifest namespace, timestamp or files map" };
  }
  // Hash and ETag were added after the first version-1 manifests. Absence is
  // valid; an entry without the original size and mtime is not coverage.
  for (const meta of Object.values(parsed.files)) {
    if (!meta || !Number.isSafeInteger(meta.size) || meta.size < 0 || !Number.isFinite(meta.mtimeMs) ||
      (meta.sha256 !== undefined && (typeof meta.sha256 !== "string" || !/^[a-f0-9]{64}$/i.test(meta.sha256))) ||
      (meta.etag !== undefined && typeof meta.etag !== "string")) {
      return { status: "corrupt", error: "invalid manifest file metadata" };
    }
  }
  return { status: "ok", manifest: parsed };
}

export function saveManifest(
  manifest: S3SyncManifest,
  namespacesPath: string,
): void {
  const dir = stateDir(namespacesPath);
  fs.mkdirSync(dir, { recursive: true });
  const file = manifestFilePath(namespacesPath, manifest.ns);
  /**
   * S3-PULL-MANIFEST-GUARD-001: a torn manifest is worse than no manifest —
   * it reads as "guard disabled" and used to hand the pull decision to the
   * ETag tier. Write tmp (SAME directory) → fsync file → rename → fsync the
   * directory (same pattern as src/storage/durability.ts rewriteTextDurable
   * and src/storage/manifest.ts writeManifestAtomic), so a crash leaves
   * either the previous manifest or the new one, never a half-written one.
   * The tmp name is deterministic, so a residue tmp from an earlier crash is
   * overwritten (truncated) on the next save, not accumulated.
   */
  const tmp = `${file}.tmp`;
  const payload = JSON.stringify(manifest, null, 2) + "\n";
  const fd = fs.openSync(tmp, "w");
  try {
    fs.writeSync(fd, payload);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(tmp, file);
  // fsync the directory so the rename's directory entry itself reaches
  // stable storage. Unsupported on some filesystems (e.g. some NFS mounts
  // return EINVAL): the rename already succeeded, so the manifest is crash-
  // atomic (tmp+rename) regardless — this barrier only strengthens the
  // durability of the NAME, so it must not fail an otherwise-complete sync.
  try {
    const dirFd = fs.openSync(dir, "r");
    try {
      fs.fsyncSync(dirFd);
    } finally {
      fs.closeSync(dirFd);
    }
  } catch {
    // tolerated; see above
  }
}

export function makeManifest(
  ns: string,
  files: Record<string, FileMeta>,
): S3SyncManifest {
  return {
    version: MANIFEST_VERSION,
    ns,
    lastSyncAt: new Date().toISOString(),
    files,
  };
}

/**
 * Remove a namespace's sync manifest (i.e. stop all scheduled pushes for it).
 *
 * Lives here, not in namespaces/lifecycle, so the shared deletion core
 * (src/namespaces/delete.ts) can import it without an import cycle. Returns
 * true when a manifest file existed and was removed.
 */
export function pruneSyncManifest(namespacesPath: string, ns: string): boolean {
  const file = manifestFilePath(namespacesPath, ns);
  try {
    if (fs.existsSync(file)) {
      fs.unlinkSync(file);
      return true;
    }
  } catch {
    // best-effort; callers surface removal through their own audit trail
  }
  return false;
}
