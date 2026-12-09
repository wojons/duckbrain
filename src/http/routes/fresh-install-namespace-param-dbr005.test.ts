/**
 * DBR-005 — fresh-install reads with NO explicit namespace name the missing
 * parameter instead of blaming a default namespace the caller never asked for.
 *
 * Before the fix (reproduced live against a scratch daemon on a fresh data
 * dir): `GET /api/keys` and `GET /api/memories` without ?namespace= resolved
 * the omission to "default" and answered
 * 404 {"error":"Namespace 'default' does not exist"} — a message naming a
 * namespace the request never mentioned, with no hint that the `namespace`
 * parameter was the missing thing.
 *
 * After: those unscoped reads answer 400 VALIDATION_ERROR whose message names
 * the `namespace` parameter and says where it goes (?namespace= query
 * parameter / "namespace" JSON body field / POST /api/namespaces to
 * bootstrap). The explicit-error arm was chosen over auto-creating a default
 * namespace at boot (smaller blast radius; the AC allows either).
 *
 * Contract arms pinned here:
 *   - unscoped GET /api/keys, /api/keys/flat, /api/memories, /api/memories/search
 *     → 400 VALIDATION_ERROR naming `namespace` (never the old default-ns 404);
 *   - an EXPLICIT missing namespace keeps the GAP-025 contract (404 NOT_FOUND,
 *     "Namespace '<ns>' does not exist") on both routers;
 *   - the guard is existence-gated, not blanket: once the default namespace
 *     directory exists (test-setup creates it, or a write auto-creates it),
 *     unscoped reads work again;
 *   - writes stay open on a fresh dir: POST /api/memories without a namespace
 *     still auto-creates and answers 201 (NAMESPACE-AUTOCREATE-001);
 *   - RETR-007: ?allNamespaces=true never touches the default namespace, so a
 *     cross-namespace keyword search on a fresh dir stays a 200 empty union.
 *
 * Isolation: this file owns its own EMPTY namespaces root via
 * DUCKBRAIN_NAMESPACES_PATH (BUG-037/GAP-022 env-override pattern, saved and
 * restored around the file) — test-setup.ts's root deliberately CREATES the
 * default namespace, which would mask the fresh-install case entirely. The
 * config path stays test-setup's own per-worker temp file.
 */

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import fs from "fs";
import os from "os";
import path from "path";
import { createHttpServer } from "../../cli/http";
import { createServer, Server } from "http";
import { drainAsyncCommits } from "../../git/autocommit";
import { removeTempDirSafely } from "../../testing/race-safe-daemon";

const PREV_NS_PATH = process.env.DUCKBRAIN_NAMESPACES_PATH;
const FRESH_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), "duckbrain-dbr005-fresh-"));

let server: Server;
let port: number;

interface HttpResponse {
  status: number;
  body: any;
}

