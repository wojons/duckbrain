/**
 * MEMORY-UPDATE-PARITY-001 — the ONE update core every surface runs.
 *
 * `memory.update` used to be HTTP-only (the PUT handler in
 * src/http/routes/memories.ts inlined recall -> forget-with-tombstone ->
 * remember-with-merged-attributes), so MCP and CLI could only append a second
 * record under the same key. This module extracts that exact mechanism into a
 * shared core and wires all three surfaces to it:
 *
 *   - HTTP:    PUT /api/memories/:id       (src/http/routes/memories.ts)
 *   - MCP:     memory_update tool          (registered in src/mcp/server.ts)
 *   - CLI:     duckbrain update <id>       (src/cli/human.ts updateCommand)
 *
 * Field set is exactly the HTTP PATCH/PUT contract: content mutable,
 * attributes mutable (shallow-merge), key/namespace/domain immutable
 * (attempts to change them are refused with the typed IMMUTABLE_FIELD code).
 * The record id is STABLE across an update (MEMORY-UPDATE-PARITY-001 id
 * semantics: the tombstone and the replacement version share the id, so a
 * caller's handle never changes); principal stamps the author; a placeholder
 * body is refused with the same BLANK_CONTENT code rememberTool enforces.
 */
import { z } from "zod";
import { writeContentViolation } from "../../schema/memory";
import { normalizeAttributes } from "../../utils/serialize";
import { getMcpRequestPrincipal } from "../../cli/http";
import { principalAuthorEmail } from "../../auth/middleware";
import { recallTool } from "./recall";
import { forgetTool } from "./forget";
import { rememberTool } from "./remember";

/** Input contract shared by the MCP tool, the CLI verb and the HTTP route. */
export const UpdateMemoryInputSchema = z.object({
  /** id of the memory version to update (id stays stable across the update). */
  id: z.string().uuid().describe("Memory id to update (unchanged by the update)"),
  /** Replacement body; OMITTED = the existing body is preserved byte-faithfully. */
  content: z
    .string()
    .optional()
    .describe("Replacement content; omitted = existing content preserved"),
  /** Shallow-merged over the existing attributes (existing keys win on omission). */
  attributes: z
    .record(z.string(), z.any())
    .optional()
    .describe("Attributes to shallow-merge over the existing ones"),
  /** Immutable identity fields — accepted ONLY so a change attempt can be
   *  refused with a typed error instead of silently applied. */
  key: z
    .string()
    .optional()
    .describe("Immutable; pass only to verify refusal of key changes"),
  domain: z
    .string()
    .optional()
    .describe("Immutable; pass only to verify refusal of domain changes"),
  namespace: z
    .string()
    .optional()
    .describe("Namespace the memory lives in (immutable; moves are refused)"),
});

export type UpdateMemoryInput = z.infer<typeof UpdateMemoryInputSchema>;

/** The located record shape the core reads from (recall result subset). */
interface FoundMemory {
  id: string;
  key: string;
  domain: string;
  attributes?: Record<string, unknown>;
  embedding_text?: string;
  content?: string;
  namespace?: string;
}

export interface UpdateMemoryResult {
  success: boolean;
  /** Typed failure code: NOT_FOUND | IMMUTABLE_FIELD | VALIDATION_ERROR |
   *  BLANK_CONTENT | WRITE_FAILED */
  code?: string;
  error?: string;
  id?: string;
  key?: string;
  domain?: string;
  content?: string;
  attributes?: Record<string, unknown>;
  author?: string;
  namespace?: string;
  /** True when this write created the namespace (rememberTool passthrough). */
  namespace_autocreated?: boolean;
}

export interface UpdateMemoryContext {
  /** Authenticated principal (HTTP/MCP-over-HTTP); stamps the author and is
   *  passed through to forget/remember so scoped grants are enforced there. */
  principal?: unknown;
}

/**
 * Update a memory record: recall -> forget (tombstone) -> remember (merged
 * attributes, id preserved). This is the exact mechanism the PUT handler ran
 * inline before MEMORY-UPDATE-PARITY-001; it is now the single core shared by
 * the HTTP route, the MCP `memory_update` tool and the CLI `update` verb.
 */
