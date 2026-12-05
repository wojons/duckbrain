/**
 * DB-8: MCP recall retries EXACTLY ONCE when its stdio subprocess drops.
 *
 * The friction this pins: an MCP stdio server IS a child process owned by the
 * client. When it dies — crash, OOM kill, daemon restart, a reaper — every
 * later `tools/call` on that session fails forever, because the SDK transport
 * has no reconnect. Each integration had to discover that on its own, which is
 * why the fleet's sync lanes moved to HTTP. `src/mcp/stdio-client.ts` makes the
 * recovery a property of the client: on a transport/child death, a READ-ONLY
 * tool is replayed once against a freshly spawned subprocess, inside the
 * caller's budget; a write is reported instead of replayed.
 *
 * These tests drive a REAL subprocess (`bin/duckbrain.js stdio`), kill it with
 * SIGKILL, and assert on what the client did — no mocks, because the thing
 * that fails in the field is the process boundary:
 *
 *  1. recall → kill the child → recall again: one retry, fresh pid, real data;
 *  2. the outcome REPORTS the retry (`retries: 1`, one stderr notice);
 *  3. a write (`remember`) is never replayed — surfaced as an error, and the
 *     store shows no phantom write;
 *  4. a retry that also drops fails after exactly ONE retry (bounded), with a
 *     message naming both attempts;
 *  5. spawn failures and tool-level errors are not classified as drops.
 */

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import fs from "fs";
import os from "os";
import path from "path";
import {
  IDEMPOTENT_READ_TOOLS,
  StdioCallError,
  StdioSession,
  isStdioDropError,
  recallOverStdio,
  type StdioSessionOptions,
} from "./stdio-client";

const NS = "db8stdio";
const KEY = "/db8/stdio/record";
const WRITE_KEY = "/db8/stdio/write-attempt";

let namespacesRoot: string;
let childEnv: Record<string, string>;

function sessionWith(
  log: string[],
  extra: Partial<StdioSessionOptions> = {},
): StdioSession {
  return new StdioSession({
    env: childEnv,
    connectTimeoutMs: 30_000,
    callTimeoutMs: 30_000,
    budgetMs: 60_000,
    log: (line) => log.push(line),
    ...extra,
  });
}

