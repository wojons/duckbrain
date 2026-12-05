/**
 * DF-2026-36 — Memory Fabric `POST /api/fabric/v1/records` route (GUARDED
 * WRITE).
 *
 * Design authority: board row DF-2026-36 on top of
 * docs/design/memory-fabric-protocol-mvp.md §1.1. This is the WRITE sibling
 * of the DF-2026-30 pre-flight verb: `records:validate`'s closed violation
 * set (KIND_NOT_IN_ENUM / PROJECT_MISSING / SIZE_OVER_CAP /
 * MULTI_DECISION_RECORD / SNAPSHOT_CITATION_MISSING / HASH_IDEMPOTENCY_CONFLICT)
 * is MANDATORY server-side — every violating record is refused with the house
 * FLAT error envelope {error, code} BEFORE anything persists, code = the
 * violation code itself. A valid record persists through the existing records
 * store (rememberTool) and is receipted into the fabric receipt ledger
 * (observation-hash pattern, src/receipts/fabricReceipt.ts).
 *
 * Standalone router for the /api/fabric/v1 route family — mounted by the
 * daemon bootstrap in src/cli/http.ts exactly like the sibling
 * records:validate / binding / receipts routers ("kept standalone so the
 * fabric family ships without touching the shared route index").
 *
 * Wire surface (house flat error envelope {error, code} throughout):
 *
 *   POST /records   (writer-only: auth = writer token + namespace tableGrants)
 *     201 {valid:true, record_id, content_hash, record_bytes, namespace,
 *          memory:{id,key}, receipt:{status:"recorded", receipt_key,
 *          observation_hash}}
 *     200 …receipt.status:"duplicate"        identical record replay
 *          (content-derived receipt key — duplicate-safe like the ledger)
 *     400 {error, code:"KIND_NOT_IN_ENUM"|"PROJECT_MISSING"|"SIZE_OVER_CAP"|
 *                 "MULTI_DECISION_RECORD"|"SNAPSHOT_CITATION_MISSING"|
 *                 "HASH_IDEMPOTENCY_CONFLICT"}       the mandatory gate
 *     400 {error, code:"FABRIC_BODY_INVALID"}        malformed body / id bound
 *     400 {error, code:"VALIDATION_ERROR"}           project_ns missing
 *     400 {error, code:"FABRIC_VERSION_MISSING"|"FABRIC_VERSION_UNSUPPORTED"}
 *                                                    X-Fabric-Version gate
 *     403 FORBIDDEN                                  grant-less principal
 *     409 {error, code:"IDEMPOTENCY_CONFLICT"}       same key, different body
 *     500 {error, code:"FABRIC_RECEIPT_WRITE_FAILED"} persisted, not receipted
 *
 * Header laws: X-Fabric-Version required (fail-closed, missing = 400 —
 * checked before anything else); Idempotency-Key is SCOPED per project
 * namespace under scope "fabric.records" via the substrate's durable
 * bindings (src/tables/idempotency.ts) — identical key+body replays the
 * stored FIRST result, the same key with a different body is 409. The
 * namespace is derived ONLY from the body's `project_ns` and graded through
 * the same requireNamespaceGrant / requireTableGrant helpers the mounts
 * sibling uses — never a global table, never a principal-derived default.
 *
 * LEGACY write routes (POST /api/memories, table inserts) are deliberately
 * untouched: this verb is ADDITIVE, and their suites are the regression fence.
 */

import { Router, Request, Response } from "express";
import { asyncHandler, ApiError } from "../middleware/errorHandler";
import {
  requireNamespaceGrant,
  requireTableGrant,
  getPrincipal,
} from "../../auth/middleware";
import {
  FABRIC_VERSION_HEADER,
  fabricVersionGate,
} from "../../fabric/record-validation";
import {
  FABRIC_RECORDS_GRANT_TABLE,
  FABRIC_RECORDS_IDEMPOTENCY_SCOPE,
  writeFabricRecord,
  FabricRecordReceiptError,
} from "../../fabric/record-store";
import { resolveProjectNamespace } from "../../fabric/mount-table";
import {
  idempotencyBodyHash,
  lookupIdempotentResult,
  recordIdempotentResult,
} from "../../tables/idempotency";

/** The verb's wire path under the `/api/fabric/v1` prefix. */
export const FABRIC_RECORDS_WRITE_PATH = "/records";

/** Validate the revision precondition before entering the scoped write path. */
export function validExpectedRevision(expected_revision: unknown): boolean {
  return typeof expected_revision === "number" && Number.isSafeInteger(expected_revision) && expected_revision > 0;
}

export interface FabricRecordsRoutesOptions {
  /** Store root override (defaults to the resolved namespaces root). */
  namespacesPath?: string;
}

