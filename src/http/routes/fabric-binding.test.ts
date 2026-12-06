/**
 * DF-2026-31 — fabric binding registry + GET /api/fabric/v1/binding.
 *
 * The row's acceptance: RED at the parent (no mounted binding route), GREEN
 * here with a session-store join returning the binding key, the namespace, a
 * mount URI, mode, grade, last_receipt_turn and last_activity_at, plus a
 * negative control where a missing/inconsistent binding is fail-closed to
 * grade `unknown` — never a fabricated declared/verified.
 *
 * What is REAL in this file (no mocks of the surface under test):
 *   - the declared `fabric_binding` table is created by the production
 *     `ensureFabricBindingTable()` (declareTable → schema.json), and rows are
 *     written by the production `upsertFabricBinding()` (which goes through
 *     the house PUT core `upsertTableRow`);
 *   - reads go over a real express stack mounted exactly as integration will
 *     mount it (`app.use(FABRIC_API_PREFIX, createFabricBindingRoutes())`) and
 *     through the real DuckDB declared-table SELECT plan;
 *   - the only fixture is the PLUGIN-side gateway session store, which is
 *     where the protocol puts the canonical identity join ("There is no
 *     session store in DuckBrain — the canonical identity join lives in the
 *     PLUGIN"). Only `session_id` crosses the wire.
 *
 * The join's mount URI is composed from the namespace the route returns plus
 * the row's project — mount ROWS belong to the mounts verb (a different row),
 * so this test proves the binding half of the join rather than inventing a
 * mounts table here.
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import express, { Request, Response, NextFunction } from "express";
import crypto from "crypto";
import fs from "fs";
import { drainAsyncCommits } from "../../git/autocommit";
import os from "os";
import path from "path";
import { createServer, type Server } from "http";

import { createFabricBindingRoutes, FABRIC_API_PREFIX, FABRIC_BINDING_ROUTE_PATH, FABRIC_PROTOCOL_MAJOR } from "./fabric-binding";
import { createTableRoutes } from "./tables";
import {
  FABRIC_BINDING_COLUMNS,
  FABRIC_BINDING_NAMESPACE,
  FABRIC_BINDING_PRIMARY,
  FABRIC_BINDING_TABLE,
  FabricBindingConflictError,
  FabricBindingSchemaError,
  ensureFabricBindingTable,
  readFabricBinding,
  upsertFabricBinding,
} from "../../fabric/binding-registry";
import {
  getTable,
  invalidateTableRegistry,
  namespaceDir,
} from "../../schema/table-registry";
import { appendRowsToTable } from "../../duckdb/table-store";
import { invalidateNamespaceSchema } from "../../serialization/schemaRegistry";
import { declareTable } from "../../tables/declare";
import { ApiError } from "../middleware/errorHandler";
import type { AuthPrincipal } from "../../auth/middleware";

// ---------------------------------------------------------------------------
// real express stack, mounted the way integration will mount it
// ---------------------------------------------------------------------------

function createApp(): express.Express {
  return createAuthedApp(undefined);
}

/** DF-2026-37 — the same stack with a real principal injected via req.user. */
function createAuthedApp(principal: AuthPrincipal | undefined): express.Express {
  const app = express();
  app.use(express.json());
  app.use((req: express.Request, _res: express.Response, next: express.NextFunction) => {
    (req as express.Request & { user?: unknown }).user = principal;
    next();
  });
  app.use(FABRIC_API_PREFIX, createFabricBindingRoutes());
  // House flat-envelope error handler (the shape src/http/middleware's own
  // errorHandler emits for ApiError).
  app.use((err: any, _req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) return next(err);
    if (err instanceof ApiError) {
      res.status(err.status).json({ error: err.message, code: err.code });
      return;
    }
    res.status(500).json({ error: "Internal server error", code: "INTERNAL_ERROR" });
  });
  app.use((req: Request, res: Response) => {
    res.status(404).json({
      error: `Route ${req.method} ${req.path} not found`,
      code: "ROUTE_NOT_FOUND",
    });
  });
  return app;
}

interface HttpResult {
  status: number;
  body: any;
  text: string;
}

function httpRequest(
  app: express.Express,
  method: string,
  reqPath: string,
  opts: { headers?: Record<string, string>; body?: unknown } = {},
): Promise<HttpResult> {
  return new Promise((resolve, reject) => {
    const server: Server = createServer(app);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      const port = addr && typeof addr !== "string" ? addr.port : 0;
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const http = require("http");
      const options: any = {
        hostname: "127.0.0.1",
        port,
        path: reqPath,
        method,
        headers: {
          Host: "localhost",
          ...(opts.body !== undefined && !opts.headers?.["Content-Type"]
            ? { "Content-Type": "application/json" }
            : {}),
          ...(opts.headers ?? {}),
        },
      };
      const req = http.request(options, (res: any) => {
        let data = "";
        res.setEncoding("utf-8");
        res.on("data", (chunk: string) => {
          data += chunk;
        });
        res.on("end", () => {
          server.close();
          let parsed: any = data;
          try {
            parsed = data === "" ? null : JSON.parse(data);
          } catch {
            /* non-JSON body stays raw */
          }
          resolve({ status: res.statusCode, body: parsed, text: data });
        });
      });
      req.on("error", (err: Error) => {
        server.close();
        reject(err);
      });
      if (opts.body !== undefined) {
        req.write(typeof opts.body === "string" ? opts.body : JSON.stringify(opts.body));
      }
      req.end();
    });
  });
}

const V1 = { "X-Fabric-Version": "1" };

function bindingUrl(sessionId: string, extra: Record<string, string> = {}): string {
  const query = new URLSearchParams({ session_id: sessionId, ...extra });
  return `${FABRIC_BINDING_ROUTE_PATH}?${query.toString()}`;
}

// ---------------------------------------------------------------------------
// plugin-side gateway session store (the ONLY fixture: identity is not
// DuckBrain's to know; the plugin joins it onto the binding row)
// ---------------------------------------------------------------------------

interface SessionStoreRecord {
  profile: string;
  platform: string;
  chat_id: string;
  thread_id: string;
  project: string;
  task_id: string;
  mode: string;
}

const sessionStore = new Map<string, SessionStoreRecord>();

interface JoinedTurn {
  binding_key: string;
  namespace: string;
  mount_uri: string;
  mode: string | null;
  grade: string;
  last_receipt_turn: string | null;
  last_activity_at: string | null;
}

/**
 * The turn-start join: session store ⊕ binding row ⊕ the project scope the
 * mounts verb will address. Returns null for an unbound session (the plugin's
 * `get_binding()` 404 → None → unscoped turn).
 */
function joinTurn(
  sessionId: string,
  binding: Record<string, any> | null,
): JoinedTurn | null {
  const store = sessionStore.get(sessionId);
  if (!store || binding === null) return null;
  return {
    binding_key: binding.session_id,
    namespace: binding.namespace,
    mount_uri: `duckbrain://ns/${binding.project}/kinds/prd`,
    mode: binding.mode,
    grade: binding.grade,
    last_receipt_turn: binding.last_receipt_turn,
    last_activity_at: binding.last_activity_at,
  };
}

// ---------------------------------------------------------------------------
// temp store
// ---------------------------------------------------------------------------

let tmpRoot = "";
let previousRoot: string | undefined;

