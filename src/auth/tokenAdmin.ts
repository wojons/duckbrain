/**
 * AUTH-TOKEN-MINT-001 — the mint / list / revoke contract for DuckBrain API
 * tokens.
 *
 * Before this module the only way to create a least-privilege principal was the
 * `duckbrain token` verb, which wrote `roles` + `namespaces` and nothing else;
 * `tableGrants`, `expiresAt` and the SQL policy existed in the STORE schema and
 * were enforced by `src/auth/roles.ts` + `src/auth/middleware.ts`, but no
 * surface could write them, so the shipped demo (`examples/taskboard/start.sh`)
 * hand-wrote `auth.json`. That is the defect this module closes.
 *
 * One implementation, three doors:
 *
 *   - CLI:   `duckbrain token create|list|revoke` (src/cli/human.ts)
 *   - HTTP:  `POST|GET /api/admin/tokens`, `DELETE /api/admin/tokens/:name`
 *   - MCP:   `token_create` / `token_list` / `token_revoke`
 *
 * All three build the entry with `buildApiKeyEntry` and write it with
 * `writeAuthStoreFile` (or `FileAuthStore.upsertApiKey`, which is the same
 * validated atomic write plus a live snapshot swap), so a token minted on any
 * surface is byte-identical in the store and is enforced by the same grant code.
 *
 * Secret handling: the plaintext token is generated here, hashed with
 * `hashApiKey`, stored ONLY as `keyHash`, and returned to the caller exactly
 * once in the mint result. Nothing in this module can read a secret back.
 */

import crypto from "crypto";
import fs from "fs";
import path from "path";

import { resolveNamespacesPath } from "../config/index";
import { listTables } from "../schema/table-registry";
import { listDeclaredTables } from "../serialization/schemaRegistry";
import type { Role, TableGrant, PrincipalSqlPolicy } from "./roles";
import {
  AuthStoreSchema,
  emptyAuthStore,
  hashApiKey,
  writeAuthStoreFile,
  type ApiKeyEntry,
  type AuthStore,
  type HashedApiKeyEntry,
} from "./storeSchema";

/** Roles the store schema accepts; kept in sync with `RoleSchema`. */
export const TOKEN_ROLES: readonly Role[] = ["admin", "writer", "analyst", "uploader"];
export const TOKEN_TABLE_GRANTS: readonly TableGrant[] = ["read", "write", "rw"];

/**
 * AC1's `--sql-scope` vocabulary. It maps onto the store's boolean SQL policy
 * (`sql.read` / `sql.write`) rather than inventing a new field: a role still
 * has to carry `sql.<direction>`, so a scope can only ever NARROW what the
 * role allows — never grant above it.
 */
export const SQL_SCOPE_GRANTS = ["read", "write", "rw", "none"] as const;
export type SqlScopeGrant = (typeof SQL_SCOPE_GRANTS)[number];

export function sqlPolicyFromScope(scope: string): PrincipalSqlPolicy {
  switch (scope.trim() as SqlScopeGrant) {
    case "read":
      return { read: true, write: false };
    case "write":
      return { read: false, write: true };
    case "rw":
      return { read: true, write: true };
    case "none":
      return { read: false, write: false };
    default:
      fail(
        `Invalid sql scope '${scope}'. Valid scopes: ${SQL_SCOPE_GRANTS.join(", ")}.`,
        "INVALID_REQUEST",
      );
  }
}

/**
 * Token names become the author identity in change records, so keep the
 * alphabet to what an identity can safely carry (no whitespace/control chars).
 */
const TOKEN_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._@:+-]{0,199}$/;

/** A bare flag value (`--name` with no value) parses as `"true"`; refuse it. */
const RESERVED_TOKEN_NAMES = new Set(["true", "false", "undefined", "null"]);

