/**
 * CLI-FLAG-PARITY-001 — flag parser space-form parity battery.
 *
 * Defect (board row, verbatim): most verbs bind only --flag=value, so
 * documented space-form flags (`--partition 2026-09`) parse as flag=true and
 * fail with 'Partition not found: <ns>/true' — while `duckbrain tables
 * declare --column id=integer` accepts the space form. The shared binder is
 * parseArgs in src/cli/human.ts (splits on "=" only); verbs opted into
 * normalizeSpaceFormFlags (remember/recall/search/forget/update/status) were
 * already parity-complete, the rest were not.
 *
 * PROOF obligation: this file drives EVERY flag-taking verb with BOTH forms
 * (--flag=value and --flag value) and asserts identical parsed values.
 * Verbs/flags that legitimately accept only one form are listed explicitly in
 * ONE_FORM_VERBS / BOOLEAN_FLAGS below, each with a reason.
 *
 * RED-before-fix evidence (run against the pre-fix tree, this file failed):
 *   - squash --segments --partition <abs>   → 'Partition not found: <ns>/true'
 *   - squash --partition person/2025-01     → squashTool input.partition === "true"
 *   - list-keys --namespace default ...     → input.namespace === "true"
 *   - search "q" --limit 20                 → limit fell back to 10
 *   - recall --after 2026-08-10             → 'Invalid ISO-8601' on value "true"
 *   - forget <id> --reason obsolete         → reason === "true"
 *   - ssh-test --host user@h                → printed 'Host: true'
 *   - ssh-connect --host user@h             → connectToRemote({host: "true"})
 *   - servers add --name p --host user@h    → server named "true"
 *   - namespace delete-disk --requested-by  → requestedBy === "true"
 *   - query "SELECT 1" --limit 5            → '✗ --limit must be a non-negative
 *                                             integer (got 'true')'
 *   - recall-metrics --from 2026-01-01      → from fell back to the default window
 * The remember/update/status/token/consolidate/distill-sessions/tables/
 * embeddings/search-index cases are no-regression guards: those verbs were
 * already parity-complete and must stay identical across forms.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import fs from "fs";
import os from "os";
import path from "path";

// ---------------------------------------------------------------------------
// Mocks — the CLI's only write/query paths are the tools, so capturing the
// tool call args proves what the parser bound. Same pattern as
// remember-space-form-clifix002.test.ts / recall-space-form-dogfood027.test.ts.
// ---------------------------------------------------------------------------

vi.mock("../mcp/tools/remember", () => ({
  rememberTool: vi.fn(),
}));
vi.mock("../mcp/tools/recall", async () => {
  const actual = await vi.importActual<typeof import("../mcp/tools/recall")>(
    "../mcp/tools/recall",
  );
  return { ...actual, recallTool: vi.fn() };
});
vi.mock("../git/asof", async () => {
  const actual =
    await vi.importActual<typeof import("../git/asof")>("../git/asof");
  return { ...actual, resolveAsOfRef: vi.fn() };
});
vi.mock("../mcp/tools/search", async () => {
  const actual = await vi.importActual<typeof import("../mcp/tools/search")>(
    "../mcp/tools/search",
  );
  return { ...actual, searchTool: vi.fn() };
});
vi.mock("../mcp/tools/list_keys", async () => {
  const actual = await vi.importActual<
    typeof import("../mcp/tools/list_keys")
  >("../mcp/tools/list_keys");
  return { ...actual, listKeysTool: vi.fn() };
});
vi.mock("../mcp/tools/forget", async () => {
  const actual = await vi.importActual<typeof import("../mcp/tools/forget")>(
    "../mcp/tools/forget",
  );
  return { ...actual, forgetTool: vi.fn() };
});
vi.mock("../mcp/tools/update", async () => {
  const actual = await vi.importActual<typeof import("../mcp/tools/update")>(
    "../mcp/tools/update",
  );
  return { ...actual, updateMemoryRecord: vi.fn() };
});
vi.mock("../mcp/tools/squash", async () => {
  const actual = await vi.importActual<typeof import("../mcp/tools/squash")>(
    "../mcp/tools/squash",
  );
  return { ...actual, squashTool: vi.fn(), getCompactionStatsTool: vi.fn() };
});
vi.mock("../storage/segment-consolidation", async () => {
  const actual = await vi.importActual<
    typeof import("../storage/segment-consolidation")
  >("../storage/segment-consolidation");
  return { ...actual, executeSegmentConsolidation: vi.fn() };
});
vi.mock("../ssh/client", () => ({
  connectToRemote: vi.fn(),
  checkRemoteInstall: vi.fn(),
  installRemote: vi.fn(),
}));
vi.mock("../ssh/tunnel", () => ({
  createTunnel: vi.fn(),
  listTunnels: vi.fn(() => []),
}));
vi.mock("../namespaces/lifecycle", () => ({
  deleteNamespaceFromDisk: vi.fn(),
}));
vi.mock("../duckdb/query-surface", async () => {
  const actual = await vi.importActual<
    typeof import("../duckdb/query-surface")
  >("../duckdb/query-surface");
  return { ...actual, runReadOnlyQuery: vi.fn() };
});
vi.mock("../metrics/recall", async () => {
  const actual = await vi.importActual<typeof import("../metrics/recall")>(
    "../metrics/recall",
  );
  return {
    ...actual,
    rollupRecallMetrics: vi.fn(() => []),
    checkRecallAlerts: vi.fn(() => []),
    defaultRecallMetricsDates: vi.fn(() => ({
      from: "2026-06-01",
      to: "2026-06-07",
    })),
    resolveRecallMetricsPaths: vi.fn((counterFile?: string) => ({
      counterFile: counterFile ?? "/tmp/parity-counter",
      healthFile: "/tmp/parity-health",
    })),
  };
});

// serversCommand persists under os.homedir() — redirect HOME-relative writes
// to a scratch dir so the real ~/.duckbrain is never touched. vi.hoisted
// because the vi.mock factory below is hoisted above module-level consts.
const SCRATCH_HOME = vi.hoisted(() => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const fs = require("fs") as typeof import("fs");
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const os = require("os") as typeof import("os");
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const path = require("path") as typeof import("path");
  return fs.mkdtempSync(path.join(os.tmpdir(), "cli-flag-parity-home-"));
});
vi.mock("os", async () => {
  const actual = await vi.importActual<typeof import("os")>("os");
  const mocked = { ...actual, homedir: () => SCRATCH_HOME };
  return { ...mocked, default: mocked };
});

import { runHumanCLI } from "./human";
import { rememberTool } from "../mcp/tools/remember";
import type { z } from "zod";
import { recallTool, RecallInputSchema } from "../mcp/tools/recall";
import { searchTool } from "../mcp/tools/search";
import { listKeysTool } from "../mcp/tools/list_keys";
import { forgetTool } from "../mcp/tools/forget";
import { updateMemoryRecord } from "../mcp/tools/update";
import { squashTool } from "../mcp/tools/squash";
import { executeSegmentConsolidation } from "../storage/segment-consolidation";
import { connectToRemote } from "../ssh/client";
import { deleteNamespaceFromDisk } from "../namespaces/lifecycle";
import { runReadOnlyQuery } from "../duckdb/query-surface";
import { rollupRecallMetrics } from "../metrics/recall";
import { parseConsolidateArgs } from "./consolidate";
import { parseDistillerArgs } from "./session-distiller";
import { parseArgs as parseEmbeddingsArgs } from "./embeddings";
import { parseArgs as parseSearchIndexArgs } from "./search-index";
import { runTablesCli } from "./tables";
import { main as fabricRetentionMain } from "./fabric-retention";

// ---------------------------------------------------------------------------
// Harness
// ---------------------------------------------------------------------------

/** Capture console output and whether the command bailed via process.exit. */
async function capture(
  fn: () => Promise<void> | void,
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

/** Drive a human-CLI verb with both flag spellings; return both captured runs. */
async function driveBothForms(
  command: string,
  equalsArgs: string[],
  spaceArgs: string[],
): Promise<{
  eq: { logs: string[]; errors: string[]; rejected: boolean };
  sp: { logs: string[]; errors: string[]; rejected: boolean };
}> {
  const eq = await capture(() => runHumanCLI(command, equalsArgs));
  const sp = await capture(() => runHumanCLI(command, spaceArgs));
  return { eq, sp };
}

/** Run `token` (it reports failure via process.exitCode, not process.exit). */
async function runToken(
  args: string[],
): Promise<{ exitCode: number | undefined; logs: string[]; errors: string[] }> {
  const prevExitCode = process.exitCode;
  process.exitCode = undefined;
  const { logs, errors } = await capture(() => runHumanCLI("token", args));
  const exitCode = process.exitCode;
  process.exitCode = prevExitCode;
  return { exitCode, logs, errors };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(rememberTool).mockResolvedValue({ success: true, id: "m-parity" });
  vi.mocked(recallTool).mockResolvedValue({ memories: [], count: 0, total: 0 });
  vi.mocked(searchTool).mockResolvedValue({ memories: [], total: 0 } as never);
  vi.mocked(listKeysTool).mockResolvedValue({ keys: [], hasMore: false } as never);
  vi.mocked(forgetTool).mockResolvedValue({ success: true } as never);
  vi.mocked(updateMemoryRecord).mockResolvedValue({
    success: true,
    id: "u1",
    key: "/k",
    domain: "concept",
    content: "new body",
    attributes: { a: 1 },
    author: "tester",
    namespace: "default",
  } as never);
  vi.mocked(squashTool).mockResolvedValue({
    success: true,
    message: "squash ok",
    stats: {},
  } as never);
  vi.mocked(executeSegmentConsolidation).mockReturnValue({
    plan: {
      merges: [],
      splits: [],
      unplaceable: [],
      writtenFiles: [],
      removedFiles: [],
    },
    stats: {
      segmentsBefore: 1,
      segmentsAfter: 1,
      recordsBefore: 0,
      recordsAfter: 0,
      bytesBefore: 0,
      bytesAfter: 0,
    },
    written: [],
    removed: [],
  } as never);
  vi.mocked(connectToRemote).mockResolvedValue(false);
  vi.mocked(deleteNamespaceFromDisk).mockReturnValue({
    success: true,
    path: "/tmp/parity-ns",
    manifestPruned: false,
    s3Preserved: undefined,
  } as never);
  vi.mocked(runReadOnlyQuery).mockResolvedValue({
    columns: ["n"],
    rows: [{ n: 1 }],
    count: 1,
    truncated: false,
  } as never);
});

