/**
 * DF-2026-41 — Scoped durable record contract: `POST /api/fabric/v1/scoped-records`
 * (create) and `GET|PATCH|DELETE /api/fabric/v1/scoped-records/:id?namespace=<ns>`
 * (recall / revision-checked update / tombstone).
 *
 * CONTRACT SEAM (coordination contract with the implementing route worker):
 * this suite imports the standalone fabric-family router exactly like the
 * DF-2026-36 sibling (`fabric-records.ts` → `createFabricRecordsRoutes`):
 *
 *   import { createFabricScopedRecordsRoutes } from "./fabric-scoped-records";
 *
 * i.e. the route module `src/http/routes/fabric-scoped-records.ts` must export
 * `createFabricScopedRecordsRoutes(options?: { namespacesPath?: string })` and
 * mount its verbs under the `/api/fabric/v1` prefix. Until that module lands,
 * this file fails collection — that IS the contract signal.
 *
 * Wire surface under test (design authority:
 * docs/design/memory-fabric-protocol-mvp.md §1.2 "Scoped durable record
 * contract"):
 *
 *   POST   /scoped-records            body {project_ns, id, content, kind,
 *                                     project, sources, actor}
 *                                     → 201 {record_id, namespace, revision:1,
 *                                            receipt_id, persisted:true}
 *   GET    /scoped-records/:id?namespace=<ns>
 *                                     → 200 content + provenance (kind,
 *                                     project, sources, actor) + revision
 *                                     → 404 {code:"RECORD_NOT_FOUND"} (never
 *                                     existed) / 410 {code:"RECORD_DELETED"}
 *                                     (tombstoned) — deleted is reported
 *                                     SEPARATELY from never-existed
 *   PATCH  /scoped-records/:id?namespace=<ns>
 *                                     body {expected_revision, content}
 *                                     → 200 {record_id, revision, receipt_id,
 *                                            persisted:true}; stale
 *                                     expected_revision → 409
 *                                     {code:"REVISION_CONFLICT"} with stored
 *                                     revision + content UNCHANGED; two
 *                                     simultaneous PATCHes with the same
 *                                     expected_revision → exactly one winner,
 *                                     one typed conflict
 *   DELETE /scoped-records/:id?namespace=<ns>
 *                                     body {expected_revision}
 *                                     → 200 delete receipt (receipt_id);
 *                                     tombstone — never a physical removal
 *                                     without an explicit owner-policy flag
 *
 * Test posture (isolation + REAL auth):
 *   - loopback HTTP like the sibling suite, isolated namespaces root via
 *     DUCKBRAIN_NAMESPACES_PATH + namespacesPath (a fresh mkdtemp scratch
 *     store — NEVER the live daemon, NEVER production data);
 *   - REAL authentication: authMiddleware type "apikey" over an inline hashed
 *     store; every request presents a live `x-api-key` header. A token
 *     WITHOUT the namespace grant is 403 and nothing persists; a missing or
 *     invalid key is 401;
 *   - legacy safety: the legacy `POST /api/memories` route answers the same
 *     201 shape in the same app and produces no fabric receipt — the legacy
 *     suites are the regression fence, this file adds the in-app fence.
 *
 * ch:trace row=DF-2026-41 spec=docs/design/memory-fabric-protocol-mvp.md#1.2 test=src/http/routes/fabric-record-contract.test.ts evidence=none:foreman-local-gates witness=none verdict=none:foreman-will-bind commit=none:foreman-will-bind memory=none:foreman-will-write
 */

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import express, { type Express } from "express";
import http from "http";
import { createServer, type Server } from "http";
import fs from "fs";
import os from "os";
import path from "path";
import crypto from "crypto";
import { RECORD_MAX_CANONICAL_BYTES } from "../../fabric/record-validation";
import { createFabricScopedRecordsRoutes } from "./fabric-scoped-records";
import { createMemoryRoutes } from "./memories";
// INT-CI-097: drain off-event-loop commits before removing the scratch root.
import { drainAsyncCommits } from "../../git/autocommit";
import { removeTempDirSafely } from "../../testing/race-safe-daemon";
import {
  readFabricReceiptRows,
  resetFabricReceiptStoresForTests,
} from "../../receipts/fabricReceipt";
import { resetTableIdempotencyStoresForTests } from "../../tables/idempotency";
import { errorHandler } from "../middleware/errorHandler";
import { authMiddleware, type AuthPrincipal } from "../../auth/middleware";

