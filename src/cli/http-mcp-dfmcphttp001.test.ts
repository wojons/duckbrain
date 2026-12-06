import { afterAll, beforeAll, describe, expect, it } from "vitest";
import fs from "fs";
import os from "os";
import path from "path";
import { createServer, type Server } from "http";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { createHttpServer } from "./http";
import { registerTools } from "../mcp/server";
import { drainAsyncCommits } from "../git/autocommit";

const key = "test-only-mcp-key";
const envKeys = ["DUCKBRAIN_DATA_DIR", "DUCKBRAIN_NAMESPACES_PATH", "DUCKBRAIN_CONFIG_PATH", "DUCKBRAIN_EMBEDDING_PROVIDER", "DUCKBRAIN_EMBEDDING_API_KEY"] as const;
const previous = Object.fromEntries(envKeys.map((name) => [name, process.env[name]]));
let dir: string;
let listener: Server;
let base: string;

async function post(method: string, params: unknown = {}, token = key) {
  const response = await fetch(`${base}/mcp`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream", "x-api-key": token },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  return { response, body: await response.json() as any };
}

describe("DF-MCP-HTTP-001 stateless MCP transport", () => {
  beforeAll(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "duckbrain-mcp-http-"));
    const namespaces = path.join(dir, "namespaces");
    fs.mkdirSync(path.join(namespaces, "default"), { recursive: true });
    process.env.DUCKBRAIN_DATA_DIR = dir;
    process.env.DUCKBRAIN_NAMESPACES_PATH = namespaces;
    process.env.DUCKBRAIN_CONFIG_PATH = path.join(dir, "config.json");
    process.env.DUCKBRAIN_EMBEDDING_PROVIDER = "openai";
    process.env.DUCKBRAIN_EMBEDDING_API_KEY = "";
    const app = createHttpServer({ namespacesPath: namespaces, authConfig: { type: "apikey", apiKeys: [{ key, name: "test-agent", roles: ["writer"] }] } });
    listener = createServer(app);
    await new Promise<void>((resolve) => listener.listen(0, "127.0.0.1", resolve));
    const address = listener.address();
    if (!address || typeof address === "string") throw new Error("missing listener address");
    base = `http://127.0.0.1:${address.port}`;
  });

  afterAll(async () => {
    if (listener) await new Promise<void>((resolve, reject) => listener.close((err) => err ? reject(err) : resolve()));
    await drainAsyncCommits();
    for (const name of envKeys) {
      if (previous[name] === undefined) delete process.env[name];
      else process.env[name] = previous[name];
    }
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  });

  it("initializes without issuing a session id", async () => {
    const { response, body } = await post("initialize", { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "test", version: "1" } });
    expect(response.status).toBe(200);
    expect(response.headers.get("mcp-session-id")).toBeNull();
    expect(body.result.protocolVersion).toBeTruthy();
    expect(body.result.serverInfo.name).toBe("duckbrain");
  });

  it("lists nonempty tools", async () => {
    const { response, body } = await post("tools/list");
    expect(response.status).toBe(200);
    expect(body.result.tools.length).toBeGreaterThan(0);
  });

  it("matches the actual stdio server tool names", async () => {
    // Both entry points use this shared registration function; compare the
    // wire lists too, so transport-specific filtering cannot hide drift.
    expect(registerTools).toBeTypeOf("function");
    const transport = new StdioClientTransport({ command: process.execPath, args: [path.resolve(__dirname, "../../bin/duckbrain.js"), "stdio"], cwd: dir, env: { ...process.env } as Record<string, string>, stderr: "pipe" });
    const client = new Client({ name: "parity-test", version: "1" });
    try {
      await client.connect(transport);
      const stdio = await client.listTools();
      const { response, body } = await post("tools/list");
      expect(response.status).toBe(200);
      const httpNames = body.result.tools.map((tool: { name: string }) => tool.name).sort();
      expect(httpNames.length).toBeGreaterThan(0);
      expect(httpNames).toEqual(stdio.tools.map((tool) => tool.name).sort());
    } finally {
      await transport.close();
    }
  }, 30000);

  it("persists a write across separate stateless requests", async () => {
    const text = "stateless request round trip evidence";
    const written = await post("tools/call", { name: "remember", arguments: { key: "/dfmcphttp001/entry", domain: "concept", attributes: {}, embedding_text: text, namespace: "default" } });
    expect(written.response.status).toBe(200);
    expect(written.response.headers.get("mcp-session-id")).toBeNull();
    expect(written.body.result.isError).not.toBe(true);
    expect(JSON.parse(written.body.result.content[0].text).success).toBe(true);
    const read = await post("tools/call", { name: "recall", arguments: { key: "/dfmcphttp001/entry", namespace: "default" } });
    expect(read.response.status).toBe(200);
    expect(read.response.headers.get("mcp-session-id")).toBeNull();
    expect(read.body.result.isError).not.toBe(true);
    const result = JSON.parse(read.body.result.content[0].text);
    expect(result.memories).toEqual(expect.arrayContaining([expect.objectContaining({ key: "/dfmcphttp001/entry", embedding_text: text })]));
  }, 30000);

  it("rejects an invalid key", async () => {
    const { response } = await post("tools/list", {}, "invalid-test-key");
    expect([401, 403]).toContain(response.status);
  });
});
