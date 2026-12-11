/**
 * QA-DUCKBRAIN-022: shared JSONL corruption policy.
 *
 * A crash (or a full disk) can leave a torn line at the tail of a chunk —
 * a record truncated mid-JSON. The DuckDB serving read path tolerates that
 * with `ignore_errors=true` (intentional: one bad line must not take the
 * whole namespace down), but until now nothing counted the skipped rows, so
 * `recall`/`search` returned a short page and `status` still said `OK`.
 *
 * This module is the ONE place that decides what counts as corruption and
 * ONE place that says so out loud, so the serving read path (`src/duckdb/
 * queries.ts`), the JSONL reader (`readFromJsonl`) and the CLI all report
 * the same numbers for the same namespace (AC4).
 *
 * Dependency-free: fs + path + JSON.parse, nothing else.
 */

import fs from "fs";
import path from "path";

/** One chunk file that contains at least one unparseable line. */
export interface MalformedFile {
  /** Absolute path to the offending chunk. */
  path: string;
  /** 1-based line number of the FIRST malformed line in that file. */
  line: number;
  /** How many lines in that file failed to parse. */
  skipped: number;
}

/** Aggregate corruption report for a set of chunk files. */
export interface CorruptionReport {
  /** Total number of malformed records across all files. */
  skipped: number;
  /** Per-file detail (empty when the namespace is clean). */
  files: MalformedFile[];
}

interface ScanCacheEntry {
  size: number;
  mtimeMs: number;
  /** DB-009: inode change time — moves on any write even if mtime is restored. */
  ctimeMs: number;
  /** DB-009: inode number — moves on atomic-replace (rename) rotation. */
  ino: number;
  /** DB-009: bounded content fingerprint of the bytes this scan read. */
  sampleDigest: string;
  /**
   * DB-009-R2: byte-level fingerprint of the whole content up to 2 *
   * VERIFY_SAMPLE_BYTES, otherwise the bounded head+tail window, used to
   * VERIFY a stat-identical cache hit. Unlike `sampleDigest` this one is
   * reproducible from positional byte reads without a full-file read.
   */
  verifyDigest: string;
  /** DB-009 rework: content-derived record-time ceiling of the bytes read. */
  latestRowTsMs: number | null;
  files: MalformedFile[];
}

/**
 * PERF-DUCKBRAIN-003: the CURRENT per-file stat a scan pass observed.
 *
 * The serving read path needs one thing from the audit beyond the corruption
 * report: the exact identity every chunk had DURING this request — the same
 * signal the cache invalidation below uses to detect a changed chunk.
 * Consumers must treat these as the freshness oracle of THIS pass, never as
 * a reusable cache key computed anywhere else.
 *
 * DB-009: the identity is NOT just (size, mtimeMs). A writer that rewrites a
 * chunk in place and restores its mtime (`touch -r`, `utimes`) keeps both
 * values byte-for-byte, which used to leave this module's verdict AND the
 * serving path's total cache keyed on a state that no longer described the
 * file. `ctimeMs` closes that hole exactly (see ChunkFileStat.ctimeMs) and
 * `ino` covers atomic-replace rotation; `sampleDigest` adds a bounded
 * content-level fingerprint.
 */
