/**
 * Memory Fabric — binding registry (DF-2026-31)
 *
 * Storage side of the fabric binding verb described in
 * docs/design/memory-fabric-protocol-mvp.md §1.1
 * (`GET /api/fabric/v1/binding`): a DECLARED substrate table named
 * `fabric_binding` whose single primary key is `session_id`.
 *
 * Why a dedicated module (and not a route-local file read):
 *   - The table declaration is protocol data, not route data. Integration
 *     mounts the router later and a boot hook has to be able to declare the
 *     table without duplicating the column list here, in the route, and in
 *     whatever the plugin writer calls.
 *   - The application-enforced identity rules ("(chat_id, thread_id)
 *     uniqueness is application-enforced, not a composite PK") belong on the
 *     WRITE path, next to the row they govern — never on the read path.
 *
 * Substrate law this module obeys:
 *   - SINGLE-column primary key. `session_id` is the PK; the
 *     `(chat_id, thread_id)` uniqueness rule is enforced in THIS module (the
 *     substrate cannot express it: composite keyColumns are declarable but
 *     inert today).
 *   - Declared columns only; `int64` travels as a canonical base-10 STRING
 *     and `timestamp` as a canonical UTC instant (the declared-value
 *     normalizer in src/serialization/schemaTypes.ts owns both rules — this
 *     module never re-implements them, it pre-validates only enough to name
 *     the fabric-level refusal code).
 *   - The table lives at `tables/fabric_binding/current.jsonl` (the SUPA-6
 *     append-log shape for schema.json tables), so a re-bind is a NEW ROW
 *     IMAGE: the substrate's version folding serves the newest image, the
 *     older ones stay as history, and there is no in-place rewrite to fence.
 *
 * Read path: `readFabricBinding()` performs no writes and never declares the
 * table — an undeclared/absent table is an honest "unbound" (404 at the
 * route), not a hidden DDL side effect.
 *
 * Fail-closed grading: a stored row that cannot be trusted (grade outside the
 * enum, missing session identity, malformed turn/activity) is served with
 * grade `unknown` and `integrity: "inconsistent"`. It is never upgraded to a
 * guess of `declared`/`verified` — the plugin treats an unknown grade as an
 * unscoped session.
 */

import fs from "fs";
import path from "path";
import { ApiError } from "../http/middleware/errorHandler";
import { namespaceDir, getTable, invalidateTableRegistry, type TableDeclaration } from "../schema/table-registry";
import {
  buildSelectPlan,
  coerceRowAgainstDeclaration,
  executeSelectPlan,
  findRowByPk,
} from "../duckdb/table-store";
import { declareTable } from "../tables/declare";
import { upsertTableRow } from "../tables/operations";
import { SCHEMA_FILE_NAME } from "../serialization/schemaRegistry";

/** Canonical fabric storage namespace (protocol §1.1: "a declared fabric table"). */
export const FABRIC_BINDING_NAMESPACE = "fabric";

/** Declared table name for the binding row family. */
export const FABRIC_BINDING_TABLE = "fabric_binding";

/** The table's single primary key (substrate single-column PK law). */
export const FABRIC_BINDING_PRIMARY = "session_id";

/** Closed grade enum; anything else reads back as `unknown`. */
export const FABRIC_BINDING_GRADES = ["declared", "verified", "unknown"] as const;
export type FabricBindingGrade = (typeof FABRIC_BINDING_GRADES)[number];

/**
 * Declared columns, in the CLI/DB-SUPA-3 type vocabulary `declareTable` takes.
 * `declareTable` maps them onto the SUPA-6 canonical declared types
 * (varchar → string, bigint → int64, timestamp → timestamp).
 */