const VERSION_HEADER = "x-fabric-version";
const SCOPED_RECORDS_PATH = "/api/fabric/v1/scoped-records";
const LEGACY_MEMORIES_PATH = "/api/memories";

const ACME_NS = "proj-acme-scoped";
const BETA_NS = "proj-beta-scoped";

/**
 * The writer's table grants. `fabric_records` + `fabric_receipts` are the
 * family tables the DF-2026-36 sibling requires; `memories` is the legacy
 * table the regression-fence probe needs. Extra names are harmless; the
 * 403 arm is driven by NAMESPACE scope, not table grants.
 */
const WRITER_GRANTS = {
  fabric_records: "rw",
  fabric_receipts: "rw",
  fabric_scoped_records: "rw",
  memories: "rw",
} as const;

function principalFor(
  name: string,
  namespaces: string[],
): Pick<AuthPrincipal, "name" | "roles" | "namespaces" | "tableGrants"> {
  return {
    name,
    roles: ["writer"],
    namespaces,
    tableGrants: { ...WRITER_GRANTS },
  };
}

// Real plaintext keys (hashed into the inline store by AuthStoreSchema).
const ACME_KEY = `df41-acme-${crypto.randomBytes(12).toString("hex")}`;
const BETA_KEY = `df41-beta-${crypto.randomBytes(12).toString("hex")}`;

let scratchDir = "";
let oldNamespacesPath: string | undefined;

interface HttpResponse {
  status: number;
  body: any;
  text: string;
  headers: Record<string, string>;
}

function httpRequest(
  method: string,
  port: number,
  requestPath: string,
  body?: unknown,
  options: { headers?: Record<string, string> } = {},
): Promise<HttpResponse> {
  return new Promise((resolve, reject) => {
    const headers: Record<string, string> = {
      Host: "localhost",
      ...(options.headers ?? {}),
    };
    const payload = body === undefined ? undefined : JSON.stringify(body);
    if (payload !== undefined) {
      if (headers["Content-Type"] === undefined) {
        headers["Content-Type"] = "application/json";
      }
      // Node's http client does NOT frame request bodies for DELETE (no
      // chunked-by-default, no implicit Content-Length) — the unframed bytes
      // hit the server's parser as garbage and answer 400 with an empty
      // body. Send an explicit Content-Length so DELETE bodies are framed
      // like every other method's.
      headers["Content-Length"] = String(Buffer.byteLength(payload, "utf-8"));
    }
    const req = http.request(
      { hostname: "127.0.0.1", port, path: requestPath, method, headers },
      (res) => {
        let data = "";
        res.on("data", (chunk: Buffer) => {
          data += chunk.toString();
        });
        res.on("end", () => {
          const flatHeaders: Record<string, string> = {};
          for (const [key, value] of Object.entries(res.headers)) {
            flatHeaders[key] = Array.isArray(value) ? value.join(",") : String(value);
          }
          try {
            resolve({
              status: res.statusCode ?? 0,
              body: JSON.parse(data),
              text: data,
              headers: flatHeaders,
            });
          } catch {
            resolve({ status: res.statusCode ?? 0, body: data, text: data, headers: flatHeaders });
          }
        });
      },
    );
    req.on("error", reject);
    if (payload !== undefined) req.write(payload);
    req.end();
  });
}

/** Listen on an ephemeral loopback port. */
async function listen(app: Express): Promise<{ server: Server; port: number }> {
  const server = createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const addr = server.address();
  const port = addr && typeof addr !== "string" ? addr.port : 0;
  return { server, port };
}

/**
 * The REAL app under test: apikey auth over the inline hashed store, the
 * scoped-records router, the legacy memories route (regression fence) and the
 * house error handler — assembled exactly like the daemon bootstrap layers
 * them, against the isolated scratch store.
 */
async function listenWithRealAuth(): Promise<{ server: Server; port: number }> {
  const app = express();
  app.use(express.json());
  app.use(
    authMiddleware({
      type: "apikey",
      apiKeys: [
        {
          key: ACME_KEY,
          ...principalFor("df41-acme-writer", [ACME_NS, "default"]),
        },
        {
          key: BETA_KEY,
          ...principalFor("df41-beta-writer", [BETA_NS]),
        },
      ],
    }),
  );
  app.use(
    "/api/fabric/v1",
    createFabricScopedRecordsRoutes({ namespacesPath: scratchDir }),
  );
  app.use("/api/memories", createMemoryRoutes);
  app.use(errorHandler);
  return listen(app);
}