beforeAll(() => {
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "fabric-binding-df202631-"));
  previousRoot = process.env.DUCKBRAIN_NAMESPACES_PATH;
  process.env.DUCKBRAIN_NAMESPACES_PATH = tmpRoot;
});

beforeEach(() => {
  invalidateTableRegistry();
  invalidateNamespaceSchema();
});

// QA (ENOTEMPTY cleanup race, off-by-one class node-vitest-temp-git-enotempty-
// cleanup-race, answer 5961/1695): drain the namespace auto-commit chain BEFORE
// the recursive remove — the writes commit off the event loop and race rmSync.
afterAll(async () => {
  if (previousRoot === undefined) delete process.env.DUCKBRAIN_NAMESPACES_PATH;
  else process.env.DUCKBRAIN_NAMESPACES_PATH = previousRoot;
  await drainAsyncCommits();
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

/** Deterministic snapshot of a namespace directory (path → sha256+size+mtime). */
function snapshotNamespace(namespace: string): Record<string, string> {
  const root = namespaceDir(namespace);
  const out: Record<string, string> = {};
  const walk = (dir: string): void => {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const abs = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(abs);
        continue;
      }
      const rel = path.relative(root, abs);
      const stat = fs.statSync(abs);
      out[rel] = `${crypto.createHash("sha256").update(fs.readFileSync(abs)).digest("hex")}:${stat.size}:${stat.mtimeMs}`;
    }
  };
  walk(root);
  return out;
}

/** Append a RAW row image, bypassing the writer's admission rules. */
function appendRawBindingRow(
  namespace: string,
  row: Record<string, unknown>,
): void {
  const declaration = getTable(namespace, FABRIC_BINDING_TABLE);
  appendRowsToTable(namespaceDir(namespace), declaration, [row]);
}

// ---------------------------------------------------------------------------
// 1. the verb + the session-store join
// ---------------------------------------------------------------------------

describe("DF-2026-31 — GET /api/fabric/v1/binding (session-store join)", () => {
  it("returns the binding key, namespace, mount URI, mode, grade, turn and activity for a bound session", async () => {
    const app = createApp();
    const sessionId = "agent-20261129";
    sessionStore.set(sessionId, {
      profile: "coding",
      platform: "telegram",
      chat_id: "tg-chat-4305778724",
      thread_id: "topic-2",
      project: "proj-acme",
      task_id: "DF-2026-31",
      mode: "coding",
    });
    const store = sessionStore.get(sessionId)!;

    // The plugin writes the row through the production writer helper.
    const written = await upsertFabricBinding({
      session_id: sessionId,
      ...store,
      grade: "declared",
      last_receipt_turn: "14",
      last_activity_at: "2026-11-29T04:25:00Z",
    });
    expect(written.outcome).toBe("inserted");
    expect(written.namespace).toBe(FABRIC_BINDING_NAMESPACE);

    // The client sends ONLY session_id (memory_fabric/client.py get_binding).
    const res = await httpRequest(app, "GET", bindingUrl(sessionId), {
      headers: V1,
    });
    expect(res.status).toBe(200);

    // Protocol columns, exactly the declared set.
    expect(res.body).toMatchObject({
      session_id: sessionId,
      namespace: FABRIC_BINDING_NAMESPACE,
      profile: "coding",
      platform: "telegram",
      chat_id: "tg-chat-4305778724",
      thread_id: "topic-2",
      project: "proj-acme",
      task_id: "DF-2026-31",
      mode: "coding",
      grade: "declared",
    });
    // int64 travels as a canonical decimal STRING; timestamps are canonical UTC.
    expect(res.body.last_receipt_turn).toBe("14");
    expect(typeof res.body.last_receipt_turn).toBe("string");
    expect(res.body.last_activity_at).toBe("2026-11-29T04:25:00.000Z");
    expect(res.body.integrity).toBe("ok");
    expect(res.body.issues).toEqual([]);

    // The join the plugin performs at turn start.
    const joined = joinTurn(sessionId, res.body);
    expect(joined).toEqual({
      binding_key: sessionId,
      namespace: FABRIC_BINDING_NAMESPACE,
      mount_uri: "duckbrain://ns/proj-acme/kinds/prd",
      mode: "coding",
      grade: "declared",
      last_receipt_turn: "14",
      last_activity_at: "2026-11-29T04:25:00.000Z",
    });
    // No fabrication: every joined value traces back to the store and the row.
    expect(joined!.mount_uri).toContain(`/ns/${store.project}/`);
    expect(res.body.chat_id).toBe(store.chat_id);
    expect(res.body.thread_id).toBe(store.thread_id);

    // The wire path is the protocol path (client.py: /api/fabric/v1/binding).
    expect(FABRIC_BINDING_ROUTE_PATH).toBe("/api/fabric/v1/binding");
    expect(bindingUrl(sessionId)).toBe(
      "/api/fabric/v1/binding?session_id=agent-20261129",
    );
  });

  it("serves the newest row image after a re-bind (append-log version folding)", async () => {
    const app = createApp();
    const sessionId = "agent-fold-1";
    await upsertFabricBinding({
      session_id: sessionId,
      chat_id: "c-fold",
      thread_id: "t-fold",
      project: "proj-acme",
      mode: "coding",
      grade: "declared",
      last_receipt_turn: "3",
      last_activity_at: "2026-11-29T04:00:00Z",
    });
    await upsertFabricBinding({
      session_id: sessionId,
      mode: "cos",
      grade: "verified",
      last_receipt_turn: "4",
      last_activity_at: "2026-11-29T05:00:00Z",
    });

    const res = await httpRequest(app, "GET", bindingUrl(sessionId), {
      headers: V1,
    });
    expect(res.status).toBe(200);
    expect(res.body.mode).toBe("cos");
    expect(res.body.grade).toBe("verified");
    expect(res.body.last_receipt_turn).toBe("4");
    expect(res.body.last_activity_at).toBe("2026-11-29T05:00:00.000Z");
    // The identity the second (partial) write did not carry is preserved.
    expect(res.body.chat_id).toBe("c-fold");
    expect(res.body.thread_id).toBe("t-fold");
  });
});

// ---------------------------------------------------------------------------
// 2. declaration shape: single PK, declared columns, canonical location
// ---------------------------------------------------------------------------

describe("DF-2026-31 — fabric_binding is a declared, SINGLE-PK table", () => {
  it("declares session_id as the only key column at tables/fabric_binding/current.jsonl", async () => {
    const declared = await ensureFabricBindingTable(FABRIC_BINDING_NAMESPACE);
    expect(declared.table).toBe("fabric_binding");

    const table = getTable(FABRIC_BINDING_NAMESPACE, FABRIC_BINDING_TABLE);
    // Substrate single-column PK law: (chat_id, thread_id) uniqueness is
    // application-enforced, NOT a composite key.
    expect(table.primary).toBe(FABRIC_BINDING_PRIMARY);
    expect(table.primary).toBe("session_id");
    expect(table.columns.map((column) => column.name)).toEqual(
      FABRIC_BINDING_COLUMNS.map((column) => column.name),
    );
    expect(table.glob).toBe("tables/fabric_binding/current.jsonl");
    expect(table.source).toBe("schema.json");

    // Idempotent: a second ensure does not re-declare.
    const again = await ensureFabricBindingTable(FABRIC_BINDING_NAMESPACE);
    expect(again.created).toBe(false);

    // A written row lands in the declared file.
    await upsertFabricBinding({
      session_id: "agent-declared-1",
      chat_id: "c-d",
      thread_id: "t-d",
      grade: "unknown",
      last_receipt_turn: "0",
    });
    const file = path.join(
      namespaceDir(FABRIC_BINDING_NAMESPACE),
      "tables",
      "fabric_binding",
      "current.jsonl",
    );
    expect(fs.existsSync(file)).toBe(true);
    const images = fs
      .readFileSync(file, "utf-8")
      .split("\n")
      .filter((line) => line.trim() !== "");
    expect(images.length).toBeGreaterThan(0);
    expect(JSON.parse(images[images.length - 1]!).session_id).toBe("agent-declared-1");
  });
});

