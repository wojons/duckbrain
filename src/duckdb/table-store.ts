/**
 * Generic table→REST query layer (DB-SUPA-3)
 *
 * Everything SQL-shaped for /api/ns/:ns/tables/:table lives here so the
 * route module stays request/response-shaped. Two ground rules:
 *
 * 1. DECLARED SCHEMA ONLY. Column names come from the registry
 *    declaration (src/schema/table-registry.ts) and are re-checked at
 *    every use; identifier positions in SQL are emitted via
 *    quoteIdentifier() (double-quote escaping). User VALUES never
 *    touch SQL text — they ride as `?` placeholders through DuckDB
 *    prepared statements.
 *
 * 2. NO BARE AUTO-INTROSPECTION. Table data is read with explicit
 *    read_json(..., columns={...}, auto_detect=false) built from the
 *    declaration — never read_json_auto over arbitrary file lists
 *    (the DOGFOOD-010/018/019 SIGABRT crash class).
 *
 * Storage reality (v1): the JSONL files behind a table are a small-file
 * append log. PATCH/DELETE rewrite whole matching files (update =
 * replace the row, delete = drop the row); inserts APPEND to the
 * newest file — rows are never mutated in place mid-file, so older
 * snapshot files stay untouched history. This is an append-log store,
 * not a WAL — a general query-rewrite engine is explicitly out of
 * scope.
 */

import fs from "fs";
import path from "path";
import { Database } from "duckdb";
import type {
  TableDeclaration,
  TableColumn,
} from "../schema/table-registry.js";
import { deepConvertBigInts } from "../utils/serialize.js";
import {
  appendTextDurable,
  rewriteTextDurable,
  type AchievedWriteMode,
  type WriteMode,
} from "../storage/durability.js";
import { compareChunkNames } from "../storage/jsonl.js";
import { ApiError } from "../http/middleware/errorHandler.js";
import {
  applyDeclaredReadCompat,
  declaredReadType,
  normalizeApiRow,
  type DeclaredColumn,
} from "../serialization/schemaTypes.js";

// ---------------------------------------------------------------------------
// SQL text helpers
// ---------------------------------------------------------------------------

/**
 * Escape an identifier for embedding at an identifier position in SQL.
 * ONLY called with names already validated against the registry
 * declaration — this is the second layer of the injection defense; the
 * first is validateFilterColumns()/declared-column checks.
 */
export function quoteIdentifier(name: string): string {
  return `"${name.replace(/"/g, '""')}"`;
}

/** DuckDB type name for a declared column (identity map over the allowlist). */
function duckType(type: TableColumn["type"]): string {
  return type;
}

/**
 * Read type for one column. A DB-SUPA-6 declared column reads as its canonical
 * representation (`int64` / `timestamp` / `bytes` read as VARCHAR so the exact
 * stored text survives the JavaScript boundary); a legacy column keeps its
 * DuckDB type unchanged.
 */
function readType(col: TableColumn): string {
  return col.declaredType
    ? declaredReadType({
        name: col.name,
        type: col.declaredType,
        nullable: col.nullable ?? true,
      })
    : duckType(col.type);
}

/**
 * The DB-SUPA-6 declared column contract of a declaration, or `null` for a
 * legacy `tables/<table>.table.json` declaration.
 */
export function declaredColumnsOf(
  declaration: TableDeclaration,
): DeclaredColumn[] | null {
  if (declaration.source !== "schema.json") return null;
  if (declaration.columns.some((column) => column.declaredType === undefined))
    return null;
  return declaration.columns.map((column) => ({
    name: column.name,
    type: column.declaredType!,
    nullable: column.nullable ?? true,
    ...(column.hasDefault ? { default: column.default } : {}),
  }));
}

/** The explicit read_json columns spec for a declared table. */
export function readJsonColumnsSpec(declaration: TableDeclaration): string {
  const parts = declaration.columns.map(
    (col) => `${quoteIdentifier(col.name)}:'${readType(col)}'`,
  );
  return `columns={${parts.join(",")}}, auto_detect=false`;
}

// ---------------------------------------------------------------------------
// File discovery + row IO (read path, insert append, rewrite path)
// ---------------------------------------------------------------------------

interface DiscoveredFile {
  absPath: string;
  /** Path as it appears in SQL single quotes (forward slashes). */
  sqlPath: string;
}

function foldsCurrentPartitions(declaration: TableDeclaration): boolean {
  return (
    declaration.primary !== null &&
    declaration.primary !== undefined &&
    !/[?*[\]]/.test(declaration.glob) &&
    path.basename(declaration.glob) === "current.jsonl"
  );
}

/** Build the read source for a declared primary-key table's current view. */
function buildServedReadSqlForFiles(
  files: DiscoveredFile[],
  declaration: TableDeclaration,
): string {
  const readSql = buildReadSqlForFiles(files, declaration);
  if (!foldsCurrentPartitions(declaration)) return readSql;

  // An append log stores successive versions of one primary key. Sequence each
  // file independently so a higher numbered segment always outranks current
  // and every older segment; row_number over each single-file scan retains
  // later-line-wins within that segment. Never derive version order from the
  // unordered UNION ALL as a whole.
  const projection = declaration.columns
    .map((column) => quoteIdentifier(column.name))
    .join(", ");
  const pk = quoteIdentifier(declaration.primary!);
  const images = files.map((file, fileOrder) => {
    const fileRead = buildReadSqlForFiles([file], declaration);
    return `SELECT ${fileOrder} AS __dbgap_file_seq, ROW_NUMBER() OVER () AS __dbgap_line_seq, * FROM ${fileRead}`;
  });
  return `(SELECT ${projection} FROM (SELECT *, ROW_NUMBER() OVER (PARTITION BY ${pk} ORDER BY __dbgap_file_seq DESC, __dbgap_line_seq DESC) AS __dbgap_version_rank FROM (${images.join(" UNION ALL ")}) AS __dbgap_sequenced) AS __dbgap_ranked WHERE __dbgap_version_rank = 1 ORDER BY __dbgap_file_seq, __dbgap_line_seq)`;
}

/**
 * Resolve a declared table's glob to the concrete JSONL files that exist
 * right now. A glob that matches nothing is valid (empty table) — SELECT
 * over zero files returns zero rows without touching DuckDB.
 *
 * Supports the two glob shapes declared tables use: an exact relative
 * path and a trailing `*` / `**` wildcard segment (a tiny, auditable
 * matcher — no third-party glob dependency).
 */
