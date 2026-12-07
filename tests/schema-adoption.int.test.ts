/**
 * DB-5 — declared-schema adoption END-TO-END (integration).
 *
 * Drives the REAL surfaces against a scratch namespaces root:
 *
 *   1. STARTUP PROBE: a live daemon booting over a namespace that receives
 *      writes without a schema.json declaration prints the WARNING (warn
 *      only — the server still starts and serves).
 *   2. DEFAULT = ZERO BEHAVIOR CHANGE: POST to the legacy-declared table
 *      succeeds while no cutoff is set.
 *   3. CENSUS: `duckbrain tables census --root <scratch>` prints per-namespace
 *      declaration status + write volume, and the top write-volume namespace
 *      with its schema.json/legacy counts and its last write day.
 *   4. ADOPT: `duckbrain tables adopt <ns> --root <scratch>` converts the
 *      legacy declarations into schema.json; a re-census shows the
 *      schema.json declaration and no remaining legacy files; the same data
 *      file keeps serving rows over REST.
 *   5. OWNER-SET CUTOFF: a daemon with DUCKBRAIN_SCHEMA_ADOPTION_CUTOFF in
 *      the past REFUSES writes to still-undeclared tables (403
 *      SCHEMA_ADOPTION_CUTOFF) while a schema.json-declared table is
 *      unaffected.
 *
 * Everything runs on scratch dirs (DUCKBRAIN_NAMESPACES_PATH +
 * DUCKBRAIN_CONFIG_PATH); the live namespaces store is never touched.
 */

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { spawnSync } from "child_process";
import fs from "fs";
import path from "path";
import os from "os";
import {
  getRandomPort,
  startDuckbrainHttp,
  stopProcess,
  waitForUrl,
  curl,
  DAEMON_READY_TIMEOUT_MS,
} from "./helpers";
import { removeTempDirSafely } from "../src/testing/race-safe-daemon";
import http from "http";

const LEGACY_NS = "adoption-legacy";
const CUTOFF_NS = "cutoff-legacy";

let scratchDir = "";
let nsRoot = "";
let configPath = "";
let defaultPort = 0;
let cutoffPort = 0;
let serverDefault: Awaited<ReturnType<typeof startDuckbrainHttp>> | undefined;
let serverCutoff: Awaited<ReturnType<typeof startDuckbrainHttp>> | undefined;

/** One JSON POST against a running daemon port; resolves {status, body}. */
function postJson(
  port: number,
  reqPath: string,
  payload: unknown,
): Promise<{ status: number; body: any }> {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify(payload);
    const req = http.request(
      {
        hostname: "127.0.0.1",
        port,
        path: reqPath,
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(body),
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => chunks.push(chunk));
        res.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf-8");
          resolve({
            status: res.statusCode ?? 0,
            body: text.length > 0 ? JSON.parse(text) : null,
          });
        });
      },
    );
    req.on("error", reject);
    req.write(body);
    req.end();
  });
}

function writeLegacyTable(ns: string, table: string, rows: number): void {
  const tablesDir = path.join(nsRoot, ns, "tables");
  fs.mkdirSync(tablesDir, { recursive: true });
  fs.writeFileSync(
    path.join(tablesDir, `${table}.table.json`),
    JSON.stringify({
      name: table,
      format: "jsonl-objects",
      columns: [
        { name: "id", type: "integer" },
        { name: "name", type: "varchar" },
      ],
      primary: "id",
      glob: `tables/${table}.jsonl`,
    }),
  );
  const lines: string[] = [];
  for (let i = 1; i <= rows; i += 1) {
    lines.push(JSON.stringify({ id: i, name: `${table}-${i}` }));
  }
  const dataFile = path.join(tablesDir, `${table}.jsonl`);
  fs.writeFileSync(dataFile, lines.join("\n") + "\n");
  // Pin the write day to NOW so the census's lastWriteDay is deterministic.
  const now = new Date();
  fs.utimesSync(dataFile, now, now);
}

