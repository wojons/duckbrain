/**
 * S3-PULL-MANIFEST-GUARD-001 — the pull staleness gates are gated on a
 * readable local sync record. loadManifest collapses "no manifest file" and
 * "torn/corrupt manifest file" into the same `null`, and a null manifest
 * silently disarms BOTH gates, handing the pull decision to the ETag tier:
 * a locally appended, newer JSONL has a different md5 than the older remote
 * object, classifies as "transfer", and is OVERWRITTEN — silent data loss
 * with exit 0. The manifest itself was written by a bare writeFileSync, so
 * a crash mid-write produced exactly the state that disables the guard.
 *
 * Fix under test: saveManifest writes tmp+fsync+rename (crash-atomic), and
 * pullNamespace refuses up front when the manifest is corrupt (file exists,
 * unusable) or missing while the local tree holds syncable data — while a
 * genuinely empty tree still restores (first pull must keep working).
 *
 * Isolation: ./client is mocked with an in-memory object store whose ETags
 * are derived from the bytes actually stored (same harness as
 * S3-PULL-INTEGRITY-001 / S3-PULL-COMPLETENESS-001).
 */

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { createHash } from "node:crypto";
import fs from "fs";
import os from "os";
import path from "path";
import type { S3Client } from "@aws-sdk/client-s3";
import type { RemoteObject } from "./client";
import { pushNamespace, pullNamespace } from "./sync";
import { DEFAULT_S3_CONFIG, type S3Config } from "./config";
import {
  loadManifest,
  makeManifest,
  manifestFilePath,
  saveManifest,
} from "./manifest";

const md5 = (b: Buffer | string): string =>
  createHash("md5").update(b).digest("hex");

/** In-memory S3: ETags are derived from the stored bytes, like a real bucket. */
const fake = vi.hoisted(() => {
  const FAKE_CLIENT = { __fakeS3Client: true } as unknown;
  const objects = new Map<string, { body: Buffer; etag?: string }>();
  const failGetKeys = new Set<string>();
  const failPutKeys = new Set<string>();
  return { FAKE_CLIENT, objects, failGetKeys, failPutKeys };
});

vi.mock("./client", () => ({
  buildClient: (): S3Client => fake.FAKE_CLIENT as S3Client,
  listRemoteObjects: async (
    _c: S3Client,
    _b: string,
    prefix: string,
  ): Promise<Map<string, RemoteObject>> => {
    const out = new Map<string, RemoteObject>();
    for (const [key, o] of fake.objects) {
      if (key.startsWith(prefix))
        out.set(key, { key, size: o.body.length, etag: o.etag });
    }
    return out;
  },
  getObject: async (_c: S3Client, _b: string, key: string): Promise<Buffer> => {
    if (fake.failGetKeys.has(key)) {
      fake.failGetKeys.delete(key);
      throw new Error(`stubbed GET failure: ${key}`);
    }
    const obj = fake.objects.get(key);
    if (!obj) throw new Error(`NoSuchKey: ${key}`);
    return Buffer.from(obj.body);
  },
  putObject: async (
    _c: S3Client,
    _bucket: string,
    key: string,
    body: Buffer,
  ): Promise<string> => {
    if (fake.failPutKeys.has(key))
      throw new Error(`stubbed PUT failure: ${key}`);
    const etag = `"${md5(body)}"`;
    fake.objects.set(key, { body: Buffer.from(body), etag });
    return etag;
  },
  deleteObject: async (): Promise<void> => undefined,
}));

const CFG: S3Config = {
  ...DEFAULT_S3_CONFIG,
  enabled: true,
  bucket: "duckbrain",
  prefix: "duckbrain",
};

const NS = "hermes";
const DATA_REL = "event/2026-11/current.jsonl";
const ORIGINAL = '{"k":"a","v":1}\n{"k":"b","v":2}\n';
const APPENDED = '{"k":"c","v":3}\n'; // locally newer, different md5 than remote
const TORN_MANIFEST = '{"ns":"hermes","ver'; // a write that never finished

let root: string;

function seedNamespace(dir: string): void {
  fs.mkdirSync(path.join(dir, "event", "2026-11"), { recursive: true });
  fs.writeFileSync(path.join(dir, DATA_REL), ORIGINAL);
  fs.writeFileSync(path.join(dir, "notes.md"), "# hermes\n");
}

/**
 * Push the seeded namespace, restore it into a fresh dstRoot, then append to
 * the restored data file — the local copy is now NEWER than the mirror with
 * bytes the mirror cannot contain (the exact pre-condition of the hole).
 */
async function pushRestoreAndAppend(): Promise<string> {
  const srcRoot = path.join(root, "src");
  seedNamespace(path.join(srcRoot, NS));
  await pushNamespace(CFG, NS, srcRoot);
  fs.rmSync(srcRoot, { recursive: true, force: true });
  const dstRoot = path.join(root, "dst");
  const first = await pullNamespace(CFG, NS, dstRoot);
  expect(first.failed).toBe(0);
  fs.appendFileSync(path.join(dstRoot, NS, DATA_REL), APPENDED);
  return dstRoot;
}

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "s3pullmanifest001-"));
  fake.objects.clear();
  fake.failGetKeys.clear();
  fake.failPutKeys.clear();
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
  vi.restoreAllMocks();
});