export type TokenAdminErrorCode =
  | "INVALID_REQUEST"
  | "UNKNOWN_ROLE"
  | "UNKNOWN_TABLE_GRANT"
  | "UNDECLARED_TABLE"
  | "TOKEN_EXISTS"
  | "TOKEN_NOT_FOUND"
  | "EXPIRY_IN_PAST"
  | "STORE_UNAVAILABLE";

export class TokenAdminError extends Error {
  readonly code: TokenAdminErrorCode;
  constructor(message: string, code: TokenAdminErrorCode) {
    super(message);
    this.name = "TokenAdminError";
    this.code = code;
  }
}

export interface TokenCreateRequest {
  name?: string;
  namespaces?: string[];
  /** DUCKBRAIN-001: literal namespace prefixes granted in addition to `namespaces`. */
  namespacePrefixes?: string[];
  roles?: Role[];
  tableGrants?: Record<string, TableGrant>;
  /** ISO instant; must carry an offset and be in the future. */
  expiresAt?: string;
  sql?: PrincipalSqlPolicy;
  /** Replace an existing entry with the same name instead of refusing. */
  replace?: boolean;
}

/** What a caller may see about an existing token: everything but the secret. */
export interface TokenSummary {
  name: string;
  namespaces?: string[];
  namespacePrefixes?: string[];
  roles: Role[];
  tableGrants?: Record<string, TableGrant>;
  sql?: PrincipalSqlPolicy;
  expiresAt?: string;
  /** True for entries still holding a plaintext `key` (legacy stores). */
  legacy?: true;
}

export interface TokenCreateResult {
  /** The plaintext secret. Returned exactly once, never stored. */
  token: string;
  entry: HashedApiKeyEntry;
  summary: TokenSummary;
}

export interface TokenAdminOptions {
  /** Clock seam for expiry validation. */
  now?: Date;
  /** Declared tables of a namespace. Defaults to the real registry. */
  declaredTables?: (ns: string) => string[];
  /** Namespace names under the root; used to validate unrestricted tokens. */
  knownNamespaces?: () => string[];
  /** Namespaces root override (tests pass a scratch root). */
  namespacesPath?: string;
}

export function defaultDeclaredTables(ns: string, namespacesPath?: string): string[] {
  const names = new Set<string>();
  // Schema-declared tables honour an explicit root (the daemon may serve a
  // --namespaces directory that is not the caller's ambient one).
  for (const table of listDeclaredTables(ns, namespacesPath ? { namespacesPath } : {})) {
    names.add(table.table);
  }
  // Legacy `tables/*.json` declarations resolve through the ambient root only.
  for (const table of listTables(ns)) names.add(table.name);
  return [...names].sort();
}

export function defaultKnownNamespaces(namespacesPath?: string): string[] {
  const root = path.resolve(namespacesPath ?? resolveNamespacesPath());
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(root, { withFileTypes: true });
  } catch {
    return [];
  }
  return entries
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith("."))
    .map((entry) => entry.name)
    .sort();
}

function fail(message: string, code: TokenAdminErrorCode): never {
  throw new TokenAdminError(message, code);
}

function normalizeName(raw: unknown): string {
  if (typeof raw !== "string") {
    fail("Token name is required (--name=<name>).", "INVALID_REQUEST");
  }
  const name = raw.trim();
  if (!name) fail("Token name must not be empty.", "INVALID_REQUEST");
  if (RESERVED_TOKEN_NAMES.has(name.toLowerCase())) {
    fail(
      `Refusing token name '${name}': it resolves from a bare flag or a placeholder, ` +
        "not from a name. Pass --name=<name>.",
      "INVALID_REQUEST",
    );
  }
  if (!TOKEN_NAME_PATTERN.test(name)) {
    fail(
      `Invalid token name '${name}': must be 1-200 chars of [A-Za-z0-9._@:+-] ` +
        "starting with an alphanumeric.",
      "INVALID_REQUEST",
    );
  }
  return name;
}

