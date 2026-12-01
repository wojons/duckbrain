/**
 * MCP-OPS-S3-TOOLS-001 — the operations and S3 durability plane on MCP.
 *
 * Before this module an agent connected only over MCP could compact a
 * namespace (`squash`) but could not finish the compaction runbook: it could
 * not report S3 state, trigger the sync that makes the compaction durable,
 * list or clear the ghost sync state compaction can leave behind, prune the
 * namespace registry, or run the consolidation digest. Every one of those
 * verbs already existed over HTTP; this module adds the MISSING transport, not
 * a second implementation.
 *
 * Thin adapters, by construction:
 *
 *   s3_status        → collectS3StatusReport()      (GET /api/ops/s3/status)
 *   s3_sync          → syncNamespace()              (POST /api/ns/:ns/s3/sync)
 *   s3_ghosts        → findGhostSyncState() /
 *                      sweepGhostSyncState()        (GET|POST .../s3/ghosts[/clear])
 *   namespaces_prune → planNamespacePrune() /
 *                      applyNamespacePrune()        (POST /api/ops/namespaces/prune)
 *   consolidate      → collectNamespaceDeltas() +
 *                      buildDigestText()            (POST /api/ops/consolidate)
 *
 * The gate follows the HTTP routers:
 *   - the namespace grant is graded on the RESOLVED namespace the tool would
 *     touch (`enforceNamespaceScope`), before any core runs;
 *   - maintenance routes that are admin-only over REST (`/api/ops/*`, ghost
 *     clear) grade `admin`; `s3_sync` grades `admin|writer` exactly like its
 *     HTTP route, so a writer keeps its ability to publish its own namespace
 *     and a writer-scoped token sees the SAME FORBIDDEN/role refusal code an
 *     admin-only step returns;
 *   - destructive verbs are safe by default: `namespaces_prune` needs
 *     `dryRun:false` AND `confirm:true`, and `s3_ghosts action:"clear"` is a
 *     dry-run listing unless it is explicitly confirmed.
 *
 * Cost: `src/s3/cli` and `src/s3/sync` pull in `@aws-sdk/client-s3`
 * (PERF-004), so both are imported lazily inside their handlers. Daemon
 * startup and the existing read tools never load the SDK just because this
 * surface is registered.
 */

import { z } from "zod";

import {
  findGhostSyncState,
  logLifecycle,
  sweepGhostSyncState,
  type GhostSweepPlan,
} from "../../namespaces/lifecycle";
import {
  applyNamespacePrune,
  planNamespacePrune,
  type NamespacePrunePlan,
} from "../../namespaces/prune";
import { TEST_RESIDUE_PATTERN } from "../../cli/namespaces-prune";
import {
  buildDigestText,
  collectNamespaceDeltas,
  parseTargetDate,
  type NamespaceDelta,
} from "../../cli/consolidate";
import {
  getConfig,
  resolveDuckbrainRoot,
  resolveNamespacesPath,
} from "../../config/index";
import type { S3Config } from "../../s3/config";
import type { Role } from "../../auth/roles";
import {
  enforceNamespaceScope,
  enforceRole,
  resolveToolPrincipal,
  type McpToolContext,
} from "./shared";

/**
 * The admin-only role list of the `/api/ops` router and the ghost-clear route.
 * A namespace grant alone is not enough: these verbs edit registry/lifecycle
 * state or report host-wide configuration.
 */
export const OPERATIONS_ADMIN_ROLES: readonly Role[] = ["admin"];

/**
 * `POST /api/ns/:ns/s3/sync` mounts `requireRole("admin", "writer")`: a push
 * publishes the caller's own namespace, so a writer grant is enough there.
 */
export const S3_SYNC_ROLES: readonly Role[] = ["admin", "writer"];

/** Machine-readable refusal when a real destructive run is not confirmed. */
export const OPERATIONS_CONFIRMATION_CODE = "CONFIRMATION_REQUIRED";

