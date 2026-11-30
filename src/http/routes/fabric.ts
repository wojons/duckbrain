/**
 * Memory Fabric route family — /api/fabric/v1/* (DF-2026-28)
 *
 * Protocol: docs/design/memory-fabric-protocol-mvp.md §1; the executable
 * request/response contract is the plugin's wire client
 * (memory-fabric-plugin memory_fabric/client.py). One route family, one
 * house error envelope (flat {error, code}, no wrapped data field):
 *
 *   POST /api/fabric/v1/mounts — upsert mount rows + server-side budget
 *   deltas in one transaction envelope over the per-project-namespace
 *   `fabric_mounts` DECLARED table (src/fabric/mount-table.ts — the same
 *   core the substrate transaction uses; no second implementation).
 *
 * Every fabric request carries `X-Fabric-Version`: missing/blank is a
 * fail-closed flat 400 `FABRIC_VERSION_MISSING`; major !== 1 is flat 400
 * `FABRIC_VERSION_UNSUPPORTED`; an additive minor suffix (`1.2`) is
 * accepted. The guard runs BEFORE any body handling on the whole family,
 * so sibling fabric verbs inherit it by mounting under this router.
 *
 * Retryable failures stay in the protocol's retryable class: flat 503 or
 * code SERIALIZER_LOCKED / SUBSCRIBER_LIMIT (the mount verb surfaces
 * SERIALIZER_LOCKED from the substrate's bounded 2s namespace-write wait).
 *
 * Idempotency reuses the substrate's durable Idempotency-Key bindings
 * (src/tables/idempotency.ts): an identical replay returns the stored first
 * result without re-executing; the same key with a different body is 409
 * IDEMPOTENCY_CONFLICT. The key comes from the `Idempotency-Key` header,
 * falling back to the body's `idempotency_key` field (the plugin client
 * sends both, with the same value).
 *
 * Namespace/auth scope: the namespace is derived ONLY from the body's
 * project_ns and graded through the same requireNamespaceGrant /
 * requireTableGrant helpers the sibling table routes use — never a global
 * table, never a principal-derived default.
 */

import { Router, Request, Response, NextFunction } from "express";
import { asyncHandler, ApiError } from "../middleware/errorHandler";
import {
  requireNamespaceGrant,
  requireTableGrant,
  getPrincipal,
  auditRequestDenial,
} from "../../auth/middleware";
import {
  applyFabricMounts,
  FABRIC_API_PREFIX,
  FABRIC_MOUNTS_TABLE,
  resolveFabricVersion,
  resolveProjectNamespace,
  validateMountsPayload,
  type FabricMountsPayload,
} from "../../fabric/mount-table";
import {
  idempotencyBodyHash,
  lookupIdempotentResult,
  recordIdempotentResult,
} from "../../tables/idempotency";

/** Idempotency ledger scope for the mounts verb (one per fabric verb). */
const MOUNTS_IDEMPOTENCY_SCOPE = "fabric.mounts";

/** Mount prefix for src/cli/http.ts and parity inventory. */
export const FABRIC_ROUTE_PATH = "/api/fabric/v1";

/**
 * X-Fabric-Version gate for the whole /api/fabric/v1 family. Flat envelope,
 * fail-closed: no version header, no service.
 */
export function fabricVersionGuard(
  req: Request,
  _res: Response,
  next: NextFunction,
): void {
  const resolution = resolveFabricVersion(req.headers["x-fabric-version"]);
  if (!resolution.ok) {
    const message =
      resolution.code === "FABRIC_VERSION_MISSING"
        ? `X-Fabric-Version header is required on ${FABRIC_API_PREFIX} requests (fail-closed; expected major ${1})`
        : `X-Fabric-Version major must be ${1}; the minor suffix is additive (e.g. '1.2')`;
    next(new ApiError(message, 400, resolution.code));
    return;
  }
  next();
}

/**
 * The fabric route family. Mounted at /api/fabric/v1 by src/cli/http.ts.
 */
export function createFabricRoutes(): Router {
  const router = Router();

  // Family-wide version gate — every verb under this router, before bodies.
  router.use(fabricVersionGuard);

  const grantNamespace = (req: Request): string => {
    try {
      return resolveProjectNamespace(req.body);
    } catch {
      // Structure is validated (with the flat envelope) inside the handler;
      // a grant check on an unparseable body must not 403 first.
      return "";
    }
  };

  router.post(
    "/mounts",
    requireNamespaceGrant(grantNamespace),
    requireTableGrant(grantNamespace, () => FABRIC_MOUNTS_TABLE, "write"),
    asyncHandler(async (req: Request, res: Response) => {
      const projectNs = resolveProjectNamespace(req.body);
      const payload: FabricMountsPayload = validateMountsPayload(req.body);

      // Substrate idempotency machinery, scoped per namespace like the table
      // writes: identical key+body replays the stored FIRST result; a
      // conflicting body under the same key is 409 IDEMPOTENCY_CONFLICT.
      const headerKey = req.headers["idempotency-key"];
      const headerValue = Array.isArray(headerKey) ? headerKey[0] : headerKey;
      const idempotencyKey =
        (typeof headerValue === "string" && headerValue.trim()) ||
        (payload.idempotency_key ?? "").trim();
      const bodyHash = idempotencyKey
        ? idempotencyBodyHash(req.body ?? null)
        : "";
      if (idempotencyKey) {
        const prior = lookupIdempotentResult(
          projectNs,
          MOUNTS_IDEMPOTENCY_SCOPE,
          idempotencyKey,
        );
        if (prior) {
          if (prior.body_hash !== bodyHash) {
            throw new ApiError(
              `Idempotency-Key '${idempotencyKey}' was already used with a different request body`,
              409,
              "IDEMPOTENCY_CONFLICT",
            );
          }
          res.setHeader("Idempotent-Replayed", "true");
          res.status(prior.status).json(prior.body);
          return;
        }
      }

      const result = await applyFabricMounts(
        projectNs,
        payload,
        getPrincipal(req),
        (event) => auditRequestDenial(req, event),
      );

      // Only a committed (2xx) result is recorded: rolled-back envelopes and
      // transient 503s stay replayable, mirroring the table transaction path.
      if (idempotencyKey) {
        await recordIdempotentResult(
          projectNs,
          MOUNTS_IDEMPOTENCY_SCOPE,
          idempotencyKey,
          bodyHash,
          200,
          result,
        );
      }
      res.status(200).json(result);
    }),
  );

  return router;
}
