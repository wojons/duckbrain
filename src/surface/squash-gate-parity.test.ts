/**
 * MCP-SQUASH-GATE-001 — the squash gate cannot drift between surfaces again.
 *
 * Root cause (board row): the MCP `squash` tool compacted the store with NO
 * admin role, NO confirmation, and `dryRun` defaulting to false, while POST
 * /api/compaction/squash refused the identical intent without admin +
 * confirm (SURFACE-HTTP-OPS-001). Fix: the policy lives in ONE module
 * (src/mcp/tools/squash-contract.ts) consumed by both surfaces, and THIS
 * table drives both transports through the same rows.
 *
 * Three-way agreement asserted per row, on BOTH surfaces:
 *   1. ROLE — a token without admin is refused (code FORBIDDEN, reason
 *      "role") before any compaction work, and the refusal is audited
 *      through the same denial sink a REST 403 uses (op "require_role:admin").
 *   2. DRY-RUN DEFAULT — omitting dryRun is a preview (compactor sees
 *      dryRun:true; the response says so).
 *   3. CONFIRMATION — a real run (dryRun:false) without confirm:true is
 *      refused with the shared CONFIRMATION_REQUIRED code/message.
 * Plus order parity: the role refusal wins over the confirmation gate on
 * both surfaces (REST mounts requireRole ahead of the route body), and the
 * auth=none local-mode compatibility rule (no principal = no role gate, but
 * the dry-run/confirmation gate still applies).
 *
 * The compactor layer (src/git/squash) is mocked, so an allowed call is
 * observable as "the compactor was invoked with dryRun X" and a refused call
 * as "the compactor was never invoked" — provenance, not vibes. The real
 * stack is graded live by src/cli/http-mcp-squash-gate-001.test.ts.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import express, { Request, Response, NextFunction } from "express";
import { createServer } from "http";

vi.mock("../git/squash", () => ({
  squashPartition: vi.fn(async () => ({
    success: true,
    recordsKept: 3,
    recordsRemoved: 1,
  })),
  compactHistory: vi.fn(async () => ({
    success: true,
    partitionsCompacted: 0,
    totalRecordsKept: 0,
    totalRecordsRemoved: 0,
  })),
  getCompactionStats: vi.fn(),
}));

import { squashPartition, compactHistory } from "../git/squash";
import { squashTool } from "../mcp/tools/squash";
import {
  SQUASH_CONFIRMATION_CODE,
  SQUASH_CONFIRMATION_MESSAGE,
} from "../mcp/tools/squash-contract";
import { createCompactionRoutes } from "../http/routes/compaction";
import { authMiddleware } from "../auth/middleware";
import type { AuthPrincipal, DenialAuditEvent, DenialAuditor } from "../auth/middleware";
import type { Role } from "../auth/roles";

const WRITER_KEY = "parity-writer-key";
const WRITER_NAME = "parity-writer";
const ADMIN_KEY = "parity-admin-key";
const ADMIN_NAME = "parity-admin";
const PARITY_NS = "parity-ns";

type MockedFn = ReturnType<typeof vi.fn>;

function callCount(fn: MockedFn): number {
  return (fn as unknown as { mock: { calls: unknown[][] } }).mock.calls.length;
}

function callsOf(fn: MockedFn): unknown[][] {
  return (fn as unknown as { mock: { calls: unknown[][] } }).mock.calls;
}

/* ------------------------------------------------------------ REST harness */

function buildRestApp(
  restToken: "writer" | "admin" | "none",
  sink: DenialAuditor,
): express.Express {
  const app = express();
  app.use(
    authMiddleware(
      restToken === "none"
        ? { type: "none", auditDenial: sink }
        : {
            type: "apikey",
            apiKeys: [
              { name: WRITER_NAME, key: WRITER_KEY, roles: ["writer"] },
              { name: ADMIN_NAME, key: ADMIN_KEY, roles: ["admin"] },
            ],
            auditDenial: sink,
          },
    ),
  );
  app.use(express.json());
  app.use("/api/compaction", createCompactionRoutes);
  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    res
      .status(err.status || 500)
      .json({ error: err.message || "Internal server error", code: err.code });
  });
  return app;
}

