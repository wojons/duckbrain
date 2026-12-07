/**
 * DuckBrain MCP Server
 *
 * Main MCP server with stdio transport.
 * Registers all tools: remember, recall, list_keys, forget
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { safeJsonStringify } from "../utils/serialize";
import { readVersion } from "../utils/version";
import { z } from "zod";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { closeAllConnections } from "../duckdb/connection.js";
import { recallTool, recallToolMetadata } from "./tools/recall";
import { listKeysTool, listKeysToolMetadata } from "./tools/list_keys";
import { rememberToolDef } from "./tools/remember";
import { updateToolDef } from "./tools/update";
import { forgetToolDef } from "./tools/forget";
import { squashToolDef, compactionStatsToolDef } from "./tools/squash";
import { tableToolDefs } from "./tools/tables";
// AUTH-TOKEN-MINT-001: token administration tools (mint/list/revoke).
import { tokenToolDefs } from "./tools/token";
// MCP-OPS-S3-TOOLS-001: the S3 durability + operations plane (status, sync,
// ghost list/clear, namespace prune, consolidate) over the same cores the
// HTTP routes call.
import { operationsToolDefs } from "./tools/ops";
import { searchTool, searchToolMetadata } from "./tools/search";
import {
  enforceNamespaceScope,
  resolveNamespaceName,
} from "./tools/shared";
import {
  createNamespaceTool,
  listNamespacesTool,
  switchNamespaceTool,
  deleteNamespaceTool,
  CreateNamespaceInputSchema,
  ListNamespacesInputSchema,
  SwitchNamespaceInputSchema,
  DeleteNamespaceInputSchema,
} from "./tools/namespace";
import {
  serverStatusTool,
  ServerStatusInputSchema,
  serverHttpStartTool,
  ServerHttpStartInputSchema,
} from "./tools/server";
import {
  listProfilesToolDef,
  createProfileToolDef,
  updateProfileToolDef,
  selectProfilesToolDef,
} from "./tools/profiles";
import { filterToolsList } from "./profiles";
import path from "path";
import { CustomRuntimeManager, jsonSchemaToZodShape } from "./custom-runtime";
import { registerCustomTools, customToolCallResult } from "./tools/custom-tool";
import type { CustomToolFailure, CustomToolResult } from "./custom-runtime";
import { resolveDuckbrainRoot, getConfig } from "../config/index";

/**
 * MCP Server instance
 */
export const server = new McpServer({
  name: "duckbrain",
  version: readVersion(),
});

/**
 * Wrap a tool handler to convert output to MCP format
 *
 * DOGFOOD-002 (b): tool handlers return error payloads as ordinary objects
 * ({error: "..."}) — without isError, MCP clients cannot distinguish "no
 * results" from "failed". Any result object with a truthy `error` field (or
 * a thrown exception) is surfaced as isError:true while keeping the text
 * payload so the error message stays visible to the agent.
 */
export function wrapHandler<T>(handler: (input: any) => Promise<T>) {
  return async (args: any) => {
    try {
      const result = await handler(args);
      // Convert result to MCP format
      const isError =
        typeof result === "object" &&
        result !== null &&
        "error" in result &&
        Boolean((result as { error?: unknown }).error);
      return {
        content: [
          {
            type: "text" as const,
            text: safeJsonStringify(result, 2),
          },
        ],
        ...(isError ? { isError: true as const } : {}),
      };
    } catch (error) {
      console.error("[MCP Handler Error]", error);
      return {
        content: [
          {
            type: "text" as const,
            text: `Error: ${error instanceof Error ? error.message : "Unknown error"}`,
          },
        ],
        isError: true as const,
      };
    }
  };
}

/**
 * Register all tools with the MCP server
 */
