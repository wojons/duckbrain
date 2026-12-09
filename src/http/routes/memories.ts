/**
 * Memory API Routes
 *
 * Express routes that wrap MCP tool functions (recallTool, rememberTool, forgetTool)
 * per the centralized architecture pattern. All data flows through existing MCP tools.
 */

import { Router, Request, Response } from "express";
import { z } from "zod";
import { recallTool } from "../../mcp/tools/recall";
import { rememberTool } from "../../mcp/tools/remember";
import { forgetTool } from "../../mcp/tools/forget";
import { updateMemoryRecord } from "../../mcp/tools/update";
import {
  asyncHandler,
  ApiError,
  NotFoundError,
  ValidationError,
} from "../middleware/errorHandler";
import { DomainEnum, writeContentViolation } from "../../schema/memory";
import { normalizeAttributes } from "../../utils/serialize";
import {
  MemoryResponse,
  MemoryListResponse,
  CreateMemoryRequest,
  UpdateMemoryRequest,
  QueryParams,
} from "../types/api";
import {
  parseTimeRange,
  type NormalizedTimeRange,
} from "../../utils/timerange";
import { resolveAsOfRef } from "../../git/asof";
import {
  resolveNamespaceName,
  resolveNamespacePath,
} from "../../mcp/tools/shared";
import {
  durabilityHeaderFor,
  setDurabilityHeaders,
} from "../../storage/durability";
import {
  auditRequestDenial,
  getPrincipal,
  principalAuthorEmail,
  requireNamespaceGrant,
  requireTableGrant,
} from "../../auth/middleware";
import { missingNamespaceParamGuard } from "./defaultNamespaceGuard";

/**
 * DB-GAP-036: detect the both-legs-down recall error so semantic endpoints
 * answer 503 (operator-actionable, client-visible) instead of 500. recallTool
 * (src/mcp/tools/recall.ts) surfaces exactly two embeddings-down shapes —
 * no provider configured, and every configured provider failing to embed —
 * distinguished here by prefix. Every other recall error (DuckDB failure,
 * missing keyword index, invalid query combinations) keeps its 500 status.
 */
function isEmbeddingsDownError(message: string): boolean {
  return (
    message.startsWith("Semantic search requires an embedding provider") ||
    message.startsWith("Embedding generation failed")
  );
}

/**
 * DB-GAP-036: map a both-legs-down recall error to the right HTTP status.
 * The hybrid path may explicitly degrade to keyword-only 200 when its FTS leg
 * works; only the error path is surfaced as 503 EMBEDDINGS_UNAVAILABLE.
 * All other recall errors stay 500.
 */
function throwRecallError(error: string): never {
  if (isEmbeddingsDownError(error)) {
    throw new ApiError(error, 503, "EMBEDDINGS_UNAVAILABLE");
  }
  // DF-0924-04: as_of + q/contains is a client validation error, not a server fault.
  if (error.includes("as_of cannot be combined")) {
    throw new ValidationError(error);
  }
  throw new ApiError(error, 500);
}

interface ToolWriteFailure {
  error?: string;
  code?: string;
  fields?: Record<string, string>;
  retryAfter?: number;
}

/** Map serializer backpressure/fencing honestly onto the REST envelope. */
function throwWriteError(
  res: Response,
  result: ToolWriteFailure,
  fallback: string,
): never {
  const message = result.error || fallback;
  if (result.code === "SERIALIZER_QUEUE_FULL") {
    res.setHeader("Retry-After", String(result.retryAfter ?? 1));
  }
  if (result.code === "VALIDATION_ERROR") {
    throw new ValidationError(message, result.fields);
  }
  const status =
    result.code === "FORBIDDEN"
      ? 403
      : // NAMESPACE-AUTOCREATE-001: strict-mode write into a namespace that
        // does not exist (namespaces.autoCreate=false refused it) — same wire
        // status as the read-side GAP-025 404s. The code stays more specific
        // than the legacy NOT_FOUND so clients can tell the two apart.
        result.code === "NOT_FOUND" || result.code === "NAMESPACE_NOT_FOUND"
        ? 404
        : result.code === "SERIALIZER_QUEUE_FULL" ||
            result.code === "SERIALIZER_LOCKED" ||
            result.code === "SERIALIZER_FENCED" ||
            result.code === "SERVER_SHUTTING_DOWN"
          ? 503
          : 500;
  throw new ApiError(message, status, result.code);
}

const router: Router = Router();

// DB-GAP-031: enforce per-token namespace grants on every namespace-scoped
// memory route (read, write, update, delete). Passes through untouched in
// auth=none mode and for unrestricted tokens.
//
// DF-0926-04: the namespace comes from the ONE canonical resolver
// (`resolveNamespaceName`: explicit param > DUCKBRAIN_NAMESPACE > config
// defaultNamespace > "default"), and the routes below call THIS function
// rather than re-deriving it. The previous per-route `|| "default"` fallback
// ignored both the documented env var and the config's defaultNamespace, and
// duplicating the expression risked the grant check grading a different
// namespace than the route actually touched.
const resolveRequestNamespace = (req: Request): string =>
  resolveNamespaceName(
    (req.query.namespace as string) ||
      (req.body as { namespace?: string } | undefined)?.namespace ||
      undefined,
  );

router.use(requireNamespaceGrant(resolveRequestNamespace));

