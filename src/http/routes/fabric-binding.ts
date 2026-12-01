/**
 * Memory Fabric — binding verb (DF-2026-31)
 *
 *   GET /api/fabric/v1/binding?session_id=agent-20261129[&project_ns=<ns>]
 *
 * The read half of the binding family from
 * docs/design/memory-fabric-protocol-mvp.md §1.1: the plugin joins its
 * gateway session store to this row and gets back the binding key
 * (`session_id`), the fabric storage `namespace` the row lives in, and the
 * protocol columns (`mode`, `grade`, `last_receipt_turn`,
 * `last_activity_at`, plus the identity/project fields) it needs to scope the
 * turn's mounts.
 *
 * Wire contract:
 *   - every request must carry `X-Fabric-Version: 1` — a missing/blank header
 *     is 400 `FABRIC_VERSION_MISSING`, an unknown major is 400
 *     `FABRIC_VERSION_UNSUPPORTED` (fail-closed: no silent default);
 *   - missing/blank `session_id` is 400 `VALIDATION_ERROR`;
 *   - a malformed `project_ns` is 400 `VALIDATION_ERROR` (never a silent
 *     fallback to the canonical namespace);
 *   - unbound is 404 `{error, code:"NOT_FOUND"}` — the plugin maps 404 to
 *     `None` and treats the session as unscoped;
 *   - a stored row that cannot be trusted is served 200 with grade `unknown`
 *     and `integrity: "inconsistent"` — never a guessed `declared`/`verified`;
 *   - every refusal THIS router produces uses the house flat `{error, code}`
 *     envelope (no nested `error` object, no extra top-level keys). Grant
 *     refusals come from the shared auth helpers unchanged — they answer with
 *     the same shape every other route gets.
 *
 * Scope:
 *   GET reads one binding row; POST (DF-2026-37) writes one through the
 *   registry's `upsertFabricBinding()` under least-privilege enforcement: the
 *   caller needs the namespace grant AND a `fabric_binding` WRITE table grant
 *   (the fabric-writer preset carries it; a token without it is refused 403
 *   `FORBIDDEN` by the shared helper, naming `fabric_binding`). A non-object
 *   body is 400 `FABRIC_BODY_INVALID`; registry refusals surface flat with
 *   their own codes (`422 SCHEMA`, `409 BINDING_CONFLICT`). A 2xx POST answers
 *   the STORED row read back through the same normalizer GET uses, plus
 *   `outcome` and `previous_last_receipt_turn` — 201 inserted, 200 updated.
 *
 *   DF-2026-38 — fail-closed identity: the POST also requires an EXPLICIT
 *   non-blank `project` AND `grade` in the body (the plugin derives both from
 *   lane tags and refuses unscoped grades; the wire now mirrors that). An
 *   identity-less body is answered 422 `BINDING_IDENTITY_REQUIRED` BEFORE
 *   session_id validation, so the refusal names the missing identity rather
 *   than a field error. `grade:"unknown"` is a legal explicit value (the
 *   fail-closed grade); omitting it is not. Residual (documented, unchanged
 *   by this row): the generic declared-table PUT can still store a
 *   project-less row — that shared machinery is out of this row's scope.
 *
 * Mounting (integration owns app wiring):
 *   app.use(FABRIC_API_PREFIX, createFabricBindingRoutes())
 * The router itself answers `/binding`; `FABRIC_BINDING_ROUTE_PATH` is the
 * absolute path a capability row declares.
 *
 * Grants reuse the existing helpers unchanged (namespace grant for the scoped
 * namespace, read grant on the binding table); the global auth middleware is
 * untouched and, with auth disabled, both helpers pass through exactly like
 * every sibling route.
 */

import { Router, Request, Response, NextFunction } from "express";
import { ApiError, asyncHandler } from "../middleware/errorHandler";
import { requireNamespaceGrant, requireTableGrant } from "../../auth/middleware";
import {
  FABRIC_BINDING_TABLE,
  readFabricBinding,
  requireSessionId,
  resolveBindingNamespace,
  upsertFabricBinding,
  type FabricBindingUpsert,
} from "../../fabric/binding-registry";

/** Route family prefix (protocol §1: all fabric routes live under it). */
export const FABRIC_API_PREFIX = "/api/fabric/v1";

/** Absolute path of this verb (what a capability row names). */
export const FABRIC_BINDING_ROUTE_PATH = `${FABRIC_API_PREFIX}/binding`;

