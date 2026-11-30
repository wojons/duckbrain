/**
 * DF-2026-30 — Memory Fabric `records:validate` pre-flight verb.
 *
 * Design authority: docs/design/memory-fabric-protocol-mvp.md sec 1.1;
 * client contract memory-fabric-plugin :: memory_fabric/client.py::validate_record.
 *
 * ch:trace row=DF-2026-30 spec=docs/design/memory-fabric-protocol-mvp.md#1.1 test=src/http/routes/fabric-records-validate.test.ts evidence=none:worker-commit-will-be-bound-by-foreman witness=none:ephemeral-worker-verification verdict=none:foreman-will-run commit=none:foreman-will-bind memory=none:foreman-will-write
 *
 * Arms proven here (hermetic: loopback only, no namespace writes, no auth state):
 *   1. success        — a valid record answers 200 {valid:true, record_id,
 *                       content_hash}; the hash is an INDEPENDENT canonical-JSON
 *                       sha256 (computed in this test with its own serializer),
 *                       is key-order independent, and round-trips when the
 *                       client echoes it back as `content_hash`;
 *   2. closed set     — each of the six violation codes fires from its own
 *                       structural cause, in canonical enum order, and no
 *                       violation outside the closed enum is ever emitted;
 *   3. version gate   — missing/blank X-Fabric-Version is 400
 *                       FABRIC_VERSION_MISSING; another major is 400
 *                       FABRIC_VERSION_UNSUPPORTED; a minor bump proceeds;
 *   4. negative ctrl  — malformed input (non-object body, bad envelope types,
 *                       unparseable JSON) is a flat {error, code} 400 and is
 *                       NEVER accepted as valid;
 *   5. pre-flight     — nothing is persisted: the namespaces root is byte-for-
 *                       byte unchanged after valid and invalid calls, and the
 *                       owned modules import no storage/write path.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import express from "express";
import fs from "fs";
import path from "path";
import http from "http";
import crypto from "crypto";
import { createServer, type Server } from "http";
import { createFabricRecordsValidateRoutes } from "./fabric-records-validate";
import {
  FABRIC_KINDS,
  RECORD_MAX_CANONICAL_BYTES,
  RECORD_VIOLATION_CODES,
  canonicalStringify,
  contentHashBasis,
  countDecisionMarkers,
} from "../../fabric/record-validation";
import { errorHandler } from "../middleware/errorHandler";

const VERSION_HEADER = "x-fabric-version";
const VALIDATE_PATH = "/api/fabric/v1/records:validate";

let server: Server;
let port = 0;

interface HttpResponse {
  status: number;
  body: any;
  text: string;
}

function httpRequest(
  method: string,
  requestPath: string,
  body?: unknown,
  options: { headers?: Record<string, string>; raw?: string } = {},
): Promise<HttpResponse> {
  return new Promise((resolve, reject) => {
    const headers: Record<string, string> = {
      Host: "localhost",
      ...(options.headers ?? {}),
    };
    const payload =
      options.raw !== undefined
        ? options.raw
        : body === undefined
          ? undefined
          : JSON.stringify(body);
    if (payload !== undefined && headers["Content-Type"] === undefined) {
      headers["Content-Type"] = "application/json";
    }
    const req = http.request(
      { hostname: "127.0.0.1", port, path: requestPath, method, headers },
      (res) => {
        let data = "";
        res.on("data", (chunk: Buffer) => {
          data += chunk.toString();
        });
        res.on("end", () => {
          try {
            resolve({ status: res.statusCode ?? 0, body: JSON.parse(data), text: data });
          } catch {
            resolve({ status: res.statusCode ?? 0, body: data, text: data });
          }
        });
      },
    );
    req.on("error", reject);
    if (payload !== undefined) req.write(payload);
    req.end();
  });
}

/** POST the validate verb with the protocol's version header by default. */
function postValidate(
  body?: unknown,
  options: { headers?: Record<string, string>; raw?: string } = {},
): Promise<HttpResponse> {
  const headers: Record<string, string> = {
    [VERSION_HEADER]: "1",
    ...(options.headers ?? {}),
  };
  return httpRequest("POST", VALIDATE_PATH, body, { ...options, headers });
}

