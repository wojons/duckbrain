/**
 * DB-5 declared-schema adoption — census, adoption, cutoff, startup probe.
 *
 * A live census (2026-11-08) measured ZERO `schema.json` declarations against
 * 949 legacy `tables/<table>.table.json` declarations: every declared-table
 * feature (DB-SUPA-6 schema documents, DDL evolution, declared relations)
 * sits on a code path no namespace uses. This module makes adoption real:
 *
 *   - `censusSchemaAdoption()` — READ-ONLY per-namespace report: schema.json
 *     declaration count, legacy declaration count, write volume (data rows +
 *     last write day), and the top write-volume namespaces with their
 *     declaration status.
 *   - `adoptNamespaceTables()` — converts a namespace's legacy declarations
 *     into `schema.json` through the SAME fenced, validated, journaled,
 *     real-loader-proven write path `duckbrain tables declare` uses
 *     (`declareIntoSchemaJson`), then RENAMES (never deletes) the legacy
 *     declaration files to `<name>.table.json.adopted` so the schema.json
 *     declaration becomes authoritative without destroying any bytes.
 *     Idempotent: a re-run finds nothing left to convert and succeeds.
 *   - `assertSchemaAdoptionCutoff()` — the owner-set cutoff knob: when
 *     `schemaAdoption.cutoff` (config file or DUCKBRAIN_SCHEMA_ADOPTION_CUTOFF)
 *     is set, writes to tables still NOT declared in schema.json after the
 *     cutoff are refused. Unset (the default) = zero behavior change.
 *   - `warnUndeclaredWrites()` — the HTTP-startup probe: prints a WARNING
 *     listing namespaces receiving writes without a schema.json declaration.
 *     WARN only — never refuses, never fails startup.
 */

import fs from "fs";
import path from "path";
import { getConfig, type DuckBrainConfig } from "../config/index";
import { ApiError } from "../http/middleware/errorHandler";
import {
  invalidateTableRegistry,
  type TableDeclaration,
} from "../schema/table-registry";
import {
  SCHEMA_FILE_NAME,
  resolveNamespacesRoot,
} from "../serialization/schemaRegistry";
import {
  emptySchemaDocument,
  schemaDocumentProblems,
  type SchemaDocument,
  type SchemaTable,
  type TablePolicy,
} from "../serialization/schemaJson";
import type { DeclaredColumnType } from "../serialization/schemaTypes";
import { declareIntoSchemaJson } from "./declare";
import { censusOnDiskNamespaces } from "../namespaces/census";

/** Directories that are namespace internals, never data. */
const SKIP_DIRS = new Set([
  ".git",
  ".embeddings",
  ".duckbrain-ddl",
  "node_modules",
]);

/**
 * Legacy DuckDB column type -> DB-SUPA-6 declared type. Mirrors the
 * `CLI_TYPE_TO_DECLARED` alias table in src/tables/declare.ts so an adopted
 * table and a freshly declared one interpret rows identically. NOTE: legacy
 * `integer` adopts as declared float64 and `bigint` as canonical int64
 * (base-10 strings) — exactly what `duckbrain tables declare` documents for
 * the same type names.
 */
const LEGACY_TYPE_TO_DECLARED: Record<string, DeclaredColumnType> = {
  varchar: "string",
  integer: "float64",
  bigint: "int64",
  double: "float64",
  boolean: "boolean",
  timestamp: "timestamp",
  json: "json",
};

export class TableAdoptionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TableAdoptionError";
  }
}

// ---------------------------------------------------------------------------
// Census (read-only)
// ---------------------------------------------------------------------------

