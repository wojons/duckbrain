/**
 * DOGFOOD-027-R2 Regression Tests: list-keys namespace flag handling.
 *
 * DOGFOOD-027's generalized space-form fix reached recall/search/forget; this
 * row pins the SAME behavior for `list-keys` and closes its residual silent
 * paths:
 *   - `list-keys --namespace <ns>` (space form) selects the RIGHT namespace,
 *     exactly like `--namespace=<ns>` — never the "true" sentinel
 *     (DOGFOOD-027-R2 / CLI-FLAG-PARITY-001 no-regression guard)
 *   - an unrecognized positional argument (`duckbrain list-keys /pm-nsform/`)
 *     must NOT be silently ignored: list-keys takes no positional value, so
 *     the command errors with usage instead of falling back to the
 *     config-default namespace and printing "No keys found" with exit 0
 *   - a dangling `--namespace` (no value) must not resolve namespace "true"
 *     (DF-2026-9 sentinel-guard precedent from `status`)
 *
 * listKeysTool is mocked so the tests exercise the CLI parsing/wiring only.
 * A rejection from the CLI (rejected === true) is process.exit(1) — the
 * non-zero exit path asserted by the positional/sentinel tests.
 */

import { describe, it, expect, afterEach, beforeAll, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { runHumanCLI } from "./human";
import { listKeysTool } from "../mcp/tools/list_keys";

// DOGFOOD-039: the CLI now rejects an explicitly-named UNKNOWN namespace
// before the read runs (the same not-found gate `status` applies). The
// wiring tests below use "/pm-nsform/" as the fixture namespace — stage it
// as a real directory under the isolated test namespaces root so the flag
// assertions (unchanged) still reach the mocked tool. path.join normalizes
// the "/pm-nsform/" name to "pm-nsform", matching the guard's probe path.
beforeAll(() => {
  const root = process.env.DUCKBRAIN_NAMESPACES_PATH;
  if (!root) return;
  fs.mkdirSync(path.join(root, "pm-nsform"), { recursive: true });
});

vi.mock("../mcp/tools/list_keys", async () => {
  const actual = await vi.importActual<typeof import("../mcp/tools/list_keys")>(
    "../mcp/tools/list_keys",
  );
  return {
    ...actual,
    listKeysTool: vi.fn(),
  };
});

afterEach(() => {
  vi.mocked(listKeysTool).mockReset();
  vi.mocked(listKeysTool).mockResolvedValue({
    keys: ["/pm-nsform/", "/pm-nsform/probe-1"],
    hasMore: false,
    nextOffset: null,
    prefixes: {},
  });
});

/** Capture console.log/console.error lines for the duration of fn. */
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
    .mockImplementation((...a: any[]) => errors.push(a.map(String).join(" ")));
  try {
    await fn();
  } catch {
    rejected = true;
  } finally {
    logSpy.mockRestore();
    errSpy.mockRestore();
  }
  return { logs, errors, rejected };
}

describe("DOGFOOD-027-R2: list-keys namespace flag handling", () => {
  it("--namespace <ns> (space form) selects the namespace, no 'true' anywhere", async () => {
    await capture(() =>
      runHumanCLI("list-keys", ["--namespace", "/pm-nsform/"]),
    );
    expect(vi.mocked(listKeysTool)).toHaveBeenCalledWith(
      expect.objectContaining({ namespace: "/pm-nsform/" }),
    );
    expect(vi.mocked(listKeysTool)).not.toHaveBeenCalledWith(
      expect.objectContaining({ namespace: "true" }),
    );
  });

  it("--namespace=<ns> (equals form) is unchanged", async () => {
    await capture(() => runHumanCLI("list-keys", ["--namespace=/pm-nsform/"]));
    expect(vi.mocked(listKeysTool)).toHaveBeenCalledWith(
      expect.objectContaining({ namespace: "/pm-nsform/" }),
    );
  });

  it("both forms bind identically", async () => {
    await capture(() =>
      runHumanCLI("list-keys", ["--namespace", "/pm-nsform/"]),
    );
    await capture(() => runHumanCLI("list-keys", ["--namespace=/pm-nsform/"]));
    const calls = vi.mocked(listKeysTool).mock.calls;
    expect(calls.length).toBe(2);
    expect(calls[0]).toEqual(calls[1]);
  });

  it("an unrecognized positional namespace argument errors with usage, never 'No keys found' (exit non-zero)", async () => {
    const { logs, errors, rejected } = await capture(() =>
      runHumanCLI("list-keys", ["/pm-nsform/"]),
    );
    // process.exit(1) → rejection; NOT a silent success path.
    expect(rejected).toBe(true);
    expect(logs.join("\n")).not.toContain("No keys found");
    expect(errors.join("\n")).toContain("unrecognized argument");
    expect(errors.join("\n")).toContain("Usage: duckbrain list-keys");
    // The tool must never run against a silently-fallen-back namespace.
    expect(vi.mocked(listKeysTool)).not.toHaveBeenCalled();
  });

  it("a dangling --namespace errors instead of resolving namespace 'true'", async () => {
    const { logs, errors, rejected } = await capture(() =>
      runHumanCLI("list-keys", ["--namespace"]),
    );
    expect(rejected).toBe(true);
    expect(logs.join("\n")).not.toContain("No keys found");
    expect(errors.join("\n")).toContain("--namespace requires a value");
    expect(vi.mocked(listKeysTool)).not.toHaveBeenCalledWith(
      expect.objectContaining({ namespace: "true" }),
    );
  });
});