function validBody(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: "rec-alpha",
    content: "the quick brown fox",
    kind: "concept",
    project: "proj-acme",
    sources: [
      {
        uri: "duckbrain://ns/proj-acme/kinds/prd",
        snapshot_hash: "a".repeat(64),
      },
    ],
    actor: "plugin",
    ...overrides,
  };
}

/** Independent canonical serializer — deliberately NOT the module's function. */
function independentlySortedJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(independentlySortedJson).join(",")}]`;
  }
  if (value !== null && typeof value === "object") {
    const record = value as Record<string, unknown>;
    const entries = Object.keys(record)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${independentlySortedJson(record[key])}`);
    return `{${entries.join(",")}}`;
  }
  return JSON.stringify(value);
}

function independentContentHash(body: Record<string, unknown>): string {
  const record: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(body)) {
    if (["kind", "project", "sources", "actor"].includes(key)) continue;
    if (["content_hash", "expected_content_hash", "known_content_hash"].includes(key)) continue;
    record[key] = value;
  }
  return crypto
    .createHash("sha256")
    .update(independentlySortedJson(record), "utf-8")
    .digest("hex");
}

function codesOf(response: HttpResponse): string[] {
  return (response.body.violations ?? []).map((violation: any) => violation.code);
}

beforeAll(async () => {
  const app = express();
  app.use(express.json({ limit: "10mb" }));
  app.use("/api/fabric/v1", createFabricRecordsValidateRoutes());
  // The production app mounts the house error handler; mirroring it here is
  // what proves an unparseable body lands on the FLAT envelope, not HTML.
  app.use(errorHandler);
  server = createServer(app);
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const address = server.address();
  port = address && typeof address !== "string" ? address.port : 0;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

describe("DF-2026-30: valid record answers the protocol's success shape", () => {
  it("returns 200 {valid:true, record_id, content_hash} with an independently verified hash", async () => {
    const body = validBody();
    const response = await postValidate(body);

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      valid: true,
      record_id: "rec-alpha",
    });
    expect(response.body.content_hash).toMatch(/^[0-9a-f]{64}$/);
    // Cross-check: the wire hash is the canonical-JSON sha256 this test
    // computes with its OWN serializer (not the module's).
    expect(response.body.content_hash).toBe(independentContentHash(body));
    // record_bytes is the canonical record size, envelope excluded.
    const canonicalRecord = independentlySortedJson({ id: "rec-alpha", content: "the quick brown fox" });
    expect(response.body.record_bytes).toBe(Buffer.byteLength(canonicalRecord, "utf-8"));
    expect(Object.prototype.hasOwnProperty.call(response.body, "violations")).toBe(false);
  });

  it("is deterministic and key-order independent", async () => {
    const first = await postValidate(validBody());
    const second = await postValidate(validBody());
    expect(second.body.content_hash).toBe(first.body.content_hash);

    const reordered = await postValidate({
      actor: "plugin",
      project: "proj-acme",
      kind: "concept",
      sources: [],
      content: "the quick brown fox",
      id: "rec-alpha",
    });
    expect(reordered.status).toBe(200);
    expect(reordered.body.content_hash).toBe(first.body.content_hash);
  });

  it("derives a deterministic record_id when the record carries none", async () => {
    const body = validBody();
    delete body.id;
    const first = await postValidate(body);
    const second = await postValidate(body);
    expect(first.body.valid).toBe(true);
    expect(first.body.record_id).toMatch(/^rec_[0-9a-f]{24}$/);
    expect(second.body.record_id).toBe(first.body.record_id);
  });

  it("accepts an echoed content_hash (retry round-trip) without a conflict", async () => {
    const body = validBody();
    const first = await postValidate(body);
    expect(first.body.valid).toBe(true);

    const replay = await postValidate({ ...body, content_hash: first.body.content_hash });
    expect(replay.status).toBe(200);
    expect(replay.body.valid).toBe(true);
    expect(replay.body.content_hash).toBe(first.body.content_hash);

    const prefixed = await postValidate({
      ...body,
      expected_content_hash: `sha256:${first.body.content_hash}`,
    });
    expect(prefixed.body.valid).toBe(true);
  });

  it("accepts every kind in the closed enum", async () => {
    for (const kind of FABRIC_KINDS) {
      const response = await postValidate(validBody({ kind }));
      expect(response.status, `kind=${kind}`).toBe(200);
      expect(response.body.valid, `kind=${kind}`).toBe(true);
    }
  });
});