export function resolveTableFiles(
  nsDir: string,
  declaration: TableDeclaration,
): DiscoveredFile[] {
  const pattern = declaration.glob;
  const parts = pattern.split("/").filter((p) => p.length > 0);
  const files: DiscoveredFile[] = [];

  const hasWildcard = parts.some((p) => p.includes("*") || p.includes("?"));
  if (!hasWildcard) {
    const abs = path.resolve(nsDir, pattern);
    // DB-GAP-067: NamespaceWriter rotates an exact current.jsonl target into
    // numbered siblings at its storage bounds. current.jsonl is the base
    // snapshot, not the whole table; serve current first, then every numeric
    // append segment in numeric order. Non-current exact paths keep their
    // historical single-file meaning.
    const candidates =
      path.basename(abs) === "current.jsonl" && fs.existsSync(path.dirname(abs))
        ? [
            abs,
            ...fs
              .readdirSync(path.dirname(abs), { withFileTypes: true })
              .filter(
                (entry) =>
                  entry.isFile() && /^\d+\.jsonl$/.test(entry.name),
              )
              .map((entry) => entry.name)
              .sort(compareChunkNames)
              .map((name) => path.join(path.dirname(abs), name)),
          ]
        : [abs];
    for (const candidate of candidates) {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        files.push({
          absPath: candidate,
          sqlPath: candidate.replace(/\\/g, "/"),
        });
      }
    }
    return files;
  }

  const walk = (dir: string, idx: number): void => {
    if (idx === parts.length) return;
    const part = parts[idx]!;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    const last = idx === parts.length - 1;
    for (const ent of entries) {
      if (ent.name.startsWith(".")) continue;
      if (part === "**") {
        // `**` matches zero or more directories — recurse without consuming.
        walk(path.join(dir, ent.name), idx);
        if (!ent.isDirectory()) continue;
        walk(path.join(dir, ent.name), idx + 1);
        continue;
      }
      const regex = new RegExp(
        `^${part
          .replace(/[.+^${}()|[\]\\]/g, "\\$&")
          .replace(/\*/g, ".*")
          .replace(/\?/g, ".")}$`,
      );
      if (!regex.test(ent.name)) continue;
      const full = path.join(dir, ent.name);
      if (last) {
        if (ent.isFile()) {
          const abs = path.resolve(full);
          files.push({ absPath: abs, sqlPath: abs.replace(/\\/g, "/") });
        }
      } else if (ent.isDirectory()) {
        walk(full, idx + 1);
      }
    }
  };
  walk(nsDir, 0);
  files.sort((a, b) => a.absPath.localeCompare(b.absPath));
  return files;
}

/**
 * Append serialized rows to a table file under the namespace's write mode.
 *
 * DURABILITY-HONESTY-001: this used to be a bare `appendFileSync` — the
 * page-cache append acknowledged every legacy-table insert regardless of a
 * configured `fsync`. It now delegates to `appendTextDurable`, which returns
 * the mode the append ACHIEVED so the route can report it instead of echoing
 * configuration.
 */
function appendJsonlRows(
  absPath: string,
  lines: string[],
  mode: WriteMode,
): AchievedWriteMode {
  return appendTextDurable(absPath, lines.join("\n") + "\n", mode);
}

// ---------------------------------------------------------------------------
// SELECT
// ---------------------------------------------------------------------------

/**
 * Comparison operators the table filter grammar accepts.
 *
 * REST-OPERATORS-001: PostgREST ships 25 comparison operators. The ones that
 * have a meaning over a JSONL document store are listed here; the rest are
 * recorded — with the reason — in docs/api/http-api.md
 * ("PostgREST operator coverage"), so the absence is a decision rather than a
 * gap. Anything outside this set is a 400 naming the operator and the closest
 * supported one; a filter is never silently ignored.
 */
export const FILTER_OPS = [
  "eq",
  "ne",
  "neq",
  "gt",
  "gte",
  "lt",
  "lte",
  "like",
  "ilike",
  "in",
  "is",
  "isdistinct",
  "fts",
  "plfts",
] as const;

export type FilterOp = (typeof FILTER_OPS)[number];

/** The operands `is.` / `isdistinct.` accept (PostgREST `.is()` values). */
const IS_OPERANDS = new Set(["null", "unknown", "true", "false"]);

/** Boolean tsquery punctuation this grammar does not interpret. */
const TSQUERY_SYNTAX = /[&|!():]/;

function castPlaceholder(col: TableColumn): string {
  return `?::${duckType(col.type)}`;
}

/**
 * The column expression a comparison reads.
 *
 * A DB-SUPA-6 declared column is READ as its canonical text (readType), so a
 * bare `"qty" >= ?::BIGINT` compares VARCHAR with BIGINT and DuckDB refuses
 * the statement ("Cannot compare values of type VARCHAR and type BIGINT") —
 * which is why gt/gte/lt/lte used to 500 on a declared numeric column even
 * though `eq` silently worked by implicit cast. Casting the column to its
 * DECLARED type is what makes ordered comparisons numeric again.
 */
function compareExpression(col: TableColumn): string {
  const id = quoteIdentifier(col.name);
  if (col.type === "json") return `CAST(${id} AS VARCHAR)`;
  return `CAST(${id} AS ${duckType(col.type)})`;
}

/** The column expression text predicates (like/ilike/fts) read. */
function textExpression(col: TableColumn): string {
  return `CAST(${quoteIdentifier(col.name)} AS VARCHAR)`;
}

/** Edit distance, for the "closest supported" hint on an unknown operator. */
function editDistance(a: string, b: string): number {
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    let diagonal = prev[0]!;
    prev[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const above = prev[j]!;
      prev[j] = Math.min(
        prev[j]! + 1,
        prev[j - 1]! + 1,
        diagonal + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
      diagonal = above;
    }
  }
  return prev[b.length]!;
}

/** Nearest supported operator (always named: a 400 must say what to use). */
function closestFilterOp(op: string): FilterOp | null {
  let best: FilterOp | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const candidate of FILTER_OPS) {
    const distance = editDistance(op.toLowerCase(), candidate);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = candidate;
    }
  }
  return best;
}

interface ParsedFilter {
  op: FilterOp;
  operand: string;
  /** `not.` prefix: PostgREST negation, applied to the whole predicate. */
  negated: boolean;
}

/**
 * Parse one PostgREST-style filter value ("eq.5", "in.(a,b,c)", "not.is.null",
 * "fts.alpha,beta") into op + operand (+ negation), with PostgREST
 * parenthesized-value unescaping done by the caller.
 */
