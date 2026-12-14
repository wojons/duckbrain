/**
 * S3-SYNC-STOPPED-001 — freshness as a first-class, observable fact.
 *
 * The mirror went eight days stale (2026-10-28 → 2026-11-05) while every
 * surface that could have said so was green: `s3 status` printed a
 * `lastSync=2026-10-28` timestamp nobody was comparing to a clock, nothing
 * counted the files written since, and `pull` verified completeness against a
 * checksum ledger published by the SAME stale push — so a mirror that had not
 * moved since October was indistinguishable from a current one.
 *
 * Two records fix that, and both live under `<namespacesPath>/.s3state/` next
 * to the sync manifests (never inside a namespace's git tree):
 *
 *   <ns>.push.json      — when THIS host last completed a push, whether it
 *                         was clean, and what it moved. Written by
 *                         pushNamespace; readable without parsing the
 *                         multi-megabyte sync manifest.
 *   last-push-run.json  — the `sync all push` pass record: started/finished,
 *                         ok, attempted/succeeded/failed, files transferred.
 *                         A run that dies mid-pass leaves a record with
 *                         `finishedAt: null`, so "started and never came back"
 *                         is visible instead of silent.
 *
 * Freshness of a namespace = age of the last CLEAN push + the set of local
 * syncable files whose mtime is newer than it (or that no push has ever
 * recorded). Both are numbers, so Prometheus can alert on them
 * (duckbrain_s3_last_push_age_seconds, duckbrain_s3_unpushed_files) and a
 * reader can see them in `s3 status`.
 */

import fs from "fs";
import path from "path";
import { randomUUID } from "node:crypto";
import { walkLocal, type LocalFile } from "./walk.js";
import { loadManifest, readManifestState, type S3SyncManifest } from "./manifest.js";

export const PUSH_OUTCOMES = ["success", "incomplete", "failed"] as const;
export type PushOutcome = (typeof PUSH_OUTCOMES)[number];

const isCount = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

const isTimestamp = (value: unknown): value is string =>
  typeof value === "string" && Number.isFinite(Date.parse(value));

/** Per-namespace, per-host push record. */
export interface PushState {
  version: 1;
  ns: string;
  /**
   * ISO time of the last push pass that was CLEAN (every planned object
   * uploaded/verified and the checksum ledger published). null = this host has
   * never completed a clean push of the namespace.
   */
  lastPushAt: string | null;
  /** ISO time of the most recent attempt, clean or not. */
  lastPushAttemptAt: string;
  /** Whether that attempt was clean. */
  lastPushOk: boolean;
  uploaded: number;
  skipped: number;
  /** Objects that failed to upload in the attempt (0 = clean transfer). */
  failedUploads: number;
  /** Object-mode failures (e.g. the checksum ledger could not be published). */
  failures: number;
  /** Last ledger published by this host; null or absent means unknown. */
  ledgerComplete?: boolean | null;
  runId?: string;
  outcome?: PushOutcome;
}

/** `.s3state/<ns>.push.json` */
export function pushStatePath(namespacesPath: string, ns: string): string {
  return path.join(namespacesPath, ".s3state", `${ns}.push.json`);
}