// SUPA-4: the current memory routes are the existing table surface. Legacy
// principals and auth=none pass through; role-aware principals are checked
// before any MCP tool or serializer work begins.
const requireMemoryRead = requireTableGrant(
  resolveRequestNamespace,
  () => "memories",
  "read",
);
const requireMemoryWrite = requireTableGrant(
  resolveRequestNamespace,
  () => "memories",
  "write",
);
router.use((req, res, next) =>
  req.method === "GET" || req.method === "HEAD"
    ? requireMemoryRead(req, res, next)
    : requireMemoryWrite(req, res, next),
);

// DBR-005: on a fresh data dir, an unscoped READ used to 404 with
// "Namespace 'default' does not exist" — blaming a namespace the caller
// never named. Reads with no explicit namespace now answer 400
// VALIDATION_ERROR naming the missing `namespace` parameter instead (writes
// and explicit namespaces are untouched: POST keeps namespace
// auto-creation, GAP-025 keeps its explicit-namespace 404, and
// ?allNamespaces=true unions never touch the default namespace).
router.use(missingNamespaceParamGuard);

// GAP-023: upper bound on a single page so one request can never force a
// multi-hundred-MB response, regardless of how many rows match.
const MAX_LIMIT = 1000;

/**
 * Parse and validate the ?limit= query parameter (GAP-023).
 *
 * Rejects negative and non-numeric values with 400 VALIDATION_ERROR, caps
 * positive values at MAX_LIMIT, treats 0 as a valid empty-page request, and
 * keeps the default of 50 when the parameter is absent.
 */
function parseLimit(raw: unknown): number {
  if (raw === undefined) {
    return 50;
  }
  const parsed = parseInt(raw as string, 10);
  if (Number.isNaN(parsed) || parsed < 0) {
    throw new ValidationError("limit must be a non-negative integer");
  }
  return Math.min(parsed, MAX_LIMIT);
}

/**
 * Parse and validate the ?offset= query parameter (DB-GAP-046).
 *
 * Rejects negative and non-numeric values with 400 VALIDATION_ERROR (the same
 * contract as ?limit=), defaults to 0 when absent. The offset is a window
 * selector forwarded to the query layer — a negative value would reach SQL as
 * an invalid OFFSET and silently return an empty page.
 */
function parseOffset(raw: unknown): number {
  if (raw === undefined) {
    return 0;
  }
  const parsed = parseInt(raw as string, 10);
  if (Number.isNaN(parsed) || parsed < 0) {
    throw new ValidationError("offset must be a non-negative integer");
  }
  return parsed;
}

/**
 * DF-0926-02: the complete query-parameter surface of GET /api/memories.
 *
 * The handler builds its filters from a fixed set of names and used to let
 * anything else pass unread — so a client that sent `?query=` (taught by
 * examples/http-api/client.js at the time of the dogfood run) got HTTP 200
 * with the UNFILTERED list and believed its filter had been applied. A
 * silent wrong result is worse than an error: the caller has no signal that
 * the filter was dropped. Every param the route reads is named here, and
 * anything else is refused with 400 VALIDATION_ERROR listing this list, so
 * the same class cannot come back with a new spelling.
 * `docs/api/http-api.md` must advertise exactly this set — the DF-0926-02
 * test parses both and fails on drift in either direction.
 *
 * DB-8: `key` joined the set. It is not a relaxation of the doctrine — the
 * doctrine is "never silently ignore a filter", and an exact-key filter the
 * route HONOURS is exactly what a caller asking for one key needs. It stays
 * distinct from `prefix` (exact vs starts-with) and the two are refused
 * together, so an exact-key request can never turn into a prefix list (and a
 * prefix list can never be mistaken for one key).
 */
const LIST_QUERY_PARAMS = [
  "prefix",
  // DB-8: EXACT key match — the list route's spelling of the single-key read.
  // Distinct from `prefix` (exact vs starts-with) and refused in combination
  // with it, so neither spelling can silently become the other.
  "key",
  "domain",
  "author",
  "q",
  "contains",
  "after",
  "before",
  "between",
  "as_of",
  "historical",
  "limit",
  "offset",
  "namespace",
  // RETR-007: cross-namespace keyword search (read below via
  // params.allNamespaces).
  "allNamespaces",
  // DF-1013-03: opt-in search diagnostics — ?debug=search adds a
  // `searchDebug` object to the response; any other value is refused.
  "debug",
] as const;

/** RETR-006: attribute filters are a documented PREFIX, not a fixed name. */
const ATTRIBUTE_PARAM_PREFIX = "attr.";
const ATTRIBUTE_PARAM_FORM = `${ATTRIBUTE_PARAM_PREFIX}<name>`;

const LIST_QUERY_PARAM_LIST = [...LIST_QUERY_PARAMS, ATTRIBUTE_PARAM_FORM].join(
  ", ",
);

/**
 * DF-0926-02: hints for the undocumented spelling the repo's own HTTP
 * example taught. Naming the replacement turns "you sent something I do not
 * understand" into a fixable message. (`key` used to live here until DB-8
 * made it a real parameter — see LIST_QUERY_PARAMS.)
 */
const LIST_QUERY_PARAM_HINTS: Record<string, string> = {
  query: "use ?q= (semantic search) or ?contains= (offline keyword search)",
};

/**
 * DF-0926-02: is this query-param name part of the documented surface?
 * `attr.` with no attribute name is NOT — it would be read as a filter on
 * an empty attribute name.
 */
