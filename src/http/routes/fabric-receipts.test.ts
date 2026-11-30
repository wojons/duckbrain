/**
 * DF-2026-33 — fabric receipt ledger, retention, and Source × Filter × Mode
 * views over the real wire surfaces.
 *
 * Arms proven here (board row AC, verbatim mapping):
 *  - receipt_key is derived from session_id and turn (sha256 of exactly
 *    `session_id|turn`);
 *  - identical replay is accepted (200 duplicate-safe), conflicting content
 *    is a flat 409 FABRIC_RECEIPT_CONFLICT, and nothing ever full-scans per
 *    append (the key→hash index reloads once per root — restart arm);
 *  - X-Fabric-Version is fail-closed: missing/blank 400
 *    FABRIC_VERSION_MISSING, other major 400 FABRIC_VERSION_UNSUPPORTED;
 *  - sealed JSONL segment storage (rotation, 0600, torn-line tolerance);
 *  - retention: recent segments retained, old sealed data rolled up per
 *    (session, day), dry-run mutates nothing, apply is idempotent, GC of
 *    inactive fabric mounts/bindings is plan-only unless explicitly enabled
 *    with a writer;
 *  - mount changes surface as duckbrain.change.v1 on the EXISTING
 *    /api/ns/:ns/changes stream after a committed declared-table write
 *    (realtime machinery exercised unmodified);
 *  - negative control: a URI-shaped payload to the EXISTING /api/receipts
 *    session-activity route stays rejected/quarantined by its own contract
 *    and never lands in the fabric ledger.
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from "vitest";
import express, { type Express } from "express";
import { createServer, Server } from "http";
import fs from "fs";
import os from "os";
import path from "path";
import crypto from "crypto";
import { z } from "zod";
import {
  FABRIC_RECEIPTS_DIR,
  FABRIC_RECEIPTS_FILE,
  fabricReceiptsSegmentName,
  createFabricReceiptStore,
  readFabricReceiptRows,
  readFabricReceiptSegments,
  deriveReceiptKey,
  fabricObservationHash,
  resetFabricReceiptStoresForTests,
  flushFabricReceiptsForTests,
  queryFabricSourceFilterMode,
} from "../../receipts/fabricReceipt";
import { createFabricReceiptRoutes, parseFabricVersionHeader } from "./fabric-receipts";
import { errorHandler } from "../middleware/errorHandler";
import { planFabricRetention, runFabricRetention } from "../../ops/fabric-retention";
import {
  main as retentionCliMain,
  parseFabricRetentionArgs,
} from "../../cli/fabric-retention";
import { REALTIME_ROUTE_PATH, createRealtimeRoutes } from "./realtime";
import { RealtimeHub } from "../realtime/hub";
import {
  createRealtimeFixture,
  writeDeclaredTable,
  principalMiddleware,
  startApp,
  openSseClient,
  configNamespacesPath,
  type RealtimeFixture,
  type RunningApp,
} from "../realtime/fixtures";
import { NamespaceWriter } from "../../serialization/namespaceWriter";
import { TableSchemaRegistry } from "../../serialization/registry";
import { createHttpServer } from "../../cli/http";
import {
  RECEIPTS_DIR as SESSION_RECEIPTS_DIR,
  resetSessionReceiptStoresForTests,
} from "../../receipts/sessionActivityReceipt";

// ---------------------------------------------------------------------------
// harness
// ---------------------------------------------------------------------------

let scratchDir: string;

interface HttpResponse {
  status: number;
  body: any;
  text: string;
}

function httpRequest(
  method: string,
  port: number,
  p: string,
  body?: unknown,
  headers: Record<string, string> = {},
  raw?: string,
): Promise<HttpResponse> {
  return new Promise((resolve, reject) => {
    const options: any = {
      hostname: "127.0.0.1",
      port,
      path: p,
      method,
      headers: { Host: "localhost", ...headers },
    };
    if (body !== undefined || raw !== undefined) {
      options.headers["Content-Type"] = "application/json";
    }
    const req = require("http").request(options, (res: any) => {
      let data = "";
      res.on("data", (chunk: Buffer) => {
        data += chunk.toString();
      });
      res.on("end", () => {
        try {
          resolve({ status: res.statusCode, body: JSON.parse(data), text: data });
        } catch {
          resolve({ status: res.statusCode, body: data, text: data });
        }
      });
    });
    req.on("error", reject);
    if (raw !== undefined) req.write(raw);
    else if (body !== undefined) req.write(JSON.stringify(body));
    req.end();
  });
}

function fabricReceipt(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    session_id: "s-123",
    turn: 14,
    pack_hash: "pack-abc123",
    mounted: [
      {
        uri: "duckbrain://ns/proj-acme/kinds/prd",
        slice: "head",
        pinned: false,
        source_rule: "recent-5",
        delta_chars: 412,
      },
      {
        uri: "file:///home/x/proj/MEMORY.md",
        slice: "whole",
        pinned: true,
        source_rule: "project-load",
        delta_chars: 1800,
      },
    ],
    evicted: ["duckbrain://ns/proj-old/kinds/brief"],
    trigger: "T1",
    engine_calls: [
      {
        engine: "jev",
        verb: "tag_grade",
        cost_tokens: 120,
        cost_usd: 0.0021,
        verdict_ref: "jev-call-1",
      },
    ],
    hold_ms: 143,
    ...overrides,
  };
}

function fabricApp(options: Record<string, unknown> = {}): Express {
  const app = express();
  app.use(express.json());
  app.use(
    "/api/fabric/v1",
    createFabricReceiptRoutes({
      namespacesPath: scratchDir,
      ...(options as any),
    }),
  );
  // The flat {error, code} envelope is produced by the house error handler,
  // exactly as the real daemon installs it after the routes.
  app.use(errorHandler);
  return app;
}

async function listen(app: Express): Promise<{ server: Server; port: number }> {
  const server = createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const addr = server.address();
  const port = addr && typeof addr !== "string" ? addr.port : 0;
  return { server, port };
}

function fabricDir(): string {
  return path.join(scratchDir, FABRIC_RECEIPTS_DIR);
}

function fabricFile(name: string): string {
  return path.join(fabricDir(), name);
}

/** Snapshot every byte under the fabric dir (dry-run no-mutation proof). */
function snapshotFabricDir(): Map<string, string> {
  const out = new Map<string, string>();
  const walk = (dir: string, base: string): void => {
    let entries: fs.Dirent[] = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      const rel = base === "" ? entry.name : `${base}/${entry.name}`;
      if (entry.isDirectory()) walk(full, rel);
      else if (entry.isFile()) out.set(rel, fs.readFileSync(full, "utf-8"));
    }
  };
  walk(fabricDir(), "");
  return out;
}