function request(
  app: express.Express,
  method: string,
  path: string,
  body?: any,
  token?: string,
): Promise<{ status: number; body: any }> {
  return new Promise((resolve, reject) => {
    const server = createServer(app);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      const port = addr && typeof addr !== "string" ? addr.port : 0;
      const http = require("http");
      const payload = body !== undefined ? JSON.stringify(body) : undefined;
      const req = http.request(
        {
          hostname: "127.0.0.1",
          port,
          path,
          method,
          headers: {
            Host: "localhost",
            ...(token ? { "X-API-Key": token } : {}),
            ...(payload
              ? {
                  "Content-Type": "application/json",
                  "Content-Length": Buffer.byteLength(payload),
                }
              : {}),
          },
        },
        (res: any) => {
          let data = "";
          res.on("data", (chunk: Buffer) => {
            data += chunk.toString();
          });
          res.on("end", () => {
            server.close();
            try {
              resolve({ status: res.statusCode, body: JSON.parse(data) });
            } catch {
              resolve({ status: res.statusCode, body: data });
            }
          });
        },
      );
      req.on("error", (err: Error) => {
        server.close();
        reject(err);
      });
      if (payload) req.write(payload);
      req.end();
    });
  });
}

/* ------------------------------------------------------------- MCP harness */

function mcpPrincipal(name: string, roles: Role[]): AuthPrincipal {
  return { name, authenticated: true, tokenType: "apikey", roles };
}

/* ------------------------------------------------------------ shared table */

interface GateRow {
  id: string;
  title: string;
  /** The SAME intent handed to both transports. */
  input: {
    namespace?: string;
    partition?: string;
    dryRun?: boolean;
    aggressive?: boolean;
    confirm?: boolean;
  };
  restToken: "writer" | "admin" | "none";
  /** undefined = no principal (auth=none local mode on the MCP path too). */
  mcpPrincipal?: { name: string; roles: Role[] };
  expect: {
    restStatus: number;
    restErrorCode?: string;
    /** REST body code + MCP result code for refused rows. */
    refusalCode?: string;
    /** "role" ⇒ require_role audit rows asserted on BOTH sinks. */
    refusalReason?: string;
    /** dryRun value the compactor must observe (per surface). */
    compactorDryRun?: boolean;
    /** REST body dryRun echo for allowed rows. */
    restDryRun?: boolean;
    /** Compactor invocations per surface. */
    compactorCalls: number;
  };
}

const GATE_TABLE: GateRow[] = [
  {
    id: "writer-refused",
    title:
      "a writer-scoped token is refused (FORBIDDEN/role) before any compaction work",
    input: { namespace: PARITY_NS, dryRun: true },
    restToken: "writer",
    mcpPrincipal: { name: WRITER_NAME, roles: ["writer"] },
    expect: {
      restStatus: 403,
      restErrorCode: "FORBIDDEN",
      refusalCode: "FORBIDDEN",
      refusalReason: "role",
      compactorCalls: 0,
    },
  },
  {
    id: "role-beats-confirmation",
    title:
      "the role refusal wins over the confirmation gate (middleware order parity)",
    input: { namespace: PARITY_NS, dryRun: false },
    restToken: "writer",
    mcpPrincipal: { name: WRITER_NAME, roles: ["writer"] },
    expect: {
      restStatus: 403,
      restErrorCode: "FORBIDDEN",
      refusalCode: "FORBIDDEN",
      refusalReason: "role",
      compactorCalls: 0,
    },
  },
  {
    id: "omitted-dryrun-is-preview",
    title:
      "omitting dryRun is a preview on both surfaces (compactor sees dryRun:true)",
    input: { namespace: PARITY_NS },
    restToken: "admin",
    mcpPrincipal: { name: ADMIN_NAME, roles: ["admin"] },
    expect: {
      restStatus: 200,
      restDryRun: true,
      compactorDryRun: true,
      compactorCalls: 1,
    },
  },
  {
    id: "real-run-needs-confirm",
    title:
      "dryRun:false without confirm:true is refused (shared CONFIRMATION_REQUIRED)",
    input: { namespace: PARITY_NS, dryRun: false },
    restToken: "admin",
    mcpPrincipal: { name: ADMIN_NAME, roles: ["admin"] },
    expect: {
      restStatus: 400,
      restErrorCode: SQUASH_CONFIRMATION_CODE,
      refusalCode: SQUASH_CONFIRMATION_CODE,
      compactorCalls: 0,
    },
  },
  {
    id: "confirmed-real-run",
    title:
      "dryRun:false + confirm:true compacts on both surfaces (compactor sees dryRun:false)",
    input: {
      namespace: PARITY_NS,
      partition: "concept/2026-11",
      dryRun: false,
      confirm: true,
    },
    restToken: "admin",
    mcpPrincipal: { name: ADMIN_NAME, roles: ["admin"] },
    expect: {
      restStatus: 200,
      restDryRun: false,
      compactorDryRun: false,
      compactorCalls: 1,
    },
  },
  {
    id: "local-mode-preview",
    title:
      "auth=none local mode is not admin-gated (compatibility rule) but stays dry-run-by-default",
    input: { namespace: PARITY_NS },
    restToken: "none",
    expect: {
      restStatus: 200,
      restDryRun: true,
      compactorDryRun: true,
      compactorCalls: 1,
    },
  },
  {
    id: "local-mode-needs-confirm",
    title:
      "auth=none local mode still needs confirm:true for a real run",
    input: { namespace: PARITY_NS, dryRun: false },
    restToken: "none",
    expect: {
      restStatus: 400,
      restErrorCode: SQUASH_CONFIRMATION_CODE,
      refusalCode: SQUASH_CONFIRMATION_CODE,
      compactorCalls: 0,
    },
  },
];