export interface ChunkFileStat {
  path: string;
  /** stat size in bytes; 0 when the file is absent. */
  size: number;
  /** stat mtimeMs; 0 when the file is absent. */
  mtimeMs: number;
  /**
   * DB-009: stat ctimeMs — the inode CHANGE time. No userspace API can set
   * it: `utimes`/`utimensat` restore atime/mtime and are themselves a
   * metadata write, so the kernel stamps a fresh ctime. An in-place rewrite
   * that preserves size and mtime therefore still moves this value, which
   * makes it the exactness anchor of the rewrite tripwire. 0 when absent.
   */
  ctimeMs: number;
  /** DB-009: stat inode number; changes on atomic-replace (rename) rotation. 0 when absent. */
  ino: number;
  /**
   * DB-009: bounded content fingerprint of the bytes this scan actually read
   * (whole content for a chunk of at most 2 * SAMPLE_BYTES, else a bounded
   * head+tail sample — see sampleDigestOf). It costs nothing extra: the scan
   * only computes it on a cache MISS, where it has already read the chunk.
   *
   * HONEST BOUND: a stat-identical cache HIT does not re-read bytes, so this
   * digest is NOT recomputed on that path — DB-009-R2 instead verifies the
   * hit with a bounded BYTE-level sample (verifyDigest, see
   * VERIFY_SAMPLE_BYTES), which IS consulted on every stat-identical hit.
   * ctimeMs/ino remain the exactness anchor where they move; the verify
   * sample carries the detection on filesystems where they cannot. The
   * string digest strengthens the total-cache key (it is content-derived,
   * not stat-derived) and is the detector signal a rewrite test can
   * observe. Absent on stat-only producers (the directory-listing cache),
   * which are informational and never key a content verdict.
   */
  sampleDigest?: string;
  /**
   * DB-009 rework (page-level freshness): the LATEST row `timestamp` seen
   * among the lines this scan actually parsed, as an epoch-ms instant — the
   * content-derived record-time ceiling of the chunk.
   *
   * The plain-list page path may EXCLUDE a chunk from its read and serve a
   * page built only from the hot segments; it used to justify that with
   * `row.timestamp <= chunk mtimeMs`, an assumption about WRITER behaviour
   * that a rewrite can invalidate without moving size or mtime. This field
   * replaces that assumption with the observed content: `null` means a
   * timestamp was present but could not be bounded exactly (unknown → the
   * page proof must fail closed), `undefined` means this producer never
   * inspected bytes (the directory-listing cache) and the legacy mtime bound
   * still applies. Only a read performed under the full identity
   * (size + mtimeMs + ctimeMs + ino + sampleDigest) produces a value, and
   * the scan cache hands it back ONLY while that identity is unchanged — so
   * an in-place rewrite forces a re-read and a fresh ceiling.
   */
  latestRowTsMs?: number | null;
  /** false when statSync failed (chunk deleted between listing and scan). */
  present: boolean;
}

/** Report plus the per-file stats observed while producing it. */
export interface DetailedScanResult {
  report: CorruptionReport;
  fileStats: ChunkFileStat[];
}

/**
 * Cache keyed by absolute path, invalidated by the full stat identity
 * (size, mtimeMs, ctimeMs, ino) — see ChunkFileStat for why ctime/ino are
 * load-bearing.
 */
const scanCache = new Map<string, ScanCacheEntry>();
/**
 * PERF-017: must sit ABOVE the largest served corpus (fleet-quality alone
 * serves ~29k chunk paths per request) or mid-pass eviction drops warm
 * entries and every list request re-parses every chunk. Worst-case memory
 * at this cap: ~277 B/entry measured (coding-hermes fixture) → ~66 MB.
 * DB-009 grows each entry by two numbers (size/mtime/ctime/ino are the same
 * kind of value) plus a 16-char digest string: ~50-60 B/entry including the
 * string header, i.e. an ESTIMATED ~13-15 MB more at the cap (~80 MB total).
 * Same order as the baseline — the cap, not the per-entry cost, is the bound.
 */
const MAX_CACHE_ENTRIES = 250_000;

/**
 * DB-009: bytes fingerprinted from EACH end of a chunk. A chunk of at most
 * 2 * SAMPLE_BYTES is fingerprinted in full; a larger one by head+tail.
 * The sample is what makes the fingerprint affordable — it never costs a
 * read of its own (the scan has the whole content in memory on a miss).
 */
const SAMPLE_BYTES = 4096;