/** SIGKILL the child, then wait until the OS confirms it is gone. */
async function dropSubprocess(pid: number | null): Promise<void> {
  expect(pid, "the session must own a live child to drop").not.toBeNull();
  process.kill(pid as number, "SIGKILL");
  const deadline = Date.now() + 5_000;
  while (Date.now() < deadline) {
    try {
      process.kill(pid as number, 0);
    } catch {
      return; // gone
    }
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error(`pid ${pid} survived SIGKILL`);
}

describe("DB-8: MCP recall over a stdio subprocess that dies", () => {
  beforeAll(() => {
    namespacesRoot = fs.mkdtempSync(path.join(os.tmpdir(), "db8-stdio-"));
    childEnv = {
      DUCKBRAIN_NAMESPACES_PATH: namespacesRoot,
      DUCKBRAIN_NAMESPACE: NS,
      // Keyword/embedding legs are irrelevant for a key read; keep the child
      // from probing for a provider (hermetic, no network).
      DUCKBRAIN_EMBEDDING_PROVIDER: "none",
    };
  });

  afterAll(() => {
    fs.rmSync(namespacesRoot, { recursive: true, force: true });
  });

  it("replays a dropped recall exactly once on a fresh subprocess and reports the retry", async () => {
    const notices: string[] = [];
    const session = sessionWith(notices);

    try {
      const firstPid = await session.connect();
      expect(firstPid).not.toBeNull();

      // Seed through the same transport: a real write over stdio.
      await session.callOnce("remember", {
        key: KEY,
        domain: "config",
        attributes: { source: "db8-stdio-test" },
        embedding_text: "db8 stdio retry probe",
        content: "db8 stdio retry probe",
        namespace: NS,
      });

      const before = await session.callRead<any>("recall", {
        key: KEY,
        namespace: NS,
      });
      expect(before.retries).toBe(0);
      expect(before.pid).toBe(firstPid);
      expect(before.result.memories.map((m: any) => m.key)).toEqual([KEY]);

      // The subprocess dies under the client — the field failure.
      await dropSubprocess(firstPid);

      const after = await session.callRead<any>("recall", {
        key: KEY,
        namespace: NS,
      });

      // Exactly one retry, on a DIFFERENT, live subprocess...
      expect(after.retries).toBe(1);
      expect(after.attempts).toBe(2);
      expect(after.transport).toBe("stdio");
      expect(after.pid).not.toBe(firstPid);
      expect(after.pid).not.toBeNull();
      expect(() => process.kill(after.pid as number, 0)).not.toThrow();

      // ...and the answer is real data, not an empty error-shaped payload.
      expect(after.result.memories.map((m: any) => m.key)).toEqual([KEY]);
      expect(after.isError).toBe(false);

      // The retry is PRINTED once — a caller reading a lane log sees the drop
      // and the replay rather than inferring them from a slow response.
      const retryNotices = notices.filter((line) => line.includes("retrying once"));
      expect(retryNotices.length).toBe(1);
      expect(retryNotices[0]).toContain("recall");
      expect(retryNotices[0]).toContain("dropped");
      expect(retryNotices[0]).toContain(String(after.pid));

      console.log(
        `[DB-8 MCP stdio] dropped subprocess recovered: recall retries=${after.retries} ` +
          `attempts=${after.attempts} dead_pid=${firstPid} fresh_pid=${after.pid} ` +
          `memories=${after.result.memories.length} notice="${retryNotices[0]}"`,
      );
    } finally {
      await session.close();
    }
  }, 120_000);

  it("never replays a write: a dropped remember is an error with retries=0 and no phantom row", async () => {
    const notices: string[] = [];
    const session = sessionWith(notices);

    try {
      const pid = await session.connect();
      await dropSubprocess(pid);

      let failure: unknown;
      try {
        await session.callOnce("remember", {
          key: WRITE_KEY,
          domain: "config",
          attributes: { source: "db8-stdio-test" },
          embedding_text: "must never land twice",
          content: "must never land twice",
          namespace: NS,
        });
      } catch (error) {
        failure = error;
      }

      expect(failure).toBeInstanceOf(StdioCallError);
      const error = failure as StdioCallError;
      // A write that may already have been applied is NOT replayed...
      expect(error.code).toBe("MCP_STDIO_NOT_RETRYABLE");
      expect(error.retries).toBe(0);
      expect(error.attempts).toBe(1);
      // ...and no silent replay happened behind our back.
      expect(notices.filter((line) => line.includes("retrying once")).length).toBe(0);

      // No phantom write reached storage: a fresh session cannot find it.
      const fresh = sessionWith([]);
      try {
        await fresh.connect();
        const check = await fresh.callRead<any>("recall", {
          key: WRITE_KEY,
          namespace: NS,
        });
        expect(check.result.memories).toEqual([]);
      } finally {
        await fresh.close();
      }

      console.log(
        `[DB-8 MCP stdio] write after drop: code=${error.code} retries=${error.retries} attempts=${error.attempts} ` +
          `(replay refused, store clean)`,
      );
    } finally {
      await session.close();
    }
  }, 120_000);

  it("refuses to retry a write even while the subprocess is healthy (allowlist, not error-shape)", async () => {
    const session = sessionWith([]);
    try {
      await session.connect();
      let failure: unknown;
      try {
        await session.callRead("remember", {
          key: WRITE_KEY,
          domain: "config",
          attributes: {},
          embedding_text: "nope",
        });
      } catch (error) {
        failure = error;
      }
      expect(failure).toBeInstanceOf(StdioCallError);
      expect((failure as StdioCallError).code).toBe("MCP_STDIO_NOT_RETRYABLE");
      expect((failure as StdioCallError).message).toContain("replay-safe read");
      expect(IDEMPOTENT_READ_TOOLS.has("remember")).toBe(false);
      expect(IDEMPOTENT_READ_TOOLS.has("recall")).toBe(true);
    } finally {
      await session.close();
    }
  }, 120_000);

  it("bounds the recovery: a second drop fails after exactly one retry, naming both attempts", async () => {
    const notices: string[] = [];
    const pids: Array<number | null> = [];
    // Kill the FRESH child the moment the client hands it to us, so the retried
    // call meets a dead subprocess too. One retry, then a clear failure — the
    // client must not loop.
    const session = sessionWith(notices, {
      onRetry: ({ pid }) => {
        pids.push(pid);
        if (pid !== null) {
          try {
            process.kill(pid, "SIGKILL");
          } catch {
            /* already gone */
          }
        }
      },
    });

    try {
      const pid = await session.connect();
      await dropSubprocess(pid);

      let failure: unknown;
      try {
        await session.callRead("recall", { key: KEY, namespace: NS });
      } catch (error) {
        failure = error;
      }

      expect(failure).toBeInstanceOf(StdioCallError);
      const error = failure as StdioCallError;
      expect(error.code).toBe("MCP_STDIO_DROPPED");
      expect(error.retries).toBe(1);
      expect(error.attempts).toBe(2);
      expect(error.message).toContain("one retry on a fresh subprocess also failed");
      expect(error.message).toContain("first attempt:");
      // Exactly one fresh subprocess was spawned — never a third.
      expect(pids.length).toBe(1);
      expect(notices.filter((line) => line.includes("retrying once")).length).toBe(1);

      console.log(
        `[DB-8 MCP stdio] bounded failure: code=${error.code} retries=${error.retries} ` +
          `attempts=${error.attempts} spawned=${pids.length}`,
      );
    } finally {
      await session.close();
    }
  }, 120_000);

  it("is not fooled: tool errors and spawn failures are not classified as drops", () => {
    // Shape of a real drop.
    expect(isStdioDropError(new Error("MCP error -32000: Connection closed"))).toBe(true);
    expect(isStdioDropError(Object.assign(new Error("write EPIPE"), { code: "EPIPE" }))).toBe(true);
    expect(isStdioDropError(new Error("Not connected"))).toBe(true);

    // Shape of "the child never started" — a retry cannot fix it.
    expect(
      isStdioDropError(new Error("spawn /nope/duckbrain ENOENT")),
    ).toBe(false);
    expect(isStdioDropError(new Error("EACCES: permission denied"))).toBe(false);

    // Shape of "the tool refused the call" — the session is fine.
    expect(
      isStdioDropError(new Error("Invalid arguments for tool recall: key is required")),
    ).toBe(false);
  });

  it("recallOverStdio is the one-shot product path (connect → recall → close)", async () => {
    const session = sessionWith([]);
    try {
      await session.connect();
      await session.callOnce("remember", {
        key: "/db8/stdio/one-shot",
        domain: "config",
        attributes: {},
        embedding_text: "one shot",
        namespace: NS,
      });
    } finally {
      await session.close();
    }

    const outcome = await recallOverStdio(
      { key: "/db8/stdio/one-shot", namespace: NS },
      {
        env: childEnv,
        connectTimeoutMs: 30_000,
        callTimeoutMs: 30_000,
        budgetMs: 60_000,
        log: () => undefined,
      },
    );

    expect(outcome.retries).toBe(0);
    expect(outcome.transport).toBe("stdio");
    expect((outcome.result as any).memories.map((m: any) => m.key)).toEqual([
      "/db8/stdio/one-shot",
    ]);
  }, 120_000);
});