function isListQueryParam(name: string): boolean {
  if ((LIST_QUERY_PARAMS as readonly string[]).includes(name)) {
    return true;
  }
  return (
    name.startsWith(ATTRIBUTE_PARAM_PREFIX) &&
    name.length > ATTRIBUTE_PARAM_PREFIX.length
  );
}

/**
 * DF-0926-02: reject any query parameter this route does not read, instead
 * of silently ignoring it. Runs BEFORE any filter is built or any tool is
 * called, so an unhonourable request can never be answered with a 200 list.
 */
function rejectUnknownListQueryParams(query: unknown): void {
  const unknown = Object.keys((query ?? {}) as Record<string, unknown>).filter(
    (name) => !isListQueryParam(name),
  );
  if (unknown.length === 0) {
    return;
  }
  const offenders = unknown
    .map((name) =>
      LIST_QUERY_PARAM_HINTS[name]
        ? `'${name}' (${LIST_QUERY_PARAM_HINTS[name]})`
        : `'${name}'`,
    )
    .join(", ");
  throw new ValidationError(
    `Unknown query parameter(s): ${offenders}. Valid parameters: ${LIST_QUERY_PARAM_LIST}.`,
  );
}

/**
 * DB-8: parse + normalize the ?key= query parameter — the list route's
 * spelling of an EXACT single-key read.
 *
 * The value is normalized to the same leading-slash form the stored keys and
 * `GET /api/memories/key/:key` use, so `?key=projects/myapp` and
 * `?key=/projects/myapp` name the same record. An empty value is REFUSED
 * rather than treated as "no filter": answering the unfiltered list to a
 * client that asked for one key is the silent-wrong-result class DF-0926-02
 * exists to prevent.
 */
function parseExactKey(raw: unknown): string | undefined {
  if (raw === undefined) {
    return undefined;
  }
  if (typeof raw !== "string") {
    // A repeated ?key=a&key=b arrives as an array — "which key?" is the
    // caller's question to answer, not ours to guess.
    throw new ValidationError(
      "key must be a single key path (got more than one ?key= value)",
    );
  }
  const trimmed = raw.trim();
  if (trimmed === "") {
    throw new ValidationError(
      "key must not be empty — omit ?key= entirely to list memories, or pass an exact key path like ?key=/projects/myapp",
    );
  }
  return trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
}

/**
 * DB-8: an exact-key read is a different question from the other filters, and
 * silently combining them is how a caller ends up believing one thing while
 * the server does another:
 *
 *  - `prefix` is the starts-with spelling of "many keys" — combining it with
 *    an exact `key` would either narrow to one row (so `prefix` did nothing)
 *    or widen past the key (so `key` did nothing); both are lies;
 *  - `q` / `contains` RANK a candidate pool, and recallTool gives an exact
 *    `key` precedence over them, so one of the two would be dropped;
 *  - `allNamespaces` only means anything with `contains`.
 *
 * Each of those is refused with a 400 naming the offending pair, matching the
 * DF-0926-02 doctrine (never silently drop a filter the caller sent).
 */
const EXACT_KEY_CONFLICTS = [
  "prefix",
  "q",
  "contains",
  "allNamespaces",
] as const;

function assertExactKeyExclusive(query: Record<string, unknown>): void {
  const present = EXACT_KEY_CONFLICTS.filter(
    (name) => query[name] !== undefined,
  );
  if (present.length === 0) {
    return;
  }
  const asParams = present.map((name) => `?${name}=`).join(", ");
  throw new ValidationError(
    `?key= is an exact-key read and cannot be combined with ${asParams} — ` +
      `use ?key= alone for one key, or ?prefix= alone to list every key under a prefix`,
  );
}

/**
 * Transform MCP memory to API response format
 */
function transformMemory(memory: any): MemoryResponse {
  return {
    id: memory.id,
    key: memory.key,
    domain: memory.domain,
    // DB-HTTP-001: prefer the persisted content field when present (records
    // carry it since the DB-HTTP-001 fix); legacy rows without one fall back
    // to embedding_text, which every pre-fix reader effectively served.
    content: memory.content ?? memory.embedding_text,
    attributes: memory.attributes || {},
    timestamp: memory.timestamp,
    // RETR-011: optional validity window — echoed from the stored row when
    // present (absent on pre-RETR-011 memories).
    ...(typeof memory.valid_from === "string"
      ? { valid_from: memory.valid_from }
      : {}),
    ...(typeof memory.valid_until === "string"
      ? { valid_until: memory.valid_until }
      : {}),
    author: memory.author,
    isTombstone: memory.action === "tombstone",
    action: memory.action,
    // DOGFOOD-011: semantic ?q= results carry their similarity score; the
    // plain list path has no score and must not fabricate one.
    ...(typeof memory.score === "number" ? { score: memory.score } : {}),
    // RETR-001: keyword ?contains= results carry a snippet around the
    // first matched token; other paths have none.
    ...(typeof memory.snippet === "string" ? { snippet: memory.snippet } : {}),
    // RETR-008: the highlighted display form rides alongside the raw
    // snippet on keyword ?contains= responses.
    ...(typeof memory.highlightedSnippet === "string"
      ? { highlightedSnippet: memory.highlightedSnippet }
      : {}),
    // RETR-007: keyword hits carry their source namespace (single-namespace
    // requests: the searched namespace; ?allNamespaces=true unions: each
    // hit's own).
    ...(typeof memory.namespace === "string"
      ? { namespace: memory.namespace }
      : {}),
  };
}

