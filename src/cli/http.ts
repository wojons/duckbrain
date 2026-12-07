/**
 * HTTP MCP Server
 *
 * HTTP server with Streamable HTTP transport for remote MCP access.
 * Includes DNS rebinding protection, authentication, rate limiting, and multi-user endpoints.
 *
 * Endpoints:
 * - POST /mcp, GET /mcp - Streamable HTTP transport
 * - GET /health - Health check (unauthenticated)
 * - GET /metrics - Prometheus exposition (unauthenticated, OBSDB-001)
 * - GET /stats - System statistics
 * - GET /namespaces - List loaded namespaces
 * - GET /users - List unique authors
 * - GET /activity - Recent activity feed
 * - GET /api/tree - Hierarchical memory tree
 * - GET /api/timeline - Chronological feed
 * - GET /api/search - Search with filters
 */

import express, { Express, Request, Response, NextFunction } from "express";
import http from "http";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { Mutex } from "async-mutex";
import {
  server,
  stopServer,
  registerTools,
  installProfilesListInterception,
  installInvalidArgsErrorContract,
} from "../mcp/server.js";
import {
  authMiddleware,
  AuthConfig,
  getPrincipal,
  auditRequestDenial,
} from "../auth/middleware.js";
import type { AuthPrincipal, DenialAuditor } from "../auth/middleware.js";
import { FileAuthStore, matchApiKey } from "../auth/storeSchema.js";
import { authorizeTableAccess } from "../auth/roles.js";
import { createDenialAuditor, createTokenAuditor } from "../serialization/audit.js";
import { setSerializerAuthorizationHook } from "../serialization/namespaceWriter.js";
import { resolveNamespacesPath, ConfigFileError } from "../config/index.js";
import {
  rateLimitMiddleware,
  RateLimitConfig,
  ipBucketKey,
  principalBucketKey,
} from "../auth/ratelimit.js";
import {
  errorHandler,
  notFoundHandler,
} from "../http/middleware/errorHandler.js";
import { listNamespacesTool } from "../mcp/tools/namespace.js";
import { probeKeysStore } from "../mcp/tools/list_keys.js";
import { parseProfilesHeader, setRequestSelection } from "../mcp/profiles.js";
import { createMemoryRoutes } from "../http/routes/memories.js";
import { createKeyRoutes } from "../http/routes/keys.js";
import { createNamespaceRoutes } from "../http/routes/namespaces.js";
import { createEventsRoutes } from "../http/routes/events.js";
import { createCompactionRoutes } from "../http/routes/compaction.js";
// AUTH-TOKEN-MINT-001: admin-only API token management (mint/list/revoke).
import {
  createAdminTokenRoutes,
  type WritableTokenStore,
} from "../http/routes/adminTokens.js";
// SURFACE-HTTP-OPS-001: the operations half of the surface (prune, s3 status,
// consolidate) — admin-only, dry-run by default where destructive.
import { createOpsRoutes } from "../http/routes/ops.js";
// SURFACE-S3-001: the durability plane's own verbs (status, sync, ghosts,
// clear) scoped to one namespace — the CLI verb an agent could not take.
import { createS3Routes } from "../http/routes/s3.js";
import {
  createTableRoutes,
  createNamespaceOpenApiRoutes,
} from "../http/routes/tables.js";
// QUERY-HTTP-001: read-only SQL over the SAME core the MCP `query` tool and
// `duckbrain query` call — mounted with the raw-SQL grant that used to be
// exported and never enforced on any HTTP surface.
import { createQueryRoutes } from "../http/routes/query.js";
import {
  createRealtimeRoutes,
  REALTIME_ROUTE_PATH,
} from "../http/routes/realtime.js";
import { createUsersRoutes } from "../http/routes/users.js";
import { createActivityRoutes } from "../http/routes/activity.js";
import { createReadsRoutes } from "../http/routes/reads.js";
import { createReceiptsRoutes } from "../http/routes/receipts.js";
// DF-2026-28: Memory Fabric protocol family (memory-fabric-protocol-mvp.md
// §1.1) — X-Fabric-Version-gated verbs over the declared-table substrate.
import { createFabricRoutes } from "../http/routes/fabric.js";
import { createFabricBindingRoutes } from "../http/routes/fabric-binding.js";
import { createFabricRecordsValidateRoutes } from "../http/routes/fabric-records-validate.js";
import { createFabricRecordsRoutes } from "../http/routes/fabric-records.js";
import { createFabricScopedRecordsRoutes } from "../http/routes/fabric-scoped-records.js";
import { createFabricReceiptRoutes } from "../http/routes/fabric-receipts.js";
import { createReadLedgerStore } from "../http/readLedger.js";
import { createHttpMetrics } from "../http/metrics.js";
import { recallCounterFileFor } from "../metrics/recall.js";
import { createReadLedgerMiddleware } from "../http/middleware/readLedger.js";
import path from "path";
import fs from "fs";
import os from "os";
import { createHash } from "crypto";
import { httpPidFilePath, cleanupStalePidFile } from "../utils/pidfile.js";
import {
  drainDurableWrites,
  getDurabilityHealth,
  type DurabilityHealth,
} from "../storage/durability.js";
import { drainAsyncCommits, flushAllCommits } from "../git/autocommit.js";
import {
  getEmbeddingHealth,
  type EmbeddingHealthResult,
} from "../embedding/health.js";
import { startNamespaceWarmup } from "../http/namespace-warmup.js";
import { warnUndeclaredWrites } from "../tables/adoption.js";

/**
 * DF-0924-08: resolve the built Web UI directory (packages/ui/dist).
 *
 * Resolution is module-location based, which covers both run shapes without
 * env knobs:
 * - precompiled: dist/src/cli/http.js → walk up to the repo root (3 levels)
 * - dev (tsx):   src/cli/http.ts       → walk up to the repo root (2 levels)
 * Returns <root>/packages/ui/dist either way. UI_DIST_DIR is injectable ONLY
 * for tests (used by src/cli/http-ui-static.test.ts to pin a fixture dist
 * without depending on build state).
 */
export function resolveUiDistDir(): string {
  if (process.env.DUCKBRAIN_UI_DIST_DIR) {
    return path.resolve(process.env.DUCKBRAIN_UI_DIST_DIR);
  }
  const dir = path.resolve(__dirname);
  // <root>/packages/ui/dist — scan upward for the packages/ui/dist marker so
  // the walk count never has to change if this file moves a level.
  let probe = dir;
  for (let i = 0; i < 6; i++) {
    const candidate = path.join(probe, "packages", "ui", "dist");
    if (fs.existsSync(candidate)) return candidate;
    const parent = path.dirname(probe);
    if (parent === probe) break;
    probe = parent;
  }
  // Fallback (no dist on disk anywhere up the tree): derive from __dirname
  // so the caller's existsSync check still has a stable answer.
  return path.resolve(dir, "../../packages/ui/dist");
}

/**
 * HTTP server configuration options
 */
export interface HttpServerOptions {
  /** Port to listen on (default: 3000) */
  port?: number;
  /** Bind to all interfaces (0.0.0.0) instead of localhost only */
  bindAll?: boolean;
  /** Extra Host-header values the DNS-rebinding guard accepts, on top of
   *  the always-allowed "localhost"/"127.0.0.1". Needed when the server is
   *  reached through a side-door or reverse proxy (e.g. a tailnet address
   *  or hostname) while staying bound to loopback. CLI: --allowed-hosts /
   *  env: DUCKBRAIN_ALLOWED_HOSTS. An empty/absent list keeps the guard at
   *  its loopback-only default. */
  allowedHosts?: string[];
  /** Authentication type: none, basic, or apikey */
  authType?: "none" | "basic" | "apikey";
  /** Rate limit: requests per minute per IP (default: 100) */
  rateLimit?: number;
  /** Unix domain socket path to also listen on (in addition to TCP port).
   *  Enables MCP-over-HTTP and CLI access via filesystem socket. */
  socket?: string;
  /** Socket file permissions as octal string (default: "0660").
   *  Applied via chmod after bind. */
  socketMode?: string;
  /** Group name or numeric GID to chown the socket file to.
   *  Allows other users in the group to connect. */
  socketGroup?: string;
  /** Auth configuration override (DB-GAP-031: unit-test injection).
   *  When provided, ~/.duckbrain/auth.json is NOT consulted — the server
   *  runs with exactly this config. Production callers omit it and keep
   *  the file-based behavior. */
  authConfig?: AuthConfig;
  /** Auth store file override (DB-GAP-043) — CLI `--auth-file`, env
   *  fallback DUCKBRAIN_AUTH_FILE. When set, the server reads users/apiKeys
   *  from THAT file ONLY (os.homedir()/.duckbrain/auth.json is never
   *  consulted) and the file MUST exist and parse — missing/unparseable is
   *  a fatal startup error. When unset, the prod default remains
   *  authoritative. Scratch/judge daemons use this so they can never touch
   *  the production auth store. */
  authFile?: string;
  /** Namespace root override for isolated embedders/tests and denial audit. */
  namespacesPath?: string;
}

/**
 * Production auth store path: ~/.duckbrain/auth.json
 */
export function defaultAuthStorePath(): string {
  return path.join(os.homedir(), ".duckbrain", "auth.json");
}

/**
 * Resolve the auth store path for the HTTP server (DB-GAP-043).
 *
 * Precedence: explicit `authFile` (CLI --auth-file) > DUCKBRAIN_AUTH_FILE
 * env > prod default. Same env-only philosophy as DUCKBRAIN_CONFIG_PATH
 * (GAP-022): runtime-only override, never persisted anywhere, unset in
 * production = the prod file is authoritative.
 *
 * The returned `explicit` flag marks an operator-chosen path: a
 * missing/unparseable explicit file is a FATAL startup error — never a
 * silent fallback to the prod store (the DB-GAP-041 judge incident wiped
 * 13 prod tokens because scratch daemons shared the prod path).
 *
 * @param authFile - CLI --auth-file value, if any
 */
