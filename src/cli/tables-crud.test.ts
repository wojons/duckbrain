import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import fs from "fs";
import os from "os";
import path from "path";
import http from "http";
import { createServer } from "http";
import { runTablesCli } from "./tables";
import { createHttpServer } from "./http";
import { invalidateTableRegistry } from "../schema/table-registry";
import { removeTempDirSafely } from "../testing/race-safe-daemon";

const ns = "cli-table-crud";
let root = "";
const previousPath = process.env.DUCKBRAIN_NAMESPACES_PATH;

beforeAll(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "cli-table-crud-"));
  process.env.DUCKBRAIN_NAMESPACES_PATH = root;
  expect(await runTablesCli(["declare", ns, "widgets", "--column", "id=integer", "--column", "name=varchar", "--primary", "id", "--legacy"])).toBe(0);
  invalidateTableRegistry(ns);
});

afterAll(async () => {
  if (previousPath === undefined) delete process.env.DUCKBRAIN_NAMESPACES_PATH;
  else process.env.DUCKBRAIN_NAMESPACES_PATH = previousPath;
  invalidateTableRegistry(ns);
  await removeTempDirSafely(root);
});

async function request(method: string, endpoint: string): Promise<{ status: number; body: any }> {
  const server = createServer(createHttpServer({ authType: "none" }));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("missing server address");
    return await new Promise((resolve, reject) => {
      const req = http.request({ hostname: "127.0.0.1", port: address.port, path: endpoint, method, headers: { Host: "localhost" } }, (res) => {
        let data = "";
        res.on("data", (chunk: Buffer) => { data += chunk.toString(); });
        res.on("end", () => resolve({ status: res.statusCode ?? 0, body: JSON.parse(data) }));
      });
      req.on("error", reject);
      req.end();
    });
  } finally {
    await new Promise<void>((resolve, reject) => server.close((err) => err ? reject(err) : resolve()));
  }
}

async function cli(args: string[]): Promise<{ code: number; output: string }> {
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  try {
    const code = await runTablesCli(args);
    return { code, output: log.mock.calls.map((args) => args.map(String).join(" ")).join("\n") };
  } finally {
    log.mockRestore();
  }
}

describe("table CRUD CLI adapters", () => {
  it("lists exactly the same declarations as HTTP", async () => {
    const result = await cli(["list", ns]);
    const response = await request("GET", `/api/ns/${ns}/tables`);
    expect(result.code).toBe(0);
    expect(response.status).toBe(200);
    const listed = JSON.parse(result.output);
    const tables = Array.isArray(listed) ? listed : listed.tables;
    expect(tables).toEqual(response.body.tables);
    expect(tables.map((table: { name: string }) => table.name)).toContain("widgets");
  });

  it("inserts, selects, updates and deletes persisted rows", async () => {
    const inserted = await cli(["insert", ns, "widgets", '{"id":1,"name":"before"}']);
    expect(inserted.code).toBe(0);
    const select = () => cli(["select", ns, "widgets"]);
    let rows = JSON.parse((await select()).output);
    expect(rows).toEqual(expect.arrayContaining([expect.objectContaining({ id: 1, name: "before" })]));
    expect((await cli(["update", ns, "widgets", "id=eq.1", '{"name":"after"}'])).code).toBe(0);
    rows = JSON.parse((await select()).output);
    expect(rows).toEqual(expect.arrayContaining([expect.objectContaining({ id: 1, name: "after" })]));
    expect((await cli(["delete", ns, "widgets", "id=eq.1"])).code).toBe(0);
    rows = JSON.parse((await select()).output);
    expect(rows).toEqual([]);
  });

  it("matches the HTTP undeclared-table error exactly", async () => {
    const response = await request("GET", `/api/ns/${ns}/tables/missing`);
    expect(response.status).toBe(404);
    expect(response.body.code).toBe("NOT_FOUND");
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      expect(await runTablesCli(["select", ns, "missing"])).toBe(1);
      expect(error).toHaveBeenCalledWith(`Error: ${response.body.error}`);
    } finally { error.mockRestore(); }
  });
});
