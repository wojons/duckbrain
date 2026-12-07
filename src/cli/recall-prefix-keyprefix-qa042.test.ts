/**
 * QA-DUCKBRAIN-042: CLI `recall --prefix` must actually filter.
 *
 * The constructor used to hand recallTool a `{mode, prefix}` input — fields
 * RecallInputSchema does not know. Zod strips unknown keys silently, so the
 * tool received neither `key` nor `keyPrefix` and every CLI recall degraded
 * to an unfiltered namespace list (measured: 44/44 rows for
 * `--prefix=/team/roster/` where the REST route — which maps `?prefix=` onto
 * `keyPrefix` (src/http/routes/memories.ts) — and MCP return 9).
 *
 * Two layers are pinned here so a rename can never silently unfilter again:
 *
 *   Block A (mocked tool): EXACT argv→tool-input equality. The object handed
 *   to recallTool must carry the prefix under the schema-validated field
 *   name `keyPrefix`, with no `prefix`/`mode` alias anywhere in it.
 *
 *   Block B (real tool): the ACTUAL recallTool implementation is restored
 *   onto the spy (same input-object seam Block A asserts) and the CLI is run
 *   against a seeded scratch namespace under the DUCKBRAIN_NAMESPACES_PATH
 *   temp root (same pattern as the RETR-003 suite in human.test.ts): 44
 *   memories across 5 prefixes, 9 of them under /team/roster/.
 *
 * The daemon-restart leg of QA-DUCKBRAIN-042 is exercised outside vitest
 * (scratch HTTP daemon started/stopped/restarted against a scratch data dir
 * — recorded in the task evidence file). Inside the suite the equivalent
 * per-process state is the DuckDB connection cache, so Block B ALSO repeats
 * the read after closeAllConnections() — a fresh connection, exactly what a
 * restarted process would build — and must still return 9/0.
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { runHumanCLI } from "./human";
import { recallTool } from "../mcp/tools/recall";
import { closeAllConnections } from "../duckdb/connection";
import fs from "fs";
import path from "path";

// DOGFOOD-039: the CLI now rejects an explicitly-named UNKNOWN namespace
// before the read runs (the same not-found gate `status` applies, CI run
// 47945227155). Block A exercises argv→tool-input wiring with a fixture
// namespace, so stage it as a real directory under the isolated test
// namespaces root before Block A runs — Block B's beforeAll seeds it too
// late for these arms. The flag assertions below are unchanged.
beforeAll(() => {
  const root = process.env.DUCKBRAIN_NAMESPACES_PATH;
  if (!root) return;
  fs.mkdirSync(path.join(root, "qa042-prefix"), { recursive: true });
});

vi.mock("../mcp/tools/recall", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../mcp/tools/recall")>();
  return { ...actual, recallTool: vi.fn() };
});

/** Capture console.log/console.error lines for the duration of fn. */
async function capture(
  fn: () => Promise<void>,
): Promise<{ logs: string[]; errors: string[] }> {
  const logs: string[] = [];
  const errors: string[] = [];
  const logSpy = vi
    .spyOn(console, "log")
    .mockImplementation((...a: any[]) => logs.push(a.map(String).join(" ")));
  const errSpy = vi
    .spyOn(console, "error")
    .mockImplementation((...a: any[]) => errors.push(a.map(String).join(" ")));
  try {
    await fn();
  } finally {
    logSpy.mockRestore();
    errSpy.mockRestore();
  }
  return { logs, errors };
}

/** Last call's first argument, typed as the loose tool-input record. */
function lastRecallInput(): Record<string, unknown> {
  const call = vi.mocked(recallTool).mock.calls[
    vi.mocked(recallTool).mock.calls.length - 1
  ];
  return call?.[0] as Record<string, unknown>;
}

