/**
 * Fabric receipt retention (Memory Fabric protocol §1.1, DF-2026-33).
 *
 * "Retention ships in MVP (nothing prunes table rows today)": rewrites/rolls
 * up fabric receipt segments older than a configurable 30–90 day window into
 * a per-(session, day) rollup ledger, and plans (and, only when explicitly
 * enabled with a writer, applies) the GC of inactive fabric mounts/bindings.
 *
 * Hard rules, in order:
 *  - DRY-RUN BY DEFAULT: without `apply: true` nothing on disk changes — the
 *    report is the whole output. `planFabricRetention` FORCES dry-run.
 *  - The ACTIVE segment (`fabric-receipts.jsonl`) is the writer's append
 *    tail and is never rewritten or deleted; rows in it that are older than
 *    the window are reported as `deferred_active_old` and picked up after
 *    rotation seals the segment. Retention works at whole-sealed-segment
 *    granularity, so it can never fight segment consolidation or interleave
 *    with concurrent appends.
 *  - Rollups merge additively per (session, day): deleting the rolled-up
 *    segments makes re-running idempotent, and a later pass over new
 *    segments for the same (session, day) adds its counts.
 *  - GC of mounts/bindings is plan-only unless BOTH gc.enabled AND a
 *    gc.writerFactory are provided — the ops layer never mutates declared
 *    fabric tables on its own initiative.
 *
 * Importable (`runFabricRetention`) and CLI-exposed
 * (src/cli/fabric-retention.ts, `duckbrain fabric-retention --apply`).
 */

import fs from "fs";
import path from "path";
import {
  FABRIC_RECEIPTS_DIR,
  FABRIC_RECEIPTS_FILE,
  FABRIC_ROLLUPS_DIR,
  FABRIC_ROLLUP_FILE,
  fabricReceiptsSegmentNumber,
  fabricModeOfReceipt,
  fabricSourceFromUri,
  readFabricReceiptSegments,
  type FabricMountEntry,
  type FabricSource,
  type StoredFabricReceiptRow,
} from "../receipts/fabricReceipt";

/** Window bounds (protocol: 30–90 days). Values outside are clamped. */
export const FABRIC_RETENTION_MIN_WINDOW_DAYS = 30;
export const FABRIC_RETENTION_MAX_WINDOW_DAYS = 90;
export const FABRIC_RETENTION_DEFAULT_WINDOW_DAYS = 90;
/** Default inactivity threshold for mount/binding GC. */
export const FABRIC_GC_DEFAULT_DAYS = 30;

export interface FabricGcWriterInput {
  ns: string;
  table: string;
  op: "insert" | "update" | "delete";
  record: unknown;
  principal: undefined;
  targetPath?: string;
  partitionPath?: string;
}

export interface FabricGcWriter {
  enqueue(input: FabricGcWriterInput): Promise<unknown>;
}

export interface FabricGcOptions {
  /** GC never runs unless this is explicitly true. */
  enabled?: boolean;
  /** Inactivity threshold in days (default 30). */
  days?: number;
  /**
   * Namespaces to inspect for the declared fabric_mounts/fabric_binding
   * tables. Explicit list — retention never sweeps every namespace blindly.
   */
  namespaces?: string[];
  /** Declared table names (defaults per protocol §1.1). */
  mountsTable?: string;
  bindingTable?: string;
  /**
   * Writer used to apply tombstones. Absent → GC stays at plan level even
   * with apply:true (reported honestly in the gc section).
   */
  writerFactory?: (namespace: string) => FabricGcWriter;
  /** Clock seam for tests. */
  now?: () => Date;
}

export interface FabricRetentionOptions {
  /** Window in days; clamped to [30, 90] (default 90). */
  windowDays?: number;
  /** Apply mutations. Default false — dry-run. */
  apply?: boolean;
  gc?: FabricGcOptions;
  /** Clock seam for tests. */
  now?: () => Date;
}