export function resolveAuthStorePath(authFile?: string): {
  authFilePath: string;
  explicit: boolean;
} {
  if (authFile) return { authFilePath: authFile, explicit: true };
  const envOverride = process.env.DUCKBRAIN_AUTH_FILE;
  if (envOverride) return { authFilePath: envOverride, explicit: true };
  return { authFilePath: defaultAuthStorePath(), explicit: false };
}

/**
 * DNS rebinding protection middleware
 * Validates Host header against allowed hosts
 *
 * OBSDB-002: `onReject` is called with the refused request's raw method/path
 * before the 403 is written. This guard is mounted FIRST in the chain, so it
 * is upstream of the rate limiter AND the read ledger — a rebind 403 would
 * otherwise be invisible in every sink the daemon has. Classification into a
 * bounded label happens in the metrics module; this hook must never be able
 * to change the refusal, so a throwing sink is swallowed.
 */
function dnsRebindingProtection(
  allowedHosts: string[],
  onReject?: (info: { method: string; path: string }) => void,
) {
  return (req: Request, res: Response, next: NextFunction) => {
    const host = req.headers.host?.split(":")[0];

    if (!host || !allowedHosts.includes(host)) {
      if (onReject) {
        try {
          onReject({
            method: req.method,
            path: req.originalUrl || req.url || "",
          });
        } catch {
          /* the 403 below must still happen */
        }
      }
      res.status(403).json({ error: "Forbidden: Invalid host" });
      return;
    }

    next();
  };
}

/** Outer deadline for the whole /health response (OPS-002).
 *
 * Raised 4_000 → 9_000 on 2026-09-27 to stay ABOVE the embedding probe's own
 * deadline (now 8_500 — a remote embedder whose real latency is 3.1s). The
 * ordering invariant is unchanged: the embedding probe reports inside its own
 * budget by its own precise cause, and this handler bound stays the
 * last-resort backstop.
 */
export const HEALTH_HANDLER_DEADLINE_MS = 9_000;

/** A sub-probe outcome: it settled with a value, or missed the deadline. */
type ProbeOutcome<T> = { ok: true; value: T } | { ok: false };

/**
 * Bound `promise` by `ms`: resolve with its value when it settles in time, or
 * `{ ok: false }` at the deadline.
 *
 * The abandoned promise keeps its handlers attached, so a late rejection can
 * never surface as an unhandled rejection — the stuck probe is quarantined,
 * not allowed to take the process down. `setTimeout` is unref'd (a pending
 * deadline must never hold the event loop open) and always cleared.
 */