/** Protocol header every fabric request carries. */
export const FABRIC_VERSION_HEADER = "X-Fabric-Version";

/** The one major this build speaks. */
export const FABRIC_PROTOCOL_MAJOR = 1;

/** Flat house error envelope — `{error, code}`, nothing else. */
function flatError(
  res: Response,
  status: number,
  code: string,
  message: string,
): void {
  res.status(status).json({ error: message, code });
}

/** Map an ApiError (from the fabric core) onto the flat envelope. */
function flatApiError(res: Response, error: ApiError): void {
  flatError(res, error.status, error.code ?? "INTERNAL_ERROR", error.message);
}

/**
 * Fail-closed version gate.
 *
 * Returns true when the request may proceed. A blank header counts as
 * MISSING (the protocol refuses a missing header rather than defaulting it),
 * and a header whose major cannot be read as `1` is UNSUPPORTED — including
 * non-numeric text: "major unknown" is not a licence to serve.
 */
function fabricVersionAcceptable(req: Request, res: Response): boolean {
  const raw = req.get(FABRIC_VERSION_HEADER);
  if (raw === undefined || raw.trim() === "") {
    flatError(
      res,
      400,
      "FABRIC_VERSION_MISSING",
      `missing required header '${FABRIC_VERSION_HEADER}' (this build speaks major ${FABRIC_PROTOCOL_MAJOR}; the header is never defaulted)`,
    );
    return false;
  }
  const major = /^(\d+)(?:\.|$)/.exec(raw.trim());
  if (!major || Number(major[1]) !== FABRIC_PROTOCOL_MAJOR) {
    flatError(
      res,
      400,
      "FABRIC_VERSION_UNSUPPORTED",
      `unsupported '${FABRIC_VERSION_HEADER}: ${raw.trim()}' (this build speaks major ${FABRIC_PROTOCOL_MAJOR}; v2+ mounts at /api/fabric/v2/*)`,
    );
    return false;
  }
  return true;
}

/** The binding response: every protocol column + the storage namespace. */
function bindingResponse(
  namespace: string,
  result: NonNullable<Awaited<ReturnType<typeof readFabricBinding>>>,
): Record<string, unknown> {
  const { binding } = result;
  return {
    session_id: binding.session_id,
    namespace,
    profile: binding.profile,
    platform: binding.platform,
    chat_id: binding.chat_id,
    thread_id: binding.thread_id,
    project: binding.project,
    task_id: binding.task_id,
    mode: binding.mode,
    grade: binding.grade,
    last_receipt_turn: binding.last_receipt_turn,
    last_activity_at: binding.last_activity_at,
    integrity: result.integrity,
    issues: result.issues,
  };
}

/** The validated scope carried from the gate to the grant helpers. */
function scopedNamespace(req: Request, res: Response): string {
  const scoped = res.locals.fabricBindingNamespace;
  if (typeof scoped === "string" && scoped !== "") return scoped;
  // Unreachable behind the gate; resolving here keeps the helpers honest
  // rather than reading the string "undefined".
  return resolveBindingNamespace(req.query.project_ns);
}