describe("DF-2026-30: the six closed violation codes", () => {
  it("KIND_NOT_IN_ENUM for an unknown kind, a missing kind, a blank kind and wrong case", async () => {
    for (const kind of ["spec_packet", "", "   ", "Concept", 42, null, undefined]) {
      const body = validBody();
      if (kind === undefined) delete body.kind;
      else body.kind = kind;
      const response = await postValidate(body);
      expect(response.status, `kind=${String(kind)}`).toBe(200);
      expect(response.body.valid, `kind=${String(kind)}`).toBe(false);
      expect(codesOf(response)).toEqual(["KIND_NOT_IN_ENUM"]);
    }
  });

  it("PROJECT_MISSING for a missing, blank or non-string project", async () => {
    for (const project of [undefined, "", "   ", 42, null]) {
      const body = validBody();
      if (project === undefined) delete body.project;
      else body.project = project;
      const response = await postValidate(body);
      expect(response.body.valid, `project=${String(project)}`).toBe(false);
      expect(codesOf(response)).toEqual(["PROJECT_MISSING"]);
    }
  });

  it("SIZE_OVER_CAP is measured on canonical record bytes at the documented cap boundary", async () => {
    // Canonical form of {content:"<N chars>"} is `{"content":"<N>"}` = N + 14 bytes.
    const atCap = "a".repeat(RECORD_MAX_CANONICAL_BYTES - 14);
    const passBody = validBody({ id: undefined, content: atCap });
    delete passBody.id;
    const pass = await postValidate(passBody);
    expect(pass.body.valid).toBe(true);
    expect(pass.body.record_bytes).toBe(RECORD_MAX_CANONICAL_BYTES);

    const overCap = "a".repeat(RECORD_MAX_CANONICAL_BYTES - 13);
    const overBody = validBody({ id: undefined, content: overCap });
    delete overBody.id;
    const over = await postValidate(overBody);
    expect(over.body.valid).toBe(false);
    expect(codesOf(over)).toEqual(["SIZE_OVER_CAP"]);
    expect(over.body.violations[0].detail).toContain(String(RECORD_MAX_CANONICAL_BYTES));
  });

  it("SIZE_OVER_CAP ignores the envelope: a huge sources list is not record content", async () => {
    const sources = Array.from({ length: 200 }, (_unused, index) => ({
      uri: `duckbrain://ns/proj-acme/kinds/${index}`.padEnd(400, "x"),
      snapshot_hash: "b".repeat(64),
    }));
    const response = await postValidate(validBody({ sources }));
    expect(response.body.valid).toBe(true);
  });

  it("MULTI_DECISION_RECORD fires on structural markers only", async () => {
    const twoDecisions = await postValidate(
      validBody({ decisions: [{ id: "d1" }, { id: "d2" }] }),
    );
    expect(twoDecisions.body.valid).toBe(false);
    expect(codesOf(twoDecisions)).toEqual(["MULTI_DECISION_RECORD"]);

    const singularPlusArray = await postValidate(
      validBody({ decision: { id: "d1" }, decisions: [{ id: "d2" }] }),
    );
    expect(codesOf(singularPlusArray)).toEqual(["MULTI_DECISION_RECORD"]);

    // One marker of either shape stays valid; an empty array is no marker.
    for (const overrides of [
      { decisions: [{ id: "d1" }] },
      { decision: { id: "d1" } },
      { decisions: [] },
    ]) {
      const response = await postValidate(validBody(overrides));
      expect(response.body.valid, JSON.stringify(overrides)).toBe(true);
    }

    // Prose is never inspected: a record that merely TALKS about decisions is fine.
    const prose = await postValidate(
      validBody({ content: "we decided two things: ship it and tell nobody" }),
    );
    expect(prose.body.valid).toBe(true);

    // The exported counter is the pinned definition.
    expect(countDecisionMarkers({ decisions: [{}, {}] })).toBe(2);
    expect(countDecisionMarkers({ decision: {} })).toBe(1);
    expect(countDecisionMarkers({ decisions: [] })).toBe(0);
    expect(countDecisionMarkers({ content: "prose" })).toBe(0);
  });

  it("SNAPSHOT_CITATION_MISSING: every source needs uri + snapshot_hash", async () => {
    const noHash = await postValidate(
      validBody({ sources: [{ uri: "file:///home/x/MEMORY.md" }] }),
    );
    expect(codesOf(noHash)).toEqual(["SNAPSHOT_CITATION_MISSING"]);
    expect(noHash.body.violations[0].detail).toContain("sources[0]");
    expect(noHash.body.violations[0].detail).toContain("snapshot_hash");

    const noUri = await postValidate(
      validBody({ sources: [{ snapshot_hash: "c".repeat(64) }] }),
    );
    expect(codesOf(noUri)).toEqual(["SNAPSHOT_CITATION_MISSING"]);

    const blankBoth = await postValidate(
      validBody({ sources: [{ uri: "  ", snapshot_hash: "" }] }),
    );
    expect(codesOf(blankBoth)).toEqual(["SNAPSHOT_CITATION_MISSING"]);

    const notAnObject = await postValidate(validBody({ sources: ["just-a-string"] }));
    expect(codesOf(notAnObject)).toEqual(["SNAPSHOT_CITATION_MISSING"]);

    // An empty source list is vacuously satisfied (the plugin's fabric_write
    // path sends `sources=()` — pre-flight must not refuse it for that).
    const none = await postValidate(validBody({ sources: [] }));
    expect(none.body.valid).toBe(true);
  });

  it("SNAPSHOT_CITATION_MISSING: a bare Auger id is refused, a versioned citation is not", async () => {
    const bareId = await postValidate(
      validBody({
        sources: [
          { uri: "auger://spec/task-block-7", snapshot_hash: "d".repeat(64) },
        ],
      }),
    );
    expect(bareId.body.valid).toBe(false);
    expect(codesOf(bareId)).toEqual(["SNAPSHOT_CITATION_MISSING"]);
    expect(bareId.body.violations[0].detail).toContain("bare Auger id");

    const structured = [
      // (block id, version) pair in structured fields
      {
        uri: "auger://spec/task-block-7",
        snapshot_hash: "d".repeat(64),
        block_id: "task-block-7",
        version: 3,
      },
      // packet digest
      {
        uri: "auger://spec/task-block-7",
        snapshot_hash: "d".repeat(64),
        packet_digest: `sha256:${"e".repeat(64)}`,
      },
      // version in the uri query
      {
        uri: "auger://spec/task-block-7?version=4",
        snapshot_hash: "d".repeat(64),
      },
      // version in the uri path
      {
        uri: "auger://spec/task-block-7@5",
        snapshot_hash: "d".repeat(64),
      },
    ];
    for (const source of structured) {
      const response = await postValidate(validBody({ sources: [source] }));
      expect(response.body.valid, JSON.stringify(source)).toBe(true);
    }

    // A digest-shaped packet_digest is required: a bare word is not a digest.
    const notADigest = await postValidate(
      validBody({
        sources: [
          {
            uri: "auger://spec/task-block-7",
            snapshot_hash: "d".repeat(64),
            packet_digest: "packet-7",
          },
        ],
      }),
    );
    expect(codesOf(notADigest)).toEqual(["SNAPSHOT_CITATION_MISSING"]);
  });

  it("HASH_IDEMPOTENCY_CONFLICT: a mismatched or self-contradicting identity claim", async () => {
    const mismatched = await postValidate(validBody({ content_hash: "f".repeat(64) }));
    expect(mismatched.status).toBe(200);
    expect(mismatched.body.valid).toBe(false);
    expect(codesOf(mismatched)).toEqual(["HASH_IDEMPOTENCY_CONFLICT"]);

    const body = validBody();
    const known = (await postValidate(body)).body.content_hash as string;
    const disagreeing = await postValidate({
      ...body,
      content_hash: known,
      known_content_hash: "0".repeat(64),
    });
    expect(codesOf(disagreeing)).toEqual(["HASH_IDEMPOTENCY_CONFLICT"]);
    expect(disagreeing.body.violations[0].detail).toContain("disagree");

    // Case-insensitive hex and the sha256: prefix normalize to the same identity.
    const upper = await postValidate({ ...body, content_hash: known.toUpperCase() });
    expect(upper.body.valid).toBe(true);
  });

  it("emits all six codes, in the closed enum's order, for a fully broken request", async () => {
    const response = await postValidate(
      validBody({
        kind: "spec_packet",
        project: "",
        content: "a".repeat(RECORD_MAX_CANONICAL_BYTES),
        decisions: [{ id: "d1" }, { id: "d2" }],
        sources: [{ uri: "auger://spec/task-block-7", snapshot_hash: "d".repeat(64) }],
        content_hash: "f".repeat(64),
      }),
    );
    expect(response.status).toBe(200);
    expect(response.body.valid).toBe(false);
    expect(codesOf(response)).toEqual([...RECORD_VIOLATION_CODES]);
    for (const violation of response.body.violations) {
      expect(typeof violation.detail).toBe("string");
      expect(violation.detail.length).toBeGreaterThan(0);
    }
  });
});

