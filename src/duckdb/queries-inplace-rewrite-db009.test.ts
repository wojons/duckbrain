/**
 * DB-009 — a plain-list request must never serve a stale namespace total
 * after an in-place chunk rewrite that preserves BOTH size and mtimeMs.
 *
 * The failure this guards (verbatim row shape): a chunk is rewritten in place
 * with the same byte count and its mtime restored via `touch -r`/utimes. The
 * corruption scan cache AND the plain-list total cache were keyed on
 * (size, mtimeMs), so neither detector fired: the page came from a fresh
 * read_json while `cachedLiveTotal` kept returning the pre-rewrite count,
 * indefinitely, until some other chunk's stat happened to change.
 *
 * Both tests below perform the rewrite and assert the next plain-list call
 * reflects the new content. They differ in what changed:
 *   1. one record becomes unparseable — the total drops by one AND the
 *      serving audit reports the malformed line (the page is unchanged, so
 *      the total cache is the only thing that could have been wrong);
 *   2. every line stays valid — the records collapse to one id, so the total
 *      still drops by one while the corruption verdict stays clean. This
 *      proves the total guard fires on CONTENT freshness, not on corruption.
 *
 * The third test covers the PAGE-level hole a judge found on this row: a
 * same-size, same-mtime rewrite of an EXCLUDED chunk that moves one row's
 * timestamp to the top of the ordering. The total does not change, so the
 * total cache says nothing; the page is served from the hot segment, so the
 * only thing that could have noticed is the excluded-chunk freshness
 * decision. It is now CONTENT-derived (the newest row timestamp the scan
 * observed) instead of the mtime-only append-time assumption.
 *
 * Each test asserts its own premises (identical size, identical mtimeMs,
 * same inode) so a fixture that stops producing the shape fails loudly
 * instead of passing vacuously.
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { initDuckDB, closeDuckDB } from "./connection";
import {
  queryMemoriesWithTotal,
  queryMemoriesWithTotalFused,
  collectJsonlFiles,
  auditServingChunks,
  __jsonlListingCacheForTests,
  __totalCacheForTests,
} from "./queries";
import {
  resetCorruptionCache,
  __corruptionScanForTests,
} from "../storage/corruption";
import path from "path";
import fs from "fs";
import os from "os";

const DAY = 24 * 60 * 60 * 1000;
/** Whole-ms epoch for every frozen chunk mtime (deterministic restore). */
const FROZEN_MS = 1_600_000_000_000;
/** The stale, EXCLUDED segment every test rewrites in place. */
const TARGET_NAME = "0005.jsonl";

interface SeedRow {
  id: string;
  key: string;
  timestamp: string;
  action?: "add" | "tombstone";
}

function line(row: SeedRow): string {
  return (
    JSON.stringify({
      id: row.id,
      key: row.key,
      domain: "event",
      timestamp: row.timestamp,
      author: "test@example.com",
      action: row.action ?? "add",
      embedding_text: `record ${row.id}`,
      attributes: {},
    }) + "\n"
  );
}

/** 36-char ids so two ids' JSON lines are byte-length identical. */
function fixtureId(label: string): string {
  return `00000000-0000-4000-8000-${Buffer.from(label)
    .toString("hex")
    .padEnd(12, "0")
    .slice(0, 12)}`;
}

