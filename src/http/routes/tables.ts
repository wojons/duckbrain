/**
 * Generic table→REST resource layer (DB-SUPA-3)
 *
 * Exposes DECLARED tables (src/schema/table-registry.ts) under
 * /api/ns/:ns/tables with PostgREST conventions:
 *
 *   GET    /api/ns/:ns/tables                 — list declared tables
 *
 *   ADOPT-DECLARED-001: declaration itself has a network surface now —
 *   POST /api/ns/:ns/tables/:table/declare writes through the SAME core the
 *   CLI (`duckbrain tables declare`) and MCP (`tables_declare`) call —
 *   src/tables/declare.ts declareTable() — so an agent with an API key can
 *   create a table instead of needing a shell on the box. It is a SUB-RESOURCE
 *   of the table rather than the row-insert verb (POST /:table) because that
 *   verb is the data contract: overloading it would make an insert whose
 *   columns happened to look like a declaration write schema instead of rows.
 *   DDL-EVOLVE-001: evolution has the same treatment —
 *   POST /api/ns/:ns/tables/:table/alter parses the body and calls the DDL
 *   coordinator's addColumn/retypeColumn (the SAME ops the MCP tables_alter
 *   tool and `duckbrain tables alter` call); force-declares that would
 *   reshape a populated table are refused 409 EVOLUTION_REQUIRED.
 *   GET    /api/ns/:ns/tables/:table          — SELECT with col=op.value
 *                                              filters (eq/ne/neq/gt/gte/lt/
 *                                              lte/like/ilike/in/is/
 *                                              isdistinct/fts/plfts, each
 *                                              optionally not.-prefixed),
 *                                              order=col.asc|
 *                                              col.desc, limit/offset
 *                                              (hard cap 1000, clamped),
 *                                              Prefer: count=exact →
 *                                              X-Total-Count,
 *                                              Accept: text/csv → CSV
 *
 *   REST-RANGE-001: every GET /:table answers with `Content-Range`. The
 *   `Range: <from>-<to>` request header (what postgrest-js `.range(from, to)`
 *   sends) translates onto limit/offset — `offset=from`,
 *   `limit=to-from+1` — and the response header reports the window that was
 *   actually returned plus the total when it is known, `*` otherwise. The
 *   header is emitted on EVERY table read, not only under `Prefer: count=*`,
 *   because that is what makes an SDK client's paging loop terminate: without
 *   it every page looked identical and a `.range()` consumer re-read page 1
 *   forever. `count=planned`/`count=estimated` are ACCEPTED and served as an
 *   exact count (docs/api/http-api.md documents the substitution: a JSONL scan
 *   has no planner estimate to report, and an exact total is a superset of the
 *   number those modes ask for).
 *   POST   /api/ns/:ns/tables/:table          — insert (JSON object /
 *                                              array / NDJSON)
 *   PATCH  /api/ns/:ns/tables/:table?pk=eq.v  — update rows by primary key
 *   DELETE /api/ns/:ns/tables/:table?pk=eq.v  — delete rows by primary key
 *   PUT    /api/ns/:ns/tables/:table/:pk      — upsert one row by primary key
 *                                              (201 inserted / 200 updated,
 *                                              body carries which happened and
 *                                              the resulting row)
 *   POST   /api/ns/:ns/tables/_transaction    — ordered envelope of N
 *                                              mutations applied as a UNIT
 *                                              (all-or-nothing, one durability
 *                                              barrier, one change record per
 *                                              action, `applied:0` + the
 *                                              failing action on failure)
 *   GET    /api/ns/:ns/tables/:table?embed=…  — one-level embedding over a
 *                                              relation DECLARED in schema.json
 *                                              (`columns[].references`)
 *   GET    /api/ns/:ns/openapi.json           — OpenAPI 3.1 generated from
 *                                              the registry
 *
 * SQL values never enter SQL text: every value rides a `?` placeholder
 * through DuckDB prepared statements (src/duckdb/table-store.ts), and
 * identifier positions come from the declared schema (double-validated +
 * quoted). PATCH/DELETE rewrite the table's small JSONL files
 * (append-log reality for v1 — no query-rewrite engine, no WAL).
 *
 * Every route is wrapped in requireNamespaceGrant exactly like
 * namespaces.ts, so restricted tokens without a grant get 403.
 *
 * DB-SUPA-4-R2: the namespace grant is the OUTER scope; inside it every
 * table-DATA verb additionally runs requireTableGrant (read for GET /:table,
 * write for POST/PATCH/DELETE), so a role-aware token can no longer read a
 * table it holds no read grant for, nor destroy rows through PATCH/DELETE with
 * a read-only per-table grant. Denials stay on the middleware's own path (403
 * FORBIDDEN + audited). GET "/" (the declared-table LIST) deliberately stays on
 * requireNamespaceGrant alone: it returns registry metadata, not rows, and the
 * grant model has no wildcard table — a stored `tableGrants` map can only name
 * real tables (`/^[a-z0-9_./-]+$/`, src/auth/storeSchema.ts), so guarding the
 * list with a synthetic "*" grant would 403 every grant-bearing token with no
 * way to grant list access back. The openapi.json route is likewise
 * namespace-granted only: it is a spec document, not table data.
 *
 * DB-SUPA-2 AC-1 residual (documented gap): the DATA mutation path is still an
 * in-place rewrite of the table's JSONL file (`patchRowsByPk` /
 * `deleteRowsByPk` in src/duckdb/table-store.ts) — for legacy `.table.json`
 * tables AND for schema.json tables alike. Accepted mutations are now RECORDED
 * through the NamespaceWriter (single-writer audit + DB-SUPA-5 change record),
 * but the rows themselves do not travel through its append-only queue. Doing
 * that migration means superseded row versions stay in the data file, so every
 * read path needs version folding and DELETE stops removing lines; it is a
 * redesign of the table store, not a route change.
 * TODO(DB-SUPA-2-AC1): move table mutations onto append-only serializer writes
 * plus read-side version folding. Until then a rewrite-based delete's
 * tombstone resolves against the parent commit (src/http/realtime/replay.ts).
 *
 * SURFACE-MCP-DATA-001: the data verbs are NOT implemented here any more. The
 * handlers below are thin adapters over src/tables/operations.ts, which the MCP
 * tools (src/mcp/tools/tables.ts) call as well — one implementation, two
 * transports, identical validation and refusal text. What stays in this module
 * is HTTP-shaped only: querystring parsing, CSV rendering, durability headers
 * and the grant middleware chain.
 */

import { Router, Request, Response, NextFunction } from "express";
import { readVersion } from "../../utils/version";
import { asyncHandler, ApiError } from "../middleware/errorHandler";
import {
  requireNamespaceGrant,
  requireTableGrant,
  getPrincipal,
  auditRequestDenial,
} from "../../auth/middleware";
import { authorizeTableAccess } from "../../auth/roles";
import { setDurabilityHeaders } from "../../storage/durability";
import {
  TABLE_FORMATS,
  listTables,
  type TableFormat,
  type TableDeclaration,
} from "../../schema/table-registry";
import {
  declareTable,
  TableDeclareError,
  DECLARE_COLUMN_TYPES,
  type DeclareTableResult,
  type DeclareTableSpec,
} from "../../tables/declare";
import {
  addColumn,
  retypeColumn,
} from "../../serialization/ddl";
import { DECLARED_TYPES, type DeclaredColumn, type DeclaredColumnType } from "../../serialization/schemaTypes";

import {
  deleteTableRows,
  filterParams,
  insertTableRows,
  listNamespaceTables,
  mutateFilteredTableRows,
  resolveTableDeclaration,
  runTableTransaction,
  selectTableRows,
  updateTableRows,
  upsertTableRow,
} from "../../tables/operations";
import {
  idempotencyBodyHash,
  lookupIdempotentResult,
  recordIdempotentResult,
  type IdempotentWriteRequest,
} from "../../tables/idempotency";
import {
  FABRIC_BINDING_TABLE,
  requireBindingIdentity,
} from "../../fabric/binding-registry";

/**
 * DF-2026-38 — the fail-closed binding identity gate for the GENERIC
 * declared-table write paths. The fabric_binding family is writable here too
 * (the MFH-006 probe staged a project-less row through
 * PUT /api/ns/:ns/tables/fabric_binding/:pk), so every ADMISSION verb on that
 * table applies the same rule the fabric verb applies. Mutations of an
 * existing row (PATCH) and deletes stay ungated: the rule governs the
 * ADMISSION of a binding row, not later edits.
 */
function assertFabricBindingAdmission(table: string, row: unknown): void {
  if (table !== FABRIC_BINDING_TABLE) return;
  if (typeof row !== "object" || row === null || Array.isArray(row)) return;
  requireBindingIdentity(row as Record<string, unknown>);
}

/** Express 5 types named params as string | string[] (GAP-002 pattern). */
function param(req: Request, name: string): string {
  const p: unknown = req.params[name];
  return Array.isArray(p) ? p.join("/") : String(p ?? "");
}

