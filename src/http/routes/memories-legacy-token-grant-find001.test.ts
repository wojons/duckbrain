/**
 * FIND-001 acceptance regression: a lane token of the LEGACY shape (no
 * `roles` field) regains the write path through EXPLICIT promotion —
 * `grantTokenRolesInFile` (the `duckbrain token grant` contract), NOT by
 * restoring pre-DB-6 blanket pass-through (the FIND-001 foreman note forbids
 * restoring blanket legacy write access without authorization; DB-6 pinned
 * roles-undefined principals to read-only analyst).
 *
 * Arms:
 *  1. REPRO: legacy token POST /api/memories → 403 {reason: "role"} — the
 *     exact wire shape measured by jnsq-sync-20261206T113016Z.
 *  2. PROMOTE: grantTokenRolesInFile adds roles:["writer"] to the SAME
 *     entry, preserving keyHash. The live FileAuthStore picks the rewrite up
 *     on its next-request mtime/ino fingerprint — no restart.
 *  3. AC1: the same token now POSTs → 201 with the exact-id response, and
 *     reads the record back by id (tables.read rides the writer role).
 *
 * The MCP tool modules are mocked (DB-GAP-031 pattern) so no DuckDB or
 * embedding provider is touched; the auth store is a scratch temp file — the
 * real ~/.duckbrain/auth.json is never read or written.
 */

import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  beforeEach,
  vi,
} from "vitest";
import { createHttpServer } from "../../cli/http";
import { createServer, Server } from "http";
import fs from "fs";
import os from "os";
import path from "path";
import { FileAuthStore, hashApiKey } from "../../auth/storeSchema";
import { grantTokenRolesInFile } from "../../auth/tokenAdmin";
import { recallTool } from "../../mcp/tools/recall";
import { rememberTool } from "../../mcp/tools/remember";

// Pin the embedding health probe to a fast-fail provider (no network).
process.env.DUCKBRAIN_EMBEDDING_PROVIDER = "openai";
process.env.DUCKBRAIN_EMBEDDING_API_KEY = "";

vi.mock("../../mcp/tools/recall", async () => {
  const actual = await vi.importActual<typeof import("../../mcp/tools/recall")>(
    "../../mcp/tools/recall",
  );
  return { ...actual, recallTool: vi.fn() };
});

vi.mock("../../mcp/tools/remember", async () => {
  const actual = await vi.importActual<
    typeof import("../../mcp/tools/remember")
  >("../../mcp/tools/remember");
  return { ...actual, rememberTool: vi.fn() };
});

const LEGACY_NAME = "token-1787620243982";
const LEGACY_SECRET = "ab12cd34".repeat(8); // 64-char lane-shaped plaintext
const MEM_ID = "m-find001";

interface HttpResponse {
  status: number;
  body: any;
}

function httpRequest(
  method: string,
  path_: string,
  opts: { headers?: Record<string, string>; body?: unknown } = {},
  targetPort: number = port,
): Promise<HttpResponse> {
  return new Promise((resolve, reject) => {
    const http = require("http");
    const options: any = {
      hostname: "127.0.0.1",
      port: targetPort,
      path: path_,
      method,
      headers: { Host: "localhost", ...(opts.headers || {}) },
    };
    if (opts.body !== undefined) {
      options.headers["Content-Type"] = "application/json";
    }
    const req = http.request(options, (res: any) => {
      let data = "";
      res.on("data", (chunk: Buffer) => (data += chunk.toString()));
      res.on("end", () => {
        try {
          resolve({ status: res.statusCode, body: JSON.parse(data) });
        } catch {
          resolve({ status: res.statusCode, body: data });
        }
      });
    });
    req.on("error", reject);
    if (opts.body !== undefined) req.write(JSON.stringify(opts.body));
    req.end();
  });
}

let server: Server;
let port: number;
let authFile: string;
let store: FileAuthStore;

