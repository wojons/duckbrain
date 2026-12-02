/**
 * DF-2026-36 — Memory Fabric `POST /api/fabric/v1/records` GUARDED WRITE.
 *
 * Battery-style probes over the real wire surface (loopback HTTP, isolated
 * namespaces root via DUCKBRAIN_NAMESPACES_PATH — never the live daemon):
 *
 *   1. valid record   → 201 {valid:true, record_id, content_hash, record_bytes,
 *                          namespace, memory{id,key}, receipt{recorded}}; the
 *                          record is DURABLE in the existing records store
 *                          (rememberTool JSONL row: domain = kind, content =
 *                          canonical record JSON, attributes.fabric carries the
 *                          envelope) and the fabric receipt ledger holds an
 *                          observation-hash row (receipt_key =
 *                          sha256('<record_id>|0'));
 *   2. mandatory gate → each of the SIX violation classes is refused 4xx with
 *                          the house FLAT envelope {error, code=<VIOLATION>}
 *                          BEFORE anything persists — and nothing (memory row
 *                          or receipt) lands for a refused write;
 *   3. version gate   → missing X-Fabric-Version is 400
 *                          FABRIC_VERSION_MISSING; another major is 400
 *                          FABRIC_VERSION_UNSUPPORTED (fail-closed family law);
 *   4. idempotency    → Idempotency-Key is SCOPED (substrate bindings under
 *                          scope fabric.records): identical key+body replays the
 *                          stored FIRST result (no second memory row, no second
 *                          receipt); the same key with a different body is 409
 *                          IDEMPOTENCY_CONFLICT;
 *   5. auth           → writer token + namespace tableGrants: a principal
 *                          scoped to the namespace with fabric_records rw writes
 *                          2xx; a principal WITHOUT the table grant is 403; a
 *                          principal outside the namespace is 403;
 *   6. legacy safety  → the LEGACY write route (POST /api/memories) is
 *                          byte-identical in the same app: 201 legacy shape,
 *                          no fabric receipt, and the fabric write created no
 *                          legacy-side side effects.
 *
 * ch:trace row=DF-2026-36 spec=docs/design/memory-fabric-protocol-mvp.md#1.1 test=src/http/routes/fabric-records.test.ts evidence=none:foreman-local-gates witness=none verdict=none:foreman-will-bind commit=none:foreman-will-bind memory=none:foreman-will-write
 */

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import express, { type Express } from "express";
import http from "http";
import { createServer, type Server } from "http";
import fs from "fs";
import os from "os";
import path from "path";
import crypto from "crypto";
import {
  RECORD_MAX_CANONICAL_BYTES,
  canonicalStringify,
  computeContentHash,
  extractRecord,
} from "../../fabric/record-validation";
import {
  FABRIC_RECORD_ID_MAX,
  FABRIC_RECORDS_KEY_PREFIX,
  fabricRecordStorePrincipal,
} from "../../fabric/record-store";
import { createFabricRecordsRoutes } from "./fabric-records";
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
import type { AuthPrincipal } from "../../auth/middleware";