/**
 * DB-009-R2: bytes sampled from EACH end of a chunk to VERIFY a stat-identical
 * cache hit. A chunk of at most 2 * VERIFY_SAMPLE_BYTES is verified in full;
 * a larger one by head+tail positional reads — never a full-file read, so a
 * warm scan of a huge corpus still costs bytes, not parses.
 *
 * WHY THIS EXISTS: DB-009's stat identity (size, mtimeMs, ctimeMs, ino) is
 * inert on filesystems where NOTHING advances ctime — chmod and same-size
 * in-place rewrites included. There the old detector never fired and a
 * rewritten chunk was served from its stale verdict forever. The verify
 * sample is the content-derived signal that does not need ctime movement.
 *
 * HONEST BOUND: a rewrite confined to the middle of a large chunk (outside
 * both windows) stays invisible to the verify sample — the same bound the
 * stat-identity digest already documents below. Small chunks (the common
 * case, and every chunk the rewrite tests use) are verified byte-exactly.
 */
const VERIFY_SAMPLE_BYTES = 4096;

/**
 * DB-009 test/CLI seam: what the scan cache did since the last reset.
 *
 * `identityChanges` is the rewrite DETECTOR: it counts files whose cached
 * entry existed but whose (size, mtimeMs, ctimeMs, ino) identity had moved —
 * i.e. exactly the class an in-place rewrite with a restored mtime lands in.
 * `sampleDigestChanges` is the content-level confirmation (the sampled bytes
 * also differ). `contentReads` proves the re-read actually happened.
 */
const scanMetrics = {
  statChecks: 0,
  cacheHits: 0,
  /** No entry at all for this path (first sighting, or evicted). */
  cacheMisses: 0,
  /** Entry existed, identity moved → mandatory re-read. */
  identityChanges: 0,
  /** Subset of identityChanges where the sampled bytes also differ. */
  sampleDigestChanges: 0,
  /**
   * DB-009-R2: stat-identical cache hits that were served after the bounded
   * content verify agreed with the cached bytes.
   */
  hitVerifies: 0,
  /**
   * DB-009-R2: stat-identical cache hits whose content verify PROVED the
   * bytes had moved — the ctime-inert rewrite class. Each one falls through
   * to a full re-read (and is also counted in identityChanges /
   * sampleDigestChanges / contentReads by that path).
   */
  hitVerifyContentChanges: 0,
  /** Successful read+parse of a cache-missing chunk. */
  contentReads: 0,
  /** stat ok but readFileSync failed (permission/vanished). */
  unreadable: 0,
};

export type CorruptionScanMetrics = typeof scanMetrics;

/** Reset (test isolation) or read the scan-cache counters. */
export function __corruptionScanForTests(
  action: "reset" | "peek",
): CorruptionScanMetrics {
  if (action === "reset") {
    for (const key of Object.keys(scanMetrics) as (keyof CorruptionScanMetrics)[]) {
      scanMetrics[key] = 0;
    }
  }
  return { ...scanMetrics };
}

/** Files we already warned about, keyed by path+line+count. */
const warned = new Set<string>();

/**
 * DB-009: bounded, dependency-free content fingerprint (two independent
 * 32-bit FNV-1a lanes → 64 bits, no `crypto` import — this module stays a
 * leaf).
 *
 * Collision bound: for a rewrite that lands inside the sampled window the
 * digest agrees with probability ~2^-64 per attempt (non-adversarial; it is
 * a freshness tripwire, not a MAC). An edit OUTSIDE the window is invisible
 * here — which is why the digest is never the sole guard: the stat identity
 * (ctime/inode) is exact and costs nothing, and this only has to catch the
 * residual same-identity case on the paths that already re-read.
 */
function sampleDigestOf(content: string): string {
  const sample =
    content.length <= SAMPLE_BYTES * 2
      ? content
      : `${content.slice(0, SAMPLE_BYTES)}\u0000${content.slice(-SAMPLE_BYTES)}`;
  let lane1 = 0x811c9dc5 | 0;
  let lane2 = 0x27d4eb2f | 0;
  for (let i = 0; i < sample.length; i += 1) {
    const code = sample.charCodeAt(i);
    lane1 = Math.imul(lane1 ^ code, 0x01000193);
    lane2 = Math.imul(lane2 ^ code, 0x5bd1e995);
  }
  return `${(lane1 >>> 0).toString(16).padStart(8, "0")}${(lane2 >>> 0)
    .toString(16)
    .padStart(8, "0")}`;
}

