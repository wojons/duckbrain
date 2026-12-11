/**
 * QA-DUCKBRAIN-043 regression tests: `list-keys` prefix/help/depth contract.
 *
 * Board row (dogfood 2026-11-17): `list-keys --prefix=<p>` once printed a
 * total while withholding the leaves under a hard-coded maxDepth, and
 * `list-keys --help` ran the listing instead of printing usage. This file
 * pins the repaired contract, through the CLI entrypoint:
 *   1. `--prefix=<p>` prints the leaf keys under the prefix AND an explicit
 *      `+N keys under <prefix>` line (stderr; stdout stays machine-readable
 *      JSON), and truncation is marked instead of silent.
 *   2. the depth/leaf control (`--depth`) works in BOTH `--flag value` and
 *      `--flag=value` form and is listed in the help output — and it reaches
 *      the tool under the schema's field name `maxDepth` (the old `depth`
 *      binding was silently stripped by zod, so the flag changed nothing).
 *   3. `list-keys --help` exits 0, prints a usage block, and prints ZERO
 *      keys (listKeysTool is never invoked).
 *
 * listKeysTool is mocked so the tests exercise the CLI parsing/wiring only.
 */

import { describe, it, expect, afterEach, beforeAll, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { runHumanCLI } from "./human";
import { listKeysTool } from "../mcp/tools/list_keys";

// The CLI rejects an unknown explicit namespace before the read runs
// (DOGFOOD-039); stage the fixture namespace like the other CLI batteries.
beforeAll(() => {
  const root = process.env.DUCKBRAIN_NAMESPACES_PATH;
  if (!root) return;
  for (const ns of ["default", "lk-help-ns"]) {
    fs.mkdirSync(path.join(root, ns), { recursive: true });
  }
});

vi.mock("../mcp/tools/list_keys", async () => {
  const actual = await vi.importActual<typeof import("../mcp/tools/list_keys")>(
    "../mcp/tools/list_keys",
  );
  return { ...actual, listKeysTool: vi.fn() };
});

const ROSTER_LEAVES = [
  "/team/roster/member1",
  "/team/roster/member2",
  "/team/roster/member3",
  "/team/roster/member4",
  "/team/roster/member5",
  "/team/roster/member6",
  "/team/roster/member7",
  "/team/roster/member8",
  "/team/roster/member9",
];

afterEach(() => {
  vi.mocked(listKeysTool).mockReset();
  vi.mocked(listKeysTool).mockResolvedValue({
    keys: ROSTER_LEAVES,
    hasMore: false,
    nextOffset: null,
    prefixes: { "/team": 9, "/team/roster": 9 },
  });
});

/** Capture console output and whether the command bailed via process.exit. */
async function capture(
  fn: () => Promise<void>,
): Promise<{ logs: string[]; errors: string[]; rejected: boolean }> {
  const logs: string[] = [];
  const errors: string[] = [];
  let rejected = false;
  const logSpy = vi
    .spyOn(console, "log")
    .mockImplementation((...a: any[]) => logs.push(a.map(String).join(" ")));
  const errSpy = vi
    .spyOn(console, "error")
    .mockImplementation((...a: any[]) =>
      errors.push(a.map(String).join(" ")),
    );
  try {
    await fn();
  } catch {
    // Vitest turns an unexpected process.exit() into a throw.
    rejected = true;
  } finally {
    logSpy.mockRestore();
    errSpy.mockRestore();
  }
  return { logs, errors, rejected };
}

describe("QA-DUCKBRAIN-043 (AC3): list-keys --help prints usage, zero keys", () => {
  it("--help exits 0, prints a usage block, and never runs the listing", async () => {
    const { logs, errors, rejected } = await capture(() =>
      runHumanCLI("list-keys", ["--help"]),
    );
    expect(rejected).toBe(false); // exit 0, not process.exit(1)
    expect(logs.join("\n")).toContain("Usage: duckbrain list-keys");
    expect(logs.join("\n")).toContain("Options:");
    // Zero keys: the tool is never invoked and no key payload is printed.
    expect(vi.mocked(listKeysTool)).not.toHaveBeenCalled();
    expect(logs.join("\n")).not.toContain("/team/roster/member1");
    expect(errors.join("\n")).not.toContain("keys under");
  });

  it("-h behaves exactly like --help", async () => {
    const { logs, rejected } = await capture(() =>
      runHumanCLI("list-keys", ["-h"]),
    );
    expect(rejected).toBe(false);
    expect(logs.join("\n")).toContain("Usage: duckbrain list-keys");
    expect(vi.mocked(listKeysTool)).not.toHaveBeenCalled();
  });

  it("the help block lists the depth/leaf control (AC2)", async () => {
    const { logs } = await capture(() => runHumanCLI("list-keys", ["--help"]));
    expect(logs.join("\n")).toContain("--depth");
    expect(logs.join("\n")).toContain("--prefix");
    expect(logs.join("\n")).toContain("--namespace");
    expect(logs.join("\n")).toContain("--limit");
    expect(logs.join("\n")).toContain("--offset");
  });
});

describe("QA-DUCKBRAIN-043 (AC2): --depth binds in BOTH forms and reaches the tool", () => {
  it("SPACE form: --depth 5 reaches the tool as maxDepth 5", async () => {
    const { rejected } = await capture(() =>
      runHumanCLI("list-keys", ["--namespace=lk-help-ns", "--depth", "5"]),
    );
    expect(rejected).toBe(false);
    const input = vi.mocked(listKeysTool).mock.calls[0][0] as {
      maxDepth?: number;
    };
    // The tool input must carry the SCHEMA field (maxDepth). The old
    // `depth` binding was parsed but silently stripped by zod, so the flag
    // changed nothing at the tool boundary.
    expect(input.maxDepth).toBe(5);
  });

  it("EQUALS form: --depth=5 reaches the tool as maxDepth 5, identical to the space form", async () => {
    const { rejected } = await capture(() =>
      runHumanCLI("list-keys", ["--namespace=lk-help-ns", "--depth=5"]),
    );
    expect(rejected).toBe(false);
    const input = vi.mocked(listKeysTool).mock.calls[0][0] as {
      maxDepth?: number;
    };
    expect(input.maxDepth).toBe(5);
  });

  it("an out-of-range --depth is rejected loudly (nonzero exit), never silently defaulted", async () => {
    const { rejected, errors } = await capture(() =>
      runHumanCLI("list-keys", ["--namespace=lk-help-ns", "--depth", "abc"]),
    );
    expect(rejected).toBe(true);
    expect(errors.join("\n")).toContain("--depth must be a positive integer");
    expect(vi.mocked(listKeysTool)).not.toHaveBeenCalled();
  });
});

describe("QA-DUCKBRAIN-043 (AC1): prefix view prints the leaves and names the count", () => {
  it("--prefix=<p> prints the nine leaf keys under the prefix plus a '+9 keys under' line", async () => {
    const { logs, errors, rejected } = await capture(() =>
      runHumanCLI("list-keys", [
        "--namespace=lk-help-ns",
        "--prefix=/team/roster/",
      ]),
    );
    expect(rejected).toBe(false);
    // The leaf keys themselves are printed (stdout JSON carries them)…
    const stdout = logs.join("\n");
    for (const leaf of ROSTER_LEAVES) {
      expect(stdout).toContain(leaf);
    }
    // …and an explicit summary line names the count.
    expect(errors.join("\n")).toContain("+9 keys under /team/roster/");
    // The prefix actually reaches the tool.
    const input = vi.mocked(listKeysTool).mock.calls[0][0] as {
      prefix?: string;
    };
    expect(input.prefix).toBe("/team/roster/");
  });

  it("the space form --prefix binds identically", async () => {
    const { errors, rejected } = await capture(() =>
      runHumanCLI("list-keys", [
        "--namespace=lk-help-ns",
        "--prefix",
        "/team/roster/",
      ]),
    );
    expect(rejected).toBe(false);
    expect(errors.join("\n")).toContain("+9 keys under /team/roster/");
    const input = vi.mocked(listKeysTool).mock.calls[0][0] as {
      prefix?: string;
    };
    expect(input.prefix).toBe("/team/roster/");
  });

  it("a truncated page says so instead of implying completeness", async () => {
    vi.mocked(listKeysTool).mockResolvedValue({
      keys: ROSTER_LEAVES.slice(0, 3),
      hasMore: true,
      nextOffset: 3,
      prefixes: {},
    });
    const { errors } = await capture(() =>
      runHumanCLI("list-keys", [
        "--namespace=lk-help-ns",
        "--prefix=/team/roster/",
      ]),
    );
    expect(errors.join("\n")).toContain(
      "+3 keys under /team/roster/ (showing first 3; increase --limit to see more)",
    );
  });
});