function parseFilterValue(raw: string): ParsedFilter {
  let rest = raw;
  let negated = false;
  if (rest.startsWith("not.")) {
    negated = true;
    rest = rest.slice("not.".length);
  }
  const dot = rest.indexOf(".");
  if (dot === -1) {
    // Bare value: PostgREST treats a value without an op prefix as eq.
    return { op: "eq", operand: rest, negated };
  }
  const op = rest.slice(0, dot);
  const operand = rest.slice(dot + 1);
  if (!(FILTER_OPS as readonly string[]).includes(op)) {
    const closest = closestFilterOp(op);
    throw new ApiError(
      `Unknown filter operator '${op}'` +
        (closest ? ` (closest supported: '${closest}')` : "") +
        `; supported: ${FILTER_OPS.join(", ")} — prefix 'not.' negates any of them (e.g. not.eq.5)`,
      400,
      "VALIDATION_ERROR",
    );
  }
  return { op: op as FilterOp, operand, negated };
}

/**
 * Split an fts/plfts operand into literal terms.
 *
 * fts takes a comma-separated AND list (PostgREST's `fts.word1,word2`), plfts
 * takes whitespace-separated words (plainto_tsquery semantics). Terms are
 * literals: tsquery boolean punctuation is rejected by name rather than being
 * reinterpreted as SQL.
 */
function fullTextTerms(op: "fts" | "plfts", operand: string): string[] {
  const parts = op === "fts" ? operand.split(",") : operand.split(/\s+/);
  const terms = parts.map((p) => p.trim()).filter((p) => p.length > 0);
  if (terms.length === 0) {
    throw new ApiError(
      `${op}. filter requires at least one search term (e.g. ${op}.alpha${op === "fts" ? ",beta" : " beta"})`,
      400,
      "VALIDATION_ERROR",
    );
  }
  for (const term of terms) {
    const punctuation = term.match(TSQUERY_SYNTAX);
    if (punctuation) {
      throw new ApiError(
        `${op}. terms are literal words on a JSONL store — boolean tsquery syntax ('${punctuation[0]}' in '${term}') is not interpreted; separate terms with ${op === "fts" ? "commas" : "spaces"} and use 'not.' to negate the filter`,
        400,
        "VALIDATION_ERROR",
      );
    }
  }
  return terms;
}