export interface SchemaAdoptionNamespaceRow {
  ns: string;
  /** True when a schema.json file exists in the namespace. */
  schemaPresent: boolean;
  /** Number of tables declared in schema.json (0 when absent/invalid). */
  schemaTableCount: number;
  /** Parse/validation problem with schema.json, when it cannot be counted. */
  schemaInvalid: string | null;
  /** Number of legacy `tables/<name>.table.json` declarations. */
  legacyTableCount: number;
  legacyTableNames: string[];
  /** Non-empty JSONL data rows in the namespace (its write volume). */
  dataRows: number;
  /** Number of JSONL data files counted. */
  dataFiles: number;
  /** mtime of the most recently written data file (ISO-8601), or null. */
  lastWriteAt: string | null;
  /** YYYY-MM-DD of `lastWriteAt` (the "write day"), or null. */
  lastWriteDay: string | null;
  /** Which declaration shape covers this namespace's tables. */
  declarationStatus: "schema.json" | "legacy" | "none";
}

export interface SchemaAdoptionCensus {
  root: string;
  namespaceCount: number;
  /** Sorted by dataRows descending (write volume). */
  namespaces: SchemaAdoptionNamespaceRow[];
  totals: {
    schemaTableCount: number;
    legacyTableCount: number;
    dataRows: number;
  };
  /** The top-3 write-volume namespaces (with declaration status). */
  topWriteVolume: SchemaAdoptionNamespaceRow[];
}

interface SchemaSummary {
  present: boolean;
  tableCount: number;
  invalid: string | null;
}