function normalizeNamespaces(raw: unknown): string[] | undefined {
  if (raw === undefined) return undefined;
  if (!Array.isArray(raw)) fail("namespaces must be an array of strings.", "INVALID_REQUEST");
  const seen = new Set<string>();
  for (const value of raw) {
    if (typeof value !== "string" || !value.trim()) {
      fail("namespaces must be an array of non-empty strings.", "INVALID_REQUEST");
    }
    seen.add(value.trim());
  }
  if (seen.size === 0) return undefined;
  return [...seen].sort();
}

/**
 * DUCKBRAIN-001: mint-time validation for namespace prefixes. The alphabet is
 * the one the namespace creation surfaces already enforce
 * (`/^[a-z0-9_-]+$/`), so a prefix that could never name a real namespace is
 * refused before the store is written. A prefix grants everything under it, so
 * an empty or wildcard-ish value is never accepted.
 */
export const NAMESPACE_PREFIX_PATTERN = /^[a-z0-9_-]+$/;

export function normalizeNamespacePrefixes(raw: unknown): string[] | undefined {
  if (raw === undefined) return undefined;
  if (!Array.isArray(raw)) {
    fail("namespacePrefixes must be an array of strings.", "INVALID_REQUEST");
  }
  const seen = new Set<string>();
  for (const value of raw) {
    if (typeof value !== "string" || !value.trim()) {
      fail(
        "namespacePrefixes must be an array of non-empty strings.",
        "INVALID_REQUEST",
      );
    }
    const prefix = value.trim();
    if (!NAMESPACE_PREFIX_PATTERN.test(prefix)) {
      fail(
        `Invalid namespace prefix '${prefix}': must be 1+ chars of ` +
          "[a-z0-9_-] (the same alphabet namespace creation accepts).",
        "INVALID_REQUEST",
      );
    }
    seen.add(prefix);
  }
  if (seen.size === 0) return undefined;
  return [...seen].sort();
}

function normalizeRoles(raw: unknown): Role[] {
  if (raw === undefined) return ["analyst"];
  if (!Array.isArray(raw)) fail("roles must be an array.", "INVALID_REQUEST");
  const roles: Role[] = [];
  for (const value of raw) {
    if (typeof value !== "string" || !TOKEN_ROLES.includes(value as Role)) {
      fail(
        `Unknown role: ${String(value)}. Valid roles: ${TOKEN_ROLES.join(", ")}.`,
        "UNKNOWN_ROLE",
      );
    }
    if (!roles.includes(value as Role)) roles.push(value as Role);
  }
  if (roles.length === 0) {
    fail(
      "A token with an empty role list can do nothing; omit roles to mint an " +
        "analyst token or name at least one role.",
      "INVALID_REQUEST",
    );
  }
  return roles;
}

function normalizeTableGrants(raw: unknown): Record<string, TableGrant> | undefined {
  if (raw === undefined) return undefined;
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    fail("tableGrants must be an object of table -> read|write|rw.", "INVALID_REQUEST");
  }
  const grants: Record<string, TableGrant> = {};
  for (const [table, grant] of Object.entries(raw as Record<string, unknown>)) {
    if (!table.trim()) fail("tableGrants keys must be table names.", "INVALID_REQUEST");
    if (typeof grant !== "string" || !TOKEN_TABLE_GRANTS.includes(grant as TableGrant)) {
      fail(
        `Invalid table grant '${String(grant)}' for table '${table}'. ` +
          `Valid grants: ${TOKEN_TABLE_GRANTS.join(", ")}.`,
        "UNKNOWN_TABLE_GRANT",
      );
    }
    grants[table.trim()] = grant as TableGrant;
  }
  if (Object.keys(grants).length === 0) return undefined;
  return grants;
}

