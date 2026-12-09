/**
 * DBR-005 — GET /api/memories/search resolves to search results, never to a
 * memory-key/id lookup.
 *
 * Root cause: the memories router had no "/search" route, so Express fell
 * through to the parametrized GET /:id and read the literal segment "search"
 * as a memory id — 404 "Memory 'search' not found" even when the caller sent
 * ?q= / ?contains=. The fix registers GET /search BEFORE /:id (registration
 * order is match order) and binds it to the SAME handler as the list route,
 * so the response envelope is exactly the documented list/search shape.
 *
 * Also pinned here: the read-ledger route template for the new path
 * (GET /api/memories/search — classified before /:id, or every search read
 * would be ledgered as an id read), and the /:id route still owning
 * non-search ids (the shadowing fix must not over-shadow).
 *
 * Isolation: DUCKBRAIN_NAMESPACES_PATH points at this file's own temp root
 * (src/test-setup.ts, BUG-037) whose empty "default" namespace exists, so a
 * keyword ?contains= search is fully offline and deterministic — no embedding
 * provider is involved anywhere in this file.
 */

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createHttpServer } from "../../cli/http";
import { createServer, Server } from "http";
import { normalizeReadRoute } from "../../http/readLedger";

let server: Server;
let port: number;

interface HttpResponse {
  status: number;
  body: any;
}

function httpRequest(method: string, path: string, jsonBody?: unknown): Promise<HttpResponse> {
  return new Promise((resolve, reject) => {
    const http = require("http");
    const options: any = {
      hostname: "127.0.0.1",
      port,
      path,
      method,
      headers: {
        Host: "localhost",
        "Content-Type": "application/json",
      },
    };
    const req = http.request(options, (res: any) => {
      let data = "";
      res.on("data", (chunk: Buffer) => {
        data += chunk.toString();
      });
      res.on("end", () => {
        try {
          resolve({ status: res.statusCode, body: JSON.parse(data) });
        } catch {
          resolve({ status: res.statusCode, body: data });
        }
      });
    });
    req.on("error", reject);
    if (jsonBody !== undefined) req.write(JSON.stringify(jsonBody));
    req.end();
  });
}

describe("DBR-005: GET /api/memories/search is the search route, not a memory-id lookup", () => {
  beforeAll(async () => {
    const app = createHttpServer({ authType: "none" });
    server = createServer(app);
    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", () => {
        const addr = server.address();
        if (addr && typeof addr !== "string") port = addr.port;
        resolve();
      });
    });
    // Seed one keyword-findable memory through the real write path so the
    // search assertions grade actual results, not an empty store.
    const seeded = await httpRequest("POST", "/api/memories?namespace=default", {
      key: "/dbr005/search-target",
      domain: "concept",
      content: "DBR005 keyword needle: PgBouncer pooling configuration",
    });
    expect(seeded.status).toBe(201);
  });

  afterAll(() => {
    server.close();
  });

  it("GET /api/memories/search?contains= returns the matching memory as search results", async () => {
    const { status, body } = await httpRequest(
      "GET",
      "/api/memories/search?contains=DBR005&namespace=default",
    );

    expect(status).toBe(200);
    // The list/search envelope — NOT a 404 and NOT a single-object key read.
    expect(Array.isArray(body.items)).toBe(true);
    expect(body.total).toBeGreaterThanOrEqual(1);
    expect(body.items.some((m: any) => m.key === "/dbr005/search-target")).toBe(
      true,
    );
  });

  it("GET /api/memories/search without params answers the list envelope, not 'Memory search not found'", async () => {
    const { status, body } = await httpRequest(
      "GET",
      "/api/memories/search?namespace=default",
    );

    expect(status).toBe(200);
    expect(body.error).toBeUndefined();
    expect(Array.isArray(body.items)).toBe(true);
    expect(typeof body.total).toBe("number");
    expect(typeof body.limit).toBe("number");
  });

  it("GET /api/memories/search rejects undocumented params with the same 400 doctrine as the list route", async () => {
    const { status, body } = await httpRequest(
      "GET",
      "/api/memories/search?query=zebra&namespace=default",
    );

    expect(status).toBe(400);
    expect(body.code).toBe("VALIDATION_ERROR");
    expect(body.error).toContain("'query'");
  });

  it("GET /api/memories/:id still owns non-search ids (no over-shadowing)", async () => {
    const { status, body } = await httpRequest(
      "GET",
      "/api/memories/00000000-0000-0000-0000-000000000000?namespace=default",
    );

    expect(status).toBe(404);
    expect(body.code).toBe("NOT_FOUND");
    expect(body.error).toContain("not found");
    expect(body.error).not.toContain("search");
  });

  it("GET /api/memories/key/:key still resolves (key route untouched)", async () => {
    const { status, body } = await httpRequest(
      "GET",
      "/api/memories/key/dbr005/search-target?namespace=default",
    );

    expect(status).toBe(200);
    expect(body.key).toBe("/dbr005/search-target");
  });

  it("the read ledger classifies the path as GET /api/memories/search, before /:id", () => {
    expect(normalizeReadRoute("GET", "/api/memories/search")).toBe(
      "GET /api/memories/search",
    );
    expect(normalizeReadRoute("GET", "/api/memories/search/")).toBe(
      "GET /api/memories/search",
    );
    // The id template still owns other single-segment paths.
    expect(normalizeReadRoute("GET", "/api/memories/abc123")).toBe(
      "GET /api/memories/:id",
    );
  });
});
