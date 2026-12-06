export type Role = "admin" | "writer" | "analyst" | "uploader";
export type TableGrant = "read" | "write" | "rw";
export type ResourceAction =
  | "tables.read"
  | "tables.write"
  | "files.read"
  | "files.upload"
  | "sql.read"
  | "sql.write";
export type SqlDirection = "read" | "write";

export interface PrincipalSqlPolicy {
  read?: boolean;
  write?: boolean;
  maxRows?: number;
  maxMemoryBytes?: number;
  timeoutMs?: number;
}

export interface GrantPrincipal {
  name: string;
  authenticated: boolean;
  namespaces?: string[];
  /**
   * DUCKBRAIN-001: optional literal namespace prefixes (e.g. "thread-"). A
   * namespace is granted when it is listed in `namespaces` OR starts with any
   * prefix here. Legacy entries without the field behave exactly as before.
   */
  namespacePrefixes?: string[];
  roles?: Role[];
  tableGrants?: Record<string, TableGrant>;
  sql?: PrincipalSqlPolicy;
}

export type DenialReason =
  | "role"
  | "table_grant"
  | "namespace_scope"
  | "expired"
  | "sql_flag"
  | "sql_cap"
  /**
   * RLS-001: the grant admitted the table, the declared ROW policy did not
   * admit this row. Deliberately distinct from `table_grant`: one says "you may
   * not touch this table", the other "not this row of it".
   */
  | "row_policy";

export type GrantDecision =
  { allowed: true } | { allowed: false; reason: DenialReason; message: string };

export const ROLE_GRANTS: Readonly<Record<Role, readonly ResourceAction[]>> = {
  admin: [
    "tables.read",
    "tables.write",
    "files.read",
    "files.upload",
    "sql.read",
    "sql.write",
  ],
  writer: ["tables.read", "tables.write", "sql.read", "sql.write"],
  analyst: ["tables.read", "files.read", "sql.read", "sql.write"],
  uploader: ["tables.read", "files.read", "files.upload"],
};

export const SQL_DEFAULTS = Object.freeze({
  timeoutMs: 10_000,
  maxRows: 10_000,
  maxMemoryBytes: 256 * 1024 * 1024,
});

export interface ResolvedSqlPolicy {
  read: boolean;
  write: boolean;
  timeoutMs: number;
  maxRows: number;
  maxMemoryBytes: number;
}

export type RawSqlAuthorization =
  | { allowed: true; policy: ResolvedSqlPolicy }
  | { allowed: false; reason: DenialReason; message: string };

/**
 * Effective roles for grant evaluation.
 *
 * POLICY (DB-6, owner-approved, merged f3ee56c9 2026-12-05): a principal
 * WITHOUT explicit roles is implicitly `analyst` — read-only. SUPA-4 AC-8
 * originally pinned legacy tokens as admin-equivalent pass-through, but DB-6
 * measured every live key inheriting that blanket grant ("2/2 live keys are
 * admin, 0 use table grants") and deliberately demoted the default; explicit
 * promotion is the sanctioned migration path, and the startup log warns
 * about each legacy key (src/auth/storeSchema.ts logLegacyTokens).
 *
 * MIGRATION NOTE (FIND-001, 2026-12-06): the auth-store rewrite of
 * 2026-12-06T05:05Z carried principals role-aware but left lane tokens
 * (e.g. `token-1787620243982`) with `roles` undefined, so on the daemon
 * restart they flipped from the old pass-through behavior to checked
 * analyst — every HTTP lane write began 403-ing with `reason: "role"`.
 * Re-issue lane principals IN PLACE with `duckbrain token grant <name>
 * --role writer` (grantTokenRolesInFile, src/auth/tokenAdmin.ts): the
 * secret is preserved, so the lane's configured token keeps working, and
 * the change is live on the next auth-store reload. Restoring blanket
 * pass-through for roles-undefined principals was considered and REJECTED —
 * see the FIND-001 foreman note ("do not restore blanket legacy write
 * access without authorization").
 *
 * Explicit `roles: []` stays explicit: an entry that deliberately carries an
 * empty role list gets no implicit analyst grants.
 */
function effectiveRoles(principal: GrantPrincipal): readonly Role[] {
  // Legacy entries are read-only; explicit roles (including []) are unchanged.
  return principal.roles === undefined ? ["analyst"] : principal.roles;
}

function namespaceGranted(
  principal: GrantPrincipal,
  namespace: string,
): boolean {
  if (principal.namespaces?.includes(namespace)) return true;
  return (
    principal.namespacePrefixes?.some((prefix) =>
      namespace.startsWith(prefix),
    ) ?? false
  );
}