/** Confirmation messages stay actionable and name the next call. */
export const PRUNE_CONFIRMATION_MESSAGE =
  "Confirmation required. Send confirm=true with dryRun=false to prune the namespace registry.";
export const GHOST_CLEAR_CONFIRMATION_MESSAGE =
  "Confirmation required. List the ghosts with s3_ghosts, then send action='clear' with dryRun=false and confirm=true.";

/** Type-narrowing helpers shared by the handlers. */

function invalidNamespaceName(ns: string): boolean {
  return (
    ns.length === 0 ||
    ns === "." ||
    ns === ".." ||
    ns.includes("/") ||
    ns.includes("\\") ||
    ns.includes("\0")
  );
}

function invalidInput(error: z.ZodError): Record<string, unknown> {
  return {
    success: false,
    code: "VALIDATION_ERROR",
    error: `Invalid input: ${error.issues.map((issue) => issue.message).join("; ")}`,
  };
}

function confirmationRefusal(message: string): Record<string, unknown> {
  return {
    success: false,
    code: OPERATIONS_CONFIRMATION_CODE,
    error: message,
  };
}

/**
 * One lifecycle-ledger line per MCP ops run — the MCP twin of `auditOps` /
 * `auditS3` on the REST routes. Best-effort by contract: the ledger helper
 * never throws, and an ops refusal (role/scope) happens before this is called.
 */
function auditOperations(
  context: McpToolContext | undefined,
  entry: Record<string, unknown>,
): void {
  const principal = resolveToolPrincipal(context);
  logLifecycle(resolveNamespacesPath(), {
    surface: "mcp",
    principal: principal?.name ?? "local",
    ...entry,
  });
}

/** The enabled-store gate, as a machine-readable refusal instead of HTTP 409. */
function requireS3Enabled(): S3Config | undefined {
  const s3 = getConfig(resolveDuckbrainRoot()).s3;
  if (!s3?.enabled) return undefined;
  return s3;
}

// ---------------------------------------------------------------------------
// s3_status
// ---------------------------------------------------------------------------

export const S3StatusInputSchema = z.object({
  namespace: z
    .string()
    .min(1)
    .optional()
    .describe(
      "Limit the report to one namespace. Omit for the fleet-wide report (the HTTP default).",
    ),
  verify: z
    .boolean()
    .optional()
    .default(false)
    .describe(
      "Compare a bounded remote sample against the sync manifest (default false — no bucket listing).",
    ),
  sample: z
    .number()
    .int()
    .positive()
    .optional()
    .describe("Objects the verify sample may list (default 1000, hard budget 5000)."),
  allowManyObjects: z
    .boolean()
    .optional()
    .default(false)
    .describe("Explicitly pay for a verify sample above the 5000-object budget."),
});

export type S3StatusInput = z.input<typeof S3StatusInputSchema>;

/**
 * The `s3 status` report over MCP. Same collector, same options and the same
 * no-listing default as `GET /api/ops/s3/status`.
 */
export async function s3StatusTool(
  input: S3StatusInput,
  context: McpToolContext = {},
): Promise<Record<string, unknown>> {
  const parsed = S3StatusInputSchema.safeParse(input);
  if (!parsed.success) return invalidInput(parsed.error);
  const args = parsed.data;

  // The fleet-wide report is an admin action; a namespace-filtered report also
  // may not be used to probe a namespace outside the caller's grant.
  if (args.namespace !== undefined) {
    if (invalidNamespaceName(args.namespace)) {
      return {
        success: false,
        code: "INVALID_NAMESPACE",
        error: `Invalid namespace name '${args.namespace}': one directory name under the namespaces root is required`,
      };
    }
    const scopeViolation = enforceNamespaceScope(context, args.namespace);
    if (scopeViolation) return { ...scopeViolation };
  }
  const roleRefusal = enforceRole(context, OPERATIONS_ADMIN_ROLES, args.namespace);
  if (roleRefusal) return { ...roleRefusal };

  // Lazy on purpose: this import is the AWS SDK boundary (PERF-004).
  const { collectS3StatusReport } = await import("../../s3/cli.js");
  let report: Awaited<ReturnType<typeof collectS3StatusReport>>;
  try {
    report = await collectS3StatusReport(".", args.namespace, {
      full: true,
      verify: args.verify,
      ...(args.sample === undefined ? {} : { sample: args.sample }),
      allowManyObjects: args.allowManyObjects,
    });
  } catch (error) {
    // A sample over budget is a caller error with a fixable message, exactly
    // like the HTTP route's 400 — not a server fault.
    return {
      success: false,
      code: "VALIDATION_ERROR",
      error: (error as Error).message,
    };
  }

  auditOperations(context, {
    op: "s3-status",
    ns: args.namespace ?? null,
    enabled: report.enabled,
    total: report.total,
    probed: args.verify,
    success: true,
  });

  return { success: true, ...report };
}

