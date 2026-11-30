/**
 * DF-2026-28 — fabric mount declared table + POST /api/fabric/v1/mounts.
 *
 * These tests drive the REAL declared-table substrate and the REAL route
 * stack over a hermetic namespace root. They pin the wire shapes the plugin
 * client sends, the synthetic single-PK law, server-side budget deltas, the
 * declare/evolve journal evidence, PostgREST filter reads, and the two
 * fail-closed identity negatives.
 */

import fs from "fs";
import os from "os";
import path from "path";
import crypto from "crypto";
import express, { type Express, NextFunction, Request, Response } from "express";
import http from "http";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import {
  applyFabricMounts,
  FABRIC_MOUNTS_COLUMNS,
  FABRIC_MOUNTS_TABLE,
  mountKey,
  resolveFabricVersion,
} from "./mount-table";
import { createFabricRoutes, FABRIC_ROUTE_PATH } from "../http/routes/fabric";
import { selectTableRows } from "../tables/operations";
import { invalidateTableRegistry } from "../schema/table-registry";
import { invalidateNamespaceSchema } from "../serialization/schemaRegistry";
import { resetTableIdempotencyStoresForTests } from "../tables/idempotency";

const NS = "proj-acme";
const SESSION = "s-123";

let tmpRoot = "";
let nsDir = "";
const originalNsPath = process.env.DUCKBRAIN_NAMESPACES_PATH;
const originalConfigPath = process.env.DUCKBRAIN_CONFIG_PATH;
const originalDurability = process.env.DUCKBRAIN_DURABILITY_MODE;

interface HttpResult {
  status: number;
  body: any;
  rawText: string;
}

function createApp(): Express {
  const app = express();
  app.use(express.json());
  app.use(FABRIC_ROUTE_PATH, createFabricRoutes());
  app.use((error: any, _req: Request, res: Response, _next: NextFunction) => {
    res.status(error.status || 500).json({ error: error.message, code: error.code });
  });
  return app;
}

function request(
  app: Express,
  body: unknown,
  headers: Record<string, string> = {},
): Promise<HttpResult> {
  return new Promise((resolve, reject) => {
    const appServer = http.createServer(app);
    appServer.listen(0, "127.0.0.1", async () => {
      const address = appServer.address();
      const port = address && typeof address !== "string" ? address.port : 0;
      try {
        const response = await fetch(`http://127.0.0.1:${port}${FABRIC_ROUTE_PATH}/mounts`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Fabric-Version": "1",
            ...headers,
          },
          body: JSON.stringify(body),
        });
        const text = await response.text();
        resolve({
          status: response.status,
          body: text ? JSON.parse(text) : null,
          rawText: text,
        });
      } catch (error) {
        reject(error);
      } finally {
        appServer.close();
      }
    });
  });
}

function mountBody(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    session_id: SESSION,
    turn: 14,
    project_ns: NS,
    mounts: [
      {
        uri: "duckbrain://ns/proj-acme/kinds/prd",
        slice: "head",
        pinned: false,
        source_rule: "recent-5",
        delta_chars: 412,
      },
    ],
    unmounts: [],
    reslices: [],
    idempotency_key: "t14-mounts",
    ...overrides,
  };
}

function readMountRows(): any[] {
  const file = path.join(nsDir, "tables", FABRIC_MOUNTS_TABLE, "current.jsonl");
  let text: string;
  try {
    text = fs.readFileSync(file, "utf-8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
  return text
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => JSON.parse(line));
}

beforeAll(() => {
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "duckbrain-fabric-mount-"));
  nsDir = path.join(tmpRoot, NS);
  fs.mkdirSync(nsDir, { recursive: true });
  process.env.DUCKBRAIN_NAMESPACES_PATH = tmpRoot;
  process.env.DUCKBRAIN_CONFIG_PATH = path.join(tmpRoot, "duckbrain.config.json");
  process.env.DUCKBRAIN_DURABILITY_MODE = "fsync";
});

afterAll(() => {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
  if (originalNsPath === undefined) delete process.env.DUCKBRAIN_NAMESPACES_PATH;
  else process.env.DUCKBRAIN_NAMESPACES_PATH = originalNsPath;
  if (originalConfigPath === undefined) delete process.env.DUCKBRAIN_CONFIG_PATH;
  else process.env.DUCKBRAIN_CONFIG_PATH = originalConfigPath;
  if (originalDurability === undefined) delete process.env.DUCKBRAIN_DURABILITY_MODE;
  else process.env.DUCKBRAIN_DURABILITY_MODE = originalDurability;
});