describe("s3 pull manifest guard (S3-PULL-MANIFEST-GUARD-001)", () => {
  it("refuses and preserves a locally newer file when the manifest is MISSING", async () => {
    const dstRoot = await pushRestoreAndAppend();
    const manifestFile = manifestFilePath(dstRoot, NS);
    expect(fs.existsSync(manifestFile)).toBe(true);
    // Disk-delete / `s3 ghosts --sweep` class: the guard file is simply gone.
    fs.rmSync(manifestFile);
    const errors: string[] = [];
    vi.spyOn(console, "error").mockImplementation((...a: unknown[]) => {
      errors.push(a.map(String).join(" "));
    });
    vi.spyOn(console, "warn").mockImplementation(() => undefined);

    const stats = await pullNamespace(CFG, NS, dstRoot);

    // FALSIFIER: pre-fix code disarmed both staleness gates on a null
    // manifest, classified the appended file "transfer" by ETag, overwrote
    // it with the older remote object, and exited 0.
    expect(stats.failed).toBe(1);
    expect(stats.downloaded).toBe(0);
    expect(stats.failures[0]).toMatchObject({ ns: NS, kind: "stale" });
    expect(stats.failures[0].detail).toContain(manifestFile);
    expect(stats.failures[0].detail).toContain("MISSING");
    expect(errors.join("\n")).toContain("REFUSED");
    expect(errors.join("\n")).toContain(manifestFile);
    // The locally newer bytes survived, byte for byte.
    expect(fs.readFileSync(path.join(dstRoot, NS, DATA_REL), "utf-8")).toBe(
      ORIGINAL + APPENDED,
    );
    // A refused pull must not re-bless the tree: still no manifest.
    expect(fs.existsSync(manifestFile)).toBe(false);
  });

  it("refuses with the corruption named when the manifest is torn garbage", async () => {
    const dstRoot = await pushRestoreAndAppend();
    const manifestFile = manifestFilePath(dstRoot, NS);
    fs.writeFileSync(manifestFile, TORN_MANIFEST);
    const errors: string[] = [];
    vi.spyOn(console, "error").mockImplementation((...a: unknown[]) => {
      errors.push(a.map(String).join(" "));
    });
    vi.spyOn(console, "warn").mockImplementation(() => undefined);

    const stats = await pullNamespace(CFG, NS, dstRoot);

    // FALSIFIER: pre-fix code treated the torn file as "no manifest" and took
    // the same silent-overwrite path as the missing case.
    expect(stats.failed).toBe(1);
    expect(stats.downloaded).toBe(0);
    expect(stats.failures[0]).toMatchObject({ ns: NS, kind: "stale" });
    expect(stats.failures[0].detail).toContain("corrupt");
    expect(stats.failures[0].detail).toContain(manifestFile);
    expect(errors.join("\n")).toContain("REFUSED");
    expect(errors.join("\n")).toContain(manifestFile);
    // The locally newer bytes survived, byte for byte.
    expect(fs.readFileSync(path.join(dstRoot, NS, DATA_REL), "utf-8")).toBe(
      ORIGINAL + APPENDED,
    );
    // The corrupt file itself was not rewritten by the refused pull.
    expect(fs.readFileSync(manifestFile, "utf-8")).toBe(TORN_MANIFEST);
  });

  it("still restores into a fresh empty tree with no manifest (first pull)", async () => {
    const srcRoot = path.join(root, "src");
    seedNamespace(path.join(srcRoot, NS));
    await pushNamespace(CFG, NS, srcRoot);
    fs.rmSync(srcRoot, { recursive: true, force: true });
    const dstRoot = path.join(root, "dst"); // never populated, no .s3state
    vi.spyOn(console, "warn").mockImplementation(() => undefined);

    const stats = await pullNamespace(CFG, NS, dstRoot);

    // First pull must keep working: an empty tree is the legitimate fresh
    // state the guard must never block.
    expect(stats.failed).toBe(0);
    expect(stats.downloaded).toBe(2);
    expect(stats.verified).toBe(2);
    expect(fs.readFileSync(path.join(dstRoot, NS, DATA_REL), "utf-8")).toBe(
      ORIGINAL,
    );
    // The pull records the manifest that guards the NEXT pull.
    expect(loadManifest(dstRoot, NS)).not.toBeNull();
    expect(loadManifest(dstRoot, NS)?.ns).toBe(NS);
  });

  it("saveManifest writes atomically: parses, no *.tmp residue, pre-existing tmp overwritten", () => {
    const stateRoot = path.join(root, "state");
    const stateDir = path.join(stateRoot, ".s3state");

    saveManifest(
      makeManifest(NS, {
        "event/2026-11/current.jsonl": { size: 28, mtimeMs: 1 },
      }),
      stateRoot,
    );
    const file = manifestFilePath(stateRoot, NS);
    const loaded = loadManifest(stateRoot, NS);
    expect(loaded).not.toBeNull();
    expect(loaded?.ns).toBe(NS);
    expect(loaded?.files["event/2026-11/current.jsonl"]?.size).toBe(28);
    // Atomic write: the tmp file was renamed away, nothing left behind.
    expect(fs.readdirSync(stateDir).filter((f) => f.endsWith(".tmp"))).toEqual(
      [],
    );

    // A residue tmp from an earlier crash is overwritten (truncated), not
    // accumulated or merged into the result.
    fs.writeFileSync(`${file}.tmp`, "GARBAGE — not JSON");
    saveManifest(
      makeManifest(NS, { "notes.md": { size: 9, mtimeMs: 2 } }),
      stateRoot,
    );
    const again = loadManifest(stateRoot, NS);
    expect(again?.files["notes.md"]?.size).toBe(9);
    expect(again?.files["event/2026-11/current.jsonl"]).toBeUndefined();
    expect(fs.readdirSync(stateDir).filter((f) => f.endsWith(".tmp"))).toEqual(
      [],
    );
  });
});
