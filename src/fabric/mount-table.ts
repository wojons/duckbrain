/**
 * Memory Fabric mount table (DF-2026-28)
 *
 * The `POST /api/fabric/v1/mounts` verb of the Memory Fabric protocol
 * (docs/design/memory-fabric-protocol-mvp.md §1.1), implemented on the
 * declared-table substrate:
 *
 *   - the mount table is a DECLARED table named `fabric_mounts` inside the
 *     request's `project_ns` — NEVER one global table; the project namespace
 *     is the only partition unit. The declaration goes through the SAME
 *     `declareTable()` core the CLI and MCP tools use (src/tables/declare.ts),
 *     so the schema lands through the declare/evolve review path (journal +
 *     real-loader proof) and the plugin never runs DDL;
 *   - SINGLE synthetic PK `mount_key = lowercase sha256 of exactly
 *     `session_id|uri|slice`` — the substrate enforces single-column PKs only
 *     (composite keyColumns are declarable but inert), which is exactly why
 *     the synthetic key exists;
 *   - columns per protocol: session_id, uri, slice, mounted_at_turn,
 *     last_hit_turn, pinned, token_cost_chars, mounted_by, source_rule.
 *     int64 values are canonical decimal STRINGS in declared rows;
 *   - slices COEXIST per uri; a reslice = new mount_key row + delete of the
 *     old mount_key row in the SAME transaction (mounted_at history carries
 *     over to the new row);
 *   - budget deltas are SERVER-side: the client sends `delta_chars` per mount
 *     and this module applies the arithmetic against the current row inside
 *     one `runTableTransaction` envelope. An absolute `token_cost_chars` in a
 *     mount entry is refused 422 SCHEMA — the read-compute-PATCH lost-update
 *     hazard the protocol names must not be reintroduced through the verb;
 *   - every mount/unmount/reslice of one request rides ONE
 *     `runTableTransaction` envelope (all-or-nothing, one durability barrier,
 *     one change record per action); a bounded serializer contention maps to
 *     the flat retryable 503 SERIALIZER_LOCKED.
 *
 * House error envelope everywhere: flat {error, code}. No wrapped data field.
 */

import crypto from "crypto";
import fs from "fs";

import { ApiError } from "../http/middleware/errorHandler";
import type { AuthPrincipal } from "../auth/middleware";
import { namespaceDir } from "../schema/table-registry";
import {
  declareTable,
  TableDeclareError,
  type DeclareTableSpec,
} from "../tables/declare";
import {
  resolveTableDeclaration,
  runTableTransaction,
  selectTableRows,
} from "../tables/operations";
import type { PolicyAuditSink } from "../tables/policy";

/** Route family prefix — every fabric verb mounts under it. */
export const FABRIC_API_PREFIX = "/api/fabric/v1";

/** The one protocol major this surface speaks. */
export const FABRIC_VERSION_MAJOR = 1;

/** The declared mount table's name (matches `fabric_mount` in the AC grep). */
export const FABRIC_MOUNTS_TABLE = "fabric_mounts";

/**
 * Value used for `mounted_by` when the request carries no authenticated
 * principal (auth "none" — the protocol's actor is the plugin itself).
 */
export const DEFAULT_MOUNTED_BY = "plugin";

/**
 * Per-row request cap: the substrate transaction envelope allows 100 actions;
 * a reslice costs two (insert + delete), so the mounts+reslices budget stays
 * under it and the remainder is left for unmount row deletes (one per row —
 * deletes are pk-addressed).
 */
export const FABRIC_MOUNTS_MAX_ACTIONS = 100;

/** Column list in DB-SUPA-3 type names, protocol order. */
export const FABRIC_MOUNTS_COLUMNS: ReadonlyArray<{
  name: string;
  type: string;
}> = [
  { name: "mount_key", type: "varchar" },
  { name: "session_id", type: "varchar" },
  { name: "uri", type: "varchar" },
  { name: "slice", type: "varchar" },
  { name: "mounted_at_turn", type: "bigint" },
  { name: "last_hit_turn", type: "bigint" },
  { name: "pinned", type: "boolean" },
  { name: "token_cost_chars", type: "bigint" },
  { name: "mounted_by", type: "varchar" },
  { name: "source_rule", type: "varchar" },
];

/**
 * The declaration spec, byte-stable across calls so `declareTable`'s
 * sameCanonicalTable check treats every re-ensure as an identical
 * re-declaration (never an evolution).
 */
