/**
 * DDL-EVOLVE-002 — a legacy `--force` redeclare of a POPULATED legacy
 * `tables/<table>.table.json` table with a DIFFERING contract is refused, the
 * same way the schema.json path has refused it since DDL-EVOLVE-001.
 *
 * Arms:
 *   1. declareTable (the core the CLI and MCP call) refuses with
 *      EVOLUTION_REQUIRED and leaves the declaration file byte-identical;
 *      the rows stay readable through the generic REST layer.
 *   2. the HTTP declare route answers 409 EVOLUTION_REQUIRED.
 *   3. a differing contract WITHOUT --force is refused outright (the schema
 *      path's "re-run with --force" wording).
 *   4. an EMPTY legacy table still accepts --force (no rows to strand), and
 *      an identical-contract re-declare stays idempotent (no refusal).
 *
 * Hermetic: DUCKBRAIN_NAMESPACES_PATH points at a temp root. Rows are written
 * through the REAL legacy insert path (insertTableRows), not fixtures.
 */

import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import express, { NextFunction, Request, Response } from "express";
import fs from "fs";
import os from "os";
import path from "path";
import {
  declareTable,
  TableDeclareError,
} from "../../tables/declare";
import { insertTableRows } from "../../tables/operations";
import { invalidateTableRegistry } from "../../schema/table-registry";
import { createTableRoutes } from "./tables";

const NS = "ddlevolve002-legacy";

let root = "";
let nsDir = "";

function legacyDeclFile(table: string): string {
  return path.join(nsDir, "tables", `${table}.table.json`);
}

interface HttpResult {
  status: number;
  body: any;
}

function httpRequest(
  app: express.Express,
  method: string,
  reqPath: string,
  body?: unknown,
): Promise<HttpResult> {
  return new Promise((resolve, reject) => {
    const { createServer } = require("http") as typeof import("http");
    const server = createServer(app);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = address && typeof address !== "string" ? address.port : 0;
      const http = require("http") as typeof import("http");
      const request = http.request(
        {
          hostname: "127.0.0.1",
          port,
          path: reqPath,
          method,
          headers: {
            Host: "localhost",
            ...(body !== undefined
              ? { "Content-Type": "application/json" }
              : {}),
          },
        },
        (res) => {
          let data = "";
          res.on("data", (chunk: Buffer) => {
            data += chunk.toString();
          });
          res.on("end", () => {
            server.close();
            let parsed: unknown = data;
            try {
              parsed = JSON.parse(data);
            } catch {
              // non-JSON response stays raw
            }
            resolve({ status: res.statusCode ?? 0, body: parsed });
          });
        },
      );
      request.on("error", (error: Error) => {
        server.close();
        reject(error);
      });
      if (body !== undefined) request.write(JSON.stringify(body));
      request.end();
    });
  });
}

function makeApp(): express.Express {
  const app = express();
  app.use(express.json());
  app.use(`/api/ns/:ns/tables`, createTableRoutes());
  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    res.status(err.status || 500).json({ error: err.message, code: err.code });
  });
  return app;
}

async function declareLegacy(
  table: string,
  columns: Array<{ name: string; type: string }>,
  force?: boolean,
) {
  return declareTable({
    ns: NS,
    table,
    columns,
    legacy: true,
    ...(force === undefined ? {} : { force }),
  });
}

beforeAll(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "ddlevolve002-legacy-"));
  process.env.DUCKBRAIN_NAMESPACES_PATH = root;
  nsDir = path.join(root, NS);
  fs.mkdirSync(nsDir, { recursive: true });

  // `items`: declared legacy, then POPULATED through the real legacy insert
  // path — the exact state the FAILIF describes.
  await declareLegacy("items", [
    { name: "id", type: "integer" },
    { name: "name", type: "varchar" },
  ]);
  await insertTableRows(NS, "items", [
    { id: 1, name: "one" },
    { id: 2, name: "two" },
  ] as Array<Record<string, unknown>>);

  // `hollow`: declared legacy, never populated.
  await declareLegacy("hollow", [{ name: "id", type: "integer" }]);
});

afterAll(() => {
  fs.rmSync(root, { recursive: true, force: true });
  delete process.env.DUCKBRAIN_NAMESPACES_PATH;
});

afterEach(() => {
  invalidateTableRegistry(NS);
});

describe("DDL-EVOLVE-002: populated legacy --force redeclare with a differing contract", () => {
  it("declareTable (the CLI core) refuses with EVOLUTION_REQUIRED and writes nothing", async () => {
    const before = fs.readFileSync(legacyDeclFile("items"), "utf-8");
    let caught: unknown;
    try {
      await declareLegacy(
        "items",
        [
          { name: "id", type: "integer" },
          { name: "name", type: "varchar" },
          { name: "extra", type: "boolean" },
        ],
        true,
      );
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(TableDeclareError);
    const refusal = caught as TableDeclareError;
    expect(refusal.kind).toBe("refusal");
    expect(refusal.code).toBe("EVOLUTION_REQUIRED");
    expect(refusal.message).toContain("addColumn");
    expect(refusal.message).toContain("retypeColumn");
    expect(refusal.message).toContain("2 data row(s)");
    // The declaration file is byte-identical: nothing was overwritten.
    expect(fs.readFileSync(legacyDeclFile("items"), "utf-8")).toBe(before);
  });

  it("the rows stay readable through the generic REST layer after the refusal", async () => {
    const app = makeApp();
    // A differing-contract force attempt is refused on the route...
    const refused = await httpRequest(
      app,
      "POST",
      `/api/ns/${NS}/tables/items/declare`,
      {
        columns: [{ name: "id", type: "bigint" }],
        legacy: true,
        force: true,
      },
    );
    expect(refused.status).toBe(409);
    expect(refused.body.code).toBe("EVOLUTION_REQUIRED");
    expect(refused.body.error).toContain("retypeColumn");

    // ...and the legacy table still serves its rows with the OLD contract.
    const read = await httpRequest(app, "GET", `/api/ns/${NS}/tables/items`);
    expect(read.status).toBe(200);
    expect(read.body).toEqual([
      { id: 1, name: "one" },
      { id: 2, name: "two" },
    ]);
  });

  it("a differing contract without --force is refused outright", async () => {
    const before = fs.readFileSync(legacyDeclFile("items"), "utf-8");
    let caught: unknown;
    try {
      await declareLegacy("items", [{ name: "id", type: "bigint" }]);
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(TableDeclareError);
    const refusal = caught as TableDeclareError;
    expect(refusal.kind).toBe("refusal");
    expect(refusal.code).toBeUndefined();
    expect(refusal.message).toContain("Re-run with --force");
    expect(fs.readFileSync(legacyDeclFile("items"), "utf-8")).toBe(before);
  });

  it("an EMPTY legacy table still accepts --force with a differing contract", async () => {
    const replaced = await declareLegacy(
      "hollow",
      [
        { name: "id", type: "integer" },
        { name: "note", type: "varchar" },
      ],
      true,
    );
    expect(replaced.format).toBe("legacy");
    expect(replaced.replacedExisting).toBe(true);
    const written = JSON.parse(
      fs.readFileSync(legacyDeclFile("hollow"), "utf-8"),
    ) as { columns: Array<{ name: string }> };
    expect(written.columns.map((c) => c.name)).toEqual(["id", "note"]);
  });

  it("an identical-contract re-declare stays idempotent (no refusal)", async () => {
    const result = await declareLegacy("items", [
      { name: "id", type: "integer" },
      { name: "name", type: "varchar" },
    ]);
    expect(result.format).toBe("legacy");
    expect(result.replacedExisting).toBe(true);
  });
});
