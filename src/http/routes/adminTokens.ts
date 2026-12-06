/**
 * AUTH-TOKEN-MINT-001 — admin-only API token management over REST.
 *
 * The CLI has always been able to (partly) mint a token; the HTTP surface had
 * NOTHING: no route could create, list or revoke a principal, so a deployment
 * with no shell access could not issue a least-privilege credential at all.
 * This router closes that gap:
 *
 *   POST   /api/admin/tokens        mint  -> { token, ... } (secret ONCE)
 *   GET    /api/admin/tokens        list  -> { tokens: [...] } (never secrets)
 *   DELETE /api/admin/tokens/:name  revoke
 *
 * Contract:
 *   - ADMIN only. `requireRole("admin")` is the same gate `/api/compaction`
 *     uses for destructive ops; it is a no-op for unauthenticated principals
 *     (auth=none local mode) exactly like every other route.
 *   - Every operation is audited through the server's denial/ops sink
 *     (`.duckbrain-audit/tokens.jsonl`) with the acting principal, outcome, and
 *     — for refusals — the reason. A refusal is a first-class deliverable: the
 *     row says what was asked for and why it was not granted.
 *   - The minted secret appears in the mint RESPONSE and nowhere else. The row
 *     records the token NAME. Listing never returns a digest or a secret.
 *   - Writes go through `FileAuthStore.upsertApiKey` when the caller supplies
 *     the live store instance (the daemon does), so the new token is enforced
 *     on the NEXT request with no restart. Without a store, the router falls
 *     back to the resolved auth FILE — never to the production default path
 *     unless that is the path the server actually opened.
 */

import { Router, type Request, type Response } from "express";

import { getPrincipal, requireRole } from "../../auth/middleware";
import {
  TOKEN_ROLES,
  TOKEN_TABLE_GRANTS,
  TokenAdminError,
  listTokensInFile,
  mintTokenInStore,
  mintTokenToFile,
  revokeTokenInFile,
  summarizeEntry,
  type TokenCreateRequest,
  type TokenCreateResult,
  type TokenSummary,
} from "../../auth/tokenAdmin";
import type { ApiKeyEntry, AuthStore, AuthStoreSource } from "../../auth/storeSchema";
import type { TokenAuditInput } from "../../serialization/audit";
import { asyncHandler, ApiError } from "../middleware/errorHandler";

/** The slice of `FileAuthStore` this router needs; keeps the seam testable. */
export interface WritableTokenStore extends AuthStoreSource {
  upsertApiKey?(entry: ApiKeyEntry): AuthStore;
  removeApiKey?(name: string): boolean;
  listApiKeys?(): ApiKeyEntry[];
}

export interface AdminTokenRoutesOptions {
  /** Live store the daemon authenticates with (hot reload). */
  store?: WritableTokenStore;
  /** Auth file to write when no live store instance is available. */
  authFile?: string;
  /** Namespaces root: declared-table validation + the audit sink. */
  namespacesPath?: string;
  /** Audit sink (server-level token rows). */
  audit?: (input: TokenAuditInput) => Promise<void>;
}

const STATUS_BY_CODE: Record<string, number> = {
  INVALID_REQUEST: 400,
  UNKNOWN_ROLE: 400,
  UNKNOWN_TABLE_GRANT: 400,
  UNDECLARED_TABLE: 400,
  EXPIRY_IN_PAST: 400,
  TOKEN_EXISTS: 409,
  TOKEN_NOT_FOUND: 404,
  STORE_UNAVAILABLE: 503,
};

function toCreateRequest(body: unknown): TokenCreateRequest {
  if (body === undefined || body === null) return {};
  if (typeof body !== "object" || Array.isArray(body)) {
    throw new TokenAdminError("Request body must be a JSON object.", "INVALID_REQUEST");
  }
  const source = body as Record<string, unknown>;
  const unknown = Object.keys(source).filter(
    (key) =>
      ![
        "name",
        "namespaces",
        "namespacePrefixes",
        "roles",
        "tableGrants",
        "expiresAt",
        "expiresIn",
        "sql",
        "replace",
      ].includes(key),
  );
  if (unknown.length > 0) {
    throw new TokenAdminError(
      `Unknown field(s): ${unknown.join(", ")}. Accepted: name, namespaces, ` +
        "namespacePrefixes, roles, tableGrants, expiresAt, expiresIn, sql, replace.",
      "INVALID_REQUEST",
    );
  }

  let expiresAt = source.expiresAt;
  if (expiresAt !== undefined && source.expiresIn !== undefined) {
    throw new TokenAdminError(
      "Pass either expiresAt or expiresIn, not both.",
      "INVALID_REQUEST",
    );
  }
  if (source.expiresIn !== undefined) {
    const seconds = source.expiresIn;
    if (typeof seconds !== "number" || !Number.isFinite(seconds) || seconds <= 0) {
      throw new TokenAdminError(
        "expiresIn must be a positive number of SECONDS.",
        "INVALID_REQUEST",
      );
    }
    expiresAt = new Date(Date.now() + seconds * 1000).toISOString();
  }
  if (source.replace !== undefined && typeof source.replace !== "boolean") {
    throw new TokenAdminError("replace must be a boolean.", "INVALID_REQUEST");
  }

  return {
    name: source.name as string | undefined,
    namespaces: source.namespaces as string[] | undefined,
    namespacePrefixes: source.namespacePrefixes as string[] | undefined,
    roles: source.roles as TokenCreateRequest["roles"],
    tableGrants: source.tableGrants as TokenCreateRequest["tableGrants"],
    expiresAt: expiresAt as string | undefined,
    sql: source.sql as TokenCreateRequest["sql"],
    replace: source.replace as boolean | undefined,
  };
}

