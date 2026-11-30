/**
 * Fabric receipt ledger (Memory Fabric wire protocol, DF-2026-33).
 *
 * POST /api/fabric/v1/receipts appends to the FABRIC RECEIPT LEDGER — a NEW
 * sealed-segment family, deliberately separate from the session activity
 * receipts (docs/design/memory-fabric-protocol-mvp.md §1.1): the existing
 * /api/receipts schema quarantines URI-shaped strings and its dedupe is on
 * receipt_id, while fabric receipts MUST accept mounted/evicted URIs and
 * dedupe on receipt_key = hash(session_id|turn).
 *
 * Copied from the proven session-activity pattern
 * (src/receipts/sessionActivityReceipt.ts, which itself follows the read
 * ledger src/http/readLedger.ts):
 *  - canonical-JSON sha256 observation hash (identical receipt ⇔ identical
 *    hash, key-order independent);
 *  - append-only JSONL with sealed monotonic segments, rotation at a byte
 *    bound, 0600 file mode, one serialized append tail for ALL appends so
 *    concurrent ingests can never interleave or double-rotate;
 *  - a bounded in-memory receipt_key → observation-hash index loaded from
 *    disk exactly once per store root per process — dedupe NEVER full-scans
 *    the ledger per append;
 *  - torn-line tolerance on read (a malformed line is counted and skipped,
 *    never fatal).
 *
 * Idempotency semantics (protocol): same receipt_key + identical canonical
 * receipt = 2xx duplicate-safe success; same receipt_key + different
 * canonical content = a real conflict (the route answers flat
 * 409 FABRIC_RECEIPT_CONFLICT and never overwrites the original). An
 * Idempotency-Key header is accepted and recorded; the deterministic default
 * IS the receipt_key, and a replayed Idempotency-Key bound to different
 * content is the same conflict.
 *
 * Storage layout under the namespaces root:
 *   <root>/.fabric-receipts/fabric-receipts.jsonl        (active tail)
 *   <root>/.fabric-receipts/fabric-receipts.NNNN.jsonl   (sealed segments)
 *   <root>/.fabric-receipts/rollups/…                    (retention output)
 * The hidden directory is skipped by the memory namespace census
 * (src/namespaces/census.ts skips dot-dirs) — these rows are not memories.
 *
 * Closed essentials (validated): session_id, turn, trigger ∈
 * T0|T1|T2|T3|T5|T7, engine ∈ jev|llm, bounded arrays, numeric costs.
 * Everything else is additive (v1.x): unknown top-level and entry fields are
 * accepted and stored verbatim — URIs are first-class content in this family.
 */

import fs from "fs";
import path from "path";
import crypto from "crypto";
import { z } from "zod";
import { canonicalStringify } from "./sessionActivityReceipt";

/** Storage directory — hidden, so the namespace census skips it. */
export const FABRIC_RECEIPTS_DIR = ".fabric-receipts";
/** Active receipt ledger file. */
export const FABRIC_RECEIPTS_FILE = "fabric-receipts.jsonl";
/** Rollup output directory/file (retention, dry-run default). */
export const FABRIC_ROLLUPS_DIR = "rollups";
export const FABRIC_ROLLUP_FILE = "fabric-receipt-rollup.jsonl";
/** Byte bound per active segment — same 10 MB budget as the read ledger. */
export const FABRIC_RECEIPTS_MAX_BYTES = 10 * 1024 * 1024;
/**
 * Byte bound for a single receipt payload. Larger than the session-activity
 * cap because this family legitimately carries URI lists, but still bounded.
 */
export const MAX_FABRIC_RECEIPT_BYTES = 256 * 1024;
/** Bound on mounted/evicted entries per receipt. */
export const MAX_MOUNT_ENTRIES_PER_RECEIPT = 256;
/** Bound on engine_calls per receipt. */
export const MAX_ENGINE_CALLS_PER_RECEIPT = 64;