export function registerTools(): void {
  server.registerTool(
    recallToolMetadata.name,
    {
      title: recallToolMetadata.title,
      description: recallToolMetadata.description,
      inputSchema: recallToolMetadata.inputSchema,
    },
    wrapHandler(recallTool),
  );

  server.registerTool(
    rememberToolDef.name,
    {
      title: rememberToolDef.title,
      description: rememberToolDef.description,
      inputSchema: rememberToolDef.inputSchema,
    },
    wrapHandler(rememberToolDef.handler),
  );

  // MEMORY-UPDATE-PARITY-001: memory.update parity — same core as
  // PUT /api/memories/:id and the CLI `update` verb.
  server.registerTool(
    updateToolDef.name,
    {
      title: updateToolDef.title,
      description: updateToolDef.description,
      inputSchema: updateToolDef.inputSchema,
    },
    wrapHandler(updateToolDef.handler),
  );

  server.registerTool(
    listKeysToolMetadata.name,
    {
      title: listKeysToolMetadata.title,
      description: listKeysToolMetadata.description,
      inputSchema: listKeysToolMetadata.inputSchema,
    },
    wrapHandler(listKeysTool),
  );

  server.registerTool(
    forgetToolDef.name,
    {
      title: forgetToolDef.title,
      description: forgetToolDef.description,
      inputSchema: forgetToolDef.inputSchema,
    },
    wrapHandler(forgetToolDef.handler),
  );

  server.registerTool(
    squashToolDef.name,
    {
      title: squashToolDef.title,
      description: squashToolDef.description,
      inputSchema: squashToolDef.inputSchema,
    },
    wrapHandler(squashToolDef.handler),
  );

  server.registerTool(
    compactionStatsToolDef.name,
    {
      title: compactionStatsToolDef.title,
      description: compactionStatsToolDef.description,
      inputSchema: compactionStatsToolDef.inputSchema,
    },
    wrapHandler(compactionStatsToolDef.handler),
  );

  server.registerTool(
    "create_namespace",
    {
      title: "Create Namespace",
      description: "Create a new memory namespace (separate git repo)",
      inputSchema: CreateNamespaceInputSchema,
    },
    wrapHandler(createNamespaceTool),
  );

  server.registerTool(
    "list_namespaces",
    {
      title: "List Namespaces",
      description: "List all available namespaces",
      inputSchema: ListNamespacesInputSchema,
    },
    wrapHandler(listNamespacesTool),
  );

  server.registerTool(
    "switch_namespace",
    {
      title: "Switch Namespace",
      description: "Switch to a different namespace",
      inputSchema: SwitchNamespaceInputSchema,
    },
    wrapHandler(switchNamespaceTool),
  );

  server.registerTool(
    "delete_namespace",
    {
      title: "Delete Namespace",
      description: "Delete a namespace (requires confirmation)",
      inputSchema: DeleteNamespaceInputSchema,
    },
    wrapHandler(deleteNamespaceTool),
  );

  server.registerTool(
    "server_status",
    {
      title: "Server Status",
      description:
        "Check whether the DuckBrain HTTP server is listening (TCP port and/or Unix socket), report PID and MCP-over-HTTP endpoints",
      inputSchema: ServerStatusInputSchema,
    },
    wrapHandler(serverStatusTool),
  );

  server.registerTool(
    "server_http_start",
    {
      title: "Start HTTP Server",
      description:
        "Trigger the DuckBrain HTTP server to start as a detached background process if not already running. Supports TCP port, Unix socket, socket permissions and group. Use to enable MCP-over-HTTP.",
      inputSchema: ServerHttpStartInputSchema,
    },
    wrapHandler(serverHttpStartTool),
  );

  // SURFACE-MCP-DATA-001: the data plane. Before this block an agent could
  // only remember/recall/forget — no declared-table CRUD, no table
  // declaration, no keyword search, no SQL. Every handler below is a thin
  // adapter over the SAME implementation the CLI and HTTP routes call
  // (src/tables/operations.ts, src/tables/declare.ts, src/duckdb/query-surface.ts,
  // src/mcp/tools/search.ts), with the same grant checks and refusal text.
  for (const def of tableToolDefs) {
    server.registerTool(
      def.name,
      {
        title: def.title,
        description: def.description,
        inputSchema: def.inputSchema,
      },
      wrapHandler(def.handler as (input: any) => Promise<any>),
    );
  }

  // AUTH-TOKEN-MINT-001: token administration (admin-only; refusals are
  // audited with the same `role` reason the REST gate uses).
  for (const def of tokenToolDefs) {
    server.registerTool(
      def.name,
      {
        title: def.title,
        description: def.description,
        inputSchema: def.inputSchema,
      },
      wrapHandler(def.handler as (input: any) => Promise<any>),
    );
  }

  // MCP-OPS-S3-TOOLS-001: S3 durability and operations verbs. Like the token
  // block above, every handler is a thin adapter over the core the HTTP route
  // calls (squash is hardened in place; these close the rest of the compaction
  // runbook). Registration is what makes the surface reachable — the handlers
  // themselves carry the namespace-grant + role + dry-run/confirm gates.
  for (const def of operationsToolDefs) {
    server.registerTool(
      def.name,
      {
        title: def.title,
        description: def.description,
        inputSchema: def.inputSchema,
      },
      wrapHandler(def.handler as (input: any) => Promise<any>),
    );
  }

  // RETR-001 keyword search had a metadata def but was never registered, so
  // the MCP surface lacked the offline keyword path entirely. Registration
  // adds the namespace/table-independent grant check the REST route performs
  // (a scoped token may not search a namespace outside its grant).
  server.registerTool(
    searchToolMetadata.name,
    {
      title: searchToolMetadata.title,
      description: searchToolMetadata.description,
      inputSchema: searchToolMetadata.inputSchema,
    },
    wrapHandler(async (args: any) => {
      const allNamespaces = args?.allNamespaces === true;
      const namespace = resolveNamespaceName(args?.namespace);
      const scoped = enforceNamespaceScope(undefined, namespace, {
        allNamespaces,
      });
      if (scoped) return { ...scoped };
      return searchTool(args);
    }),
  );

  // MCP-CUSTOM-RUNTIME-001: integrator-declared custom tools become
  // first-class MCP tools. A bad customTools config never blocks the
  // built-ins — every refusal is reported and the surface stays up.
  const customManager = getCustomRuntimeManager();
  if (customManager !== undefined) {
    registerCustomToolsOnServer(customManager);
  }

  // MCP-CONNECTION-PROFILES-001: profile management tools. Visibility-only
  // surfaces — they never grant, revoke, or broaden authority (see
  // src/mcp/profiles.ts for the composition contract and the hard boundary).
  const profileTools: Array<{
    name: string;
    title: string;
    description: string;
    inputSchema: z.ZodTypeAny;
    handler: (input: any) => Promise<any>;
  }> = [
    listProfilesToolDef,
    createProfileToolDef,
    updateProfileToolDef,
    selectProfilesToolDef,
  ];
  for (const def of profileTools) {
    server.registerTool(
      def.name,
      {
        title: def.title,
        description: def.description,
        inputSchema: def.inputSchema,
      },
      wrapHandler(def.handler),
    );
  }
}

