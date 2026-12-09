/**
 * DF-2026-17: recall quality benchmark — end-to-end runner proof.
 *
 * The benchmark (scripts/recall-benchmark/cases.json + run.mjs) is the
 * artifact the nightly workflow executes; these tests prove its MECHANICS
 * end-to-end: the runner boots a hermetic scratch instance, seeds the
 * fixture corpus through the real write API, executes all 20 cases, prints
 * every rate with its denominator, and maps misses to a non-zero exit
 * code. The integration suite deliberately does NOT gate on the quality
 * verdict itself — a retrieval-quality regression must turn the SCHEDULED
 * benchmark red, not this suite (the runner's exit-code contract is
 * asserted instead: verdict PASS <=> 0, FAIL <=> 1, never 2 here).
 *
 * The negative control corrupts one expected key in a COPY of the fixture
 * and requires the runner to name that case as a miss and exit 1 — a
 * benchmark that cannot fail is not a gate.
 */

import { describe, it, expect } from "vitest";
import { spawn, spawnSync } from "child_process";
import fs from "fs";
import http from "http";
import type { AddressInfo } from "node:net";
import os from "os";
import path from "path";
import {
  startDuckbrainHttp,
  waitForUrl,
  stopProcess,
  cleanupDaemonDirs,
  getRandomPort,
  isPortFree,
} from "./helpers";

const REPO = process.cwd();
const RUNNER = path.join(REPO, "scripts", "recall-benchmark", "run.mjs");
const FIXTURE = path.join(REPO, "scripts", "recall-benchmark", "cases.json");
const LARGE_FIXTURE_DIR = path.join(
  REPO,
  "scripts",
  "recall-benchmark",
  "fixtures",
  "reference-facts",
);
const LARGE_FIXTURE = path.join(LARGE_FIXTURE_DIR, "cases.json");
const LARGE_GENERATOR = path.join(LARGE_FIXTURE_DIR, "generate.mjs");

// Daemon cold start (tsx transpile + node-duckdb native load) + seeding 24
// memories + the first-read FTS sidecar auto-build + 20 queries. The repo's
// DAEMON_READY_TIMEOUT_MS is 60s; the whole run is well under 7 minutes.
const RUN_TIMEOUT_MS = 420_000;

function runBenchmark(args: string[]) {
  return spawnSync("node", [RUNNER, ...args], {
    cwd: REPO,
    encoding: "utf-8",
    maxBuffer: 32 * 1024 * 1024,
    timeout: RUN_TIMEOUT_MS - 30_000,
    killSignal: "SIGKILL",
    env: { ...process.env },
  });
}

function readReport(jsonPath: string): any {
  expect(fs.existsSync(jsonPath)).toBe(true);
  return JSON.parse(fs.readFileSync(jsonPath, "utf-8"));
}

describe("DF-2026-17 recall benchmark fixture", () => {
  it("is structurally sound and self-consistent", () => {
    const fixture = JSON.parse(fs.readFileSync(FIXTURE, "utf-8"));
    expect(fixture.namespace).toBe("coding-hermes");
    expect(fixture.cases).toHaveLength(20);
    const ids = fixture.cases.map((c: any) => c.id);
    expect(new Set(ids).size).toBe(20);
    const seedKeys = new Set(fixture.seed.map((m: any) => m.key));
    expect(fixture.seed.length).toBeGreaterThan(0);
    for (const c of fixture.cases) {
      expect(typeof c.query).toBe("string");
      expect(c.query.trim().length).toBeGreaterThan(0);
      // Exactly one expectation form per case.
      expect(Boolean(c.expectKeys) !== Boolean(c.expectRefusal)).toBe(true);
      if (c.expectKeys) {
        // The fixture may never expect a key it did not plant — otherwise
        // the case is a typo, not a measurement.
        for (const k of c.expectKeys) expect(seedKeys.has(k)).toBe(true);
      }
    }
    // Cases 1-2 are the live-verified 2026-10-27 observations, verbatim.
    expect(fixture.cases[0].query).toBe("cooldown");
    expect(fixture.cases[0].observed).toBe("2026-10-27");
    expect(fixture.cases[1].query).toBe("zzzznothinglikethis");
    expect(fixture.cases[1].expectRefusal).toBe(true);
    expect(fixture.cases[1].observed).toBe("2026-10-27");
  });
});