beforeEach(() => {
  fs.rmSync(path.join(nsDir, "schema.json"), { force: true });
  fs.rmSync(path.join(nsDir, "tables"), { recursive: true, force: true });
  fs.rmSync(path.join(nsDir, "_audit"), { recursive: true, force: true });
  // The durable Idempotency-Key bindings live OUTSIDE the namespace dir
  // (<namespacesRoot>/.duckbrain-table-idempotency/<ns>.jsonl) and RELOAD
  // from disk when the in-memory index is dropped — wipe the ledger too, or
  // a key bound by an earlier test replays its stored result and silently
  // skips the write this test means to exercise. RED proof: removing this
  // wipe reproduces all three rework failures — replay sees 0 rows, the
  // FILTER read throws Table 'fabric_mounts' not found, and the second
  // session's scoped read sees 0 rows.
  fs.rmSync(path.join(tmpRoot, ".duckbrain-table-idempotency"), {
    recursive: true,
    force: true,
  });
  invalidateNamespaceSchema(NS);
  invalidateTableRegistry(NS);
  resetTableIdempotencyStoresForTests();
});

describe("DF-2026-28 fabric version gate", () => {
  it("is fail-closed on a missing header and an unsupported major, but accepts a minor", () => {
    expect(resolveFabricVersion(undefined)).toEqual({
      ok: false,
      code: "FABRIC_VERSION_MISSING",
    });
    expect(resolveFabricVersion("")).toEqual({
      ok: false,
      code: "FABRIC_VERSION_MISSING",
    });
    expect(resolveFabricVersion("2")).toEqual({
      ok: false,
      code: "FABRIC_VERSION_UNSUPPORTED",
    });
    expect(resolveFabricVersion("1.2")).toEqual({ ok: true, major: 1, minor: 2 });
  });
});

describe("DF-2026-28 declared mount table", () => {
  it("uses the synthetic single-column sha256 mount key", () => {
    const expected = crypto
      .createHash("sha256")
      .update("s-123|duckbrain://x|head", "utf-8")
      .digest("hex");
    // Exact hash law: sha256("s-123|duckbrain://x|head"), not a composite key.
    expect(mountKey("s-123", "duckbrain://x", "head")).toBe(expected);
    expect(mountKey("s-123", "duckbrain://x", "task-packet")).not.toBe(expected);
  });

  it("declares the exact protocol columns through declareTable and journals the DDL", async () => {
    await applyFabricMounts(NS, {
      session_id: SESSION,
      turn: 1,
      project_ns: NS,
      mounts: [],
      unmounts: [],
      reslices: [],
    });
    const schema = JSON.parse(
      fs.readFileSync(path.join(nsDir, "schema.json"), "utf-8"),
    );
    const declaration = schema.tables[FABRIC_MOUNTS_TABLE];
    expect(declaration.schemaVersion).toBe(1);
    expect(declaration.keyColumns).toEqual(["mount_key"]);
    expect(declaration.columns.map((column: any) => column.name)).toEqual(
      FABRIC_MOUNTS_COLUMNS.map((column) => column.name),
    );
    expect(declaration.columns.map((column: any) => column.type)).toEqual(
      ["string", "string", "string", "string", "int64", "int64", "boolean", "int64", "string", "string"],
    );

    const journalDir = path.join(nsDir, ".duckbrain-ddl");
    const journals = fs.readdirSync(journalDir).filter((name) => name.endsWith(".json"));
    expect(journals.length).toBeGreaterThan(0);
    const journal = JSON.parse(
      fs.readFileSync(path.join(journalDir, journals[0]), "utf-8"),
    );
    expect(journal.operation).toBe("createTable");
    expect(journal.request.table).toBe(FABRIC_MOUNTS_TABLE);
    expect(journal.request.keyColumns).toEqual(["mount_key"]);
    expect(journal.status).toBe("finalized");
  });
});

