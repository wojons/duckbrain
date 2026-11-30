/**
 * MCP-SQUASH-GATE-001 — LIVE probe over POST /mcp on a scratch daemon.
 *
 * This grades the REAL stack end-to-end (scratch daemon + real auth file +
 * real JSONL partition + real DuckDB compaction), mirroring the scratch
 * daemon harness shape of src/cli/http-mcp-auth-dogfood025.test.ts:
 *
 *  1. Baseline: the writer token's REST squash is a 403 FORBIDDEN that lands
 *     a `require_role:admin` denial row in the namespace audit ledger — the
 *     sink the MCP refusal must share.
 *  2. AC4: a WRITER-scoped token's MCP squash returns the structured refusal
 *     (code FORBIDDEN, reason role) and NO partition file changes — every
 *     path/size/mtime under the partition dir is identical before/after, and
 *     the same `require_role:admin` denial row lands in the SAME ledger.
 *  3. Order parity live: a writer call WITHOUT dryRun gets the role refusal
 *     (not CONFIRMATION_REQUIRED) — the role gate runs first, like the REST
 *     middleware chain.
 *  4. The admin token's bare call is a PREVIEW (dry-run default) and still
 *     changes nothing.
 *  5. Positive arm: admin + dryRun:false + confirm:true REALLY compacts —
 *     the JSONL is converted to Parquet — proving the snapshot method above
 *     can detect a real compaction (a negative-only probe proves nothing).
 *
 * Hermeticity: the daemon runs with DUCKBRAIN_DATA_DIR /
 * DUCKBRAIN_NAMESPACES_PATH / --auth-file all in temp dirs — the live
 * ~/.duckbrain/auth.json, the repo's ./namespaces and any real :3000 daemon
 * are never touched. The scratch port comes from the fleet-safe free-port
 * window (21000-29999).
 */

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { spawn, ChildProcess } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";
import {
  findFreePort,
  waitForHealth,
  waitForClose,
  assertDaemonIsOurs,
  createSentinelNamespace,
  removeTempDirSafely,
} from "../testing/race-safe-daemon";

const BIN_PATH = path.resolve(__dirname, "..", "..", "bin", "duckbrain.js");

const WRITER_KEY = "gate-writer-key";
const WRITER_NAME = "gate-writer";
const ADMIN_KEY = "gate-admin-key";
const ADMIN_NAME = "gate-admin";
const PARTITION_REL = `concept/${new Date().toISOString().slice(0, 7)}`;

/* ---------------------------------------------------------------- helpers */

interface PartitionFile {
  rel: string;
  size: number;
  mtimeMs: number;
}

/** Every file under the partition dir: path + size + mtime, sorted by path. */
function snapshotPartition(partitionDir: string): PartitionFile[] {
  const out: PartitionFile[] = [];
  const walk = (cur: string, rel: string): void => {
    for (const entry of fs.readdirSync(cur, { withFileTypes: true })) {
      const p = path.join(cur, entry.name);
      const r = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        walk(p, r);
      } else {
        const st = fs.statSync(p);
        out.push({ rel: r, size: st.size, mtimeMs: st.mtimeMs });
      }
    }
  };
  walk(partitionDir, "");
  return out.sort((a, b) => a.rel.localeCompare(b.rel));
}

function seedPartition(nsPath: string): string {
  const partitionDir = path.join(nsPath, "default", PARTITION_REL);
  fs.mkdirSync(partitionDir, { recursive: true });
  const record = (id: number, action: string): string =>
    JSON.stringify({
      id: `00000000-0000-4000-8000-${String(id).padStart(12, "0")}`,
      key: `/gate/squash/${id}`,
      domain: "concept",
      timestamp: "2026-11-01T00:00:00.000Z",
      author: "seed@example.com",
      action,
      embedding_text: `MCP-SQUASH-GATE-001 seed ${id}`,
      attributes: {},
    });
  fs.writeFileSync(
    path.join(partitionDir, "current.jsonl"),
    [record(1, "add"), record(2, "add"), record(3, "tombstone")].join("\n") +
      "\n",
    "utf-8",
  );
  // The manifest a real namespace carries (squashPartition updates it on a
  // real run via findNamespacePath — keep the live layout honest).
  fs.writeFileSync(
    path.join(nsPath, "default", "manifest.json"),
    JSON.stringify({
      version: "1.0",
      createdAt: "2026-11-01T00:00:00.000Z",
      partitions: [PARTITION_REL],
      lastUpdated: "2026-11-01T00:00:00.000Z",
    }),
    "utf-8",
  );
  return partitionDir;
}

