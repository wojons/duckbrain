/**
 * AUTH-TOKEN-MINT-001 (AC2, MCP half): the token administration tools.
 *
 * The row's complaint was that a least-privilege principal could only be
 * obtained by hand-editing `auth.json`. The CLI and the admin REST router are
 * covered by their own suites; this file proves the transport agents actually
 * use — MCP — mints, lists and revokes through the SAME core
 * (`src/auth/tokenAdmin.ts`), with the same admin gate and the same audit sink.
 *
 * Everything runs against a per-test scratch auth file inside the worker's
 * temp root (`src/test-setup.ts` already redirects DUCKBRAIN_NAMESPACES_PATH);
 * the production store `~/.duckbrain/auth.json` is never opened (DB-GAP-041).
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "fs";
import os from "os";
import path from "path";

import { tokenCreateTool, tokenListTool, tokenRevokeTool } from "./token";
import { flushTokenAuditsForTests, readTokenAuditRows } from "../../serialization/audit";
import { hashApiKey } from "../../auth/storeSchema";
import type { AuthPrincipal, DenialAuditEvent } from "../../auth/middleware";
import type { McpToolContext } from "./shared";

const ADMIN: AuthPrincipal = {
  name: "token-admin",
  authenticated: true,
  tokenType: "apikey",
  roles: ["admin"],
};

const WRITER: AuthPrincipal = {
  name: "writer-only",
  authenticated: true,
  tokenType: "apikey",
  roles: ["writer"],
};

/** The tool handlers read the principal off the per-request MCP context. */
function contextFor(principal: AuthPrincipal): McpToolContext {
  return { principal } as unknown as McpToolContext;
}

let dir: string;
let authFile: string;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "mcp-token-auth001-"));
  authFile = path.join(dir, "auth.json");
  fs.mkdirSync(path.join(dir, "namespaces"), { recursive: true });
  // The schema-declared tables the grant targets are validated against.
  const ns = path.join(dir, "namespaces", "taskboard");
  fs.mkdirSync(path.join(ns, "tables", "cards"), { recursive: true });
  fs.writeFileSync(
    path.join(ns, "schema.json"),
    JSON.stringify({
      schemaVersion: 1,
      tables: {
        cards: {
          schemaVersion: 1,
          storage: { path: "tables/cards/current.jsonl" },
          rowShape: "object",
          keyColumns: ["id"],
          columns: [{ name: "id", type: "string", nullable: false }],
        },
      },
      views: {},
    }),
  );
  process.env.DUCKBRAIN_NAMESPACES_PATH = path.join(dir, "namespaces");
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

describe("AUTH-TOKEN-MINT-001 — MCP token administration", () => {
  it("token_create mints a least-privilege principal whose grant is hashed into the store", async () => {
    const result = await tokenCreateTool(
      {
        name: "mcp-reader",
        namespaces: ["taskboard"],
        roles: ["writer"],
        tableGrants: { cards: "read" },
        expiresAt: "2030-01-01T00:00:00.000Z",
        sqlScope: "read",
        authFile,
      },
      contextFor(ADMIN),
    );

    expect(result.success).toBe(true);
    const secret = result.token as string;
    expect(secret).toMatch(/^[0-9a-f]{64}$/);

    const store = JSON.parse(fs.readFileSync(authFile, "utf-8"));
    const entry = store.apiKeys.find((key: { name: string }) => key.name === "mcp-reader");
    expect(entry).toBeDefined();
    // The secret is never stored: only its digest, and the grant/expiry/sql
    // the row asks for.
    expect(entry.keyHash).toBe(hashApiKey(secret));
    expect(entry.key).toBeUndefined();
    expect(entry.tableGrants).toEqual({ cards: "read" });
    expect(entry.expiresAt).toBe("2030-01-01T00:00:00.000Z");
    expect(entry.sql).toEqual({ read: true, write: false });
    expect(entry.namespaces).toEqual(["taskboard"]);
    expect(entry.roles).toEqual(["writer"]);

    await flushTokenAuditsForTests();
    const rows = readTokenAuditRows(path.join(dir, "namespaces"));
    expect(rows.some((row) => row.op === "token.mint" && row.token === "mcp-reader")).toBe(true);
    // The audit row names the token; it must never carry the secret.
    expect(JSON.stringify(rows)).not.toContain(secret);
  });

  it("token_create refuses a grant naming an undeclared table", async () => {
    const result = await tokenCreateTool(
      { name: "typo", namespaces: ["taskboard"], tableGrants: { cards: "read", cardz: "read" }, authFile },
      contextFor(ADMIN),
    );
    expect(result.success).toBe(false);
    expect(result.code).toBe("UNDECLARED_TABLE");
    expect(fs.existsSync(authFile)).toBe(false);
  });

  it("a non-admin caller is refused and the refusal is audited with reason 'role'", async () => {
    // The denial row goes to the SAME sink REST's `requireRole` writes to: the
    // per-request denial auditor (AsyncLocalStorage on the HTTP transport). A
    // synthetic context supplies it directly, exactly like the SUPA-4 MCP tests.
    const denials: DenialAuditEvent[] = [];
    const result = await tokenCreateTool(
      { name: "escalate", roles: ["admin"], authFile },
      {
        principal: WRITER,
        auditDenial: (event: DenialAuditEvent) => void denials.push(event),
      } as unknown as McpToolContext,
    );
    expect(result.success).toBe(false);
    expect(result.code).toBe("FORBIDDEN");
    expect(result.reason).toBe("role");
    expect(fs.existsSync(authFile)).toBe(false);

    const denial = denials.find(
      (row) => row.op === "token.mint" && row.outcome === "denied" && row.principal === "writer-only",
    );
    expect(denial).toBeDefined();
    expect(denial!.reason).toBe("role");
  });

  it("token_list shows the scope without ever carrying the secret, and token_revoke removes it", async () => {
    const minted = await tokenCreateTool(
      { name: "shortlived", namespaces: ["taskboard"], roles: ["writer"], authFile },
      contextFor(ADMIN),
    );
    const secret = minted.token as string;

    const listed = await tokenListTool({ authFile }, contextFor(ADMIN));
    expect(listed.success).toBe(true);
    const tokens = listed.tokens as Array<Record<string, unknown>>;
    expect(tokens.map((token) => token.name)).toEqual(["shortlived"]);
    const wire = JSON.stringify(listed);
    expect(wire).not.toContain(secret);
    expect(wire).not.toContain("keyHash");
    expect(wire).not.toContain("$sha256$");

    const revoked = await tokenRevokeTool({ name: "shortlived", authFile }, contextFor(ADMIN));
    expect(revoked.success).toBe(true);

    const after = await tokenListTool({ authFile }, contextFor(ADMIN));
    expect(after.tokens).toEqual([]);

    // Revoking the same name again is an explicit miss, not a silent success.
    const again = await tokenRevokeTool({ name: "shortlived", authFile }, contextFor(ADMIN));
    expect(again.success).toBe(false);
    expect(again.code).toBe("TOKEN_NOT_FOUND");
  });
});