describe("DF-2026-17 recall benchmark runner (end-to-end, scratch instance)", () => {
  it(
    "executes all 20 cases against a scratch instance and reports every rate with its denominator",
    { timeout: RUN_TIMEOUT_MS },
    () => {
      const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "df202617-bench-"));
      const jsonPath = path.join(tmp, "report.json");
      try {
        const r = runBenchmark(["--scratch", "--json", jsonPath]);
        expect(r.error).toBeUndefined(); // spawn-level failure / timeout
        // Exit-code contract: 0 (all pass) or 1 (quality misses) — a 2 is
        // an infrastructure failure and this test must say so loudly.
        expect([0, 1]).toContain(r.status);

        const report = readReport(jsonPath);
        expect(report.cases.total).toBe(20);
        expect(report.cases.executed).toBe(20);
        expect(report.seeded).toBe(24);
        expect(report.keyCaseCount).toBe(15);
        expect(report.refusalCaseCount).toBe(5);

        // Every rate carries its numerator AND denominator.
        for (const [name, rate] of Object.entries(report.rates) as [
          string,
          any,
        ][]) {
          expect(typeof rate.numerator, `rates.${name}.numerator`).toBe(
            "number",
          );
          expect(rate.denominator, `rates.${name}.denominator`).toBeGreaterThan(
            0,
          );
        }
        expect(report.rates.casePassRate.denominator).toBe(20);
        expect(report.rates.keyRecallMacro.denominator).toBe(15);
        expect(report.rates.correctRefusalRate.denominator).toBe(5);
        expect(report.rates.unansweredRate.denominator).toBe(20);

        // Unanswered is never correct: every unanswered case is a miss.
        for (const result of report.results) {
          if (result.unanswered) expect(result.verdict).toBe("MISS");
        }

        // Exit code reflects the verdict.
        const expectedExit = report.cases.missed > 0 ? 1 : 0;
        expect(report.exitCode).toBe(expectedExit);
        expect(r.status).toBe(expectedExit);

        // The human report prints the denominators, not just percentages.
        expect(r.stdout).toContain("cases: 20/20 executed");
        expect(r.stdout).toMatch(/case pass rate\s+\d+\/20/);
        expect(r.stdout).toMatch(/correct refusal rate\s+\d+\/5/);
        expect(r.stdout).toContain("verdict:");
      } finally {
        fs.rmSync(tmp, { recursive: true, force: true });
      }
    },
  );

  it(
    "negative control: a corrupted expected key is reported as a miss and exits 1",
    { timeout: RUN_TIMEOUT_MS },
    () => {
      const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "df202617-negctl-"));
      const corruptedPath = path.join(tmp, "cases.json");
      const jsonPath = path.join(tmp, "report.json");
      try {
        const fixture = JSON.parse(fs.readFileSync(FIXTURE, "utf-8"));
        // Corrupt case 1: expect a key the corpus never planted.
        fixture.cases[0].expectKeys = ["/sync/coding-hermes/does-not-exist"];
        fs.writeFileSync(
          corruptedPath,
          JSON.stringify(fixture, null, 2),
          "utf-8",
        );

        const r = runBenchmark([
          "--scratch",
          "--cases",
          corruptedPath,
          "--json",
          jsonPath,
        ]);
        expect(r.error).toBeUndefined();
        expect(r.status).toBe(1);

        const report = readReport(jsonPath);
        expect(report.cases.executed).toBe(20);
        expect(report.cases.missed).toBeGreaterThanOrEqual(1);
        const case1 = report.results.find((x: any) => x.id === 1);
        expect(case1.verdict).toBe("MISS");
        expect(case1.missing).toContain("/sync/coding-hermes/does-not-exist");
        // The runner attributes the miss: the corrupted key is flagged as
        // absent from the seeded corpus.
        expect(case1.expectedKeysNotInSeed).toContain(
          "/sync/coding-hermes/does-not-exist",
        );
        expect(r.stdout).toContain("/sync/coding-hermes/does-not-exist");
        expect(r.stdout).toContain("verdict: FAIL");
      } finally {
        fs.rmSync(tmp, { recursive: true, force: true });
      }
    },
  );
});

