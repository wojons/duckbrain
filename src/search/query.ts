/**
 * Keyword search query path (RETR-001).
 *
 * Runs a query against a namespace's rebuilt FTS sidecar (see index.ts):
 * the FTS `match_bm25` macro supplies BM25 candidates (AND semantics,
 * OR fallback when no row has every token), a LIKE pass over raw_text
 * supplies prefix (trailing `*`) candidates, and rank.ts orders the union
 * by exact-literal → all-tokens → any-token, with BM25 + recency inside a
 * tier. Pure offline — no embedding provider involved.
 */

import path from "path";
import fs from "fs";
import { openDatabaseAsync } from "../duckdb/open";
import type { Database } from "duckdb";
import {
  indexDbPath,
  SearchIndexMissingError,
  DB_CONFIG,
  listNamespaces,
  ensureFreshIndex,
} from "./index";
import { mapDigits, splitQuery } from "./transform";
import {
  dropStopwords,
  rankKeywordResults,
  highlightMatches,
  type IndexRow,
} from "./rank";
import { FTS_STOPWORDS } from "./stopwords";
import {
  buildTimeRangeConditions,
  buildAttributeConditions,
  buildValidityConditions,
} from "../duckdb/queries";
// README-19-R4: per-namespace inter-process lock around sidecar DuckDB use.
import { withNamespaceLock } from "../duckdb/lock";

/** Safety cap on the candidate pool — mirrors recallTool's MAX_CANDIDATES. */
export const MAX_KEYWORD_CANDIDATES = 1000;

/**
 * PERF-018: default fan-out for the all-namespaces keyword union. Each
 * namespace is an independent sidecar (its own DuckDB connection and FTS
 * query), so the union is latency-bound on serial I/O; a bounded pool keeps
 * the box from being flooded while still overlapping the per-namespace work.
 * `concurrency: 1` is the sequential control and reproduces the pre-change
 * behavior exactly.
 */
export const DEFAULT_ALL_NAMESPACES_CONCURRENCY = 16;

/** Hard ceiling for an explicitly requested fan-out (defensive bound). */
export const MAX_ALL_NAMESPACES_CONCURRENCY = 64;

export interface KeywordHit {
  id: string;
  key: string;
  domain: string;
  timestamp: string;
  author: string;
  action: string;
  embedding_text: string;
  /** DB-HTTP-002: the persisted client payload — echoed from the sidecar row
   *  when the rebuilt sidecar carries it; absent for legacy rows and stale
   *  sidecars, where consumers fall back to embedding_text. */
  content?: string;
  attributes: Record<string, unknown>;
  /** BM25 relevance score (keyword path only) */
  score: number;
  /** Snippet around the first matched token */
  snippet: string;
  /** RETR-008: snippet with the matched term(s) wrapped in `<mark>…</mark>`
   *  — a marker style the CLI can print. The raw `snippet` field above
   *  stays marker-free for API/MCP consumers; this rides alongside it. */
  highlightedSnippet?: string;
  /** RETR-011: optional validity-window start (ISO-8601) — echoed from the
   *  row when present (absent on pre-RETR-011 rows and stale sidecars). */
  valid_from?: string;
  /** RETR-011: optional validity-window end (ISO-8601). */
  valid_until?: string;
  /** Source namespace of this hit (RETR-007) — an explicit facet, never
   *  inferred from the key. Single-namespace searches carry the searched
   *  namespace; all-namespaces unions carry each hit's own namespace. */
  namespace: string;
}

export interface KeywordSearchResult {
  memories: KeywordHit[];
  /** True total of matches, unlimited by limit (bounded by MAX_KEYWORD_CANDIDATES) */
  total: number;
  /** RETR-007: namespaces that contributed candidates (all-namespaces
   *  union only; absent on single-namespace results) */
  namespacesSearched?: string[];
  /** RETR-007: namespaces skipped because they have no rebuilt index
   *  (all-namespaces union only; absent on single-namespace results) */
  namespacesSkipped?: string[];
  /**
   * DF-1013-04: per-namespace failures OTHER than a missing index (corrupt
   * sidecar, missing `memories` table, IO error) — one broken sidecar must
   * not abort the whole union. Each entry carries the namespace name and
   * the error message; the union still returns results from the healthy
   * namespaces. Only set on the all-namespaces union.
   */
  namespaceErrors?: Array<{ namespace: string; error: string }>;
}

