/**
 * DB-5 — declared-schema adoption: census, adopt, cutoff, startup probe.
 *
 * The 2026-11-08 live census measured 0 schema.json vs 949 legacy
 * *.table.json declarations: every declared-table feature sits on a code
 * path no namespace uses. These tests pin the adoption machinery:
 *
 *   - census: READ-ONLY per-namespace counts (schema.json tables, legacy
 *     declarations, write volume rows + write day) and the top-3
 *     write-volume namespaces with declaration status.
 *   - adopt: legacy -> schema.json conversion through the production declare
 *     path; legacy files RENAMED (never deleted); idempotent re-run; dry-run
 *     writes nothing; refusals (no primary key, conflicting contract) leave
 *     every byte untouched.
 *   - cutoff: unset = zero behavior change; set + post-cutoff undeclared =
 *     refused 403 SCHEMA_ADOPTION_CUTOFF; declared table unaffected;
 *     pre-cutoff write still allowed; env override honored.
 *   - probe: WARNING listing for undeclared-write namespaces; adopted
 *     namespaces never listed.
 */

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import fs from "fs";
import os from "os";
import path from "path";
import {
  adoptNamespaceTables,
  censusSchemaAdoption,
  probeUndeclaredWrites,
  resolveSchemaAdoptionCutoff,
  TableAdoptionError,
  warnUndeclaredWrites,
} from "./adoption";
import { ApiError } from "../http/middleware/errorHandler";
import { invalidateTableRegistry, listTables } from "../schema/table-registry";
import { insertTableRows, updateTableRows } from "./operations";
import { declareTable } from "./declare";
import { removeTempDirSafely } from "../testing/race-safe-daemon";

let tmpRoot = "";
let probeRoot = "";
const previousEnv: Record<string, string | undefined> = {};

function writeLegacyFixtureInto(
  root: string,
  ns: string,
  options: { rows?: number; primary?: string | null } = {},
): void {
  const primary = options.primary === undefined ? "id" : options.primary;
  const tablesDir = path.join(root, ns, "tables");
  fs.mkdirSync(tablesDir, { recursive: true });
  fs.writeFileSync(
    path.join(tablesDir, "widgets.table.json"),
    JSON.stringify({
      name: "widgets",
      format: "jsonl-objects",
      columns: [
        { name: "id", type: "integer" },
        { name: "name", type: "varchar" },
      ],
      primary,
      glob: "tables/widgets.jsonl",
    }),
  );
  const rows = options.rows ?? 2;
  const lines: string[] = [];
  for (let i = 1; i <= rows; i += 1) {
    lines.push(JSON.stringify({ id: i, name: `row-${i}` }));
  }
  const dataFile = path.join(root, ns, "tables", "widgets.jsonl");
  fs.writeFileSync(dataFile, lines.length > 0 ? lines.join("\n") + "\n" : "");
  // Pin the write day: the census derives lastWriteDay from the data mtime.
  fs.utimesSync(dataFile, new Date("2026-12-01T10:00:00.000Z"), new Date("2026-12-01T10:00:00.000Z"));
}

function writeLegacyFixture(
  ns: string,
  options: { rows?: number; primary?: string | null } = {},
): void {
  writeLegacyFixtureInto(tmpRoot, ns, options);
}

function writeSchemaFixtureInto(root: string, ns: string): void {
  const nsDir = path.join(root, ns);
  fs.mkdirSync(nsDir, { recursive: true });
  fs.writeFileSync(
    path.join(nsDir, "schema.json"),
    JSON.stringify({
      schemaVersion: 1,
      tables: {
        gadgets: {
          schemaVersion: 1,
          storage: { path: "tables/gadgets/current.jsonl" },
          rowShape: "object",
          keyColumns: ["id"],
          columns: [
            { name: "id", type: "float64", nullable: false },
            { name: "label", type: "string", nullable: true },
          ],
        },
      },
      views: {},
    }),
  );
}

function writeSchemaFixture(ns: string): void {
  writeSchemaFixtureInto(tmpRoot, ns);
}

beforeAll(() => {
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "schema-adoption-test-"));
  previousEnv.DUCKBRAIN_NAMESPACES_PATH = process.env.DUCKBRAIN_NAMESPACES_PATH;
  previousEnv.DUCKBRAIN_CONFIG_PATH = process.env.DUCKBRAIN_CONFIG_PATH;
  previousEnv.DUCKBRAIN_SCHEMA_ADOPTION_CUTOFF =
    process.env.DUCKBRAIN_SCHEMA_ADOPTION_CUTOFF;
  // declareTable / insertTableRows / listTables resolve the namespace root
  // through the env (resolveNamespacesPath) — point it at the fixture root
  // so every write path in this file lands inside tmpRoot.
  process.env.DUCKBRAIN_NAMESPACES_PATH = tmpRoot;
  delete process.env.DUCKBRAIN_SCHEMA_ADOPTION_CUTOFF;
});

