/**
 * Per-namespace inter-process lock around DuckDB use (README-19-R4).
 *
 * WHY: DuckDB allows exactly one read-write opener of a database file per
 * host at a time. The keyword search path opens the shared FTS sidecar
 * (`<ns>/.search/index.db`) directly, so N concurrent CLI/MCP/HTTP readers
 * of one namespace race for that single-writer file lock: the losers get a
 * silently-failed `new Database(...)` (the node binding accepts the call
 * without a callback) and die on first use with
 * "Connection Error: Connection was never established or has been closed
 * already" — or, in the wider concurrent-load regime, drag the native
 * allocator into glibc sysmalloc aborts. Sequential replays always pass,
 * which is exactly the reported intermittent shape (README-19).
 *
 * FIX SHAPE: serialize every sidecar-touching DuckDB operation per
 * namespace across processes. The lock is a per-namespace lock FILE under
 * a shared directory, acquired with O_EXCL (atomic create), holding the
 * owner pid; the search-side entry points (`ensureFreshIndex`,
 * `collectKeywordCandidates`, `rebuildNamespaceIndex`) run under it, so
 * concurrent invocations queue instead of racing. Different namespaces use
 * different lock files and never serialize against each other.
 *
 * CRASH SAFETY: a holder that dies (SIGKILL, native abort) leaves its lock
 * file behind, so acquirers re-check the recorded pid — a dead holder's
 * file is stolen after a short grace period (its pid can also be recycled,
 * hence the age guard). Release compares a per-acquisition token before
 * unlinking, so a process whose lock was stolen never deletes the new
 * holder's file.
 *
 * NEVER BLOCKS FOREVER: waiters poll until a bounded timeout; on expiry
 * the operation runs WITHOUT the lock (previous behavior) after a stderr
 * warning, so a long-lived MCP server holding a namespace can stall CLI
 * reads for at most the timeout — never indefinitely. `throwOnTimeout`
 * opts into a hard failure for callers that must never degrade.
 *
 * NOTE ON flock: Node's stdlib exposes no flock(2)/fcntl(2), and adding a
 * native dependency for this was rejected. The O_EXCL protocol below is
 * the same cross-process pattern already proven by this codebase's
 * rebuild lock (src/search/index.ts REBUILD_LOCK_NAME): atomic create,
 * recorded pid, dead-holder steal, bounded wait.
 */

import fs from "fs";
import os from "os";
import path from "path";
import crypto from "crypto";
import { AsyncLocalStorage } from "async_hooks";
import { isPidAlive } from "../utils/pidfile";

/** Default cap on how long an acquirer waits for the holder. */
export const DEFAULT_LOCK_TIMEOUT_MS = 30_000;
/** Poll interval while waiting for a holder to release. */
const POLL_MS = 25;
/** A lock file must be at least this old before a dead holder's file is stolen. */
const STALE_STEAL_GRACE_MS = 5_000;

export interface NamespaceLockOptions {
  /** Max wait for the holder; after this the op runs unlocked (default 30s). */
  timeoutMs?: number;
  /** Fail instead of running unlocked on expiry (default false). */
  throwOnTimeout?: boolean;
  /** Overrides the shared lock directory (tests; see resolveLockDir). */
  lockDir?: string;
}

interface LockFileContent {
  pid: number;
  token: string;
  acquiredAt: number;
}

/**
 * Shared directory for per-namespace lock files.
 *
 * Operator/test override via DUCKBRAIN_NAMESPACE_LOCK_DIR; falls back to a
 * per-uid directory under the shared temp dir so two uids on one host can
 * never collide on or delete each other's lock files (same reasoning as
 * src/utils/pidfile.ts's per-uid fallback).
 */
export function resolveLockDir(explicit?: string): string {
  if (explicit) return explicit;
  const envDir = process.env.DUCKBRAIN_NAMESPACE_LOCK_DIR;
  if (envDir && envDir.trim() !== "") return envDir;
  const uid =
    typeof process.getuid === "function" ? process.getuid() : undefined;
  const base = uid !== undefined ? `duckbrain-locks-${uid}` : "duckbrain-locks";
  return path.join(os.tmpdir(), base);
}

/**
 * The lock file for one namespace path. Namespaces are keyed by their
 * RESOLVED path so CLI/MCP/HTTP spellings of the same namespace agree.
 */
export function namespaceLockPath(
  namespacePath: string,
  lockDir?: string,
): string {
  const resolved = path.resolve(namespacePath);
  const hash = crypto
    .createHash("sha1")
    .update(resolved)
    .digest("hex")
    .slice(0, 12);
  return path.join(resolveLockDir(lockDir), `ns-${hash}.lock`);
}

function readLockFile(lockPath: string): LockFileContent | null {
  try {
    const raw = fs.readFileSync(lockPath, "utf8");
    const parsed = JSON.parse(raw) as Partial<LockFileContent>;
    if (
      typeof parsed.pid !== "number" ||
      typeof parsed.token !== "string" ||
      typeof parsed.acquiredAt !== "number"
    ) {
      return null;
    }
    return parsed as LockFileContent;
  } catch {
    // ENOENT (holder released between our failed create and this read) or a
    // torn/corrupt file (crash mid-write) — treat as no holder; the next
    // O_EXCL attempt decides ownership atomically.
    return null;
  }
}

