/**
 * DB-HTTP-002 regression suite: the DuckDB read projection carries `content`.
 *
 * DB-HTTP-001 started persisting the client payload as the record's `content`
 * field, alongside `embedding_text` (the text the embedding is computed from).
 * The DuckDB read projection (READ_JSON_COLUMNS + the statements built on it)
 * still listed only the pre-DB-HTTP-001 columns, and `read_json` with an
 * explicit `columns=` map DROPS every unlisted field — so every DuckDB-backed
 * read served `embedding_text` and a record whose `content` genuinely
 * diverged from it lost the divergence on the way out. It was byte-faithful
 * only because writes currently stamp content = embedding_text.
 *
 * What this file proves, all against RAW JSONL fixtures (so a divergent
 * record can exist at all — the write path always stamps content ==
 * embedding_text for clients that do not supply one):
 *
 *   AC1 - READ_JSON_COLUMNS declares `content`, and every read path built on
 *         it (whole read, bounded plain-list, fused statement, the ad-hoc
 *         namespace view) projects it.
 *   AC2 - a record whose `content` differs from `embedding_text` returns its
 *         OWN content through each DuckDB-backed read path.
 *   AC3 - a legacy row written before the field existed still reads (row is
 *         returned, no NULL-shape crash) and its consumers' documented
 *         `content ?? embedding_text` fallback still yields embedding_text.
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { initDuckDB, closeDuckDB } from "./connection";
import {
  READ_JSON_COLUMNS,
  queryMemories,
  queryMemoriesWithTotal,
  queryMemoriesWithTotalFused,
  collectJsonlFiles,
} from "./queries";
import { runReadOnlyQuery } from "./query-surface";
import type { MemoryType } from "../schema/memory";
import path from "path";
import fs from "fs";
import os from "os";

/** A record whose content deliberately DIVERGES from embedding_text. */
const DIVERGENT_CONTENT =
  'client payload — byte-faithful, {not: "the embedding text"} 🎯\nsecond line';
const DIVERGENT_EMBEDDING_TEXT =
  "embedding source text for the divergent record (what got vectorized)";

/** The legacy row's only body: rows written before DB-HTTP-001 have no content. */
const LEGACY_EMBEDDING_TEXT = "legacy body written before content existed";

const DIVERGENT_ID = "00000000-0000-4000-8000-0000000c0e01";
const LEGACY_ID = "00000000-0000-4000-8000-0000000c0e02";
/** A current-shape row: the write path stamps content == embedding_text. */
const STAMPED_ID = "00000000-0000-4000-8000-0000000c0e03";
const STAMPED_TEXT = "current-shape row where content equals embedding_text";

/**
 * The documented consumer contract (src/http/routes/memories.ts
 * transformMemory, src/http/routes/activity.ts): prefer the persisted
 * payload, fall back to embedding_text for legacy rows.
 */
function servedContent(memory: Pick<MemoryType, "content" | "embedding_text">): string {
  return memory.content ?? memory.embedding_text;
}

function fixtureRow(overrides: Record<string, unknown>): string {
  return (
    JSON.stringify({
      domain: "raw_note",
      timestamp: "2026-11-30T12:00:00.000Z",
      author: "test@example.com",
      action: "add",
      attributes: {},
      ...overrides,
    }) + "\n"
  );
}

