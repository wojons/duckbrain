/**
 * DOGFOOD-035 coverage arm: the SDK README's createMemory required-field
 * contract cannot silently drift from the server contract.
 *
 * SDK-PARITY-001 (src/sdk/drift.test.ts) pins the generated artefacts
 * (document + client) byte-exact, but the README is hand-written prose that
 * no existing check reads. This pin binds the README's Coverage section to
 * the LIVE generated document: if the server renames or drops a required
 * createMemory field, the required-set assertion fails; if the README loses
 * or rewords the contract (or its minimal working body), the section
 * assertions fail. Both drift directions are covered.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildSpecDocument } from "./generate.js";

const readmePath = join(process.cwd(), "packages", "sdk", "README.md");
const REQUIRED_FIELDS = ["key", "domain", "content"];

function coverageSection(): string {
  const readme = readFileSync(readmePath, "utf8");
  const start = readme.indexOf("## Coverage");
  expect(start, "SDK README must carry a Coverage section").toBeGreaterThanOrEqual(0);
  const next = readme.indexOf("\n## ", start + 1);
  return next === -1 ? readme.slice(start) : readme.slice(start, next);
}

function createMemoryRequiredFields(): string[] {
  const doc = buildSpecDocument() as unknown as {
    paths: Record<
      string,
      Record<
        string,
        {
          requestBody?: {
            content?: Record<string, { schema?: { required?: string[] } }>;
          };
        }
      >
    >;
  };
  const op = doc.paths?.["/api/memories"]?.post;
  expect(op, "POST /api/memories must exist in the generated document").toBeDefined();
  const schema = op?.requestBody?.content?.["application/json"]?.schema;
  expect(schema, "createMemory request schema must be inline JSON").toBeDefined();
  return schema?.required ?? [];
}

describe("DOGFOOD-035 SDK README createMemory contract pin", () => {
  it("server contract still requires exactly key, domain, content", () => {
    expect(createMemoryRequiredFields()).toEqual(REQUIRED_FIELDS);
  });

  it("README Coverage section names the required createMemory contract fields", () => {
    const section = coverageSection();
    expect(section).toContain("createMemory");
    for (const field of REQUIRED_FIELDS) {
      expect(section).toContain(`\`${field}\``);
    }
    // The minimal working body the row documents must stay present and shaped.
    expect(section).toMatch(/createMemory\(\{[\s\S]*key[\s\S]*domain[\s\S]*content[\s\S]*\}\)/);
  });
});
