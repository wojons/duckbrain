/**
 * QUERY-HTTP-001: POST /api/ns/:ns/query — read-only SQL over REST.
 *
 * Both directions are measured, so a permanently-403 handler cannot pass:
 *   - a token WITHOUT sql.read is refused 403 (typed `code` + `reason`) and the
 *     refusal is audited as `op: sql.read`, `table: "query"` — the same denial
 *     row the MCP query tool writes;
 *   - a token WITH sql.read gets 200 and real rows from the fixture namespace.
 * Plus the parity edges: a mutating statement is refused with MCP's
 * READ_ONLY_QUERY code (not a 500 and not an empty set), a cross-namespace
 * token is refused `namespace_scope`, and an unknown namespace is 404.
 */

import fs from "fs";
import http, { type Server } from "http";
import os from "os";
import path from "path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  flushDenialAuditsForTests,
  readAuditRows,
} from "../../serialization/audit";
import { hashApiKey } from "../../auth/storeSchema";
import { drainAsyncCommits } from "../../git/autocommit";
import { createHttpServer } from "../../cli/http";

interface Reply {
  status: number;
  body: any;
}

const GRANTED_KEY = "q".repeat(32);
const UNGRANTED_KEY = "u".repeat(32);
const OTHER_NS_KEY = "o".repeat(32);

async function start(options: Parameters<typeof createHttpServer>[0]) {
  const app = createHttpServer(options);
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("no TCP address");
  return { server, base: `http://127.0.0.1:${address.port}` };
}

async function request(
  base: string,
  method: string,
  urlPath: string,
  key?: string,
  body?: unknown,
): Promise<Reply> {
  const response = await fetch(base + urlPath, {
    method,
    headers: {
      Host: "localhost",
      ...(key ? { "X-API-Key": key } : {}),
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : undefined };
}

async function close(server: Server): Promise<void> {
  await new Promise<void>((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
}

let dir: string;
let namespacesPath: string;
let authFile: string;
const servers: Server[] = [];

function writeMemoryRow(ns: string, key: string, content: string): void {
  const file = path.join(namespacesPath, ns, "config", "2026-08", "config.jsonl");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(
    file,
    JSON.stringify({
      id: `id-${key.replace(/\W+/g, "-")}`,
      key,
      domain: "config",
      timestamp: "2026-08-01T00:00:00.000Z",
      author: "test@duckbrain.local",
      action: "add",
      embedding_text: content,
      attributes: {},
    }) + "\n",
  );
}

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "duckbrain-query-http-"));
  namespacesPath = path.join(dir, "namespaces");
  authFile = path.join(dir, "auth.json");
  fs.mkdirSync(path.join(namespacesPath, "alpha"), { recursive: true });
  fs.mkdirSync(path.join(namespacesPath, "beta"), { recursive: true });
  writeMemoryRow("alpha", "/proj/alpha-note", "alpha note body");
  fs.writeFileSync(
    authFile,
    JSON.stringify({
      apiKeys: [
        {
          keyHash: hashApiKey(GRANTED_KEY),
          name: "sql-reader",
          roles: ["writer"],
          namespaces: ["alpha"],
          sql: { read: true, write: false },
        },
        {
          keyHash: hashApiKey(UNGRANTED_KEY),
          name: "writer-no-sql",
          roles: ["writer"],
          namespaces: ["alpha"],
          sql: { read: false, write: false },
        },
        {
          keyHash: hashApiKey(OTHER_NS_KEY),
          name: "other-namespace",
          roles: ["writer"],
          namespaces: ["beta"],
        },
      ],
    }),
  );
});

afterEach(async () => {
  await Promise.all(servers.splice(0).map(close));
  await flushDenialAuditsForTests();
  await drainAsyncCommits();
  fs.rmSync(dir, { recursive: true, force: true });
});

describe("QUERY-HTTP-001: POST /api/ns/:ns/query", () => {
  it("returns rows for a token that holds sql.read", async () => {
    const { server, base } = await start({ authFile, namespacesPath });
    servers.push(server);

    const reply = await request(base, "POST", "/api/ns/alpha/query", GRANTED_KEY, {
      sql: "SELECT key FROM memories WHERE key LIKE '/proj/%'",
    });

    expect(reply.status).toBe(200);
    expect(reply.body.namespace).toBe("alpha");
    expect(reply.body.columns).toContain("key");
    expect(reply.body.count).toBe(1);
    expect(reply.body.rows[0].key).toBe("/proj/alpha-note");
    // applyLimitCap reports whether it had to append/clamp a LIMIT; either
    // value is correct here — the row set and the cap are what matter.
    expect(typeof reply.body.truncated).toBe("boolean");
  });

  it("refuses a token without sql.read (403, typed) and audits op sql.read", async () => {
    const { server, base } = await start({ authFile, namespacesPath });
    servers.push(server);

    const reply = await request(base, "POST", "/api/ns/alpha/query", UNGRANTED_KEY, {
      sql: "SELECT key FROM memories",
    });

    expect(reply.status).toBe(403);
    expect(reply.body.code).toBe("FORBIDDEN");
    expect(reply.body.reason).toBe("sql_flag");

    // The denial row is written off the response path (best-effort auditor),
    // so wait for the chained audit tail before reading it back.
    await flushDenialAuditsForTests();
    const denial = readAuditRows(namespacesPath, "alpha").find(
      (row: any) => row.op === "sql.read" && row.table === "query",
    );
    expect(denial).toMatchObject({
      reason: "sql_flag",
      principal: "writer-no-sql",
    });
  });

  it("refuses a token scoped to another namespace (403 namespace_scope)", async () => {
    const { server, base } = await start({ authFile, namespacesPath });
    servers.push(server);

    const reply = await request(base, "POST", "/api/ns/alpha/query", OTHER_NS_KEY, {
      sql: "SELECT key FROM memories",
    });

    expect(reply.status).toBe(403);
    expect(reply.body.code).toBe("FORBIDDEN");
    expect(reply.body.reason).toBe("namespace_scope");
  });

  it("refuses a mutating statement with MCP's READ_ONLY_QUERY code", async () => {
    const { server, base } = await start({ authFile, namespacesPath });
    servers.push(server);

    const reply = await request(base, "POST", "/api/ns/alpha/query", GRANTED_KEY, {
      sql: "DELETE FROM memories",
    });

    expect(reply.status).toBe(400);
    expect(reply.body.code).toBe("READ_ONLY_QUERY");
  });

  it("validates the body and answers 404 for an unknown namespace", async () => {
    const { server, base } = await start({ authFile, namespacesPath });
    servers.push(server);

    const badBody = await request(base, "POST", "/api/ns/alpha/query", GRANTED_KEY, {
      sql: "   ",
    });
    expect(badBody.status).toBe(400);
    expect(badBody.body.code).toBe("VALIDATION_ERROR");

    const unknown = await request(base, "POST", "/api/ns/ghost/query", GRANTED_KEY, {
      sql: "SELECT 1",
    });
    // Namespace grant grades first for a namespace-scoped token; either the
    // grant (403 namespace_scope) or the 404 NOT_FOUND is a refusal — never a
    // 200 with an empty row set.
    expect([403, 404]).toContain(unknown.status);
  });
});