/**
 * DF-0919-05: collapse the request's validity window onto its canonical
 * snake_case fields. Both spellings are accepted; when both are present the
 * snake_case value WINS. The snake_case pair is what reaches rememberTool
 * and what the 201 response echoes — the wire format stays snake_case.
 */
function normalizeValidityWindow(
  body: CreateMemoryRequest,
  camel: { validFrom?: string; validUntil?: string },
): { valid_from?: string; valid_until?: string } {
  // Per-field precedence: the snake_case value wins when both spellings of
  // a field are present; the camelCase value fills an otherwise-empty slot.
  return {
    ...(body.valid_from !== undefined || camel.validFrom !== undefined
      ? { valid_from: body.valid_from ?? camel.validFrom }
      : {}),
    ...(body.valid_until !== undefined || camel.validUntil !== undefined
      ? { valid_until: body.valid_until ?? camel.validUntil }
      : {}),
  };
}

/**
 * GET /api/memories — and, since DBR-005, GET /api/memories/search.
 * Query memories with filters. ONE handler serves both paths: /search is the
 * non-redirect spelling of the legacy /api/search alias, with identical
 * parameters and the SAME response envelope.
 */
async function listMemoriesHandler(req: Request, res: Response): Promise<void> {
  // DF-0926-02: refuse query params this route cannot honour BEFORE any
  // filter is built — an unrecognized param must never be silently dropped
  // and answered with the unfiltered list.
  rejectUnknownListQueryParams(req.query);

  // DB-8: exact single-key read via the list route. Validated before the
  // filter object is built so an empty/conflicting request fails as a 400
  // rather than quietly listing something else.
  const exactKey = parseExactKey(req.query.key);
  if (exactKey !== undefined) {
    assertExactKeyExclusive(req.query);
  }

  const params: QueryParams = {
    prefix: req.query.prefix as string | undefined,
    // DB-8: exact key match (leading slash normalized) — never a prefix
    // scan; `prefix` above stays the starts-with spelling.
    key: exactKey,
    // GAP-023: validated — rejects negative/non-numeric with 400
    // VALIDATION_ERROR, caps at MAX_LIMIT, 0 = valid empty page.
    limit: parseLimit(req.query.limit),
    // DB-GAP-046: validated like limit — negative/non-numeric → 400.
    offset: parseOffset(req.query.offset),
    domain: req.query.domain as string | undefined,
    author: req.query.author as string | undefined,
    query: req.query.q as string | undefined,
    // RETR-001: keyword filter — full-text search over content/key/
    // attributes via the rebuilt FTS sidecar (offline).
    contains: req.query.contains as string | undefined,
    // RETR-007: cross-namespace keyword search — ?allNamespaces=true unions
    // keyword hits over every manifest namespace.
    allNamespaces: req.query.allNamespaces === "true",
    // RETR-003: time-scoped recall — ISO-8601 bounds (validated below so
    // invalid dates surface as a clean 400, not a recallTool 500).
    after: req.query.after as string | undefined,
    before: req.query.before as string | undefined,
    between: req.query.between as string | undefined,
    // RETR-004: memory-as-of — git ref or ISO-8601 date (validated below
    // so invalid values surface as a clean 400, not a recallTool 500).
    as_of: req.query.as_of as string | undefined,
    // RETR-011: view selector — ?historical=true includes expired /
    // not-yet-valid rows (the current view is the default).
    historical: req.query.historical === "true",
    namespace: resolveRequestNamespace(req),
  };

  // DF-1013-03: opt-in search diagnostics. The only supported value is
  // "search" — any other spelling is refused loudly (400) rather than
  // silently ignored, matching the DF-0926-02 unknown-param doctrine.
  let debugSearch = false;
  if (req.query.debug !== undefined) {
    if (req.query.debug !== "search") {
      throw new ValidationError(
        `Invalid debug value '${req.query.debug}'. The only supported value is 'search' (?debug=search adds search diagnostics to the response).`,
      );
    }
    // Diagnostics only exist on the ?q= search path — refusing the
    // combination up front keeps "debug asked but no diagnostics
    // returned" from ever looking like a broken surface.
    if (req.query.q === undefined) {
      throw new ValidationError(
        "?debug=search requires ?q= — search diagnostics are produced by the semantic/keyword search path only.",
      );
    }
    debugSearch = true;
  }
  params.debug = debugSearch;

  // RETR-006: attribute filters — every ?attr.<name>=<value> query param
  // (prefix-stripped) becomes one name→value filter. Only string-valued
  // params are forwarded; non-string (array/object) values are dropped.
  const attr: Record<string, string> = {};
  for (const [key, value] of Object.entries(req.query)) {
    if (key.startsWith("attr.") && typeof value === "string") {
      attr[key.slice("attr.".length)] = value;
    }
  }

  // RETR-007: ?allNamespaces=true spans EVERY manifest namespace — a
  // scoped token's per-namespace grant cannot cover that, so only
  // unrestricted principals may use the flag (auth=none passes through).
  if (params.allNamespaces) {
    const principal = getPrincipal(req);
    if (principal && principal.namespaces !== undefined) {
      auditRequestDenial(req, {
        op: "memories.search_all_namespaces",
        principal: principal.name,
        reason: "namespace_scope",
      });
      throw new ApiError(
        `Forbidden: token '${principal.name}' has no grant for cross-namespace search — ?allNamespaces=true requires an unrestricted token`,
        403,
      );
    }
  }

  // RETR-003: validate + normalize the time-range params BEFORE the tool
  // call — parseTimeRange throws on invalid ISO-8601 values, between=
  // combined with after/before, or an empty window (after > before), and
  // the ValidationError maps to a 400 VALIDATION_ERROR response.
  let timeRange: NormalizedTimeRange;
  try {
    timeRange = parseTimeRange({
      after: params.after,
      before: params.before,
      between: params.between,
    });
  } catch (error) {
    throw new ValidationError(
      error instanceof Error ? error.message : "Invalid time filter",
    );
  }

  // RETR-004: resolve ?as_of= to a concrete commit BEFORE the tool call —
  // an invalid ref maps to a clean 400 VALIDATION_ERROR, mirroring the
  // time-range validation above. The RESOLVED commit is forwarded so the
  // tool never re-resolves against a different HEAD mid-request.
  let asOfRef: string | undefined;
  if (params.as_of !== undefined) {
    try {
      asOfRef = resolveAsOfRef(
        params.as_of,
        resolveNamespacePath(params.namespace),
      );
    } catch (error) {
      throw new ValidationError(
        error instanceof Error ? error.message : "Invalid as_of value",
      );
    }
  }

  // Call recallTool with filters
  const result = await recallTool({
    keyPrefix: params.prefix,
    // DB-8: exact key match. recallTool gives `key` precedence over
    // keyPrefix/domain and filters it in SQL, so this stays a point lookup
    // (every version of that one key), never a scan of the keyspace.
    ...(params.key ? { key: params.key } : {}),
    // Fetch one extra to detect hasMore. limit=0 is an explicit empty page
    // — recallTool short-circuits to a count-only result (GAP-024).
    limit: params.limit! > 0 ? params.limit! + 1 : 0,
    // DB-GAP-046: the offset is forwarded so the QUERY LAYER applies the
    // window (SQL LIMIT/OFFSET on the list path). Slicing the returned
    // page by offset instead — what this route used to do — can only ever
    // reach rows the LIMIT already fetched, so every offset >= limit
    // returned an empty page while 15+ matching rows sat on disk.
    offset: params.offset || 0,
    domain: params.domain,
    // RETR-007: ?allNamespaces=true unions over every manifest namespace
    // — recallTool rejects namespace+allNamespaces together, so the
    // scoped param is omitted when the union flag is set.
    ...(params.allNamespaces
      ? { allNamespaces: true }
      : { namespace: params.namespace }),
    // Author is applied in SQL (via recallTool) so the true total
    // reflects it (GAP-024).
    ...(params.author ? { author: params.author } : {}),
    // DOGFOOD-001: forward ?q= to hybrid semantic+keyword search (was silently dropped).
    // When embeddings are unavailable, recallTool either returns an explicit
    // keyword-only `degraded` marker or an error for the both-legs-down path.
    ...(params.query ? { query: params.query } : {}),
    // RETR-001: forward ?contains= to keyword search (offline FTS —
    // no embedding provider involved). q= and contains= together are
    // rejected by recallTool (hybrid fusion is RETR-002) and surface
    // as an ApiError(500) here.
    ...(params.contains ? { contains: params.contains } : {}),
    // RETR-003: forward the NORMALIZED window (between= already expanded
    // by parseTimeRange) so the tool never sees raw params again.
    ...(timeRange.after ? { after: timeRange.after } : {}),
    ...(timeRange.before ? { before: timeRange.before } : {}),
    // RETR-004: forward the RESOLVED commit ref (date inputs already
    // resolved to a SHA above).
    ...(asOfRef ? { asOf: asOfRef } : {}),
    // RETR-006: forward the prefix-stripped attribute filters
    // (?attr.domain=config → attr: {domain: "config"}).
    ...(Object.keys(attr).length > 0 ? { attr } : {}),
    // RETR-011: forward the view selector (absent = current view).
    ...(params.historical ? { historical: true } : {}),
    // DF-1013-03: opt-in search diagnostics. ?debug=search collects the
    // search-leg timing at request time; the plain path never sees the
    // flag so its call shape is unchanged.
    ...(params.debug ? { searchDebug: true } : {}),
  });

  if (result.error) {
    // DB-GAP-036: embeddings down → 503 EMBEDDINGS_UNAVAILABLE with the
    // recall.ts operator message; any other recall error stays 500.
    throwRecallError(result.error);
  }

  const memories = result.memories.map(transformMemory);

  // DB-8: an exact-key request must come back with THAT key and nothing
  // else. recallTool already filters in SQL, but this is the last gate
  // between the caller and a "your one key" answer that quietly contains
  // other keys — a wrong result a caller cannot detect. If any returned row
  // carries a different key the filter did not take effect (a future
  // refactor, a stubbed tool, a precedence change), so fail loudly instead
  // of returning a list the caller will read as exact.
  if (params.key) {
    const foreign = memories.filter((m) => m.key !== params.key);
    if (foreign.length > 0) {
      throw new ApiError(
        `Exact-key filter not applied: ?key=${params.key} returned ${foreign.length} row(s) for other keys (first: ${foreign[0].key}). Refusing to return a list as an exact match.`,
        500,
        "EXACT_KEY_FILTER_VIOLATION",
      );
    }
  }

  // Filter by author if specified
  const filteredMemories = params.author
    ? memories.filter((m) => m.author === params.author)
    : memories;

  // Check if there are more results. limit=0 is an explicit empty page —
  // hasMore must be false even when rows exist (GAP-024).
  // DB-GAP-046: the query layer already returned the requested page — rows
  // [offset, offset+limit) plus the one extra hasMore probe — so the extra
  // item is dropped here and the result is NEVER re-sliced by offset.
  const hasMore =
    params.limit! > 0 && filteredMemories.length > params.limit!;
  if (hasMore) {
    filteredMemories.pop(); // Remove the extra item
  }

  const offset = params.offset || 0;

  // Defensive slice: a stubbed/ranked path that ignores limit still
  // yields at most one page.
  const page = filteredMemories.slice(0, params.limit!);
  // GAP-024: true COUNT(*) of all rows matching the active filters,
  // unlimited by limit/offset. Falls back to the fetched-page length for
  // callers that stub recallTool without a total.
  const total = result.total ?? filteredMemories.length;

  const response: MemoryListResponse = {
    items: page,
    total,
    offset,
    limit: params.limit!,
    hasMore,
    nextOffset: hasMore ? offset + params.limit! : null,
    // API-CONTRACT-001: additive aliases. `count` and `memories` were simply
    // absent, so a client reading either spelling got `undefined`/0 and
    // reported "no memories" while the server had returned a full page — a
    // silent-empty instead of a loud error. Both are now always present and
    // always agree with the canonical `total`/`items`; nothing about the
    // existing fields changes shape or meaning.
    count: total,
    memories: page,
    // README-11: make keyword-only fallback visible to REST clients.
    ...(result.degraded ? { degraded: result.degraded } : {}),
  };

  // DF-1013-03: append the opt-in diagnostics AFTER the canonical
  // envelope is complete — the plain-path shape is byte-identical to
  // before; only ?debug=search responses carry the extra key.
  const responseBody = debugSearch
    ? {
        ...response,
        searchDebug: (result as { searchDebug?: Record<string, unknown> })
          .searchDebug,
      }
    : response;

  res.json(responseBody);
}