async function withDeadline<T>(
  promise: Promise<T>,
  ms: number,
): Promise<ProbeOutcome<T>> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const expiry = new Promise<ProbeOutcome<T>>((resolve) => {
      timer = setTimeout(() => resolve({ ok: false }), ms);
      timer.unref?.();
    });
    return await Promise.race([
      promise.then((value) => ({ ok: true as const, value })),
      expiry,
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** Degraded embedding block for a sub-probe that missed the deadline. */
function embeddingDeadlineResult(note: string): EmbeddingHealthResult {
  return {
    provider: "",
    model: "",
    healthy: false,
    providers: [{ id: "deadline", healthy: false, note }],
  };
}

/**
 * The structured verdict of ONE `/health` evaluation (OPS-002, OBSDB-001).
 *
 * `/health` renders this as JSON; `/metrics` maps it onto
 * `duckbrain_health_status` + `duckbrain_health_probe_duration_seconds` +
 * `duckbrain_embedding_provider_healthy`. Both MUST come from this one
 * function: a second copy of the probe logic is exactly how a dashboard ends
 * up green while `/health` answers degraded (spec §3, "no split-brain").
 */
export interface HealthEvaluation {
  status: "healthy" | "degraded";
  embedding: EmbeddingHealthResult;
  keysError: string | null;
  durability: DurabilityHealth;
  deadlineExceeded: string[];
  /**
   * Wall duration of each sub-probe and of the whole evaluation, in
   * milliseconds. `total` covers both probes plus their deadline waits (the
   * JSON rendering is not included). Feeds
   * `duckbrain_health_probe_duration_seconds` (OBSDB-001).
   */
  durationsMs: { embedding: number; keys: number; total: number };
}

/** hrtime delta in fractional milliseconds (monotonic, unlike Date.now). */
function elapsedMs(start: bigint): number {
  return Number(process.hrtime.bigint() - start) / 1_000_000;
}

/**
 * Run one `/health` evaluation: bounded embedding probe, bounded keys probe,
 * config-derived durability, and the resulting verdict.
 *
 * Every await is bounded by `deadlineMs` (OPS-002) — the function ALWAYS
 * settles inside that budget, on every path. A sub-probe whose await never
 * settles is reported as deadline-exceeded (and degraded) instead of parking
 * the caller forever.
 */
export async function evaluateHealth(
  probe: () => Promise<EmbeddingHealthResult> = getEmbeddingHealth,
  keysProbe: () => Promise<string | null> = probeKeysStore,
  durabilityProbe: () => DurabilityHealth = getDurabilityHealth,
  deadlineMs: number = HEALTH_HANDLER_DEADLINE_MS,
): Promise<HealthEvaluation> {
  // OPS-002: one budget for the WHOLE evaluation. Each sub-probe gets whatever
  // is left when its turn comes, so a slow/hung probe can never push the
  // caller past the deadline — the rest is reported as deadline-exceeded
  // instead of hanging.
  const totalStart = process.hrtime.bigint();
  const deadlineExceeded: string[] = [];
  const deadlineAt = Date.now() + deadlineMs;
  const remaining = (): number => Math.max(0, deadlineAt - Date.now());

  let embedding: EmbeddingHealthResult;
  const embeddingStart = process.hrtime.bigint();
  try {
    const outcome = await withDeadline(probe(), remaining());
    if (outcome.ok) {
      embedding = outcome.value;
    } else {
      deadlineExceeded.push("embedding");
      embedding = embeddingDeadlineResult(
        `embedding probe did not settle within the ${deadlineMs}ms /health deadline`,
      );
    }
  } catch (e) {
    // The probe must never take /health down (liveness) — report degraded.
    embedding = {
      provider: "",
      model: "",
      healthy: false,
      providers: [
        {
          id: "probe",
          healthy: false,
          note: `probe error: ${e instanceof Error ? e.message : String(e)}`,
        },
      ],
    };
  }
  const embeddingMs = elapsedMs(embeddingStart);

  // DB-GAP-035: keys-store probe. Must never take /health down either —
  // report keys_error and let the status field carry the signal.
  let keysError: string | null = null;
  const keysStart = process.hrtime.bigint();
  try {
    const outcome = await withDeadline(keysProbe(), remaining());
    if (outcome.ok) {
      keysError = outcome.value;
    } else {
      deadlineExceeded.push("keys");
      keysError =
        `keys probe did not settle within the ${deadlineMs}ms /health deadline`.slice(
          0,
          200,
        );
    }
  } catch (e) {
    keysError =
      `probe error: ${e instanceof Error ? e.message : String(e)}`.slice(0, 200);
  }
  const keysMs = elapsedMs(keysStart);

  const degraded = !embedding.healthy || keysError !== null;
  // SUPA-1: durability reporting can never take /health down.
  let durability: DurabilityHealth;
  try {
    durability = durabilityProbe();
  } catch {
    durability = { defaultMode: "buffered", overrides: {} };
  }

  return {
    status: degraded ? "degraded" : "healthy",
    embedding,
    keysError,
    durability,
    deadlineExceeded,
    durationsMs: {
      embedding: embeddingMs,
      keys: keysMs,
      total: elapsedMs(totalStart),
    },
  };
}

/**
 * Health check endpoint handler (DOGFOOD-020, DB-GAP-035, OPS-002)
 *
 * Reports embedding provider health alongside process liveness. The top-level
 * status is "degraded" when no embedding provider passed a real embed probe —
 * fleet monitors previously got a false green while every ?q= semantic search
 * 500ed (configured model 400ing on LM Studio with the model file on an
 * offline host; Ollama not having the model in /api/tags).
 *
 * DB-GAP-035: also probes the keys store (same resilient read as list_keys)
 * and surfaces keys_error — null when the store answers, a short error
 * string when the keys read path fails (corrupt JSONL, corrupt manifest,
 * connection loss). A failed keys probe flips status to degraded: every
 * consumer of keys over HTTP/MCP would fail, so a green /health would be a
 * false green. A namespace that does not exist yet (fresh install, empty
 * namespaces root) is HEALTHY, not degraded (HEALTH-KEYS-UNDEFINED-001) —
 * the probe resolves the config default namespace and reports null when
 * nothing has been written to it yet.
 *
 * GAP-030: HTTP status now carries the signal too — 503 when degraded
 * (embedding.healthy=false or keys_error set), 200 when healthy — so a
 * supervisor watching HTTP codes sees non-200 while semantic search is
 * down. The body still carries the detail.
 *
 * SUPA-1: the body also carries a `durability` block
 * `{ defaultMode, overrides }` — the per-namespace write durability contract
 * (`docs/specs/SUPA-1-write-durability.md`). Config-derived only, never a
 * filesystem probe, so /health cannot fail or stall over durability
 * reporting.
 *
 * OPS-002: EVERY await in this handler is bounded by
 * HEALTH_HANDLER_DEADLINE_MS, so the handler always answers within that budget
 * on every path. The live incident this closes: a sub-probe whose await never
 * settled left /health parked forever (no bytes ever written, an idle daemon)
 * while the process happily served /stats and /api/*; monitors were blind and
 * the dark-port watchdog reported DARK for a daemon that was serving traffic.
 * When a sub-probe misses the deadline the handler answers 503
 * `status: "degraded"`, names the culprit in `deadline_exceeded` (an array of
 * "embedding" / "keys"), and puts the reason in that section's own note. Each
 * sub-probe gets the budget REMAINING at its turn, so the whole handler —
 * probes and response — stays inside the deadline.
 *
 * @param probe injectable for tests (defaults to the 30s-TTL-cached probe)
 * @param keysProbe injectable for tests (defaults to probeKeysStore)
 * @param durabilityProbe injectable for tests (defaults to getDurabilityHealth)
 * @param deadlineMs injectable for tests (defaults to HEALTH_HANDLER_DEADLINE_MS)
 */

export function createHealthHandler(
  probe: () => Promise<EmbeddingHealthResult> = getEmbeddingHealth,
  keysProbe: () => Promise<string | null> = probeKeysStore,
  durabilityProbe: () => DurabilityHealth = getDurabilityHealth,
  deadlineMs: number = HEALTH_HANDLER_DEADLINE_MS,
): (req: Request, res: Response) => Promise<void> {
  return async (_req: Request, res: Response) => {
    const evaluation = await evaluateHealth(
      probe,
      keysProbe,
      durabilityProbe,
      deadlineMs,
    );
    // GAP-030: a supervisor watching HTTP status codes must see non-200 while
    // the KB's semantic search is down — 503 when degraded, 200 when healthy.
    // OPS-002: `deadline_exceeded` names any sub-probe that missed the handler
    // deadline (empty array when everything answered in budget).
    // OBSDB-001: the body is byte-for-byte the pre-existing contract — the
    // metrics surface reuses the SAME evaluation, it does not change it.
    res.status(evaluation.status === "degraded" ? 503 : 200).json({
      status: evaluation.status,
      uptime: process.uptime(),
      timestamp: new Date().toISOString(),
      embedding: evaluation.embedding,
      keys_error: evaluation.keysError,
      durability: evaluation.durability,
      deadline_exceeded: evaluation.deadlineExceeded,
    });
  };
}

/**
 * Stats endpoint handler
 */
function statsHandler(_req: Request, res: Response) {
  res.json({
    memory: process.memoryUsage(),
    uptime: process.uptime(),
    nodeVersion: process.version,
  });
}

/**
 * MCP tools are registered on the module-level singleton `server`, whose
 * registerTools() throws on a second call. Guard at module scope so multiple
 * createHttpServer() calls in one process (in-process tests, embedders) register
 * exactly once instead of failing the second construction.
 */
let mcpToolsRegistered = false;

/**
 * HARDEN-DUCKBRAIN-003 (B): bucket key for the rate limiter.
 *
 * A caller is throttled against the API key it presents ONLY when the live
 * credential snapshot already knows that key (constant-time match, cached
 * snapshot — no file stat). Everything else — no key, a wrong key, a guess, a
 * basic-auth caller — keeps the historical peer-IP bucket. That asymmetry is
 * the point: naming a principal is what stops one agent starving another
 * (every fleet caller shares 127.0.0.1), while recognized-only naming is what
 * keeps credential stuffing expensive, since an attacker cannot mint a fresh
 * budget by inventing a key per attempt. The store is only consulted for
 * `--auth=apikey`: under `none` there is no principal, and under `basic` the
 * credential is a password we deliberately do not parse here.
 */
function createBucketKeyResolver(
  authConfig: AuthConfig,
): (req: Request, ip: string) => string {
  return (req: Request, ip: string): string => {
    if (authConfig.type !== "apikey") return ipBucketKey(ip);
    const store = authConfig.store;
    if (!store || typeof store.peekSnapshot !== "function") {
      return ipBucketKey(ip);
    }
    const header = req.headers["x-api-key"];
    const presented = Array.isArray(header) ? header[0] : header;
    if (!presented) return ipBucketKey(ip);
    const known = matchApiKey(store.peekSnapshot(), presented);
    return known ? principalBucketKey(presented) : ipBucketKey(ip);
  };
}

/**
 * DF-2026-21: normalize one Express query value for the legacy /api/search
 * redirect. Strings pass through; a repeated parameter (string array) joins
 * with the same "," coercion the old string concatenation produced; nested
 * object shapes are not a documented search value and are dropped rather
 * than stringified into the Location. Returns undefined when nothing
 * forwardable is present.
 */
function stringifyLegacySearchValue(value: unknown): string | undefined {
  if (typeof value === "string") {
    return value;
  }
  if (
    Array.isArray(value) &&
    value.length > 0 &&
    value.every((entry) => typeof entry === "string")
  ) {
    return (value as string[]).join(",");
  }
  return undefined;
}

/**
 * Create Express app with MCP transport, auth, and rate limiting
 *
 * Middleware order (critical):
 * 0. Metrics surface construction (no middleware — just the registry)
 * 1. DNS rebinding protection (block bad hosts immediately)   → duckbrain_rejected_total{reason="dns_rebind"}
 * 1a. GET /metrics (auth- and limiter-exempt scrape surface, OBSDB-001)
 * 2. Rate limiting (catch abuse before auth processing; bucket =     → duckbrain_rejected_total{reason="rate_limit"}
 *    principal when the store knows the key, else peer IP — HARDEN-DUCKBRAIN-003 (B))
 * 2a. Read ledger (records every read incl. a 401)            → duckbrain_reads_total + duckbrain_read_duration_seconds
 * 3. Authentication (verify credentials)
 * 4. JSON body parser (after rate limit/auth to avoid parsing overhead on rejected requests)
 * 5. Routes
 *
 * OBSDB-002 ordering rule: the two guards above are the ONLY places a refusal
 * can be observed, because each of them answers without calling next(). No
 * downstream middleware — the read ledger included — can ever see a 429 or a
 * rebind 403, which is exactly why those responses were invisible before this
 * row. Their `onReject` hooks are wired to the same per-app metrics instance
 * the scrape surface serves, so both families always describe ONE process.
 *
 * @param options - Server configuration options
 */
export function createHttpServer(options: HttpServerOptions = {}): Express {
  const app = express();

  // The namespaces root is resolved BEFORE the metrics surface (OBSDB-005):
  // `duckbrain_storage_namespaces_bytes` has to measure the store this daemon
  // actually serves, not whatever a later default would resolve to. GAP-062:
  // server-side root = the config file's own directory, never cwd.
  const namespacesPath = path.resolve(
    options.namespacesPath ?? resolveNamespacesPath(),
  );

  // 0. The OBSDB-001/002 metrics surface. Built FIRST (it mounts nothing) so
  // the guards below can report refusals into it; the scrape ROUTE is still
  // mounted after the DNS guard, exactly as before.
  const httpMetrics = createHttpMetrics({
    // OBSDB-005: the storage gauges sample this store at scrape time, and the
    // recall counters mirror the counter file that lives beside it (the MCP
    // server appends there from a different process).
    namespacesPath,
    recallCounterFile: recallCounterFileFor(namespacesPath),
    // The SAME evaluator /health serves — never a second copy of the probe
    // logic (see evaluateHealth). Its own 30s reuse window keeps a scrape from
    // paying the 8.5s embed probe on every poll.
    //
    // The mapping is deliberately narrow: only id + healthy cross into the
    // metric. The probe's free-text `note` (hostnames, timeout text) and the
    // resolved model stay in the /health body and the logs — a note is not a
    // label value (spec §3).
    evaluateHealth: async () => {
      const evaluation = await evaluateHealth();
      return {
        status: evaluation.status,
        providers: evaluation.embedding.providers,
        durationsMs: evaluation.durationsMs,
      };
    },
  });

  // 1. DNS rebinding protection
  //
  // Always allows loopback; an operator reaching the server through a
  // side-door or reverse proxy (tailnet address/hostname, container gateway)
  // extends the list with --allowed-hosts / DUCKBRAIN_ALLOWED_HOSTS instead
  // of abandoning the check entirely with --bind-all. Hostnames are matched
  // with the port stripped, exactly as the guard compares them.
  const allowedHosts = [
    "localhost",
    "127.0.0.1",
    ...(options.allowedHosts ?? [])
      .map((entry) => entry.split(":")[0].trim())
      .filter(Boolean),
  ];
  if (options.bindAll) {
    // When binding to all interfaces, allow any hostname
    // User explicitly chose to expose the server
    app.use((_req: Request, _res: Response, next: NextFunction) => {
      next(); // Skip DNS rebinding check when bindAll
    });
  } else {
    // OBSDB-002: a rebind 403 is counted at the guard that emits it. It runs
    // before the limiter and the ledger, so nothing downstream can see it.
    app.use(
      dnsRebindingProtection(allowedHosts, (info) =>
        httpMetrics.observeRejection({
          reason: "dns_rebind",
          method: info.method,
          rawPath: info.path,
        }),
      ),
    );
  }

  // EXAMPLE-APP-001: CORS — including the preflight — must run BEFORE auth.
  //
  // This middleware used to sit AFTER authMiddleware, which made it unusable
  // in the only mode that needs it: a page served from another origin sends an
  // uncredentialed OPTIONS preflight first, authMiddleware answered 401 with no
  // CORS headers, and the browser then refused every real request (probe
  // 2026-11-05: OPTIONS /api/ns/taskboard/tables/cards -> 401, no ACAO). Two
  // more blockers were baked into the old header set: Allow-Methods omitted
  // PATCH (the generic table layer's update verb) and Allow-Headers omitted
  // X-API-Key (the only credential an apikey daemon accepts), so even a
  // preflight that got here would not have authorised a write.
  //
  // A preflight carries no data and no principal, so answering it grants
  // nothing: the actual request still runs the full auth + namespace/table
  // grant chain, and 401/403 responses now carry the CORS headers the browser
  // needs to SHOW the caller why it was refused. It sits ahead of the rate
  // limiter and the read ledger on purpose: a preflight is an uncredentialed
  // envelope (no body, no namespace, nothing to count) and counting it as a
  // read would inflate the ledger this daemon sells as its traffic truth. The
  // DNS-rebinding guard still runs first, and real requests keep their budget.
  app.use((req: Request, res: Response, next: NextFunction) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader(
      "Access-Control-Allow-Methods",
      "GET, POST, PUT, PATCH, DELETE, OPTIONS",
    );
    res.setHeader(
      "Access-Control-Allow-Headers",
      // REST-RANGE-001: `Range` is NOT a CORS-safelisted request header, so a
      // browser `.range()` fetch preflights unless it is listed here.
      // REST-IDEMPOTENCY-001: `Idempotency-Key` is likewise not safelisted.
      "Content-Type, Authorization, X-API-Key, Last-Event-ID, Accept, Range, Idempotency-Key, MCP-Protocol-Version, X-DuckBrain-Profiles",
    );
    // Response headers a browser app must be able to READ, not merely receive.
    res.setHeader(
      "Access-Control-Expose-Headers",
      // REST-RANGE-001: without `Content-Range` here, JS `headers.get(...)`
      // reads null even though the header arrived — a browser SDK would be
      // unable to see the page window it just fetched.
      "X-Durability, X-Durability-Configured, X-Durability-Degraded, X-Total-Count, Content-Range, X-RateLimit-Limit, X-RateLimit-Remaining, Idempotent-Replayed",
    );
    res.setHeader("Access-Control-Max-Age", "600");

    if (req.method === "OPTIONS") {
      res.status(204).end();
      return;
    }

    next();
  });

  // 2. Rate limiting (before auth to prevent credential stuffing/brute force)
  //
  // OBSDB-001: the Prometheus scrape surface is mounted HERE — after the
  // DNS-rebinding guard (so a scrape is host-checked exactly like /health) but
  // BEFORE the rate limiter and BEFORE authMiddleware. Both exceptions are
  // deliberate and required by the spec (§4): a throttled scrape must still
  // answer (otherwise a scrape storm, or one noisy client sharing the IP,
  // silently blinds the whole fleet), and /metrics carries no secret — it has
  // no per-user token by design, because a scrape credential would have to be
  // rotated on every monitor and a per-user token would be a cardinality
  // disaster. /health already sets this precedent: authMiddleware lets
  // req.path === "/health" through, and the dark-port watchdog reads it with
  // no credentials at all. The route is mounted by name (app.get) here so no
  // later middleware — rate limit, read ledger, auth, body parsers — can ever
  // be inserted in front of it by accident.
  app.get("/metrics", httpMetrics.handler);

  // Liveness probe, mounted with /metrics and for the same reason: the limiter
  // below is a per-IP token bucket, and on a daemon whose callers are all local
  // (agents, cron, MCP servers, supervisors) 127.0.0.1 is ONE bucket — so a
  // burst from any one caller throttled /health and made a healthy daemon
  // answer 429. Observed live 2026-11-03: 2 of 10 sequential /health probes
  // returned 429 while the process was healthy, which flipped the Hermes memory
  // provider to "unavailable" (its liveness check requires 200) and silently
  // disabled external memory for the session. A probe that can be throttled is
  // not a probe. Cost is bounded: the health evaluation reuses a 30s-TTL cached
  // embedding probe, so exempting this route cannot amplify upstream calls.
  app.get("/health", createHealthHandler());

  // 2b. Rate limiting is MOUNTED just below (after the credential store is
  // constructed, before authMiddleware): HARDEN-DUCKBRAIN-003 (B) keys each
  // bucket on the authenticated principal, so the mount needs the store in
  // hand. Position in the chain is unchanged — it still runs before auth, and
  // still before the read ledger.

  // 3. Authentication — production loads a validated, hot-reloadable store.
  // Inline authConfig remains the hermetic embed/test seam.
  // GAP-062: server-side root = the config file's own directory, never cwd
  // (the server must serve the same namespaces regardless of where it started).
  const authConfig: AuthConfig = {
    // The CLI front door is fail-closed by default. Embedded callers and
    // explicit --auth=none still provide an intentional local/test opt-out.
    ...(options.authConfig ?? { type: options.authType ?? "apikey" }),
  };
  if (
    !options.authConfig &&
    (authConfig.type !== "none" ||
      options.authFile !== undefined ||
      process.env.DUCKBRAIN_AUTH_FILE !== undefined)
  ) {
    const { authFilePath, explicit } = resolveAuthStorePath(options.authFile);
    if (explicit && !fs.existsSync(authFilePath)) {
      throw new Error(
        `--auth-file not found: ${authFilePath}. An explicit auth store ` +
          "must exist — refusing to fall back to the production " +
          "~/.duckbrain/auth.json (DB-GAP-043).",
      );
    }
    if (fs.existsSync(authFilePath)) {
      // DF-0924-07: an explicit auth store (flag or env) implies apikey
      // enforcement. Loading a store and then mounting the none backend is
      // how the daemon ended up serving /api/* unauthenticated (keyless GET
      // 200 / POST 201) while the operator believed the store was active.
      // An operator-set type (e.g. --auth=basic) still wins; only the
      // implicit default is upgraded. The prod default path (explicit=false)
      // is deliberately NOT auto-enabled — default behavior stays unchanged.
      if (explicit && authConfig.type === "none") {
        authConfig.type = "apikey";
        console.error(
          `[auth] --auth-file provided: auto-enabling apikey authentication (store: ${authFilePath})`,
        );
      }
      try {
        authConfig.store = new FileAuthStore(authFilePath);
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        if (explicit) {
          throw new Error(
            `Could not parse --auth-file ${authFilePath}: ${detail} (DB-GAP-043).`,
          );
        }
        // SUPA-4: an invalid default store is a fatal startup error too. A
        // malformed credential store must never silently become an empty one.
        throw new Error(`Could not load auth store ${authFilePath}: ${detail}`);
      }
    }
  }
  authConfig.auditDenial ??= createDenialAuditor(namespacesPath);

  // AUTH-TOKEN-MINT-001: the token-admin router writes through the SAME store
  // instance authMiddleware authenticates with. When the server holds a
  // FileAuthStore, its `.file` is the only path this route may ever write — in
  // particular it must NEVER fall back to `resolveAuthStorePath()`'s production
  // default, because an embedded/scratch daemon that did not open that file has
  // no business rewriting it (DB-GAP-041: a judge incident wiped 13 production
  // tokens that way).
  const authFileForTokens = (): string | undefined => {
    const store = authConfig.store as { file?: unknown } | undefined;
    return store && typeof store.file === "string" ? store.file : undefined;
  };
  setSerializerAuthorizationHook((request) =>
    authorizeTableAccess(request.principal, request.ns, request.table, "write"),
  );

  // 2b. Rate limiting (mounted here, still BEFORE auth in the chain).
  //
  // HARDEN-DUCKBRAIN-003 (B): the bucket is the PRINCIPAL, not the peer IP.
  // Every fleet caller on this host shares 127.0.0.1, so a per-IP bucket let
  // one agent's burst throttle every other agent (`/health` first — its 429
  // flipped the Hermes memory provider to "unavailable" on 2026-11-03 — then
  // ordinary reads). A caller presenting a key the credential store knows
  // spends from that key's own budget; anonymous callers and unrecognized
  // guesses stay on the peer-IP bucket, so credential stuffing is still
  // bounded by address. The limiter stays ahead of authMiddleware so a bad
  // credential cannot cost a password/store lookup per attempt.
  const rateLimitConfig: RateLimitConfig = {
    requestsPerMinute: options.rateLimit ?? 100,
    bucketKeyOf: createBucketKeyResolver(authConfig),
    // OBSDB-002: the 429 is emitted HERE, upstream of the ledger. Count it
    // where it happens; the metrics module normalizes the route, so the raw
    // path never reaches a label.
    onReject: (info) =>
      httpMetrics.observeRejection({
        reason: "rate_limit",
        method: info.method,
        rawPath: info.path,
      }),
  };
  app.use(rateLimitMiddleware(rateLimitConfig));


  // OBS-DUCKBRAIN-001: per-route read ledger. Mounted immediately BEFORE auth
  // so an auth-FAILED read is recorded too — authMiddleware answers 401 and
  // never calls next(), so a ledger mounted after it would see nothing. The
  // middleware is safe here: classification is path/method-only, the namespace
  // comes from the request's own explicit scope (?namespace= or path param),
  // and the append is non-blocking — a ledger failure can never break a
  // served response. Only GET/HEAD on the documented read routes produce
  // rows; writes, /health, /stats and the /api/reads query surface itself are
  // never recorded. DNS-rebinding and rate-limit blocks stay unrecorded
  // (hostile/unproven traffic is the denial auditor's domain, not a read).
  // OBSDB-001: `onRead` mirrors every row this middleware records into the
  // in-process `duckbrain_reads_total` counter, using the row's ALREADY
  // normalized route template (the same truth table), so the metric can never
  // carry a raw URL. Mounted at the same point, before auth, so a 401'd read is
  // counted exactly as it is audited.
  app.use(
    createReadLedgerMiddleware(createReadLedgerStore(namespacesPath), {
      onRead: httpMetrics.observeRead,
    }),
  );

  app.use(authMiddleware(authConfig));

  // 5. Body parsers (after rate limit and auth)
  // DB-SUPA-3 REWORK: the generic table→REST layer (src/http/routes/tables.ts)
  // accepts batch inserts as `application/x-ndjson`. express.json() never
  // matches that content type, so without a text parser the request stream is
  // left unconsumed, req.body stays undefined, and every live NDJSON insert
  // 400s with "NDJSON body required" — the exact defect the module battery
  // missed because its hand-built test app mounted its own parser. Scoped to
  // the tables mounts so every other route's JSON parsing semantics are
  // byte-for-byte unchanged; ordered BEFORE express.json() so an x-ndjson
  // body is consumed here and the JSON parser simply skips the mismatched
  // content type.
  app.use(
    "/api/ns/:ns/tables",
    express.text({ type: "application/x-ndjson", limit: "1mb" }),
  );
  // JSON body limit: express's 100kb default 500s (PayloadTooLargeError)
  // scheduler fleet-event replays — /fleet/events payloads run ~97KB of text
  // and serialize past the default once escaped, so the sync spool burns
  // retries until the 50-strike prune drops the event (proven 2026-11-25,
  // events 1428483/1433615). 10mb covers the largest observed replays with
  // headroom; auth + rate limit still gate the write path.
  app.use(express.json({ limit: "10mb" }));

  // Health check — registered ABOVE, with /metrics and before the rate limiter,
  // so a throttled caller can never make a healthy daemon look dead.

  // Stats
  app.get("/stats", statsHandler);

  // API Routes (new REST API)
  app.use("/api/memories", createMemoryRoutes);
  app.use("/api/keys", createKeyRoutes);
  app.use("/api/namespaces", createNamespaceRoutes);
  app.use("/api/events", createEventsRoutes);
  app.use("/api/compaction", createCompactionRoutes);
  // AUTH-TOKEN-MINT-001: admin-only token management. The store instance is
  // the one authMiddleware authenticates with, so a mint is live immediately;
  // every row is audited to `.duckbrain-audit/tokens.jsonl`.
  app.use(
    "/api/admin/tokens",
    createAdminTokenRoutes({
      store: authConfig.store as WritableTokenStore | undefined,
      authFile: authFileForTokens(),
      namespacesPath,
      audit: createTokenAuditor(namespacesPath),
    }),
  );
  app.use("/api/ops", createOpsRoutes);
  // SURFACE-S3-001: object-store verbs under the namespace they touch, so the
  // namespace grant is graded on the same value the handler acts on.
  app.use("/api/ns/:ns/s3", createS3Routes());

  // DB-SUPA-3: generic table→REST resource layer (declared tables only).
  // The factory is CALLED (passing the function itself would install it as
  // dead middleware) and mounted at the :ns prefix so mergeParams surfaces
  // req.params.ns inside the routes. The tables instance serves the table
  // routes; the openapi.json instance's "/" route serves the registry doc.
  app.use("/api/ns/:ns/tables", createTableRoutes());
  app.use("/api/ns/:ns/openapi.json", createNamespaceOpenApiRoutes());
  // QUERY-HTTP-001: POST /api/ns/:ns/query — read-only SELECT with the raw-SQL
  // grant (requireNamespaceGrant + requireRawSqlGrant) mounted, same policy
  // and row cap as MCP. The :ns param is graded by both gates (mergeParams).
  app.use("/api/ns/:ns/query", createQueryRoutes(namespacesPath));

  // DB-SUPA-5: committed append-log change feed (SSE). Mounted after the auth
  // middleware so every subscription carries a SUPA-4 principal, and before
  // errorHandler so a rejected subscription gets its documented JSON error
  // code (400/403/410/500) with no partial event stream. It shares no
  // connection state with the legacy /api/events scaffold above.
  app.use(REALTIME_ROUTE_PATH, createRealtimeRoutes());

  // Legacy namespaces — delegate to real MCP tool
  app.get("/namespaces", async (req: Request, res: Response) => {
    // card t_667d7e6c: this legacy listing grades the caller's token grant
    // like `/api/namespaces` — pass the authenticated principal so the rows
    // are filtered to it. `result.currentNamespace` is undefined when the
    // active namespace is outside the grant, and an undefined value drops out
    // of the JSON body (the key is omitted, not null).
    const result = await listNamespacesTool(
      {},
      { principal: getPrincipal(req) },
    );
    if (!result.success) {
      res
        .status(500)
        .json({ error: result.error || "Failed to list namespaces" });
      return;
    }
    const namespaces = result.namespaces.map((ns: any) => ns.name);
    res.json({ namespaces, currentNamespace: result.currentNamespace });
  });

  // Users list — extracts unique authors from namespace commit history
  app.use("/users", createUsersRoutes);

  // Activity feed — returns recent memory activity across all namespaces
  app.use("/activity", createActivityRoutes);

  // OBS-DUCKBRAIN-001: read-ledger query surface — aggregate the read ledger
  // over an arbitrary historical ts window (queryable far older than process
  // uptime because the ledger is durable on disk). Auth-gated like the
  // sibling API mounts; scoped principals are confined to their grants.
  app.use("/api/reads", createReadsRoutes());

  // DB-GAP-66: session activity receipts — bounded, idempotent ingest of
  // session_activity_receipt/v1 rows plus the skill-exposure and
  // session-counter query surfaces. Auth-gated like the sibling API mounts.
  app.use("/api/receipts", createReceiptsRoutes());

  // DF-2026-28: Memory Fabric protocol verbs (/api/fabric/v1/*) — the plugin
  // wire family over the declared-table substrate. Auth-gated like sibling
  // API mounts; every request is X-Fabric-Version gated (fail-closed 400).
  app.use("/api/fabric/v1", createFabricRoutes());
  // DF-2026-30/31: sibling verbs of the same fabric family. Each router owns
  // its verb path and its own fail-closed version gate.
  app.use("/api/fabric/v1", createFabricRecordsValidateRoutes());
  app.use("/api/fabric/v1", createFabricBindingRoutes());
  // DF-2026-36: the guarded records WRITE — records:validate's closed set is
  // mandatory server-side before persistence; valid writes receipt into the
  // fabric ledger. Writer-token + namespace tableGrants gated like mounts.
  app.use("/api/fabric/v1", createFabricRecordsRoutes());
  app.use("/api/fabric/v1", createFabricScopedRecordsRoutes());
  // DF-2026-33: fabric receipt ledger + Source x Filter x Mode views.
  app.use("/api/fabric/v1", createFabricReceiptRoutes());

  // Legacy API stubs (redirect to new endpoints)
  app.get("/api/tree", (req: Request, res: Response) => {
    res.redirect(301, "/api/keys?prefix=" + (req.query.prefix || "/"));
  });

  app.get("/api/timeline", (req: Request, res: Response) => {
    res.redirect(301, "/api/memories?limit=" + (req.query.limit || "50"));
  });

  app.get("/api/search", (req: Request, res: Response) => {
    // DF-2026-21: the legacy search alias used to forward only `q` via raw
    // string concatenation, so `contains`, `namespace`, `limit` and
    // `allNamespaces` were silently dropped (dogfood 2026-11-08: a request
    // carrying contains=real%20user&namespace=dogfood-realuse got back
    // `Location: /api/memories?q=`), and any value with a reserved
    // character (&, =, #, space) corrupted the Location itself. Forward the
    // documented search query names when present, encoded via
    // URLSearchParams so no value can smuggle a second parameter into the
    // target. `q` stays present even when empty to preserve the historical
    // `/api/memories?q=` contract the docs table and existing clients rely
    // on; the memories route refuses unknown params (DF-0926-02), so
    // anything else is NOT forwarded — clients must hit /api/memories
    // directly for the wider documented surface.
    const query = (req.query ?? {}) as Record<string, unknown>;
    const target = new URLSearchParams();
    target.set("q", stringifyLegacySearchValue(query.q) ?? "");
    for (const name of [
      "contains",
      "namespace",
      "limit",
      "allNamespaces",
    ] as const) {
      const value = stringifyLegacySearchValue(query[name]);
      if (value !== undefined) {
        target.set(name, value);
      }
    }
    // URLSearchParams serializes spaces as `+` (form encoding). Percent
    // bytes are unambiguous for every client that follows a Location
    // header, so normalize before handing the target to Express.
    res.redirect(301, "/api/memories?" + target.toString().replace(/\+/g, "%20"));
  });

  // Error handling (must be after all routes)

  // Retain validation for compatibility, but never dispatch a child process:
  // arbitrary CLI flags cannot be safely constrained to a principal's grants.
  const CLI_COMMAND_WHITELIST = new Set([
    "remember",
    "recall",
    "list-keys",
    "forget",
    "config",
    "namespaces",
    "namespace",
    "pull",
    "push",
    "remote",
    "status",
    "token",
    "squash",
    "ssh-test",
    "ssh-connect",
    "servers",
  ]);

  // Security limits for CLI arguments (prevents DoS via memory/time exhaustion)
  const CLI_MAX_ARGS = 100;
  const CLI_MAX_ARG_LENGTH = 4096;

  /**
   * Validate CLI arguments for security.
   * Rejects path traversal, null bytes, newlines, and excessive sizes.
   *
   * @returns { valid: true } or { valid: false; error: string }
   */
  function validateCliArgs(
    args: unknown,
  ): { valid: true } | { valid: false; error: string } {
    // Args must be an array of strings (or absent)
    if (args === undefined || args === null) {
      return { valid: true };
    }

    if (!Array.isArray(args)) {
      return { valid: false, error: "args must be an array of strings" };
    }

    // Reject too many args (DoS prevention)
    if (args.length > CLI_MAX_ARGS) {
      return { valid: false, error: `args exceeds maximum of ${CLI_MAX_ARGS}` };
    }

    for (let i = 0; i < args.length; i++) {
      const arg = args[i];

      // Each arg must be a string
      if (typeof arg !== "string") {
        return { valid: false, error: "args must be an array of strings" };
      }

      // Reject excessively long args (DoS prevention)
      if (arg.length > CLI_MAX_ARG_LENGTH) {
        return {
          valid: false,
          error: `arg[${i}] exceeds maximum length of ${CLI_MAX_ARG_LENGTH} characters`,
        };
      }

      // Reject null byte injection — can cause C-level string truncation in
      // child processes and libraries, bypassing downstream validation.
      if (arg.includes("\x00")) {
        return { valid: false, error: `arg[${i}] contains null byte` };
      }

      // Reject newline injection — prevents log injection, command splitting in
      // downstream CLI parsers, and HTTP header injection through stderr/stdout.
      if (arg.includes("\n") || arg.includes("\r")) {
        return { valid: false, error: `arg[${i}] contains newline character` };
      }

      // Reject path traversal — blocks attempts to read/write files outside
      // the intended directories via subcommands that process file paths.
      if (
        arg.includes("..") &&
        (arg.startsWith("..") ||
          arg.includes("/..") ||
          arg.includes("\\..") ||
          arg === "..")
      ) {
        return {
          valid: false,
          error: `arg[${i}] contains path traversal sequence`,
        };
      }
    }

    return { valid: true };
  }

  app.post("/cli", async (req: Request, res: Response) => {
    const principal = getPrincipal(req);
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const argsHash = createHash("sha256")
      .update(JSON.stringify(body.args ?? null))
      .digest("hex");
    try {
      const dir = path.join(namespacesPath, ".duckbrain-audit");
      fs.mkdirSync(dir, { recursive: true });
      fs.appendFileSync(path.join(dir, "cli.jsonl"), JSON.stringify({
        ts: new Date().toISOString(), principal: principal?.name ?? null,
        command: typeof body.command === "string" ? body.command : null,
        argsHash, outcome: "denied",
      }) + "\n", { encoding: "utf8", mode: 0o600 });
    } catch {
      res.status(503).json({ error: "CLI execution disabled; audit unavailable" });
      return;
    }
    // No child process is ever spawned: remote CLI execution is disabled because
    // arbitrary CLI flags cannot be constrained to a principal's namespace/role
    // grants. Validation is retained so malformed requests still answer 400, but
    // every well-formed request — authenticated or not — is denied below.
    try {
      const { command, args: cmdArgs } = body;

      // Input validation: command must be a non-empty string
      if (!command || typeof command !== "string") {
        res.status(400).json({ error: "Missing or invalid command" });
        return;
      }

      // Command whitelist: reject disallowed commands
      if (!CLI_COMMAND_WHITELIST.has(command)) {
        res.status(403).json({ error: `Command not allowed: ${command}` });
        return;
      }

      // Args security validation
      const argsValidation = validateCliArgs(cmdArgs);
      if (!argsValidation.valid) {
        res.status(400).json({ error: argsValidation.error });
        return;
      }

      res.status(403).json({ error: "Remote CLI execution is disabled" });
      return;
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : "Internal error",
      });
    }
  });

  // Streamable HTTP transport for MCP.
  //
  // Tools are registered on the singleton server exactly once (registerTools()
  // throws "Tool <name> is already registered" if called twice; the module-scope
  // mcpToolsRegistered flag guards against repeat createHttpServer() calls). In
  // stateless
  // mode (sessionIdGenerator: undefined) the SDK requires a *fresh* transport per
  // request — reusing one throws "Stateless transport cannot be reused across
  // requests". So each request gets a new transport that is connected, used, and
  // then closed, which releases the singleton server to connect again next time.
  //
  // Requests are serialized with a mutex because the singleton server accepts only
  // one transport at a time — a second overlapping server.connect() throws
  // "Already connected to a transport".
  if (!mcpToolsRegistered) {
    registerTools();
    installProfilesListInterception();
    // DOGFOOD-037: invalid-args tool calls carry a machine-readable error
    // (parseable INVALID_ARGUMENTS JSON, not 'MCP error -32602' prose).
    installInvalidArgsErrorContract();
    mcpToolsRegistered = true;
  }
  const mcpMutex = new Mutex();

  const handleMcpRequest = (
    req: Request,
    res: Response,
    parsedBody?: unknown,
  ): Promise<void> =>
    mcpMutex.runExclusive(async () => {
      // DOGFOOD-025: the auth middleware runs before /mcp, so an
      // authenticated request (--auth=apikey / basic) carries its principal
      // here; auth=none leaves it undefined and MCP tools keep their
      // local-mode fallbacks. Requests are serialized through mcpMutex, so
      // setting the module-scope slot here and clearing it in finally is
      // single-flight safe (see getMcpRequestPrincipal below).
      mcpRequestPrincipal = getPrincipal(req);
      // MCP-CONNECTION-PROFILES-001: bind the REQUEST-scoped profile
      // selection (X-DuckBrain-Profiles header) for this request only.
      // Visibility state, never authorization — tools/call ignores it.
      setRequestSelection(
        parseProfilesHeader(req.headers["x-duckbrain-profiles"]),
      );
      // SUPA-4 (audit-every-denial): expose the SAME request-scoped denial
      // auditor the REST middlewares audit through (the auth middleware
      // installed it on this request) so an MCP tool refusal writes its
      // denial row to the shared sink instead of vanishing. Bound to the
      // request, and cleared with the principal when the call completes.
      mcpRequestAuditDenial = (event) => auditRequestDenial(req, event);
      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
        // Return a single JSON response per request instead of an open SSE
        // stream, so each stateless request completes and releases promptly.
        enableJsonResponse: true,
      });
      try {
        await server.connect(transport);
        await transport.handleRequest(req, res, parsedBody);
      } finally {
        await transport.close().catch(() => {});
        mcpRequestPrincipal = undefined;
        mcpRequestAuditDenial = undefined;
        // Profile selection is request-scoped like the principal slot.
        setRequestSelection(undefined);
      }
    });

  app.post("/mcp", async (req: Request, res: Response) => {
    try {
      // express.json() has already consumed the request stream, so pass the
      // parsed body to the transport explicitly.
      await handleMcpRequest(req, res, req.body);
    } catch (error) {
      console.error("MCP request error:", error);
      if (!res.headersSent) {
        res.status(500).json({ error: "Internal server error" });
      }
    }
  });

  // GET opens the optional server-to-client SSE stream. DuckBrain is
  // request/response only (no server-initiated messages) and the singleton server
  // cannot hold a long-lived GET stream while also answering POSTs, so this
  // endpoint does not offer it. Per the MCP spec, return 405; the Streamable HTTP
  // client treats 405 as "no SSE stream here" and continues with POST only.
  app.get("/mcp", (_req: Request, res: Response) => {
    res
      .status(405)
      .set("Allow", "POST")
      .json({
        jsonrpc: "2.0",
        error: {
          code: -32000,
          message:
            "Method Not Allowed: this endpoint does not offer a GET SSE stream",
        },
        id: null,
      });
  });

  // DF-0924-08: serve the built Web UI when packages/ui/dist exists.
  //
  // Mounted AFTER every API route (so /api/*, /namespaces, /users, /activity,
  // /mcp, /health, /stats all win) but BEFORE the JSON 404 handler: any path
  // not claimed by an API mount falls through to the static assets, and
  // anything that is not a real file on disk falls through to the SPA index
  // (express.static ends the chain for misses, the sendFile handler answers).
  // When dist is missing (fresh clone that skipped `pnpm build`), GET /
  // returns a pointed JSON hint instead of the bare ROUTE_NOT_FOUND 404.
  //
  // This is pre-auth-tail, same as every API route: an apikey-mode daemon
  // still requires the X-API-Key header for HTML requests, which browsers do
  // not send — so UI visitors on an apikey daemon get the auth 401 JSON.
  // That is correct behavior (the UI itself sends the header via
  // packages/ui/src/lib/api-client.ts), just documented here so nobody
  // "fixes" it by moving this mount before authMiddleware.
  const uiDistDir = resolveUiDistDir();
  if (fs.existsSync(path.join(uiDistDir, "index.html"))) {
    app.use(express.static(uiDistDir, { index: "index.html" }));
    // Express 5 (path-to-regexp v8) requires a NAMED wildcard — a bare "*"
    // throws at mount time. API-prefixed misses fall through to the JSON
    // notFoundHandler: a wrong API call must stay a machine-readable 404,
    // never an HTML shell.
    app.get("/*splat", (req: Request, res: Response, next: NextFunction) => {
      if (req.path === "/api" || req.path.startsWith("/api/")) {
        next();
        return;
      }
      res.sendFile(path.join(uiDistDir, "index.html"));
    });
  } else {
    app.get("/", (_req: Request, res: Response) => {
      res.status(404).json({
        error:
          "Web UI not built. Run `pnpm install && pnpm build` in the repo root (builds packages/ui), then restart the daemon. See the README Web UI section.",
        code: "UI_NOT_BUILT",
      });
    });
  }

  app.use(errorHandler);
  app.use(notFoundHandler);

  return app;
}

