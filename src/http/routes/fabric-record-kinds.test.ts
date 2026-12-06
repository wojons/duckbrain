import { afterAll, beforeAll, describe, expect, it } from "vitest";
import express from "express";
import { createServer, type Server } from "http";
import fs from "fs";
import os from "os";
import path from "path";
import { createFabricRecordsRoutes } from "./fabric-records";
import { createMemoryRoutes } from "./memories";
import { errorHandler } from "../middleware/errorHandler";
import { drainAsyncCommits } from "../../git/autocommit";
import { removeTempDirSafely } from "../../testing/race-safe-daemon";
import { resetFabricReceiptStoresForTests } from "../../receipts/fabricReceipt";
import { resetTableIdempotencyStoresForTests } from "../../tables/idempotency";
import { FABRIC_KINDS } from "../../fabric/record-validation";
import { DomainEnum } from "../../schema/memory";

const namespace = "df42-kinds";
let root = "";
let previousRoot: string | undefined;
let server: Server;
let baseUrl = "";

beforeAll(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "duckbrain-df42-kinds-"));
  previousRoot = process.env.DUCKBRAIN_NAMESPACES_PATH;
  process.env.DUCKBRAIN_NAMESPACES_PATH = root;
  resetFabricReceiptStoresForTests();
  resetTableIdempotencyStoresForTests();
  const app = express();
  app.use(express.json());
  app.use("/api/fabric/v1", createFabricRecordsRoutes({ namespacesPath: root }));
  app.use("/api/memories", createMemoryRoutes);
  app.use(errorHandler);
  server = createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("no listening port");
  baseUrl = `http://127.0.0.1:${address.port}`;
});

afterAll(async () => {
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  if (previousRoot === undefined) delete process.env.DUCKBRAIN_NAMESPACES_PATH;
  else process.env.DUCKBRAIN_NAMESPACES_PATH = previousRoot;
  resetFabricReceiptStoresForTests();
  resetTableIdempotencyStoresForTests();
  await drainAsyncCommits();
  if (root) removeTempDirSafely(root);
});

async function write(kind: string) {
  const response = await fetch(`${baseUrl}/api/fabric/v1/records`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-fabric-version": "1" },
    body: JSON.stringify({ id: `rec-${kind}`, content: `content for ${kind}`, kind, project: "df42", project_ns: namespace, sources: [], actor: "plugin" }),
  });
  return { status: response.status, body: await response.json() as any };
}

describe("DF-2026-42 fabric lifecycle kinds", () => {
  it("keeps the fabric and storage domains in sync", () => {
    expect(DomainEnum.options).toEqual([...FABRIC_KINDS]);
  });
  it.each(["lesson", "completed", "prd"])("writes and recalls %s through its domain partition", async (kind) => {
    const created = await write(kind);
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    expect(created.body.valid).toBe(true);
    const response = await fetch(`${baseUrl}/api/memories?namespace=${namespace}&domain=${kind}`);
    const body = await response.json() as any;
    expect(response.status, JSON.stringify(body)).toBe(200);
    expect(body.items).toHaveLength(1);
    expect(body.items[0]).toMatchObject({ key: `/fabric/df42/rec-${kind}`, domain: kind, attributes: { fabric: { kind, record_id: `rec-${kind}` } } });
    expect(JSON.parse(body.items[0].content)).toMatchObject({ id: `rec-${kind}`, content: `content for ${kind}` });
  });

  it("refuses an unknown kind with the named violation", async () => {
    const result = await write("bogus_kind");
    expect(result.status).toBe(400);
    expect(result.body.code).toBe("KIND_NOT_IN_ENUM");
  });
});
