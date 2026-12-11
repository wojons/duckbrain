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
 *
 * DB-009-R2: the ctime tripwire is inert on filesystems that never advance
 * ctime at all — chmod and same-size in-place rewrites included — where the
 * whole stat identity (size, mtimeMs, ctimeMs, ino) stays byte-identical
 * across a rewrite and the detector never fires. The identity signal is now
 * content-derived: a stat-identical cache hit is verified against a bounded
 * byte sample before its cached verdict is served. Set
 * DB009_SIMULATE_INERT_CTIME=1 to run this whole file against a simulated
 * ctime-inert filesystem (every path's ctime freezes at its first observed
 * value); both runs — real and simulated — must be green (AC b).
 */

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import fs from "fs";
import os from "os";
import path from "path";

import {
  resetCorruptionCache,
  scanMalformedLines,
  scanMalformedLinesDetailed,
  __corruptionScanForTests,
} from "./corruption";

/**
 * DB-009-R2 dual-filesystem harness. Freezes each path's ctimeMs at its
 * FIRST observed value, so the suite behaves as if the underlying filesystem
 * never advances ctime — the clean JIT-agent class where the original
 * detector was inert. Unset (default), nothing is patched and the tests run
 * against the real, ctime-advancing filesystem.
 */
if (process.env.DB009_SIMULATE_INERT_CTIME === "1") {
  const realStatSync = fs.statSync.bind(fs);
  const frozenCtimes = new Map<string, number>();
  const patched = ((p: fs.PathLike, options?: unknown) => {
    const s = realStatSync(p, options as never);
    if (typeof s !== "object" || s === null || !("ctimeMs" in s)) return s;
    const key = String(p);
    let frozen = frozenCtimes.get(key);
    if (frozen === undefined) {
      frozen = (s as fs.Stats).ctimeMs;
      frozenCtimes.set(key, frozen);
    }
    return Object.assign(
      Object.create(Object.getPrototypeOf(s)) as fs.Stats,
      s,
      { ctimeMs: frozen },
    );
  }) as unknown as typeof fs.statSync;
  fs.statSync = patched;
}

/** Whole-millisecond epoch used for every pinned mtime (deterministic). */
const PINNED_MS = 1_600_000_000_000;
const LARGE_CHUNK_BYTES = 34_960;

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