export interface FabricRollupRow {
  rolled_up_at: string;
  window_days: number;
  session_id: string;
  /** UTC day (YYYY-MM-DD) of the rolled-up receipts' stored_at. */
  day: string;
  receipts: number;
  turns_min: number;
  turns_max: number;
  modes: Record<string, number>;
  sources: Record<string, number>;
  cost_tokens_sum: number;
  cost_usd_sum: number;
}

export interface FabricRetentionReport {
  dry_run: boolean;
  window_days: number;
  /** RFC3339 cutoff: rows strictly older are retention-eligible. */
  cutoff: string;
  segments: { sealed: number; active: boolean };
  eligible: Array<{ file: string; rows: number }>;
  retained: Array<{ file: string; rows: number; sealed: boolean }>;
  rows: {
    scanned: number;
    old: number;
    recent: number;
    /** Old rows still in the append tail — deferred, never rewritten. */
    deferred_active_old: number;
    skipped_malformed: number;
  };
  rollup: {
    file: string;
    existing_rows: number;
    new_rows: number;
    rows_after: number;
  };
  gc: {
    enabled: boolean;
    days: number;
    cutoff: string;
    namespaces_scanned: string[];
    inactive_sessions: string[];
    binding_candidates: number;
    mount_candidates: number;
    applied: number;
    note: string;
  };
  mutations: string[];
}

const DAY_MS = 24 * 60 * 60 * 1000;

function clampWindow(windowDays: number | undefined): number {
  const raw = windowDays ?? FABRIC_RETENTION_DEFAULT_WINDOW_DAYS;
  if (!Number.isFinite(raw)) return FABRIC_RETENTION_DEFAULT_WINDOW_DAYS;
  return Math.min(
    FABRIC_RETENTION_MAX_WINDOW_DAYS,
    Math.max(FABRIC_RETENTION_MIN_WINDOW_DAYS, Math.round(raw)),
  );
}

function clampGcDays(days: number | undefined): number {
  const raw = days ?? FABRIC_GC_DEFAULT_DAYS;
  if (!Number.isFinite(raw)) return FABRIC_GC_DEFAULT_DAYS;
  return Math.min(3650, Math.max(1, Math.round(raw)));
}

function rollupDir(root: string): string {
  return path.join(path.resolve(root), FABRIC_RECEIPTS_DIR, FABRIC_ROLLUPS_DIR);
}
function rollupFilePath(root: string): string {
  return path.join(rollupDir(root), FABRIC_ROLLUP_FILE);
}

function rollupKey(row: { session_id: string; day: string }): string {
  return `${row.session_id}|${row.day}`;
}

/** Torn-line tolerant read of the rollup ledger. */
function readRollupRows(root: string): FabricRollupRow[] {
  const rows: FabricRollupRow[] = [];
  let text: string;
  try {
    text = fs.readFileSync(rollupFilePath(root), "utf-8");
  } catch {
    return rows;
  }
  for (const line of text.split("\n")) {
    if (line.trim() === "") continue;
    try {
      const parsed = JSON.parse(line) as FabricRollupRow;
      if (
        typeof parsed.session_id === "string" &&
        typeof parsed.day === "string" &&
        typeof parsed.receipts === "number"
      ) {
        rows.push(parsed);
      }
    } catch {
      // Torn line — skipped, never fatal.
    }
  }
  return rows;
}