export interface KeywordSearchOptions {
  /** Max results (default 10; 0 = count-only, no rows fetched) */
  limit?: number;
  /** Candidate pool cap (default MAX_KEYWORD_CANDIDATES) */
  maxCandidates?: number;
  /** RETR-003: only rows at or after this ISO-8601 instant (timestamp or
   *  chat-archive key date facet) */
  after?: string;
  /** RETR-003: only rows at or before this ISO-8601 instant (timestamp or
   *  chat-archive key date facet) */
  before?: string;
  /** RETR-006: only rows whose `attributes` JSON contains name → value
   *  (exact match, json_extract_string semantics). */
  attr?: Record<string, string>;
  /** RETR-011: validity-window filtering — when `now` is provided and
   *  `historical` is not true, only rows whose validity window contains
   *  `now` are candidates (expired / not-yet-valid rows are excluded).
   *  Requires a rebuilt sidecar (valid_from/valid_until columns); stale
   *  sidecars without the columns skip the clause and degrade gracefully. */
  historical?: boolean;
  /** RETR-011: the "now" instant (ISO-8601) the validity window is
   *  compared against — set once per recall request. */
  now?: string;
  /** RETR-007: restrict the all-namespaces union to these namespace names
   *  (default: every manifest namespace under the namespaces root). */
  namespaces?: string[];
  /**
   * PERF-018: bounded fan-out for the all-namespaces keyword union only.
   * Defaults to DEFAULT_ALL_NAMESPACES_CONCURRENCY (16); `1` is the
   * sequential control. Values are floored, clamped to
   * [1, MAX_ALL_NAMESPACES_CONCURRENCY], and capped at the namespace count.
   */
  concurrency?: number;
  /** DB-GAP-047: row bound for the read-path auto-build, overriding
   *  DUCKBRAIN_SEARCH_AUTOBUILD_MAX_ROWS / DEFAULT_AUTOBUILD_MAX_ROWS
   *  (single-namespace reads only). */
  autoBuildMaxRows?: number;
  /** DF-0926-03: when true, a query whose ONLY tokens are FTS stopwords
   *  ("hello", "from", "different") also runs a raw-text literal pass, so
   *  content stored verbatim still matches (?contains= surface). Default
   *  false: the hybrid ?q= fusion contract (RETR-002) depends on the
   *  keyword leg finding nothing for stopword-only queries so the
   *  semantic leg fuses alone. */
  includeStopwordLiterals?: boolean;
  /**
   * DF-1013-03: request-time diagnostics collector. When set, the
   * ensureFreshIndex freshness observation (pre-rebuild state, the same
   * classification the warm-up summary reports per namespace), whether THIS
   * call rebuilt the sidecar, any skip reason, and the keyword candidate
   * count are handed to the caller instead of living only in the
   * ensureFreshIndex return that the ranked result discards.
   */
  onTiming?: (timing: KeywordSearchTiming) => void;
}

/**
 * DF-1013-03: keyword-leg diagnostics, agreeing with the warm-up summary's
 * searchFreshness/searchRebuilt/searchSkipReason for the same namespace
 * (both read the same ensureFreshIndex / indexFreshness state).
 */
export interface KeywordSearchTiming {
  /** Freshness as observed BEFORE this call's (possible) rebuild. */
  indexFreshness: string;
  /** True when THIS call performed the rebuild. */
  indexRebuilt: boolean;
  /** Set when the index could not be made usable (refusal/failure). */
  skipReason?: string;
  /** Keyword candidate rows the leg ranked. */
  keywordCandidates: number;
}

