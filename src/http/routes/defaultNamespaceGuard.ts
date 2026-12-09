/**
 * DBR-005 — the fresh-install missing-namespace guard for the read routes.
 *
 * On a fresh data dir (no namespaces created yet), `GET /api/keys` and
 * `GET /api/memories` with NO explicit namespace resolved the caller's
 * omission to the configured default (`config.defaultNamespace` or
 * "default", DF-0926-04) and then failed inside the MCP tool with
 * 404 "Namespace 'default' does not exist" (GAP-025's remap). That message
 * blames a namespace the caller never named and never mentions the one thing
 * that is actually missing: the request's `namespace` parameter.
 *
 * Contract (the explicit-error arm of DBR-005 — preferred over auto-creating
 * a default namespace at boot because it has a far smaller blast radius):
 *
 *   - READS ONLY (GET/HEAD). Writes are untouched: POST /api/memories keeps
 *     its namespace auto-creation behavior (NAMESPACE-AUTOCREATE-001), so a
 *     fresh install is still bootstrapped by writing, never by reading.
 *   - Fires ONLY when the request named no namespace (no ?namespace= query
 *     parameter and no "namespace" JSON body field) AND the resolved default
 *     namespace does not exist on disk. The existence probe is the SAME
 *     directory check the tools themselves make (recall.ts / list_keys.ts:
 *     fs.existsSync(namespacePath)), so the guard can never fire for a
 *     namespace a request would have succeeded in.
 *   - RETR-007: ?allNamespaces=true never touches the default namespace (the
 *     union enumerates manifest namespaces itself), so the guard steps aside.
 *   - An EXPLICIT namespace that does not exist keeps the GAP-025 contract:
 *     404 NOT_FOUND "Namespace '<ns>' does not exist". The two answers are
 *     deliberately different statuses so clients can tell "I forgot the
 *     parameter" (400 VALIDATION_ERROR) from "the namespace I named is not
 *     there" (404).
 *
 * The error NAMES the missing parameter and where it goes, per the AC:
 * `?namespace=<name>` as a query parameter (reads) or a "namespace" field in
 * the JSON body (writes), with POST /api/namespaces as the bootstrap path.
 */

import fs from "fs";
import type { NextFunction, Request, Response } from "express";
import {
  resolveNamespaceName,
  resolveNamespacePath,
} from "../../mcp/tools/shared";
import { ValidationError } from "../middleware/errorHandler";

/**
 * The namespace the request EXPLICITLY scoped, or undefined when it named
 * none — the same expression the routers' `resolveRequestNamespace` uses
 * (?namespace= query parameter, then the JSON body field), so the guard and
 * the routes can never disagree about what "no namespace" means.
 */
export function requestExplicitNamespace(req: Request): string | undefined {
  return (
    (req.query.namespace as string | undefined) ||
    (req.body as { namespace?: string } | undefined)?.namespace ||
    undefined
  );
}

/**
 * Express middleware: mount AFTER the namespace-grant middleware on the read
 * routers (/api/keys, /api/memories). Grants grade first — a scoped token
 * keeps its 403 namespace_scope answer even when the default namespace is
 * also missing.
 */
export function missingNamespaceParamGuard(
  req: Request,
  _res: Response,
  next: NextFunction,
): void {
  const method = req.method.toUpperCase();
  if (method !== "GET" && method !== "HEAD") {
    next();
    return;
  }
  if (requestExplicitNamespace(req) !== undefined) {
    next();
    return;
  }
  // RETR-007: cross-namespace unions never touch the default namespace.
  if (req.query.allNamespaces === "true") {
    next();
    return;
  }
  const resolved = resolveNamespaceName(undefined);
  if (fs.existsSync(resolveNamespacePath(resolved))) {
    next();
    return;
  }
  next(
    new ValidationError(
      `Missing required parameter: namespace — this request named no namespace and the default namespace '${resolved}' does not exist on this fresh data dir. Pass ?namespace=<name> as a query parameter (reads) or a "namespace": "<name>" field in the JSON body (writes), or create a namespace first with POST /api/namespaces.`,
    ),
  );
}
