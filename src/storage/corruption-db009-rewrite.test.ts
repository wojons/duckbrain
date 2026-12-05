/**
 * DB-009 — an in-place chunk rewrite that preserves BOTH size and mtimeMs
 * must not be served from a stale corruption-scan verdict.
 *
 * The failure this guards: a writer rewrites a chunk in place with a
 * byte-count-identical body and restores the mtime (`touch -r` / utimes).
 * The old cache identity was (size, mtimeMs), so the scan returned the old
 * verdict forever — a chunk that had just become corrupt still reported
 * clean, and (through the same identity) the serving path kept serving the
 * old namespace total.
 *
 * The fix: the identity is the full stat identity (size, mtimeMs, ctimeMs,
 * ino). `touch -r` restores mtime but never ctime — the utimes call is itself
 * a metadata write, so the kernel stamps a fresh ctime, and no userspace API
 * can set it back. An atomic replace (rename) moves the inode instead. The
 * scan also keeps a bounded content fingerprint, which is what the detector
 * counter reports as a CONTENT change (as opposed to a metadata touch).
 *
 * Every test asserts its own premises (identical size, identical mtimeMs)
 * so a fixture that stops producing the shape fails loudly instead of
 * passing vacuously.
 */

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "fs";
import os from "os";
import path from "path";

import {
  resetCorruptionCache,
  scanMalformedLines,
  scanMalformedLinesDetailed,
  __corruptionScanForTests,
} from "./corruption";

/** Whole-millisecond epoch used for every pinned mtime (deterministic). */
const PINNED_MS = 1_600_000_000_000;

let dir: string;

beforeEach(() => {
  resetCorruptionCache();
  __corruptionScanForTests("reset");
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "duckbrain-db009-unit-"));
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

function row(id: string): string {
  return (
    JSON.stringify({
      id,
      key: `/p/${id}`,
      domain: "event",
      timestamp: "2026-01-01T00:00:00.000Z",
      author: "test@example.com",
      action: "add",
      embedding_text: `record ${id}`,
      attributes: {},
    }) + "\n"
  );
}

/** Write a chunk and pin its mtime to a whole-ms value. */
function writeChunk(name: string, body: string): string {
  const file = path.join(dir, name);
  fs.writeFileSync(file, body, "utf-8");
  fs.utimesSync(file, PINNED_MS / 1000, PINNED_MS / 1000);
  return file;
}

/** Re-pin the mtime after an in-place write (`touch -r` equivalent). */
function restoreMtime(file: string): void {
  fs.utimesSync(file, PINNED_MS / 1000, PINNED_MS / 1000);
}

