/**
 * DF-2026-29 — the fabric-writer token contract (memory-fabric, MVP §1).
 *
 * The memory-fabric wire client authenticates with a DuckBrain API key and
 * needs exactly one credential class: the EXISTING closed role `writer`
 * (tables + sql grants), namespaces scoped to the fabric namespace(s) so a 403
 * lands on every other namespace, `tableGrants` that cover the fabric mount,
 * receipt, and records tables, and an enforced `expiresAt`.
 *
 * This module names that class and builds/validates its store entry so the CLI
 * and the tests share one definition. It deliberately does NOT:
 *   - add a role (the auth model is a closed 4-role enum — see `Role`),
 *   - invent verb-level scopes (`fabric:mounts` etc. do not exist server-side),
 *   - fork auth-store semantics: every entry here is validated through
 *     `HashedApiKeyEntrySchema`, i.e. the same schema the store itself parses,
 *   - enforce anything itself: expiry is enforced by `matchApiKey` /
 *     `resolvesPrincipal` / the apikey middleware, and namespace scope by
 *     `namespaceScopeDenial` / `authorizeTableAccess`. This module only makes
 *     sure the minted entry is the one those helpers can enforce.
 */

import { HashedApiKeyEntrySchema } from "./storeSchema";
import type { Role, TableGrant } from "./roles";

/**
 * Stable identifier for the credential family, carried in CLI output and used
 * by tooling that needs to name the contract without re-spelling the flags.
 */
export const FABRIC_WRITER_TOKEN_KIND = "fabric_writer";

/** The fabric writer uses the EXISTING closed role — never a new one. */
export const FABRIC_WRITER_ROLE: Role = "writer";

/** The fabric mount table (declared per project namespace) — DF-2026-28. */
export const FABRIC_MOUNTS_TABLE = "fabric_mounts";

/** The fabric receipt ledger table — DF-2026-33. */
export const FABRIC_RECEIPTS_TABLE = "fabric_receipts";

/** The fabric records write table grant name — DF-2026-36. */
export const FABRIC_RECORDS_TABLE = "fabric_records";

/** The fabric binding table write grant name — DF-2026-37. */
export const FABRIC_BINDING_TABLE = "fabric_binding";

/** Every table a fabric writer must be able to read and write. */
export const FABRIC_WRITER_TABLES = [
  FABRIC_MOUNTS_TABLE,
  FABRIC_RECEIPTS_TABLE,
  FABRIC_RECORDS_TABLE,
  FABRIC_BINDING_TABLE,
] as const;

export type FabricWriterTable = (typeof FABRIC_WRITER_TABLES)[number];

/** One grant covers both directions: the fabric writer reads and writes. */
export const FABRIC_WRITER_TABLE_GRANT: TableGrant = "rw";

/** A fresh (non-frozen) grant map — token entries are plain JSON objects. */
export function fabricWriterTableGrants(): Record<
  FabricWriterTable,
  TableGrant
> {
  return {
    [FABRIC_MOUNTS_TABLE]: FABRIC_WRITER_TABLE_GRANT,
    [FABRIC_RECEIPTS_TABLE]: FABRIC_WRITER_TABLE_GRANT,
    [FABRIC_RECORDS_TABLE]: FABRIC_WRITER_TABLE_GRANT,
    [FABRIC_BINDING_TABLE]: FABRIC_WRITER_TABLE_GRANT,
  };
}

/**
 * A validated fabric-writer entry: the hashed store shape narrowed to the
 * fields the contract requires. Values of this type always parse as an
 * `AuthStore.apiKeys` entry (validation runs the schema first).
 */
export interface FabricWriterTokenEntry {
  keyHash: string;
  name: string;
  roles: [typeof FABRIC_WRITER_ROLE];
  namespaces: [string, ...string[]];
  tableGrants: Record<string, TableGrant> & {
    fabric_mounts: TableGrant;
    fabric_receipts: TableGrant;
    fabric_records: TableGrant;
    fabric_binding: TableGrant;
  };
  expiresAt: string;
}

export class FabricTokenError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FabricTokenError";
  }
}

/**
 * Canonicalize an absolute expiry (`--expires-at=<ISO>`). Anything `Date.parse`
 * accepts is normalized to the store schema's offset/UTC ISO form; nonsense
 * fails loudly instead of minting an entry the store would refuse to load.
 */
export function canonicalExpiresAt(value: string): string {
  const parsed = Date.parse(value.trim());
  if (!Number.isFinite(parsed)) {
    throw new FabricTokenError(
      `Invalid --expires-at value '${value}': expected an ISO-8601 timestamp ` +
        "(e.g. 2026-12-31T00:00:00Z).",
    );
  }
  return new Date(parsed).toISOString();
}

const DURATION_PATTERN = /^(\d+)([smhd])$/;
const DURATION_UNIT_MS: Readonly<Record<string, number>> = {
  s: 1_000,
  m: 60_000,
  h: 3_600_000,
  d: 86_400_000,
};

/**
 * Canonicalize a relative expiry (`--expires-in=<n><s|m|h|d>`). One unit only:
 * a compound duration ("1d12h") is ambiguous enough to be worth refusing.
 */
export function expiresAtFromDuration(
  value: string,
  now: Date = new Date(),
): string {
  const match = DURATION_PATTERN.exec(value.trim());
  if (!match) {
    throw new FabricTokenError(
      `Invalid --expires-in value '${value}': expected <number><s|m|h|d> ` +
        "(e.g. 30d, 12h, 45m).",
    );
  }
  const amount = Number(match[1]);
  if (!Number.isSafeInteger(amount) || amount <= 0) {
    throw new FabricTokenError(
      `Invalid --expires-in value '${value}': the duration must be positive.`,
    );
  }
  return new Date(now.getTime() + amount * DURATION_UNIT_MS[match[2]]).toISOString();
}

