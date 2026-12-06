import { execFileSync } from "child_process";
import fs from "fs";
import path from "path";
import type { S3Config } from "./config";

export type HistoryStatus = "absent" | "stale" | "current" | "unknown";
export interface HistoryCoverage {
  status: HistoryStatus;
  ageSeconds: number | null;
  error?: string;
}

function git(repo: string, args: string[]): string {
  return execFileSync("git", ["-C", repo, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 10000 }).trim();
}

export function historyRemote(repo: string): string | null {
  if (!fs.existsSync(path.join(repo, ".git"))) return null;
  const names = git(repo, ["remote"]).split("\n");
  return names.includes("s3daily") ? git(repo, ["remote", "get-url", "s3daily"]) : null;
}

export function wireHistory(repo: string, ns: string, cfg: S3Config): "created" | "existing" {
  if (!/^[a-z0-9_-]+$/.test(ns)) throw new Error(`invalid namespace: ${ns}`);
  if (!fs.existsSync(path.join(repo, ".git"))) throw new Error(`not a namespace git repository: ${repo}`);
  const expected = `s3://${cfg.bucket}/${cfg.gitHistoryPrefix.replace(/^\/+|\/+$/g, "")}/${ns}`;
  const current = historyRemote(repo);
  if (current !== null) {
    if (current !== expected) throw new Error(`refusing to overwrite s3daily remote for ${ns}: ${current}`);
    return "existing";
  }
  git(repo, ["remote", "add", "s3daily", expected]);
  return "created";
}

export async function historyCoverage(repo: string, cfg: S3Config, now: number): Promise<HistoryCoverage> {
  try {
    const remote = historyRemote(repo);
    if (!remote || !remote.startsWith("s3://")) return { status: "absent", ageSeconds: null };
    const match = /^s3:\/\/([^/]+)\/(.+?)\/?$/.exec(remote);
    if (!match) return { status: "unknown", ageSeconds: null, error: "invalid S3 remote URL" };
    const { buildClient, listRemoteObjects } = await import("./client.js");
    const client = buildClient(cfg);
    try {
      const objects = await listRemoteObjects(client, match[1], `${match[2]}/refs/heads/`);
      const bundles = [...objects.values()].filter((object) => object.key.endsWith(".bundle"));
      if (bundles.length === 0) return { status: "absent", ageSeconds: null };
      if (bundles.some((object) => !object.lastModified || !Number.isFinite(object.lastModified.getTime()))) {
        return { status: "unknown", ageSeconds: null, error: "bundle LastModified unavailable" };
      }
      const newest = Math.max(...bundles.map((object) => object.lastModified!.getTime()));
      const ageSeconds = Math.max(0, (now - newest) / 1000);
      return { status: ageSeconds > 48 * 3600 ? "stale" : "current", ageSeconds };
    } finally {
      client.destroy();
    }
  } catch (error) {
    return { status: "unknown", ageSeconds: null, error: error instanceof Error ? error.message : String(error) };
  }
}
