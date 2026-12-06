/**
 * S3-DR-HISTORY-001 — the CLI surface of `s3 sync <ns> pull --with-history`.
 *
 * The ENGINE behavior is proven end-to-end in
 * pull-with-history-s3drhistory001.test.ts (and live by restore-proof.sh
 * --with-history); this suite pins the CLI parse contract:
 *   - `--with-history`            → PullHistoryOptions { withHistory: true }
 *   - `--with-history=false`      → { withHistory: false }   (value form binds)
 *   - absent flag                 → historyOpts undefined (data-only pull,
 *                                   exactly the pre-row call shape)
 * and that the flag is never mistaken for a namespace or a direction.
 *
 * The ./sync module is mocked (same harness as cli-sync-exit-s3cli001): the
 * CLI handler is the unit under test, and the captured syncNamespace args are
 * the assertion surface.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import fs from "fs";
import os from "os";
import path from "path";
import { s3Command } from "./cli";
import { DEFAULT_S3_CONFIG } from "./config";

const calls = vi.hoisted(() => ({
  syncNamespace: [] as unknown[][],
}));

vi.mock("./sync", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./sync")>();
  return {
    ...actual,
    syncNamespace: async (...a: unknown[]) => {
      calls.syncNamespace.push(a);
      return null;
    },
    syncAllNamespacesResult: async () => ({
      stats: [],
      attempted: 0,
      succeeded: 0,
      failed: 0,
      failures: [],
    }),
    listRemoteNamespaces: async () => [],
  };
});

vi.mock("./client", () => ({
  buildClient: () => ({}),
  listRemoteObjects: async () => new Map(),
}));

let tmp: string;

function writeConfig(): void {
  const cfgFile = path.join(tmp, "duckbrain.config.json");
  fs.writeFileSync(
    cfgFile,
    JSON.stringify(
      {
        s3: {
          ...DEFAULT_S3_CONFIG,
          enabled: true,
          bucket: "duckbrain",
          prefix: "duckbrain",
        },
      },
      null,
      2,
    ),
    "utf-8",
  );
  process.env.DUCKBRAIN_CONFIG_PATH = cfgFile;
  process.env.DUCKBRAIN_NAMESPACES_PATH = path.join(tmp, "namespaces");
}

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "s3drhistory001cli-"));
  calls.syncNamespace = [];
  writeConfig();
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

afterEach(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
  vi.restoreAllMocks();
  delete process.env.DUCKBRAIN_CONFIG_PATH;
  delete process.env.DUCKBRAIN_NAMESPACES_PATH;
});

async function runSync(args: string[]): Promise<void> {
  await s3Command(["sync", ...args], tmp);
}

describe("s3 sync <ns> pull --with-history — CLI parse contract", () => {
  it("boolean form --with-history threads { withHistory: true }", async () => {
    await runSync(["demo", "pull", "--with-history"]);
    expect(calls.syncNamespace).toHaveLength(1);
    const [cfg, ns, nsRoot, direction, opts] = calls.syncNamespace[0]!;
    expect(ns).toBe("demo");
    expect(direction).toBe("pull");
    expect(opts).toEqual({ withHistory: true });
    expect((cfg as { enabled?: boolean }).enabled).toBe(true);
    expect(typeof nsRoot).toBe("string");
  });

  it("value form --with-history=false threads { withHistory: false }", async () => {
    await runSync(["demo", "pull", "--with-history=false"]);
    expect(calls.syncNamespace).toHaveLength(1);
    expect(calls.syncNamespace[0]![4]).toEqual({ withHistory: false });
  });

  it("no flag keeps the pre-row call shape (historyOpts undefined)", async () => {
    await runSync(["demo", "pull"]);
    expect(calls.syncNamespace).toHaveLength(1);
    expect(calls.syncNamespace[0]![3]).toBe("pull");
    expect(calls.syncNamespace[0]![4]).toBeUndefined();
  });

  it("push is unaffected by parsing (no opts invented)", async () => {
    await runSync(["demo", "push"]);
    expect(calls.syncNamespace).toHaveLength(1);
    expect(calls.syncNamespace[0]![3]).toBe("push");
    expect(calls.syncNamespace[0]![4]).toBeUndefined();
  });

  it("the flag is not mistaken for a namespace or a direction", async () => {
    // `s3 sync pull --with-history`: "pull" lands as the namespace arg (the
    // same reading pre-row code had — s3Sync never guessed a direction from
    // flags), direction stays at its default, and only the option object
    // carries the flag.
    await runSync(["pull", "--with-history"]);
    expect(calls.syncNamespace).toHaveLength(1);
    expect(calls.syncNamespace[0]![1]).toBe("pull");
    expect(calls.syncNamespace[0]![3]).toBe("push"); // direction default, not the flag
    expect(calls.syncNamespace[0]![4]).toEqual({ withHistory: true });
  });
});
