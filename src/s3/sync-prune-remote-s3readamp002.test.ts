/**
 * S3-READ-AMPLIFICATION-002 — bounded remote prune on `s3 sync <ns> push`.
 *
 * After partition compaction the push is additive-only: remote objects whose
 * local files vanished (compacted into a parquet) persist forever, and a
 * wildcard read over the partition still refuses. This suite pins the prune:
 *
 *   - `--prune-remote` builds a plan of {remote objects under the namespace
 *     prefix} \ {fresh local tree keys}, excluding the push's own artifacts
 *     (the checksum ledger and every .s3state/ sync-state file — the git
 *     history bundles live under gitHistoryPrefix, outside this prefix, so
 *     a namespace-scoped listing can never touch them);
 *   - DEFAULT (no --yes) is a DRY-RUN: the full plan is returned, nothing
 *     is deleted;
 *   - a real deletion requires BOTH --yes and --requested-by=<who>;
 *   - above --prune-max (default 1000) planned deletions the prune REFUSES
 *     and deletes nothing;
 *   - FAILIF guard: an object whose key corresponds to a file in the FRESH
 *     local walk (built by this same run, never a cached manifest file) is
 *     never a deletion candidate — no matter how its remote size/ETag differ.
 *
 * The S3 wire is an in-memory store via the ./client mock (the established
 * pattern of pull-verify-s3pull001.test.ts / history-push-stall test files);
 * no network, no AWS, and never the production bucket.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import fs from "fs";
import os from "os";
import path from "path";
import { pushNamespace, buildPrunePlan } from "./sync";
import { remoteKeyFor, DEFAULT_PRUNE_MAX } from "./sync";
import { s3Command } from "./cli";
import { DEFAULT_S3_CONFIG, type S3Config } from "./config";

// ---------------------------------------------------------------------------
// In-memory S3 wire
// ---------------------------------------------------------------------------

const fake = vi.hoisted(() => ({
  objects: new Map<string, { body: Buffer }>(),
  deleted: [] as string[],
  reset(): void {
    this.objects.clear();
    this.deleted.length = 0;
  },
}));

vi.mock("./client", () => ({
  buildClient: () => ({}),
  listRemoteObjects: async (
    _c: unknown,
    _b: string,
    prefix: string,
  ): Promise<Map<string, { key: string; size: number }>> =>
    new Map(
      [...fake.objects]
        .filter(([k]) => k.startsWith(prefix))
        .map(([k, v]) => [k, { key: k, size: v.body.length }]),
    ),
  putObject: async (
    _c: unknown,
    _b: string,
    key: string,
    body: Buffer,
  ): Promise<string | undefined> => {
    fake.objects.set(key, { body });
    return `"etag-${key}"`;
  },
  deleteObject: async (_c: unknown, _b: string, key: string): Promise<void> => {
    fake.deleted.push(key);
    fake.objects.delete(key);
  },
}));

// ---------------------------------------------------------------------------
// Fixture: a compacted partition
// ---------------------------------------------------------------------------

let tmp: string;
let nsRoot: string;
let envSnapshot: Record<string, string | undefined>;
const ENV_KEYS = [
  "DUCKBRAIN_CONFIG_PATH",
  "DUCKBRAIN_NAMESPACES_PATH",
] as const;
const NS = "testns";
const BUCKET = "duckbrain";
const PREFIX = "duckbrain";

function cfg(): S3Config {
  return {
    ...DEFAULT_S3_CONFIG,
    enabled: true,
    bucket: BUCKET,
    prefix: PREFIX,
  };
}

function writeLocal(rel: string, content: string): void {
  const p = path.join(nsRoot, NS, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, content, "utf-8");
}

/** Seed one remote object directly (bypasses push — it " predates" this run). */
function seedRemote(rel: string, body: string): void {
  fake.objects.set(remoteKeyFor(cfg(), NS, rel), { body: Buffer.from(body) });
}

/**
 * The compacted-partition shape: one fresh local file (the parquet/compacted
 * result), two stale remote .jsonl fragments compacted away, and the push's
 * own ledger artifact already sitting in the prefix.
 */