// ---------------------------------------------------------------------------
// s3_sync
// ---------------------------------------------------------------------------

export const S3SyncInputSchema = z.object({
  namespace: z
    .string()
    .min(1)
    .describe("Namespace to push or pull (one directory under the namespaces root)."),
  direction: z
    .enum(["push", "pull"])
    .optional()
    .default("push")
    .describe("push publishes local files (default); pull restores from the bucket."),
});

export type S3SyncInput = z.input<typeof S3SyncInputSchema>;

/**
 * Trigger one namespace sync — the SAME engine, lock and deadline watchdog the
 * HTTP route and CLI use. Refusals carry the HTTP route's machine codes
 * (`S3_DISABLED`, `SYNC_IN_PROGRESS`, `NAMESPACE_NOT_FOUND`, `SYNC_FAILED`).
 */
export async function s3SyncTool(
  input: S3SyncInput,
  context: McpToolContext = {},
): Promise<Record<string, unknown>> {
  const parsed = S3SyncInputSchema.safeParse(input);
  if (!parsed.success) return invalidInput(parsed.error);
  const args = parsed.data;
  const namespace = args.namespace;
  if (invalidNamespaceName(namespace)) {
    return {
      success: false,
      code: "INVALID_NAMESPACE",
      error: `Invalid namespace name '${namespace}': one directory name under the namespaces root is required`,
    };
  }

  // Same middleware order as POST /api/ns/:ns/s3/sync: grant first, then role.
  const scopeViolation = enforceNamespaceScope(context, namespace);
  if (scopeViolation) return { ...scopeViolation };
  const roleRefusal = enforceRole(context, S3_SYNC_ROLES, namespace);
  if (roleRefusal) return { ...roleRefusal };

  const s3 = requireS3Enabled();
  if (!s3) {
    return {
      success: false,
      code: "S3_DISABLED",
      error:
        "S3 is disabled on this daemon: set s3.enabled=true in duckbrain.config.json (see docs/s3-native.md)",
    };
  }

  const root = resolveNamespacesPath();
  const { syncNamespace } = await import("../../s3/sync.js");
  let stats: Awaited<ReturnType<typeof syncNamespace>>;
  try {
    stats = await syncNamespace(s3, namespace, root, args.direction);
  } catch (error) {
    const message = (error as Error).message;
    if (/lock held/.test(message)) {
      return {
        success: false,
        code: "SYNC_IN_PROGRESS",
        error: `${message} — a sync already owns the namespaces-root lock; retry when it finishes`,
      };
    }
    if (/^Namespace not found/.test(message)) {
      return {
        success: false,
        code: "NAMESPACE_NOT_FOUND",
        error: `${message} (push needs a local namespace directory; use direction="pull" to restore one)`,
      };
    }
    return {
      success: false,
      code: "SYNC_FAILED",
      error: `S3 ${args.direction} failed for '${namespace}': ${message}`,
    };
  }
  if (!stats) {
    // Defensive: requireS3Enabled already refused this, but the engine can
    // re-read config between the gate and the run.
    return {
      success: false,
      code: "S3_DISABLED",
      error: `S3 sync skipped for '${namespace}': s3.enabled is false`,
    };
  }

  const failed = stats.failed ?? 0;
  // The CLI's own summary line, so MCP logs and operator logs read the same
  // sentence about the same run.
  const failureDetail =
    args.direction === "pull"
      ? ` verified=${stats.verified ?? 0} unverified=${stats.unverified ?? 0} failed=${failed}`
      : failed > 0
        ? ` failed=${failed}`
        : "";
  const summary = `[S3] ${args.direction} ${stats.ns}: uploaded=${stats.uploaded} downloaded=${stats.downloaded} skipped=${stats.skipped}${failureDetail} in ${stats.durationMs}ms`;

  auditOperations(context, {
    op: `s3-${args.direction}`,
    ns: namespace,
    uploaded: stats.uploaded,
    downloaded: stats.downloaded,
    skipped: stats.skipped,
    failed,
    verified: stats.verified ?? 0,
    unverified: stats.unverified ?? 0,
    durationMs: stats.durationMs,
    checksumLedger: stats.checksumLedger,
    success: failed === 0,
  });

  return {
    success: failed === 0,
    namespace: stats.ns,
    direction: args.direction,
    uploaded: stats.uploaded,
    downloaded: stats.downloaded,
    skipped: stats.skipped,
    failed,
    verified: stats.verified ?? 0,
    unverified: stats.unverified ?? 0,
    durationMs: stats.durationMs,
    checksumLedger: stats.checksumLedger,
    failures: stats.failures ?? [],
    summary,
  };
}