export function createFabricRecordsRoutes(
  options: FabricRecordsRoutesOptions = {},
): Router {
  const router: Router = Router();

  // Fail-closed X-Fabric-Version gate FIRST — same constant + gate the
  // records:validate sibling uses, so both verbs cannot drift.
  router.use((req: Request, res: Response, next): void => {
    const gate = fabricVersionGate(req.get(FABRIC_VERSION_HEADER));
    if (gate !== null) {
      res.status(400).json(gate);
      return;
    }
    next();
  });

  const grantNamespace = (req: Request): string => {
    try {
      return resolveProjectNamespace(req.body);
    } catch {
      // Structure is answered (with the flat envelope) inside the handler;
      // a grant check on an unparseable body must not 403 first.
      return "";
    }
  };

  router.post(
    FABRIC_RECORDS_WRITE_PATH,
    requireNamespaceGrant(grantNamespace),
    requireTableGrant(grantNamespace, () => FABRIC_RECORDS_GRANT_TABLE, "write"),
    asyncHandler(async (req: Request, res: Response): Promise<void> => {
      // Body shape FIRST (flat FABRIC_BODY_INVALID), then the namespace
      // derivation — a non-object body is a body problem, not a routing one.
      if (
        req.body === undefined ||
        req.body === null ||
        typeof req.body !== "object" ||
        Array.isArray(req.body)
      ) {
        throw new ApiError(
          "Records body must be a JSON object: the record merged with {kind, project, sources, actor} plus the routing field project_ns",
          400,
          "FABRIC_BODY_INVALID",
        );
      }
      const projectNs = resolveProjectNamespace(req.body);

      // Durable substrate idempotency, scoped per namespace + verb like the
      // mounts sibling: identical key+body replays the stored FIRST result;
      // the same key with a different body is a real 409 conflict.
      const headerKey = req.headers["idempotency-key"];
      const headerValue = Array.isArray(headerKey) ? headerKey[0] : headerKey;
      const idempotencyKey =
        (typeof headerValue === "string" && headerValue.trim()) ||
        (typeof req.body?.idempotency_key === "string"
          ? req.body.idempotency_key.trim()
          : "");
      const bodyHash = idempotencyKey
        ? idempotencyBodyHash(req.body ?? null)
        : "";
      if (idempotencyKey) {
        const prior = lookupIdempotentResult(
          projectNs,
          FABRIC_RECORDS_IDEMPOTENCY_SCOPE,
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

      const result = await writeFabricRecord({
        payload: req.body,
        projectNs,
        principal: getPrincipal(req),
        namespacesPath: options.namespacesPath,
        idempotencyKey: idempotencyKey || undefined,
      });

      if (result.status === "refused") {
        // The mandatory gate: 4xx, house flat envelope, code = the closed-set
        // violation code (or FABRIC_BODY_INVALID for malformed input).
        res.status(400).json({ error: result.error, code: result.code });
        return;
      }

      if (result.receipt.status === "conflict") {
        // Same record id re-written with DIFFERENT content: the receipt
        // ledger refuses the re-append as a real conflict. Answer 409 and
        // name both facts — the record version DID persist, the receipt did
        // not (no idempotency binding records a conflict, so a corrected
        // client retry re-answers cleanly).
        res.status(409).json({
          error: `record ${result.recordId} re-written with different content under the same id; the fabric receipt was refused as a conflicting re-append (the new version IS persisted as memory ${result.memoryId})`,
          code: "FABRIC_RECEIPT_CONFLICT",
        });
        return;
      }

      const body = {
        valid: true,
        record_id: result.recordId,
        content_hash: result.contentHash,
        record_bytes: result.recordBytes,
        namespace: result.namespace,
        memory: { id: result.memoryId, key: result.memoryKey },
        receipt: {
          status: result.receipt.status,
          receipt_key: result.receipt.receipt_key,
          observation_hash: result.receipt.observation_hash,
        },
      };

      // Only a committed (2xx) result is recorded; the receipt-ledger
      // duplicate replay (identical record) answers 200 duplicate-safe.
      const status = result.receipt.status === "recorded" ? 201 : 200;
      if (idempotencyKey) {
        await recordIdempotentResult(
          projectNs,
          FABRIC_RECORDS_IDEMPOTENCY_SCOPE,
          idempotencyKey,
          bodyHash,
          status,
          body,
        );
      }
      res.status(status).json(body);
    }),
  );

  // A persisted-but-unreceipted write is a 5xx, never a silent success —
  // the error names both facts; the Idempotency-Key binding makes a client
  // retry replay-safe.
  router.use(
    (
      error: unknown,
      _req: Request,
      res: Response,
      next: (err?: unknown) => void,
    ): void => {
      if (error instanceof FabricRecordReceiptError) {
        res.status(500).json({
          error: error.message,
          code: "FABRIC_RECEIPT_WRITE_FAILED",
        });
        return;
      }
      next(error);
    },
  );

  return router;
}

export default createFabricRecordsRoutes;