/**
 * DB-009 rework: the record-time ceiling a chunk's OWN bytes prove.
 *
 * Returns the epoch-ms instant of a row `timestamp`, or `null` when the value
 * cannot be bounded EXACTLY. `undefined`/absent (no timestamp at all) is not
 * an error — such rows sort NULLS LAST in DuckDB and can never outrank a
 * non-NULL page cut, so they contribute nothing to the ceiling.
 *
 * Only instants carrying an explicit UTC designator (`Z` or `±HH:MM`) are
 * accepted: a bare wall-clock string is parsed by `Date.parse` in the host's
 * local zone while DuckDB's `try_cast(... AS TIMESTAMP)` treats it as UTC, and
 * a zone skew would let the ceiling read EARLIER than the row really sorts —
 * exactly the wrong direction for a page proof. Anything else is `null`
 * (unknown), which fails closed at the call site.
 */
function rowTimestampEpochMs(value: unknown): number | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (trimmed === "") return null;
  if (!/(?:Z|[+-]\d{2}:\d{2})$/i.test(trimmed)) return null;
  const ms = Date.parse(trimmed);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * DB-009: does the cached entry still describe this file?
 *
 * ctimeMs/ino are the exactness anchor for an in-place rewrite: `touch -r`
 * restores mtime but the utimes call itself stamps a fresh ctime, and an
 * atomic replace changes the inode. Both are free — statSync already
 * returned them.
 *
 * DB-009-R2 CAVEAT: on filesystems that never advance ctime, ALL FOUR fields
 * can stay byte-identical across a rewrite, so agreement here is necessary
 * but no longer sufficient — the caller additionally verifies the hit
 * against a bounded content sample (verifyCachedEntry).
 */
function sameStatIdentity(cached: ScanCacheEntry, stat: fs.Stats): boolean {
  return (
    cached.size === stat.size &&
    cached.mtimeMs === stat.mtimeMs &&
    cached.ctimeMs === stat.ctimeMs &&
    cached.ino === stat.ino
  );
}

/**
 * DB-009-R2: two-lane FNV-1a over raw BYTES (same lanes as sampleDigestOf) —
 * the verify digest must be reproducible from a positional read, and a
 * byte-level hash is independent of UTF-8 decoding boundaries.
 */
function verifyDigestOfBytes(buf: Buffer): string {
  let lane1 = 0x811c9dc5 | 0;
  let lane2 = 0x27d4eb2f | 0;
  for (let i = 0; i < buf.length; i += 1) {
    const byte = buf[i] ?? 0;
    lane1 = Math.imul(lane1 ^ byte, 0x01000193);
    lane2 = Math.imul(lane2 ^ byte, 0x5bd1e995);
  }
  return `${(lane1 >>> 0).toString(16).padStart(8, "0")}${(lane2 >>> 0)
    .toString(16)
    .padStart(8, "0")}`;
}

/** Hash the whole buffer if small, otherwise only its bounded end windows. */
function verifyDigestOfBuffer(buf: Buffer): string {
  const sample = buf.length <= VERIFY_SAMPLE_BYTES * 2
    ? buf
    : Buffer.concat([
        buf.subarray(0, VERIFY_SAMPLE_BYTES),
        buf.subarray(buf.length - VERIFY_SAMPLE_BYTES),
      ]);
  return verifyDigestOfBytes(sample);
}

/** Fill `buf` completely from `fd` at `position`; throw on short read. */
function readWindowInto(fd: number, buf: Buffer, position: number): void {
  let read = 0;
  while (read < buf.length) {
    const n = fs.readSync(fd, buf, read, buf.length - read, position + read);
    if (n <= 0) throw new Error(`short read at ${position + read}`);
    read += n;
  }
}