function tryCreateLockFile(lockPath: string, token: string): boolean {
  fs.mkdirSync(path.dirname(lockPath), { recursive: true });
  try {
    const fd = fs.openSync(lockPath, "wx");
    try {
      const content: LockFileContent = {
        pid: process.pid,
        token,
        acquiredAt: Date.now(),
      };
      fs.writeFileSync(fd, JSON.stringify(content), "utf8");
    } finally {
      fs.closeSync(fd);
    }
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") return false;
    // EACCES/ENOENT on an unwritable lock dir must not wedge the op: report
    // "not acquired" and let the timeout fallback run the op unlocked.
    return false;
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Re-entrancy: a namespace operation may legitimately call another locked
 * operation for the SAME namespace in the same async chain (keyword search
 * runs `ensureFreshIndex` and then `collectKeywordCandidates`; recall's
 * keyword leg runs under recallTool's callers). Track held locks per async
 * execution so nesting proceeds instead of self-deadlocking, while two
 * CONCURRENT operations in one process still serialize through the file.
 */
const heldLocks = new AsyncLocalStorage<Set<string>>();

function warnUnlocked(holder: LockFileContent | null, waitedMs: number, namespacePath: string): void {
  const holderDesc = holder
    ? `pid ${holder.pid}${isPidAlive(holder.pid) ? "" : " (dead)"}`
    : "unknown holder";
  console.error(
    `[duckbrain] namespace lock held by ${holderDesc} — proceeding WITHOUT the lock after ${waitedMs}ms wait ` +
      `(namespace: ${namespacePath}); concurrent DuckDB opens may fail under load`,
  );
}

async function acquireUntil(
  lockPath: string,
  deadline: number,
): Promise<{ acquired: boolean; holder: LockFileContent | null; waitedMs: number }> {
  const startedAt = Date.now();
  for (;;) {
    const token = crypto.randomBytes(8).toString("hex");
    if (tryCreateLockFile(lockPath, token)) {
      if (process.env.DUCKBRAIN_LOCK_TRACE === "1") {
        console.error(
          `[lock-trace] pid ${process.pid} ACQUIRED ${lockPath} after ${Date.now() - startedAt}ms wait @${Date.now()}`,
        );
      }
      return { acquired: true, holder: null, waitedMs: Date.now() - startedAt };
    }
    if (Date.now() >= deadline) {
      return {
        acquired: false,
        holder: readLockFile(lockPath),
        waitedMs: Date.now() - startedAt,
      };
    }

    const holder = readLockFile(lockPath);
    if (holder && !isPidAlive(holder.pid)) {
      const age = Date.now() - holder.acquiredAt;
      if (age >= STALE_STEAL_GRACE_MS) {
        // Holder is dead and the file has aged past the grace period: steal
        // it so a crashed process's lock never wedges the namespace. Two
        // stealers may both unlink; only one O_EXCL create wins afterwards.
        try {
          fs.unlinkSync(lockPath);
        } catch {
          // Already gone — another stealer won the race.
        }
        continue;
      }
    }
    await sleep(POLL_MS);
  }
}

function releaseLock(lockPath: string, token: string): void {
  const content = readLockFile(lockPath);
  // Only unlink when the file still records OUR acquisition — if our lock
  // was stolen (crash-restart race), the file belongs to the new holder.
  if (content?.token === token) {
    try {
      fs.unlinkSync(lockPath);
    } catch {
      // Best effort — already gone.
    }
  }
}

/**
 * Run `op` while holding the per-namespace inter-process lock.
 *
 * @param namespacePath namespace directory the DuckDB work belongs to
 * @param op the DuckDB-touching operation (read or rebuild)
 * @param opts timeout / degrade / lock-dir overrides
 * @returns whatever `op` returns
 */
export async function withNamespaceLock<T>(
  namespacePath: string,
  op: () => Promise<T> | T,
  opts: NamespaceLockOptions = {},
): Promise<T> {
  const lockPath = namespaceLockPath(namespacePath, opts.lockDir);
  if (process.env.DUCKBRAIN_LOCK_TRACE === "1") {
    console.error(
      `[lock-trace] pid ${process.pid} acquiring ${lockPath} (ns: ${namespacePath})`,
    );
  }
  const held = heldLocks.getStore();
  if (held?.has(lockPath)) {
    // Re-entrant call in the same async chain: the lock is already ours.
    return await op();
  }

  const timeoutMs = opts.timeoutMs ?? DEFAULT_LOCK_TIMEOUT_MS;
  const deadline = Date.now() + timeoutMs;
  const { acquired, holder, waitedMs } = await acquireUntil(lockPath, deadline);

  if (!acquired) {
    if (opts.throwOnTimeout) {
      throw new Error(
        `namespace lock timed out after ${waitedMs}ms (holder: ${
          holder ? `pid ${holder.pid}` : "unknown"
        }): ${namespacePath}`,
      );
    }
    warnUnlocked(holder, waitedMs, namespacePath);
    return await op();
  }

  const token = readLockFile(lockPath)?.token;
  const scope = new Set(held);
  scope.add(lockPath);
  try {
    return await heldLocks.run(scope, op);
  } finally {
    if (token) {
      releaseLock(lockPath, token);
      if (process.env.DUCKBRAIN_LOCK_TRACE === "1") {
        console.error(
          `[lock-trace] pid ${process.pid} RELEASED ${lockPath} @${Date.now()}`,
        );
      }
    }
  }
}

/** Test hook: the lock files currently held by THIS async chain. */
export function __heldLocksForTests(): string[] {
  const held = heldLocks.getStore();
  return held ? [...held] : [];
}