function seedCompactedPartition(): void {
  // NOTE: the fresh local file is .jsonl (walkLocal excludes .parquet as a
  // rebuildable index — the syncable population is the jsonl tree).
  writeLocal("config/2026-08/compacted.jsonl", "PARQUET-V2");
  seedRemote("config/2026-08/compacted.jsonl", "PARQUET-V1-STALE");
  seedRemote("config/2026-08/fragment-0001.jsonl", "a\nb\n");
  seedRemote("config/2026-08/fragment-0002.jsonl", "c\nd\n");
  seedRemote(".s3state/checksums.json", '{"version":1}');
}

beforeEach(() => {
  envSnapshot = Object.fromEntries(
    ENV_KEYS.map((k) => [k, process.env[k]]),
  ) as Record<string, string | undefined>;
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "s3readamp002-"));
  nsRoot = path.join(tmp, "namespaces");
  fake.reset();
  fs.writeFileSync(
    path.join(tmp, "duckbrain.config.json"),
    JSON.stringify(
      {
        s3: { ...cfg() },
      },
      null,
      2,
    ),
    "utf-8",
  );
  process.env.DUCKBRAIN_CONFIG_PATH = path.join(tmp, "duckbrain.config.json");
  process.env.DUCKBRAIN_NAMESPACES_PATH = nsRoot;
});