function httpRequest(method: string, reqPath: string, jsonBody?: unknown): Promise<HttpResponse> {
  return new Promise((resolve, reject) => {
    const http = require("http");
    const options: any = {
      hostname: "127.0.0.1",
      port,
      path: reqPath,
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

describe("DBR-005: unscoped reads on a fresh data dir name the missing namespace parameter", () => {
  beforeAll(async () => {
    // EMPTY namespaces root — a true fresh install (no "default" directory).
    process.env.DUCKBRAIN_NAMESPACES_PATH = FRESH_ROOT;

    const app = createHttpServer({ authType: "none" });
    server = createServer(app);
    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", () => {
        const addr = server.address();
        if (addr && typeof addr !== "string") port = addr.port;
        resolve();
      });
    });
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    if (PREV_NS_PATH === undefined) delete process.env.DUCKBRAIN_NAMESPACES_PATH;
    else process.env.DUCKBRAIN_NAMESPACES_PATH = PREV_NS_PATH;
    // INT-CI-040/047 class: namespace writes commit off the event loop, so an
    // immediate rmSync races the in-flight git commit inside default/.git.
    // Drain the async commit queue before removing the tree (same shape as
    // src/cli/http-auth.test.ts), and remove via the race-safe helper.
    await drainAsyncCommits();
    await removeTempDirSafely(FRESH_ROOT);
  });

  it("GET /api/memories with no namespace → 400 naming the `namespace` parameter", async () => {
    const { status, body } = await httpRequest("GET", "/api/memories");

    expect(status).toBe(400);
    expect(body.code).toBe("VALIDATION_ERROR");
    expect(body.error).toContain("namespace");
    expect(body.error).toContain("?namespace=");
    // The old misleading reason is gone from this route's answer.
    expect(body.error).not.toBe("Namespace 'default' does not exist");
    expect(body.code).not.toBe("NOT_FOUND");
  });

  it("GET /api/keys with no namespace → the same parameter-naming 400", async () => {
    const { status, body } = await httpRequest("GET", "/api/keys");

    expect(status).toBe(400);
    expect(body.code).toBe("VALIDATION_ERROR");
    expect(body.error).toContain("namespace");
    expect(body.error).toContain("?namespace=");
  });

  it("GET /api/keys/flat with no namespace → the same parameter-naming 400", async () => {
    const { status, body } = await httpRequest("GET", "/api/keys/flat");

    expect(status).toBe(400);
    expect(body.code).toBe("VALIDATION_ERROR");
    expect(body.error).toContain("namespace");
  });

  it("GET /api/memories/search with no namespace → the same parameter-naming 400", async () => {
    const { status, body } = await httpRequest("GET", "/api/memories/search");

    expect(status).toBe(400);
    expect(body.code).toBe("VALIDATION_ERROR");
    expect(body.error).toContain("namespace");
  });

  it("the message names the JSON body field and the bootstrap path too", async () => {
    const { body } = await httpRequest("GET", "/api/memories");

    expect(body.error).toContain('"namespace"');
    expect(body.error).toContain("POST /api/namespaces");
  });

  it("an EXPLICIT missing namespace keeps the GAP-025 404 on /api/memories", async () => {
    const { status, body } = await httpRequest(
      "GET",
      "/api/memories?namespace=dbr005-ghost-ns",
    );

    expect(status).toBe(404);
    expect(body.code).toBe("NOT_FOUND");
    expect(body.error).toBe("Namespace 'dbr005-ghost-ns' does not exist");
  });

  it("an EXPLICIT missing namespace keeps the GAP-025 404 on /api/keys", async () => {
    const { status, body } = await httpRequest(
      "GET",
      "/api/keys?namespace=dbr005-ghost-ns",
    );

    expect(status).toBe(404);
    expect(body.code).toBe("NOT_FOUND");
    expect(body.error).toBe("Namespace 'dbr005-ghost-ns' does not exist");
  });

  it("?allNamespaces=true never hits the guard (the union ignores the default namespace)", async () => {
    const { status, body } = await httpRequest(
      "GET",
      "/api/memories?allNamespaces=true&contains=dbr005-nothing",
    );

    expect(status).toBe(200);
    expect(body.items).toEqual([]);
    expect(body.total).toBe(0);
  });

  it("POST without a namespace still auto-creates (writes stay open) and then unscoped reads work", async () => {
    const written = await httpRequest("POST", "/api/memories", {
      key: "/dbr005/bootstrap",
      domain: "concept",
      content: "DBR005 bootstrap write on a fresh data dir",
    });

    expect(written.status).toBe(201);
    expect(written.body.namespace).toBe("default");
    expect(written.body.namespace_autocreated).toBe(true);

    // The write created the default namespace directory, so the unscoped read
    // is no longer a missing-parameter case: it serves the list.
    const read = await httpRequest("GET", "/api/memories");
    expect(read.status).toBe(200);
    expect(read.body.items.some((m: any) => m.key === "/dbr005/bootstrap")).toBe(
      true,
    );
  });
});
