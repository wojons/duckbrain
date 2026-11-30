/**
 * DF-2026-30 — Memory Fabric `records:validate` route (PRE-FLIGHT ONLY).
 *
 * Design authority: `docs/design/memory-fabric-protocol-mvp.md` sec 1.1
 * (`POST /api/fabric/v1/records:validate`); client contract
 * `memory-fabric-plugin :: memory_fabric/client.py::validate_record`.
 *
 * The integration worker mounts this router at `/api/fabric/v1`
 * (`app.use("/api/fabric/v1", createFabricRecordsValidateRoutes())`), after
 * `express.json()` like every sibling API route. This module deliberately does
 * NOT mount itself and does not require auth state: it is the pre-flight
 * surface only, so it can be exercised standalone.
 *
 * Wire surface (house flat error envelope `{error, code}` throughout):
 *
 *   POST /records:validate
 *     200 {valid:true, record_id, content_hash, record_bytes}   no violations
 *     200 {valid:false, violations:[{code, field?, detail}]}    closed enum only
 *     400 {error, code:"FABRIC_VERSION_MISSING"}                no X-Fabric-Version
 *     400 {error, code:"FABRIC_VERSION_UNSUPPORTED"}            major != 1
 *     400 {error, code:"FABRIC_BODY_INVALID"}                   malformed body
 *
 * Nothing is persisted, no memory/table writer is called, and no durable state
 * is created (see src/fabric/record-validation.ts for the validation rules and
 * the documented decisions behind each closed-enum violation).
 */
import { Router, Request, Response } from "express";
import {
  FABRIC_VERSION_HEADER,
  fabricVersionGate,
  validateFabricRecord,
} from "../../fabric/record-validation";

/** The verb's wire path under the `/api/fabric/v1` prefix (for docs/capability rows). */
export const FABRIC_RECORDS_VALIDATE_PATH = "/records:validate";

/**
 * The path as Express 5 / path-to-regexp v8 must receive it: `:` starts a
 * parameter there, so the literal colon of the RPC-style verb is escaped with
 * a backslash. `FABRIC_RECORDS_VALIDATE_PATH` stays unescaped because that is
 * the wire/documentation form the adjacent verb family publishes.
 */
export const FABRIC_RECORDS_VALIDATE_PATTERN = "/records\\:validate";

export function createFabricRecordsValidateRoutes(): Router {
  const router: Router = Router();

  router.post(
    FABRIC_RECORDS_VALIDATE_PATTERN,
    (req: Request, res: Response) => {
      // Fail-closed version gate FIRST: no silent default, and a missing
      // header refuses even a body we could have parsed.
      const gate = fabricVersionGate(req.get(FABRIC_VERSION_HEADER));
      if (gate !== null) {
        res.status(400).json(gate);
        return;
      }

      const outcome = validateFabricRecord(req.body);
      if (outcome.status === "malformed") {
        res.status(400).json({ error: outcome.error, code: outcome.code });
        return;
      }
      if (outcome.status === "invalid") {
        res.status(200).json({ valid: false, violations: outcome.violations });
        return;
      }
      res.status(200).json({
        valid: true,
        record_id: outcome.recordId,
        content_hash: outcome.contentHash,
        record_bytes: outcome.recordBytes,
      });
    },
  );

  return router;
}

export default createFabricRecordsValidateRoutes;