const VERSION_HEADER = "x-fabric-version";
const RECORDS_PATH = "/api/fabric/v1/records";
const LEGACY_MEMORIES_PATH = "/api/memories";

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
    if (payload !== undefined && headers["Content-Type"] === undefined) {
      headers["Content-Type"] = "application/json";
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

function validBody(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: "rec-guarded-alpha",
    content: "the quick brown fabric record",
    kind: "concept",
    project: "proj-acme",
    // Routing field: the ONLY partition derivation (stripped before
    // validation, never part of the record's canonical bytes or hash).
    project_ns: "proj-acme-records",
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

function postRecords(
  port: number,
  body?: unknown,
  options: { headers?: Record<string, string> } = {},
): Promise<HttpResponse> {
  const headers: Record<string, string> = {
    [VERSION_HEADER]: "1",
    ...(options.headers ?? {}),
  };
  return httpRequest("POST", port, RECORDS_PATH, body, { headers });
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

const WRITER_GRANTS = {
  fabric_mounts: "rw",
  fabric_receipts: "rw",
  fabric_records: "rw",
} as const;

beforeAll(() => {
  scratchDir = fs.mkdtempSync(path.join(os.tmpdir(), "duckbrain-df36-records-"));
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
  // ENOTEMPTY on a run that passed every assertion. Drain the commits first
  // (the same reason http-auth.test.ts's afterEach drains), then remove.
  await drainAsyncCommits();
  removeTempDirSafely(scratchDir);
});

describe("DF-2026-36 guarded fabric write: valid record → 2xx + receipt", () => {
  it("persists through the records store and receipts with the observation hash", async () => {
    const app = express();
    app.use(express.json());
    app.use("/api/fabric/v1", createFabricRecordsRoutes({ namespacesPath: scratchDir }));
    app.use(errorHandler);
    const { server, port } = await listen(app);
    try {
      const body = validBody();
      const res = await postRecords(port, body);

      expect(res.status).toBe(201);
      expect(res.body.valid).toBe(true);

      // record_id echoes the supplied id; content_hash is the canonical hash
      // of the record (envelope AND routing fields excluded).
      expect(res.body.record_id).toBe("rec-guarded-alpha");
      // Independent re-derivation from the wire contract: the record side of
      // the body MINUS the routing fields (project_ns never enters the
      // canonical bytes or the hash), re-hashed here with the same pure
      // contract functions the pre-flight verb publishes.
      const { project_ns: _ns, idempotency_key: _ik, ...recordSide } = body;
      const record = extractRecord(recordSide);
      expect(res.body.content_hash).toBe(computeContentHash(record));
      expect(res.body.record_bytes).toBe(
        Buffer.byteLength(canonicalStringify(record), "utf-8"),
      );
      expect(res.body.namespace).toBe("proj-acme-records");
      expect(res.body.memory.key).toBe(
        `${FABRIC_RECORDS_KEY_PREFIX}proj-acme/rec-guarded-alpha`,
      );
      expect(res.body.receipt.status).toBe("recorded");

      // Receipt ledger: receipt_key = sha256('<record_id>|0'), observation
      // hash = sha256(canonical receipt), provenance fields carried.
      const rows = receiptRows();
      expect(rows).toHaveLength(1);
      const row = rows[0] as any;
      expect(row.receipt_key).toBe(
        crypto
          .createHash("sha256")
          .update(`proj-acme-records/rec-guarded-alpha|0`, "utf-8")
          .digest("hex"),
      );
      expect(row.observation_hash).toMatch(/^[0-9a-f]{64}$/);
      expect(row.receipt.record_id).toBe("rec-guarded-alpha");
      expect(row.receipt.project).toBe("proj-acme");
      expect(row.receipt.content_hash).toBe(res.body.content_hash);
      expect(row.receipt.mounted[0].uri).toBe(
        "duckbrain://ns/proj-acme-records/records/rec-guarded-alpha",
      );

      // Durable record row in the EXISTING records store: domain = kind,
      // content = canonical record JSON, fabric envelope in attributes.
      const rowsInStore = memoryRows("proj-acme-records").filter(
        (r) => (r as any).key === `${FABRIC_RECORDS_KEY_PREFIX}proj-acme/rec-guarded-alpha`,
      );
      expect(rowsInStore).toHaveLength(1);
      const stored = rowsInStore[0] as any;
      expect(stored.domain).toBe("concept");
      expect(stored.content).toBe(canonicalStringify(record));
      expect(stored.attributes.fabric.record_id).toBe("rec-guarded-alpha");
      expect(stored.attributes.fabric.kind).toBe("concept");
      expect(stored.attributes.fabric.project).toBe("proj-acme");
      expect(stored.attributes.fabric.content_hash).toBe(res.body.content_hash);
      expect(stored.attributes.fabric.actor).toBe("plugin");
      expect(stored.attributes.fabric.sources).toEqual(body.sources);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it("an identical record replay is a duplicate-safe 200 (same receipt key, one ledger row)", async () => {
    const app = express();
    app.use(express.json());
    app.use("/api/fabric/v1", createFabricRecordsRoutes({ namespacesPath: scratchDir }));
    app.use(errorHandler);
    const { server, port } = await listen(app);
    try {
      const body = validBody({ id: "rec-replay-safe" });
      const first = await postRecords(port, body);
      expect(first.status).toBe(201);

      const second = await postRecords(port, body);
      expect(second.status).toBe(200);
      expect(second.body.receipt.status).toBe("duplicate");
      expect(second.body.receipt.receipt_key).toBe(first.body.receipt.receipt_key);

      // One durable memory row per version; the record identity is
      // content-derived so the replayed write reuses the SAME key — the
      // ledger holds exactly ONE receipt for it.
      const receiptsForRecord = receiptRows().filter(
        (r) => (r as any).receipt.record_id === "rec-replay-safe",
      );
      expect(receiptsForRecord).toHaveLength(1);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it("the same explicit id with DIFFERENT content is 409 FABRIC_RECEIPT_CONFLICT (real conflict)", async () => {
    const app = express();
    app.use(express.json());
    app.use("/api/fabric/v1", createFabricRecordsRoutes({ namespacesPath: scratchDir }));
    app.use(errorHandler);
    const { server, port } = await listen(app);
    try {
      const first = await postRecords(
        port,
        validBody({ id: "rec-id-clash", content: "version A bytes" }),
      );
      expect(first.status).toBe(201);

      const second = await postRecords(
        port,
        validBody({ id: "rec-id-clash", content: "version B bytes" }),
      );
      expect(second.status).toBe(409);
      expect(second.body.code).toBe("FABRIC_RECEIPT_CONFLICT");
      // The error names BOTH facts: the new version persisted, the receipt
      // did not — never a silent partial.
      expect(second.body.error).toContain("rec-id-clash");
      expect(second.body.error).toContain("persisted");
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});

describe("DF-2026-36 mandatory server-side gate: the six violation classes", () => {
  const cases: Array<{ label: string; override: Record<string, unknown>; code: string }> = [
    {
      label: "KIND_NOT_IN_ENUM",
      override: { kind: "not_a_kind" },
      code: "KIND_NOT_IN_ENUM",
    },
    {
      label: "PROJECT_MISSING",
      override: { project: "   " },
      code: "PROJECT_MISSING",
    },
    {
      label: "SIZE_OVER_CAP",
      override: { content: "x".repeat(RECORD_MAX_CANONICAL_BYTES + 1024) },
      code: "SIZE_OVER_CAP",
    },
    {
      label: "MULTI_DECISION_RECORD",
      override: { decisions: [{ id: "d1" }, { id: "d2" }] },
      code: "MULTI_DECISION_RECORD",
    },
    {
      label: "SNAPSHOT_CITATION_MISSING (bare auger id)",
      override: {
        sources: [{ uri: "auger://spec/task-block-1", snapshot_hash: "b".repeat(64) }],
      },
      code: "SNAPSHOT_CITATION_MISSING",
    },
    {
      label: "HASH_IDEMPOTENCY_CONFLICT",
      override: { content_hash: `deadbeef${"0".repeat(56)}` },
      code: "HASH_IDEMPOTENCY_CONFLICT",
    },
  ];

  for (const tc of cases) {
    it(`refuses ${tc.label} with the flat envelope and persists NOTHING`, async () => {
      const app = express();
      app.use(express.json());
      app.use(
        "/api/fabric/v1",
        createFabricRecordsRoutes({ namespacesPath: scratchDir }),
      );
      app.use(errorHandler);
      const { server, port } = await listen(app);
      try {
        const beforeReceipts = receiptRows().length;
        const beforeMemories = memoryRows("proj-acme-records").length;

        const res = await postRecords(port, validBody(tc.override));

        // 4xx + house FLAT envelope {error, code}, code = the named violation.
        expect(res.status).toBe(400);
        expect(res.body.code).toBe(tc.code);
        expect(typeof res.body.error).toBe("string");
        expect(res.body.error.length).toBeGreaterThan(0);
        // The flat envelope never smuggles a valid:true.
        expect(res.body.valid).toBeUndefined();

        // Nothing persisted: no memory row, no receipt.
        expect(memoryRows("proj-acme-records").length).toBe(beforeMemories);
        expect(receiptRows().length).toBe(beforeReceipts);
      } finally {
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    });
  }

  it("the content_hash echoed by the pre-flight verb round-trips through the write", async () => {
    const app = express();
    app.use(express.json());
    app.use("/api/fabric/v1", createFabricRecordsRoutes({ namespacesPath: scratchDir }));
    app.use(errorHandler);
    const { server, port } = await listen(app);
    try {
      const body = validBody({ id: "rec-hash-roundtrip" });
      const { project_ns: _ns, idempotency_key: _ik, ...recordSide } = body;
      const echoed = computeContentHash(extractRecord(recordSide));
      const res = await postRecords(port, { ...body, content_hash: echoed });
      expect(res.status).toBe(201);
      expect(res.body.content_hash).toBe(echoed);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it("routing fields never enter the identity: same record, different project_ns → same content_hash", async () => {
    const app = express();
    app.use(express.json());
    app.use("/api/fabric/v1", createFabricRecordsRoutes({ namespacesPath: scratchDir }));
    app.use(errorHandler);
    const { server, port } = await listen(app);
    try {
      const base = {
        content: "routing-independent bytes",
        kind: "concept",
        project: "proj-acme",
        sources: [],
        actor: "plugin",
      };
      const first = await postRecords(port, {
        ...base,
        id: "rec-routing-neutral",
        project_ns: "proj-acme-records",
      });
      expect(first.status).toBe(201);

      const second = await postRecords(port, {
        ...base,
        id: "rec-routing-neutral",
        project_ns: "proj-acme-records-b",
        content_hash: first.body.content_hash,
      });
      expect(second.status).toBe(201);
      // The echoed claim from namespace A still matches in namespace B —
      // the hash basis never carried the routing field.
      expect(second.body.content_hash).toBe(first.body.content_hash);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});

describe("DF-2026-36 family law: version gate, body shape, id bound", () => {
  it("missing X-Fabric-Version is 400 FABRIC_VERSION_MISSING (fail-closed, before body work)", async () => {
    const app = express();
    app.use(express.json());
    app.use("/api/fabric/v1", createFabricRecordsRoutes({ namespacesPath: scratchDir }));
    app.use(errorHandler);
    const { server, port } = await listen(app);
    try {
      const res = await postRecords(port, validBody(), {
        headers: { [VERSION_HEADER]: "" },
      });
      expect(res.status).toBe(400);
      expect(res.body.code).toBe("FABRIC_VERSION_MISSING");
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it("another major version is 400 FABRIC_VERSION_UNSUPPORTED", async () => {
    const app = express();
    app.use(express.json());
    app.use("/api/fabric/v1", createFabricRecordsRoutes({ namespacesPath: scratchDir }));
    app.use(errorHandler);
    const { server, port } = await listen(app);
    try {
      const res = await postRecords(port, validBody(), {
        headers: { [VERSION_HEADER]: "2.0" },
      });
      expect(res.status).toBe(400);
      expect(res.body.code).toBe("FABRIC_VERSION_UNSUPPORTED");
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it("a non-object body is 400 FABRIC_BODY_INVALID", async () => {
    const app = express();
    app.use(express.json());
    app.use("/api/fabric/v1", createFabricRecordsRoutes({ namespacesPath: scratchDir }));
    app.use(errorHandler);
    const { server, port } = await listen(app);
    try {
      const res = await postRecords(port, [1, 2, 3]);
      expect(res.status).toBe(400);
      expect(res.body.code).toBe("FABRIC_BODY_INVALID");
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it("a missing project_ns is 400 VALIDATION_ERROR (the only partition derivation)", async () => {
    const app = express();
    app.use(express.json());
    app.use("/api/fabric/v1", createFabricRecordsRoutes({ namespacesPath: scratchDir }));
    app.use(errorHandler);
    const { server, port } = await listen(app);
    try {
      const body = validBody();
      delete (body as Record<string, unknown>).project_ns;
      const res = await postRecords(port, body);
      expect(res.status).toBe(400);
      expect(res.body.code).toBe("VALIDATION_ERROR");
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it("an over-long record id is refused FABRIC_BODY_INVALID before persisting", async () => {
    const app = express();
    app.use(express.json());
    app.use("/api/fabric/v1", createFabricRecordsRoutes({ namespacesPath: scratchDir }));
    app.use(errorHandler);
    const { server, port } = await listen(app);
    try {
      const before = receiptRows().length;
      const res = await postRecords(
        port,
        validBody({ id: "r".repeat(FABRIC_RECORD_ID_MAX + 1) }),
      );
      expect(res.status).toBe(400);
      expect(res.body.code).toBe("FABRIC_BODY_INVALID");
      expect(res.body.error).toContain(`${FABRIC_RECORD_ID_MAX}`);
      expect(receiptRows().length).toBe(before);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});

describe("DF-2026-36 scoped Idempotency-Key (substrate bindings, scope fabric.records)", () => {
  it("identical key+body replays the stored FIRST result without a second write", async () => {
    const app = express();
    app.use(express.json());
    app.use("/api/fabric/v1", createFabricRecordsRoutes({ namespacesPath: scratchDir }));
    app.use(errorHandler);
    const { server, port } = await listen(app);
    try {
      const body = validBody({ id: "rec-idem-replay" });
      const key = `df36-idem-${crypto.randomBytes(6).toString("hex")}`;
      const first = await postRecords(port, body, {
        headers: { "Idempotency-Key": key },
      });
      expect(first.status).toBe(201);
      expect(first.headers["idempotent-replayed"]).toBeUndefined();

      const second = await postRecords(port, body, {
        headers: { "Idempotency-Key": key },
      });
      expect(second.status).toBe(201);
      expect(second.headers["idempotent-replayed"]).toBe("true");
      expect(second.body).toEqual(first.body);

      // Exactly one durable version + exactly one receipt for the record.
      const receiptsForRecord = receiptRows().filter(
        (r) => (r as any).receipt.record_id === "rec-idem-replay",
      );
      expect(receiptsForRecord).toHaveLength(1);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it("the same key with a DIFFERENT body is 409 IDEMPOTENCY_CONFLICT", async () => {
    const app = express();
    app.use(express.json());
    app.use("/api/fabric/v1", createFabricRecordsRoutes({ namespacesPath: scratchDir }));
    app.use(errorHandler);
    const { server, port } = await listen(app);
    try {
      const key = `df36-conflict-${crypto.randomBytes(6).toString("hex")}`;
      const first = await postRecords(
        port,
        validBody({ id: "rec-conflict-a" }),
        { headers: { "Idempotency-Key": key } },
      );
      expect(first.status).toBe(201);

      const second = await postRecords(
        port,
        validBody({ id: "rec-conflict-a", content: "different bytes" }),
        { headers: { "Idempotency-Key": key } },
      );
      expect(second.status).toBe(409);
      expect(second.body.code).toBe("IDEMPOTENCY_CONFLICT");
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});

describe("DF-2026-36 writer-only auth: writer token + namespace tableGrants", () => {
  function writerPrincipal(
    overrides: Partial<AuthPrincipal> = {},
  ): AuthPrincipal {
    return {
      name: "fabric-pilot-writer",
      authenticated: true,
      tokenType: "apikey",
      roles: ["writer"],
      namespaces: ["proj-acme-records"],
      tableGrants: { ...WRITER_GRANTS },
      ...overrides,
    };
  }

  async function listenWith(principal: AuthPrincipal | undefined) {
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      (req as express.Request & { user?: unknown }).user = principal;
      next();
    });
    app.use("/api/fabric/v1", createFabricRecordsRoutes({ namespacesPath: scratchDir }));
    app.use(errorHandler);
    return listen(app);
  }

  it("a scoped writer with fabric_records rw writes 2xx", async () => {
    const { server, port } = await listenWith(writerPrincipal());
    try {
      const res = await postRecords(port, validBody({ id: "rec-authed-ok" }));
      expect(res.status).toBe(201);
      expect(res.body.valid).toBe(true);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it("a writer WITHOUT the fabric_records table grant is 403", async () => {
    const { server, port } = await listenWith(
      writerPrincipal({
        name: "no-records-grant",
        tableGrants: { fabric_mounts: "rw", fabric_receipts: "rw" },
      }),
    );
    try {
      const res = await postRecords(port, validBody({ id: "rec-forbidden" }));
      expect(res.status).toBe(403);
      expect(res.body.code).toBe("FORBIDDEN");
      expect(res.body.error).toContain("fabric_records");
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it("a writer outside the namespace scope is 403", async () => {
    const { server, port } = await listenWith(
      writerPrincipal({ namespaces: ["some-other-ns"] }),
    );
    try {
      const res = await postRecords(port, validBody({ id: "rec-ns-forbidden" }));
      expect(res.status).toBe(403);
      expect(JSON.stringify(res.body)).toContain("no grant for namespace");
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});

describe("DF-2026-36 legacy safety: POST /api/memories is byte-identical", () => {
  it("the legacy remember write answers the SAME 201 shape and receipts nothing", async () => {
    const app = express();
    app.use(express.json());
    app.use("/api/fabric/v1", createFabricRecordsRoutes({ namespacesPath: scratchDir }));
    app.use("/api/memories", createMemoryRoutes);
    app.use(errorHandler);
    const { server, port } = await listen(app);
    try {
      const beforeReceipts = receiptRows().length;
      const legacyKey = `/legacy/df36-probe-${crypto.randomBytes(4).toString("hex")}`;

      const res = await httpRequest("POST", port, LEGACY_MEMORIES_PATH, {
        key: legacyKey,
        domain: "concept",
        content: "legacy write, untouched by the fabric verb",
      });

      // The legacy contract: 201 + the documented response fields.
      expect(res.status).toBe(201);
      expect(res.body.id).toBeTruthy();
      expect(res.body.key).toBe(legacyKey);
      expect(res.body.domain).toBe("concept");
      expect(res.body.content).toBe("legacy write, untouched by the fabric verb");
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

  it("the fabric verb leaves the legacy route's validation contract untouched", async () => {
    const app = express();
    app.use(express.json());
    app.use("/api/fabric/v1", createFabricRecordsRoutes({ namespacesPath: scratchDir }));
    app.use("/api/memories", createMemoryRoutes);
    app.use(errorHandler);
    const { server, port } = await listen(app);
    try {
      // The legacy missing-fields refusal — same code, same envelope as before
      // this row (400 VALIDATION_ERROR), NOT the fabric envelope.
      const res = await httpRequest("POST", port, LEGACY_MEMORIES_PATH, {
        key: "/legacy/incomplete",
      });
      expect(res.status).toBe(400);
      expect(res.body.code).toBe("VALIDATION_ERROR");
      expect(res.body.error).toContain("Missing required fields");
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});

// ---------------------------------------------------------------------------
// DF-2026-40 — the inner memories append runs under a derived principal
// carrying ONLY the memories write (SERVER-GAP S4): the fabric-writer preset
// has no memories grant, and the daemon write queue re-authorizes every
// enqueue, so the store must widen that one grant for its internal write.
// ---------------------------------------------------------------------------

describe("DF-2026-40 — records store derived principal (SERVER-GAP S4)", () => {
  it("adds only the memories write, keeps identity and scope, never mutates", () => {
    const caller: AuthPrincipal = {
      name: "fabric-writer-preset",
      authenticated: true,
      tokenType: "apikey",
      roles: ["writer"],
      namespaces: ["proj-acme-records"],
      tableGrants: {
        fabric_mounts: "rw",
        fabric_receipts: "rw",
        fabric_records: "rw",
        fabric_binding: "rw",
      },
    };
    const derived = fabricRecordStorePrincipal(caller);
    // The one widened grant.
    expect(derived.tableGrants?.memories).toBe("write");
    // Everything else preserved.
    expect(derived.name).toBe(caller.name);
    expect(derived.namespaces).toEqual(caller.namespaces);
    expect(derived.tableGrants?.fabric_records).toBe("rw");
    // The caller's own map is untouched: least privilege stays the identity.
    expect(caller.tableGrants?.memories).toBeUndefined();
    // A principal without any tableGrants still derives a memories write only.
    const bare = fabricRecordStorePrincipal({ ...caller, tableGrants: undefined });
    expect(bare.tableGrants).toEqual({ memories: "write" });
  });
});
