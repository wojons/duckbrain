/**
 * DF-2026-30 — Memory Fabric `records:validate` PRE-FLIGHT validator.
 *
 * Design authority: `docs/design/memory-fabric-protocol-mvp.md` sec 1
 * (`POST /api/fabric/v1/records:validate`). The verb is pre-flight ONLY:
 * nothing here persists, no existing memory/table writer is called, and no
 * durable state is introduced (a future `HASH_IDEMPOTENCY_*` check that needs
 * cross-request memory is explicitly out of scope — see below).
 *
 * Wire contract this module implements (client: memory-fabric-plugin
 * `memory_fabric/client.py::validate_record`):
 *
 *   request body  = the record object MERGED with {kind, project, sources, actor}
 *   200           = {valid:true, record_id, content_hash}  (additive: record_bytes)
 *   200           = {valid:false, violations:[{code, field?, detail}]}
 *   400           = flat house envelope {error, code}  — never {valid:true}
 *
 * The violation set is CLOSED and every entry carries one of the six exact
 * enum strings below. Nothing else may be emitted; an unknown/malformed
 * request is a flat error envelope, never a fabricated "valid".
 *
 * Design decisions this file pins (each one is exported so the test can
 * assert it instead of trusting prose):
 *
 *  - RECORD_MAX_CANONICAL_BYTES (SIZE_OVER_CAP). The protocol names a
 *    per-record cap as new machinery ("only the 10MB body limit exists
 *    today"). We pick a bounded 64 KiB over the record's CANONICAL JSON bytes
 *    (envelope fields excluded — they are not record content).
 *  - countDecisionMarkers (MULTI_DECISION_RECORD). Structural only, never
 *    inferred from prose: the record's `decisions` array entries plus a
 *    non-null singular `decision` member; more than one marker in total is a
 *    multi-decision record.
 *  - Auger citations (SNAPSHOT_CITATION_MISSING). Every source must carry a
 *    non-blank `uri` and `snapshot_hash`; an `auger://` source must additionally
 *    cite (block id, version) or a packet digest — a BARE id is refused. The
 *    version may ride the structured fields (`block_id` + `version`), the
 *    packet digest (`packet_digest`), or the uri itself (`?version=…` /
 *    `<id>@<version>`).
 *  - computeContentHash / hash-claim checking (HASH_IDEMPOTENCY_CONFLICT). The
 *    content identity is the sha256 of the CANONICAL JSON of the record with
 *    the envelope fields and the supplied identity-claim fields removed, so a
 *    client can echo the returned `content_hash` back on a retry and be
 *    accepted. Request-level conflict arms: two supplied claim fields that
 *    disagree, or any supplied claim that differs from the computed hash. No
 *    hidden table, no last-seen cache — the check is a pure function of the
 *    request, which is the only shape a pre-flight verb may have.
 */
import crypto from "crypto";

/** The four envelope fields the client merges into the record (doc sec 1). */
export const FABRIC_ENVELOPE_FIELDS = [
  "kind",
  "project",
  "sources",
  "actor",
] as const;

/** Closed `kind` enum (protocol doc sec 1.1). Nothing else validates. */
export const FABRIC_KINDS = [
  "person",
  "event",
  "concept",
  "message",
  "config",
  "raw_note",
  "lesson",
  "completed",
  "prd",
] as const;

export type FabricKind = (typeof FABRIC_KINDS)[number];

/** Bounded per-record byte cap, measured on canonical JSON (SIZE_OVER_CAP). */
export const RECORD_MAX_CANONICAL_BYTES = 64 * 1024;

/** The closed violation enum — no other code may ever be emitted. */
export const RECORD_VIOLATION_CODES = [
  "KIND_NOT_IN_ENUM",
  "PROJECT_MISSING",
  "SIZE_OVER_CAP",
  "MULTI_DECISION_RECORD",
  "SNAPSHOT_CITATION_MISSING",
  "HASH_IDEMPOTENCY_CONFLICT",
] as const;

export type RecordViolationCode = (typeof RECORD_VIOLATION_CODES)[number];

/** Request-level content identities a caller may supply for the idempotency check. */
export const SUPPLIED_CONTENT_HASH_FIELDS = [
  "content_hash",
  "expected_content_hash",
  "known_content_hash",
] as const;