// ---------------------------------------------------------------------------
// s3_ghosts (list + clear)
// ---------------------------------------------------------------------------

export const S3GhostsInputSchema = z.object({
  namespace: z
    .string()
    .min(1)
    .describe("Namespace whose ghost state is listed (and, on clear, the sweep scope)."),
  action: z
    .enum(["list", "clear"])
    .optional()
    .default("list")
    .describe("list (default) shows the ghost plan; clear prunes this namespace's ghost state."),
  dryRun: z
    .boolean()
    .optional()
    .default(true)
    .describe(
      "Preview without deleting (default true — a real clear requires dryRun:false AND confirm:true).",
    ),
  confirm: z
    .boolean()
    .optional()
    .describe("Must be true to accompany dryRun:false on an action='clear' sweep."),
  reason: z
    .string()
    .optional()
    .describe("Why the ghost state is being cleared (recorded in the lifecycle ledger)."),
});

export type S3GhostsInput = z.input<typeof S3GhostsInputSchema>;

/** Narrow a root-level ghost plan to one namespace, like the HTTP route's view. */
function ghostPlanForNamespace(
  plan: GhostSweepPlan,
  namespace: string,
): { manifest: GhostSweepPlan["ghostManifests"][number] | null; mapping: GhostSweepPlan["ghostMappings"][number] | null } {
  return {
    manifest: plan.ghostManifests.find((g) => g.ns === namespace) ?? null,
    mapping: plan.ghostMappings.find((g) => g.name === namespace) ?? null,
  };
}

/**
 * List ghost sync state, or clear THIS namespace's ghost manifest + stale
 * registry mapping. Listing needs only the namespace grant; the sweep is
 * admin-only and confirm-gated, and the core is scoped with `only:[namespace]`
 * so it can never widen to a sibling.
 */