describe("DB-HTTP-002: DuckDB read projection carries content", () => {
  let db: any;
  const partition = fs.mkdtempSync(
    path.join(os.tmpdir(), "duckbrain-dbhttp002-"),
  );

  beforeAll(async () => {
    db = await initDuckDB(":memory:");
  });

  beforeEach(() => {
    // Fresh single chunk per test so seeded rows never accumulate.
    const f = path.join(partition, "current.jsonl");
    if (fs.existsSync(f)) fs.rmSync(f, { force: true });
  });

  afterAll(async () => {
    if (db) await closeDuckDB(db);
    fs.rmSync(partition, { recursive: true, force: true });
  });

  /** Seed the three-row corpus described in the file header. */
  function seedCorpus(): void {
    fs.appendFileSync(
      path.join(partition, "current.jsonl"),
      fixtureRow({
        id: DIVERGENT_ID,
        key: "/db-http-002/divergent",
        embedding_text: DIVERGENT_EMBEDDING_TEXT,
        content: DIVERGENT_CONTENT,
      }) +
        // Legacy shape: NO `content` key at all — exactly what a row written
        // before DB-HTTP-001 looks like on disk.
        fixtureRow({
          id: LEGACY_ID,
          key: "/db-http-002/legacy",
          embedding_text: LEGACY_EMBEDDING_TEXT,
          timestamp: "2026-11-29T12:00:00.000Z",
        }) +
        fixtureRow({
          id: STAMPED_ID,
          key: "/db-http-002/stamped",
          embedding_text: STAMPED_TEXT,
          content: STAMPED_TEXT,
          timestamp: "2026-11-28T12:00:00.000Z",
        }),
      "utf-8",
    );
  }

  function byId(memories: MemoryType[], id: string): MemoryType {
    const found = memories.find((m) => m.id === id);
    expect(found, `row ${id} must be returned`).toBeDefined();
    return found as MemoryType;
  }

  /** The whole-read projection (queryMemories) must carry the payload. */
  function assertProjectionCarriesContent(memories: MemoryType[]): void {
    const divergent = byId(memories, DIVERGENT_ID);
    // AC2: the divergent payload — not embedding_text — comes back verbatim.
    expect(divergent.content).toBe(DIVERGENT_CONTENT);
    expect(divergent.content).not.toBe(divergent.embedding_text);
    expect(servedContent(divergent)).toBe(DIVERGENT_CONTENT);

    const legacy = byId(memories, LEGACY_ID);
    // AC3: the legacy row still reads, and the fallback is embedding_text.
    expect(legacy.embedding_text).toBe(LEGACY_EMBEDDING_TEXT);
    expect(legacy.content).toBeUndefined();
    expect(servedContent(legacy)).toBe(LEGACY_EMBEDDING_TEXT);

    const stamped = byId(memories, STAMPED_ID);
    expect(stamped.content).toBe(STAMPED_TEXT);
  }

  it("AC1: READ_JSON_COLUMNS declares content as VARCHAR", () => {
    expect(READ_JSON_COLUMNS).toContain("content:'VARCHAR'");
    // The rest of the all-VARCHAR schema is untouched (duplicate-key
    // attributes rows must still never become MAP/STRUCT — DOGFOOD-010).
    expect(READ_JSON_COLUMNS).toContain("attributes:'VARCHAR'");
    expect(READ_JSON_COLUMNS).not.toContain("STRUCT");
    expect(READ_JSON_COLUMNS).not.toContain("MAP");
  });

  it("AC2/AC3: queryMemories serves divergent content and still reads legacy rows", async () => {
    seedCorpus();
    const memories = await queryMemories(db, [partition]);
    expect(memories).toHaveLength(3);
    assertProjectionCarriesContent(memories);
  });

  it("AC2/AC3: the bounded plain-list read (queryMemoriesWithTotal) serves content", async () => {
    seedCorpus();
    const bounded = await queryMemoriesWithTotal(db, [partition], { limit: 10 });
    expect(bounded.memories).toHaveLength(3);
    expect(bounded.total).toBe(3);
    assertProjectionCarriesContent(bounded.memories);

    // The bounded read and the fused statement must agree byte-for-byte on
    // the projected rows — including the new content field.
    const fused = await queryMemoriesWithTotalFused(
      db,
      collectJsonlFiles([partition]),
      { limit: 10 },
    );
    expect(JSON.stringify(bounded.memories)).toBe(JSON.stringify(fused.memories));
  });

  it("AC2/AC3: the fused filtered read serves content", async () => {
    seedCorpus();
    const fused = await queryMemoriesWithTotal(
      db,
      [partition],
      // An attribute filter forces the fused statement (never the bounded
      // plain-list path), so this is the second projection under test.
      { attr: { never: "present" }, limit: 10 },
    );
    expect(fused.memories).toHaveLength(0);

    const filtered = await queryMemoriesWithTotalFused(
      db,
      collectJsonlFiles([partition]),
      { domain: "raw_note", limit: 10 },
    );
    expect(filtered.memories).toHaveLength(3);
    assertProjectionCarriesContent(filtered.memories);
  });

  it("AC2/AC3: the namespace SQL view exposes content (SELECT content FROM memories)", async () => {
    seedCorpus();
    const result = await runReadOnlyQuery(
      partition,
      "SELECT id, content, embedding_text FROM memories ORDER BY id",
    );
    expect(result.count).toBe(3);
    const rows = result.rows as Array<Record<string, unknown>>;

    const divergent = rows.find((r) => r.id === DIVERGENT_ID);
    expect(divergent?.content).toBe(DIVERGENT_CONTENT);
    expect(divergent?.content).not.toBe(divergent?.embedding_text);

    // Legacy row: the column is NULL, so `content ?? embedding_text` — the
    // documented fallback — still answers with embedding_text.
    const legacy = rows.find((r) => r.id === LEGACY_ID);
    expect(legacy?.content ?? null).toBeNull();
    expect(legacy?.embedding_text).toBe(LEGACY_EMBEDDING_TEXT);
  });

  it("a content-only divergence survives the whole read even when embedding_text is absent from the payload shape", async () => {
    // A record whose embedding_text is short and whose content is long — the
    // pre-fix read would have served the short text for every field.
    fs.appendFileSync(
      path.join(partition, "current.jsonl"),
      fixtureRow({
        id: DIVERGENT_ID,
        key: "/db-http-002/long",
        embedding_text: "short",
        content: "x".repeat(4096),
      }),
      "utf-8",
    );
    const memories = await queryMemories(db, [partition]);
    const row = byId(memories, DIVERGENT_ID);
    expect(row.embedding_text).toBe("short");
    expect(row.content).toBe("x".repeat(4096));
    expect(row.content).toHaveLength(4096);
  });
});