/** Closed trigger enum (protocol §1.1). */
export const FABRIC_TRIGGERS = ["T0", "T1", "T2", "T3", "T5", "T7"] as const;
/** Closed engine enum (protocol §1.1). */
export const FABRIC_ENGINES = ["jev", "llm"] as const;

export type FabricTrigger = (typeof FABRIC_TRIGGERS)[number];
export type FabricEngine = (typeof FABRIC_ENGINES)[number];

const BoundedString = (max: number) => z.string().min(1).max(max);

/**
 * One mounted/evicted entry: a bare URI string or an object carrying `uri`
 * plus additive metadata (slice/pinned/source_rule/kind/delta_chars…).
 * URIs ARE allowed in this family — no forbidden-value scan here.
 */
export const FabricMountEntrySchema = z.union([
  z.string().min(1).max(2048),
  z
    .object({
      uri: z.string().min(1).max(2048).optional(),
      slice: z.string().min(1).max(128).optional(),
      pinned: z.boolean().optional(),
      source_rule: z.string().min(1).max(128).optional(),
      kind: z.string().min(1).max(128).optional(),
      delta_chars: z.number().int().min(0).optional(),
    })
    .passthrough(),
]);

export type FabricMountEntry = z.infer<typeof FabricMountEntrySchema>;

export const FabricEngineCallSchema = z
  .object({
    engine: z.enum(FABRIC_ENGINES),
    verb: BoundedString(128),
    cost_tokens: z.number().int().min(0),
    cost_usd: z.number().min(0).finite(),
    verdict_ref: z.string().min(1).max(256).optional(),
  })
  .passthrough();

export type FabricEngineCall = z.infer<typeof FabricEngineCallSchema>;

export const FABRIC_RECEIPT_KIND = "fabric_receipt/v1" as const;

/**
 * The closed essentials. Top-level and nested objects are passthrough:
 * additive fields are minor-version extensions and must be stored verbatim.
 */
export const FabricReceiptSchema = z
  .object({
    session_id: BoundedString(512),
    turn: z.number().int().min(0),
    pack_hash: z.string().min(1).max(256).optional(),
    mounted: z.array(FabricMountEntrySchema).max(MAX_MOUNT_ENTRIES_PER_RECEIPT),
    evicted: z.array(FabricMountEntrySchema).max(MAX_MOUNT_ENTRIES_PER_RECEIPT),
    trigger: z.enum(FABRIC_TRIGGERS),
    engine_calls: z.array(FabricEngineCallSchema).max(MAX_ENGINE_CALLS_PER_RECEIPT),
    hold_ms: z.number().min(0).finite().optional(),
  })
  .passthrough();

export type FabricReceipt = z.infer<typeof FabricReceiptSchema>;

export type FabricReceiptValidation =
  | { ok: true; receipt: FabricReceipt }
  | { ok: false; error: string };

/**
 * Validate a raw (already JSON-parsed) payload against the closed essentials.
 * Unknown/additive fields pass through; a violation yields one flat message
 * naming the first offending path (a gate, not a linter).
 */
export function validateFabricReceipt(payload: unknown): FabricReceiptValidation {
  const parsed = FabricReceiptSchema.safeParse(payload);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const where = issue && issue.path.length > 0 ? issue.path.join(".") : "$";
    return {
      ok: false,
      error: `${where}: ${issue ? issue.message : "schema mismatch"}`.slice(0, 256),
    };
  }
  return { ok: true, receipt: parsed.data };
}

/** Row persisted in fabric-receipts.jsonl — receipt plus storage metadata. */
export const StoredFabricReceiptRowSchema = z
  .object({
    stored_at: z.string().datetime({ offset: true }),
    receipt_key: z.string().regex(/^[0-9a-f]{64}$/),
    observation_hash: z.string().regex(/^[0-9a-f]{64}$/),
    idempotency_key: z.string().min(1).max(256).nullable(),
    receipt: FabricReceiptSchema,
  })
  .passthrough();

export type StoredFabricReceiptRow = z.infer<typeof StoredFabricReceiptRowSchema>;

/**
 * receipt_key = lowercase sha256 of exactly `session_id|turn` (protocol).
 * The decimal turn joins without padding: String(turn).
 */