function normalizeSql(raw: unknown): PrincipalSqlPolicy | undefined {
  if (raw === undefined) return undefined;
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    fail("sql must be an object (e.g. {\"read\": true, \"write\": false}).", "INVALID_REQUEST");
  }
  const source = raw as Record<string, unknown>;
  const policy: PrincipalSqlPolicy = {};
  for (const key of ["read", "write"] as const) {
    const value = source[key];
    if (value === undefined) continue;
    if (typeof value !== "boolean") {
      fail(`sql.${key} must be a boolean.`, "INVALID_REQUEST");
    }
    policy[key] = value;
  }
  for (const key of ["maxRows", "maxMemoryBytes", "timeoutMs"] as const) {
    const value = source[key];
    if (value === undefined) continue;
    if (typeof value !== "number" || !Number.isInteger(value) || value <= 0) {
      fail(`sql.${key} must be a positive integer.`, "INVALID_REQUEST");
    }
    policy[key] = value;
  }
  const unknown = Object.keys(source).filter(
    (key) => !["read", "write", "maxRows", "maxMemoryBytes", "timeoutMs"].includes(key),
  );
  if (unknown.length > 0) {
    fail(`Unknown sql policy field(s): ${unknown.join(", ")}.`, "INVALID_REQUEST");
  }
  return Object.keys(policy).length > 0 ? policy : undefined;
}

function normalizeExpiresAt(raw: unknown, now: Date): string | undefined {
  if (raw === undefined) return undefined;
  if (typeof raw !== "string" || !raw.trim()) {
    fail("expiresAt must be an ISO timestamp with an offset.", "INVALID_REQUEST");
  }
  const parsed = Date.parse(raw);
  if (!Number.isFinite(parsed)) {
    fail(`Invalid expiresAt '${raw}': expected an ISO timestamp with an offset.`, "INVALID_REQUEST");
  }
  if (parsed <= now.getTime()) {
    fail(
      `Refusing to mint an already-expired token (expiry ${new Date(parsed).toISOString()} ` +
        `is not after ${now.toISOString()}).`,
      "EXPIRY_IN_PAST",
    );
  }
  return new Date(parsed).toISOString();
}

/**
 * AC1: every explicit grant target must be a DECLARED table of the token's
 * namespace(s), so `cards` mistyped as `card` is fatal at mint instead of
 * surfacing as a silent 403 at runtime. An unrestricted token (no namespaces)
 * is validated against every namespace under the root.
 */
export function validateGrantTargets(
  tableGrants: Record<string, TableGrant> | undefined,
  namespaces: string[] | undefined,
  options: TokenAdminOptions = {},
): void {
  if (!tableGrants) return;
  const declaredFor = options.declaredTables ?? ((ns: string) =>
    defaultDeclaredTables(ns, options.namespacesPath));
  const namespaceList =
    namespaces ?? (options.knownNamespaces ?? (() => defaultKnownNamespaces(options.namespacesPath)))();

  const declared = new Map<string, string[]>();
  for (const ns of namespaceList) {
    for (const table of declaredFor(ns)) {
      const existing = declared.get(table) ?? [];
      if (!existing.includes(ns)) existing.push(ns);
      declared.set(table, existing);
    }
  }

  const unknown = Object.keys(tableGrants).filter((table) => !declared.has(table));
  if (unknown.length === 0) return;

  // DF-2026-29 mints a fabric-writer credential BEFORE the fabric tables are
  // declared (the namespace is empty at mint time), and that contract is
  // pinned by tests. "Declares nothing yet" carries no information to validate
  // against, so it is not a typo signal: skip the check. The moment the
  // namespace declares ANY table, a missing target is fatal — which is the
  // case that actually catches `cards` mistyped as `card`.
  if (declared.size === 0) return;

  const scope =
    namespaces && namespaces.length > 0
      ? `namespace ${namespaces.map((ns) => `'${ns}'`).join(", ")}`
      : "any known namespace";
  const available = [...declared.keys()].sort();
  fail(
    `Refusing to mint: table grant target(s) ${unknown
      .map((table) => `'${table}'`)
      .join(", ")} are not declared in ${scope}. ` +
      (available.length > 0
        ? `Declared tables: ${available.join(", ")}.`
        : "No tables are declared in that scope yet — declare the table first " +
          "(duckbrain tables declare ...)."),
    "UNDECLARED_TABLE",
  );
}