export async function updateMemoryRecord(
  input: UpdateMemoryInput,
  context: UpdateMemoryContext = {},
): Promise<UpdateMemoryResult> {
  const parseResult = UpdateMemoryInputSchema.safeParse(input);
  if (!parseResult.success) {
    return {
      success: false,
      code: "VALIDATION_ERROR",
      error: `Invalid input: ${(parseResult.error as any).issues
        .map((i: any) => i.message)
        .join("; ")}`,
    };
  }
  const { id, content, attributes, key, domain, namespace } = parseResult.data;

  if (content === undefined && attributes === undefined) {
    return {
      success: false,
      code: "VALIDATION_ERROR",
      error: "No update data provided",
    };
  }

  // DB-GAP-058 parity: a supplied non-empty body must be real content. An
  // empty string means "keep the existing body" (same rule as the PUT
  // handler); a whitespace-only/placeholder body is refused with the SAME
  // code rememberTool enforces at its choke point.
  if (typeof content === "string" && content.length > 0) {
    const violation = writeContentViolation({ action: "add", embedding_text: content });
    if (violation) {
      return { success: false, code: "BLANK_CONTENT", error: violation };
    }
  }

  const principal = context.principal ?? getMcpRequestPrincipal();
  const toolContext = principal ? { principal } : {};
  const authorIdentity = principal ? principalAuthorEmail(principal as never) : undefined;

  // Step 1 — locate the record. Try the caller-claimed namespace first, then
  // the active/default resolution, so a wrong `namespace` claim can be
  // refused as IMMUTABLE_FIELD (not a silent cross-namespace overwrite).
  const findResult = await recallTool({
    id,
    limit: 1,
    ...(namespace ? { namespace } : {}),
  } as never);
  let existing = findResult.memories?.[0] as unknown as FoundMemory | undefined;

  if (!existing && namespace) {
    const fallback = await recallTool({ id, limit: 1 } as never);
    existing = fallback.memories?.[0] as unknown as FoundMemory | undefined;
    if (existing) {
      // The id exists, but NOT in the claimed namespace.
      return {
        success: false,
        code: "IMMUTABLE_FIELD",
        error: `namespace is immutable: memory ${id} lives in ${
          existing.namespace ?? "the active namespace"
        }, not ${namespace}`,
      };
    }
  }
  if (!existing) {
    return { success: false, code: "NOT_FOUND", error: `Memory not found: ${id}` };
  }

  // Step 2 — immutability refusals (typed, negative control: a plain
  // overwrite of key/domain can never pass).
  for (const [field, supplied] of [
    ["key", key],
    ["domain", domain],
  ] as const) {
    if (supplied !== undefined && supplied !== existing[field]) {
      return {
        success: false,
        code: "IMMUTABLE_FIELD",
        error: `${field} is immutable: memory ${id} has ${field}=${String(
          existing[field],
        )}`,
      };
    }
  }

  // Step 3 — merge semantics: omitted content preserves the body; supplied
  // content replaces it; attributes shallow-merge over the existing ones.
  const newContent = content || existing.embedding_text || existing.content || "";
  const newAttributes = attributes
    ? { ...existing.attributes, ...normalizeAttributes(attributes) }
    : existing.attributes ?? {};

  // Step 4 — forget (tombstone) then remember (id preserved). The principal
  // stamps the author on both legs; scoped grants are enforced inside the
  // tools via the passed context.
  const forgetResult = await forgetTool(
    {
      id,
      reason: "Updated via memory.update",
      ...(namespace ? { namespace } : {}),
      ...(authorIdentity ? { author: authorIdentity } : {}),
    } as never,
    toolContext as never,
  );
  if (!forgetResult.success) {
    return {
      success: false,
      code: "WRITE_FAILED",
      error: forgetResult.error ?? "Failed to tombstone the previous version",
    };
  }

  const rememberResult = await rememberTool(
    {
      id, // id-stable patching: the replacement version keeps the id
      key: existing.key,
      domain: existing.domain as never,
      attributes: newAttributes,
      embedding_text: newContent,
      content: newContent,
      ...(namespace ? { namespace } : {}),
      ...(authorIdentity ? { author: authorIdentity } : {}),
    } as never,
    toolContext as never,
  );
  if (!rememberResult.success) {
    return {
      success: false,
      code: (rememberResult as { code?: string }).code ?? "WRITE_FAILED",
      error: rememberResult.error ?? "Failed to create the new memory version",
    };
  }

  return {
    success: true,
    id, // unchanged — the caller's handle survives the update
    key: existing.key,
    domain: existing.domain,
    content: newContent,
    attributes: newAttributes,
    author: rememberResult.author,
    namespace: rememberResult.namespace ?? namespace ?? existing.namespace,
    ...(rememberResult.namespace_autocreated
      ? { namespace_autocreated: true as const }
      : {}),
  };
}

/** MCP tool definition: `memory_update` — same core as PUT /api/memories/:id. */
export const updateToolDef = {
  name: "memory_update",
  title: "Update memory",
  description:
    "Update an existing memory in place (id-stable): omitted content preserves the body, supplied content replaces it, attributes shallow-merge. key/domain/namespace are immutable and refused with a typed error. Runs the same core as PUT /api/memories/:id and the CLI `update` verb.",
  inputSchema: UpdateMemoryInputSchema.shape,
  handler: async (input: UpdateMemoryInput, context?: UpdateMemoryContext) =>
    updateMemoryRecord(input, context ?? {}),
};