describe("FIND-001: legacy lane token write path via explicit role grant", () => {
  beforeAll(async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "find001-http-"));
    authFile = path.join(dir, "auth.json");
    fs.writeFileSync(
      authFile,
      JSON.stringify({
        users: [],
        apiKeys: [
          {
            keyHash: hashApiKey(LEGACY_SECRET),
            name: LEGACY_NAME,
            // deliberately NO roles/tableGrants: the legacy DB-GAP-031 shape
          },
        ],
      }),
    );
    store = new FileAuthStore(authFile);
    const app = createHttpServer({
      authConfig: { type: "apikey", store },
    });
    server = createServer(app);
    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", () => {
        const addr = server.address();
        if (addr && typeof addr !== "string") port = addr.port;
        resolve();
      });
    });
  });

  afterAll(() => {
    server.close();
  });

  beforeEach(() => {
    vi.mocked(recallTool).mockReset();
    vi.mocked(rememberTool).mockReset();
    vi.mocked(rememberTool).mockImplementation((input: any) =>
      Promise.resolve({
        success: true,
        id: MEM_ID,
        key: input.key,
        author: input.author ?? "git-fallback",
      } as any),
    );
    vi.mocked(recallTool).mockResolvedValue({
      memories: [
        {
          id: MEM_ID,
          key: "/find001/write-test-2026-12-06",
          domain: "raw_note",
          content: "sync probe write",
          author: `${LEGACY_NAME}@duckbrain.local`,
        },
      ],
      count: 1,
    } as any);
  });

  it("REPRO: legacy token POST is refused 403 reason:role before any tool runs", async () => {
    const { status, body } = await httpRequest(
      "POST",
      "/api/memories?namespace=default",
      {
        headers: { "X-API-Key": LEGACY_SECRET },
        body: {
          key: "/find001/write-test-2026-12-06",
          domain: "raw_note",
          content: "sync probe write",
        },
      },
    );
    expect(status).toBe(403);
    expect(body.code).toBe("FORBIDDEN");
    expect(body.reason).toBe("role");
    expect(body.error).toContain("lacks grant 'tables.write'");
    expect(vi.mocked(rememberTool)).not.toHaveBeenCalled();
  });

  it("the same legacy-shaped token still reads (analyst tables.read) — only the write leg broke", async () => {
    const { status } = await httpRequest("GET", "/api/memories?namespace=default", {
      headers: { "X-API-Key": LEGACY_SECRET },
    });
    expect(status).toBe(200);
  });

  it("AC1: after token grant, the SAME secret POSTs 201 with exact id and reads it back", async () => {
    // in-place promotion, no secret rotation
    const summary = grantTokenRolesInFile(authFile, LEGACY_NAME, ["writer"]);
    expect(summary.roles).toEqual(["writer"]);

    // the FileAuthStore reloads on fingerprint change (mtimeNs:size:ino);
    // poll briefly so the test does not depend on sub-ms write timing.
    const post = async () =>
      httpRequest("POST", "/api/memories?namespace=default", {
        headers: { "X-API-Key": LEGACY_SECRET },
        body: {
          key: "/find001/write-test-2026-12-06",
          domain: "raw_note",
          content: "sync probe write",
        },
      });
    let response = await post();
    for (
      let attempt = 0;
      attempt < 50 && response.status === 403;
      attempt++
    ) {
      await new Promise((r) => setTimeout(r, 20));
      response = await post();
    }
    expect(response.status).toBe(201);
    expect(response.body.id).toBe(MEM_ID);
    expect(response.body.author).toBe(`${LEGACY_NAME}@duckbrain.local`);
    expect(vi.mocked(rememberTool)).toHaveBeenCalledTimes(1);

    // exact-id readback with the same token (writer carries tables.read)
    const readback = await httpRequest(
      "GET",
      "/api/memories?namespace=default",
      { headers: { "X-API-Key": LEGACY_SECRET } },
    );
    expect(readback.status).toBe(200);
    expect(readback.body.count).toBe(1);
    expect(readback.body.memories[0].id).toBe(MEM_ID);
    expect(readback.body.memories[0].key).toBe("/find001/write-test-2026-12-06");
  });
});
