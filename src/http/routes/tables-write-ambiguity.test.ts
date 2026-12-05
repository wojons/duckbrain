/**
 * REST-PK-AMBIGUITY-001 — a pk-addressed PATCH/DELETE on a table holding more
 * than one row with that pk value must REFUSE (409 AMBIGUOUS_PK), never
 * multi-mutate.
 *
 * PHASE 1 FINDING (probe of base 8845fa13): the handlers in
 * src/http/routes/tables.ts are thin adapters — `PATCH ?pk=eq.<v>` delegates
 * to updateTableRows() and `DELETE ?pk=eq.<v>` to deleteTableRows(), both in
 * src/tables/operations.ts (tables.ts:2077 and tables.ts:2126). The
 * multi-row match is not silently mutated today: those functions already
 * count matches (countAmbiguousPkMatches, src/duckdb/table-store.ts:1307)
 * and refuse pre-write — but under error code `PK_AMBIGUOUS`
 * (updateTableRows ~operations.ts:1291, deleteTableRows ~operations.ts:1450)
 * with a message that names neither the pk column nor the number of matching
 * rows. This row's acceptance criteria pin a different contract: code
 * `AMBIGUOUS_PK` (409) naming the pk column/value AND the match count. The
 * tests below drive that exact contract through the real HTTP server against
 * a legacy fixture (two physical rows sharing one pk, written directly to
 * the JSONL — the AC1 insert gate refuses fresh duplicates by design), plus
 * the single-match controls.
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import fs from "fs";
import os from "os";
import path from "path";
import http from "http";
import { createServer, type Server } from "http";
import { createHttpServer } from "../../cli/http";
import { invalidateTableRegistry } from "../../schema/table-registry";
import { removeTempDirSafely } from "../../testing/race-safe-daemon";

const FIXTURE_NS = "pk-write-ambiguity";

let tmpRoot = "";

function writeTableDeclaration(name: string, glob: string): void {
  const tablesDir = path.join(tmpRoot, FIXTURE_NS, "tables");
  fs.mkdirSync(tablesDir, { recursive: true });
  fs.writeFileSync(
    path.join(tablesDir, `${name}.table.json`),
    JSON.stringify({
      name,
      format: "jsonl-objects",
      columns: [
        { name: "id", type: "integer" },
        { name: "name", type: "varchar" },
      ],
      primary: "id",
      glob,
    }),
  );
}

function writeFixture(): void {
  // "solo": clean table — the single-match positive control.
  writeTableDeclaration("solo", "tables/solo.jsonl");
  fs.writeFileSync(
    path.join(tmpRoot, FIXTURE_NS, "tables", "solo.jsonl"),
    [
      JSON.stringify({ id: 1, name: "one" }),
      JSON.stringify({ id: 2, name: "two" }),
    ].join("\n") + "\n",
  );
  // "dupe": LEGACY data — two physical rows sharing pk 1, seeded through the
  // store layer by writing the JSONL directly: the REST write path refuses
  // fresh duplicates (tables-write-uniqueness.test.ts), so duplicates can
  // only exist as data that predates that gate.
  writeTableDeclaration("dupe", "tables/dupe.jsonl");
  fs.writeFileSync(
    path.join(tmpRoot, FIXTURE_NS, "tables", "dupe.jsonl"),
    [
      JSON.stringify({ id: 1, name: "legacy-a" }),
      JSON.stringify({ id: 1, name: "legacy-b" }),
    ].join("\n") + "\n",
  );
}

interface HttpResult {
  status: number;
  body: any;
}

/** One request against a fresh app instance (no long-lived listener). */
function request(
  app: ReturnType<typeof createHttpServer>,
  method: string,
  reqPath: string,
  payload?: unknown,
): Promise<HttpResult> {
  return new Promise((resolve, reject) => {
    const body =
      payload === undefined ? "" : JSON.stringify(payload as object);
    const headers: Record<string, string | number> = { Host: "localhost" };
    if (body.length > 0) {
      headers["Content-Type"] = "application/json";
      headers["Content-Length"] = Buffer.byteLength(body);
    }
    const server: Server = createServer(app);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      const port = addr && typeof addr !== "string" ? addr.port : 0;
      const req = http.request(
        { hostname: "127.0.0.1", port, path: reqPath, method, headers },
        (res: http.IncomingMessage) => {
          const chunks: Buffer[] = [];
          res.on("data", (chunk: Buffer) => chunks.push(chunk));
          res.on("end", () => {
            const text = Buffer.concat(chunks).toString("utf-8");
            server.close();
            resolve({
              status: res.statusCode ?? 0,
              body: text.length > 0 ? JSON.parse(text) : null,
            });
          });
        },
      );
      req.on("error", (error) => {
        server.close();
        reject(error);
      });
      if (body.length > 0) req.write(body);
      req.end();
    });
  });
}