/**
 * DF-2026-43 — the fabric table family prefix. Every `fabric_*` table is a
 * least-privilege surface whose credential contract REQUIRES an explicit
 * entry in the principal's table map (the fabric-writer preset carries `rw`
 * on the whole family), so a missing map must never stand in for wildcard
 * access to it.
 */
const FABRIC_TABLE_PREFIX = "fabric_";

/**
 * DUCKBRAIN-001 scoping shape: a principal carrying either namespace field
 * opted into being a scoped credential. Entries with NEITHER stay
 * unrestricted and keep their exact pre-existing behavior.
 */
function isNamespaceScopedPrincipal(principal: GrantPrincipal): boolean {
  return (
    principal.namespaces !== undefined ||
    principal.namespacePrefixes !== undefined
  );
}

function namespaceDecision(
  principal: GrantPrincipal | undefined,
  namespace: string,
): GrantDecision | undefined {
  // No principal means auth=none local mode. Authentication middleware rejects
  // anonymous requests before grant evaluation in authenticated modes.
  if (!principal) return undefined;
  // DUCKBRAIN-001: a principal is namespace-scoped when it carries EITHER the
  // legacy exact-match list or the new prefix list. An entry with NEITHER
  // stays unrestricted, so every pre-existing auth.json entry (including the
  // bypass entries the live daemon already serves) keeps its exact behavior.
  if (
    principal.namespaces === undefined &&
    principal.namespacePrefixes === undefined
  ) {
    return undefined;
  }
  if (namespaceGranted(principal, namespace)) return undefined;
  return {
    allowed: false,
    reason: "namespace_scope",
    message: `Forbidden: principal '${principal.name}' has no grant for namespace '${namespace}'`,
  };
}

function roleHas(principal: GrantPrincipal, action: ResourceAction): boolean {
  // Analyst may opt into SQL writes, but an implicit legacy role must not.
  if (principal.roles === undefined && action === "sql.write") return false;
  return effectiveRoles(principal).some((role) =>
    ROLE_GRANTS[role].includes(action),
  );
}

/**
 * Namespace-scope denial for callers that enforce ONLY the DB-GAP-031
 * per-token namespace grant — no role or table check.
 *
 * The REST surface mounts `requireNamespaceGrant` as Express middleware, so
 * its check runs before any route handler. The MCP surface has no route to
 * hang middleware on: the target namespace appears only inside tool
 * arguments and the principal arrives through the DOGFOOD-025
 * `getMcpRequestPrincipal()` seam. The tool handlers therefore call this
 * helper, which grades the SAME grant as REST and reports the SAME
 * `namespace_scope` reason, so one token cannot be refused on one transport
 * and honored on the other.
 *
 * Returns the denial when the principal is namespace-scoped and `namespace`
 * is not in its grants; `undefined` when access is allowed, when there is no
 * principal (auth=none local mode), or when the token is unrestricted
 * (`namespaces` absent — DB-GAP-031 semantics).
 */
export function namespaceScopeDenial(
  principal: GrantPrincipal | undefined,
  namespace: string,
): { reason: "namespace_scope"; message: string } | undefined {
  const decision = namespaceDecision(principal, namespace);
  if (!decision || decision.allowed) return undefined;
  return { reason: "namespace_scope", message: decision.message };
}

export function hasAnyRole(
  principal: GrantPrincipal,
  roles: readonly Role[],
): boolean {
  const actual = effectiveRoles(principal);
  return roles.some((role) => actual.includes(role));
}

export function authorizeResource(
  principal: GrantPrincipal | undefined,
  namespace: string,
  action: ResourceAction,
): GrantDecision {
  if (!principal) return { allowed: true };
  const scoped = namespaceDecision(principal, namespace);
  if (scoped && !scoped.allowed) return scoped;
  if (roleHas(principal, action)) return { allowed: true };
  return {
    allowed: false,
    reason: "role",
    message: `Forbidden: principal '${principal.name}' lacks grant '${action}'`,
  };
}

export function authorizeTableAccess(
  principal: GrantPrincipal | undefined,
  namespace: string,
  table: string,
  operation: "read" | "write",
): GrantDecision {
  if (!principal) return { allowed: true };
  const scoped = namespaceDecision(principal, namespace);
  if (scoped && !scoped.allowed) return scoped;

  const roles = effectiveRoles(principal);
  if (roles.includes("admin")) return { allowed: true };
  const action: ResourceAction = `tables.${operation}`;
  if (!roleHas(principal, action)) {
    return {
      allowed: false,
      reason: "role",
      message: `Forbidden: principal '${principal.name}' lacks grant '${action}'`,
    };
  }

  if (principal.tableGrants !== undefined) {
    const grant = principal.tableGrants[table];
    const allowed = grant === "rw" || grant === operation;
    if (!allowed) {
      return {
        allowed: false,
        reason: "table_grant",
        message: `Forbidden: principal '${principal.name}' has no ${operation} grant for table '${table}'`,
      };
    }
  } else if (
    table.startsWith(FABRIC_TABLE_PREFIX) &&
    isNamespaceScopedPrincipal(principal)
  ) {
    // DF-2026-43: a namespace-scoped token minted WITHOUT a table map must
    // not inherit the role's tables.* grant as a blanket table grant on the
    // fabric_* family. The branch above already refuses a map that omits the
    // table; this mirror fails the missing-map mint the same closed way,
    // while non-fabric tables and legacy unrestricted entries keep their
    // documented behavior.
    return {
      allowed: false,
      reason: "table_grant",
      message: `Forbidden: principal '${principal.name}' has no ${operation} grant for table '${table}'`,
    };
  }
  return { allowed: true };
}

