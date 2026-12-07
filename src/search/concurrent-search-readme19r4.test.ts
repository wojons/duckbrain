/**
 * README-19-R4 Regression Test: concurrent keyword search on one namespace.
 *
 * Live repro (2026-12-07, this repo): 8 concurrent `duckbrain search`
 * processes against one namespace died 27/32 with
 *   "Connection Error: Connection was never established or has been closed
 *    already"
 * (or, in the wider regime, glibc sysmalloc aborts) while sequential replays
 * always passed.
 *
 * Mechanism (two stacked races, both fixed here):
 *   1. The shared `.search/fts.duckdb` sidecar was opened read-write by N
 *      processes at once — DuckDB admits exactly one opener; the losers'
 *      silent open failures surfaced as the error above.
 *      Fix: per-namespace inter-process lock (src/duckdb/lock.ts) held by
 *      `ensureFreshIndex` / `collectKeywordCandidates` /
 *      `rebuildNamespaceIndex`.
 *   2. The binding opens a database ASYNCHRONOUSLY; the first query was
 *      issued immediately after `new Database(...)` and could beat the open
 *      on the libuv threadpool under load — same error, intermittent, even
 *      with serialization. Fix: open awaited before first use
 *      (src/duckdb/open.ts), with a bounded retry for the transient
 *      "Conflicting lock" window a just-closed sidecar can still carry.
 *
 * The test below reproduces the original load shape: 8 concurrent child
 * processes, each running the REAL `keywordSearch` against one seeded
 * namespace. On the pre-fix commit this fails (children die with the
 * connection error); post-fix every child must exit 0 with the full hit set.
 */

import { describe, it, expect, vi } from "vitest";
import fs from "fs";
import os from "os";
import path from "path";
import { spawn, type ChildProcess } from "child_process";
import { rebuildNamespaceIndex } from "./index";

vi.setConfig({ hookTimeout: 120_000, testTimeout: 120_000 });

const NS_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), "r19r4-nsroot-"));
const NS_PATH = path.join(NS_ROOT, "default");
const CHILD_LOCK_DIR = path.join(NS_ROOT, "locks");
const ROWS = 12;
const CHILDREN = 8;
const ROUNDS_PER_CHILD = 3;

/** Row shape written into the namespace's partition JSONL. */
function record(id: string, key: string, text: string, ts: string): string {
  return JSON.stringify({
    id,
    key,
    domain: "raw_note",
    timestamp: ts,
    author: "r19r4@test.local",
    action: "add",
    embedding_text: text,
    attributes: {},
  });
}

/** Seed one namespace (12 rows matching "cli write path") + a lock dir. */
function seedNamespace(): void {
  const partition = path.join(NS_PATH, "raw_note", "2026-12");
  fs.mkdirSync(partition, { recursive: true });
  const rows: string[] = [];
  for (let i = 1; i <= ROWS; i++) {
    rows.push(
      record(
        `r19r4-row-${i}`,
        `/repro/cli-write-path-${i}`,
        `cli write path regression row ${i} for the concurrent duckdb abort fix`,
        `2026-12-07T09:${String(10 + i).padStart(2, "0")}:00.000Z`,
      ),
    );
  }
  fs.writeFileSync(
    path.join(partition, "current.jsonl"),
    rows.join("\n") + "\n",
    "utf8",
  );
  fs.writeFileSync(
    path.join(NS_PATH, "manifest.json"),
    JSON.stringify({
      partitions: ["raw_note/2026-12"],
      lastUpdated: new Date().toISOString(),
    }),
  );
  fs.mkdirSync(CHILD_LOCK_DIR, { recursive: true });
}

seedNamespace();

/**
 * Child program source (CJS, dynamic-import the real query module): run
 * keywordSearch against the seeded namespace ROUNDS_PER_CHILD times and
 * print one RESULT line per round. Exit non-zero on any failure.
 */
function childProgram(): string {
  const queryModule = JSON.stringify(path.resolve(__dirname, "query.ts"));
  return `
(async () => {
  const { keywordSearch } = await import(${queryModule});
  // With node -e, process.argv is [execPath, ...userArgs] -- no script slot.
  const nsPath = process.argv[1];
  const rounds = Number(process.argv[2] || "${ROUNDS_PER_CHILD}");
  let failures = 0;
  for (let i = 0; i < rounds; i++) {
    try {
      const result = await keywordSearch(nsPath, "cli write path", { limit: 10 });
      if (result.total !== ${ROWS}) {
        console.log("RESULT WRONGCOUNT " + result.total);
        failures++;
      } else {
        console.log("RESULT OK " + result.total);
      }
    } catch (err) {
      console.log("RESULT FAIL " + (err && err.message ? err.message : String(err)));
      failures++;
    }
  }
  process.exit(failures > 0 ? 1 : 0);
})();
`;
}

interface ChildResult {
  index: number;
  code: number | null;
  stdout: string;
  stderr: string;
}

function runChild(child: ChildProcess, index: number): Promise<ChildResult> {
  let stdout = "";
  let stderr = "";
  child.stdout?.on("data", (d) => (stdout += String(d)));
  child.stderr?.on("data", (d) => (stderr += String(d)));
  return new Promise((resolve) => {
    child.on("exit", (code) => resolve({ index, code, stdout, stderr }));
  });
}

describe("README-19-R4: concurrent search on one namespace", () => {
  it(
    `${CHILDREN} concurrent processes × ${ROUNDS_PER_CHILD} searches each all exit 0 with the full hit set`,
    async () => {
      // Deterministic start: build the sidecar ONCE so the children exercise
      // the pure read path (the rebuild path has its own coverage).
      const meta = await rebuildNamespaceIndex(NS_PATH);
      expect(meta.rowCount).toBe(ROWS);

      const children = Array.from({ length: CHILDREN }, () =>
        spawn(
          process.execPath,
          ["--import", "tsx", "-e", childProgram(), NS_PATH, String(ROUNDS_PER_CHILD)],
          {
            cwd: path.resolve(__dirname, "../.."),
            env: {
              ...process.env,
              DUCKBRAIN_NAMESPACE_LOCK_DIR: CHILD_LOCK_DIR,
            },
            stdio: ["ignore", "pipe", "pipe"],
          },
        ),
      );
      const results = await Promise.all(
        children.map((child, i) => runChild(child, i)),
      );

      for (const r of results) {
        const oks = (r.stdout.match(new RegExp(`RESULT OK ${ROWS}`, "g")) ?? [])
          .length;
        expect(
          r.code,
          `child ${r.index} exited ${r.code}; stdout=${r.stdout} stderr=${r.stderr}`,
        ).toBe(0);
        expect(
          oks,
          `child ${r.index} expected ${ROUNDS_PER_CHILD} OK runs, got ${oks}; stdout=${r.stdout}`,
        ).toBe(ROUNDS_PER_CHILD);
        expect(r.stderr).not.toMatch(/never established|sysmalloc|Abort/);
      }
    },
  );
});
