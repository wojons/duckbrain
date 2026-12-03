import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import fs from "fs";
import os from "os";
import path from "path";
import { createServer, type Server } from "http";
import { createHttpServer } from "../../cli/http";
import { invalidateTableRegistry } from "../../schema/table-registry";
import { acquireNamespaceWriteLock, releaseNamespaceWriteLock } from "../../serialization/lock";
import { removeTempDirSafely } from "../../testing/race-safe-daemon";

const ns = "filtered-writes";
let root: string;
let server: Server;
let base: string;
const rows = [{ id: 1, status: "open" }, { id: 2, status: "open" }, { id: 3, status: "closed" }];

beforeAll(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "filtered-writes-"));
  process.env.DUCKBRAIN_NAMESPACES_PATH = root;
  process.env.DUCKBRAIN_CONFIG_PATH = path.join(root, "duckbrain.config.json");
  const dir = path.join(root, ns, "tables");
  fs.mkdirSync(dir, { recursive: true });
  for (const [name, primary] of [["items", "id"], ["logs", null]] as const) {
    fs.writeFileSync(path.join(dir, `${name}.table.json`), JSON.stringify({ name, format: "jsonl-objects", columns: [{ name: "id", type: "integer" }, { name: "status", type: "varchar" }], primary, glob: `tables/${name}.jsonl` }));
  }
  server = createServer(createHttpServer({ authType: "none" }));
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("No listener");
  base = `http://127.0.0.1:${address.port}/api/ns/${ns}/tables`;
});
beforeEach(() => {
  fs.writeFileSync(path.join(root, ns, "tables", "items.jsonl"), rows.map(r => JSON.stringify(r)).join("\n") + "\n");
  invalidateTableRegistry(ns);
});
afterAll(async () => {
  await new Promise<void>(resolve => server.close(() => resolve()));
  await removeTempDirSafely(root);
});
async function req(url: string, method = "GET", body?: unknown) {
  const response = await fetch(base + url, { method, ...(body ? { headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : {}) });
  return { status: response.status, body: await response.json() as any };
}
function accepted(op: string): number {
  const dir = path.join(root, ns, "_audit");
  if (!fs.existsSync(dir)) return 0;
  return fs.readdirSync(dir).filter(f => f.endsWith(".jsonl")).flatMap(f => fs.readFileSync(path.join(dir, f), "utf8").split("\n").filter(Boolean).map(line => JSON.parse(line))).filter(r => r.table === "items" && r.op === op && r.outcome === "accepted").length;
}
describe("filtered writes", () => {
  it("waits for the namespace write lock before selecting and mutating", async () => {
    const lock = acquireNamespaceWriteLock(root, ns);
    expect(lock).not.toBeNull();
    let finished = false;
    const pending = req("/items?status=eq.open", "PATCH", { status: "done" }).then(r => { finished = true; return r; });
    try {
      await new Promise(resolve => setTimeout(resolve, 100));
      expect(finished).toBe(false);
      expect(fs.readFileSync(path.join(root, ns, "tables", "items.jsonl"), "utf8")).toContain('"status":"open"');
    } finally {
      releaseNamespaceWriteLock(lock);
    }
    expect((await pending).body.updated).toBe(2);
  });
  it("records one change per affected row", async () => {
    const updates = accepted("update");
    expect((await req("/items?status=eq.open", "PATCH", { status: "done" })).body.updated).toBe(2);
    expect(accepted("update") - updates).toBe(2);
    const deletes = accepted("delete");
    expect((await req("/items?status=eq.done", "DELETE")).body.deleted).toBe(2);
    expect(accepted("delete") - deletes).toBe(2);
  });
  it("updates all matching rows and returns the affected count", async () => {
    expect(await req("/items?status=eq.open", "PATCH", { status: "done" })).toMatchObject({ status: 200, body: { updated: 2 } });
    expect((await req("/items?status=eq.done")).body).toHaveLength(2);
  });
  it("deletes all matches", async () => {
    expect(await req("/items?status=eq.open", "DELETE")).toMatchObject({ status: 200, body: { deleted: 2 } });
    expect((await req("/items")).body).toHaveLength(1);
  });
  it("refuses unfiltered delete", async () => {
    expect((await req("/items", "DELETE")).status).toBe(400);
    expect((await req("/items?limit=1", "DELETE")).status).toBe(400);
    expect((await req("/items")).body).toHaveLength(3);
  });
  it("returns 405 for keyless tables", async () => {
    expect((await req("/logs?status=eq.open", "PATCH", { status: "done" })).status).toBe(405);
    expect((await req("/logs", "DELETE")).status).toBe(405);
  });
  it("uses the GET unknown filter error for writes", async () => {
    const get = await req("/items?missing=eq.x");
    for (const method of ["PATCH", "DELETE"]) {
      const result = await req("/items?missing=eq.x", method, method === "PATCH" ? { status: "done" } : undefined);
      expect(result.status).toBe(400);
      expect(result.body.error).toBe(get.body.error);
    }
  });
});