export function fabricMountsDeclareSpec(ns: string): DeclareTableSpec {
  return {
    ns,
    table: FABRIC_MOUNTS_TABLE,
    columns: FABRIC_MOUNTS_COLUMNS.map((column) => ({ ...column })),
    primary: "mount_key",
  };
}

/** lowercase sha256 of exactly `session_id|uri|slice`. */
export function mountKey(sessionId: string, uri: string, slice: string): string {
  return crypto
    .createHash("sha256")
    .update(`${sessionId}|${uri}|${slice}`, "utf-8")
    .digest("hex");
}

// ---------------------------------------------------------------------------
// X-Fabric-Version gate (whole /api/fabric/v1 family)
// ---------------------------------------------------------------------------

export type FabricVersionResolution =
  | { ok: true; major: number; minor: number | null }
  | { ok: false; code: "FABRIC_VERSION_MISSING" | "FABRIC_VERSION_UNSUPPORTED" };

/**
 * Parse an `X-Fabric-Version` header value. A missing/blank header is a
 * fail-closed 400 (no silent default); major !== 1 is unsupported; an
 * additive minor suffix (`1.2`) is accepted.
 */
export function resolveFabricVersion(raw: unknown): FabricVersionResolution {
  const value = Array.isArray(raw) ? raw[0] : raw;
  const header = typeof value === "string" ? value.trim() : "";
  if (!header) return { ok: false, code: "FABRIC_VERSION_MISSING" };
  const match = header.match(/^(\d+)(?:\.(\d+))?$/);
  if (!match || Number(match[1]) !== FABRIC_VERSION_MAJOR) {
    return { ok: false, code: "FABRIC_VERSION_UNSUPPORTED" };
  }
  return {
    ok: true,
    major: Number(match[1]),
    minor: match[2] === undefined ? null : Number(match[2]),
  };
}

// ---------------------------------------------------------------------------
// request payload
// ---------------------------------------------------------------------------

export interface FabricMountEntry {
  uri: string;
  slice: string;
  pinned: boolean;
  source_rule: string;
  /** Server-side budget DELTA in chars — never an absolute budget. */
  delta_chars: number;
}

export interface FabricResliceEntry {
  mount_key: string;
  slice: string;
}

export interface FabricMountsPayload {
  session_id: string;
  turn: number;
  project_ns: string;
  mounts: FabricMountEntry[];
  unmounts: string[];
  reslices: FabricResliceEntry[];
  idempotency_key?: string;
}

export interface FabricMountRejection {
  uri: string;
  reason: string;
  detail: string;
}

export interface FabricMountsResult {
  /** Mount rows applied (upserts landed) — the protocol's `applied`. */
  applied: number;
  rejected: FabricMountRejection[];
  /** The declared table's DB-SUPA-6 version (bumped by evolve operations). */
  table_version: number;
  // Additive fields (protocol: additive response fields are allowed).
  project_ns: string;
  table: string;
  /** Rows deleted by `unmounts` (every slice of the named uri). */
  unmounted: number;
  /** Reslice operations applied (each = insert new + delete old). */
  resliced: number;
  durability: string;
}

/**
 * Extract + validate `project_ns` from a request body. The namespace is the
 * ONLY partition derivation — it is never inferred from the principal, the
 * uri, or any global default.
 */
export function resolveProjectNamespace(body: unknown): string {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw new ApiError(
      "Mounts body must be a JSON object",
      400,
      "VALIDATION_ERROR",
    );
  }
  const raw = (body as { project_ns?: unknown }).project_ns;
  const ns = typeof raw === "string" ? raw.trim() : "";
  if (!ns) {
    throw new ApiError(
      "project_ns is required: the fabric_mounts table is declared per project namespace, never globally",
      400,
      "VALIDATION_ERROR",
    );
  }
  return ns;
}

function asStringArray(value: unknown, field: string): string[] {
  if (value === undefined || value === null) return [];
  if (
    !Array.isArray(value) ||
    value.some((entry) => typeof entry !== "string" || entry.trim() === "")
  ) {
    throw new ApiError(
      `${field} must be an array of non-empty strings`,
      400,
      "VALIDATION_ERROR",
    );
  }
  return value as string[];
}

function requireInt(value: unknown, field: string): number {
  if (typeof value !== "number" || !Number.isInteger(value)) {
    throw new ApiError(
      `${field} must be an integer, got ${JSON.stringify(value ?? null)}`,
      422,
      "SCHEMA",
    );
  }
  return value;
}

