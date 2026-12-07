/**
 * DuckDB open tracking (README-19-R4).
 *
 * The duckdb node binding opens a database ASYNCHRONOUSLY: `new Database(...)`
 * returns immediately and the real open completes on the libuv threadpool
 * tens of milliseconds later. Code that issues a query IMMEDIATELY after
 * construction normally works (the binding queues the query behind the
 * open), but under concurrent process load the threadpool can run the query
 * task BEFORE the open task finishes — the query then fails with
 * "Connection Error: Connection was never established or has been closed
 * already". That race is the mechanism behind the intermittent
 * `duckbrain search` aborts under 6+ concurrent invocations (README-19):
 * sequential replays always pass because an idle machine wins the race.
 *
 * The helpers here make the open explicit:
 *  - `openDatabaseAsync` awaits the constructor's callback, so callers never
 *    touch a half-open connection (and real open errors surface instead of
 *    being silently swallowed),
 *  - `openDatabaseTracked` + `whenDatabaseOpen` cover the sync-context
 *    singleton (connection.ts) whose callers cannot await at construction:
 *    the ack is registered at construction and awaited by the raw db.all
 *    call sites in queries.ts.
 */

import { Database } from "duckdb";

/** Per-instance open acknowledgement, for the sync-construction paths. */
const openAcks = new WeakMap<Database, Promise<void>>();

/**
 * Construct a Database and RESOLVE once its async open has finished.
 * Open errors reject with the binding's real error (the silent-open failure
 * mode — a lost race surfacing later as "Connection was never established" —
 * is eliminated at the source).
 *
 * README-19-R4: a shared sidecar handed from one process to the next can
 * briefly still carry the previous opener's file lock — DuckDB's close
 * callback fires before the OS-level single-writer lock is fully dropped.
 * That conflict is transient, so a "Could not set lock / Conflicting lock"
 * failure is retried with a small backoff (bounded) before giving up.
 */
const OPEN_LOCK_RETRY_MS = 50;
const OPEN_LOCK_MAX_WAIT_MS = 30_000;

function isTransientLockConflict(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /could not set lock|conflicting lock/i.test(msg);
}

export async function openDatabaseAsync(
  dbPath: string,
  config: Record<string, string>,
): Promise<Database> {
  const deadline = Date.now() + OPEN_LOCK_MAX_WAIT_MS;
  for (;;) {
    try {
      return await new Promise<Database>((resolve, reject) => {
        const db = new Database(dbPath, config, (err: Error | null) => {
          if (err) reject(err);
          else resolve(db);
        });
        return db;
      });
    } catch (err) {
      if (isTransientLockConflict(err) && Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, OPEN_LOCK_RETRY_MS));
        continue;
      }
      throw err;
    }
  }
}

/**
 * Construct a Database in a sync context while tracking its open. Callers
 * that cannot await (the per-namespace singleton) use this; the I/O helpers
 * await `whenDatabaseOpen(db)` before the first query.
 */
export function openDatabaseTracked(
  dbPath: string,
  config: Record<string, string>,
): Database {
  let resolveAck!: () => void;
  const ack = new Promise<void>((resolve) => {
    resolveAck = resolve;
  });
  const db = new Database(dbPath, config, () => resolveAck());
  openAcks.set(db, ack);
  return db;
}

/**
 * Resolve once the given Database's async open has settled (success OR
 * failure): a subsequent query then runs in binding-observed order, and an
 * open failure surfaces through that query's own error instead of the
 * misleading "Connection was never established" message.
 */
export async function whenDatabaseOpen(db: Database): Promise<void> {
  const ack = openAcks.get(db);
  if (ack) await ack;
}