router.get("/", asyncHandler(listMemoriesHandler));

// DBR-005: /search MUST be registered BEFORE the parametrized GET /:id route
// below — Express matches in registration order, so the literal segment
// "search" used to fall into GET /:id and was read as a memory id, answering
// 404 "Memory 'search' not found" (a memory-key/id lookup) instead of search
// results. Same handler, same parameters, same response envelope as the list
// route — the search response shape is unchanged.
router.get("/search", asyncHandler(listMemoriesHandler));

/**
 * GET /api/memories/key/:key
 * Get single memory by key path
 * Must be defined BEFORE /:id route to avoid conflicts
 */
router.get(
  "/key/*key",
  asyncHandler(async (req: Request, res: Response) => {
    // Express 5 (path-to-regexp v8): a named wildcard (*key) captures an
    // ARRAY of path segments, not a string. Joining restores the key path.
    // The old `as string` cast hid this — key.startsWith threw a TypeError
    // on the array, surfacing as the generic 500 INTERNAL_ERROR (GAP-002).
    const keyParam: unknown = req.params.key;
    const key = Array.isArray(keyParam)
      ? keyParam.join("/")
      : String(keyParam ?? "");
    const namespace = resolveRequestNamespace(req);

    // Normalize key to start with /
    const normalizedKey = key.startsWith("/") ? key : `/${key}`;

    // Use exact key lookup in DuckDB — no in-memory scan
    const result = await recallTool({
      key: normalizedKey,
      limit: 10,
      namespace,
    });

    if (result.error) {
      throw new ApiError(result.error, 500);
    }

    if (result.memories.length === 0) {
      throw new NotFoundError("Memory", key);
    }

    // Return the most recent non-tombstoned memory, or the most recent
    const memory =
      result.memories.find((m) => m.action !== "tombstone") ||
      result.memories[0];

    res.json(transformMemory(memory));
  }),
);