function escapeSqlLiteral(s: string): string {
  return s.replace(/'/g, "''");
}

function escapeLikePattern(s: string): string {
  return s.replace(/[\\%_]/g, (m) => `\\${m}`);
}

function allAsync(db: Database, sql: string): Promise<any[]> {
  return new Promise((resolve, reject) => {
    db.all(sql, (err: any, result: any) =>
      err ? reject(err) : resolve(result ?? []),
    );
  });
}

/**
 * RETR-011 / DB-HTTP-002: which optional columns does this sidecar's
 * `memories` table carry?
 *
 * Sidecars rebuilt before RETR-011 lack valid_from/valid_until, and sidecars
 * rebuilt before DB-HTTP-002 lack `content`; the keyword leg checks once per
 * search and degrades gracefully (no validity filtering, content falls back
 * to embedding_text) until the operator runs
 * `duckbrain search-index rebuild`.
 */
async function sidecarColumns(db: Database): Promise<Set<string>> {
  try {
    const rows = await allAsync(db, "PRAGMA table_info(memories)");
    return new Set(
      rows.map((r: any) => String(r.name ?? r.column_name ?? "")),
    );
  } catch {
    return new Set();
  }
}

function closeAsync(db: Database): Promise<void> {
  return new Promise((resolve) => db.close(() => resolve()));
}

const ROW_COLUMNS =
  "id, key, domain, timestamp, author, action, embedding_text, attributes, raw_text, search_text";

/**
 * RETR-011/GAP-054: the two validity columns only exist on sidecars rebuilt
 * after RETR-011. ROW_COLUMNS deliberately omits them; this fragment adds
 * them (coalesced to NULL) only when the sidecar actually has the columns,
 * so the SELECT itself never references a missing column. The WHERE-clause
 * guard below is not enough on its own — DuckDB binds the projection before
 * evaluating predicates, so a stale sidecar used to fail the whole query
 * with "Referenced column valid_from not found".
 */
function validityProjection(hasValidity: boolean): string {
  return hasValidity
    ? ", valid_from, valid_until"
    : ", NULL AS valid_from, NULL AS valid_until";
}

/**
 * DB-HTTP-002: same stale-sidecar contract as validityProjection — a sidecar
 * rebuilt before the payload landed has no `content` column, and DuckDB binds
 * the projection before it evaluates predicates, so the column must be
 * synthesized as NULL rather than referenced unconditionally.
 */
function contentProjection(hasContent: boolean): string {
  return hasContent ? ", content" : ", NULL AS content";
}

function toIndexRow(row: any): IndexRow {
  return {
    id: String(row.id ?? ""),
    key: String(row.key ?? ""),
    domain: String(row.domain ?? ""),
    timestamp: String(row.timestamp ?? ""),
    // RETR-011: optional validity window — echoed when the sidecar carries
    // the columns (stale sidecars yield undefined).
    ...(typeof row.valid_from === "string"
      ? { valid_from: row.valid_from }
      : {}),
    ...(typeof row.valid_until === "string"
      ? { valid_until: row.valid_until }
      : {}),
    author: String(row.author ?? ""),
    action: String(row.action ?? ""),
    embedding_text: String(row.embedding_text ?? ""),
    // DB-HTTP-002: echoed when the sidecar carries the column (stale sidecars
    // yield undefined → consumers fall back to embedding_text).
    ...(typeof row.content === "string" ? { content: row.content } : {}),
    attributes: String(row.attributes ?? "{}"),
    raw_text: String(row.raw_text ?? ""),
    search_text: String(row.search_text ?? ""),
    bm25: typeof row.score === "number" ? row.score : undefined,
  };
}

function parseAttributes(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

/**
 * Collect the keyword candidate rows for one namespace's FTS sidecar
 * (RETR-001; factored out of keywordSearch for the RETR-007 union).
 *
 * Runs the BM25 pass (AND semantics with OR fallback) plus the raw-text
 * LIKE prefix pass, applying the same time/attr window clauses as the
 * recall legs. Rows carry their source namespace (row.namespace) so a
 * cross-namespace union ranks with an explicit facet.
 */
async function collectKeywordCandidates(
  namespacePath: string,
  query: string,
  opts: KeywordSearchOptions,
  /** DB-GAP-047: why the read-path auto-build did not produce an index
   *  (over-bound namespace / rebuild failure) — appended to the
   *  missing-index error so the refusal is visible to the operator. */
  autoBuildNote?: string,
): Promise<IndexRow[]> {
  // README-19-R4: the candidate fetch opens the shared sidecar database
  // read-write — DuckDB admits exactly ONE such opener per host, so N
  // concurrent readers of one namespace race for the single-writer file
  // lock and the losers die with "Connection was never established" (or
  // drag the native allocator into sysmalloc aborts). Serialize the open +
  // query + close per namespace across processes; different namespaces
  // never serialize against each other. Nested same-namespace calls (e.g.
  // keywordSearch already holding the lock) re-enter via the async-chain
  // scope tracked in duckdb/lock.ts.
  return withNamespaceLock(namespacePath, () =>
    collectKeywordCandidatesUnlocked(namespacePath, query, opts, autoBuildNote),
  );
}

async function collectKeywordCandidatesUnlocked(
  namespacePath: string,
  query: string,
  opts: KeywordSearchOptions,
  /** DB-GAP-047: why the read-path auto-build did not produce an index
   *  (over-bound namespace / rebuild failure) — appended to the
   *  missing-index error so the refusal is visible to the operator. */
  autoBuildNote?: string,
): Promise<IndexRow[]> {
  const maxCandidates = opts.maxCandidates ?? MAX_KEYWORD_CANDIDATES;
  const namespace = path.basename(namespacePath);

  const dbPath = indexDbPath(namespacePath);
  if (!fs.existsSync(dbPath)) {
    throw new SearchIndexMissingError(namespace, namespacePath, autoBuildNote);
  }

  const { tokens, prefix } = splitQuery(query);
  const kept = dropStopwords(tokens);
  // The prefix token (partial digit code) must not reach the FTS query —
  // prefix candidates come from the LIKE pass; its ranking is startsWith.
  const ftsTokens = prefix ? kept.filter((t) => t !== prefix) : kept;

  const candidates = new Map<string, IndexRow>();
  // README-19-R4: the binding opens the database ASYNCHRONOUSLY — issuing
  // the first query immediately after construction races the open on the
  // libuv threadpool, and under concurrent process load the query can win
  // that race ("Connection was never established"). Await the open callback
  // so every subsequent statement runs in binding-observed order (and a
  // real open error surfaces here instead of being silently swallowed).
  const db = await openDatabaseAsync(dbPath, DB_CONFIG);
  // RETR-003: same timestamp + chat-archive-facet bounds as queryMemories —
  // applied to BOTH candidate passes so the keyword leg of a time-scoped
  // recall never surfaces out-of-window rows.
  const timeConditions = buildTimeRangeConditions(opts.after, opts.before);
  const timeClause =
    timeConditions.length > 0 ? ` AND ${timeConditions.join(" AND ")}` : "";
  // RETR-006: same attribute conditions as queryMemories — applied to BOTH
  // candidate passes so an attr-scoped recall never surfaces non-matching
  // rows from the keyword leg (hybrid fusion included).
  const attrConditions = buildAttributeConditions(opts.attr);
  const attrClause =
    attrConditions.length > 0 ? ` AND ${attrConditions.join(" AND ")}` : "";
  // RETR-011: same validity-window conditions as queryMemories — applied to
  // BOTH candidate passes. DEFENSIVE: the clause references valid_from/
  // valid_until columns that only exist on sidecars rebuilt after RETR-011;
  // on a stale sidecar the columns are missing and the clause would make
  // every keyword search error, so it is skipped (the keyword leg degrades
  // to unfiltered validity until `duckbrain search-index rebuild`).
  const columns = await sidecarColumns(db);
  const hasValidity = columns.has("valid_from") && columns.has("valid_until");
  const hasContent = columns.has("content");
  const validityConditions = hasValidity
    ? buildValidityConditions(opts.historical, opts.now)
    : [];
  const validityClause =
    validityConditions.length > 0
      ? ` AND ${validityConditions.join(" AND ")}`
      : "";
  // GAP-054: the projection must match the WHERE guard — see
  // validityProjection above. Without this, a stale sidecar fails to bind.
  const cols = ROW_COLUMNS + validityProjection(hasValidity) + contentProjection(hasContent);
  try {
    if (ftsTokens.length > 0) {
      // Digit-map + collapse separator runs so the query never produces
      // the FTS tokenizer's empty tokens (e.g. "GAP--020").
      const mapped = mapDigits(ftsTokens.join(" ")).replace(
        /[^a-zA-Z0-9]+/g,
        " ",
      );
      const literal = escapeSqlLiteral(mapped.trim());
      const ftsSql = (conjunctive: number) =>
        `SELECT ${cols}, fts_main_memories.match_bm25(id, '${literal}', conjunctive := ${conjunctive}) AS score FROM memories WHERE fts_main_memories.match_bm25(id, '${literal}', conjunctive := ${conjunctive}) > 0${timeClause}${attrClause}${validityClause} ORDER BY score DESC LIMIT ${maxCandidates}`;
      let rows = await allAsync(db, ftsSql(1));
      if (rows.length === 0) {
        // AND found nothing — relax to OR (any token) and let rank.ts
        // re-order by tier.
        rows = await allAsync(db, ftsSql(0));
      }
      for (const r of rows) {
        const row = toIndexRow(r);
        candidates.set(row.id, row);
      }
    }

    if (prefix) {
      // Raw-text prefix pass (digit-exact, stemmer-free). Candidates get
      // no BM25 score — tier + recency order them.
      const pattern = `${escapeLikePattern(prefix)}%`;
      const sql = `SELECT ${cols}, 0 AS score FROM memories WHERE raw_text LIKE '${escapeSqlLiteral(pattern)}' ESCAPE '\\'${timeClause}${attrClause}${validityClause} ORDER BY timestamp DESC LIMIT ${maxCandidates}`;
      const rows = await allAsync(db, sql);
      for (const r of rows) {
        const row = toIndexRow(r);
        // A row already found via FTS keeps its real BM25 score.
        if (!candidates.has(row.id)) candidates.set(row.id, row);
      }
    }

    // DF-0926-03: stopword-only queries ("hello", "from", "different")
    // never reached any candidate pass — dropStopwords removes their tokens
    // to keep the query token set aligned with what the FTS index stored
    // (the rank.ts contract), and the BM25 block above is then skipped
    // entirely, so a query containing ONLY stopwords matched nothing while
    // the text was stored verbatim. When every token was dropped, add a
    // raw-text word-boundary pass — the same role as the prefix pass
    // above: candidates outside the BM25 macro, re-ranked by rank.ts's
    // tiers on raw_text. The FTS query construction is untouched, so the
    // FTS/JS stopword alignment stays intact; a stopword absent from the
    // stored text still matches no row. OPT-IN (includeStopwordLiterals):
    // the hybrid ?q= fusion contract (RETR-002) relies on the keyword leg
    // finding nothing for stopword-only queries so the semantic leg fuses
    // alone, so only the ?contains= surface enables the pass.
    if (
      opts.includeStopwordLiterals === true &&
      ftsTokens.length === 0 &&
      kept.length === 0 &&
      tokens.length > 0
    ) {
      // Tokens come from tokenize() ([a-z0-9]+ only), so they can be
      // embedded in a character class without regex escaping; the explicit
      // filter keeps the guarantee local rather than trusting the caller.
      const NB = "[^a-z0-9]";
      const stopwordConditions = [...new Set(tokens)]
        .filter((t) => FTS_STOPWORDS.has(t) && /^[a-z0-9]+$/.test(t))
        .map((t) => `regexp_matches(raw_text, '(^|${NB})${t}(${NB}|$)', 'i')`);
      if (stopwordConditions.length > 0) {
        const sql = `SELECT ${cols}, 0 AS score FROM memories WHERE (${stopwordConditions.join(" OR ")})${timeClause}${attrClause}${validityClause} ORDER BY timestamp DESC LIMIT ${maxCandidates}`;
        const rows = await allAsync(db, sql);
        for (const r of rows) {
          const row = toIndexRow(r);
          if (!candidates.has(row.id)) candidates.set(row.id, row);
        }
      }
    }
  } finally {
    await closeAsync(db);
  }

  for (const row of candidates.values()) {
    row.namespace = namespace;
  }
  return [...candidates.values()];
}

/**
 * Run a keyword search against a namespace's rebuilt FTS sidecar.
 *
 * DB-GAP-047: the read owns the sidecar's freshness — a missing or stale
 * index is rebuilt (bounded, single-flight) BEFORE the query runs, so a
 * single-namespace keyword read never requires a human `search-index
 * rebuild`. The bounded auto-build is the ONLY behavior change here; the
 * candidate/rank/limit contract below is untouched.
 *
 * @param namespacePath absolute path to the namespace
 * @param rawQuery the raw search string (trailing `*` = prefix on last token)
 * @param opts limit / candidate cap / auto-build row bound
 * @throws SearchIndexMissingError when the sidecar is unusable AND the
 *   bounded auto-build refused or failed (over-bound namespace, read-only
 *   media, missing fts extension) — the pre-change error path.
 */
export async function keywordSearch(
  namespacePath: string,
  rawQuery: string,
  opts: KeywordSearchOptions = {},
): Promise<KeywordSearchResult> {
  const query = rawQuery.trim();
  const limit = opts.limit ?? 10;
  const namespace = path.basename(namespacePath);

  // DB-GAP-047: rebuild-before-answer (missing / stale only, bounded,
  // single-flight). A refusal or failure is reported through `reason` and
  // surfaces below as the existing missing-index error.
  const ensured = await ensureFreshIndex(namespacePath, {
    ...(opts.autoBuildMaxRows !== undefined
      ? { maxRows: opts.autoBuildMaxRows }
      : {}),
  });
  if (ensured.reason && fs.existsSync(indexDbPath(namespacePath))) {
    // Degraded path: an index exists but could not be refreshed (over-bound
    // namespace / failed rebuild). The pre-change behavior for that namespace
    // is to answer from it — say so, because the answer may be stale. The
    // response shape is deliberately NOT changed (HTTP/MCP contract).
    console.warn(
      `[search] namespace '${namespace}' answered from an index that could not ` +
        `be refreshed (${ensured.reason}) — results may be stale`,
    );
  }

  // DF-1013-03: report the pre-rebuild freshness, the rebuild decision and
  // the skip reason at request time (the same numbers the boot warm-up
  // summary reports per namespace — both observe the same indexFreshness
  // state of the same sidecar). Emitted after the candidate fetch so the
  // candidate count is known too.
  let keywordTiming: KeywordSearchTiming | null = null;
  if (opts.onTiming) {
    keywordTiming = {
      indexFreshness: ensured.freshness.state,
      indexRebuilt: ensured.rebuilt,
      ...(ensured.reason ? { skipReason: ensured.reason } : {}),
      keywordCandidates: 0,
    };
  }

  const rows = await collectKeywordCandidates(
    namespacePath,
    query,
    opts,
    ensured.reason,
  );

  // Rank: exact-literal → all-tokens → any-token, then BM25, then recency.
  const body = query.endsWith("*") ? query.slice(0, -1).trimEnd() : query;
  const { tokens, prefix } = splitQuery(query);
  const kept = dropStopwords(tokens);
  const ranked = rankKeywordResults(rows, body, kept, prefix);

  // TESTQ-2026-10-30-1: ticket-ID-like queries (letters+digits+hyphens) must
  // refuse when no row contains the exact literal. The corpus's dominant
  // regime is exact ticket IDs (DF-2026-17, GAP-020, etc.), and a well-formed
  // but absent ticket ID must return zero results, not a lower-tier match.
  // A query is ticket-ID-like when it matches the pattern: starts with a
  // letter, contains at least one digit, and uses hyphens as separators.
  const isTicketIdQuery = /^[A-Za-z][A-Za-z0-9-]*[0-9][A-Za-z0-9-]*$/.test(body) && body.includes("-");
  let finalRanked = ranked;
  if (isTicketIdQuery && !prefix) {
    // Refuse lower-tier false positives only when the exact literal has no
    // match. When it does, retain the normal ranked set so split-token
    // matches remain part of ordinary keyword results.
    const hasExactLiteral = ranked.some((hit) => hit.tier === 0);
    if (!hasExactLiteral) finalRanked = [];
  }

  const total = finalRanked.length;
  // DF-2026-2: a zero-hit answer is only trustworthy when the sidecar the
  // candidates came from covers every source write. When the auto-build
  // could NOT refresh a STALE sidecar (over-bound refusal, failed rebuild —
  // `reason` set, nothing rebuilt), the index predates the newest write and
  // a bare "no results" is indistinguishable from a true empty answer.
  // Announce the staleness once, naming the manual rebuild (stderr, so the
  // zero-hits stdout contract stays untouched). A fresh or rebuilt sidecar —
  // the normal auto-build path — stays silent: zero hits there is a real
  // answer, and RETR-002's HTTP/MCP response shape is unchanged.
  if (
    total === 0 &&
    ensured.reason !== undefined &&
    ensured.freshness.state === "stale" &&
    !ensured.rebuilt
  ) {
    console.warn(
      `[search] Index may be stale — zero hits for '${body}', but namespace '${namespace}' has writes newer than the keyword index (not auto-refreshed: ${ensured.reason}). Run 'duckbrain search-index rebuild --namespace=${namespace}' to include them.`,
    );
  }
  const top = limit > 0 ? finalRanked.slice(0, limit) : [];
  if (keywordTiming) {
    keywordTiming.keywordCandidates = finalRanked.length;
    opts.onTiming?.(keywordTiming);
  }
  const memories: KeywordHit[] = top.map((hit) => ({
    id: hit.row.id,
    key: hit.row.key,
    domain: hit.row.domain,
    timestamp: hit.row.timestamp,
    author: hit.row.author,
    action: hit.row.action,
    embedding_text: hit.row.embedding_text,
    // DB-HTTP-002: echo the persisted payload when the row carries one
    // (legacy / stale-sidecar hits stay absent → embedding_text fallback).
    ...(typeof hit.row.content === "string" ? { content: hit.row.content } : {}),
    attributes: parseAttributes(hit.row.attributes),
    score: hit.score,
    snippet: hit.snippet,
    // RETR-008: highlighted display form — matched terms wrapped in
    // `<mark>…</mark>` (raw snippet stays available above).
    highlightedSnippet: highlightMatches(hit.snippet, kept, prefix, body),
    // RETR-011: echo the validity window when the row carries it.
    ...(hit.row.valid_from !== undefined
      ? { valid_from: hit.row.valid_from }
      : {}),
    ...(hit.row.valid_until !== undefined
      ? { valid_until: hit.row.valid_until }
      : {}),
    namespace: hit.row.namespace ?? namespace,
  }));

  return { memories, total };
}

/** PERF-018: per-namespace outcome slot — consumed in namespace order so
 *  concurrent completion cannot reorder rows or bookkeeping facets. */
type NamespaceKeywordOutcome =
  | { kind: "searched"; rows: IndexRow[] }
  | { kind: "skipped" }
  | { kind: "error"; message: string };

function normalizeAllNamespacesConcurrency(
  requested: number | undefined,
  namespaceCount: number,
): number {
  const raw =
    requested === undefined || !Number.isFinite(requested)
      ? DEFAULT_ALL_NAMESPACES_CONCURRENCY
      : requested;
  const bounded = Math.min(
    MAX_ALL_NAMESPACES_CONCURRENCY,
    Math.max(1, Math.floor(raw)),
  );
  return Math.min(bounded, namespaceCount);
}

/**
 * RETR-007: cross-namespace keyword search (Q-4).
 *
 * Unions the keyword candidate sets of every manifest namespace under the
 * namespaces root (or the explicitly requested subset) and ranks the
 * combined pool ONCE with the same tier → BM25 → recency ordering as a
 * single-namespace search, so equal-tier hits from different namespaces
 * compete by score and recency — never by namespace. Each returned hit
 * carries an explicit `namespace` facet identifying its source.
 *
 * Namespaces without a rebuilt index are skipped (reported via
 * namespacesSkipped) — a partial union beats a hard failure when some
 * sidecars are stale — and when NO namespace has an index the union is
 * simply empty: every namespace is reported as skipped and the CLI
 * surfaces the rebuild hint on stderr (RETR-007 contract).
 *
 * DB-GAP-047: the read-path auto-build (ensureFreshIndex) is deliberately
 * NOT applied here. The union's contract is to skip index-less namespaces
 * and report them — rebuilding each namespace behind a cross-namespace
 * search would multiply the work by the namespace count and change the
 * reported union bookkeeping. Single-namespace reads own that fix.
 *
 * @param namespacesRoot absolute path to the namespaces root (config
 *   namespacesPath)
 * @param rawQuery the raw search string (trailing `*` = prefix on last token)
 */
export async function keywordSearchAllNamespaces(
  namespacesRoot: string,
  rawQuery: string,
  opts: KeywordSearchOptions = {},
): Promise<KeywordSearchResult> {
  const query = rawQuery.trim();
  const limit = opts.limit ?? 10;
  const nsNames = opts.namespaces ?? listNamespaces(namespacesRoot);

  if (nsNames.length === 0) {
    return {
      memories: [],
      total: 0,
      namespacesSearched: [],
      namespacesSkipped: [],
    };
  }

  const searched: string[] = [];
  const skipped: string[] = [];
  // DF-1013-04: per-namespace hard failures degrade to a facet instead of
  // aborting the union — a single corrupt sidecar must not 400 every
  // cross-namespace search fleet-wide.
  const namespaceErrors: Array<{ namespace: string; error: string }> = [];
  const rows: IndexRow[] = [];

  // PERF-018: each namespace is an independent sidecar, so fan the per-
  // namespace candidate collection out over a bounded pool. Outcomes are
  // written into a slot indexed by namespace order and consumed in that
  // order below, so completion order can never reorder rows, searched /
  // skipped facets, or namespaceErrors. concurrency=1 therefore reproduces
  // the previous sequential loop exactly.
  const concurrency = normalizeAllNamespacesConcurrency(
    opts.concurrency,
    nsNames.length,
  );
  const outcomes: Array<NamespaceKeywordOutcome | undefined> = new Array(
    nsNames.length,
  );
  let nextNamespace = 0;
  const runWorker = async (): Promise<void> => {
    for (;;) {
      const index = nextNamespace++;
      if (index >= nsNames.length) return;
      const ns = nsNames[index];
      try {
        const collected = await collectKeywordCandidates(
          path.join(namespacesRoot, ns),
          query,
          opts,
        );
        outcomes[index] = { kind: "searched", rows: collected };
      } catch (error) {
        // A namespace without a rebuilt index is skipped, not fatal —
        // RETR-007 contract.
        if (error instanceof SearchIndexMissingError) {
          outcomes[index] = { kind: "skipped" };
          continue;
        }
        // DF-1013-04: any other failure (corrupt sidecar — e.g. an empty DB
        // with no `memories` table from a concurrent-rebuild race, IO error)
        // is surfaced as a per-namespace facet and the union continues with
        // the healthy namespaces. The old behavior (rethrow) let ONE broken
        // sidecar hard-fail every cross-namespace search.
        const message = error instanceof Error ? error.message : String(error);
        outcomes[index] = { kind: "error", message };
      }
    }
  };
  await Promise.all(
    Array.from({ length: concurrency }, () => runWorker()),
  );

  for (let index = 0; index < nsNames.length; index++) {
    const ns = nsNames[index];
    const outcome = outcomes[index];
    if (!outcome) {
      // Unreachable while every worker settles or rejects; fail loud rather
      // than silently dropping a namespace from the union bookkeeping.
      throw new Error(
        `allNamespaces union: missing outcome for namespace '${ns}'`,
      );
    }
    if (outcome.kind === "searched") {
      rows.push(...outcome.rows);
      searched.push(ns);
      continue;
    }
    if (outcome.kind === "skipped") {
      skipped.push(ns);
      continue;
    }
    console.warn(
      `[search] allNamespaces union: namespace '${ns}' failed keyword search ` +
        `— reported as a namespace error facet, union continues: ${outcome.message}`,
    );
    namespaceErrors.push({ namespace: ns, error: outcome.message });
  }

  if (searched.length === 0) {
    // No namespace had a searchable index — return the empty union with
    // every namespace reported as skipped; the CLI surfaces the rebuild
    // hint via its stderr note (RETR-007 contract, DOGFOOD-029).
    return {
      memories: [],
      total: 0,
      namespacesSearched: [],
      namespacesSkipped: nsNames,
      ...(namespaceErrors.length > 0 ? { namespaceErrors } : {}),
    };
  }

  // Rank the union once with the same ordering a single-namespace search
  // uses: exact-literal → all-tokens → any-token, then BM25, then recency.
  const body = query.endsWith("*") ? query.slice(0, -1).trimEnd() : query;
  const { tokens, prefix } = splitQuery(query);
  const kept = dropStopwords(tokens);
  const ranked = rankKeywordResults(rows, body, kept, prefix);

  const total = ranked.length;
  const top = limit > 0 ? ranked.slice(0, limit) : [];
  const memories: KeywordHit[] = top.map((hit) => ({
    id: hit.row.id,
    key: hit.row.key,
    domain: hit.row.domain,
    timestamp: hit.row.timestamp,
    author: hit.row.author,
    action: hit.row.action,
    embedding_text: hit.row.embedding_text,
    // DB-HTTP-002: echo the persisted payload when the row carries one
    // (legacy / stale-sidecar hits stay absent → embedding_text fallback).
    ...(typeof hit.row.content === "string" ? { content: hit.row.content } : {}),
    attributes: parseAttributes(hit.row.attributes),
    score: hit.score,
    snippet: hit.snippet,
    // RETR-008: highlighted display form — matched terms wrapped in
    // `<mark>…</mark>` (raw snippet stays available above).
    highlightedSnippet: highlightMatches(hit.snippet, kept, prefix, body),
    // RETR-011: echo the validity window when the row carries it.
    ...(hit.row.valid_from !== undefined
      ? { valid_from: hit.row.valid_from }
      : {}),
    ...(hit.row.valid_until !== undefined
      ? { valid_until: hit.row.valid_until }
      : {}),
    namespace: hit.row.namespace ?? "",
  }));

  return {
    memories,
    total,
    namespacesSearched: searched,
    namespacesSkipped: skipped,
    ...(namespaceErrors.length > 0 ? { namespaceErrors } : {}),
  };
}
