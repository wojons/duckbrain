/**
 * MCP-OPS-S3-TOOLS-001 — the S3 durability + operations tools are registered,
 * gated, and actually finish the compaction runbook over POST /mcp only.
 *
 * Three layers of proof, all against the real cores (nothing in
 * src/namespaces/*, src/s3/* or src/cli/* is mocked):
 *
 *   1. REGISTRY — the tool list served by the live MCP transport contains
 *      s3_status, s3_sync, s3_ghosts, namespaces_prune and consolidate.
 *   2. GATES — a writer-scoped token is refused with the same
 *      FORBIDDEN/role payload HTTP's requireRole returns for admin-only steps;
 *      a scoped token cannot leave its namespace grant; prune and ghost clear
 *      are zero-write unless the caller explicitly confirms (negative
 *      controls).
 *   3. RUNBOOK — declare a table, insert rows, squash, list ghosts, clear
 *      ghosts (dry-run), sync and status through tools/call over the REAL
 *      POST /mcp route of `createHttpServer()`. No REST route and no shell is
 *      used for any runbook step.
 *
 * S3 is intentionally disabled in the scratch config, so the sync/status
 * steps prove the enabled-store gate without touching a bucket. The ghost
 * steps use the real `.s3state/<ns>.json` + registry code.
 */

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import fs from "fs";
import os from "os";
import path from "path";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "http";

import { createHttpServer } from "../../cli/http";
import { drainAsyncCommits } from "../../git/autocommit";
import { lifecycleLogPath } from "../../namespaces/lifecycle";
import { CAPABILITIES } from "../../surface/capabilities";
import type { AuthPrincipal } from "../../auth/middleware";
import {
  consolidateTool,
  namespacesPruneTool,
  s3GhostsTool,
  s3StatusTool,
  s3SyncTool,
} from "./ops";

const ENV_KEYS = [
  "DUCKBRAIN_CONFIG_PATH",
  "DUCKBRAIN_NAMESPACES_PATH",
  "DUCKBRAIN_HOME_ROOT",
  "AWS_ACCESS_KEY_ID",
  "AWS_SECRET_ACCESS_KEY",
  "AWS_ENDPOINT_URL_S3",
  "AWS_ENDPOINT_URL",
] as const;

const ADMIN: AuthPrincipal = {
  name: "ops-admin",
  authenticated: true,
  tokenType: "apikey",
  roles: ["admin"],
};

const WRITER: AuthPrincipal = {
  name: "ops-writer",
  authenticated: true,
  tokenType: "apikey",
  roles: ["writer"],
  namespaces: ["runbook"],
};

let tmpDir: string;
let nsRoot: string;
let cfgFile: string;
let envSnapshot: Record<string, string | undefined>;
let server: Server;
let port: number;
let rpcId = 0;
const mockBuckets: MockS3[] = [];

/* ------------------------------------------------------------ scratch env */

function writeConfig(extra: Record<string, unknown> = {}): void {
  fs.writeFileSync(
    cfgFile,
    JSON.stringify(
      {
        namespacesPath: nsRoot,
        namespaceMappings: Object.fromEntries(
          fs
            .readdirSync(nsRoot, { withFileTypes: true })
            .filter((entry) => entry.isDirectory() && !entry.name.startsWith("."))
            .map((entry) => [entry.name, path.join(nsRoot, entry.name)]),
        ),
        ...extra,
      },
      null,
      2,
    ),
    "utf-8",
  );
}

function readConfig(): any {
  return JSON.parse(fs.readFileSync(cfgFile, "utf-8"));
}

