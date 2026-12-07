/**
 * DOGFOOD-039 regression tests: CLI read verbs must agree on a missing
 * namespace.
 *
 * Against a nonexistent namespace, `query` used to print "columns: / rows: 0"
 * (exit 0), `recall` printed an empty successful result (exit 0), and
 * `list-keys` printed an empty key listing (exit 0) — while `search` and
 * `status` rejected the same name with a not-found error (exit 1). A typo in
 * --namespace read as "no memories" instead of "wrong namespace".
 *
 * These tests pin the parity contract, all against ONE missing namespace
 * name (`ns-typo-typo`):
 *   - query / recall / list-keys reject an explicitly-named UNKNOWN
 *     namespace BEFORE the read runs: exit non-zero, stderr names the
 *     namespace AND points at `duckbrain namespace list`, and the underlying
 *     tool is never invoked.
 *   - the stderr shape is byte-identical across the three verbs and matches
 *     `status`'s wording (search keeps its own tool-level wording but also
 *     fails loudly naming the namespace).
 *   - a namespace that EXISTS but holds zero memories still reads as an
 *     empty SUCCESSFUL result (no false not-found).
 *   - no read verb materializes a namespace directory on disk for the
 *     missing name.
 *
 * The namespaces root is isolated to a fresh empty temp dir via
 * DUCKBRAIN_NAMESPACES_PATH (BUG-037 knob, status-namespace-df2026-9 house
 * style), so "absent from the root" is deterministic regardless of what the
 * host tree happens to have on disk. recallTool / listKeysTool /
 * runReadOnlyQuery are mocked so the success paths exercise CLI wiring only;
 * the search and status baselines run their REAL command paths (they fail
 * before any store access).
 */