/**
 * GET /api/memories/:id
 * Get single memory by ID
 */
router.get(
  "/:id",
  asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params as { id: string };
    const namespace = resolveRequestNamespace(req);

    // Use exact ID lookup in DuckDB — no in-memory scan
    const result = await recallTool({
      id,
      limit: 1,
      namespace,
    });

    if (result.error) {
      throw new ApiError(result.error, 500);
    }

    // DuckDB WHERE clause already filtered to this ID — use first result
    const memory = result.memories[0];

    if (!memory) {
      throw new NotFoundError("Memory", id);
    }

    res.json(transformMemory(memory));
  }),
);

/**
 * POST /api/memories
 * Create a new memory
 */
router.post(
  "/",
  asyncHandler(async (req: Request, res: Response) => {
    const body = req.body as CreateMemoryRequest;
    // DF-2026-6: express.json() only parses `application/json`, so a request
    // that sends NO body and NO Content-Type leaves req.body undefined
    // (Express 5) — the field reads below then threw a TypeError that the
    // error handler reported as 500 INTERNAL_ERROR for what is purely a
    // client mistake. Answer the documented client-error envelope instead,
    // using the same code the JSON parser's own failure arm uses: there was
    // no parseable JSON body to read. A body that IS parseable but
    // incomplete (e.g. `{}`) keeps its 400 VALIDATION_ERROR below.
    if (req.body === undefined || req.body === null) {
      throw new ApiError("Invalid JSON in request body", 400, "INVALID_JSON");
    }
    // DF-0919-05: camelCase validity aliases (API-spec-adjacent spellings
    // some callers send). Mapped below; snake_case wins on collision.
    const camel = {
      validFrom: (body as { validFrom?: string }).validFrom,
      validUntil: (body as { validUntil?: string }).validUntil,
    };

    // Validate required fields.
    // DB-GAP-058: "missing" and "blank" are now distinct concerns. This
    // truthiness test used to be the ONLY body gate here, so `""` was caught
    // while `"   "`, `"\t\n  "` and the placeholder `"null"` sailed straight
    // through — and those rows were stored and replicated to S3. A missing
    // field keeps its original message (callers match on that string); a
    // present-but-unusable body is called out explicitly instead. The blank/
    // placeholder decision itself lives in ONE shared policy
    // (`writeContentViolation`) so this route, the MCP tool and the CLI
    // cannot drift apart about what may be stored.
    const contentAbsent =
      body.content === undefined ||
      body.content === null ||
      body.content === "";
    if (!body.key || !body.domain || contentAbsent) {
      throw new ApiError(
        "Missing required fields: key, domain, content",
        400,
        "VALIDATION_ERROR",
      );
    }
    if (typeof body.content !== "string") {
      throw new ApiError("content must be a string", 400, "VALIDATION_ERROR");
    }
    const contentViolation = writeContentViolation({
      action: "add",
      embedding_text: body.content,
    });
    if (contentViolation) {
      throw new ApiError(contentViolation, 400, "VALIDATION_ERROR");
    }

    // Validate domain is a valid value (BUG-029)
    if (!DomainEnum.safeParse(body.domain).success) {
      throw new ApiError(
        `Invalid domain '${body.domain}'. Must be one of: ${DomainEnum.options.join(", ")}`,
        400,
        "VALIDATION_ERROR",
      );
    }

    // DF-0926-06: validate key format before it reaches rememberTool
    if (!body.key.startsWith("/")) {
      throw new ValidationError(
        `Invalid key '${body.key}': key must be a filesystem-style path starting with / (e.g., /projects/mcp)`,
      );
    }

    // Call rememberTool to create memory
    // DB-GAP-031: an authenticated principal stamps the record — a
    // client-supplied ?author= or body author is never honored on writes.
    const principal = getPrincipal(req);
    const writtenNamespace = resolveRequestNamespace(req);
    const result = await rememberTool(
      {
        key: body.key,
        domain: body.domain as any,
        // DOGFOOD-010: canonicalize before it reaches the tool AND before the
        // response echoes it — the stored row and the response must agree.
        attributes: normalizeAttributes(body.attributes),
        embedding_text: body.content,
        // DB-HTTP-001: persist the client payload as the record's `content`
        // field too — the 201 has always echoed it; without this the stored
        // JSONL row carried the payload only inside embedding_text.
        content: body.content,
        // RETR-011: optional validity window — passthrough; omitted fields
        // keep the legacy always-current behavior.
        // DF-0919-05: camelCase validFrom/validUntil are accepted and mapped
        // onto the canonical snake_case fields (snake_case wins on collision) —
        // zod previously stripped them silently on this path too.
        ...normalizeValidityWindow(body, camel),
        namespace: writtenNamespace,
        ...(principal ? { author: principalAuthorEmail(principal) } : {}),
      },
      principal ? { principal } : {},
    );

    if (!result.success) {
      throwWriteError(res, result, "Failed to create memory");
    }

    // Return the created memory
    // RETR-011: echo the validity window exactly as stored — snake_case in,
    // snake_case out. DF-0919-05: a camelCase-sourced value is echoed under
    // its canonical snake_case name too (same memory row).
    const validity = normalizeValidityWindow(body, camel);
    const memory: MemoryResponse = {
      id: result.id!,
      key: result.key!,
      domain: body.domain,
      content: body.content,
      attributes: normalizeAttributes(body.attributes),
      // DB-GAP-045: echo the persisted write timestamp of the stored version
      // when the tool reports it — the response-time stamp stays only as a
      // backwards-compatible fallback.
      timestamp: result.timestamp ?? new Date().toISOString(),
      ...validity,
      author: result.author!,
      isTombstone: false,
      action: "add",
      // DF-1003-03: echo the EFFECTIVE namespace the write landed in. The
      // target namespace is resolved server-side (explicit param >
      // DUCKBRAIN_NAMESPACE > config defaultNamespace > "default"), and on a
      // fresh box a write to a namespace that does not exist yet is
      // auto-created under the resolved name — so a caller that omitted the
      // namespace (or typo'd it, seeing namespace_autocreated: true below)
      // reads where the memory ACTUALLY went from the body instead of
      // trusting its own request. rememberTool sets this on every success
      // (DOGFOOD-017); same additive pattern as namespace_autocreated.
      namespace: result.namespace!,
      // NAMESPACE-AUTOCREATE-001: additive — present (true) only when THIS
      // write created the namespace (it did not exist before); absent when
      // the namespace already existed, so existing clients see no change.
      ...(result.namespace_autocreated
        ? { namespace_autocreated: true as const }
        : {}),
    };

    // SUPA-1 (AC-6) / DURABILITY-HONESTY-001: the response reports the mode
    // this write ACHIEVED. `remember` rides the namespace writer, which
    // honours the configured mode before its promise resolves, so achieved ===
    // configured here; the configured value still rides its own header.
    const configured = durabilityHeaderFor(
      result.namespace ?? writtenNamespace,
    );
    setDurabilityHeaders(res, configured, configured);

    res.status(201).json(memory);
  }),
);