describe("POST /api/fabric/v1/mounts", () => {
  it("applies a mount with server-side delta budget and serves a filtered read", async () => {
    const app = createApp();
    const first = await request(app, mountBody());
    if (first.status !== 200) console.error("mount debug", first.status, first.rawText);
    expect(first.status).toBe(200);
    expect(first.body.applied).toBe(1);
    expect(first.body.rejected).toEqual([]);
    expect(first.body.table_version).toBe(1);
    expect(first.body.project_ns).toBe(NS);

    const rows = readMountRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      session_id: SESSION,
      uri: "duckbrain://ns/proj-acme/kinds/prd",
      slice: "head",
      mounted_at_turn: "14",
      last_hit_turn: "14",
      pinned: false,
      token_cost_chars: "412",
      source_rule: "recent-5",
    });
    expect(rows[0].mount_key).toBe(
      mountKey(SESSION, "duckbrain://ns/proj-acme/kinds/prd", "head"),
    );

    // The declared-table read path (PostgREST vocabulary) can filter the fast pass.
    const selected = await applyFabricMounts(NS, {
      session_id: SESSION,
      turn: 15,
      project_ns: NS,
      mounts: [
        {
          uri: "duckbrain://ns/proj-acme/kinds/prd",
          slice: "head",
          pinned: true,
          source_rule: "recent-5",
          delta_chars: 88,
        },
      ],
      unmounts: [],
      reslices: [],
      idempotency_key: "t15-mounts",
    });
    expect(selected.applied).toBe(1);
    expect(readMountRows()).toHaveLength(1);
    expect(readMountRows()[0]).toMatchObject({
      mounted_at_turn: "14",
      last_hit_turn: "15",
      pinned: true,
      token_cost_chars: "500",
    });
  });

  it("replays an identical Idempotency-Key once and conflicts on a different body", async () => {
    const app = createApp();
    const first = await request(app, mountBody());
    expect(first.status).toBe(200);
    const replay = await request(app, mountBody());
    expect(replay.status).toBe(200);
    expect(replay.body).toEqual(first.body);
    expect(readMountRows()).toHaveLength(1);

    const conflict = await request(
      app,
      mountBody({ turn: 16 }),
    );
    expect(conflict.status).toBe(409);
    expect(conflict.body.code).toBe("IDEMPOTENCY_CONFLICT");
    expect(readMountRows()).toHaveLength(1);
  });

  it("reslices by inserting the new row and deleting the old row in one envelope", async () => {
    const app = createApp();
    await request(app, mountBody({ idempotency_key: "reslice-setup" }));
    const oldKey = mountKey(SESSION, "duckbrain://ns/proj-acme/kinds/prd", "head");
    const result = await request(app, mountBody({
      turn: 20,
      mounts: [],
      reslices: [{ mount_key: oldKey, slice: "task-packet" }],
      idempotency_key: "reslice-turn-20",
    }));
    expect(result.status).toBe(200);
    const rows = readMountRows();
    expect(rows).toHaveLength(1);
    expect(rows[0].slice).toBe("task-packet");
    expect(rows[0].mounted_at_turn).toBe("14");
    expect(rows[0].token_cost_chars).toBe("412");
    expect(rows[0].mount_key).toBe(
      mountKey(SESSION, "duckbrain://ns/proj-acme/kinds/prd", "task-packet"),
    );
  });

  it("rejects a budget delta that would drive the mounted row below zero", async () => {
    const app = createApp();
    await request(app, mountBody({ idempotency_key: "budget-setup" }));
    const result = await request(app, mountBody({
      turn: 16,
      mounts: [
        {
          uri: "duckbrain://ns/proj-acme/kinds/prd",
          slice: "head",
          pinned: false,
          source_rule: "recent-5",
          delta_chars: -1000,
        },
      ],
      idempotency_key: "budget-floor",
    }));
    expect(result.status).toBe(200);
    expect(result.body.applied).toBe(0);
    expect(result.body.rejected[0]).toMatchObject({
      uri: "duckbrain://ns/proj-acme/kinds/prd",
      reason: "BUDGET_FLOOR",
    });
  });

  it("fails closed on missing project namespace or unresolved session identity", async () => {
    const app = createApp();
    const missingProject = mountBody();
    delete (missingProject as any).project_ns;
    const projectResult = await request(app, missingProject);
    expect(projectResult.status).toBe(400);
    expect(projectResult.body.code).toBe("VALIDATION_ERROR");

    const missingSession = mountBody({ session_id: "   " });
    const sessionResult = await request(app, missingSession);
    expect(sessionResult.status).toBe(409);
    expect(sessionResult.body.code).toBe("SESSION_IDENTITY_UNRESOLVED");
    expect(readMountRows()).toHaveLength(0);
  });

  it("refuses an absolute server-owned token budget", async () => {
    const app = createApp();
    const body = mountBody({
      mounts: [
        {
          uri: "duckbrain://x",
          slice: "head",
          pinned: false,
          source_rule: "recent-5",
          delta_chars: 1,
          token_cost_chars: 999,
        },
      ],
    });
    const result = await request(app, body);
    expect(result.status).toBe(422);
    expect(result.body.code).toBe("SCHEMA");
  });

  it("answers the family version gate before body handling", async () => {
    const app = createApp();
    const missing = await request(app, mountBody(), { "X-Fabric-Version": "" });
    expect(missing.status).toBe(400);
    expect(missing.body).toEqual({
      error: expect.stringContaining("X-Fabric-Version header is required"),
      code: "FABRIC_VERSION_MISSING",
    });
    const unsupported = await request(app, mountBody(), { "X-Fabric-Version": "2" });
    expect(unsupported.status).toBe(400);
    expect(unsupported.body.code).toBe("FABRIC_VERSION_UNSUPPORTED");
  });

  it("the additive minor suffix (X-Fabric-Version: 1.2) is accepted end to end", async () => {
    const app = createApp();
    const res = await request(
      app,
      mountBody({ idempotency_key: "t14-minor" }),
      { "X-Fabric-Version": "1.2" },
    );
    expect(res.status).toBe(200);
    expect(res.body.applied).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// DF-2026-28 completion coverage (filter reads, slice coexistence, unmount
// semantics, namespace partitioning, flat-envelope shape law).
// ---------------------------------------------------------------------------

const RIVAL_NS = "proj-be";
const PRD_URI = "duckbrain://ns/proj-acme/kinds/prd";

describe("DF-2026-28: filter reads, slice (mode) semantics, unmounts, partitioning", () => {
  it("FILTER dimension: the declared table reads back through PostgREST filters (session_id + uri eq)", async () => {
    const app = createApp();
    const res = await request(app, mountBody({ idempotency_key: "filter-t14" }));
    expect(res.status).toBe(200);
    const read = await selectTableRows(NS, FABRIC_MOUNTS_TABLE, {
      filters: { session_id: `eq.${SESSION}`, uri: `eq.${PRD_URI}` },
    });
    expect(read.rows).toHaveLength(1);
    expect(read.rows[0]).toMatchObject({ slice: "head", source_rule: "recent-5" });
    // A non-matching filter returns nothing — the WHERE clause is real.
    const miss = await selectTableRows(NS, FABRIC_MOUNTS_TABLE, {
      filters: { session_id: "eq.s-none" },
    });
    expect(miss.rows).toHaveLength(0);
  });

  it("MODE dimension: slices coexist per uri; unmount by uri removes EVERY slice row; unknown uri lands in rejected NOT_MOUNTED", async () => {
    const app = createApp();
    await request(app, mountBody({ idempotency_key: "coexist-head" }));
    await request(
      app,
      mountBody({
        turn: 20,
        idempotency_key: "coexist-whole",
        mounts: [
          {
            uri: PRD_URI,
            slice: "whole",
            pinned: true,
            source_rule: "project-load",
            delta_chars: 1800,
          },
        ],
      }),
    );
    let rows = readMountRows();
    expect(rows).toHaveLength(2); // slices COEXIST per uri
    expect(new Set(rows.map((row) => row.slice))).toEqual(
      new Set(["head", "whole"]),
    );

    const unmount = await request(
      app,
      mountBody({
        turn: 22,
        idempotency_key: "unmount-22",
        mounts: [],
        unmounts: [PRD_URI, "duckbrain://ns/proj-acme/kinds/never-mounted"],
      }),
    );
    expect(unmount.status).toBe(200);
    expect(unmount.body.applied).toBe(0);
    expect(unmount.body.unmounted).toBe(2);
    expect(unmount.body.rejected).toEqual([
      {
        uri: "duckbrain://ns/proj-acme/kinds/never-mounted",
        reason: "NOT_MOUNTED",
        detail: expect.any(String),
      },
    ]);
    expect(readMountRows()).toHaveLength(0); // the uri left whole
  });

  it("a reslice naming an unknown mount_key lands in rejected UNKNOWN_MOUNT_KEY", async () => {
    const app = createApp();
    const ghost = "deadbeef".repeat(8);
    const result = await request(
      app,
      mountBody({
        turn: 23,
        idempotency_key: "ghost-reslice",
        mounts: [],
        reslices: [{ mount_key: ghost, slice: "task-packet" }],
      }),
    );
    expect(result.status).toBe(200);
    expect(result.body.applied).toBe(0);
    expect(result.body.rejected).toEqual([
      { uri: ghost, reason: "UNKNOWN_MOUNT_KEY", detail: expect.any(String) },
    ]);
  });

  it("session scoping: the same uri under another session is a different mount_key row", async () => {
    const app = createApp();
    const mine = await request(app, mountBody({ idempotency_key: "scope-t14" }));
    expect(mine.status).toBe(200);
    expect(mine.body.applied).toBe(1);
    const other = await request(
      app,
      mountBody({ session_id: "s-other", turn: 1, idempotency_key: "other-t1" }),
    );
    expect(other.status).toBe(200);
    expect(other.body.applied).toBe(1);
    const mineRows = await selectTableRows(NS, FABRIC_MOUNTS_TABLE, {
      filters: { session_id: `eq.${SESSION}` },
    });
    const theirs = await selectTableRows(NS, FABRIC_MOUNTS_TABLE, {
      filters: { session_id: "eq.s-other" },
    });
    expect(mineRows.rows).toHaveLength(1);
    expect(theirs.rows).toHaveLength(1);
    expect(mineRows.rows[0].mount_key).toBe(mountKey(SESSION, PRD_URI, "head"));
    expect(theirs.rows[0].mount_key).toBe(mountKey("s-other", PRD_URI, "head"));
  });

  it("PARTITION dimension: a second project namespace declares its OWN fabric_mounts table — never one global table", async () => {
    const rivalDir = path.join(tmpRoot, RIVAL_NS);
    fs.mkdirSync(rivalDir, { recursive: true });
    invalidateNamespaceSchema(RIVAL_NS);
    invalidateTableRegistry(RIVAL_NS);
    const result = await applyFabricMounts(RIVAL_NS, {
      session_id: SESSION,
      turn: 14,
      project_ns: RIVAL_NS,
      mounts: [
        {
          uri: PRD_URI,
          slice: "head",
          pinned: false,
          source_rule: "recent-5",
          delta_chars: 412,
        },
      ],
      unmounts: [],
      reslices: [],
      idempotency_key: "rival-t14",
    });
    expect(result.applied).toBe(1);
    expect(result.project_ns).toBe(RIVAL_NS);
    // proj-be has its own declaration; proj-acme's state is independent.
    const rivalSchema = JSON.parse(
      fs.readFileSync(path.join(rivalDir, "schema.json"), "utf-8"),
    );
    expect(rivalSchema.tables[FABRIC_MOUNTS_TABLE].keyColumns).toEqual(["mount_key"]);
    const rivalRows = await selectTableRows(RIVAL_NS, FABRIC_MOUNTS_TABLE, {
      filters: { session_id: `eq.${SESSION}` },
    });
    expect(rivalRows.rows).toHaveLength(1);
  });

  it("a nonexistent project namespace is refused flat 404 (never auto-created, never global)", async () => {
    const app = createApp();
    const res = await request(
      app,
      mountBody({ project_ns: "proj-ghost" }),
    );
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: expect.any(String), code: "NOT_FOUND" });
    expect(Object.keys(res.body).sort()).toEqual(["code", "error"]); // flat
  });

  it("FLAT-ENVELOPE law: every refusal body is exactly {error, code} — no wrapped data field", async () => {
    const app = createApp();
    const missingProject = mountBody();
    delete (missingProject as any).project_ns;
    const project400 = await request(app, missingProject);
    expect(Object.keys(project400.body).sort()).toEqual(["code", "error"]);
    const blankSession = await request(app, mountBody({ session_id: "   " }));
    expect(blankSession.status).toBe(409);
    expect(Object.keys(blankSession.body).sort()).toEqual(["code", "error"]);
    const conflict = await request(
      app,
      mountBody({ turn: 16 }),
      { "Idempotency-Key": "flat-law-key" },
    );
    // First use commits, then a different body under the same key 409s flat.
    expect(conflict.status).toBe(200);
    const replay = await request(
      app,
      mountBody({ turn: 16, mounts: [] }),
      { "Idempotency-Key": "flat-law-key" },
    );
    expect(replay.status).toBe(409);
    expect(replay.body.code).toBe("IDEMPOTENCY_CONFLICT");
    expect(Object.keys(replay.body).sort()).toEqual(["code", "error"]);
  });
});
