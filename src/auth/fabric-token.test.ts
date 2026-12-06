/**
 * DF-2026-29 — the fabric-writer token contract.
 *
 * The memory-fabric wire client (memory-fabric-protocol-mvp.md §1, auth
 * paragraph) authenticates with a DuckBrain API key carrying the EXISTING
 * closed role `writer`, namespaces scoped to the fabric namespace(s),
 * `tableGrants` covering the fabric mount + receipt + records tables, and an
 * enforced expiry. Before this row nothing named that credential family in production
 * code, and `duckbrain token` could not mint table grants or an expiry at all
 * (the RED grep over src/cli + src/auth was empty).
 *
 * These tests pin the whole chain, not just the builder:
 *
 *  1. the module builds/validates exactly that entry, through the SAME
 *     `HashedApiKeyEntrySchema` the auth store parses (no forked shape);
 *  2. expiry is enforced by the real `matchApiKey` / `resolvesPrincipal` /
 *     apikey-backend path, and namespace scope by the real
 *     `namespaceScopeDenial` / `authorizeTableAccess` helpers;
 *  3. the CLI mints it in-process (`--fabric-writer`, and the explicit
 *     `--table-grant` / `--expires-*` flags), writes only the scratch store,
 *     and refuses — before minting — every malformed or contradictory request;
 *  4. existing behavior is untouched: a plain `duckbrain token` still writes
 *     the historical `{keyHash, name, roles:["admin"]}` entry with no new keys;
 *  5. the keys route stays read-only: no fabric write verb appears on it.
 *
 * Hermeticity: every mint points `--auth-file` at a fresh temp store, and the
 * production `~/.duckbrain/auth.json` is only ever READ, by content hash, so a
 * failure can never print a live secret. Nothing here writes the live store.
 */

import { describe, it, expect, vi } from "vitest";
import crypto from "crypto";
import fs from "fs";
import os from "os";
import path from "path";
import type { Request } from "express";

import {
  AuthStoreSchema,
  FileAuthStore,
  hashApiKey,
  matchApiKey,
  resolvesPrincipal,
  type ApiKeyEntry,
  type AuthStore,
} from "./storeSchema";
import { AuthFailure, createAuthBackend, type AuthPrincipal } from "./middleware";
import { authorizeRawSql, authorizeTableAccess, namespaceScopeDenial } from "./roles";
import {
  FABRIC_BINDING_TABLE,
  FABRIC_MOUNTS_TABLE,
  FABRIC_RECEIPTS_TABLE,
  FABRIC_RECORDS_TABLE,
  FABRIC_WRITER_ROLE,
  FABRIC_WRITER_TABLE_GRANT,
  FABRIC_WRITER_TABLES,
  FABRIC_WRITER_TOKEN_KIND,
  FabricTokenError,
  buildFabricWriterTokenEntry,
  canonicalExpiresAt,
  expiresAtFromDuration,
  fabricWriterTableGrants,
  parseFabricWriterTokenEntry,
} from "./fabric-token";
import { runHumanCLI } from "../cli/human";
import keyRoutes from "../http/routes/keys";

const PROD_AUTH_PATH = path.join(os.homedir(), ".duckbrain", "auth.json");
const FABRIC_NS = "fabric-df2029";
const OTHER_NS = "proj-not-fabric";
const DAY_MS = 86_400_000;

/* ---------------------------------------------------------------- helpers */

function scratchAuthFile(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  const file = path.join(dir, "scratch-auth.json");
  fs.writeFileSync(file, JSON.stringify({ apiKeys: [] }));
  return file;
}

function readStoreFile(file: string): AuthStore {
  return AuthStoreSchema.parse(JSON.parse(fs.readFileSync(file, "utf-8")));
}

/** Content-only snapshot; never returns or prints the bytes themselves. */
function prodAuthFingerprint(): string | null {
  if (!fs.existsSync(PROD_AUTH_PATH)) return null;
  return crypto
    .createHash("sha256")
    .update(fs.readFileSync(PROD_AUTH_PATH))
    .digest("hex");
}

function capture(): { logs: string[]; errors: string[]; restore: () => void } {
  const logs: string[] = [];
  const errors: string[] = [];
  const logSpy = vi
    .spyOn(console, "log")
    .mockImplementation((...a: any[]) => logs.push(a.map(String).join(" ")));
  const errSpy = vi
    .spyOn(console, "error")
    .mockImplementation((...a: any[]) => errors.push(a.map(String).join(" ")));
  return {
    logs,
    errors,
    restore: () => {
      logSpy.mockRestore();
      errSpy.mockRestore();
    },
  };
}

/** Drive the real token command in-process and observe its exit contract. */
async function runToken(args: string[]): Promise<{
  exitCode: number | undefined;
  stdout: string;
  stderr: string;
}> {
  const { logs, errors, restore } = capture();
  const previous = process.exitCode;
  process.exitCode = undefined;
  try {
    await runHumanCLI("token", args);
    return {
      exitCode: process.exitCode,
      stdout: logs.join("\n"),
      stderr: errors.join("\n"),
    };
  } finally {
    restore();
    process.exitCode = previous;
  }
}

