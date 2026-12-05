/**
 * DB-3: bounded HTTP reader for the SessionStart snapshot.
 *
 * Uses only documented DuckBrain REST surfaces:
 *   GET /api/memories?namespace=…&after=…&limit=…       (recent rows)
 *   GET /api/memories?namespace=…&contains=…&limit=…   (keyword hits)
 *
 * The recent and keyword legs are independent. A failing leg is dropped, and
 * if EVERY leg fails (daemon down, timeout, auth refusal) the caller gets an
 * empty snapshot instead of an error — the hook's contract is that a memory
 * outage must never block an agent start.
 */
import {
  DEFAULT_TIMEOUT_MS,
  MAX_HITS,
  MAX_RECENT,
} from "./config.mjs";
import { buildSessionSnapshot } from "./session-snapshot.mjs";

/** Local-midnight ISO bound for "today" in the agent's timezone. */
export function startOfLocalDayIso(now = new Date()) {
  const date = new Date(now);
  return new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate(),
  ).toISOString();
}

function appendApiPath(baseUrl, pathname) {
  const base = new URL(baseUrl);
  if (base.protocol !== "http:" && base.protocol !== "https:") {
    throw new Error(`Unsupported DuckBrain URL protocol: ${base.protocol}`);
  }
  const prefix = base.pathname.replace(/\/+$/, "");
  base.pathname = `${prefix}${pathname}`;
  return base;
}

/** Build an API URL without discarding a reverse-proxy path prefix. */
export function buildApiUrl(baseUrl, pathname, params = {}) {
  const url = appendApiPath(baseUrl, pathname);
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === "") continue;
    url.searchParams.set(key, String(value));
  }
  return url.toString();
}

/**
 * One JSON request with a hard abort deadline.
 *
 * `allowStatuses` lets the journal probe for an exact key and treat 404 as
 * "not stored yet" without converting it into a thrown network error.
 */
export async function requestJson(
  url,
  {
    apiKey = "",
    timeoutMs = DEFAULT_TIMEOUT_MS,
    method = "GET",
    body,
    allowStatuses = [],
  } = {},
) {
  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(),
    Math.max(1, Number(timeoutMs) || DEFAULT_TIMEOUT_MS),
  );
  const headers = { Accept: "application/json" };
  if (apiKey) headers["X-API-Key"] = apiKey;
  let payload;
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    payload = JSON.stringify(body);
  }

  try {
    const response = await fetch(url, {
      method,
      headers,
      body: payload,
      signal: controller.signal,
    });
    const text = await response.text();
    if (!response.ok && !allowStatuses.includes(response.status)) {
      throw new Error(
        `DuckBrain ${method} ${response.status} ${appendApiPath(url, "").pathname || "/"}`,
      );
    }
    let parsed = null;
    if (text.trim()) {
      try {
        parsed = JSON.parse(text);
      } catch {
        if (response.ok) {
          throw new Error("DuckBrain returned a non-JSON response");
        }
      }
    }
    return { status: response.status, body: parsed };
  } finally {
    clearTimeout(timer);
  }
}

function recordsFromBody(body) {
  if (!body || typeof body !== "object") return [];
  if (Array.isArray(body.items)) return body.items;
  if (Array.isArray(body.memories)) return body.memories;
  return [];
}

/**
 * Fetch and render the SessionStart snapshot.
 *
 * @param {ReturnType<import("./config.mjs").resolveConfig>} config
 * @param {{ now?: Date }} options
 * @returns {Promise<string>} rendered context, or "" when unavailable/empty
 */
export async function fetchSessionSnapshot(config, { now = new Date() } = {}) {
  const common = {
    apiKey: config.apiKey,
    timeoutMs: config.timeoutMs,
  };

  const recentPromise = (async () => {
    const url = buildApiUrl(config.baseUrl, "/api/memories", {
      namespace: config.namespace,
      after: startOfLocalDayIso(now),
      limit: MAX_RECENT,
    });
    const response = await requestJson(url, common);
    return recordsFromBody(response.body);
  })();

  const keywordPromises = config.keywords.map(async (keyword) => {
    const url = buildApiUrl(config.baseUrl, "/api/memories", {
      namespace: config.namespace,
      contains: keyword,
      limit: MAX_HITS,
    });
    const response = await requestJson(url, common);
    return { keyword, records: recordsFromBody(response.body) };
  });

  const settled = await Promise.allSettled([
    recentPromise,
    ...keywordPromises,
  ]);
  const anyFulfilled = settled.some((entry) => entry.status === "fulfilled");
  if (!anyFulfilled) return "";

  const recent =
    settled[0] && settled[0].status === "fulfilled" ? settled[0].value : [];

  // Merge keyword result sets round-robin by rank so one broad keyword cannot
  // monopolize the whole hit section. Preserve API order inside each keyword.
  const perKeyword = settled
    .slice(1)
    .filter((entry) => entry.status === "fulfilled")
    .map((entry) => entry.value);
  const hits = [];
  const seenHits = new Set();
  for (let rank = 0; rank < MAX_HITS && hits.length < MAX_HITS; rank += 1) {
    for (const result of perKeyword) {
      const record = result.records[rank];
      if (!record || typeof record.key !== "string") continue;
      if (seenHits.has(record.key)) continue;
      seenHits.add(record.key);
      hits.push({ ...record, matchedKeyword: result.keyword });
      if (hits.length >= MAX_HITS) break;
    }
  }

  return buildSessionSnapshot({
    namespace: config.namespace,
    recent,
    hits,
    keywords: config.keywords,
    capturedAt: now,
    maxChars: config.maxChars,
  });
}
