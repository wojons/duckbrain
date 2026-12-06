/**
 * AUTH-TOKEN-MINT-001 — API token administration on the MCP surface.
 *
 * SUPA-4's original non-goal ("no token management endpoints") is amended by
 * this row: an agent that can write data but cannot mint a least-privilege
 * credential for a sub-agent has to be handed a copy of an over-privileged
 * token instead. These three tools close that gap on the transport agents
 * actually use:
 *
 *   token_create  — mint (admin only; the secret is returned ONCE)
 *   token_list    — names + scopes, never secrets
 *   token_revoke  — remove a token by name
 *
 * Semantics are the CLI's and the REST route's: one `buildApiKeyEntry`, one
 * validated atomic write, one audit sink. Nothing here re-implements the grant
 * model, and a refusal is audited with the same reason vocabulary REST uses
 * (`role` for a non-admin caller).
 *
 * The store is the SAME file the daemon loads (`--auth-file` /
 * `DUCKBRAIN_AUTH_FILE` / `~/.duckbrain/auth.json`), so a token minted here is
 * picked up by the running daemon's mtime-gated reload — no restart.
 */

import { z } from "zod";

import { resolveAuthStorePath } from "../../cli/http";
import { hasAnyRole } from "../../auth/roles";
import {
  TOKEN_ROLES,
  TOKEN_TABLE_GRANTS,
  TokenAdminError,
  listTokensInFile,
  mintTokenToFile,
  revokeTokenInFile,
  type TokenCreateRequest,
} from "../../auth/tokenAdmin";
import { resolveNamespacesPath } from "../../config/index";
import { createTokenAuditor } from "../../serialization/audit";
import {
  resolveToolDenialAuditor,
  resolveToolPrincipal,
  type McpToolContext,
} from "./shared";
import type { DenialAuditEvent } from "../../auth/middleware";

const RoleEnum = z.enum(TOKEN_ROLES as [string, ...string[]]);
const GrantEnum = z.enum(TOKEN_TABLE_GRANTS as [string, ...string[]]);

const SqlScopeEnum = z.enum(["read", "write", "rw", "none"]);

const AuthFileField = z
  .string()
  .optional()
  .describe(
    "Auth store file to write. Defaults to DUCKBRAIN_AUTH_FILE, then ~/.duckbrain/auth.json.",
  );

export const TokenCreateInputSchema = z.object({
  name: z.string().min(1).describe("Token name (becomes the author identity)."),
  namespaces: z
    .array(z.string().min(1))
    .optional()
    .describe("Namespaces this token may touch. Omit for unrestricted."),
  namespacePrefixes: z
    .array(z.string().min(1))
    .optional()
    .describe(
      "Literal namespace PREFIXES this token may touch (e.g. ['thread-']). " +
        "A namespace is granted when it is listed in `namespaces` OR starts " +
        "with any prefix here. Validated against the namespace alphabet.",
    ),
  roles: z.array(RoleEnum).optional().describe("Roles; defaults to ['admin']."),
  tableGrants: z
    .record(z.string(), GrantEnum)
    .optional()
    .describe(
      "Per-table grants, e.g. {\"cards\":\"read\"}. Each target must be a DECLARED table.",
    ),
  expiresAt: z
    .string()
    .optional()
    .describe("ISO timestamp with an offset. Must be in the future."),
  expiresIn: z
    .number()
    .positive()
    .optional()
    .describe("Expiry as a number of SECONDS from now (mutually exclusive with expiresAt)."),
  sqlScope: SqlScopeEnum.optional().describe(
    "SQL policy: read | write | rw | none. Omit to inherit role defaults.",
  ),
  replace: z
    .boolean()
    .optional()
    .describe("Rotate an existing token with the same name instead of refusing."),
  authFile: AuthFileField,
});

export const TokenListInputSchema = z.object({ authFile: AuthFileField });

export const TokenRevokeInputSchema = z.object({
  name: z.string().min(1).describe("Token name to revoke."),
  authFile: AuthFileField,
});

function sqlPolicyFor(scope: string | undefined) {
  if (scope === undefined) return undefined;
  if (scope === "none") return { read: false, write: false };
  return {
    read: scope === "read" || scope === "rw",
    write: scope === "write" || scope === "rw",
  };
}

/**
 * ADMIN gate for the MCP surface. `requireRole` cannot run here (there is no
 * Express response to refuse with), so the same check is expressed as a
 * machine-readable refusal plus the audit row REST's `requireRole` writes.
 */
function adminRefusal(
  context: McpToolContext | undefined,
  op: string,
): Record<string, unknown> | undefined {
  const principal = resolveToolPrincipal(context);
  if (!principal) return undefined; // stdio / auth=none: no principal to grade
  if (hasAnyRole(principal, ["admin"])) return undefined;
  const auditor = resolveToolDenialAuditor(context);
  if (auditor) {
    const event: DenialAuditEvent = {
      ts: new Date().toISOString(),
      op,
      principal: principal.name,
      outcome: "denied",
      reason: "role",
    };
    try {
      void Promise.resolve(auditor(event)).catch(() => undefined);
    } catch {
      // Auditing is best-effort and never changes the refusal.
    }
  }
  return {
    success: false,
    code: "FORBIDDEN",
    reason: "role",
    error: `Forbidden: principal '${principal.name}' lacks required role: admin`,
  };
}

