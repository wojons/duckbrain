/**
 * README-19-R4 Regression Tests: per-namespace inter-process lock.
 *
 * The duckdb node binding admits exactly one read-write opener of a database
 * file per host, and it opens ASYNCHRONOUSLY. The keyword search path opens
 * the shared `.search/fts.duckdb` sidecar directly, so N concurrent CLI /
 * MCP / HTTP readers of one namespace used to race: measured on this repo
 * (2026-12-07, 8 concurrent `duckbrain search` children), 27/32 died with
 * "Connection Error: Connection was never established or has been closed
 * already" while sequential replays always passed.
 *
 * Fixes under test (src/duckdb/lock.ts, src/duckdb/open.ts):
 *   AC1  cross-process mutual exclusion: while THIS process holds a
 *        namespace's lock, another process's O_EXCL create of the same lock
 *        file fails (EEXIST) and it can acquire only after release.
 *   AC2  same-namespace re-entrancy: a nested withNamespaceLock for the
 *        namespace already held by the same async chain proceeds (no
 *        self-deadlock), while concurrent chains still serialize.
 *   AC3  bounded wait + degrade: a lock held by a LIVE foreign pid makes the
 *        waiter proceed unlocked after the timeout (never blocks forever),
 *        with a stderr warning naming the holder.
 *   AC4  throwOnTimeout rejects instead of degrading.
 *   AC5  crash safety: a lock file whose recorded pid is DEAD and aged past
 *        the grace window is stolen without waiting for the full timeout.
 *   AC6  release removes the lock file; a stolen/foreign token file is left
 *        alone.
 *   AC7  different namespaces use different lock files (no cross-namespace
 *        serialization).
 */

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import fs from "fs";
import os from "os";
import path from "path";
import { spawn } from "child_process";
import {
  withNamespaceLock,
  namespaceLockPath,
  resolveLockDir,
} from "./lock";

vi.setConfig({ testTimeout: 30_000 });

let lockDir: string;

/** A pid that is guaranteed dead: spawn a child that exits, wait for it. */
function spawnDeadPid(): Promise<number> {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, ["-e", "process.exit(0)"]);
    child.on("exit", () => resolve(child.pid as number));
  });
}

/** Write a foreign holder's lock file (as a crashed/stubbed process would). */
function writeForeignLock(
  nsPath: string,
  pid: number,
  acquiredAt: number,
): string {
  const lockPath = namespaceLockPath(nsPath, lockDir);
  fs.mkdirSync(path.dirname(lockPath), { recursive: true });
  fs.writeFileSync(
    lockPath,
    JSON.stringify({ pid, token: "foreign-token", acquiredAt }),
    "utf8",
  );
  return lockPath;
}

beforeEach(() => {
  lockDir = fs.mkdtempSync(path.join(os.tmpdir(), "r19r4-locks-"));
  process.env.DUCKBRAIN_NAMESPACE_LOCK_DIR = lockDir;
});

afterEach(() => {
  delete process.env.DUCKBRAIN_NAMESPACE_LOCK_DIR;
  fs.rmSync(lockDir, { recursive: true, force: true });
});

