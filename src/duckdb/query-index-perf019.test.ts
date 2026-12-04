/**
 * PERF-019 tests: the namespace QUERY INDEX behind the read-only surface.
 *
 * `duckbrain query` used to re-parse every *.jsonl chunk on every invocation
 * (259k files / 1.78M rows on the scheduler corpus: ~14s, ~4.2GB RSS for
 * `SELECT count(*)`). The fix keeps a per-namespace parquet index under a
 * CACHE DIR (never inside the namespace), validated against each chunk's
 * (size, mtimeMs), and ingests only the files that changed.
 *
 * These tests pin the MECHANISM (the acceptance criterion is a reused index,
 * not a faster re-parse):
 *   - the first query builds the index exactly once (one read_json scan)
 *   - the second query REUSES it: zero new scans, zero new segments
 *   - an appended chunk re-ingests ONLY that chunk and the count moves
 *   - a new chunk is ingested; a removed chunk forces a rebuild
 *   - dedup / tombstone / validity semantics match the live JSONL view
 *   - the namespace directory is never written
 *   - a broken cache location falls back to the live view (correct, slower)
 */

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "fs";
import os from "os";
import path from "path";
import { runReadOnlyQuery, collectNamespaceJsonl } from "./query-surface";
import {
  ensureQueryIndex,
  __queryIndexForTests,
  QUERY_INDEX_MAX_SEGMENTS,
} from "./query-index";

let tmpRoot: string;
let nsPath: string;
let cacheRoot: string;
const previousCacheDir = process.env.DUCKBRAIN_QUERY_CACHE_DIR;
const previousCacheFlag = process.env.DUCKBRAIN_QUERY_CACHE;

function writeRows(relPath: string, rows: Record<string, unknown>[]): void {
  const full = path.join(nsPath, relPath);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.appendFileSync(full, rows.map((r) => JSON.stringify(r) + "\n").join(""));
}

function appendRow(relPath: string, row: Record<string, unknown>): void {
  writeRows(relPath, [row]);
}

function row(
  id: string,
  overrides: Partial<Record<string, unknown>> = {},
): Record<string, unknown> {
  return {
    id,
    key: `/key/${id}`,
    domain: "config",
    timestamp: "2026-08-01T00:00:00.000Z",
    author: "test@example.com",
    action: "add",
    embedding_text: `body-${id}`,
    attributes: {},
    ...overrides,
  };
}

async function liveCount(
  sql = "SELECT count(*) AS n FROM memories",
): Promise<number> {
  // Force the live JSONL view so the comparison never reads the index.
  process.env.DUCKBRAIN_QUERY_CACHE = "off";
  try {
    const res = await runReadOnlyQuery(nsPath, sql);
    return Number(res.rows[0]!.n);
  } finally {
    delete process.env.DUCKBRAIN_QUERY_CACHE;
  }
}

beforeEach(() => {
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "duckbrain-perf019-"));
  nsPath = path.join(tmpRoot, "namespaces", "fixture");
  cacheRoot = path.join(tmpRoot, "cache");
  fs.mkdirSync(nsPath, { recursive: true });
  process.env.DUCKBRAIN_QUERY_CACHE_DIR = cacheRoot;
  delete process.env.DUCKBRAIN_QUERY_CACHE;
  __queryIndexForTests("reset");
});

afterEach(() => {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
  if (previousCacheDir === undefined)
    delete process.env.DUCKBRAIN_QUERY_CACHE_DIR;
  else process.env.DUCKBRAIN_QUERY_CACHE_DIR = previousCacheDir;
  if (previousCacheFlag === undefined) delete process.env.DUCKBRAIN_QUERY_CACHE;
  else process.env.DUCKBRAIN_QUERY_CACHE = previousCacheFlag;
});