describe("DB-009: in-place chunk rewrite with unchanged size and mtimeMs", () => {
  let db: any;
  const partition = fs.mkdtempSync(
    path.join(os.tmpdir(), "duckbrain-db009-list-"),
  );

  /** 80 fresh rows in the 8 newest segments + 31 single-row stale segments
   *  + one two-row stale segment (the rewrite target) = 113 live ids. */
  const EXPECTED_TOTAL = 113;

  beforeAll(async () => {
    db = await initDuckDB(":memory:");
  });

  beforeEach(() => {
    fs.rmSync(partition, { recursive: true, force: true });
    fs.mkdirSync(partition, { recursive: true });
    __jsonlListingCacheForTests("reset");
    __totalCacheForTests("reset");
    resetCorruptionCache();
  });

  afterAll(async () => {
    if (db) await closeDuckDB(db);
    fs.rmSync(partition, { recursive: true, force: true });
  });

  function seedPartition(): void {
    const base = Date.now();
    // 0001..0039.jsonl + current.jsonl = 40 segments; the newest 8 are hot.
    const names: string[] = [];
    for (let i = 1; i < 40; i += 1) {
      names.push(`${String(i).padStart(4, "0")}.jsonl`);
    }
    names.push("current.jsonl");
    const hotStart = names.length - 8;

    names.forEach((name, idx) => {
      const full = path.join(partition, name);
      if (idx >= hotStart) {
        const rows: SeedRow[] = [];
        for (let i = 0; i < 10; i += 1) {
          rows.push({
            id: fixtureId(`f${idx}_${i}`),
            key: `/p/fresh/${idx}/${i}`,
            timestamp: new Date(base - (idx * 10 + i) * 1000).toISOString(),
          });
        }
        fs.writeFileSync(full, rows.map(line).join(""), "utf-8");
        return;
      }
      const rows: SeedRow[] = [
        {
          id: fixtureId(`s${idx}`),
          key: `/p/stale/${idx}`,
          timestamp: new Date(base - 30 * DAY).toISOString(),
        },
      ];
      if (name === TARGET_NAME) {
        // Second live id in the rewrite target so a rewrite can change the
        // deduped count while keeping the byte count identical. The key is
        // the SAME LENGTH as the first row's key ("other" vs "stale") so the
        // two JSON lines differ only in content, never in length.
        rows.push({
          id: fixtureId(`twin${idx}`),
          key: `/p/other/${idx}`,
          timestamp: new Date(base - 30 * DAY).toISOString(),
        });
      }
      fs.writeFileSync(full, rows.map(line).join(""), "utf-8");
      // Freeze excluded segments: append-time is the record-time ceiling the
      // slice proof relies on, so a frozen mtime keeps the slice provable and
      // routes the total through cachedLiveTotal (the cache under test).
      fs.utimesSync(full, FROZEN_MS / 1000, FROZEN_MS / 1000);
    });
  }

  /** Assert the rewrite preserved size, mtime and inode — the row's shape. */
  function expectIdenticalStat(file: string, before: fs.Stats): void {
    const after = fs.statSync(file);
    expect(after.size).toBe(before.size);
    expect(after.mtimeMs).toBe(before.mtimeMs);
    expect(after.ino).toBe(before.ino);
    expect(after.ctimeMs).not.toBe(before.ctimeMs);
  }

  it("serves the new total on the next plain-list call when a rewritten record becomes unparseable", async () => {
    seedPartition();
    const target = path.join(partition, TARGET_NAME);

    const before = await queryMemoriesWithTotal(db, [partition], { limit: 10 });
    expect(before.total).toBe(EXPECTED_TOTAL);
    const totalSeam0 = __totalCacheForTests("peek");
    expect(totalSeam0.misses).toBe(1); // first request paid the full count

    // Rewrite the SECOND line into junk of exactly the same byte length.
    const original = fs.readFileSync(target, "utf-8");
    const [firstLine, secondLine] = original.split("\n");
    expect(secondLine).toBeTruthy();
    const rewritten = `${firstLine}\n${"x".repeat(secondLine.length)}\n`;
    const pinned = fs.statSync(target);
    expect(Buffer.byteLength(rewritten, "utf-8")).toBe(pinned.size);

    fs.writeFileSync(target, rewritten, "utf-8");
    fs.utimesSync(target, FROZEN_MS / 1000, FROZEN_MS / 1000);
    expectIdenticalStat(target, pinned);

    const scan0 = __corruptionScanForTests("peek");
    const after = await queryMemoriesWithTotal(db, [partition], {
      limit: 10,
    });
    const scan1 = __corruptionScanForTests("peek");

    // The FAILIF: the old code served the pre-rewrite total here.
    expect(after.total).toBe(EXPECTED_TOTAL - 1);

    // The page was never affected (the target is an excluded segment) — so
    // the total cache is the ONLY thing that could have served a stale
    // number.
    expect(after.memories.map((m) => m.id)).toEqual(
      before.memories.map((m) => m.id),
    );

    // The total cache MISSED (its key changed) instead of serving.
    const totalSeam1 = __totalCacheForTests("peek");
    expect(totalSeam1.misses - totalSeam0.misses).toBe(1);

    // The corruption detector fired on the rewritten chunk.
    expect(scan1.identityChanges - scan0.identityChanges).toBe(1);
    expect(scan1.contentReads - scan0.contentReads).toBe(1);
    expect(scan1.sampleDigestChanges - scan0.sampleDigestChanges).toBe(1);

    // The serving audit reports the new bytes to the reader.
    const audit = auditServingChunks(collectJsonlFiles([partition]));
    expect(audit.skipped).toBe(1);
    expect(audit.files[0]?.path).toBe(target);

    // And the served total equals a fresh full-corpus count under the
    // untouched fused statement.
    const fused = await queryMemoriesWithTotalFused(
      db,
      collectJsonlFiles([partition]),
      { limit: 10 },
    );
    expect(after.total).toBe(fused.total);
    expect(JSON.stringify(after.memories)).toBe(JSON.stringify(fused.memories));
  });

  it("serves the new total when every rewritten line stays valid (content freshness, not corruption)", async () => {
    seedPartition();
    const target = path.join(partition, TARGET_NAME);

    const before = await queryMemoriesWithTotal(db, [partition], { limit: 10 });
    expect(before.total).toBe(EXPECTED_TOTAL);
    const totalSeam0 = __totalCacheForTests("peek");

    // Collapse the two live ids into one: the second line becomes a duplicate
    // of the first. Same byte count (both ids are 36 chars), same mtime.
    const original = fs.readFileSync(target, "utf-8");
    const [firstLine] = original.split("\n");
    const rewritten = `${firstLine}\n${firstLine}\n`;
    const pinned = fs.statSync(target);
    expect(Buffer.byteLength(rewritten, "utf-8")).toBe(pinned.size);

    fs.writeFileSync(target, rewritten, "utf-8");
    fs.utimesSync(target, FROZEN_MS / 1000, FROZEN_MS / 1000);
    expectIdenticalStat(target, pinned);

    const after = await queryMemoriesWithTotal(db, [partition], {
      limit: 10,
    });

    expect(after.total).toBe(EXPECTED_TOTAL - 1); // one id collapsed away
    expect(after.memories.map((m) => m.id)).toEqual(
      before.memories.map((m) => m.id),
    );

    const totalSeam1 = __totalCacheForTests("peek");
    expect(totalSeam1.misses - totalSeam0.misses).toBe(1);

    // Still perfectly parseable: the total guard did not need corruption to
    // notice the rewrite.
    const audit = auditServingChunks(collectJsonlFiles([partition]));
    expect(audit.skipped).toBe(0);

    const fused = await queryMemoriesWithTotalFused(
      db,
      collectJsonlFiles([partition]),
      { limit: 10 },
    );
    expect(after.total).toBe(fused.total);
  });

  it("serves a rewritten EXCLUDED chunk's row on the next plain-list PAGE when the rewrite lands at unchanged size and mtime", async () => {
    seedPartition();
    const target = path.join(partition, TARGET_NAME);
    // The excluded segment's first row: 30 days old, so it is nowhere near
    // the hot page before the rewrite.
    const promotedId = fixtureId("s4");
    const NEW_TS = "2099-01-01T00:00:00.000Z"; // same 24 chars as an ISO now() stamp

    const before = await queryMemoriesWithTotal(db, [partition], { limit: 10 });
    expect(before.memories).toHaveLength(10);
    expect(before.memories.some((m) => m.id === promotedId)).toBe(false);

    // Rewrite ONLY the excluded chunk's first row's timestamp, in place, at
    // the same byte count.
    const original = fs.readFileSync(target, "utf-8");
    const [firstLine, secondLine] = original.split("\n");
    expect(firstLine).toBeTruthy();
    expect(secondLine).toBeTruthy();
    const originalTs = JSON.parse(firstLine as string).timestamp as string;
    expect(originalTs).toHaveLength(NEW_TS.length);
    const rewritten = `${(firstLine as string).replace(
      originalTs,
      NEW_TS,
    )}\n${secondLine}\n`;
    const pinned = fs.statSync(target);
    expect(Buffer.byteLength(rewritten, "utf-8")).toBe(pinned.size);

    fs.writeFileSync(target, rewritten, "utf-8");
    fs.utimesSync(target, FROZEN_MS / 1000, FROZEN_MS / 1000);
    expectIdenticalStat(target, pinned);

    const scan0 = __corruptionScanForTests("peek");

    const after = await queryMemoriesWithTotal(db, [partition], {
      limit: 10,
    });

    const scan1 = __corruptionScanForTests("peek");
    // Freshness premise: the identity moved, so the scan re-read the bytes
    // and the sampled content differs — the content ceiling is a NEW value,
    // not the one the pre-rewrite read cached.
    expect(scan1.identityChanges - scan0.identityChanges).toBe(1);
    expect(scan1.contentReads - scan0.contentReads).toBe(1);
    expect(scan1.sampleDigestChanges - scan0.sampleDigestChanges).toBe(1);

    // The true full-corpus ordering DOES put the rewritten row first.
    const fused = await queryMemoriesWithTotalFused(
      db,
      collectJsonlFiles([partition]),
      { limit: 10 },
    );
    expect(fused.memories[0]?.id).toBe(promotedId);

    // The FAILIF: pre-fix the page came from the hot segment (mtime proof)
    // and this row was missing while the total was already correct.
    expect(after.memories[0]?.id).toBe(promotedId);
    expect(after.memories.map((m) => m.id)).toContain(promotedId);
    expect(after.memories).toHaveLength(10);

    // Page-level, not total-level: the id set did not change, so a correct
    // total could mask the stale page — assert both, and assert the page
    // equals the fused page byte-for-byte.
    expect(after.total).toBe(before.total);
    expect(JSON.stringify(after.memories)).toBe(
      JSON.stringify(fused.memories),
    );
  });
});
