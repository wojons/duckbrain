/**
 * REST-LIKE-WILDCARD-001 — PostgREST `*` wildcard translation for like/ilike.
 *
 * The defect this pins: PostgREST clients spell the multi-character wildcard
 * `*` (`?name=like.*wid*`), but the filter was bound verbatim as a SQL LIKE
 * pattern where `*` is an ordinary character — a pattern written the way
 * PostgREST documents it silently matched ZERO rows.
 *
 * Cases (the ACs, one `it` each):
 *   1. `like.*wid*` matches rows CONTAINING 'wid' (the star is the wildcard);
 *   2. `ilike.*WID*` matches the same rows case-insensitively (plus the
 *      differently-cased row `like` excludes);
 *   3. the bare SQL form still works — `like.%wid%` keeps matching, so
 *      pre-fix PostgREST-style clients that already sent `%` see no change;
 *   4. `_` stays the single-character wildcard (`w_d` matches `wxd`, never
 *      `wiid`; `w__d` matches `wiid`);
 *   5. a literal `%` is reachable through the documented `\` escape
 *      (`like.*\%*` matches only the row holding a real percent sign);
 *   6. a literal `*` is reachable the same way (`like.*\*row` matches
 *      `star*row` and NOT `starXrow` — the escape, not the star, decides);
 *   7. `\\` reaches a literal backslash;
 *   8. a trailing lone `\` degrades to a literal backslash (200 `[]`), never
 *      a DuckDB "invalid escape" 500.
 *
 * Fixture: an 10-row `widgets` table over the real route stack mounted on an
 * Express app (the same layout as tables-rest-range001.test.ts); no daemon,
 * no port other than an ephemeral loopback one. Every query string is built
 * with encodeURIComponent so the wire form is exact (a literal `%` on the wire
 * is `%25`, a backslash is `%5C`).
 */

import { describe, it, expect, beforeAll, beforeEach, afterAll } from "vitest";
import express, { Request, Response, NextFunction } from "express";
import fs from "fs";
import os from "os";
import path from "path";
import { createServer, type Server } from "http";
import { createTableRoutes } from "./tables";
import { invalidateTableRegistry } from "../../schema/table-registry";

const FIXTURE_NS = "rest-like-wildcard-fixture";

/** id → name; ids double as assertion handles. */
const ROWS: Array<{ id: string; name: string }> = [
  { id: "w1", name: "grid widget" }, // contains 'wid'
  { id: "w2", name: "widget" }, // contains 'wid'
  { id: "w3", name: "lid" }, // no 'wid'
  { id: "w4", name: "WIDGET lid" }, // 'WID' only, case differs
  { id: "w5", name: "50% off" }, // literal percent
  { id: "w6", name: "star*row" }, // literal star
  { id: "w7", name: "starXrow" }, // star escape must NOT be a wildcard here
  { id: "w8", name: "wxd" }, // w_d
  { id: "w9", name: "wiid" }, // NOT w_d; IS w__d
  { id: "w10", name: "a\\b path" }, // literal backslash
];

let nsDir = "";
let tmpRoot = "";

function writeFixture(): void {
  fs.mkdirSync(path.join(nsDir, "tables"), { recursive: true });

  fs.writeFileSync(
    path.join(nsDir, "tables", "widgets.table.json"),
    JSON.stringify({
      name: "widgets",
      format: "jsonl-objects",
      columns: [
        { name: "id", type: "varchar" },
        { name: "name", type: "varchar" },
      ],
      primary: "id",
      glob: "tables/widgets.jsonl",
    }),
  );

  fs.writeFileSync(
    path.join(nsDir, "tables", "widgets.jsonl"),
    ROWS.map((row) => JSON.stringify(row)).join("\n") + "\n",
  );
}

function createApp(): express.Express {
  const app = express();
  app.use(express.json());
  app.use(`/api/ns/:ns/tables`, createTableRoutes());
  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    const status = err.status || 500;
    res.status(status).json({
      error: err.message || "Internal server error",
      code: err.code,
    });
  });
  return app;
}