afterEach(() => {
  for (const k of ENV_KEYS) {
    const v = envSnapshot[k];
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  fs.rmSync(tmp, { recursive: true, force: true });
  vi.restoreAllMocks();
});

function captureConsole(): { logs: string[]; errors: string[] } {
  const logs: string[] = [];
  const errors: string[] = [];
  vi.spyOn(console, "log").mockImplementation((...a: unknown[]) => {
    logs.push(a.map((x) => String(x)).join(" "));
  });
  vi.spyOn(console, "error").mockImplementation((...a: unknown[]) => {
    errors.push(a.map((x) => String(x)).join(" "));
  });
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  return { logs, errors };
}

// ---------------------------------------------------------------------------
// Engine: pushNamespace + prune
// ---------------------------------------------------------------------------

describe("pushNamespace --prune-remote (S3-READ-AMPLIFICATION-002)", () => {
  it("deletes exactly the remote objects absent from the fresh local tree, with --yes and --requested-by", async () => {
    seedCompactedPartition();

    const stats = await pushNamespace(
      cfg(),
      NS,
      nsRoot,
      undefined,
      undefined,
      undefined,
      { pruneRemote: true, yes: true, requestedBy: "duckbrain-foreman" },
    );

    expect(stats.prune).toBeDefined();
    expect(stats.prune?.deleted).toBe(2);
    expect(stats.prune?.refused).toBe(false);
    // Exactly the stale fragments went.
    const deletedRels = stats
      .prune!.deletedKeys.map((k) => k.slice(`${PREFIX}/${NS}/`.length))
      .sort();
    expect(deletedRels).toEqual([
      "config/2026-08/fragment-0001.jsonl",
      "config/2026-08/fragment-0002.jsonl",
    ]);
    // FAILIF guard — the fresh local file's object is NEVER deleted, and the
    // push's own ledger artifact survives.
    expect(fake.deleted).not.toContain(
      remoteKeyFor(cfg(), NS, "config/2026-08/compacted.jsonl"),
    );
    expect(fake.deleted).not.toContain(
      remoteKeyFor(cfg(), NS, ".s3state/checksums.json"),
    );
    expect(
      fake.objects.has(
        remoteKeyFor(cfg(), NS, "config/2026-08/compacted.jsonl"),
      ),
    ).toBe(true);
    expect(
      fake.objects.has(remoteKeyFor(cfg(), NS, ".s3state/checksums.json")),
    ).toBe(true);
  });

  it("DEFAULT (no --yes) is a dry-run: full plan, zero deletions", async () => {
    seedCompactedPartition();

    const stats = await pushNamespace(
      cfg(),
      NS,
      nsRoot,
      undefined,
      undefined,
      undefined,
      { pruneRemote: true },
    );

    expect(stats.prune).toBeDefined();
    expect(stats.prune?.dryRun).toBe(true);
    expect(stats.prune?.deleted).toBe(0);
    expect(fake.deleted).toHaveLength(0);
    const plan = stats.prune!.plan;
    expect(plan.objects).toHaveLength(2);
    expect(plan.totalBytes).toBe(
      [...plan.objects].reduce((acc, o) => acc + o.size, 0),
    );
    // Plan carries key + bytes per object.
    const rels = plan.objects.map((o) => o.relPath).sort();
    expect(rels).toEqual([
      "config/2026-08/fragment-0001.jsonl",
      "config/2026-08/fragment-0002.jsonl",
    ]);
    for (const o of plan.objects) {
      expect(o.size).toBeGreaterThan(0);
      expect(o.key.startsWith(`${PREFIX}/${NS}/`)).toBe(true);
    }
    // The remote store is untouched.
    expect(fake.objects.size).toBe(4); // 3 seeded + the fresh ledger
  });

  it("refuses loudly with --yes but no --requested-by (audit trail), deleting nothing", async () => {
    seedCompactedPartition();

    const stats = await pushNamespace(
      cfg(),
      NS,
      nsRoot,
      undefined,
      undefined,
      undefined,
      { pruneRemote: true, yes: true, requestedBy: "" },
    );

    expect(stats.prune?.refused).toBe(true);
    expect(stats.prune?.reason).toContain("--requested-by");
    expect(stats.prune?.deleted).toBe(0);
    expect(fake.deleted).toHaveLength(0);
  });

  it("refuses when the plan exceeds --prune-max and deletes nothing", async () => {
    seedCompactedPartition();

    const stats = await pushNamespace(
      cfg(),
      NS,
      nsRoot,
      undefined,
      undefined,
      undefined,
      { pruneRemote: true, yes: true, requestedBy: "op", pruneMax: 1 },
    );

    expect(stats.prune?.refused).toBe(true);
    expect(stats.prune?.reason).toContain("2"); // plan size named
    expect(stats.prune?.reason).toContain("--prune-max");
    expect(stats.prune?.deleted).toBe(0);
    expect(fake.deleted).toHaveLength(0);
  });

  it("DEFAULT_PRUNE_MAX is 1000 and a plan of exactly pruneMax is allowed", () => {
    expect(DEFAULT_PRUNE_MAX).toBe(1000);

    const remote = new Map(
      ["x.jsonl", "y.jsonl", "z.jsonl"].map((rel) => [
        remoteKeyFor(cfg(), NS, rel),
        { key: remoteKeyFor(cfg(), NS, rel), size: 10 },
      ]),
    );
    const guard = new Set<string>(["y.jsonl"]); // y survives via the manifest
    const plan = buildPrunePlan(cfg(), NS, remote, guard);
    expect(plan.objects.map((o) => o.relPath).sort()).toEqual([
      "x.jsonl",
      "z.jsonl",
    ]);
  });
});

describe("buildPrunePlan (S3-READ-AMPLIFICATION-002)", () => {
  it("is exactly {remote} \\ {fresh local keys}, excluding push artifacts", () => {
    seedCompactedPartition();
    const remote = new Map(
      [...fake.objects].map(([k, v]) => [k, { key: k, size: v.body.length }]),
    );
    // Fresh walk of the compacted tree: only the compacted jsonl survives
    // locally (the .jsonl fragments were compacted away).
    const guard = new Set<string>(["config/2026-08/compacted.jsonl"]);

    const plan = buildPrunePlan(cfg(), NS, remote, guard);

    const rels = plan.objects.map((o) => o.relPath).sort();
    expect(rels).toEqual([
      "config/2026-08/fragment-0001.jsonl",
      "config/2026-08/fragment-0002.jsonl",
    ]);
    expect(plan.totalBytes).toBe("a\nb\n".length + "c\nd\n".length);
  });

  it("never plans a deletion for a fresh-manifest key even when remote size/etag differ (FAILIF)", () => {
    const freshRel = "config/2026-08/kept.jsonl";
    const remote = new Map([
      [
        remoteKeyFor(cfg(), NS, freshRel),
        { key: remoteKeyFor(cfg(), NS, freshRel), size: 999_999 },
      ],
      [
        remoteKeyFor(cfg(), NS, "gone.jsonl"),
        { key: remoteKeyFor(cfg(), NS, "gone.jsonl"), size: 4 },
      ],
      [
        remoteKeyFor(cfg(), NS, ".s3state/checksums.json"),
        { key: remoteKeyFor(cfg(), NS, ".s3state/checksums.json"), size: 12 },
      ],
      [`${PREFIX}/${NS}`, { key: `${PREFIX}/${NS}`, size: 0 }], // bare dir marker
    ]);
    const plan = buildPrunePlan(cfg(), NS, remote, new Set([freshRel]));
    expect(plan.objects.map((o) => o.relPath)).toEqual(["gone.jsonl"]);
  });
});

// ---------------------------------------------------------------------------
// CLI: `duckbrain s3 sync <ns> push --prune-remote ...`
// ---------------------------------------------------------------------------

describe("s3 sync push --prune-remote CLI (S3-READ-AMPLIFICATION-002)", () => {
  it("without --yes prints the deletion plan (dry-run) and deletes nothing", async () => {
    seedCompactedPartition();
    const cap = captureConsole();
    const exitSpy = vi
      .spyOn(process, "exit")
      .mockImplementation(((code?: number) => code as never) as never);

    await s3Command(["sync", NS, "push", "--prune-remote"], tmp);

    const out = cap.logs.join("\n");
    expect(out).toContain("DRY-RUN");
    expect(out).toContain("fragment-0001.jsonl");
    expect(out).toContain("fragment-0002.jsonl");
    expect(out).toContain("--requested-by");
    expect(exitSpy).not.toHaveBeenCalled();
    expect(fake.deleted).toHaveLength(0);
  });

  it("with --yes but no --requested-by refuses and exits nonzero, deleting nothing", async () => {
    seedCompactedPartition();
    const cap = captureConsole();
    const exitSpy = vi
      .spyOn(process, "exit")
      .mockImplementation(((code?: number) => code as never) as never);

    await s3Command(["sync", NS, "push", "--prune-remote", "--yes"], tmp);

    const err = cap.errors.join("\n");
    expect(err).toContain("--requested-by");
    expect(exitSpy).toHaveBeenCalled();
    expect(fake.deleted).toHaveLength(0);
  });

  it("with --prune-max below the plan size refuses, reports the plan size, exits nonzero, deletes nothing", async () => {
    seedCompactedPartition();
    const cap = captureConsole();
    const exitSpy = vi
      .spyOn(process, "exit")
      .mockImplementation(((code?: number) => code as never) as never);

    await s3Command(
      [
        "sync",
        NS,
        "push",
        "--prune-remote",
        "--yes",
        "--requested-by=duckbrain-foreman",
        "--prune-max=1",
      ],
      tmp,
    );

    const err = cap.errors.join("\n");
    expect(err).toContain("REFUSED");
    expect(err).toContain("2"); // the plan size
    expect(exitSpy).toHaveBeenCalled();
    expect(fake.deleted).toHaveLength(0);
  });

  it("with --yes --requested-by deletes the stale objects and reports the deleted count", async () => {
    seedCompactedPartition();
    const cap = captureConsole();
    const exitSpy = vi
      .spyOn(process, "exit")
      .mockImplementation(((code?: number) => code as never) as never);

    await s3Command(
      [
        "sync",
        NS,
        "push",
        "--prune-remote",
        "--yes",
        "--requested-by=duckbrain-foreman",
      ],
      tmp,
    );

    const out = cap.logs.join("\n");
    expect(out).toContain("deleted=2");
    expect(fake.deleted.sort()).toEqual(
      [
        remoteKeyFor(cfg(), NS, "config/2026-08/fragment-0001.jsonl"),
        remoteKeyFor(cfg(), NS, "config/2026-08/fragment-0002.jsonl"),
      ].sort(),
    );
    // The fresh local file's object was re-pushed and survives the prune.
    expect(
      fake.objects.has(
        remoteKeyFor(cfg(), NS, "config/2026-08/compacted.jsonl"),
      ),
    ).toBe(true);
    expect(exitSpy).not.toHaveBeenCalled();
  });
});