export async function s3GhostsTool(
  input: S3GhostsInput,
  context: McpToolContext = {},
): Promise<Record<string, unknown>> {
  const parsed = S3GhostsInputSchema.safeParse(input);
  if (!parsed.success) return invalidInput(parsed.error);
  const args = parsed.data;
  const namespace = args.namespace;
  if (invalidNamespaceName(namespace)) {
    return {
      success: false,
      code: "INVALID_NAMESPACE",
      error: `Invalid namespace name '${namespace}': one directory name under the namespaces root is required`,
    };
  }

  // Listing is the dry-run for the sweep, and both actions are bound to the
  // namespace grant before anything is read.
  const scopeViolation = enforceNamespaceScope(context, namespace);
  if (scopeViolation) return { ...scopeViolation };

  const root = resolveNamespacesPath();
  const plan = findGhostSyncState(root, { configDir: resolveDuckbrainRoot() });
  const scoped = ghostPlanForNamespace(plan, namespace);

  if (args.action === "list") {
    auditOperations(context, {
      op: "s3-ghosts-list",
      ns: namespace,
      isGhost: scoped.manifest !== null || scoped.mapping !== null,
      total: plan.ghostManifests.length + plan.ghostMappings.length,
      success: true,
    });
    return {
      success: true,
      namespace,
      action: "list",
      dryRun: true,
      isGhost: scoped.manifest !== null || scoped.mapping !== null,
      thisNamespace: {
        ghostManifest: scoped.manifest,
        ghostMapping: scoped.mapping,
      },
      // The whole plan: a ghost sweep is a ROOT-level operation and the runbook
      // needs the blast radius before asking for the clear. This is the same
      // answer GET/POST /api/ns/:ns/s3/ghosts returns.
      ghosts: {
        manifests: plan.ghostManifests,
        mappings: plan.ghostMappings,
        total: plan.ghostManifests.length + plan.ghostMappings.length,
      },
    };
  }

  // A clear is admin-only over REST; keep the refusal in the same order
  // (grant, then role) as the HTTP route's middleware.
  const roleRefusal = enforceRole(context, OPERATIONS_ADMIN_ROLES, namespace);
  if (roleRefusal) return { ...roleRefusal };

  if (args.dryRun) {
    auditOperations(context, {
      op: "s3-ghosts-clear",
      ns: namespace,
      dryRun: true,
      manifests: scoped.manifest === null ? 0 : 1,
      mappings: scoped.mapping === null ? 0 : 1,
      success: true,
    });
    return {
      success: true,
      namespace,
      action: "clear",
      dryRun: true,
      isGhost: scoped.manifest !== null || scoped.mapping !== null,
      wouldPrune: {
        manifests: scoped.manifest === null ? [] : [scoped.manifest.ns],
        mappings: scoped.mapping === null ? [] : [scoped.mapping.name],
      },
      ghosts: {
        manifests: plan.ghostManifests,
        mappings: plan.ghostMappings,
        total: plan.ghostManifests.length + plan.ghostMappings.length,
      },
      cleared: false,
    };
  }

  if (args.confirm !== true) {
    return confirmationRefusal(GHOST_CLEAR_CONFIRMATION_MESSAGE);
  }

  const result = sweepGhostSyncState(root, {
    confirm: true,
    requestedBy: resolveToolPrincipal(context)?.name ?? "local",
    reason: args.reason ?? `ghost sweep from MCP for ${namespace}`,
    configDir: resolveDuckbrainRoot(),
    only: [namespace],
  });

  auditOperations(context, {
    op: "s3-ghosts-clear",
    ns: namespace,
    dryRun: false,
    manifestsPruned: result.manifestsPruned,
    mappingsRemoved: result.mappingsRemoved,
    success: result.success,
  });

  if (!result.success) {
    return {
      success: false,
      code: "GHOST_SWEEP_FAILED",
      error: result.error ?? `ghost sweep failed for '${namespace}'`,
    };
  }

  return {
    success: true,
    namespace,
    action: "clear",
    dryRun: false,
    cleared: result.manifestsPruned.length + result.mappingsRemoved.length > 0,
    manifestsPruned: result.manifestsPruned,
    mappingsRemoved: result.mappingsRemoved,
  };
}

// ---------------------------------------------------------------------------
// namespaces_prune
// ---------------------------------------------------------------------------

export const NamespacesPruneInputSchema = z.object({
  dryRun: z
    .boolean()
    .optional()
    .default(true)
    .describe(
      "Preview the registry removals (default true — a real prune requires dryRun:false AND confirm:true).",
    ),
  confirm: z
    .boolean()
    .optional()
    .describe("Must be true to accompany dryRun:false on a real prune."),
  residueOnly: z
    .boolean()
    .optional()
    .default(false)
    .describe("Restrict the removal set to test-residue names (auger-pytest-*, pytest-*)."),
});

