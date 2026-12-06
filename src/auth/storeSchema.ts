import crypto from "crypto";
import fs from "fs";
import path from "path";
import { z } from "zod";
import { type Role } from "./roles";

const RoleSchema = z.enum(["admin", "writer", "analyst", "uploader"]);
const TableGrantSchema = z.enum(["read", "write", "rw"]);
const ExpiresAtSchema = z
  .string()
  .datetime({ offset: true })
  .refine((value) => Number.isFinite(Date.parse(value)), "invalid expiresAt");
const SqlPolicySchema = z
  .strictObject({
    read: z.boolean().optional(),
    write: z.boolean().optional(),
    maxRows: z.number().int().positive().optional(),
    maxMemoryBytes: z.number().int().positive().optional(),
    timeoutMs: z.number().int().positive().optional(),
  })
  .optional();
const PrincipalFields = {
  roles: z.array(RoleSchema).optional(),
  namespaces: z.array(z.string().min(1)).optional(),
  /**
   * DUCKBRAIN-001: optional literal namespace prefixes (e.g. "thread-").
   * Mint-time validation enforces the namespace alphabet; the store only
   * requires non-empty strings, exactly like `namespaces`.
   */
  namespacePrefixes: z.array(z.string().min(1)).optional(),
  expiresAt: ExpiresAtSchema.optional(),
};
const ApiKeyMetadata = {
  name: z.string().min(1),
  ...PrincipalFields,
  tableGrants: z
    .record(z.string().regex(/^[a-z0-9_./-]+$/), TableGrantSchema)
    .optional(),
  sql: SqlPolicySchema,
};

export const HashedApiKeyEntrySchema = z.strictObject({
  keyHash: z.string().regex(/^\$sha256\$[0-9a-f]{64}$/),
  ...ApiKeyMetadata,
});

export const LegacyApiKeyEntrySchema = z.strictObject({
  key: z
    .string()
    .min(1)
    .refine((value) => !value.startsWith("$sha256$"), {
      message: "hashed API keys must use keyHash",
    }),
  ...ApiKeyMetadata,
});

export const ApiKeyEntrySchema = z.union([
  HashedApiKeyEntrySchema,
  LegacyApiKeyEntrySchema,
]);

export const UserEntrySchema = z.strictObject({
  username: z.string().min(1),
  passwordHash: z.string().min(1),
  ...PrincipalFields,
});

export const AuthStoreSchema = z.strictObject({
  users: z.array(UserEntrySchema).default([]),
  apiKeys: z.array(ApiKeyEntrySchema).default([]),
});

export type HashedApiKeyEntry = z.infer<typeof HashedApiKeyEntrySchema>;
export type LegacyApiKeyEntry = z.infer<typeof LegacyApiKeyEntrySchema>;
export type ApiKeyEntry = z.infer<typeof ApiKeyEntrySchema>;
export type UserEntry = z.infer<typeof UserEntrySchema>;
export type AuthStore = z.infer<typeof AuthStoreSchema>;
export type { Role };

export interface AuthPrincipalIdentity {
  name: string;
  tokenType?: "basic" | "apikey";
  username?: string;
}

export type AuthStoreReloadListener = (store: AuthStore) => void;

export interface AuthStoreSource {
  getSnapshot(): AuthStore | Promise<AuthStore>;
  /**
   * HARDEN-DUCKBRAIN-003 (B): the LAST VALIDATED snapshot, synchronously and
   * without touching the file. The HTTP rate limiter needs to know — before
   * auth runs, and without an await — whether a presented key is one it can
   * name; a source that cannot answer synchronously is simply treated as
   * "no known principals", which keeps every caller on the peer-IP bucket.
   */
  peekSnapshot?(): AuthStore;
  /** Called after a new validated snapshot replaces the previous snapshot. */
  onReload?(listener: AuthStoreReloadListener): () => void;
  migrateLegacyApiKey?(name: string, plaintext: string): void | Promise<void>;
}

let activeAuthStore: AuthStoreSource | undefined;

/** The file-backed store used by the process HTTP server, if one was created. */
export function getActiveAuthStore(): AuthStoreSource | undefined {
  return activeAuthStore;
}

/** Resolve the identity captured at authentication time against a new snapshot. */
export function resolvesPrincipal(
  store: AuthStore,
  principal: AuthPrincipalIdentity,
  now = new Date(),
): boolean {
  if (principal.tokenType === "basic") {
    const username = principal.username ?? principal.name;
    return store.users.some(
      (entry) =>
        entry.username === username &&
        (entry.expiresAt === undefined ||
          Date.parse(entry.expiresAt) > now.getTime()),
    );
  }

  if (principal.tokenType === "apikey" || principal.tokenType === undefined) {
    return store.apiKeys.some(
      (entry) =>
        entry.name === principal.name &&
        (entry.expiresAt === undefined ||
          Date.parse(entry.expiresAt) > now.getTime()),
    );
  }

  return true;
}

