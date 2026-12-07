/**
 * README-19 Regression Tests: the documented offline keyword fallback
 * GET /api/memories?contains= must NEVER abort the daemon, and it must
 * actually filter.
 *
 * History (README.md at f6e2f30 advertised ?contains= as THE offline-safe
 * keyword fallback: "works offline", "remains available offline"):
 *   2026-11-10 hunter repro, 3/3 attempts on isolated scratch daemons:
 *     GET /api/memories?namespace=iso&contains=hello →
 *       *** stack smashing detected *** → SIGABRT (exit 134), daemon DEAD.
 *     Control plain list on the same route: HTTP 200.
 *   The semantic ?q= crash was DOGFOOD-010 (fixed separately); this is the
 *   keyword-only leg, which by contract needs no embedding provider at all.
 *
 * Premise re-verified 2026-12-07 at tip 4c329cdd: the same isolated recipe
 * (fresh HOME, scratch namespaces root, own port) returns HTTP 200 with
 * scored keyword results + snippets and the daemon survives. The earlier
 * RETR-001/RETR-008 suites mock recallTool, so they cannot catch a NATIVE
 * abort — this file is the missing pin: it drives the REAL keyword path
 * (no mocks) over real namespace JSONL on disk with the known
 * native-crash data shape (read_json MAP inference + duplicate keys inside
 * attributes, same poison family as DOGFOOD-010/018/019).
 *
 * On a regression, the first contains= request SIGABRTs the whole vitest
 * worker — the suite dies mid-file, which IS the failing assertion.
 */

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createHttpServer } from "../../cli/http";
import { createServer, Server } from "http";
import fs from "fs";
import os from "os";
import path from "path";
import { removeTempDirSafely } from "../../testing/race-safe-daemon";

let server: Server;
let port: number;
let scratchDir: string;
let oldNamespacesPath: string | undefined;

interface HttpResponse {
  status: number;
  body: any;
}

