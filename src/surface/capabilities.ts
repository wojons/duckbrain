/**
 * SURFACE-PARITY-001 — the single source of truth for DuckBrain's capability
 * surface.
 *
 * Three surfaces ship independently and by hand:
 *   - CLI   `bin/duckbrain.ts` (the command switch) + `src/cli/*` handlers
 *   - HTTP  `src/cli/http.ts` mounts and the `src/http/routes/*` routers
 *   - MCP   `src/mcp/server.ts` registrations and `src/mcp/tools/*` defs
 *
 * Nothing compared them, so a verb could exist on one surface and silently be
 * missing from the other two — which is exactly what had happened (tables
 * declare was CLI-only, squash had no HTTP route, s3 was CLI-only, keyword
 * search had no MCP tool). Each gap was found by reading code, not by a failing
 * test.
 *
 * This file is that comparison's left-hand side: every capability, and every
 * surface it is exposed on. The right-hand side is read from the code itself by
 * `src/surface/inventory.ts`, and `src/surface/parity.ts` diffs the two in both
 * directions (a route with no row fails; a row with no route fails).
 *
 * Convention (from the SURFACE-PARITY-001 row):
 *   - a surface key PRESENT means the capability is implemented there;
 *   - a surface key ABSENT means PENDING (no decision yet) — the diff does not
 *     fail on it, the generated doc renders it as `pending`;
 *   - `na` carries the reason a surface will never have it. Anything absent
 *     must be either pending or explained; "we forgot" is not a state.
 *
 * Adding a route, a tool or a top-level CLI verb without a row here turns the
 * suite red: `src/surface/parity.test.ts`.
 */

export type SurfaceName = "cli" | "http" | "mcp";

/**
 * A CLI binding. `verb` is a top-level verb of the `switch (command)` in
 * bin/duckbrain.ts (machine-checked). `sub`/`dispatcher` describe a sub-verb
 * that a handler dispatches inside its own switch: when `dispatcher` is set the
 * parity test reads that switch's `case` labels, so deleting one fails the same
 * way a deleted route does.
 */
export interface CliBinding {
  verb: string;
  sub?: string;
  dispatcher?: { file: string; fn: string };
}

export interface Capability {
  /** Stable id: `<area>.<verb>`, never a surface name. */
  id: string;
  summary: string;
  cli?: CliBinding;
  /** HTTP routes as `METHOD /path`, path-template form as Express mounts it. */
  http?: readonly string[];
  /** MCP tool names as registered on the server. */
  mcp?: readonly string[];
  /** Deliberate absences, with the reason. */
  na?: Partial<Record<SurfaceName, string>>;
}

/**
 * Routes that exist only in some build shapes: `src/cli/http.ts` mounts either
 * the SPA catch-all (`GET /*splat`) when `packages/ui/dist/index.html` is on
 * disk, or the "UI not built" hint (`GET /`) when it is not — never both. The
 * parity test pins the no-dist shape and additionally exercises the built
 * shape, so whichever one is absent is an allowed-but-unobserved route rather
 * than a mismatch.
 */
export const OPTIONAL_HTTP_ROUTES: Readonly<Record<string, string>> = Object.freeze({
  "GET /*splat": "mounted only when packages/ui/dist/index.html exists (SPA catch-all)",
  "GET /": "mounted only when packages/ui/dist/index.html is ABSENT (the 'UI not built' JSON hint)",
});

const S3_DISPATCHER = { file: "src/s3/cli.ts", fn: "s3Command" } as const;
const TOKEN_DISPATCHER = { file: "src/cli/human.ts", fn: "tokenCommand" } as const;
const TABLES_DISPATCHER = { file: "src/cli/tables.ts", fn: "runTablesCli" } as const;