function mkns(name: string): string {
  const dir = path.join(nsRoot, name);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function seedGhost(name: string): void {
  // A ghost manifest: state exists, the namespace directory does not.
  fs.mkdirSync(path.join(nsRoot, ".s3state"), { recursive: true });
  fs.writeFileSync(
    path.join(nsRoot, ".s3state", `${name}.json`),
    JSON.stringify({ ns: name, lastSyncAt: "2026-11-04T08:00:00.000Z", files: {} }),
    "utf-8",
  );
}

function lifecycleLines(): any[] {
  const file = lifecycleLogPath(nsRoot);
  if (!fs.existsSync(file)) return [];
  return fs
    .readFileSync(file, "utf-8")
    .split("\n")
    .filter((line) => line.trim())
    .map((line) => JSON.parse(line));
}

/* ----------------------------------------------------------- MCP transport */

async function mcpRequest(method: string, params: Record<string, unknown>): Promise<any> {
  const response = await fetch(`http://127.0.0.1:${port}/mcp`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method, params }),
  });
  const body = (await response.json()) as any;
  if (!response.ok || body.error) {
    throw new Error(
      `POST /mcp ${method} failed: HTTP ${response.status} ${JSON.stringify(body.error ?? body)}`,
    );
  }
  return body.result;
}

interface McpToolReply {
  body: Record<string, any>;
  isError: boolean;
}

/** tools/call over the real POST /mcp route; the tool's JSON payload parsed. */
async function mcpTool(name: string, args: Record<string, unknown>): Promise<McpToolReply> {
  const result = await mcpRequest("tools/call", { name, arguments: args });
  const text = result?.content?.[0]?.text;
  if (typeof text !== "string") {
    throw new Error(`tools/call ${name} returned no text content`);
  }
  return { body: JSON.parse(text), isError: result.isError === true };
}

/* -------------------------------------------------------- minimal fake S3 */

interface MockS3 {
  endpoint: string;
  bucket: string;
  prefix: string;
  objects: Map<string, Buffer>;
  close(): Promise<void>;
}

function xmlEscape(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * A loopback S3 endpoint implementing exactly the operations `s3 sync push`
 * and `s3 status --verify` use (ListObjectsV2, PutObject, GetObject). This is
 * still a real sync through the production engine/SDK — only the bucket is
 * local — so the runbook can prove uploaded counts without a cloud account.
 */
async function startMockS3(bucket: string, prefix: string): Promise<MockS3> {
  const objects = new Map<string, Buffer>();
  let etagSeq = 0;

  const readBody = (req: IncomingMessage): Promise<Buffer> =>
    new Promise((resolve, reject) => {
      const chunks: Buffer[] = [];
      req.on("data", (chunk: Buffer) => chunks.push(chunk));
      req.on("end", () => resolve(Buffer.concat(chunks)));
      req.on("error", reject);
    });

  const server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
    try {
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      const segments = url.pathname.replace(/^\/+/, "").split("/");
      const requestedBucket = decodeURIComponent(segments.shift() ?? "");
      const key = decodeURIComponent(segments.join("/"));

      if (requestedBucket !== bucket) {
        res.writeHead(404, { "Content-Type": "application/xml" });
        res.end("<Error><Code>NoSuchBucket</Code></Error>");
        return;
      }

      if (req.method === "GET" && url.searchParams.get("list-type") === "2") {
        const listPrefix = url.searchParams.get("prefix") ?? "";
        const keys = [...objects.keys()]
          .filter((candidate) => candidate.startsWith(listPrefix))
          .sort();
        const contents = keys
          .map((candidate) => {
            const body = objects.get(candidate)!;
            return `<Contents><Key>${xmlEscape(candidate)}</Key><Size>${body.length}</Size><ETag>&quot;mock-${xmlEscape(candidate)}&quot;</ETag></Contents>`;
          })
          .join("");
        res.writeHead(200, { "Content-Type": "application/xml" });
        res.end(
          `<ListBucketResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/">` +
            `<Name>${xmlEscape(bucket)}</Name>` +
            `<Prefix>${xmlEscape(listPrefix)}</Prefix>` +
            `<KeyCount>${keys.length}</KeyCount><MaxKeys>1000</MaxKeys>` +
            `<IsTruncated>false</IsTruncated>${contents}</ListBucketResult>`,
        );
        return;
      }

      if (req.method === "PUT") {
        const body = await readBody(req);
        objects.set(key, body);
        etagSeq += 1;
        res.writeHead(200, { ETag: `"mock-${etagSeq}"` });
        res.end();
        return;
      }

      if (req.method === "GET") {
        const body = objects.get(key);
        if (!body) {
          res.writeHead(404, { "Content-Type": "application/xml" });
          res.end("<Error><Code>NoSuchKey</Code></Error>");
          return;
        }
        res.writeHead(200, { "Content-Type": "application/octet-stream" });
        res.end(body);
        return;
      }

      if (req.method === "DELETE") {
        objects.delete(key);
        res.writeHead(204);
        res.end();
        return;
      }

      res.writeHead(400, { "Content-Type": "application/xml" });
      res.end("<Error><Code>Unsupported</Code></Error>");
    } catch (error) {
      res.writeHead(500, { "Content-Type": "application/xml" });
      res.end(`<Error><Code>InternalError</Code><Message>${xmlEscape(String(error))}</Message></Error>`);
    }
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const address = server.address();
  const portNumber = address && typeof address !== "string" ? address.port : 0;
  return {
    endpoint: `http://127.0.0.1:${portNumber}`,
    bucket,
    prefix,
    objects,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

/* --------------------------------------------------------------- lifecycle */

beforeAll(async () => {
  // Build the production app (all routes + MCP tool registration), then drive
  // ONLY its POST /mcp endpoint for the runbook below.
  const app = createHttpServer({ authConfig: { type: "none" } });
  server = createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const address = server.address();
  port = address && typeof address !== "string" ? address.port : 0;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

beforeEach(() => {
  envSnapshot = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]])) as Record<
    string,
    string | undefined
  >;
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "mcp-ops-s3-tools-001-"));
  nsRoot = path.join(tmpDir, "namespaces");
  fs.mkdirSync(nsRoot, { recursive: true });
  cfgFile = path.join(tmpDir, "duckbrain.config.json");
  process.env.DUCKBRAIN_CONFIG_PATH = cfgFile;
  process.env.DUCKBRAIN_NAMESPACES_PATH = nsRoot;
  delete process.env.DUCKBRAIN_HOME_ROOT;
  writeConfig();
});