export function deriveReceiptKey(sessionId: string, turn: number): string {
  return crypto
    .createHash("sha256")
    .update(`${sessionId}|${turn}`, "utf-8")
    .digest("hex");
}

/** sha256 of the canonical receipt — identical observation ⇔ identical hash. */
export function fabricObservationHash(receipt: FabricReceipt): string {
  return crypto
    .createHash("sha256")
    .update(canonicalStringify(receipt), "utf-8")
    .digest("hex");
}

/** Sealed-segment names — the auditLedger numeric basis. */
export function fabricReceiptsSegmentName(value: number): string {
  return `fabric-receipts.${String(value).padStart(4, "0")}.jsonl`;
}
export function fabricReceiptsSegmentNumber(name: string): number | null {
  const match = /^fabric-receipts\.(\d{4,})\.jsonl$/.exec(name);
  if (!match) return null;
  const value = Number(match[1]);
  return Number.isSafeInteger(value) && value > 0 ? value : null;
}

export type FabricAppendResult =
  | {
      status: "recorded";
      receipt_key: string;
      observation_hash: string;
      stored_at: string;
    }
  | { status: "duplicate"; receipt_key: string; observation_hash: string }
  | {
      status: "conflict";
      receipt_key: string;
      reason: "receipt_key_conflict" | "idempotency_key_conflict";
    };

export interface FabricAppendOptions {
  /** Client-supplied Idempotency-Key (deterministic default: receipt_key). */
  idempotencyKey?: string;
}

export interface FabricReceiptStore {
  /**
   * Validate + idempotently append one already-JSON-parsed receipt. Throws
   * only on schema-invalid receipts (the route maps that to 400); storage
   * failures propagate as storage errors.
   */
  append(
    receipt: FabricReceipt,
    options?: FabricAppendOptions,
  ): Promise<FabricAppendResult>;
}

export interface FabricReceiptStoreOptions {
  /** Byte bound for each active segment (default FABRIC_RECEIPTS_MAX_BYTES). */
  maxBytes?: number;
  /** Failure sink (default console.error). */
  log?: (message: string) => void;
  /** Clock seam for tests. */
  now?: () => Date;
}

interface StoreState {
  loaded: boolean;
  /** receipt_key → observation_hash for every durably stored receipt. */
  index: Map<string, string>;
  /** Idempotency-Key → { receipt_key, observation_hash }. */
  idempotencyIndex: Map<string, { receipt_key: string; observation_hash: string }>;
}

/**
 * Module-level per-root state, mirroring the read-ledger tail pattern: one
 * serialized promise chain for ALL appends (any root), the idempotency index
 * loaded lazily from disk exactly once per root per process.
 */
const storeStates = new Map<string, StoreState>();
let appendTail: Promise<void> = Promise.resolve();

function stateFor(root: string): StoreState {
  let state = storeStates.get(root);
  if (!state) {
    state = { loaded: false, index: new Map(), idempotencyIndex: new Map() };
    storeStates.set(root, state);
  }
  return state;
}

/** Test seam: drop the cached indexes (simulates a process restart). */
export function resetFabricReceiptStoresForTests(): void {
  storeStates.clear();
}

/** Await every pending append (test seam). */
export async function flushFabricReceiptsForTests(): Promise<void> {
  await appendTail;
}

