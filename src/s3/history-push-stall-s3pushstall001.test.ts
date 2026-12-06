import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { execFileSync } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";
import { DEFAULT_S3_CONFIG } from "./config";
import { syncNamespace, syncAllNamespacesResult } from "./sync";

const fake = vi.hoisted(() => ({
  objects: new Map<string, { body: Buffer; lastModified: Date }>(),
  historyPuts: 0,
  failHistory: false,
}));
vi.mock("./client", () => ({
  buildClient: () => ({}),
  listRemoteObjects: async (_client: unknown, _bucket: string, prefix: string) =>
    new Map([...fake.objects].filter(([key]) => key.startsWith(prefix)).map(([key, value]) => [key, { key, size: value.body.length, lastModified: value.lastModified }])),
  putObject: async (_client: unknown, _bucket: string, key: string, body: Buffer) => {
    if (key.endsWith(".bundle")) {
      if (fake.failHistory) throw new Error("injected history failure");
      fake.historyPuts++;
    }
    fake.objects.set(key, { body: Buffer.from(body), lastModified: new Date() });
    return "etag";
  },
}));

const cfg = { ...DEFAULT_S3_CONFIG, enabled: true, bucket: "test", prefix: "data", gitHistoryPrefix: "current/git" };
let root: string;
let repo: string;
function git(...args: string[]): string {
  return execFileSync("git", ["-C", repo, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}
function commit(message: string): string {
  git("commit", "--allow-empty", "-m", message);
  return git("rev-parse", "HEAD");
}
function bundleKey(tip: string): string { return `current/git/hermes/refs/heads/main/${tip}.bundle`; }

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "s3pushstall-"));
  repo = path.join(root, "hermes");
  fs.mkdirSync(repo);
  git("-c", "init.defaultBranch=main", "init");
  git("config", "user.name", "test");
  git("config", "user.email", "test@example.test");
  git("remote", "add", "s3daily", "s3://test/current/git/hermes");
  const tip = commit("initial");
  const bundle = path.join(root, "old.bundle");
  git("bundle", "create", bundle, "refs/heads/main");
  fake.objects.clear();
  fake.objects.set(bundleKey(tip), { body: fs.readFileSync(bundle), lastModified: new Date("2020-01-01") });
  fake.historyPuts = 0;
  fake.failHistory = false;
});
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); });

describe("history push stall", () => {
  it("refreshes the bundle once when the tip advances", async () => {
    const tip = commit("advanced");
    const result = await syncNamespace(cfg, "hermes", root, "push", { withHistory: true });
    expect(result?.failed).toBe(0);
    expect(fake.objects.has(bundleKey(tip))).toBe(true);
    expect(fake.historyPuts).toBe(1);
    const bundle = path.join(root, "restored.bundle");
    fs.writeFileSync(bundle, fake.objects.get(bundleKey(tip))!.body);
    expect(git("bundle", "list-heads", bundle)).toBe(`${tip} refs/heads/main`);
    await syncNamespace(cfg, "hermes", root, "push", { withHistory: true });
    expect(fake.historyPuts).toBe(1);
  });
  it("refuses missing git repositories and history remotes", async () => {
    git("remote", "remove", "s3daily");
    await expect(syncNamespace(cfg, "hermes", root, "push", { withHistory: true })).rejects.toThrow(/hermes.*history REFUSED/);
    fs.rmSync(path.join(repo, ".git"), { recursive: true, force: true });
    await expect(syncNamespace(cfg, "hermes", root, "push", { withHistory: true })).rejects.toThrow(/hermes.*no \.git/);
  });
  it("does not upload an unchanged tip", async () => {
    await syncNamespace(cfg, "hermes", root, "push", { withHistory: true });
    expect(fake.historyPuts).toBe(0);
  });
  it("reports a history push error with the namespace in sync all", async () => {
    commit("advanced");
    fake.failHistory = true;
    const result = await syncAllNamespacesResult(cfg, root, "push", { withHistory: true });
    expect(result.failed).toBe(1);
    expect(JSON.stringify(result.failures)).toMatch(/hermes.*injected history failure/);
  });
});