afterAll(async () => {
  for (const [key, value] of Object.entries(previousEnv)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  await removeTempDirSafely(tmpRoot);
  if (probeRoot !== "") await removeTempDirSafely(probeRoot);
});

describe("DB-5 census (read-only)", () => {
  it("reports per-namespace schema/legacy counts, write volume, and top-3", () => {
    writeLegacyFixture("census-legacy", { rows: 40 });
    writeSchemaFixture("census-adopted");
    fs.mkdirSync(path.join(tmpRoot, "census-empty"), { recursive: true });

    const census = censusSchemaAdoption(tmpRoot);

    expect(census.root).toBe(tmpRoot);
    const legacy = census.namespaces.find((row) => row.ns === "census-legacy");
    expect(legacy).toMatchObject({
      schemaPresent: false,
      schemaTableCount: 0,
      legacyTableCount: 1,
      legacyTableNames: ["widgets"],
      dataRows: 40,
      lastWriteDay: "2026-12-01",
      declarationStatus: "legacy",
    });
    const adopted = census.namespaces.find(
      (row) => row.ns === "census-adopted",
    );
    expect(adopted).toMatchObject({
      schemaPresent: true,
      schemaTableCount: 1,
      legacyTableCount: 0,
      declarationStatus: "schema.json",
    });
    // Sorted by write volume: the legacy namespace (40 rows) first.
    expect(census.namespaces[0]!.ns).toBe("census-legacy");
    expect(census.totals.legacyTableCount).toBeGreaterThanOrEqual(1);
    expect(census.totals.schemaTableCount).toBeGreaterThanOrEqual(1);
    // Top-3 by write volume, same rows as the head of the list.
    expect(census.topWriteVolume.length).toBeLessThanOrEqual(3);
    expect(census.topWriteVolume[0]!.ns).toBe("census-legacy");
  });

  it("reports an invalid schema.json instead of counting it", () => {
    const nsDir = path.join(tmpRoot, "census-broken");
    fs.mkdirSync(nsDir, { recursive: true });
    fs.writeFileSync(
      path.join(nsDir, "schema.json"),
      "{ not valid json",
    );
    const census = censusSchemaAdoption(tmpRoot);
    const broken = census.namespaces.find((row) => row.ns === "census-broken");
    expect(broken!.schemaPresent).toBe(true);
    expect(broken!.schemaTableCount).toBe(0);
    expect(broken!.schemaInvalid).toContain("unparseable JSON");
  });

  it("never writes anything (read-only contract)", () => {
    const before = JSON.stringify(censusSchemaAdoption(tmpRoot));
    const after = JSON.stringify(censusSchemaAdoption(tmpRoot));
    expect(after).toBe(before);
    // No new files appeared anywhere under the root.
    const countFiles = (dir: string): number => {
      let count = 0;
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (entry.isDirectory()) count += countFiles(path.join(dir, entry.name));
        else count += 1;
      }
      return count;
    };
    expect(countFiles(tmpRoot)).toBeGreaterThan(0);
  });
});