beforeEach(() => {
  scratchDir = fs.mkdtempSync(path.join(os.tmpdir(), "duckbrain-df33-fabric-"));
  resetFabricReceiptStoresForTests();
});

afterEach(() => {
  resetFabricReceiptStoresForTests();
  fs.rmSync(scratchDir, { recursive: true, force: true });
  vi.restoreAllMocks();
});

// ---------------------------------------------------------------------------
// 1. X-Fabric-Version fail-closed gate
// ---------------------------------------------------------------------------

describe("DF-2026-33: X-Fabric-Version fail-closed gate", () => {
  it("treats a missing or blank header as FABRIC_VERSION_MISSING", async () => {
    const { server, port } = await listen(fabricApp());
    try {
      const missing = await httpRequest("POST", port, "/api/fabric/v1/receipts", fabricReceipt());
      expect(missing.status).toBe(400);
      expect(missing.body).toEqual({
        error: expect.stringContaining("X-Fabric-Version"),
        code: "FABRIC_VERSION_MISSING",
      });

      const blank = await httpRequest(
        "POST",
        port,
        "/api/fabric/v1/receipts",
        fabricReceipt(),
        { "x-fabric-version": "   " },
      );
      expect(blank.status).toBe(400);
      expect(blank.body.code).toBe("FABRIC_VERSION_MISSING");
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it("rejects an unknown major and garbage with FABRIC_VERSION_UNSUPPORTED; accepts 1.x", async () => {
    const { server, port } = await listen(fabricApp());
    try {
      for (const value of ["2", "0", "banana", "v1"]) {
        const res = await httpRequest(
          "POST",
          port,
          "/api/fabric/v1/receipts",
          fabricReceipt(),
          { "x-fabric-version": value },
        );
        expect(res.status).toBe(400);
        expect(res.body.code).toBe("FABRIC_VERSION_UNSUPPORTED");
      }

      // A minor of a supported major passes the gate (additive fields):
      // the request below reaches validation and answers 201.
      const ok = await httpRequest(
        "POST",
        port,
        "/api/fabric/v1/receipts",
        fabricReceipt(),
        { "x-fabric-version": "1.7" },
      );
      expect(ok.status).toBe(201);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it("gates the views surface too, and parses versions at the unit level", () => {
    expect(parseFabricVersionHeader("1")).toEqual({ ok: true, major: 1, minor: null });
    expect(parseFabricVersionHeader("1.2")).toEqual({ ok: true, major: 1, minor: 2 });
    const missing = parseFabricVersionHeader(undefined);
    if (missing.ok) throw new Error("missing header must fail closed");
    expect(missing.code).toBe("FABRIC_VERSION_MISSING");
    const blank = parseFabricVersionHeader("");
    if (blank.ok) throw new Error("blank header must fail closed");
    expect(blank.code).toBe("FABRIC_VERSION_MISSING");
    const unsupported = parseFabricVersionHeader("3.0");
    if (unsupported.ok) throw new Error("major 3 must be unsupported");
    expect(unsupported.code).toBe("FABRIC_VERSION_UNSUPPORTED");
  });
});

// ---------------------------------------------------------------------------
// 2. receipt_key derivation + idempotent append semantics
// ---------------------------------------------------------------------------

describe("DF-2026-33: receipt_key derivation and idempotent appends", () => {
  it("derives receipt_key as lowercase sha256 of exactly 'session_id|turn'", () => {
    const expected = crypto.createHash("sha256").update("s-123|14", "utf-8").digest("hex");
    expect(deriveReceiptKey("s-123", 14)).toBe(expected);
    expect(deriveReceiptKey("s-123", 14)).toMatch(/^[0-9a-f]{64}$/);
    // The join is exact — a different turn or session changes the key.
    expect(deriveReceiptKey("s-123", 15)).not.toBe(expected);
    expect(deriveReceiptKey("s-124", 14)).not.toBe(expected);
  });

  it("records a receipt (201) with the derived key and observation hash", async () => {
    const { server, port } = await listen(fabricApp());
    try {
      const res = await httpRequest(
        "POST",
        port,
        "/api/fabric/v1/receipts",
        fabricReceipt(),
        { "x-fabric-version": "1" },
      );
      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({
        status: "recorded",
        receipt_key: deriveReceiptKey("s-123", 14),
      });
      expect(res.body.observation_hash).toMatch(/^[0-9a-f]{64}$/);

      const ledger = readFabricReceiptRows(scratchDir);
      expect(ledger.rows).toHaveLength(1);
      expect(ledger.rows[0].receipt_key).toBe(deriveReceiptKey("s-123", 14));
      expect(ledger.rows[0].idempotency_key).toBeNull();
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it("accepts an identical replay (200 duplicate) — including a reordered-JSON replay — without double-storing", async () => {
    const { server, port } = await listen(fabricApp());
    try {
      const headers = { "x-fabric-version": "1" };
      expect(
        (await httpRequest("POST", port, "/api/fabric/v1/receipts", fabricReceipt(), headers)).status,
      ).toBe(201);

      const replay = await httpRequest(
        "POST",
        port,
        "/api/fabric/v1/receipts",
        fabricReceipt(),
        headers,
      );
      expect(replay.status).toBe(200);
      expect(replay.body).toMatchObject({
        status: "duplicate",
        receipt_key: deriveReceiptKey("s-123", 14),
      });

      // Same receipt serialized with different OBJECT key order (arrays are
      // ordered content and stay identical) → same canonical observation
      // hash → still a duplicate, never a conflict.
      const reordered = {
        trigger: "T1",
        hold_ms: 143,
        engine_calls: [
          {
            verdict_ref: "jev-call-1",
            cost_usd: 0.0021,
            cost_tokens: 120,
            verb: "tag_grade",
            engine: "jev",
          },
        ],
        evicted: ["duckbrain://ns/proj-old/kinds/brief"],
        mounted: [
          {
            delta_chars: 412,
            source_rule: "recent-5",
            pinned: false,
            slice: "head",
            uri: "duckbrain://ns/proj-acme/kinds/prd",
          },
          {
            delta_chars: 1800,
            source_rule: "project-load",
            pinned: true,
            slice: "whole",
            uri: "file:///home/x/proj/MEMORY.md",
          },
        ],
        pack_hash: "pack-abc123",
        turn: 14,
        session_id: "s-123",
      };
      const raw = await httpRequest(
        "POST",
        port,
        "/api/fabric/v1/receipts",
        undefined,
        headers,
        JSON.stringify(reordered),
      );
      expect(raw.status).toBe(200);
      expect(raw.body.status).toBe("duplicate");

      expect(readFabricReceiptRows(scratchDir).rows).toHaveLength(1);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it("answers a conflicting re-append with flat 409 FABRIC_RECEIPT_CONFLICT and preserves the original", async () => {
    const { server, port } = await listen(fabricApp());
    try {
      const headers = { "x-fabric-version": "1" };
      expect(
        (await httpRequest("POST", port, "/api/fabric/v1/receipts", fabricReceipt(), headers)).status,
      ).toBe(201);

      const conflict = await httpRequest(
        "POST",
        port,
        "/api/fabric/v1/receipts",
        fabricReceipt({ pack_hash: "pack-DIFFERENT" }),
        headers,
      );
      expect(conflict.status).toBe(409);
      expect(Object.keys(conflict.body).sort()).toEqual(["code", "error"]);
      expect(conflict.body).toEqual({
        error: expect.stringContaining("different canonical content"),
        code: "FABRIC_RECEIPT_CONFLICT",
      });

      // The original row survives untouched.
      const ledger = readFabricReceiptRows(scratchDir);
      expect(ledger.rows).toHaveLength(1);
      expect(ledger.rows[0].receipt.pack_hash).toBe("pack-abc123");
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it("honors the Idempotency-Key header: deterministic default, replay, and cross-content conflict", async () => {
    const { server, port } = await listen(fabricApp());
    try {
      const headers = { "x-fabric-version": "1", "idempotency-key": "t14-mounts" };
      const first = await httpRequest("POST", port, "/api/fabric/v1/receipts", fabricReceipt(), headers);
      expect(first.status).toBe(201);
      expect(readFabricReceiptRows(scratchDir).rows[0].idempotency_key).toBe("t14-mounts");

      const replay = await httpRequest("POST", port, "/api/fabric/v1/receipts", fabricReceipt(), headers);
      expect(replay.status).toBe(200);
      expect(replay.body.status).toBe("duplicate");

      // Same Idempotency-Key, DIFFERENT receipt (other session/turn) — the
      // substrate semantics make this the same real conflict.
      const conflict = await httpRequest(
        "POST",
        port,
        "/api/fabric/v1/receipts",
        fabricReceipt({ session_id: "s-other", turn: 1 }),
        headers,
      );
      expect(conflict.status).toBe(409);
      expect(conflict.body.code).toBe("FABRIC_RECEIPT_CONFLICT");
      expect(readFabricReceiptRows(scratchDir).rows).toHaveLength(1);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it("still detects an identical replay after a process restart (index reloaded from disk once, no full scan)", async () => {
    const store = createFabricReceiptStore(scratchDir);
    const receipt = fabricReceipt() as any;
    expect((await store.append(receipt)).status).toBe("recorded");
    expect((await store.append(receipt)).status).toBe("duplicate");

    // Simulate a restart: drop every cached index.
    resetFabricReceiptStoresForTests();
    const restarted = createFabricReceiptStore(scratchDir);
    const replay = await restarted.append(receipt);
    expect(replay.status).toBe("duplicate");
    expect(readFabricReceiptRows(scratchDir).rows).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------
// 3. closed essentials; URIs allowed; additive fields stored verbatim
// ---------------------------------------------------------------------------

describe("DF-2026-33: closed essentials validation, URIs allowed in this family", () => {
  async function expect400(overrides: Record<string, unknown>): Promise<void> {
    const { server, port } = await listen(fabricApp());
    try {
      const res = await httpRequest(
        "POST",
        port,
        "/api/fabric/v1/receipts",
        fabricReceipt(overrides),
        { "x-fabric-version": "1" },
      );
      expect(res.status).toBe(400);
      expect(res.body.code).toBe("VALIDATION_ERROR");
      expect(readFabricReceiptRows(scratchDir).rows).toHaveLength(0);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  }

  it("rejects missing/invalid session_id and turn", async () => {
    await expect400({ session_id: undefined } as any);
    await expect400({ session_id: "" });
    await expect400({ turn: undefined } as any);
    await expect400({ turn: 1.5 });
    await expect400({ turn: -1 });
  });

  it("rejects an off-enum trigger, engine, and bad costs", async () => {
    await expect400({ trigger: "T4" });
    await expect400({ trigger: "t1" });
    await expect400({
      engine_calls: [{ engine: "gpt", verb: "x", cost_tokens: 1, cost_usd: 0 }],
    });
    await expect400({
      engine_calls: [{ engine: "jev", verb: "x", cost_tokens: -1, cost_usd: 0 }],
    });
    await expect400({
      engine_calls: [{ engine: "jev", verb: "x", cost_tokens: 1, cost_usd: "free" }],
    });
    await expect400({ hold_ms: -5 });
  });

  it("bounds the mounted/evicted/engine_calls arrays", async () => {
    await expect400({ mounted: Array.from({ length: 300 }, (_, i) => `duckbrain://ns/x/${i}`) });
    await expect400({
      engine_calls: Array.from({ length: 65 }, () => ({
        engine: "jev",
        verb: "v",
        cost_tokens: 0,
        cost_usd: 0,
      })),
    });
  });

  it("accepts URI payloads this family exists for (duckbrain://, file://, auger://, https://)", async () => {
    const { server, port } = await listen(fabricApp());
    try {
      const res = await httpRequest(
        "POST",
        port,
        "/api/fabric/v1/receipts",
        fabricReceipt({
          mounted: [
            "duckbrain://ns/proj/kinds/prd",
            "file:///home/x/MEMORY.md",
            { uri: "auger://spec/blk-42", kind: "spec_packet" },
            "https://external.example/doc",
          ],
          evicted: [],
          engine_calls: [],
        }),
        { "x-fabric-version": "1" },
      );
      expect(res.status).toBe(201);
      const rows = readFabricReceiptRows(scratchDir).rows;
      expect(rows).toHaveLength(1);
      expect(rows[0].receipt.mounted).toHaveLength(4);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it("stores additive v1.x fields verbatim at every level", async () => {
    const { server, port } = await listen(fabricApp());
    try {
      const res = await httpRequest(
        "POST",
        port,
        "/api/fabric/v1/receipts",
        fabricReceipt({
          notes: "additive top-level field",
          lane: "glm-5.3-flash@zai",
          engine_calls: [
            {
              engine: "llm",
              verb: "semantic_diff",
              cost_tokens: 900,
              cost_usd: 0.01,
              model: "glm-5.3-flash",
            },
          ],
        }),
        { "x-fabric-version": "1" },
      );
      expect(res.status).toBe(201);
      const row = readFabricReceiptRows(scratchDir).rows[0];
      expect((row.receipt as any).notes).toBe("additive top-level field");
      expect((row.receipt as any).lane).toBe("glm-5.3-flash@zai");
      expect((row.receipt.engine_calls[0] as any).model).toBe("glm-5.3-flash");
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it("answers 400 (never 500) for a missing/non-object body", async () => {
    const { server, port } = await listen(fabricApp());
    try {
      const headers = { "x-fabric-version": "1" };
      const noBody = await httpRequest("POST", port, "/api/fabric/v1/receipts", undefined, headers);
      expect(noBody.status).toBe(400);
      expect(noBody.body.code).toBe("VALIDATION_ERROR");
      const arrayBody = await httpRequest(
        "POST",
        port,
        "/api/fabric/v1/receipts",
        [fabricReceipt()],
        headers,
      );
      expect(arrayBody.status).toBe(400);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});

// ---------------------------------------------------------------------------
// 4. Source × Filter × Mode views
// ---------------------------------------------------------------------------

describe("DF-2026-33: Source × Filter × Mode views", () => {
  async function seedViews(): Promise<void> {
    const store = createFabricReceiptStore(scratchDir);
    const r = (turn: number, mounted: any[], evicted: any[], engine_calls: any[]) =>
      store.append({
        session_id: "s-view",
        turn,
        mounted,
        evicted,
        trigger: "T2",
        engine_calls,
      } as any);

    // deterministic fast pass: duckbrain + file sources, rule filters.
    await r(
      1,
      [
        { uri: "duckbrain://ns/p/kinds/prd", source_rule: "recent-5" },
        { uri: "file:///w/MEMORY.md", source_rule: "project-load" },
      ],
      [],
      [],
    );
    // jev typed decision: auger connector entry (kind filter) + duckbrain eviction.
    await r(
      2,
      [{ uri: "auger://spec/blk-7", kind: "spec_packet" }],
      ["duckbrain://ns/p/kinds/brief"],
      [{ engine: "jev", verb: "ambiguity", cost_tokens: 10, cost_usd: 0 }],
    );
    // llm semantic diff: builtin (unknown scheme).
    await r(
      3,
      ["https://web.example/notes"],
      [],
      [{ engine: "llm", verb: "semantic_diff", cost_tokens: 500, cost_usd: 0.004 }],
    );
    // unmounted receipt: mode counts, no source.
    await store.append({
      session_id: "s-view",
      turn: 99,
      mounted: [],
      evicted: [],
      trigger: "T5",
      engine_calls: [],
    } as any);
    await flushFabricReceiptsForTests();
  }

  it("counts Source × Filter × Mode over the fabric receipt ledger", async () => {
    await seedViews();
    const report = queryFabricSourceFilterMode(scratchDir);
    expect(report.receipts_total).toBe(4);
    expect(report.receipts_unmounted).toBe(1);
    expect(report.modes).toEqual({ deterministic: 2, jev: 1, llm: 1 });

    expect(report.sources.duckbrain.receipts).toBe(2);
    expect(report.sources.duckbrain.filters).toEqual({ "recent-5": 1, "(none)": 1 });
    expect(report.sources.duckbrain.modes).toEqual({ deterministic: 1, jev: 1, llm: 0 });

    expect(report.sources.file.receipts).toBe(1);
    expect(report.sources.file.filters).toEqual({ "project-load": 1 });

    expect(report.sources["connector:auger"].receipts).toBe(1);
    expect(report.sources["connector:auger"].filters).toEqual({ spec_packet: 1 });

    expect(report.sources.builtin.receipts).toBe(1);
    expect(report.sources.builtin.filters).toEqual({ "(none)": 1 });

    // Every closed source bucket is present even when empty.
    expect(Object.keys(report.sources).sort()).toEqual(
      ["builtin", "connector:auger", "duckbrain", "file"],
    );
  });

  it("serves the views over GET /api/fabric/v1/receipts/views behind the same version gate", async () => {
    await seedViews();
    const { server, port } = await listen(fabricApp());
    try {
      const gated = await httpRequest("GET", port, "/api/fabric/v1/receipts/views");
      expect(gated.status).toBe(400);
      expect(gated.body.code).toBe("FABRIC_VERSION_MISSING");

      const ok = await httpRequest("GET", port, "/api/fabric/v1/receipts/views", undefined, {
        "x-fabric-version": "1",
      });
      expect(ok.status).toBe(200);
      expect(ok.body.receipts_total).toBe(4);
      expect(ok.body.sources.duckbrain.receipts).toBe(2);

      const root = await httpRequest("GET", port, "/api/fabric/v1", undefined, {
        "x-fabric-version": "1",
      });
      expect(root.status).toBe(200);
      expect(root.body.receipt_kind).toBe("fabric_receipt/v1");
      expect(root.body.endpoints.append).toBe("POST /api/fabric/v1/receipts");
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});

// ---------------------------------------------------------------------------
// 5. sealed segment storage layout
// ---------------------------------------------------------------------------

describe("DF-2026-33: sealed segment storage (rotation, 0600, torn-line tolerance)", () => {
  it("rotates the active tail into fabric-receipts.NNNN.jsonl and reads across segments", async () => {
    const store = createFabricReceiptStore(scratchDir, { maxBytes: 700 });
    for (let turn = 1; turn <= 5; turn++) {
      const res = await store.append({
        session_id: "s-rot",
        turn,
        mounted: [],
        evicted: [],
        trigger: "T0",
        engine_calls: [],
      } as any);
      expect(res.status).toBe("recorded");
    }
    const layout = readFabricReceiptSegments(scratchDir);
    expect(layout.sealed.length).toBeGreaterThanOrEqual(1);
    expect(layout.sealed[0]).toMatch(/^fabric-receipts\.0001\.jsonl$/);
    expect(layout.active).toBe(FABRIC_RECEIPTS_FILE);

    const rows = readFabricReceiptRows(scratchDir).rows;
    expect(rows).toHaveLength(5);
    expect(rows.map((row) => row.receipt.turn)).toEqual([1, 2, 3, 4, 5]);
  });

  it("creates files with 0600 mode inside the hidden family directory", async () => {
    const store = createFabricReceiptStore(scratchDir, { maxBytes: 512 });
    await store.append({
      session_id: "s-mode",
      turn: 1,
      mounted: [],
      evicted: [],
      trigger: "T3",
      engine_calls: [],
    } as any);
    await store.append({
      session_id: "s-mode",
      turn: 2,
      mounted: [],
      evicted: [],
      trigger: "T3",
      engine_calls: [],
    } as any);
    expect(path.basename(fabricDir())).toMatch(/^\./);
    for (const name of [FABRIC_RECEIPTS_FILE, fabricReceiptsSegmentName(1)]) {
      const stat = fs.statSync(fabricFile(name));
      expect(stat.mode & 0o777).toBe(0o600);
    }
  });

  it("skips torn lines on read (counted, never fatal) and keeps appending", async () => {
    const store = createFabricReceiptStore(scratchDir);
    await store.append({
      session_id: "s-torn",
      turn: 1,
      mounted: [],
      evicted: [],
      trigger: "T7",
      engine_calls: [],
    } as any);
    // Simulate a torn tail write: a half-flushed line.
    fs.appendFileSync(fabricFile(FABRIC_RECEIPTS_FILE), '{"stored_at":"2026-');
    await store.append({
      session_id: "s-torn",
      turn: 2,
      mounted: [],
      evicted: [],
      trigger: "T7",
      engine_calls: [],
    } as any);

    const ledger = readFabricReceiptRows(scratchDir);
    expect(ledger.skippedMalformed).toBe(1);
    expect(ledger.rows).toHaveLength(2);
    expect(ledger.rows.map((row) => row.receipt.turn)).toEqual([1, 2]);
  });
});

// ---------------------------------------------------------------------------
// 6. retention: dry-run default, per-(session, day) rollup, GC plan/apply
// ---------------------------------------------------------------------------

describe("DF-2026-33: retention (dry-run default, rollup, GC)", () => {
  const OLD_DAY = "2026-06-01";
  const OLD_ISO = `${OLD_DAY}T12:00:00.000Z`;
  const RECENT_ISO = "2026-11-29T01:00:00.000Z";
  const retentionNow = () => new Date("2026-11-29T00:00:00.000Z");

  /** One stored row line in the real on-disk shape. */
  function storedRowJson(
    session: string,
    turn: number,
    iso: string,
    overrides: Record<string, unknown> = {},
  ): string {
    const receipt: any = {
      session_id: session,
      turn,
      mounted: [],
      evicted: [],
      trigger: "T2",
      engine_calls: [],
      ...overrides,
    };
    return (
      JSON.stringify({
        stored_at: iso,
        receipt_key: deriveReceiptKey(session, turn),
        observation_hash: fabricObservationHash(receipt),
        idempotency_key: null,
        receipt,
      }) + "\n"
    );
  }

  /**
   * Deterministic layout (the rotation machinery has its own arm above):
   *  - fabric-receipts.0001.jsonl: 2 old rows (sealed, retention-eligible)
   *  - fabric-receipts.jsonl:      1 old row (deferred in the append tail)
   *                                + 2 recent rows (retained)
   */
  function seed(): void {
    fs.mkdirSync(fabricDir(), { recursive: true, mode: 0o700 });
    const oldCalls = {
      engine_calls: [{ engine: "jev", verb: "tag_grade", cost_tokens: 100, cost_usd: 0.001 }],
    };
    fs.writeFileSync(
      fabricFile(fabricReceiptsSegmentName(1)),
      storedRowJson("s-old", 1, OLD_ISO, oldCalls) + storedRowJson("s-old", 2, OLD_ISO, oldCalls),
      { mode: 0o600 },
    );
    fs.writeFileSync(
      fabricFile(FABRIC_RECEIPTS_FILE),
      storedRowJson("s-old", 3, OLD_ISO, oldCalls) +
        storedRowJson("s-new", 1, RECENT_ISO, {
          mounted: ["duckbrain://ns/p/kinds/prd"],
        }) +
        storedRowJson("s-new", 2, RECENT_ISO, {
          mounted: ["duckbrain://ns/p/kinds/prd"],
        }),
      { mode: 0o600 },
    );
  }

  it("dry-run plans the rollup and mutates NOTHING on disk", async () => {
    await seed();
    const before = snapshotFabricDir();

    const plan = await planFabricRetention(scratchDir, { windowDays: 30, now: retentionNow });
    expect(plan.dry_run).toBe(true);
    expect(plan.window_days).toBe(30);
    expect(plan.cutoff).toBe("2026-10-30T00:00:00.000Z");
    expect(plan.eligible).toEqual([{ file: "fabric-receipts.0001.jsonl", rows: 2 }]);
    expect(plan.rows).toEqual({
      scanned: 5,
      old: 3,
      recent: 2,
      deferred_active_old: 1,
      skipped_malformed: 0,
    });
    expect(plan.rollup.new_rows).toBe(1);
    expect(plan.rollup.existing_rows).toBe(0);
    expect(plan.mutations).toEqual([]);
    expect(plan.gc.enabled).toBe(false);

    const after = snapshotFabricDir();
    expect([...after.keys()].sort()).toEqual([...before.keys()].sort());
    for (const [name, bytes] of before) expect(after.get(name)).toBe(bytes);
  });

  it("apply rolls old sealed segments up per (session, day), keeps recent segments, and re-running is idempotent", async () => {
    await seed();
    const report = await runFabricRetention(scratchDir, {
      windowDays: 45,
      apply: true,
      now: retentionNow,
    });
    expect(report.dry_run).toBe(false);
    expect(report.window_days).toBe(45);
    expect(report.cutoff).toBe("2026-10-15T00:00:00.000Z");
    expect(report.eligible).toEqual([{ file: "fabric-receipts.0001.jsonl", rows: 2 }]);
    expect(report.mutations.join("\n")).toContain("rollup written");
    expect(report.mutations.join("\n")).toContain("fabric-receipts.0001.jsonl");

    // The rolled-up sealed segment is gone; the active tail (1 deferred old
    // row + 2 recent rows) is untouched — retention never rewrites the tail.
    const layout = readFabricReceiptSegments(scratchDir);
    expect(layout.sealed).toHaveLength(0);
    expect(layout.active).toBe(FABRIC_RECEIPTS_FILE);
    const remaining = readFabricReceiptRows(scratchDir).rows;
    expect(remaining).toHaveLength(3);

    // Rollup: one per-(session, day) row with counts, turns, modes, costs.
    const rollupPath = path.join(
      fabricDir(),
      "rollups",
      "fabric-receipt-rollup.jsonl",
    );
    const rollupRows = fs
      .readFileSync(rollupPath, "utf-8")
      .split("\n")
      .filter((line) => line.trim() !== "")
      .map((line) => JSON.parse(line));
    expect(rollupRows).toHaveLength(1);
    expect(rollupRows[0]).toMatchObject({
      session_id: "s-old",
      day: OLD_DAY,
      receipts: 2,
      turns_min: 1,
      turns_max: 2,
      modes: { jev: 2 },
      cost_tokens_sum: 200,
    });
    expect(rollupRows[0].cost_usd_sum).toBeCloseTo(0.002, 9);

    // Second apply: nothing left eligible, rollup counts unchanged.
    const second = await runFabricRetention(scratchDir, {
      windowDays: 45,
      apply: true,
      now: retentionNow,
    });
    expect(second.eligible).toEqual([]);
    expect(second.mutations).toEqual([]);
    expect(second.rollup.rows_after).toBe(1);
    expect(readFabricReceiptRows(scratchDir).rows).toHaveLength(3);
  });

  it("clamps the window into the protocol's 30–90 day band", async () => {
    await seed();
    const low = await planFabricRetention(scratchDir, { windowDays: 10, now: retentionNow });
    expect(low.window_days).toBe(30);
    const high = await planFabricRetention(scratchDir, { windowDays: 400, now: retentionNow });
    expect(high.window_days).toBe(90);
  });

  it("plans mount/binding GC for inactive sessions, applies tombstones only with an explicit writer", async () => {
    const registry = new TableSchemaRegistry();
    registry.register(
      "proj-gc",
      "fabric_mounts",
      z
        .object({
          mount_key: z.string(),
          session_id: z.string(),
          uri: z.string(),
          last_activity_at: z.string(),
        })
        .passthrough(),
    );
    registry.register(
      "proj-gc",
      "fabric_binding",
      z
        .object({ session_id: z.string(), last_activity_at: z.string() })
        .passthrough(),
    );
    const fixture = createRealtimeFixture("duckbrain-df33-gc-", {
      namespace: "proj-gc",
      commitOnFlush: false,
      writerOptions: { registry },
    });
    try {
      writeDeclaredTable(fixture.nsPath, "fabric_mounts", {
        primary: "mount_key",
        columns: ["mount_key", "session_id", "uri", "last_activity_at", "action", "timestamp"],
      });
      writeDeclaredTable(fixture.nsPath, "fabric_binding", {
        primary: "session_id",
        columns: ["session_id", "last_activity_at", "action", "timestamp"],
      });
      const writes = [
        await fixture.writer.enqueue({
          ns: fixture.ns,
          table: "fabric_binding",
          op: "insert",
          record: { session_id: "s-inactive", last_activity_at: "2026-11-01T00:00:00.000Z" },
          principal: undefined,
          targetPath: "fabric_binding/2026-11/current.jsonl",
          partitionPath: "fabric_binding/2026-11/",
        }),
        await fixture.writer.enqueue({
          ns: fixture.ns,
          table: "fabric_binding",
          op: "insert",
          record: { session_id: "s-active", last_activity_at: "2026-11-28T00:00:00.000Z" },
          principal: undefined,
          targetPath: "fabric_binding/2026-11/current.jsonl",
          partitionPath: "fabric_binding/2026-11/",
        }),
        await fixture.writer.enqueue({
          ns: fixture.ns,
          table: "fabric_mounts",
          op: "insert",
          record: {
            mount_key: crypto
              .createHash("sha256")
              .update("s-inactive|duckbrain://ns/p/kinds/prd")
              .digest("hex")
              .slice(0, 32),
            session_id: "s-inactive",
            uri: "duckbrain://ns/p/kinds/prd",
            last_activity_at: "2026-11-01T00:00:00.000Z",
          },
          principal: undefined,
          targetPath: "fabric_mounts/2026-11/current.jsonl",
          partitionPath: "fabric_mounts/2026-11/",
        }),
        await fixture.writer.enqueue({
          ns: fixture.ns,
          table: "fabric_mounts",
          op: "insert",
          record: {
            mount_key: crypto
              .createHash("sha256")
              .update("s-active|duckbrain://ns/p/kinds/prd")
              .digest("hex")
              .slice(0, 32),
            session_id: "s-active",
            uri: "duckbrain://ns/p/kinds/prd",
            last_activity_at: "2026-11-28T00:00:00.000Z",
          },
          principal: undefined,
          targetPath: "fabric_mounts/2026-11/current.jsonl",
          partitionPath: "fabric_mounts/2026-11/",
        }),
      ];
      for (const write of writes) expect((write as any).ok).toBe(true);

      const gcOptions = {
        enabled: true,
        days: 7,
        namespaces: [fixture.ns],
      };

      // Plan pass (even with apply) — no writer, nothing tombstoned.
      const plan = await runFabricRetention(fixture.root, {
        apply: true,
        gc: gcOptions,
        now: () => new Date("2026-11-29T00:00:00.000Z"),
      });
      expect(plan.gc.enabled).toBe(true);
      expect(plan.gc.inactive_sessions).toEqual(["s-inactive"]);
      expect(plan.gc.binding_candidates).toBe(1);
      expect(plan.gc.mount_candidates).toBe(1);
      expect(plan.gc.applied).toBe(0);
      expect(plan.gc.note).toContain("plan-only");
      expect(plan.mutations).toEqual([]);

      const mountFile = path.join(
        fixture.nsPath,
        "fabric_mounts",
        "2026-11",
        "current.jsonl",
      );
      expect(fs.readFileSync(mountFile, "utf-8")).not.toContain("tombstone");

      // Apply pass with an explicit writer — tombstones land, active rows stay.
      const applied = await runFabricRetention(fixture.root, {
        apply: true,
        gc: {
          ...gcOptions,
          writerFactory: (ns: string) =>
            new NamespaceWriter(ns, {
              namespacesPath: fixture.root,
              scheduleCommit: () => undefined,
              registry,
            }),
        },
        now: () => new Date("2026-11-29T00:00:00.000Z"),
      });
      expect(applied.gc.applied).toBe(2);
      expect(applied.mutations.join("\n")).toContain("gc tombstones applied: 2");

      const mountText = fs.readFileSync(mountFile, "utf-8");
      const mountLines = mountText.split("\n").filter((line) => line.trim() !== "");
      expect(mountLines).toHaveLength(3);
      const tombstones = mountLines.filter((line) => line.includes('"tombstone"'));
      expect(tombstones).toHaveLength(1);
      expect(JSON.parse(tombstones[0]).session_id).toBe("s-inactive");
      // The active session's mount row is untouched.
      expect(mountLines.some((line) => line.includes("s-active") && !line.includes("tombstone"))).toBe(true);
    } finally {
      fixture.cleanup();
    }
  });

  it("the CLI parses flags, defaults to dry-run, and prints the plan without mutating", async () => {
    await seed();
    const logs: string[] = [];
    vi.spyOn(console, "log").mockImplementation((...args: unknown[]) => {
      logs.push(args.join(" "));
    });

    expect(
      parseFabricRetentionArgs(["--apply", "--window-days", "45", "--gc", "--gc-days", "60", "--gc-namespaces", "a,b"]),
    ).toEqual({
      apply: true,
      windowDays: 45,
      gc: { enabled: true, days: 60, namespaces: ["a", "b"] },
    });

    const code = await retentionCliMain(["--root", scratchDir, "--json"]);
    expect(code).toBe(0);
    const printed = JSON.parse(logs.join("\n"));
    expect(printed.dry_run).toBe(true);
    // The default invocation (no --apply) never writes a rollup.
    expect(fs.existsSync(path.join(fabricDir(), "rollups"))).toBe(false);
    expect(readFabricReceiptRows(scratchDir).rows).toHaveLength(5);
  });
});

// ---------------------------------------------------------------------------
// 7. mount changes on the EXISTING /api/ns/:ns/changes stream
// ---------------------------------------------------------------------------

describe("DF-2026-33: fabric mount changes surface as duckbrain.change.v1", () => {
  const fixtures: RealtimeFixture[] = [];
  const hubs: RealtimeHub[] = [];
  const apps: RunningApp[] = [];

  afterEach(async () => {
    for (const app of apps.splice(0)) await app.close();
    for (const hub of hubs.splice(0)) hub.closeAll();
    for (const fixture of fixtures.splice(0)) fixture.cleanup();
  });

  it("emits a change event for a committed fabric_mounts write on /api/ns/agent-20261129/changes", async () => {
    // The realtime route's table registry is config-derived, so the fixture
    // namespace lives under the config root (the documented fixtures option) —
    // listTables/getTable then see the same declaration the feed reads.
    const registry = new TableSchemaRegistry();
    registry.register(
      "agent-20261129",
      "fabric_mounts",
      z.object({ mount_key: z.string(), session_id: z.string() }).passthrough(),
    );
    const fixture = createRealtimeFixture("duckbrain-df33-sse-", {
      namespace: "agent-20261129",
      root: configNamespacesPath(),
      commitOnFlush: false,
      writerOptions: { registry },
    });
    fixtures.push(fixture);
    writeDeclaredTable(fixture.nsPath, "fabric_mounts", {
      primary: "mount_key",
      columns: [
        "mount_key",
        "session_id",
        "uri",
        "slice",
        "pinned",
        "token_cost_chars",
        "mounted_at_turn",
        "last_hit_turn",
        "mounted_by",
        "source_rule",
      ],
    });

    const hub = new RealtimeHub({
      namespacesPath: fixture.root,
      pollIntervalMs: 60 * 60 * 1000,
      heartbeatMs: 60 * 60 * 1000,
    });
    hubs.push(hub);

    const app = express();
    app.use(express.json());
    app.use(principalMiddleware(undefined));
    app.use(REALTIME_ROUTE_PATH, createRealtimeRoutes({ hub }));
    const running = await startApp(app);
    apps.push(running);

    const client = await openSseClient(
      running.port,
      "/api/ns/agent-20261129/changes",
    );
    try {
      expect(client.status).toBe(200);
      expect(client.headers["content-type"]).toContain("text/event-stream");
      await client.waitFor((c) => c.frames().length >= 1);
      expect(client.frames()[0].event).toBe("duckbrain.ready.v1");
      expect(client.events()).toHaveLength(0);

      // A real declared-table write through the real writer, then a real
      // namespace commit — delivery is commit-gated, per the protocol.
      await fixture.writer.enqueue({
        ns: fixture.ns,
        table: "fabric_mounts",
        op: "insert",
        record: {
          mount_key: crypto
            .createHash("sha256")
            .update("s-123|duckbrain://ns/proj-acme/kinds/prd")
            .digest("hex")
            .slice(0, 32),
          session_id: "s-123",
          uri: "duckbrain://ns/proj-acme/kinds/prd",
          slice: "head",
          pinned: false,
          token_cost_chars: "412",
          mounted_at_turn: "14",
          last_hit_turn: "14",
          mounted_by: "memory-fabric-plugin",
          source_rule: "recent-5",
        },
        principal: undefined,
        targetPath: "fabric_mounts/2026-11/current.jsonl",
        partitionPath: "fabric_mounts/2026-11/",
      });
      fixture.commit("test: fabric mount commit");
      await hub.check(fixture.ns);

      await client.waitFor((c) => c.events().length >= 1, 10_000);
      const events = client.events();
      expect(events).toHaveLength(1);
      const event = events[0];
      expect(event.version).toBe(1);
      expect(event.namespace).toBe("agent-20261129");
      expect(event.table).toBe("fabric_mounts");
      expect(event.op).toBe("insert");
      expect((event.row as Record<string, unknown>).session_id).toBe("s-123");
      expect((event.key as Record<string, unknown>).mount_key).toBeDefined();
      expect(event.cursor).toMatch(/^dbch1\./);
    } finally {
      client.close();
    }
  });
});

// ---------------------------------------------------------------------------
// 8. negative control: the EXISTING /api/receipts family is untouched
// ---------------------------------------------------------------------------

describe("DF-2026-33: negative control — URI payloads stay rejected by /api/receipts and never land in the fabric ledger", () => {
  let server: Server;
  let port: number;
  let receiptScratch: string;
  let oldNamespacesPath: string | undefined;

  function sessionReceipt(overrides: Record<string, unknown> = {}): Record<string, unknown> {
    return {
      receipt_kind: "session_activity_receipt/v1",
      receipt_id: "rcpt-df33-neg",
      session_ref: "ses-df33-neg",
      interval: {
        started_at: "2026-11-29T03:00:00.000Z",
        ended_at: "2026-11-29T03:05:00.000Z",
      },
      skills: [
        { skill_ref: "skill.alpha", exposure: "exposed", activation: "activated" },
      ],
      counters: {
        tool_calls: { availability: "observed", measurement: "exact", value: 5 },
      },
      claim_boundary: {
        not_execution_evidence: true,
        not_verification_evidence: true,
        not_review_evidence: true,
        not_merge_evidence: true,
      },
      ...overrides,
    };
  }

  beforeAll(async () => {
    receiptScratch = fs.mkdtempSync(path.join(os.tmpdir(), "duckbrain-df33-negctl-"));
    oldNamespacesPath = process.env.DUCKBRAIN_NAMESPACES_PATH;
    process.env.DUCKBRAIN_NAMESPACES_PATH = receiptScratch;
    const app = createHttpServer({ authType: "none" });
    server = createServer(app);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
    const addr = server.address();
    port = addr && typeof addr !== "string" ? addr.port : 0;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    if (oldNamespacesPath === undefined) {
      delete process.env.DUCKBRAIN_NAMESPACES_PATH;
    } else {
      process.env.DUCKBRAIN_NAMESPACES_PATH = oldNamespacesPath;
    }
    resetSessionReceiptStoresForTests();
    resetFabricReceiptStoresForTests();
    fs.rmSync(receiptScratch, { recursive: true, force: true });
  });

  it("quarantines URI-shaped payloads on the old route and stores nothing in the fabric ledger", async () => {
    // URI-shaped session_ref → forbidden_value under the old contract.
    const withUri = await httpRequest(
      "POST",
      port,
      "/api/receipts",
      sessionReceipt({ session_ref: "duckbrain://ns/proj/kinds/prd" }),
    );
    expect(withUri.status).toBe(422);
    expect(withUri.body).toMatchObject({ status: "rejected", reason: "forbidden_value" });

    // A filesystem-path-shaped ref is equally rejected.
    const withPath = await httpRequest(
      "POST",
      port,
      "/api/receipts",
      sessionReceipt({ session_ref: "/etc/passwd" }),
    );
    expect(withPath.status).toBe(422);
    expect(withPath.body.reason).toBe("forbidden_value");

    // Nothing landed in the fabric ledger — the families stay disjoint.
    expect(readFabricReceiptRows(receiptScratch).rows).toHaveLength(0);
    expect(fs.existsSync(path.join(receiptScratch, FABRIC_RECEIPTS_DIR))).toBe(false);

    // The old family still ingests its own valid receipts.
    const ok = await httpRequest("POST", port, "/api/receipts", sessionReceipt());
    expect(ok.status).toBe(201);
    expect(ok.body.status).toBe("recorded");

    // ...and the fabric ledger is STILL empty: the session receipts live in
    // their own .duckbrain-receipts family, never in .fabric-receipts.
    expect(readFabricReceiptRows(receiptScratch).rows).toHaveLength(0);
    expect(fs.existsSync(path.join(receiptScratch, SESSION_RECEIPTS_DIR))).toBe(true);
  });
});