describe("MCP-SQUASH-GATE-001: REST /api/compaction/squash vs MCP squash — one gate table", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  for (const row of GATE_TABLE) {
    it(`${row.id}: ${row.title}`, async () => {
      const restEvents: DenialAuditEvent[] = [];
      const mcpEvents: DenialAuditEvent[] = [];

      /* ---------------------------------------------------- REST surface */
      const histBeforeRest = callCount(compactHistory as MockedFn);
      const partBeforeRest = callCount(squashPartition as MockedFn);
      const rest = await request(
        buildRestApp(row.restToken, (event) => {
          restEvents.push(event);
        }),
        "POST",
        "/api/compaction/squash",
        row.input,
        row.restToken === "writer"
          ? WRITER_KEY
          : row.restToken === "admin"
            ? ADMIN_KEY
            : undefined,
      );
      const restHistCalls = callsOf(compactHistory as MockedFn).slice(
        histBeforeRest,
      );
      const restPartCalls = callsOf(squashPartition as MockedFn).slice(
        partBeforeRest,
      );
      const restCalls = [...restHistCalls, ...restPartCalls];

      expect(rest.status, `REST status for ${row.id}`).toBe(
        row.expect.restStatus,
      );
      if (row.expect.restErrorCode !== undefined) {
        expect(rest.body.code, `REST code for ${row.id}`).toBe(
          row.expect.restErrorCode,
        );
      }
      if (row.expect.restDryRun !== undefined) {
        expect(rest.body.dryRun, `REST dryRun echo for ${row.id}`).toBe(
          row.expect.restDryRun,
        );
      }
      if (row.expect.compactorDryRun !== undefined) {
        expect(rest.body.success, `REST success for ${row.id}`).toBe(true);
      }

      /* ----------------------------------------------------- MCP surface */
      const histBeforeMcp = callCount(compactHistory as MockedFn);
      const partBeforeMcp = callCount(squashPartition as MockedFn);
      const mcp = await squashTool(
        row.input as Parameters<typeof squashTool>[0],
        {
          ...(row.mcpPrincipal
            ? {
                principal: mcpPrincipal(
                  row.mcpPrincipal.name,
                  row.mcpPrincipal.roles,
                ),
              }
            : {}),
          auditDenial: (event) => {
            mcpEvents.push(event);
          },
        },
      );
      const mcpHistCalls = callsOf(compactHistory as MockedFn).slice(
        histBeforeMcp,
      );
      const mcpPartCalls = callsOf(squashPartition as MockedFn).slice(
        partBeforeMcp,
      );
      const mcpCalls = [...mcpHistCalls, ...mcpPartCalls];

      /* -------------------------------------- three-way agreement checks */

      if (row.expect.refusalCode !== undefined) {
        // Both surfaces refuse with the SAME machine-readable code…
        expect(mcp.success, `MCP refused for ${row.id}`).toBe(false);
        expect(mcp.code, `MCP code for ${row.id}`).toBe(row.expect.refusalCode);
        expect(mcp.message, `MCP message for ${row.id}`).toBe(rest.body.error);
        if (row.expect.refusalReason === "role") {
          expect(mcp.reason, `MCP reason for ${row.id}`).toBe("role");
          // …and the refusal is audited on BOTH sinks with the SAME row the
          // REST 403 produces (op/reason/principal/ns; only ts differs).
          const restAudit = restEvents.filter(
            (e) => e.op === "require_role:admin",
          );
          const mcpAudit = mcpEvents.filter(
            (e) => e.op === "require_role:admin",
          );
          expect(restAudit).toHaveLength(1);
          expect(mcpAudit).toHaveLength(1);
          const { ts: _rTs, ...restRow } = restAudit[0];
          const { ts: _mTs, ...mcpRow } = mcpAudit[0];
          expect(mcpRow).toEqual(restRow);
          expect(mcpRow).toMatchObject({
            ns: PARITY_NS,
            principal: WRITER_NAME,
            outcome: "denied",
            reason: "role",
          });
        } else {
          // Confirmation refusals carry the shared verbatim message on both
          // surfaces and produce no denial audit row (same as REST, which
          // answers 400 before any audit).
          expect(mcp.message).toBe(SQUASH_CONFIRMATION_MESSAGE);
          expect(rest.body.error).toBe(SQUASH_CONFIRMATION_MESSAGE);
          expect(mcpEvents).toHaveLength(0);
        }
      } else {
        expect(mcp.success, `MCP success for ${row.id}`).toBe(true);
        if (row.expect.compactorDryRun) {
          expect(mcp.message.startsWith("Preview:")).toBe(true);
          expect(rest.body.message.startsWith("Preview:")).toBe(true);
        } else {
          expect(mcp.message.startsWith("Compacted")).toBe(true);
        }
      }

      // The compactor was invoked EXACTLY row.expect.compactorCalls times per
      // surface, with the SAME dryRun value on both.
      expect(restCalls, `REST compactor calls for ${row.id}`).toHaveLength(
        row.expect.compactorCalls,
      );
      expect(mcpCalls, `MCP compactor calls for ${row.id}`).toHaveLength(
        row.expect.compactorCalls,
      );
      if (row.expect.compactorDryRun !== undefined) {
        // Both surfaces observe the compactor directly (the real tool chain
        // runs on both; only src/git/squash is mocked): partition rows go
        // through squashPartition(path, options), the history branch through
        // compactHistory(options).
        for (const [label, calls] of [
          ["rest", restCalls],
          ["mcp", mcpCalls],
        ] as const) {
          const last = calls[calls.length - 1] as unknown[];
          const options = (
            row.input.partition !== undefined ? last[1] : last[0]
          ) as Record<string, unknown>;
          expect(
            options.dryRun,
            `${label} compactor dryRun for ${row.id}`,
          ).toBe(row.expect.compactorDryRun);
        }
      }
    });
  }

  it("the shared table covers all three gate dimensions on both surfaces", () => {
    // Guard against the table silently shrinking: every dimension must keep
    // at least one row.
    expect(
      GATE_TABLE.some((r) => r.expect.refusalReason === "role"),
    ).toBe(true);
    expect(
      GATE_TABLE.some(
        (r) =>
          r.expect.refusalCode === SQUASH_CONFIRMATION_CODE &&
          !("confirm" in r.input),
      ),
    ).toBe(true);
    expect(
      GATE_TABLE.some(
        (r) => r.expect.compactorDryRun === true && !("dryRun" in r.input),
      ),
    ).toBe(true);
    expect(
      GATE_TABLE.some(
        (r) =>
          r.expect.compactorDryRun === false &&
          r.input.dryRun === false &&
          r.input.confirm === true,
      ),
    ).toBe(true);
  });
});