function escapeRegExp(literal: string): string {
  return literal.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * REST-LIKE-WILDCARD-001 — PostgREST star translation for like/ilike patterns.
 *
 * PostgREST clients write the wildcard as `*` (`?name=like.*wid*`) because a
 * literal `%` is awkward to URL-encode; a pattern written by a PostgREST
 * client used to be taken verbatim by SQL LIKE, where `*` matches nothing.
 * Translation rules, in one place:
 *   - `*`  → SQL `%` (the PostgREST wildcard);
 *   - `%`  → stays `%` (back-compat: the bare SQL form keeps working);
 *   - `_`  → stays `_` (single-character wildcard, as before);
 *   - `\` escapes the character after it: `\*`, `\%`, `\_` and `\\` are the
 *     literal `*`, `%`, `_` and `\`; the predicates carry `ESCAPE '\'` so
 *     DuckDB reads the backslash exactly this way;
 *   - a trailing lone backslash has nothing to escape: it is emitted doubled
 *     (`\\`) so a legacy pattern degrades to a literal backslash instead of a
 *     LIKE escape error.
 */
export function postgrestLikePattern(operand: string): string {
  let pattern = "";
  let escaping = false;
  for (const ch of operand) {
    if (escaping) {
      pattern += `\\${ch}`;
      escaping = false;
    } else if (ch === "\\") {
      escaping = true;
    } else if (ch === "*") {
      pattern += "%";
    } else {
      pattern += ch;
    }
  }
  if (escaping) {
    pattern += "\\\\";
  }
  return pattern;
}

/** SQL builder result: the predicate plus the operands it bound. */
interface Predicate {
  sql: string;
  params: unknown[];
}

/**
 * SQL predicate for ONE non-`in` filter value.
 *
 * Identifier positions come from the declaration; every user value is a bound
 * `?` — including fts patterns, which are built as parameters rather than
 * interpolated into the statement.
 */
function sqlPredicate(
  col: TableColumn,
  op: FilterOp,
  operand: string,
): Predicate {
  const id = compareExpression(col);
  const text = textExpression(col);
  const ph = castPlaceholder(col);
  const bound = (): unknown[] => [
    operand === "null" || operand === ""
      ? null
      : coercePrimitiveOperand(operand, col.type),
  ];
  switch (op) {
    case "eq":
      return { sql: `${id} = ${ph}`, params: bound() };
    case "ne":
    case "neq":
      return { sql: `${id} != ${ph}`, params: bound() };
    case "gt":
      return { sql: `${id} > ${ph}`, params: bound() };
    case "gte":
      return { sql: `${id} >= ${ph}`, params: bound() };
    case "lt":
      return { sql: `${id} < ${ph}`, params: bound() };
    case "lte":
      return { sql: `${id} <= ${ph}`, params: bound() };
    case "like":
    case "ilike": {
      // REST-LIKE-WILDCARD-001: a PostgREST client writes the multi-character
      // wildcard `*` (`?name=like.*wid*`), which SQL LIKE does not understand —
      // taken verbatim it matched zero rows. The pattern is translated here,
      // once, for both the REST route and the MCP `table_select` tool (they
      // share this predicate builder), and read back with the escape character
      // the translation emits.
      //
      // The operand placeholder is VARCHAR, not the column's declared type: the
      // column expression above is already CAST(... AS VARCHAR), so a pattern is
      // text by definition — `?qty=like.*5*` on an int64 column used to bind a
      // `?::BIGINT` placeholder and die on the cast instead of filtering.
      const pattern =
        operand === "null" || operand === "" ? null : postgrestLikePattern(operand);
      const keyword = op === "like" ? "LIKE" : "ILIKE";
      return {
        sql: `${text} ${keyword} ?::VARCHAR ESCAPE '\\'`,
        params: [pattern],
      };
    }
    case "is": {
      const value = operand.toLowerCase();
      if (!IS_OPERANDS.has(value)) {
        throw new ApiError(
          `is. filter accepts null|true|false (PostgREST .is() values), got '${operand}'`,
          400,
          "VALIDATION_ERROR",
        );
      }
      if (value === "null" || value === "unknown") {
        return { sql: `${id} IS NULL`, params: [] };
      }
      return {
        sql: `${id} IS ${value === "true" ? "TRUE" : "FALSE"}`,
        params: [],
      };
    }
    case "isdistinct": {
      // PostgREST: col=isdistinct.value → IS DISTINCT FROM, NULL-safe.
      if (operand === "null" || operand === "") {
        return { sql: `${id} IS NOT NULL`, params: [] };
      }
      return { sql: `${id} IS DISTINCT FROM ${ph}`, params: bound() };
    }
    case "fts":
    case "plfts": {
      const terms = fullTextTerms(op, operand);
      const params: unknown[] = [];
      const predicates = terms.map((term) => {
        // Word-boundary, case-insensitive literal match: no stemmer is
        // configured for a JSONL table, so a term matches whole tokens only
        // (never inside a longer word).
        params.push(`(?i)(?:^|[^a-z0-9])${escapeRegExp(term)}(?:[^a-z0-9]|$)`);
        return `regexp_matches(${text}, ?)`;
      });
      return {
        sql:
          predicates.length === 1
            ? predicates[0]!
            : predicates.map((p) => `(${p})`).join(" AND "),
        params,
      };
    }
    case "in":
      // in. expands to one placeholder per element — buildSelectPlan does it.
      throw new Error("in. filter is expanded by buildSelectPlan");
  }
}

export interface SelectPlan {
  sql: string;
  params: unknown[];
  limit: number;
  offset: number;
  wantCount: boolean;
}

export interface SelectOptions {
  filters?: Record<string, string | string[]>;
  order?: string | string[];
  limit?: unknown;
  offset?: unknown;
  wantCount?: boolean;
  /** Selected declared columns; omitted means the complete declared row. */
  selectedColumns?: string[];
  /**
   * RLS-001: the row-level policy already resolved for this request's
   * principal (`{ column, value }`). It is pushed into the SAME WHERE clause
   * as the caller's filters, so `limit`/`offset` and X-Total-Count count only
   * the rows the policy admits — a post-filter in JS would page across rows
   * the caller may not see.
   */
  rowPolicy?: { column: string; value: string } | undefined;
}

const DEFAULT_LIMIT = 100;
const HARD_LIMIT_CAP = 1000;

function parseLimitOffset(opts: SelectOptions): {
  limit: number;
  offset: number;
} {
  let limit = DEFAULT_LIMIT;
  if (opts.limit !== undefined) {
    const n = Number(opts.limit);
    if (!Number.isInteger(n) || n < 0) {
      throw new ApiError(
        "limit must be a non-negative integer",
        400,
        "VALIDATION_ERROR",
      );
    }
    // Above the hard cap CLAMPS (no error) — PostgREST cap semantics.
    limit = Math.min(n, HARD_LIMIT_CAP);
  }
  let offset = 0;
  if (opts.offset !== undefined) {
    const n = Number(opts.offset);
    if (!Number.isInteger(n) || n < 0) {
      throw new ApiError(
        "offset must be a non-negative integer",
        400,
        "VALIDATION_ERROR",
      );
    }
    offset = n;
  }
  return { limit, offset };
}

/**
 * Build the SELECT plan for a table GET: validated filters, validated
 * order, clamped limit/offset. Every value position is a `?`; every
 * identifier position is declared-schema-sourced.
 */
export function buildSelectPlan(
  declaration: TableDeclaration,
  opts: SelectOptions,
): SelectPlan {
  const { limit, offset } = parseLimitOffset(opts);
  const params: unknown[] = [];
  const whereParts: string[] = [];

  const filters = opts.filters ?? {};
  for (const [rawKey, rawValue] of Object.entries(filters)) {
    // Reserved params that are not column filters.
    if (
      rawKey === "order" ||
      rawKey === "limit" ||
      rawKey === "offset" ||
      rawKey === "count"
    ) {
      continue;
    }
    const col = declaration.columns.find((c) => c.name === rawKey);
    if (!col) {
      throw new ApiError(
        `Unknown filter column '${rawKey}' (table '${declaration.name}' declares: ${declaration.columns.map((c) => c.name).join(", ")})`,
        400,
        "VALIDATION_ERROR",
      );
    }
    const values = Array.isArray(rawValue) ? rawValue : [rawValue];
    for (const value of values) {
      const { op, operand, negated } = parseFilterValue(String(value));
      let predicate: string;
      if (op === "in") {
        if (!operand.startsWith("(") || !operand.endsWith(")")) {
          throw new ApiError(
            `in. filter requires a parenthesized value list: in.(a,b,c)`,
            400,
            "VALIDATION_ERROR",
          );
        }
        const items = operand
          .slice(1, -1)
          .split(",")
          .map((s) => s.trim())
          .filter((s) => s.length > 0)
          .map((s) => unquoteFilterItem(s));
        if (items.length === 0) {
          throw new ApiError(
            "in. filter requires at least one value",
            400,
            "VALIDATION_ERROR",
          );
        }
        // NULLs in an IN list would poison SQL equality semantics — drop them.
        const nonNull = items.filter((v) => v !== null);
        const placeholders = nonNull
          .map(() => `?::${duckType(col.type)}`)
          .join(", ");
        params.push(...nonNull);
        predicate = `${compareExpression(col)} IN (${placeholders.length > 0 ? placeholders : "NULL"})`;
      } else {
        const built = sqlPredicate(col, op, operand);
        params.push(...built.params);
        predicate = built.sql;
      }
      // REST-OPERATORS-001: `not.` negates the whole predicate (PostgREST
      // semantics). NULL rows are excluded by SQL three-valued logic, exactly
      // as `NOT (col = x)` behaves.
      whereParts.push(negated ? `NOT (${predicate})` : predicate);
    }
  }

  // ORDER BY — validated identifiers + fixed ASC/DESC tokens only.
  const orderParts: string[] = [];
  const orderSpec = opts.order;
  if (orderSpec !== undefined) {
    const entries = Array.isArray(orderSpec) ? orderSpec : [orderSpec];
    for (const entry of entries) {
      for (const part of String(entry).split(",")) {
        const trimmed = part.trim();
        if (!trimmed) continue;
        const m = trimmed.match(/^([a-zA-Z_][a-zA-Z0-9_]*)\.(asc|desc)$/);
        if (!m) {
          throw new ApiError(
            `Invalid order clause '${trimmed}' (expected col.asc or col.desc)`,
            400,
            "VALIDATION_ERROR",
          );
        }
        const colName = m[1]!;
        const dir = m[2]!;
        if (!declaration.columns.some((c) => c.name === colName)) {
          throw new ApiError(
            `Unknown order column '${colName}' (table '${declaration.name}' declares: ${declaration.columns.map((c) => c.name).join(", ")})`,
            400,
            "VALIDATION_ERROR",
          );
        }
        orderParts.push(`${quoteIdentifier(colName)} ${dir.toUpperCase()}`);
      }
    }
  }

  // RLS-001: the declared row policy becomes one more equality predicate. A
  // row that does not carry the column (absent / NULL) is excluded by SQL
  // three-valued logic, which is the fail-closed answer a policy wants.
  if (opts.rowPolicy) {
    const policyCol = declaration.columns.find(
      (column) => column.name === opts.rowPolicy!.column,
    );
    if (!policyCol) {
      throw new ApiError(
        `Row policy column '${opts.rowPolicy.column}' is not declared on table '${declaration.name}'`,
        500,
        "TABLE_REGISTRY_ERROR",
      );
    }
    const built = sqlPredicate(policyCol, "eq", opts.rowPolicy.value);
    params.push(...built.params);
    whereParts.push(built.sql);
  }

  const selectedColumns =
    opts.selectedColumns ?? declaration.columns.map((column) => column.name);
  const columnsSql = declaration.columns
    .filter((column) => selectedColumns.includes(column.name))
    .map((c) => selectProjection(c))
    .join(", ");
  // The FROM clause is injected at EXECUTION time (executeSelectPlan) from
  // the files the glob resolves to in that request — plan construction stays
  // filesystem-free and safe for the list route's hot path.
  const fileSql = READ_SOURCE_SENTINEL;
  const whereSql =
    whereParts.length > 0 ? `WHERE ${whereParts.join(" AND ")}` : "";
  const orderSql =
    orderParts.length > 0 ? `ORDER BY ${orderParts.join(", ")}` : "";
  const countSql = `SELECT count(*)::BIGINT AS __total_count FROM ${fileSql} ${whereSql}`;
  const rowsSql =
    `SELECT ${columnsSql} FROM ${fileSql} ${whereSql} ${orderSql} LIMIT ? OFFSET ?`
      .replace(/\s+/g, " ")
      .trim();

  return {
    sql: rowsSql,
    params: [...params, limit, offset],
    limit,
    offset,
    wantCount: opts.wantCount === true,
    countSql,
    countParams: [...params],
  } as SelectPlan & { countSql: string; countParams: unknown[] };
}

/** Unquote a PostgREST in.(...) item (double-quoted values may contain commas). */
function unquoteFilterItem(item: string): string | null {
  if (item.length >= 2 && item.startsWith('"') && item.endsWith('"')) {
    return item.slice(1, -1);
  }
  return item;
}

/** Boolean/text coercion for bare (untyped-by-URL) filter operands. */
function coercePrimitiveOperand(
  operand: string,
  type: TableColumn["type"],
): unknown {
  if (type === "boolean") {
    if (operand === "true") return true;
    if (operand === "false") return false;
  }
  return operand;
}

/** Projection for one declared column (JSON columns come back as text). */
function selectProjection(col: TableColumn): string {
  const id = quoteIdentifier(col.name);
  if (col.type === "json") {
    // The column is already JSON — plain VARCHAR cast yields the exact
    // stored text (to_json would re-encode it as a JSON string).
    return `CASE WHEN ${id} IS NULL THEN NULL ELSE CAST(${id} AS VARCHAR) END AS ${id}`;
  }
  return id;
}

/** The FROM placeholder replaced with the real read_json(...) at execution. */
const READ_SOURCE_SENTINEL = "__TABLE_SOURCE__";

// ---------------------------------------------------------------------------
// DuckDB execution
// ---------------------------------------------------------------------------

function allAsync(
  db: Database,
  sql: string,
  params: unknown[],
): Promise<Record<string, unknown>[]> {
  return new Promise((resolve, reject) => {
    const stmt = db.prepare(sql);
    stmt.all(...params, (err: Error | null, result: unknown) => {
      if (err) reject(err);
      else resolve((result as Record<string, unknown>[]) ?? []);
    });
  });
}

/** Fresh in-memory DuckDB per request-read (singleton-connection crash history). */
async function withTemporaryDb<T>(
  fn: (db: Database) => Promise<T>,
): Promise<T> {
  const db = new Database(":memory:");
  try {
    return await fn(db);
  } finally {
    db.close();
  }
}

export interface SelectResult {
  rows: Record<string, unknown>[];
  totalCount: number | null;
}

/**
 * Execute a SELECT plan on a fresh in-memory DuckDB.
 * `nsDir` locates the table's files for the read_sql's FROM clause.
 */
export async function executeSelectPlan(
  nsDir: string,
  declaration: TableDeclaration,
  plan: SelectPlan,
): Promise<SelectResult> {
  const files = resolveTableFiles(nsDir, declaration);
  const declared = declaredColumnsOf(declaration);
  const { countSql, countParams } = plan as SelectPlan & {
    countSql: string;
    countParams: unknown[];
  };

  return withTemporaryDb(async (db) => {
    let totalCount: number | null = null;
    if (plan.wantCount) {
      if (files.length === 0) {
        totalCount = 0;
      } else {
        const countRead = buildServedReadSqlForFiles(files, declaration);
        const sql = countSql.replace(READ_SOURCE_SENTINEL, () => countRead);
        const rows = await allAsync(db, sql, countParams);
        totalCount = Number(rows[0]?.__total_count ?? 0);
      }
    }

    if (files.length === 0) return { rows: [], totalCount };
    const readSql = buildServedReadSqlForFiles(files, declaration);
    const rows = await allAsync(
      db,
      plan.sql.replace(READ_SOURCE_SENTINEL, () => readSql),
      plan.params,
    );
    return {
      rows: rows.map((r) => {
        const row = deepConvertBigInts(r) as Record<string, unknown>;
        // DB-SUPA-6 compatibility adapter: an absent historical field on a
        // defaulted column reads as its pinned default (never a coercion).
        return declared ? applyDeclaredReadCompat(declared, row) : row;
      }),
      totalCount,
    };
  });
}

/**
 * FROM-clause read_sql for an explicit file list.
 *
 * jsonl-objects → read_json with the DECLARED columns spec, built from the
 * declared types (`auto_detect=false`; the DOGFOOD-010/018/019 SIGABRT class
 * comes from bare auto-inference, so heterogeneous data is handled by declared
 * types + ignore_errors instead).
 *
 * jsonl-positional → each line is a JSON ARRAY. The single column is read as
 * JSON (`columns={'json':'JSON'}, auto_detect=false`) — no auto-detection —
 * and every declared column is projected from its declared ordinal, so the
 * positional HEADER comes from the declaration and never from a data line.
 * Casts are explicit (`try_cast`) per declared type.
 */
export function buildReadSqlForFiles(
  files: DiscoveredFile[],
  declaration: TableDeclaration,
): string {
  const fileList = files.map((f) => `'${f.sqlPath}'`).join(", ");
  if (declaration.format === "jsonl-positional") {
    const projections = declaration.columns
      .map((col, idx) => {
        const id = quoteIdentifier(col.name);
        const element =
          col.declaredType === "json" ||
          (col.declaredType === undefined && col.type === "json")
            ? `json_extract_string(json[${idx}], '$')`
            : `try_cast(json_extract_string(json[${idx}], '$') AS ${readType(col)})`;
        return `${element} AS ${id}`;
      })
      .join(", ");
    return `(SELECT ${projections} FROM read_json([${fileList}], format='newline_delimited', ignore_errors=true, columns={'json':'JSON'}, auto_detect=false))`;
  }
  return `read_json([${fileList}], format='newline_delimited', ignore_errors=true, ${readJsonColumnsSpec(declaration)})`;
}

// ---------------------------------------------------------------------------
// INSERT
// ---------------------------------------------------------------------------

/**
 * Coerce + validate one incoming row against the declaration.
 *
 * For a DB-SUPA-6 `schema.json` declaration the declared types govern and
 * nothing is coerced: `int64` must arrive as a canonical decimal string,
 * timestamps in ISO-8601 with an offset (normalized to canonical UTC),
 * `bytes` with the `base64url:` envelope, `float64` as a finite JSON number,
 * `json` verbatim. Absent values resolve through the pinned null/default
 * compatibility adapter. Legacy declarations keep their historical coercion
 * rules unchanged.
 */
export function coerceRowAgainstDeclaration(
  declaration: TableDeclaration,
  row: unknown,
): Record<string, unknown> {
  const declared = declaredColumnsOf(declaration);
  if (declared) {
    const result = normalizeApiRow(declared, row);
    if (!result.ok)
      throw new ApiError(
        `${result.issues.message} (table '${declaration.name}')`,
        result.issues.status,
        result.issues.code,
      );
    return result.value;
  }
  if (typeof row !== "object" || row === null || Array.isArray(row)) {
    throw new ApiError(
      "Each row must be a JSON object",
      422,
      "UNPROCESSABLE_ENTITY",
    );
  }
  const raw = row as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const col of declaration.columns) {
    const value = raw[col.name];
    if (value === undefined) {
      out[col.name] = null;
      continue;
    }
    out[col.name] = coerceCell(col, value, declaration);
  }
  const unknownKeys = Object.keys(raw).filter(
    (k) => !declaration.columns.some((c) => c.name === k),
  );
  if (unknownKeys.length > 0) {
    throw new ApiError(
      `Unknown column(s) in insert: ${unknownKeys.join(", ")} (table '${declaration.name}' declares: ${declaration.columns.map((c) => c.name).join(", ")})`,
      400,
      "VALIDATION_ERROR",
    );
  }
  return out;
}