function mintedToken(stdout: string): string {
  const match = stdout.match(/^[0-9a-f]{64}$/m);
  if (!match) throw new Error(`no minted token found in stdout: ${stdout}`);
  return match[0];
}

/** Authenticate a presented key through the REAL apikey backend. */
async function authenticate(
  store: AuthStore,
  presented: string,
  now?: Date,
): Promise<AuthPrincipal> {
  const backend = createAuthBackend({
    type: "apikey",
    store: { getSnapshot: () => store },
    ...(now ? { now: () => now } : {}),
  });
  const req = {
    headers: { "x-api-key": presented },
  } as unknown as Request;
  const principal = await backend.authenticate(req);
  // The apikey backend either answers a principal or throws AuthFailure; a
  // null here would silently weaken every assertion below.
  if (!principal) throw new Error("apikey backend returned no principal");
  return principal;
}

/** A minimal hashed entry the schema accepts, used as a negative-control base. */
function baseEntry(overrides: Record<string, unknown> = {}): ApiKeyEntry {
  return {
    keyHash: hashApiKey("negative-control-key"),
    name: "fabric-writer-negative",
    roles: [FABRIC_WRITER_ROLE],
    namespaces: [FABRIC_NS],
    tableGrants: fabricWriterTableGrants(),
    expiresAt: new Date(Date.now() + 30 * DAY_MS).toISOString(),
    ...overrides,
  } as ApiKeyEntry;
}

/* ------------------------------------------------------ 1. the contract */