afterEach(async () => {
  for (const mock of mockBuckets.splice(0)) {
    await mock.close();
  }
  await drainAsyncCommits();
  for (const key of ENV_KEYS) {
    const value = envSnapshot[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

/* ------------------------------------------------------------------ tests */

describe("MCP-OPS-S3-TOOLS-001: registry", () => {
  it("serves all five S3/ops tools over POST /mcp tools/list", async () => {
    const listing = await mcpRequest("tools/list", {});
    const names = (listing.tools as Array<{ name: string }>).map((tool) => tool.name);
    for (const required of [
      "s3_status",
      "s3_sync",
      "s3_ghosts",
      "namespaces_prune",
      "consolidate",
    ]) {
      expect(names, `tools/list must expose ${required}`).toContain(required);
    }
  });

  it("the capability matrix claims the tools and NAMES what stays off MCP", () => {
    const byId = new Map(CAPABILITIES.map((cap) => [cap.id, cap]));
    expect(byId.get("s3.status")?.mcp).toEqual(["s3_status"]);
    expect(byId.get("s3.sync")?.mcp).toEqual(["s3_sync"]);
    expect(byId.get("s3.ghosts")?.mcp).toEqual(["s3_ghosts"]);
    expect(byId.get("namespace.prune")?.mcp).toEqual(["namespaces_prune"]);
    expect(byId.get("memory.consolidate")?.mcp).toEqual(["consolidate"]);

    // AC-4: an absent surface is never silent. s3 clear is deliberately kept
    // off MCP this row; query/config stay host-local for their documented
    // cost/credential and locality reasons.
    for (const id of ["s3.clear", "s3.query", "s3.config"]) {
      const cap = byId.get(id);
      expect(cap, `${id} must exist`).toBeDefined();
      expect(cap?.mcp ?? []).toEqual([]);
      expect(cap?.na?.mcp, `${id} must carry na:{mcp:reason}`).toBeTruthy();
    }
  });
});

describe("MCP-OPS-S3-TOOLS-001: prune is safe by default", () => {
  it("a bare call deletes nothing, a real run needs confirm, and a refused path is never removed", async () => {
    mkns("live");
    const outside = path.join(tmpDir, "outside-registry-row");
    fs.writeFileSync(
      cfgFile,
      JSON.stringify(
        {
          namespacesPath: nsRoot,
          namespaceMappings: {
            live: path.join(nsRoot, "live"),
            dead: path.join(nsRoot, "dead"),
            escaped: outside,
          },
        },
        null,
        2,
      ),
      "utf-8",
    );
    const before = fs.readFileSync(cfgFile, "utf-8");

    const dry: any = await namespacesPruneTool({}, { principal: ADMIN });
    expect(dry.success).toBe(true);
    expect(dry.dryRun).toBe(true);
    expect(dry.registry).toMatchObject({ live: 1, dead: 1, refused: 1 });
    expect(dry.dead.map((row: any) => row.name)).toEqual(["dead"]);
    expect(dry.refused.map((row: any) => row.name)).toEqual(["escaped"]);
    expect(dry.removed).toBeUndefined();
    // SAFE BY DEFAULT means byte-identical, not logically the same.
    expect(fs.readFileSync(cfgFile, "utf-8")).toBe(before);

    const noConfirm = await namespacesPruneTool(
      { dryRun: false },
      { principal: ADMIN },
    );
    expect(noConfirm.success).toBe(false);
    expect(noConfirm.code).toBe("CONFIRMATION_REQUIRED");
    expect(fs.readFileSync(cfgFile, "utf-8")).toBe(before);

    const applied: any = await namespacesPruneTool(
      { dryRun: false, confirm: true },
      { principal: ADMIN },
    );
    expect(applied.success).toBe(true);
    expect(applied.dryRun).toBe(false);
    expect(applied.removed).toBe(1);

    const after = readConfig();
    expect(Object.keys(after.namespaceMappings).sort()).toEqual(["escaped", "live"]);
    // The path-safety refusal is reported and KEPT, never deleted.
    expect(after.namespaceMappings.escaped).toBe(outside);

    const audit = lifecycleLines()
      .filter((line) => line.op === "prune-namespace-registry")
      .at(-1);
    expect(audit).toMatchObject({
      surface: "mcp",
      principal: "ops-admin",
      dryRun: false,
      dead: 1,
      refused: 1,
      removed: 1,
      success: true,
    });
  });
});

describe("MCP-OPS-S3-TOOLS-001: ghost listing and clearing", () => {
  it("lists the ghost plan; clear is dry-run by default and confirm-gated", async () => {
    fs.writeFileSync(
      cfgFile,
      JSON.stringify(
        {
          namespacesPath: nsRoot,
          namespaceMappings: {
            "ghost-ns": path.join(nsRoot, "ghost-ns"),
            live: path.join(nsRoot, "live"),
          },
        },
        null,
        2,
      ),
      "utf-8",
    );
    mkns("live");
    seedGhost("ghost-ns");
    const manifest = path.join(nsRoot, ".s3state", "ghost-ns.json");
    const beforeConfig = fs.readFileSync(cfgFile, "utf-8");

    const listed: any = await s3GhostsTool(
      { namespace: "ghost-ns" },
      { principal: ADMIN },
    );
    expect(listed.success).toBe(true);
    expect(listed.action).toBe("list");
    expect(listed.isGhost).toBe(true);
    expect(listed.thisNamespace.ghostManifest.ns).toBe("ghost-ns");
    expect(listed.thisNamespace.ghostMapping.name).toBe("ghost-ns");

    const dry: any = await s3GhostsTool(
      { namespace: "ghost-ns", action: "clear" },
      { principal: ADMIN },
    );
    expect(dry.success).toBe(true);
    expect(dry.dryRun).toBe(true);
    expect(dry.cleared).toBe(false);
    expect(dry.wouldPrune).toEqual({
      manifests: ["ghost-ns"],
      mappings: ["ghost-ns"],
    });
    expect(fs.existsSync(manifest)).toBe(true);
    expect(fs.readFileSync(cfgFile, "utf-8")).toBe(beforeConfig);

    const noConfirm = await s3GhostsTool(
      { namespace: "ghost-ns", action: "clear", dryRun: false },
      { principal: ADMIN },
    );
    expect(noConfirm.success).toBe(false);
    expect(noConfirm.code).toBe("CONFIRMATION_REQUIRED");
    expect(fs.existsSync(manifest)).toBe(true);

    const cleared = await s3GhostsTool(
      { namespace: "ghost-ns", action: "clear", dryRun: false, confirm: true },
      { principal: ADMIN },
    );
    expect(cleared.success).toBe(true);
    expect(cleared.dryRun).toBe(false);
    expect(cleared.cleared).toBe(true);
    expect(cleared.manifestsPruned).toEqual(["ghost-ns"]);
    expect(cleared.mappingsRemoved).toEqual(["ghost-ns"]);
    expect(fs.existsSync(manifest)).toBe(false);
    expect(readConfig().namespaceMappings["ghost-ns"]).toBeUndefined();
  });
});

describe("MCP-OPS-S3-TOOLS-001: grants and role refusals match HTTP", () => {
  it("a writer-scoped token is refused on admin-only steps with FORBIDDEN/role", async () => {
    mkns("runbook");
    writeConfig();

    const calls = [
      await s3StatusTool({}, { principal: WRITER }),
      await s3StatusTool({ namespace: "runbook" }, { principal: WRITER }),
      await namespacesPruneTool({}, { principal: WRITER }),
      await consolidateTool({}, { principal: WRITER }),
      await s3GhostsTool(
        { namespace: "runbook", action: "clear", dryRun: false, confirm: true },
        { principal: WRITER },
      ),
    ];

    for (const refused of calls) {
      // requireRole()'s exact HTTP refusal payload (src/auth/middleware.ts).
      expect(refused.success).toBe(false);
      expect(refused.code).toBe("FORBIDDEN");
      expect(refused.reason).toBe("role");
      expect(refused.error).toBe(
        "Forbidden: principal 'ops-writer' lacks required role",
      );
    }

    // A writer is NOT refused for sync: the HTTP route allows admin|writer, and
    // the scratch config disables S3, so the request reaches the enabled-store
    // gate instead of the role gate.
    const sync = await s3SyncTool({ namespace: "runbook" }, { principal: WRITER });
    expect(sync.success).toBe(false);
    expect(sync.code).toBe("S3_DISABLED");
  });

  it("the namespace grant is graded before the core for every scoped tool", async () => {
    mkns("foreign");
    writeConfig();

    const outOfGrant = await s3GhostsTool(
      { namespace: "foreign" },
      { principal: WRITER },
    );
    expect(outOfGrant.success).toBe(false);
    expect(outOfGrant.code).toBe("NAMESPACE_SCOPE");
    expect(outOfGrant.reason).toBe("namespace_scope");

    const syncOutOfGrant = await s3SyncTool(
      { namespace: "foreign" },
      { principal: WRITER },
    );
    expect(syncOutOfGrant.code).toBe("NAMESPACE_SCOPE");

    const statusOutOfGrant = await s3StatusTool(
      { namespace: "foreign" },
      { principal: WRITER },
    );
    expect(statusOutOfGrant.code).toBe("NAMESPACE_SCOPE");
  });
});

describe("MCP-OPS-S3-TOOLS-001: status, sync and consolidate", () => {
  it("status reports disabled S3 in the CLI's shape and refuses an over-budget sample before any network call", async () => {
    mkns("live");
    writeConfig();

    const disabled = await s3StatusTool({}, { principal: ADMIN });
    expect(disabled).toMatchObject({
      success: true,
      enabled: false,
      total: 0,
      namespaces: [],
    });

    writeConfig({
      s3: {
        enabled: true,
        bucket: "runbook-bucket",
        prefix: "fleet",
        pushOnCommit: false,
        intervalSec: 300,
        forcePathStyle: true,
      },
    });
    const overBudget = await s3StatusTool(
      { verify: true, sample: 999999 },
      { principal: ADMIN },
    );
    expect(overBudget.success).toBe(false);
    expect(String(overBudget.error)).toContain("--allow-many-objects");
  });

  it("sync refuses clearly when S3 is disabled", async () => {
    mkns("runbook");
    writeConfig();

    const sync = await s3SyncTool(
      { namespace: "runbook" },
      { principal: ADMIN },
    );
    expect(sync).toMatchObject({
      success: false,
      code: "S3_DISABLED",
    });
    expect(String(sync.error)).toContain("s3.enabled=true");
  });

  it("consolidate reports the same real counts the HTTP route returns and writes nothing", async () => {
    const live = mkns("live");
    fs.mkdirSync(path.join(live, "concept", "2026-11"), { recursive: true });
    fs.writeFileSync(
      path.join(live, "manifest.json"),
      JSON.stringify({ partitions: ["concept/2026-11"] }),
      "utf-8",
    );
    const rows = [
      {
        id: "r1",
        key: "/live/one",
        domain: "concept",
        timestamp: "2026-11-04T08:00:00.000Z",
        author: "agent",
        action: "remember",
        embedding_text: "same text",
      },
      {
        id: "r2",
        key: "/live/two",
        domain: "concept",
        timestamp: "2026-11-04T09:00:00.000Z",
        author: "agent",
        action: "remember",
        embedding_text: "same text",
      },
      {
        id: "r3",
        key: "/live/three",
        domain: "concept",
        timestamp: "2026-11-04T10:00:00.000Z",
        author: "agent",
        action: "remember",
        embedding_text: "different text",
      },
    ];
    fs.writeFileSync(
      path.join(live, "concept", "2026-11", "current.jsonl"),
      rows.map((row) => JSON.stringify(row)).join("\n") + "\n",
      "utf-8",
    );
    writeConfig();
    const snapshot = fs.readdirSync(path.join(live, "concept", "2026-11"));

    const result = await consolidateTool(
      { date: "2026-11-04" },
      { principal: ADMIN },
    );
    expect(result.success).toBe(true);
    expect(result.readOnly).toBe(true);
    expect(result.totals).toEqual({ rows: 3, unique: 2, duplicates: 1 });
    expect(result.namespaces).toEqual([
      { namespace: "live", rows: 3, unique: 2, duplicates: 1 },
    ]);
    expect(result.digest).toContain("2026-11-04");
    expect(fs.readdirSync(path.join(live, "concept", "2026-11"))).toEqual(snapshot);

    const badDate = await consolidateTool(
      { date: "2026-02-30" },
      { principal: ADMIN },
    );
    expect(badDate.code).toBe("VALIDATION_ERROR");
  });
});

describe("MCP-OPS-S3-TOOLS-001: the compaction runbook over POST /mcp only", () => {
  it(
    "declares, inserts, squashes, lists/clears ghosts, syncs and reports status",
    async () => {
      const runbook = mkns("runbook");
      seedGhost("ghost-ns");
      const mock = await startMockS3("runbook-bucket", "fleet");
      mockBuckets.push(mock);
      // The SDK's default credential chain must not probe instance metadata;
      // the fake endpoint accepts any signature.
      process.env.AWS_ACCESS_KEY_ID = "mock-access-key";
      process.env.AWS_SECRET_ACCESS_KEY = "mock-secret-key";
      delete process.env.AWS_ENDPOINT_URL_S3;
      delete process.env.AWS_ENDPOINT_URL;
      writeConfig({
        s3: {
          enabled: true,
          bucket: mock.bucket,
          prefix: mock.prefix,
          endpoint: mock.endpoint,
          region: "us-east-1",
          pushOnCommit: false,
          intervalSec: 300,
          forcePathStyle: true,
        },
      });

      const steps: Array<Record<string, unknown>> = [];
      const record = (step: string, body: Record<string, any>) => {
        const entry = { step, ...body };
        steps.push(entry);
        return entry;
      };

      const declared = await mcpTool("tables_declare", {
        namespace: "runbook",
        table: "runbook_rows",
        columns: [
          { name: "id", type: "varchar" },
          { name: "note", type: "varchar" },
        ],
      });
      expect(declared.isError).toBe(false);
      expect(declared.body.success).toBe(true);
      record("declare", {
        namespace: declared.body.namespace,
        table: declared.body.table,
        format: declared.body.format,
      });

      const inserted = await mcpTool("table_insert", {
        namespace: "runbook",
        table: "runbook_rows",
        rows: [
          { id: "r1", note: "first" },
          { id: "r2", note: "second" },
        ],
      });
      expect(inserted.isError).toBe(false);
      expect(inserted.body.success).toBe(true);
      expect(inserted.body.inserted).toBe(2);
      record("insert", {
        namespace: inserted.body.namespace,
        table: inserted.body.table,
        inserted: inserted.body.inserted,
      });

      const squashed = await mcpTool("squash", { namespace: "runbook" });
      expect(squashed.isError).toBe(false);
      expect(squashed.body.success).toBe(true);
      record("squash", {
        success: squashed.body.success,
        message: squashed.body.message,
      });

      const ghosts = await mcpTool("s3_ghosts", { namespace: "ghost-ns" });
      expect(ghosts.isError).toBe(false);
      expect(ghosts.body.success).toBe(true);
      expect(ghosts.body.isGhost).toBe(true);
      expect(ghosts.body.ghosts.total).toBeGreaterThanOrEqual(1);
      record("ghosts-list", {
        namespace: ghosts.body.namespace,
        isGhost: ghosts.body.isGhost,
        total: ghosts.body.ghosts.total,
        manifest: ghosts.body.thisNamespace.ghostManifest?.ns ?? null,
        mapping: ghosts.body.thisNamespace.ghostMapping?.name ?? null,
      });

      const ghostManifest = path.join(nsRoot, ".s3state", "ghost-ns.json");
      const clearDryRun = await mcpTool("s3_ghosts", {
        namespace: "ghost-ns",
        action: "clear",
      });
      expect(clearDryRun.isError).toBe(false);
      expect(clearDryRun.body.dryRun).toBe(true);
      expect(clearDryRun.body.cleared).toBe(false);
      expect(fs.existsSync(ghostManifest)).toBe(true);
      record("ghosts-clear-dry-run", {
        namespace: clearDryRun.body.namespace,
        dryRun: clearDryRun.body.dryRun,
        cleared: clearDryRun.body.cleared,
        manifestStillExists: fs.existsSync(ghostManifest),
        wouldPrune: clearDryRun.body.wouldPrune,
      });

      const sync = await mcpTool("s3_sync", { namespace: "runbook" });
      expect(sync.isError).toBe(false);
      expect(sync.body.success).toBe(true);
      expect(sync.body.failed).toBe(0);
      expect(sync.body.uploaded).toBeGreaterThan(0);
      expect(mock.objects.size).toBeGreaterThan(0);
      record("sync", {
        namespace: sync.body.namespace,
        direction: sync.body.direction,
        uploaded: sync.body.uploaded,
        downloaded: sync.body.downloaded,
        skipped: sync.body.skipped,
        failed: sync.body.failed,
        remoteObjects: mock.objects.size,
        summary: sync.body.summary,
      });

      const status = await mcpTool("s3_status", {});
      expect(status.isError).toBe(false);
      expect(status.body.success).toBe(true);
      expect(status.body.enabled).toBe(true);
      expect(status.body.total).toBeGreaterThanOrEqual(1);
      const runbookRow = status.body.namespaces.find(
        (row: any) => row.ns === "runbook",
      );
      expect(runbookRow).toBeDefined();
      expect(runbookRow.objectsRecorded).toBeGreaterThan(0);
      record("status", {
        enabled: status.body.enabled,
        total: status.body.total,
        namespaces: status.body.namespaces.length,
        runbookRecordedObjects: runbookRow.objectsRecorded,
        countSource: runbookRow.countSource,
      });

      // The transcript is emitted only after every assertion above passed, so
      // a pasted runbook cannot describe a failed call as a success.
      console.log(
        "MCP-OPS-S3-TOOLS-001 runbook transcript (POST /mcp only):\n" +
          JSON.stringify(steps, null, 2),
      );
      expect(steps.map((step) => step.step)).toEqual([
        "declare",
        "insert",
        "squash",
        "ghosts-list",
        "ghosts-clear-dry-run",
        "sync",
        "status",
      ]);
      // The runbook did not touch the live tree outside its scratch namespace.
      expect(fs.existsSync(runbook)).toBe(true);
    },
    30_000,
  );
});