function coerceCell(
  col: TableColumn,
  value: unknown,
  declaration: TableDeclaration,
): unknown {
  switch (col.type) {
    case "varchar":
      if (typeof value !== "string") {
        throw typeMismatch(col, value, declaration, "a string");
      }
      return value;
    case "integer":
    case "bigint": {
      if (typeof value !== "number" || !Number.isInteger(value)) {
        throw typeMismatch(col, value, declaration, "an integer number");
      }
      return value;
    }
    case "double": {
      if (typeof value !== "number" || Number.isNaN(value)) {
        throw typeMismatch(col, value, declaration, "a number");
      }
      return value;
    }
    case "boolean": {
      if (typeof value !== "boolean") {
        throw typeMismatch(col, value, declaration, "a boolean");
      }
      return value;
    }
    case "timestamp": {
      if (typeof value !== "string" || Number.isNaN(Date.parse(value))) {
        throw typeMismatch(
          col,
          value,
          declaration,
          "an ISO-8601 timestamp string",
        );
      }
      return value;
    }
    case "json": {
      // Keep the raw JSON VALUE (object/array/primitive) — the row is
      // serialized once at append time, so the file holds a proper nested
      // JSON literal, not a double-encoded string.
      return value;
    }
  }
}

function typeMismatch(
  col: TableColumn,
  value: unknown,
  declaration: TableDeclaration,
  expected: string,
): ApiError {
  return new ApiError(
    `Column '${col.name}' (${col.type}) requires ${expected}, got ${JSON.stringify(value)} in table '${declaration.name}'`,
    422,
    "UNPROCESSABLE_ENTITY",
  );
}