/**
 * MCP-CUSTOM-RUNTIME-001: the custom runtime manager for this process.
 *
 * Built once from the resolved config (test seam: `setCustomRuntimeManager`);
 * `undefined` when the config carries no `customTools` block or the block is
 * disabled — the custom surface is then simply absent from tools/list.
 */
let customRuntimeManager: CustomRuntimeManager | undefined;

/** Test/embedder seam: install or clear the process-wide manager. */
export function setCustomRuntimeManager(
  manager: CustomRuntimeManager | undefined,
): void {
  customRuntimeManager = manager;
}

function getCustomRuntimeManager(): CustomRuntimeManager | undefined {
  if (customRuntimeManager !== undefined) return customRuntimeManager;
  const config = getConfig(resolveDuckbrainRoot());
  const block = (config as { customTools?: { enabled?: boolean } }).customTools;
  if (!block?.enabled) return undefined;
  customRuntimeManager = new CustomRuntimeManager(
    config,
    resolveDuckbrainRoot(),
  );
  return customRuntimeManager;
}

/**
 * Wire the manager's tools onto the MCP server: one registerTool per valid
 * declaration, executing directly through the sandbox on tools/call.
 */
function registerCustomToolsOnServer(manager: CustomRuntimeManager): void {
  registerCustomTools(
    manager,
    (name, config, handler) => {
      // The declared JSON Schema becomes the tool's transport-level
      // inputSchema (via zod): tools/list shows the integrator's contract
      // and the SDK rejects malformed args before the handler runs. The
      // runtime re-validates the same schema at execution time.
      server.registerTool(
        name,
        {
          description: config.description,
          _meta: config._meta,
          inputSchema: jsonSchemaToZodShape(config.inputSchema),
        },
        async (args: Record<string, unknown>) => {
          const outcome = (await handler(args)) as
            CustomToolResult | CustomToolFailure;
          return customToolCallResult(outcome) as {
            content: Array<{ type: "text"; text: string }>;
            isError?: boolean;
          };
        },
      );
    },
    new Set([
      recallToolMetadata.name,
      rememberToolDef.name,
      listKeysToolMetadata.name,
      forgetToolDef.name,
      squashToolDef.name,
      compactionStatsToolDef.name,
      "create_namespace",
      "list_namespaces",
      "switch_namespace",
      "delete_namespace",
      "server_status",
      "server_http_start",
      // AUTH-TOKEN-MINT-001: a custom tool must never shadow token admin.
      "token_create",
      "token_list",
      "token_revoke",
      // MCP-OPS-S3-TOOLS-001: nor a maintenance/S3 verb.
      "s3_status",
      "s3_sync",
      "s3_ghosts",
      "namespaces_prune",
      "consolidate",
    ]),
  );
}