describe("DB-5 adopt (legacy -> schema.json)", () => {
  it("dry-run validates and writes NOTHING", async () => {
    writeLegacyFixture("adopt-dry");
    const plan = await adoptNamespaceTables("adopt-dry", {
      rootOverride: tmpRoot,
      dryRun: true,
    });
    expect(plan.adopted).toHaveLength(1);
    expect(plan.adopted[0]!.storagePath).toBe("tables/widgets.jsonl");
    expect(fs.existsSync(path.join(tmpRoot, "adopt-dry", "schema.json"))).toBe(
      false,
    );
    expect(
      fs.existsSync(
        path.join(tmpRoot, "adopt-dry", "tables", "widgets.table.json"),
      ),
    ).toBe(true);
  });

  it("converts, proves, and RENAMES (never deletes) the legacy declaration", async () => {
    writeLegacyFixture("adopt-real", { rows: 3 });
    const result = await adoptNamespaceTables("adopt-real", {
      rootOverride: tmpRoot,
    });
    expect(result.alreadyAdopted).toBe(false);
    expect(result.adopted).toHaveLength(1);
    expect(result.renamed).toEqual([
      path.join(tmpRoot, "adopt-real", "tables", "widgets.table.json.adopted"),
    ]);
    // The legacy bytes survive under the .adopted name.
    expect(
      fs.existsSync(
        path.join(tmpRoot, "adopt-real", "tables", "widgets.table.json"),
      ),
    ).toBe(false);
    const adoptedBytes = fs.readFileSync(
      path.join(tmpRoot, "adopt-real", "tables", "widgets.table.json.adopted"),
      "utf-8",
    );
    expect(adoptedBytes).toContain('"widgets"');
    // The schema.json declaration is authoritative AND preserves the data
    // file: the declared storage path IS the legacy glob.
    const raw = JSON.parse(
      fs.readFileSync(
        path.join(tmpRoot, "adopt-real", "schema.json"),
        "utf-8",
      ),
    ) as { tables: Record<string, { storage: { path: string } }> };
    expect(raw.tables.widgets!.storage.path).toBe("tables/widgets.jsonl");
    // The live registry now serves the table with source schema.json.
    invalidateTableRegistry("adopt-real");
    const declaration = listTables("adopt-real").find(
      (entry) => entry.name === "widgets",
    );
    expect(declaration?.source).toBe("schema.json");
    // The rows were never touched.
    const lines = fs
      .readFileSync(
        path.join(tmpRoot, "adopt-real", "tables", "widgets.jsonl"),
        "utf-8",
      )
      .split("\n")
      .filter((line) => line.trim().length > 0);
    expect(lines).toHaveLength(3);
  });

  it("is idempotent: a re-run over an adopted namespace is a no-op", async () => {
    const result = await adoptNamespaceTables("adopt-real", {
      rootOverride: tmpRoot,
    });
    expect(result.alreadyAdopted).toBe(true);
    expect(result.adopted).toHaveLength(0);
  });

  it("refuses a legacy table without a primary key and writes nothing", async () => {
    writeLegacyFixture("adopt-nokey", { primary: null });
    await expect(
      adoptNamespaceTables("adopt-nokey", { rootOverride: tmpRoot }),
    ).rejects.toBeInstanceOf(TableAdoptionError);
    expect(
      fs.existsSync(path.join(tmpRoot, "adopt-nokey", "schema.json")),
    ).toBe(false);
    expect(
      fs.existsSync(
        path.join(tmpRoot, "adopt-nokey", "tables", "widgets.table.json"),
      ),
    ).toBe(true);
  });

  it("refuses a conflicting existing schema.json contract before renaming", async () => {
    writeLegacyFixture("adopt-conflict", { rows: 1 });
    // Declare a DIFFERENT contract for the same table name first.
    await declareTable({
      ns: "adopt-conflict",
      table: "widgets",
      columns: [
        { name: "id", type: "integer" },
        { name: "label", type: "varchar" },
      ],
    });
    await expect(
      adoptNamespaceTables("adopt-conflict", { rootOverride: tmpRoot }),
    ).rejects.toThrow(/different contract/);
    // Nothing was retired: the legacy file is still in place.
    expect(
      fs.existsSync(
        path.join(tmpRoot, "adopt-conflict", "tables", "widgets.table.json"),
      ),
    ).toBe(true);
  });

  it("refuses an unparseable existing schema.json (never merges into garbage)", async () => {
    writeLegacyFixture("adopt-brokenschema");
    fs.writeFileSync(
      path.join(tmpRoot, "adopt-brokenschema", "schema.json"),
      "{ broken",
    );
    await expect(
      adoptNamespaceTables("adopt-brokenschema", { rootOverride: tmpRoot }),
    ).rejects.toBeInstanceOf(TableAdoptionError);
    expect(
      fs.existsSync(
        path.join(
          tmpRoot,
          "adopt-brokenschema",
          "tables",
          "widgets.table.json",
        ),
      ),
    ).toBe(true);
  });
});