/**
 * Append one or more validated rows to the table's NEWEST matching file
 * (created when none exists — `glob`'s directory + basename pattern are
 * derived by replacing the wildcard segments with the table name).
 * jsonl-positional rows are stored as JSON arrays in declared column
 * order (the routing-namespace storage shape).
 */
export interface AppendOutcome {
  inserted: number;
  /** Durability the append actually achieved (DURABILITY-HONESTY-001). */
  achieved: AchievedWriteMode;
}

/**
 * The exact JSONL line a row is stored as, in this table's declared shape.
 *
 * REST-ATOMICITY-001: one serializer, so a caller that needs the LINE (a
 * transaction envelope's per-action change record hashes it) cannot drift from
 * what the append actually wrote.
 */
export function serializeRowLine(
  declaration: TableDeclaration,
  row: Record<string, unknown>,
): string {
  return declaration.format === "jsonl-positional"
    ? JSON.stringify(declaration.columns.map((c) => row[c.name] ?? null))
    : JSON.stringify(row);
}

export function appendRowsToTable(
  nsDir: string,
  declaration: TableDeclaration,
  rows: Record<string, unknown>[],
  mode: WriteMode = "buffered",
): AppendOutcome {
  const files = resolveTableFiles(nsDir, declaration);
  const target =
    files.length > 0
      ? files[files.length - 1]!.absPath
      : deriveSyntheticFilePath(nsDir, declaration);
  const lines = rows.map((row) => serializeRowLine(declaration, row));
  const achieved = appendJsonlRows(target, lines, mode);
  return { inserted: rows.length, achieved };
}

