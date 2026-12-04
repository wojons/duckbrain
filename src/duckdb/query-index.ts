/**
 * PERF-019: per-namespace query index for the read-only SQL surface.
 *
 * `duckbrain query` used to build its `memories` view straight over every
 * *.jsonl file of the namespace — 259k tiny files / 1.78M rows on the shipped
 * scheduler corpus, which cost ~14s and ~4.2GB RSS for `SELECT count(*)`.
 * The per-file open dominates (the recursive walk itself is ~0.35s), so no
 * SQL-level rewrite of the live view can make it cheap.
 *
 * This module maintains a small, self-invalidating PARQUET copy of the
 * namespace's raw rows outside the namespace:
 *
 *   <cacheRoot>/<namespace-key>/state.json     manifest: per-file (size,
 *                                              mtimeMs, generation) + segment list
 *   <cacheRoot>/<namespace-key>/seg-*.parquet  raw rows + `__src` / `__gen`
 *
 * The cache is VALIDATED AGAINST THE SOURCE on every use: each chunk file is
 * stat(2)'d and its (size, mtimeMs) compared with the manifest, the same
 * freshness signal src/storage/corruption.ts invalidates its content verdicts
 * on. A directory-mtime key is deliberately NOT used — DuckBrain APPENDS rows
 * to an existing chunk (maxLinesPerChunk/maxBytesPerChunk), and an append does
 * not change the directory mtime.
 *
 * Change handling, in order of cost:
 *   - no changes                     → reuse the existing segments (no reads)
 *   - new / appended chunk files     → ingest ONLY those files into a fresh
 *                                      segment (old rows of a re-ingested file
 *                                      are superseded by `__gen`)
 *   - a chunk file was removed       → full rebuild (we cannot prove which
 *                                      rows of the surviving segments came
 *                                      from it without a rebuild)
 *   - too many delta segments        → compaction: rewrite the live rows of
 *                                      all segments into one segment
 *
 * Correctness: the rows stored are exactly what the live view reads
 * (`read_json_auto` with the READ_JSON_COLUMNS override, ignore_errors=true),
 * so the SQL that runs over the index (`buildNamespaceCacheViewSql`) applies
 * the SAME dedup window, tombstone exclusion and validity-window filtering as
 * the live view. When `__gen` supersession exists the view keeps only the
 * newest ingest of each source file.
 *
 * Every failure path here is non-fatal by design: the caller falls back to
 * the live JSONL view, which is slower but always correct. The namespace
 * directory is never written to, and no *.jsonl file is ever modified.
 */

import { Database } from "duckdb";
import { createHash } from "crypto";
import fs from "fs";
import os from "os";
import path from "path";
import { READ_JSON_COLUMNS } from "./queries";

/** Manifest schema version — a mismatch forces a full rebuild. */
export const QUERY_INDEX_VERSION = 1;

/** Row-dedup semantics are identical to the live view; the index only fans in. */
export const QUERY_INDEX_MAX_SEGMENTS = 12;

/** Bound one ingest batch by input bytes so a cold build stays memory-flat. */
const INGEST_BATCH_BYTES = 192 * 1024 * 1024;

/** And by file count, for corpora of very small chunks. */
const INGEST_BATCH_FILES = 25_000;

/** A lock older than this is treated as a crashed process's leftover. */
const LOCK_STALE_MS = 5 * 60_000;

/** Ingest-time DuckDB settings: bounded memory, no insertion-order buffering. */
const INGEST_THREADS = 4;
const INGEST_MEMORY_LIMIT = "1GB";

/**
 * Compaction reads EVERY segment plus a grouped `__src → max(__gen)` side and
 * needs headroom the per-batch ingest does not (measured: 953MiB limit OOMs on
 * the scheduler corpus).
 */
const COMPACT_MEMORY_LIMIT = "4GB";

interface SegmentInfo {
  /** File name inside the namespace cache directory. */
  f: string;
  /** Ingest generation the segment's rows were written under. */
  g: number;
  /** Rows written (diagnostics only — never a correctness verdict). */
  rows: number;
}

interface IndexState {
  v: number;
  namespacePath: string;
  nextGen: number;
  /** True when some source file has rows in more than one segment. */
  superseded: boolean;
  segments: SegmentInfo[];
  /** [relative path, size, mtimeMs, generation] per ingested chunk file. */
  files: Array<[string, number, number, number]>;
}