describe("DF-2026-30: X-Fabric-Version fail-closed gate", () => {
  it("400 FABRIC_VERSION_MISSING with no header or a blank one", async () => {
    const headerSets: Array<Record<string, string>> = [
      {},
      { [VERSION_HEADER]: "" },
      { [VERSION_HEADER]: "   " },
    ];
    for (const headers of headerSets) {
      const response = await httpRequest("POST", VALIDATE_PATH, validBody(), {
        headers,
      });
      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({ code: "FABRIC_VERSION_MISSING" });
      expect(typeof response.body.error).toBe("string");
      expect(response.body.valid).toBeUndefined();
    }
  });

  it("400 FABRIC_VERSION_UNSUPPORTED for another major, and proceeds on a minor bump", async () => {
    for (const version of ["2", "2.0", "0.9", "1beta"]) {
      const response = await postValidate(validBody(), {
        headers: { [VERSION_HEADER]: version },
      });
      expect(response.status, version).toBe(400);
      expect(response.body).toMatchObject({ code: "FABRIC_VERSION_UNSUPPORTED" });
      expect(response.body.valid).toBeUndefined();
    }

    const minor = await postValidate(validBody(), {
      headers: { [VERSION_HEADER]: "1.4" },
    });
    expect(minor.status).toBe(200);
    expect(minor.body.valid).toBe(true);
  });

  it("the version gate runs before body parsing: a missing header refuses a garbage body", async () => {
    const response = await httpRequest("POST", VALIDATE_PATH, ["not", "an", "object"], {
      headers: {},
    });
    expect(response.status).toBe(400);
    expect(response.body.code).toBe("FABRIC_VERSION_MISSING");
  });
});

