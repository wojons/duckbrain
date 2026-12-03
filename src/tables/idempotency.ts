/**
 * REST-PK-UNIQUENESS-001 AC2 — durable Idempotency-Key bindings for table
 * writes.
 *
 * A client that retries an insert (timeout, reconnect, at-least-once queue)
 * must not append twice. When a write carries an `Idempotency-Key` header,
 * the FIRST result is bound to (namespace, scope, key) and an identical
 * replay returns that stored result instead of executing again; the same key
 * with a DIFFERENT body is a 409 `IDEMPOTENCY_CONFLICT`.
 *
 * Storage mirrors the session-activity receipt ledger
 * (src/receipts/sessionActivityReceipt.ts): one append-only JSONL ledger per
 * namespace, 0o600, module-level per-root state with a lazily-loaded index,
 * a serialized append tail so concurrent writes never interleave, and a
 * resetXForTests() seam that simulates a daemon restart. The ledger lives at
 * the namespaces ROOT (not inside the namespace dir) so it stays out of the
 * per-namespace data/git surfaces, exactly like `.duckbrain-receipts`.
 *
 * Durability: each binding is appended with a real fsync BEFORE the HTTP ack
 * is written, so a daemon restart (or crash between write and response)
 * keeps honouring the key.
 */

import fs from "fs";
import path from "path";
import crypto from "crypto";

import { canonicalStringify } from "../receipts/sessionActivityReceipt";
import { resolveNamespacesPath } from "../config";

/** Hidden dir at the namespaces root holding one ledger per namespace. */
export const IDEMPOTENCY_DIR = ".duckbrain-table-idempotency";

/** Ledger filename, one per namespace: <dir>/<ns>.jsonl. */
export const IDEMPOTENCY_LEDGER = "bindings.jsonl";

/** One stored binding: the first result of a keyed write. */
export interface IdempotencyBinding {
  /** Route scope ("insert:<table>" or "transaction"). */
  scope: string;
  /** The Idempotency-Key header exactly as sent. */
  key: string;
  /** sha256 of the canonicalized request body — replay-equality check. */
  body_hash: string;
  /** HTTP status of the stored first result. */
  status: number;
  /** JSON response body of the stored first result. */
  body: unknown;
  recorded_at: string;
}

interface StoreState {
  loaded: boolean;
  /** `${scope}\n${key}` → stored first result. */
  index: Map<string, IdempotencyBinding>;
}

/**
 * Module-level state, keyed by the LEDGER FILE (one per namespace), mirroring
 * the receipt store: the index is loaded lazily from disk exactly once per
 * namespace per process and every append goes through ONE serialized promise
 * chain.
 *
 * Note the key: it must be the per-namespace ledger path, never the shared
 * `.duckbrain-table-idempotency` DIRECTORY. Keying on the directory made two
 * namespaces share one index, so a key recorded in namespace A was replayed
 * verbatim into namespace B (lost write + cross-namespace result leak).
 */
const storeStates = new Map<string, StoreState>();
let appendTail: Promise<void> = Promise.resolve();

function stateFor(ledger: string): StoreState {
  let state = storeStates.get(ledger);
  if (!state) {
    state = { loaded: false, index: new Map() };
    storeStates.set(ledger, state);
  }
  return state;
}

/** Test seam: drop the cached bindings (simulates a daemon restart). */
export function resetTableIdempotencyStoresForTests(): void {
  storeStates.clear();
}

function ledgerPath(ns: string): string {
  return path.join(resolveNamespacesPath(), IDEMPOTENCY_DIR, `${ns}.jsonl`);
}

function indexKey(scope: string, key: string): string {
  return `${scope}\n${key}`;
}

/** Canonical hash of a request body — the replay-equality token. */
export function idempotencyBodyHash(body: unknown): string {
  return crypto
    .createHash("sha256")
    .update(canonicalStringify(body), "utf-8")
    .digest("hex");
}

/**
 * Read the durable ledger and merge it into the in-memory index.
 *
 * Bindings are immutable first-writer-wins rows, so merging is additive: an
 * entry already in the index is never replaced (and `recordIdempotentResult`
 * refuses to append a second row for a bound key). A torn tail line — a crash
 * mid-append — is skipped, exactly as the receipt ledger tolerates it.
 */