export const FABRIC_BINDING_COLUMNS = [
  { name: FABRIC_BINDING_PRIMARY, type: "varchar" },
  { name: "profile", type: "varchar" },
  { name: "platform", type: "varchar" },
  { name: "chat_id", type: "varchar" },
  { name: "thread_id", type: "varchar" },
  { name: "project", type: "varchar" },
  { name: "task_id", type: "varchar" },
  { name: "mode", type: "varchar" },
  { name: "grade", type: "varchar" },
  /**
   * Provenance of the binding write — the plugin seam emits
   * `source="scheduler-lane-wake"` (MFH-008/S2). Added by DF-2026-40 as a
   * NULLABLE column; existing 11-column declarations are evolved in place by
   * `ensureFabricBindingTable` (addColumn, null backfill).
   */
  { name: "source", type: "varchar" },
  { name: "last_receipt_turn", type: "bigint" },
  { name: "last_activity_at", type: "timestamp" },
] as const;

/** Namespace names follow the declaration rule (`declareTable` NAME_PATTERN). */
const NAMESPACE_PATTERN = /^[a-z0-9_-]+$/;

/**
 * Session ids come from the gateway session store. The charset is deliberately
 * permissive (ids like `agent-20261129`, `s-123`, `tg:42:topic-2` are all
 * legal) but never whitespace/control characters, and it must start
 * alphanumeric so the value can never be read as a PostgREST filter operator
 * once it is bound into a declared-table WHERE clause.
 */
const SESSION_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@#+=,-]{0,199}$/;

const INT64_CANONICAL_PATTERN = /^(0|[1-9][0-9]*)$/;

/** Wire row for one binding (all protocol columns + the PK). */
export interface FabricBindingRow {
  session_id: string;
  profile: string | null;
  platform: string | null;
  chat_id: string | null;
  thread_id: string | null;
  project: string | null;
  task_id: string | null;
  mode: string | null;
  grade: FabricBindingGrade;
  /** Provenance of the write (`scheduler-lane-wake`, ...); null when absent. */
  source: string | null;
  /** Canonical base-10 int64 string, or null when the stored value is unusable. */
  last_receipt_turn: string | null;
  /** Canonical UTC instant (`...Z`), or null when the stored value is unusable. */
  last_activity_at: string | null;
}

/** A binding row plus the namespace it was read from and its integrity verdict. */
export interface FabricBindingReadResult {
  namespace: string;
  binding: FabricBindingRow;
  /**
   * `ok` when every stored value is usable; `inconsistent` when the row is
   * served fail-closed (grade forced to `unknown`). Diagnostic only — the
   * grade is what consumers act on.
   */
  integrity: "ok" | "inconsistent";
  /** Named reasons for an `inconsistent` verdict (never empty when inconsistent). */
  issues: string[];
}

/**
 * Fabric-level schema refusal: a binding payload that cannot be stored
 * faithfully. 422 + `SCHEMA`, the code the protocol reserves for a body that
 * does not fit the declared table.
 */
export class FabricBindingSchemaError extends ApiError {
  constructor(message: string) {
    super(message, 422, "SCHEMA");
    this.name = "FabricBindingSchemaError";
  }
}

/**
 * Fabric-level admission conflict: the row is well-formed but the
 * application-enforced binding rules refuse it. 409 + `BINDING_CONFLICT`
 * (the documented code for the binding family). `reason` is the
 * machine-readable distinction, so one wire code never has to be parsed out
 * of prose:
 *   - SESSION_IDENTITY_MISMATCH — this session is already bound to a
 *     different (chat_id, thread_id) identity;
 *   - IDENTITY_ALREADY_BOUND    — this (chat_id, thread_id) is already bound
 *     to a different session;
 *   - RECEIPT_TURN_REGRESSION   — last_receipt_turn would move backwards.
 * Replaying the SAME turn is explicitly allowed (receipt dedupe gate).
 */
export class FabricBindingConflictError extends ApiError {
  readonly reason:
    | "SESSION_IDENTITY_MISMATCH"
    | "IDENTITY_ALREADY_BOUND"
    | "RECEIPT_TURN_REGRESSION";

  constructor(reason: FabricBindingConflictError["reason"], message: string) {
    super(`binding conflict (${reason}): ${message}`, 409, "BINDING_CONFLICT");
    this.name = "FabricBindingConflictError";
    this.reason = reason;
  }
}

function isNotFound(error: unknown): boolean {
  return error instanceof ApiError && error.status === 404;
}