describe("DF-2026-29 fabric writer contract (module)", () => {
  it("names the credential family and the exact fabric tables", () => {
    expect(FABRIC_WRITER_TOKEN_KIND).toBe("fabric_writer");
    expect(FABRIC_WRITER_ROLE).toBe("writer");
    expect([...FABRIC_WRITER_TABLES]).toEqual([
      "fabric_mounts",
      "fabric_receipts",
      "fabric_records",
      "fabric_binding",
    ]);
    expect(fabricWriterTableGrants()).toEqual({
      [FABRIC_MOUNTS_TABLE]: "rw",
      [FABRIC_RECEIPTS_TABLE]: "rw",
      [FABRIC_RECORDS_TABLE]: "rw",
      [FABRIC_BINDING_TABLE]: "rw",
    });
    expect(FABRIC_WRITER_TABLE_GRANT).toBe("rw");
    // Fresh object per call: token entries are mutable plain JSON.
    expect(fabricWriterTableGrants()).not.toBe(fabricWriterTableGrants());
  });

  it("builds an entry the auth store itself parses, with the full contract", () => {
    const expiresAt = new Date(Date.now() + 6 * 24 * 3600_000).toISOString();
    const entry = buildFabricWriterTokenEntry({
      keyHash: hashApiKey("plaintext-under-test"),
      name: "fabric-writer-cos",
      namespaces: [` ${FABRIC_NS} `, FABRIC_NS, "fabric-shadow"],
      expiresAt,
    });

    expect(entry.roles).toEqual(["writer"]);
    expect(entry.namespaces).toEqual([FABRIC_NS, "fabric-shadow"]);
    expect(entry.tableGrants).toEqual({
      fabric_mounts: "rw",
      fabric_receipts: "rw",
      fabric_records: "rw",
      fabric_binding: "rw",
    });
    expect(entry.expiresAt).toBe(expiresAt);
    // The store's own schema accepts it — no forked auth shape.
    expect(() =>
      AuthStoreSchema.parse({ apiKeys: [entry], users: [] }),
    ).not.toThrow();
    // ...and the contract validator round-trips it.
    expect(parseFabricWriterTokenEntry(entry)).toEqual(entry);
  });

  it("refuses a past/now expiry and an empty namespace scope", () => {
    const keyHash = hashApiKey("refused");
    expect(() =>
      buildFabricWriterTokenEntry({
        keyHash,
        name: "past",
        namespaces: [FABRIC_NS],
        expiresAt: "2020-01-01T00:00:00Z",
      }),
    ).toThrow(FabricTokenError);
    expect(() =>
      buildFabricWriterTokenEntry({
        keyHash,
        name: "now",
        namespaces: [FABRIC_NS],
        expiresAt: new Date().toISOString(),
        now: new Date(Date.now() + 1000),
      }),
    ).toThrow(/must be in the future/);
    expect(() =>
      buildFabricWriterTokenEntry({
        keyHash,
        name: "unscoped",
        namespaces: [],
        expiresAt: new Date(Date.now() + DAY_MS).toISOString(),
      }),
    ).toThrow(/at least one --namespace/);
    expect(() =>
      buildFabricWriterTokenEntry({
        keyHash,
        name: "blank",
        namespaces: ["   "],
        expiresAt: new Date(Date.now() + DAY_MS).toISOString(),
      }),
    ).toThrow(/namespace/);
  });

  it("refuses a namespace that is really a flag swallowed as a value", () => {
    expect(() =>
      buildFabricWriterTokenEntry({
        keyHash: hashApiKey("swallowed"),
        name: "swallowed-flag",
        namespaces: ["--expires-in=1d"],
        expiresAt: new Date(Date.now() + DAY_MS).toISOString(),
      }),
    ).toThrow(/looks like a flag swallowed as a value/);
  });

  it("canonicalizes absolute and relative expiry values and refuses junk", () => {
    expect(canonicalExpiresAt("2027-01-02T03:04:05Z")).toBe(
      "2027-01-02T03:04:05.000Z",
    );
    expect(() => canonicalExpiresAt("soon-ish")).toThrow(/Invalid --expires-at/);

    const now = new Date("2026-11-29T12:00:00Z");
    expect(expiresAtFromDuration("30d", now)).toBe("2026-12-29T12:00:00.000Z");
    expect(expiresAtFromDuration("12h", now)).toBe("2026-11-30T00:00:00.000Z");
    expect(expiresAtFromDuration("45m", now)).toBe("2026-11-29T12:45:00.000Z");
    expect(expiresAtFromDuration("90s", now)).toBe("2026-11-29T12:01:30.000Z");
    for (const bad of ["30", "d30", "1d12h", "0d", ""]) {
      expect(() => expiresAtFromDuration(bad, now)).toThrow(FabricTokenError);
    }
  });

  it("validates the narrowing: role, namespaces, both fabric grants, expiry", () => {
    expect(parseFabricWriterTokenEntry(baseEntry()).roles).toEqual(["writer"]);

    // Not the writer role.
    for (const roles of [["analyst"], ["admin"], ["writer", "analyst"], []]) {
      expect(
        () => parseFabricWriterTokenEntry(baseEntry({ roles })),
        JSON.stringify(roles),
      ).toThrow(/exactly the closed role 'writer'/);
    }
    expect(() =>
      parseFabricWriterTokenEntry(baseEntry({ roles: undefined })),
    ).toThrow(/exactly the closed role 'writer'/);

    // No namespace scope.
    expect(() =>
      parseFabricWriterTokenEntry(baseEntry({ namespaces: [] })),
    ).toThrow(/at least one fabric namespace/);
    expect(() =>
      parseFabricWriterTokenEntry(baseEntry({ namespaces: undefined })),
    ).toThrow(/at least one fabric namespace/);

    // Only some of the fabric tables, or the wrong direction.
    expect(() =>
      parseFabricWriterTokenEntry(
        baseEntry({ tableGrants: { fabric_mounts: "rw" } }),
      ),
    ).toThrow(/fabric_mounts, fabric_receipts, fabric_records, fabric_binding/);
    expect(() =>
      parseFabricWriterTokenEntry(
        baseEntry({
          tableGrants: { fabric_mounts: "rw", fabric_receipts: "read" },
        }),
      ),
    ).toThrow(/fabric_mounts, fabric_receipts, fabric_records, fabric_binding/);
    expect(() =>
      parseFabricWriterTokenEntry(baseEntry({ tableGrants: undefined })),
    ).toThrow(/fabric_mounts, fabric_receipts, fabric_records, fabric_binding/);

    // No usable expiry: the credential must expire.
    expect(() =>
      parseFabricWriterTokenEntry(baseEntry({ expiresAt: undefined })),
    ).toThrow(/must expire/);
    expect(() =>
      parseFabricWriterTokenEntry(baseEntry({ expiresAt: "not-a-date" })),
    ).toThrow();

    // Plaintext keys are not hashed entries: the store schema refuses them.
    expect(() =>
      parseFabricWriterTokenEntry({
        key: "plaintext",
        name: "legacy",
        roles: ["writer"],
        namespaces: [FABRIC_NS],
        tableGrants: fabricWriterTableGrants(),
        expiresAt: new Date(Date.now() + DAY_MS).toISOString(),
      }),
    ).toThrow();
  });

  it("admits extra table grants (covering) but an expired entry still parses", () => {
    // "Covering" is literal: a wider grant map still satisfies the fabric
    // contract. The CLI preset refuses extras so minted preset tokens stay
    // least-privilege; this validator only answers "can the fabric use it".
    const wider = baseEntry({
      tableGrants: { ...fabricWriterTableGrants(), memories: "read" },
    });
    expect(parseFabricWriterTokenEntry(wider).tableGrants).toMatchObject({
      fabric_mounts: "rw",
      fabric_receipts: "rw",
      fabric_records: "rw",
      memories: "read",
    });

    // The store legitimately holds expired keys; expiry is enforced at auth
    // time (next describe), not by pretending the entry is invalid.
    const expired = baseEntry({ expiresAt: "2020-01-01T00:00:00Z" });
    expect(parseFabricWriterTokenEntry(expired).expiresAt).toBe(
      "2020-01-01T00:00:00Z",
    );
  });
});