afterEach(() => {
  vi.restoreAllMocks();
});

// ---------------------------------------------------------------------------
// THE DEFECT — squash --partition (board-row reproduction)
// ---------------------------------------------------------------------------

describe("CLI-FLAG-PARITY-001: squash --partition binds both forms", () => {
  const partitionDir = fs.mkdtempSync(
    path.join(os.tmpdir(), "cli-flag-parity-partition-"),
  );

  it("DEFECT REPRO: --segments --partition <value> (space form) binds the value, never 'true'", async () => {
    // Pre-fix this parsed partition="true" and died with
    // 'Partition not found: <ns>/true' (the board-row reproduction).
    const { eq, sp } = await driveBothForms(
      "squash",
      ["--segments", `--partition=${partitionDir}`, "--dry-run"],
      ["--segments", "--partition", partitionDir, "--dry-run"],
    );

    expect(sp.rejected).toBe(false);
    expect(sp.errors.join("\n")).not.toContain("Partition not found");
    expect(sp.errors.join("\n")).not.toContain("/true");
    // Identical downstream call for both spellings.
    expect(vi.mocked(executeSegmentConsolidation).mock.calls.length).toBe(2);
    const [eqCall, spCall] = vi.mocked(executeSegmentConsolidation).mock.calls;
    expect(spCall).toEqual(eqCall);
    expect(spCall[0]).toBe(partitionDir);
    expect(spCall[1]).toEqual({ dryRun: true });
    expect(eq.logs.join("\n")).toBe(sp.logs.join("\n"));
  });

  it("squashTool path: --partition <id> (space form) reaches the tool identically", async () => {
    const { eq, sp } = await driveBothForms(
      "squash",
      ["--partition=person/2025-01", "--dry-run"],
      ["--partition", "person/2025-01", "--dry-run"],
    );

    expect(vi.mocked(squashTool).mock.calls.length).toBe(2);
    const [eqCall, spCall] = vi.mocked(squashTool).mock.calls;
    expect(spCall).toEqual(eqCall);
    expect(spCall[0]).toEqual({
      dryRun: true,
      confirm: false,
      aggressive: false,
      partition: "person/2025-01",
    });
    expect(eq.rejected).toBe(sp.rejected);
  });

  it("a dangling --partition fails loudly and never resolves the 'true' sentinel", async () => {
    const { errors, rejected } = await capture(() =>
      runHumanCLI("squash", ["--segments", "--partition"]),
    );
    expect(rejected).toBe(true);
    expect(errors.join("\n")).toContain("--partition requires a value");
    expect(errors.join("\n")).not.toContain("Partition not found");
    expect(vi.mocked(executeSegmentConsolidation)).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// S3-READ-AMPLIFICATION-001 — squash --namespace must forward to the tool.
// Defect: squashCommand built the tool input with dryRun/confirm/aggressive/
// partition only, so `squash --partition=config/2026-08 --namespace=coding-hermes`
// silently resolved the partition under the config DEFAULT namespace
// (memory-fabric) — wrong-target targeting on a destructive verb.
// ---------------------------------------------------------------------------

describe("CLI-FLAG-PARITY-001: squash --namespace forwards to the tool", () => {
  it("DEFECT REPRO: --namespace=<name> reaches the tool, not the config default namespace", async () => {
    const { eq, sp } = await driveBothForms(
      "squash",
      ["--partition=config/2026-08", "--namespace=coding-hermes", "--dry-run"],
      [
        "--partition",
        "config/2026-08",
        "--namespace",
        "coding-hermes",
        "--dry-run",
      ],
    );

    expect(vi.mocked(squashTool).mock.calls.length).toBe(2);
    const [eqCall, spCall] = vi.mocked(squashTool).mock.calls;
    expect(spCall).toEqual(eqCall);
    // The namespace the operator named must be in the tool input — this is
    // exactly what squashTool resolves the partition path under.
    expect(spCall[0]).toEqual({
      dryRun: true,
      confirm: false,
      aggressive: false,
      partition: "config/2026-08",
      namespace: "coding-hermes",
    });
    expect((spCall[0] as Record<string, unknown>).namespace).toBe(
      "coding-hermes",
    );
    expect((spCall[0] as Record<string, unknown>).namespace).not.toBe(
      "memory-fabric",
    );
    expect(eq.rejected).toBe(sp.rejected);
  });

  it("a dangling --namespace fails loudly and never resolves the 'true' sentinel", async () => {
    const { errors, rejected } = await capture(() =>
      runHumanCLI("squash", ["--namespace"]),
    );
    expect(rejected).toBe(true);
    expect(errors.join("\n")).toContain("--namespace requires a value");
    expect(errors.join("\n")).not.toContain("Partition not found");
    expect(vi.mocked(squashTool)).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// PARITY — every other flag-taking verb through the shared binder
// ---------------------------------------------------------------------------

describe("CLI-FLAG-PARITY-001: every flag-taking verb binds both forms identically", () => {
  it("remember: --domain/--content (guards CLI-FIX-002)", async () => {
    const { eq, sp } = await driveBothForms(
      "remember",
      ["/k", "--domain=concept", "--content=body"],
      ["/k", "--domain", "concept", "--content", "body"],
    );
    expect(vi.mocked(rememberTool).mock.calls.length).toBe(2);
    const [eqCall, spCall] = vi.mocked(rememberTool).mock.calls;
    expect(spCall).toEqual(eqCall);
    expect(spCall[0]).toEqual({
      key: "/k",
      domain: "concept",
      attributes: {},
      embedding_text: "body",
      namespace: "default",
    });
    expect(eq.rejected).toBe(sp.rejected);
  });

  it("recall: --after/--before/--limit (time range + limit)", async () => {
    const { sp } = await driveBothForms(
      "recall",
      ["--after=2026-08-10", "--before=2026-08-12", "--limit=7"],
      ["--after", "2026-08-10", "--before", "2026-08-12", "--limit", "7"],
    );
    expect(sp.rejected).toBe(false);
    expect(vi.mocked(recallTool).mock.calls.length).toBe(2);
    const [eqCall, spCall] = vi.mocked(recallTool).mock.calls;
    expect(spCall).toEqual(eqCall);
    const recallInput = spCall[0] as z.infer<typeof RecallInputSchema>;
    expect(spCall[0]).toMatchObject({
      namespace: "default",
      limit: 7,
      keyPrefix: "/",
    });
    expect(String(recallInput.after)).toContain("2026-08-10");
    expect(String(recallInput.before)).toContain("2026-08-12");
  });

  it.each([
    ["--key", "/team/roster", "key"],
    ["--domain", "concept", "domain"],
    ["--query", "semantic text", "query"],
    ["--contains", "keyword", "contains"],
  ] as const)("recall: %s (space form) binds the value", (flag, value, field) => {
    return (async () => {
      const eq = await capture(() =>
        runHumanCLI("recall", [`${flag}=${value}`]),
      );
      const sp = await capture(() => runHumanCLI("recall", [flag, value]));
      expect(vi.mocked(recallTool).mock.calls.length).toBe(2);
      const [eqCall, spCall] = vi.mocked(recallTool).mock.calls;
      expect(spCall).toEqual(eqCall);
      const recallInput = spCall[0] as z.infer<typeof RecallInputSchema>;
      expect(recallInput[field]).toBe(value);
      expect(recallInput[field]).not.toBe("true");
      expect(eq.rejected).toBe(sp.rejected);
    })();
  });

  it("search: --limit (space form) reaches the tool", async () => {
    const { eq, sp } = await driveBothForms(
      "search",
      ["GAP-020", "--namespace=default", "--limit=20"],
      ["GAP-020", "--namespace", "default", "--limit", "20"],
    );
    expect(vi.mocked(searchTool).mock.calls.length).toBe(2);
    const [eqCall, spCall] = vi.mocked(searchTool).mock.calls;
    expect(spCall).toEqual(eqCall);
    expect(spCall[0]).toEqual({
      query: "GAP-020",
      namespace: "default",
      limit: 20,
    });
    expect(eq.rejected).toBe(sp.rejected);
  });

  it("list-keys: all six value flags bind both forms", async () => {
    const { eq, sp } = await driveBothForms(
      "list-keys",
      [
        "--namespace=default",
        "--limit=5",
        "--offset=10",
        "--prefix=/team/",
        "--depth=3",
        "--regex=^/a",
      ],
      [
        "--namespace",
        "default",
        "--limit",
        "5",
        "--offset",
        "10",
        "--prefix",
        "/team/",
        "--depth",
        "3",
        "--regex",
        "^/a",
      ],
    );
    expect(vi.mocked(listKeysTool).mock.calls.length).toBe(2);
    const [eqCall, spCall] = vi.mocked(listKeysTool).mock.calls;
    expect(spCall).toEqual(eqCall);
    expect(spCall[0]).toEqual({
      namespace: "default",
      limit: 5,
      offset: 10,
      prefix: "/team/",
      // QA-DUCKBRAIN-043: --depth must reach the tool under the schema's
      // field name (`maxDepth`) — `depth` was silently stripped by zod.
      maxDepth: 3,
      regex: "^/a",
    });
    expect(eq.rejected).toBe(sp.rejected);
  });

  it("forget: --reason (space form) reaches the tool", async () => {
    const { eq, sp } = await driveBothForms(
      "forget",
      ["abc-123", "--namespace=default", "--reason=obsolete"],
      ["abc-123", "--namespace", "default", "--reason", "obsolete"],
    );
    expect(vi.mocked(forgetTool).mock.calls.length).toBe(2);
    const [eqCall, spCall] = vi.mocked(forgetTool).mock.calls;
    expect(spCall).toEqual(eqCall);
    expect(spCall[0]).toEqual({
      id: "abc-123",
      namespace: "default",
      reason: "obsolete",
    });
    expect(eq.rejected).toBe(sp.rejected);
  });

  it("update: --content/--attr (guards MEMORY-UPDATE-PARITY-001)", async () => {
    const { eq, sp } = await driveBothForms(
      "update",
      ["u1", '--content=new body', '--attr={"a":1}'],
      ["u1", "--content", "new body", "--attr", '{"a":1}'],
    );
    expect(vi.mocked(updateMemoryRecord).mock.calls.length).toBe(2);
    const [eqCall, spCall] = vi.mocked(updateMemoryRecord).mock.calls;
    expect(spCall).toEqual(eqCall);
    expect(spCall[0]).toEqual({
      id: "u1",
      content: "new body",
      attributes: { a: 1 },
    });
    expect(eq.rejected).toBe(sp.rejected);
  });

  it("status: --namespace selects the same namespace in both forms (guards DF-2026-9)", async () => {
    const nsRoot = process.env.DUCKBRAIN_NAMESPACES_PATH!;
    fs.mkdirSync(path.join(nsRoot, "parity-status-ns"), { recursive: true });
    const { eq, sp } = await driveBothForms(
      "status",
      ["--namespace=parity-status-ns"],
      ["--namespace", "parity-status-ns"],
    );
    expect(eq.rejected).toBe(false);
    expect(sp.rejected).toBe(false);
    expect(sp.logs.join("\n")).toBe(eq.logs.join("\n"));
    expect(sp.logs.join("\n")).toContain("Namespace: parity-status-ns");
    expect(sp.logs.join("\n")).toContain("Status: OK");
  });

  it("token: --role binds the value in both forms (fatal-before-mint path)", async () => {
    const eq = await runToken(["--role=bogus-role"]);
    const sp = await runToken(["--role", "bogus-role"]);
    expect(eq.exitCode).toBe(1);
    expect(sp.exitCode).toBe(eq.exitCode);
    expect(sp.errors.join("\n")).toBe(eq.errors.join("\n"));
    expect(sp.errors.join("\n")).toContain("Unknown role: bogus-role");
  });

  it("token: --name binds the value in both forms (reserved-name refusal)", async () => {
    const eq = await runToken(["--name=true"]);
    const sp = await runToken(["--name", "true"]);
    expect(eq.exitCode).toBe(2);
    expect(sp.exitCode).toBe(eq.exitCode);
    expect(sp.errors.join("\n")).toBe(eq.errors.join("\n"));
    expect(sp.errors.join("\n")).toContain("Refusing to name a token");
  });

  it("ssh-test: --host prints the same host in both forms", async () => {
    const { eq, sp } = await driveBothForms(
      "ssh-test",
      ["--host=user@example.com"],
      ["--host", "user@example.com"],
    );
    expect(eq.rejected).toBe(false);
    expect(sp.rejected).toBe(false);
    expect(sp.logs.join("\n")).toBe(eq.logs.join("\n"));
    expect(sp.logs.join("\n")).toContain("Host: user@example.com");
  });

  it("ssh-connect: --host/--identity-file/--port bind identically", async () => {
    const { eq, sp } = await driveBothForms(
      "ssh-connect",
      [
        "--host=user@example.com",
        "--name=prod",
        "--identity-file=/tmp/id_parity",
        "--port=2222",
      ],
      [
        "--host",
        "user@example.com",
        "--name",
        "prod",
        "--identity-file",
        "/tmp/id_parity",
        "--port",
        "2222",
      ],
    );
    expect(vi.mocked(connectToRemote).mock.calls.length).toBe(2);
    const [eqCall, spCall] = vi.mocked(connectToRemote).mock.calls;
    expect(spCall).toEqual(eqCall);
    expect(spCall[0]).toEqual({
      host: "user@example.com",
      identityFile: "/tmp/id_parity",
      port: 2222,
    });
    expect(sp.logs.join("\n")).toBe(eq.logs.join("\n"));
    expect(sp.logs.join("\n")).toContain("Name: prod");
  });

  it("servers: add --name/--host bind identically (store + stdout)", async () => {
    const { eq, sp } = await driveBothForms(
      "servers",
      ["add", "--name=prod-eq", "--host=user@example.com"],
      ["add", "--name", "prod-sp", "--host", "user@example.com"],
    );
    expect(eq.rejected).toBe(false);
    expect(sp.rejected).toBe(false);
    const serversFile = path.join(SCRATCH_HOME, ".duckbrain", "servers.json");
    const stored = JSON.parse(fs.readFileSync(serversFile, "utf8"));
    expect(stored["prod-eq"].host).toBe("user@example.com");
    expect(stored["prod-sp"].host).toBe("user@example.com");
    // Same shape of confirmation line modulo the (intentionally different) name.
    expect(eq.logs.join("\n")).toContain("✓ Added server 'prod-eq' -> user@example.com");
    expect(sp.logs.join("\n")).toContain("✓ Added server 'prod-sp' -> user@example.com");
  });

  it("namespace delete-disk: --requested-by/--reason bind identically", async () => {
    const { eq, sp } = await driveBothForms(
      "namespace",
      [
        "delete-disk",
        "parity-ns",
        "--force",
        "--requested-by=bane",
        "--reason=cleanup",
      ],
      [
        "delete-disk",
        "parity-ns",
        "--force",
        "--requested-by",
        "bane",
        "--reason",
        "cleanup",
      ],
    );
    expect(eq.rejected).toBe(false);
    expect(sp.rejected).toBe(false);
    expect(vi.mocked(deleteNamespaceFromDisk).mock.calls.length).toBe(2);
    const [eqCall, spCall] = vi.mocked(deleteNamespaceFromDisk).mock.calls;
    expect(spCall).toEqual(eqCall);
    expect(spCall[1]).toEqual({
      confirm: true,
      requestedBy: "bane",
      reason: "cleanup",
    });
  });

  it("query: --limit (space form) reaches the read-only surface", async () => {
    const { eq, sp } = await driveBothForms(
      "query",
      ["SELECT 1", "--namespace=default", "--limit=5"],
      ["SELECT 1", "--namespace", "default", "--limit", "5"],
    );
    expect(sp.rejected).toBe(false);
    expect(vi.mocked(runReadOnlyQuery).mock.calls.length).toBe(2);
    const [eqCall, spCall] = vi.mocked(runReadOnlyQuery).mock.calls;
    expect(spCall).toEqual(eqCall);
    expect(spCall[1]).toBe("SELECT 1");
    expect(spCall[2]).toBe(5);
    expect(eq.logs.join("\n")).toBe(sp.logs.join("\n"));
  });

  it("recall-metrics: --from/--to/--counter/--health/--alerts bind identically", async () => {
    const { eq, sp } = await driveBothForms(
      "recall-metrics",
      [
        "rollup",
        "--from=2026-01-01",
        "--to=2026-01-31",
        "--counter=/tmp/c1",
        "--health=/tmp/h1",
        "--alerts=/tmp/a1",
      ],
      [
        "rollup",
        "--from",
        "2026-01-01",
        "--to",
        "2026-01-31",
        "--counter",
        "/tmp/c1",
        "--health",
        "/tmp/h1",
        "--alerts",
        "/tmp/a1",
      ],
    );
    expect(eq.rejected).toBe(false);
    expect(sp.rejected).toBe(false);
    expect(vi.mocked(rollupRecallMetrics).mock.calls.length).toBe(2);
    const [eqCall, spCall] = vi.mocked(rollupRecallMetrics).mock.calls;
    expect(spCall).toEqual(eqCall);
    expect(spCall[0]).toMatchObject({
      from: "2026-01-01",
      to: "2026-01-31",
      counterFile: "/tmp/c1",
      healthFile: "/tmp/h1",
    });
  });

  it("consolidate: --date/--digest-content (guards the existing normalizer)", () => {
    const eq = parseConsolidateArgs([
      "--date=2026-01-05",
      "--digest-content=hello world",
      "--write-digest",
    ]);
    const sp = parseConsolidateArgs([
      "--date",
      "2026-01-05",
      "--digest-content",
      "hello world",
      "--write-digest",
    ]);
    expect(sp).toEqual(eq);
    expect(sp).toEqual({
      writeDigest: true,
      help: false,
      date: "2026-01-05",
      digestContent: "hello world",
    });
  });

  it("distill-sessions: --state-db/--window-hours/--namespace bind identically", () => {
    const eq = parseDistillerArgs([
      "--state-db=/tmp/state.db",
      "--window-hours=12",
      "--namespace=hermes-telemetry",
      "--dry-run",
    ]);
    const sp = parseDistillerArgs([
      "--state-db",
      "/tmp/state.db",
      "--window-hours",
      "12",
      "--namespace",
      "hermes-telemetry",
      "--dry-run",
    ]);
    expect(sp).toEqual(eq);
    expect(sp).toMatchObject({
      stateDbPath: "/tmp/state.db",
      windowHours: 12,
      namespace: "hermes-telemetry",
      dryRun: true,
    });
  });

  it("tables declare: --column/--primary (the board row's working contrast case)", async () => {
    const nsRoot = process.env.DUCKBRAIN_NAMESPACES_PATH!;
    const { logs: eqLogs } = await capture(() =>
      runTablesCli([
        "declare",
        "parity-eq",
        "widgets",
        "--column",
        "id=integer",
        "--column",
        "name=varchar",
        "--primary",
        "id",
      ]).then((code) => {
        expect(code).toBe(0);
      }),
    );
    const { logs: spLogs } = await capture(() =>
      runTablesCli([
        "declare",
        "parity-sp",
        "widgets",
        "--column=id=integer",
        "--column=name=varchar",
        "--primary=id",
      ]).then((code) => {
        expect(code).toBe(0);
      }),
    );
    const eqSchema = JSON.parse(
      fs.readFileSync(path.join(nsRoot, "parity-eq", "schema.json"), "utf8"),
    );
    const spSchema = JSON.parse(
      fs.readFileSync(path.join(nsRoot, "parity-sp", "schema.json"), "utf8"),
    );
    expect(spSchema.tables.widgets).toEqual(eqSchema.tables.widgets);
    expect(spLogs.join("\n").replaceAll("parity-sp", "NS")).toBe(
      eqLogs.join("\n").replaceAll("parity-eq", "NS"),
    );
  });

  it("embeddings: --namespace/--concurrency/--log bind identically", () => {
    const eq = parseEmbeddingsArgs([
      "rebuild",
      "--namespace=ns1",
      "--concurrency=4",
      "--log=/tmp/e.log",
    ]);
    const sp = parseEmbeddingsArgs([
      "rebuild",
      "--namespace",
      "ns1",
      "--concurrency",
      "4",
      "--log",
      "/tmp/e.log",
    ]);
    expect(sp).toEqual(eq);
    expect(sp).toEqual({
      action: "rebuild",
      namespace: "ns1",
      concurrency: 4,
      log: "/tmp/e.log",
    });
  });

  it("search-index: --namespace/--log bind identically", () => {
    const eq = parseSearchIndexArgs([
      "rebuild",
      "--namespace=ns1",
      "--log=/tmp/s.log",
    ]);
    const sp = parseSearchIndexArgs([
      "rebuild",
      "--namespace",
      "ns1",
      "--log",
      "/tmp/s.log",
    ]);
    expect(sp).toEqual(eq);
    expect(sp).toEqual({ action: "rebuild", namespace: "ns1", log: "/tmp/s.log" });
  });
});

// ---------------------------------------------------------------------------
// BOOLEAN FLAGS — space form must NOT swallow the next token. These flags are
// deliberately absent from every normalize list; each entry names why.
// ---------------------------------------------------------------------------

const BOOLEAN_FLAGS: Array<{ verb: string; flag: string; reason: string }> = [
  { verb: "remember", flag: "--wait", reason: "boolean commit-wait toggle; a following token is never its value (guarded by CLI-FIX-002 AC-4)" },
  { verb: "recall", flag: "--historical", reason: "boolean view selector; must not consume the next flag" },
  { verb: "search", flag: "--all-namespaces", reason: "boolean union toggle; must not consume the next flag" },
  { verb: "squash", flag: "--stats", reason: "boolean mode selector" },
  { verb: "squash", flag: "--dry-run", reason: "boolean preview toggle" },
  { verb: "squash", flag: "--aggressive", reason: "boolean compaction toggle" },
  { verb: "squash", flag: "--segments", reason: "boolean mode selector" },
  { verb: "token", flag: "--json", reason: "boolean output toggle" },
  { verb: "token", flag: "--replace", reason: "boolean rotation confirm" },
  { verb: "token", flag: "--fabric-writer", reason: "boolean preset selector" },
  { verb: "namespace", flag: "--default", reason: "boolean create toggle" },
  { verb: "namespace", flag: "--apply", reason: "boolean prune confirm" },
  { verb: "namespace", flag: "--yes", reason: "boolean clear-s3 confirm" },
  { verb: "namespace", flag: "--dry-run", reason: "boolean preview toggle" },
  { verb: "namespace", flag: "--force", reason: "boolean delete gate" },
  { verb: "namespace", flag: "--purge", reason: "boolean legacy alias gate" },
  { verb: "namespace", flag: "--residue", reason: "boolean prune filter" },
  { verb: "consolidate", flag: "--write-digest", reason: "boolean POST toggle" },
  { verb: "distill-sessions", flag: "--dry-run", reason: "boolean preview toggle" },
  { verb: "embeddings", flag: "--force", reason: "boolean rebuild toggle" },
  { verb: "embeddings", flag: "--detached", reason: "boolean spawn toggle" },
  { verb: "search-index", flag: "--detached", reason: "boolean spawn toggle" },
  { verb: "search-index", flag: "--all", reason: "boolean rebuild-all selector" },
  { verb: "search-index", flag: "--yes", reason: "boolean confirm" },
  { verb: "tables", flag: "--legacy", reason: "boolean declaration-format toggle" },
  { verb: "tables", flag: "--force", reason: "boolean overwrite confirm" },
  { verb: "memory demote", flag: "--apply", reason: "boolean write confirm (dedicated parser in bin/duckbrain.ts)" },
  { verb: "fabric-retention", flag: "--apply", reason: "boolean mutation confirm (dedicated strict parser)" },
  { verb: "fabric-retention", flag: "--json", reason: "boolean output toggle (dedicated strict parser)" },
  { verb: "fabric-retention", flag: "--gc", reason: "boolean GC planner toggle (dedicated strict parser)" },
];

describe("CLI-FLAG-PARITY-001: boolean flags never swallow the next token", () => {
  it("inventory: every boolean flag is listed with a reason", () => {
    for (const entry of BOOLEAN_FLAGS) {
      expect(entry.reason.length).toBeGreaterThan(10);
    }
    // No value flag may appear in the boolean list (double-classification guard).
    const booleanKeys = new Set(BOOLEAN_FLAGS.map((b) => `${b.verb} ${b.flag}`));
    expect(booleanKeys.has("squash --partition")).toBe(false);
    expect(booleanKeys.has("search --limit")).toBe(false);
    expect(booleanKeys.has("recall --after")).toBe(false);
  });

  it("squash: --dry-run before a space-form --partition binds both correctly", async () => {
    await capture(() =>
      runHumanCLI("squash", ["--dry-run", "--partition", "person/2025-01"]),
    );
    expect(vi.mocked(squashTool)).toHaveBeenCalledWith({
      dryRun: true,
      confirm: false,
      aggressive: false,
      partition: "person/2025-01",
    });
  });

  it("recall: --historical stays boolean and --limit still binds", async () => {
    await capture(() => runHumanCLI("recall", ["--historical", "--limit", "3"]));
    expect(vi.mocked(recallTool)).toHaveBeenCalledWith(
      expect.objectContaining({ historical: true, limit: 3 }),
    );
  });

  it("search: --all-namespaces stays boolean and --limit still binds", async () => {
    await capture(() =>
      runHumanCLI("search", ["q", "--all-namespaces", "--limit", "3"]),
    );
    expect(vi.mocked(searchTool)).toHaveBeenCalledWith({
      query: "q",
      limit: 3,
      allNamespaces: true,
    });
  });

  it("token: --replace stays boolean and --role still binds", async () => {
    const { errors } = await runToken(["--replace", "--role", "bogus-role"]);
    expect(errors.join("\n")).toContain("Unknown role: bogus-role");
  });

  it("parser-level booleans: consolidate/distill-sessions/embeddings/search-index", () => {
    expect(
      parseConsolidateArgs(["--write-digest", "--date", "2026-01-05"]),
    ).toMatchObject({ writeDigest: true, date: "2026-01-05" });
    expect(
      parseDistillerArgs(["--dry-run", "--window-hours", "12"]),
    ).toMatchObject({ dryRun: true, windowHours: 12 });
    expect(
      parseEmbeddingsArgs(["rebuild", "--force", "--namespace", "x"]),
    ).toMatchObject({ force: true, namespace: "x" });
    expect(
      parseSearchIndexArgs(["rebuild", "--detached", "--namespace", "x"]),
    ).toMatchObject({ detached: true, namespace: "x" });
  });
});

// ---------------------------------------------------------------------------
// ONE-FORM VERBS — the explicit exemption list required by the acceptance
// criteria. Each entry names the verb and WHY it legitimately accepts only
// one form (or has no value flags at all).
// ---------------------------------------------------------------------------

const ONE_FORM_VERBS: Array<{ verb: string; reason: string }> = [
  {
    verb: "fabric-retention",
    reason:
      "dedicated strict switch-parser (src/cli/fabric-retention.ts): accepts ONLY the space form and rejects --flag=value loudly with 'unknown option' (exit 2) — unknown tokens never bind, so the silent-'true' defect class is impossible by construction",
  },
  {
    verb: "http",
    reason:
      "daemon verb dispatched by bin/duckbrain.ts with its own argv scanner (src/cli/http.ts) that already binds both forms for every value flag (--port/--auth/--auth-file/--rate-limit/--unix-socket*/--allowed-hosts); booting a server is covered by the http-*.test.ts batteries, not the human-CLI binder",
  },
  {
    verb: "s3",
    reason:
      "dedicated parser (src/s3/cli.ts) whose valueFlags next-token scan already consumes space-form values; end-to-end needs AWS and is covered by the s3 suites",
  },
  {
    verb: "memory demote",
    reason:
      "dedicated parser (parseMemoryDemotionArgs in bin/duckbrain.ts) already binds both forms and protects the --apply/--help booleans",
  },
  {
    verb: "git",
    reason: "positional-only (repair-identity); no value flags exist",
  },
  {
    verb: "config",
    reason: "positional-only (show|set <key> <value>|get); no value flags exist",
  },
  {
    verb: "pull",
    reason: "positional-only ([namespace]); no value flags exist",
  },
  {
    verb: "push",
    reason: "positional-only ([namespace]); no value flags exist",
  },
  {
    verb: "remote",
    reason: "positional-only (add|remove <namespace> [url]); no value flags exist",
  },
  {
    verb: "stdio",
    reason: "no flags at all (MCP stdio server entry)",
  },
  {
    verb: "service",
    reason: "positional-only service manager (install|start|stop|status); no value flags exist",
  },
];

describe("CLI-FLAG-PARITY-001: one-form verbs are explicit and stay loud", () => {
  it("every exemption names a reason", () => {
    for (const entry of ONE_FORM_VERBS) {
      expect(entry.reason.length).toBeGreaterThan(20);
    }
  });

  it("fabric-retention: equals form fails LOUDLY (exit 2), space form binds", async () => {
    const eq = await capture(async () => {
      const code = await fabricRetentionMain(["--window-days=45"]);
      expect(code).toBe(2);
    });
    expect(eq.errors.join("\n")).toContain("unknown option '--window-days=45'");

    const root = fs.mkdtempSync(path.join(os.tmpdir(), "parity-fabric-"));
    const sp = await capture(async () => {
      const code = await fabricRetentionMain([
        "--window-days",
        "45",
        "--root",
        root,
        "--json",
      ]);
      expect(code).toBe(0);
    });
    const report = JSON.parse(sp.logs.join("\n"));
    expect(report.window_days).toBe(45);
  });
});
