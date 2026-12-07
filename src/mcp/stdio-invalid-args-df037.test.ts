/**
 * DOGFOOD-037: invalid-args `remember` calls over stdio carry a
 * machine-readable error contract, not a success-shaped isError text.
 *
 * The friction this pins: the MCP SDK (1.32.2) validates tool arguments
 * against the registered zod schema BEFORE the handler runs, and when that
 * validation fails it converts the McpError(-32602) into
 * `{ content: [{type:"text", text: "MCP error -32602: ..."}], isError: true }`
 * — a RESULT whose text is a protocol-error prose string. A machine client
 * JSON.parse()ing the content gets a SyntaxError and cannot distinguish
 * "invalid arguments" from any other outcome; only a human reads the prose.
 *
 * The contract (chosen fix, option B of the board row): DuckBrain
 * intercepts tools/call (same seam as the profiles tools/list filter) and,
 * when the tool's registered zod schema rejects the arguments, returns an
 * isError result whose content text is a PARSEABLE JSON object with a
 * stable classification:
 *
 *   {
 *     "error": "invalid_arguments",
 *     "code": "INVALID_ARGUMENTS",
 *     "tool": "remember",
 *     "issues": [{ "path": "embedding_text", "message": "..." }]
 *   }
 *
 * A client parses the JSON, reads `code`, and knows exactly what happened.
 * Valid calls are untouched — they delegate to the unchanged SDK/handler
 * path and return the normal success result.
 *
 * These tests drive a REAL subprocess (`bin/duckbrain.js stdio`) against an
 * isolated scratch namespaces root (DUCKBRAIN_NAMESPACES_PATH) so nothing
 * touches production namespaces. The exact negative and positive wire
 * transcripts are printed (and pinned by the assertions) below.
 */

import { describe, it, expect, afterAll } from "vitest";
import fs from "fs";
import os from "os";
import path from "path";
import {
  Client,
} from "@modelcontextprotocol/sdk/client/index.js";
import {
  StdioClientTransport,
  getDefaultEnvironment,
} from "@modelcontextprotocol/sdk/client/stdio.js";
import { readVersion } from "../utils/version";

const NS = "df037stdio";
const KEY = "/df037/invalid-args/probe";

let namespacesRoot: string | undefined;
let transport: StdioClientTransport | undefined;
let client: Client | undefined;

async function connectScratchServer(): Promise<Client> {
  namespacesRoot = fs.mkdtempSync(path.join(os.tmpdir(), "df037-stdio-"));
  const env: Record<string, string> = { ...getDefaultEnvironment() };
  env.DUCKBRAIN_NAMESPACES_PATH = namespacesRoot;
  env.DUCKBRAIN_NAMESPACE = NS;
  // Hermetic: never probe for an embedding provider.
  env.DUCKBRAIN_EMBEDDING_PROVIDER = "none";

  const t = new StdioClientTransport({
    command: process.execPath,
    args: [
      path.resolve(__dirname, "..", "..", "bin", "duckbrain.js"),
      "stdio",
    ],
    env,
  });
  const c = new Client(
    { name: "df037-invalid-args-test", version: readVersion() },
    { capabilities: {} },
  );
  await c.connect(t);
  transport = t;
  client = c;
  return c;
}

afterAll(async () => {
  await client?.close().catch(() => undefined);
  await transport?.close().catch(() => undefined);
  if (namespacesRoot) {
    fs.rmSync(namespacesRoot, { recursive: true, force: true });
  }
});

describe("DOGFOOD-037: invalid-args remember over scratch stdio MCP", () => {
  it("initializes and lists the remember tool", async () => {
    const c = await connectScratchServer();
    const list = await c.listTools();
    const remember = list.tools.find((t) => t.name === "remember");
    expect(remember, "remember must be exposed on tools/list").toBeDefined();
    expect(remember?.inputSchema).toBeDefined();
  }, 120_000);

  it("NEGATIVE: remember without embedding_text returns a parseable INVALID_ARGUMENTS result, not 'MCP error -32602' prose", async () => {
    const c = client ?? (await connectScratchServer());

    // key/domain/attributes present, embedding_text MISSING — the exact
    // scenario from the board row.
    const raw = (await c.callTool({
      name: "remember",
      arguments: {
        key: KEY,
        domain: "config",
        attributes: { source: "df037-test" },
      },
    })) as {
      content?: Array<{ type?: string; text?: string }>;
      isError?: boolean;
    };

    // Preserve the exact negative transcript.
    console.log(
      `[DOGFOOD-037 negative transcript] ${JSON.stringify(raw)}`,
    );

    const text = raw.content?.find((p) => p.type === "text")?.text ?? "";
    expect(raw.isError).toBe(true);

    // THE regression assertion: pre-fix, the server returned
    // isError:true whose text was the prose "MCP error -32602: Input
    // validation error: Invalid arguments for tool remember: ..." —
    // success-shaped content no machine can classify.
    expect(text.startsWith("MCP error")).toBe(false);

    // The error classification must be machine-readable: parseable JSON
    // with a stable code.
    const parsed = JSON.parse(text) as {
      error?: string;
      code?: string;
      tool?: string;
      issues?: Array<{ path?: string; message?: string }>;
    };
    expect(parsed.code).toBe("INVALID_ARGUMENTS");
    expect(parsed.error).toBe("invalid_arguments");
    expect(parsed.tool).toBe("remember");
    const paths = (parsed.issues ?? []).map((i) => i.path ?? "");
    expect(paths).toContain("embedding_text");
  }, 120_000);

  it("POSITIVE: a valid remember call still returns a normal success result", async () => {
    const c = client ?? (await connectScratchServer());

    const raw = (await c.callTool({
      name: "remember",
      arguments: {
        key: "/df037/invalid-args/valid",
        domain: "config",
        attributes: { source: "df037-test" },
        embedding_text: "df037 valid write probe",
        namespace: NS,
      },
    })) as {
      content?: Array<{ type?: string; text?: string }>;
      isError?: boolean;
    };

    // Preserve the exact positive transcript.
    console.log(
      `[DOGFOOD-037 positive transcript] ${JSON.stringify(raw)}`,
    );

    expect(raw.isError).not.toBe(true);
    const text = raw.content?.find((p) => p.type === "text")?.text ?? "";
    const payload = JSON.parse(text) as {
      success?: boolean;
      id?: string;
      key?: string;
      namespace?: string;
    };
    expect(payload.success).toBe(true);
    expect(typeof payload.id).toBe("string");
    expect(payload.id?.length).toBeGreaterThan(0);
    expect(payload.key).toBe("/df037/invalid-args/valid");
    expect(payload.namespace).toBe(NS);
  }, 120_000);
});