describe("DF-2026-30: malformed input is never accepted as valid", () => {
  it("flat 400 FABRIC_BODY_INVALID for a non-object JSON container", async () => {
    const response = await postValidate([]);
    expect(response.status).toBe(400);
    expect(response.body).toMatchObject({ code: "FABRIC_BODY_INVALID" });
    expect(response.body.valid).toBeUndefined();
    expect(response.body.violations).toBeUndefined();
  });

  it("flat 400 for scalar / null bodies (express.json strict mode refuses them before the handler)", async () => {
    // express.json() runs with `strict: true`, so a top-level scalar or null
    // never reaches req.body: it is a parse error. The requirement here is the
    // ENVELOPE (flat {error, code}, never {valid:true}), and the house
    // INVALID_JSON code is the correct one for a body that is not JSON-object
    // shaped at all.
    for (const body of ["a string", 42, true, null]) {
      const response = await postValidate(body);
      expect(response.status, JSON.stringify(body)).toBe(400);
      expect(response.body, JSON.stringify(body)).toMatchObject({
        code: "INVALID_JSON",
      });
      expect(typeof response.body.error).toBe("string");
      expect(response.body.valid).toBeUndefined();
      expect(response.body.violations).toBeUndefined();
    }
  });

  it("flat 400 FABRIC_BODY_INVALID when no body is sent at all", async () => {
    const response = await httpRequest("POST", VALIDATE_PATH, undefined, {
      headers: { [VERSION_HEADER]: "1" },
    });
    expect(response.status).toBe(400);
    expect(response.body.code).toBe("FABRIC_BODY_INVALID");
    expect(response.body.valid).toBeUndefined();
  });

  it("flat 400 for a wrong-typed envelope or identity-claim field", async () => {
    const cases: Array<Record<string, unknown>> = [
      { sources: "not-an-array" },
      { sources: { uri: "x" } },
      { actor: 42 },
      { content_hash: 42 },
      { known_content_hash: "" },
      { expected_content_hash: null },
    ];
    for (const overrides of cases) {
      const response = await postValidate(validBody(overrides));
      expect(response.status, JSON.stringify(overrides)).toBe(400);
      expect(response.body).toMatchObject({ code: "FABRIC_BODY_INVALID" });
      expect(response.body.valid).toBeUndefined();
    }
  });

  it("unparseable JSON is a flat 400 INVALID_JSON, never {valid:true}", async () => {
    const response = await postValidate(undefined, { raw: '{"kind": "concept"' });
    expect(response.status).toBe(400);
    expect(response.body).toMatchObject({ code: "INVALID_JSON" });
    expect(response.body.valid).toBeUndefined();
  });

  it("only POST reaches the verb (GET is not routed)", async () => {
    const response = await httpRequest("GET", VALIDATE_PATH, undefined, {
      headers: { [VERSION_HEADER]: "1" },
    });
    expect(response.status).toBe(404);
  });
});

