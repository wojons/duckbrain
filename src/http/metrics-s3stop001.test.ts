/**
 * S3-SYNC-STOPPED-001 (AC5) — a stale backup must be ALERTABLE, not something
 * a person notices eight days later.
 *
 * Two aggregate gauges:
 *   duckbrain_s3_last_push_age_seconds — age of the OLDEST clean push;
 *   duckbrain_s3_unpushed_files        — local estimate of uncovered files,
 *                                        not remote inventory or restore proof.
 *
 * The never-pushed state renders +Inf on purpose: an alert rule
 * `... > 3600` then fires on a mirror that has no push at all, instead of
 * reading 0 and calling it fresh.
 */

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "fs";
import os from "os";
import path from "path";
import express from "express";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { createHttpMetrics, type HealthSnapshot } from "./metrics";
import { loadPushRun, pushRunPath, savePushRun, savePushState } from "../s3/freshness";
import { makeManifest, manifestFilePath, saveManifest } from "../s3/manifest";

const healthySnapshot = (): HealthSnapshot => ({
  status: "healthy",
  providers: [{ id: "lmstudio", healthy: true }],
  durationsMs: { embedding: 1, keys: 1, total: 2 },
});


let tmp: string;
let nsRoot: string;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "s3metrics001-"));
  nsRoot = path.join(tmp, "namespaces");
  fs.mkdirSync(nsRoot, { recursive: true });
});