export const CAPABILITIES: readonly Capability[] = [
  // ── memory records ───────────────────────────────────────────────────────
  {
    id: "memory.remember",
    summary: "Store a memory (key + content) with durability accounting",
    cli: { verb: "remember" },
    http: ["POST /api/memories"],
    mcp: ["remember"],
  },
  {
    id: "memory.recall",
    summary: "Read memories by id, by key prefix, or by filter",
    cli: { verb: "recall" },
    http: [
      "GET /api/memories",
      // DBR-005: /api/memories/search is the non-redirect spelling of the
      // legacy /api/search alias and runs the SAME handler as the list route
      // (registered before /:id so "search" is never read as a memory id).
      "GET /api/memories/search",
      "GET /api/memories/:id",
      "GET /api/memories/key/*key",
    ],
    mcp: ["recall"],
  },
  {
    id: "memory.update",
    summary: "Update a memory in place (id-stable) on every surface",
    cli: { verb: "update" },
    http: ["PUT /api/memories/:id"],
    mcp: ["memory_update"],
  },
  {
    id: "memory.forget",
    summary: "Delete a memory (tombstone + SSE replay integrity)",
    cli: { verb: "forget" },
    http: ["DELETE /api/memories/:id"],
    mcp: ["forget"],
  },
  {
    id: "memory.keys",
    summary: "List the memory key tree / flat keys",
    cli: { verb: "list-keys" },
    http: ["GET /api/keys", "GET /api/keys/flat"],
    mcp: ["list_keys"],
  },
  {
    id: "memory.search",
    summary: "Keyword full-text search over a namespace",
    cli: { verb: "search" },
    http: ["GET /api/search"],
    mcp: ["search"],
  },
  {
    id: "memory.search_index",
    summary: "Maintain the offline keyword-search index (rebuild|status|hooks)",
    cli: { verb: "search-index" },
  },
  {
    id: "memory.tree",
    summary: "Hierarchical memory tree for the Web UI",
    http: ["GET /api/tree"],
  },
  {
    id: "memory.timeline",
    summary: "Chronological memory feed for the Web UI",
    http: ["GET /api/timeline"],
  },
  {
    id: "memory.demote",
    summary: "Move one complete L1 entry out to hermes-memory: `memory demote` (dry-run default)",
    cli: { verb: "memory" },
  },
  {
    id: "memory.squash",
    summary: "Compact old partitions / close a namespace segment",
    cli: { verb: "squash" },
    http: ["POST /api/compaction/squash"],
    mcp: ["squash"],
  },
  {
    id: "memory.compaction_stats",
    summary: "Report compaction statistics for a namespace",
    http: ["GET /api/compaction/stats"],
    mcp: ["get_compaction_stats"],
  },
  {
    id: "memory.consolidate",
    summary: "Cross-namespace daily consolidation digest",
    cli: { verb: "consolidate" },
    http: ["POST /api/ops/consolidate"],
    mcp: ["consolidate"],
  },
  {
    id: "memory.reads",
    summary: "Read ledger (which keys were actually recalled)",
    http: ["GET /api/reads"],
  },
  {
    id: "memory.receipts",
    summary: "Per-skill/per-session retrieval receipts",
    http: [
      "GET /api/receipts",
      "GET /api/receipts/skill/:skillRef",
      "GET /api/receipts/session/:sessionRef",
      "POST /api/receipts",
    ],
  },

  // ── memory fabric (protocol v1, DF-2026-28) ─────────────────────────────
  {
    // memory-fabric-protocol-mvp.md §1.1: the mounts verb — upsert mount rows
    // + server-side budget deltas over the per-project-namespace declared
    // `fabric_mounts` table, one transaction envelope, substrate idempotency.
    id: "fabric.mounts",
    summary:
      "Memory Fabric mounts verb: per-project-namespace fabric_mounts declared table, server-side budget deltas, idempotent per-turn envelope",
    http: ["POST /api/fabric/v1/mounts"],
    na: {
      cli: "Memory Fabric verbs are wire verbs the plugin calls over HTTP (memory-fabric-protocol-mvp.md §1); no CLI verb is scoped for the MVP",
      mcp: "the plugin consumes /api/fabric/v1 over HTTP; MCP fabric tools are post-MVP (verb-level auth scopes do not exist yet)",
    },
  },
  {
    // DF-2026-30: PRE-FLIGHT ONLY — validates a record against the closed
    // violation set; write paths stay unchanged.
    id: "fabric.records-validate",
    summary:
      "Memory Fabric records:validate pre-flight verb: closed violation set KIND/PROJECT/SIZE/MULTI/SNAPSHOT/HASH, no persistence",
    http: ["POST /api/fabric/v1/records:validate"],
    na: {
      cli: "Memory Fabric verbs are wire verbs the plugin calls over HTTP (memory-fabric-protocol-mvp.md §1)",
      mcp: "the plugin consumes /api/fabric/v1 over HTTP; MCP fabric tools are post-MVP",
    },
  },
  {
    // DF-2026-36: the GUARDED WRITE — the closed set is MANDATORY server-side
    // before persisting; valid writes land in the existing records store
    // (rememberTool) and receipt into the fabric receipt ledger
    // (observation-hash pattern). Legacy write routes stay untouched.
    id: "fabric.records",
    summary:
      "Memory Fabric records write verb: server-side closed violation set (KIND/PROJECT/SIZE/MULTI/SNAPSHOT/HASH) mandatory before persist, records-store persistence, observation-hash fabric receipt per write",
    http: ["POST /api/fabric/v1/records"],
    na: {
      cli: "Memory Fabric verbs are wire verbs the plugin calls over HTTP (memory-fabric-protocol-mvp.md §1)",
      mcp: "the plugin consumes /api/fabric/v1 over HTTP; MCP fabric tools are post-MVP",
    },
  },
  {
    id: "fabric.scoped-records",
    summary: "Scoped durable record creation, revision-checked mutation and recall",
    http: [
      "POST /api/fabric/v1/scoped-records",
      "GET /api/fabric/v1/scoped-records/:id",
      "PATCH /api/fabric/v1/scoped-records/:id",
      "DELETE /api/fabric/v1/scoped-records/:id",
    ],
    na: {
      cli: "Scoped record operations are HTTP-only",
      mcp: "Scoped record operations are HTTP-only",
    },
  },
  {
    // DF-2026-31 read half; DF-2026-37 write verb (least-privilege behind the
    // fabric_binding write grant); DF-2026-38 fail-closed identity on the
    // write leg (explicit project+grade required).
    id: "fabric.binding",
    summary:
      "Memory Fabric binding lookup and write: namespace-scoped session binding with fail-closed grade and 404 when unbound; POST upserts through the registry under least-privilege (fabric_binding write grant) with a fail-closed project+grade identity",
    http: [
      "GET /api/fabric/v1/binding",
      "POST /api/fabric/v1/binding",
    ],
    na: {
      cli: "Memory Fabric verbs are wire verbs the plugin calls over HTTP (memory-fabric-protocol-mvp.md §1)",
      mcp: "the plugin consumes /api/fabric/v1 over HTTP; MCP fabric tools are post-MVP",
    },
  },
  {
    // DF-2026-33: receipt ledger family — append is duplicate-safe (201 new,
    // 200 identical replay, 409 conflicting re-append), views are the
    // Source x Filter x Mode rollup.
    id: "fabric.receipts",
    summary:
      "Memory Fabric receipt ledger: fabric_receipt/v1 append with duplicate-safe replay, Source x Filter x Mode views",
    http: [
      "POST /api/fabric/v1/receipts",
      "GET /api/fabric/v1",
      "GET /api/fabric/v1/receipts",
      "GET /api/fabric/v1/receipts/views",
    ],
    na: {
      cli: "Memory Fabric verbs are wire verbs the plugin calls over HTTP (memory-fabric-protocol-mvp.md §1)",
      mcp: "the plugin consumes /api/fabric/v1 over HTTP; MCP fabric tools are post-MVP",
    },
  },
  {
    // DF-2026-33: retention is an operator CLI, dry-run by default.
    id: "fabric.retention",
    summary:
      "Fabric receipt retention operation: dry-run plan by default, explicit --apply rolls sealed segments, Source x Filter x Mode preserved",
    cli: { verb: "fabric-retention" },
    na: {
      http: "retention is an operator CLI operation, not an HTTP verb; the dry-run plan is the inspection surface",
      mcp: "retention is an operator cron/CLI operation, not an MCP tool; the dry-run report is the inspection surface",
    },
  },

  // ── namespaces ───────────────────────────────────────────────────────────
  {
    id: "namespace.list",
    summary: "List registered namespaces (incl. the UI's directory listing)",
    cli: { verb: "namespaces" },
    http: ["GET /api/namespaces", "GET /namespaces"],
    mcp: ["list_namespaces"],
  },
  {
    id: "namespace.create",
    summary: "Create/register a namespace (`namespaces create`)",
    cli: { verb: "namespaces" },
    http: ["POST /api/namespaces"],
    mcp: ["create_namespace"],
  },
  {
    id: "namespace.switch",
    summary: "Switch the active namespace for the caller",
    cli: { verb: "namespace" },
    http: ["POST /api/namespaces/switch"],
    mcp: ["switch_namespace"],
  },
  {
    id: "namespace.delete",
    summary: "Delete a namespace (`namespaces delete`, destructive, requires confirm)",
    cli: { verb: "namespaces" },
    http: ["DELETE /api/namespaces/:name"],
    mcp: ["delete_namespace"],
  },
  {
    id: "namespace.events",
    summary: "Namespace activity feed",
    http: ["GET /api/events/:namespace"],
  },
  {
    id: "namespace.stats",
    summary: "Per-namespace event/storage statistics",
    http: ["GET /api/events/:namespace/stats"],
  },
  {
    id: "namespace.broadcast",
    summary: "Broadcast an event into a namespace feed",
    http: ["POST /api/events/:namespace/broadcast"],
  },
  {
    id: "namespace.changes",
    summary: "SSE change feed with replay",
    http: ["GET /api/ns/:ns/changes"],
    na: {
      mcp: "SSE is a stream: an MCP tool call returns one response, so there is no place to deliver the feed",
    },
  },
  {
    id: "namespace.openapi",
    summary: "Generated OpenAPI document per namespace",
    http: ["GET /api/ns/:ns/openapi.json"],
  },
  {
    id: "namespace.prune",
    summary: "Prune stale namespace segments (`namespaces prune`, dry-run default)",
    cli: { verb: "namespaces" },
    http: ["POST /api/ops/namespaces/prune"],
    mcp: ["namespaces_prune"],
  },

  // ── declared tables (SUPA wave) ──────────────────────────────────────────
  {
    id: "table.list",
    summary: "List declared tables and their schemas",
    cli: { verb: "tables", sub: "list", dispatcher: TABLES_DISPATCHER },
    http: ["GET /api/ns/:ns/tables"],
    mcp: ["table_list"],
  },
  {
    id: "table.read",
    summary: "Read rows from a declared table",
    cli: { verb: "tables", sub: "select", dispatcher: TABLES_DISPATCHER },
    http: ["GET /api/ns/:ns/tables/:table"],
    mcp: ["table_select"],
  },
  {
    id: "table.insert",
    summary: "Insert rows into a declared table",
    cli: { verb: "tables", sub: "insert", dispatcher: TABLES_DISPATCHER },
    http: ["POST /api/ns/:ns/tables/:table"],
    mcp: ["table_insert"],
  },
  {
    id: "table.update",
    summary: "Update rows by primary key (PATCH and PUT/:pk forms)",
    cli: { verb: "tables", sub: "update", dispatcher: TABLES_DISPATCHER },
    http: [
      "PATCH /api/ns/:ns/tables/:table",
      "PUT /api/ns/:ns/tables/:table/:pk",
    ],
    mcp: ["table_update"],
  },
  {
    id: "table.delete",
    summary: "Delete rows from a declared table",
    cli: { verb: "tables", sub: "delete", dispatcher: TABLES_DISPATCHER },
    http: ["DELETE /api/ns/:ns/tables/:table"],
    mcp: ["table_delete"],
  },
  {
    id: "table.declare",
    summary: "Declare a table (`tables declare`: schema + adoption of matching files)",
    cli: { verb: "tables", sub: "declare", dispatcher: TABLES_DISPATCHER },
    http: ["POST /api/ns/:ns/tables/:table/declare"],
    mcp: ["tables_declare"],
  },
  {
    // DDL-EVOLVE-001: the safe evolution ops (addColumn / retypeColumn in
    // src/serialization/ddl.ts) became reachable on all three surfaces, and
    // `declare --force` on a populated table now refuses 409
    // EVOLUTION_REQUIRED instead of silently reshaping live rows.
    id: "table.alter",
    summary: "Evolve a declared table (addColumn / retypeColumn; force-rescript refused)",
    cli: { verb: "tables", sub: "alter", dispatcher: TABLES_DISPATCHER },
    http: ["POST /api/ns/:ns/tables/:table/alter"],
    mcp: ["tables_alter"],
  },
  {
    id: "table.audit-keys",
    summary: "Audit declared table primary keys",
    cli: { verb: "tables", sub: "audit-keys", dispatcher: TABLES_DISPATCHER },
    na: { http: "Host-local diagnostic", mcp: "Host-local diagnostic" },
  },
  {
    // DB-5: declared-schema adoption visibility — read-only census over a
    // namespaces root (per-ns schema.json vs legacy *.table.json counts,
    // write volume, top write-volume namespaces). Host CLI only: it reads
    // namespace FILES, which live on the daemon host.
    id: "table.census",
    summary: "Census declared-schema adoption across namespaces (read-only)",
    cli: { verb: "tables", sub: "census", dispatcher: TABLES_DISPATCHER },
    na: { http: "Host-local diagnostic", mcp: "Host-local diagnostic" },
  },
  {
    // DB-5: adopt a namespace's legacy *.table.json declarations onto
    // schema.json (legacy files renamed to *.adopted, never deleted;
    // idempotent; --dry-run plans without writing). Host CLI only: it
    // mutates namespace FILES, which live on the daemon host.
    id: "table.adopt",
    summary: "Adopt a namespace onto schema.json from legacy table.json declarations",
    cli: { verb: "tables", sub: "adopt", dispatcher: TABLES_DISPATCHER },
    na: { http: "Host-local file-level adoption", mcp: "Host-local file-level adoption" },
  },
  {
    id: "table.transaction",
    summary: "Atomic multi-statement transaction envelope",
    na: { cli: "Transaction envelopes are exposed through the HTTP API, not the host CLI." },
    http: ["POST /api/ns/:ns/tables/_transaction"],
  },

  // ── query ────────────────────────────────────────────────────────────────
  {
    id: "query.sql",
    summary: "Read-only SQL over a namespace (template or ad-hoc SELECT)",
    cli: { verb: "query" },
    // QUERY-HTTP-001: the same runReadOnlyQuery() core is now reachable over
    // REST, guarded by requireNamespaceGrant + requireRawSqlGrant(read) — the
    // raw-SQL grant that used to be exported and never mounted.
    http: ["POST /api/ns/:ns/query"],
    mcp: ["query"],
  },

  // ── s3 durability plane ──────────────────────────────────────────────────
  {
    id: "s3.status",
    // SURFACE-S3-001: the per-namespace form (object count, drift, last push)
    // joins the fleet-wide report the ops surface already served.
    // MCP-OPS-S3-TOOLS-001: the report is reachable over MCP as s3_status.
    summary: "Object-store sync status (last push, object count, drift)",
    cli: { verb: "s3", sub: "status", dispatcher: S3_DISPATCHER },
    http: ["GET /api/ops/s3/status", "GET /api/ns/:ns/s3"],
    mcp: ["s3_status"],
  },
  {
    id: "s3.history",
    // S3-HISTORY-COVERAGE-001: per-namespace git-history mirror repair. The
    // verb mutates the HOST namespace repos' git config (adds the s3daily
    // remote idempotently, refuses a different existing remote), so it stays
    // a host CLI decision — s3_status carries the coverage report (AC1/AC2)
    // and namespace creation reports the gap (AC4) on both HTTP and MCP.
    summary: "Wire missing per-namespace git-history remotes (repair, idempotent)",
    cli: { verb: "s3", sub: "history", dispatcher: S3_DISPATCHER },
    na: {
      http: "host-local repair of namespace repos' git remotes: granting it over HTTP would let any namespace writer rewrite its own repo's remote config; coverage is reported read-only via GET /api/ops/s3/status",
      mcp: "same host-local repair shape as s3 config/clear-adjacent verbs; the coverage report is already reachable over MCP as s3_status",
    },
  },
  {
    id: "s3.sync",
    // SURFACE-S3-001: sync is reachable over HTTP now — same engine, same
    // lock (a concurrent trigger is 409, not a queue), deadline-bounded.
    // MCP-OPS-S3-TOOLS-001: s3_sync is the same trigger from an agent session.
    summary: "Trigger an S3 push/pull for a namespace",
    cli: { verb: "s3", sub: "sync", dispatcher: S3_DISPATCHER },
    http: ["POST /api/ns/:ns/s3/sync"],
    mcp: ["s3_sync"],
  },
  {
    id: "s3.query",
    summary: "SQL over the object store's manifest/segments",
    cli: { verb: "s3", sub: "query", dispatcher: S3_DISPATCHER },
    na: {
      mcp: "arbitrary bucket-side SQL: its scan cost and the daemon credential scope cannot be bounded by a namespace grant, so it stays a host CLI decision (docs/api/ops-surface-decisions.md); s3_status answers the operational question without the SQL surface",
    },
  },
  {
    id: "s3.config",
    summary: "Show the resolved S3 configuration",
    cli: { verb: "s3", sub: "config", dispatcher: S3_DISPATCHER },
    na: {
      mcp: "host-local configuration view: the same resolved store (endpoint/bucket/prefix/path style) is already carried by s3_status, so an MCP tool would duplicate one host-shaped view",
    },
  },
  {
    id: "s3.clear",
    // SURFACE-S3-001: destructive, so dry run by default plus confirm +
    // who/why; admin-only (see src/http/routes/s3.ts).
    summary: "Clear remote objects for a namespace (destructive, confirm)",
    cli: { verb: "s3", sub: "clear", dispatcher: S3_DISPATCHER },
    http: ["POST /api/ns/:ns/s3/clear"],
    na: {
      mcp: "the strongest destructive S3 verb is deliberately kept off the MCP surface for this row: an agent session can finish the compaction runbook with s3_ghosts (list + scoped clear) without a tool that deletes every remote object under a namespace; remote-object destruction stays an explicit HTTP/CLI operator action with its own dry-run + who/why",
    },
  },
  {
    id: "s3.ghosts",
    // SURFACE-S3-001: the compaction runbook's cleanup step (list + scoped
    // sweep) now has a route, so an agent can finish the runbook without a
    // shell.
    // MCP-OPS-S3-TOOLS-001: s3_ghosts is both halves (list default, clear with
    // dry-run by default + confirm).
    summary: "List/remove ghost objects left by compaction",
    cli: { verb: "s3", sub: "ghosts", dispatcher: S3_DISPATCHER },
    http: [
      "GET /api/ns/:ns/s3/ghosts",
      "POST /api/ns/:ns/s3/ghosts",
      "POST /api/ns/:ns/s3/ghosts/clear",
    ],
    mcp: ["s3_ghosts"],
  },

  // ── observability / ops plane ────────────────────────────────────────────
  {
    id: "ops.health",
    summary: "Liveness/readiness probe",
    http: ["GET /health"],
  },
  {
    id: "ops.metrics",
    summary: "Prometheus exposition",
    http: ["GET /metrics"],
  },
  {
    id: "ops.stats",
    summary: "System statistics",
    http: ["GET /stats"],
  },
  {
    id: "ops.users",
    summary: "Distinct authors seen in the store",
    http: ["GET /users"],
  },
  {
    id: "ops.activity",
    summary: "Recent activity feed",
    http: ["GET /activity"],
  },
  {
    id: "ops.ui",
    summary: "Web UI shell (falls back to a JSON hint when packages/ui/dist is absent)",
    http: ["GET /", "GET /*splat"],
  },
  {
    id: "metrics.recall",
    summary: "Roll up MCP-side recall metrics and zero-day alerts",
    cli: { verb: "recall-metrics" },
  },

  // ── server lifecycle ────────────────────────────────────────────────────
  {
    id: "server.status",
    summary: "Report server/connection status",
    cli: { verb: "status" },
    mcp: ["server_status"],
  },
  {
    id: "server.http_start",
    summary: "Start the HTTP transport",
    cli: { verb: "http" },
    na: {
      http: "bootstrap op: the HTTP transport cannot be started from inside the running HTTP transport",
    },
    mcp: ["server_http_start"],
  },
  {
    id: "server.stdio",
    summary: "Start the stdio transport for a local MCP client",
    cli: { verb: "stdio" },
    na: {
      http: "local process seam: a stdio server is owned by the client that spawns it",
      mcp: "a stdio server cannot start itself as a tool",
    },
  },
  {
    id: "server.service",
    summary: "Install/manage the systemd unit",
    cli: { verb: "service" },
    na: {
      http: "host-level operation: systemd unit management needs the host's init, not an API call",
      mcp: "host-level operation: not exposed to agents by design",
    },
  },
  {
    id: "mcp.transport",
    summary: "MCP Streamable-HTTP transport endpoint",
    http: ["POST /mcp", "GET /mcp"],
    na: {
      cli: "MCP is a protocol surface: it has no CLI verb",
      mcp: "the MCP surface does not expose its own transport as a tool",
    },
  },

  // ── profiles (MCP request scoping) ──────────────────────────────────────
  {
    id: "profiles.list",
    summary: "List memory profiles",
    mcp: ["list_profiles"],
    na: {
      cli: "profile selection scopes an MCP request; there is no CLI session to scope",
      http: "profiles are carried on the MCP connection (profiles header), not on REST calls",
    },
  },
  {
    id: "profiles.create",
    summary: "Create a memory profile",
    mcp: ["create_profile"],
    na: {
      cli: "profile selection scopes an MCP request; there is no CLI session to scope",
      http: "profiles are carried on the MCP connection (profiles header), not on REST calls",
    },
  },
  {
    id: "profiles.update",
    summary: "Update a memory profile",
    mcp: ["update_profile"],
    na: {
      cli: "profile selection scopes an MCP request; there is no CLI session to scope",
      http: "profiles are carried on the MCP connection (profiles header), not on REST calls",
    },
  },
  {
    id: "profiles.select",
    summary: "Select the active profile set for a session",
    mcp: ["select_profiles"],
    na: {
      cli: "profile selection scopes an MCP request; there is no CLI session to scope",
      http: "profiles are carried on the MCP connection (profiles header), not on REST calls",
    },
  },

  // ── local operator tooling (CLI-only by nature) ─────────────────────────
  {
    id: "config",
    summary: "Show/set daemon configuration",
    cli: { verb: "config" },
  },
  {
    id: "auth.token",
    summary: "Mint a least-privilege API token (name, namespace, role, per-table grants, expiry, sql scope)",
    cli: { verb: "token", sub: "create", dispatcher: TOKEN_DISPATCHER },
    http: ["POST /api/admin/tokens", "GET /api/admin/tokens/schema"],
    mcp: ["token_create"],
  },
  {
    id: "auth.token_list",
    summary: "List API tokens with their scope (never the secret)",
    cli: { verb: "token", sub: "list", dispatcher: TOKEN_DISPATCHER },
    http: ["GET /api/admin/tokens"],
    mcp: ["token_list"],
  },
  {
    id: "auth.token_revoke",
    summary: "Revoke an API token by name",
    cli: { verb: "token", sub: "revoke", dispatcher: TOKEN_DISPATCHER },
    http: ["DELETE /api/admin/tokens/:name"],
    mcp: ["token_revoke"],
  },
  {
    id: "auth.token_grant",
    summary:
      "Grant roles to an existing token in place without rotating its secret (FIND-001)",
    cli: { verb: "token", sub: "grant", dispatcher: TOKEN_DISPATCHER },
  },
  {
    id: "git.identity",
    summary: "Repair git author/committer identity on stored records",
    cli: { verb: "git" },
  },
  {
    id: "remote.pull",
    summary: "Pull the storage repo from its remote",
    cli: { verb: "pull" },
  },
  {
    id: "remote.push",
    summary: "Push the storage repo to its remote",
    cli: { verb: "push" },
  },
  {
    id: "remote.configure",
    summary: "Configure the storage repo remote",
    cli: { verb: "remote" },
  },
  {
    id: "servers.manage",
    summary: "Manage saved server connections",
    cli: { verb: "servers" },
  },
  {
    id: "ssh.connect",
    summary: "Open an SSH tunnel to a remote daemon",
    cli: { verb: "ssh-connect" },
    na: {
      http: "transport bootstrap: an SSH tunnel is how the HTTP surface is reached, not something it serves",
      mcp: "transport bootstrap: not exposed to agents by design",
    },
  },
  {
    id: "ssh.test",
    summary: "Test SSH tunnel reachability",
    cli: { verb: "ssh-test" },
    na: {
      http: "transport bootstrap: an SSH tunnel is how the HTTP surface is reached, not something it serves",
      mcp: "transport bootstrap: not exposed to agents by design",
    },
  },
  {
    id: "embeddings.manage",
    summary: "Manage the embedding cache (rebuild|status|providers)",
    cli: { verb: "embeddings" },
  },
  {
    id: "session.distill",
    summary: "Distill nightly state.db sessions into decisions/findings",
    cli: { verb: "distill-sessions" },
  },
];

/** Every surface key the matrix claims, in `METHOD /path` / tool / verb form. */
export function claimedKeys(cap: Capability, surface: SurfaceName): string[] {
  if (surface === "http") return [...(cap.http ?? [])];
  if (surface === "mcp") return [...(cap.mcp ?? [])];
  return cap.cli ? [cap.cli.verb] : [];
}

/** Route keys that may legitimately be absent from the observed app. */
export function optionalHttpRoutesFor(cap: Capability): string[] {
  return (cap.http ?? []).filter((route) => OPTIONAL_HTTP_ROUTES[route] !== undefined);
}
