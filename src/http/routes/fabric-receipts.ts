/**
 * Fabric receipt routes (Memory Fabric wire protocol, DF-2026-33).
 *
 * Standalone router for the /api/fabric/v1 route family — mounted by the
 * daemon bootstrap (`app.use("/api/fabric/v1", createFabricReceiptRoutes())`,
 * after authMiddleware, exactly like the sibling /api/receipts mount in
 * src/cli/http.ts). Kept standalone so the fabric family ships without
 * touching the shared route index; the mount line is the integration step.
 *
 *   POST /api/fabric/v1/receipts        append one fabric_receipt/v1
 *     201 { status:"recorded", receipt_key, observation_hash }
 *     200 { status:"duplicate", … }     identical replay (duplicate-safe)
 *     409 { error, code:"FABRIC_RECEIPT_CONFLICT" }
 *                                       conflicting re-append (real conflict)
 *     400 { error, code:"VALIDATION_ERROR" }  closed-essentials violation
 *   GET  /api/fabric/v1/receipts/views  Source × Filter × Mode counts
 *   GET  /api/fabric/v1/receipts        surface description
 *
 * Version gate (protocol §1, fail-closed): every fabric request MUST carry
 * `X-Fabric-Version`; missing or blank = 400 FABRIC_VERSION_MISSING (no
 * silent default), any other major than 1 = 400 FABRIC_VERSION_UNSUPPORTED.
 * Additive fields are minor (v1.x) and accepted.
 *
 * Error envelope: the house FLAT form {error, code} — nothing nested.
 * Unlike /api/receipts, URIs are first-class content in this family and
 * conflicts answer the flat 409 envelope instead of the quarantine shape:
 * the fabric ledger never borrows the session-activity quarantine contract.
 */

import { Router, Request, Response, NextFunction } from "express";
import { asyncHandler, ValidationError } from "../middleware/errorHandler";
import { resolveNamespacesPath } from "../../config/index";
import {
  createFabricReceiptStore,
  deriveReceiptKey,
  queryFabricSourceFilterMode,
  validateFabricReceipt,
  type FabricReceipt,
  type FabricReceiptStoreOptions,
} from "../../receipts/fabricReceipt";

/** The one supported protocol major. */
export const FABRIC_SUPPORTED_MAJOR = 1;

export type FabricVersionGate =
  | { ok: true; major: number; minor: number | null }
  | { ok: false; code: "FABRIC_VERSION_MISSING" | "FABRIC_VERSION_UNSUPPORTED"; error: string };

/**
 * Fail-closed version parsing. Missing/blank → MISSING; non-numeric or a
 * major other than 1 → UNSUPPORTED. "1" and "1.x" (any minor) are accepted.
 */
export function parseFabricVersionHeader(raw: unknown): FabricVersionGate {
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (typeof value !== "string" || value.trim() === "") {
    return {
      ok: false,
      code: "FABRIC_VERSION_MISSING",
      error: "X-Fabric-Version header is required (no silent default)",
    };
  }
  const match = /^(\d+)(?:\.(\d+))?$/.exec(value.trim());
  if (!match) {
    return {
      ok: false,
      code: "FABRIC_VERSION_UNSUPPORTED",
      error: `X-Fabric-Version '${value.slice(0, 32)}' is not a supported version (expected major ${FABRIC_SUPPORTED_MAJOR}, e.g. '1' or '1.0')`,
    };
  }
  const major = Number(match[1]);
  const minor = match[2] === undefined ? null : Number(match[2]);
  if (major !== FABRIC_SUPPORTED_MAJOR) {
    return {
      ok: false,
      code: "FABRIC_VERSION_UNSUPPORTED",
      error: `X-Fabric-Version major ${major} is not supported by this deployment (supported major: ${FABRIC_SUPPORTED_MAJOR})`,
    };
  }
  return { ok: true, major, minor };
}

export interface FabricReceiptsRoutesOptions extends FabricReceiptStoreOptions {
  /** Store root override (defaults to the resolved namespaces root). */
  namespacesPath?: string;
}

export function createFabricReceiptRoutes(
  options: FabricReceiptsRoutesOptions = {},
): Router {
  const router: Router = Router();

  // Fail-closed version gate for EVERY route in this family.
  router.use((req: Request, res: Response, next: NextFunction): void => {
    const gate = parseFabricVersionHeader(req.headers["x-fabric-version"]);
    if (!gate.ok) {
      res.status(400).json({ error: gate.error, code: gate.code });
      return;
    }
    next();
  });

  router.get(["/", "/receipts"], (_req: Request, res: Response): void => {
    res.json({
      receipt_kind: "fabric_receipt/v1",
      protocol: "memory-fabric",
      version: FABRIC_SUPPORTED_MAJOR,
      endpoints: {
        append: "POST /api/fabric/v1/receipts",
        views: "GET /api/fabric/v1/receipts/views",
      },
      idempotency:
        "receipt_key = sha256('{session_id}|{turn}'); identical replay 200, conflicting re-append 409 FABRIC_RECEIPT_CONFLICT; Idempotency-Key accepted (default: receipt_key)",
      version_header: "X-Fabric-Version: 1 (missing/blank → 400 FABRIC_VERSION_MISSING; other major → 400 FABRIC_VERSION_UNSUPPORTED)",
    });
  });

  router.post(
    "/receipts",
    asyncHandler(async (req: Request, res: Response): Promise<void> => {
      // DF-2026-5/6 lesson: guard req.body before any field read — Express 5
      // leaves req.body undefined when no JSON Content-Type was sent.
      if (
        req.body === undefined ||
        req.body === null ||
        typeof req.body !== "object" ||
        Array.isArray(req.body)
      ) {
        throw new ValidationError(
          "Body must be a JSON object carrying a fabric_receipt/v1 receipt",
        );
      }
      const validated = validateFabricReceipt(req.body);
      if (!validated.ok) {
        throw new ValidationError(validated.error);
      }
      const store = createFabricReceiptStore(
        options.namespacesPath ?? resolveNamespacesPath(),
        options,
      );
      const headerKey = req.headers["idempotency-key"];
      const idempotencyKey = Array.isArray(headerKey) ? headerKey[0] : headerKey;
      const result = await store.append(validated.receipt, {
        idempotencyKey: typeof idempotencyKey === "string" ? idempotencyKey : undefined,
      });
      switch (result.status) {
        case "recorded":
          res.status(201).json(result);
          return;
        case "duplicate":
          res.status(200).json(result);
          return;
        case "conflict":
          res.status(409).json({
            error:
              result.reason === "idempotency_key_conflict"
                ? "Idempotency-Key replay carries different content than the originally recorded receipt"
                : "receipt_key re-appended with different canonical content",
            code: "FABRIC_RECEIPT_CONFLICT",
          });
          return;
      }
    }),
  );

  router.get(
    "/receipts/views",
    asyncHandler(async (_req: Request, res: Response): Promise<void> => {
      const report = queryFabricSourceFilterMode(
        options.namespacesPath ?? resolveNamespacesPath(),
      );
      res.json(report);
    }),
  );

  return router;
}

/** Exposed for tests/ops: the key derivation the wire contract pins. */
export { deriveReceiptKey };
export type { FabricReceipt };