// DOGFOOD-025: module-scope slot holding the authenticated principal of the
// MCP request currently being served. The /mcp route sets it inside its
// mutex (single-flight — requests are serialized) and clears it in finally;
// MCP tool handlers read it via getMcpRequestPrincipal(). In stdio/local
// (auth=none) mode nothing ever sets it, so it stays undefined and tools
// keep their git-config author fallback. The stdio entry point never calls
// createHttpServer, so the singleton MCP server's stdio session is
// unaffected by this slot.
let mcpRequestPrincipal: AuthPrincipal | undefined;

/**
 * SUPA-4: module-scope slot holding the denial auditor of the MCP request
 * currently being served — the same request-scoped sink
 * `requireNamespaceGrant` / `requireTableGrant` audit through on the REST
 * routes. Set inside the /mcp mutex (single-flight) and cleared in finally;
 * MCP tool handlers reach it via `getMcpRequestDenialAuditor()`, which is how
 * a refusal taken below the transport lands an audit row.
 */
let mcpRequestAuditDenial: DenialAuditor | undefined;

/**
 * DOGFOOD-025: resolve the authenticated principal of the in-flight MCP
 * request, if any.
 *
 * Returns undefined for stdio transports and auth=none local mode — MCP
 * tools then fall back to their client-supplied author / git-config
 * behavior, which must stay unchanged.
 */