export function createFabricBindingRoutes(): Router {
  const router: Router = Router();

  // 1. Version + scope gate. Both are client errors, both are flat, and both
  //    run BEFORE any grant resolution (fail-closed ordering: a malformed
  //    request must not be answered by an auth decision).
  const versionAndScopeGate = (
    req: Request,
    res: Response,
    next: NextFunction,
  ): void => {
    if (!fabricVersionAcceptable(req, res)) return;
    try {
      res.locals.fabricBindingNamespace = resolveBindingNamespace(
        req.query.project_ns,
      );
    } catch (error) {
      if (error instanceof ApiError) {
        flatApiError(res, error);
        return;
      }
      throw error;
    }
    next();
  };

  // 2./3. The house grant helpers, resolved against the gate's namespace so a
  //       token can never be granted one namespace and read another.
  const namespaceGrant = (req: Request, res: Response, next: NextFunction) =>
    requireNamespaceGrant(() => scopedNamespace(req, res))(req, res, next);
  const tableReadGrant = (req: Request, res: Response, next: NextFunction) =>
    requireTableGrant(
      () => scopedNamespace(req, res),
      () => FABRIC_BINDING_TABLE,
      "read",
    )(req, res, next);
  const tableWriteGrant = (req: Request, res: Response, next: NextFunction) =>
    requireTableGrant(
      () => scopedNamespace(req, res),
      () => FABRIC_BINDING_TABLE,
      "write",
    )(req, res, next);

  // 4. The verb.
  const handler = asyncHandler(async (req: Request, res: Response) => {
    let sessionId: string;
    try {
      sessionId = requireSessionId(req.query.session_id);
    } catch (error) {
      if (error instanceof ApiError) {
        flatApiError(res, error);
        return;
      }
      throw error;
    }

    const namespace = scopedNamespace(req, res);
    const found = await readFabricBinding(sessionId, { namespace });
    if (found === null) {
      flatError(
        res,
        404,
        "NOT_FOUND",
        `no binding for session '${sessionId}' in namespace '${namespace}' (unbound sessions are fail-closed: the plugin treats this as unscoped)`,
      );
      return;
    }

    if (found.integrity === "inconsistent") {
      // Serve the row fail-closed rather than hiding it: the grade is
      // `unknown` and the reasons are named. Logged (never thrown) so a
      // corrupt binding is visible in ops without 500-ing the plugin's turn.
      console.warn(
        "[fabric/binding] inconsistent binding row served fail-closed",
        {
          session_id: found.binding.session_id,
          namespace,
          issues: found.issues,
        },
      );
    }

    res.status(200).json(bindingResponse(namespace, found));
  });

  router.get(
    "/binding",
    versionAndScopeGate,
    namespaceGrant,
    tableReadGrant,
    handler,
  );

  // DF-2026-37 — the write half. Same gate ordering as the read: version +
  // scope first (client errors before auth decisions), then the namespace
  // grant, then the fabric_binding WRITE table grant, then the handler.
  router.post(
    "/binding",
    versionAndScopeGate,
    namespaceGrant,
    tableWriteGrant,
    asyncHandler(async (req: Request, res: Response) => {
      if (
        req.body === undefined ||
        req.body === null ||
        typeof req.body !== "object" ||
        Array.isArray(req.body)
      ) {
        flatError(
          res,
          400,
          "FABRIC_BODY_INVALID",
          "Binding body must be a JSON object: the binding row (session_id required; project, grade, chat_id, thread_id, mode, ... optional) selected by ?project_ns=",
        );
        return;
      }

      // DF-2026-38 — fail-closed identity, BEFORE session_id validation: a
      // body without an explicit non-blank project AND grade is refused with
      // the named code (mirroring the plugin's fail-closed tag grading), so
      // the identity-less probe quotes BINDING_IDENTITY_REQUIRED, not a
      // field-level VALIDATION_ERROR.
      const body = req.body as Record<string, unknown>;
      const identityProject = body.project;
      const identityGrade = body.grade;
      if (
        typeof identityProject !== "string" ||
        identityProject.trim() === "" ||
        typeof identityGrade !== "string" ||
        identityGrade.trim() === ""
      ) {
        flatError(
          res,
          422,
          "BINDING_IDENTITY_REQUIRED",
          "binding rows require an explicit non-blank 'project' and 'grade' (fail-closed identity: the plugin refuses unscoped grades and the wire mirrors it); grade \"unknown\" is a legal explicit value, omitting it is not",
        );
        return;
      }

      // requireSessionId throws a flat 400 VALIDATION_ERROR ApiError, and
      // upsertFabricBinding throws the registry's own ApiErrors (422 SCHEMA /
      // 409 BINDING_CONFLICT) — asyncHandler forwards both to the house flat
      // envelope unchanged, exactly like the records sibling.
      const sessionId = requireSessionId(body.session_id);
      const namespace = scopedNamespace(req, res);
      // The registry re-validates every field it acts on (session_id shape,
      // grade enum, turn canonicalization); the double cast only satisfies
      // the compile-time shape after session_id was just validated.
      const result = await upsertFabricBinding(
        body as unknown as FabricBindingUpsert,
        {
          namespace,
        },
      );

      // Answer the STORED row through the same normalizer the GET serves, so
      // the POST body and a following GET read back identical fields. A
      // read-your-write miss is a 500, never a guessed row.
      const stored = await readFabricBinding(sessionId, { namespace });
      if (stored === null) {
        flatError(
          res,
          500,
          "INTERNAL_ERROR",
          `binding for session '${sessionId}' was written but could not be read back (read-your-write violated)`,
        );
        return;
      }

      res.status(result.outcome === "inserted" ? 201 : 200).json({
        ...bindingResponse(namespace, stored),
        outcome: result.outcome,
        previous_last_receipt_turn: result.previous_last_receipt_turn,
      });
    }),
  );

  return router;
}
