/**
 * AUTH-TOKEN-MINT-001 — minting a least-privilege principal over the SHIPPED
 * surfaces, and proving the grant it mints is the grant that is enforced.
 *
 * The row's complaint was concrete: `duckbrain token` could only write `roles`
 * and `namespaces`, there was no HTTP or MCP key management at all, and the
 * shipped demo therefore HAND-WROTE auth.json to get a read-only reader. This
 * suite drives the real stack — `createHttpServer` with a scratch auth file and
 * a scratch namespaces root — so what it proves is what the demo runs:
 *
 *  AC1  a mint carries name/namespace/role/per-table grants/expiry/sql, and a
 *       grant naming an UNDECLARED table is fatal at mint (typo ⇒ no credential)
 *  AC2  the same capability is on REST (POST/GET/DELETE /api/admin/tokens),
 *       admin-only, audited, secret returned exactly once
 *  AC3  a reader holding `cards=read` READS and is refused on write with
 *       reason `table_grant` (the demo's assertion, over HTTP not auth.json)
 *  AC4  the five named cases: reader write denied with table_grant; expired
 *       token refused; undeclared grant refused at mint; the denial audited;
 *       a minted token works WITHOUT a restart (hot reload)
 *
 * Hermeticity: every store is a fresh temp file, and the namespaces root is a
 * fresh temp dir, so nothing here can touch ~/.duckbrain/auth.json (DB-GAP-041).
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import fs from "fs";
import http from "http";
import os from "os";
import path from "path";
import type { Express } from "express";

import { createHttpServer } from "../../cli/http";
import { runHumanCLI } from "../../cli/human";
import { hashApiKey } from "../../auth/storeSchema";
import { invalidateTableRegistry } from "../../schema/table-registry";
import {
  flushDenialAuditsForTests,
  flushTokenAuditsForTests,
  readAuditRows,
  readServerDenials,
  readTokenAuditRows,
} from "../../serialization/audit";

const NS = "taskboard";
const TABLES = ["boards", "columns", "cards"] as const;
const ADMIN_KEY = "admin-key-auth001";

let root = "";
let authFile = "";
let app: Express;
let server: http.Server;
let baseUrl = "";

/** A namespace with declared tables — the AC1 validation target. */
function seedNamespace(): void {
  const nsDir = path.join(root, NS);
  for (const table of TABLES) {
    fs.mkdirSync(path.join(nsDir, "tables", table), { recursive: true });
    fs.writeFileSync(path.join(nsDir, "tables", table, "current.jsonl"), "", "utf-8");
  }
  const tables: Record<string, unknown> = {};
  for (const table of TABLES) {
    tables[table] = {
      schemaVersion: 1,
      storage: { path: `tables/${table}/current.jsonl` },
      rowShape: "object",
      keyColumns: ["id"],
      columns: [
        { name: "id", type: "string", nullable: false },
        { name: "title", type: "string", nullable: true },
      ],
    };
  }
  fs.writeFileSync(
    path.join(nsDir, "schema.json"),
    JSON.stringify({ schemaVersion: 1, tables, views: {} }),
    "utf-8",
  );
}

/** The admin credential, already hashed so startup never rewrites the store. */
function seedAuthFile(): void {
  authFile = path.join(root, "auth.json");
  fs.writeFileSync(
    authFile,
    JSON.stringify({
      users: [],
      apiKeys: [
        { name: "root", keyHash: hashApiKey(ADMIN_KEY), roles: ["admin"] },
        { name: "legacy-db6", keyHash: hashApiKey("legacy-db6-key") },
      ],
    }),
    "utf-8",
  );
}

interface HttpResult {
  status: number;
  body: any;
  text: string;
}

function request(
  method: string,
  requestPath: string,
  opts: { key?: string | null; body?: unknown } = {},
): Promise<HttpResult> {
  return new Promise((resolve, reject) => {
    const payload = opts.body === undefined ? undefined : JSON.stringify(opts.body);
    const headers: Record<string, string> = { Host: "127.0.0.1" };
    if (payload !== undefined) {
      headers["Content-Type"] = "application/json";
      headers["Content-Length"] = String(Buffer.byteLength(payload));
    }
    if (opts.key !== null && opts.key !== undefined) headers["x-api-key"] = opts.key;
    const req = http.request(
      { hostname: "127.0.0.1", port: Number(new URL(baseUrl).port), path: requestPath, method, headers },
      (res) => {
        let text = "";
        res.on("data", (chunk: Buffer) => (text += chunk.toString()));
        res.on("end", () => {
          let parsed: any = text;
          try {
            parsed = JSON.parse(text);
          } catch {
            // non-JSON body — keep the raw text
          }
          resolve({ status: res.statusCode ?? 0, body: parsed, text });
        });
      },
    );
    req.on("error", reject);
    if (payload !== undefined) req.write(payload);
    req.end();
  });
}