export function getMcpRequestPrincipal(): AuthPrincipal | undefined {
  return mcpRequestPrincipal;
}

/**
 * SUPA-4 (audit-every-denial): resolve the denial auditor of the in-flight
 * MCP request, if any.
 *
 * Returns undefined for stdio transports, auth=none local mode and embedders
 * that installed no auditor — a refusal is then returned un-audited (the
 * legacy behavior) and nothing blocks on audit I/O.
 */
export function getMcpRequestDenialAuditor(): DenialAuditor | undefined {
  return mcpRequestAuditDenial;
}

/**
 * Listen on a Unix domain socket with correct filesystem permissions.
 *
 * Removes a stale socket file, binds, then applies chmod (default 0660) and
 * optional chown to a group. Shared by startHttpMode and tests/embedders.
 *
 * @param app Express app to serve
 * @param socketPath Unix socket path
 * @param opts Permissions: socketMode (octal string), socketGroup (name or GID)
 * @returns the listening http.Server
 */
export function listenOnSocket(
  app: Express,
  socketPath: string,
  opts: { socketMode?: string; socketGroup?: string } = {},
): Promise<http.Server> {
  const socketMode = opts.socketMode ?? "0660";

  return new Promise((resolve, reject) => {
    // Remove stale socket file if present (previous crash may have left it)
    try {
      if (fs.existsSync(socketPath)) {
        fs.unlinkSync(socketPath);
        console.error(`[duckbrain] Removed stale socket file: ${socketPath}`);
      }
    } catch (e) {
      console.error(
        `[duckbrain] Warning: could not remove stale socket ${socketPath}:`,
        e,
      );
    }

    const server = app.listen(socketPath, () => {
      // Apply filesystem permissions after bind
      try {
        const mode = parseInt(socketMode, 8);
        if (!Number.isNaN(mode)) {
          fs.chmodSync(socketPath, mode);
        }
        if (opts.socketGroup) {
          // Resolve group name to GID (or accept numeric GID directly)
          let gid: number;
          const numeric = parseInt(opts.socketGroup, 10);
          if (!Number.isNaN(numeric)) {
            gid = numeric;
          } else {
            const { execSync } = require("child_process");
            gid = parseInt(
              execSync(`getent group ${opts.socketGroup} | cut -d: -f3`)
                .toString()
                .trim(),
              10,
            );
          }
          fs.chownSync(socketPath, -1, gid);
        }
        console.error(
          `[duckbrain] HTTP server listening on Unix socket ${socketPath} (mode ${socketMode})`,
        );
      } catch (e) {
        console.error(
          `[duckbrain] Warning: could not set socket permissions:`,
          e,
        );
      }
      resolve(server);
    });

    server.on("error", reject);
  });
}