/** Run a tables CLI verb from source (same shape as helpers' daemon spawn). */
function runTablesCli(args: string[]): { status: number; stdout: string; stderr: string } {
  const result = spawnSync(
    "node",
    ["--import", "tsx", "bin/duckbrain.ts", "tables", ...args],
    {
      cwd: process.cwd(),
      encoding: "utf-8",
      timeout: 90_000,
      env: {
        ...process.env,
        DUCKBRAIN_NAMESPACES_PATH: nsRoot,
        DUCKBRAIN_CONFIG_PATH: configPath,
        HOME: path.join(scratchDir, "home"),
      },
    },
  );
  return {
    status: result.status ?? -1,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
  };
}

beforeAll(async () => {
  scratchDir = fs.mkdtempSync(path.join(os.tmpdir(), "duckbrain-adoption-int-"));
  nsRoot = path.join(scratchDir, "namespaces");
  configPath = path.join(scratchDir, "duckbrain.config.json");
  fs.mkdirSync(path.join(scratchDir, "home"), { recursive: true });
  fs.mkdirSync(path.join(nsRoot, "default"), { recursive: true });
  // The namespace the ACs talk about: legacy-declared, receives writes,
  // NO schema.json — the census target and the probe's warning subject.
  writeLegacyTable(LEGACY_NS, "widgets", 3);
  // A namespace that stays legacy for the cutoff arm.
  writeLegacyTable(CUTOFF_NS, "logs", 2);
}, 60_000);

afterAll(async () => {
  if (serverDefault) await stopProcess(serverDefault);
  if (serverCutoff) await stopProcess(serverCutoff);
  await removeTempDirSafely(scratchDir);
});