/** Validate the mounts payload (protocol body shape). Throws flat ApiErrors. */
export function validateMountsPayload(body: unknown): FabricMountsPayload {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw new ApiError(
      "Mounts body must be a JSON object",
      400,
      "VALIDATION_ERROR",
    );
  }
  const raw = body as Record<string, unknown>;

  const sessionId = typeof raw.session_id === "string" ? raw.session_id.trim() : "";
  if (!sessionId) {
    // Protocol: 409 SESSION_IDENTITY_UNRESOLVED, fail-closed (no anonymous mounts).
    throw new ApiError(
      "session_id is missing or blank: a mount without a resolved session identity is refused",
      409,
      "SESSION_IDENTITY_UNRESOLVED",
    );
  }

  const turn = requireInt(raw.turn, "turn");
  if (turn < 0) {
    throw new ApiError("turn must be >= 0", 422, "SCHEMA");
  }

  const mountsRaw = raw.mounts === undefined ? [] : raw.mounts;
  if (!Array.isArray(mountsRaw)) {
    throw new ApiError("mounts must be an array", 422, "SCHEMA");
  }
  const mounts: FabricMountEntry[] = mountsRaw.map((entry, index) => {
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) {
      throw new ApiError(
        `mounts[${index}] must be an object`,
        422,
        "SCHEMA",
      );
    }
    const row = entry as Record<string, unknown>;
    const uri = typeof row.uri === "string" ? row.uri.trim() : "";
    const slice = typeof row.slice === "string" ? row.slice.trim() : "";
    if (!uri) {
      throw new ApiError(
        `mounts[${index}].uri is required`,
        422,
        "SCHEMA",
      );
    }
    if (!slice) {
      throw new ApiError(
        `mounts[${index}].slice is required`,
        422,
        "SCHEMA",
      );
    }
    if (row.token_cost_chars !== undefined) {
      // The budget column is server-owned: an absolute value from the client
      // is exactly the lost-update shape the protocol removed.
      throw new ApiError(
        `mounts[${index}].token_cost_chars is server-owned: send delta_chars (the server applies the arithmetic)`,
        422,
        "SCHEMA",
      );
    }
    return {
      uri,
      slice,
      pinned: row.pinned === undefined ? false : row.pinned === true,
      source_rule: typeof row.source_rule === "string" ? row.source_rule.trim() : "",
      delta_chars: requireInt(row.delta_chars ?? 0, `mounts[${index}].delta_chars`),
    };
  });

  const unmounts = asStringArray(raw.unmounts, "unmounts");
  const reslicesRaw = raw.reslices === undefined ? [] : raw.reslices;
  if (!Array.isArray(reslicesRaw)) {
    throw new ApiError("reslices must be an array", 422, "SCHEMA");
  }
  const reslices: FabricResliceEntry[] = reslicesRaw.map((entry, index) => {
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) {
      throw new ApiError(
        `reslices[${index}] must be an object with mount_key and slice`,
        422,
        "SCHEMA",
      );
    }
    const row = entry as Record<string, unknown>;
    const mountKeyValue = typeof row.mount_key === "string" ? row.mount_key.trim() : "";
    const slice = typeof row.slice === "string" ? row.slice.trim() : "";
    if (!mountKeyValue || !slice) {
      throw new ApiError(
        `reslices[${index}] needs a non-empty mount_key and slice`,
        422,
        "SCHEMA",
      );
    }
    return { mount_key: mountKeyValue, slice };
  });

  if (typeof raw.idempotency_key !== "undefined" && typeof raw.idempotency_key !== "string") {
    throw new ApiError("idempotency_key must be a string", 400, "VALIDATION_ERROR");
  }

  return {
    session_id: sessionId,
    turn,
    project_ns: "",
    mounts,
    unmounts,
    reslices,
    idempotency_key:
      typeof raw.idempotency_key === "string" ? raw.idempotency_key : undefined,
  };
}

// ---------------------------------------------------------------------------
// declaration
// ---------------------------------------------------------------------------

/**
 * Ensure the `fabric_mounts` declared table exists in `ns` with the protocol
 * contract. Goes through `declareTable()` — the declare/evolve-reviewed path
 * (cross-process DDL fence, schema validation BEFORE the atomic switch,
 * journal entry, real-loader proof). An identical existing declaration is a
 * no-op; a DIFFERENT existing contract is refused (evolution must go through
 * the explicit alter ops — the plugin never reshapes the table).
 */