export type NamespacesPruneInput = z.input<typeof NamespacesPruneInputSchema>;

/**
 * Prune dead registry mappings — the same plan/apply pair and residue filter
 * `POST /api/ops/namespaces/prune` uses. Dry run by default; a real prune is
 * refused without `confirm:true`, and a refused path in the plan is reported
 * and never removed.
 */
export async function namespacesPruneTool(
  input: NamespacesPruneInput,
  context: McpToolContext = {},
): Promise<Record<string, unknown>> {
  const parsed = NamespacesPruneInputSchema.safeParse(input);
  if (!parsed.success) return invalidInput(parsed.error);
  const { dryRun, confirm, residueOnly } = parsed.data;

  // /api/ops mounts requireRole("admin") before its route bodies.
  const roleRefusal = enforceRole(context, OPERATIONS_ADMIN_ROLES);
  if (roleRefusal) return { ...roleRefusal };

  if (!dryRun && confirm !== true) {
    return confirmationRefusal(PRUNE_CONFIRMATION_MESSAGE);
  }

  let plan: NamespacePrunePlan;
  try {
    plan = planNamespacePrune();
  } catch (error) {
    return {
      success: false,
      code: "PRUNE_PLAN_FAILED",
      error: (error as Error).message,
    };
  }

  const effective: NamespacePrunePlan = residueOnly
    ? {
        ...plan,
        dead: plan.dead.filter((row) => TEST_RESIDUE_PATTERN.test(row.name)),
      }
    : plan;

  let applied:
    | Awaited<ReturnType<typeof applyNamespacePrune>>
    | undefined;
  try {
    applied = dryRun ? undefined : applyNamespacePrune(effective);
  } catch (error) {
    // A concurrent registry writer, a stale plan or an unwritable config must
    // fail LOUD, not become a partial delete.
    return {
      success: false,
      code: "PRUNE_APPLY_FAILED",
      error: (error as Error).message,
    };
  }

  auditOperations(context, {
    op: "prune-namespace-registry",
    dryRun,
    residueOnly,
    mappingsBefore: plan.live.length + plan.dead.length + plan.refused.length,
    dead: effective.dead.length,
    refused: plan.refused.length,
    removed: applied?.removed.length ?? 0,
    success: true,
  });

  return {
    success: true,
    dryRun,
    residueOnly,
    namespacesRoot: plan.namespacesRoot,
    registry: {
      mappings: plan.live.length + plan.dead.length + plan.refused.length,
      live: plan.live.length,
      dead: effective.dead.length,
      refused: plan.refused.length,
    },
    dead: effective.dead.map((row) => ({ name: row.name, path: row.path })),
    refused: plan.refused.map((row) => ({ name: row.name, reason: row.reason })),
    // Present only when the plan was actually applied.
    ...(applied
      ? {
          removed: applied.removed.length,
          manifestsPruned: applied.manifestsPruned.length,
          bytesBefore: applied.bytesBefore,
          bytesAfter: applied.bytesAfter,
        }
      : {}),
  };
}

// ---------------------------------------------------------------------------
// consolidate
// ---------------------------------------------------------------------------

export const ConsolidateInputSchema = z.object({
  date: z
    .string()
    .optional()
    .describe("Target UTC day (YYYY-MM-DD). Defaults to yesterday (UTC)."),
});

export type ConsolidateInput = z.input<typeof ConsolidateInputSchema>;

/** Summarize a delta set the way the HTTP route does. */
function consolidateTotals(deltas: NamespaceDelta[]): {
  rows: number;
  unique: number;
  duplicates: number;
} {
  return deltas.reduce(
    (acc, d) => ({
      rows: acc.rows + d.rows.length,
      unique: acc.unique + d.unique.length,
      duplicates: acc.duplicates + d.duplicates,
    }),
    { rows: 0, unique: 0, duplicates: 0 },
  );
}