describe("DF-2026-17 all-error run (DBR-003 regression)", () => {
  // Async spawn: spawnSync would block THIS process's event loop, and the
  // fake surface lives in this process — a blocked loop can never accept
  // the runner's connections (health wait times out at 90s, exit 2).
  function runBenchmarkAsync(
    args: string[],
  ): Promise<{ status: number | null; stdout: string; stderr: string }> {
    return new Promise((resolve, reject) => {
      const child = spawn("node", [RUNNER, ...args], {
        cwd: REPO,
        env: { ...process.env },
        stdio: ["pipe", "pipe", "pipe"],
      });
      let stdout = "";
      let stderr = "";
      child.stdout.on("data", (d) => (stdout += d));
      child.stderr.on("data", (d) => (stderr += d));
      const timer = setTimeout(() => child.kill("SIGKILL"), 110_000);
      child.on("error", (e) => {
        clearTimeout(timer);
        reject(e);
      });
      child.on("close", (code) => {
        clearTimeout(timer);
        resolve({ status: code, stdout, stderr });
      });
    });
  }

  it(
    "never scores errored requests as correct refusals",
    { timeout: 120_000 },
    async () => {
      // A surface that answers /health 200 but errors every benchmark
      // request (404 + error envelope) — the "every request errors" run
      // the board row describes. No daemon boot needed: base-url mode.
      const server = http.createServer((req, res) => {
        if (req.url?.startsWith("/health")) {
          res.writeHead(200, { "content-type": "application/json" });
          res.end(JSON.stringify({ ok: true }));
          return;
        }
        res.writeHead(404, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: "namespace not found" }));
      });
      const signal: Promise<void> = new Promise((resolve) =>
        server.listen(0, "127.0.0.1", resolve),
      );
      await signal;
      const addr = server.address() as AddressInfo;
      const baseUrl = `http://127.0.0.1:${addr.port}`;

      const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "df202617-allerror-"));
      const jsonPath = path.join(tmp, "report.json");
      try {
        const r = await runBenchmarkAsync([
          "--base-url",
          baseUrl,
          "--json",
          jsonPath,
        ]);
        // Every case misses -> quality failure, exit 1 (not 2: the health
        // handshake succeeded, so this is a measurement, not infra break).
        expect(r.status).toBe(1);

        const report = readReport(jsonPath);
        expect(report.cases.executed).toBe(20);
        expect(report.cases.passed).toBe(0);
        expect(report.cases.missed).toBe(20);

        // THE BUG: an all-error run must NOT report correct refusals.
        expect(report.rates.correctRefusalRate.numerator).toBe(0);
        expect(report.rates.correctRefusalRate.denominator).toBe(5);
        // Errored requests are unanswered, and unanswered is never correct.
        expect(report.rates.unansweredRate.numerator).toBe(20);
        for (const result of report.results) {
          expect(result.unanswered, `case ${result.id} unanswered`).toBe(true);
          expect(result.verdict, `case ${result.id} verdict`).toBe("MISS");
        }
        expect(report.exitCode).toBe(1);
      } finally {
        server.close();
        fs.rmSync(tmp, { recursive: true, force: true });
      }
    },
  );
});