export function loadPushState(
  namespacesPath: string,
  ns: string,
  strict = false,
): PushState | null {
  try {
    const raw = fs.readFileSync(pushStatePath(namespacesPath, ns), "utf-8");
    const parsed = JSON.parse(raw) as PushState;
    if (!parsed || parsed.version !== 1 || parsed.ns !== ns ||
      (parsed.lastPushAt !== null && !isTimestamp(parsed.lastPushAt)) || !isTimestamp(parsed.lastPushAttemptAt) ||
      typeof parsed.lastPushOk !== "boolean" || !isCount(parsed.uploaded) || !isCount(parsed.skipped) ||
      !isCount(parsed.failedUploads) || !isCount(parsed.failures) ||
      (parsed.lastPushOk && (parsed.lastPushAt === null || parsed.failedUploads > 0 || parsed.failures > 0)) ||
      (parsed.ledgerComplete != null && typeof parsed.ledgerComplete !== "boolean") ||
      (parsed.runId !== undefined && (typeof parsed.runId !== "string" || !parsed.runId.trim())) ||
      (parsed.outcome !== undefined && (!PUSH_OUTCOMES.includes(parsed.outcome) ||
        parsed.lastPushOk !== (parsed.outcome === "success")))) {
      throw new Error("Invalid namespace push record");
    }
    return parsed;
  } catch (err) {
    if (strict && (err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
    return null;
  }
}

export function savePushState(namespacesPath: string, state: PushState): void {
  writeState(pushStatePath(namespacesPath, state.ns), state);
}

/** What one namespace's freshness measurement says. */
export interface NamespaceFreshness {
  ns: string;
  /** Syncable local files (walkLocal's set — what a push would consider). */
  localFiles: number;
  lastPushAt: string | null;
  lastPushAttemptAt: string | null;
  lastPushOk: boolean | null;
  /** Seconds since lastPushAt; null when this host has no clean push on record. */
  pushAgeSeconds: number | null;
  /** Local estimate of uncovered files; not remote inventory or restore proof. */
  unpushed: number;
  /** First `sampleLimit` unpushed relPaths, sorted — names, not just a count. */
  unpushedSample: string[];
  newestLocalMtimeMs: number | null;
}

export interface FreshnessMeasureOptions {
  now?: number;
  /** How many unpushed paths to name (default 10). */
  sampleLimit?: number;
  /**
   * The namespace's sync manifest, when the caller already has it. It is the
   * fallback marker for a host that has no push record yet (the pre-existing
   * install, whose last push predates this record) and the authority for
   * "which paths are known to exist remotely": every entry the manifest keeps
   * was observed by this host. Pull can also write it; it never supplies push age.
   */
  manifest?: S3SyncManifest | null;
}

/**
 * Measure one namespace from local state only: no network, no manifest parse.
 * Pure read; safe for a status verb and for a metrics sampler.
 */
export function measureNamespaceFreshness(
  namespacesPath: string,
  ns: string,
  options: FreshnessMeasureOptions = {},
): NamespaceFreshness {
  return freshnessFromFiles(
    ns,
    walkLocal(path.join(namespacesPath, ns)),
    loadPushState(namespacesPath, ns),
    { manifest: loadManifest(namespacesPath, ns), ...options },
  );
}

/**
 * The same measurement from an ALREADY-WALKED file map + push record. `s3
 * status` walks each namespace anyway to print `local=N`; re-walking it for
 * freshness would double the stat cost on the scheduler namespace (258k
 * files), so both numbers are derived from one walk.
 */
export function freshnessFromFiles(
  ns: string,
  files: Map<string, LocalFile>,
  state: PushState | null,
  options: FreshnessMeasureOptions = {},
): NamespaceFreshness {
  const now = options.now ?? Date.now();
  const sampleLimit = options.sampleLimit ?? 10;
  const manifest = options.manifest ?? null;
  const lastPushAt = state?.lastPushAt ?? null;
  // Push record first (it alone distinguishes push from pull); a host whose
  // last push predates the record falls back to the manifest's sync time and
  // the paths that manifest already covers, so an existing install does not
  // report its whole tree as unpushed on the first status after the upgrade.
  const markerIso = lastPushAt ?? manifest?.lastSyncAt ?? null;
  const markerMs = markerIso ? Date.parse(markerIso) : NaN;
  const lastPushMs = lastPushAt ? Date.parse(lastPushAt) : NaN;
  const hasMarker = Number.isFinite(markerMs);
  const covered = manifest ? new Set(Object.keys(manifest.files)) : null;

  let newest: number | null = null;
  let unpushed = 0;
  const unpushedPaths: string[] = [];
  for (const [relPath, file] of files) {
    if (newest === null || file.mtimeMs > newest) newest = file.mtimeMs;
    // A file is unproven when any of these holds:
    //   newer      — written after the last known sync (no push can hold it);
    //   notCovered — the manifest (the remote-coverage record) does not list
    //                it, so no push or pull ever confirmed it exists remotely;
    //   unprovable — neither a push record nor a manifest: nothing on this host
    //                can testify that ANY of the tree reached the mirror.
    // mtimeMs is fractional, an ISO timestamp is whole milliseconds: a file
    // written in the same millisecond as the sync marker must not read as
    // "newer" (that is how a re-pull looked like drift). Floor the mtime and
    // compare at the resolution the record actually has.
    const newer = hasMarker && Math.floor(file.mtimeMs) > markerMs;
    const notCovered = covered !== null && !covered.has(relPath);
    const unprovable = !hasMarker && covered === null;
    if (newer || notCovered || unprovable) {
      unpushed++;
      if (sampleLimit > 0) unpushedPaths.push(relPath);
    }
  }
  unpushedPaths.sort();

  return {
    ns,
    localFiles: files.size,
    lastPushAt,
    lastPushAttemptAt: state?.lastPushAttemptAt ?? null,
    lastPushOk: state?.lastPushOk ?? null,
    pushAgeSeconds:
      Number.isFinite(lastPushMs) && Number.isFinite(now)
        ? Math.max(0, Math.round((now - lastPushMs) / 1000))
        : null,
    unpushed,
    unpushedSample: unpushedPaths.slice(0, sampleLimit),
    newestLocalMtimeMs: newest,
  };
}

/** Aggregate freshness — the shape the two Prometheus gauges publish. */
export interface FreshnessSummary {
  namespaces: number;
  /** Age of the OLDEST clean push across namespaces (the alerting number). */
  maxPushAgeSeconds: number | null;
  /** Namespaces with no clean push from this host on record. */
  neverPushed: number;
  /** Total syncable local files not covered by a clean push. */
  unpushedFiles: number;
}

export function summarizeFreshness(
  rows: NamespaceFreshness[],
): FreshnessSummary {
  let maxAge: number | null = null;
  let neverPushed = 0;
  let unpushed = 0;
  for (const row of rows) {
    if (row.pushAgeSeconds === null) neverPushed += 1;
    else if (maxAge === null || row.pushAgeSeconds > maxAge)
      maxAge = row.pushAgeSeconds;
    unpushed += row.unpushed;
  }
  return {
    namespaces: rows.length,
    maxPushAgeSeconds: maxAge,
    neverPushed,
    unpushedFiles: unpushed,
  };
}

/** Namespace dirs under the root (same population `sync all` walks). */
export function listNamespaceDirs(namespacesPath: string): string[] {
  return fs
    .readdirSync(namespacesPath, { withFileTypes: true })
    .filter((e) => e.isDirectory() && !e.name.startsWith("."))
    .map((e) => e.name)
    .sort();
}

/** The `sync all push` pass record. */
export interface PushRunRecord {
  version: 1;
  command: "sync all push";
  startedAt: string;
  /** null = the pass never wrote a terminal state (killed, hung, host died). */
  finishedAt: string | null;
  ok: boolean | null;
  attempted: number | null;
  succeeded: number | null;
  failed: number | null;
  /** Files uploaded by the pass (null while running). */
  uploaded: number | null;
  /** First failure message when ok === false. */
  error: string | null;
  /** Absent in legacy records, whose success was not completeness-aware. */
  runId?: string;
  outcome?: PushOutcome | "running";
  incomplete?: number | null;
}

export function pushRunPath(namespacesPath: string): string {
  return path.join(namespacesPath, ".s3state", "last-push-run.json");
}

export function loadPushRun(namespacesPath: string): PushRunRecord | null {
  try {
    const raw = fs.readFileSync(pushRunPath(namespacesPath), "utf-8");
    const parsed = JSON.parse(raw) as PushRunRecord;
    return isValidPushRun(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function isValidPushRun(run: PushRunRecord): boolean {
  if (!run || run.version !== 1 || run.command !== "sync all push" || !isTimestamp(run.startedAt)) return false;

  const { finishedAt, ok, attempted, succeeded, failed, uploaded, error, outcome, runId, incomplete } = run;
  const legacy = outcome === undefined && runId === undefined && incomplete === undefined;
  if (!legacy && (typeof runId !== "string" || !runId.trim())) return false;

  if (finishedAt === null) {
    return (legacy || (outcome === "running" && incomplete === null)) &&
      ok === null && attempted === null && succeeded === null && failed === null && uploaded === null && error === null;
  }
  if (!isTimestamp(finishedAt) || Date.parse(finishedAt) < Date.parse(run.startedAt) || !isCount(uploaded)) return false;

  // A pass can fail before enumerating namespaces; the counts are unknown,
  // not zero. Legacy writers left a running record instead in this case.
  const hasError = typeof error === "string" && error.trim().length > 0;
  if (attempted === null) {
    return outcome === "failed" && ok === false && succeeded === null && failed === null &&
      incomplete === null && uploaded === 0 && hasError;
  }

  const incompleteCount = legacy ? 0 : incomplete;
  if (!isCount(attempted) || !isCount(succeeded) || !isCount(failed) || !isCount(incompleteCount) ||
    attempted !== succeeded + failed + incompleteCount) return false;

  // Preserve legacy status display without certifying a clean modern outcome.
  if (legacy) return ok === (failed === 0) && (ok ? error === null : hasError);
  const expected = failed > 0 || attempted === 0 ? "failed" : incompleteCount > 0 ? "incomplete" : "success";
  return outcome === expected && ok === (expected === "success") && (ok ? error === null : hasError);
}

export function savePushRun(
  namespacesPath: string,
  record: PushRunRecord,
): void {
  writeState(pushRunPath(namespacesPath), record);
}

function writeState(file: string, record: PushState | PushRunRecord): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${randomUUID()}.tmp`;
  try {
    fs.writeFileSync(tmp, JSON.stringify(record, null, 2) + "\n", { flag: "wx" });
    fs.renameSync(tmp, file);
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}

/**
 * Freshness sampler for the metrics endpoint.
 *
 * The scrape must not walk half a million files on every request, so the
 * measurement is cached for `ttlMs` and single-flighted. A walk that cannot
 * finish inside `budgetMs` yields NO measurement (the caller withdraws the
 * series) — "unknown" is the honest state; a partial sum would read as a
 * number that means nothing.
 */
export interface FreshnessSampler {
  read(): Promise<FreshnessScan>;
}

export type FreshnessScan = { state: "ok"; summary: FreshnessSummary } | { state: "unknown" | "failed" };

export interface FreshnessSamplerOptions {
  /** Root, or a resolver (the daemon re-reads config, so its root can move). */
  namespacesPath: string | (() => string);
  ttlMs?: number;
  budgetMs?: number;
  now?: () => number;
}

export const FRESHNESS_SCAN_TTL_MS = 300_000;
export const FRESHNESS_SCAN_BUDGET_MS = 5_000;

export function createFreshnessSampler(
  options: FreshnessSamplerOptions,
): FreshnessSampler {
  const ttlMs = options.ttlMs ?? FRESHNESS_SCAN_TTL_MS;
  const budgetMs = options.budgetMs ?? FRESHNESS_SCAN_BUDGET_MS;
  const now = options.now ?? (() => Date.now());
  let cached: { at: number; root: string; value: FreshnessScan } | null = null;
  let inflight: { root: string; result: Promise<FreshnessScan> } | null = null;

  const root = (): string =>
    typeof options.namespacesPath === "function"
      ? options.namespacesPath()
      : options.namespacesPath;

  const measure = (namespacesPath: string): FreshnessScan => {
    const started = Date.now();
    const check = () => {
      if (Date.now() - started >= budgetMs) throw new Error("S3 freshness scan budget exceeded");
    };
    const rows: NamespaceFreshness[] = [];
    let names: string[];
    try {
      names = listNamespaceDirs(namespacesPath);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return { state: "unknown" };
      throw err;
    }
    for (const ns of names) {
      check();
      const files = walkLocal(path.join(namespacesPath, ns), check);
      const manifest = readManifestState(namespacesPath, ns);
      if (manifest.status === "corrupt") throw new Error(manifest.error);
      rows.push(freshnessFromFiles(ns, files, loadPushState(namespacesPath, ns, true), {
        now: now(), sampleLimit: 0, manifest: manifest.status === "ok" ? manifest.manifest : null,
      }));
    }
    check();
    return rows.length ? { state: "ok", summary: summarizeFreshness(rows) } : { state: "unknown" };
  };

  return {
    async read(): Promise<FreshnessScan> {
      const namespacesPath = root();
      if (cached?.root === namespacesPath && now() - cached.at < ttlMs) return cached.value;
      if (inflight?.root === namespacesPath) return inflight.result;
      const run = Promise.resolve()
        .then(() => measure(namespacesPath))
        .catch((): FreshnessScan => ({ state: "failed" }))
        .then((value) => {
          if (inflight?.result === run) {
            cached = { at: now(), root: namespacesPath, value };
            inflight = null;
          }
          return value;
        });
      inflight = { root: namespacesPath, result: run };
      return run;
    },
  };
}