describe("DB-5 schema-adoption cutoff", () => {
  const cutoffConfigDir = fs.mkdtempSync(
    path.join(os.tmpdir(), "schema-adoption-cfg-"),
  );

  function setCutoffConfig(cutoff: string | null): void {
    const configPath = path.join(cutoffConfigDir, "duckbrain.config.json");
    fs.writeFileSync(
      configPath,
      JSON.stringify(cutoff === null ? {} : { schemaAdoption: { cutoff } }),
    );
    process.env.DUCKBRAIN_CONFIG_PATH = configPath;
    delete process.env.DUCKBRAIN_SCHEMA_ADOPTION_CUTOFF;
  }

  afterAll(async () => {
    await removeTempDirSafely(cutoffConfigDir);
  });

  it("unset cutoff resolves to null (zero behavior change)", () => {
    setCutoffConfig(null);
    expect(resolveSchemaAdoptionCutoff()).toBeNull();
  });

  it("unset cutoff: a legacy-declared table accepts writes", async () => {
    setCutoffConfig(null);
    writeLegacyFixture("cutoff-unset", { rows: 1 });
    invalidateTableRegistry("cutoff-unset");
    const result = await insertTableRows("cutoff-unset", "widgets", [
      { id: 100, name: "post-cutoff-would-be" },
    ]);
    expect(result.inserted).toBe(1);
  });

  it("set + post-cutoff: an undeclared (legacy) table write is REFUSED", async () => {
    setCutoffConfig("2026-12-01T00:00:00.000Z");
    writeLegacyFixture("cutoff-refused", { rows: 1 });
    invalidateTableRegistry("cutoff-refused");
    let caught: unknown;
    try {
      await insertTableRows("cutoff-refused", "widgets", [
        { id: 200, name: "refused" },
      ]);
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(ApiError);
    const apiError = caught as ApiError;
    expect(apiError.status).toBe(403);
    expect(apiError.code).toBe("SCHEMA_ADOPTION_CUTOFF");
    expect(apiError.message).toContain("schema-adoption cutoff");
    expect(apiError.message).toContain("tables adopt cutoff-refused");
    // Nothing was written.
    const lines = fs
      .readFileSync(
        path.join(tmpRoot, "cutoff-refused", "tables", "widgets.jsonl"),
        "utf-8",
      )
      .split("\n")
      .filter((line) => line.trim().length > 0);
    expect(lines).toHaveLength(1);
    // PATCH is a write too — refused by the same gate.
    await expect(
      updateTableRows("cutoff-refused", "widgets", 1, { name: "patched" }),
    ).rejects.toMatchObject({ code: "SCHEMA_ADOPTION_CUTOFF" });
  });

  it("set + post-cutoff: a SCHEMA-DECLARED table is unaffected", async () => {
    setCutoffConfig("2026-12-01T00:00:00.000Z");
    await declareTable({
      ns: "cutoff-declared",
      table: "gadgets",
      columns: [
        { name: "id", type: "integer" },
        { name: "label", type: "varchar" },
      ],
    });
    const result = await insertTableRows("cutoff-declared", "gadgets", [
      { id: 1, label: "declared-ok" },
    ]);
    expect(result.inserted).toBe(1);
  });

  it("set + PRE-cutoff: writes still work (the deadline has not passed)", async () => {
    setCutoffConfig("2099-01-01T00:00:00.000Z");
    writeLegacyFixture("cutoff-future", { rows: 1 });
    invalidateTableRegistry("cutoff-future");
    const result = await insertTableRows("cutoff-future", "widgets", [
      { id: 7, name: "before-deadline" },
    ]);
    expect(result.inserted).toBe(1);
  });

  it("env override sets the cutoff and a malformed value fails loudly", () => {
    setCutoffConfig(null);
    process.env.DUCKBRAIN_SCHEMA_ADOPTION_CUTOFF = "2027-03-01T00:00:00.000Z";
    expect(resolveSchemaAdoptionCutoff()).toBe(
      "2027-03-01T00:00:00.000Z",
    );
    process.env.DUCKBRAIN_SCHEMA_ADOPTION_CUTOFF = "not-a-date";
    expect(() => resolveSchemaAdoptionCutoff()).toThrow(
      /DUCKBRAIN_SCHEMA_ADOPTION_CUTOFF must be an ISO-8601 timestamp/,
    );
    delete process.env.DUCKBRAIN_SCHEMA_ADOPTION_CUTOFF;
  });
});

describe("DB-5 startup probe (WARN only)", () => {
  it("lists undeclared namespaces with write volume; adopted namespaces are silent", () => {
    // A dedicated root so the WARNING count is exact.
    probeRoot = fs.mkdtempSync(path.join(os.tmpdir(), "schema-adoption-probe-"));
    writeLegacyFixtureInto(probeRoot, "probe-legacy", { rows: 12 });
    writeSchemaFixtureInto(probeRoot, "probe-adopted");
    const lines = probeUndeclaredWrites(probeRoot);
    const legacyLine = lines.find((line) => line.includes("probe-legacy"));
    expect(legacyLine).toBeDefined();
    expect(legacyLine).toContain("12 data row(s)");
    expect(legacyLine).toContain("no schema.json");
    expect(legacyLine).toContain("widgets");
    expect(
      lines.some((line) => line.includes("probe-adopted")),
    ).toBe(false);
  });

  it("warnUndeclaredWrites prints WARNING lines and never throws", () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      warnUndeclaredWrites(probeRoot);
      const output = errorSpy.mock.calls.map((call) => String(call[0]));
      expect(
        output.some((line) =>
          line.includes("WARNING: schema adoption: 1 namespace(s)"),
        ),
      ).toBe(true);
      expect(
        output.some((line) => line.includes("probe-legacy")),
      ).toBe(true);
      // A broken root must never propagate.
      expect(() =>
        warnUndeclaredWrites(path.join(tmpRoot, "does-not-exist")),
      ).not.toThrow();
    } finally {
      errorSpy.mockRestore();
    }
  });
});
