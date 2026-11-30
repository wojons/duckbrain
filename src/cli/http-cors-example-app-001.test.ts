/**
 * EXAMPLE-APP-001 — a browser app on another origin must be able to USE the
 * generic table→REST surface.
 *
 * The evidence that started this row (probe 2026-11-05, real scratch daemon):
 * `OPTIONS /api/ns/taskboard/tables/cards` with an Origin and
 * `Access-Control-Request-Headers: x-api-key,content-type` answered
 * **401 Unauthorized with no Access-Control-* headers**. The CORS middleware
 * existed but was mounted AFTER authMiddleware, so the preflight — which never
 * carries credentials — was refused before it could be answered, and every
 * follow-up request died in the browser. Two more blockers sat in the header
 * set itself: Allow-Methods omitted PATCH (the table layer's update verb) and
 * Allow-Headers omitted X-API-Key (the only credential an apikey daemon takes).
 *
 * These tests pin the fixed contract against a REAL listening server (the
 * behaviour under test is mount order, which a hand-built app cannot prove):
 *   1. an uncredentialed preflight is answered (204) and authorises X-API-Key
 *      and PATCH,
 *   2. the preflight did not authenticate anything — the same request without
 *      a key still gets 401/403,
 *   3. refusals (401) carry the CORS headers a browser needs to READ them,
 *   4. liveness reads carry them too, and
 *   5. the write-accounting headers are exposed, not merely sent.
 */
import { execFileSync } from "child_process";
import fs from "fs";
import http, { type Server } from "http";
import os from "os";
import path from "path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { drainAsyncCommits, flushAllCommits } from "../git/autocommit";
import { createHttpServer } from "./http";

const ORIGIN = "http://127.0.0.1:8787";
const ADMIN_KEY = "cors-test-admin-key";
const NS = "taskboard";

/**
 * INT-CI-046 — the suite's teardown used to race a LIVE git child.
 *
 * `createHttpServer` writes into the namespace, and the namespace write path
 * schedules an async `git init` → `add -A` → `commit` (+push) chain
 * (`src/git/autocommit.ts`: `scheduleAsyncCommit`). Nothing in the test body
 * awaits that chain, so the fixture's `fs.rmSync(namespacesPath, {recursive})`
 * could walk `<tmp>/taskboard/.git/objects` while git was still creating loose
 * objects inside it. Node's recursive rm walks the tree and then rmdirs; an
 * object written between the walk and the rmdir leaves the directory
 * non-empty, and the run dies in teardown with
 *
 *   Error: ENOTEMPTY: directory not empty, rmdir '<tmp>/taskboard/.git/objects'
 *
 * which reds CI on unrelated commits (runs 46198628151 / b8210408 / 92bdaec4).
 * A detached `git gc --auto` spawned by that commit (gc.autoDetach) has the
 * same shape: a grandchild that outlives the command that started it.
 *
 * Three pieces of teardown hygiene, all of them fixture-side:
 *   1. every git invocation the write spawns runs with auto-maintenance off
 *      (see `disableGitAutoMaintenanceForSpawnedChildren`),
 *   2. teardown forces the debounce window and DRAINS the in-flight chain
 *      before it deletes anything (`drainAsyncCommits`, the same primitive the
 *      HTTP daemon's shutdown uses),
 *   3. the removal itself retries ENOTEMPTY/EBUSY/EPERM with backoff, and the
 *      tmp root is unique per run (pid + clock) on top of `mkdtemp`.
 *
 * The CORS assertions are untouched: this file still pins mount order, the
 * MCP browser preflight headers, and the refusal/liveness/accounting headers.
 */
const GIT_CONFIG_ENV_PREFIX = "GIT_CONFIG_";

/** Teardown's git budget; the vitest hook timeout (30s) stays the outer bound. */
const GIT_TEARDOWN_DRAIN_MS = 15_000;

/** Ambient git-config env, restored after teardown so the test leaks nothing. */
const savedGitConfigEnv = new Map<string, string>();
for (const [key, value] of Object.entries(process.env)) {
  if (key.startsWith(GIT_CONFIG_ENV_PREFIX) && value !== undefined) {
    savedGitConfigEnv.set(key, value);
  }
}

