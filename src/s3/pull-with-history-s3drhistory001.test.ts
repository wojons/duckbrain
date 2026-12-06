/**
 * S3-DR-HISTORY-001 — the DR restore discards git history that is ALREADY in
 * S3.
 *
 * Every namespace's git repo is mirrored to the bundle layer
 * (`s3://<bucket>/<gitHistoryPrefix>/<ns>/refs/heads/<branch>/<sha>.bundle`,
 * written by git-remote-s3 / duckbrain-s3-push.sh) — but `s3 sync <ns> pull`
 * restores DATA ONLY: walkLocal() excludes .git, so a DR restore produces a
 * history-less tree and the operator must rebuild history by hand (README:
 * "a pull is DATA-ONLY: git history never travels").
 *
 * The history is sitting right there in the bucket. This row teaches the pull
 * to carry it back:
 *   - `--with-history`  → the bundle subtree is fetched into the restored
 *     namespace so restored HEAD equals the remote tip;
 *   - no history prefix + flag → LOUD failure naming the absent prefix, never
 *     a silent history-less tree;
 *   - no flag           → the pull says how many commits the restore is
 *     discarding.
 *
 * Isolation: ./client is mocked with an in-memory object store whose ETags are
 * derived from the stored bytes (same harness as S3-PULL-INTEGRITY-001). The
 * git side is REAL: a scratch repo with real commits, bundled exactly like the
 * production push path bundles it (`git bundle create <file> refs/heads/<b>`).
 */

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { spawnSync } from "child_process";
import { createHash } from "node:crypto";
import fs from "fs";
import os from "os";
import path from "path";
import type { S3Client } from "@aws-sdk/client-s3";
import type { RemoteObject } from "./client";
import { pullNamespace, pushNamespace } from "./sync";
import { DEFAULT_S3_CONFIG, type S3Config } from "./config";

const md5 = (b: Buffer | string): string =>
  createHash("md5").update(b).digest("hex");

/** In-memory S3: ETags derived from the stored bytes, like a real bucket. */
const fake = vi.hoisted(() => {
  const FAKE_CLIENT = { __fakeS3Client: true } as unknown;
  const objects = new Map<
    string,
    { body: Buffer; etag?: string; lastModified?: Date }
  >();
  return { FAKE_CLIENT, objects };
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
        out.set(key, {
          key,
          size: o.body.length,
          etag: o.etag,
          ...(o.lastModified !== undefined
            ? { lastModified: o.lastModified }
            : {}),
        });
    }
    return out;
  },
  getObject: async (_c: S3Client, _b: string, key: string): Promise<Buffer> => {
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
    const etag = `"${md5(body)}"`;
    fake.objects.set(key, {
      body: Buffer.from(body),
      etag,
      lastModified: new Date(),
    });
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
const BRANCH = "main";
const COMMITS = 3;
const TIP_COMMIT = "DR restore keeps history";

let root: string;

function git(dir: string, args: string[]): string {
  const res = spawnSync("git", ["-C", dir, ...args], { encoding: "utf-8" });
  if (res.status !== 0) {
    throw new Error(
      `git ${args.join(" ")} failed (${res.status}): ${res.stderr}`,
    );
  }
  return res.stdout.trim();
}

interface SourceRepo {
  dir: string;
  tip: string;
  branch: string;
}

/** A real scratch repo with COMMITS real commits on `main`. */
function buildSourceRepo(dir: string): SourceRepo {
  fs.mkdirSync(dir, { recursive: true });
  git(dir, ["-c", "init.defaultBranch=main", "init"]);
  git(dir, ["config", "user.email", "restore-proof@duckbrain.test"]);
  git(dir, ["config", "user.name", "restore-proof"]);
  for (let i = 1; i <= COMMITS; i += 1) {
    git(dir, ["commit", "-q", "--allow-empty", `-m${TIP_COMMIT} ${i}`]);
  }
  return { dir, tip: git(dir, ["rev-parse", "HEAD"]), branch: BRANCH };
}

/** Bundle the source's main branch exactly like the production push does. */
function bundleOf(src: SourceRepo, outFile: string): Buffer {
  git(src.dir, ["bundle", "create", outFile, `refs/heads/${src.branch}`]);
  return fs.readFileSync(outFile);
}

/** Seed the DATA layer (delta objects + ledger), then drop the local tree. */
async function pushDataThenWipe(srcRoot: string): Promise<void> {
  fs.mkdirSync(path.join(srcRoot, NS, "event", "2026-08"), {
    recursive: true,
  });
  fs.writeFileSync(
    path.join(srcRoot, NS, "event/2026-08/current.jsonl"),
    '{"k":"a","v":1}\n{"k":"b","v":2}\n',
  );
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  await pushNamespace(CFG, NS, srcRoot);
  fs.rmSync(srcRoot, { recursive: true, force: true });
}

/** Put the bundle into the bucket's git-history layer, as git-remote-s3 does. */
function seedHistoryLayer(src: SourceRepo, workDir: string): string {
  const body = bundleOf(src, path.join(workDir, `${NS}.bundle`));
  const key = `current/git/${NS}/refs/heads/${src.branch}/${src.tip}.bundle`;
  fake.objects.set(key, { body, etag: `"${md5(body)}"`, lastModified: new Date() });
  return key;
}

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "s3drhistory001-"));
  fake.objects.clear();
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
  vi.restoreAllMocks();
});

