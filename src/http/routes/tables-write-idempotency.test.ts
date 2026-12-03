/**
 * REST-PK-UNIQUENESS-001 AC2 — Idempotency-Key replay on table writes.
 *
 * A client that retries an insert (timeout, reconnect, at-least-once queue)
 * must not append twice. With an `Idempotency-Key` header:
 *   - an identical replay (same key + same body) returns the STORED FIRST
 *     result — no second row, no error;
 *   - the same key with a DIFFERENT body is a 409 `IDEMPOTENCY_CONFLICT`;
 *   - the key→result binding is DURABLE across a daemon restart (fsynced
 *     JSONL ledger at <namespacesRoot>/.duckbrain-table-idempotency/<ns>.jsonl,
 *     mirroring the session-activity receipt store).
 *
 * These tests drive the REAL HTTP server (POST /api/ns/:ns/tables/:table and
 * POST /api/ns/:ns/tables/_transaction) against a hermetic namespace root.
 * The restart arm drops the in-process binding cache via
 * resetTableIdempotencyStoresForTests() (the same reopen convention the
 * receipt-store tests use) and boots a fresh server instance.
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import fs from "fs";
import os from "os";
import path from "path";
import http from "http";
import { createServer, type Server } from "http";
import { createHttpServer } from "../../cli/http";
import { invalidateTableRegistry } from "../../schema/table-registry";
import { resetTableIdempotencyStoresForTests } from "../../tables/idempotency";
import { removeTempDirSafely } from "../../testing/race-safe-daemon";

const FIXTURE_NS = "idempotency";
const OTHER_NS = "idempotency-other";

let tmpRoot = "";

function writeFixtureFor(ns: string): void {
  const tablesDir = path.join(tmpRoot, ns, "tables");
  fs.mkdirSync(tablesDir, { recursive: true });

  fs.writeFileSync(
    path.join(tablesDir, "widgets.table.json"),
    JSON.stringify({
      name: "widgets",
      format: "jsonl-objects",
      columns: [
        { name: "id", type: "integer" },
        { name: "name", type: "varchar" },
      ],
      primary: "id",
      glob: "tables/widgets.jsonl",
    }),
  );
  fs.writeFileSync(path.join(tablesDir, "widgets.jsonl"), "");

  // No declared primary key: the ONE shape where two byte-identical bodies can
  // legitimately coexist, so it is the positive control for "a different key
  // is a different write".
  fs.writeFileSync(
    path.join(tablesDir, "events.table.json"),
    JSON.stringify({
      name: "events",
      format: "jsonl-objects",
      columns: [
        { name: "kind", type: "varchar" },
        { name: "value", type: "integer" },
      ],
      glob: "tables/events.jsonl",
    }),
  );
  fs.writeFileSync(path.join(tablesDir, "events.jsonl"), "");
}

interface HttpResult {
  status: number;
  body: any;
  headers: http.IncomingHttpHeaders;
}

/** One request against a fresh app instance (no long-lived listener). */
function request(
  app: ReturnType<typeof createHttpServer>,
  method: string,
  reqPath: string,
  payload?: unknown,
  extraHeaders: Record<string, string> = {},
): Promise<HttpResult> {
  return new Promise((resolve, reject) => {
    const body =
      payload === undefined ? "" : JSON.stringify(payload as object);
    const headers: Record<string, string | number> = { Host: "localhost" };
    if (body.length > 0) {
      headers["Content-Type"] = "application/json";
      headers["Content-Length"] = Buffer.byteLength(body);
    }
    for (const [name, value] of Object.entries(extraHeaders)) {
      headers[name] = value;
    }
    const server: Server = createServer(app);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      const port = addr && typeof addr !== "string" ? addr.port : 0;
      const req = http.request(
        { hostname: "127.0.0.1", port, path: reqPath, method, headers },
        (res: http.IncomingMessage) => {
          const chunks: Buffer[] = [];
          res.on("data", (chunk: Buffer) => chunks.push(chunk));
          res.on("end", () => {
            const text = Buffer.concat(chunks).toString("utf-8");
            server.close();
            resolve({
              status: res.statusCode ?? 0,
              body: text.length > 0 ? JSON.parse(text) : null,
              headers: res.headers,
            });
          });
        },
      );
      req.on("error", (error) => {
        server.close();
        reject(error);
      });
      if (body.length > 0) req.write(body);
      req.end();
    });
  });
}