/** Structural decision markers (MULTI_DECISION_RECORD). */
export const DECISION_MARKER_FIELDS = ["decisions", "decision"] as const;

/** Record id fields echoed back as `record_id` when present. */
export const RECORD_ID_FIELDS = ["id", "record_id"] as const;

/** Scheme marker for Auger citations (provenance must not be a bare id). */
export const AUGER_URI_PREFIX = "auger://";

/** A packet digest is sha256-shaped hex, optionally prefixed. */
export const PACKET_DIGEST_RE = /^(?:sha256:)?[0-9a-f]{16,128}$/i;

/** Version header the fabric route family is gated on. */
export const FABRIC_VERSION_HEADER = "x-fabric-version";
export const FABRIC_MAJOR_VERSION = "1";

/** Flat error codes emitted by this verb's gate/body guard (house envelope). */
export const FABRIC_VERSION_MISSING_CODE = "FABRIC_VERSION_MISSING";
export const FABRIC_VERSION_UNSUPPORTED_CODE = "FABRIC_VERSION_UNSUPPORTED";
export const FABRIC_BODY_INVALID_CODE = "FABRIC_BODY_INVALID";

export interface RecordViolation {
  code: RecordViolationCode;
  /** The offending field, when the violation is attributable to one. */
  field?: string;
  /** Human-readable, payload-free detail (field names + source indices only). */
  detail: string;
}

export interface FlatFabricError {
  error: string;
  code: string;
}

export type FabricRecordValidation =
  | { status: "malformed"; error: string; code: string }
  | {
      status: "valid";
      recordId: string;
      contentHash: string;
      recordBytes: number;
      kind: FabricKind;
      project: string;
    }
  | { status: "invalid"; violations: RecordViolation[] };

/**
 * Canonical JSON: keys sorted, no insignificant whitespace, arrays in order.
 * Mirrors `canonicalStringify` in src/receipts/sessionActivityReceipt.ts (the
 * house observation-hash basis) with `undefined` coerced to `null` so a
 * non-JSON value can never make the byte count or hash non-deterministic.
 */
export function canonicalStringify(value: unknown): string {
  if (value === undefined || value === null) return "null";
  if (Array.isArray(value)) {
    return `[${value.map(canonicalStringify).join(",")}]`;
  }
  if (typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, entryValue]) => entryValue !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([key, entryValue]) => `${JSON.stringify(key)}:${canonicalStringify(entryValue)}`);
    return `{${entries.join(",")}}`;
  }
  const scalar = JSON.stringify(value);
  return scalar === undefined ? "null" : scalar;
}

export function canonicalByteLength(value: unknown): number {
  return Buffer.byteLength(canonicalStringify(value), "utf-8");
}

export function sha256Hex(input: string): string {
  return crypto.createHash("sha256").update(input, "utf-8").digest("hex");
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function nonBlankString(value: unknown): value is string {
  return typeof value === "string" && value.trim() !== "";
}

/**
 * The record portion of the request body: everything the client sent except
 * the four envelope fields. These bytes are what the per-record cap measures.
 */
export function extractRecord(
  payload: Record<string, unknown>,
): Record<string, unknown> {
  const record: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(payload)) {
    if ((FABRIC_ENVELOPE_FIELDS as readonly string[]).includes(key)) continue;
    record[key] = value;
  }
  return record;
}

/**
 * Hash basis: the record without the caller-supplied identity claims, so the
 * hash never depends on itself and an echoed `content_hash` round-trips.
 */
export function contentHashBasis(
  record: Record<string, unknown>,
): Record<string, unknown> {
  const basis: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(record)) {
    if ((SUPPLIED_CONTENT_HASH_FIELDS as readonly string[]).includes(key)) continue;
    basis[key] = value;
  }
  return basis;
}

/** Canonical-JSON sha256 over the record's identity basis. */
export function computeContentHash(record: Record<string, unknown>): string {
  return sha256Hex(canonicalStringify(contentHashBasis(record)));
}

/** Normalize a supplied hash claim: strip an optional `sha256:` prefix, lowercase. */
export function normalizeSuppliedContentHash(raw: string): string {
  const trimmed = raw.trim();
  const match = /^sha256:(.*)$/i.exec(trimmed);
  return (match ? match[1] : trimmed).trim().toLowerCase();
}