function mergeRollups(
  existing: FabricRollupRow[],
  additions: FabricRollupRow[],
  windowDays: number,
  rolledUpAt: string,
): FabricRollupRow[] {
  const merged = new Map<string, FabricRollupRow>();
  for (const row of existing) {
    merged.set(rollupKey(row), row);
  }
  for (const add of additions) {
    const key = rollupKey(add);
    const current = merged.get(key);
    if (!current) {
      merged.set(key, add);
      continue;
    }
    // Additive merge: a later pass legitimately adds counts for the same
    // (session, day) when new sealed segments age past the window.
    const modes = { ...current.modes };
    for (const [mode, count] of Object.entries(add.modes)) {
      modes[mode] = (modes[mode] ?? 0) + count;
    }
    const sources = { ...current.sources };
    for (const [source, count] of Object.entries(add.sources)) {
      sources[source] = (sources[source] ?? 0) + count;
    }
    merged.set(key, {
      ...current,
      rolled_up_at: rolledUpAt,
      window_days: Math.max(current.window_days, windowDays),
      receipts: current.receipts + add.receipts,
      turns_min: Math.min(current.turns_min, add.turns_min),
      turns_max: Math.max(current.turns_max, add.turns_max),
      modes,
      sources,
      cost_tokens_sum: current.cost_tokens_sum + add.cost_tokens_sum,
      cost_usd_sum: current.cost_usd_sum + add.cost_usd_sum,
    });
  }
  return [...merged.values()].sort((a, b) =>
    rollupKey(a) < rollupKey(b) ? -1 : rollupKey(a) > rollupKey(b) ? 1 : 0,
  );
}

function buildRollupAdditions(
  rows: StoredFabricReceiptRow[],
  windowDays: number,
  rolledUpAt: string,
): FabricRollupRow[] {
  const groups = new Map<
    string,
    { session_id: string; day: string; receipts: number; turns: number[]; modes: Record<string, number>; sources: Record<string, number>; cost_tokens_sum: number; cost_usd_sum: number }
  >();
  for (const row of rows) {
    const day = row.stored_at.slice(0, 10);
    const key = rollupKey({ session_id: row.receipt.session_id, day });
    let group = groups.get(key);
    if (!group) {
      group = {
        session_id: row.receipt.session_id,
        day,
        receipts: 0,
        turns: [],
        modes: {},
        sources: {},
        cost_tokens_sum: 0,
        cost_usd_sum: 0,
      };
      groups.set(key, group);
    }
    group.receipts += 1;
    group.turns.push(row.receipt.turn);
    const mode = fabricModeOfReceipt(row.receipt);
    group.modes[mode] = (group.modes[mode] ?? 0) + 1;
    const sourceCounts = new Map<FabricSource, number>();
    for (const entry of [...row.receipt.mounted, ...row.receipt.evicted] as FabricMountEntry[]) {
      const uri = typeof entry === "string" ? entry : (entry.uri ?? null);
      if (uri === null) continue;
      const source = fabricSourceFromUri(uri);
      sourceCounts.set(source, (sourceCounts.get(source) ?? 0) + 1);
    }
    for (const [source, count] of sourceCounts) {
      group.sources[source] = (group.sources[source] ?? 0) + count;
    }
    for (const call of row.receipt.engine_calls) {
      group.cost_tokens_sum += call.cost_tokens;
      group.cost_usd_sum += call.cost_usd;
    }
  }
  return [...groups.values()].map((group) => ({
    rolled_up_at: rolledUpAt,
    window_days: windowDays,
    session_id: group.session_id,
    day: group.day,
    receipts: group.receipts,
    turns_min: Math.min(...group.turns),
    turns_max: Math.max(...group.turns),
    modes: group.modes,
    sources: group.sources,
    cost_tokens_sum: group.cost_tokens_sum,
    cost_usd_sum: group.cost_usd_sum,
  }));
}

/** Round-trip cost sums to avoid float drift in the JSONL rollup rows. */
function cleanCost(value: number): number {
  return Math.round(value * 1e9) / 1e9;
}

/** Directories recursively under `dir` (bounded depth). */
function descendantDirs(dir: string, depth: number): string[] {
  if (depth > 16) return [];
  const out: string[] = [];
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    if (entry.isDirectory() && !entry.name.startsWith(".")) {
      const child = path.join(dir, entry.name);
      out.push(child, ...descendantDirs(child, depth + 1));
    }
  }
  return out;
}