import { describe, it, expect, afterEach, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { runHumanCLI } from "./human";
import { recallTool } from "../mcp/tools/recall";
import { listKeysTool } from "../mcp/tools/list_keys";
import { runReadOnlyQuery } from "../duckdb/query-surface";

vi.mock("../mcp/tools/recall", async () => {
  const actual = await vi.importActual<typeof import("../mcp/tools/recall")>(
    "../mcp/tools/recall",
  );
  return {
    ...actual,
    recallTool: vi.fn(),
  };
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

vi.mock("../duckdb/query-surface", async () => {
  const actual = await vi.importActual<
    typeof import("../duckdb/query-surface")
  >("../duckdb/query-surface");
  return {
    ...actual,
    runReadOnlyQuery: vi.fn(),
  };
});

const MISSING_NS = "ns-typo-typo";
const EMPTY_NS = "dogfood039-empty-ns";

afterEach(() => {
  vi.mocked(recallTool).mockReset();
  vi.mocked(recallTool).mockResolvedValue({
    memories: [],
    count: 0,
    total: 0,
  });
  vi.mocked(listKeysTool).mockReset();
  vi.mocked(listKeysTool).mockResolvedValue({
    keys: [],
    hasMore: false,
    nextOffset: null,
    prefixes: {},
  });
  vi.mocked(runReadOnlyQuery).mockReset();
  vi.mocked(runReadOnlyQuery).mockResolvedValue({
    columns: [],
    rows: [],
    count: 0,
    truncated: false,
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
    .mockImplementation((...a: unknown[]) => {
      logs.push(a.map(String).join(" "));
    });
  const errSpy = vi
    .spyOn(console, "error")
    .mockImplementation((...a: unknown[]) => {
      errors.push(a.map(String).join(" "));
    });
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

/** Fresh empty namespaces root; returns [root, restore]. */
function isolateNamespacesRoot(): { root: string; restore: () => void } {
  const saved = process.env.DUCKBRAIN_NAMESPACES_PATH;
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "duckbrain-df039-"));
  process.env.DUCKBRAIN_NAMESPACES_PATH = root;
  return {
    root,
    restore: () => {
      if (saved === undefined) delete process.env.DUCKBRAIN_NAMESPACES_PATH;
      else process.env.DUCKBRAIN_NAMESPACES_PATH = saved;
      fs.rmSync(root, { recursive: true, force: true });
    },
  };
}

describe("DOGFOOD-039: CLI read verbs reject a missing namespace", () => {
  it("query exits non-zero, names the namespace, points at namespace list, never runs the read", async () => {
    const { root, restore } = isolateNamespacesRoot();
    try {
      const { logs, errors, rejected } = await capture(() =>
        runHumanCLI("query", [
          "SELECT count(*) FROM memories",
          `--namespace=${MISSING_NS}`,
        ]),
      );

      expect(rejected).toBe(true);
      const err = errors.join("\n");
      expect(err).toContain(`Namespace '${MISSING_NS}' does not exist`);
      expect(err).toContain("duckbrain namespace list");
      // The read must never run against the missing namespace…
      expect(vi.mocked(runReadOnlyQuery)).not.toHaveBeenCalled();
      // …and stdout stays clean (no "columns: / rows: 0" success body).
      expect(logs.join("\n")).not.toContain("rows:");
      // No namespace directory is materialized on disk by the failed read.
      expect(fs.existsSync(path.join(root, MISSING_NS))).toBe(false);
    } finally {
      restore();
    }
  });

  it("recall exits non-zero with the same message shape, never runs the read", async () => {
    const { root, restore } = isolateNamespacesRoot();
    try {
      const { logs, errors, rejected } = await capture(() =>
        runHumanCLI("recall", ["--prefix=/", `--namespace=${MISSING_NS}`]),
      );

      expect(rejected).toBe(true);
      const err = errors.join("\n");
      expect(err).toContain(`Namespace '${MISSING_NS}' does not exist`);
      expect(err).toContain("duckbrain namespace list");
      expect(vi.mocked(recallTool)).not.toHaveBeenCalled();
      // No false "empty success" body, in any era's rendering.
      expect(logs.join("\n")).not.toContain("No memories found");
      expect(logs.join("\n").trim()).not.toBe("[]");
      expect(fs.existsSync(path.join(root, MISSING_NS))).toBe(false);
    } finally {
      restore();
    }
  });

  it("list-keys exits non-zero with the same message shape, never runs the read", async () => {
    const { root, restore } = isolateNamespacesRoot();
    try {
      const { logs, errors, rejected } = await capture(() =>
        runHumanCLI("list-keys", [`--namespace=${MISSING_NS}`]),
      );

      expect(rejected).toBe(true);
      const err = errors.join("\n");
      expect(err).toContain(`Namespace '${MISSING_NS}' does not exist`);
      expect(err).toContain("duckbrain namespace list");
      expect(vi.mocked(listKeysTool)).not.toHaveBeenCalled();
      expect(logs.join("\n")).not.toContain("No keys found");
      expect(fs.existsSync(path.join(root, MISSING_NS))).toBe(false);
    } finally {
      restore();
    }
  });

  it("query / recall / list-keys emit the byte-identical not-found line", async () => {
    const { restore } = isolateNamespacesRoot();
    try {
      const lines: string[] = [];
      for (const [verb, args] of [
        ["query", ["SELECT 1", `--namespace=${MISSING_NS}`]],
        ["recall", [`--namespace=${MISSING_NS}`]],
        ["list-keys", [`--namespace=${MISSING_NS}`]],
      ] as const) {
        const { errors } = await capture(() => runHumanCLI(verb, [...args]));
        const notFound = errors.filter((e) => e.includes("does not exist"));
        expect(notFound).toHaveLength(1);
        lines.push(notFound[0]!);
      }
      expect(new Set(lines).size).toBe(1);
      expect(lines[0]).toBe(
        `Error: Namespace '${MISSING_NS}' does not exist. Run 'duckbrain namespace list' to see available namespaces.`,
      );
    } finally {
      restore();
    }
  });

  it("search baseline: the same missing name exits non-zero naming the namespace", async () => {
    const { restore } = isolateNamespacesRoot();
    try {
      const { errors, rejected } = await capture(() =>
        runHumanCLI("search", ["anything", `--namespace=${MISSING_NS}`]),
      );

      expect(rejected).toBe(true);
      expect(errors.join("\n")).toContain(
        `Namespace '${MISSING_NS}' does not exist`,
      );
    } finally {
      restore();
    }
  });

  it("status baseline: the same missing name exits non-zero with the shared message", async () => {
    const { restore } = isolateNamespacesRoot();
    try {
      const { logs, errors, rejected } = await capture(() =>
        runHumanCLI("status", [`--namespace=${MISSING_NS}`]),
      );

      expect(rejected).toBe(true);
      const err = errors.join("\n");
      expect(err).toContain(`Namespace '${MISSING_NS}' does not exist`);
      expect(err).toContain("duckbrain namespace list");
      expect(logs.join("\n")).not.toContain("Status: OK");
    } finally {
      restore();
    }
  });
});

describe("DOGFOOD-039: an existing-but-empty namespace still reads as empty success", () => {
  /** Fresh root WITH the empty namespace directory materialized. */
  function isolateWithEmptyNs(): { root: string; restore: () => void } {
    const iso = isolateNamespacesRoot();
    fs.mkdirSync(path.join(iso.root, EMPTY_NS));
    return iso;
  }

  it("recall returns an empty successful result (no false not-found)", async () => {
    const { restore } = isolateWithEmptyNs();
    try {
      const { logs, errors, rejected } = await capture(() =>
        runHumanCLI("recall", ["--prefix=/", `--namespace=${EMPTY_NS}`]),
      );

      expect(rejected).toBe(false);
      expect(errors.join("\n")).not.toContain("does not exist");
      // DOGFOOD-032: the zero-hit recall body is the machine-parseable
      // empty JSON array.
      expect(logs.join("\n").trim()).toBe("[]");
      expect(vi.mocked(recallTool)).toHaveBeenCalledTimes(1);
    } finally {
      restore();
    }
  });

  it("list-keys returns an empty successful listing (no false not-found)", async () => {
    const { restore } = isolateWithEmptyNs();
    try {
      const { logs, errors, rejected } = await capture(() =>
        runHumanCLI("list-keys", [`--namespace=${EMPTY_NS}`]),
      );

      expect(rejected).toBe(false);
      expect(errors.join("\n")).not.toContain("does not exist");
      expect(logs.join("\n")).toContain('"keys": []');
      expect(vi.mocked(listKeysTool)).toHaveBeenCalledTimes(1);
    } finally {
      restore();
    }
  });

  it("query returns an empty successful result (no false not-found)", async () => {
    const { restore } = isolateWithEmptyNs();
    try {
      const { logs, errors, rejected } = await capture(() =>
        runHumanCLI("query", [
          "SELECT count(*) FROM memories",
          `--namespace=${EMPTY_NS}`,
        ]),
      );

      expect(rejected).toBe(false);
      expect(errors.join("\n")).not.toContain("does not exist");
      expect(logs.join("\n")).toContain("rows: 0");
      expect(vi.mocked(runReadOnlyQuery)).toHaveBeenCalledTimes(1);
    } finally {
      restore();
    }
  });
});