/**
 * REST-IDEMPOTENCY-001 — the keyed-write admission token for one table verb.
 *
 * The request hash covers the METHOD, the target table, the row-selector query
 * (`?pk=eq.<v>` / filter params, so a PATCH or DELETE addresses exactly the
 * rows it names) and the body. Reusing one key for a different row or payload
 * is therefore a conflict, never a silent replay.
 *
 * Returns `undefined` when the header is absent or blank: an unkeyed write
 * keeps its exact previous semantics.
 */
function keyedWriteRequest(
  req: Request,
  scope: string,
): IdempotentWriteRequest | undefined {
  const raw = req.headers["idempotency-key"];
  const key = typeof raw === "string" ? raw.trim() : "";
  if (!key) return undefined;
  return {
    scope,
    key,
    bodyHash: idempotencyBodyHash({
      method: req.method,
      table: param(req, "table"),
      query: req.query ?? {},
      body: req.body ?? null,
    }),
  };
}

/**
 * `Prefer: count=exact` header OR `?count=exact` (REST-RANGE-001 extended this
 * to `planned` / `estimated`, which are served as an exact count).
 */
export type RequestedCountMode = "exact" | "planned" | "estimated";

const COUNT_VALUE = /count\s*=\s*(exact|planned|estimated)/i;

function countModeOf(value: unknown): RequestedCountMode | null {
  if (typeof value !== "string") return null;
  const match = value.match(/^(exact|planned|estimated)$/i);
  return match ? (match[1]!.toLowerCase() as RequestedCountMode) : null;
}

function requestedCountMode(req: Request): RequestedCountMode | null {
  const query = req.query.count;
  const fromQuery = countModeOf(Array.isArray(query) ? query[0] : query);
  if (fromQuery !== null) return fromQuery;
  const prefer = req.headers["prefer"];
  if (typeof prefer !== "string") return null;
  const match = prefer.match(COUNT_VALUE);
  return match ? countModeOf(match[1]) : null;
}

/**
 * REST-RANGE-001 — a `Range` request header parsed into an inclusive row
 * window. PostgREST (and postgrest-js `.range(from, to)`) addresses ROWS, so an
 * optional unit prefix (`items=` / `bytes=`) is accepted and ignored; the bare
 * `from-to` form is the canonical spelling. An open-ended `10-` means "from row
 * 10, at most one page" — the default limit then applies.
 *
 * A malformed window is a 400 rather than a silent full-table read: the whole
 * point of this header is that a paginating client believes it is paging.
 */
export interface RequestedRowRange {
  from: number;
  to: number | null;
}

export function parseRangeHeader(raw: unknown): RequestedRowRange | null {
  if (typeof raw !== "string") return null;
  const value = raw.trim();
  if (value === "") return null;
  const window = value.replace(/^[A-Za-z]+\s*=\s*/, "").trim();
  const match = window.match(/^(\d+)-(\d*)$/);
  if (!match) {
    throw new ApiError(
      `Invalid Range header '${raw}' (expected a row window like 'Range: 0-9')`,
      400,
      "VALIDATION_ERROR",
    );
  }
  const from = Number(match[1]);
  const to = match[2] === "" ? null : Number(match[2]);
  if (to !== null && to < from) {
    throw new ApiError(
      `Invalid Range header '${raw}': the window ends at ${to}, before it starts at ${from}`,
      400,
      "VALIDATION_ERROR",
    );
  }
  return { from, to };
}

/**
 * REST-RANGE-001 AC-2 — `Content-Range` for EVERY table GET:
 *   - rows returned → `<first>-<last>/<total or *>` (the window actually
 *     served, which is what postgrest-js reads to decide it can stop);
 *   - nothing returned → `(star)/<total or *>`: the requested window starts at or
 *     past the end of the result, and an empty page is never clamped back onto
 *     the last page (AC-4).
 * `total` is the exact count when `Prefer: count=*` (or `?count=*`) asked for
 * it, and `*` otherwise — unknown, never a fabricated number.
 */
export function contentRangeHeader(
  firstRow: number,
  rowCount: number,
  total: number | null,
): string {
  const totalPart = total === null ? "*" : String(total);
  if (rowCount <= 0) return `*/${totalPart}`;
  return `${firstRow}-${firstRow + rowCount - 1}/${totalPart}`;
}

// ---------------------------------------------------------------------------
// ADOPT-DECLARED-001 — declaration body
// ---------------------------------------------------------------------------

/** Keys a declaration body may carry; anything else is a typo, not a feature. */
const DECLARATION_BODY_KEYS = [
  "columns",
  "primary",
  "format",
  "policy",
  "legacy",
  "force",
] as const;

function badDeclaration(message: string): ApiError {
  return new ApiError(message, 400, "INVALID_DECLARATION");
}

/**
 * Turn an HTTP declaration body into the transport-neutral DeclareTableSpec.
 *
 * The shape mirrors the MCP `tables_declare` arguments exactly (columns:
 * [{name,type}], primary, format, legacy, force) so the two agent transports
 * accept the same document; validation of the VALUES stays in declareTable()
 * — this function only refuses shapes the core cannot even read, and refuses
 * unknown keys instead of silently ignoring them (`colums` would otherwise
 * declare nothing and report success).
 */
export function parseDeclarationBody(
  ns: string,
  table: string,
  body: unknown,
): DeclareTableSpec {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw badDeclaration(
      "Declaration body must be a JSON object: {columns: [{name, type}], primary?, format?, legacy?, force?}",
    );
  }
  const record = body as Record<string, unknown>;
  const unknownKeys = Object.keys(record).filter(
    (key) => !(DECLARATION_BODY_KEYS as readonly string[]).includes(key),
  );
  if (unknownKeys.length > 0) {
    throw badDeclaration(
      `Unknown declaration field(s): ${unknownKeys.join(", ")} (expected ${DECLARATION_BODY_KEYS.join(", ")})`,
    );
  }
  if (!Array.isArray(record.columns) || record.columns.length === 0) {
    throw badDeclaration(
      "columns must be a non-empty array of {name, type} objects",
    );
  }
  const columns: Array<{ name: string; type: string }> = record.columns.map(
    (column, index) => {
      if (
        typeof column !== "object" ||
        column === null ||
        Array.isArray(column)
      ) {
        throw badDeclaration(`columns[${index}] must be a {name, type} object`);
      }
      const entry = column as Record<string, unknown>;
      const extra = Object.keys(entry).filter(
        (key) => key !== "name" && key !== "type",
      );
      if (extra.length > 0) {
        throw badDeclaration(
          `columns[${index}] has unknown field(s): ${extra.join(", ")}`,
        );
      }
      if (typeof entry.name !== "string" || entry.name.length === 0) {
        throw badDeclaration(
          `columns[${index}].name must be a non-empty string`,
        );
      }
      if (typeof entry.type !== "string") {
        throw badDeclaration(
          `columns[${index}].type must be a string (one of ${DECLARE_COLUMN_TYPES.join("|")})`,
        );
      }
      return { name: entry.name, type: entry.type };
    },
  );

  const spec: DeclareTableSpec = { ns, table, columns };

  if (record.primary !== undefined) {
    if (typeof record.primary !== "string") {
      throw badDeclaration(
        "primary must be a string naming one of the columns",
      );
    }
    spec.primary = record.primary;
  }
  if (record.policy !== undefined) {
    // RLS-001: the shape is checked by declareTable() against the columns it
    // is about to declare; here we only refuse a value that is not an object.
    if (
      typeof record.policy !== "object" ||
      record.policy === null ||
      Array.isArray(record.policy)
    ) {
      throw badDeclaration("policy must be an object { read?, write? }");
    }
    spec.policy = record.policy;
  }
  if (record.format !== undefined) {
    if (
      typeof record.format !== "string" ||
      !(TABLE_FORMATS as readonly string[]).includes(record.format)
    ) {
      throw badDeclaration(
        `format must be one of ${TABLE_FORMATS.join("|")}, got '${String(record.format)}'`,
      );
    }
    spec.format = record.format as TableFormat;
  }
  for (const flag of ["legacy", "force"] as const) {
    if (record[flag] === undefined) continue;
    if (typeof record[flag] !== "boolean") {
      throw badDeclaration(`${flag} must be a boolean`);
    }
    spec[flag] = record[flag] as boolean;
  }
  return spec;
}

// ---------------------------------------------------------------------------
// DDL-EVOLVE-001 — table evolution body (addColumn / retypeColumn)
// ---------------------------------------------------------------------------

/** The transport-neutral evolution request the alter route hands to ddl.ts. */
export type TableAlterRequest =
  | { op: "addColumn"; column: DeclaredColumn; policy?: string }
  | { op: "retypeColumn"; column: string; type: DeclaredColumnType };

/**
 * Parse an alter body into the addColumn/retypeColumn request.
 *
 * The shape mirrors the MCP `tables_alter` arguments so the two agent
 * transports accept the same document; VALUE validation stays in the DDL
 * coordinator. Every op the coordinator does not implement is refused here —
 * explicitly, and never silently mapped onto one of the supported ops.
 */