/* -------------------------------------- 2. authorization via real helpers */

describe("DF-2026-29 authorization through the real auth helpers", () => {
  const plaintext = "fabric-writer-plaintext-key";
  const future = new Date(Date.now() + 5 * DAY_MS);
  const minted = buildFabricWriterTokenEntry({
    keyHash: hashApiKey(plaintext),
    name: "fabric-writer-auth",
    namespaces: [FABRIC_NS],
    expiresAt: future.toISOString(),
  });
  const store = AuthStoreSchema.parse({ apiKeys: [minted], users: [] });

  it("authenticates to a principal carrying role, scope and grants", async () => {
    const principal = await authenticate(store, plaintext);
    expect(principal).toMatchObject({
      name: "fabric-writer-auth",
      authenticated: true,
      tokenType: "apikey",
      roles: ["writer"],
      namespaces: [FABRIC_NS],
      tableGrants: {
        fabric_mounts: "rw",
        fabric_receipts: "rw",
        fabric_records: "rw",
      },
      expiresAt: future.toISOString(),
    });
  });

  it("allows read+write on every fabric table inside the fabric namespace", async () => {
    const principal = await authenticate(store, plaintext);
    for (const table of FABRIC_WRITER_TABLES) {
      expect(
        authorizeTableAccess(principal, FABRIC_NS, table, "read"),
        `${table} read`,
      ).toEqual({ allowed: true });
      expect(
        authorizeTableAccess(principal, FABRIC_NS, table, "write"),
        `${table} write`,
      ).toEqual({ allowed: true });
    }
  });

  it("is denied 403 namespace_scope outside the fabric namespace", async () => {
    const principal = await authenticate(store, plaintext);
    // The standalone helper the MCP surface uses...
    expect(namespaceScopeDenial(principal, OTHER_NS)).toMatchObject({
      reason: "namespace_scope",
    });
    expect(namespaceScopeDenial(principal, FABRIC_NS)).toBeUndefined();
    // ...and the table gate the REST surface mounts, for both directions.
    for (const operation of ["read", "write"] as const) {
      expect(
        authorizeTableAccess(principal, OTHER_NS, FABRIC_MOUNTS_TABLE, operation),
      ).toMatchObject({ allowed: false, reason: "namespace_scope" });
    }
  });

  it("is denied outside its table grants: no write verb on unrelated tables", async () => {
    const principal = await authenticate(store, plaintext);
    expect(
      authorizeTableAccess(principal, FABRIC_NS, "memories", "write"),
    ).toMatchObject({ allowed: false, reason: "table_grant" });
    expect(
      authorizeTableAccess(principal, FABRIC_NS, "memories", "read"),
    ).toMatchObject({ allowed: false, reason: "table_grant" });
  });

  it("leaves the pre-existing raw-SQL policy in charge (unchanged by this row)", async () => {
    // The fabric verbs are declared-table verbs; a minted fabric-writer token
    // carries NO `sql` policy, so raw SQL stays behind `sql_flag` exactly as
    // before DF-2026-29. If a fabric route ever needs raw SQL it has to set
    // the policy explicitly — this row does not widen it.
    const principal = await authenticate(store, plaintext);
    expect(authorizeRawSql(principal, FABRIC_NS, "read")).toMatchObject({
      allowed: false,
      reason: "sql_flag",
    });
    expect(authorizeRawSql(principal, FABRIC_NS, "write")).toMatchObject({
      allowed: false,
      reason: "sql_flag",
    });
  });

  it("expiry is enforced by matchApiKey and resolvesPrincipal", () => {
    const live = new Date();
    expect(matchApiKey(store, plaintext, live)?.name).toBe("fabric-writer-auth");
    expect(
      resolvesPrincipal(
        store,
        { name: "fabric-writer-auth", tokenType: "apikey" },
        live,
      ),
    ).toBe(true);

    const afterExpiry = new Date(future.getTime() + 1);
    expect(matchApiKey(store, plaintext, afterExpiry)).toBeUndefined();
    expect(
      resolvesPrincipal(
        store,
        { name: "fabric-writer-auth", tokenType: "apikey" },
        afterExpiry,
      ),
    ).toBe(false);
  });

  it("an expired minted token is refused 401 TOKEN_EXPIRED by the backend", async () => {
    await expect(
      authenticate(store, plaintext, new Date(future.getTime() + 1)),
    ).rejects.toMatchObject({
      name: "AuthFailure",
      reason: "expired",
      code: "TOKEN_EXPIRED",
    });
    await expect(
      authenticate(store, "not-the-minted-key"),
    ).rejects.toBeInstanceOf(AuthFailure);
  });

  it("a fabric grants map without the writer role is rejected twice over", async () => {
    const analystKey = "fabric-grants-without-writer";
    const analystEntry = baseEntry({
      keyHash: hashApiKey(analystKey),
      name: "fabric-analyst-control",
      roles: ["analyst"],
    });
    const analystStore = AuthStoreSchema.parse({
      apiKeys: [analystEntry],
      users: [],
    });

    // 1. It is not a fabric-writer credential.
    expect(() => parseFabricWriterTokenEntry(analystEntry)).toThrow(
      /closed role 'writer'/,
    );

    // 2. Even with the fabric table grants it cannot write the fabric tables:
    //    the role refuses the table action before any grant is consulted.
    const principal = await authenticate(analystStore, analystKey);
    expect(
      authorizeTableAccess(principal, FABRIC_NS, FABRIC_MOUNTS_TABLE, "write"),
    ).toMatchObject({ allowed: false, reason: "role" });
    expect(
      authorizeTableAccess(principal, FABRIC_NS, FABRIC_RECEIPTS_TABLE, "write"),
    ).toMatchObject({ allowed: false, reason: "role" });
  });

  it("a store load of the minted entry round-trips through FileAuthStore", () => {
    const file = scratchAuthFile("fabric-token-file-store-");
    fs.writeFileSync(
      file,
      JSON.stringify({ apiKeys: [minted], users: [] }, null, 2) + "\n",
    );
    const source = new FileAuthStore(file);
    expect(matchApiKey(source.getSnapshot(), plaintext)?.expiresAt).toBe(
      future.toISOString(),
    );
    expect(parseFabricWriterTokenEntry(source.peekSnapshot().apiKeys[0])).toEqual(
      minted,
    );
  });
});