function storeEntries(): any[] {
  return JSON.parse(fs.readFileSync(authFile, "utf-8")).apiKeys ?? [];
}

function entryNamed(name: string): any | undefined {
  return storeEntries().find((entry) => entry.name === name);
}

async function mint(overrides: Record<string, unknown>): Promise<HttpResult> {
  return request("POST", "/api/admin/tokens", {
    key: ADMIN_KEY,
    body: {
      namespaces: [NS],
      roles: ["writer"],
      ...overrides,
    },
  });
}

beforeAll(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "duckbrain-auth001-"));
  process.env.DUCKBRAIN_NAMESPACES_PATH = root;
  process.env.DUCKBRAIN_CONFIG_PATH = path.join(root, "duckbrain.config.json");
  seedNamespace();
  seedAuthFile();
  invalidateTableRegistry();

  app = createHttpServer({
    authType: "apikey",
    authFile,
    namespacesPath: root,
    rateLimit: 100_000,
  } as never);
  server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  baseUrl = `http://127.0.0.1:${address && typeof address !== "string" ? address.port : 0}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  fs.rmSync(root, { recursive: true, force: true });
});

beforeEach(() => {
  invalidateTableRegistry();
});

describe("DB-6 legacy key transition", () => {
  it("defaults to read-only and explicitly rotates to admin with an audit actor", async () => {
    const read = await request("GET", `/api/ns/${NS}/tables/cards`, { key: "legacy-db6-key" });
    const write = await request("POST", `/api/ns/${NS}/tables/cards`, {
      key: "legacy-db6-key", body: { id: "db6-denied" },
    });
    expect(read.status).toBe(200);
    expect(write.status).toBe(403);
    const namespace = await request("POST", "/api/namespaces", {
      key: "legacy-db6-key", body: { name: "db6-forbidden" },
    });
    expect(namespace.status).toBe(403);
    expect(fs.existsSync(path.join(root, "db6-forbidden"))).toBe(false);
    expect((await request("DELETE", `/api/namespaces/${NS}`, {
      key: "legacy-db6-key", body: { confirm: true },
    })).status).toBe(403);
    console.log(`DB-6 default key: read=${read.status}, write=${write.status} (read-only)`);
    const promotion = await request("POST", "/api/admin/tokens", {
      key: ADMIN_KEY, body: { name: "legacy-db6", roles: ["admin"], replace: true },
    });
    expect(promotion.status).toBe(201);
    expect(promotion.body.summary.roles).toEqual(["admin"]);
    expect((await request("GET", "/api/admin/tokens", { key: promotion.body.token })).status).toBe(200);
    expect((await request("GET", "/api/admin/tokens", { key: "legacy-db6-key" })).status).toBe(401);
    await flushTokenAuditsForTests();
    const audit = readTokenAuditRows(root).find((row) => row.op === "token.mint" && row.token === "legacy-db6" && row.outcome === "accepted");
    expect(audit?.principal).toBe("root");
    console.log(`DB-6 explicit promotion audit actor: ${audit?.principal}`);
  });
});

describe("AUTH-TOKEN-MINT-001 HTTP: admin mint, enforcement, audit", () => {
  it("AC1/AC2/AC4(e): admin mints a scoped reader and it works on the NEXT request (hot reload)", async () => {
    const minted = await mint({
      name: "reader",
      tableGrants: { boards: "read", columns: "read", cards: "read" },
      sql: { read: true },
      expiresIn: 3600,
    });

    expect(minted.status).toBe(201);
    expect(minted.body.token).toMatch(/^[0-9a-f]{64}$/);
    expect(minted.body.summary).toMatchObject({
      name: "reader",
      roles: ["writer"],
      namespaces: [NS],
      tableGrants: { boards: "read", columns: "read", cards: "read" },
      sql: { read: true },
    });
    expect(typeof minted.body.summary.expiresAt).toBe("string");

    // The store holds a DIGEST, never the secret.
    const entry = entryNamed("reader");
    expect(entry.keyHash).toBe(hashApiKey(minted.body.token));
    expect(entry.keyHash).not.toContain(minted.body.token);
    expect(fs.readFileSync(authFile, "utf-8")).not.toContain(minted.body.token);

    // Same server instance — no restart, no reload call: the minted principal
    // can already reach the table it was granted.
    const read = await request("GET", `/api/ns/${NS}/tables/cards`, {
      key: minted.body.token,
    });
    expect(read.status).toBe(200);
  });

  it("AC3/AC4(a): the reader is refused on write with reason `table_grant`", async () => {
    const reader = entryNamed("reader");
    expect(reader).toBeDefined();
    const minted = await mint({ name: "reader2", tableGrants: { cards: "read" } });
    expect(minted.status).toBe(201);

    const denied = await request("POST", `/api/ns/${NS}/tables/cards`, {
      key: minted.body.token,
      body: { id: "card-1", title: "nope" },
    });
    expect(denied.status).toBe(403);
    expect(denied.body.code).toBe("FORBIDDEN");
    // The reason the demo asserts, on the wire — not buried in the message.
    expect(denied.body.reason).toBe("table_grant");
  });

  it("AC4(d): the denial is audited with the acting principal and table", async () => {
    // Denials are written through the server's non-blocking sink; the ledger
    // itself is the namespace's SUPA-2 audit (the namespace exists here).
    await flushDenialAuditsForTests();
    const rows = readAuditRows(root, NS);
    const row = rows.find(
      (entry) =>
        entry.reason === "table_grant" &&
        entry.principal === "reader2" &&
        entry.table === "cards",
    );
    expect(row).toBeDefined();
    expect(row!.op).toBe("tables.write");
    expect(row!.outcome).toBe("denied");
  });

  it("AC1/AC4(c): a grant naming an UNDECLARED table is fatal at mint", async () => {
    const refused = await mint({
      name: "typo",
      tableGrants: { cardz: "read" },
    });
    expect(refused.status).toBe(400);
    expect(refused.body.code).toBe("UNDECLARED_TABLE");
    expect(refused.body.error).toContain("cardz");
    // The refusal names the tables that DO exist, so the fix is obvious.
    expect(refused.body.error).toContain("cards");
    expect(entryNamed("typo")).toBeUndefined();
  });

  it("AC4(b): an already-past expiry is refused at mint and nothing is minted", async () => {
    const refused = await mint({
      name: "expired",
      tableGrants: { cards: "read" },
      expiresAt: new Date(Date.now() - 60_000).toISOString(),
    });
    expect(refused.status).toBe(400);
    expect(refused.body.code).toBe("EXPIRY_IN_PAST");
    expect(entryNamed("expired")).toBeUndefined();
  });

  it("AC4(b): a token that expires later is refused with TOKEN_EXPIRED, no restart", async () => {
    const minted = await mint({
      name: "short-lived",
      tableGrants: { cards: "read" },
      expiresIn: 1,
    });
    expect(minted.status).toBe(201);
    // Before expiry it authenticates.
    const live = await request("GET", `/api/ns/${NS}/tables/cards`, {
      key: minted.body.token,
    });
    expect(live.status).toBe(200);
    await new Promise((resolve) => setTimeout(resolve, 1200));
    const dead = await request("GET", `/api/ns/${NS}/tables/cards`, {
      key: minted.body.token,
    });
    expect(dead.status).toBe(401);
    expect(dead.body.code).toBe("TOKEN_EXPIRED");
  });

  it("AC2: listing never leaks a secret or a digest; revoke takes effect on the next request", async () => {
    const listed = await request("GET", "/api/admin/tokens", { key: ADMIN_KEY });
    expect(listed.status).toBe(200);
    const names = listed.body.tokens.map((token: any) => token.name);
    expect(names).toContain("reader");
    expect(JSON.stringify(listed.body)).not.toContain("$sha256$");
    expect(JSON.stringify(listed.body)).not.toMatch(/[0-9a-f]{64}/);

    const readerToken = (
      await mint({ name: "revocable", tableGrants: { cards: "read" } })
    ).body.token as string;
    expect(
      (await request("GET", `/api/ns/${NS}/tables/cards`, { key: readerToken })).status,
    ).toBe(200);

    const revoked = await request("DELETE", "/api/admin/tokens/revocable", {
      key: ADMIN_KEY,
    });
    expect(revoked.status).toBe(200);
    expect(revoked.body).toMatchObject({ revoked: true, token: { name: "revocable" } });

    // Same server instance: the credential is gone immediately.
    const after = await request("GET", `/api/ns/${NS}/tables/cards`, { key: readerToken });
    expect(after.status).toBe(401);
    expect(entryNamed("revocable")).toBeUndefined();

    const again = await request("DELETE", "/api/admin/tokens/revocable", { key: ADMIN_KEY });
    expect(again.status).toBe(404);
    expect(again.body.code).toBe("TOKEN_NOT_FOUND");
  });

  it("AC2: a non-admin principal cannot mint (403 reason `role`, refusal audited)", async () => {
    const minted = await mint({ name: "writer-only", tableGrants: { cards: "read" } });
    expect(minted.status).toBe(201);

    const refused = await request("POST", "/api/admin/tokens", {
      key: minted.body.token,
      body: { name: "escalation", roles: ["admin"] },
    });
    expect(refused.status).toBe(403);
    expect(refused.body.reason).toBe("role");
    expect(entryNamed("escalation")).toBeUndefined();

    await flushDenialAuditsForTests();
    // The admin gate is the SAME `requireRole` the destructive ops use, so its
    // refusal is a REST denial row (`require_role:admin`) — not a token-sink
    // row. Prove the audit rather than assume it.
    const denials = readServerDenials(root);
    const denial = denials.find(
      (row) =>
        row.outcome === "denied" &&
        row.principal === "writer-only" &&
        row.reason === "role",
    );
    expect(denial).toBeDefined();
    expect(denial!.op).toBe("require_role:admin");
  });

  it("AC2: mint/list/revoke are all audited in the token sink (names only)", async () => {
    await flushTokenAuditsForTests();
    const rows = readTokenAuditRows(root);
    const ops = new Set(rows.map((row) => row.op));
    expect(ops.has("token.mint")).toBe(true);
    expect(ops.has("token.list")).toBe(true);
    expect(ops.has("token.revoke")).toBe(true);
    // Every row names the token, and none of them carries the secret.
    const text = fs.readFileSync(
      path.join(root, ".duckbrain-audit", "tokens.jsonl"),
      "utf-8",
    );
    expect(text).not.toMatch(/^[0-9a-f]{64}$/m);
    expect(rows.every((row) => typeof row.token === "string")).toBe(true);
  });

  it("AC1: the CLI mints through the same contract, and typo/unknown-sql are refused before mint", async () => {
    const cliAuth = path.join(root, "cli-auth.json");
    const previousExit = process.exitCode;
    const logs: string[] = [];
    const errors: string[] = [];
    const logSpy = console.log;
    const errSpy = console.error;
    console.log = (...args: any[]) => void logs.push(args.map(String).join(" "));
    console.error = (...args: any[]) => void errors.push(args.map(String).join(" "));
    const runCli = async (args: string[]) => {
      logs.length = 0;
      errors.length = 0;
      process.exitCode = undefined;
      try {
        await runHumanCLI("token", args);
        return { exitCode: process.exitCode, stdout: logs.join("\n"), stderr: errors.join("\n") };
      } finally {
        process.exitCode = previousExit;
      }
    };
    try {
      const refused = await runCli([
        "create",
        "--name=cli-typo",
        `--auth-file=${cliAuth}`,
        `--namespace=${NS}`,
        "--role=writer",
        "--table-grant=cardz=read",
      ]);
      expect(refused.exitCode).toBe(1);
      expect(refused.stderr).toContain("cardz");
      expect(refused.stderr).toContain("cards");

      const badScope = await runCli([
        "create",
        "--name=cli-sql",
        `--auth-file=${cliAuth}`,
        `--namespace=${NS}`,
        "--sql-scope=everything",
      ]);
      expect(badScope.exitCode).toBe(1);
      expect(badScope.stderr).toContain("everything");

      const ok = await runCli([
        "create",
        "--name=cli-reader",
        `--auth-file=${cliAuth}`,
        `--namespace=${NS}`,
        "--role=writer",
        "--table-grant=cards=read",
        "--table-grant=boards=read",
        "--sql-scope=read",
        "--expires-in=30d",
        "--json",
      ]);
      expect(ok.exitCode ?? 0).toBe(0);
      const result = JSON.parse(ok.stdout.trim().split("\n").pop()!);
      expect(result.token).toMatch(/^[0-9a-f]{64}$/);
      expect(result.tableGrants).toEqual({ boards: "read", cards: "read" });
      expect(result.sql).toEqual({ read: true, write: false });
      expect(result.expiresAt).toBeTruthy();
      expect(fs.readFileSync(cliAuth, "utf-8")).not.toContain(result.token);

      const duplicated = await runCli([
        "create",
        "--name=cli-reader",
        `--auth-file=${cliAuth}`,
        `--namespace=${NS}`,
      ]);
      expect(duplicated.exitCode).toBe(1);
      expect(duplicated.stderr).toContain("already exists");

      const replaced = await runCli([
        "create",
        "--name=cli-reader",
        `--auth-file=${cliAuth}`,
        `--namespace=${NS}`,
        "--replace",
      ]);
      expect(replaced.exitCode ?? 0).toBe(0);

      const listed = await runCli(["list", `--auth-file=${cliAuth}`, "--json"]);
      const listedBody = JSON.parse(listed.stdout.trim().split("\n").pop()!);
      expect(listedBody.tokens.map((token: any) => token.name)).toEqual(["cli-reader"]);

      const gone = await runCli(["revoke", "cli-reader", `--auth-file=${cliAuth}`]);
      expect(gone.exitCode ?? 0).toBe(0);
      const emptied = await runCli(["list", `--auth-file=${cliAuth}`, "--json"]);
      expect(JSON.parse(emptied.stdout.trim().split("\n").pop()!).tokens).toEqual([]);
    } finally {
      console.log = logSpy;
      console.error = errSpy;
      process.exitCode = previousExit;
    }
  });
});