export function parseAlterBody(
  _ns: string,
  _table: string,
  body: unknown,
): TableAlterRequest {
  const bad = (message: string): ApiError =>
    new ApiError(message, 400, "VALIDATION_ERROR");
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw bad(
      "Alter body must be a JSON object: {op: 'addColumn', column: {name, type, nullable, default?}, policy?} or {op: 'retypeColumn', column, type}",
    );
  }
  const record = body as Record<string, unknown>;
  const op = record.op;
  if (typeof op !== "string" || op.length === 0)
    throw bad("op is required: 'addColumn' or 'retypeColumn'");

  if (op === "declareView")
    throw new ApiError(
      "declareView is not reachable on the alter surface: declared views are not served by any route yet (DDL-EVOLVE-001 keeps them coordinator-internal)",
      400,
      "VIEW_UNSUPPORTED",
    );
  if (op !== "addColumn" && op !== "retypeColumn")
    throw new ApiError(
      `table evolution op '${op}' is not supported in v1 (allowed: addColumn, retypeColumn; drop/rename/key changes are refused — every other change needs a new table name)`,
      400,
      "OP_UNSUPPORTED",
    );

  if (op === "addColumn") {
    const raw = record.column;
    if (typeof raw !== "object" || raw === null || Array.isArray(raw))
      throw bad("addColumn requires column as an object {name, type, nullable, default?}");
    const column = raw as Record<string, unknown>;
    if (typeof column.name !== "string" || column.name.length === 0)
      throw bad("addColumn requires the new column's name");
    if (
      typeof column.type !== "string" ||
      !(DECLARED_TYPES as readonly string[]).includes(column.type)
    )
      throw bad(
        `addColumn requires a declared type for the new column (one of ${DECLARED_TYPES.join("|")})`,
      );
    if (typeof column.nullable !== "boolean")
      throw bad(
        `addColumn requires an explicit nullable flag for column '${column.name}'`,
      );
    const extra = Object.keys(column).filter(
      (key) => key !== "name" && key !== "type" && key !== "nullable" && key !== "default",
    );
    if (extra.length > 0)
      throw bad(`addColumn column has unknown field(s): ${extra.join(", ")}`);
    const declared: DeclaredColumn = {
      name: column.name,
      type: column.type as DeclaredColumnType,
      nullable: column.nullable,
      ...(column.default !== undefined ? { default: column.default } : {}),
    };
    if (record.policy !== undefined) {
      if (
        typeof record.policy !== "string" ||
        !["null", "default", "materialize"].includes(record.policy)
      )
        throw bad("policy must be one of null|default|materialize");
      return { op, column: declared, policy: record.policy };
    }
    return { op, column: declared };
  }

  // retypeColumn
  if (typeof record.column !== "string" || record.column.length === 0)
    throw bad("retypeColumn requires column to be the NAME of an existing column");
  if (
    typeof record.type !== "string" ||
    !(DECLARED_TYPES as readonly string[]).includes(record.type)
  )
    throw bad(
      `retypeColumn requires a declared target type (one of ${DECLARED_TYPES.join("|")})`,
    );
  return {
    op,
    column: record.column,
    type: record.type as DeclaredColumnType,
  };
}

// ---------------------------------------------------------------------------
// CSV rendering
// ---------------------------------------------------------------------------

function csvEscape(value: unknown): string {
  if (value === null || value === undefined) return "";
  // json columns arrive parsed (objects/arrays) — serialize compactly.
  const s =
    typeof value === "object" ? (JSON.stringify(value) ?? "") : String(value);
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function renderCsv(
  declaration: TableDeclaration,
  rows: Record<string, unknown>[],
  fields: string[] = declaration.columns.map((column) => column.name),
): string {
  const columns = fields.map((field) => csvEscape(field));
  const lines = rows.map((row) =>
    fields.map((field) => {
      const embed = field.match(/^([a-zA-Z_][a-zA-Z0-9_]*)\(\*\)$/);
      return csvEscape(embed ? row[embed[1]!] : row[field]);
    }).join(","),
  );
  return [columns.join(","), ...lines].join("\r\n") + "\r\n";
}

// ---------------------------------------------------------------------------
// OpenAPI 3.1 generation (from the registry — never hand-written blobs)
// ---------------------------------------------------------------------------

function columnSchema(
  col: TableDeclaration["columns"][number],
): Record<string, unknown> {
  switch (col.type) {
    case "integer":
      return { type: "integer", format: "int32" };
    case "bigint":
      return { type: "integer", format: "int64" };
    case "double":
      return { type: "number", format: "double" };
    case "boolean":
      return { type: "boolean" };
    case "timestamp":
      return { type: "string", format: "date-time" };
    case "json":
      return {};
    default:
      return { type: "string" };
  }
}

/** One filter/query parameter description per declared column. */
function filterParameters(
  declaration: TableDeclaration,
): Record<string, unknown>[] {
  const params: Record<string, unknown>[] = [];
  for (const col of declaration.columns) {
    params.push({
      name: col.name,
      in: "query",
      description: `Filter by ${col.name}. PostgREST conventions: eq|ne|neq|gt|gte|lt|lte|like|ilike|in|is|isdistinct|fts|plfts, any of them negated with the not. prefix (e.g. ?${col.name}=eq.5, ?${col.name}=not.is.null, ?${col.name}=fts.alpha,beta). The full 25-operator coverage table is in docs/api/http-api.md.`,
      required: false,
      schema: { type: "string" },
    });
  }
  params.push(
    {
      name: "select",
      in: "query",
      description:
        "Projection: comma-separated declared columns; `*` selects all columns and `relation(*)` embeds a declared relation.",
      required: false,
      schema: { type: "string" },
    },
    {
      name: "order",
      in: "query",
      description:
        "Ordering: comma-separated col.asc / col.desc list (e.g. order=qty.desc,name.asc).",
      required: false,
      schema: { type: "string" },
    },
    {
      name: "limit",
      in: "query",
      description:
        "Row limit (default 100, hard cap 1000 — larger values clamp).",
      required: false,
      schema: { type: "integer", default: 100, maximum: 1000 },
    },
    {
      name: "offset",
      in: "query",
      description: "Row offset for paging.",
      required: false,
      schema: { type: "integer", minimum: 0 },
    },
    {
      name: "count",
      in: "query",
      description:
        "`exact` | `planned` | `estimated` — asks for the total row count. The total is reported as the `Content-Range` denominator and in `X-Total-Count`. `planned` and `estimated` are served as the EXACT count: a JSONL table scan has no planner estimate to report, and an exact total is a superset of the number those modes ask for (see docs/api/http-api.md).",
      required: false,
      schema: { type: "string", enum: ["exact", "planned", "estimated"] },
    },
    {
      name: "Range",
      in: "header",
      description:
        "Inclusive row window for paging — exactly what postgrest-js `.range(from, to)` sends. `Range: 0-9` returns rows 0..9 and translates to `offset=0&limit=10`; it outranks `limit`/`offset` when both are present, and the 1000-row cap still clamps. An open-ended `Range: 10-` reads one page from row 10. A malformed window is 400 VALIDATION_ERROR.",
      required: false,
      schema: { type: "string" },
    },
  );
  return params;
}

function tablePathItem(declaration: TableDeclaration): Record<string, unknown> {
  const properties: Record<string, unknown> = {};
  for (const col of declaration.columns) {
    properties[col.name] = columnSchema(col);
  }
  const rowSchema = {
    type: "object",
    properties,
    required: declaration.columns.filter(Boolean).map((c) => c.name),
  };
  return {
    get: {
      operationId: `list_${declaration.name}`,
      summary: `Select rows from '${declaration.name}'`,
      parameters: filterParameters(declaration),
      responses: {
        "200": {
          description: "Rows (JSON array, or CSV with Accept: text/csv)",
          // REST-RANGE-001: paging metadata is on EVERY read, so it is
          // described as such rather than only on the count-request case.
          headers: {
            "Content-Range": {
              description:
                "The row window served: `<first>-<last>/<total|*>`, or `*/<total|*>` when the window is past the end of the result (the body is then `[]`). The denominator is the exact total when `count` was requested, `*` otherwise.",
              schema: { type: "string" },
            },
            "X-Total-Count": {
              description:
                "Exact number of matching rows before limit/offset. Present when the request asked for a count (`Prefer: count=*` or `?count=*`).",
              schema: { type: "integer" },
            },
          },
          content: {
            "application/json": {
              schema: { type: "array", items: rowSchema },
            },
            "text/csv": {
              schema: { type: "string" },
            },
          },
        },
      },
    },
    post: {
      operationId: `insert_${declaration.name}`,
      summary: `Insert row(s) into '${declaration.name}'`,
      requestBody: {
        required: true,
        content: {
          "application/json": {
            schema: {
              oneOf: [rowSchema, { type: "array", items: rowSchema }],
            },
          },
          "application/x-ndjson": {
            schema: { type: "string" },
          },
        },
      },
      responses: {
        "201": {
          description: "Inserted",
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: { inserted: { type: "integer" } },
              },
            },
          },
        },
      },
    },
    patch: {
      operationId: `update_${declaration.name}`,
      summary: `Update rows of '${declaration.name}' by primary key`,
      parameters: [
        {
          name: "pk",
          in: "query",
          description: `Required. Primary key equality filter: pk=eq.<value> on '${declaration.primary ?? "(none)"}'.`,
          required: true,
          schema: { type: "string" },
        },
      ],
      requestBody: {
        required: true,
        content: { "application/json": { schema: rowSchema } },
      },
      responses: { "200": { description: "Updated (rows mutated)" } },
    },
    delete: {
      operationId: `delete_${declaration.name}`,
      summary: `Delete rows of '${declaration.name}' by primary key`,
      parameters: [
        {
          name: "pk",
          in: "query",
          description: `Required. Primary key equality filter: pk=eq.<value> on '${declaration.primary ?? "(none)"}'.`,
          required: true,
          schema: { type: "string" },
        },
      ],
      responses: { "200": { description: "Deleted (rows removed)" } },
    },
  };
}