/** Dirs matching a directory-glob prefix; `**` matches zero or more levels. */
function matchGlobDirs(parts: string[], base: string): string[] {
  let current = [base];
  for (const part of parts) {
    if (part === "**") {
      const expanded: string[] = [];
      for (const dir of current) {
        expanded.push(dir, ...descendantDirs(dir, 0));
      }
      current = [...new Set(expanded)];
      continue;
    }
    const next: string[] = [];
    for (const dir of current) {
      let entries: fs.Dirent[];
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const entry of entries) {
        if (!entry.isDirectory()) continue;
        if (part === "*" ? !entry.name.startsWith(".") : entry.name === part) {
          next.push(path.join(dir, entry.name));
        }
      }
    }
    current = next;
  }
  return current;
}

/** Collect JSONL row files for a declared table (declaration glob honored). */
function declaredTableRowFiles(nsPath: string, table: string): string[] {
  let glob = `${table}/**/*.jsonl`;
  try {
    const declaration = JSON.parse(
      fs.readFileSync(path.join(nsPath, "tables", `${table}.table.json`), "utf-8"),
    ) as { glob?: string };
    if (typeof declaration.glob === "string" && declaration.glob !== "") {
      glob = declaration.glob;
    }
  } catch {
    // No declaration — use the default table layout.
  }
  const parts = glob.split("/");
  const filePattern = parts[parts.length - 1];
  const dirs = matchGlobDirs(parts.slice(0, -1), nsPath);
  const files: string[] = [];
  for (const dir of dirs) {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      if (filePattern === "*.jsonl" ? entry.name.endsWith(".jsonl") : entry.name === filePattern) {
        files.push(path.join(dir, entry.name));
      }
    }
  }
  return files.sort().slice(0, 1000);
}

interface DeclaredRowHit {
  file: string;
  line: number;
  row: Record<string, unknown>;
}

function readDeclaredRows(nsPath: string, table: string): DeclaredRowHit[] {
  const hits: DeclaredRowHit[] = [];
  for (const file of declaredTableRowFiles(nsPath, table)) {
    let text: string;
    try {
      text = fs.readFileSync(file, "utf-8");
    } catch {
      continue;
    }
    const lines = text.split("\n");
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].trim() === "") continue;
      try {
        const parsed = JSON.parse(lines[i]) as Record<string, unknown>;
        if (parsed !== null && typeof parsed === "object") {
          hits.push({ file, line: i + 1, row: parsed });
        }
      } catch {
        // Torn line — skipped.
      }
    }
  }
  return hits;
}

function isActiveRow(row: Record<string, unknown>): boolean {
  return row.action !== "tombstone";
}

/**
 * Plan + (optionally) run fabric receipt retention. See module docblock for
 * the hard rules. Never throws on empty/absent storage — an empty ledger is
 * an empty plan.
 */