/**
 * Resolve the namespace a binding read/write addresses.
 *
 * `undefined` means the canonical fabric namespace; `project_ns` (assignments
 * and tests) selects another DECLARED-table namespace. Invalid names are a
 * 400 VALIDATION_ERROR — never a silent fallback to the canonical namespace,
 * which would let a typo read a different scope's binding.
 */
export function resolveBindingNamespace(raw?: unknown): string {
  if (raw === undefined) return FABRIC_BINDING_NAMESPACE;
  if (typeof raw !== "string" || raw.trim() === "") {
    throw new ApiError(
      "Query parameter 'project_ns' must be a non-empty namespace name when given",
      400,
      "VALIDATION_ERROR",
    );
  }
  const namespace = raw.trim();
  if (!NAMESPACE_PATTERN.test(namespace)) {
    throw new ApiError(
      `Query parameter 'project_ns' must match ${NAMESPACE_PATTERN.source} (lowercase letters, digits, '-', '_'), got '${namespace}'`,
      400,
      "VALIDATION_ERROR",
    );
  }
  return namespace;
}

/** Validate a session id and return it verbatim (no normalization). */
export function requireSessionId(raw: unknown): string {
  if (typeof raw !== "string" || raw.trim() === "") {
    throw new ApiError(
      "Query parameter 'session_id' is required and must be a non-empty string",
      400,
      "VALIDATION_ERROR",
    );
  }
  const sessionId = raw.trim();
  if (!SESSION_ID_PATTERN.test(sessionId)) {
    throw new ApiError(
      `Query parameter 'session_id' must start alphanumeric and contain only letters, digits, '.', '_', ':', '@', '#', '+', '=', ',' or '-' (max 200 chars), got '${sessionId}'`,
      400,
      "VALIDATION_ERROR",
    );
  }
  return sessionId;
}

/**
 * Declare the `fabric_binding` table in `namespace` when it is absent.
 *
 * Idempotent: an identical existing contract is a no-op, and two concurrent
 * callers land on the declaration fence (`declareTable` is idempotent for an
 * identical contract). Returns whether this call performed the declaration.
 * NOT called by the read path.
 */
export async function ensureFabricBindingTable(
  namespace: string = FABRIC_BINDING_NAMESPACE,
): Promise<{
  namespace: string;
  table: string;
  created: boolean;
  migrated: boolean;
  path: string;
}> {
  const ns = resolveBindingNamespace(namespace);
  const nsDir = namespaceDir(ns);
  fs.mkdirSync(nsDir, { recursive: true });
  const declarationPath = path.join(nsDir, SCHEMA_FILE_NAME);
  try {
    const existing = getTable(ns, FABRIC_BINDING_TABLE);
    // DF-2026-40 — the `source` column was added after the first family
    // shipped. A pre-existing declaration is EVOLVED in place (nullable
    // addColumn, null backfill) instead of being force-redeclared (which the
    // declare core refuses 409 EVOLUTION_REQUIRED for a populated table).
    let migrated = false;
    if (!existing.columns.some((column) => column.name === "source")) {
      const { addColumn } = await import("../serialization/ddl.js");
      // addColumn takes the CANONICAL declared type (string), not the CLI
      // alias (varchar) declareTable maps onto it.
      await addColumn(ns, {
        table: FABRIC_BINDING_TABLE,
        column: { name: "source", type: "string", nullable: true },
        policy: "null",
      });
      invalidateTableRegistry(ns);
      migrated = true;
    }
    return {
      namespace: ns,
      table: FABRIC_BINDING_TABLE,
      created: false,
      migrated,
      path: declarationPath,
    };
  } catch (error) {
    if (!isNotFound(error)) throw error;
  }
  const declared = await declareTable({
    ns,
    table: FABRIC_BINDING_TABLE,
    columns: FABRIC_BINDING_COLUMNS.map((column) => ({ ...column })),
    primary: FABRIC_BINDING_PRIMARY,
  });
  // The registry caches the schema document; the new declaration must be
  // visible to the very next read of this process.
  invalidateTableRegistry(ns);
  return {
    namespace: ns,
    table: FABRIC_BINDING_TABLE,
    created: true,
    migrated: false,
    path: declared.path,
  };
}