describe("DB-5 declared-schema adoption end-to-end", () => {
  it("startup probe WARNS for undeclared writes and the server still serves", async () => {
    defaultPort = getRandomPort();
    serverDefault = await startDuckbrainHttp({
      port: defaultPort,
      authType: "none",
      env: {
        HOME: path.join(scratchDir, "home"),
        DUCKBRAIN_NAMESPACES_PATH: nsRoot,
        DUCKBRAIN_CONFIG_PATH: configPath,
      },
    });
    await waitForUrl(
      `http://127.0.0.1:${defaultPort}/health`,
      DAEMON_READY_TIMEOUT_MS,
      serverDefault,
    );
    // AC: the startup probe printed the WARNING for the undeclared namespace.
    // The probe runs right after the bind, so poll the rolling stderr tail
    // for its line instead of racing it.
    let sawWarning = false;
    for (let attempt = 0; attempt < 50; attempt += 1) {
      if (
        serverDefault.stderrTail.includes("WARNING: schema adoption") &&
        serverDefault.stderrTail.includes(LEGACY_NS)
      ) {
        sawWarning = true;
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    expect(sawWarning).toBe(true);
    // WARN ONLY: the daemon is up and answering.
    const health = await curl(`http://127.0.0.1:${defaultPort}/health`);
    expect([200, 503]).toContain(health.status);
  }, 120_000);

  it("default (no cutoff): writes to the legacy-declared table succeed", async () => {
    // Resilience against the PRE-EXISTING boot-window native crash (see the
    // adopt test's comment): if the daemon died, restart and retry once.
    let res: { status: number; body: any };
    try {
      res = await postJson(
        defaultPort,
        `/api/ns/${LEGACY_NS}/tables/widgets`,
        { id: 11, name: "live-write" },
      );
    } catch {
      await stopProcess(serverDefault!);
      defaultPort = getRandomPort();
      serverDefault = await startDuckbrainHttp({
        port: defaultPort,
        authType: "none",
        env: {
          HOME: path.join(scratchDir, "home"),
          DUCKBRAIN_NAMESPACES_PATH: nsRoot,
          DUCKBRAIN_CONFIG_PATH: configPath,
        },
      });
      await waitForUrl(
        `http://127.0.0.1:${defaultPort}/health`,
        DAEMON_READY_TIMEOUT_MS,
        serverDefault,
      );
      res = await postJson(
        defaultPort,
        `/api/ns/${LEGACY_NS}/tables/widgets`,
        { id: 11, name: "live-write" },
      );
    }
    expect(res.status).toBe(201);
    expect(res.body.inserted).toBe(1);
  }, 120_000);

  it("census prints legacy/schema counts, write volume, and the write day", () => {
    const run = runTablesCli(["census", "--root", nsRoot]);
    expect(run.status).toBe(0);
    const census = JSON.parse(run.stdout) as {
      root: string;
      namespaces: Array<{
        ns: string;
        schemaTableCount: number;
        legacyTableCount: number;
        dataRows: number;
        lastWriteDay: string | null;
        declarationStatus: string;
      }>;
      totals: { legacyTableCount: number };
      topWriteVolume: Array<{ ns: string; dataRows: number }>;
    };
    expect(census.root).toBe(nsRoot);
    const legacy = census.namespaces.find((row) => row.ns === LEGACY_NS)!;
    expect(legacy.schemaTableCount).toBe(0);
    expect(legacy.legacyTableCount).toBe(1);
    expect(legacy.dataRows).toBeGreaterThanOrEqual(4);
    expect(legacy.lastWriteDay).toBe(new Date().toISOString().slice(0, 10));
    expect(legacy.declarationStatus).toBe("legacy");
    // The top write-volume namespace is identified with its status.
    expect(census.topWriteVolume.length).toBeGreaterThan(0);
    expect(
      census.topWriteVolume.some((row) => row.ns === LEGACY_NS),
    ).toBe(true);
    expect(census.totals.legacyTableCount).toBeGreaterThanOrEqual(2);
  }, 120_000);

  it("adopt converts the namespace to schema.json; census + REST confirm", async () => {
    const dryRun = runTablesCli([
      "adopt",
      LEGACY_NS,
      "--root",
      nsRoot,
      "--dry-run",
    ]);
    expect(dryRun.status).toBe(0);
    expect(JSON.parse(dryRun.stdout).adopted).toHaveLength(1);
    // Dry-run wrote nothing.
    expect(
      fs.existsSync(path.join(nsRoot, LEGACY_NS, "schema.json")),
    ).toBe(false);

    const run = runTablesCli(["adopt", LEGACY_NS, "--root", nsRoot]);
    expect(run.status).toBe(0);
    const result = JSON.parse(run.stdout) as {
      adopted: Array<{ table: string; storagePath: string }>;
      renamed: string[];
      alreadyAdopted: boolean;
    };
    expect(result.adopted).toEqual([
      {
        table: "widgets",
        from: path.join(nsRoot, LEGACY_NS, "tables", "widgets.table.json"),
        storagePath: "tables/widgets.jsonl",
      },
    ]);
    expect(fs.existsSync(result.renamed[0]!)).toBe(true);

    // Idempotent re-run.
    const again = runTablesCli(["adopt", LEGACY_NS, "--root", nsRoot]);
    expect(again.status).toBe(0);
    expect(JSON.parse(again.stdout).alreadyAdopted).toBe(true);

    // The re-census shows the schema.json declaration and no legacy file.
    const census = JSON.parse(
      runTablesCli(["census", "--root", nsRoot]).stdout,
    ) as {
      namespaces: Array<{
        ns: string;
        schemaTableCount: number;
        legacyTableCount: number;
        declarationStatus: string;
        lastWriteDay: string | null;
      }>;
      topWriteVolume: Array<{
        ns: string;
        schemaTableCount: number;
        lastWriteDay: string | null;
      }>;
    };
    const adopted = census.namespaces.find((row) => row.ns === LEGACY_NS)!;
    expect(adopted.schemaTableCount).toBe(1);
    expect(adopted.legacyTableCount).toBe(0);
    expect(adopted.declarationStatus).toBe("schema.json");
    // AC: the top write-volume namespace now prints a schema.json
    // declaration and one successful write-day result.
    const top = census.topWriteVolume.find((row) => row.ns === LEGACY_NS)!;
    expect(top.schemaTableCount).toBe(1);
    expect(top.lastWriteDay).toBe(new Date().toISOString().slice(0, 10));

    // The same data file keeps serving rows over REST. Adoption is an
    // OUT-OF-BAND DDL event, so the post-adopt write is verified against a
    // fresh daemon (mirrors an operator restarting after migrating). This
    // also sidesteps a PRE-EXISTING native crash (duckdb 1.4.4
    // ComputeSha256Hash stack-smash when a table POST lands seconds after
    // boot) reproduced at pristine HEAD with no DB-5 code — filed as
    // follow-up, not caused by this change.
    await stopProcess(serverDefault!);
    serverDefault = undefined;
    defaultPort = getRandomPort();
    serverDefault = await startDuckbrainHttp({
      port: defaultPort,
      authType: "none",
      env: {
        HOME: path.join(scratchDir, "home"),
        DUCKBRAIN_NAMESPACES_PATH: nsRoot,
        DUCKBRAIN_CONFIG_PATH: configPath,
      },
    });
    await waitForUrl(
      `http://127.0.0.1:${defaultPort}/health`,
      DAEMON_READY_TIMEOUT_MS,
      serverDefault,
    );
    const res = await postJson(
      defaultPort,
      `/api/ns/${LEGACY_NS}/tables/widgets`,
      { id: 12, name: "post-adopt" },
    );
    expect(res.status).toBe(201);
    expect(res.body.inserted).toBe(1);
  }, 180_000);

  it("owner-set cutoff: undeclared writes refused, declared table unaffected", async () => {
    cutoffPort = getRandomPort();
    serverCutoff = await startDuckbrainHttp({
      port: cutoffPort,
      authType: "none",
      env: {
        HOME: path.join(scratchDir, "home"),
        DUCKBRAIN_NAMESPACES_PATH: nsRoot,
        DUCKBRAIN_CONFIG_PATH: configPath,
        DUCKBRAIN_SCHEMA_ADOPTION_CUTOFF: "2026-12-01T00:00:00.000Z",
      },
    });
    await waitForUrl(
      `http://127.0.0.1:${cutoffPort}/health`,
      DAEMON_READY_TIMEOUT_MS,
      serverCutoff,
    );

    // Still-undeclared (legacy) table AFTER the cutoff → refused. One
    // restart-retry for the pre-existing boot-window native crash (see the
    // adopt test's comment).
    let refused: { status: number; body: any };
    try {
      refused = await postJson(
        cutoffPort,
        `/api/ns/${CUTOFF_NS}/tables/logs`,
        { id: 99, name: "refused" },
      );
    } catch {
      await stopProcess(serverCutoff!);
      cutoffPort = getRandomPort();
      serverCutoff = await startDuckbrainHttp({
        port: cutoffPort,
        authType: "none",
        env: {
          HOME: path.join(scratchDir, "home"),
          DUCKBRAIN_NAMESPACES_PATH: nsRoot,
          DUCKBRAIN_CONFIG_PATH: configPath,
          DUCKBRAIN_SCHEMA_ADOPTION_CUTOFF: "2026-12-01T00:00:00.000Z",
        },
      });
      await waitForUrl(
        `http://127.0.0.1:${cutoffPort}/health`,
        DAEMON_READY_TIMEOUT_MS,
        serverCutoff,
      );
      refused = await postJson(
        cutoffPort,
        `/api/ns/${CUTOFF_NS}/tables/logs`,
        { id: 99, name: "refused" },
      );
    }
    expect(refused.status).toBe(403);
    expect(refused.body.code).toBe("SCHEMA_ADOPTION_CUTOFF");

    // Declared (adopted) table → unaffected by the cutoff.
    const ok = await postJson(
      cutoffPort,
      `/api/ns/${LEGACY_NS}/tables/widgets`,
      { id: 13, name: "declared-ok" },
    );
    expect(ok.status).toBe(201);
    expect(ok.body.inserted).toBe(1);
  }, 120_000);
});