describe("PERF-019: query index", () => {
  it("builds once, then reuses the index without re-reading the corpus", async () => {
    writeRows("config/2026-08/0001.jsonl", [row("a"), row("b")]);
    writeRows("event/2026-08/0002.jsonl", [row("c")]);

    const first = await runReadOnlyQuery(
      nsPath,
      "SELECT count(*) AS n FROM memories",
    );
    expect(Number(first.rows[0]!.n)).toBe(3);
    let metrics = __queryIndexForTests("peek");
    expect(metrics.builds).toBe(1);
    expect(metrics.readJsonScans).toBe(1);
    expect(metrics.reuses).toBe(0);

    const second = await runReadOnlyQuery(
      nsPath,
      "SELECT count(*) AS n FROM memories",
    );
    expect(Number(second.rows[0]!.n)).toBe(3);
    metrics = __queryIndexForTests("peek");
    // The whole point: no second read_json scan, no ingest, a reuse.
    expect(metrics.readJsonScans).toBe(1);
    expect(metrics.ingests).toBe(1);
    expect(metrics.reuses).toBe(1);
  });

  it("re-ingests only the chunk that changed and updates the count", async () => {
    writeRows("config/2026-08/0001.jsonl", [row("a"), row("b")]);
    writeRows("event/2026-08/0002.jsonl", [row("c")]);
    await runReadOnlyQuery(nsPath, "SELECT count(*) AS n FROM memories");
    const scansAfterBuild = __queryIndexForTests("peek").readJsonScans;

    appendRow("config/2026-08/0001.jsonl", row("d"));
    const res = await runReadOnlyQuery(
      nsPath,
      "SELECT count(*) AS n FROM memories",
    );
    expect(Number(res.rows[0]!.n)).toBe(4);

    const metrics = __queryIndexForTests("peek");
    expect(metrics.filesIngested).toBe(3); // 2 on the build + 1 on the append
    expect(metrics.readJsonScans).toBe(scansAfterBuild + 1);
    expect(metrics.builds).toBe(1); // an append is NOT a rebuild
  });

  it("keeps the count stable when an appended chunk re-emits existing rows", async () => {
    writeRows("config/2026-08/0001.jsonl", [row("a"), row("b")]);
    await runReadOnlyQuery(nsPath, "SELECT count(*) AS n FROM memories");

    // An append that rewrites the file with the same rows plus one new row:
    // the re-ingested older rows must be superseded, not double-counted.
    writeRows("config/2026-08/0001.jsonl", [row("a"), row("b"), row("c")]);
    const res = await runReadOnlyQuery(
      nsPath,
      "SELECT id FROM memories ORDER BY id",
    );
    expect(res.rows.map((r) => r.id)).toEqual(["a", "b", "c"]);
  });

  it("matches the live view for dedup, tombstones and validity windows", async () => {
    writeRows("config/2026-08/0001.jsonl", [
      row("dup", {
        timestamp: "2026-08-01T00:00:00.000Z",
        embedding_text: "old",
      }),
      row("dup", {
        timestamp: "2026-08-02T00:00:00.000Z",
        embedding_text: "new",
      }),
      row("dead", { timestamp: "2026-08-01T00:00:00.000Z" }),
      row("dead", {
        timestamp: "2026-08-03T00:00:00.000Z",
        action: "tombstone",
      }),
      row("expired", { valid_until: "2020-01-01T00:00:00.000Z" }),
      row("future", { valid_from: "2099-01-01T00:00:00.000Z" }),
      row("valid", {
        valid_from: "2020-01-01T00:00:00.000Z",
        valid_until: "2099-01-01T00:00:00.000Z",
      }),
    ]);

    const sql = "SELECT id, embedding_text FROM memories ORDER BY id";
    const cached = await runReadOnlyQuery(nsPath, sql);
    const live = await liveCount("SELECT count(*) AS n FROM memories");
    expect(cached.rows.map((r) => r.id)).toEqual(["dup", "valid"]);
    expect(cached.rows[0]!.embedding_text).toBe("new");
    expect(cached.count).toBe(live);
  });

  it("ingests new chunks and rebuilds when a chunk disappears", async () => {
    writeRows("config/2026-08/0001.jsonl", [row("a"), row("b")]);
    await runReadOnlyQuery(nsPath, "SELECT count(*) AS n FROM memories");

    writeRows("config/2026-08/0002.jsonl", [row("c")]);
    let res = await runReadOnlyQuery(
      nsPath,
      "SELECT count(*) AS n FROM memories",
    );
    expect(Number(res.rows[0]!.n)).toBe(3);
    expect(__queryIndexForTests("peek").builds).toBe(1);

    fs.rmSync(path.join(nsPath, "config/2026-08/0002.jsonl"));
    res = await runReadOnlyQuery(nsPath, "SELECT count(*) AS n FROM memories");
    expect(Number(res.rows[0]!.n)).toBe(2);
    // A removal cannot be proven safe incrementally: full rebuild.
    expect(__queryIndexForTests("peek").builds).toBe(2);
  });

  it("compacts accumulated delta segments and stays correct", async () => {
    writeRows("config/2026-08/0001.jsonl", [row("base")]);
    await runReadOnlyQuery(nsPath, "SELECT count(*) AS n FROM memories");

    for (let i = 0; i < QUERY_INDEX_MAX_SEGMENTS; i++) {
      appendRow("config/2026-08/0001.jsonl", row(`extra-${i}`));
      await runReadOnlyQuery(nsPath, "SELECT count(*) AS n FROM memories");
    }

    const metrics = __queryIndexForTests("peek");
    expect(metrics.compactions).toBeGreaterThanOrEqual(1);

    const res = await runReadOnlyQuery(
      nsPath,
      "SELECT count(*) AS n FROM memories",
    );
    expect(Number(res.rows[0]!.n)).toBe(QUERY_INDEX_MAX_SEGMENTS + 1);
    expect(Number(res.rows[0]!.n)).toBe(await liveCount());
    const stateFiles = fs
      .readdirSync(
        fs
          .readdirSync(cacheRoot)
          .map((d) => path.join(cacheRoot, d))
          .find((p) => fs.statSync(p).isDirectory())!,
      )
      .filter((f) => f.endsWith(".parquet"));
    expect(stateFiles.length).toBeLessThanOrEqual(QUERY_INDEX_MAX_SEGMENTS);
  });

  it("never writes into the namespace directory", async () => {
    writeRows("config/2026-08/0001.jsonl", [row("a")]);
    const before = new Map<string, number>();
    const walk = (dir: string): void => {
      for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, ent.name);
        if (ent.isDirectory()) walk(full);
        else before.set(full, fs.statSync(full).mtimeMs);
      }
    };
    walk(nsPath);

    await runReadOnlyQuery(nsPath, "SELECT count(*) AS n FROM memories");
    await runReadOnlyQuery(nsPath, "SELECT count(*) AS n FROM memories");

    const after: string[] = [];
    const walkAfter = (dir: string): void => {
      for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, ent.name);
        if (ent.isDirectory()) walkAfter(full);
        else after.push(full);
      }
    };
    walkAfter(nsPath);
    expect(new Set(after)).toEqual(new Set(before.keys()));
    // The index itself lives under the cache root.
    expect(fs.readdirSync(cacheRoot).length).toBeGreaterThan(0);
  });

  it("falls back to the live view when the cache location is unusable", async () => {
    writeRows("config/2026-08/0001.jsonl", [row("a"), row("b")]);
    // A FILE where a directory is needed makes mkdir fail.
    const blocked = path.join(tmpRoot, "blocked-cache");
    fs.writeFileSync(blocked, "not a directory");
    process.env.DUCKBRAIN_QUERY_CACHE_DIR = blocked;

    const res = await runReadOnlyQuery(
      nsPath,
      "SELECT count(*) AS n FROM memories",
    );
    expect(Number(res.rows[0]!.n)).toBe(2);
    const metrics = __queryIndexForTests("peek");
    expect(metrics.fallbacks).toBeGreaterThanOrEqual(1);
    expect(metrics.builds).toBe(0);
  });

  it("rebuilds when the cached segments were deleted but the manifest survived", async () => {
    writeRows("config/2026-08/0001.jsonl", [row("a"), row("b")]);
    await runReadOnlyQuery(nsPath, "SELECT count(*) AS n FROM memories");

    const nsDir = fs
      .readdirSync(cacheRoot)
      .map((d) => path.join(cacheRoot, d))
      .find((p) => fs.statSync(p).isDirectory())!;
    for (const f of fs.readdirSync(nsDir)) {
      if (f.endsWith(".parquet")) fs.rmSync(path.join(nsDir, f));
    }

    const res = await runReadOnlyQuery(
      nsPath,
      "SELECT count(*) AS n FROM memories",
    );
    expect(Number(res.rows[0]!.n)).toBe(2);
    expect(__queryIndexForTests("peek").builds).toBe(2);
  });

  it("exposes the index handle and its segments", async () => {
    writeRows("config/2026-08/0001.jsonl", [row("a")]);
    const files = collectNamespaceJsonl(nsPath);
    const handle = await ensureQueryIndex(nsPath, files, { cacheRoot });
    expect(handle).not.toBeNull();
    expect(handle!.segments.length).toBe(1);
    expect(handle!.reused).toBe(false);

    const again = await ensureQueryIndex(
      nsPath,
      collectNamespaceJsonl(nsPath),
      {
        cacheRoot,
      },
    );
    expect(again!.reused).toBe(true);
    expect(again!.filesIngested).toBe(0);
  });
});
