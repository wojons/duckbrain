/**
 * DB-HTTP-002 regression suite (keyword leg): the FTS sidecar carries
 * `content`.
 *
 * The sidecar is a DuckDB projection of the namespace's memory rows, staged
 * through an explicit all-VARCHAR `read_json` schema (SEARCH_ROW_COLUMNS).
 * With an explicit `columns=` map, read_json DROPS every field not listed —
 * so before this fix the persisted client payload (DB-HTTP-001's `content`)
 * never reached the sidecar and every `?contains=` hit served
 * `embedding_text` instead of the record's own content.
 *
 * Two states are covered, mirroring the RETR-011/GAP-054 stale-sidecar
 * discipline the validity columns already established:
 *
 *   1. a sidecar rebuilt WITH the column: divergent content is echoed, a
 *      legacy row (no content on disk) stays absent → embedding_text
 *      fallback;
 *   2. a sidecar rebuilt BEFORE the column (simulated by dropping it): the
 *      keyword leg still answers (no Binder Error on the projection) and
 *      degrades to the embedding_text fallback.
 */

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import fs from "fs";
import path from "path";
import duckdb from "duckdb";
import { rebuildNamespaceIndex, indexDbPath } from "./index";
import { keywordSearch, type KeywordHit } from "./query";

const NS_ROOT = process.env.DUCKBRAIN_NAMESPACES_PATH!;
const NS = path.join(NS_ROOT, "search-content-dbhttp002");

const DIVERGENT_CONTENT =
  "the client payload that diverges from the embedding source";
const DIVERGENT_EMBEDDING_TEXT = "quokka embedding source for the divergent row";
const LEGACY_EMBEDDING_TEXT = "quokka body of a legacy row with no content";

const QUERY = "quokka";

function row(
  id: string,
  key: string,
  embeddingText: string,
  extra: Record<string, unknown>,
): string {
  return JSON.stringify({
    id,
    key,
    domain: "raw_note",
    timestamp: "2026-11-30T00:00:00.000Z",
    author: "test@example.com",
    action: "add",
    embedding_text: embeddingText,
    attributes: {},
    ...extra,
  });
}

function writeNamespace(): void {
  const partition = path.join(NS, "concept", "2026-11");
  fs.mkdirSync(partition, { recursive: true });
  fs.writeFileSync(
    path.join(partition, "current.jsonl"),
    [
      row("c1", "/dbhttp002/divergent", DIVERGENT_EMBEDDING_TEXT, {
        content: DIVERGENT_CONTENT,
      }),
      // Legacy shape: no `content` key at all.
      row("c2", "/dbhttp002/legacy", LEGACY_EMBEDDING_TEXT, {}),
    ].join("\n") + "\n",
    "utf8",
  );
  fs.writeFileSync(
    path.join(NS, "manifest.json"),
    JSON.stringify({
      partitions: ["concept/2026-11"],
      lastUpdated: new Date().toISOString(),
    }),
  );
}

function sidecarColumnNames(nsPath: string): Promise<string[]> {
  const dbPath = indexDbPath(nsPath);
  return new Promise((resolve, reject) => {
    const db = new duckdb.Database(dbPath, { access_mode: "READ_ONLY" } as any);
    db.all("PRAGMA table_info(memories)", (e: any, rows: any[]) =>
      e ? reject(e) : resolve(rows.map((r: any) => String(r.name))),
    );
  });
}

/** Rewrite the sidecar's memories table WITHOUT the DB-HTTP-002 content column. */
function degradeSidecarToPreDbHttp002(nsPath: string): Promise<void> {
  const dbPath = indexDbPath(nsPath);
  return new Promise((resolve, reject) => {
    const db = new duckdb.Database(dbPath, (err: any) => {
      if (err) return reject(err);
      db.all("PRAGMA table_info(memories)", (e: any, cols: any[]) => {
        if (e) return reject(e);
        const keep = cols
          .map((c: any) => String(c.name))
          .filter((n: string) => n !== "content");
        const sqls = [
          "CREATE TABLE memories_pre AS SELECT " + keep.join(", ") + " FROM memories",
          "DROP TABLE memories",
          "CREATE TABLE memories AS SELECT * FROM memories_pre",
          "DROP TABLE memories_pre",
        ];
        const run = (i: number) => {
          if (i >= sqls.length) {
            db.close(() => resolve());
            return;
          }
          db.run(sqls[i], (e2: any) => (e2 ? reject(e2) : run(i + 1)));
        };
        run(0);
      });
    });
  });
}

function hitFor(hits: KeywordHit[], id: string): KeywordHit {
  const hit = hits.find((h) => h.id === id);
  expect(hit, `hit ${id} must be returned`).toBeDefined();
  return hit as KeywordHit;
}

beforeAll(() => {
  writeNamespace();
});

afterAll(() => {
  fs.rmSync(NS, { recursive: true, force: true });
});

describe("DB-HTTP-002: sidecar rebuilt WITH content", () => {
  beforeAll(async () => {
    await rebuildNamespaceIndex(NS);
  });

  it("the sidecar really carries the content column (fixture sanity)", async () => {
    const cols = await sidecarColumnNames(NS);
    expect(cols).toContain("content");
    expect(cols).toContain("embedding_text");
  });

  it("a divergent-content row's keyword hit echoes its own content", async () => {
    const res = await keywordSearch(NS, QUERY);
    const divergent = hitFor(res.memories, "c1");
    expect(divergent.content).toBe(DIVERGENT_CONTENT);
    expect(divergent.content).not.toBe(divergent.embedding_text);
  });

  it("a legacy row still matches and falls back to embedding_text", async () => {
    const res = await keywordSearch(NS, QUERY);
    const legacy = hitFor(res.memories, "c2");
    expect(legacy.content).toBeUndefined();
    expect(legacy.content ?? legacy.embedding_text).toBe(LEGACY_EMBEDDING_TEXT);
  });
});

describe("DB-HTTP-002: pre-DB-HTTP-002 sidecar (missing content column)", () => {
  beforeAll(async () => {
    await rebuildNamespaceIndex(NS);
    await degradeSidecarToPreDbHttp002(NS);
  });

  it("the sidecar really is missing the content column (fixture sanity)", async () => {
    const cols = await sidecarColumnNames(NS);
    expect(cols).not.toContain("content");
    expect(cols).toContain("raw_text");
  });

  it("keyword search still answers (projection degrades to NULL, no Binder Error)", async () => {
    const res = await keywordSearch(NS, QUERY);
    expect(res.memories.map((m) => m.id)).toContain("c1");
    expect(res.memories.map((m) => m.id)).toContain("c2");
    // Degraded: no content column → consumers fall back to embedding_text.
    const divergent = hitFor(res.memories, "c1");
    expect(divergent.content).toBeUndefined();
    expect(divergent.content ?? divergent.embedding_text).toBe(
      DIVERGENT_EMBEDDING_TEXT,
    );
  });
});