/** Poll a predicate with a deadline (audit appends are async in the daemon). */
async function pollUntil(
  fn: () => boolean,
  timeoutMs = 10000,
): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (fn()) return true;
    await new Promise((r) => setTimeout(r, 200));
  }
  return fn();
}

function readAuditRows(nsPath: string): any[] {
  const file = path.join(nsPath, "default", "_audit", "current.jsonl");
  if (!fs.existsSync(file)) return [];
  return fs
    .readFileSync(file, "utf-8")
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => JSON.parse(line));
}

/** Raw JSON-RPC POST to /mcp, returning status + parsed body. */
async function postMcpRaw(
  port: number,
  body: unknown,
  key: string,
): Promise<{ status: number; body: any }> {
  const res = await fetch(`http://127.0.0.1:${port}/mcp`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      "X-API-Key": key,
    },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  let parsed: any = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = text;
  }
  return { status: res.status, body: parsed };
}

async function callSquash(
  port: number,
  key: string,
  args: Record<string, unknown>,
): Promise<{ status: number; rpc: any; result: any }> {
  const { status, body } = await postMcpRaw(port, {
    jsonrpc: "2.0",
    id: 1,
    method: "tools/call",
    params: { name: "squash", arguments: args },
  }, key);
  const rpc = body?.result ?? null;
  const text = rpc?.content?.[0]?.text;
  let result: any = null;
  try {
    result = JSON.parse(text);
  } catch {
    result = text;
  }
  return { status, rpc, result };
}

/* ----------------------------------------------------------------- tests */

