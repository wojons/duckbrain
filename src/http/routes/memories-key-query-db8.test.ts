/**
 * DB-8: GET /api/memories?key=<path> — the EXACT single-key read.
 *
 * Why this file exists
 * --------------------
 * DB-8 filed two recurring frictions from daily fleet use. The first: reading
 * one memory by key over HTTP meant either the single-object route
 * (`GET /api/memories/key/:key`) or a `?prefix=` list; the obvious spelling
 * `GET /api/memories?key=<path>` answered **400**. The second lives in
 * `src/mcp/client/stdio-session-db8.test.ts`.
 *
 * The danger in "just accept ?key=" is the one this endpoint already paid for
 * once (DF-0926-02): a filter the route does not honour but still answers 200
 * for. A prefix scan standing in for an exact read is exactly that shape — the
 * caller asks for ONE key and receives every key that starts with it, with no
 * signal that anything widened. So the contract pinned here is:
 *
 *   1. `?key=` matches the key EXACTLY (`key = '<path>'`) — every live version
 *      of that one key, nothing that merely shares its prefix;
 *   2. the answer is the ordinary list envelope, so paging/`total`/`hasMore`
 *      behave as everywhere else on this route;
 *   3. an exact read cannot be combined with a widening param (`prefix`, `q`,
 *      `contains`, `allNamespaces`) — those combinations are refused with 400
 *      rather than silently dropping one of the two;
 *   4. a key with no stored version is an empty page, not an error (the
 *      single-object route keeps its 404 contract);
 *   5. docs/api/http-api.md and the implementation advertise the same
 *      parameter set, and the exact-match promise in the doc is what the route
 *      actually does — the "API reference test" half of DB-8's acceptance.
 *
 * Seeding goes through the real write path (POST /api/memories → JSONL →
 * DuckDB), so this is an end-to-end read over stored rows rather than a stub.
 */

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createHttpServer } from "../../cli/http";
import { createServer, Server } from "http";
import fs from "fs";
import path from "path";

let server: Server;
let port: number;

interface HttpResponse {
  status: number;
  body: any;
}

function httpRequest(
  method: string,
  requestPath: string,
  body?: unknown,
): Promise<HttpResponse> {
  return new Promise((resolve, reject) => {
    const http = require("http");
    const payload = body === undefined ? undefined : JSON.stringify(body);
    const options: any = {
      hostname: "127.0.0.1",
      port,
      path: requestPath,
      method,
      headers: {
        Host: "localhost",
        "Content-Type": "application/json",
        ...(payload ? { "Content-Length": Buffer.byteLength(payload) } : {}),
      },
    };

    const req = http.request(options, (res: any) => {
      let data = "";
      res.on("data", (chunk: Buffer) => {
        data += chunk.toString();
      });
      res.on("end", () => {
        try {
          resolve({ status: res.statusCode, body: JSON.parse(data) });
        } catch {
          resolve({ status: res.statusCode, body: data });
        }
      });
    });
    req.on("error", reject);
    if (payload) req.write(payload);
    req.end();
  });
}

/** The namespace this file seeds; keeps it off every other suite's keys. */
const NS = "db8";
const EXACT_KEY = "/db8/exact/record";
const CHILD_KEY = "/db8/exact/record/child";
const SIBLING_KEY = "/db8/exact/record-other";
const PREFIX = "/db8/exact";

async function remember(key: string, content: string): Promise<void> {
  const { status, body } = await httpRequest("POST", `/api/memories?namespace=${NS}`, {
    key,
    domain: "config",
    content,
    namespace: NS,
  });
  expect(
    status,
    `seed POST for ${key} must succeed: ${JSON.stringify(body)}`,
  ).toBe(201);
}

/** The list route, scoped to this file's namespace. */
function listQuery(query: string): Promise<HttpResponse> {
  const joiner = query.includes("?") ? "&" : "?";
  return httpRequest("GET", `/api/memories${query}${joiner}namespace=${NS}`);
}

/**
 * Query-param names documented for `GET /api/memories` in
 * docs/api/http-api.md (parsed from the endpoint's own table, not copied) plus
 * the raw section so the exact-match wording can be checked too.
 */