/**
 * The consolidation analysis half over MCP. Read-only by construction: this
 * never posts the digest into a namespace (`--write-digest` stays a host CLI
 * decision — see docs/api/ops-surface-decisions.md).
 */
export async function consolidateTool(
  input: ConsolidateInput,
  context: McpToolContext = {},
): Promise<Record<string, unknown>> {
  const parsed = ConsolidateInputSchema.safeParse(input);
  if (!parsed.success) return invalidInput(parsed.error);
  const rawDate = parsed.data.date;

  const roleRefusal = enforceRole(context, OPERATIONS_ADMIN_ROLES);
  if (roleRefusal) return { ...roleRefusal };

  const date = rawDate === undefined ? parseTargetDate() : parseTargetDate(rawDate);
  if (!date) {
    return {
      success: false,
      code: "VALIDATION_ERROR",
      error: "date must be a valid YYYY-MM-DD UTC day",
    };
  }

  const root = resolveNamespacesPath();
  const deltas = collectNamespaceDeltas(root, date);
  const digest = buildDigestText(deltas, date);
  const totals = consolidateTotals(deltas);

  auditOperations(context, {
    op: "consolidate-report",
    date,
    namespaces: deltas.length,
    rows: totals.rows,
    dryRun: true,
    success: true,
  });

  return {
    success: true,
    date,
    readOnly: true,
    namespacesScanned: deltas.length,
    totals,
    namespaces: deltas.map((d) => ({
      namespace: d.namespace,
      rows: d.rows.length,
      unique: d.unique.length,
      duplicates: d.duplicates,
    })),
    digest,
  };
}

// ---------------------------------------------------------------------------
// Registration defs
// ---------------------------------------------------------------------------

export const s3StatusToolDef = {
  name: "s3_status",
  title: "S3 Status",
  description:
    "Report object-store sync state (recorded local/remote counts, last push, optional bounded verify). " +
    "ADMIN role required (same gate as GET /api/ops/s3/status). The default answer reads the recorded state and lists no bucket objects.",
  inputSchema: S3StatusInputSchema,
  handler: s3StatusTool,
};

export const s3SyncToolDef = {
  name: "s3_sync",
  title: "S3 Sync",
  description:
    "Push or pull one namespace through the same S3 sync engine, lock and deadline watchdog as the HTTP route and CLI. " +
    "Namespace grant plus admin or writer role (a push publishes the caller's namespace).",
  inputSchema: S3SyncInputSchema,
  handler: s3SyncTool,
};

export const s3GhostsToolDef = {
  name: "s3_ghosts",
  title: "S3 Ghosts",
  description:
    "List ghost sync state left by compaction (action='list', default) or clear THIS namespace's ghost manifest + stale registry mapping (action='clear'). " +
    "Listing needs the namespace grant; clearing is ADMIN-only and dry-run by default — a real clear needs dryRun:false AND confirm:true.",
  inputSchema: S3GhostsInputSchema,
  handler: s3GhostsTool,
};

export const namespacesPruneToolDef = {
  name: "namespaces_prune",
  title: "Prune Namespace Registry",
  description:
    "Remove namespace registry mappings whose directory no longer exists. ADMIN role required. " +
    "Dry run by default: a real prune requires dryRun:false AND confirm:true; residueOnly restricts the sweep to test residue.",
  inputSchema: NamespacesPruneInputSchema,
  handler: namespacesPruneTool,
};

export const consolidateToolDef = {
  name: "consolidate",
  title: "Consolidation Digest",
  description:
    "Run the read-only consolidation analysis for a UTC day: per-namespace delta/dedup counts plus the digest text. " +
    "ADMIN role required (same gate as POST /api/ops/consolidate). Never writes a memory.",
  inputSchema: ConsolidateInputSchema,
  handler: consolidateTool,
};

/** Every ops/S3 tool, in registration order. */
export const operationsToolDefs = [
  s3StatusToolDef,
  s3SyncToolDef,
  s3GhostsToolDef,
  namespacesPruneToolDef,
  consolidateToolDef,
] as const;