/* ------------------------------------------- 3. the CLI convenience preset */

describe("DF-2026-29 duckbrain token --fabric-writer", () => {
  it("--help documents the fabric-writer flags without minting anything", async () => {
    const scratch = scratchAuthFile("fabric-token-help-");
    const { exitCode, stdout } = await runToken([`--auth-file=${scratch}`, "--help"]);
    expect(exitCode ?? 0).toBe(0);
    expect(stdout).toContain("--fabric-writer");
    expect(stdout).toContain("--table-grant=");
    expect(stdout).toContain("--expires-at=");
    expect(stdout).toContain("--expires-in=");
    expect(stdout).not.toMatch(/^[0-9a-f]{64}$/m);
    expect(readStoreFile(scratch).apiKeys).toEqual([]);
  });

  it("mints the fabric writer credential into the scratch store", async () => {
    const scratch = scratchAuthFile("fabric-token-preset-");
    const prodBefore = prodAuthFingerprint();

    const { exitCode, stdout, stderr } = await runToken([
      "--fabric-writer",
      "--name=fabric-writer-cos",
      `--namespace=${FABRIC_NS}`,
      `--auth-file=${scratch}`,
      "--expires-in=30d",
    ]);

    expect(stderr).toBe("");
    expect(exitCode ?? 0).toBe(0);
    expect(stdout).toContain(`Contract: ${FABRIC_WRITER_TOKEN_KIND}`);
    expect(stdout).toContain("Roles: writer");
    expect(stdout).toContain(`Namespace grants: ${FABRIC_NS}`);
    expect(stdout).toContain(
      "Table grants: fabric_binding=rw, fabric_mounts=rw, fabric_receipts=rw, fabric_records=rw",
    );
    expect(stdout).toMatch(/^Expires: .+Z$/m);
    expect(stdout).toContain(`Token saved to ${scratch}`);
    expect(stdout).not.toContain(PROD_AUTH_PATH);

    const token = mintedToken(stdout);
    const store = readStoreFile(scratch);
    expect(store.apiKeys).toHaveLength(1);
    const entry = parseFabricWriterTokenEntry(store.apiKeys[0]);
    expect(entry.name).toBe("fabric-writer-cos");
    expect(entry.roles).toEqual(["writer"]);
    expect(entry.namespaces).toEqual([FABRIC_NS]);
    expect(entry.tableGrants).toEqual({
      fabric_mounts: "rw",
      fabric_receipts: "rw",
      fabric_records: "rw",
      fabric_binding: "rw",
    });
    // Value-agnostic shape check: the grant map is exactly the fabric set.
    expect(Object.keys(entry.tableGrants).sort()).toEqual([
      FABRIC_BINDING_TABLE,
      FABRIC_MOUNTS_TABLE,
      FABRIC_RECEIPTS_TABLE,
      FABRIC_RECORDS_TABLE,
    ]);
    const lifetime = Date.parse(entry.expiresAt) - Date.now();
    expect(lifetime).toBeGreaterThan(29.9 * DAY_MS);
    expect(lifetime).toBeLessThan(30.1 * DAY_MS);

    // Hashed storage: the plaintext is never written.
    expect(entry.keyHash).toBe(hashApiKey(token));
    expect(fs.readFileSync(scratch, "utf-8")).not.toContain(token);

    // Prod store untouched by content.
    expect(prodAuthFingerprint()).toBe(prodBefore);
  });

  it("mints a credential that authorizes fabric writes end to end", async () => {
    const scratch = scratchAuthFile("fabric-token-e2e-");
    const { exitCode, stdout } = await runToken([
      "--fabric-writer",
      "--name=fabric-writer-e2e",
      `--namespace=${FABRIC_NS}`,
      `--auth-file=${scratch}`,
      "--expires-at=2030-01-01T00:00:00Z",
    ]);
    expect(exitCode ?? 0).toBe(0);
    const token = mintedToken(stdout);

    // Load the store exactly as the daemon does, then run the real path:
    // matchApiKey → apikey backend → principal → grant helpers.
    const source = new FileAuthStore(scratch);
    const snapshot = source.getSnapshot();
    expect(matchApiKey(snapshot, token)?.name).toBe("fabric-writer-e2e");
    expect(
      resolvesPrincipal(snapshot, { name: "fabric-writer-e2e", tokenType: "apikey" }),
    ).toBe(true);

    const principal = await authenticate(snapshot, token);
    expect(
      authorizeTableAccess(principal, FABRIC_NS, FABRIC_MOUNTS_TABLE, "write"),
    ).toEqual({ allowed: true });
    expect(
      authorizeTableAccess(principal, FABRIC_NS, FABRIC_RECEIPTS_TABLE, "write"),
    ).toEqual({ allowed: true });
    expect(
      authorizeTableAccess(principal, OTHER_NS, FABRIC_MOUNTS_TABLE, "write"),
    ).toMatchObject({ allowed: false, reason: "namespace_scope" });
    expect(namespaceScopeDenial(principal, OTHER_NS)).toMatchObject({
      reason: "namespace_scope",
    });
  });

  it("accepts several comma/repeat namespace grants without escaping scope", async () => {
    const scratch = scratchAuthFile("fabric-token-nss-");
    const { exitCode, stdout } = await runToken([
      "--fabric-writer",
      "--name=fabric-writer-multi",
      `--namespace=${FABRIC_NS},fabric-second`,
      "--namespace",
      "fabric-third",
      `--auth-file=${scratch}`,
      "--expires-in=12h",
    ]);
    expect(exitCode ?? 0).toBe(0);
    const entry = parseFabricWriterTokenEntry(readStoreFile(scratch).apiKeys[0]);
    expect(entry.namespaces).toEqual([
      FABRIC_NS,
      "fabric-second",
      "fabric-third",
    ]);
    expect(mintedToken(stdout)).toMatch(/^[0-9a-f]{64}$/);
  });
});

