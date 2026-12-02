/**
 * Raw read-only SQL over a namespace (QUERY-HTTP-001)
 *
 * POST /api/ns/:ns/query — the HTTP surface for the SAME core the MCP `query`
 * tool and `duckbrain query` call: src/duckdb/query-surface.ts
 * runReadOnlyQuery() (statement allow-listing, numeric LIMIT enforcement, row
 * cap). No second SQL path exists; this file is a thin adapter.
 *
 * Authorization parity with MCP (src/mcp/tools/tables.ts queryTool):
 *   - requireNamespaceGrant on the `:ns` mount param (namespace scope), then
 *   - requireRawSqlGrant(ns, "read") — the grant the token needs for raw SQL.
 *     A token without it is refused 403 with a machine-readable `code` AND
 *     audited through the same denial row MCP writes (`op: sql.read`,
 *     `table: "query"`, reason from authorizeRawSql). Before this route the
 *     middleware was exported and never mounted: the raw-SQL grant was dead
 *     authorization on every HTTP surface.
 *
 * Response body mirrors the MCP tool result so a client can treat the two
 * transports identically: { namespace, columns, rows, count, truncated }.
 * A statement outside the policy is refused 400 `READ_ONLY_QUERY` — the same
 * code MCP returns — never a 500 and never an empty row set.
 */

import { Router, Request, Response } from "express";
import fs from "fs";
import path from "path";
import { asyncHandler, ApiError, NotFoundError } from "../middleware/errorHandler";
import {
  requireNamespaceGrant,
  requireRawSqlGrant,
} from "../../auth/middleware";
import { resolveNamespacesPath } from "../../config";
import {
  QUERY_MAX_ROWS,
  ReadOnlyQueryError,
  runReadOnlyQuery,
} from "../../duckdb/query-surface";

/** Express 5 types named params as string | string[] (GAP-002 pattern). */
function param(req: Request, name: string): string {
  const p: unknown = req.params[name];
  return Array.isArray(p) ? p.join("/") : String(p ?? "");
}

function createQueryRoutes(namespacesRoot?: string): Router {
  // mergeParams: the :ns lives on the MOUNT path (see cli/http.ts).
  const router: Router = Router({ mergeParams: true });

  // The namespace ROOT is the store this daemon actually serves: cli/http.ts
  // passes its resolved `namespacesPath` (options.namespacesPath ?? the config
  // root), so the route can never read a different store than the server —
  // fall back to the configured root only when mounted standalone.
  const root = namespacesRoot ? path.resolve(namespacesRoot) : resolveNamespacesPath();

  // One namespace source for the grant gate AND the handler, so the gate can
  // never grade a different namespace than the one actually queried
  // (the DF-0926-04 hazard class).
  const grantNs = (req: Request): string => param(req, "ns");

  router.post(
    "/",
    requireNamespaceGrant(grantNs),
    requireRawSqlGrant(grantNs, "read"),
    asyncHandler(async (req: Request, res: Response) => {
      const ns = param(req, "ns");
      const body = (req.body ?? {}) as Record<string, unknown>;
      const sql = body.sql;
      if (typeof sql !== "string" || sql.trim().length === 0) {
        throw new ApiError(
          "`sql` must be a non-empty string",
          400,
          "VALIDATION_ERROR",
        );
      }
      const rawLimit = body.limit;
      if (
        rawLimit !== undefined &&
        (typeof rawLimit !== "number" ||
          !Number.isInteger(rawLimit) ||
          rawLimit <= 0)
      ) {
        throw new ApiError(
          "`limit` must be a positive integer",
          400,
          "VALIDATION_ERROR",
        );
      }

      const namespacePath = path.join(root, ns);
      if (!fs.existsSync(namespacePath)) {
        throw new NotFoundError("Namespace", ns);
      }

      // Same cap rule as the MCP tool: request limit clamped to QUERY_MAX_ROWS.
      const cap = Math.min(
        (rawLimit as number | undefined) ?? QUERY_MAX_ROWS,
        QUERY_MAX_ROWS,
      );
      try {
        const result = await runReadOnlyQuery(namespacePath, sql, cap);
        res.json({
          namespace: ns,
          columns: result.columns,
          rows: result.rows,
          count: result.count,
          truncated: result.truncated,
        });
      } catch (error) {
        if (error instanceof ReadOnlyQueryError) {
          // MCP parity: the refusal code is READ_ONLY_QUERY, not a 500.
          throw new ApiError(error.message, 400, "READ_ONLY_QUERY");
        }
        throw error;
      }
    }),
  );

  return router;
}

export { createQueryRoutes };
export default createQueryRoutes();