export function hashApiKey(key: string): string {
  return `$sha256$${crypto.createHash("sha256").update(key, "utf-8").digest("hex")}`;
}

/**
 * HARDEN-DUCKBRAIN-003 (B): constant-time lookup of a presented API key in a
 * validated snapshot.
 *
 * The rate limiter calls this BEFORE auth (it is mounted upstream, to blunt
 * credential stuffing). The answer decides the bucket: a key the store knows is
 * a named principal and gets its own budget; anything else — no key, a typo, a
 * guess — shares its peer IP's bucket, which is exactly the pre-existing
 * protection. Expired keys are NOT matched: they cannot authenticate, so they
 * must not be able to mint a fresh bucket.
 */
export function matchApiKey(
  store: AuthStore,
  presented: string,
  now: Date = new Date(),
): ApiKeyEntry | undefined {
  const presentedDigest = Buffer.from(hashApiKey(presented).slice(8), "hex");
  for (const entry of store.apiKeys) {
    if (
      entry.expiresAt !== undefined &&
      !(Date.parse(entry.expiresAt) > now.getTime())
    ) {
      continue;
    }
    const expected = "keyHash" in entry ? entry.keyHash : hashApiKey(entry.key);
    const expectedDigest = Buffer.from(expected.slice(8), "hex");
    if (
      presentedDigest.length === expectedDigest.length &&
      crypto.timingSafeEqual(presentedDigest, expectedDigest)
    ) {
      return entry;
    }
  }
  return undefined;
}

function formatValidation(error: unknown): string {
  if (error instanceof z.ZodError) {
    return error.issues
      .map((issue) => `${issue.path.join(".") || "store"}: ${issue.message}`)
      .join("; ");
  }
  return error instanceof Error ? error.message : String(error);
}

function readValidated(file: string): AuthStore {
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf-8"));
    return AuthStoreSchema.parse(parsed);
  } catch (error) {
    throw new Error(`Invalid auth store ${file}: ${formatValidation(error)}`);
  }
}

function fingerprint(file: string): string {
  const stat = fs.statSync(file, { bigint: true });
  return `${stat.mtimeNs}:${stat.size}:${stat.ino}`;
}

function atomicWrite(file: string, store: AuthStore): void {
  const dir = path.dirname(file);
  fs.mkdirSync(dir, { recursive: true });
  const temp = path.join(
    dir,
    `.${path.basename(file)}.${process.pid}.${crypto.randomBytes(6).toString("hex")}.tmp`,
  );
  let fd: number | undefined;
  try {
    fd = fs.openSync(temp, "wx", 0o600);
    fs.writeFileSync(fd, JSON.stringify(store, null, 2) + "\n", "utf-8");
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = undefined;
    fs.renameSync(temp, file);
    const dirFd = fs.openSync(dir, "r");
    try {
      fs.fsyncSync(dirFd);
    } finally {
      fs.closeSync(dirFd);
    }
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
    try {
      fs.unlinkSync(temp);
    } catch {
      // The rename consumed the temp file on success.
    }
  }
}

export interface FileAuthStoreOptions {
  log?: (message: string) => void;
}

/**
 * AUTH-TOKEN-MINT-001: validate + atomically write a store file. Shared by the
 * CLI/MCP mint path (which owns no long-lived store instance) and by
 * `FileAuthStore` itself, so a minted entry is written through exactly the same
 * schema the daemon parses on reload — never a forked shape.
 */
export function writeAuthStoreFile(file: string, store: AuthStore): AuthStore {
  const validated = AuthStoreSchema.parse(store);
  atomicWrite(file, validated);
  return validated;
}

/** The empty store shape used when minting into a file that does not exist yet. */
export function emptyAuthStore(): AuthStore {
  return { users: [], apiKeys: [] };
}

/**
 * Validated, mtime-gated auth store. Startup failures throw; reload failures
 * retain the last good snapshot and are logged once per observed file version.
 */
export class FileAuthStore implements AuthStoreSource {
  readonly file: string;
  private readonly log: (message: string) => void;
  private snapshot: AuthStore;
  private observedFingerprint: string;
  private readonly deprecated = new Set<string>();
  private readonly reloadListeners = new Set<AuthStoreReloadListener>();

  constructor(file: string, options: FileAuthStoreOptions = {}) {
    this.file = path.resolve(file);
    this.log = options.log ?? ((message) => console.error(message));
    this.snapshot = readValidated(this.file);
    this.observedFingerprint = fingerprint(this.file);
    this.logLegacyTokens(this.snapshot);
    const legacyAdminCount = this.snapshot.apiKeys.filter((entry) => entry.roles === undefined).length;
    if (legacyAdminCount > 0) {
      this.log(`[duckbrain] WARNING: ${legacyAdminCount} API key(s) previously used the legacy admin-by-default policy; they now have read-only access. Explicit admin promotion requires owner approval.`);
    }
    activeAuthStore = this;
  }