/**
 * REST-ATOMICITY-001: the upsert resource (`/tables/:table/:pk`) as its own
 * path — a PUT to a key-addressed resource, not a verb on the collection.
 */
function tableUpsertPathItem(
  declaration: TableDeclaration,
): Record<string, unknown> {
  const properties: Record<string, unknown> = {};
  for (const col of declaration.columns) {
    properties[col.name] = columnSchema(col);
  }
  const rowSchema = {
    type: "object",
    properties,
    required: declaration.columns.filter(Boolean).map((c) => c.name),
  };
  return {
    put: {
      operationId: `upsert_${declaration.name}`,
      summary: `Insert or replace one row of '${declaration.name}' by primary key`,
      parameters: [
        {
          name: "pk",
          in: "path",
          required: true,
          description: `Primary key value on '${declaration.primary ?? "(none)"}'.`,
          schema: { type: "string" },
        },
      ],
      requestBody: {
        required: true,
        content: { "application/json": { schema: rowSchema } },
      },
      responses: {
        "201": {
          description: "Inserted (outcome: inserted, body carries the row)",
        },
        "200": {
          description: "Replaced (outcome: updated, body carries the row)",
        },
        "409": apiErrorSchemaRef,
      },
    },
  };
}

/** REST-ATOMICITY-001: the ordered mutation envelope, per namespace. */
function transactionPathItem(): Record<string, unknown> {
  return {
    post: {
      operationId: "run_table_transaction",
      summary:
        "Apply an ordered list of table mutations as ONE unit (all-or-nothing)",
      description:
        "Every action is validated before anything is written. The envelope takes one durability barrier at commit and appends one change record per action. On failure nothing is applied: the response carries `applied: 0`, `rolledBack: true` and `failedAction`.",
      requestBody: {
        required: true,
        content: {
          "application/json": {
            schema: {
              type: "object",
              required: ["actions"],
              properties: {
                actions: {
                  type: "array",
                  minItems: 1,
                  items: {
                    type: "object",
                    required: ["op", "table"],
                    properties: {
                      op: {
                        type: "string",
                        enum: ["insert", "update", "upsert", "delete"],
                      },
                      table: { type: "string" },
                      row: { type: "object", additionalProperties: true },
                      patch: { type: "object", additionalProperties: true },
                      pk: { type: "string" },
                    },
                  },
                },
              },
            },
          },
        },
      },
      responses: {
        "200": {
          description:
            "Applied — `applied`, `results[]` and the achieved durability",
        },
        "409": apiErrorSchemaRef,
        "413": apiErrorSchemaRef,
      },
    },
  };
}

/** SDK-PARITY-001: the declared-table registry itself, as a resource. */
function tableListPathItem(): Record<string, unknown> {
  return {
    get: {
      operationId: "list_tables",
      summary: "List the tables DECLARED in this namespace",
      description:
        "Registry metadata only (name, format, columns, primary, source) — no rows. Namespace-granted: the grant model has no wildcard table name.",
      responses: {
        "200": {
          description: "The namespace and its declared tables.",
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["namespace", "tables"],
                properties: {
                  namespace: { type: "string" },
                  tables: {
                    type: "array",
                    items: { $ref: "#/components/schemas/TableDeclaration" },
                  },
                },
              },
            },
          },
        },
        "403": apiErrorSchemaRef,
        "404": apiErrorSchemaRef,
      },
    },
  };
}

/**
 * SDK-PARITY-001: declaration as a sub-resource of the table (ADOPT-DECLARED-001
 * shipped the route; the document had not described it yet, so a generated
 * client could not have declared a table).
 */
function declareTablePathItem(): Record<string, unknown> {
  return {
    post: {
      operationId: "declare_table",
      summary: "Create or replace a table declaration",
      description:
        "Writes through the SAME core the CLI (`duckbrain tables declare`) and the MCP `tables_declare` tool call. 201 when the declaration is new, 200 when an identical contract already existed or `force` replaced it. `force` on a POPULATED table whose contract differs is refused 409 EVOLUTION_REQUIRED — use the alter route to evolve it instead.",
      parameters: [
        {
          name: "table",
          in: "path",
          required: true,
          description: "Table name (must match /^[a-z0-9_-]+$/).",
          schema: { type: "string", pattern: "^[a-z0-9_-]+$" },
        },
      ],
      requestBody: {
        required: true,
        content: {
          "application/json": {
            schema: { $ref: "#/components/schemas/TableDeclarationRequest" },
          },
        },
      },
      responses: {
        "201": { description: "Declared (new contract)." },
        "200": {
          description: "Idempotent re-declare, or `force` replacement.",
        },
        "400": apiErrorSchemaRef,
        "403": apiErrorSchemaRef,
        "409": apiErrorSchemaRef,
      },
    },
  };
}

/**
 * DDL-EVOLVE-001: table evolution as a sub-resource of the table. The two
 * ops the DDL coordinator implements in v1, reachable over the network.
 */
function alterTablePathItem(): Record<string, unknown> {
  return {
    post: {
      operationId: "alter_table",
      summary: "Evolve a declared table (addColumn / retypeColumn)",
      description:
        "Runs through the SAME DDL coordinator (src/serialization/ddl.ts) the MCP `tables_alter` tool and `duckbrain tables alter` call: fenced, journaled, and materialized through immutable generations. addColumn takes {op:'addColumn', column:{name,type,nullable,default?}, policy?} (policy null|default|materialize). retypeColumn takes {op:'retypeColumn', column, type} and always materializes. Drop/rename/key-change ops and view declarations are refused 400 (OP_UNSUPPORTED / VIEW_UNSUPPORTED).",
      parameters: [
        {
          name: "table",
          in: "path",
          required: true,
          description: "Declared table name.",
          schema: { type: "string", pattern: "^[a-z0-9_-]+$" },
        },
      ],
      requestBody: {
        required: true,
        content: {
          "application/json": {
            schema: { $ref: "#/components/schemas/TableAlterRequest" },
          },
        },
      },
      responses: {
        "200": {
          description:
            "Applied — the operation name, the resulting table schemaVersion and document hash, plus the materialized generation when the op wrote one.",
        },
        "400": apiErrorSchemaRef,
        "403": apiErrorSchemaRef,
        "409": apiErrorSchemaRef,
      },
    },
  };
}

const apiErrorSchemaRef = {
  description: "Refused",
  content: {
    "application/json": { schema: { $ref: "#/components/schemas/ApiError" } },
  },
};

const memoryResponseSchema = {
  type: "object",
  required: [
    "id",
    "key",
    "domain",
    "content",
    "attributes",
    "timestamp",
    "author",
    "isTombstone",
    "action",
  ],
  properties: {
    id: { type: "string", format: "uuid" },
    key: { type: "string", pattern: "^/" },
    domain: {
      type: "string",
      enum: ["person", "event", "concept", "message", "config", "raw_note", "lesson", "completed", "prd"],
    },
    content: { type: "string" },
    attributes: { type: "object", additionalProperties: true },
    timestamp: { type: "string", format: "date-time" },
    valid_from: { type: "string", format: "date-time" },
    valid_until: { type: "string", format: "date-time" },
    author: { type: "string", format: "email" },
    isTombstone: { type: "boolean" },
    action: { type: "string", enum: ["add", "update", "tombstone"] },
    score: { type: "number" },
    snippet: { type: "string" },
    highlightedSnippet: { type: "string" },
    namespace: { type: "string" },
    namespace_autocreated: { type: "boolean", const: true },
  },
};

const memoryRequestSchema = {
  type: "object",
  required: ["key", "domain", "content"],
  properties: {
    key: { type: "string", pattern: "^/" },
    domain: {
      type: "string",
      enum: ["person", "event", "concept", "message", "config", "raw_note", "lesson", "completed", "prd"],
    },
    content: { type: "string" },
    attributes: { type: "object", additionalProperties: true },
    valid_from: { type: "string", format: "date-time" },
    valid_until: { type: "string", format: "date-time" },
    validFrom: { type: "string", format: "date-time" },
    validUntil: { type: "string", format: "date-time" },
    namespace: { type: "string" },
  },
};

const apiErrorSchema = {
  type: "object",
  required: ["error"],
  properties: {
    error: { type: "string" },
    code: { type: "string" },
    fields: { type: "object", additionalProperties: { type: "string" } },
  },
};

const memoryNamespaceParameter = {
  name: "namespace",
  in: "query",
  required: false,
  description:
    "Namespace to query or write. If omitted, the existing active/default namespace resolution applies.",
  schema: { type: "string" },
};