describe("s3 pull --with-history (S3-DR-HISTORY-001)", () => {
  it("RED: restores git history — HEAD and commit count equal the source", async () => {
    const src = buildSourceRepo(path.join(root, "repo"));
    await pushDataThenWipe(path.join(root, "src"));
    seedHistoryLayer(src, root);

    const dstRoot = path.join(root, "dst");
    const nsDir = path.join(dstRoot, NS);
    await pullNamespace(CFG, NS, dstRoot, undefined, undefined, {
      withHistory: true,
    });

    // Data came back…
    expect(
      fs.readFileSync(path.join(nsDir, "event/2026-08/current.jsonl"), "utf-8"),
    ).toContain('"k":"b"');
    // …AND the history: HEAD equals the remote tip, commit count matches.
    expect(fs.existsSync(path.join(nsDir, ".git"))).toBe(true);
    expect(git(nsDir, ["rev-parse", "HEAD"])).toBe(src.tip);
    expect(git(nsDir, ["rev-list", "--count", "HEAD"])).toBe(String(COMMITS));
    // `git log --oneline | wc -l` equivalence (the board row's own wording).
    const oneline = git(nsDir, ["log", "--oneline"]).split("\n").length;
    expect(oneline).toBe(COMMITS);
    // The source's commit messages survived the trip.
    expect(git(nsDir, ["log", "--format=%s", "-1"])).toContain(TIP_COMMIT);
  });

  it("RED: --with-history with no history prefix fails LOUDLY, naming it", async () => {
    await pushDataThenWipe(path.join(root, "src"));
    // No `current/git/<ns>` subtree in the bucket at all.

    const dstRoot = path.join(root, "dst");
    await expect(
      pullNamespace(CFG, NS, dstRoot, undefined, undefined, {
        withHistory: true,
      }),
    ).rejects.toThrow(/current\/git\/hermes/);
    // And the refusal is not a silent data-only restore with a shrug.
    expect(fs.existsSync(path.join(dstRoot, NS, ".git"))).toBe(false);
  });

  it("without the flag the pull stays data-only (current behavior, guarded)", async () => {
    const src = buildSourceRepo(path.join(root, "repo"));
    await pushDataThenWipe(path.join(root, "src"));
    seedHistoryLayer(src, root);

    const dstRoot = path.join(root, "dst");
    const nsDir = path.join(dstRoot, NS);
    const stats = await pullNamespace(CFG, NS, dstRoot);

    expect(stats.failed).toBe(0);
    expect(stats.downloaded).toBe(1); // the one data file (ledger is engine metadata)
    expect(
      fs.readFileSync(path.join(nsDir, "event/2026-08/current.jsonl"), "utf-8"),
    ).toContain('"k":"b"');
    // The current gap: data-only restore, history NOT restored.
    expect(fs.existsSync(path.join(nsDir, ".git"))).toBe(false);
  });

  it("without the flag the pull SAYS how many commits it is discarding (AC3)", async () => {
    const src = buildSourceRepo(path.join(root, "repo"));
    await pushDataThenWipe(path.join(root, "src"));
    seedHistoryLayer(src, root);

    const dstRoot = path.join(root, "dst");
    const logs: string[] = [];
    vi.spyOn(console, "log").mockImplementation((...a: unknown[]) => {
      logs.push(a.map(String).join(" "));
    });
    await pullNamespace(CFG, NS, dstRoot);

    const report = logs.join("\n");
    // The silent-loss defect this row closes: the restore names the layer it
    // is NOT restoring, with a commit count the operator can weigh.
    expect(report).toContain("discarding git history");
    expect(report).toContain("current/git/hermes");
    expect(report).toContain("3 commit(s)");
    expect(report).toContain("--with-history");
    // ...and it still does not restore history (that needs the flag).
    expect(fs.existsSync(path.join(dstRoot, NS, ".git"))).toBe(false);
  });

  it("a tree already at every remote tip is silent about history", async () => {
    const src = buildSourceRepo(path.join(root, "repo"));
    await pushDataThenWipe(path.join(root, "src"));
    seedHistoryLayer(src, root);

    const dstRoot = path.join(root, "dst");
    // First restore carries the history up to the remote tip…
    await pullNamespace(CFG, NS, dstRoot, undefined, undefined, {
      withHistory: true,
    });
    // …so a routine second pull must NOT claim anything is being discarded.
    const logs: string[] = [];
    vi.spyOn(console, "log").mockImplementation((...a: unknown[]) => {
      logs.push(a.map(String).join(" "));
    });
    await pullNamespace(CFG, NS, dstRoot);
    expect(logs.join("\n")).not.toContain("discarding git history");
  });
});