/** Trim, refuse blank entries, and drop repeats while preserving order. */
function normalizeNamespaces(namespaces: readonly string[]): [string, ...string[]] {
  const normalized: string[] = [];
  for (const candidate of namespaces) {
    const namespace = candidate.trim();
    if (!namespace) {
      throw new FabricTokenError(
        "Fabric writer tokens must be scoped to named namespaces; an empty " +
          "--namespace value is not a scope.",
      );
    }
    // The --namespace scan takes the next raw arg verbatim, so a bare
    // `--namespace` swallows whatever follows it. Inside a fabric-writer mint
    // that turns `--namespace --expires-in=1d` into a token scoped to the
    // literal string "--expires-in=1d": refuse it here instead of minting a
    // credential whose scope is a flag.
    if (namespace.startsWith("-")) {
      throw new FabricTokenError(
        `Fabric writer namespace ${JSON.stringify(namespace)} looks like a ` +
          "flag swallowed as a value: pass --namespace=<ns>.",
      );
    }
    if (!normalized.includes(namespace)) normalized.push(namespace);
  }
  if (normalized.length === 0) {
    throw new FabricTokenError(
      "Fabric writer tokens must be scoped to at least one --namespace: an " +
        "unrestricted token is not a fabric writer credential.",
    );
  }
  return normalized as [string, ...string[]];
}

export interface FabricWriterTokenEntryInput {
  keyHash: string;
  name: string;
  namespaces: readonly string[];
  /** Canonical absolute expiry; `canonicalExpiresAt` output or an ISO string. */
  expiresAt: string;
  /** Injectable clock so tests can pin the future-expiry boundary. */
  now?: Date;
}

/**
 * Build a validated fabric-writer entry from the contract's inputs.
 *
 * An expiry at or before `now` is a caller error, not a warning: minting a
 * credential that can never authenticate is always a mistake.
 */
export function buildFabricWriterTokenEntry(
  input: FabricWriterTokenEntryInput,
): FabricWriterTokenEntry {
  const expiresAt = canonicalExpiresAt(input.expiresAt);
  const now = input.now ?? new Date();
  if (Date.parse(expiresAt) <= now.getTime()) {
    throw new FabricTokenError(
      `Fabric writer expiry must be in the future: ${expiresAt}.`,
    );
  }
  return parseFabricWriterTokenEntry({
    keyHash: input.keyHash,
    name: input.name,
    roles: [FABRIC_WRITER_ROLE],
    namespaces: normalizeNamespaces(input.namespaces),
    tableGrants: fabricWriterTableGrants(),
    expiresAt,
  });
}

function grantsBothFabricTables(
  grants: Record<string, TableGrant> | undefined,
): boolean {
  if (grants === undefined) return false;
  return FABRIC_WRITER_TABLES.every(
    (table) => grants[table] === FABRIC_WRITER_TABLE_GRANT,
  );
}

/**
 * Validate that a store-shaped entry IS a fabric-writer credential.
 *
 * Required: a hashed key, EXACTLY the closed role `writer`, at least one
 * namespace, `rw` grants on ALL fabric tables (mounts, receipts, records),
 * and a parseable `expiresAt`.
 *
 * "Covering" is literal: additional `tableGrants` are admitted here (a wider
 * token is still one the fabric can use), while the CLI preset refuses them so
 * a minted preset token stays least-privilege. An EXPIRED entry still parses —
 * the store legitimately holds expired keys; enforcement is `matchApiKey`'s and
 * the middleware's job, and this validator must not pretend to do it.
 */
export function parseFabricWriterTokenEntry(
  value: unknown,
): FabricWriterTokenEntry {
  const entry = HashedApiKeyEntrySchema.parse(value);

  const roles = entry.roles;
  if (
    !Array.isArray(roles) ||
    roles.length !== 1 ||
    roles[0] !== FABRIC_WRITER_ROLE
  ) {
    throw new FabricTokenError(
      `Fabric writer token '${entry.name}' must carry exactly the closed role ` +
        `'${FABRIC_WRITER_ROLE}' (got ${
          roles === undefined ? "none" : JSON.stringify(roles)
        }).`,
    );
  }

  const namespaces = entry.namespaces;
  if (
    !Array.isArray(namespaces) ||
    namespaces.length === 0 ||
    namespaces.some((ns) => typeof ns !== "string" || ns.trim().length === 0)
  ) {
    throw new FabricTokenError(
      `Fabric writer token '${entry.name}' must be scoped to at least one ` +
        "fabric namespace.",
    );
  }

  if (!grantsBothFabricTables(entry.tableGrants)) {
    throw new FabricTokenError(
      `Fabric writer token '${entry.name}' must grant ` +
        `${FABRIC_WRITER_TABLE_GRANT} on ${FABRIC_WRITER_TABLES.join(", ")}.`,
    );
  }

  const expiresAt = entry.expiresAt;
  if (typeof expiresAt !== "string" || !Number.isFinite(Date.parse(expiresAt))) {
    throw new FabricTokenError(
      `Fabric writer token '${entry.name}' has no usable expiresAt ` +
        `(${JSON.stringify(entry.expiresAt)}): the credential must expire.`,
    );
  }

  // The schema parse proved the base shape and the checks above proved the
  // narrowing, so this is the one cast — after the evidence, not before it.
  return entry as unknown as FabricWriterTokenEntry;
}