/**
 * Bind a TCP listener and settle only when the outcome is certain.
 *
 * DF-0926-01: Node can deliver the 'listening' callback BEFORE the 'error'
 * event on the SAME server when the port is taken (measured: listening cb at
 * t+4ms, EADDRINUSE at t+5ms — the kernel refuses the bind asynchronously
 * after listen() was called). A promise that resolves directly inside the
 * listening callback therefore settles the start as a success first, and the
 * later error event is swallowed by the already-resolved promise: the daemon
 * printed its "started" banner, wrote a pidfile, and exited 0 without serving
 * anything. The fix is to defer the resolution one macrotask turn: a pending
 * error event always wins the race, and a genuine bind stays genuine because
 * the callback does not fire for a server that will error.
 *
 * @param app Express app to listen with
 * @param port TCP port to bind
 * @param host Interface to bind
 */
function listenTcp(
  app: Express,
  port: number,
  host: string,
): Promise<http.Server> {
  return new Promise<http.Server>((resolve, reject) => {
    let settled = false;
    const httpServer = app.listen(port, host, () => {
      // Let an in-flight error event (EADDRINUSE) claim the failure first.
      setImmediate(() => {
        if (settled) return;
        settled = true;
        resolve(httpServer);
      });
    });
    httpServer.on("error", (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    });
  });
}