/**
 * PUT /api/memories/:id
 * Update a memory (forget + remember = new version)
 */
router.put(
  "/:id",
  asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params as { id: string };
    const body = req.body as UpdateMemoryRequest;
    const namespace = resolveRequestNamespace(req);
    // DB-GAP-031: authenticated principal stamps both the tombstone and the
    // new version — client-supplied author values are never honored.
    const principal = getPrincipal(req);

    // MEMORY-UPDATE-PARITY-001: delegate to the ONE shared update core
    // (src/mcp/tools/update.ts) that the MCP `memory_update` tool and the
    // CLI `update` verb also run — recall -> forget (tombstone) -> remember
    // (merged attributes), id-stable. The typed codes map onto this route's
    // established status vocabulary (malformed id stays 404 per DF-2026-5).
    assertUuidMemoryId(id);
    const updateResult = await updateMemoryRecord(
      {
        id,
        ...(body.content !== undefined ? { content: body.content } : {}),
        ...(body.attributes !== undefined
          ? { attributes: body.attributes }
          : {}),
        namespace,
      },
      { ...(principal ? { principal } : {}) },
    );

    if (!updateResult.success) {
      const status =
        updateResult.code === "NOT_FOUND"
          ? 404
          : updateResult.code === "VALIDATION_ERROR" ||
              updateResult.code === "BLANK_CONTENT" ||
              updateResult.code === "IMMUTABLE_FIELD"
            ? 400
            : 500;
      throw new ApiError(
        updateResult.error ?? "Failed to update memory",
        status,
        updateResult.code ?? "INTERNAL_ERROR",
      );
    }

    // Return updated memory
    const memory: MemoryResponse = {
      id: updateResult.id!,
      key: updateResult.key!,
      domain: updateResult.domain!,
      content: updateResult.content!,
      attributes: updateResult.attributes!,
      timestamp: new Date().toISOString(),
      author: updateResult.author!,
      isTombstone: false,
      action: "update",
    };

    // SUPA-1/SUPA-2: both the tombstone and new version were serialized
    // through the same namespace writer, which honours the configured mode
    // before the promise resolves — report the achieved mode plus the
    // configured one (DURABILITY-HONESTY-001).
    const configured = durabilityHeaderFor(
      updateResult.namespace ?? namespace,
    );
    setDurabilityHeaders(res, configured, configured);

    res.json(memory);
  }),
);

