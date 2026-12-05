import { afterAll, beforeAll, describe, expect, it } from "vitest";
import express, { type NextFunction, type Request, type Response } from "express";
import fs from "fs";
import os from "os";
import path from "path";
import { createServer, type Server } from "http";
import { createTableRoutes, generateOpenApi } from "./tables";
import { TABLES_DECLARE_USAGE, runTablesCli } from "../../cli/tables";
import { TableDeclareInputSchema, tablesDeclareTool } from "../../mcp/tools/tables";
import { DECLARE_COLUMN_TYPES } from "../../tables/declare";

const ns = "typesfixture";
let root: string;
let previous: string | undefined;
let server: Server;
let base: string;

beforeAll(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "ddl-types-"));
  previous = process.env.DUCKBRAIN_NAMESPACES_PATH;
  process.env.DUCKBRAIN_NAMESPACES_PATH = root;
  fs.mkdirSync(path.join(root, ns));
  const app = express();
  app.use(express.json());
  app.use("/api/ns/:ns/tables", createTableRoutes());
  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => res.status(err.status || 500).json({ error: err.message, code: err.code }));
  server = createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("missing address");
  base = `http://127.0.0.1:${address.port}/api/ns/${ns}/tables`;
});

afterAll(async () => {
  await new Promise<void>((resolve, reject) => server.close((err) => err ? reject(err) : resolve()));
  if (previous === undefined) delete process.env.DUCKBRAIN_NAMESPACES_PATH;
  else process.env.DUCKBRAIN_NAMESPACES_PATH = previous;
  fs.rmSync(root, { recursive: true, force: true });
});

async function request(method: string, route: string, body?: unknown) {
  const response = await fetch(base + route, { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { status: response.status, body: await response.json() as any };
}

describe("DDL-TYPES-001 declaration vocabulary", () => {
  it("shares exactly the accepted vocabulary across usage, MCP, docs and OpenAPI", () => {
    const expected = ["string", "int64", "float64", "bytes", "varchar", "integer", "bigint", "double", "boolean", "timestamp", "json"];
    expect(DECLARE_COLUMN_TYPES).toEqual(expected);
    const cli = TABLES_DECLARE_USAGE.match(/Types: ([^\n]+)/)![1]!.split("|");
    const mcp = TableDeclareInputSchema.shape.columns.element.shape.type.description!.replace("Column type: ", "").split("|");
    const doc = fs.readFileSync("docs/api/http-api.md", "utf8").match(/Column types: `([^`]+)`/)![1]!.split("|");
    const spec: any = generateOpenApi(ns, []);
    const openapi = spec.components.schemas.TableDeclarationRequest.properties.columns.items.properties.type.enum;
    expect(cli).toEqual(expected);
    expect(mcp).toEqual(expected);
    expect(doc).toEqual(expected);
    expect(openapi).toEqual(expected);
  });

  it("declares all canonical and legacy names and reports the full set on errors", async () => {
    for (const [index, type] of DECLARE_COLUMN_TYPES.entries()) {
      const result = await request("POST", `/t${index}/declare`, { columns: [{ name: "id", type: "string" }, { name: "value", type }] });
      expect(result.status, `${type}: ${JSON.stringify(result.body)}`).toBe(201);
    }
    const error = await request("POST", "/invalid/declare", { columns: [{ name: "id", type: "invalid" }] });
    expect(error.status).toBe(400);
    expect(error.body.error).toContain(DECLARE_COLUMN_TYPES.join("|"));
    const text = fs.readFileSync(path.join(root, ns, "schema.json"), "utf8");
    const schema = JSON.parse(text);
    expect(schema.tables.t0.columns[0].type).toBe("string");
    expect(schema.tables.t4.columns).toEqual(schema.tables.t0.columns);
  });

  it("declares through CLI and MCP", async () => {
    expect(await runTablesCli(["declare", ns, "cli_bytes", "--column", "id=string", "--column", "blob=bytes"])).toBe(0);
    const result = await tablesDeclareTool({ namespace: ns, table: "mcp_string", columns: [{ name: "id", type: "string" }] });
    expect(result).toMatchObject({ success: true });
  });

  it("round-trips bytes on POST, PATCH and GET and rejects padding", async () => {
    expect((await request("POST", "/payload/declare", { columns: [{ name: "id", type: "string" }, { name: "blob", type: "bytes" }] })).status).toBe(201);
    expect((await request("POST", "/payload", { id: "one", blob: "base64url:_w" })).status).toBe(201);
    expect((await request("GET", "/payload")).body).toEqual([{ id: "one", blob: "base64url:_w" }]);
    expect((await request("PATCH", "/payload?pk=eq.one", { blob: "base64url:AAEC" })).status).toBe(200);
    expect((await request("GET", "/payload")).body).toEqual([{ id: "one", blob: "base64url:AAEC" }]);
    expect((await request("POST", "/payload", { id: "two", blob: "base64url:_w==" })).status).toBe(422);
    expect((await request("PATCH", "/payload?pk=eq.one", { blob: "base64url:_w==" })).status).toBe(422);
    expect((await request("GET", "/payload")).body).toEqual([{ id: "one", blob: "base64url:AAEC" }]);
  });
});