/**
 * Count structural decision markers: entries of a `decisions` array plus a
 * non-null singular `decision` member. Prose is never inspected.
 */
export function countDecisionMarkers(record: Record<string, unknown>): number {
  let count = 0;
  for (const field of DECISION_MARKER_FIELDS) {
    if (!Object.prototype.hasOwnProperty.call(record, field)) continue;
    const value = record[field];
    if (value === null || value === undefined) continue;
    if (Array.isArray(value)) {
      count += value.length;
      continue;
    }
    count += 1;
  }
  return count;
}

/** `record_id` echo: a supplied id, else a deterministic content-derived value. */
export function deriveRecordId(
  record: Record<string, unknown>,
  contentHash: string,
): string {
  for (const field of RECORD_ID_FIELDS) {
    const value = record[field];
    if (nonBlankString(value)) return value.trim();
  }
  return `rec_${contentHash.slice(0, 24)}`;
}

/** True when an `auger://` uri itself carries a version (query param or `@version`). */
function augerUriCarriesVersion(uri: string): boolean {
  try {
    const parsed = new URL(uri);
    const queryVersion = parsed.searchParams.get("version");
    if (nonBlankString(queryVersion)) return true;
    const segments = parsed.pathname.split("/").filter((segment) => segment !== "");
    const last = segments[segments.length - 1] ?? "";
    const at = last.lastIndexOf("@");
    return at >= 0 && last.slice(at + 1).trim() !== "";
  } catch {
    return false;
  }
}

/**
 * Auger provenance must be (block id, version) or a packet digest. A bare id
 * (uri only, no version anywhere) is refused — protocol doc sec 1.1.
 */
function augerCitationSatisfied(source: Record<string, unknown>): boolean {
  const digest = source.packet_digest;
  if (typeof digest === "string" && PACKET_DIGEST_RE.test(digest.trim())) {
    return true;
  }
  const blockId = source.block_id;
  const version = source.version;
  const hasVersion =
    nonBlankString(version) ||
    (typeof version === "number" && Number.isFinite(version));
  if (nonBlankString(blockId) && hasVersion) return true;
  const uri = source.uri;
  return typeof uri === "string" && augerUriCarriesVersion(uri);
}

/** Per-source citation problems, as payload-free strings. */
function sourceCitationProblems(sources: unknown[]): string[] {
  const problems: string[] = [];
  sources.forEach((source, index) => {
    if (!isPlainObject(source)) {
      problems.push(`sources[${index}] is not an object`);
      return;
    }
    const missing: string[] = [];
    if (!nonBlankString(source.uri)) missing.push("uri");
    if (!nonBlankString(source.snapshot_hash)) missing.push("snapshot_hash");
    if (missing.length > 0) {
      problems.push(`sources[${index}] missing ${missing.join("+")}`);
      return;
    }
    const uri = (source.uri as string).trim();
    if (uri.toLowerCase().startsWith(AUGER_URI_PREFIX) && !augerCitationSatisfied(source)) {
      problems.push(
        `sources[${index}] is a bare Auger id (needs block_id+version or packet_digest)`,
      );
    }
  });
  return problems;
}

/**
 * Fail-closed `X-Fabric-Version` gate. Returns the flat error envelope to
 * send, or `null` when the request may proceed.
 */
export function fabricVersionGate(rawHeader: unknown): FlatFabricError | null {
  const header = typeof rawHeader === "string" ? rawHeader.trim() : "";
  if (header === "") {
    return {
      error: "X-Fabric-Version header missing (fail-closed)",
      code: FABRIC_VERSION_MISSING_CODE,
    };
  }
  const major = header.split(".", 1)[0].trim();
  if (major !== FABRIC_MAJOR_VERSION) {
    return {
      error: `unsupported fabric version "${header}"`,
      code: FABRIC_VERSION_UNSUPPORTED_CODE,
    };
  }
  return null;
}

/** Flat malformed-input refusal — never `{valid:true}`. */
function malformed(error: string): FabricRecordValidation {
  return { status: "malformed", error, code: FABRIC_BODY_INVALID_CODE };
}