/**
 * Turn git auto-maintenance off for EVERY git child this file spawns,
 * including grandchildren.
 *
 * `git -c gc.auto=0 …` only binds the one invocation we launch — and the
 * fixture launches none: the namespace write path spawns its own git. The
 * `GIT_CONFIG_COUNT`/`GIT_CONFIG_KEY_n`/`GIT_CONFIG_VALUE_n` environment
 * (git ≥ 2.31) is applied to every invocation as if each had been given `-c`,
 * and the env is inherited down the whole process tree, so a
 * `git gc --auto` spawned by `git commit` is covered too. `gc.auto=0` stops
 * the automatic repack; `gc.autoDetach=false` keeps any maintenance that does
 * run in the foreground instead of detaching a writer that outlives us.
 */
function disableGitAutoMaintenanceForSpawnedChildren(): void {
  for (const key of Object.keys(process.env)) {
    if (key.startsWith(GIT_CONFIG_ENV_PREFIX)) delete process.env[key];
  }
  process.env.GIT_CONFIG_COUNT = "2";
  process.env.GIT_CONFIG_KEY_0 = "gc.auto";
  process.env.GIT_CONFIG_VALUE_0 = "0";
  process.env.GIT_CONFIG_KEY_1 = "gc.autoDetach";
  process.env.GIT_CONFIG_VALUE_1 = "false";
}

function restoreGitConfigEnv(): void {
  for (const key of Object.keys(process.env)) {
    if (key.startsWith(GIT_CONFIG_ENV_PREFIX)) delete process.env[key];
  }
  for (const [key, value] of savedGitConfigEnv) process.env[key] = value;
}

/**
 * Belt to the env brace: write the same two knobs into the namespace repo that
 * the write path created, so the repo on disk cannot auto-maintain either.
 * `--no-optional-locks` keeps these (mutative) config writes from parking on
 * the index lock. Best effort — the env-level config already covers every
 * invocation, so a repo that was never created (no write landed) is fine.
 */
function pinRepoAutoMaintenanceOff(repoPath: string): void {
  if (!fs.existsSync(path.join(repoPath, ".git"))) return;
  for (const [key, value] of [
    ["gc.auto", "0"],
    ["gc.autoDetach", "false"],
  ]) {
    try {
      execFileSync("git", ["--no-optional-locks", "config", key, value], {
        cwd: repoPath,
        stdio: "pipe",
      });
    } catch {
      /* best effort: teardown must keep going */
    }
  }
}

let server: Server;
let base: string;
let namespacesPath: string;
const savedNsPath = process.env.DUCKBRAIN_NAMESPACES_PATH;

async function send(
  method: string,
  urlPath: string,
  headers: Record<string, string> = {},
): Promise<{ status: number; headers: Headers; body: string }> {
  const response = await fetch(base + urlPath, { method, headers });
  return {
    status: response.status,
    headers: response.headers,
    body: await response.text(),
  };
}

function preflight(urlPath: string, requestHeaders: string, method: string) {
  return send("OPTIONS", urlPath, {
    Origin: ORIGIN,
    "Access-Control-Request-Method": method,
    "Access-Control-Request-Headers": requestHeaders,
    Host: "localhost",
  });
}

beforeAll(async () => {
  // INT-CI-046: auto-maintenance off BEFORE the first write spawns git.
  disableGitAutoMaintenanceForSpawnedChildren();
  // Unique per run: `mkdtemp` already randomises, and the pid + clock suffix
  // makes an accidental shared/predictable root impossible even if a future
  // edit stops using mkdtemp.
  namespacesPath = fs.mkdtempSync(
    path.join(
      os.tmpdir(),
      `cors-example-app-${process.pid}-${Date.now().toString(36)}-`,
    ),
  );
  process.env.DUCKBRAIN_NAMESPACES_PATH = namespacesPath;
  const nsDir = path.join(namespacesPath, NS);
  fs.mkdirSync(nsDir, { recursive: true });
  // One declared table so the cross-origin round trip is a real CRUD call and
  // not just a grant check.
  fs.writeFileSync(
    path.join(nsDir, "schema.json"),
    JSON.stringify({
      schemaVersion: 1,
      tables: {
        cards: {
          schemaVersion: 1,
          storage: { path: "tables/cards/current.jsonl" },
          rowShape: "object",
          keyColumns: ["id"],
          columns: [
            { name: "id", type: "string", nullable: false },
            { name: "title", type: "string", nullable: true },
          ],
        },
      },
      views: {},
    }),
  );
  const app = createHttpServer({
    authConfig: {
      type: "apikey",
      apiKeys: [
        {
          key: ADMIN_KEY,
          name: "taskboard-admin",
          roles: ["admin"],
          namespaces: [NS],
        },
      ],
    },
    namespacesPath,
  });
  server = http.createServer(app);
  await new Promise<void>((resolve) =>
    server.listen(0, "127.0.0.1", resolve),
  );
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("no TCP addr");
  base = `http://127.0.0.1:${address.port}`;
});