function documentedSection(): { names: string[]; text: string } {
  const doc = fs.readFileSync(
    path.join(__dirname, "..", "..", "..", "docs", "api", "http-api.md"),
    "utf8",
  );
  const heading = "#### `GET /api/memories`";
  const start = doc.indexOf(heading);
  expect(
    start,
    "docs/api/http-api.md must document GET /api/memories",
  ).toBeGreaterThan(-1);
  const rest = doc.slice(start + heading.length);
  const end = rest.indexOf("\n#### ");
  const text = end === -1 ? rest : rest.slice(0, end);

  const names: string[] = [];
  for (const line of text.split("\n")) {
    const row = /^\|\s*`([^`]+)`\s*\|/.exec(line);
    if (row) names.push(row[1]);
  }
  return { names, text };
}

describe("DB-8: GET /api/memories?key= is an exact single-key read", () => {
  beforeAll(async () => {
    const app = createHttpServer({ authType: "none" });
    server = createServer(app);
    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", () => {
        const addr = server.address();
        if (addr && typeof addr !== "string") port = addr.port;
        resolve();
      });
    });

    // Two versions of the key under test, plus two neighbours that share its
    // prefix and must never appear in an exact answer.
    await remember(EXACT_KEY, "db8 exact version one");
    await remember(EXACT_KEY, "db8 exact version two");
    await remember(CHILD_KEY, "db8 child key, shares the prefix");
    await remember(SIBLING_KEY, "db8 sibling key, shares the prefix");
  });

  afterAll(() => {
    server.close();
  });

  it("returns exactly that key's versions — no row from a sibling key", async () => {
    const { status, body } = await listQuery(`?key=${encodeURIComponent(EXACT_KEY)}`);

    expect(status).toBe(200);
    expect(Array.isArray(body.items)).toBe(true);
    // Every live version of the one key: both seeds, nothing else.
    expect(body.items.length).toBe(2);
    for (const item of body.items) {
      expect(item.key).toBe(EXACT_KEY);
    }
    expect(body.items.map((m: any) => m.content).sort()).toEqual([
      "db8 exact version one",
      "db8 exact version two",
    ]);
    // The envelope stays the ordinary list envelope.
    expect(body.total).toBe(2);
    expect(body.limit).toBe(50);
    expect(body.offset).toBe(0);
    expect(body.hasMore).toBe(false);
    expect(body.nextOffset).toBeNull();
    // API-CONTRACT-001 aliases agree with the canonical fields.
    expect(body.count).toBe(body.total);
    expect(body.memories.map((m: any) => m.key)).toEqual(
      body.items.map((m: any) => m.key),
    );
  });

  it("normalizes a key without a leading slash (same read, same rows)", async () => {
    const bare = await listQuery(`?key=${encodeURIComponent("db8/exact/record")}`);
    const slashed = await listQuery(`?key=${encodeURIComponent(EXACT_KEY)}`);

    expect(bare.status).toBe(200);
    expect(bare.body.items.map((m: any) => m.id).sort()).toEqual(
      slashed.body.items.map((m: any) => m.id).sort(),
    );
    for (const item of bare.body.items) {
      expect(item.key).toBe(EXACT_KEY);
    }
  });

  it("is distinct from ?prefix=: the prefix list returns the neighbours, the exact read does not", async () => {
    const exact = await listQuery(`?key=${encodeURIComponent(EXACT_KEY)}`);
    const prefix = await listQuery(`?prefix=${encodeURIComponent(PREFIX)}`);

    expect(exact.status).toBe(200);
    expect(prefix.status).toBe(200);

    const prefixKeys = new Set(prefix.body.items.map((m: any) => m.key));
    // The neighbours really are in the store and really do match the prefix...
    expect(prefixKeys.has(CHILD_KEY)).toBe(true);
    expect(prefixKeys.has(SIBLING_KEY)).toBe(true);
    expect(prefixKeys.has(EXACT_KEY)).toBe(true);
    expect(prefix.body.total).toBeGreaterThan(exact.body.total);

    // ...and the exact read excludes every one of them. This is the whole
    // point of DB-8: an exact request must never degrade into a prefix scan.
    const exactKeys = new Set(exact.body.items.map((m: any) => m.key));
    expect([...exactKeys]).toEqual([EXACT_KEY]);
  });

  it("pages the exact read like any other list (offset/limit/hasMore)", async () => {
    const first = await listQuery(
      `?key=${encodeURIComponent(EXACT_KEY)}&limit=1&offset=0`,
    );
    const second = await listQuery(
      `?key=${encodeURIComponent(EXACT_KEY)}&limit=1&offset=1`,
    );

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(first.body.items.length).toBe(1);
    expect(second.body.items.length).toBe(1);
    expect(first.body.items[0].id).not.toBe(second.body.items[0].id);
    // One extra row was fetched to detect the second page, then dropped.
    expect(first.body.hasMore).toBe(true);
    expect(first.body.nextOffset).toBe(1);
    // total is the COUNT of the filter, not the page size.
    expect(first.body.total).toBe(2);
    expect(second.body.hasMore).toBe(false);
  });

  it("answers an unstored key with an empty page, not an error (documented)", async () => {
    const { status, body } = await listQuery(
      `?key=${encodeURIComponent("/db8/exact/never-written")}`,
    );

    // Documented: an exact key with no version is an empty page. A widened
    // (prefix-like) answer would come back non-empty here — this is the
    // "must not silently degrade into a full scan" check.
    expect(status).toBe(200);
    expect(body.items).toEqual([]);
    expect(body.total).toBe(0);
    expect(body.hasMore).toBe(false);
  });

  it("refuses an empty ?key= instead of listing everything", async () => {
    const { status, body } = await httpRequest(
      "GET",
      `/api/memories?key=&namespace=${NS}`,
    );

    expect(status).toBe(400);
    expect(body.code).toBe("VALIDATION_ERROR");
    expect(body.error).toContain("key must not be empty");
    expect(body.items).toBeUndefined();
  });

  it("refuses a repeated ?key= rather than choosing one", async () => {
    const { status, body } = await httpRequest(
      "GET",
      `/api/memories?key=${encodeURIComponent(EXACT_KEY)}&key=${encodeURIComponent(SIBLING_KEY)}&namespace=${NS}`,
    );

    expect(status).toBe(400);
    expect(body.code).toBe("VALIDATION_ERROR");
    expect(body.error).toContain("single key path");
  });

  it("refuses ?key= combined with any widening param, naming the pair", async () => {
    const combinations = [
      `?key=${encodeURIComponent(EXACT_KEY)}&prefix=${encodeURIComponent(PREFIX)}`,
      `?key=${encodeURIComponent(EXACT_KEY)}&q=version`,
      `?key=${encodeURIComponent(EXACT_KEY)}&contains=version`,
      `?key=${encodeURIComponent(EXACT_KEY)}&allNamespaces=true`,
    ];

    for (const combination of combinations) {
      const { status, body } = await httpRequest(
        "GET",
        `/api/memories${combination}&namespace=${NS}`,
      );
      expect(status, combination).toBe(400);
      expect(body.code, combination).toBe("VALIDATION_ERROR");
      expect(body.error, combination).toContain("cannot be combined with");
      // The message names the offending param, not just "invalid request".
      const offending = /&(\w+)=/.exec(combination);
      expect(body.error, combination).toContain(`?${offending![1]}=`);
      expect(body.items, combination).toBeUndefined();
    }
  });

  it("keeps the single-object route's 404 contract for a missing key", async () => {
    const { status, body } = await httpRequest(
      "GET",
      `/api/memories/key/db8/exact/never-written?namespace=${NS}`,
    );

    expect(status).toBe(404);
    expect(body.code).toBe("NOT_FOUND");
  });

  it("API reference: the documented ?key= behaviour is what the route does", async () => {
    const { names, text } = documentedSection();

    // Documented...
    expect(names).toContain("key");
    expect(names).toContain("prefix");
    expect(text).toMatch(/\|\s*`key`\s*\|[^|]*\|[^|]*exact/i);
    // ...and documented as EXCLUSIVE with the widening params, which is what
    // the 400 arm above proves on the wire.
    expect(text).toContain("Mutually exclusive with `prefix`, `q`, `contains`, `allNamespaces`");

    // Implementation: the documented param is accepted (200) and the
    // documented exclusion is enforced (400).
    const accepted = await listQuery(`?key=${encodeURIComponent(EXACT_KEY)}`);
    expect(accepted.status).toBe(200);
    const refused = await httpRequest(
      "GET",
      `/api/memories?key=${encodeURIComponent(EXACT_KEY)}&prefix=${encodeURIComponent(PREFIX)}&namespace=${NS}`,
    );
    expect(refused.status).toBe(400);

    // The documented answer for an exact request is "that key's rows in the
    // list envelope" — the assertion above (items ⊆ {key}) is the
    // implementation half. Print the verdict so the acceptance is auditable
    // from the test log, not only from a green checkmark.
    console.log(
      "[DB-8 API reference] documented ?key= exact-match behaviour MATCHES the implementation: " +
        "docs/api/http-api.md advertises " +
        `${names.length} params (incl. key) and the route returns exactly ` +
        `${accepted.body.items.length} row(s) for ${EXACT_KEY} (total ${accepted.body.total}), ` +
        `refusing ?key=+?prefix= with 400 ${refused.body.code}`,
    );

    expect(accepted.body.items.length).toBeGreaterThan(0);
    expect(refused.body.code).toBe("VALIDATION_ERROR");
  });
});