describe("QA-DUCKBRAIN-042: recall argv carries the prefix as keyPrefix", () => {
  beforeEach(() => {
    vi.mocked(recallTool).mockReset();
    vi.mocked(recallTool).mockResolvedValue({
      memories: [],
      count: 0,
      total: 0,
    });
  });

  const expected = { namespace: "qa042-prefix", limit: 100 };

  it("--prefix=/team/roster/ reaches the tool as keyPrefix (no mode/prefix alias)", async () => {
    const { logs } = await capture(() =>
      runHumanCLI("recall", [
        "--namespace=qa042-prefix",
        "--prefix=/team/roster/",
        "--limit=100",
      ]),
    );
    expect(vi.mocked(recallTool)).toHaveBeenCalledWith({
      ...expected,
      keyPrefix: "/team/roster/",
    });
    const input = lastRecallInput();
    expect(input.keyPrefix).toBe("/team/roster/");
    // Rename guard: NO legacy alias field may ride along — if the handler
    // ever regresses to a `prefix`/`mode` pair, the tool silently filters
    // nothing. Explicit (not objectContaining) so a new alias fails here.
    expect(Object.keys(input)).not.toContain("prefix");
    expect(Object.keys(input)).not.toContain("mode");
    // SUPERSEDED BY DOGFOOD-032: zero-hit recall prints the machine-parseable
    // empty JSON array, not the "No memories found" line.
    expect(logs.join("\n").trim()).toBe("[]");
  });

  it("--prefix /team/roster/ (space form) reaches the tool identically", async () => {
    const { errors } = await capture(() =>
      runHumanCLI("recall", [
        "--namespace=qa042-prefix",
        "--prefix",
        "/team/roster/",
        "--limit=100",
      ]),
    );
    expect(vi.mocked(recallTool)).toHaveBeenCalledWith({
      ...expected,
      keyPrefix: "/team/roster/",
    });
    expect(lastRecallInput().keyPrefix).toBe("/team/roster/");
    // The real prefix must never leak into a positional ("true" alias of the
    // pre-fix space-form parse) or produce a tool error.
    expect(errors.join("\n")).not.toContain("Error:");
  });

  it("no --prefix flag defaults to keyPrefix '/' (whole store), never a stripped alias", async () => {
    await capture(() =>
      runHumanCLI("recall", ["--namespace=qa042-prefix", "--limit=100"]),
    );
    expect(vi.mocked(recallTool)).toHaveBeenCalledWith({
      ...expected,
      keyPrefix: "/",
    });
  });

  it("--key=/exact targets the exact path; --contains targets contains — no prefix key emitted", async () => {
    await capture(() =>
      runHumanCLI("recall", [
        "--namespace=qa042-prefix",
        "--key=/team/roster/alice",
        "--limit=100",
      ]),
    );
    expect(vi.mocked(recallTool)).toHaveBeenCalledWith({
      ...expected,
      key: "/team/roster/alice",
    });
    const input = lastRecallInput();
    expect(Object.keys(input)).not.toContain("keyPrefix");
    expect(Object.keys(input)).not.toContain("prefix");
    expect(Object.keys(input)).not.toContain("mode");
  });
});