/**
 * Start the MCP server with stdio transport
 */

/**
 * MCP-CONNECTION-PROFILES-001: filter tools/list by the ACTIVE profile
 * selection (visibility only).
 *
 * Installed AFTER registerTools() so the SDK's own handlers exist; the SDK's
 * setRequestHandler contract explicitly replaces the previous handler for a
 * method, and we wrap the replaced one rather than reimplementing schema
 * conversion. Dispatch also stays inside Protocol._requestHandlers (the
 * Map the JSON-RPC layer looks handlers up in), so a handler that reaches
 * in and replaces ours still sees its replacement called through this
 * wrapper.
 *
 * HARD BOUNDARY: this touches tools/list ONLY. tools/call is untouched —
 * hidden-but-authorized tools keep the existing authorization contract, and
 * a profile can never make an unauthorized call succeed.
 */
let profilesListInterceptionInstalled = false;

/**
 * DOGFOOD-037: machine-readable invalid-arguments contract for tools/call.
 *
 * The MCP SDK (1.32.2) validates arguments against the registered zod schema
 * before the handler runs and, on failure, converts its McpError(-32602) into
 * `{ content: [{type:"text", text: "MCP error -32602: ..."}], isError: true }`
 * — a success-shaped RESULT whose text is protocol-error prose. A machine
 * client JSON.parse()ing the content gets a SyntaxError and cannot classify
 * the failure. This interception (same seam as the profiles tools/list
 * filter) validates the arguments against the tool's own registered schema
 * first; on rejection it returns an isError result whose content text is a
 * parseable JSON object with a stable code:
 *
 *   { "error": "invalid_arguments", "code": "INVALID_ARGUMENTS",
 *     "tool": "<name>", "issues": [{ "path": "...", "message": "..." }] }
 *
 * Anything that parses clean (and every tool without a schema, or an unknown
 * tool name) delegates to the SDK's unchanged handler — valid calls keep the
 * exact legacy behavior. Installed AFTER registerTools(), like the profiles
 * filter; idempotent.
 */
export const INVALID_ARGUMENTS_CODE = "INVALID_ARGUMENTS";