// ---------------------------------------------------------------------------
// DBR-004: multi-hundred-memory public-domain corpus (reference-facts).
//
// The DF-2026-17 fixture above measures 24 memories; board row DBR-004 asks
// for a benchmark "at a scale anyone would cite". These tests pin the new
// fixture's contract: the corpus is byte-reproducible from its committed
// generator (a fresh checkout must reproduce the benchmark), structurally
// multi-hundred (>= 300 memories), and — proved end to end — the real
// harness can seed a bounded slice of it through the --base-url --seed
// path against a hermetic keyword-surface daemon and PASS, with the report
// JSON carrying dataset size, topK and the harness limits. The bounded
// slice keeps this file at unit speed; the published multi-hundred runs
// (keyword + embeddings) live in scripts/recall-benchmark/reports/.
// ---------------------------------------------------------------------------
describe("DBR-004 reference-facts fixture", () => {
  const VALID_DOMAINS = [
    "person",
    "event",
    "concept",
    "message",
    "config",
    "raw_note",
    "lesson",
    "completed",
    "prd",
  ];

  it(
    "is byte-reproducible from its committed generator",
    { timeout: 60_000 },
    () => {
      const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "dbr004-determinism-"));
      const regenPath = path.join(tmp, "regen.json");
      try {
        const r = spawnSync("node", [LARGE_GENERATOR, regenPath], {
          cwd: REPO,
          encoding: "utf-8",
          timeout: 30_000,
        });
        expect(r.error).toBeUndefined();
        expect(r.status).toBe(0);
        // A fresh run of the generator must produce the committed corpus
        // byte-for-byte: any hand edit to the corpus changes the benchmark
        // without anyone noticing, which is how a fixture silently rots.
        const regen = fs.readFileSync(regenPath, "utf-8");
        const committed = fs.readFileSync(LARGE_FIXTURE, "utf-8");
        expect(regen).toBe(committed);
      } finally {
        fs.rmSync(tmp, { recursive: true, force: true });
      }
    },
  );

  it("is structurally multi-hundred and self-consistent", () => {
    const fixture = JSON.parse(fs.readFileSync(LARGE_FIXTURE, "utf-8"));
    expect(fixture.namespace).toBe("reference-facts");
    // The row's bar: multi-hundred means >= 300 memories.
    expect(fixture.seed.length).toBeGreaterThanOrEqual(300);
    expect(fixture.cases.length).toBeGreaterThanOrEqual(20);
    const seedKeys = new Set(fixture.seed.map((m: any) => m.key));
    expect(seedKeys.size).toBe(fixture.seed.length);
    for (const m of fixture.seed) {
      expect(m.key.startsWith("/")).toBe(true);
      expect(VALID_DOMAINS).toContain(m.domain);
      expect(typeof m.content).toBe("string");
      expect(m.content.trim().length).toBeGreaterThan(0);
    }
    const ids = fixture.cases.map((c: any) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const c of fixture.cases) {
      expect(typeof c.query).toBe("string");
      expect(c.query.trim().length).toBeGreaterThan(0);
      expect(Boolean(c.expectKeys) !== Boolean(c.expectRefusal)).toBe(true);
      if (c.expectKeys) {
        for (const k of c.expectKeys) expect(seedKeys.has(k)).toBe(true);
      }
    }
    // Both retrieval arms must be exercised: expectKeys cases and refusal
    // cases, including the paraphrase cases that only semantic ranking can
    // pass (they are what makes the embeddings run informative).
    expect(fixture.cases.some((c: any) => c.expectRefusal)).toBe(true);
    expect(
      fixture.cases.some(
        (c: any) => c.expectKeys && c.id >= 21 && c.id <= 26,
      ),
    ).toBe(true);
  });
});