/** Newest file = append target: the LAST file in the resolved (sorted) list. */
export function deriveSyntheticFilePath(
  nsDir: string,
  declaration: TableDeclaration,
): string {
  const parts = declaration.glob.split("/").filter((p) => p.length > 0);
  const resolved = parts.map((part) =>
    part.includes("*") || part.includes("?")
      ? `${declaration.name}.jsonl`
      : part,
  );
  return path.resolve(nsDir, ...resolved);
}

// ---------------------------------------------------------------------------
// PATCH / DELETE (read-modify-write over the append-log files)
// ---------------------------------------------------------------------------

export interface MutationOutcome {
  /** Rows updated or deleted across all matching files. */
  mutated: number;
  /** Inserted rows (PATCH with no matching row on a pk table upserts). */
  inserted: number;
  /** Durability the rewrite actually achieved (DURABILITY-HONESTY-001). */
  achieved: AchievedWriteMode;
}

/**
 * Shared read-modify-write core for PATCH/DELETE. `op` decides the
 * predicate semantics: "delete" keeps non-matching rows; "patch" replaces
 * matching rows with the merged object (or drops them when the merge is
 * null — an upsert-avoiding no-op only when `upsert` is false and nothing
 * matched, in which case `inserted` counts the appended row).
 */
function rewriteWithPredicate(
  nsDir: string,
  declaration: TableDeclaration,
  matches: (row: Record<string, unknown>) => boolean,
  op: "patch" | "delete",
  patchMerge?: (row: Record<string, unknown>) => Record<string, unknown> | null,
  upsert?: boolean,
  mode: WriteMode = "buffered",
  target?: RowLineLocation | null,
): MutationOutcome {
  const files = target === null ? [] : resolveTableFiles(nsDir, declaration);
  let mutated = 0;
  // Nothing written yet: the achieved mode is still reported (the route uses
  // it for the header) but is only a claim about a write that never happened.
  let achieved: AchievedWriteMode = mode === "buffered" ? "buffered" : "fsync";
  for (const file of files) {
    const lines = fs.readFileSync(file.absPath, "utf-8").split("\n");
    const out: string[] = [];
    for (const [lineIndex, line] of lines.entries()) {
      if (!line.trim()) continue;
      if (
        target != null &&
        (file.absPath !== target.filePath || lineIndex !== target.lineIndex)
      ) {
        out.push(line);
        continue;
      }
      let parsed: unknown;
      try {
        parsed = JSON.parse(line);
      } catch {
        out.push(line);
        continue;
      }
      if (
        typeof parsed !== "object" ||
        parsed === null ||
        Array.isArray(parsed)
      ) {
        out.push(line);
        continue;
      }
      const obj = parsed as Record<string, unknown>;
      if (!matches(obj)) {
        out.push(line);
        continue;
      }
      if (op === "delete") {
        mutated += 1; // row dropped — write nothing
        continue;
      }
      const merged = patchMerge!(obj);
      if (merged === null) {
        mutated += 1; // merge declined — row dropped (unreachable for current callers)
        continue;
      }
      out.push(
        declaration.format === "jsonl-positional"
          ? JSON.stringify(
              declaration.columns.map((c) => merged[c.name] ?? null),
            )
          : JSON.stringify(merged),
      );
      mutated += 1;
    }
    // DURABILITY-HONESTY-001: the rewrite is a data-file write like any other
    // and now honours the namespace mode (temp-file fdatasync + directory
    // fsync after the rename in fsync/direct namespaces).
    achieved = rewriteTextDurable(
      file.absPath,
      out.length > 0 ? out.join("\n") + "\n" : "",
      mode,
    );
  }
  let inserted = 0;
  if (op === "patch" && mutated === 0 && upsert === true) {
    // No row matched: append the patch as a new row (PostgREST upsert
    // semantics are NOT used by default — routes decide).
    const body = patchMerge?.({}) ?? {};
    const appended = appendRowsToTable(nsDir, declaration, [body], mode);
    achieved = appended.achieved;
    inserted = 1;
  }
  return { mutated, inserted, achieved };
}

/**
 * Read the row a PATCH/DELETE targets. Exact current.jsonl declarations use
 * the newest stored primary-key version; other declarations retain their
 * historical first match in resolved file order. The row is returned in API
 * row shape (an object keyed by column name — a `jsonl-positional` stored
 * array is projected through the declared column order). `null` when nothing
 * matches.
 *
 * DB-SUPA-2: PATCH validates the MERGED row (this row + the request body), so
 * a partial patch stays legal while every declared constraint is still enforced
 * against the row the patch would produce.
 */
export function findRowByPk(
  nsDir: string,
  declaration: TableDeclaration,
  pkCol: TableColumn,
  pkValue: string,
): Record<string, unknown> | null {
  const cmp = pkCompareValue(pkCol, pkValue);
  const newestFirst = foldsCurrentPartitions(declaration);
  const files = resolveTableFiles(nsDir, declaration);
  if (newestFirst) files.reverse();
  for (const file of files) {
    let content: string;
    try {
      content = fs.readFileSync(file.absPath, "utf-8");
    } catch {
      continue;
    }
    const lines = content.split("\n");
    if (newestFirst) lines.reverse();
    for (const line of lines) {
      if (!line.trim()) continue;
      let parsed: unknown;
      try {
        parsed = JSON.parse(line);
      } catch {
        continue;
      }
      const row =
        declaration.format === "jsonl-positional" && Array.isArray(parsed)
          ? Object.fromEntries(
              declaration.columns.map((column, index) => [
                column.name,
                (parsed as unknown[])[index] ?? null,
              ]),
            )
          : parsed;
      if (typeof row !== "object" || row === null || Array.isArray(row))
        continue;
      const record = row as Record<string, unknown>;
      if (cmp(record[pkCol.name])) return record;
    }
  }
  return null;
}

/**
 * REST-PK-UNIQUENESS-001 AC3: how many PHYSICAL rows a `pk=eq.<v>` predicate
 * matches. Versioned (current.jsonl) declarations fold every image into ONE
 * logical row, so they are never ambiguous here; ambiguity is only possible
 * in legacy tables whose data predates the duplicate-PK admission gate
 * (AC1), where a rewrite-every-match PATCH/DELETE could fan out.
 */