export function resolveSqlPolicy(principal: GrantPrincipal): ResolvedSqlPolicy {
  const roles = effectiveRoles(principal);
  const defaultRead = roles.some(
    (role) => role === "admin" || role === "analyst",
  );
  return {
    read: principal.sql?.read ?? defaultRead,
    write: principal.sql?.write ?? false,
    timeoutMs: principal.sql?.timeoutMs ?? SQL_DEFAULTS.timeoutMs,
    maxRows: principal.sql?.maxRows ?? SQL_DEFAULTS.maxRows,
    maxMemoryBytes:
      principal.sql?.maxMemoryBytes ?? SQL_DEFAULTS.maxMemoryBytes,
  };
}

export function authorizeRawSql(
  principal: GrantPrincipal | undefined,
  namespace: string,
  direction: SqlDirection,
): RawSqlAuthorization {
  if (!principal) {
    return {
      allowed: true,
      policy: { ...SQL_DEFAULTS, read: true, write: true },
    };
  }
  const scoped = namespaceDecision(principal, namespace);
  if (scoped && !scoped.allowed) return scoped;
  const action: ResourceAction = `sql.${direction}`;
  if (!roleHas(principal, action)) {
    return {
      allowed: false,
      reason: "role",
      message: `Forbidden: principal '${principal.name}' lacks grant '${action}'`,
    };
  }
  const policy = resolveSqlPolicy(principal);
  if (!policy[direction]) {
    return {
      allowed: false,
      reason: "sql_flag",
      message: `Forbidden: principal '${principal.name}' has not enabled '${action}'`,
    };
  }
  return { allowed: true, policy };
}

export class SqlCapError extends Error {
  readonly code: "SQL_ROW_CAP" | "SQL_TIMEOUT" | "SQL_MEMORY_CAP";

  constructor(
    code: "SQL_ROW_CAP" | "SQL_TIMEOUT" | "SQL_MEMORY_CAP",
    message: string,
  ) {
    super(message);
    this.name = "SqlCapError";
    this.code = code;
  }
}

type MaybePromise = void | Promise<void>;
type CapAudit = (code: SqlCapError["code"]) => MaybePromise;

async function* asAsync<T>(rows: Iterable<T> | AsyncIterable<T>) {
  for await (const row of rows) yield row;
}

export async function* streamWithSqlRowCap<T>(
  rows: Iterable<T> | AsyncIterable<T>,
  maxRows: number,
  onCap?: CapAudit,
): AsyncGenerator<T> {
  let count = 0;
  for await (const row of asAsync(rows)) {
    if (count >= maxRows) {
      try {
        void Promise.resolve(onCap?.("SQL_ROW_CAP")).catch(() => undefined);
      } catch {
        // Audit is best-effort and cannot suppress the cap failure.
      }
      throw new SqlCapError(
        "SQL_ROW_CAP",
        `SQL result exceeded the configured row cap of ${maxRows}`,
      );
    }
    count += 1;
    yield row;
  }
}

export async function withSqlTimeout<T>(
  execute: () => Promise<T>,
  timeoutMs: number,
  onCap?: CapAudit,
): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      try {
        void Promise.resolve(onCap?.("SQL_TIMEOUT")).catch(() => undefined);
      } catch {
        // Audit is best-effort and cannot suppress the timeout.
      }
      reject(
        new SqlCapError(
          "SQL_TIMEOUT",
          `SQL statement exceeded the configured timeout of ${timeoutMs}ms`,
        ),
      );
    }, timeoutMs);
  });
  try {
    return await Promise.race([execute(), timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export function sqlMemoryLimitStatement(maxMemoryBytes: number): string {
  if (!Number.isSafeInteger(maxMemoryBytes) || maxMemoryBytes <= 0) {
    throw new SqlCapError("SQL_MEMORY_CAP", "SQL memory cap must be positive");
  }
  return `SET memory_limit='${maxMemoryBytes}B'`;
}