function resolveTokenFile(authFile?: string): string {
  return resolveAuthStorePath(authFile).authFilePath;
}

/** Map a TokenAdminError onto the tool's machine-readable refusal shape. */
function tokenFailure(error: unknown): Record<string, unknown> {
  if (error instanceof TokenAdminError) {
    return {
      success: false,
      code: error.code,
      error: error.message,
    };
  }
  throw error;
}

export async function tokenCreateTool(
  input: unknown,
  context?: McpToolContext,
): Promise<Record<string, unknown>> {
  const denied = adminRefusal(context, "token.mint");
  if (denied) return denied;

  const parsed = TokenCreateInputSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      code: "VALIDATION_ERROR",
      error: `Invalid input: ${parsed.error.issues.map((issue) => issue.message).join("; ")}`,
    };
  }
  const args = parsed.data;
  const request: TokenCreateRequest = {
    name: args.name,
    namespaces: args.namespaces,
    namespacePrefixes: args.namespacePrefixes,
    roles: args.roles as TokenCreateRequest["roles"],
    tableGrants: args.tableGrants as TokenCreateRequest["tableGrants"],
    expiresAt: args.expiresAt,
    sql: sqlPolicyFor(args.sqlScope) as TokenCreateRequest["sql"],
    replace: args.replace,
  };

  const audit = createTokenAuditor(resolveNamespacesPath());
  const principalName = resolveToolPrincipal(context)?.name ?? null;

  try {
    const result = mintTokenToFile(resolveTokenFile(args.authFile), request, {
      now: new Date(),
      namespacesPath: resolveNamespacesPath(),
    });
    await audit({
      ts: new Date().toISOString(),
      op: "token.mint",
      principal: principalName,
      outcome: "accepted",
      token: result.summary.name,
    });
    return {
      success: true,
      // Returned exactly once; the store keeps only the sha256 digest.
      token: result.token,
      ...result.summary,
    };
  } catch (error) {
    const failure = tokenFailure(error);
    await audit({
      ts: new Date().toISOString(),
      op: "token.mint",
      principal: principalName,
      outcome: "denied",
      reason: String(failure.code),
      token: args.name,
    });
    return failure;
  }
}

export async function tokenListTool(
  input: unknown,
  context?: McpToolContext,
): Promise<Record<string, unknown>> {
  const denied = adminRefusal(context, "token.list");
  if (denied) return denied;
  const parsed = TokenListInputSchema.safeParse(input ?? {});
  if (!parsed.success) {
    return {
      success: false,
      code: "VALIDATION_ERROR",
      error: `Invalid input: ${parsed.error.issues.map((issue) => issue.message).join("; ")}`,
    };
  }
  try {
    return {
      success: true,
      tokens: listTokensInFile(resolveTokenFile(parsed.data.authFile)),
    };
  } catch (error) {
    return tokenFailure(error);
  }
}

export async function tokenRevokeTool(
  input: unknown,
  context?: McpToolContext,
): Promise<Record<string, unknown>> {
  const denied = adminRefusal(context, "token.revoke");
  if (denied) return denied;
  const parsed = TokenRevokeInputSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      code: "VALIDATION_ERROR",
      error: `Invalid input: ${parsed.error.issues.map((issue) => issue.message).join("; ")}`,
    };
  }
  const audit = createTokenAuditor(resolveNamespacesPath());
  const principalName = resolveToolPrincipal(context)?.name ?? null;
  try {
    const summary = revokeTokenInFile(
      resolveTokenFile(parsed.data.authFile),
      parsed.data.name,
    );
    await audit({
      ts: new Date().toISOString(),
      op: "token.revoke",
      principal: principalName,
      outcome: "accepted",
      token: summary.name,
    });
    return { success: true, revoked: true, token: summary };
  } catch (error) {
    const failure = tokenFailure(error);
    await audit({
      ts: new Date().toISOString(),
      op: "token.revoke",
      principal: principalName,
      outcome: "denied",
      reason: String(failure.code),
      token: parsed.data.name,
    });
    return failure;
  }
}

export const tokenCreateToolDef = {
  name: "token_create",
  title: "Create API Token",
  description:
    "Mint a least-privilege DuckBrain API token (admin only). Writes roles, " +
    "namespace scope (exact namespaces and/or literal namespace prefixes), " +
    "per-table grants (validated against DECLARED tables — a " +
    "typo is refused), expiry and SQL policy into the hashed auth store. The " +
    "secret is returned once and never stored.",
  inputSchema: TokenCreateInputSchema,
  handler: tokenCreateTool,
};

export const tokenListToolDef = {
  name: "token_list",
  title: "List API Tokens",
  description:
    "List API tokens with their scope (namespaces, roles, table grants, expiry). " +
    "Never returns secrets or digests.",
  inputSchema: TokenListInputSchema,
  handler: tokenListTool,
};

export const tokenRevokeToolDef = {
  name: "token_revoke",
  title: "Revoke API Token",
  description: "Revoke an API token by name (admin only).",
  inputSchema: TokenRevokeInputSchema,
  handler: tokenRevokeTool,
};

/** Every token-administration tool, in registration order. */
export const tokenToolDefs = [tokenCreateToolDef, tokenListToolDef, tokenRevokeToolDef];