// ---------------------------------------------------------------------------
// 3. unbound = 404 NOT_FOUND (the plugin's None), never a fabricated grade
// ---------------------------------------------------------------------------

describe("DF-2026-31 — unbound sessions are fail-closed", () => {
  it("answers 404 {error, code:NOT_FOUND} with no grade field at all", async () => {
    const app = createApp();
    const res = await httpRequest(app, "GET", bindingUrl("agent-never-bound"), {
      headers: V1,
    });
    expect(res.status).toBe(404);
    expect(Object.keys(res.body).sort()).toEqual(["code", "error"]);
    expect(res.body.code).toBe("NOT_FOUND");
    expect(typeof res.body.error).toBe("string");
    expect(res.body).not.toHaveProperty("grade");

    // The plugin's mapping: 404 ⇒ None ⇒ unscoped turn (no grade at all).
    expect(joinTurn("agent-never-bound", null)).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// 3b. DF-2026-37 — the write verb: POST /binding through the registry,
//     least-privilege enforced by the fabric_binding write grant
// ---------------------------------------------------------------------------

/** The full fabric-writer grant map, DF-2026-37 preset shape. */
const FULL_FABRIC_GRANTS: Record<string, "rw" | "read"> = {
  fabric_mounts: "rw",
  fabric_receipts: "rw",
  fabric_records: "rw",
  fabric_binding: "rw",
};

function writerPrincipal(
  overrides: Partial<AuthPrincipal> = {},
): AuthPrincipal {
  return {
    name: "fabric-binding-writer",
    authenticated: true,
    tokenType: "apikey",
    roles: ["writer"],
    namespaces: [FABRIC_BINDING_NAMESPACE],
    tableGrants: { ...FULL_FABRIC_GRANTS },
    ...overrides,
  } as AuthPrincipal;
}

function validBindingBody(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    session_id: "agent-post-1",
    chat_id: "c-post-1",
    thread_id: "t-post-1",
    project: "proj-post",
    mode: "foreman",
    grade: "declared",
    last_receipt_turn: "0",
    last_activity_at: "2026-12-01T00:00:00Z",
    ...overrides,
  };
}

describe("DF-2026-37 — POST /binding writes through the registry, least-privilege", () => {
  it("inserts a valid row: 201, and a following GET reads back the same fields", async () => {
    const app = createApp();
    const body = validBindingBody();
    const post = await httpRequest(app, "POST", FABRIC_BINDING_ROUTE_PATH, {
      headers: V1,
      body,
    });
    expect(post.status).toBe(201);
    expect(post.body.outcome).toBe("inserted");
    expect(post.body.session_id).toBe("agent-post-1");
    expect(post.body.grade).toBe("declared");

    const get = await httpRequest(app, "GET", bindingUrl("agent-post-1"), {
      headers: V1,
    });
    expect(get.status).toBe(200);
    // Read-back equality: every protocol column the GET serves matches the
    // POST response modulo the two write-only envelope fields.
    const { outcome: _o, previous_last_receipt_turn: _p, ...postedRow } = post.body;
    expect(get.body).toEqual(postedRow);
  });

  it("replays as an update: 200, outcome updated, monotonic turn", async () => {
    const app = createApp();
    await httpRequest(app, "POST", FABRIC_BINDING_ROUTE_PATH, {
      headers: V1,
      body: validBindingBody({ session_id: "agent-post-2", chat_id: "c-post-2", thread_id: "t-post-2" }),
    });
    const replay = await httpRequest(app, "POST", FABRIC_BINDING_ROUTE_PATH, {
      headers: V1,
      body: validBindingBody({
        session_id: "agent-post-2",
        chat_id: "c-post-2",
        thread_id: "t-post-2",
        last_receipt_turn: "3",
      }),
    });
    expect(replay.status).toBe(200);
    expect(replay.body.outcome).toBe("updated");
    expect(replay.body.previous_last_receipt_turn).toBe("0");
    expect(replay.body.last_receipt_turn).toBe("3");
  });

  it("a scoped writer carrying the fabric_binding rw grant writes 2xx", async () => {
    const app = createAuthedApp(writerPrincipal());
    const res = await httpRequest(app, "POST", FABRIC_BINDING_ROUTE_PATH, {
      headers: V1,
      body: validBindingBody({ session_id: "agent-post-authed", chat_id: "c-post-authed", thread_id: "t-post-authed" }),
    });
    expect(res.status).toBe(201);
    expect(res.body.outcome).toBe("inserted");
    expect(res.body.grade).toBe("declared");
  });

  it("a writer WITHOUT the fabric_binding write grant is 403 FORBIDDEN naming fabric_binding", async () => {
    const app = createAuthedApp(
      writerPrincipal({
        name: "no-binding-grant",
        tableGrants: {
          fabric_mounts: "rw",
          fabric_receipts: "rw",
          fabric_records: "rw",
        },
      }),
    );
    const res = await httpRequest(app, "POST", FABRIC_BINDING_ROUTE_PATH, {
      headers: V1,
      body: validBindingBody({ session_id: "agent-post-denied" }),
    });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe("FORBIDDEN");
    expect(res.body.error).toContain("fabric_binding");
    // Nothing persisted: the grant refusal happens before the registry runs.
    // (The check reads through an auth-off app — the denied principal has no
    // fabric_binding read grant either, so a 404 here is the unbound answer.)
    const get = await httpRequest(createApp(), "GET", bindingUrl("agent-post-denied"), {
      headers: V1,
    });
    expect(get.status).toBe(404);
  });

  it("a non-object JSON body is flat 400 FABRIC_BODY_INVALID", async () => {
    const app = createApp();
    // An array is valid JSON that express.json() passes through (strict mode
    // rejects scalar JSON before the router), so it is the non-object case
    // this router itself must answer.
    const res = await httpRequest(app, "POST", FABRIC_BINDING_ROUTE_PATH, {
      headers: V1,
      body: ["agent-x"],
    });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe("FABRIC_BODY_INVALID");
  });

  it("registry refusals surface flat: 422 SCHEMA, 409 BINDING_CONFLICT", async () => {
    const app = createApp();

    // Rule 4: a declared grade without a complete session identity is a
    // schema refusal (422 SCHEMA).
    const schema = await httpRequest(app, "POST", FABRIC_BINDING_ROUTE_PATH, {
      headers: V1,
      body: validBindingBody({
        session_id: "agent-post-schema",
        chat_id: null,
        thread_id: null,
      }),
    });
    expect(schema.status).toBe(422);
    expect(schema.body.code).toBe("SCHEMA");

    // Rule 2: one identity, one session — a second session claiming the same
    // (chat_id, thread_id) is a 409 BINDING_CONFLICT. The identity is unique
    // to this describe (the registry-level suite binds its own c-shared pair).
    const first = await httpRequest(app, "POST", FABRIC_BINDING_ROUTE_PATH, {
      headers: V1,
      body: validBindingBody({
        session_id: "agent-post-id-a",
        chat_id: "c-post-shared",
        thread_id: "t-post-shared",
      }),
    });
    expect(first.status).toBe(201);
    const second = await httpRequest(app, "POST", FABRIC_BINDING_ROUTE_PATH, {
      headers: V1,
      body: validBindingBody({
        session_id: "agent-post-id-b",
        chat_id: "c-post-shared",
        thread_id: "t-post-shared",
      }),
    });
    expect(second.status).toBe(409);
    expect(second.body.code).toBe("BINDING_CONFLICT");
  });
});

// ---------------------------------------------------------------------------
// 3b-bis. DF-2026-43 — an ABSENT table map is no longer wildcard access to
//     fabric tables: a namespace-scoped token minted without --table-grant
//     is refused the SAME 403 table_grant shape as a map that omits the
//     table (least-privilege fail-closed, both shapes pinned).
// ---------------------------------------------------------------------------

describe("DF-2026-43 — a namespace-scoped token with NO table map is refused on fabric_binding", () => {
  it("the absent-map mint is 403 FORBIDDEN reason table_grant naming fabric_binding", async () => {
    const app = createAuthedApp(
      writerPrincipal({ name: "no-table-map", tableGrants: undefined }),
    );
    const res = await httpRequest(app, "POST", FABRIC_BINDING_ROUTE_PATH, {
      headers: V1,
      body: validBindingBody({
        session_id: "agent-no-table-map",
        chat_id: "c-no-table-map",
        thread_id: "t-no-table-map",
      }),
    });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe("FORBIDDEN");
    expect(res.body.reason).toBe("table_grant");
    expect(res.body.error).toContain("fabric_binding");
    // Nothing persisted: the grant refusal happens before the registry runs.
    const get = await httpRequest(createApp(), "GET", bindingUrl("agent-no-table-map"), {
      headers: V1,
    });
    expect(get.status).toBe(404);
  });

  it("the map-present half of the pin: a map WITHOUT fabric_binding is the same refusal", async () => {
    const app = createAuthedApp(
      writerPrincipal({
        name: "map-without-binding",
        tableGrants: {
          fabric_mounts: "rw",
          fabric_receipts: "rw",
          fabric_records: "rw",
        },
      }),
    );
    const res = await httpRequest(app, "POST", FABRIC_BINDING_ROUTE_PATH, {
      headers: V1,
      body: validBindingBody({ session_id: "agent-map-no-binding" }),
    });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe("FORBIDDEN");
    expect(res.body.reason).toBe("table_grant");
    expect(res.body.error).toContain("fabric_binding");
  });

  it("the read direction is fail-closed too: GET /binding with no table map is 403 table_grant", async () => {
    const app = createAuthedApp(
      writerPrincipal({ name: "no-table-map-reader", tableGrants: undefined }),
    );
    const res = await httpRequest(app, "GET", bindingUrl("agent-no-table-map-read"), {
      headers: V1,
    });
    // The grant middleware runs before the handler, so this 403 answers even
    // though the session is unbound (a 404 would mean the gate passed).
    expect(res.status).toBe(403);
    expect(res.body.code).toBe("FORBIDDEN");
    expect(res.body.reason).toBe("table_grant");
    expect(res.body.error).toContain("fabric_binding");
  });
});

// ---------------------------------------------------------------------------
// 3c. DF-2026-38 — fail-closed identity: no explicit project+grade, no write
// ---------------------------------------------------------------------------

describe("DF-2026-38 — POST /binding refuses identity-less rows (fail-closed)", () => {
  it("the MFH-006 probe body answers 422 BINDING_IDENTITY_REQUIRED", async () => {
    const app = createApp();
    const res = await httpRequest(app, "POST", FABRIC_BINDING_ROUTE_PATH, {
      headers: V1,
      body: { key: "probe" },
    });
    expect(res.status).toBe(422);
    expect(res.body.code).toBe("BINDING_IDENTITY_REQUIRED");
    expect(res.body.error).toContain("project");
    expect(res.body.error).toContain("grade");
    // The identity gate runs BEFORE field validation, so this is not a
    // session_id VALIDATION_ERROR.
    expect(res.body.code).not.toBe("VALIDATION_ERROR");
  });

  it("missing grade alone, or missing project alone, is the same named refusal", async () => {
    const app = createApp();
    const noGrade = await httpRequest(app, "POST", FABRIC_BINDING_ROUTE_PATH, {
      headers: V1,
      body: validBindingBody({ session_id: "agent-id-no-grade", grade: undefined }),
    });
    expect(noGrade.status).toBe(422);
    expect(noGrade.body.code).toBe("BINDING_IDENTITY_REQUIRED");

    const noProject = await httpRequest(app, "POST", FABRIC_BINDING_ROUTE_PATH, {
      headers: V1,
      body: validBindingBody({ session_id: "agent-id-no-project", project: undefined }),
    });
    expect(noProject.status).toBe(422);
    expect(noProject.body.code).toBe("BINDING_IDENTITY_REQUIRED");

    const blankProject = await httpRequest(app, "POST", FABRIC_BINDING_ROUTE_PATH, {
      headers: V1,
      body: validBindingBody({ session_id: "agent-id-blank-project", project: "  " }),
    });
    expect(blankProject.status).toBe(422);
    expect(blankProject.body.code).toBe("BINDING_IDENTITY_REQUIRED");
  });

  it("an explicit project + grade unknown (the fail-closed grade) is admitted", async () => {
    const app = createApp();
    const res = await httpRequest(app, "POST", FABRIC_BINDING_ROUTE_PATH, {
      headers: V1,
      body: validBindingBody({
        session_id: "agent-id-unknown",
        chat_id: "c-id-unknown",
        thread_id: "t-id-unknown",
        grade: "unknown",
      }),
    });
    expect(res.status).toBe(201);
    expect(res.body.outcome).toBe("inserted");
    expect(res.body.grade).toBe("unknown");
    expect(res.body.project).toBeTruthy();
  });
});

// ---------------------------------------------------------------------------
// 3c-bis. DF-2026-38 — the GENERIC declared-table write paths admit binding
// rows too, so they apply the same identity gate (judge finding 4de9b756:
// the MFH-006 probe staged a project-less row through the generic PUT).
// ---------------------------------------------------------------------------

/** Daemon-ish stack: the fabric router AND the generic tables router. */
function createDaemonishApp(): express.Express {
  const app = express();
  app.use(express.json());
  app.use((_req: Request, _res: Response, next: NextFunction) => next());
  app.use(FABRIC_API_PREFIX, createFabricBindingRoutes());
  app.use("/api/ns/:ns/tables", createTableRoutes());
  app.use((err: any, _req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) return next(err);
    if (err instanceof ApiError) {
      res.status(err.status).json({ error: err.message, code: err.code });
      return;
    }
    res.status(500).json({ error: "Internal server error", code: "INTERNAL_ERROR" });
  });
  app.use((req: Request, res: Response) => {
    res.status(404).json({
      error: `Route ${req.method} ${req.path} not found`,
      code: "ROUTE_NOT_FOUND",
    });
  });
  return app;
}

describe("DF-2026-38 — generic declared-table write paths refuse project-less binding rows", () => {
  it("the MFH-006 probe shape (PUT /api/ns/:ns/tables/fabric_binding/:pk) is 422 BINDING_IDENTITY_REQUIRED", async () => {
    await ensureFabricBindingTable(FABRIC_BINDING_NAMESPACE);
    const app = createDaemonishApp();

    // The exact bypass shape: a complete-enough row with NO project/grade.
    const denied = await httpRequest(
      app,
      "PUT",
      "/api/ns/fabric/tables/fabric_binding/eq.agent-bypass-1",
      {
        headers: V1,
        body: {
          session_id: "agent-bypass-1",
          grade: "unknown",
          last_receipt_turn: "0",
        },
      },
    );
    expect(denied.status).toBe(422);
    expect(denied.body.code).toBe("BINDING_IDENTITY_REQUIRED");
    // Nothing admitted: the row is still unreadable through the fabric verb.
    const read = await httpRequest(app, "GET", bindingUrl("agent-bypass-1"), {
      headers: V1,
    });
    expect(read.status).toBe(404);

    // The same write WITH identity is admitted.
    const admitted = await httpRequest(
      app,
      "PUT",
      "/api/ns/fabric/tables/fabric_binding/eq.agent-bypass-1",
      {
        headers: V1,
        body: {
          session_id: "agent-bypass-1",
          chat_id: "c-bypass-1",
          thread_id: "t-bypass-1",
          project: "proj-bypass",
          mode: "foreman",
          grade: "declared",
          last_receipt_turn: "0",
          last_activity_at: "2026-12-02T00:00:00Z",
        },
      },
    );
    expect(admitted.status).toBe(201);
    expect(admitted.body.row.project).toBe("proj-bypass");
  });

  it("the insert (POST /:table) and transaction paths refuse project-less rows too", async () => {
    await ensureFabricBindingTable(FABRIC_BINDING_NAMESPACE);
    const app = createDaemonishApp();

    const insertDenied = await httpRequest(
      app,
      "POST",
      "/api/ns/fabric/tables/fabric_binding",
      {
        headers: V1,
        body: [
          {
            session_id: "agent-bypass-2",
            grade: "unknown",
            last_receipt_turn: "0",
          },
        ],
      },
    );
    expect(insertDenied.status).toBe(422);
    expect(insertDenied.body.code).toBe("BINDING_IDENTITY_REQUIRED");

    const txnDenied = await httpRequest(
      app,
      "POST",
      "/api/ns/fabric/tables/_transaction",
      {
        headers: V1,
        body: {
          actions: [
            {
              op: "insert",
              table: "fabric_binding",
              row: {
                session_id: "agent-bypass-3",
                grade: "unknown",
                last_receipt_turn: "0",
              },
            },
          ],
        },
      },
    );
    expect(txnDenied.status).toBe(422);
    expect(txnDenied.body.code).toBe("BINDING_IDENTITY_REQUIRED");
  });
});

// ---------------------------------------------------------------------------
// 3d. DF-2026-40 — source provenance column, and the in-place evolution of a
//     pre-existing 11-column declaration
// ---------------------------------------------------------------------------

describe("DF-2026-40 — binding source provenance round-trips", () => {
  it("POST accepts source and GET serves it back (write + read round-trip)", async () => {
    const app = createApp();
    const post = await httpRequest(app, "POST", FABRIC_BINDING_ROUTE_PATH, {
      headers: V1,
      body: validBindingBody({
        session_id: "agent-src-1",
        chat_id: "c-src-1",
        thread_id: "t-src-1",
        source: "scheduler-lane-wake",
      }),
    });
    expect(post.status).toBe(201);
    expect(post.body.source).toBe("scheduler-lane-wake");

    const get = await httpRequest(app, "GET", bindingUrl("agent-src-1"), {
      headers: V1,
    });
    expect(get.status).toBe(200);
    expect(get.body.source).toBe("scheduler-lane-wake");
  });

  it("absent source serves null, never a guessed value", async () => {
    const app = createApp();
    const post = await httpRequest(app, "POST", FABRIC_BINDING_ROUTE_PATH, {
      headers: V1,
      body: validBindingBody({
        session_id: "agent-src-none",
        chat_id: "c-src-none",
        thread_id: "t-src-none",
      }),
    });
    expect(post.status).toBe(201);
    expect(post.body.source).toBeNull();
  });

  it("evolves a pre-existing 11-column declaration in place and persists source", async () => {
    const ns = "fabric-mig-df40";
    // Simulate the pre-DF-2026-40 declaration exactly (no source column).
    const legacyColumns = FABRIC_BINDING_COLUMNS.filter(
      (column) => column.name !== "source",
    ).map((column) => ({ ...column }));
    await declareTable({
      ns,
      table: FABRIC_BINDING_TABLE,
      columns: legacyColumns,
      primary: FABRIC_BINDING_PRIMARY,
    });
    invalidateTableRegistry(ns);
    expect(
      getTable(ns, FABRIC_BINDING_TABLE).columns.some(
        (column) => column.name === "source",
      ),
    ).toBe(false);

    // The upsert's ensureFabricBindingTable must evolve the declaration
    // (addColumn, null backfill) and persist the value.
    const result = await upsertFabricBinding(
      {
        session_id: "agent-src-legacy",
        chat_id: "c-src-legacy",
        thread_id: "t-src-legacy",
        grade: "declared",
        project: "proj-src",
        source: "scheduler-lane-wake",
        last_receipt_turn: "0",
        last_activity_at: "2026-12-01T00:00:00Z",
      },
      { namespace: ns },
    );
    expect(result.binding.source).toBe("scheduler-lane-wake");
    expect(
      getTable(ns, FABRIC_BINDING_TABLE).columns.some(
        (column) => column.name === "source",
      ),
    ).toBe(true);

    const read = await readFabricBinding("agent-src-legacy", { namespace: ns });
    expect(read?.binding.source).toBe("scheduler-lane-wake");
  });
});

// ---------------------------------------------------------------------------
// 4. fail-closed protocol version gate
// ---------------------------------------------------------------------------

describe("DF-2026-31 — X-Fabric-Version is fail-closed", () => {
  it("refuses a missing and a blank header with FABRIC_VERSION_MISSING", async () => {
    const app = createApp();
    const absent = await httpRequest(app, "GET", bindingUrl("agent-version-1"));
    expect(absent.status).toBe(400);
    expect(absent.body).toMatchObject({ code: "FABRIC_VERSION_MISSING" });
    expect(Object.keys(absent.body).sort()).toEqual(["code", "error"]);

    const blank = await httpRequest(app, "GET", bindingUrl("agent-version-1"), {
      headers: { "X-Fabric-Version": "  " },
    });
    expect(blank.status).toBe(400);
    expect(blank.body.code).toBe("FABRIC_VERSION_MISSING");
  });

  it("refuses any major other than 1 with FABRIC_VERSION_UNSUPPORTED", async () => {
    const app = createApp();
    expect(FABRIC_PROTOCOL_MAJOR).toBe(1);
    for (const version of ["2", "2.0", "0", "10.4", "v1", "beta"]) {
      const res = await httpRequest(app, "GET", bindingUrl("agent-version-2"), {
        headers: { "X-Fabric-Version": version },
      });
      expect(res.status, `version ${version}`).toBe(400);
      expect(res.body.code, `version ${version}`).toBe(
        "FABRIC_VERSION_UNSUPPORTED",
      );
    }
  });

  it("accepts major 1 with any minor, and the version gate runs before validation", async () => {
    const app = createApp();
    await upsertFabricBinding({
      session_id: "agent-version-3",
      chat_id: "c-v3",
      thread_id: "t-v3",
      grade: "declared",
      last_receipt_turn: "1",
      last_activity_at: "2026-11-29T04:25:00Z",
    });
    for (const version of ["1", "1.0", "1.4", "1.4.2"]) {
      const res = await httpRequest(app, "GET", bindingUrl("agent-version-3"), {
        headers: { "X-Fabric-Version": version },
      });
      expect(res.status, `version ${version}`).toBe(200);
    }

    // Missing version wins over a missing session_id: nothing is served or
    // judged until the protocol version is established.
    const noVersionNoSession = await httpRequest(
      app,
      "GET",
      FABRIC_BINDING_ROUTE_PATH,
    );
    expect(noVersionNoSession.status).toBe(400);
    expect(noVersionNoSession.body.code).toBe("FABRIC_VERSION_MISSING");
  });
});

// ---------------------------------------------------------------------------
// 5. query validation
// ---------------------------------------------------------------------------

describe("DF-2026-31 — query validation is flat 400 VALIDATION_ERROR", () => {
  it("requires a non-blank session_id", async () => {
    const app = createApp();
    const missing = await httpRequest(app, "GET", FABRIC_BINDING_ROUTE_PATH, {
      headers: V1,
    });
    expect(missing.status).toBe(400);
    expect(missing.body).toMatchObject({ code: "VALIDATION_ERROR" });
    expect(Object.keys(missing.body).sort()).toEqual(["code", "error"]);

    const blank = await httpRequest(app, "GET", bindingUrl(""), { headers: V1 });
    expect(blank.status).toBe(400);
    expect(blank.body.code).toBe("VALIDATION_ERROR");

    const spaced = await httpRequest(app, "GET", bindingUrl("   "), {
      headers: V1,
    });
    expect(spaced.status).toBe(400);
    expect(spaced.body.code).toBe("VALIDATION_ERROR");
  });

  it("rejects control characters and repeated parameters", async () => {
    const app = createApp();
    const control = await httpRequest(
      app,
      "GET",
      `${FABRIC_BINDING_ROUTE_PATH}?session_id=${encodeURIComponent("agent\u0000x")}`,
      { headers: V1 },
    );
    expect(control.status).toBe(400);
    expect(control.body.code).toBe("VALIDATION_ERROR");

    const repeated = await httpRequest(
      app,
      "GET",
      `${FABRIC_BINDING_ROUTE_PATH}?session_id=a&session_id=b`,
      { headers: V1 },
    );
    expect(repeated.status).toBe(400);
    expect(repeated.body.code).toBe("VALIDATION_ERROR");
  });

  it("treats filter-operator-looking ids as literal session ids (no operator injection)", async () => {
    const app = createApp();
    // A value whose text looks like `not.eq.…` must be read as an ID, not as a
    // negated predicate: the read binds it as `eq.<id>`. It is simply unbound.
    const res = await httpRequest(app, "GET", bindingUrl("not.eq.secret"), {
      headers: V1,
    });
    expect(res.status).toBe(404);
    expect(res.body.code).toBe("NOT_FOUND");
  });
});

// ---------------------------------------------------------------------------
// 6. project_ns scope
// ---------------------------------------------------------------------------

describe("DF-2026-31 — optional project_ns scope", () => {
  it("reads a binding recorded in a project namespace only when that scope is named", async () => {
    const app = createApp();
    const sessionId = "agent-scoped-1";
    await ensureFabricBindingTable("proj-acme");
    await upsertFabricBinding(
      {
        session_id: sessionId,
        chat_id: "c-scoped",
        thread_id: "t-scoped",
        project: "proj-acme",
        mode: "coding",
        grade: "declared",
        last_receipt_turn: "2",
        last_activity_at: "2026-11-29T04:25:00Z",
      },
      { namespace: "proj-acme" },
    );

    const scoped = await httpRequest(
      app,
      "GET",
      bindingUrl(sessionId, { project_ns: "proj-acme" }),
      { headers: V1 },
    );
    expect(scoped.status).toBe(200);
    expect(scoped.body.namespace).toBe("proj-acme");
    expect(scoped.body.session_id).toBe(sessionId);

    // The canonical fabric namespace has no such row: the scope is a real
    // partition, not a label.
    const canon = await httpRequest(app, "GET", bindingUrl(sessionId), {
      headers: V1,
    });
    expect(canon.status).toBe(404);
    expect(canon.body.code).toBe("NOT_FOUND");
  });

  it("rejects a malformed project_ns instead of falling back to the canonical namespace", async () => {
    const app = createApp();
    for (const bad of ["../etc", "Fabric", "a b", "fabric!"]) {
      const res = await httpRequest(
        app,
        "GET",
        `${FABRIC_BINDING_ROUTE_PATH}?session_id=agent-scope-bad&project_ns=${encodeURIComponent(bad)}`,
        { headers: V1 },
      );
      expect(res.status, `project_ns=${bad}`).toBe(400);
      expect(res.body.code, `project_ns=${bad}`).toBe("VALIDATION_ERROR");
    }
    const blank = await httpRequest(
      app,
      "GET",
      `${FABRIC_BINDING_ROUTE_PATH}?session_id=agent-scope-bad&project_ns=`,
      { headers: V1 },
    );
    expect(blank.status).toBe(400);
    expect(blank.body.code).toBe("VALIDATION_ERROR");
  });
});

// ---------------------------------------------------------------------------
// 7. NEGATIVE CONTROL — inconsistent bindings fail closed to grade unknown
// ---------------------------------------------------------------------------

describe("DF-2026-31 — negative control: inconsistent rows are never graded", () => {
  const NS = "corrupt-lab";
  const ACTIVITY = "2026-11-29T04:25:00Z";

  beforeAll(async () => {
    await ensureFabricBindingTable(NS);
  });

  it("serves an out-of-enum grade as unknown, naming the reason", async () => {
    const app = createApp();
    appendRawBindingRow(NS, {
      session_id: "corrupt-grade",
      chat_id: "c1",
      thread_id: "t1",
      grade: "declared_by_admin",
      last_receipt_turn: 3,
      last_activity_at: ACTIVITY,
    });

    const res = await httpRequest(
      app,
      "GET",
      bindingUrl("corrupt-grade", { project_ns: NS }),
      { headers: V1 },
    );
    expect(res.status).toBe(200);
    expect(res.body.grade).toBe("unknown");
    expect(res.body.integrity).toBe("inconsistent");
    expect(res.body.issues).toContain("grade_not_in_enum:declared_by_admin");
  });

  it("serves a verified claim with no session identity as unknown", async () => {
    const app = createApp();
    appendRawBindingRow(NS, {
      session_id: "corrupt-identity",
      chat_id: null,
      thread_id: null,
      grade: "verified",
      last_receipt_turn: 4,
      last_activity_at: ACTIVITY,
    });

    const res = await httpRequest(
      app,
      "GET",
      bindingUrl("corrupt-identity", { project_ns: NS }),
      { headers: V1 },
    );
    expect(res.status).toBe(200);
    expect(res.body.grade).toBe("unknown");
    expect(res.body.integrity).toBe("inconsistent");
    expect(res.body.issues).toContain("session_identity_missing");
    expect(res.body.chat_id).toBeNull();
    expect(res.body.thread_id).toBeNull();
  });

  it("serves an unusable turn or activity instant as unknown with null scalars", async () => {
    const app = createApp();
    appendRawBindingRow(NS, {
      session_id: "corrupt-turn",
      chat_id: "c2",
      thread_id: "t2",
      grade: "declared",
      last_receipt_turn: -5,
      last_activity_at: ACTIVITY,
    });
    appendRawBindingRow(NS, {
      session_id: "corrupt-activity",
      chat_id: "c3",
      thread_id: "t3",
      grade: "declared",
      last_receipt_turn: 6,
      last_activity_at: "not-a-time",
    });

    const turn = await httpRequest(
      app,
      "GET",
      bindingUrl("corrupt-turn", { project_ns: NS }),
      { headers: V1 },
    );
    expect(turn.status).toBe(200);
    expect(turn.body.grade).toBe("unknown");
    expect(turn.body.last_receipt_turn).toBeNull();
    expect(turn.body.issues).toContain("last_receipt_turn_unusable");

    const activity = await httpRequest(
      app,
      "GET",
      bindingUrl("corrupt-activity", { project_ns: NS }),
      { headers: V1 },
    );
    expect(activity.status).toBe(200);
    expect(activity.body.grade).toBe("unknown");
    expect(activity.body.last_activity_at).toBeNull();
    expect(activity.body.issues).toContain("last_activity_at_unusable");
  });

  it("never serves declared or verified for any inconsistent row", async () => {
    const app = createApp();
    for (const sessionId of [
      "corrupt-grade",
      "corrupt-identity",
      "corrupt-turn",
      "corrupt-activity",
    ]) {
      const res = await httpRequest(
        app,
        "GET",
        bindingUrl(sessionId, { project_ns: NS }),
        { headers: V1 },
      );
      expect(res.status, sessionId).toBe(200);
      expect(["declared", "verified"], sessionId).not.toContain(res.body.grade);
      expect(res.body.grade, sessionId).toBe("unknown");
      expect(res.body.integrity, sessionId).toBe("inconsistent");
    }
  });

  it("refuses to replay a corrupt stored grade until an explicit legal grade repairs the row", async () => {
    appendRawBindingRow(NS, {
      session_id: "corrupt-repair",
      chat_id: "c4",
      thread_id: "t4",
      grade: "superuser",
      last_receipt_turn: 2,
      last_activity_at: ACTIVITY,
    });

    // Writing over the corrupt row without naming a grade would carry the
    // corruption forward — refused as a schema problem.
    await expect(
      upsertFabricBinding(
        { session_id: "corrupt-repair", last_receipt_turn: "3" },
        { namespace: NS },
      ),
    ).rejects.toMatchObject({ status: 422, code: "SCHEMA" });

    const repaired = await upsertFabricBinding(
      {
        session_id: "corrupt-repair",
        grade: "unknown",
        last_receipt_turn: "3",
        last_activity_at: ACTIVITY,
      },
      { namespace: NS },
    );
    expect(repaired.binding.grade).toBe("unknown");
    expect(repaired.binding.last_receipt_turn).toBe("3");
    expect(repaired.binding.chat_id).toBe("c4");
  });

  it("the writer refuses to mint the same fabrications the reader refuses to trust", async () => {
    // Write-side counterpart of the negative control: the helper will not
    // store a grade claim it could only later serve as unknown.
    await expect(
      upsertFabricBinding({
        session_id: "writer-no-identity",
        grade: "verified",
        last_receipt_turn: "1",
      }),
    ).rejects.toBeInstanceOf(FabricBindingSchemaError);

    await expect(
      upsertFabricBinding({
        session_id: "writer-bad-grade",
        chat_id: "c9",
        thread_id: "t9",
        // @ts-expect-error — closed enum is enforced at runtime too
        grade: "declared_by_admin",
        last_receipt_turn: "1",
      }),
    ).rejects.toMatchObject({ status: 422, code: "SCHEMA" });
  });
});

// ---------------------------------------------------------------------------
// 8. writer helper — application-enforced consistency (protocol §1.1)
// ---------------------------------------------------------------------------

describe("DF-2026-31 — writer helper: monotonic last_receipt_turn", () => {
  it("allows an equal-turn replay, refuses a lower turn, and keeps the stored value", async () => {
    const app = createApp();
    const sessionId = "agent-monotonic-1";
    const base = {
      session_id: sessionId,
      chat_id: "c-mon",
      thread_id: "t-mon",
      grade: "declared" as const,
      last_activity_at: "2026-11-29T04:25:00Z",
    };
    const first = await upsertFabricBinding({ ...base, last_receipt_turn: "7" });
    expect(first.outcome).toBe("inserted");
    expect(first.binding.last_receipt_turn).toBe("7");

    // Same turn = the receipt dedupe replay, explicitly allowed.
    const replay = await upsertFabricBinding({ ...base, last_receipt_turn: "7" });
    expect(replay.outcome).toBe("updated");
    expect(replay.previous_last_receipt_turn).toBe("7");
    expect(replay.binding.last_receipt_turn).toBe("7");

    // Lower turn = refused, and nothing is written.
    await expect(
      upsertFabricBinding({ ...base, last_receipt_turn: "6" }),
    ).rejects.toMatchObject({
      status: 409,
      code: "BINDING_CONFLICT",
      reason: "RECEIPT_TURN_REGRESSION",
    });

    const res = await httpRequest(app, "GET", bindingUrl(sessionId), {
      headers: V1,
    });
    expect(res.status).toBe(200);
    expect(res.body.last_receipt_turn).toBe("7");
  });

  it("advances on a higher turn and keeps a partial update's stored fields", async () => {
    const sessionId = "agent-monotonic-2";
    await upsertFabricBinding({
      session_id: sessionId,
      chat_id: "c-m2",
      thread_id: "t-m2",
      project: "proj-acme",
      grade: "declared",
      last_receipt_turn: "2",
      last_activity_at: "2026-11-29T04:25:00Z",
    });
    const advanced = await upsertFabricBinding({
      session_id: sessionId,
      last_receipt_turn: "9",
      last_activity_at: "2026-11-29T06:00:00Z",
    });
    expect(advanced.binding.last_receipt_turn).toBe("9");
    expect(advanced.binding.project).toBe("proj-acme");
    expect(advanced.binding.grade).toBe("declared");
    expect(advanced.binding.last_activity_at).toBe("2026-11-29T06:00:00.000Z");
  });

  it("rejects a non-canonical or negative turn as a schema refusal", async () => {
    for (const bad of ["1.5", "-1", "007", "one", 1.5] as Array<string | number>) {
      await expect(
        upsertFabricBinding({
          session_id: "agent-bad-turn",
          last_receipt_turn: bad,
        }),
        `turn ${JSON.stringify(bad)}`,
      ).rejects.toMatchObject({ status: 422, code: "SCHEMA" });
    }
  });
});

describe("DF-2026-31 — writer helper: (chat_id, thread_id) uniqueness", () => {
  it("refuses re-binding one session to a different identity", async () => {
    const sessionId = "agent-identity-1";
    await upsertFabricBinding({
      session_id: sessionId,
      chat_id: "c-id1",
      thread_id: "t-id1",
      grade: "declared",
      last_receipt_turn: "1",
      last_activity_at: "2026-11-29T04:25:00Z",
    });

    await expect(
      upsertFabricBinding({
        session_id: sessionId,
        chat_id: "c-id1-other",
        thread_id: "t-id1",
        grade: "declared",
        last_receipt_turn: "2",
      }),
    ).rejects.toMatchObject({
      status: 409,
      code: "BINDING_CONFLICT",
      reason: "SESSION_IDENTITY_MISMATCH",
    });

    // A partial update that carries no identity keeps the bound one.
    const partial = await upsertFabricBinding({
      session_id: sessionId,
      mode: "cos",
      last_receipt_turn: "2",
    });
    expect(partial.binding.chat_id).toBe("c-id1");
    expect(partial.binding.thread_id).toBe("t-id1");
  });

  it("refuses one identity bound to two sessions", async () => {
    await upsertFabricBinding({
      session_id: "agent-identity-2a",
      chat_id: "c-shared",
      thread_id: "t-shared",
      grade: "declared",
      last_receipt_turn: "1",
      last_activity_at: "2026-11-29T04:25:00Z",
    });

    await expect(
      upsertFabricBinding({
        session_id: "agent-identity-2b",
        chat_id: "c-shared",
        thread_id: "t-shared",
        grade: "declared",
        last_receipt_turn: "1",
        last_activity_at: "2026-11-29T04:25:00Z",
      }),
    ).rejects.toMatchObject({
      status: 409,
      code: "BINDING_CONFLICT",
      reason: "IDENTITY_ALREADY_BOUND",
    });

    // A different identity is admitted.
    const ok = await upsertFabricBinding({
      session_id: "agent-identity-2c",
      chat_id: "c-distinct",
      thread_id: "t-distinct",
      grade: "declared",
      last_receipt_turn: "1",
      last_activity_at: "2026-11-29T04:25:00Z",
    });
    expect(ok.outcome).toBe("inserted");
  });

  it("is a typed refusal (not a bare string) so callers can branch on it", async () => {
    const error = await upsertFabricBinding({
      session_id: "agent-identity-3",
      chat_id: "c-3",
      thread_id: "t-3",
      grade: "declared",
      last_receipt_turn: "1",
    })
      .then(() => null)
      .catch((err) => err);
    expect(error).toBeNull(); // first write is fine

    const conflict = await upsertFabricBinding({
      session_id: "agent-identity-3",
      chat_id: "c-3-different",
      thread_id: "t-3",
      grade: "declared",
      last_receipt_turn: "2",
    })
      .then(() => null)
      .catch((err) => err);
    expect(conflict).toBeInstanceOf(FabricBindingConflictError);
    expect(conflict.reason).toBe("SESSION_IDENTITY_MISMATCH");
    expect(conflict.message).toContain("SESSION_IDENTITY_MISMATCH");
  });
});

// ---------------------------------------------------------------------------
// 9. read path purity
// ---------------------------------------------------------------------------

describe("DF-2026-31 — the read path mutates nothing", () => {
  it("leaves the namespace directory byte-identical across repeated GETs", async () => {
    const app = createApp();
    const sessionId = "agent-pure-read";
    await upsertFabricBinding({
      session_id: sessionId,
      chat_id: "c-pure",
      thread_id: "t-pure",
      grade: "declared",
      last_receipt_turn: "5",
      last_activity_at: "2026-11-29T04:25:00Z",
    });

    const before = snapshotNamespace(FABRIC_BINDING_NAMESPACE);
    const first = await httpRequest(app, "GET", bindingUrl(sessionId), {
      headers: V1,
    });
    const second = await httpRequest(app, "GET", bindingUrl(sessionId), {
      headers: V1,
    });
    // A 404 read must be equally pure (it must not declare the table).
    const unbound = await httpRequest(app, "GET", bindingUrl("agent-pure-unbound"), {
      headers: V1,
    });
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(unbound.status).toBe(404);

    const after = snapshotNamespace(FABRIC_BINDING_NAMESPACE);
    expect(after).toEqual(before);
  });

  it("does not declare the table on a read of a namespace that has none", async () => {
    const app = createApp();
    const res = await httpRequest(
      app,
      "GET",
      bindingUrl("agent-undeclared", { project_ns: "read-only-lab" }),
      { headers: V1 },
    );
    expect(res.status).toBe(404);
    expect(res.body.code).toBe("NOT_FOUND");
    expect(fs.existsSync(path.join(namespaceDir("read-only-lab"), "schema.json"))).toBe(
      false,
    );
  });

  it("readFabricBinding returns null for an undeclared table and a row for a bound one", async () => {
    expect(await readFabricBinding("agent-undeclared", { namespace: "read-only-lab" })).toBeNull();

    await ensureFabricBindingTable("read-lab");
    await upsertFabricBinding(
      {
        session_id: "agent-read-lab",
        chat_id: "c-rl",
        thread_id: "t-rl",
        grade: "declared",
        last_receipt_turn: "1",
        last_activity_at: "2026-11-29T04:25:00Z",
      },
      { namespace: "read-lab" },
    );
    const found = await readFabricBinding("agent-read-lab", { namespace: "read-lab" });
    expect(found).not.toBeNull();
    expect(found!.namespace).toBe("read-lab");
    expect(found!.integrity).toBe("ok");
    expect(found!.binding.grade).toBe("declared");
    expect(found!.binding.last_receipt_turn).toBe("1");
  });
});

// ---------------------------------------------------------------------------
// 10. wire shape
// ---------------------------------------------------------------------------

describe("DF-2026-31 — wire shape", () => {
  it("answers with all protocol columns and nothing nested", async () => {
    const app = createApp();
    const sessionId = "agent-wire-1";
    await upsertFabricBinding({
      session_id: sessionId,
      chat_id: "c-w",
      thread_id: "t-w",
      grade: "declared",
      last_receipt_turn: "14",
      last_activity_at: "2026-11-29T04:25:00Z",
    });
    const res = await httpRequest(app, "GET", bindingUrl(sessionId), {
      headers: V1,
    });
    expect(res.status).toBe(200);
    expect(Object.keys(res.body).sort()).toEqual(
      [
        "chat_id",
        "grade",
        "integrity",
        "issues",
        "last_activity_at",
        "last_receipt_turn",
        "mode",
        "namespace",
        "platform",
        "profile",
        "project",
        "session_id",
        "source",
        "task_id",
        "thread_id",
      ].sort(),
    );
    for (const [key, value] of Object.entries(res.body)) {
      if (key === "issues") {
        expect(Array.isArray(value)).toBe(true);
        continue;
      }
      // Flat scalar envelope: no nested objects anywhere in the row.
      expect(typeof value === "object" && value !== null, key).toBe(false);
    }
  });
});
