/**
 * QA-DUCKBRAIN-036 regression tests: `--limit` validation + space-form parity
 * for `recall` and `search`, driven through the CLI entrypoint (runHumanCLI).
 *
 * Board row (refined by the 2026-11-17 dogfood measurement): the SPACE form
 * `recall --limit 3` once validated as `limit: 10` while the equals form
 * worked — the space-form binding was repaired by CLI-FLAG-PARITY-001, and
 * this file pins the full contract the row demands:
 *   - `recall --limit N` validates and carries `limit: N` for N in
 *     {1, 3, 7, 25} in BOTH space form and equals form (one test per flag
 *     per form — equality-form-only evidence is what let the defect ship).
 *   - the same check applies to `search --limit` (one test per flag per form).
 *   - out-of-range values (negative, non-numeric) are rejected with a
 *     nonzero exit — never silently paged at the default 10.
 *
 * recallTool/searchTool are mocked so the tests exercise CLI parsing and
 * wiring only; asserting the mocked tool call's `limit` is exactly the
 * "validated input echo" the dogfood read from the tool's stderr.
 */

import { describe, it, expect, afterEach, beforeEach, beforeAll, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { runHumanCLI } from "./human";
import { recallTool } from "../mcp/tools/recall";
import { searchTool } from "../mcp/tools/search";

// The CLI rejects an explicitly-named UNKNOWN namespace before the read
// runs (DOGFOOD-039). Stage the fixture namespaces under the isolated test
// namespaces root, exactly like recall-space-form-dogfood027.test.ts.
beforeAll(() => {
  const root = process.env.DUCKBRAIN_NAMESPACES_PATH;
  if (!root) return;
  for (const ns of ["default", "limit-space-ns"]) {
    fs.mkdirSync(path.join(root, ns), { recursive: true });
  }
});

vi.mock("../mcp/tools/recall", async () => {
  const actual = await vi.importActual<typeof import("../mcp/tools/recall")>(
    "../mcp/tools/recall",
  );
  return { ...actual, recallTool: vi.fn() };
});

vi.mock("../mcp/tools/search", async () => {
  const actual = await vi.importActual<typeof import("../mcp/tools/search")>(
    "../mcp/tools/search",
  );
  return { ...actual, searchTool: vi.fn() };
});

beforeEach(() => {
  vi.mocked(recallTool).mockResolvedValue({ memories: [], count: 0, total: 0 });
  vi.mocked(searchTool).mockResolvedValue({ memories: [], total: 0 } as never);
});

afterEach(() => {
  vi.mocked(recallTool).mockReset();
  vi.mocked(recallTool).mockResolvedValue({ memories: [], count: 0, total: 0 });
  vi.mocked(searchTool).mockReset();
  vi.mocked(searchTool).mockResolvedValue({ memories: [], total: 0 } as never);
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

const LIMIT_VALUES = [1, 3, 7, 25];

describe("QA-DUCKBRAIN-036: recall --limit (one test per flag per form)", () => {
  it("SPACE form: --limit N validates and carries limit N for N in {1,3,7,25}", async () => {
    for (const n of LIMIT_VALUES) {
      vi.mocked(recallTool).mockClear();
      const { rejected } = await capture(() =>
        runHumanCLI("recall", ["--namespace=limit-space-ns", "--limit", String(n)]),
      );
      expect(rejected).toBe(false);
      expect(vi.mocked(recallTool)).toHaveBeenCalledTimes(1);
      const input = vi.mocked(recallTool).mock.calls[0][0] as { limit: number };
      // The echoed validated value is N — never the silent default 10.
      expect(input.limit).toBe(n);
      expect(input.limit).not.toBe(10);
    }
  });

  it("EQUALS form: --limit=N validates and carries limit N for N in {1,3,7,25}", async () => {
    for (const n of LIMIT_VALUES) {
      vi.mocked(recallTool).mockClear();
      const { rejected } = await capture(() =>
        runHumanCLI("recall", ["--namespace=limit-space-ns", `--limit=${n}`]),
      );
      expect(rejected).toBe(false);
      expect(vi.mocked(recallTool)).toHaveBeenCalledTimes(1);
      const input = vi.mocked(recallTool).mock.calls[0][0] as { limit: number };
      expect(input.limit).toBe(n);
    }
  });

  it("both forms bind the identical tool input for every N", async () => {
    for (const n of LIMIT_VALUES) {
      vi.mocked(recallTool).mockClear();
      await capture(() =>
        runHumanCLI("recall", ["--namespace=limit-space-ns", "--limit", String(n)]),
      );
      const spaceCall = vi.mocked(recallTool).mock.calls[0][0];
      vi.mocked(recallTool).mockClear();
      await capture(() =>
        runHumanCLI("recall", ["--namespace=limit-space-ns", `--limit=${n}`]),
      );
      const equalsCall = vi.mocked(recallTool).mock.calls[0][0];
      expect(equalsCall).toEqual(spaceCall);
    }
  });
});

describe("QA-DUCKBRAIN-036: search --limit (one test per flag per form)", () => {
  it("SPACE form: --limit N reaches the tool as limit N for N in {1,3,7,25}", async () => {
    for (const n of LIMIT_VALUES) {
      vi.mocked(searchTool).mockClear();
      const { rejected } = await capture(() =>
        runHumanCLI("search", [
          "probe",
          "--namespace=limit-space-ns",
          "--limit",
          String(n),
        ]),
      );
      expect(rejected).toBe(false);
      expect(vi.mocked(searchTool)).toHaveBeenCalledTimes(1);
      const input = vi.mocked(searchTool).mock.calls[0][0] as { limit: number };
      expect(input.limit).toBe(n);
      expect(input.limit).not.toBe(10);
    }
  });

  it("EQUALS form: --limit=N reaches the tool as limit N for N in {1,3,7,25}", async () => {
    for (const n of LIMIT_VALUES) {
      vi.mocked(searchTool).mockClear();
      const { rejected } = await capture(() =>
        runHumanCLI("search", [
          "probe",
          "--namespace=limit-space-ns",
          `--limit=${n}`,
        ]),
      );
      expect(rejected).toBe(false);
      expect(vi.mocked(searchTool)).toHaveBeenCalledTimes(1);
      const input = vi.mocked(searchTool).mock.calls[0][0] as { limit: number };
      expect(input.limit).toBe(n);
    }
  });
});

describe("QA-DUCKBRAIN-036: out-of-range --limit is rejected with a nonzero exit", () => {
  it.each([
    ["negative (space)", ["--namespace=limit-space-ns", "--limit", "-5"]],
    ["negative (equals)", ["--namespace=limit-space-ns", "--limit=-5"]],
    ["non-numeric (space)", ["--namespace=limit-space-ns", "--limit", "abc"]],
    ["non-numeric (equals)", ["--namespace=limit-space-ns", "--limit=abc"]],
    ["dangling flag", ["--namespace=limit-space-ns", "--limit"]],
  ])("recall rejects %s", async (_label, args) => {
    const { rejected, errors } = await capture(() => runHumanCLI("recall", args));
    expect(rejected).toBe(true);
    expect(errors.join("\n")).toContain(
      "--limit must be a non-negative integer",
    );
    // Never silently pages at the default: the tool is never invoked.
    expect(vi.mocked(recallTool)).not.toHaveBeenCalled();
  });

  it.each([
    ["negative (space)", ["q", "--namespace=limit-space-ns", "--limit", "-5"]],
    ["negative (equals)", ["q", "--namespace=limit-space-ns", "--limit=-5"]],
    ["non-numeric (space)", ["q", "--namespace=limit-space-ns", "--limit", "abc"]],
    ["non-numeric (equals)", ["q", "--namespace=limit-space-ns", "--limit=abc"]],
  ])("search rejects %s", async (_label, args) => {
    const { rejected, errors } = await capture(() => runHumanCLI("search", args));
    expect(rejected).toBe(true);
    expect(errors.join("\n")).toContain(
      "--limit must be a non-negative integer",
    );
    expect(vi.mocked(searchTool)).not.toHaveBeenCalled();
  });

  it("limit=0 stays a valid explicit empty page (count-only)", async () => {
    const { rejected } = await capture(() =>
      runHumanCLI("recall", ["--namespace=limit-space-ns", "--limit=0"]),
    );
    expect(rejected).toBe(false);
    const input = vi.mocked(recallTool).mock.calls[0][0] as { limit: number };
    expect(input.limit).toBe(0);
  });
});