beforeAll(() => {
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "table-idem-test-"));
  process.env.DUCKBRAIN_NAMESPACES_PATH = tmpRoot;
  process.env.DUCKBRAIN_CONFIG_PATH = path.join(tmpRoot, "duckbrain.config.json");
  writeFixtureFor(FIXTURE_NS);
  writeFixtureFor(OTHER_NS);
});

afterAll(async () => {
  await removeTempDirSafely(tmpRoot);
});

describe("REST-IDEMPOTENCY-001: Idempotency-Key replay on table writes", () => {
  const table = `/api/ns/${FIXTURE_NS}/tables/widgets`;
  const events = `/api/ns/${FIXTURE_NS}/tables/events`;
  // The transaction envelope is mounted beside the table routes, NOT under
  // /:table (a declared table name can never be `_transaction`).
  const transaction = `/api/ns/${FIXTURE_NS}/tables/_transaction`;

  beforeEach(() => {
    invalidateTableRegistry(FIXTURE_NS);
    invalidateTableRegistry(OTHER_NS);
  });

  it("an identical replay returns the STORED FIRST result and creates no second row", async () => {
    const app = createHttpServer({ authType: "none" });
    const key = { "Idempotency-Key": "idem-replay-1" };

    const first = await request(app, "POST", table, { id: 20, name: "first" }, key);
    expect(first.status).toBe(201);
    expect(first.body.inserted).toBe(1);

    const replay = await request(app, "POST", table, { id: 20, name: "first" }, key);
    expect(replay.status).toBe(201);
    // The stored first result, verbatim — not a duplicate-write response.
    expect(replay.body).toEqual(first.body);
    expect(replay.headers["idempotent-replayed"]).toBe("true");

    // Exactly one physical row was appended.
    const rows = await request(app, "GET", `${table}?pk=eq.20`);
    expect(rows.status).toBe(200);
    expect(rows.body).toHaveLength(1);
    expect(rows.body[0].name).toBe("first");
  });

  it("the same key with a DIFFERENT body is a 409 IDEMPOTENCY_CONFLICT and writes nothing", async () => {
    const app = createHttpServer({ authType: "none" });
    const key = { "Idempotency-Key": "idem-conflict-1" };

    const first = await request(app, "POST", table, { id: 21, name: "orig" }, key);
    expect(first.status).toBe(201);

    const conflict = await request(app, "POST", table, { id: 22, name: "other" }, key);
    expect(conflict.status).toBe(409);
    expect(conflict.body.code).toBe("IDEMPOTENCY_CONFLICT");
    expect(conflict.body.error).toContain("idem-conflict-1");

    // The conflicting payload must not have been written under any key.
    const rows = await request(app, "GET", `${table}?pk=eq.22`);
    expect(rows.status).toBe(200);
    expect(rows.body).toHaveLength(0);
  });

  it("POST /_transaction honours Idempotency-Key replay (stored first result)", async () => {
    const app = createHttpServer({ authType: "none" });
    const key = { "Idempotency-Key": "idem-tx-1" };
    const envelope = {
      actions: [
        { op: "insert", table: "widgets", row: { id: 30, name: "tx-row" } },
      ],
    };

    const first = await request(app, "POST", transaction, envelope, key);
    expect(first.status).toBe(200);
    expect(first.body.applied).toBe(1);

    const replay = await request(app, "POST", transaction, envelope, key);
    expect(replay.status).toBe(200);
    expect(replay.body).toEqual(first.body);
    expect(replay.headers["idempotent-replayed"]).toBe("true");

    // The replayed envelope must not have inserted a second row either.
    const rows = await request(app, "GET", `${table}?pk=eq.30`);
    expect(rows.body).toHaveLength(1);
  });

  it("the key→result binding is DURABLE across a daemon restart", async () => {
    const key = { "Idempotency-Key": "idem-restart-1" };
    const payload = { id: 40, name: "durable" };

    const firstApp = createHttpServer({ authType: "none" });
    const first = await request(firstApp, "POST", table, payload, key);
    expect(first.status).toBe(201);
    expect(first.body.inserted).toBe(1);

    // Simulate a daemon restart: drop the in-process binding cache and boot
    // a fresh server instance (same reopen convention as the receipt-store
    // durability tests). The fsynced ledger must carry the binding.
    resetTableIdempotencyStoresForTests();
    const restartedApp = createHttpServer({ authType: "none" });
    const replay = await request(restartedApp, "POST", table, payload, key);
    expect(replay.status).toBe(201);
    expect(replay.body).toEqual(first.body);
    expect(replay.headers["idempotent-replayed"]).toBe("true");

    // Still exactly one row — the restart replay wrote nothing.
    const rows = await request(restartedApp, "GET", `${table}?pk=eq.40`);
    expect(rows.body).toHaveLength(1);

    // And after the restart the conflict arm still fires on a mutated body.
    const conflict = await request(restartedApp, "POST", table, { id: 41, name: "mutated" }, key);
    expect(conflict.status).toBe(409);
    expect(conflict.body.code).toBe("IDEMPOTENCY_CONFLICT");
  });

  it("PATCH replays the stored result and conflicts on a different body", async () => {
    const app = createHttpServer({ authType: "none" });
    const seeded = await request(app, "POST", table, { id: 60, name: "before" });
    expect(seeded.status).toBe(201);
    const key = { "Idempotency-Key": "idem-patch-1" };

    const first = await request(app, "PATCH", `${table}?pk=eq.60`, { name: "after" }, key);
    expect(first.status).toBe(200);
    expect(first.body).toEqual({ updated: 1 });

    const replay = await request(app, "PATCH", `${table}?pk=eq.60`, { name: "after" }, key);
    expect(replay.status).toBe(200);
    expect(replay.body).toEqual(first.body);
    expect(replay.headers["idempotent-replayed"]).toBe("true");

    // Same key, DIFFERENT body → typed conflict, and nothing applied.
    const conflict = await request(app, "PATCH", `${table}?pk=eq.60`, { name: "sneaky" }, key);
    expect(conflict.status).toBe(409);
    expect(conflict.body.code).toBe("IDEMPOTENCY_CONFLICT");
    expect(conflict.body.error).toContain("idem-patch-1");

    const rows = await request(app, "GET", `${table}?pk=eq.60`);
    expect(rows.body).toHaveLength(1);
    expect(rows.body[0].name).toBe("after");
  });

  it("DELETE replays the stored result after the row is already gone", async () => {
    const app = createHttpServer({ authType: "none" });
    const seeded = await request(app, "POST", table, { id: 50, name: "doomed" });
    expect(seeded.status).toBe(201);
    const key = { "Idempotency-Key": "idem-delete-1" };

    const first = await request(app, "DELETE", `${table}?pk=eq.50`, undefined, key);
    expect(first.status).toBe(200);
    expect(first.body).toEqual({ deleted: 1 });

    // The row is gone; without the binding this would answer {deleted:0}.
    const replay = await request(app, "DELETE", `${table}?pk=eq.50`, undefined, key);
    expect(replay.status).toBe(200);
    expect(replay.body).toEqual({ deleted: 1 });
    expect(replay.headers["idempotent-replayed"]).toBe("true");

    // A DIFFERENT key for the same absent row is honestly zero.
    const other = await request(app, "DELETE", `${table}?pk=eq.50`, undefined, {
      "Idempotency-Key": "idem-delete-2",
    });
    expect(other.body).toEqual({ deleted: 0 });
    expect(other.headers["idempotent-replayed"]).toBeUndefined();
  });

  it("the same key addressing a DIFFERENT row is a conflict, not a replay", async () => {
    const app = createHttpServer({ authType: "none" });
    await request(app, "POST", table, { id: 70, name: "a" });
    await request(app, "POST", table, { id: 71, name: "b" });
    const key = { "Idempotency-Key": "idem-pk-scope" };

    const first = await request(app, "DELETE", `${table}?pk=eq.70`, undefined, key);
    expect(first.status).toBe(200);
    expect(first.body).toEqual({ deleted: 1 });

    // The request hash covers the row selector, so another pk is a conflict.
    const conflict = await request(app, "DELETE", `${table}?pk=eq.71`, undefined, key);
    expect(conflict.status).toBe(409);
    expect(conflict.body.code).toBe("IDEMPOTENCY_CONFLICT");

    const rows = await request(app, "GET", `${table}?pk=eq.71`);
    expect(rows.body).toHaveLength(1);
  });

  it("a DIFFERENT key with the same body inserts a second row (positive control)", async () => {
    const app = createHttpServer({ authType: "none" });
    const payload = { kind: "tick", value: 1 };

    const first = await request(app, "POST", events, payload, { "Idempotency-Key": "idem-ctrl-a" });
    expect(first.status).toBe(201);
    const replay = await request(app, "POST", events, payload, { "Idempotency-Key": "idem-ctrl-a" });
    expect(replay.status).toBe(201);
    expect(replay.headers["idempotent-replayed"]).toBe("true");
    expect((await request(app, "GET", events)).body).toHaveLength(1);

    const otherKey = await request(app, "POST", events, payload, { "Idempotency-Key": "idem-ctrl-b" });
    expect(otherKey.status).toBe(201);
    expect(otherKey.headers["idempotent-replayed"]).toBeUndefined();
    expect((await request(app, "GET", events)).body).toHaveLength(2);
  });

  it("the binding is scoped per namespace: one key writes once in EACH namespace", async () => {
    const app = createHttpServer({ authType: "none" });
    const otherTable = `/api/ns/${OTHER_NS}/tables/widgets`;
    const key = { "Idempotency-Key": "shared-key" };
    const payload = { id: 80, name: "same" };

    const first = await request(app, "POST", table, payload, key);
    expect(first.status).toBe(201);
    const second = await request(app, "POST", otherTable, payload, key);
    expect(second.status).toBe(201);
    // NOT a replay of the other namespace's result — each namespace owns its
    // own ledger and its own row.
    expect(second.headers["idempotent-replayed"]).toBeUndefined();
    expect((await request(app, "GET", `${table}?pk=eq.80`)).body).toHaveLength(1);
    expect((await request(app, "GET", `${otherTable}?pk=eq.80`)).body).toHaveLength(1);
  });

  it("two CONCURRENT identical keyed inserts append exactly one row", async () => {
    const app = createHttpServer({ authType: "none" });
    const key = { "Idempotency-Key": "idem-concurrent-1" };
    const payload = { kind: "race", value: 7 };

    // Both requests are in flight at once against the same app instance: the
    // admission, the append and the durable binding share ONE namespace write
    // lock, so exactly one of them writes and the other replays.
    const [first, second] = await Promise.all([
      request(app, "POST", events, payload, key),
      request(app, "POST", events, payload, key),
    ]);
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect([first, second].filter((r) => r.headers["idempotent-replayed"] === "true")).toHaveLength(1);

    const rows = await request(app, "GET", events);
    expect(rows.body.filter((row: any) => row.kind === "race")).toHaveLength(1);
  });

  it("a keyed PATCH binding survives a daemon restart", async () => {
    const key = { "Idempotency-Key": "idem-restart-patch" };
    const payload = { name: "restart-patch" };

    const firstApp = createHttpServer({ authType: "none" });
    await request(firstApp, "POST", table, { id: 90, name: "before-restart" });
    const first = await request(firstApp, "PATCH", `${table}?pk=eq.90`, payload, key);
    expect(first.status).toBe(200);
    expect(first.body).toEqual({ updated: 1 });

    // Reopen the durable store from disk: no in-process binding cache.
    resetTableIdempotencyStoresForTests();
    const restartedApp = createHttpServer({ authType: "none" });
    const replay = await request(restartedApp, "PATCH", `${table}?pk=eq.90`, payload, key);
    expect(replay.status).toBe(200);
    expect(replay.body).toEqual(first.body);
    expect(replay.headers["idempotent-replayed"]).toBe("true");
  });
});