afterAll(async () => {
  try {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
    if (savedNsPath === undefined) delete process.env.DUCKBRAIN_NAMESPACES_PATH;
    else process.env.DUCKBRAIN_NAMESPACES_PATH = savedNsPath;

    // INT-CI-046 — never delete the tmp root while a git child is live in it.
    // (a) force any open debounce window to commit NOW: the exit-path flush is
    //     fully synchronous, so nothing it starts can outlive this call.
    flushAllCommits();
    // (b) await every in-flight async init/add/commit/push chain. This is the
    //     same bounded drain the HTTP daemon's shutdown performs; it resolves on
    //     the child's `close`, so no git process is left writing into
    //     `.git/objects` when the removal below walks the tree.
    await drainAsyncCommits(GIT_TEARDOWN_DRAIN_MS);
    // (c) the repo itself also refuses to auto-maintain.
    pinRepoAutoMaintenanceOff(path.join(namespacesPath, NS));
    // (d) and the removal retries the errnos this race used to surface.
    fs.rmSync(namespacesPath, {
      recursive: true,
      force: true,
      maxRetries: 12,
      retryDelay: 50,
    });
  } finally {
    restoreGitConfigEnv();
  }
});

describe("EXAMPLE-APP-001 CORS: a cross-origin app can drive the table API", () => {
  it("answers the uncredentialed preflight for a PATCH with the API-key header", async () => {
    const reply = await preflight(
      `/api/ns/${NS}/tables/cards?pk=eq.k1`,
      "x-api-key,content-type",
      "PATCH",
    );

    // The falsifier: before the fix this was 401 (auth answered the preflight).
    expect(reply.status).not.toBe(401);
    expect(reply.status).toBe(204);
    expect(reply.headers.get("access-control-allow-origin")).toBe("*");

    const methods = (reply.headers.get("access-control-allow-methods") ?? "")
      .toLowerCase();
    for (const verb of ["get", "post", "patch", "delete", "options"]) {
      expect(methods).toContain(verb);
    }

    const allowed = (reply.headers.get("access-control-allow-headers") ?? "")
      .toLowerCase();
    expect(allowed).toContain("x-api-key");
    expect(allowed).toContain("content-type");
  });

  it("allows browser MCP preflight headers without bypassing authentication", async () => {
    const requested = [
      "content-type", "authorization", "x-api-key", "mcp-protocol-version",
      "x-duckbrain-profiles",
    ];
    const reply = await preflight("/mcp", requested.join(","), "POST");
    expect(reply.status).toBe(204);
    expect(reply.headers.get("access-control-allow-origin")).toBe("*");
    const methods = (reply.headers.get("access-control-allow-methods") ?? "")
      .split(",").map((v) => v.trim().toLowerCase());
    expect(methods).toContain("post");
    const allowed = (reply.headers.get("access-control-allow-headers") ?? "")
      .split(",").map((v) => v.trim().toLowerCase());
    for (const header of requested) expect(allowed).toContain(header);

    const init = {
      jsonrpc: "2.0", id: 1, method: "initialize",
      params: {
        protocolVersion: "2025-03-26", capabilities: {},
        clientInfo: { name: "cors-test", version: "1" },
      },
    };
    const headers = {
      Origin: ORIGIN, Host: "localhost", "Content-Type": "application/json",
      Accept: "application/json, text/event-stream", "MCP-Protocol-Version": "2025-03-26",
      "X-DuckBrain-Profiles": "default",
    };
    const post = (extraHeaders: Record<string, string> = {}) => fetch(`${base}/mcp`, {
      method: "POST", headers: { ...headers, ...extraHeaders }, body: JSON.stringify(init),
    });
    const denied = await post();
    expect(denied.status).toBe(401);
    expect(denied.headers.get("access-control-allow-origin")).toBe("*");
    expect((await post({ "X-API-Key": "invalid" })).status).toBe(401);
    const authenticated = await post({ "X-API-Key": ADMIN_KEY });
    expect(authenticated.status).toBe(200);
    const body = await authenticated.json() as { result: { serverInfo: unknown } };
    expect(body.result.serverInfo).toBeDefined();
  });

  it("does not authenticate anything: the same write without a key is still refused", async () => {
    const reply = await send("POST", `/api/ns/${NS}/tables/cards`, {
      Origin: ORIGIN,
      "Content-Type": "application/json",
      Host: "localhost",
    });
    expect([401, 403]).toContain(reply.status);
    expect(reply.status).toBe(401);
  });

  it("carries CORS on a 401 so the browser can read the refusal", async () => {
    const reply = await send("GET", `/api/ns/${NS}/tables/cards`, {
      Origin: ORIGIN,
      Host: "localhost",
    });
    expect(reply.status).toBe(401);
    expect(reply.headers.get("access-control-allow-origin")).toBe("*");
    expect(JSON.parse(reply.body).error).toMatch(/Unauthorized/);
  });

  it("carries CORS on a liveness read (the app's health badge)", async () => {
    const reply = await send("GET", "/health", {
      Origin: ORIGIN,
      Host: "localhost",
    });
    // GAP-030: /health is 200 while healthy and 503 while degraded, and a host
    // with no reachable embedding provider is a LEGITIMATE degraded host (a CI
    // runner reaches neither LM Studio nor Ollama). This test owns CORS on the
    // liveness read, not host health: accept both statuses and prove the header
    // on whichever path the host actually took — the degraded path is the one
    // that used to go unproven, and it is the path a real runner walks.
    expect([200, 503]).toContain(reply.status);
    expect(reply.headers.get("access-control-allow-origin")).toBe("*");
    expect(reply.headers.get("content-type") ?? "").toContain("application/json");
    if (reply.status === 503) {
      // A browser must be able to READ the degradation, not just the OK.
      expect(JSON.parse(reply.body).status).toBe("degraded");
    }
  });

  it("exposes the accounting headers the app displays", async () => {
    const reply = await preflight(`/api/ns/${NS}/tables/cards`, "x-api-key", "GET");
    const exposed = (
      reply.headers.get("access-control-expose-headers") ?? ""
    ).toLowerCase();
    expect(exposed).toContain("x-durability");
    expect(exposed).toContain("x-total-count");
    // REST-RANGE-001: a browser SDK reads the served page window off
    // Content-Range; without it in Expose-Headers, `headers.get()` is null.
    expect(exposed).toContain("content-range");
  });

  it("allows the Range request header a browser .range() fetch sends", async () => {
    // `Range` is not a CORS-safelisted request header, so the preflight must
    // name it or the browser blocks the call before it is ever made.
    const reply = await preflight(
      `/api/ns/${NS}/tables/cards`,
      "x-api-key,range",
      "GET",
    );
    expect(reply.status).toBe(204);
    const allowed = (reply.headers.get("access-control-allow-headers") ?? "")
      .toLowerCase()
      .split(",")
      .map((token) => token.trim());
    expect(allowed).toContain("range");
  });

  it("still serves an authenticated write+read from the cross-origin caller", async () => {
    const write = await fetch(`${base}/api/ns/${NS}/tables/cards`, {
      method: "POST",
      headers: {
        Origin: ORIGIN,
        "X-API-Key": ADMIN_KEY,
        "Content-Type": "application/json",
        Host: "localhost",
      },
      body: JSON.stringify({ id: "k1", title: "cross-origin card" }),
    });
    expect(write.status).toBe(201);
    expect(write.headers.get("access-control-allow-origin")).toBe("*");
    expect(write.headers.get("x-durability")).toBeTruthy();

    const reply = await send("GET", `/api/ns/${NS}/tables/cards?order=id.asc`, {
      Origin: ORIGIN,
      "X-API-Key": ADMIN_KEY,
      Host: "localhost",
    });
    expect(reply.status).toBe(200);
    expect(reply.headers.get("access-control-allow-origin")).toBe("*");
    expect(JSON.parse(reply.body)).toEqual([
      expect.objectContaining({ id: "k1", title: "cross-origin card" }),
    ]);
  });
});