/**
 * Start HTTP server
 *
 * Listens on TCP (port) and, if `options.socket` is set, on a Unix domain
 * socket. Socket permissions are applied via chmod/chown after bind so the
 * file is created with the requested mode (default 0660) and optional group.
 *
 * Lifecycle (DF-0926-01): the TCP bind happens FIRST; the success banner,
 * stale-pidfile cleanup, and pidfile write only run after the port is
 * actually bound. A failed bind rejects before any of those side effects,
 * and the catch path below exits nonzero — a conflicting daemon can no
 * longer announce success, clobber a live pidfile, or exit 0.
 *
 * @param options Server options
 */
export async function startHttpMode(
  options: HttpServerOptions = {},
): Promise<void> {
  const { port = 3000, bindAll = false, socket, socketMode = "0660" } = options;
  const host = bindAll ? "0.0.0.0" : "127.0.0.1";
  const pidFile = httpPidFilePath(port, socket);

  try {
    const app = createHttpServer(options);
    const servers: http.Server[] = [];

    // Start TCP listener (always, unless socket-only mode is requested via port 0)
    const httpServer = await listenTcp(app, port, host);
    servers.push(httpServer);
    console.error(`[duckbrain] HTTP server started at http://${host}:${port}`);

    // AUG-096: warm per-namespace DuckDB singletons + first partition scans
    // in the background. Fire-and-forget AFTER the bind — never delays
    // listen(), never affects traffic (failure-tolerant by contract,
    // DUCKBRAIN_WARM_NAMESPACES=0 disables).
    startNamespaceWarmup().catch(() => {});

    // DB-5: schema-adoption startup probe — WARN ONLY. Lists namespaces
    // receiving writes without a schema.json declaration. Never refuses a
    // write and never fails startup (best-effort by contract, mirroring the
    // warmup above).
    try {
      warnUndeclaredWrites();
    } catch {
      // The probe is best-effort by contract.
    }

    // Graceful shutdown
    const shutdown = () => {
      // Remove PID file on shutdown
      try {
        if (fs.existsSync(pidFile)) {
          fs.unlinkSync(pidFile);
        }
      } catch (e) {
        // Ignore cleanup errors
      }

      // Remove socket file if present
      if (socket) {
        try {
          if (fs.existsSync(socket)) {
            fs.unlinkSync(socket);
          }
        } catch (e) {
          // Ignore cleanup errors
        }
      }

      Promise.all(
        servers.map(
          (s) =>
            new Promise<void>((r) => {
              s.close(() => r());
            }),
        ),
      ).then(async () => {
        // SUPA-1 (AC-7): drain the durability barrier BEFORE the debounced
        // commit flush — every fsync-mode append has already hit its barrier
        // (appends are synchronous), and the SUPA-2 serializer's queued
        // appends hook into drainDurableWrites() once it lands. Commit flush
        // last: it is the history transport, not the durability mechanism.
        await drainDurableWrites().catch(() => {});
        // OPS-006: give async git work already in flight (commit + push
        // spawned off the event loop) a bounded chance to land before the
        // windows that never fired are flushed synchronously below. Bounded
        // and best-effort by contract — shutdown never hangs on git.
        try {
          await drainAsyncCommits();
        } catch {
          // Git is best-effort — never block shutdown on it.
        }
        try {
          flushAllCommits();
        } catch {
          // Git is best-effort — never block shutdown on it.
        }
        await stopServer();
        process.exit(0);
      });
    };

    process.on("SIGINT", shutdown);
    process.on("SIGTERM", shutdown);

    // Write PID to local file for easy management. If a previous instance
    // crashed and left a pidfile whose PID is no longer alive, remove it
    // first so a dead pid never shadows the live server (DOGFOOD-016).
    //
    // Best-effort, mirroring cleanupStalePidFile's contract: the pidfile is
    // bookkeeping for `scoped-stop` / `server_status`, and the TCP listener
    // is ALREADY bound and serving by this point. A shared temp dir can hold
    // a pidfile owned by another user (a root-run instance, a container)
    // whose unlink+rewrite is refused with EACCES, and a read-only data dir
    // refuses the write outright — neither may take down a ready server, and
    // neither has anything to do with the flag/port the caller asked for.
    cleanupStalePidFile(pidFile);
    try {
      fs.writeFileSync(pidFile, process.pid.toString());
      console.error(`[duckbrain] PID written to: ${pidFile}`);
    } catch (error) {
      console.error(
        `[duckbrain] Could not write pidfile ${pidFile}: ${
          error instanceof Error ? error.message : String(error)
        } — continuing without it (server is already listening)`,
      );
    }

    // Start Unix socket listener if requested
    if (socket) {
      const socketServer = await listenOnSocket(app, socket, {
        socketMode,
        socketGroup: options.socketGroup,
      });
      servers.push(socketServer);
    }

    // Keep process alive — servers array holds listeners; also prevent
    // premature exit when only socket listening.
    console.error("[duckbrain] HTTP server ready");
  } catch (error) {
    // QA-DUCKBRAIN-021: a corrupt/invalid config file must never degrade into
    // "healthy daemon serving a different root". createHttpServer() resolves the
    // store root before bind, so this is a boot-time refusal: one actionable
    // line, non-zero exit, no stack spew.
    if (error instanceof ConfigFileError) {
      console.error(`[duckbrain] ${error.message}`);
      process.exit(1);
    }
    console.error("[duckbrain] Failed to start HTTP server:", error);
    process.exit(1);
  }
}