const memoryListParameters = [
  { name: "prefix", in: "query", schema: { type: "string" } },
  {
    name: "domain",
    in: "query",
    schema: {
      type: "string",
      enum: ["person", "event", "concept", "message", "config", "raw_note", "lesson", "completed", "prd"],
    },
  },
  { name: "author", in: "query", schema: { type: "string" } },
  { name: "q", in: "query", schema: { type: "string" } },
  { name: "contains", in: "query", schema: { type: "string" } },
  {
    name: "allNamespaces",
    in: "query",
    schema: { type: "boolean", default: false },
  },
  {
    name: "after",
    in: "query",
    schema: { type: "string", format: "date-time" },
  },
  {
    name: "before",
    in: "query",
    schema: { type: "string", format: "date-time" },
  },
  { name: "between", in: "query", schema: { type: "string" } },
  { name: "as_of", in: "query", schema: { type: "string" } },
  {
    name: "historical",
    in: "query",
    schema: { type: "boolean", default: false },
  },
  {
    name: "limit",
    in: "query",
    schema: { type: "integer", minimum: 0, maximum: 1000, default: 50 },
  },
  {
    name: "offset",
    in: "query",
    schema: { type: "integer", minimum: 0, default: 0 },
  },
  {
    name: "attr.<name>",
    in: "query",
    description: "Attribute filter; replace <name> with the attribute name.",
    schema: { type: "string" },
  },
  memoryNamespaceParameter,
];

function memoryErrorResponse(description: string) {
  return {
    description,
    content: {
      "application/json": { schema: { $ref: "#/components/schemas/ApiError" } },
    },
  };
}

/**
 * SDK-PARITY-001: exported, and the declared-table set is INJECTABLE.
 * The route calls it with the live registry; the SDK generator and its
 * drift test call it with a fixed fixture set so the published document
 * (and therefore the checked-in client) is reproducible on any machine,
 * with no data directory and no daemon.
 */
export function generateOpenApi(
  ns: string,
  tablesOverride?: TableDeclaration[],
): Record<string, unknown> {
  const tables = tablesOverride ?? listTables(ns);
  const paths: Record<string, unknown> = {};
  for (const declaration of tables) {
    paths[`/api/ns/${ns}/tables/${declaration.name}`] =
      tablePathItem(declaration);
    // REST-ATOMICITY-001: the key-addressed upsert resource, when the table has
    // a single primary key (`{pk}` needs one addressable column).
    if (declaration.primary !== null) {
      paths[`/api/ns/${ns}/tables/${declaration.name}/{pk}`] =
        tableUpsertPathItem(declaration);
    }
  }
  paths[`/api/ns/${ns}/tables/_transaction`] = transactionPathItem();
  paths[`/api/ns/${ns}/tables`] = tableListPathItem();
  paths[`/api/ns/${ns}/tables/{table}/declare`] = declareTablePathItem();
  paths[`/api/ns/${ns}/tables/{table}/alter`] = alterTablePathItem();

  // These are the existing global memory routes. They intentionally keep
  // their namespace query/body semantics; the namespace in this document
  // scopes the declared table paths above and does not rewrite memory calls.
  paths["/api/memories"] = {
    get: {
      operationId: "listMemories",
      summary: "List memories",
      description:
        "Query memories. Namespace selection remains the existing optional namespace query parameter.",
      parameters: memoryListParameters,
      responses: {
        "200": {
          description: "A paginated memory list.",
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/MemoryListResponse" },
            },
          },
        },
        "400": memoryErrorResponse("Invalid query parameters."),
        "403": memoryErrorResponse(
          "The caller is not authorized for this memory namespace.",
        ),
        "503": memoryErrorResponse("Semantic search is unavailable."),
        "500": memoryErrorResponse("The memory query failed."),
      },
    },
    post: {
      operationId: "createMemory",
      summary: "Create a memory",
      description:
        "Create a memory. The namespace query parameter takes precedence over the optional body namespace field.",
      parameters: [memoryNamespaceParameter],
      requestBody: {
        required: true,
        content: {
          "application/json": { schema: memoryRequestSchema },
        },
      },
      responses: {
        "201": {
          description: "The created memory.",
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/MemoryResponse" },
            },
          },
        },
        "400": memoryErrorResponse("The request body is invalid."),
        "403": memoryErrorResponse(
          "The caller is not authorized for this memory namespace.",
        ),
        "404": memoryErrorResponse("The target namespace does not exist."),
        "500": memoryErrorResponse("The memory could not be created."),
      },
    },
  };
  paths["/api/memories/key/{key}"] = {
    get: {
      operationId: "getMemoryByKey",
      summary: "Get the latest memory by key",
      parameters: [
        {
          name: "key",
          in: "path",
          required: true,
          description:
            "Filesystem-style memory key without the leading slash; slash-separated segments are accepted.",
          schema: { type: "string" },
        },
        memoryNamespaceParameter,
      ],
      responses: {
        "200": {
          description: "The latest non-tombstoned memory for the key.",
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/MemoryResponse" },
            },
          },
        },
        "404": memoryErrorResponse("No memory exists for the key."),
        "403": memoryErrorResponse(
          "The caller is not authorized for this memory namespace.",
        ),
        "500": memoryErrorResponse("The memory lookup failed."),
      },
    },
  };

  // SDK-PARITY-001: the rest of the memory resource, and the SSE feed. The
  // routes already answer these verbs (src/http/routes/memories.ts,
  // src/http/routes/events.ts); the document simply did not describe them, so
  // no generated client could call them. Document catching up with the
  // routing table — not a new surface.
  paths["/api/memories/{id}"] = {
    get: {
      operationId: "getMemory",
      summary: "Get one memory by id",
      parameters: [
        {
          name: "id",
          in: "path",
          required: true,
          description: "Memory id (UUID).",
          schema: { type: "string", format: "uuid" },
        },
        memoryNamespaceParameter,
      ],
      responses: {
        "200": {
          description: "The memory.",
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/MemoryResponse" },
            },
          },
        },
        "404": memoryErrorResponse("No memory exists for the id."),
        "403": memoryErrorResponse(
          "The caller is not authorized for this memory namespace.",
        ),
        "500": memoryErrorResponse("The memory lookup failed."),
      },
    },
    put: {
      operationId: "updateMemory",
      summary:
        "Update a memory (new version; the previous version stays in the ledger)",
      parameters: [
        {
          name: "id",
          in: "path",
          required: true,
          description: "Memory id (UUID).",
          schema: { type: "string", format: "uuid" },
        },
        memoryNamespaceParameter,
      ],
      requestBody: {
        required: true,
        content: {
          "application/json": {
            schema: { $ref: "#/components/schemas/MemoryUpdateRequest" },
          },
        },
      },
      responses: {
        "200": {
          description: "The NEW memory version (the updated row).",
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/MemoryResponse" },
            },
          },
        },
        "400": memoryErrorResponse("No update data, or invalid content."),
        "404": memoryErrorResponse("No memory exists for the id."),
        "403": memoryErrorResponse(
          "The caller is not authorized for this memory namespace.",
        ),
        "500": memoryErrorResponse("The memory could not be updated."),
      },
    },
    delete: {
      operationId: "deleteMemory",
      summary: "Delete a memory (writes a tombstone; nothing is erased)",
      parameters: [
        {
          name: "id",
          in: "path",
          required: true,
          description: "Memory id (UUID).",
          schema: { type: "string", format: "uuid" },
        },
        memoryNamespaceParameter,
      ],
      responses: {
        "204": { description: "Tombstone written; no body." },
        "404": memoryErrorResponse("No memory exists for the id."),
        "403": memoryErrorResponse(
          "The caller is not authorized for this memory namespace.",
        ),
        "500": memoryErrorResponse("The tombstone could not be written."),
      },
    },
  };

  paths["/api/events/{namespace}"] = {
    get: {
      operationId: "streamEvents",
      summary: "Server-Sent Events feed for a namespace",
      description:
        "Long-lived text/event-stream. The first frame is {type:'connected', timestamp, namespace}; later frames carry memory/table activity for that namespace.",
      parameters: [
        {
          name: "namespace",
          in: "path",
          required: true,
          schema: { type: "string" },
        },
      ],
      responses: {
        "200": {
          description:
            "SSE stream of JSON frames (one `data:` line per frame).",
          content: {
            "text/event-stream": { schema: { type: "string" } },
          },
        },
        "403": memoryErrorResponse(
          "The caller is not authorized for this memory namespace.",
        ),
      },
    },
  };

  return {
    openapi: "3.1.0",
    info: {
      title: `DuckBrain tables — namespace '${ns}'`,
      version: readVersion(),
      description:
        "Generated from the declared table registry (namespaces/<ns>/tables/*.table.json). PostgREST-style filters/order/paging on every table. This namespace document also describes the global memory routes; those routes retain their existing namespace query/body behavior.",
    },
    paths,
    components: {
      schemas: {
        MemoryResponse: memoryResponseSchema,
        MemoryRequest: memoryRequestSchema,
        MemoryListResponse: {
          type: "object",
          required: [
            "items",
            "total",
            "offset",
            "limit",
            "hasMore",
            "nextOffset",
            "count",
            "memories",
          ],
          properties: {
            items: {
              type: "array",
              items: { $ref: "#/components/schemas/MemoryResponse" },
            },
            total: { type: "integer", minimum: 0 },
            offset: { type: "integer", minimum: 0 },
            limit: { type: "integer", minimum: 0 },
            hasMore: { type: "boolean" },
            nextOffset: { type: ["integer", "null"], minimum: 0 },
            count: { type: "integer", minimum: 0 },
            memories: {
              type: "array",
              items: { $ref: "#/components/schemas/MemoryResponse" },
            },
          },
        },
        ApiError: apiErrorSchema,
        // SDK-PARITY-001: request/registry shapes the paths above reference.
        MemoryUpdateRequest: {
          type: "object",
          properties: {
            content: { type: "string" },
            attributes: { type: "object", additionalProperties: true },
          },
          description:
            "At least one of content/attributes is required; the server answers 400 VALIDATION_ERROR otherwise.",
        },
        TableDeclaration: {
          type: "object",
          required: ["name", "format", "columns", "primary", "glob"],
          properties: {
            name: { type: "string" },
            format: {
              type: "string",
              enum: ["jsonl-objects", "jsonl-positional"],
            },
            columns: {
              type: "array",
              items: {
                type: "object",
                required: ["name", "type"],
                properties: {
                  name: { type: "string" },
                  type: {
                    type: "string",
                    enum: [
                      "varchar",
                      "integer",
                      "bigint",
                      "double",
                      "boolean",
                      "timestamp",
                      "json",
                    ],
                  },
                },
              },
            },
            primary: { type: ["string", "null"] },
            glob: { type: "string" },
            declaredKeyColumns: { type: "array", items: { type: "string" } },
            schemaVersion: { type: "integer" },
            source: { type: "string", enum: ["schema.json", "legacy"] },
          },
        },
        TableDeclarationRequest: {
          type: "object",
          required: ["columns"],
          properties: {
            columns: {
              type: "array",
              minItems: 1,
              items: {
                type: "object",
                required: ["name", "type"],
                properties: {
                  name: { type: "string" },
                  type: { type: "string", enum: DECLARE_COLUMN_TYPES },
                },
              },
            },
            primary: { type: "string" },
            format: {
              type: "string",
              enum: ["jsonl-objects", "jsonl-positional"],
            },
            policy: { type: "object", additionalProperties: true },
            legacy: { type: "boolean" },
            force: { type: "boolean" },
          },
        },
        // DDL-EVOLVE-001: the alter request — oneOf over the two v1 evolution
        // ops the DDL coordinator implements.
        TableAlterRequest: {
          oneOf: [
            {
              type: "object",
              required: ["op", "column"],
              properties: {
                op: { type: "string", const: "addColumn" },
                column: {
                  type: "object",
                  required: ["name", "type", "nullable"],
                  properties: {
                    name: { type: "string" },
                    type: {
                      type: "string",
                      enum: [
                        "string",
                        "int64",
                        "float64",
                        "boolean",
                        "timestamp",
                        "json",
                        "bytes",
                      ],
                    },
                    nullable: { type: "boolean" },
                    default: {},
                  },
                },
                policy: {
                  type: "string",
                  enum: ["null", "default", "materialize"],
                },
              },
            },
            {
              type: "object",
              required: ["op", "column", "type"],
              properties: {
                op: { type: "string", const: "retypeColumn" },
                column: { type: "string" },
                type: {
                  type: "string",
                  enum: [
                    "string",
                    "int64",
                    "float64",
                    "boolean",
                    "timestamp",
                    "json",
                    "bytes",
                  ],
                },
              },
            },
          ],
        },
      },
    },
  };
}