function httpRequest(pathWithQuery: string): Promise<HttpResponse> {
  return new Promise((resolve, reject) => {
    const http = require("http");
    const options: any = {
      hostname: "127.0.0.1",
      port,
      path: pathWithQuery,
      method: "GET",
      headers: { Host: "localhost", Accept: "application/json" },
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
    req.end();
  });
}

/**
 * Namespace whose JSONL carries the poison shape that historically broke
 * native readers (>= 200 distinct attribute keys across the file forces
 * DuckDB MAP inference; one row has duplicate keys inside a single
 * attributes object). Needle rows ("hello") are pinned to the newest
 * timestamps so they survive any newest-first LIMIT window.
 */
function buildPoisonedNamespace(nsDir: string): void {
  const partitions = ["concept/2026-06/", "raw_note/2026-06/"];
  fs.mkdirSync(path.join(nsDir, "concept", "2026-06"), { recursive: true });
  fs.mkdirSync(path.join(nsDir, "raw_note", "2026-06"), { recursive: true });
  fs.writeFileSync(
    path.join(nsDir, "manifest.json"),
    JSON.stringify({
      version: "1.0",
      createdAt: "2026-12-07T00:00:00.000Z",
      partitions,
      lastUpdated: "2026-12-07T00:00:00.000Z",
    }),
    "utf-8",
  );

  // >= map_inference_threshold (200) distinct attribute keys across the file.
  const KEYS = Array.from({ length: 220 }, (_, i) => `attr_${i}`);
  const attrsFor = (i: number): string => {
    const start = (i * 7) % 200;
    const picked = KEYS.slice(start, start + 10);
    return `{${picked.map((k, j) => `"${k}":"v${(i + j) % 97}"`).join(",")}}`;
  };
  // The historical trigger: duplicate "attr_0" inside ONE attributes object.
  const DUP_ATTRS = '{"attr_0":"confirmed","attr_1":"high","attr_0":"dup-key"}';

  const row = (
    idx: number,
    id: string,
    key: string,
    domain: string,
    action: string,
    text: string,
    attrs: string,
  ) =>
    JSON.stringify({
      id,
      key,
      domain,
      timestamp: `2026-06-${String((idx % 9) + 1).padStart(2, "0")}T12:00:00.000Z`,
      author: "readme19@test.local",
      action,
      embedding_text: text,
    }).slice(0, -1) + `,"attributes":${attrs}}\n`;

  const pinnedRow = (
    id: string,
    key: string,
    domain: string,
    text: string,
    attrs: string,
    ts: string,
  ) =>
    JSON.stringify({
      id,
      key,
      domain,
      timestamp: ts,
      author: "readme19@test.local",
      action: "add",
      embedding_text: text,
      content: text,
    }).slice(0, -1) + `,"attributes":${attrs}}\n`;

  let out = "";
  for (let i = 0; i < 210; i++) {
    const topic = i % 2 === 0 ? "alpha" : "beta";
    out += row(
      i,
      `r${i}`,
      `/${topic}/mem/${i}`,
      i % 2 === 0 ? "concept" : "raw_note",
      "add",
      `${topic} memory number ${i}`,
      attrsFor(i),
    );
  }
  // Needle rows, newest timestamps, one of them riding the dup-key poison.
  out += pinnedRow(
    "needle1",
    "/alpha/hello",
    "concept",
    "alpha hello world row",
    attrsFor(42),
    "2026-06-20T12:00:00.000Z",
  );
  out += pinnedRow(
    "needle2",
    "/beta/hello",
    "raw_note",
    "beta says hello too",
    DUP_ATTRS,
    "2026-06-19T12:00:00.000Z",
  );
  out += pinnedRow(
    "nonneedle1",
    "/alpha/quiet",
    "concept",
    "nothing to see here",
    attrsFor(43),
    "2026-06-18T12:00:00.000Z",
  );

  fs.writeFileSync(
    path.join(nsDir, "concept", "2026-06", "current.jsonl"),
    out,
    "utf-8",
  );
  fs.writeFileSync(
    path.join(nsDir, "raw_note", "2026-06", "current.jsonl"),
    out,
    "utf-8",
  );
}

describe("README-19: GET /api/memories?contains= never aborts the daemon", () => {
  beforeAll(async () => {
    scratchDir = fs.mkdtempSync(path.join(os.tmpdir(), "duckbrain-readme19-"));
    oldNamespacesPath = process.env.DUCKBRAIN_NAMESPACES_PATH;
    process.env.DUCKBRAIN_NAMESPACES_PATH = scratchDir;
    buildPoisonedNamespace(path.join(scratchDir, "readme19"));

    const app = createHttpServer({ authType: "none" });
    server = createServer(app);
    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", () => {
        const addr = server.address();
        if (addr && typeof addr !== "string") port = addr.port;
        resolve();
      });
    });
  });

  afterAll(async () => {
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    if (oldNamespacesPath === undefined) {
      delete process.env.DUCKBRAIN_NAMESPACES_PATH;
    } else {
      process.env.DUCKBRAIN_NAMESPACES_PATH = oldNamespacesPath;
    }
    if (scratchDir) {
      // INT-CI-102: the bare fs.rmSync raced async scratch writes (an
      // .embeddings cache flush / DuckDB temp file landing after rmSync had
      // started walking the tree) and threw ENOTEMPTY from rmdir, failing the
      // whole FILE in CI (run 47914772173) even though all 3081 tests passed.
      // Same class as INT-CI-043 / TESTQ-2026-11-08-1. Reuse the established
      // race-safe teardown (bounded retry, never throws — see
      // fe0dcf57 / e0d4b42b); if the dir survives every retry, log its
      // listing as diagnostics. A leftover /tmp scratch dir must never red
      // the suite, so nothing is asserted and nothing is rethrown here.
      await removeTempDirSafely(scratchDir);
      try {
        if (fs.existsSync(scratchDir)) {
          const leftover = fs
            .readdirSync(scratchDir, { recursive: true })
            .slice(0, 20);
          console.warn(
            `[INT-CI-102] scratch dir survived teardown retries ` +
              `(left in place, harmless): ${scratchDir}\n` +
              leftover.map((e) => `  ${e}`).join("\n"),
          );
        }
      } catch {
        // Diagnostics are best-effort; never throw from afterAll.
      }
    }
  });

  it("keyword contains= returns 200 with FILTERED scored results (never an abort)", async () => {
    const { status, body } = await httpRequest(
      "/api/memories?namespace=readme19&contains=hello",
    );

    expect(status).toBe(200);
    expect(Array.isArray(body.items)).toBe(true);
    expect(body.items.length).toBeGreaterThanOrEqual(1);
    for (const item of body.items) {
      const haystack = `${item.embedding_text ?? ""} ${item.content ?? ""}`;
      expect(haystack.toLowerCase()).toContain("hello");
    }
    // Keyword results carry score (+ snippet per RETR-001/RETR-008); a bare
    // unfiltered page would not be distinguishable here, so assert the
    // ranking fields exist too.
    expect(body.items[0]).toHaveProperty("score");
  });

  it("keyword contains= with a nonsense token returns 200 with zero items", async () => {
    const { status, body } = await httpRequest(
      "/api/memories?namespace=readme19&contains=zzznothingreadme19",
    );

    expect(status).toBe(200);
    expect(Array.isArray(body.items)).toBe(true);
    expect(body.items.length).toBe(0);
  });

  it("keyword contains= with LIKE-hostile characters returns 200 without aborting", async () => {
    const { status } = await httpRequest(
      `/api/memories?namespace=readme19&contains=${encodeURIComponent("100%_o'clock")}`,
    );

    expect(status).toBe(200);
  });

  it("the daemon is still alive after the contains= triggers (plain list 200)", async () => {
    const { status, body } = await httpRequest(
      "/api/memories?namespace=readme19&limit=5",
    );

    expect(status).toBe(200);
    expect(Array.isArray(body.items)).toBe(true);
  });
});