describe("QA-DUCKBRAIN-042: real read path — seeded 44-row scratch namespace", () => {
  const NS_ROOT = process.env.DUCKBRAIN_NAMESPACES_PATH!;
  const NS = path.join(NS_ROOT, "qa042-prefix");
  const PARTITION = path.join(NS, "concept", "2026-11");
  const JSONL = path.join(PARTITION, "current.jsonl");
  const MANIFEST = path.join(NS, "manifest.json");

  const PREFIXES: Array<[string, number]> = [
    ["/team/roster/", 9],
    ["/team/notes/", 12],
    ["/projects/alpha/", 8],
    ["/chats/whatsapp/", 10],
    ["/config/", 5],
  ];
  const TOTAL = PREFIXES.reduce((n, [, count]) => n + count, 0);
  const ROSTER_COUNT = 9;

  function row(id: string, key: string): string {
    return JSON.stringify({
      id,
      key,
      domain: "concept",
      timestamp: "2026-11-20T12:00:00.000Z",
      author: "worker@example.com",
      action: "add",
      embedding_text: `qa042 body for ${key}`,
      attributes: {},
    });
  }

  /** Keys printed by the CLI's pretty-printed memory dump (formatMemory uses
   *  JSON.stringify(x, 2), so one console.log entry can span several lines —
   *  split them before matching the `"key":` lines). */
  // SUPERSEDED BY DOGFOOD-032: recall stdout is machine-parseable — the
  // multi-result body is one JSON array (no "Found N memories" header),
  // so the tests parse the array instead of scraping lines.
  function parsedMemories(logs: string[]): { key: string }[] {
    const arr = JSON.parse(logs.join(""));
    return Array.isArray(arr) ? arr : [];
  }

  beforeAll(() => {
    const lines: string[] = [];
    for (const [prefix, count] of PREFIXES) {
      for (let i = 1; i <= count; i++) {
        lines.push(row(`${prefix.replace(/[^a-z]/g, "")}${i}`, `${prefix}item-${i}`));
      }
    }
    expect(lines.length).toBe(44);
    expect(lines.length).toBe(TOTAL);
    fs.mkdirSync(PARTITION, { recursive: true });
    fs.writeFileSync(JSONL, lines.join("\n") + "\n");
    fs.writeFileSync(
      MANIFEST,
      JSON.stringify({
        partitions: ["concept/2026-11"],
        lastUpdated: new Date().toISOString(),
      }),
    );
  });

  afterAll(async () => {
    await closeAllConnections();
    fs.rmSync(NS, { recursive: true, force: true });
  });

  it(`AC1: --prefix=/team/roster/ prints exactly ${ROSTER_COUNT} roster memories (of ${TOTAL} in store)`, async () => {
    // De-mock: put the REAL recallTool implementation behind the same spy
    // seam Block A asserts the argv object on.
    const real = await vi.importActual<typeof import("../mcp/tools/recall")>(
      "../mcp/tools/recall",
    );
    vi.mocked(recallTool).mockImplementation(real.recallTool as any);

    const { logs } = await capture(() =>
      runHumanCLI("recall", [
        `--namespace=${path.basename(NS)}`,
        "--prefix=/team/roster/",
        "--limit=100",
      ]),
    );
    const out = logs.join("\n");
    expect(out).not.toContain("Found ");
    const keys = parsedMemories(logs).map((m) => String(m.key));
    expect(keys.length).toBe(ROSTER_COUNT);
    for (const key of keys) {
      expect(key.startsWith("/team/roster/")).toBe(true);
    }
  });

  it(`AC2: --prefix=/definitely/not/here/ returns ${0} memories (zero key lines)`, async () => {
    const real = await vi.importActual<typeof import("../mcp/tools/recall")>(
      "../mcp/tools/recall",
    );
    vi.mocked(recallTool).mockImplementation(real.recallTool as any);

    const { logs } = await capture(() =>
      runHumanCLI("recall", [
        `--namespace=${path.basename(NS)}`,
        "--prefix=/definitely/not/here/",
        "--limit=100",
      ]),
    );
    expect(parsedMemories(logs)).toEqual([]);
    // SUPERSEDED BY DOGFOOD-032: zero rows print a machine-parseable empty
    // JSON array ("[]"), not the old "No memories found" line — the
    // contract IS zero, and the pipe stays valid for jq without special
    // cases.
  });

  it("AC3: after a connection restart, 9/0 hold — and the space form matches the = form", async () => {
    const real = await vi.importActual<typeof import("../mcp/tools/recall")>(
      "../mcp/tools/recall",
    );
    vi.mocked(recallTool).mockImplementation(real.recallTool as any);

    // Warm the cache, then tear down every cached DuckDB connection — the
    // in-process equivalent of restarting the daemon serving this namespace
    // (a restarted process builds a fresh connection; nothing may rely on it).
    await capture(() =>
      runHumanCLI("recall", [
        `--namespace=${path.basename(NS)}`,
        "--prefix=/team/roster/",
        "--limit=100",
      ]),
    );
    await closeAllConnections();

    // Equality form still 9.
    let { logs } = await capture(() =>
      runHumanCLI("recall", [
        `--namespace=${path.basename(NS)}`,
        "--prefix=/team/roster/",
        "--limit=100",
      ]),
    );
    expect(parsedMemories(logs)).toHaveLength(ROSTER_COUNT);
    expect(logs.join("\n")).not.toContain("Found ");

    // Space form: identical result.
    ({ logs } = await capture(() =>
      runHumanCLI("recall", [
        `--namespace=${path.basename(NS)}`,
        "--prefix",
        "/team/roster/",
        "--limit=100",
      ]),
    ));
    expect(parsedMemories(logs)).toHaveLength(ROSTER_COUNT);

    // And the miss prefix STILL returns zero after the restart.
    ({ logs } = await capture(() =>
      runHumanCLI("recall", [
        `--namespace=${path.basename(NS)}`,
        "--prefix=/definitely/not/here/",
        "--limit=100",
      ]),
    ));
    expect(parsedMemories(logs)).toHaveLength(0);
  });
});