/** One valid JSONL record padded to the large-chunk regression size. */
function largeChunk(): string {
  const empty = '{"payload":""}\n';
  const body = `{"payload":"${"a".repeat(LARGE_CHUNK_BYTES - Buffer.byteLength(empty, "utf-8"))}"}\n`;
  expect(Buffer.byteLength(body, "utf-8")).toBe(LARGE_CHUNK_BYTES);
  return body;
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
    // DB-009-R2: the identity MUST move on a rewrite even when the
    // filesystem never advances ctime. On a healthy filesystem ctime is the
    // anchor that moved; on a ctime-inert one the content-derived sample
    // digest is. (size/mtime/ino above are asserted unchanged either way.)
    const ctimeMoved = stat !== undefined && stat.ctimeMs !== before.ctimeMs;
    const digestMoved =
      stat?.sampleDigest !== undefined &&
      stat.sampleDigest !== clean.fileStats[0]?.sampleDigest;
    expect(ctimeMoved || digestMoved).toBe(true);
    expect(typeof stat?.sampleDigest).toBe("string");
    expect(stat?.sampleDigest).toHaveLength(16);
    // The fingerprint is content-derived: different bytes → different digest.
    expect(stat?.sampleDigest).not.toBe(clean.fileStats[0]?.sampleDigest);
  });

  it("does not report a CONTENT change when only metadata moved (chmod)", () => {
    const file = writeChunk("0003.jsonl", row("dddd"));
    expect(scanMalformedLines([file]).skipped).toBe(0);

    const before = fs.statSync(file);
    fs.chmodSync(file, 0o600); // ctime moves on a healthy FS; size, mtime and bytes do not
    const after = fs.statSync(file);
    expect(after.size).toBe(before.size);
    expect(after.mtimeMs).toBe(before.mtimeMs);
    // DB-009-R2: whether ctime moved is itself filesystem-dependent — a
    // ctime-inert filesystem leaves ALL stat fields untouched here. Branch
    // on the observed behaviour instead of assuming it.
    const ctimeAdvanced = after.ctimeMs !== before.ctimeMs;

    const m0 = __corruptionScanForTests("peek");
    const report = scanMalformedLines([file]);
    const m1 = __corruptionScanForTests("peek");

    expect(report.skipped).toBe(0);
    // Re-invalidated (safe) but NOT a content change — the fingerprint agrees.
    expect(m1.sampleDigestChanges - m0.sampleDigestChanges).toBe(0);
    if (ctimeAdvanced) {
      // Healthy filesystem: the metadata touch itself moves the stat
      // identity and forces a full re-read.
      expect(m1.identityChanges - m0.identityChanges).toBe(1);
      expect(m1.contentReads - m0.contentReads).toBe(1);
    } else {
      // Ctime-inert filesystem: chmod is invisible to the stat identity AND
      // the bounded content verify proves the bytes did not move, so the
      // cached verdict stays served — still correct, because the content
      // genuinely did not change. The verify itself is observable.
      expect(m1.identityChanges - m0.identityChanges).toBe(0);
      expect(m1.hitVerifies - m0.hitVerifies).toBe(1);
    }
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

  it("DB-009-R2: serves an unchanged 34960-byte chunk from the verify-digest cache", () => {
    for (const size of [0, 4096, 4097, 8192, 8193, LARGE_CHUNK_BYTES]) {
      const body = size === LARGE_CHUNK_BYTES ? largeChunk() : " ".repeat(size);
      const file = writeChunk(`unchanged-${size}.jsonl`, body);
      expect(fs.statSync(file).size).toBe(size);
      expect(scanMalformedLines([file]).skipped).toBe(0);

      const m0 = __corruptionScanForTests("peek");
      const report = scanMalformedLines([file]);
      const m1 = __corruptionScanForTests("peek");

      expect(report.skipped).toBe(0);
      expect(m1.cacheHits - m0.cacheHits).toBe(1);
      expect(m1.contentReads - m0.contentReads).toBe(0);
      expect(m1.hitVerifyContentChanges - m0.hitVerifyContentChanges).toBe(0);
    }
  });

  it("DB-009-R2: detects a head-window rewrite in a 34960-byte chunk when ctime never advances", () => {
    const file = writeChunk("0008.jsonl", largeChunk());
    expect(scanMalformedLines([file]).skipped).toBe(0);

    const before = fs.statSync(file);
    const frozenCtimeMs = before.ctimeMs;
    const realStatSync = fs.statSync.bind(fs);
    const stub = vi
      .spyOn(fs, "statSync")
      .mockImplementation(((p: fs.PathLike, options?: unknown) => {
        const s = realStatSync(p, options as never);
        if (typeof s !== "object" || s === null || !("ctimeMs" in s)) return s;
        return Object.assign(
          Object.create(Object.getPrototypeOf(s)) as fs.Stats,
          s,
          { ctimeMs: frozenCtimeMs },
        );
      }) as unknown as typeof fs.statSync);

    try {
      // Rewrite the first byte inside the head sample without changing size,
      // mtime, inode, or the stubbed ctime. The valid JSONL row becomes junk.
      const rewritten = fs.readFileSync(file);
      expect(rewritten).toHaveLength(LARGE_CHUNK_BYTES);
      rewritten[0] = "x".charCodeAt(0);
      fs.writeFileSync(file, rewritten);
      restoreMtime(file);

      const after = fs.statSync(file);
      expect(after.size).toBe(before.size);
      expect(after.mtimeMs).toBe(before.mtimeMs);
      expect(after.ino).toBe(before.ino);
      expect(after.ctimeMs).toBe(frozenCtimeMs);

      const m0 = __corruptionScanForTests("peek");
      const report = scanMalformedLines([file]);
      const m1 = __corruptionScanForTests("peek");

      expect(report.skipped).toBe(1);
      expect(m1.cacheHits - m0.cacheHits).toBe(0);
      expect(m1.contentReads - m0.contentReads).toBe(1);
      expect(m1.hitVerifyContentChanges - m0.hitVerifyContentChanges).toBe(1);
    } finally {
      stub.mockRestore();
    }
  });

  it("DB-009-R2: detects a same-identity rewrite when ctime never advances (stubbed)", () => {
    const file = writeChunk("0006.jsonl", row("hhhh") + row("iiii"));
    expect(scanMalformedLines([file]).skipped).toBe(0);

    const before = fs.statSync(file);
    const frozenCtimeMs = before.ctimeMs;

    // Stub a filesystem that NEVER advances ctime: every statSync reports
    // this path's ctime pinned at its current value, no matter what writes
    // happen. On the real JIT-agent class of filesystems this is not a
    // simulation — it is what the kernel actually returns.
    const realStatSync = fs.statSync.bind(fs);
    const stub = vi
      .spyOn(fs, "statSync")
      .mockImplementation(((p: fs.PathLike, options?: unknown) => {
        const s = realStatSync(p, options as never);
        if (typeof s !== "object" || s === null || !("ctimeMs" in s)) return s;
        return Object.assign(
          Object.create(Object.getPrototypeOf(s)) as fs.Stats,
          s,
          { ctimeMs: frozenCtimeMs },
        );
      }) as unknown as typeof fs.statSync);

    try {
      // Same byte count, different bytes: the second record becomes junk.
      const garbage = "x".repeat(before.size - 1) + "\n";
      expect(Buffer.byteLength(garbage, "utf-8")).toBe(before.size);
      fs.writeFileSync(file, garbage, "utf-8");
      restoreMtime(file);

      const after = fs.statSync(file);
      // PREMISES — every stat field the old detector keyed on is unchanged
      // end to end: size, mtime, ino AND the stubbed ctime.
      expect(after.size).toBe(before.size);
      expect(after.mtimeMs).toBe(before.mtimeMs);
      expect(after.ino).toBe(before.ino);
      expect(after.ctimeMs).toBe(frozenCtimeMs);

      const m0 = __corruptionScanForTests("peek");
      const report = scanMalformedLines([file]);
      const m1 = __corruptionScanForTests("peek");

      // The content-derived verify fired: the stale verdict is NOT served.
      expect(report.skipped).toBe(1);
      expect(m1.contentReads - m0.contentReads).toBe(1);
      expect(m1.identityChanges - m0.identityChanges).toBe(1);
      expect(m1.sampleDigestChanges - m0.sampleDigestChanges).toBe(1);
    } finally {
      stub.mockRestore();
    }
  });
});
