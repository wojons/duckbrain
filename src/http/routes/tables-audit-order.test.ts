import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import fs from "fs";
import os from "os";
import path from "path";
import { createServer, type Server } from "http";
import { createHttpServer } from "../../cli/http";
import { NamespaceWriter } from "../../serialization/namespaceWriter";
import { resetTableIdempotencyStoresForTests } from "../../tables/idempotency";
import { removeTempDirSafely } from "../../testing/race-safe-daemon";

let root: string;
let server: Server;
let base: string;

beforeAll(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "audit-order-"));
  process.env.DUCKBRAIN_NAMESPACES_PATH = root;
  process.env.DUCKBRAIN_CONFIG_PATH = path.join(root, "config.json");
  for (const ns of ["post", "patch", "delete", "filteredpatch", "filtereddelete"]) {
    const dir = path.join(root, ns, "tables");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "widgets.table.json"), JSON.stringify({
      name: "widgets", format: "jsonl-objects", primary: "id",
      columns: [{ name: "id", type: "integer" }, { name: "name", type: "varchar" }],
      glob: "tables/widgets.jsonl",
    }));
    fs.writeFileSync(path.join(dir, "widgets.jsonl"), ns === "post" ? "" : '{"id":1,"name":"before"}\n');
  }
  server = createServer(createHttpServer({ authType: "none" }));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("missing listener");
  base = `http://127.0.0.1:${address.port}`;
});

afterAll(async () => {
  vi.restoreAllMocks();
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  await removeTempDirSafely(root);
});

describe("keyed mutation audit ordering", () => {
  it.each([
    { ns: "post", method: "POST", query: "", body: { id: 1, name: "before" } },
    { ns: "patch", method: "PATCH", query: "?pk=eq.1", body: { name: "after" } },
    { ns: "delete", method: "DELETE", query: "?pk=eq.1", body: undefined },
    { ns: "filteredpatch", method: "PATCH", query: "?name=eq.before", body: { name: "after" } },
    { ns: "filtereddelete", method: "DELETE", query: "?name=eq.before", body: undefined },
  ])("$method $ns fails closed after an injected audit failure", async ({ ns, method, query, body }) => {
    const key = `failure-${ns}`;
    const spy = vi.spyOn(NamespaceWriter.prototype, "enqueueAudit").mockRejectedValueOnce(new Error("injected audit failure"));
    const send = () => fetch(`${base}/api/ns/${ns}/tables/widgets${query}`, {
      method,
      headers: { "Content-Type": "application/json", "Idempotency-Key": key },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const first = await send();
    const firstBody = await first.json() as { code: string };
    expect(spy).toHaveBeenCalledTimes(1);
    expect(first.status).toBe(500);
    expect(firstBody.code).toBe("AUDIT_APPEND_FAILED");
    const rows = fs.readFileSync(path.join(root, ns, "tables", "widgets.jsonl"), "utf8");
    if (method === "DELETE") expect(rows.trim()).toBe("");
    else expect(rows).toContain(method === "POST" ? '"before"' : '"after"');
    expect(fs.existsSync(path.join(root, ns, "_audit", "current.jsonl"))).toBe(false);
    spy.mockRestore();

    const ledger = path.join(root, ".duckbrain-table-idempotency", `${ns}.jsonl`);
    const bindings = fs.readFileSync(ledger, "utf8").trim().split("\n").map(line => JSON.parse(line) as { key: string; status: number });
    expect(bindings.some(row => row.key === key && row.status >= 200 && row.status < 300)).toBe(false);
    expect(bindings.some(row => row.key === key && row.status === 503)).toBe(true);
    resetTableIdempotencyStoresForTests();
    const retry = await send();
    expect(retry.status).toBe(503);
    expect((await retry.json() as { code: string }).code).toBe("AUDIT_APPEND_FAILED");
    const after = fs.readFileSync(ledger, "utf8");
    expect(after.trim().split("\n")).toHaveLength(bindings.length);
  });
});