/**
 * DB-009-R2: fingerprint the bytes a stat-identical hit must still agree with.
 *
 * Reads the SAME window sampleDigestOf's rule implies — whole content for a
 * chunk of at most 2 * VERIFY_SAMPLE_BYTES, else head+tail — but at the byte
 * level via positional reads, so the verify never costs a full-file read.
 * Returns null when the read itself fails (file vanished mid-verify): the
 * caller falls through to the full read path, which reports it properly.
 */
function readVerifyDigest(abs: string, size: number): string | null {
  let fd: number;
  try {
    fd = fs.openSync(abs, "r");
  } catch {
    return null;
  }
  try {
    if (size <= VERIFY_SAMPLE_BYTES * 2) {
      const whole = Buffer.alloc(size);
      readWindowInto(fd, whole, 0);
      return verifyDigestOfBuffer(whole);
    }
    const head = Buffer.alloc(VERIFY_SAMPLE_BYTES);
    const tail = Buffer.alloc(VERIFY_SAMPLE_BYTES);
    readWindowInto(fd, head, 0);
    readWindowInto(fd, tail, size - VERIFY_SAMPLE_BYTES);
    return verifyDigestOfBuffer(Buffer.concat([head, tail]));
  } catch {
    return null;
  } finally {
    try {
      fs.closeSync(fd);
    } catch {
      // close after a failed open/read is best-effort only
    }
  }
}

/**
 * DB-009-R2: verify a stat-identical cache hit against the file's bytes.
 *
 * Returns true when the bounded content sample agrees with the cached entry
 * (serve the cached verdict). Returns false when the sample PROVES the bytes
 * moved — a rewrite that kept size, mtime, ctime AND inode unchanged, which
 * is exactly the class a ctime-inert filesystem produces and a stat-only
 * identity can never see — or when the file became unreadable, in which case
 * the full read path re-derives (and reports) the truth.
 */
function verifyCachedEntry(
  abs: string,
  size: number,
  cached: ScanCacheEntry,
): boolean {
  if (cached.verifyDigest === undefined) return true; // pre-R2 entry: nothing to compare
  const actual = readVerifyDigest(abs, size);
  if (actual === null) return false;
  return actual === cached.verifyDigest;
}

/**
 * Scan chunk files for malformed (unparseable) lines.
 *
 * Blank lines are not records and are never counted. Results are cached per
 * full stat identity (path, size, mtimeMs, ctimeMs, ino) so a hot read does
 * not re-parse unchanged chunks.
 */
export function scanMalformedLines(files: string[]): CorruptionReport {
  return scanMalformedLinesDetailed(files).report;
}

/**
 * PERF-DUCKBRAIN-003: scanMalformedLines plus the per-file identity observed.
 *
 * The scan and cache behavior are the same statSync → identity check → read →
 * parse chain as scanMalformedLines; the addition is that the stat every
 * scanFile already took is REPORTED instead of discarded, so the serving read
 * path can key a content-derived total cache on the same freshness signal the
 * corruption verdict uses. The one DB-009 change to that chain is the identity
 * itself (ctime/inode + bounded content digest — see ChunkFileStat), which
 * makes an in-place rewrite with a restored mtime a cache MISS instead of a
 * silent stale hit.
 */
export function scanMalformedLinesDetailed(files: string[]): DetailedScanResult {
  const found: MalformedFile[] = [];
  const fileStats: ChunkFileStat[] = [];
  for (const file of files) {
    const scanned = scanFileWithStat(file);
    found.push(...scanned.files);
    fileStats.push(scanned.stat);
  }
  return {
    report: {
      skipped: found.reduce((total, entry) => total + entry.skipped, 0),
      files: found,
    },
    fileStats,
  };
}

