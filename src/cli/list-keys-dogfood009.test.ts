/**
 * DOGFOOD-009 regression tests: CLI `list-keys` plain-text tree output
 *
 * The old CLI renderer split keys on "/" without filtering empty segments, so
 * leading-slash keys ("/projects/...") produced a cryptic nested JSON object
 * with a "" root key. The CLI now reuses the REST tree builder and renders an
 * indented plain-text tree.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// Mock listKeysTool before importing the CLI
vi.mock("../mcp/tools/list_keys", () => ({
  listKeysTool: vi.fn(),
}));

import { listKeysTool } from "../mcp/tools/list_keys";
import { runHumanCLI } from "./human";
import { buildKeyTree, renderKeyTreeText } from "../utils/keyTree";

const mockedListKeysTool = vi.mocked(listKeysTool);

function mockKeys(keys: string[], hasMore: boolean = false) {
  mockedListKeysTool.mockResolvedValue({
    keys,
    hasMore,
    nextOffset: null,
    prefixes: {},
  });
}

describe("DOGFOOD-009 → SUPERSEDED BY DOGFOOD-032: CLI list-keys JSON stdout", () => {
  // SUPERSEDED (2026-12-07, DOGFOOD-032): the indented plain-text tree view of
  // the CLI is gone — `list-keys` stdout is machine-parseable JSON so read
  // verbs pipe through jq. The invariant DOGFOOD-009 protected (leading-slash
  // keys never leak an empty "" root, folder structure stays discoverable)
  // is restated on the JSON shape: the keys array keeps leading-slash
  // segments with no empty entries, and the shared tree builder the REST
  // /api/keys route uses (tested below) still folds the same arrays, so the
  // CLI and API never drift.

  let logs: string[];
  let logSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.clearAllMocks();
    logs = [];
    logSpy = vi
      .spyOn(console, "log")
      .mockImplementation((...args: unknown[]) => {
        logs.push(args.map(String).join(" "));
      });
  });

  afterEach(() => {
    logSpy.mockRestore();
  });

  it("prints the key list as JSON with leading-slash segments and no empty root", async () => {
    mockKeys([
      "/projects/duckbrain/status",
      "/projects/duckbrain/other",
      "/notes/personal",
    ]);

    await runHumanCLI("list-keys", ["--depth=3"]);

    const parsed = JSON.parse(logs.join(""));
    expect(parsed.keys).toEqual([
      "/projects/duckbrain/status",
      "/projects/duckbrain/other",
      "/notes/personal",
    ]);
    for (const key of parsed.keys) {
      expect(key).toMatch(/^\//);
      expect(key).not.toContain("//");
    }
    expect(parsed.hasMore).toBe(false);
    expect(parsed.nextOffset).toBeNull();
  });

  it("surfaces pagination as machine fields when hasMore is true", async () => {
    mockKeys(["/a", "/b"], true);

    await runHumanCLI("list-keys", []);

    const parsed = JSON.parse(logs.join(""));
    expect(parsed.keys).toEqual(["/a", "/b"]);
    expect(parsed.hasMore).toBe(true);
    // The next-page pointer of the old --offset hint is carried by the
    // nextOffset field; the JSON object always exposes it.
    expect("nextOffset" in parsed).toBe(true);
  });

  it("prints a valid JSON listing with an empty keys array for an empty key list", async () => {
    mockKeys([]);

    await runHumanCLI("list-keys", []);

    expect(JSON.parse(logs.join(""))).toEqual({
      keys: [],
      hasMore: false,
      nextOffset: null,
      prefixes: {},
    });
  });

  it("prints a valid JSON listing when keys are missing from the result", async () => {
    mockedListKeysTool.mockResolvedValue({
      hasMore: false,
      nextOffset: null,
      prefixes: {},
    } as any);

    await runHumanCLI("list-keys", []);

    const parsed = JSON.parse(logs.join(""));
    expect(parsed).toEqual({ hasMore: false, nextOffset: null, prefixes: {} });
  });
});

describe("DOGFOOD-009: shared key tree builder/renderer", () => {
  it("never creates an empty-segment node from a leading slash", () => {
    const tree = buildKeyTree(["/projects/duckbrain/status"], 10);

    expect(tree).toHaveLength(1);
    expect(tree[0].name).toBe("projects");
    expect(tree[0].path).toBe("/projects");
    expect(JSON.stringify(tree)).not.toContain('"name":""');
  });

  it("marks intermediate nodes as folders and full-depth nodes as memory", () => {
    const tree = buildKeyTree(["/projects/duckbrain/status"], 10);

    expect(tree[0].type).toBe("folder");
    const duckbrain = tree[0].children![0];
    expect(duckbrain.type).toBe("folder");
    expect(duckbrain.children![0].type).toBe("memory");
  });

  it("renderKeyTreeText returns an empty string for an empty tree", () => {
    expect(renderKeyTreeText([])).toBe("");
  });

  it("renderKeyTreeText distinguishes folders from leaves", () => {
    const tree = buildKeyTree(["/notes/personal", "/notes/work"], 10);
    const text = renderKeyTreeText(tree);

    expect(text).toBe("/notes/\n  /notes/personal\n  /notes/work");
  });
});