// ---------------------------------------------------------------------------
// Route factory
// ---------------------------------------------------------------------------

function createTableRoutes(): Router {
  // mergeParams: the :ns lives on the MOUNT path (see cli/http.ts); without
  // this, req.params.ns is invisible inside the route handlers.
  const router: Router = Router({ mergeParams: true });

  // DB-SUPA-4-R2: the namespace the per-table grant grades is the SAME value
  // the handlers below and requireNamespaceGrant use — `:ns` off the mount
  // path (mergeParams). memories.ts resolves its namespace from
  // query/body/default because ITS mount carries no :ns; copying that
  // resolver here would grade a different namespace than the route touches
  // (the DF-0926-04 hazard class), so the table surface takes the param.
  const grantNs = (req: Request): string => param(req, "ns");
  const grantTable = (req: Request): string => param(req, "table");

  /**
   * GET /api/ns/:ns/tables — list declared tables in the namespace.
   *
   * DB-SUPA-4-R2: namespace-scope only — this returns registry metadata, not
   * rows, and the grant model has no wildcard table name (see the module
   * header). The per-table READ grant is enforced on GET /:table.
   */
  router.get(
    "/",
    requireNamespaceGrant((req) => param(req, "ns")),
    asyncHandler(async (req: Request, res: Response) => {
      const ns = param(req, "ns");
      res.json({ namespace: ns, tables: listNamespaceTables(ns) });
    }),
  );

  /**
   * GET /api/ns/:ns/tables/:table — SELECT with PostgREST conventions.
   */
  router.get(
    "/:table",
    requireNamespaceGrant((req) => param(req, "ns")),
    requireTableGrant(grantNs, grantTable, "read"),
    asyncHandler(async (req: Request, res: Response) => {
      const ns = param(req, "ns");
      const tableName = param(req, "table");
      const declaration = resolveTableDeclaration(ns, tableName);
      // REST-RANGE-001: a `Range: from-to` header is the SDK paging contract
      // (postgrest-js `.range()`); it translates onto the SAME limit/offset the
      // querystring path uses, one row window at a time.
      const range = parseRangeHeader(req.headers.range);
      const countMode = requestedCountMode(req);
      const { rows, totalCount, projection } = await selectTableRows(ns, tableName, {
        // SURFACE-MCP-DATA-001: the same filter/order/paging vocabulary the
        // MCP table_select tool passes, so both transports answer identically.
        filters: filterParams(
          req.query as Record<string, unknown>,
          declaration,
        ),
        // RLS-001: the declared row policy is graded for THIS principal after
        // the table grant above; excluded rows never reach the response,
        // X-Total-Count or CSV rendering.
        principal: getPrincipal(req),
        auditPolicyDenial: (event) => auditRequestDenial(req, event),
        order: req.query.order as string | string[] | undefined,
        // Range outranks ?limit / ?offset (the header is the client's explicit
        // window; mixing the two would silently shift it). `to` is INCLUSIVE.
        limit: range
          ? range.to === null
            ? undefined
            : range.to - range.from + 1
          : req.query.limit,
        offset: range ? range.from : req.query.offset,
        // count=exact|planned|estimated — all three resolve to the exact total
        // (see the module header; docs/api/http-api.md documents the choice).
        wantCount: countMode !== null,
        select: req.query.select as string | string[] | undefined,
        // REST-ATOMICITY-001: one-level embedding over DECLARED relations.
        embed: req.query.embed as string | string[] | undefined,
      });

      if (totalCount !== null) {
        res.setHeader("X-Total-Count", String(totalCount));
      }
      // AC-2: on EVERY table GET, not just under Prefer: count=*. `offset` was
      // validated by the plan that just succeeded, so it is a safe number here.
      const firstRow = range
        ? range.from
        : Number(req.query.offset ?? 0) || 0;
      res.setHeader(
        "Content-Range",
        contentRangeHeader(firstRow, rows.length, totalCount),
      );

      const accept = String(req.headers.accept ?? "");
      if (accept.includes("text/csv")) {
        res.setHeader("Content-Type", "text/csv; charset=utf-8");
        res.send(renderCsv(declaration, rows, projection.fields));
        return;
      }
      res.json(rows);
    }),
  );

  /** Parse an insert body: single object / array / NDJSON → row list. */
  function parseInsertRows(req: Request): unknown[] {
    const contentType = String(req.headers["content-type"] ?? "");
    if (contentType.includes("application/x-ndjson")) {
      const text = typeof req.body === "string" ? req.body : "";
      if (!text.trim()) {
        throw new ApiError("NDJSON body required", 400, "VALIDATION_ERROR");
      }
      return text
        .split("\n")
        .map((line) => line.trim())
        .filter((line) => line.length > 0)
        .map((line) => {
          try {
            return JSON.parse(line) as unknown;
          } catch {
            throw new ApiError(
              `Invalid NDJSON line: ${line.slice(0, 80)}`,
              400,
              "VALIDATION_ERROR",
            );
          }
        });
    }
    const body = req.body;
    if (Array.isArray(body)) return body;
    if (typeof body === "object" && body !== null) return [body];
    throw new ApiError(
      "Insert body must be a JSON object or array (or NDJSON with Content-Type: application/x-ndjson)",
      400,
      "VALIDATION_ERROR",
    );
  }

  /**
   * POST /api/ns/:ns/tables/_transaction — run N mutations as ONE unit.
   *
   * REST-ATOMICITY-001 AC-2. Registered BEFORE `/:table` so a table route can
   * never shadow the envelope (declared table names must start with a letter,
   * so `_transaction` is not a name a table can take).
   *
   * A multi-table envelope cannot be authorized by the single-table
   * `requireTableGrant`: each action's table is checked for a WRITE grant here,
   * and a denial is audited on the same path as the single-table middleware.
   */
  const requireTransactionTableGrants = (
    req: Request,
    res: Response,
    next: NextFunction,
  ): void => {
    const principal = getPrincipal(req);
    if (!principal) return next();
    const ns = param(req, "ns");
    const body = req.body as { actions?: unknown } | undefined;
    const actions = Array.isArray(body?.actions) ? body.actions : [];
    for (const action of actions) {
      const table = (action as { table?: unknown } | null)?.table;
      if (typeof table !== "string") continue; // structure is validated later
      const decision = authorizeTableAccess(principal, ns, table, "write");
      if (!decision.allowed) {
        auditRequestDenial(req, {
          ns,
          table,
          op: "tables.write",
          principal: principal.name,
          reason: decision.reason,
        });
        res.status(403).json({ error: decision.message, code: "FORBIDDEN" });
        return;
      }
    }
    next();
  };

  router.post(
    "/_transaction",
    requireNamespaceGrant((req) => param(req, "ns")),
    requireTransactionTableGrants,
    asyncHandler(async (req: Request, res: Response) => {
      const ns = param(req, "ns");
      const body = req.body as { actions?: unknown } | undefined;
      // REST-PK-UNIQUENESS-001 AC2: honour an `Idempotency-Key` on the
      // envelope. An identical replay (same key + same canonical body)
      // returns the STORED FIRST result without executing; the same key with
      // a different body is a 409 IDEMPOTENCY_CONFLICT.
      const rawKey = req.headers["idempotency-key"];
      const idempotencyKey = typeof rawKey === "string" ? rawKey.trim() : "";
      const idempotencyHash = idempotencyKey
        ? idempotencyBodyHash(body ?? null)
        : "";
      if (idempotencyKey) {
        const prior = lookupIdempotentResult(ns, "transaction", idempotencyKey);
        if (prior) {
          if (prior.body_hash !== idempotencyHash) {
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
      // DF-2026-38 — transaction insert/upsert actions that target the
      // binding family carry the same explicit identity as the single-row
      // verbs; a project-less action row is refused before anything applies.
      if (Array.isArray(body?.actions)) {
        for (const action of body.actions as Array<Record<string, unknown>>) {
          if (action?.table !== FABRIC_BINDING_TABLE) continue;
          if (action.op !== "insert" && action.op !== "upsert") continue;
          assertFabricBindingAdmission(FABRIC_BINDING_TABLE, action.row);
        }
      }
      const outcome = await runTableTransaction(
        ns,
        body?.actions,
        getPrincipal(req),
        {
          // RLS-001: row-policy denials inside the envelope audit on the same
          // path as the single-row verbs.
          auditPolicyDenial: (event) => auditRequestDenial(req, event),
        },
      );
      if (!outcome.ok) {
        res.status(outcome.status).json({
          error: outcome.message,
          code: outcome.code,
          failedAction: outcome.failedAction,
          action: outcome.action,
          applied: 0,
          rolledBack: outcome.rolledBack,
        });
        return;
      }
      setDurabilityHeaders(
        res,
        outcome.durability.configured,
        outcome.durability.achieved,
      );
      const transactionBody = {
        applied: outcome.applied,
        results: outcome.results,
        durability: outcome.durability.achieved,
      };
      // REST-PK-UNIQUENESS-001 AC2: a keyed transaction records its FIRST
      // (committed) result durably before the ack — a retry with the same key
      // and body replays it instead of re-executing the actions. Failures are
      // deliberately NOT recorded: a rolled-back envelope re-runs nothing,
      // and transient refusals (e.g. SERIALIZER_LOCKED) must stay replayable.
      if (idempotencyKey) {
        await recordIdempotentResult(
          ns,
          "transaction",
          idempotencyKey,
          idempotencyHash,
          200,
          transactionBody,
        );
      }
      res.json(transactionBody);
    }),
  );

  /**
   * PUT /api/ns/:ns/tables/:table/:pk — upsert one row by primary key.
   *
   * REST-ATOMICITY-001 AC-1: insert-or-replace in ONE serialized operation
   * under the namespace write lock, answering which branch ran plus the
   * resulting row (201 inserted / 200 updated).
   */
  router.put(
    "/:table/:pk",
    requireNamespaceGrant((req) => param(req, "ns")),
    requireTableGrant(grantNs, grantTable, "write"),
    asyncHandler(async (req: Request, res: Response) => {
      const ns = param(req, "ns");
      const tableName = param(req, "table");
      // Resolve first so an unknown table is a 404 before the body is judged.
      resolveTableDeclaration(ns, tableName);
      const body = req.body;
      if (typeof body !== "object" || body === null || Array.isArray(body)) {
        throw new ApiError(
          "PUT body must be a JSON object of column values",
          400,
          "VALIDATION_ERROR",
        );
      }
      const rawPk = param(req, "pk");
      const pkFilter = rawPk.startsWith("eq.") ? rawPk : `eq.${rawPk}`;
      // DF-2026-38 — no project-less binding rows through this path either.
      assertFabricBindingAdmission(tableName, body);
      const result = await upsertTableRow(
        ns,
        tableName,
        pkFilter,
        body as Record<string, unknown>,
        getPrincipal(req),
        (event) => auditRequestDenial(req, event),
      );
      setDurabilityHeaders(
        res,
        result.durability.configured,
        result.durability.achieved,
      );
      res.status(result.outcome === "inserted" ? 201 : 200).json({
        outcome: result.outcome,
        inserted: result.outcome === "inserted",
        row: result.row,
      });
    }),
  );

  /**
   * POST /api/ns/:ns/tables/:table/declare — create/replace a table declaration.
   *
   * ADOPT-DECLARED-001: declaration was host-CLI-only (and then MCP-only), so
   * an agent on the network could not create the table it wanted to write to.
   * This route parses an HTTP declaration body into the transport-neutral
   * spec and calls declareTable() — the SAME core as `duckbrain tables declare`
   * and the MCP `tables_declare` tool. No second writer: the schema.json path
   * still validates before the atomic switch, journals under the DDL fence and
   * re-loads through the real registry loader.
   *
   * Authz is the namespace write grant plus the per-table write grant, exactly
   * like the row-insert verb — declaring is a write, and a token restricted to
   * specific tables cannot invent a new one.
   *
   * Status: 201 when the declaration is new, 200 when an identical contract
   * already existed (idempotent re-declare) or `force` replaced it. The body
   * carries the resulting declaration so the caller never has to GET it back.
   */
  router.post(
    "/:table/declare",
    requireNamespaceGrant((req) => param(req, "ns")),
    requireTableGrant(grantNs, grantTable, "write"),
    asyncHandler(async (req: Request, res: Response) => {
      const ns = param(req, "ns");
      const tableName = param(req, "table");
      const spec = parseDeclarationBody(ns, tableName, req.body);
      let result: DeclareTableResult;
      try {
        result = await declareTable(spec);
      } catch (error) {
        if (error instanceof TableDeclareError) {
          // `usage` → the request is malformed (400); `refusal` → the state on
          // disk refused a well-formed request (409). The message is the CLI's
          // own text, so all three surfaces refuse identically, and a refusal
          // with a specific protocol condition (DDL-EVOLVE-001
          // EVOLUTION_REQUIRED) keeps its code instead of the generic
          // DECLARATION_REFUSED.
          throw error.kind === "refusal"
            ? new ApiError(error.message, 409, error.code ?? "DECLARATION_REFUSED")
            : new ApiError(error.message, 400, "INVALID_DECLARATION");
        }
        throw error;
      }
      let declaration: TableDeclaration | undefined;
      try {
        declaration = resolveTableDeclaration(ns, tableName);
      } catch {
        // The declaration is on disk and proven loadable by declareTable();
        // a registry miss here is a reporting gap, not a failed write.
        declaration = undefined;
      }
      res.status(result.replacedExisting ? 200 : 201).json({
        namespace: result.ns,
        table: result.table,
        path: result.path,
        format: result.format,
        replacedExisting: result.replacedExisting,
        ...(declaration ? { declaration } : {}),
      });
    }),
  );

  /**
   * POST /api/ns/:ns/tables/:table/alter — evolve a declared table
   * (DDL-EVOLVE-001).
   *
   * addColumn and retypeColumn had NO network surface: the only writer was
   * the DDL coordinator (src/serialization/ddl.ts) reachable from tests, so
   * an agent's only reshape tool was `declare --force` — the exact defect
   * this row closes (force now refuses populated tables with
   * EVOLUTION_REQUIRED; see declareTable()). This route parses the body and
   * calls addColumn()/retypeColumn() — the SAME coordinator the MCP
   * `tables_alter` tool and `duckbrain tables alter` call. No second writer:
   * the fence, journal, generation materialization and atomic schema switch
   * are all the coordinator's.
   *
   * Authz mirrors the declare route: namespace write grant + per-table write
   * grant; the coordinator itself additionally requires the SUPA-4 admin
   * role for the namespace (authorizeDdl) — a non-admin token gets 403
   * FORBIDDEN from the coordinator, not from this route.
   *
   * Body: {op:'addColumn', column:{name,type,nullable,default?}, policy?} or
   * {op:'retypeColumn', column, type}. Every other op (drop / rename / key
   * change / view declaration) is refused 400 — the coordinator implements
   * exactly these two evolution ops in v1.
   */
  router.post(
    "/:table/alter",
    requireNamespaceGrant((req) => param(req, "ns")),
    requireTableGrant(grantNs, grantTable, "write"),
    asyncHandler(async (req: Request, res: Response) => {
      const ns = param(req, "ns");
      const tableName = param(req, "table");
      const request = parseAlterBody(ns, tableName, req.body);
      const options = { principal: getPrincipal(req) };
      const result =
        request.op === "addColumn"
          ? await addColumn(
              ns,
              {
                table: tableName,
                column: request.column,
                ...(request.policy !== undefined
                  ? { policy: request.policy as "null" | "default" | "materialize" }
                  : {}),
              },
              options,
            )
          : await retypeColumn(
              ns,
              {
                table: tableName,
                column: request.column,
                type: request.type,
                policy: "materialize",
              },
              options,
            );
      res.json({
        ok: true,
        operation: result.operation,
        namespace: ns,
        table: tableName,
        schemaVersion: result.schemaVersion,
        documentHash: result.documentHash,
        ...(result.generation ? { generation: result.generation } : {}),
        ...(result.idempotentReplay ? { idempotentReplay: true } : {}),
      });
    }),
  );

  /**
   * POST /api/ns/:ns/tables/:table — insert (object / array / NDJSON).
   *
   * SURFACE-MCP-DATA-001: the write itself is insertTableRows() in
   * src/tables/operations.ts — the SAME implementation the MCP table_insert
   * tool calls. SUPA-6 writes ride the serializer (validation → ordered write
   * → audit/change record → commit, DDL fence honoured); legacy .table.json
   * declarations keep the direct append, now durability-honest.
   */
  router.post(
    "/:table",
    requireNamespaceGrant((req) => param(req, "ns")),
    requireTableGrant(grantNs, grantTable, "write"),
    asyncHandler(async (req: Request, res: Response) => {
      const ns = param(req, "ns");
      const tableName = param(req, "table");
      resolveTableDeclaration(ns, tableName);
      const rawRows = parseInsertRows(req);
      // DF-2026-38 — every inserted binding row carries the explicit identity.
      if (tableName === FABRIC_BINDING_TABLE) {
        for (const row of rawRows) assertFabricBindingAdmission(tableName, row);
      }
      // REST-IDEMPOTENCY-001: honour an `Idempotency-Key` on the insert. The
      // admission, the write and the durable binding share ONE namespace
      // write-lock section (insertTableRows), so a retry can never append a
      // second row. An identical replay returns the STORED FIRST result; the
      // same key with a different request is a 409 IDEMPOTENCY_CONFLICT. The
      // binding lives at
      // <namespacesRoot>/.duckbrain-table-idempotency/<ns>.jsonl (fsynced
      // append) so a daemon restart keeps honouring it.
      const idempotency = keyedWriteRequest(req, `insert:${tableName}`);
      const { inserted, durability, replay } = await insertTableRows(
        ns,
        tableName,
        rawRows,
        getPrincipal(req),
        (event) => auditRequestDenial(req, event),
        idempotency,
      );
      if (replay) {
        res.setHeader("Idempotent-Replayed", "true");
        res.status(replay.status).json(replay.body);
        return;
      }
      setDurabilityHeaders(res, durability.configured, durability.achieved);
      res.status(201).json({ inserted });
    }),
  );

  /**
   * PATCH /api/ns/:ns/tables/:table?pk=eq.<v> — update by primary key.
   *
   * SURFACE-MCP-DATA-001: updateTableRows() in src/tables/operations.ts is the
   * one implementation (read-merge-rewrite under the namespace write lock plus
   * the DB-SUPA-5 change record before the 2xx); the MCP table_update tool
   * calls it too.
   */
  router.patch(
    "/:table",
    requireNamespaceGrant((req) => param(req, "ns")),
    requireTableGrant(grantNs, grantTable, "write"),
    asyncHandler(async (req: Request, res: Response) => {
      const ns = param(req, "ns");
      const tableName = param(req, "table");
      resolveTableDeclaration(ns, tableName);
      const body = req.body;
      if (typeof body !== "object" || body === null || Array.isArray(body)) {
        throw new ApiError(
          "PATCH body must be a JSON object of column values",
          400,
          "VALIDATION_ERROR",
        );
      }
      // REST-IDEMPOTENCY-001: honour `Idempotency-Key` on PATCH too. The key
      // is scoped per table + verb, and the request hash covers the method,
      // the row selector query and the body.
      const idempotency = keyedWriteRequest(req, `update:${tableName}`);
      if (!resolveTableDeclaration(ns, tableName).primary || Object.keys(req.query).some(k => k !== "pk")) {
        const result = await mutateFilteredTableRows(ns, tableName, req.query, body as Record<string, unknown>, getPrincipal(req), (event) => auditRequestDenial(req, event), idempotency);
        if (result.replay) {
          res.setHeader("Idempotent-Replayed", "true");
          res.status(result.replay.status).json(result.replay.body);
          return;
        }
        setDurabilityHeaders(res, result.durability.configured, result.durability.achieved);
        res.json({ updated: result.affected });
        return;
      }
      // REST-PK-AMBIGUITY-001: a pk matching >1 physical row (legacy data) is
      // refused 409 AMBIGUOUS_PK by updateTableRows — never a silent fan-out.
      const { updated, durability, replay } = await updateTableRows(
        ns,
        tableName,
        req.query.pk,
        body as Record<string, unknown>,
        getPrincipal(req),
        (event) => auditRequestDenial(req, event),
        idempotency,
      );
      if (replay) {
        res.setHeader("Idempotent-Replayed", "true");
        res.status(replay.status).json(replay.body);
        return;
      }
      setDurabilityHeaders(res, durability.configured, durability.achieved);
      res.json({ updated });
    }),
  );

  /**
   * DELETE /api/ns/:ns/tables/:table?pk=eq.<v> — delete by primary key.
   *
   * SURFACE-MCP-DATA-001: deleteTableRows() in src/tables/operations.ts is the
   * one implementation (rewrite under the lock, tombstone change record before
   * the 2xx); the MCP table_delete tool calls it too.
   */
  router.delete(
    "/:table",
    requireNamespaceGrant((req) => param(req, "ns")),
    requireTableGrant(grantNs, grantTable, "write"),
    asyncHandler(async (req: Request, res: Response) => {
      const ns = param(req, "ns");
      const tableName = param(req, "table");
      resolveTableDeclaration(ns, tableName);
      // REST-IDEMPOTENCY-001: honour `Idempotency-Key` on DELETE. A retry of
      // an already-applied delete replays the stored `{deleted:N}` instead of
      // answering `{deleted:0}` for a row that is gone because of THIS key.
      const idempotency = keyedWriteRequest(req, `delete:${tableName}`);
      if (!resolveTableDeclaration(ns, tableName).primary || Object.keys(req.query).some(k => k !== "pk")) {
        const result = await mutateFilteredTableRows(ns, tableName, req.query, null, getPrincipal(req), (event) => auditRequestDenial(req, event), idempotency);
        if (result.replay) {
          res.setHeader("Idempotent-Replayed", "true");
          res.status(result.replay.status).json(result.replay.body);
          return;
        }
        setDurabilityHeaders(res, result.durability.configured, result.durability.achieved);
        res.json({ deleted: result.affected });
        return;
      }
      // REST-PK-AMBIGUITY-001: a pk matching >1 physical row (legacy data) is
      // refused 409 AMBIGUOUS_PK by deleteTableRows — never a partial delete.
      const { deleted, durability, replay } = await deleteTableRows(
        ns,
        tableName,
        req.query.pk,
        getPrincipal(req),
        (event) => auditRequestDenial(req, event),
        idempotency,
      );
      if (replay) {
        res.setHeader("Idempotent-Replayed", "true");
        res.status(replay.status).json(replay.body);
        return;
      }
      setDurabilityHeaders(res, durability.configured, durability.achieved);
      res.json({ deleted });
    }),
  );

  return router;
}

/**
 * GET /api/ns/:ns/openapi.json — OpenAPI 3.1 generated from the registry.
 * Mounted separately (its own prefix), because its path lives OUTSIDE the
 * /tables prefix and a shared router would shadow it with the GET "/" list
 * route.
 */
function createNamespaceOpenApiRoutes(): Router {
  const router: Router = Router({ mergeParams: true });
  router.get(
    "/",
    requireNamespaceGrant((req) => param(req, "ns")),
    asyncHandler(async (req: Request, res: Response) => {
      const ns = param(req, "ns");
      res.json(generateOpenApi(ns));
    }),
  );
  return router;
}

export { createTableRoutes, createNamespaceOpenApiRoutes };
export default createTableRoutes();