afterEach(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

async function scrape(namespacesPath: string): Promise<string> {
  const metrics = createHttpMetrics({
    evaluateHealth: async () => healthySnapshot(),
    version: "1.2.0",
    nodeVersion: "v22.0.0",
    namespacesPath,
  });
  const app = express();
  app.get("/metrics", metrics.handler);
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const response = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/metrics`);
    expect(response.status).toBe(200);
    return await response.text();
  } finally {
    await new Promise<void>((resolve, reject) => server.close((err) => err ? reject(err) : resolve()));
  }
}

/** Value of one exact sample (including any labels), or NaN when absent. */
function sample(text: string, name: string): number {
  const line = text
    .split("\n")
    .find((l) => l.startsWith(`${name} `) && !l.startsWith("#"));
  return line ? Number.parseFloat(line.split(" ")[1]) : Number.NaN;
}

describe("S3-SYNC-STOPPED-001 — mirror freshness is scrapeable", () => {
  function cleanPushFixture() {
    const ns = "covered";
    const dir = path.join(nsRoot, ns);
    fs.mkdirSync(dir);
    const local = path.join(dir, "row.jsonl");
    fs.writeFileSync(local, "{}\n");
    const old = Math.floor(Date.now() / 1000) - 3600;
    fs.utimesSync(local, old, old);
    const stat = fs.statSync(local);
    saveManifest(makeManifest(ns, { "row.jsonl": { size: stat.size, mtimeMs: stat.mtimeMs } }), nsRoot);
    const cleanAt = new Date(Date.now() - 60_000).toISOString();
    return {
      version: 1, ns, lastPushAt: cleanAt, lastPushAttemptAt: cleanAt,
      lastPushOk: true, outcome: "success", ledgerComplete: true, runId: "test-run",
      uploaded: 1, skipped: 0, failedUploads: 0, failures: 0,
    } as const;
  }

  it.each([
    { ledgerComplete: false },
    { ledgerComplete: null },
    { ledgerComplete: undefined },
    { lastPushAttemptAt: "2026-01-02T00:00:00.000Z" },
    { lastPushAt: "2026-01-02T00:00:00.000Z" },
    { outcome: "incomplete", lastPushOk: false, ledgerComplete: true },
    { outcome: "incomplete", lastPushOk: false, ledgerComplete: false, failures: 1 },
    { outcome: "failed", lastPushOk: false },
  ] as const)("withdraws freshness for a contradictory namespace push record (%j)", async (invalid) => {
    savePushState(nsRoot, { ...cleanPushFixture(), ...invalid });
    const text = await scrape(nsRoot);
    expect(sample(text, 'duckbrain_s3_freshness_scan{state="failed"}')).toBe(1);
    expect(sample(text, "duckbrain_s3_unpushed_files")).toBeNaN();
    expect(sample(text, "duckbrain_s3_last_push_age_seconds")).toBeNaN();
    expect(sample(text, "duckbrain_s3_never_clean_pushed_namespaces")).toBeNaN();
  });

  it("retains historical clean age after a valid unsuccessful attempt", async () => {
    const state = cleanPushFixture();
    // A rejected ledger PUT may retain a complete ledger from a previous push.
    savePushState(nsRoot, { ...state, lastPushAttemptAt: new Date().toISOString(),
      lastPushOk: false, outcome: "failed", failures: 1 });
    const text = await scrape(nsRoot);
    expect(sample(text, 'duckbrain_s3_freshness_scan{state="ok"}')).toBe(1);
    expect(sample(text, "duckbrain_s3_last_push_age_seconds")).toBeGreaterThanOrEqual(60);
    expect(sample(text, "duckbrain_s3_never_clean_pushed_namespaces")).toBe(0);
  });

  it("counts pre-push files as uncovered without a manifest even when clean age is known", async () => {
    const state = cleanPushFixture();
    savePushState(nsRoot, state);
    const covered = await scrape(nsRoot);
    expect(sample(covered, 'duckbrain_s3_freshness_scan{state="ok"}')).toBe(1);
    expect(sample(covered, "duckbrain_s3_unpushed_files")).toBe(0);

    fs.unlinkSync(manifestFilePath(nsRoot, state.ns));
    const uncovered = await scrape(nsRoot);
    expect(sample(uncovered, 'duckbrain_s3_freshness_scan{state="ok"}')).toBe(1);
    expect(sample(uncovered, "duckbrain_s3_last_push_age_seconds")).toBeGreaterThanOrEqual(60);
    expect(sample(uncovered, "duckbrain_s3_never_clean_pushed_namespaces")).toBe(0);
    expect(sample(uncovered, "duckbrain_s3_unpushed_files")).toBe(1);
  });

  it.each([
    { drift: "newer mtime before push completion", bytes: "[]\n", offsetMs: 60_000 },
    { drift: "different size with preserved mtime", bytes: '{"row":1}\n', offsetMs: 0 },
  ])("counts $drift as uncovered without resetting clean-push age", async ({ bytes, offsetMs }) => {
    const state = cleanPushFixture();
    savePushState(nsRoot, state);
    const local = path.join(nsRoot, state.ns, "row.jsonl");
    const before = fs.statSync(local);
    const control = await scrape(nsRoot);
    const cleanAge = sample(control, "duckbrain_s3_last_push_age_seconds");
    expect(cleanAge).toBeGreaterThanOrEqual(60);
    expect(sample(control, 'duckbrain_s3_freshness_scan{state="ok"}')).toBe(1);
    expect(sample(control, "duckbrain_s3_unpushed_files")).toBe(0);

    fs.writeFileSync(local, bytes);
    const stamp = (before.mtimeMs + offsetMs) / 1000;
    fs.utimesSync(local, stamp, stamp);
    const after = fs.statSync(local);
    expect(after.mtimeMs).toBe(before.mtimeMs + offsetMs);
    expect(after.mtimeMs).toBeLessThan(Date.parse(state.lastPushAt));
    expect(after.size === before.size).toBe(offsetMs > 0);

    const changed = await scrape(nsRoot);
    expect(sample(changed, 'duckbrain_s3_freshness_scan{state="ok"}')).toBe(1);
    const driftAge = sample(changed, "duckbrain_s3_last_push_age_seconds");
    expect(driftAge).toBeGreaterThanOrEqual(cleanAge);
    expect(driftAge).toBeLessThan(cleanAge + 5);
    expect(sample(changed, "duckbrain_s3_never_clean_pushed_namespaces")).toBe(0);
    expect(sample(changed, "duckbrain_s3_unpushed_files")).toBe(1);
  });

  it("publishes the age of the last clean push and the unpushed file count", async () => {
    const ns = "hermes";
    const dir = path.join(nsRoot, ns);
    fs.mkdirSync(path.join(dir, "event"), { recursive: true });
    fs.writeFileSync(path.join(dir, "event", "a.jsonl"), "{}\n");
    fs.writeFileSync(path.join(dir, "event", "b.jsonl"), "{}\n");

    const twoHoursAgo = new Date(Date.now() - 2 * 3600 * 1000).toISOString();
    savePushState(nsRoot, {
      version: 1,
      ns,
      lastPushAt: twoHoursAgo,
      lastPushAttemptAt: twoHoursAgo,
      lastPushOk: true,
      uploaded: 2,
      skipped: 0,
      failedUploads: 0,
      failures: 0,
    });
    // Both paths match the manifest, but one is newer than the clean push.
    const older = new Date(Date.parse(twoHoursAgo) - 3600_000);
    fs.utimesSync(path.join(dir, "event", "a.jsonl"), older, older);
    const touched = new Date(Date.parse(twoHoursAgo) + 60_000);
    fs.utimesSync(path.join(dir, "event", "b.jsonl"), touched, touched);
    saveManifest(makeManifest(ns, {
      "event/a.jsonl": { size: 3, mtimeMs: fs.statSync(path.join(dir, "event", "a.jsonl")).mtimeMs },
      "event/b.jsonl": { size: 3, mtimeMs: fs.statSync(path.join(dir, "event", "b.jsonl")).mtimeMs },
    }), nsRoot);

    const text = await scrape(nsRoot);

    const age = sample(text, "duckbrain_s3_last_push_age_seconds");
    expect(age).toBeGreaterThanOrEqual(2 * 3600 - 5);
    expect(age).toBeLessThan(2 * 3600 + 60);
    expect(sample(text, "duckbrain_s3_unpushed_files")).toBe(1);
  });

  it("renders +Inf (never fresh) when no clean push is on record", async () => {
    const dir = path.join(nsRoot, "scheduler");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "a.jsonl"), "{}\n");
    // A pull can write this timestamp. It must not certify a clean push.
    saveManifest(makeManifest("scheduler", {}), nsRoot);

    const text = await scrape(nsRoot);

    const line = text
      .split("\n")
      .find((l) => l.startsWith("duckbrain_s3_last_push_age_seconds "));
    expect(line).toBeDefined();
    expect(line!).toContain("+Inf");
    expect(sample(text, "duckbrain_s3_never_clean_pushed_namespaces")).toBe(1);
    expect(text).toContain('duckbrain_s3_freshness_scan{state="ok"} 1');
    expect(sample(text, "duckbrain_s3_unpushed_files")).toBe(1);
  });

  it("withdraws both series when there is no namespaces root to measure", async () => {
    const text = await scrape(path.join(tmp, "absent"));
    // The family declaration (HELP/TYPE) is static; what must be absent is the
    // SAMPLE — no value, not a 0 that would read as "nothing unpushed".
    expect(sample(text, "duckbrain_s3_last_push_age_seconds")).toBeNaN();
    expect(sample(text, "duckbrain_s3_unpushed_files")).toBeNaN();
    expect(text).toContain('duckbrain_s3_freshness_scan{state="unknown"} 1');
  });

  it("reports a failed scan rather than publishing a partial or zero count on corrupt state", async () => {
    fs.mkdirSync(path.join(nsRoot, "broken"));
    fs.mkdirSync(path.join(nsRoot, ".s3state"));
    fs.writeFileSync(path.join(nsRoot, ".s3state", "broken.push.json"), "{");
    const text = await scrape(nsRoot);
    expect(text).toContain('duckbrain_s3_freshness_scan{state="failed"} 1');
    expect(sample(text, "duckbrain_s3_unpushed_files")).toBeNaN();
  });

  it("rejects a parseable but incomplete namespace push record", async () => {
    const ns = "broken";
    fs.mkdirSync(path.join(nsRoot, ns));
    fs.mkdirSync(path.join(nsRoot, ".s3state"));
    fs.writeFileSync(path.join(nsRoot, ".s3state", `${ns}.push.json`), JSON.stringify({
      version: 1, ns, lastPushAt: new Date().toISOString(),
    }));
    const text = await scrape(nsRoot);
    expect(sample(text, 'duckbrain_s3_freshness_scan{state="failed"}')).toBe(1);
    expect(sample(text, "duckbrain_s3_last_push_age_seconds")).toBeNaN();
    expect(sample(text, "duckbrain_s3_unpushed_files")).toBeNaN();
  });

  it.each(["success", "incomplete", "failed", "running"] as const)("scrapes the durable %s run with bounded labels", async (outcome) => {
    const now = new Date().toISOString();
    savePushRun(nsRoot, {
      version: 1, command: "sync all push", runId: "must-not-leak", outcome,
      startedAt: now, finishedAt: outcome === "running" ? null : now,
      ok: outcome === "running" ? null : outcome === "success",
      attempted: outcome === "running" ? null : 1,
      succeeded: outcome === "running" ? null : Number(outcome === "success"),
      failed: outcome === "running" ? null : Number(outcome === "failed"),
      incomplete: outcome === "running" ? null : Number(outcome === "incomplete"),
      uploaded: outcome === "running" ? null : 0,
      error: outcome === "failed" || outcome === "incomplete" ? "test failure" : null,
    });
    const text = await scrape(nsRoot);
    expect(text).toContain(`duckbrain_s3_last_push_run{outcome="${outcome}"} 1`);
    expect(text).not.toContain("must-not-leak");
  });

  it.each([
    { version: 1, outcome: "success" },
    { outcome: "success", attempted: 2 },
    { outcome: "success", runId: undefined },
    { outcome: "running", finishedAt: null },
    { outcome: "success", finishedAt: "invalid" },
    { outcome: "success", ok: false },
    { outcome: "success", uploaded: -1 },
    { outcome: "success", attempted: 0, succeeded: 0 },
  ])("reports unknown for inconsistent run state (%j)", async (invalid) => {
    const now = new Date().toISOString();
    const valid = {
      version: 1, command: "sync all push", runId: "test-id", outcome: "success",
      startedAt: now, finishedAt: now, ok: true, attempted: 1, succeeded: 1, failed: 0,
      incomplete: 0, uploaded: 0, error: null,
    };
    const file = pushRunPath(nsRoot);
    fs.mkdirSync(path.dirname(file));
    fs.writeFileSync(file, JSON.stringify("version" in invalid ? invalid : { ...valid, ...invalid }));
    const text = await scrape(nsRoot);
    expect(sample(text, 'duckbrain_s3_last_push_run{outcome="unknown"}')).toBe(1);
    expect(sample(text, 'duckbrain_s3_last_push_run{outcome="success"}')).toBe(0);
  });

  it("reads legacy terminal runs for status but never scrapes them as modern successes", async () => {
    const now = new Date().toISOString();
    const legacy = {
      version: 1, command: "sync all push", startedAt: now, finishedAt: now,
      ok: true, attempted: 1, succeeded: 1, failed: 0, uploaded: 1, error: null,
    } as const;
    savePushRun(nsRoot, legacy);
    expect(loadPushRun(nsRoot)).toEqual(legacy);
    const text = await scrape(nsRoot);
    expect(sample(text, 'duckbrain_s3_last_push_run{outcome="unknown"}')).toBe(1);
  });

  it("scrapes known pre-enumeration failures with unknown counts as failed", async () => {
    const now = new Date().toISOString();
    savePushRun(nsRoot, {
      version: 1, command: "sync all push", runId: "test-run", startedAt: now, finishedAt: now,
      outcome: "failed", ok: false, attempted: null, succeeded: null, failed: null, incomplete: null,
      uploaded: 0, error: "Enumeration failed",
    });
    const text = await scrape(nsRoot);
    expect(sample(text, 'duckbrain_s3_last_push_run{outcome="failed"}')).toBe(1);
  });

  it.each([
    { ns: "different" },
    { files: { "row.jsonl": {} } },
    { files: [] },
    { files: null },
    { lastSyncAt: "not a timestamp" },
  ])("withdraws coverage for parseable invalid manifest (%j)", async (invalid) => {
    const ns = "local";
    const dir = path.join(nsRoot, ns);
    fs.mkdirSync(dir);
    const local = path.join(dir, "row.jsonl");
    fs.writeFileSync(local, "{}\n");
    const old = Math.floor(Date.now() / 1000) - 60;
    fs.utimesSync(local, old, old);
    const { size, mtimeMs } = fs.statSync(local);
    const baseline = makeManifest(ns, { "row.jsonl": { size, mtimeMs } });
    saveManifest(baseline, nsRoot);
    const healthy = await scrape(nsRoot);
    expect(healthy).toContain('duckbrain_s3_freshness_scan{state="ok"} 1');
    expect(sample(healthy, "duckbrain_s3_unpushed_files")).toBe(0);

    fs.writeFileSync(path.join(nsRoot, ".s3state", `${ns}.json`), JSON.stringify({ ...baseline, ...invalid }));
    const text = await scrape(nsRoot);
    expect(sample(text, 'duckbrain_s3_freshness_scan{state="failed"}')).toBe(1);
    expect(sample(text, "duckbrain_s3_unpushed_files")).toBeNaN();
    expect(sample(text, "duckbrain_s3_last_push_age_seconds")).toBeNaN();
    expect(sample(text, "duckbrain_s3_never_clean_pushed_namespaces")).toBeNaN();
  });
});