/** What the query surface needs to build its view over the index. */
export interface QueryIndexHandle {
  /** Absolute parquet segment paths, in ingest order. */
  segments: string[];
  /** True when older rows of a source file must be filtered out by `__gen`. */
  superseded: boolean;
  /** True when this call wrote new segment rows. */
  refreshed: boolean;
  /** True when this call served a validated, unchanged index. */
  reused: boolean;
  /** Number of source files re-read on this call (0 on a reusing call). */
  filesIngested: number;
}

/** Test seam: what the index layer did since the last reset. */
const indexMetrics = {
  builds: 0,
  reuses: 0,
  ingests: 0,
  filesIngested: 0,
  compactions: 0,
  /** read_json calls issued (one per ingest batch) — must be 0 on a reuse. */
  readJsonScans: 0,
  fallbacks: 0,
};

/** PERF-019 test seam: index accounting (mirrors the other cache seams). */
export function __queryIndexForTests(action: "reset" | "peek"): {
  builds: number;
  reuses: number;
  ingests: number;
  filesIngested: number;
  compactions: number;
  readJsonScans: number;
  fallbacks: number;
} {
  if (action === "reset") {
    indexMetrics.builds = 0;
    indexMetrics.reuses = 0;
    indexMetrics.ingests = 0;
    indexMetrics.filesIngested = 0;
    indexMetrics.compactions = 0;
    indexMetrics.readJsonScans = 0;
    indexMetrics.fallbacks = 0;
  }
  return { ...indexMetrics };
}

/** DUCKBRAIN_QUERY_CACHE=off|0|false|no disables the index (live view). */
export function queryIndexDisabled(): boolean {
  const raw = (process.env.DUCKBRAIN_QUERY_CACHE ?? "").trim().toLowerCase();
  return raw === "off" || raw === "0" || raw === "false" || raw === "no";
}

/**
 * Root directory for query indexes: DUCKBRAIN_QUERY_CACHE_DIR, else
 * $XDG_CACHE_HOME/duckbrain/query-index, else ~/.cache/duckbrain/query-index.
 */
export function resolveQueryCacheRoot(): string {
  const override = (process.env.DUCKBRAIN_QUERY_CACHE_DIR ?? "").trim();
  if (override) return path.resolve(override);
  const xdg = (process.env.XDG_CACHE_HOME ?? "").trim();
  const base = xdg ? path.resolve(xdg) : path.join(os.homedir(), ".cache");
  return path.join(base, "duckbrain", "query-index");
}

/** Stable, filesystem-safe directory name for one namespace path. */
function indexDirName(namespacePath: string): string {
  const hash = createHash("sha1")
    .update(namespacePath)
    .digest("hex")
    .slice(0, 16);
  const base =
    path.basename(namespacePath).replace(/[^A-Za-z0-9._-]/g, "_") || "ns";
  return `${base}-${hash}`;
}