/**
 * Build (but do not write) a hashed store entry from a mint request.
 * Pure apart from the piped defaults (declared-table lookups, clock).
 */
export function buildApiKeyEntry(
  request: TokenCreateRequest,
  token: string,
  options: TokenAdminOptions = {},
): { entry: HashedApiKeyEntry; summary: TokenSummary } {
  const name = normalizeName(request.name);
  const namespaces = normalizeNamespaces(request.namespaces);
  const namespacePrefixes = normalizeNamespacePrefixes(request.namespacePrefixes);
  const roles = normalizeRoles(request.roles);
  const tableGrants = normalizeTableGrants(request.tableGrants);
  const sql = normalizeSql(request.sql);
  const expiresAt = normalizeExpiresAt(request.expiresAt, options.now ?? new Date());

  validateGrantTargets(tableGrants, namespaces, options);

  const entry: HashedApiKeyEntry = {
    name,
    keyHash: hashApiKey(token),
    roles,
    ...(namespaces ? { namespaces } : {}),
    ...(namespacePrefixes ? { namespacePrefixes } : {}),
    ...(tableGrants ? { tableGrants } : {}),
    ...(sql ? { sql } : {}),
    ...(expiresAt ? { expiresAt } : {}),
  };
  return { entry, summary: summarizeEntry(entry) };
}

/** 32 random bytes, hex — the same secret shape the CLI has always minted. */
export function generateTokenSecret(): string {
  return crypto.randomBytes(32).toString("hex");
}

export function summarizeEntry(entry: ApiKeyEntry): TokenSummary {
  const summary: TokenSummary = {
    name: entry.name,
    roles: (entry.roles ?? ["analyst"]) as Role[],
    ...(entry.namespaces ? { namespaces: [...entry.namespaces] } : {}),
    ...(entry.namespacePrefixes
      ? { namespacePrefixes: [...entry.namespacePrefixes] }
      : {}),
    ...(entry.tableGrants ? { tableGrants: { ...entry.tableGrants } } : {}),
    ...(entry.sql ? { sql: { ...entry.sql } } : {}),
    ...(entry.expiresAt ? { expiresAt: entry.expiresAt } : {}),
  };
  if ("key" in entry) summary.legacy = true;
  return summary;
}

/** Read a store file, tolerating absence (a mint may be the first write). */
export function readAuthStoreLoose(file: string): AuthStore {
  let text: string;
  try {
    text = fs.readFileSync(path.resolve(file), "utf-8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return emptyAuthStore();
    throw error;
  }
  if (!text.trim()) return emptyAuthStore();
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    fail(
      `Auth store ${path.resolve(file)} is not valid JSON: ${(error as Error).message}. ` +
        "Refusing to overwrite it.",
      "STORE_UNAVAILABLE",
    );
  }
  const result = AuthStoreSchema.safeParse(parsed);
  if (!result.success) {
    fail(
      `Auth store ${path.resolve(file)} does not match the auth store schema: ` +
        `${result.error.issues.map((issue) => `${issue.path.join(".") || "<root>"}: ${issue.message}`).join("; ")}. ` +
        "Refusing to overwrite it.",
      "STORE_UNAVAILABLE",
    );
  }
  return result.data;
}

function assertNoConflict(store: AuthStore, name: string, replace: boolean): void {
  if (replace) return;
  if (store.apiKeys.some((entry) => entry.name === name)) {
    fail(
      `A token named '${name}' already exists. Pass replace=true (CLI: --replace) ` +
        "to rotate it, or choose another name.",
      "TOKEN_EXISTS",
    );
  }
}