function scanFileWithStat(filePath: string): {
  files: MalformedFile[];
  stat: ChunkFileStat;
} {
  const abs = path.resolve(filePath);

  let stat: fs.Stats;
  try {
    stat = fs.statSync(abs);
    scanMetrics.statChecks += 1;
  } catch {
    // A missing chunk is not corruption — it is simply absent.
    return {
      files: [],
      stat: { path: abs, size: 0, mtimeMs: 0, ctimeMs: 0, ino: 0, present: false },
    };
  }

  // DB-009: stat BEFORE the read, exactly as before — a chunk that grows
  // between these two calls is cached under the pre-growth identity, so the
  // next scan sees a different identity and re-parses. Conservative by
  // construction, which is the only safe direction for a freshness cache.
  const cached = scanCache.get(abs);
  if (cached && sameStatIdentity(cached, stat)) {
    // DB-009-R2: a stat-identical hit is no longer trusted blind. On a
    // filesystem that never advances ctime, an in-place rewrite leaves ALL
    // FOUR stat fields byte-identical and the old detector never fired —
    // the chunk was served from its stale verdict forever. The bounded
    // content verify is the identity signal that does not need ctime
    // movement: sample the bytes, compare, and only then serve.
    if (verifyCachedEntry(abs, stat.size, cached)) {
      scanMetrics.cacheHits += 1;
      scanMetrics.hitVerifies += 1;
      return {
        files: cached.files,
        stat: {
          path: abs,
          size: stat.size,
          mtimeMs: stat.mtimeMs,
          ctimeMs: stat.ctimeMs,
          ino: stat.ino,
          sampleDigest: cached.sampleDigest,
          latestRowTsMs: cached.latestRowTsMs,
          present: true,
        },
      };
    }
    // The verify proved the content moved under an unchanged stat identity.
    // Fall through to the full read+parse: the `if (cached)` branch below
    // counts the invalidation, the recomputed digest lands in
    // sampleDigestChanges, and the re-read lands in contentReads.
    scanMetrics.hitVerifyContentChanges += 1;
  }
  if (cached) scanMetrics.identityChanges += 1;
  else scanMetrics.cacheMisses += 1;

  let content: string;
  /** DB-009-R2: fingerprint of the RAW bytes — see the cache write below. */
  let rawVerifyDigest: string;
  try {
    const raw = fs.readFileSync(abs);
    // Hash the BYTES AS READ, never a re-encoded copy: a chunk can contain
    // invalid UTF-8 (that is what a torn line often is), and decoding +
    // re-encoding is lossy there — a digest computed from `Buffer.from(
    // content, "utf-8")` would disagree with the file on every hit and
    // force a spurious full re-read each scan.
    rawVerifyDigest = verifyDigestOfBuffer(raw);
    content = raw.toString("utf-8");
  } catch {
    scanMetrics.unreadable += 1;
    return {
      files: [],
      stat: {
        path: abs,
        size: stat.size,
        mtimeMs: stat.mtimeMs,
        ctimeMs: stat.ctimeMs,
        ino: stat.ino,
        present: true,
      },
    };
  }
  scanMetrics.contentReads += 1;

  const lines = content.split("\n");
  let skipped = 0;
  let firstLine = 0;
  // DB-009 rework: content-derived record-time ceiling, computed from the
  // parse the scan already performs (no extra read, no extra hashing).
  // `null` = a timestamp was present but unbounded → fail closed downstream.
  let latestRowTsMs: number | null = Number.NEGATIVE_INFINITY;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (line.trim() === "") continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      skipped += 1;
      if (firstLine === 0) firstLine = i + 1;
      continue;
    }
    if (latestRowTsMs === null) continue;
    if (typeof parsed !== "object" || parsed === null) continue;
    const rawTimestamp = (parsed as { timestamp?: unknown }).timestamp;
    // An absent timestamp is not a bound: such rows sort NULLS LAST and can
    // never enter a non-NULL page window, so they cannot raise the ceiling.
    if (rawTimestamp === undefined || rawTimestamp === null) continue;
    const bound = rowTimestampEpochMs(rawTimestamp);
    if (bound === null) latestRowTsMs = null;
    else if (bound > latestRowTsMs) latestRowTsMs = bound;
  }

  const files: MalformedFile[] =
    skipped > 0 ? [{ path: abs, line: firstLine, skipped }] : [];

  // DB-009: free content fingerprint — the bytes are already in memory.
  const sampleDigest = sampleDigestOf(content);
  if (cached && cached.sampleDigest !== sampleDigest) {
    scanMetrics.sampleDigestChanges += 1;
  }

  // PERF-017: bounded oldest-entry eviction (Map iterates insertion order).
  // The old whole-map clear dropped every OTHER namespace's warm entries the
  // moment one namespace crossed the cap, so a long-lived daemon re-parsed
  // essentially every chunk on every list request.
  if (scanCache.size >= MAX_CACHE_ENTRIES) {
    const oldest = scanCache.keys().next().value;
    if (oldest !== undefined) scanCache.delete(oldest);
  }
  scanCache.set(abs, {
    size: stat.size,
    mtimeMs: stat.mtimeMs,
    ctimeMs: stat.ctimeMs,
    ino: stat.ino,
    sampleDigest,
    verifyDigest: rawVerifyDigest,
    latestRowTsMs,
    files,
  });
  return {
    files,
    stat: {
      path: abs,
      size: stat.size,
      mtimeMs: stat.mtimeMs,
      ctimeMs: stat.ctimeMs,
      ino: stat.ino,
      sampleDigest,
      latestRowTsMs,
      present: true,
    },
  };
}