export async function ensureFabricMountsTable(ns: string): Promise<void> {
  if (!fs.existsSync(namespaceDir(ns))) {
    throw new ApiError(
      `Namespace '${ns}' does not exist`,
      404,
      "NOT_FOUND",
    );
  }
  try {
    await declareTable(fabricMountsDeclareSpec(ns));
  } catch (error) {
    if (error instanceof TableDeclareError) {
      if (error.kind === "usage") {
        // The spec above is fixed; a usage error can only mean the namespace
        // name itself is malformed — a request-shape refusal.
        throw new ApiError(error.message, 400, "VALIDATION_ERROR");
      }
      throw new ApiError(
        error.message,
        409,
        error.code ?? "DECLARATION_REFUSED",
      );
    }
    throw error;
  }
}

// ---------------------------------------------------------------------------
// the verb
// ---------------------------------------------------------------------------

interface CurrentRowLookup {
  byMountKey: (key: string) => Promise<Record<string, unknown> | null>;
  byUri: (uri: string) => Promise<Record<string, unknown>[]>;
}

/** Read the session's current rows through the substrate SELECT (PostgREST filters). */
async function readCurrentRows(
  ns: string,
  sessionId: string,
): Promise<CurrentRowLookup> {
  const byMountKey = async (
    key: string,
  ): Promise<Record<string, unknown> | null> => {
    const result = await selectTableRows(ns, FABRIC_MOUNTS_TABLE, {
      filters: { mount_key: `eq.${key}` },
      limit: 1,
    });
    return result.rows[0] ?? null;
  };
  const byUri = async (uri: string): Promise<Record<string, unknown>[]> => {
    const result = await selectTableRows(ns, FABRIC_MOUNTS_TABLE, {
      filters: { session_id: `eq.${sessionId}`, uri: `eq.${uri}` },
    });
    return result.rows;
  };
  return { byMountKey, byUri };
}

function int64Text(value: unknown, field: string): number {
  // Declared int64 values are canonical decimal STRINGS (JS numbers are
  // rejected so precision never crosses the safe-integer boundary).
  if (typeof value !== "string" || !/^-?\d+$/.test(value)) {
    throw new ApiError(
      `${field} is not a canonical int64 string: ${JSON.stringify(value ?? null)}`,
      500,
      "INTERNAL_ERROR",
    );
  }
  return Number(value);
}

/**
 * Apply one mounts request as ONE transaction envelope.
 *
 * `ns` MUST be the request's project_ns (see resolveProjectNamespace). All
 *-or-nothing: any failing action rolls the whole envelope back. A bounded
 * wait on the namespace write serializer surfaces as flat 503
 * SERIALIZER_LOCKED (retryable).
 */