function acmeHeaders(key: string = ACME_KEY): Record<string, string> {
  return {
    [VERSION_HEADER]: "1",
    "x-api-key": key,
  };
}

function scopedBody(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: `rec-scoped-${crypto.randomBytes(4).toString("hex")}`,
    content: "the quick brown scoped record",
    kind: "concept",
    project: "proj-acme",
    // Routing field: the ONLY partition derivation (never part of the
    // record's canonical bytes — same family law as the DF-2026-36 verb).
    project_ns: ACME_NS,
    sources: [
      {
        uri: "duckbrain://ns/proj-acme/kinds/prd",
        snapshot_hash: "a".repeat(64),
      },
    ],
    actor: "plugin",
    ...overrides,
  };
}

function postScoped(
  port: number,
  body?: unknown,
  options: { headers?: Record<string, string> } = {},
): Promise<HttpResponse> {
  return httpRequest("POST", port, SCOPED_RECORDS_PATH, body, {
    headers: acmeHeaders(),
    ...options,
  });
}

function getScoped(
  port: number,
  id: string,
  namespace: string = ACME_NS,
  key: string = ACME_KEY,
): Promise<HttpResponse> {
  return httpRequest(
    "GET",
    port,
    `${SCOPED_RECORDS_PATH}/${encodeURIComponent(id)}?namespace=${encodeURIComponent(namespace)}`,
    undefined,
    { headers: acmeHeaders(key) },
  );
}

function patchScoped(
  port: number,
  id: string,
  body: { expected_revision: number; content: string },
  namespace: string = ACME_NS,
): Promise<HttpResponse> {
  return httpRequest(
    "PATCH",
    port,
    `${SCOPED_RECORDS_PATH}/${encodeURIComponent(id)}?namespace=${encodeURIComponent(namespace)}`,
    body,
    { headers: acmeHeaders() },
  );
}

function deleteScoped(
  port: number,
  id: string,
  body: { expected_revision: number },
  namespace: string = ACME_NS,
): Promise<HttpResponse> {
  return httpRequest(
    "DELETE",
    port,
    `${SCOPED_RECORDS_PATH}/${encodeURIComponent(id)}?namespace=${encodeURIComponent(namespace)}`,
    body,
    { headers: acmeHeaders() },
  );
}

/** Every memory JSONL row under the namespace, as parsed objects. */
function memoryRows(namespace: string): Array<Record<string, unknown>> {
  const nsDir = path.join(scratchDir, namespace);
  const rows: Array<Record<string, unknown>> = [];
  const walk = (dir: string): void => {
    let entries: fs.Dirent[] = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.name === "current.jsonl") {
        for (const line of fs.readFileSync(full, "utf-8").split("\n")) {
          if (!line.trim()) continue;
          try {
            rows.push(JSON.parse(line) as Record<string, unknown>);
          } catch {
            // torn line — not this probe's concern
          }
        }
      }
    }
  };
  walk(nsDir);
  return rows;
}

function receiptRows(): Array<Record<string, unknown>> {
  return readFabricReceiptRows(scratchDir).rows as unknown as Array<
    Record<string, unknown>
  >;
}

function receiptRowsFor(recordId: string): Array<unknown> {
  return receiptRows().filter((row) =>
    JSON.stringify((row as any).receipt ?? row).includes(recordId),
  );
}

beforeAll(() => {
  scratchDir = fs.mkdtempSync(path.join(os.tmpdir(), "duckbrain-df41-scoped-"));
  oldNamespacesPath = process.env.DUCKBRAIN_NAMESPACES_PATH;
  process.env.DUCKBRAIN_NAMESPACES_PATH = scratchDir;
  resetFabricReceiptStoresForTests();
  resetTableIdempotencyStoresForTests();
});

afterAll(async () => {
  if (oldNamespacesPath === undefined) {
    delete process.env.DUCKBRAIN_NAMESPACES_PATH;
  } else {
    process.env.DUCKBRAIN_NAMESPACES_PATH = oldNamespacesPath;
  }
  resetFabricReceiptStoresForTests();
  resetTableIdempotencyStoresForTests();
  // INT-CI-097: fabric writes commit off the event loop, so an rmdir of the
  // scratch root can race a still-running `.git` write and die with
  // ENOTEMPTY on a run that passed every assertion. Drain the commits first,
  // then remove.
  await drainAsyncCommits();
  removeTempDirSafely(scratchDir);
});