function hydrateLedger(ns: string, state: StoreState): void {
  let text = "";
  try {
    text = fs.readFileSync(ledgerPath(ns), "utf-8");
  } catch {
    // First use for this namespace: an empty ledger.
    return;
  }
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    let row: IdempotencyBinding;
    try {
      row = JSON.parse(line) as IdempotencyBinding;
    } catch {
      continue; // torn tail line: append ledgers tolerate a partial write
    }
    if (typeof row?.scope === "string" && typeof row?.key === "string") {
      const k = indexKey(row.scope, row.key);
      if (!state.index.has(k)) state.index.set(k, row);
    }
  }
}

/** Load the index from disk once per namespace ledger per process. */
function loadState(ns: string): StoreState {
  const state = stateFor(ledgerPath(ns));
  if (state.loaded) return state;
  hydrateLedger(ns, state);
  state.loaded = true;
  return state;
}

/** The stored first result for (ns, scope, key), or null. */
export function lookupIdempotentResult(
  ns: string,
  scope: string,
  key: string,
): IdempotencyBinding | null {
  const state = loadState(ns);
  return state.index.get(indexKey(scope, key)) ?? null;
}

/**
 * REST-IDEMPOTENCY-001 — the keyed-write admission token.
 *
 * `bodyHash` must cover EVERYTHING that identifies the request: the verb, the
 * target table, the row selector (`?pk=` / filter query) and the body. The
 * same key reused for a different row or payload is a conflict, never a
 * silent replay.
 */
export interface IdempotentWriteRequest {
  scope: string;
  key: string;
  bodyHash: string;
}

/** The stored first result, ready to be re-sent. */
export interface IdempotentReplay {
  status: number;
  body: unknown;
}

export type IdempotentAdmission =
  | { kind: "proceed" }
  | ({ kind: "replay" } & IdempotentReplay)
  | { kind: "conflict"; message: string };

/**
 * Admission check for a keyed write — MUST be called while the caller holds
 * the namespace write lock, in the SAME critical section as the write it
 * guards and the `recordIdempotentResult` that follows it. Two concurrent
 * retries of one key then serialize on that lock: the loser sees the winner's
 * binding (re-read from the durable ledger below) and replays instead of
 * writing a second row.
 */
export function admitIdempotentWrite(
  ns: string,
  request: IdempotentWriteRequest,
): IdempotentAdmission {
  const state = loadState(ns);
  // Re-read under the caller's namespace write lock: another PROCESS may have
  // recorded this key after this one loaded its index.
  hydrateLedger(ns, state);
  const prior = state.index.get(indexKey(request.scope, request.key));
  if (!prior) return { kind: "proceed" };
  if (prior.body_hash !== request.bodyHash) {
    return {
      kind: "conflict",
      message: `Idempotency-Key '${request.key}' was already used with a different request body`,
    };
  }
  return { kind: "replay", status: prior.status, body: prior.body };
}

/**
 * Durable-record the FIRST result of a keyed write. fsync-before-ack: the
 * caller awaits this before writing its HTTP response. First-writer-wins:
 * a concurrent duplicate response is discarded so the replayed answer is
 * always the first one the server produced.
 */
export async function recordIdempotentResult(
  ns: string,
  scope: string,
  key: string,
  bodyHash: string,
  status: number,
  body: unknown,
): Promise<void> {
  const run = async (): Promise<void> => {
    const state = loadState(ns);
    const k = indexKey(scope, key);
    if (state.index.has(k)) return;
    const row: IdempotencyBinding = {
      scope,
      key,
      body_hash: bodyHash,
      status,
      body,
      recorded_at: new Date().toISOString(),
    };
    const file = ledgerPath(ns);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const fd = fs.openSync(file, "a", 0o600);
    try {
      fs.writeSync(fd, `${JSON.stringify(row)}\n`);
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    state.index.set(k, row);
  };
  const tail = appendTail.then(run, run);
  appendTail = tail.then(
    () => undefined,
    () => undefined,
  );
  await tail;
}