/** The declared binding table, or null when the namespace has no declaration. */
function bindingDeclarationOrNull(namespace: string): TableDeclaration | null {
  try {
    return getTable(namespace, FABRIC_BINDING_TABLE);
  } catch (error) {
    if (isNotFound(error)) return null;
    throw error;
  }
}

function nullableText(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

/**
 * Canonical base-10 int64 text for a stored/input value, or null.
 * Accepts the stored number/bigint (DuckDB BIGINT) and the protocol's
 * canonical string form. Negative values are not a turn.
 */
function canonicalTurn(value: unknown): string | null {
  if (typeof value === "bigint") {
    return value >= 0n ? value.toString() : null;
  }
  if (typeof value === "number") {
    return Number.isSafeInteger(value) && value >= 0 ? String(value) : null;
  }
  if (typeof value === "string") {
    return INT64_CANONICAL_PATTERN.test(value) ? value : null;
  }
  return null;
}

/** Canonical UTC instant for a stored/input timestamp, or null. */
function canonicalInstant(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  let millis: number;
  if (value instanceof Date) {
    millis = value.getTime();
  } else if (typeof value === "number") {
    millis = value;
  } else if (typeof value === "string") {
    millis = Date.parse(value);
  } else {
    return null;
  }
  if (!Number.isFinite(millis)) return null;
  const iso = new Date(millis).toISOString();
  return iso === "Invalid Date" ? null : iso;
}

/**
 * Normalize one stored row into the wire shape, failing closed.
 *
 * The grade is served ONLY when the row is fully trustworthy: a stored grade
 * outside the enum, a missing session identity, an unparseable turn or an
 * unparseable activity instant all collapse the grade to `unknown` and name
 * the reason. Nothing is invented: an unusable scalar is served as null, never
 * as a coerced placeholder.
 */
function normalizeStoredBinding(
  raw: Record<string, unknown>,
  expectedSessionId: string,
): { binding: FabricBindingRow; integrity: "ok" | "inconsistent"; issues: string[] } {
  const issues: string[] = [];

  const sessionId = nullableText(raw[FABRIC_BINDING_PRIMARY]);
  if (sessionId === null) issues.push("session_id_missing");
  else if (sessionId !== expectedSessionId) issues.push("session_id_mismatch");

  const chatId = nullableText(raw.chat_id);
  const threadId = nullableText(raw.thread_id);
  if (chatId === null || threadId === null) {
    issues.push("session_identity_missing");
  }

  const storedGrade = nullableText(raw.grade);
  let grade: FabricBindingGrade = "unknown";
  if (storedGrade === null) {
    issues.push("grade_missing");
  } else if (!(FABRIC_BINDING_GRADES as readonly string[]).includes(storedGrade)) {
    issues.push(`grade_not_in_enum:${storedGrade}`);
  } else {
    grade = storedGrade as FabricBindingGrade;
  }

  const turn = canonicalTurn(raw.last_receipt_turn);
  if (turn === null) issues.push("last_receipt_turn_unusable");

  const activity = canonicalInstant(raw.last_activity_at);
  if (activity === null) issues.push("last_activity_at_unusable");

  return {
    binding: {
      session_id: expectedSessionId,
      profile: nullableText(raw.profile),
      platform: nullableText(raw.platform),
      chat_id: chatId,
      thread_id: threadId,
      project: nullableText(raw.project),
      task_id: nullableText(raw.task_id),
      mode: nullableText(raw.mode),
      // Fail closed: a single integrity problem means the row's own grade
      // claim cannot be trusted, so it is served as `unknown`.
      grade: issues.length === 0 ? grade : "unknown",
      source: nullableText(raw.source),
      last_receipt_turn: turn,
      last_activity_at: activity,
    },
    integrity: issues.length === 0 ? "ok" : "inconsistent",
    issues,
  };
}

/**
 * Read one binding row. Pure read: no declaration, no write, no mutation of
 * the namespace directory. `null` = unbound (the route answers 404, which the
 * plugin maps to `None`).
 */
export async function readFabricBinding(
  sessionId: string,
  options: { namespace?: string } = {},
): Promise<FabricBindingReadResult | null> {
  const namespace = resolveBindingNamespace(options.namespace);
  const declaration = bindingDeclarationOrNull(namespace);
  if (declaration === null) return null; // no declared table ⇒ nothing is bound

  // The value is bound as `eq.<id>` rather than bare: a bare value whose text
  // contains a dot would be parsed as a PostgREST operator prefix.
  const plan = buildSelectPlan(declaration, {
    filters: { [FABRIC_BINDING_PRIMARY]: `eq.${sessionId}` },
    limit: 1,
  });
  const { rows } = await executeSelectPlan(
    namespaceDir(namespace),
    declaration,
    plan,
  );
  const raw = rows[0];
  if (!raw) return null;
  const normalized = normalizeStoredBinding(raw, sessionId);
  return { namespace, ...normalized };
}

/** Every current binding row in a namespace (newest image per session). */
async function currentBindingRows(
  declaration: TableDeclaration,
  namespace: string,
): Promise<Record<string, unknown>[]> {
  const plan = buildSelectPlan(declaration, { limit: 1000 });
  const { rows } = await executeSelectPlan(
    namespaceDir(namespace),
    declaration,
    plan,
  );
  return rows;
}

/**
 * DF-2026-38 — the fail-closed binding identity admission rule.
 *
 * A fabric binding row must carry an EXPLICIT non-blank `project` AND `grade`
 * (the plugin derives both from lane tags and refuses unscoped grades; the
 * daemon mirrors that gate on EVERY HTTP surface that admits a binding row —
 * the fabric verb AND the generic declared-table write paths, so the
 * project-less row the MFH-006 probe staged through
 * `PUT /api/ns/:ns/tables/fabric_binding/:pk` is refused too). `grade
 * "unknown"` is a legal explicit value (the fail-closed grade); omitting the
 * field is not.
 */
export function requireBindingIdentity(body: Record<string, unknown>): void {
  const project = body.project;
  const grade = body.grade;
  if (
    typeof project !== "string" ||
    project.trim() === "" ||
    typeof grade !== "string" ||
    grade.trim() === ""
  ) {
    throw new ApiError(
      "binding rows require an explicit non-blank 'project' and 'grade' (fail-closed identity: the plugin refuses unscoped grades and the daemon mirrors it on every write surface); grade \"unknown\" is a legal explicit value, omitting it is not",
      422,
      "BINDING_IDENTITY_REQUIRED",
    );
  }
}

/** A binding write, as the plugin's identity join produces it. */
export interface FabricBindingUpsert {
  session_id: string;
  profile?: string | null;
  platform?: string | null;
  chat_id?: string | null;
  thread_id?: string | null;
  project?: string | null;
  task_id?: string | null;
  mode?: string | null;
  grade?: FabricBindingGrade;
  /** Provenance of the write (`scheduler-lane-wake`, ...). DF-2026-40. */
  source?: string | null;
  /** Canonical base-10 int64 string (an integer number is accepted). */
  last_receipt_turn?: string | number | bigint;
  /** ISO instant; canonicalized to UTC. */
  last_activity_at?: string | Date;
}

export interface FabricBindingUpsertResult {
  outcome: "inserted" | "updated";
  namespace: string;
  binding: FabricBindingRow;
  /** The turn the row held before this write (null when unbound). */
  previous_last_receipt_turn: string | null;
}

/**
 * The plugin's writer path: create-or-update one session's binding row under
 * the application-enforced consistency rules.
 *
 * Rules (protocol §1.1, "Binding uniqueness on (chat_id, thread_id) is
 * application-enforced"):
 *   1. this session may not move to a different (chat_id, thread_id);
 *   2. (chat_id, thread_id) may not be bound to a different session;
 *   3. last_receipt_turn is monotonic non-decreasing (same-turn replay is
 *      the receipt dedupe path, a lower turn is refused);
 *   4. a `declared`/`verified` grade requires a complete session identity —
 *      a grade without an identity is exactly the fabrication this row
 *      forbids.
 *
 * The row image is appended through the house PUT core
 * (`upsertTableRow`), so the namespace write lock, declared-value
 * normalization, durable append and change record are the same machinery
 * every other declared-table write uses — no second writer.
 *
 * Residual (documented, not hidden): the three admission checks run
 * immediately before the locked write, so two concurrent writers racing the
 * SAME session could both pass them. The substrate serializes the row write
 * (one newest image wins), and a fabric session has exactly one writer (the
 * plugin's turn loop), so the race cannot mint a divergent binding today;
 * folding the checks under the write lock needs a core seam this row does not
 * own.
 */
export async function upsertFabricBinding(
  input: FabricBindingUpsert,
  options: { namespace?: string } = {},
): Promise<FabricBindingUpsertResult> {
  const namespace = resolveBindingNamespace(options.namespace);
  const sessionId = requireSessionId(input?.session_id);

  // --- payload shape (fabric-level, before any store work) ----------------
  const provided: Record<string, unknown> = {};
  const textFields = [
    "profile",
    "platform",
    "chat_id",
    "thread_id",
    "project",
    "task_id",
    "mode",
    "source",
  ] as const;
  for (const field of textFields) {
    const value = input[field];
    if (value === undefined) continue;
    if (value === null) {
      provided[field] = null;
      continue;
    }
    if (typeof value !== "string") {
      throw new FabricBindingSchemaError(
        `'${field}' must be a string or null, got ${typeof value}`,
      );
    }
    provided[field] = value;
  }
  for (const identityField of ["chat_id", "thread_id"] as const) {
    if (typeof provided[identityField] === "string" && provided[identityField]!.trim() === "") {
      throw new FabricBindingSchemaError(
        `'${identityField}' must be a non-blank string when supplied (a blank value is not an identity)`,
      );
    }
  }

  if (input.grade !== undefined) {
    if (!(FABRIC_BINDING_GRADES as readonly string[]).includes(input.grade)) {
      throw new FabricBindingSchemaError(
        `'grade' must be one of ${FABRIC_BINDING_GRADES.join("|")}, got '${String(input.grade)}'`,
      );
    }
    provided.grade = input.grade;
  }

  let turn: string | undefined;
  if (input.last_receipt_turn !== undefined) {
    const canonical = canonicalTurn(input.last_receipt_turn);
    if (canonical === null) {
      throw new FabricBindingSchemaError(
        `'last_receipt_turn' must be a non-negative canonical base-10 integer (int64 as a STRING), got ${JSON.stringify(input.last_receipt_turn)}`,
      );
    }
    turn = canonical;
    provided.last_receipt_turn = canonical;
  }

  if (input.last_activity_at !== undefined) {
    const instant = canonicalInstant(input.last_activity_at);
    if (instant === null) {
      throw new FabricBindingSchemaError(
        `'last_activity_at' must be an ISO-8601 instant, got ${JSON.stringify(input.last_activity_at)}`,
      );
    }
    provided.last_activity_at = instant;
  }

  // --- declare idempotently, then read the current row --------------------
  await ensureFabricBindingTable(namespace);
  const declaration = getTable(namespace, FABRIC_BINDING_TABLE);
  const pkColumn = declaration.columns.find(
    (column) => column.name === declaration.primary,
  );
  if (!pkColumn) {
    throw new ApiError(
      `declared table '${FABRIC_BINDING_TABLE}' has no primary-key column to address`,
      500,
      "INTERNAL_ERROR",
    );
  }
  const nsDir = namespaceDir(namespace);
  const existing = findRowByPk(nsDir, declaration, pkColumn, sessionId);

  // Merge: absent fields keep the stored value (a partial update never blanks
  // an identity), supplied ones win.
  const merged: Record<string, unknown> = {
    ...(existing ?? {}),
    ...provided,
    [FABRIC_BINDING_PRIMARY]: sessionId,
  };
  for (const field of textFields) {
    if (merged[field] === undefined) merged[field] = null;
  }

  // A stored grade outside the enum is a corrupt row: replaying it would carry
  // the corruption forward, so a write must name a legal grade to repair it.
  if (merged.grade !== undefined && merged.grade !== null) {
    if (!(FABRIC_BINDING_GRADES as readonly string[]).includes(String(merged.grade))) {
      throw new FabricBindingSchemaError(
        `stored or supplied 'grade' is not one of ${FABRIC_BINDING_GRADES.join("|")} (got '${String(merged.grade)}'); refusing to write the row without a legal grade`,
      );
    }
  }

  const mergedChat = nullableText(merged.chat_id);
  const mergedThread = nullableText(merged.thread_id);

  // Rule 4: a grade claim without a complete identity is fabrication.
  if (merged.grade !== undefined && merged.grade !== null && merged.grade !== "unknown") {
    if (mergedChat === null || mergedThread === null) {
      throw new FabricBindingSchemaError(
        `grade '${String(merged.grade)}' requires a complete session identity (chat_id and thread_id); refusing to store a ${String(merged.grade)} binding without one`,
      );
    }
  }

  // Rule 1: this session may not change identity.
  if (existing !== null) {
    const storedChat = nullableText(existing.chat_id);
    const storedThread = nullableText(existing.thread_id);
    const chatChanged =
      storedChat !== null && mergedChat !== null && storedChat !== mergedChat;
    const threadChanged =
      storedThread !== null &&
      mergedThread !== null &&
      storedThread !== mergedThread;
    if (chatChanged || threadChanged) {
      throw new FabricBindingConflictError(
        "SESSION_IDENTITY_MISMATCH",
        `session '${sessionId}' is already bound to (chat_id='${storedChat}', thread_id='${storedThread}') and cannot be re-bound to (chat_id='${mergedChat}', thread_id='${mergedThread}')`,
      );
    }
  }

  // Rule 2: one identity, one session.
  if (mergedChat !== null && mergedThread !== null) {
    const rows = await currentBindingRows(declaration, namespace);
    for (const row of rows) {
      const otherSession = nullableText(row[FABRIC_BINDING_PRIMARY]);
      if (otherSession === null || otherSession === sessionId) continue;
      if (
        nullableText(row.chat_id) === mergedChat &&
        nullableText(row.thread_id) === mergedThread
      ) {
        throw new FabricBindingConflictError(
          "IDENTITY_ALREADY_BOUND",
          `(chat_id='${mergedChat}', thread_id='${mergedThread}') is already bound to session '${otherSession}'`,
        );
      }
    }
  }

  // Rule 3: monotonic turn (same-turn replay allowed).
  const previousTurn = existing === null ? null : canonicalTurn(existing.last_receipt_turn);
  const nextTurn =
    turn ?? (previousTurn === null ? "0" : previousTurn);
  if (previousTurn !== null && BigInt(nextTurn) < BigInt(previousTurn)) {
    throw new FabricBindingConflictError(
      "RECEIPT_TURN_REGRESSION",
      `session '${sessionId}' is at last_receipt_turn ${previousTurn}; refusing to move it back to ${nextTurn} (same turn is a legal replay, a lower turn is not)`,
    );
  }
  merged.last_receipt_turn = nextTurn;
  if (merged.last_activity_at === undefined) merged.last_activity_at = null;

  // Declared-value normalization (int64-as-string, canonical UTC) is the one
  // rulebook; a payload that still fails here was wrong in a way the checks
  // above did not name, so it is a schema refusal either way.
  let candidate: Record<string, unknown>;
  try {
    candidate = coerceRowAgainstDeclaration(declaration, merged);
  } catch (error) {
    if (error instanceof ApiError) {
      throw new FabricBindingSchemaError(error.message);
    }
    throw error;
  }

  const written = await upsertTableRow(
    namespace,
    FABRIC_BINDING_TABLE,
    // The house PUT core addresses the row with a PostgREST equality filter.
    `eq.${sessionId}`,
    candidate,
  );

  const normalized = normalizeStoredBinding(written.row, sessionId);
  return {
    outcome: written.outcome,
    namespace,
    binding: normalized.binding,
    previous_last_receipt_turn: previousTurn,
  };
}