function sqlLiteral(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

function execAsync(db: Database, sql: string): Promise<void> {
  return new Promise((resolve, reject) => {
    db.exec(sql, (err: Error | null) => {
      if (err) reject(err);
      else resolve();
    });
  });
}

function allAsync(
  db: Database,
  sql: string,
): Promise<Record<string, unknown>[]> {
  return new Promise((resolve, reject) => {
    db.all(sql, (err: Error | null, result: unknown) => {
      if (err) reject(err);
      else resolve((result as Record<string, unknown>[]) ?? []);
    });
  });
}

/** Relative, forward-slash key for a chunk file inside the namespace. */
function relKey(namespacePath: string, absPath: string): string {
  const prefix = namespacePath.endsWith(path.sep)
    ? namespacePath
    : namespacePath + path.sep;
  const rel = absPath.startsWith(prefix)
    ? absPath.slice(prefix.length)
    : path.relative(namespacePath, absPath);
  // Only Windows needs separator normalisation; avoid 259k split/join copies.
  return path.sep === "/" ? rel : rel.split(path.sep).join("/");
}

function readState(
  statePath: string,
  namespacePath: string,
): IndexState | null {
  let raw: string;
  try {
    raw = fs.readFileSync(statePath, "utf8");
  } catch {
    return null;
  }
  try {
    const parsed = JSON.parse(raw) as IndexState;
    if (
      !parsed ||
      parsed.v !== QUERY_INDEX_VERSION ||
      parsed.namespacePath !== namespacePath ||
      !Array.isArray(parsed.files) ||
      !Array.isArray(parsed.segments)
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function writeState(statePath: string, state: IndexState): void {
  const tmp = `${statePath}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, JSON.stringify(state));
  fs.renameSync(tmp, statePath);
}

/**
 * Acquire the per-namespace index lock. Returns a release function, or null
 * when another process holds it (the caller then uses the live view — a
 * correct-but-slow fallback beats serving an index someone is rewriting).
 */
function acquireLock(lockPath: string): (() => void) | null {
  const tryOpen = (): number | null => {
    try {
      return fs.openSync(lockPath, "wx");
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
      return null;
    }
  };
  let fd = tryOpen();
  if (fd === null) {
    // Break a stale lock left by a crashed process.
    try {
      const age = Date.now() - fs.statSync(lockPath).mtimeMs;
      if (age > LOCK_STALE_MS) {
        fs.rmSync(lockPath, { force: true });
        fd = tryOpen();
      }
    } catch {
      // The lock vanished between open and stat — retry once.
      fd = tryOpen();
    }
    if (fd === null) return null;
  }
  try {
    fs.writeSync(fd, `${process.pid}\n`);
  } catch {
    // Diagnostic only.
  }
  fs.closeSync(fd);
  return () => {
    try {
      fs.rmSync(lockPath, { force: true });
    } catch {
      // A lock we cannot remove is bounded by LOCK_STALE_MS.
    }
  };
}

interface CurrentFileStat {
  size: number;
  mtimeMs: number;
}

/**
 * stat(2) every chunk file; vanished files are simply absent.
 *
 * Measured on the scheduler corpus (259,467 files): 0.67s with a synchronous
 * loop vs 1.1s through `fs.promises.stat` even with 64 in flight — the libuv
 * threadpool's per-call handoff costs more than the syscall, so the sync loop
 * is the right shape here.
 */
function scanFileStats(
  namespacePath: string,
  jsonlFiles: string[],
): Map<string, CurrentFileStat> {
  const stats = new Map<string, CurrentFileStat>();
  for (const abs of jsonlFiles) {
    try {
      const st = fs.statSync(abs);
      stats.set(relKey(namespacePath, abs), {
        size: st.size,
        mtimeMs: st.mtimeMs,
      });
    } catch {
      // Removed between the walk and the stat — treat as absent.
    }
  }
  return stats;
}

/** Chunk file names into batches bounded by both bytes and file count. */
function batchFiles(
  namespacePath: string,
  relPaths: string[],
  stats: Map<string, CurrentFileStat>,
): string[][] {
  const batches: string[][] = [];
  let batch: string[] = [];
  let bytes = 0;
  for (const rel of relPaths) {
    const size = stats.get(rel)?.size ?? 0;
    if (
      batch.length > 0 &&
      (batch.length >= INGEST_BATCH_FILES || bytes + size > INGEST_BATCH_BYTES)
    ) {
      batches.push(batch);
      batch = [];
      bytes = 0;
    }
    batch.push(path.join(namespacePath, rel));
    bytes += size;
  }
  if (batch.length > 0) batches.push(batch);
  return batches;
}

/**
 * Ingest one batch of chunk files into a new segment, stamped with `__src`
 * (namespace-relative path, from read_json's `filename` column) and `__gen`.
 * Returns the rows written.
 */
async function ingestBatch(
  nsDir: string,
  namespacePath: string,
  absFiles: string[],
  gen: number,
  segmentName: string,
): Promise<number> {
  const db = new Database(":memory:");
  const out = path.join(nsDir, segmentName);
  try {
    await execAsync(db, `SET threads=${INGEST_THREADS}`);
    await execAsync(db, `SET memory_limit='${INGEST_MEMORY_LIMIT}'`);
    // Convert ONCE, in memory, then write. Without this DuckDB buffers the
    // whole result to preserve insertion order (measured: a full-corpus COPY
    // took >600s instead of ~14s).
    await execAsync(db, "SET preserve_insertion_order=false");
    await execAsync(db, `SET temp_directory=${sqlLiteral(nsDir)}`);
    const list = absFiles.map(sqlLiteral).join(", ");
    const prefixLen = namespacePath.replace(/\\/g, "/").length + 2; // + "/"
    // Explicit column list — `filename=true` adds a `filename` column that
    // must NOT be stored (one absolute path per row would bloat the index by
    // ~90MB on the scheduler corpus for a value we already carry as `__src`).
    const selector = `SELECT id, key, domain, timestamp, valid_from, valid_until, author, action,
             embedding_text, content, attributes,
             substr(replace(filename, chr(92), '/'), ${prefixLen}) AS __src, ${gen} AS __gen
      FROM read_json_auto([${list}], format='newline_delimited', ignore_errors=true, filename=true, ${READ_JSON_COLUMNS})`;
    indexMetrics.readJsonScans += 1;
    await execAsync(
      db,
      `COPY (${selector}) TO ${sqlLiteral(out)} (FORMAT PARQUET, COMPRESSION SNAPPY)`,
    );
    const rows = await allAsync(
      db,
      `SELECT count(*) AS n FROM read_parquet(${sqlLiteral(out)})`,
    );
    return Number(rows[0]?.n ?? 0);
  } finally {
    db.close();
  }
}

function segmentFiles(nsDir: string, state: IndexState): string[] {
  return state.segments.map((s) => path.join(nsDir, s.f));
}

/**
 * Rewrite the live rows of every segment into one segment and reset every
 * source file's generation to the new one (drops superseded rows for good).
 */
async function compactSegments(
  nsDir: string,
  state: IndexState,
): Promise<SegmentInfo> {
  const gen = state.nextGen;
  const name = `seg-${String(gen).padStart(6, "0")}-000.parquet`;
  const out = path.join(nsDir, name);
  const files = segmentFiles(nsDir, state);
  const list = files.map(sqlLiteral).join(", ");
  const db = new Database(":memory:");
  try {
    await execAsync(db, `SET threads=${INGEST_THREADS}`);
    await execAsync(db, `SET memory_limit='${COMPACT_MEMORY_LIMIT}'`);
    await execAsync(db, "SET preserve_insertion_order=false");
    await execAsync(db, `SET temp_directory=${sqlLiteral(nsDir)}`);
    const selector = `SELECT s.id, s.key, s.domain, s.timestamp, s.valid_from, s.valid_until,
             s.author, s.action, s.embedding_text, s.content, s.attributes,
             s.__src, ${gen} AS __gen
      FROM read_parquet([${list}]) s
      JOIN (
        SELECT __src AS src, max(__gen) AS g FROM read_parquet([${list}]) GROUP BY __src
      ) latest ON s.__src = latest.src AND s.__gen = latest.g`;
    await execAsync(
      db,
      `COPY (${selector}) TO ${sqlLiteral(out)} (FORMAT PARQUET, COMPRESSION SNAPPY)`,
    );
    const rows = await allAsync(
      db,
      `SELECT count(*) AS n FROM read_parquet(${sqlLiteral(out)})`,
    );
    return { f: name, g: gen, rows: Number(rows[0]?.n ?? 0) };
  } finally {
    db.close();
  }
}

/**
 * Validate (and, when needed, update) the namespace's query index.
 *
 * Returns null when the index cannot be used (disabled, another process holds
 * the lock, or any IO/engine error) — the caller then falls back to the live
 * JSONL view.
 */
export async function ensureQueryIndex(
  namespacePath: string,
  jsonlFiles: string[],
  options: { cacheRoot?: string; disabled?: boolean } = {},
): Promise<QueryIndexHandle | null> {
  if (options.disabled || queryIndexDisabled() || jsonlFiles.length === 0) {
    return null;
  }
  const root = options.cacheRoot ?? resolveQueryCacheRoot();
  const nsDir = path.join(root, indexDirName(namespacePath));
  try {
    fs.mkdirSync(nsDir, { recursive: true });
  } catch {
    indexMetrics.fallbacks += 1;
    return null;
  }
  const release = acquireLock(path.join(nsDir, "lock"));
  if (!release) {
    indexMetrics.fallbacks += 1;
    return null;
  }
  try {
    const statePath = path.join(nsDir, "state.json");
    const stats = scanFileStats(namespacePath, jsonlFiles);
    if (stats.size === 0) return null;

    const prior = readState(statePath, namespacePath);
    const priorFiles = new Map<string, [number, number, number]>();
    if (prior) {
      for (const entry of prior.files) {
        priorFiles.set(entry[0], [entry[1], entry[2], entry[3]]);
      }
    }

    // Diff the corpus against the manifest.
    const changed: string[] = [];
    let supersedes = false;
    for (const [rel, stat] of stats) {
      const prev = priorFiles.get(rel);
      if (!prev) {
        changed.push(rel);
        continue;
      }
      if (prev[0] !== stat.size || prev[1] !== stat.mtimeMs) {
        changed.push(rel);
        supersedes = true;
      }
    }
    const removed: string[] = [];
    for (const rel of priorFiles.keys()) {
      if (!stats.has(rel)) removed.push(rel);
    }

    // A cache directory the user wiped (or a half-deleted segment) must not
    // surface as a query error: treat missing segments as "rebuild".
    const segmentsUsable = (segments: SegmentInfo[]): boolean =>
      segments.every((seg) => {
        try {
          return fs.statSync(path.join(nsDir, seg.f)).size > 0;
        } catch {
          return false;
        }
      });

    const fullRebuild =
      !prior ||
      prior.segments.length === 0 ||
      !segmentsUsable(prior.segments) ||
      removed.length > 0;

    if (!fullRebuild && changed.length === 0) {
      // Nothing changed since the last ingest: reuse the index untouched.
      const handle: QueryIndexHandle = {
        segments: segmentFiles(nsDir, prior!),
        superseded: prior!.superseded,
        refreshed: false,
        reused: true,
        filesIngested: 0,
      };
      indexMetrics.reuses += 1;
      return handle;
    }

    // Drop segment files the manifest no longer references (interrupted run).
    const referenced = new Set((prior?.segments ?? []).map((s) => s.f));
    for (const name of fs.readdirSync(nsDir)) {
      if (name.endsWith(".parquet") && !referenced.has(name)) {
        fs.rmSync(path.join(nsDir, name), { force: true });
      }
    }

    const gen = fullRebuild
      ? Math.max(prior?.nextGen ?? 1, 1)
      : (prior?.nextGen ?? 1);
    const toIngest = fullRebuild ? [...stats.keys()] : changed;
    const batches = batchFiles(namespacePath, toIngest, stats);

    const newSegments: SegmentInfo[] = [];
    const segState: IndexState = fullRebuild
      ? {
          v: QUERY_INDEX_VERSION,
          namespacePath,
          nextGen: gen + 1,
          superseded: false,
          segments: [],
          files: [],
        }
      : {
          v: QUERY_INDEX_VERSION,
          namespacePath,
          nextGen: gen + 1,
          superseded: prior!.superseded || supersedes,
          segments: [...prior!.segments],
          files: [...prior!.files],
        };

    // Ingest every batch. Segments are named by generation so a later ingest
    // can never overwrite an existing one.
    for (let i = 0; i < batches.length; i++) {
      const name = `seg-${String(gen).padStart(6, "0")}-${String(i).padStart(3, "0")}.parquet`;
      const rows = await ingestBatch(
        nsDir,
        namespacePath,
        batches[i]!,
        gen,
        name,
      );
      newSegments.push({ f: name, g: gen, rows });
      indexMetrics.filesIngested += batches[i]!.length;
    }
    indexMetrics.ingests += 1;
    if (fullRebuild) indexMetrics.builds += 1;

    // Update the per-file manifest for the ingested files.
    const fileMap = new Map<string, [string, number, number, number]>();
    for (const entry of segState.files) fileMap.set(entry[0], entry);
    for (const rel of toIngest) {
      const stat = stats.get(rel);
      if (!stat) continue;
      fileMap.set(rel, [rel, stat.size, stat.mtimeMs, gen]);
    }
    segState.files = [...fileMap.values()];
    segState.segments = [...segState.segments, ...newSegments];

    // Publish the freshly ingested index FIRST: from here on the namespace has
    // a usable index even if the (optional) compaction below fails.
    writeState(statePath, segState);
    if (fullRebuild) {
      for (const stale of prior?.segments ?? []) {
        fs.rmSync(path.join(nsDir, stale.f), { force: true });
      }
    }

    // Compact when delta segments accumulate, keeping the query-side fan-in
    // small. Compaction is an optimization: a failure here keeps the published
    // (many-segment) index and is reported through the debug channel only.
    if (segState.segments.length > QUERY_INDEX_MAX_SEGMENTS) {
      const stale: SegmentInfo[] = segState.segments;
      const compactGen = segState.nextGen;
      try {
        const compacted = await compactSegments(nsDir, {
          ...segState,
          nextGen: compactGen,
        });
        indexMetrics.compactions += 1;
        segState.files = segState.files.map(([rel, size, mtime]) => [
          rel,
          size,
          mtime,
          compactGen,
        ]);
        segState.segments = [compacted];
        segState.superseded = false;
        segState.nextGen = compactGen + 1;
        writeState(statePath, segState);
        for (const old of stale) {
          fs.rmSync(path.join(nsDir, old.f), { force: true });
        }
      } catch (err) {
        if (process.env.DUCKBRAIN_QUERY_CACHE_DEBUG === "1") {
          console.error("[query-index] compaction skipped:", err);
        }
        fs.rmSync(
          path.join(
            nsDir,
            `seg-${String(compactGen).padStart(6, "0")}-000.parquet`,
          ),
          { force: true },
        );
      }
    }

    return {
      segments: segmentFiles(nsDir, segState),
      superseded: segState.superseded,
      refreshed: true,
      reused: false,
      filesIngested: toIngest.length,
    };
  } catch (err) {
    indexMetrics.fallbacks += 1;
    if (process.env.DUCKBRAIN_QUERY_CACHE_DEBUG === "1") {
      console.error("[query-index] disabled for this query:", err);
    }
    return null;
  } finally {
    release();
  }
}