/** Read-only schema.json summary; a parse failure is reported, never thrown. */
function readSchemaSummary(nsDir: string): SchemaSummary {
  const file = path.join(nsDir, SCHEMA_FILE_NAME);
  let text: string;
  try {
    text = fs.readFileSync(file, "utf-8");
  } catch {
    return { present: false, tableCount: 0, invalid: null };
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    return {
      present: true,
      tableCount: 0,
      invalid: `unparseable JSON: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
  const tables =
    typeof raw === "object" && raw !== null
      ? (raw as Record<string, unknown>).tables
      : undefined;
  if (typeof tables !== "object" || tables === null || Array.isArray(tables)) {
    return {
      present: true,
      tableCount: 0,
      invalid: "document has no 'tables' object",
    };
  }
  return {
    present: true,
    tableCount: Object.keys(tables as Record<string, unknown>).length,
    invalid: null,
  };
}

function readLegacyTables(nsDir: string): string[] {
  const tablesDir = path.join(nsDir, "tables");
  let entries: string[];
  try {
    entries = fs.readdirSync(tablesDir);
  } catch {
    return [];
  }
  return entries
    .filter((entry) => entry.endsWith(".table.json"))
    .sort();
}

/** Count non-empty JSONL lines + latest data mtime under a namespace dir. */
function scanWriteVolume(nsDir: string): {
  dataRows: number;
  dataFiles: number;
  lastWriteAt: string | null;
} {
  let dataRows = 0;
  let dataFiles = 0;
  let lastMs = 0;
  const walk = (dir: string): void => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name)) walk(fullPath);
        continue;
      }
      if (!entry.isFile() || !entry.name.endsWith(".jsonl")) continue;
      let stat: fs.Stats;
      let text: string;
      try {
        stat = fs.statSync(fullPath);
        text = fs.readFileSync(fullPath, "utf-8");
      } catch {
        continue;
      }
      dataFiles += 1;
      dataRows += text
        .split("\n")
        .filter((line) => line.trim().length > 0).length;
      if (stat.mtimeMs > lastMs) lastMs = stat.mtimeMs;
    }
  };
  walk(nsDir);
  return {
    dataRows,
    dataFiles,
    lastWriteAt: lastMs > 0 ? new Date(lastMs).toISOString() : null,
  };
}

/**
 * READ-ONLY census of schema adoption over a namespaces root. Honors the
 * standard root resolution (DUCKBRAIN_NAMESPACES_PATH / config
 * namespacesPath); `rootOverride` lets the command run against a COPY of the
 * live data without touching it.
 */
export function censusSchemaAdoption(
  rootOverride?: string,
): SchemaAdoptionCensus {
  const root = resolveNamespacesRoot(rootOverride);
  const rows: SchemaAdoptionNamespaceRow[] = [];
  for (const [ns, nsDir] of censusOnDiskNamespaces(root)) {
    const schema = readSchemaSummary(nsDir);
    const legacyNames = readLegacyTables(nsDir);
    const volume = scanWriteVolume(nsDir);
    rows.push({
      ns,
      schemaPresent: schema.present,
      schemaTableCount: schema.tableCount,
      schemaInvalid: schema.invalid,
      legacyTableCount: legacyNames.length,
      legacyTableNames: legacyNames.map(
        (name) => name.replace(/\.table\.json$/, ""),
      ),
      dataRows: volume.dataRows,
      dataFiles: volume.dataFiles,
      lastWriteAt: volume.lastWriteAt,
      lastWriteDay:
        volume.lastWriteAt === null
          ? null
          : volume.lastWriteAt.slice(0, 10),
      declarationStatus:
        schema.tableCount > 0
          ? "schema.json"
          : legacyNames.length > 0
            ? "legacy"
            : "none",
    });
  }
  rows.sort((a, b) => b.dataRows - a.dataRows || a.ns.localeCompare(b.ns));
  return {
    root,
    namespaceCount: rows.length,
    namespaces: rows,
    totals: {
      schemaTableCount: rows.reduce((sum, row) => sum + row.schemaTableCount, 0),
      legacyTableCount: rows.reduce((sum, row) => sum + row.legacyTableCount, 0),
      dataRows: rows.reduce((sum, row) => sum + row.dataRows, 0),
    },
    topWriteVolume: rows.slice(0, 3),
  };
}

// ---------------------------------------------------------------------------
// Adoption (legacy .table.json -> schema.json)
// ---------------------------------------------------------------------------

export interface AdoptedTable {
  table: string;
  /** The legacy declaration file that was converted. */
  from: string;
  /** The schema.json storage path the table's data now lives behind. */
  storagePath: string;
}

export interface AdoptNamespaceResult {
  ns: string;
  schemaPath: string;
  /** Tables whose declaration now lives in schema.json. */
  adopted: AdoptedTable[];
  /** Legacy declaration files renamed to `<name>.table.json.adopted`. */
  renamed: string[];
  /** True when nothing needed converting (idempotent re-run). */
  alreadyAdopted: boolean;
}

interface RawLegacyDeclaration {
  file: string;
  name: string;
  format: string;
  columns: Array<{ name: string; type: string }>;
  primary: string | null;
  glob: string;
  policy?: unknown;
}

function readRawLegacyDeclarations(nsDir: string): RawLegacyDeclaration[] {
  const tablesDir = path.join(nsDir, "tables");
  let entries: string[];
  try {
    entries = fs.readdirSync(tablesDir);
  } catch {
    return [];
  }
  const declarations: RawLegacyDeclaration[] = [];
  for (const entry of entries.sort()) {
    if (!entry.endsWith(".table.json")) continue;
    const file = path.join(tablesDir, entry);
    let raw: unknown;
    try {
      raw = JSON.parse(fs.readFileSync(file, "utf-8"));
    } catch (error) {
      throw new TableAdoptionError(
        `cannot adopt namespace: legacy declaration ${entry} is unparseable: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
    const record = raw as Record<string, unknown>;
    const name = record.name;
    if (typeof name !== "string" || name !== entry.replace(/\.table\.json$/, "")) {
      throw new TableAdoptionError(
        `cannot adopt namespace: legacy declaration ${entry} has a missing or mismatched 'name'`,
      );
    }
    const format = record.format;
    if (format !== "jsonl-objects" && format !== "jsonl-positional") {
      throw new TableAdoptionError(
        `cannot adopt namespace: legacy declaration ${entry} has unsupported format '${String(format)}'`,
      );
    }
    const columns = record.columns;
    if (!Array.isArray(columns) || columns.length === 0) {
      throw new TableAdoptionError(
        `cannot adopt namespace: legacy declaration ${entry} has no columns`,
      );
    }
    const glob = record.glob;
    if (typeof glob !== "string" || glob.length === 0) {
      throw new TableAdoptionError(
        `cannot adopt namespace: legacy declaration ${entry} has no glob`,
      );
    }
    declarations.push({
      file,
      name,
      format,
      glob,
      primary:
        typeof record.primary === "string" ? (record.primary as string) : null,
      columns: columns.map((column) => {
        const col = column as Record<string, unknown>;
        return {
          name: String(col.name),
          type: String(col.type),
        };
      }),
      policy: record.policy,
    });
  }
  return declarations;
}

/** Convert one raw legacy declaration to a DB-SUPA-6 schema table. */
function candidateFromLegacy(
  legacy: RawLegacyDeclaration,
): SchemaTable {
  if (legacy.primary === null) {
    throw new TableAdoptionError(
      `legacy table '${legacy.name}' has no primary key; schema.json declarations require a non-empty keyColumns — declare it explicitly with \`duckbrain tables declare\` instead`,
    );
  }
  const columns = legacy.columns.map((column) => {
    const declared = LEGACY_TYPE_TO_DECLARED[column.type];
    if (declared === undefined) {
      throw new TableAdoptionError(
        `legacy table '${legacy.name}' column '${column.name}' has unsupported type '${column.type}' (expected one of ${Object.keys(LEGACY_TYPE_TO_DECLARED).join("|")})`,
      );
    }
    return {
      name: column.name,
      type: declared,
      nullable: column.name !== legacy.primary,
    };
  });
  return {
    schemaVersion: 1,
    storage: { path: legacy.glob },
    rowShape:
      legacy.format === "jsonl-positional" ? ("positional" as const) : ("object" as const),
    keyColumns: [legacy.primary],
    columns,
    ...(legacy.policy !== undefined
      ? { policy: legacy.policy as TablePolicy }
      : {}),
  };
}

/**
 * Adopt every legacy `tables/<table>.table.json` declaration in a namespace
 * into `schema.json`, through the SAME fenced + validated + journaled +
 * real-loader-proven write path as `duckbrain tables declare`. After the
 * schema document is proven loadable, each legacy declaration file is
 * RENAMED (never deleted) to `<name>.table.json.adopted` so the schema.json
 * declaration becomes authoritative — a rollback restore, not data
 * destruction. All-or-nothing: any refusal (no primary key, unknown column
 * type, conflicting existing declaration) aborts before ANY legacy file is
 * renamed. Idempotent: a namespace with no legacy declarations succeeds as a
 * no-op, and a re-run over an already-merged declaration is an identical
 * re-declare.
 *
 * @param opts.dryRun - compute and validate the plan WITHOUT writing.
 */
export async function adoptNamespaceTables(
  ns: string,
  opts: { rootOverride?: string; dryRun?: boolean } = {},
): Promise<AdoptNamespaceResult> {
  const root = resolveNamespacesRoot(opts.rootOverride);
  const nsDir = path.join(root, ns);
  if (!fs.existsSync(nsDir)) {
    throw new TableAdoptionError(`namespace '${ns}' does not exist under ${root}`);
  }
  const legacy = readRawLegacyDeclarations(nsDir);
  const schemaPath = path.join(nsDir, SCHEMA_FILE_NAME);

  if (legacy.length === 0) {
    // Idempotent no-op — but an INVALID schema.json still refuses, because
    // "nothing to adopt" over a broken document would silently report health.
    const summary = readSchemaSummary(nsDir);
    if (summary.invalid !== null) {
      throw new TableAdoptionError(
        `namespace '${ns}' has an invalid ${SCHEMA_FILE_NAME} (${summary.invalid}) — fix or remove it before adopting`,
      );
    }
    return {
      ns,
      schemaPath,
      adopted: [],
      renamed: [],
      alreadyAdopted: true,
    };
  }

  const candidates = legacy.map((declaration) => ({
    declaration,
    candidate: candidateFromLegacy(declaration),
  }));

  // Validate the FULL merged document before writing anything: every
  // conversion problem surfaces here, before any declare runs.
  let existingText: string | null = null;
  try {
    existingText = fs.readFileSync(schemaPath, "utf-8");
  } catch {
    existingText = null;
  }
  let existingDocument: SchemaDocument = emptySchemaDocument();
  if (existingText !== null) {
    try {
      existingDocument = JSON.parse(existingText) as SchemaDocument;
    } catch (error) {
      throw new TableAdoptionError(
        `namespace '${ns}' has an unparseable ${SCHEMA_FILE_NAME}: ${
          error instanceof Error ? error.message : String(error)
        } — refusing to merge into it`,
      );
    }
  }
  const mergedTables: Record<string, SchemaTable> = {
    ...existingDocument.tables,
  };
  for (const { declaration, candidate } of candidates) {
    mergedTables[declaration.name] = candidate;
  }
  const problems = schemaDocumentProblems({
    ...existingDocument,
    tables: mergedTables,
  });
  if (problems.length > 0) {
    throw new TableAdoptionError(
      `the resulting ${SCHEMA_FILE_NAME} for namespace '${ns}' would be invalid: ${problems.join("; ")}`,
    );
  }

  if (opts.dryRun === true) {
    return {
      ns,
      schemaPath,
      adopted: candidates.map(({ declaration, candidate }) => ({
        table: declaration.name,
        from: declaration.file,
        storagePath: candidate.storage.path,
      })),
      renamed: [],
      alreadyAdopted: false,
    };
  }

  // Declare every table through the production path. Identical re-declares
  // are idempotent; a DIFFERENT existing contract refuses (no --force here —
  // adoption must never silently reshape a live table).
  for (const { declaration, candidate } of candidates) {
    await declareIntoSchemaJson({
      ns,
      nsDir,
      root,
      table: declaration.name,
      candidate,
      force: false,
    });
  }

  // Now retire the legacy declarations so schema.json is authoritative
  // (listTables lets legacy win on a name conflict — keeping the file would
  // leave the table on the legacy path). RENAME, never delete. Any failure
  // rolls the whole namespace back: prior schema text restored, renamed
  // files renamed back.
  const renamed: string[] = [];
  try {
    for (const { declaration } of candidates) {
      const adoptedPath = `${declaration.file}.adopted`;
      fs.renameSync(declaration.file, adoptedPath);
      renamed.push(adoptedPath);
    }
  } catch (error) {
    try {
      if (existingText !== null) fs.writeFileSync(schemaPath, existingText);
      else fs.unlinkSync(schemaPath);
    } catch {
      // best effort — the declare path already journals its own rollback
    }
    for (const adoptedPath of renamed) {
      try {
        fs.renameSync(adoptedPath, adoptedPath.replace(/\.adopted$/, ""));
      } catch {
        // best effort
      }
    }
    invalidateTableRegistry(ns);
    throw new TableAdoptionError(
      `adoption of namespace '${ns}' rolled back: legacy declaration rename failed: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
  }

  // Drop every in-process cache so the next read in ANY surface sees the
  // adopted state (legacy files are gone; schema.json is authoritative).
  invalidateTableRegistry(ns);

  return {
    ns,
    schemaPath,
    adopted: candidates.map(({ declaration, candidate }) => ({
      table: declaration.name,
      from: declaration.file,
      storagePath: candidate.storage.path,
    })),
    renamed,
    alreadyAdopted: false,
  };
}

// ---------------------------------------------------------------------------
// Owner-set cutoff
// ---------------------------------------------------------------------------

/** The effective schema-adoption cutoff (ISO-8601), or null when unset. */
export function resolveSchemaAdoptionCutoff(
  config?: DuckBrainConfig,
): string | null {
  const cfg = config ?? getConfig(".");
  return cfg.schemaAdoption?.cutoff ?? null;
}

/**
 * The cutoff gate for a table WRITE. Refuses (403 SCHEMA_ADOPTION_CUTOFF)
 * when an owner-set cutoff has passed and the table is still NOT declared in
 * schema.json. Unset cutoff or a schema.json-declared table = no-op.
 *
 * @param declaration - the resolved table declaration (its `source` decides).
 */
export function assertSchemaAdoptionCutoff(
  ns: string,
  table: string,
  declaration: Pick<TableDeclaration, "source" | "name">,
): void {
  const cutoff = resolveSchemaAdoptionCutoff();
  if (cutoff === null) return;
  if (declaration.source === "schema.json") return;
  const cutoffMs = Date.parse(cutoff);
  if (Number.isNaN(cutoffMs)) {
    // Config-load validation (zod refine + env override) makes this
    // unreachable through normal startup; fail loud rather than enforce a
    // garbage boundary.
    throw new ApiError(
      `Invalid schemaAdoption.cutoff '${cutoff}' — must be an ISO-8601 timestamp`,
      500,
      "CONFIG_ERROR",
    );
  }
  if (Date.now() < cutoffMs) return;
  throw new ApiError(
    `Write refused: table '${table}' in namespace '${ns}' is not declared in ${SCHEMA_FILE_NAME} ` +
      `(declaration source: '${declaration.source ?? "none"}') and the schema-adoption cutoff ${cutoff} has passed. ` +
      `Declare it with \`duckbrain tables adopt ${ns}\` (or \`duckbrain tables declare\`) and retry.`,
    403,
    "SCHEMA_ADOPTION_CUTOFF",
  );
}

// ---------------------------------------------------------------------------
// Startup probe (WARN only)
// ---------------------------------------------------------------------------

/**
 * One line per namespace that receives writes WITHOUT a schema.json
 * declaration. Namespaces already declared in schema.json (adopted) are
 * never listed; namespaces with no write volume are never listed.
 */
export function probeUndeclaredWrites(rootOverride?: string): string[] {
  const census = censusSchemaAdoption(rootOverride);
  const lines: string[] = [];
  for (const row of census.namespaces) {
    if (row.dataRows === 0) continue;
    if (row.schemaPresent && row.schemaTableCount > 0) continue;
    lines.push(
      `namespace '${row.ns}': ${row.dataRows} data row(s), last write ${row.lastWriteDay ?? "unknown"}, ` +
        `${row.schemaPresent ? "INVALID" : "no"} schema.json, ${row.legacyTableCount} legacy .table.json declaration(s)` +
        (row.legacyTableNames.length > 0
          ? ` (${row.legacyTableNames.join(", ")})`
          : ""),
    );
  }
  return lines;
}

/**
 * The HTTP-startup probe. WARN ONLY: prints to stderr and never throws —
 * a census failure must never delay or break a server bind.
 */
export function warnUndeclaredWrites(rootOverride?: string): void {
  try {
    const lines = probeUndeclaredWrites(rootOverride);
    if (lines.length === 0) return;
    console.error(
      `[duckbrain] WARNING: schema adoption: ${lines.length} namespace(s) receive writes without a schema.json declaration:`,
    );
    for (const line of lines) {
      console.error(`[duckbrain] WARNING:   ${line}`);
    }
    console.error(
      "[duckbrain] WARNING: run `duckbrain tables census` for the full report and `duckbrain tables adopt <ns>` to declare a namespace (writes keep working; nothing is refused unless an owner sets schemaAdoption.cutoff).",
    );
  } catch {
    // The probe is best-effort by contract.
  }
}
