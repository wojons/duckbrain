import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "fs";
import os from "os";
import path from "path";
import { execFileSync } from "child_process";
import { DEFAULT_S3_CONFIG } from "./config";
import { historyCoverage, wireHistory } from "./history";
import { s3Command, s3Status } from "./cli";

const remote = vi.hoisted(() => ({ objects: new Map<string, { key: string; size: number; lastModified: Date }>(), error: false }));
vi.mock("./client.js", () => ({
  buildClient: () => ({ destroy: () => {} }),
  listRemoteObjects: async () => {
    if (remote.error) throw new Error("AccessDenied");
    return remote.objects;
  },
}));

let root: string;
let repo: string;
let env: Record<string, string | undefined>;
const cfg = { ...DEFAULT_S3_CONFIG, enabled: true, bucket: "test-bucket" };
const git = (dir: string, ...args: string[]) => execFileSync("git", ["-C", dir, ...args], { encoding: "utf8", stdio: "pipe" }).trim();

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "s3histcov-"));
  repo = path.join(root, "namespaces", "alpha");
  fs.mkdirSync(repo, { recursive: true });
  git(repo, "init");
  env = { DUCKBRAIN_CONFIG_PATH: process.env.DUCKBRAIN_CONFIG_PATH, DUCKBRAIN_NAMESPACES_PATH: process.env.DUCKBRAIN_NAMESPACES_PATH, DUCKBRAIN_HOME_ROOT: process.env.DUCKBRAIN_HOME_ROOT };
  process.env.DUCKBRAIN_CONFIG_PATH = path.join(root, "duckbrain.config.json");
  process.env.DUCKBRAIN_NAMESPACES_PATH = path.join(root, "namespaces");
  delete process.env.DUCKBRAIN_HOME_ROOT;
  fs.writeFileSync(process.env.DUCKBRAIN_CONFIG_PATH, JSON.stringify({ s3: cfg, namespaceMappings: { alpha: repo } }));
  remote.objects.clear();
  remote.error = false;
});
afterEach(() => {
  for (const [key, value] of Object.entries(env)) {
    if (value === undefined) delete process.env[key]; else process.env[key] = value;
  }
  vi.restoreAllMocks();
  fs.rmSync(root, { recursive: true, force: true });
});

describe("history coverage", () => {
  it("wires idempotently and refuses a different existing remote", () => {
    expect(wireHistory(repo, "alpha", cfg)).toBe("created");
    expect(git(repo, "remote", "get-url", "s3daily")).toBe("s3://test-bucket/current/git/alpha");
    expect(wireHistory(repo, "alpha", cfg)).toBe("existing");
    git(repo, "remote", "set-url", "s3daily", "s3://other/path");
    expect(() => wireHistory(repo, "alpha", cfg)).toThrow("refusing to overwrite");
    expect(git(repo, "remote", "get-url", "s3daily")).toBe("s3://other/path");
  });
  it("distinguishes absent, current, stale, and inaccessible history", async () => {
    const now = Date.now();
    expect((await historyCoverage(repo, cfg, now)).status).toBe("absent");
    wireHistory(repo, "alpha", cfg);
    expect((await historyCoverage(repo, cfg, now)).status).toBe("absent");
    const key = "current/git/alpha/refs/heads/main/a.bundle";
    remote.objects.set(key, { key, size: 1, lastModified: new Date(now - 48 * 3600 * 1000) });
    expect(await historyCoverage(repo, cfg, now)).toEqual({ status: "current", ageSeconds: 48 * 3600 });
    remote.objects.get(key)!.lastModified = new Date(now - 48 * 3600 * 1000 - 1000);
    expect((await historyCoverage(repo, cfg, now)).status).toBe("stale");
    remote.error = true;
    expect(await historyCoverage(repo, cfg, now)).toMatchObject({ status: "unknown", error: "AccessDenied" });
  });
  it("exposes the same status in JSON and text and dispatches wire --all", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    await s3Command(["history", "wire", "--all"], root);
    expect(git(repo, "remote", "get-url", "s3daily")).toBe("s3://test-bucket/current/git/alpha");
    log.mockClear();
    await s3Status(root, undefined, { json: true });
    const report = JSON.parse(String(log.mock.calls[0][0]));
    expect(report.namespaces[0].history).toEqual({ status: "absent", ageSeconds: null });
    log.mockClear();
    await s3Status(root, undefined, { full: true });
    expect(log.mock.calls.flat().join(" ")).toContain("history=absent age=unknown");
  });
});