/**
 * DF-2026-5: the by-id path parameter is validated at the HTTP seam, before
 * any tool sees it.
 *
 * forgetTool (src/mcp/tools/forget.ts) parses its input with
 * `z.string().uuid()` and reports a parse failure as
 * `{success:false, error:"Invalid input: Invalid UUID"}` — with NO `code`
 * field. throwWriteError() above maps an absent `code` to 500, so
 * DELETE /api/memories/not-a-uuid answered
 * `500 {"error":"Invalid input: Invalid UUID"}` with no `code` at all, while
 * GET and PUT on the SAME malformed id answered 404 NOT_FOUND: one client
 * mistake, three different answers, one of them a server fault — and a 500
 * that carries no code, which docs/api/http-api.md says every error carries.
 *
 * The gate reuses the tool's own validator, so an id accepted here cannot
 * fail inside the tool (a looser check would leave the 500 fallthrough alive
 * for every id it waved through). A malformed id cannot name a stored
 * memory, so it is a NOT_FOUND on this route exactly as it already is on the
 * two sibling routes.
 */
const MemoryIdSchema = z.string().uuid();

function assertUuidMemoryId(id: string): void {
  if (!MemoryIdSchema.safeParse(id).success) {
    throw new NotFoundError("Memory", id);
  }
}

/**
 * DELETE /api/memories/:id
 * Delete a memory (create tombstone)
 */
router.delete(
  "/:id",
  asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params as { id: string };
    // DF-2026-5: classify a malformed id BEFORE it reaches forgetTool, whose
    // parse failure arrives codeless and would fall through to a 500.
    assertUuidMemoryId(id);
    const namespace = resolveRequestNamespace(req);
    // DB-GAP-031: authenticated principal stamps the tombstone — a
    // client-supplied author value is never honored.
    const principal = getPrincipal(req);

    const result = await forgetTool(
      {
        id,
        reason: "Deleted via API",
        namespace,
        ...(principal ? { author: principalAuthorEmail(principal) } : {}),
      },
      principal ? { principal } : {},
    );

    if (!result.success) {
      if (result.error?.includes("not found")) {
        throw new NotFoundError("Memory", id);
      }
      throwWriteError(res, result, "Failed to delete memory");
    }

    const configured = durabilityHeaderFor(namespace);
    setDurabilityHeaders(res, configured, configured);
    res.status(204).send();
  }),
);

export { router as createMemoryRoutes };
export default router;