describe("DBR-004 bounded base-url run (hermetic scratch daemon)", () => {
  // Keyword-surface cases with surgically exact result sets at this scale
  // (verified against the full 316-memory corpus: each of these queries
  // returned exactly its expected key set), plus two refusals. Case 11's
  // AND-disambiguation is kept honest by planting its in-corpus
  // distractors (Andrew Jackson, Lyndon B. Johnson) in the slice too.
  const SLICE_CASE_IDS = [1, 2, 3, 9, 11, 12, 13, 15, 16, 17, 27, 28];
  const SLICE_DISTRACTOR_KEYS = [
    "/reference/us-presidents/07-andrew-jackson",
    "/reference/us-presidents/36-lyndon-b-johnson",
  ];
  const RUN_TIMEOUT_MS = 300_000;

  it(
    "seeds a bounded slice via --base-url --seed and reports PASS with dataset size, topK and limits",
    { timeout: RUN_TIMEOUT_MS },
    async () => {
      const fixture = JSON.parse(fs.readFileSync(LARGE_FIXTURE, "utf-8"));

      // Bounded slice: every document the chosen cases need (targets AND
      // case 11's planted AND-distractors, so the disambiguation case stays
      // honest) plus a deterministic padding slice for corpus volume.
      const neededKeys = new Set(
        fixture.cases
          .filter((c: any) => SLICE_CASE_IDS.includes(c.id))
          .flatMap((c: any) => c.expectKeys ?? [])
          .concat(SLICE_DISTRACTOR_KEYS),
      );
      const neededDocs = fixture.seed.filter((m: any) =>
        neededKeys.has(m.key),
      );
      const padding = fixture.seed.slice(0, 40);
      const seen = new Set<string>();
      const sliceSeed = [...neededDocs, ...padding].filter((m: any) => {
        if (seen.has(m.key)) return false;
        seen.add(m.key);
        return true;
      });
      const sliceFixture = {
        version: 1,
        fixture: "DBR-004 reference-facts bounded slice (integration test)",
        namespace: fixture.namespace,
        description:
          "Deterministic bounded slice of fixtures/reference-facts/cases.json: the documents the slice cases need plus a fixed padding prefix. Generated by tests/recall-benchmark.int.test.ts; not committed.",
        seed: sliceSeed,
        cases: fixture.cases.filter((c: any) => SLICE_CASE_IDS.includes(c.id)),
      };

      const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "dbr004-bounded-"));
      const slicePath = path.join(tmp, "slice-cases.json");
      const jsonPath = path.join(tmp, "report.json");
      fs.writeFileSync(slicePath, JSON.stringify(sliceFixture, null, 2));

      // Hermetic daemon, keyword surface (embeddings disabled — same env
      // shape the harness's --scratch mode uses), store pinned to a temp
      // dir so no production namespace is ever touched. Explicit pins (not
      // the helper's fill-the-gaps defaults) so ambient DUCKBRAIN_* on a
      // developer box cannot leak a production registry into this run.
      const storeRoot = fs.mkdtempSync(path.join(os.tmpdir(), "dbr004-store-"));
      const dataDir = path.join(storeRoot, "data");
      const namespacesPath = path.join(storeRoot, "namespaces");
      fs.mkdirSync(path.join(namespacesPath, "default"), { recursive: true });
      fs.mkdirSync(dataDir, { recursive: true });

      const port = getRandomPort();
      const child = await startDuckbrainHttp({
        port,
        authType: "none",
        rateLimit: 100000,
        env: {
          DUCKBRAIN_DATA_DIR: dataDir,
          DUCKBRAIN_NAMESPACES_PATH: namespacesPath,
          DUCKBRAIN_CONFIG_PATH: path.join(storeRoot, "duckbrain.config.json"),
          DUCKBRAIN_EMBEDDING_PROVIDER: "none",
        },
      });
      try {
        await waitForUrl(`http://127.0.0.1:${port}/health`, 60_000, child);

        const r = spawnSync(
          "node",
          [
            RUNNER,
            "--base-url",
            `http://127.0.0.1:${port}`,
            "--seed",
            "--cases",
            slicePath,
            "--limit",
            "10",
            "--json",
            jsonPath,
          ],
          {
            cwd: REPO,
            encoding: "utf-8",
            maxBuffer: 32 * 1024 * 1024,
            timeout: RUN_TIMEOUT_MS - 60_000,
            killSignal: "SIGKILL",
            env: { ...process.env },
          },
        );
        expect(r.error).toBeUndefined(); // spawn-level failure / timeout
        expect(r.status, `harness stdout:\n${r.stdout}\nstderr:\n${r.stderr}`)
          .toBe(0);

        const report = readReport(jsonPath);
        // Proves the --base-url --seed path ran (not --scratch).
        expect(report.surface.mode).toBe("base-url");
        expect(report.surface.baseUrl).toBe(`http://127.0.0.1:${port}`);
        // Dataset size: the report must state what was actually seeded.
        expect(report.seeded).toBe(sliceSeed.length);
        // topK and the harness limits must ride the report.
        expect(report.topK).toBe(10);
        expect(report.limits).toBeDefined();
        expect(report.limits.perQueryResultCap).toBe(10);
        expect(report.limits.minPrecisionGate).toBe(1);
        expect(typeof report.limits.requestTimeoutMs).toBe("number");
        expect(typeof report.limits.healthTimeoutMs).toBe("number");
        // Every rate carries its denominator (the row's reporting bar).
        for (const [name, rate] of Object.entries(report.rates) as [
          string,
          any,
        ][]) {
          expect(typeof rate.numerator, `rates.${name}.numerator`).toBe(
            "number",
          );
          expect(rate.denominator, `rates.${name}.denominator`).toBeGreaterThan(
            0,
          );
        }
        expect(report.rates.casePassRate.denominator).toBe(
          SLICE_CASE_IDS.length,
        );
        expect(report.cases.executed).toBe(SLICE_CASE_IDS.length);
        expect(report.cases.missed).toBe(0);
        expect(report.verdict).toBe("PASS");
        expect(report.exitCode).toBe(0);
      } finally {
        await stopProcess(child);
        cleanupDaemonDirs(child);
        fs.rmSync(storeRoot, { recursive: true, force: true });
        fs.rmSync(tmp, { recursive: true, force: true });
        // Teardown proof: the listener must be gone, not merely signalled.
        const deadline = Date.now() + 10_000;
        let free = false;
        while (Date.now() < deadline) {
          if (isPortFree(port)) {
            free = true;
            break;
          }
          await new Promise((res) => setTimeout(res, 250));
        }
        expect(free, `port ${port} must be released after teardown`).toBe(true);
      }
    },
  );
});