/** Mint into a store FILE (CLI + MCP, which own no daemon store instance). */
export function mintTokenToFile(
  file: string,
  request: TokenCreateRequest,
  options: TokenAdminOptions = {},
): TokenCreateResult {
  const store = readAuthStoreLoose(file);
  const token = generateTokenSecret();
  const { entry, summary } = buildApiKeyEntry(request, token, options);
  assertNoConflict(store, entry.name, request.replace === true);
  const next: AuthStore = {
    users: store.users.map((user) => ({ ...user })),
    apiKeys: [
      ...store.apiKeys.filter((existing) => existing.name !== entry.name),
      entry,
    ],
  };
  writeAuthStoreFile(file, next);
  return { token, entry, summary };
}

/** Mint against a live store instance (HTTP): live on the next request. */
export function mintTokenInStore(
  store: { getSnapshot(): AuthStore; upsertApiKey(entry: ApiKeyEntry): unknown },
  request: TokenCreateRequest,
  options: TokenAdminOptions = {},
): TokenCreateResult {
  const snapshot = store.getSnapshot();
  const token = generateTokenSecret();
  const { entry, summary } = buildApiKeyEntry(request, token, options);
  assertNoConflict(snapshot, entry.name, request.replace === true);
  store.upsertApiKey(entry);
  return { token, entry, summary };
}

export function listTokensInFile(file: string): TokenSummary[] {
  return readAuthStoreLoose(file).apiKeys.map(summarizeEntry);
}

export function revokeTokenInFile(file: string, name: string): TokenSummary {
  const store = readAuthStoreLoose(file);
  const target = store.apiKeys.find((entry) => entry.name === name);
  if (!target) fail(`No token named '${name}'.`, "TOKEN_NOT_FOUND");
  writeAuthStoreFile(file, {
    users: store.users.map((user) => ({ ...user })),
    apiKeys: store.apiKeys.filter((entry) => entry.name !== name),
  });
  return summarizeEntry(target);
}

/**
 * FIND-001 — grant roles to an EXISTING token IN PLACE, without rotating its
 * secret. This is the explicit-promotion path DB-6 requires: legacy tokens
 * (no `roles` field) were demoted to read-only analyst, but the only way to
 * promote them was `token create --replace`, which mints a NEW secret and
 * breaks every lane whose env still carries the old plaintext. This helper
 * merges the roles into the entry and preserves `keyHash` (or a legacy
 * plaintext `key`) and every other field byte-for-byte, so the token keeps
 * authenticating and gains explicit grants. Idempotent: re-granting a role
 * the entry already holds is a no-op that does not rewrite the store.
 *
 * Deliberately NOT touched here: namespace scope, tableGrants, sql policy
 * and expiry. Re-scoping a credential is a rotate decision
 * (`token create --replace`), not a side effect of a role promotion.
 */
export function grantTokenRolesInFile(
  file: string,
  name: string,
  roles: Role[],
): TokenSummary {
  if (roles.length === 0) {
    fail(
      "No roles to grant — pass at least one --role=<role>.",
      "INVALID_REQUEST",
    );
  }
  const unknown = roles.filter((role) => !TOKEN_ROLES.includes(role));
  if (unknown.length > 0) {
    fail(
      `Unknown role: ${unknown.join(", ")}. Valid roles: ${TOKEN_ROLES.join(", ")}.`,
      "UNKNOWN_ROLE",
    );
  }
  const store = readAuthStoreLoose(file);
  const target = store.apiKeys.find((entry) => entry.name === name);
  if (!target) fail(`No token named '${name}'.`, "TOKEN_NOT_FOUND");
  const merged = [...(target.roles ?? [])];
  let changed = false;
  for (const role of roles) {
    if (!merged.includes(role)) {
      merged.push(role);
      changed = true;
    }
  }
  if (!changed) return summarizeEntry(target);
  writeAuthStoreFile(file, {
    users: store.users.map((user) => ({ ...user })),
    apiKeys: store.apiKeys.map((entry) =>
      entry.name === name ? { ...entry, roles: merged } : { ...entry },
    ),
  });
  return summarizeEntry({ ...target, roles: merged });
}