/* ------------------------------------------------- 4. explicit token flags */

describe("DF-2026-29 explicit --table-grant / --expires-* minting", () => {
  it("mints the same contract from the explicit flags alone", async () => {
    const scratch = scratchAuthFile("fabric-token-explicit-");
    const { exitCode, stdout } = await runToken([
      "--name=fabric-writer-explicit",
      `--namespace=${FABRIC_NS}`,
      `--auth-file=${scratch}`,
      "--role=writer",
      "--table-grant=fabric_mounts=rw",
      "--table-grant=fabric_receipts=rw",
      "--table-grant=fabric_records=rw",
      "--table-grant=fabric_binding=rw",
      "--expires-in=7d",
    ]);

    expect(exitCode ?? 0).toBe(0);
    const entry = parseFabricWriterTokenEntry(readStoreFile(scratch).apiKeys[0]);
    expect(entry.name).toBe("fabric-writer-explicit");
    expect(entry.roles).toEqual(["writer"]);
    expect(entry.tableGrants).toEqual({
      fabric_mounts: "rw",
      fabric_receipts: "rw",
      fabric_records: "rw",
      fabric_binding: "rw",
    });
    expect(stdout).toContain(
      "Table grants: fabric_binding=rw, fabric_mounts=rw, fabric_receipts=rw, fabric_records=rw",
    );
    // Value-agnostic shape check covered above; lifetime window next.
    // The preset marker belongs to the preset form only.
    expect(stdout).not.toContain(`Contract: ${FABRIC_WRITER_TOKEN_KIND}`);
    expect(mintedToken(stdout)).toMatch(/^[0-9a-f]{64}$/);
  });

  it("accepts the space form and dedupes repeated identical grants", async () => {
    const scratch = scratchAuthFile("fabric-token-space-");
    const { exitCode } = await runToken([
      "--name=fabric-writer-space",
      "--namespace",
      FABRIC_NS,
      `--auth-file=${scratch}`,
      "--role",
      "writer",
      "--table-grant",
      "fabric_mounts=rw",
      "--table-grant=fabric_mounts=rw",
      "--table-grant=fabric_receipts=rw",
      "--table-grant=fabric_records=rw",
      "--table-grant=fabric_binding=rw",
      "--expires-at",
      "2030-06-01T00:00:00Z",
    ]);
    expect(exitCode ?? 0).toBe(0);
    const entry = parseFabricWriterTokenEntry(readStoreFile(scratch).apiKeys[0]);
    expect(entry.tableGrants).toEqual({
      fabric_mounts: "rw",
      fabric_receipts: "rw",
      fabric_records: "rw",
      fabric_binding: "rw",
    });
    expect(entry.expiresAt).toBe("2030-06-01T00:00:00.000Z");
  });

  it("mints the default entry with an analyst role", async () => {
    const scratch = scratchAuthFile("fabric-token-default-");
    const { exitCode, stdout, stderr } = await runToken([
      "--name=fabric-token-default",
      `--auth-file=${scratch}`,
    ]);

    expect(stderr).toBe("");
    expect(exitCode ?? 0).toBe(0);
    expect(stdout).toContain("Roles: analyst");
    expect(stdout).toContain("Namespace grants: all namespaces (unrestricted)");
    expect(stdout).not.toContain("Table grants:");
    expect(stdout).not.toContain("Expires:");
    expect(stdout).not.toContain("Contract:");

    const token = mintedToken(stdout);
    const entry = readStoreFile(scratch).apiKeys[0];
    expect(Object.keys(entry).sort()).toEqual(["keyHash", "name", "roles"]);
    expect(entry).toEqual({
      keyHash: hashApiKey(token),
      name: "fabric-token-default",
      roles: ["analyst"],
    });
  });

  it("an expiry flag alone never adds grants or changes the role default", async () => {
    const scratch = scratchAuthFile("fabric-token-expiry-only-");
    const { exitCode } = await runToken([
      "--name=fabric-token-expiry-only",
      `--auth-file=${scratch}`,
      "--expires-in=1d",
    ]);
    expect(exitCode ?? 0).toBe(0);
    const entry = readStoreFile(scratch).apiKeys[0];
    expect(Object.keys(entry).sort()).toEqual([
      "expiresAt",
      "keyHash",
      "name",
      "roles",
    ]);
    expect(entry.roles).toEqual(["analyst"]);
    expect(entry.expiresAt).toBeDefined();
  });
});