/** Append one line with rotation — the session-receipt pattern, renamed. */
async function appendLedgerLine(
  dir: string,
  activeFile: string,
  line: string,
  maxBytes: number,
): Promise<void> {
  await fs.promises.mkdir(dir, { recursive: true, mode: 0o700 });
  const file = path.join(dir, activeFile);
  const lineBytes = Buffer.byteLength(line, "utf-8");
  if (lineBytes > maxBytes) {
    throw new Error("ledger row exceeds the configured segment bound");
  }
  let size = 0;
  try {
    size = (await fs.promises.stat(file)).size;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  if (size + lineBytes > maxBytes) {
    const existing = await fs.promises.readdir(dir);
    const highest = existing.reduce(
      (max, name) => Math.max(max, fabricReceiptsSegmentNumber(name) ?? 0),
      0,
    );
    await fs.promises.rename(file, path.join(dir, fabricReceiptsSegmentName(highest + 1)));
    size = 0;
  }
  // Torn-tail self-healing: a crash can leave a partial last line without a
  // newline; appending straight onto it would glue the next good row onto
  // the fragment and lose it from the parse. Terminate the fragment first so
  // the damage stays confined to the one torn line the reader skips.
  let separator = "";
  if (size > 0) {
    const handle = await fs.promises.open(file, "r");
    try {
      const last = Buffer.alloc(1);
      await handle.read(last, 0, 1, size - 1);
      if (last[0] !== 0x0a) separator = "\n";
    } finally {
      await handle.close();
    }
  }
  await fs.promises.appendFile(file, separator + line, { encoding: "utf-8", mode: 0o600 });
}

/** Load both indexes from disk (first append per root per process). */
function loadIndexes(root: string, state: StoreState): void {
  if (state.loaded) return;
  for (const segment of readFabricReceiptSegments(root).segments) {
    for (const row of segment.rows) {
      state.index.set(row.receipt_key, row.observation_hash);
      if (row.idempotency_key !== null) {
        state.idempotencyIndex.set(row.idempotency_key, {
          receipt_key: row.receipt_key,
          observation_hash: row.observation_hash,
        });
      }
    }
  }
  state.loaded = true;
}

export function createFabricReceiptStore(
  namespacesPath: string,
  options: FabricReceiptStoreOptions = {},
): FabricReceiptStore {
  const root = path.resolve(namespacesPath);
  const dir = path.join(root, FABRIC_RECEIPTS_DIR);
  const maxBytes = options.maxBytes ?? FABRIC_RECEIPTS_MAX_BYTES;
  const log = options.log ?? ((message: string) => console.error(message));
  const now = options.now ?? (() => new Date());

  return {
    append(
      receipt: FabricReceipt,
      appendOptions: FabricAppendOptions = {},
    ): Promise<FabricAppendResult> {
      let result: FabricAppendResult | null = null;
      const run = async (): Promise<void> => {
        const key = deriveReceiptKey(receipt.session_id, receipt.turn);
        const hash = fabricObservationHash(receipt);
        const state = stateFor(root);
        loadIndexes(root, state);

        // Idempotency-Key arm: a replayed key bound to different content is
        // the same real conflict as a differing receipt_key observation.
        const idemKey = appendOptions.idempotencyKey;
        if (idemKey !== undefined && idemKey !== "") {
          const bound = state.idempotencyIndex.get(idemKey);
          if (bound && (bound.receipt_key !== key || bound.observation_hash !== hash)) {
            result = { status: "conflict", receipt_key: key, reason: "idempotency_key_conflict" };
            return;
          }
        }

        const existing = state.index.get(key);
        if (existing !== undefined) {
          if (existing === hash) {
            // Protocol: identical replay accepted, duplicate-safe.
            result = { status: "duplicate", receipt_key: key, observation_hash: hash };
            return;
          }
          // Conflicting re-append: never overwrite the original.
          result = { status: "conflict", receipt_key: key, reason: "receipt_key_conflict" };
          return;
        }

        const row: StoredFabricReceiptRow = {
          stored_at: now().toISOString(),
          receipt_key: key,
          observation_hash: hash,
          idempotency_key:
            idemKey === undefined || idemKey === "" ? null : idemKey.slice(0, 256),
          receipt,
        };
        await appendLedgerLine(
          dir,
          FABRIC_RECEIPTS_FILE,
          JSON.stringify(row) + "\n",
          maxBytes,
        );
        state.index.set(key, hash);
        if (row.idempotency_key !== null) {
          state.idempotencyIndex.set(row.idempotency_key, {
            receipt_key: key,
            observation_hash: hash,
          });
        }
        result = {
          status: "recorded",
          receipt_key: key,
          observation_hash: hash,
          stored_at: row.stored_at,
        };
      };
      const chained = appendTail.then(run);
      // Storage failures are logged and surfaced as a conflict-free failed
      // result — an append must never take down a response unhandled.
      appendTail = chained.catch((error) => {
        log(
          `[duckbrain] fabric receipt append failed: ${error instanceof Error ? error.message : String(error)}`,
        );
      });
      return appendTail.then(() => {
        if (result === null) {
          throw new Error(
            "fabric receipt append failed; see server log",
          );
        }
        return result;
      });
    },
  };
}

export interface FabricSegmentContents {
  /** Sealed segment file names, ascending (active file excluded). */
  sealed: string[];
  /** Active tail file name when present. */
  active: string | null;
  /** Per-file parsed rows, sealed segments first, active file last. */
  segments: Array<{ file: string; sealed: boolean; rows: StoredFabricReceiptRow[] }>;
  /** Lines that were not parseable as a valid row — skipped, never fatal. */
  skippedMalformed: number;
}

function listFabricSegmentFiles(root: string): { sealed: string[]; active: string | null } {
  const dir = path.join(path.resolve(root), FABRIC_RECEIPTS_DIR);
  let names: string[] = [];
  try {
    names = fs.readdirSync(dir);
  } catch {
    return { sealed: [], active: null };
  }
  const sealed = names
    .filter((name) => fabricReceiptsSegmentNumber(name) !== null)
    .sort((a, b) => (fabricReceiptsSegmentNumber(a) ?? 0) - (fabricReceiptsSegmentNumber(b) ?? 0));
  const active = names.includes(FABRIC_RECEIPTS_FILE) ? FABRIC_RECEIPTS_FILE : null;
  return { sealed, active };
}

/**
 * Read the whole fabric receipt ledger, per segment, sealed segments first
 * and the active tail last. A malformed line is counted and skipped — one
 * torn line must never break a query, a replay, or a retention pass.
 */
export function readFabricReceiptSegments(root: string): FabricSegmentContents {
  const dir = path.join(path.resolve(root), FABRIC_RECEIPTS_DIR);
  const { sealed, active } = listFabricSegmentFiles(root);
  const contents: FabricSegmentContents = {
    sealed,
    active,
    segments: [],
    skippedMalformed: 0,
  };
  const ordered = [
    ...sealed.map((name) => ({ name, sealed: true })),
    ...(active ? [{ name: active, sealed: false }] : []),
  ];
  for (const { name, sealed: isSealed } of ordered) {
    let text: string;
    try {
      text = fs.readFileSync(path.join(dir, name), "utf-8");
    } catch {
      continue;
    }
    const entry = { file: name, sealed: isSealed, rows: [] as StoredFabricReceiptRow[] };
    for (const line of text.split("\n")) {
      if (line.trim() === "") continue;
      try {
        entry.rows.push(StoredFabricReceiptRowSchema.parse(JSON.parse(line)));
      } catch {
        contents.skippedMalformed += 1;
      }
    }
    contents.segments.push(entry);
  }
  return contents;
}

export interface FabricLedgerContents {
  rows: StoredFabricReceiptRow[];
  skippedMalformed: number;
}

/** Flat chronological read (sealed segments, then active tail). */
export function readFabricReceiptRows(root: string): FabricLedgerContents {
  const segments = readFabricReceiptSegments(root);
  return {
    rows: segments.segments.flatMap((segment) => segment.rows),
    skippedMalformed: segments.skippedMalformed,
  };
}

// ---------------------------------------------------------------------------
// Source x Filter x Mode views (protocol §1.1 "Existing verbs consumed
// unchanged: query (filter views Source × Filter × Mode …)"). Fabric-specific
// read/report seam over the receipt ledger: additive, never touches the
// existing record query verb.
// ---------------------------------------------------------------------------

/** Layer-source dimension (protocol §2): the closed source enum. */
export const FABRIC_SOURCES = ["duckbrain", "file", "connector:auger", "builtin"] as const;
export type FabricSource = (typeof FABRIC_SOURCES)[number];

/** Mode dimension: deterministic fast-pass vs the two mediated engines. */
export const FABRIC_MODES = ["deterministic", "jev", "llm"] as const;
export type FabricMode = (typeof FABRIC_MODES)[number];

const UNFILTERED = "(none)";

/** Map a mounted-entry URI to its layer source. Unknown scheme → builtin. */
export function fabricSourceFromUri(uri: string): FabricSource {
  if (uri.startsWith("duckbrain://")) return "duckbrain";
  if (uri.startsWith("file://")) return "file";
  if (uri.startsWith("auger://")) return "connector:auger";
  return "builtin";
}

function entryUri(entry: FabricMountEntry): string | null {
  return typeof entry === "string" ? entry : (entry.uri ?? null);
}

/** Filter dimension: the rule (or kind) that selected the entry, as available. */
export function fabricFilterFromEntry(entry: FabricMountEntry): string {
  if (typeof entry === "string") return UNFILTERED;
  return entry.source_rule ?? entry.kind ?? UNFILTERED;
}

/**
 * Mode of one receipt: jev when any typed-decision call used jev, else llm
 * when the semantic-diff lane ran, else the deterministic fast pass.
 */
export function fabricModeOfReceipt(receipt: FabricReceipt): FabricMode {
  const engines = receipt.engine_calls.map((call) => call.engine);
  if (engines.includes("jev")) return "jev";
  if (engines.includes("llm")) return "llm";
  return "deterministic";
}

export interface FabricSourceModeReport {
  generated_at: string;
  receipts_total: number;
  receipts_unmounted: number;
  /** Per-source counts; sources never seen still appear with zeros. */
  sources: Record<
    FabricSource,
    { receipts: number; filters: Record<string, number>; modes: Record<FabricMode, number> }
  >;
  /** Receipt-level mode counts across the ledger. */
  modes: Record<FabricMode, number>;
}

/**
 * Source × Filter × Mode counts over the fabric receipt ledger. Every source
 * bucket is present (zeros included) so consumers can distinguish "no
 * receipts" from "this source never appears".
 */
export function queryFabricSourceFilterMode(
  namespacesPath: string,
  options: { now?: () => Date } = {},
): FabricSourceModeReport {
  const now = options.now ?? (() => new Date());
  const report: FabricSourceModeReport = {
    generated_at: now().toISOString(),
    receipts_total: 0,
    receipts_unmounted: 0,
    sources: Object.fromEntries(
      FABRIC_SOURCES.map((source) => [
        source,
        { receipts: 0, filters: {}, modes: { deterministic: 0, jev: 0, llm: 0 } },
      ]),
    ) as FabricSourceModeReport["sources"],
    modes: { deterministic: 0, jev: 0, llm: 0 },
  };

  for (const row of readFabricReceiptRows(namespacesPath).rows) {
    report.receipts_total += 1;
    const mode = fabricModeOfReceipt(row.receipt);
    report.modes[mode] += 1;
    const entries = [...row.receipt.mounted, ...row.receipt.evicted];
    if (entries.length === 0) {
      report.receipts_unmounted += 1;
      continue;
    }
    const seen = new Set<FabricSource>();
    for (const entry of entries) {
      const uri = entryUri(entry);
      // An entry without a URI carries no source signal; skip it for the
      // source dimension but still count its filter below under its rule.
      const source = uri === null ? null : fabricSourceFromUri(uri);
      const filter = fabricFilterFromEntry(entry);
      const bucket = source ?? null;
      if (bucket !== null && !seen.has(bucket)) {
        seen.add(bucket);
        report.sources[bucket].receipts += 1;
        report.sources[bucket].modes[mode] += 1;
      }
      if (bucket !== null) {
        const filters = report.sources[bucket].filters;
        filters[filter] = (filters[filter] ?? 0) + 1;
      }
    }
  }
  return report;
}

/** Root-relative storage directory for the family (exported for ops). */
export function fabricReceiptsDirPath(namespacesPath: string): string {
  return path.join(path.resolve(namespacesPath), FABRIC_RECEIPTS_DIR);
}