describe("DB-009: in-place rewrite with preserved size AND mtimeMs", () => {
  it("re-reads the chunk and reports the new malformed line", () => {
    const file = writeChunk("0001.jsonl", row("aaaa") + row("bbbb"));
    expect(scanMalformedLines([file]).skipped).toBe(0);

    const before = fs.statSync(file);
    // Same byte count, different bytes: the second record becomes junk.
    const garbage = "x".repeat(before.size - 1) + "\n";
    expect(Buffer.byteLength(garbage, "utf-8")).toBe(before.size);
    fs.writeFileSync(file, garbage, "utf-8");
    restoreMtime(file);

    const after = fs.statSync(file);
    // PREMISES — exactly the shape the row is about.
    expect(after.size).toBe(before.size);
    expect(after.mtimeMs).toBe(before.mtimeMs);
    expect(after.ino).toBe(before.ino);

    const m0 = __corruptionScanForTests("peek");
    const report = scanMalformedLines([file]);
    const m1 = __corruptionScanForTests("peek");

    expect(report.skipped).toBe(1);
    expect(report.files).toHaveLength(1);
    expect(report.files[0]?.path).toBe(path.resolve(file));
    expect(report.files[0]?.line).toBe(1);

    // The detector fired: identity moved, bytes were re-read, content differs.
    expect(m1.identityChanges - m0.identityChanges).toBe(1);
    expect(m1.contentReads - m0.contentReads).toBe(1);
    expect(m1.sampleDigestChanges - m0.sampleDigestChanges).toBe(1);
  });

  it("describes the per-file identity it observed for the rewritten chunk", () => {
    const file = writeChunk("0002.jsonl", row("cccc"));
    const clean = scanMalformedLinesDetailed([file]);
    expect(clean.report.skipped).toBe(0);
    expect(clean.fileStats[0]?.sampleDigest).toHaveLength(16);

    const before = fs.statSync(file);
    fs.writeFileSync(file, "x".repeat(before.size - 1) + "\n", "utf-8");
    restoreMtime(file);

    const detailed = scanMalformedLinesDetailed([file]);
    const stat = detailed.fileStats[0];
    expect(detailed.report.skipped).toBe(1);
    expect(stat?.size).toBe(before.size);
    expect(stat?.mtimeMs).toBe(before.mtimeMs);
    expect(stat?.ino).toBe(before.ino);
    expect(stat?.ctimeMs).not.toBe(before.ctimeMs);
    expect(typeof stat?.sampleDigest).toBe("string");
    expect(stat?.sampleDigest).toHaveLength(16);
    // The fingerprint is content-derived: different bytes → different digest.
    expect(stat?.sampleDigest).not.toBe(clean.fileStats[0]?.sampleDigest);
  });

  it("does not report a CONTENT change when only metadata moved (chmod)", () => {
    const file = writeChunk("0003.jsonl", row("dddd"));
    expect(scanMalformedLines([file]).skipped).toBe(0);

    const before = fs.statSync(file);
    fs.chmodSync(file, 0o600); // ctime moves; size, mtime and bytes do not
    const after = fs.statSync(file);
    expect(after.size).toBe(before.size);
    expect(after.mtimeMs).toBe(before.mtimeMs);
    expect(after.ctimeMs).not.toBe(before.ctimeMs);

    const m0 = __corruptionScanForTests("peek");
    const report = scanMalformedLines([file]);
    const m1 = __corruptionScanForTests("peek");

    expect(report.skipped).toBe(0);
    expect(m1.identityChanges - m0.identityChanges).toBe(1);
    expect(m1.contentReads - m0.contentReads).toBe(1);
    // Re-invalidated (safe) but NOT a content change — the fingerprint agrees.
    expect(m1.sampleDigestChanges - m0.sampleDigestChanges).toBe(0);
  });

  it("detects an atomic replace that keeps size and mtimeMs via the inode change", () => {
    const file = writeChunk("0004.jsonl", row("eeee") + row("ffff"));
    expect(scanMalformedLines([file]).skipped).toBe(0);

    const before = fs.statSync(file);
    const staging = path.join(dir, "0004.staging");
    fs.writeFileSync(staging, "x".repeat(before.size - 1) + "\n", "utf-8");
    fs.utimesSync(staging, PINNED_MS / 1000, PINNED_MS / 1000);
    fs.renameSync(staging, file); // atomic replace: new inode, same path

    const after = fs.statSync(file);
    expect(after.size).toBe(before.size);
    expect(after.mtimeMs).toBe(before.mtimeMs);
    expect(after.ino).not.toBe(before.ino);

    expect(scanMalformedLines([file]).skipped).toBe(1);
  });

  it("still serves an unchanged chunk from the cache without a re-read", () => {
    const file = writeChunk("0005.jsonl", row("gggg"));
    expect(scanMalformedLines([file]).skipped).toBe(0);

    const m0 = __corruptionScanForTests("peek");
    const report = scanMalformedLines([file]);
    const m1 = __corruptionScanForTests("peek");

    expect(report.skipped).toBe(0);
    expect(m1.cacheHits - m0.cacheHits).toBe(1);
    expect(m1.contentReads - m0.contentReads).toBe(0);
    expect(m1.identityChanges - m0.identityChanges).toBe(0);
  });
});