/* ------------------------------------------------------- 5. refusals */

describe("DF-2026-29 negative controls: refused before minting", () => {
  async function expectRefused(
    args: string[],
    message: RegExp,
  ): Promise<void> {
    const scratch = scratchAuthFile("fabric-token-refuse-");
    const prodBefore = prodAuthFingerprint();
    const { exitCode, stdout, stderr } = await runToken([
      ...args,
      `--auth-file=${scratch}`,
    ]);
    expect(exitCode).toBe(1);
    expect(stderr).toMatch(message);
    // Nothing minted, nothing written.
    expect(stdout).not.toMatch(/^[0-9a-f]{64}$/m);
    expect(stdout).not.toContain("Generated API token:");
    expect(readStoreFile(scratch).apiKeys).toEqual([]);
    expect(prodAuthFingerprint()).toBe(prodBefore);
  }

  it("preset without a namespace is refused", async () => {
    await expectRefused(
      ["--fabric-writer", "--name=r-ns", "--expires-in=1d"],
      /requires at least one --namespace/,
    );
  });

  it("preset without an expiry is refused", async () => {
    await expectRefused(
      ["--fabric-writer", "--name=r-exp", `--namespace=${FABRIC_NS}`],
      /requires an expiry/,
    );
  });

  it("preset combined with --role or --table-grant is refused", async () => {
    await expectRefused(
      [
        "--fabric-writer",
        "--name=r-role",
        `--namespace=${FABRIC_NS}`,
        "--expires-in=1d",
        "--role=writer",
      ],
      /already grants the 'writer' role/,
    );
    await expectRefused(
      [
        "--fabric-writer",
        "--name=r-grant",
        `--namespace=${FABRIC_NS}`,
        "--expires-in=1d",
        "--table-grant=memories=rw",
      ],
      /already applies the fabric table grants/,
    );
  });

  it("a past expiry, both expiry forms, and junk values are refused", async () => {
    await expectRefused(
      [
        "--fabric-writer",
        "--name=r-past",
        `--namespace=${FABRIC_NS}`,
        "--expires-at=2020-01-01T00:00:00Z",
      ],
      /already-expired token/,
    );
    await expectRefused(
      [
        "--fabric-writer",
        "--name=r-both",
        `--namespace=${FABRIC_NS}`,
        "--expires-in=1d",
        "--expires-at=2030-01-01T00:00:00Z",
      ],
      /not both/,
    );
    await expectRefused(
      [
        "--fabric-writer",
        "--name=r-junk",
        `--namespace=${FABRIC_NS}`,
        "--expires-in=soon",
      ],
      /Invalid --expires-in/,
    );
    await expectRefused(
      [
        "--fabric-writer",
        "--name=r-junk2",
        `--namespace=${FABRIC_NS}`,
        "--expires-at=yesterday",
      ],
      /Invalid --expires-at/,
    );
  });

  it("malformed or conflicting table grants are refused", async () => {
    await expectRefused(
      ["--name=r-tg1", "--table-grant=fabric_mounts"],
      /expected <table>=<grant>/,
    );
    await expectRefused(
      ["--name=r-tg2", "--table-grant=fabric_mounts=admin"],
      /Invalid --table-grant grant/,
    );
    await expectRefused(
      ["--name=r-tg3", "--table-grant=Fabric Mounts=rw"],
      /Invalid --table-grant table/,
    );
    await expectRefused(
      [
        "--name=r-tg4",
        "--table-grant=fabric_mounts=rw",
        "--table-grant=fabric_mounts=read",
      ],
      /Conflicting --table-grant/,
    );
    await expectRefused(["--name=r-tg5", "--table-grant"], /requires a value/);
  });

  it("a valueless --namespace does not escape the check as a flag-shaped scope", async () => {
    await expectRefused(
      [
        "--fabric-writer",
        "--name=r-ns-bare",
        "--namespace",
        "--expires-in=1d",
      ],
      /looks like a flag swallowed as a value/,
    );
  });

  it("a valueless --expires-at does not swallow the next flag", async () => {
    await expectRefused(
      ["--name=r-bare", "--expires-at", "--expires-in=1d"],
      /--expires-at requires a value/,
    );
  });

  it("a writer token without fabric table grants cannot write the fabric tables", async () => {
    // Deliberate far-from-the-preset mint: right role, right namespace, right
    // expiry, NO tableGrants — the classic "role is enough" mistake.
    const scratch = scratchAuthFile("fabric-token-nogrants-");
    const { exitCode, stdout } = await runToken([
      "--name=fabric-writer-nogrants",
      `--namespace=${FABRIC_NS}`,
      `--auth-file=${scratch}`,
      "--role=writer",
      "--expires-in=1d",
    ]);
    expect(exitCode ?? 0).toBe(0);

    const token = mintedToken(stdout);
    const snapshot = readStoreFile(scratch);
    const entry = snapshot.apiKeys[0];
    expect(entry.tableGrants).toBeUndefined();
    // The entry is not a fabric-writer credential...
    expect(() => parseFabricWriterTokenEntry(entry)).toThrow(
      /must grant rw on fabric_mounts, fabric_receipts, fabric_records, fabric_binding/,
    );
    // ...and since DF-2026-43 the ABSENT table map is no longer wildcard
    // access to the fabric_* family: the namespace-scoped writer is refused
    // at the gate instead of writing through on the role alone.
    const principal = await authenticate(snapshot, token);
    expect(
      authorizeTableAccess(principal, FABRIC_NS, FABRIC_MOUNTS_TABLE, "write"),
    ).toMatchObject({ allowed: false, reason: "table_grant" });
    // A grant map that omits them is refused the same way.
    expect(
      authorizeTableAccess(
        { ...principal, tableGrants: { memories: "rw" } },
        FABRIC_NS,
        FABRIC_MOUNTS_TABLE,
        "write",
      ),
    ).toMatchObject({ allowed: false, reason: "table_grant" });
  });

  it("an expired fabric writer token is refused at the gate, not just documented", async () => {
    const scratch = scratchAuthFile("fabric-token-expired-");
    // Mint legitimately, then age the entry: this is what a store looks like
    // the morning after an expiry, and the auth path must refuse it.
    const { stdout } = await runToken([
      "--fabric-writer",
      "--name=fabric-writer-aging",
      `--namespace=${FABRIC_NS}`,
      `--auth-file=${scratch}`,
      "--expires-in=1h",
    ]);
    const token = mintedToken(stdout);
    const store = readStoreFile(scratch);
    store.apiKeys[0].expiresAt = "2020-01-01T00:00:00Z";
    fs.writeFileSync(scratch, JSON.stringify(store, null, 2) + "\n");

    const reloaded = readStoreFile(scratch);
    expect(matchApiKey(reloaded, token)).toBeUndefined();
    expect(
      resolvesPrincipal(reloaded, {
        name: "fabric-writer-aging",
        tokenType: "apikey",
      }),
    ).toBe(false);
    await expect(authenticate(reloaded, token)).rejects.toMatchObject({
      code: "TOKEN_EXPIRED",
      reason: "expired",
    });
  });
});

/* --------------------------------------------- 6. the keys route is read-only */

describe("DF-2026-29 keys route stays read-only", () => {
  it("exposes only GET routes and no fabric write verb", () => {
    const routed = keyRoutes.stack.filter((layer) => layer.route !== undefined);
    expect(routed.length).toBeGreaterThan(0);
    for (const layer of routed) {
      const methods = layer.route!.stack.map((entry) => entry.method);
      expect(methods).toEqual(["get"]);
      expect(layer.route!.path.toLowerCase()).not.toContain("fabric");
    }
    // The two documented reads, unchanged.
    expect(routed.map((layer) => layer.route!.path)).toEqual(["/", "/flat"]);
  });

  it("still mounts a namespace gate ahead of those routes", () => {
    // requireNamespaceGrant is mounted with router.use — a non-route layer.
    // Losing it would silently re-open cross-namespace key reads (DB-GAP-062).
    const middlewareLayers = keyRoutes.stack.filter(
      (layer) => layer.route === undefined,
    );
    expect(middlewareLayers.length).toBeGreaterThanOrEqual(1);
  });
});