/**
 * HTTP-HELP-001: the `duckbrain http` front door (help short-circuit, flag
 * parsing, server start), extracted from bin/duckbrain.ts so vitest can
 * drive it in-process — the bin entry module runs closeAllConnections() and
 * main() at import time and must never be imported by a test.
 *
 * A bare `--help` or `-h` ANYWHERE in the args is answered with the http
 * options block on STDOUT and an immediate return — before any flag parsing
 * and WITHOUT calling start(). The production start() is startHttpMode, the
 * only caller of createHttpServer() on this path, so "start not called"
 * transitively proves the server is never constructed for a help request.
 * With no --help the behavior is identical to the pre-extraction bin case:
 * same flags, same space/`=` forms, same defaults (port 3000, authType
 * "apikey", rateLimit 100). REVIEW-DUCKBRAIN-006 flipped authType's default
 * from "none" to "apikey": the flag vocabulary and parse shape are
 * unchanged, only the no-flag fallback moved to the fail-closed value, and
 * an explicit --auth=none now prints a loud unauthenticated-mode warning on
 * stderr.
 *
 * `helped: true` lets the bin entry exit 0 immediately after printing help.
 */
export interface HttpCommandStartOptions {
  port: number;
  authType: "none" | "basic" | "apikey";
  authFile?: string;
  rateLimit: number;
  bindAll: boolean;
  allowedHosts?: string[];
  socket?: string;
  socketMode?: string;
  socketGroup?: string;
}

export interface HttpCommandResult {
  /** True when a help request was answered; no server was started. */
  helped: boolean;
}

/**
 * Print the `duckbrain http` options block to STDOUT.
 *
 * Mirrors the real flag list parsed below / HttpServerOptions (port,
 * bind-all, auth, auth-file, rate-limit, unix-socket family) and the
 * documented defaults, so `http --help` never drifts from what the command
 * actually accepts.
 */
function printHttpHelp(): void {
  console.log(
    `
Usage: duckbrain http [options]

Start the DuckBrain server with HTTP transport (MCP-over-HTTP + REST API).

Options:
  --port=PORT              HTTP server port (default: 3000)
  --bind-all               Bind to all interfaces (0.0.0.0) instead of localhost
  --allowed-hosts=H1,H2    Extra Host-header values the DNS-rebinding guard
                           accepts (repeatable and/or comma-separated; env:
                           DUCKBRAIN_ALLOWED_HOSTS). Use this when the
                           server is reached through a side-door or reverse
                           proxy (e.g. a tailnet address) so it can stay
                           bound to loopback instead of --bind-all.
  --auth=TYPE              Authentication type: none, basic, apikey
                           (default: apikey — a fresh daemon requires
                           API keys; --auth=none is an EXPLICIT UNSAFE
                           opt-out that serves unauthenticated reads
                           and writes, for local/test use only)
  --auth-file=PATH         Read auth users/apiKeys from PATH instead of
                           ~/.duckbrain/auth.json (env: DUCKBRAIN_AUTH_FILE);
                           the file must exist — for scratch/test daemons
  --rate-limit=N           Requests per minute per IP (default: 100)
  --unix-socket=PATH       Also listen on a Unix domain socket at PATH
                           (enables MCP-over-HTTP and CLI access via socket)
  --unix-socket-mode=OCTAL Socket file permissions (default: 0660)
  --unix-socket-group=NAME Chown socket to group NAME or numeric GID
  --help, -h               Show this help message

Examples:
  duckbrain http --port=3000
  duckbrain http --auth=basic --rate-limit=60
  duckbrain http --bind-all --port=8080
  duckbrain http --unix-socket=/run/duckbrain.sock
  duckbrain http --allowed-hosts=100.97.236.14,memory.example.ts.net
`.trim(),
  );
}

export async function handleHttpCommand(
  args: string[],
  deps: { start?: (options: HttpCommandStartOptions) => Promise<void> } = {},
): Promise<HttpCommandResult> {
  // HTTP-HELP-001: help FIRST — a bare --help/-h anywhere in the args is a
  // help request, never a server start. The old code ignored --help and
  // went straight to startHttpMode, binding :3000 (EADDRINUSE under an
  // already-running daemon) or silently starting a server on a free port.
  if (args.includes("--help") || args.includes("-h")) {
    printHttpHelp();
    return { helped: true };
  }

  const start = deps.start ?? startHttpMode;

  // Support both --port=9000 and --port 9000 formats
  const portIdx = args.findIndex(
    (arg) => arg === "--port" || arg.startsWith("--port="),
  );
  const bindAllIdx = args.findIndex((arg) => arg === "--bind-all");
  const authIdx = args.findIndex(
    (arg) => arg === "--auth" || arg.startsWith("--auth="),
  );
  const authFileIdx = args.findIndex(
    (arg) => arg === "--auth-file" || arg.startsWith("--auth-file="),
  );
  const rateLimitIdx = args.findIndex(
    (arg) => arg === "--rate-limit" || arg.startsWith("--rate-limit="),
  );
  const socketIdx = args.findIndex(
    (arg) => arg === "--unix-socket" || arg.startsWith("--unix-socket="),
  );
  const socketModeIdx = args.findIndex(
    (arg) =>
      arg === "--unix-socket-mode" || arg.startsWith("--unix-socket-mode="),
  );
  const socketGroupIdx = args.findIndex(
    (arg) =>
      arg === "--unix-socket-group" || arg.startsWith("--unix-socket-group="),
  );

  const port =
    portIdx !== -1
      ? args[portIdx].includes("=")
        ? parseInt(args[portIdx].split("=")[1])
        : parseInt(args[portIdx + 1])
      : 3000;
  const bindAll = bindAllIdx !== -1;
  // REVIEW-DUCKBRAIN-006: the CLI default is apikey, not none. A fresh
  // daemon must never serve unauthenticated reads/writes; opening the door
  // is an explicit operator action (--auth=none) and is announced loudly
  // on stderr below. createHttpServer() carries the same default, so an
  // embedded caller that passes no authType is fail-closed too.
  const authType =
    authIdx !== -1
      ? ((args[authIdx].includes("=")
          ? args[authIdx].split("=")[1]
          : args[authIdx + 1]) as "none" | "basic" | "apikey")
      : "apikey";
  // Explicit opt-out only (the default above is apikey, so this fires
  // exactly when the operator asked for none): the warning is the
  // operator's evidence that the daemon is unauthenticated.
  if (authType === "none") {
    console.error(
      "[auth] WARNING: --auth=none disables authentication — with no auth " +
        "store this daemon accepts UNAUTHENTICATED reads and writes (an " +
        "explicit --auth-file/DUCKBRAIN_AUTH_FILE still auto-enables apikey " +
        "and prints its own banner). Use it only for explicit local/test " +
        "mode; the default is --auth=apikey.",
    );
  }
  const authFile =
    authFileIdx !== -1
      ? args[authFileIdx].includes("=")
        ? args[authFileIdx].split("=")[1]
        : args[authFileIdx + 1]
      : undefined;
  const rateLimit =
    rateLimitIdx !== -1
      ? args[rateLimitIdx].includes("=")
        ? parseInt(args[rateLimitIdx].split("=")[1])
        : parseInt(args[rateLimitIdx + 1])
      : 100;
  const socket =
    socketIdx !== -1
      ? args[socketIdx].includes("=")
        ? args[socketIdx].split("=")[1]
        : args[socketIdx + 1]
      : undefined;
  const socketMode =
    socketModeIdx !== -1
      ? args[socketModeIdx].includes("=")
        ? args[socketModeIdx].split("=")[1]
        : args[socketModeIdx + 1]
      : undefined;
  const socketGroup =
    socketGroupIdx !== -1
      ? args[socketGroupIdx].includes("=")
        ? args[socketGroupIdx].split("=")[1]
        : args[socketGroupIdx + 1]
      : undefined;

  // DUCKBRAIN-ALLOWED-HOSTS-001: extra Host-header values for the
  // DNS-rebinding guard — repeatable and/or comma-separated. parseArgs keeps
  // only the last --flag=value, so the raw args are re-scanned (same
  // convention as `duckbrain token --namespace`). An explicit flag wins over
  // the DUCKBRAIN_ALLOWED_HOSTS env fallback; absent both, the guard keeps
  // its loopback-only default.
  const allowedHosts: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    let value: string | undefined;
    if (arg === "--allowed-hosts") {
      value = args[i + 1];
    } else if (arg.startsWith("--allowed-hosts=")) {
      value = arg.slice("--allowed-hosts=".length);
    }
    if (value === undefined) continue;
    for (const entry of value.split(",")) {
      const trimmed = entry.split(":")[0].trim();
      if (trimmed && !allowedHosts.includes(trimmed)) {
        allowedHosts.push(trimmed);
      }
    }
  }
  if (allowedHosts.length === 0 && process.env.DUCKBRAIN_ALLOWED_HOSTS) {
    for (const entry of process.env.DUCKBRAIN_ALLOWED_HOSTS.split(",")) {
      const trimmed = entry.split(":")[0].trim();
      if (trimmed && !allowedHosts.includes(trimmed)) {
        allowedHosts.push(trimmed);
      }
    }
  }

  await start({
    port,
    authType,
    authFile,
    rateLimit,
    bindAll,
    ...(allowedHosts.length > 0 ? { allowedHosts } : {}),
    socket,
    socketMode,
    socketGroup,
  });
  return { helped: false };
}

// Auto-start if run directly
if (
  process.argv[1]?.endsWith("http.ts") ||
  process.argv[1]?.endsWith("http.js")
) {
  startHttpMode().catch((error: unknown) => {
    console.error("[duckbrain] Unhandled error:", error);
    process.exit(1);
  });
}