describe("DF-2026-41 scoped durable record: create + recall (real x-api-key auth)", () => {
  it("create with a scoped token returns 201 {record_id, namespace, revision:1, receipt_id, persisted:true}; recall returns the same content and provenance", async () => {
    const { server, port } = await listenWithRealAuth();
    try {
      const body = scopedBody();
      const res = await postScoped(port, body);

      expect(res.status).toBe(201);
      expect(res.body.record_id).toBe(body.id);
      expect(res.body.namespace).toBe(ACME_NS);
      expect(res.body.revision).toBe(1);
      expect(typeof res.body.receipt_id).toBe("string");
      expect(res.body.receipt_id.length).toBeGreaterThan(0);
      expect(res.body.persisted).toBe(true);

      // Recall by record id: same content, full provenance, revision 1.
      const recall = await getScoped(port, body.id as string);
      expect(recall.status).toBe(200);
      expect(recall.body.record_id).toBe(body.id);
      expect(recall.body.content).toBe(body.content);
      expect(recall.body.revision).toBe(1);
      expect(recall.body.kind).toBe("concept");
      expect(recall.body.project).toBe("proj-acme");
      expect(recall.body.actor).toBe("plugin");
      expect(recall.body.sources).toEqual(body.sources);
      // The write appended exactly one fabric receipt for the record.
      expect(receiptRowsFor(body.id as string)).toHaveLength(1);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it("a token WITHOUT the namespace grant is 403 and the store contains no new record", async () => {
    const { server, port } = await listenWithRealAuth();
    try {
      const body = scopedBody({ id: "rec-foreign-grant" });
      const beforeReceipts = receiptRows().length;

      // The beta writer holds every table grant but holds NO grant for the
      // acme namespace — namespace scope is graded first.
      const forbidden = await httpRequest("POST", port, SCOPED_RECORDS_PATH, body, {
        headers: { [VERSION_HEADER]: "1", "x-api-key": BETA_KEY },
      });
      expect(forbidden.status).toBe(403);
      expect(forbidden.body.code).toBe("FORBIDDEN");
      expect(JSON.stringify(forbidden.body)).toContain("namespace");

      // Nothing persisted: the writer cannot recall it, the receipt ledger
      // did not move.
      const recall = await getScoped(port, body.id as string);
      expect(recall.status).toBe(404);
      expect(recall.body.code).toBe("RECORD_NOT_FOUND");
      expect(receiptRows().length).toBe(beforeReceipts);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it("a missing or invalid x-api-key is 401 — real auth, no pass-through", async () => {
    const { server, port } = await listenWithRealAuth();
    try {
      const noKey = await httpRequest("POST", port, SCOPED_RECORDS_PATH, scopedBody(), {
        headers: { [VERSION_HEADER]: "1" },
      });
      expect(noKey.status).toBe(401);

      const badKey = await httpRequest("POST", port, SCOPED_RECORDS_PATH, scopedBody(), {
        headers: { [VERSION_HEADER]: "1", "x-api-key": "not-a-real-key" },
      });
      expect(badKey.status).toBe(401);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});

describe("DF-2026-41 revision-checked update (expected_revision)", () => {
  it("PATCH with the current expected_revision bumps the revision and persists the new content", async () => {
    const { server, port } = await listenWithRealAuth();
    try {
      const body = scopedBody();
      const created = await postScoped(port, body);
      expect(created.status).toBe(201);

      const patched = await patchScoped(port, body.id as string, {
        expected_revision: 1,
        content: "second revision bytes",
      });
      expect(patched.status).toBe(200);
      expect(patched.body.record_id).toBe(body.id);
      expect(patched.body.revision).toBe(2);
      expect(typeof patched.body.receipt_id).toBe("string");
      expect(patched.body.receipt_id.length).toBeGreaterThan(0);
      expect(patched.body.persisted).toBe(true);

      const recall = await getScoped(port, body.id as string);
      expect(recall.status).toBe(200);
      expect(recall.body.content).toBe("second revision bytes");
      expect(recall.body.revision).toBe(2);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it("PATCH with a STALE expected_revision is 409 REVISION_CONFLICT and leaves the stored revision and content unchanged", async () => {
    const { server, port } = await listenWithRealAuth();
    try {
      const body = scopedBody();
      const created = await postScoped(port, body);
      expect(created.status).toBe(201);
      expect(created.body.revision).toBe(1);

      // Bump to revision 2 first, so expected_revision 1 is genuinely stale.
      const bump = await patchScoped(port, body.id as string, {
        expected_revision: 1,
        content: "second revision bytes",
      });
      expect(bump.status).toBe(200);
      expect(bump.body.revision).toBe(2);

      const stale = await patchScoped(port, body.id as string, {
        expected_revision: 1,
        content: "stale writer bytes",
      });
      expect(stale.status).toBe(409);
      expect(stale.body.code).toBe("REVISION_CONFLICT");
      expect(typeof stale.body.error).toBe("string");
      expect(stale.body.error.length).toBeGreaterThan(0);

      // Unchanged by the stale attempt: still revision 2 with the content
      // the SUCCESSFUL patch wrote.
      const recall = await getScoped(port, body.id as string);
      expect(recall.status).toBe(200);
      expect(recall.body.revision).toBe(2);
      expect(recall.body.content).toBe("second revision bytes");
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it("two simultaneous PATCHes with the same expected_revision produce exactly one winner and one typed conflict", async () => {
    const { server, port } = await listenWithRealAuth();
    try {
      const body = scopedBody();
      const created = await postScoped(port, body);
      expect(created.status).toBe(201);
      expect(created.body.revision).toBe(1);

      const [a, b] = await Promise.all([
        patchScoped(port, body.id as string, {
          expected_revision: 1,
          content: "racer A bytes",
        }),
        patchScoped(port, body.id as string, {
          expected_revision: 1,
          content: "racer B bytes",
        }),
      ]);

      const statuses = [a.status, b.status].sort((x, y) => x - y);
      expect(statuses).toEqual([200, 409]);
      const loser = a.status === 409 ? a : b;
      const winner = a.status === 200 ? a : b;
      expect(loser.body.code).toBe("REVISION_CONFLICT");

      // Exactly one winner: final state is revision 2 with the WINNER's
      // content — never both, never a merged surprise.
      const recall = await getScoped(port, body.id as string);
      expect(recall.status).toBe(200);
      expect(recall.body.revision).toBe(2);
      expect(recall.body.content).toBe(winner.body.content);
      expect(["racer A bytes", "racer B bytes"]).toContain(recall.body.content);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});

describe("DF-2026-41 scoped idempotency key", () => {
  it("an identical key with identical content replays the stored FIRST result", async () => {
    const { server, port } = await listenWithRealAuth();
    try {
      const body = scopedBody({ id: "rec-idem-replay" });
      const key = `df41-idem-${crypto.randomBytes(6).toString("hex")}`;

      const first = await postScoped(port, body, {
        headers: { ...acmeHeaders(), "Idempotency-Key": key },
      });
      expect(first.status).toBe(201);
      expect(first.body.revision).toBe(1);

      const second = await postScoped(port, body, {
        headers: { ...acmeHeaders(), "Idempotency-Key": key },
      });
      expect(second.status).toBe(first.status);
      // Replay of the FIRST result: same record, same revision, same receipt.
      expect(second.body.record_id).toBe(first.body.record_id);
      expect(second.body.revision).toBe(first.body.revision);
      expect(second.body.receipt_id).toBe(first.body.receipt_id);
      expect(second.body.persisted).toBe(true);

      // Exactly one durable version + exactly one receipt for the record.
      expect(receiptRowsFor("rec-idem-replay")).toHaveLength(1);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it("the same key with CHANGED content is refused", async () => {
    const { server, port } = await listenWithRealAuth();
    try {
      const key = `df41-conflict-${crypto.randomBytes(6).toString("hex")}`;
      const first = await postScoped(
        port,
        scopedBody({ id: "rec-idem-clash", content: "version A bytes" }),
        { headers: { ...acmeHeaders(), "Idempotency-Key": key } },
      );
      expect(first.status).toBe(201);

      const second = await postScoped(
        port,
        scopedBody({ id: "rec-idem-clash", content: "version B bytes" }),
        { headers: { ...acmeHeaders(), "Idempotency-Key": key } },
      );
      expect(second.status).toBe(409);
      expect(typeof second.body.code).toBe("string");
      expect(second.body.code.length).toBeGreaterThan(0);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});

describe("DF-2026-41 tombstone lifecycle (delete receipt, never a silent removal)", () => {
  it("DELETE returns a delete receipt; recall reports deleted (410) separately from never-existed (404)", async () => {
    const { server, port } = await listenWithRealAuth();
    try {
      const body = scopedBody();
      const created = await postScoped(port, body);
      expect(created.status).toBe(201);
      expect(created.body.revision).toBe(1);

      const deleted = await deleteScoped(port, body.id as string, {
        expected_revision: 1,
      });
      expect(deleted.status).toBe(200);
      expect(deleted.body.record_id).toBe(body.id);
      expect(typeof deleted.body.receipt_id).toBe("string");
      expect(deleted.body.receipt_id.length).toBeGreaterThan(0);
      expect(deleted.body.persisted).toBe(true);

      // Tombstone recall: 410 RECORD_DELETED — NOT 404, NOT the content.
      const tombstoned = await getScoped(port, body.id as string);
      expect(tombstoned.status).toBe(410);
      expect(tombstoned.body.code).toBe("RECORD_DELETED");

      // Never-existed recall stays 404 RECORD_NOT_FOUND — the two answers
      // are distinct on the wire.
      const neverExisted = await getScoped(port, "rec-never-existed-df41");
      expect(neverExisted.status).toBe(404);
      expect(neverExisted.body.code).toBe("RECORD_NOT_FOUND");

      // The delete receipt is in the fabric receipt ledger for the record.
      expect(receiptRowsFor(body.id as string).length).toBeGreaterThan(0);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it("an oversized payload is refused BEFORE write with a machine-readable code and persists nothing", async () => {
    const { server, port } = await listenWithRealAuth();
    try {
      const body = scopedBody({
        id: "rec-oversized-df41",
        content: "x".repeat(RECORD_MAX_CANONICAL_BYTES + 1024),
      });
      const beforeReceipts = receiptRows().length;

      const res = await postScoped(port, body);
      expect(res.status).toBe(400);
      // Machine-readable: the house flat envelope carries a named code.
      expect(typeof res.body.code).toBe("string");
      expect(res.body.code.length).toBeGreaterThan(0);
      expect(typeof res.body.error).toBe("string");

      // Nothing persisted: the id never existed, the ledger did not move.
      const recall = await getScoped(port, body.id as string);
      expect(recall.status).toBe(404);
      expect(recall.body.code).toBe("RECORD_NOT_FOUND");
      expect(receiptRows().length).toBe(beforeReceipts);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});

describe("DF-2026-41 legacy safety: /api/memories is untouched in the same app", () => {
  it("the legacy write answers the SAME 201 shape, receipts nothing, carries no fabric attributes", async () => {
    const { server, port } = await listenWithRealAuth();
    try {
      const beforeReceipts = receiptRows().length;
      const legacyKey = `/legacy/df41-probe-${crypto.randomBytes(4).toString("hex")}`;

      const res = await httpRequest("POST", port, LEGACY_MEMORIES_PATH, {
        key: legacyKey,
        domain: "concept",
        content: "legacy write, untouched by the scoped record verb",
        namespace: ACME_NS,
      }, { headers: { "x-api-key": ACME_KEY } });

      // The legacy contract: 201 + the documented response fields.
      expect(res.status).toBe(201);
      expect(res.body.id).toBeTruthy();
      expect(res.body.key).toBe(legacyKey);
      expect(res.body.domain).toBe("concept");
      expect(res.body.content).toBe("legacy write, untouched by the scoped record verb");
      expect(res.body.action).toBe("add");
      expect(res.body.isTombstone).toBe(false);
      expect(typeof res.body.timestamp).toBe("string");
      expect(res.body.author).toBeTruthy();

      // The legacy write produced NO fabric receipt (fabric machinery is
      // additive; legacy consumers never pay for it).
      expect(receiptRows().length).toBe(beforeReceipts);
      // ...and its row carries no fabric attributes.
      const stored = memoryRows(res.body.namespace ?? "default").find(
        (r) => (r as any).key === legacyKey,
      ) as any;
      expect(stored).toBeTruthy();
      expect(stored.attributes.fabric).toBeUndefined();
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it("the legacy validation contract is untouched (missing fields → 400 VALIDATION_ERROR)", async () => {
    const { server, port } = await listenWithRealAuth();
    try {
      const res = await httpRequest("POST", port, LEGACY_MEMORIES_PATH, {
        key: "/legacy/df41-incomplete",
      }, { headers: { "x-api-key": ACME_KEY } });
      expect(res.status).toBe(400);
      expect(res.body.code).toBe("VALIDATION_ERROR");
      expect(res.body.error).toContain("Missing required fields");
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