describe("MCP-SQUASH-GATE-001: live POST /mcp squash gate on a scratch daemon", () => {
  let port: number;
  let dataDir: string;
  let nsPath: string;
  let partitionDir: string;
  let daemon: ChildProcess;

  beforeAll(async () => {
    port = await findFreePort();
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "duckbrain-squash-gate-"));
    nsPath = path.join(dataDir, "namespaces");
    fs.mkdirSync(path.join(nsPath, "default"), { recursive: true });
    const sentinel = createSentinelNamespace(nsPath);
    partitionDir = seedPartition(nsPath);

    const authFile = path.join(dataDir, "scratch-auth.json");
    fs.writeFileSync(
      authFile,
      JSON.stringify({
        users: [],
        apiKeys: [
          { key: WRITER_KEY, name: WRITER_NAME, roles: ["writer"] },
          { key: ADMIN_KEY, name: ADMIN_NAME, roles: ["admin"] },
        ],
      }),
    );

    daemon = spawn(
      process.execPath,
      [
        BIN_PATH,
        "http",
        `--port=${port}`,
        "--auth=apikey",
        `--auth-file=${authFile}`,
      ],
      {
        env: {
          ...process.env,
          DUCKBRAIN_DATA_DIR: dataDir,
          DUCKBRAIN_NAMESPACES_PATH: nsPath,
          NO_COLOR: "1",
          // Fast-fail embedding probe so /health answers promptly.
          DUCKBRAIN_EMBEDDING_PROVIDER: "openai",
          DUCKBRAIN_EMBEDDING_API_KEY: "",
        },
        stdio: "pipe",
      },
    );
    await waitForHealth(port, 30000, daemon);
    await assertDaemonIsOurs({
      port,
      child: daemon,
      nsPath,
      dataDir,
      sentinel,
      token: ADMIN_KEY,
    });
  }, 60000);

  afterAll(async () => {
    try {
      if (daemon && daemon.exitCode === null) daemon.kill("SIGTERM");
      if (daemon) await waitForClose(daemon);
    } catch {
      try {
        daemon?.kill("SIGKILL");
      } catch {
        // ignore if already dead
      }
    }
    await removeTempDirSafely(dataDir);
  }, 30000);

  it("baseline: the writer token's REST squash is 403 FORBIDDEN and lands require_role:admin in the namespace ledger", async () => {
    const res = await fetch(
      `http://127.0.0.1:${port}/api/compaction/squash`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-API-Key": WRITER_KEY,
        },
        body: JSON.stringify({ namespace: "default", dryRun: true }),
      },
    );
    expect(res.status).toBe(403);
    const body = (await res.json()) as { error?: string; code?: string };
    expect(body.code).toBe("FORBIDDEN");
    expect(body.error).toContain(WRITER_NAME);
    expect(body.error).toContain("lacks required role");

    // The same sink the MCP refusal must audit through: a require_role:admin
    // denial row for this principal, in the namespace's audit ledger.
    const found = await pollUntil(() =>
      readAuditRows(nsPath).some(
        (row) =>
          row.op === "require_role:admin" &&
          row.reason === "role" &&
          row.outcome === "denied" &&
          row.principal === WRITER_NAME &&
          row.ns === "default",
      ),
    );
    expect(found, "REST 403 audited require_role:admin into the ledger").toBe(
      true,
    );
  });

  it("AC4: a writer-scoped MCP squash returns the refusal and NO partition file changes", async () => {
    const before = snapshotPartition(partitionDir);
    expect(before.some((f) => f.rel.endsWith(".jsonl"))).toBe(true);

    // dryRun:false + confirm:true: the refusal cannot be excused by the
    // confirmation gate — it must be the ROLE gate firing.
    const { status, rpc, result } = await callSquash(port, WRITER_KEY, {
      partition: PARTITION_REL,
      dryRun: false,
      confirm: true,
    });
    expect(status).toBe(200); // transport-level success; the TOOL refused
    expect(rpc.isError).toBe(true);
    expect(result).toMatchObject({
      success: false,
      code: "FORBIDDEN",
      reason: "role",
    });
    expect(result.error).toContain(WRITER_NAME);
    expect(result.error).toContain("lacks required role");

    // Nothing on disk moved: every path/size/mtime identical, count equal.
    const after = snapshotPartition(partitionDir);
    expect(after).toEqual(before);

    // The refusal is audited through the SAME sink the REST 403 uses.
    const found = await pollUntil(() =>
      readAuditRows(nsPath).some(
        (row) =>
          row.op === "require_role:admin" &&
          row.reason === "role" &&
          row.outcome === "denied" &&
          row.principal === WRITER_NAME &&
          row.ns === "default",
      ),
    );
    expect(found, "MCP refusal audited require_role:admin into the ledger").toBe(
      true,
    );
  });

  it("order parity live: a writer call with NO dryRun gets the role refusal, not CONFIRMATION_REQUIRED", async () => {
    const { rpc, result } = await callSquash(port, WRITER_KEY, {
      partition: PARTITION_REL,
    });
    expect(rpc.isError).toBe(true);
    expect(result).toMatchObject({
      success: false,
      code: "FORBIDDEN",
      reason: "role",
    });
    expect(result.code).not.toBe("CONFIRMATION_REQUIRED");
    // Still nothing written.
    expect(
      snapshotPartition(partitionDir).some((f) => f.rel.endsWith(".parquet")),
    ).toBe(false);
  });

  it("the admin token's bare MCP call is a PREVIEW (dry-run default) and still changes nothing", async () => {
    const before = snapshotPartition(partitionDir);
    const { rpc, result } = await callSquash(port, ADMIN_KEY, {
      partition: PARTITION_REL,
    });
    expect(rpc.isError).toBeUndefined(); // a success result carries no isError
    expect(result.success).toBe(true);
    expect(result.message).toMatch(/^Preview:/);
    // dry-run reported the same stats a real run would: 2 live, 1 tombstone.
    expect(result.stats).toMatchObject({
      totalRecordsKept: 2,
      totalRecordsRemoved: 1,
    });
    expect(snapshotPartition(partitionDir)).toEqual(before);
  });

  it("positive arm: admin + dryRun:false + confirm:true REALLY compacts (the snapshot method detects it)", async () => {
    const before = snapshotPartition(partitionDir);
    const { rpc, result } = await callSquash(port, ADMIN_KEY, {
      partition: PARTITION_REL,
      dryRun: false,
      confirm: true,
    });
    expect(rpc.isError).toBeUndefined();
    expect(result.success).toBe(true);
    expect(result.message).toMatch(/^Compacted partition:/);

    const after = snapshotPartition(partitionDir);
    expect(after).not.toEqual(before);
    // JSONL gone, exactly one Parquet artifact in its place.
    expect(after.some((f) => f.rel.endsWith(".jsonl"))).toBe(false);
    expect(after.filter((f) => f.rel.endsWith(".parquet"))).toHaveLength(1);
  }, 30000);
});