export function createAdminTokenRoutes(options: AdminTokenRoutesOptions = {}): Router {
  const router = Router();
  const namespacesPath = options.namespacesPath;
  const audit = options.audit;

  const principalName = (req: Request): string | null =>
    getPrincipal(req)?.name ?? null;

  const record = async (
    req: Request,
    input: Omit<TokenAuditInput, "ts" | "principal">,
  ): Promise<void> => {
    if (!audit) return;
    await audit({
      ts: new Date().toISOString(),
      principal: principalName(req),
      ...input,
    });
  };

  const respondError = async (
    req: Request,
    res: Response,
    error: unknown,
    tokenName: string,
  ): Promise<void> => {
    if (error instanceof TokenAdminError) {
      await record(req, {
        op: "token.mint",
        outcome: "denied",
        reason: error.code,
        token: tokenName || "<unnamed>",
      });
      res.status(STATUS_BY_CODE[error.code] ?? 400).json({
        error: error.message,
        code: error.code,
      });
      return;
    }
    throw error;
  };

  const mintInto = (request: TokenCreateRequest): TokenCreateResult => {
    const validation = { namespacesPath };
    const store = options.store;
    if (store && typeof store.upsertApiKey === "function") {
      return mintTokenInStore(
        { getSnapshot: () => store.getSnapshot() as AuthStore, upsertApiKey: (entry: ApiKeyEntry) => store.upsertApiKey!(entry) },
        request,
        validation,
      );
    }
    if (options.authFile) return mintTokenToFile(options.authFile, request, validation);
    throw new TokenAdminError(
      "No writable auth store is configured on this server: start it with " +
        "--auth-file=<store> (or embed an authConfig.store) to mint tokens over HTTP.",
      "STORE_UNAVAILABLE",
    );
  };

  // ADMIN only — the same gate destructive ops use.
  router.use(requireRole("admin"));

  router.post(
    "/",
    asyncHandler(async (req: Request, res: Response) => {
      let request: TokenCreateRequest;
      try {
        request = toCreateRequest(req.body);
      } catch (error) {
        await respondError(req, res, error, "");
        return;
      }
      let result: TokenCreateResult;
      try {
        result = mintInto(request);
      } catch (error) {
        await respondError(req, res, error, request.name ?? "");
        return;
      }
      await record(req, {
        op: "token.mint",
        outcome: "accepted",
        token: result.summary.name,
      });
      // The secret is in THIS response and nowhere else.
      res.status(201).json({
        token: result.token,
        summary: result.summary,
        ...result.summary,
      });
    }),
  );

  router.get(
    "/",
    asyncHandler(async (req: Request, res: Response) => {
      let tokens: TokenSummary[];
      if (options.store && typeof options.store.listApiKeys === "function") {
        tokens = options.store.listApiKeys().map(summarizeEntry);
      } else if (options.authFile) {
        tokens = listTokensInFile(options.authFile);
      } else {
        throw new ApiError(
          "No auth store is configured on this server (start with --auth-file).",
          503,
          "STORE_UNAVAILABLE",
        );
      }
      await record(req, { op: "token.list", outcome: "accepted", token: "*" });
      res.json({ tokens });
    }),
  );

  router.delete(
    "/:name",
    asyncHandler(async (req: Request, res: Response) => {
      const rawName = req.params.name;
      const name = Array.isArray(rawName) ? (rawName[0] ?? "") : rawName;
      let summary: TokenSummary;
      try {
        if (options.store && typeof options.store.removeApiKey === "function") {
          const existing = options.store
            .listApiKeys?.()
            .find((entry) => entry.name === name);
          if (!existing) {
            throw new TokenAdminError(`No token named '${name}'.`, "TOKEN_NOT_FOUND");
          }
          options.store.removeApiKey(name);
          summary = summarizeEntry(existing);
        } else if (options.authFile) {
          summary = revokeTokenInFile(options.authFile, name);
        } else {
          throw new TokenAdminError(
            "No auth store is configured on this server (start with --auth-file).",
            "STORE_UNAVAILABLE",
          );
        }
      } catch (error) {
        await respondError(req, res, error, name);
        return;
      }
      await record(req, { op: "token.revoke", outcome: "accepted", token: name });
      res.json({ revoked: true, token: summary });
    }),
  );

  // Discovery: what the mint contract accepts, so a client never has to guess
  // the role/grant vocabulary (and never invents a role the store would refuse).
  router.get("/schema", (_req: Request, res: Response) => {
    res.json({
      roles: TOKEN_ROLES,
      tableGrants: TOKEN_TABLE_GRANTS,
      sqlScope: ["read", "write", "rw", "none"],
      flags: {
        cli: [
          "duckbrain token create --name=<name> --namespace=<ns> --role=<role> " +
            "--table-grant=<table>=<read|write|rw> --expires-at=<iso>|--expires-in=<dur> " +
            "--sql-scope=<read|write|rw|none> [--replace] [--auth-file=<path>] [--json]",
        ],
      },
    });
  });

  return router;
}