beforeAll(() => {
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "pk-write-ambiguity-test-"));
  process.env.DUCKBRAIN_NAMESPACES_PATH = tmpRoot;
  process.env.DUCKBRAIN_CONFIG_PATH = path.join(tmpRoot, "duckbrain.config.json");
  writeFixture();
});

afterAll(async () => {
  await removeTempDirSafely(tmpRoot);
});

describe("REST-PK-AMBIGUITY-001: ambiguous pk-addressed writes refuse 409 AMBIGUOUS_PK", () => {
  const solo = `/api/ns/${FIXTURE_NS}/tables/solo`;
  const dupe = `/api/ns/${FIXTURE_NS}/tables/dupe`;

  beforeEach(() => {
    invalidateTableRegistry(FIXTURE_NS);
  });

  it("AC1: PATCH ?pk=eq.1 on two matching rows refuses 409 AMBIGUOUS_PK naming pk and count; NOTHING changes", async () => {
    const app = createHttpServer({ authType: "none" });
    const res = await request(app, "PATCH", `${dupe}?pk=eq.1`, {
      name: "fan-out",
    });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("AMBIGUOUS_PK");
    // Names the pk column/value AND the number of matching rows.
    expect(res.body.error).toContain("id=1");
    expect(res.body.error).toContain("2 rows");

    // Row count AND contents unchanged — the refusal is pre-write.
    const rows = await request(app, "GET", `${dupe}?pk=eq.1`);
    expect(rows.status).toBe(200);
    expect(rows.body).toHaveLength(2);
    expect(rows.body.map((r: any) => r.name).sort()).toEqual([
      "legacy-a",
      "legacy-b",
    ]);
  });

  it("AC1: DELETE ?pk=eq.1 on two matching rows refuses 409 AMBIGUOUS_PK; nothing was removed", async () => {
    const app = createHttpServer({ authType: "none" });
    const res = await request(app, "DELETE", `${dupe}?pk=eq.1`);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("AMBIGUOUS_PK");
    expect(res.body.error).toContain("id=1");
    expect(res.body.error).toContain("2 rows");

    const rows = await request(app, "GET", `${dupe}?pk=eq.1`);
    expect(rows.body).toHaveLength(2);
    expect(rows.body.map((r: any) => r.name).sort()).toEqual([
      "legacy-a",
      "legacy-b",
    ]);
  });

  it("AC2 control: PATCH with exactly one match updates exactly that row", async () => {
    const app = createHttpServer({ authType: "none" });
    const res = await request(app, "PATCH", `${solo}?pk=eq.1`, {
      name: "one-patched",
    });
    expect(res.status).toBe(200);
    expect(res.body.updated).toBe(1);

    const rows = await request(app, "GET", `${solo}?pk=eq.1`);
    expect(rows.body).toHaveLength(1);
    expect(rows.body[0].name).toBe("one-patched");
    // The untouched neighbour proves the predicate was scoped to one row.
    const other = await request(app, "GET", `${solo}?pk=eq.2`);
    expect(other.body[0].name).toBe("two");
  });

  it("AC2 control: DELETE with exactly one match removes exactly that row", async () => {
    const app = createHttpServer({ authType: "none" });
    // Self-seeded target: fresh inserts are legal, so this control does not
    // depend on what the PATCH control above did to the fixture.
    const seed = await request(app, "POST", solo, { id: 7, name: "seven" });
    expect(seed.status).toBe(201);
    const res = await request(app, "DELETE", `${solo}?pk=eq.7`);
    expect(res.status).toBe(200);
    expect(res.body.deleted).toBe(1);

    const gone = await request(app, "GET", `${solo}?pk=eq.7`);
    expect(gone.body).toHaveLength(0);
    // An unrelated row survives the delete.
    const survivor = await request(app, "GET", `${solo}?pk=eq.2`);
    expect(survivor.body).toHaveLength(1);
    expect(survivor.body[0].name).toBe("two");
  });
});