let invalidArgsInterceptionInstalled = false;
export function installInvalidArgsErrorContract(): void {
  if (invalidArgsInterceptionInstalled) return;
  const protocol = (server as unknown as { server: ProtocolLike }).server;
  const existing = protocol._requestHandlers.get("tools/call");
  if (!existing) {
    throw new Error(
      "installInvalidArgsErrorContract: no tools/call handler found — call registerTools() first",
    );
  }
  type RegisteredToolLike = {
    inputSchema?: unknown;
    enabled?: boolean;
  };
  // `_registeredTools` lives on the McpServer instance itself (the inner
  // Protocol only carries `_requestHandlers` — that is why the tools/call
  // handler lookup above goes through `.server` and this map does not).
  const registeredTools = (
    server as unknown as { _registeredTools: Record<string, RegisteredToolLike> }
  )._registeredTools;

  protocol._requestHandlers.set("tools/call", async (request: unknown) => {
    const req = request as {
      params?: { name?: string; arguments?: Record<string, unknown> };
    };
    const toolName = req.params?.name;
    const tool = toolName !== undefined ? registeredTools[toolName] : undefined;
    const schema = tool?.inputSchema;
    const parseable =
      tool?.enabled !== false &&
      !!schema &&
      typeof (schema as { safeParse?: unknown }).safeParse === "function";
    if (parseable) {
      // Same zod schema the SDK validates with — same result, but we get to
      // shape the failure instead of letting the SDK stringify its McpError.
      // Prefer safeParseAsync (what the SDK itself uses: some schemas carry
      // async refinements a sync parse would throw on); if our validation
      // itself throws, fall through to the SDK handler so behavior stays
      // exactly what it was before this interception existed.
      try {
        const zodSchema = schema as {
          safeParseAsync?: (v: unknown) => Promise<unknown>;
          safeParse: (v: unknown) => unknown;
        };
        const parse = zodSchema.safeParseAsync
          ? zodSchema.safeParseAsync.bind(zodSchema)
          : zodSchema.safeParse.bind(zodSchema);
        const parsed = (await parse(req.params?.arguments ?? {})) as
          | { success: true; data: unknown }
          | {
              success: false;
              error: {
                issues: Array<{ path?: PropertyKey[]; message?: string }>;
              };
            };
        if (!parsed.success) {
          const payload = {
            error: "invalid_arguments",
            code: INVALID_ARGUMENTS_CODE,
            tool: toolName,
            issues: parsed.error.issues.map((issue) => ({
              path: Array.isArray(issue.path)
                ? issue.path.map(String).join(".")
                : "",
              ...(typeof issue.message === "string"
                ? { message: issue.message }
                : {}),
            })),
          };
          return {
            content: [
              {
                type: "text" as const,
                text: safeJsonStringify(payload, 2),
              },
            ],
            isError: true as const,
          };
        }
      } catch {
        // Our validation path misbehaved (e.g. an unusual schema shape):
        // delegate unchanged instead of making things worse.
      }
    }
    return existing(request, undefined as never);
  });
  invalidArgsInterceptionInstalled = true;
}

export function installProfilesListInterception(): void {
  if (profilesListInterceptionInstalled) return;
  const protocol = (server as unknown as { server: ProtocolLike }).server;
  const existing = protocol._requestHandlers.get("tools/list");
  if (!existing) {
    throw new Error(
      "installProfilesListInterception: no tools/list handler found — call registerTools() first",
    );
  }
  protocol._requestHandlers.set("tools/list", async (request: unknown) => {
    const result = await existing(request, undefined as never);
    if (
      result &&
      typeof result === "object" &&
      Array.isArray((result as { tools?: unknown }).tools)
    ) {
      const filtered = filterToolsList(
        (result as { tools: Array<{ name: string }> }).tools,
      );
      return { ...result, tools: filtered.tools };
    }
    return result;
  });
  profilesListInterceptionInstalled = true;
}

/** Structural seam the interception needs from the SDK Protocol class. */
interface ProtocolLike {
  _requestHandlers: Map<
    string,
    (request: unknown, extra: unknown) => Promise<unknown>
  >;
}

export async function startServer(): Promise<void> {
  // Register all tools
  registerTools();
  installProfilesListInterception();
  // DOGFOOD-037: invalid-args tool calls carry a machine-readable error.
  installInvalidArgsErrorContract();

  // Log debug info to stderr
  console.error("DuckBrain MCP server starting...");
  console.error("CWD:", process.cwd());
  console.error(
    "Expected .duckbrain path:",
    path.join(process.cwd(), ".duckbrain"),
  );

  // Create stdio transport
  const transport = new StdioServerTransport();

  // Connect server to transport
  await server.connect(transport);

  // Log to stderr (stdout reserved for MCP protocol)
  console.error("DuckBrain MCP server started");
}

/**
 * Stop the MCP server gracefully
 */
export async function stopServer(): Promise<void> {
  await server.close();
  await closeAllConnections();
  console.error("DuckBrain MCP server stopped");
}

// Auto-start if run directly
if (
  process.argv[1]?.endsWith("server.ts") ||
  process.argv[1]?.endsWith("server.js")
) {
  startServer().catch((error) => {
    console.error("Failed to start MCP server:", error);
    process.exit(1);
  });
}