describe("DF-2026-30: pre-flight only — no persistence, no write path", () => {
  it("leaves the namespaces root untouched after valid and invalid calls", async () => {
    const root = process.env.DUCKBRAIN_NAMESPACES_PATH;
    expect(root).toBeTruthy();

    const snapshot = (): string[] => {
      const entries: string[] = [];
      const walk = (dir: string, prefix: string): void => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
          const rel = path.join(prefix, entry.name);
          entries.push(`${entry.isDirectory() ? "d" : "f"}:${rel}`);
          if (entry.isDirectory()) walk(path.join(dir, entry.name), rel);
        }
      };
      walk(root as string, "");
      return entries.sort();
    };

    const before = snapshot();
    await postValidate(validBody({ id: "rec-no-write" }));
    await postValidate(validBody({ kind: "not-a-kind" }));
    await postValidate(validBody({ content_hash: "f".repeat(64) }));
    expect(snapshot()).toEqual(before);
  });

  it("the owned modules import only the route framework, crypto and each other", () => {
    const dir = path.resolve(__dirname, "..", "..", "fabric");
    const sources = [
      fs.readFileSync(path.join(dir, "record-validation.ts"), "utf-8"),
      fs.readFileSync(path.join(__dirname, "fabric-records-validate.ts"), "utf-8"),
    ];
    const specifiers = sources.flatMap((source) =>
      [...source.matchAll(/^\s*(?:import|export)[^;]*?from\s+"([^"]+)"/gm)].map(
        (match) => match[1],
      ),
    );
    assertOnlyAllowedImports(specifiers);
  });
});

/** Allowed import specifiers for the pre-flight verb's own modules. */
const ALLOWED_IMPORT_SPECIFIERS = new Set([
  "express",
  "crypto",
  "../../fabric/record-validation",
]);

function assertOnlyAllowedImports(specifiers: string[]): void {
  expect(specifiers.length).toBeGreaterThan(0);
  for (const specifier of specifiers) {
    expect(
      ALLOWED_IMPORT_SPECIFIERS.has(specifier),
      `unexpected import "${specifier}" in the pre-flight verb — it must not reach a storage or write path`,
    ).toBe(true);
  }
}

// The canonical-record bytes fixture above relies on the module's serializer
// agreeing with JSON.stringify for plain JSON values; pin that premise so a
// future change to canonicalStringify cannot silently invalidate the arithmetic.
describe("DF-2026-30: canonical serializer premise", () => {
  it("matches JSON.stringify for JSON-safe values with sorted keys", () => {
    const value = { b: 2, a: [1, "two", null], c: { z: true, y: [] } };
    expect(canonicalStringify(value)).toBe(independentlySortedJson(value));
    expect(Buffer.byteLength(canonicalStringify({ content: "abc" }), "utf-8")).toBe(7 + 10);
  });

  it("contentHashBasis drops envelope-less identity claims", () => {
    expect(contentHashBasis({ id: "x", content_hash: "y" })).toEqual({ id: "x" });
  });
});