interface HttpResult {
  status: number;
  body: any;
}

function httpRequest(app: express.Express, reqPath: string): Promise<HttpResult> {
  return new Promise((resolve, reject) => {
    const server: Server = createServer(app);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      const port = addr && typeof addr !== "string" ? addr.port : 0;
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const http = require("http");
      const req = http.request(
        {
          hostname: "127.0.0.1",
          port,
          path: reqPath,
          method: "GET",
          headers: { Host: "localhost" },
        },
        (res: any) => {
          let data = "";
          res.on("data", (chunk: Buffer) => {
            data += chunk.toString();
          });
          res.on("end", () => {
            server.close();
            resolve({ status: res.statusCode, body: JSON.parse(data) });
          });
        },
      );
      req.on("error", (err: Error) => {
        server.close();
        reject(err);
      });
      req.end();
    });
  });
}

const BASE = `/api/ns/${FIXTURE_NS}/tables`;

/** GET /widgets filtered by `raw` (URL-encoded verbatim), returning the ids. */
async function idsFor(rawFilter: string): Promise<{ status: number; ids: string[] }> {
  const res = await httpRequest(
    createApp(),
    `${BASE}/widgets?order=id.asc&name=${encodeURIComponent(rawFilter)}`,
  );
  const ids = (res.body as Array<{ id: string }>).map((row) => row.id);
  return { status: res.status, ids };
}

beforeAll(() => {
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "rest-like-wildcard-"));
  nsDir = path.join(tmpRoot, FIXTURE_NS);
  process.env.DUCKBRAIN_NAMESPACES_PATH = tmpRoot;
  writeFixture();
});

afterAll(() => {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

describe("REST-LIKE-WILDCARD-001: PostgREST `*` wildcard on like/ilike", () => {
  beforeEach(() => {
    invalidateTableRegistry(FIXTURE_NS);
  });

  it("like.*wid* matches rows containing 'wid' (star is the PostgREST wildcard)", async () => {
    const { status, ids } = await idsFor("like.*wid*");
    expect(status).toBe(200);
    expect(ids).toEqual(["w1", "w2"]);
  });

  it("ilike.*WID* matches the same rows case-insensitively", async () => {
    const { status, ids } = await idsFor("ilike.*WID*");
    expect(status).toBe(200);
    expect(ids).toEqual(["w1", "w2", "w4"]);
  });

  it("a bare SQL % pattern keeps working (back-compat)", async () => {
    const { status, ids } = await idsFor("like.%wid%");
    expect(status).toBe(200);
    expect(ids).toEqual(["w1", "w2"]);
    // ...including as a suffix wildcard on the same table.
    const suffix = await idsFor("like.%off");
    expect(suffix.ids).toEqual(["w5"]);
  });

  it("_ stays the single-character wildcard", async () => {
    const one = await idsFor("like.w_d");
    expect(one.ids).toEqual(["w8"]);
    const two = await idsFor("like.w__d");
    expect(two.ids).toEqual(["w9"]);
  });

  it("a literal % is reachable via the documented \\ escape", async () => {
    const { status, ids } = await idsFor("like.*\\%*");
    expect(status).toBe(200);
    expect(ids).toEqual(["w5"]);
  });

  it("a literal * is reachable via the \\ escape (and is not a wildcard there)", async () => {
    const { status, ids } = await idsFor("like.*\\*row");
    expect(status).toBe(200);
    expect(ids).toEqual(["w6"]);
  });

  it("a literal backslash is reachable via \\\\", async () => {
    const { status, ids } = await idsFor("like.*\\\\*");
    expect(status).toBe(200);
    expect(ids).toEqual(["w10"]);
  });

  it("a trailing lone backslash degrades to a literal match, not a 500", async () => {
    const { status, ids } = await idsFor("like.wid\\");
    expect(status).toBe(200);
    expect(ids).toEqual([]);
  });
});
