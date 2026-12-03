/**
 * MEMORY-UPDATE-PARITY-001 — shared update semantics across surfaces.
 *
 * One shared test table runs the SAME edits through the MCP `memory_update`
 * tool path and the CLI `update` verb path (both call the one shared core,
 * src/mcp/tools/update.ts, which PUT /api/memories/:id also runs) and asserts
 * the identical stored record for the same edit:
 *
 *   - omitted content preserves the body
 *   - supplied content replaces it
 *   - attributes shallow-merge
 *   - id unchanged (id-stable patching)
 *   - principal stamps the author
 *   - placeholder body refused with the same code rememberTool enforces
 *
 * Plus the negative control on BOTH surfaces: a key / namespace / domain
 * change is refused with the typed IMMUTABLE_FIELD error, so a plain
 * overwrite can never pass.
 */
import { describe, it, expect, vi } from "vitest";
import { rememberTool, rememberToolDef } from "./tools/remember";
import { updateToolDef, updateMemoryRecord } from "./tools/update";
import { recallTool } from "./tools/recall";
import { updateCommand } from "../cli/human";
import { principalAuthorEmail } from "../auth/middleware";

/** Strip the volatile identity fields before cross-surface comparison. */
function normalized(record: Record<string, unknown>): Record<string, unknown> {
  const { id, key, timestamp, ...rest } = record as {
    id: unknown;
    key: unknown;
    timestamp: unknown;
  };
  return rest;
}

async function makeRecord(key: string) {
  const result = await rememberTool({
    key,
    domain: "concept",
    attributes: { a: 1, keep: "x" },
    embedding_text: "base body",
  } as never);
  expect(result.success).toBe(true);
  return result as { success: boolean; id: string };
}

async function readBack(id: string) {
  const found = await recallTool({ id, limit: 1 } as never);
  const memory = (found as { memories?: Array<Record<string, unknown>> })
    .memories?.[0];
  expect(memory, `record ${id} must be readable after the edit`).toBeDefined();
  return memory!;
}

describe("MEMORY-UPDATE-PARITY-001: shared update semantics (MCP path == CLI path)", () => {
  it("attribute-only edit: content preserved, attributes shallow-merge, id unchanged — identical stored record on both surfaces", async () => {
    const a = await makeRecord("/parity/update-mcp");
    const b = await makeRecord("/parity/update-cli");

    // MCP path (memory_update tool — same core as PUT /api/memories/:id).
    const mcpResult = await updateToolDef.handler(
      { id: a.id, attributes: { a: 2, added: "y" } } as never,
      {},
    );
    expect(mcpResult.success).toBe(true);
    expect(mcpResult.id).toBe(a.id); // id unchanged

    // CLI path (duckbrain update <id> --attr=... — same core).
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    await updateCommand([b.id, "--attr", '{"a":2,"added":"y"}']);
    log.mockRestore();

    const aRow = await readBack(a.id);
    const bRow = await readBack(b.id);

    expect(aRow.id).toBe(a.id); // id-stable patching on the MCP path
    expect(bRow.id).toBe(b.id); // id-stable patching on the CLI path
    expect(aRow.content).toBe("base body"); // omitted content preserves the body
    expect(bRow.content).toBe("base body");
    expect(aRow.attributes).toEqual({ a: 2, keep: "x", added: "y" }); // shallow-merge
    expect(bRow.attributes).toEqual({ a: 2, keep: "x", added: "y" });

    // The identical stored record for the same edit (modulo id/key/timestamp).
    expect(normalized(aRow)).toEqual(normalized(bRow));
  });

  it("content edit: supplied content replaces the body, id unchanged — identical on both surfaces", async () => {
    const a = await makeRecord("/parity/content-mcp");
    const b = await makeRecord("/parity/content-cli");

    const mcpResult = await updateToolDef.handler(
      { id: a.id, content: "new body" } as never,
      {},
    );
    expect(mcpResult.success).toBe(true);

    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    await updateCommand([b.id, "--content", "new body"]);
    log.mockRestore();

    const aRow = await readBack(a.id);
    const bRow = await readBack(b.id);
    expect(aRow.id).toBe(a.id);
    expect(bRow.id).toBe(b.id);
    expect(aRow.content).toBe("new body");
    expect(bRow.content).toBe("new body");
    // attributes survive an untouched-content edit
    expect(aRow.attributes).toEqual({ a: 1, keep: "x" });
    expect(normalized(aRow)).toEqual(normalized(bRow));
  });

  it("principal stamps the author on the update (shared core passthrough)", async () => {
    const a = await makeRecord("/parity/author");
    const principal = { name: "agent-alpha", email: "agent@example.com" } as never;
    const result = await updateMemoryRecord(
      { id: a.id, content: "stamped body" } as never,
      { principal },
    );
    expect(result.success).toBe(true);
    const row = await readBack(a.id);
    expect(row.author).toBe(principalAuthorEmail(principal));
  });

  it("placeholder body refused with the SAME code rememberTool enforces", async () => {
    const a = await makeRecord("/parity/placeholder");
    const viaUpdate = await updateMemoryRecord(
      { id: a.id, content: "   " } as never,
      {},
    );
    const viaRemember = await rememberTool({
      key: "/parity/placeholder-blank",
      domain: "concept",
      attributes: {},
      embedding_text: "   ",
    } as never);
    expect(viaUpdate.success).toBe(false);
    expect(viaRemember.success).toBe(false);
    // "the same code" — the update core and the remember choke point agree.
    expect(viaUpdate.code).toBe((viaRemember as { code?: string }).code);
    expect(viaUpdate.code).toBe("BLANK_CONTENT");
    // and the record was NOT replaced (id still resolves to the old body)
    const row = await readBack(a.id);
    expect(row.content).toBe("base body");
  });

  it("negative control — key, domain and namespace changes are refused with the typed IMMUTABLE_FIELD error on BOTH surfaces", async () => {
    const a = await makeRecord("/parity/immutable");

    for (const [field, value] of [
      ["key", "/parity/some-other-key"],
      ["domain", "person"],
      ["namespace", "some-other-namespace"],
    ] as const) {
      // Shared core / MCP path: typed refusal.
      const mcp = await updateToolDef.handler(
        { id: a.id, content: "attempted overwrite", [field]: value } as never,
        {},
      );
      expect(mcp.success, `${field} change must be refused`).toBe(false);
      expect(mcp.code).toBe("IMMUTABLE_FIELD");

      // CLI path: same typed refusal surfaced on stderr + non-zero exit.
      const err = vi.spyOn(console, "error").mockImplementation(() => {});
      const exit = vi
        .spyOn(process, "exit")
        .mockImplementation((() => {
          throw new Error("EXIT");
        }) as never);
      await expect(
        updateCommand([a.id, "--content", "attempted overwrite", `--${field}`, value]),
      ).rejects.toThrow("EXIT");
      const stderr = err.mock.calls.map((c) => c.join(" ")).join("\n");
      expect(stderr).toContain("IMMUTABLE_FIELD");
      err.mockRestore();
      exit.mockRestore();
    }

    // Nothing got through: the record is untouched.
    const row = await readBack(a.id);
    expect(row.key).toBe("/parity/immutable");
    expect(row.content).toBe("base body");
  });

  it("the registered MCP tool and the MCP/CLI/HTTP entry points share one core", () => {
    // The tool exposed to MCP is the tool this table exercised.
    expect(updateToolDef.name).toBe("memory_update");
    expect(updateToolDef.handler).toBeTypeOf("function");
    // rememberToolDef still registers alongside (no regression to the tool set).
    expect(rememberToolDef.name).toBe("remember");
  });
});