  onReload(listener: AuthStoreReloadListener): () => void {
    this.reloadListeners.add(listener);
    return () => this.reloadListeners.delete(listener);
  }

  /** HARDEN-DUCKBRAIN-003 (B): the cached, validated snapshot — no file stat. */
  peekSnapshot(): AuthStore {
    return this.snapshot;
  }

  getSnapshot(): AuthStore {
    let current: string;
    try {
      current = fingerprint(this.file);
    } catch (error) {
      this.log(
        `[duckbrain] auth store reload failed; retaining last good snapshot: ${formatValidation(error)}`,
      );
      return this.snapshot;
    }
    if (current === this.observedFingerprint) return this.snapshot;

    // Record the observed version even when validation fails. This prevents a
    // malformed mid-write file from being reparsed on every request; a later
    // correction changes mtime/fingerprint and gets one fresh attempt.
    this.observedFingerprint = current;
    try {
      const next = readValidated(this.file);
      this.snapshot = next;
      this.logLegacyTokens(next);
      for (const listener of this.reloadListeners) {
        try {
          listener(next);
        } catch (error) {
          this.log(
            `[duckbrain] auth store reload listener failed: ${formatValidation(error)}`,
          );
        }
      }
    } catch (error) {
      this.log(
        `[duckbrain] auth store reload failed; retaining last good snapshot: ${formatValidation(error)}`,
      );
    }
    return this.snapshot;
  }

  migrateLegacyApiKey(name: string, plaintext: string): void {
    const current = this.getSnapshot();
    const matched = current.apiKeys.some(
      (entry) =>
        "key" in entry && entry.name === name && entry.key === plaintext,
    );
    if (!matched) return;
    const migratedNames: string[] = [];
    const next: AuthStore = {
      users: current.users.map((user) => ({ ...user })),
      apiKeys: current.apiKeys.map((entry) => {
        if (!("key" in entry)) return { ...entry };
        const { key, ...metadata } = entry;
        migratedNames.push(entry.name);
        return { ...metadata, keyHash: hashApiKey(key) };
      }),
    };
    const validated = AuthStoreSchema.parse(next);
    atomicWrite(this.file, validated);
    this.snapshot = validated;
    this.observedFingerprint = fingerprint(this.file);
    this.log(
      `[duckbrain] Migrated legacy plaintext API keys to sha256 digests: ${migratedNames.join(", ")}`,
    );
  }

  /**
   * AUTH-TOKEN-MINT-001: swap the whole store through the validated, atomic
   * write path and tell reload listeners. The server holds THIS instance, so a
   * token minted over HTTP is live on the very next request with no restart
   * and no reliance on the mtime fingerprint (which cannot see a same-instant
   * rewrite on a coarse-mtime filesystem).
   */
  write(next: AuthStore): AuthStore {
    const validated = writeAuthStoreFile(this.file, next);
    this.snapshot = validated;
    this.observedFingerprint = fingerprint(this.file);
    this.logLegacyTokens(validated);
    for (const listener of this.reloadListeners) {
      try {
        listener(validated);
      } catch (error) {
        this.log(
          `[duckbrain] auth store reload listener failed: ${formatValidation(error)}`,
        );
      }
    }
    return validated;
  }

  /** Insert or replace one API key entry (by name) in the hashed store. */
  upsertApiKey(entry: ApiKeyEntry): AuthStore {
    const current = this.getSnapshot();
    const index = current.apiKeys.findIndex((existing) => existing.name === entry.name);
    const apiKeys = current.apiKeys.map((existing) => ({ ...existing }));
    if (index >= 0) apiKeys[index] = { ...entry };
    else apiKeys.push({ ...entry });
    return this.write({
      users: current.users.map((user) => ({ ...user })),
      apiKeys,
    });
  }

  /** Revoke one API key by name. Returns false when the name is not present. */
  removeApiKey(name: string): boolean {
    const current = this.getSnapshot();
    const apiKeys = current.apiKeys.filter((entry) => entry.name !== name);
    if (apiKeys.length === current.apiKeys.length) return false;
    this.write({
      users: current.users.map((user) => ({ ...user })),
      apiKeys,
    });
    return true;
  }

  /** Entries as stored (digests, never plaintext). */
  listApiKeys(): ApiKeyEntry[] {
    return this.getSnapshot().apiKeys.map((entry) => ({ ...entry }));
  }

  private logLegacyTokens(store: AuthStore): void {
    for (const entry of store.apiKeys) {
      if (entry.roles !== undefined || entry.tableGrants !== undefined)
        continue;
      if (this.deprecated.has(entry.name)) continue;
      this.deprecated.add(entry.name);
      this.log(
        `[duckbrain] Deprecated legacy API token '${entry.name}' has no roles/tableGrants; treating it as read-only within namespace scope`,
      );
    }
  }
}
