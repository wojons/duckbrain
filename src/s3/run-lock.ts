import fs from "node:fs";
import path from "node:path";
import { isPidAlive } from "../utils/pidfile.js";
import { stateDir } from "./manifest.js";

function hasLiveLegacyOwner(dir: string): boolean {
  try {
    const owner = JSON.parse(fs.readFileSync(path.join(dir, "all-push.lock"), "utf8"));
    return Number.isSafeInteger(owner?.pid) && owner.pid > 0 && owner.pid <= 0x7fffffff && isPidAlive(owner.pid);
  } catch (err) {
    if (err instanceof SyntaxError || (err as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw err;
  }
}

/**
 * Guard just the all-push run ledger, independently of the transfer lock.
 * SQLite's writer transaction is nonblocking by default and kernel-backed.
 * No schema or data is written: the stable file may be empty (even after a
 * crash). Never rename/unlink it; doing so can give two contenders distinct
 * inodes to lock. Closing or killing the owning process releases the lock.
 */
export async function acquirePushRunLock(namespacesPath: string): Promise<(() => void) | null> {
  // Lazy so other CLI commands, pulls, and the daemon do not need SQLite.
  const { DatabaseSync } = await import("node:sqlite").catch((err: unknown) => {
    throw new Error("[S3] sync all push requires Node.js 22.13+ with built-in SQLite", { cause: err });
  });
  const dir = stateDir(namespacesPath);
  fs.mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(path.join(dir, "all-push.guard"));
  let acquired = false;
  try {
    db.exec("BEGIN IMMEDIATE");
    // Respect an older build already holding the PID lock, but do not
    // unlink abandoned PID records or race other starters to reclaim them.
    if (hasLiveLegacyOwner(dir)) return null;
    acquired = true;
    return () => db.close();
  } catch (err) {
    // SQLite result code 5 (SQLITE_BUSY) means another writer is active.
    if ((err as { errcode?: number }).errcode === 5) return null;
    throw err;
  } finally {
    if (!acquired) db.close();
  }
}