export async function runFabricRetention(
  namespacesPath: string,
  options: FabricRetentionOptions = {},
): Promise<FabricRetentionReport> {
  const root = path.resolve(namespacesPath);
  const apply = options.apply === true;
  const windowDays = clampWindow(options.windowDays);
  const now = options.now ?? (() => new Date());
  const nowMs = now().getTime();
  const cutoffMs = nowMs - windowDays * DAY_MS;
  const cutoff = new Date(cutoffMs).toISOString();

  const gcEnabled = options.gc?.enabled === true;
  const gcDays = clampGcDays(options.gc?.days);
  const gcCutoffMs = nowMs - gcDays * DAY_MS;
  const gcCutoff = new Date(gcCutoffMs).toISOString();

  const mutations: string[] = [];

  // ---- receipt segments ---------------------------------------------------
  const segments = readFabricReceiptSegments(root);
  const eligible: Array<{ file: string; rows: number }> = [];
  const retained: Array<{ file: string; rows: number; sealed: boolean }> = [];
  let rowsScanned = 0;
  let rowsOld = 0;
  let rowsRecent = 0;
  let deferredActiveOld = 0;
  const eligibleRows: StoredFabricReceiptRow[] = [];

  for (const segment of segments.segments) {
    let maxStoredAt = 0;
    let oldInSegment = 0;
    for (const row of segment.rows) {
      rowsScanned += 1;
      const ts = Date.parse(row.stored_at);
      if (Number.isFinite(ts) && ts < cutoffMs) {
        rowsOld += 1;
        oldInSegment += 1;
        if (!segment.sealed) deferredActiveOld += 1;
      } else {
        rowsRecent += 1;
      }
      if (Number.isFinite(ts)) maxStoredAt = Math.max(maxStoredAt, ts);
    }
    // Whole-sealed-segment granularity: a sealed segment is eligible only
    // when every row in it is older than the cutoff (max stored_at < cutoff)
    // and at least one row parsed. The active tail is never eligible.
    if (
      segment.sealed &&
      segment.rows.length > 0 &&
      oldInSegment === segment.rows.length &&
      maxStoredAt > 0 &&
      maxStoredAt < cutoffMs
    ) {
      eligible.push({ file: segment.file, rows: segment.rows.length });
      eligibleRows.push(...segment.rows);
    } else {
      retained.push({ file: segment.file, rows: segment.rows.length, sealed: segment.sealed });
    }
  }

  const existingRollups = readRollupRows(root);
  const additions = buildRollupAdditions(eligibleRows, windowDays, now().toISOString());
  const mergedRollups = mergeRollups(existingRollups, additions, windowDays, now().toISOString());

  // ---- GC plan ------------------------------------------------------------
  const gcNamespaces = options.gc?.namespaces ?? [];
  const mountsTable = options.gc?.mountsTable ?? "fabric_mounts";
  const bindingTable = options.gc?.bindingTable ?? "fabric_binding";
  const inactiveSessions = new Set<string>();
  let bindingCandidates = 0;
  let mountCandidates = 0;
  let gcApplied = 0;
  const gcRowsByNs = new Map<string, Array<{ table: string; hit: DeclaredRowHit }>>();

  if (gcEnabled) {
    for (const ns of gcNamespaces) {
      const nsPath = path.join(root, ns);
      if (!fs.existsSync(nsPath)) continue;
      // Binding rows carry last_activity_at; sessions older than the GC
      // cutoff are inactive.
      for (const hit of readDeclaredRows(nsPath, bindingTable)) {
        if (!isActiveRow(hit.row)) continue;
        const lastActivity = typeof hit.row.last_activity_at === "string" ? Date.parse(hit.row.last_activity_at) : NaN;
        const session = typeof hit.row.session_id === "string" ? hit.row.session_id : null;
        if (session === null) continue;
        if (Number.isFinite(lastActivity) && lastActivity < gcCutoffMs) {
          inactiveSessions.add(session);
          bindingCandidates += 1;
          const list = gcRowsByNs.get(ns) ?? [];
          list.push({ table: bindingTable, hit });
          gcRowsByNs.set(ns, list);
        }
      }
      // Mount rows: GC when their session is inactive, or when the row
      // itself carries an additive last_activity_at older than the cutoff.
      for (const hit of readDeclaredRows(nsPath, mountsTable)) {
        if (!isActiveRow(hit.row)) continue;
        const session = typeof hit.row.session_id === "string" ? hit.row.session_id : null;
        const ownLastActivity = typeof hit.row.last_activity_at === "string" ? Date.parse(hit.row.last_activity_at) : NaN;
        const inactiveBySession = session !== null && inactiveSessions.has(session);
        const inactiveByRow = Number.isFinite(ownLastActivity) && ownLastActivity < gcCutoffMs;
        if (inactiveBySession || inactiveByRow) {
          mountCandidates += 1;
          const list = gcRowsByNs.get(ns) ?? [];
          list.push({ table: mountsTable, hit });
          gcRowsByNs.set(ns, list);
        }
      }
    }
  }

  // ---- apply --------------------------------------------------------------
  if (apply && eligible.length > 0) {
    fs.mkdirSync(rollupDir(root), { recursive: true, mode: 0o700 });
    const finalPath = rollupFilePath(root);
    const tmpPath = `${finalPath}.tmp-${process.pid}-${Date.now()}`;
    const body = mergedRollups
      .map((row) =>
        JSON.stringify({
          ...row,
          cost_tokens_sum: Math.round(row.cost_tokens_sum),
          cost_usd_sum: cleanCost(row.cost_usd_sum),
        }) + "\n",
      )
      .join("");
    fs.writeFileSync(tmpPath, body, { encoding: "utf-8", mode: 0o600 });
    fs.renameSync(tmpPath, finalPath);
    mutations.push(`rollup written: ${path.relative(root, finalPath)} (${mergedRollups.length} rows)`);
    for (const segment of eligible) {
      const filePath = path.join(root, FABRIC_RECEIPTS_DIR, segment.file);
      try {
        fs.rmSync(filePath, { force: true });
        mutations.push(`sealed segment rolled up and removed: ${segment.file} (${segment.rows} rows)`);
      } catch (error) {
        mutations.push(
          `FAILED to remove sealed segment ${segment.file}: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
  }

  if (apply && gcEnabled && options.gc?.writerFactory) {
    const factory = options.gc.writerFactory;
    const stamp = now().toISOString();
    for (const [ns, list] of gcRowsByNs) {
      let writer: FabricGcWriter;
      try {
        writer = factory(ns);
      } catch {
        continue;
      }
      for (const { table, hit } of list) {
        const relative = path.relative(path.join(root, ns), hit.file).split(path.sep).join("/");
        const partitionPath = relative.includes("/")
          ? `${relative.slice(0, relative.lastIndexOf("/"))}/`
          : "";
        try {
          await writer.enqueue({
            ns,
            table,
            op: "delete",
            record: { ...hit.row, action: "tombstone", timestamp: stamp },
            principal: undefined,
            targetPath: relative,
            partitionPath,
          });
          gcApplied += 1;
        } catch {
          // A failed tombstone is reported via the applied count gap.
        }
      }
    }
    if (gcApplied > 0) {
      mutations.push(`gc tombstones applied: ${gcApplied}`);
    }
  }

  const gcNote = !gcEnabled
    ? "gc disabled (explicit enable required)"
    : options.gc?.writerFactory === undefined
      ? "plan-only: no gc.writerFactory provided — candidates reported, nothing tombstoned"
      : gcApplied < mountCandidates + bindingCandidates
        ? `${mountCandidates + bindingCandidates - gcApplied} candidate(s) failed to tombstone; see server log`
        : "all candidates tombstoned";

  return {
    dry_run: !apply,
    window_days: windowDays,
    cutoff,
    segments: { sealed: segments.sealed.length, active: segments.active !== null },
    eligible,
    retained,
    rows: {
      scanned: rowsScanned,
      old: rowsOld,
      recent: rowsRecent,
      deferred_active_old: deferredActiveOld,
      skipped_malformed: segments.skippedMalformed,
    },
    rollup: {
      file: path.relative(root, rollupFilePath(root)),
      existing_rows: existingRollups.length,
      new_rows: additions.length,
      rows_after: mergedRollups.length,
    },
    gc: {
      enabled: gcEnabled,
      days: gcDays,
      cutoff: gcCutoff,
      namespaces_scanned: gcNamespaces,
      inactive_sessions: [...inactiveSessions].sort(),
      binding_candidates: bindingCandidates,
      mount_candidates: mountCandidates,
      applied: gcApplied,
      note: gcNote,
    },
    mutations,
  };
}

/** Dry-run planning helper — identical to runFabricRetention minus apply. */
export function planFabricRetention(
  namespacesPath: string,
  options: FabricRetentionOptions = {},
): Promise<FabricRetentionReport> {
  return runFabricRetention(namespacesPath, { ...options, apply: false });
}

/** Test seam: the segment-number parser the retention report relies on. */
export { fabricReceiptsSegmentNumber as fabricSegmentNumberForOps };
export { FABRIC_RECEIPTS_FILE as FABRIC_ACTIVE_SEGMENT };