/**
 * Emit ONE stderr line per corrupt chunk (deduped per process).
 *
 * Shared by the serving read path and `readFromJsonl` so both readers say
 * exactly the same thing about the same bytes.
 *
 * @returns true when something was printed.
 */
export function warnMalformedFile(
  file: MalformedFile,
  sink: (message: string) => void = (message) => console.error(message),
): boolean {
  const key = `${file.path}:${file.line}:${file.skipped}`;
  if (warned.has(key)) return false;
  warned.add(key);
  const noun = file.skipped === 1 ? "record" : "records";
  sink(
    `WARNING: ${file.skipped} malformed ${noun} skipped in ${file.path}:${file.line} — run \`duckbrain squash --segments\` to repair`,
  );
  return true;
}

/** Emit the shared warning for every corrupt chunk in a report. */
export function warnOnCorruption(
  report: CorruptionReport,
  sink?: (message: string) => void,
): boolean {
  let warnedAny = false;
  for (const file of report.files) {
    if (warnMalformedFile(file, sink)) warnedAny = true;
  }
  return warnedAny;
}

/** Collect every `*.jsonl` chunk under a namespace directory (sorted). */
export function collectNamespaceChunkFiles(namespacePath: string): string[] {
  const out: string[] = [];

  const walk = (dir: string): void => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile() && entry.name.endsWith(".jsonl")) {
        out.push(full);
      }
    }
  };

  walk(namespacePath);
  out.sort();
  return out;
}

/**
 * Scan a whole namespace and warn about any corruption.
 * Convenience entry point for the CLI (`recall`, `search`, `status`).
 */
export function auditNamespace(
  namespacePath: string,
  warn = true,
): CorruptionReport {
  const report = scanMalformedLines(collectNamespaceChunkFiles(namespacePath));
  if (warn) warnOnCorruption(report);
  return report;
}

/** Human-readable one-liner for a degraded status/health surface. */
export function describeCorruption(report: CorruptionReport): string {
  if (report.skipped === 0) return "no malformed records";
  const first = report.files[0];
  const where = first ? `${first.path}:${first.line}` : "unknown file";
  const noun = report.skipped === 1 ? "record" : "records";
  return `${report.skipped} malformed ${noun} skipped in ${where}`;
}

/** Test/CLI helper: drop cached scan results (used after a repair). */
export function resetCorruptionCache(): void {
  scanCache.clear();
  warned.clear();
  // DB-009: counters describe the cache's behavior since the last reset, so a
  // cache reset resets them too.
  __corruptionScanForTests("reset");
}