/**
 * Validate one `records:validate` request body.
 *
 * Pure: no I/O, no mutation of the payload, no persistence. The router maps
 * the three outcomes onto the wire (400 flat / 200 valid / 200 violations).
 */
export function validateFabricRecord(payload: unknown): FabricRecordValidation {
  if (!isPlainObject(payload)) {
    return malformed(
      "Body must be a JSON object: the record merged with {kind, project, sources, actor}",
    );
  }

  // ── envelope shape (malformed input, not a violation) ────────────────────
  const rawSources = payload.sources;
  if (rawSources !== undefined && !Array.isArray(rawSources)) {
    return malformed("Envelope field 'sources' must be an array of {uri, snapshot_hash}");
  }
  const sources: unknown[] = rawSources === undefined ? [] : rawSources;
  if (payload.actor !== undefined && typeof payload.actor !== "string") {
    return malformed("Envelope field 'actor' must be a string");
  }

  for (const field of SUPPLIED_CONTENT_HASH_FIELDS) {
    if (!Object.prototype.hasOwnProperty.call(payload, field)) continue;
    const value = payload[field];
    if (!nonBlankString(value)) {
      return malformed(`Identity claim '${field}' must be a non-blank string`);
    }
  }

  // ── record + content identity ────────────────────────────────────────────
  const record = extractRecord(payload);
  const recordBytes = canonicalByteLength(record);
  const contentHash = computeContentHash(record);

  // ── violations, in the closed enum's canonical order ─────────────────────
  const violations: RecordViolation[] = [];

  const rawKind = typeof payload.kind === "string" ? payload.kind.trim() : "";
  const kindIsValid = (FABRIC_KINDS as readonly string[]).includes(rawKind);
  if (!kindIsValid) {
    violations.push({
      code: "KIND_NOT_IN_ENUM",
      field: "kind",
      detail: `kind must be one of ${FABRIC_KINDS.join(", ")}; got ${rawKind === "" ? "(missing or blank)" : JSON.stringify(rawKind)}`,
    });
  }

  const rawProject = payload.project;
  if (!nonBlankString(rawProject)) {
    violations.push({
      code: "PROJECT_MISSING",
      field: "project",
      detail: "project must be a non-blank string",
    });
  }

  if (recordBytes > RECORD_MAX_CANONICAL_BYTES) {
    violations.push({
      code: "SIZE_OVER_CAP",
      field: "record",
      detail: `record is ${recordBytes} canonical bytes (cap ${RECORD_MAX_CANONICAL_BYTES})`,
    });
  }

  const decisionMarkers = countDecisionMarkers(record);
  if (decisionMarkers > 1) {
    violations.push({
      code: "MULTI_DECISION_RECORD",
      field: DECISION_MARKER_FIELDS.join("/"),
      detail: `record carries ${decisionMarkers} decision markers (max 1)`,
    });
  }

  const citationProblems = sourceCitationProblems(sources);
  if (citationProblems.length > 0) {
    violations.push({
      code: "SNAPSHOT_CITATION_MISSING",
      field: "sources",
      detail: citationProblems.join("; "),
    });
  }

  const claimValues: string[] = [];
  for (const field of SUPPLIED_CONTENT_HASH_FIELDS) {
    const value = payload[field];
    if (typeof value !== "string") continue;
    claimValues.push(normalizeSuppliedContentHash(value));
  }
  const distinctClaims = new Set(claimValues);
  if (distinctClaims.size > 1) {
    violations.push({
      code: "HASH_IDEMPOTENCY_CONFLICT",
      field: SUPPLIED_CONTENT_HASH_FIELDS.join("/"),
      detail: "supplied identity claims disagree with each other",
    });
  } else if (claimValues.length > 0 && !distinctClaims.has(contentHash)) {
    violations.push({
      code: "HASH_IDEMPOTENCY_CONFLICT",
      field: "content_hash",
      detail: `supplied content hash does not match the record's canonical content_hash`,
    });
  }

  if (violations.length > 0) return { status: "invalid", violations };

  return {
    status: "valid",
    recordId: deriveRecordId(record, contentHash),
    contentHash,
    recordBytes,
    kind: rawKind as FabricKind,
    project: (rawProject as string).trim(),
  };
}