export async function applyFabricMounts(
  ns: string,
  payload: FabricMountsPayload,
  principal?: AuthPrincipal,
  auditPolicyDenial?: PolicyAuditSink,
): Promise<FabricMountsResult> {
  validateMountsPayload({ ...payload, project_ns: ns });

  await ensureFabricMountsTable(ns);

  const declaration = resolveTableDeclaration(ns, FABRIC_MOUNTS_TABLE);
  const tableVersion = declaration.schemaVersion ?? 1;
  const mountedBy = principal?.name ?? DEFAULT_MOUNTED_BY;
  const turnText = String(payload.turn);

  const { byMountKey, byUri } = await readCurrentRows(ns, payload.session_id);

  const rejected: FabricMountRejection[] = [];
  const actions: Array<Record<string, unknown>> = [];
  const mountIndexes = new Set<number>();
  const resliceInsertIndexes = new Set<number>();
  let unmountedRows = 0;
  let resliceOps = 0;

  const totalActions =
    payload.mounts.length + payload.reslices.length * 2;
  if (totalActions > FABRIC_MOUNTS_MAX_ACTIONS) {
    throw new ApiError(
      `This request would need ${totalActions} transaction actions; the envelope cap is ${FABRIC_MOUNTS_MAX_ACTIONS} — split it across turns`,
      400,
      "VALIDATION_ERROR",
    );
  }

  // Mounts: upsert with server-side budget delta arithmetic.
  for (const entry of payload.mounts) {
    const key = mountKey(payload.session_id, entry.uri, entry.slice);
    const existing = await byMountKey(key);
    const delta = entry.delta_chars;
    const priorBudget =
      existing === null ? 0 : int64Text(existing.token_cost_chars, "token_cost_chars");
    const nextBudget = priorBudget + delta;
    if (nextBudget < 0) {
      // The protocol's example rejection reason: a delta that would drive the
      // mounted row's budget below zero is refused per-row. This is the
      // non-negative ledger floor, NOT a layer ceiling — ceilings stay
      // plugin-side and receipted, never DuckBrain-enforced.
      rejected.push({
        uri: entry.uri,
        reason: "BUDGET_FLOOR",
        detail: `delta_chars ${delta} would drive slice '${entry.slice}' below zero (current ${priorBudget})`,
      });
      continue;
    }
    const row: Record<string, unknown> = {
      mount_key: key,
      session_id: payload.session_id,
      uri: entry.uri,
      slice: entry.slice,
      // History: the ORIGINAL mount turn survives an update; only last_hit_turn moves.
      mounted_at_turn: existing === null ? turnText : String(existing.mounted_at_turn),
      last_hit_turn: turnText,
      pinned: entry.pinned,
      token_cost_chars: String(nextBudget),
      mounted_by: mountedBy,
      source_rule: entry.source_rule || String(existing?.source_rule ?? ""),
    };
    mountIndexes.add(actions.length);
    actions.push({
      op: "upsert",
      table: FABRIC_MOUNTS_TABLE,
      pk: `eq.${key}`,
      row,
    });
  }

  // Reslices: insert the NEW mount_key row (inheriting the old row's
  // provenance + budget — history preserved) and delete the old row, in the
  // same envelope.
  for (const reslice of payload.reslices) {
    const existing = await byMountKey(reslice.mount_key);
    if (existing === null) {
      rejected.push({
        uri: reslice.mount_key,
        reason: "UNKNOWN_MOUNT_KEY",
        detail: `no mounted row for mount_key ${reslice.mount_key} in session ${payload.session_id}`,
      });
      continue;
    }
    const newKey = mountKey(
      payload.session_id,
      String(existing.uri),
      reslice.slice,
    );
    const newRow: Record<string, unknown> = {
      mount_key: newKey,
      session_id: payload.session_id,
      uri: existing.uri,
      slice: reslice.slice,
      mounted_at_turn: String(existing.mounted_at_turn),
      last_hit_turn: turnText,
      pinned: existing.pinned === true,
      token_cost_chars: String(existing.token_cost_chars),
      mounted_by: mountedBy,
      source_rule: String(existing.source_rule ?? ""),
    };
    resliceInsertIndexes.add(actions.length);
    actions.push({
      op: "upsert",
      table: FABRIC_MOUNTS_TABLE,
      pk: `eq.${newKey}`,
      row: newRow,
    });
    actions.push({
      op: "delete",
      table: FABRIC_MOUNTS_TABLE,
      pk: `eq.${reslice.mount_key}`,
    });
    resliceOps += 1;
  }

  // Unmounts: every slice row of (session_id, uri) — a uri leaves whole.
  for (const uri of payload.unmounts) {
    const rows = await byUri(uri);
    if (rows.length === 0) {
      rejected.push({
        uri,
        reason: "NOT_MOUNTED",
        detail: `session ${payload.session_id} has no mounted rows for ${uri}`,
      });
      continue;
    }
    for (const row of rows) {
      actions.push({
        op: "delete",
        table: FABRIC_MOUNTS_TABLE,
        pk: `eq.${String(row.mount_key)}`,
      });
      unmountedRows += 1;
    }
  }

  // Unmount row deletes can push the envelope over its cap even when the
  // mounts+reslices budget fit — re-check with the final action list.
  if (actions.length > FABRIC_MOUNTS_MAX_ACTIONS) {
    throw new ApiError(
      `This request expands to ${actions.length} transaction actions (unmounts delete one row per slice); the envelope cap is ${FABRIC_MOUNTS_MAX_ACTIONS} — split it across turns`,
      400,
      "VALIDATION_ERROR",
    );
  }

  // Nothing to write: an empty envelope is refused by the substrate, so a
  // pure-miss request (all unmounts/reslices unknown) answers directly.
  if (actions.length === 0) {
    return {
      applied: 0,
      rejected,
      table_version: tableVersion,
      project_ns: ns,
      table: FABRIC_MOUNTS_TABLE,
      unmounted: 0,
      resliced: 0,
      durability: "none",
    };
  }

  const outcome = await runTableTransaction(ns, actions, principal, {
    auditPolicyDenial,
  });
  if (!outcome.ok) {
    // Flat envelope; the substrate's own status/code (e.g. 503
    // SERIALIZER_LOCKED retryable, 404 for a row that vanished mid-flight).
    throw new ApiError(outcome.message, outcome.status, outcome.code);
  }

  const applied = outcome.results.filter(
    (result) =>
      mountIndexes.has(result.index) ||
      resliceInsertIndexes.has(result.index),
  ).length;

  return {
    applied,
    rejected,
    table_version: tableVersion,
    project_ns: ns,
    table: FABRIC_MOUNTS_TABLE,
    unmounted: unmountedRows,
    resliced: resliceOps,
    durability: outcome.durability.achieved,
  };
}