export function countAmbiguousPkMatches(
  nsDir: string,
  declaration: TableDeclaration,
  pkCol: TableColumn,
  pkValue: string,
): number {
  if (foldsCurrentPartitions(declaration)) return 1;
  const cmp = pkCompareValue(pkCol, pkValue);
  let matches = 0;
  for (const file of resolveTableFiles(nsDir, declaration)) {
    let content: string;
    try {
      content = fs.readFileSync(file.absPath, "utf-8");
    } catch {
      continue;
    }
    for (const line of content.split("\n")) {
      if (!line.trim()) continue;
      let parsed: unknown;
      try {
        parsed = JSON.parse(line);
      } catch {
        continue;
      }
      const row =
        declaration.format === "jsonl-positional" && Array.isArray(parsed)
          ? Object.fromEntries(
              declaration.columns.map((column, index) => [
                column.name,
                (parsed as unknown[])[index] ?? null,
              ]),
            )
          : parsed;
      if (typeof row !== "object" || row === null || Array.isArray(row))
        continue;
      if (cmp((row as Record<string, unknown>)[pkCol.name])) matches += 1;
    }
  }
  return matches;
}

/**
 * Where a row physically lives: the file that carries it, the exact
 * serialized line (no trailing newline) and the row in API shape.
 *
 * DB-SUPA-2/5: the accepted-mutation change record needs the exact bytes the
 * mutation produced (or removed) so `contentHash` resolves against the
 * committed data file. Reconstructing the line from the row object would
 * depend on key order; reading it back from disk does not.
 */
export interface RowLineLocation {
  /** Absolute path of the JSONL file that carries the row. */
  filePath: string;
  /** Zero-based physical line index within that JSONL file. */
  lineIndex: number;
  /** Serialized line exactly as stored (compact JSON, no newline). */
  line: string;
  /** Row image in API shape (object keyed by column name). */
  row: Record<string, unknown>;
}

/**
 * Locate the newest matching primary-key row for an exact current.jsonl
 * declaration (or the first match for other declarations), returning its file
 * path, its exact on-disk line, and its API-shaped row image. `null` when no
 * file carries a match.
 *
 * This is the read used to build a change record after a PATCH (post-state) or
 * before a DELETE (pre-state); it shares `findRowByPk`'s version-selection
 * semantics so the audited row is the same row the mutation targeted.
 */
export function findRowLineByPk(
  nsDir: string,
  declaration: TableDeclaration,
  pkCol: TableColumn,
  pkValue: string,
): RowLineLocation | null {
  const cmp = pkCompareValue(pkCol, pkValue);
  const newestFirst = foldsCurrentPartitions(declaration);
  const files = resolveTableFiles(nsDir, declaration);
  if (newestFirst) files.reverse();
  for (const file of files) {
    let content: string;
    try {
      content = fs.readFileSync(file.absPath, "utf-8");
    } catch {
      continue;
    }
    const lines = content
      .split("\n")
      .map((line, lineIndex) => ({ line, lineIndex }));
    if (newestFirst) lines.reverse();
    for (const { line, lineIndex } of lines) {
      if (!line.trim()) continue;
      let parsed: unknown;
      try {
        parsed = JSON.parse(line);
      } catch {
        continue;
      }
      const row =
        declaration.format === "jsonl-positional" && Array.isArray(parsed)
          ? Object.fromEntries(
              declaration.columns.map((column, index) => [
                column.name,
                (parsed as unknown[])[index] ?? null,
              ]),
            )
          : parsed;
      if (typeof row !== "object" || row === null || Array.isArray(row))
        continue;
      const record = row as Record<string, unknown>;
      if (cmp(record[pkCol.name]))
        return { filePath: file.absPath, lineIndex, line, row: record };
    }
  }
  return null;
}

/**
 * PATCH by declared primary key. `pkValue` is the raw operand string from
 * the `pk=eq.<v>` filter. An exact current.jsonl declaration updates only the
 * newest physical image (one logical row); other declarations retain their
 * historical rewrite-every-match behavior. When nothing matched and the
 * caller passes `upsertBody`, the body is appended as a new row instead.
 *
 * DB-SUPA-2: the audit record for an accepted mutation is appended by the
 * route through the namespace writer (`NamespaceWriter.enqueueAudit`) — this
 * layer stays a pure read-modify-write over the table's JSONL files.
 */
export function patchRowsByPk(
  nsDir: string,
  declaration: TableDeclaration,
  pkCol: TableColumn,
  pkValue: string,
  body: Record<string, unknown>,
  opts: { upsertBody?: Record<string, unknown>; mode?: WriteMode } = {},
): MutationOutcome {
  const cmp = pkCompareValue(pkCol, pkValue);
  const target = foldsCurrentPartitions(declaration)
    ? findRowLineByPk(nsDir, declaration, pkCol, pkValue)
    : undefined;
  const outcome = rewriteWithPredicate(
    nsDir,
    declaration,
    (row) => cmp(row[pkCol.name]),
    "patch",
    (row) => {
      const merged: Record<string, unknown> = { ...row, ...body };
      return merged;
    },
    opts.upsertBody !== undefined,
    opts.mode ?? "buffered",
    target,
  );

  if (outcome.mutated === 0 && opts.upsertBody !== undefined) {
    const appended = appendRowsToTable(
      nsDir,
      declaration,
      [coerceRowAgainstDeclaration(declaration, opts.upsertBody)],
      opts.mode ?? "buffered",
    );
    outcome.inserted = 1;
    outcome.achieved = appended.achieved;
  }
  return outcome;
}

/**
 * DELETE by declared primary key. Returns the number of logical rows removed.
 * A versioned current.jsonl table drops every shadowed physical image too;
 * deleting only the newest would make an older image visible again.
 *
 * DB-SUPA-2: the audit record for an accepted mutation is appended by the
 * route through the namespace writer (`NamespaceWriter.enqueueAudit`).
 */
export function deleteRowsByPk(
  nsDir: string,
  declaration: TableDeclaration,
  pkCol: TableColumn,
  pkValue: string,
  mode: WriteMode = "buffered",
): MutationOutcome {
  const cmp = pkCompareValue(pkCol, pkValue);
  const outcome = rewriteWithPredicate(
    nsDir,
    declaration,
    (row) => cmp(row[pkCol.name]),
    "delete",
    undefined,
    undefined,
    mode,
  );
  if (foldsCurrentPartitions(declaration) && outcome.mutated > 0) {
    outcome.mutated = 1;
  }
  return outcome;
}

/** Build an in-memory row-value comparator for a pk operand string. */
function pkCompareValue(
  col: TableColumn,
  operand: string,
): (cell: unknown) => boolean {
  const decoded =
    operand === "null" || operand === ""
      ? null
      : coercePrimitiveOperand(operand, col.type);
  return (cell: unknown) => {
    if (cell === null || cell === undefined) return decoded === null;
    return String(cell) === String(decoded);
  };
}