describe("namespace lock (README-19-R4)", () => {
  it("AC1: excludes a concurrent foreign process via the lock file", async () => {
    const nsPath = fs.mkdtempSync(path.join(os.tmpdir(), "r19r4-ns-"));
    try {
      const lockPath = namespaceLockPath(nsPath, lockDir);
      await withNamespaceLock(nsPath, async () => {
        // While held, the lock FILE must exist and block a foreign
        // O_EXCL create — the exact protocol a second process uses.
        expect(fs.existsSync(lockPath)).toBe(true);
        let blocked = false;
        try {
          fs.openSync(lockPath, "wx");
        } catch (err) {
          blocked = (err as NodeJS.ErrnoException).code === "EEXIST";
        }
        expect(blocked).toBe(true);
        // Give a real second process the same experience: a child that
        // tries to create the same lock file must see EEXIST.
        const child = spawn(
          process.execPath,
          [
            "-e",
            `
            const fs = require("fs");
            try {
              fs.openSync(process.argv[1], "wx");
              console.log("ACQUIRED");
            } catch (err) {
              console.log(err.code === "EEXIST" ? "BLOCKED" : "ERROR:" + err.code);
            }
            `,
            lockPath,
          ],
          { stdio: ["ignore", "pipe", "pipe"] },
        );
        const out: string[] = [];
        child.stdout.on("data", (d) => out.push(String(d)));
        await new Promise((r) => child.on("exit", r));
        expect(out.join("").trim()).toBe("BLOCKED");
      });
      // After release the lock file is gone — a foreign process may acquire.
      expect(fs.existsSync(lockPath)).toBe(false);
    } finally {
      fs.rmSync(nsPath, { recursive: true, force: true });
    }
  });

  it("AC2: re-entrant same-namespace nesting proceeds; different chains serialize", async () => {
    const nsPath = "/r19r4-virtual/reentrant-ns";
    let order: string[] = [];
    await withNamespaceLock(nsPath, async () => {
      order.push("outer-start");
      await withNamespaceLock(nsPath, async () => {
        order.push("inner");
      });
      order.push("outer-end");
    });
    expect(order).toEqual(["outer-start", "inner", "outer-end"]);

    // Two CONCURRENT chains for the same namespace serialize: the second op
    // cannot start while the first holds the lock.
    order = [];
    let inOp = 0;
    let overlap = false;
    await Promise.all([
      withNamespaceLock(nsPath, async () => {
        inOp += 1;
        order.push("a-start");
        await new Promise((r) => setTimeout(r, 60));
        overlap = overlap || inOp > 1;
        inOp -= 1;
        order.push("a-end");
      }),
      withNamespaceLock(nsPath, async () => {
        inOp += 1;
        order.push("b-start");
        overlap = overlap || inOp > 1;
        inOp -= 1;
        order.push("b-end");
      }),
    ]);
    expect(overlap).toBe(false);
    expect(order.indexOf("a-end")).toBeLessThan(order.indexOf("b-start"));
  });

  it("AC3: a live foreign holder degrades to an unlocked run after the timeout", async () => {
    const nsPath = fs.mkdtempSync(path.join(os.tmpdir(), "r19r4-ns-"));
    try {
      // A genuinely alive foreign pid: a sleeping child.
      const holder = spawn(process.execPath, [
        "-e",
        "setTimeout(() => {}, 15000)",
      ]);
      try {
        writeForeignLock(nsPath, holder.pid as number, Date.now());
        const warnings: string[] = [];
        const origWarn = console.error;
        console.error = (...args: unknown[]) => warnings.push(args.join(" "));
        try {
          const result = await withNamespaceLock(
            nsPath,
            async () => "ran-unlocked",
            { timeoutMs: 300 },
          );
          expect(result).toBe("ran-unlocked");
        } finally {
          console.error = origWarn;
        }
        expect(
          warnings.some((w) => w.includes("proceeding WITHOUT the lock")),
        ).toBe(true);
      } finally {
        holder.kill("SIGKILL");
      }
    } finally {
      fs.rmSync(nsPath, { recursive: true, force: true });
    }
  });

  it("AC4: throwOnTimeout rejects when the holder never releases", async () => {
    const nsPath = "/r19r4-virtual/throw-ns";
    const holder = spawn(process.execPath, [
      "-e",
      "setTimeout(() => {}, 15000)",
    ]);
    try {
      writeForeignLock(nsPath, holder.pid as number, Date.now());
      await expect(
        withNamespaceLock(nsPath, async () => "never", {
          timeoutMs: 200,
          throwOnTimeout: true,
        }),
      ).rejects.toThrow(/namespace lock timed out/);
    } finally {
      holder.kill("SIGKILL");
    }
  });

  it("AC5: steals a dead holder's aged lock file without the full timeout", async () => {
    const nsPath = fs.mkdtempSync(path.join(os.tmpdir(), "r19r4-ns-"));
    try {
      const deadPid = await spawnDeadPid();
      const lockPath = writeForeignLock(
        nsPath,
        deadPid,
        Date.now() - 60_000, // aged far past the steal grace
      );
      const startedAt = Date.now();
      await withNamespaceLock(nsPath, async () => {
        // The stale file must have been replaced by ours (our token).
        const content = JSON.parse(fs.readFileSync(lockPath, "utf8"));
        expect(content.pid).toBe(process.pid);
        expect(content.token).not.toBe("foreign-token");
      });
      expect(Date.now() - startedAt).toBeLessThan(5_000);
    } finally {
      fs.rmSync(nsPath, { recursive: true, force: true });
    }
  });

  it("AC6: release never deletes a file whose token was replaced", async () => {
    const nsPath = "/r19r4-virtual/token-ns";
    const lockPath = namespaceLockPath(nsPath, lockDir);
    await withNamespaceLock(nsPath, async () => {
      // Simulate a steal-under-us: the file now belongs to a new holder.
      fs.writeFileSync(
        lockPath,
        JSON.stringify({
          pid: 999_999,
          token: "someone-elses-token",
          acquiredAt: Date.now(),
        }),
        "utf8",
      );
    });
    // Our release must NOT have deleted the new holder's file.
    expect(fs.existsSync(lockPath)).toBe(true);
  });

  it("AC7: different namespaces hold different lock files", () => {
    const a = namespaceLockPath("/ns/a", lockDir);
    const b = namespaceLockPath("/ns/b", lockDir);
    expect(a).not.toBe(b);
    expect(path.basename(a)).toMatch(/^ns-[0-9a-f]{12}\.lock$/);
    // Same namespace, different path spellings resolve identically.
    expect(namespaceLockPath("/ns/a/../a", lockDir)).toBe(
      namespaceLockPath("/ns/a", lockDir),
    );
    // Default dir is per-uid under the shared temp dir (env override absent).
    delete process.env.DUCKBRAIN_NAMESPACE_LOCK_DIR;
    try {
      expect(resolveLockDir()).toContain(
        path.join(os.tmpdir(), "duckbrain-locks-"),
      );
      expect(resolveLockDir("/custom")).toBe("/custom");
    } finally {
      process.env.DUCKBRAIN_NAMESPACE_LOCK_DIR = lockDir;
    }
  });
});
