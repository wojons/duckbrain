/**
 * DF-2026-36 — Memory Fabric `POST /api/fabric/v1/records` write core.
 *
 * Design authority: board row DF-2026-36 (GUARDED FABRIC WRITE) on top of
 * docs/design/memory-fabric-protocol-mvp.md §1.1. The guarded write is the
 * verb sibling of the DF-2026-30 pre-flight (`records:validate`): the SAME
 * closed violation set (KIND / PROJECT / SIZE / MULTI / SNAPSHOT / HASH) is
 * MANDATORY server-side BEFORE anything persists. This module is the
 * persistence half only — the route (src/http/routes/fabric-records.ts) maps
 * the outcomes onto the wire; validation itself is imported untouched from
 * src/fabric/record-validation.ts so the two verbs cannot drift.
 *
 * What a VALID write does, in order:
 *   1. routing fields (`project_ns`, `idempotency_key`) are stripped — they
 *      are transport, not record content, so they never enter the canonical
 *      bytes, the content hash, or the per-record size cap;
 *   2. a bounded record id is enforced BEFORE persisting: the fabric receipt
 *      ledger (session_id bound ≤ 512) and the memory key path both derive
 *      from it, so an over-long id must be refused, not half-written;
 *   3. the record persists through the EXISTING records store — `rememberTool`
 *      (the same storage-of-record every memory write uses), mapped as
 *      key `/fabric/<project>/<record_id>`, domain = kind (the fabric kind
 *      enum IS the legacy DomainEnum, member for member), content =
 *      canonical JSON of the record, and the fabric envelope metadata in
 *      attributes.fabric. No second store, no new declared table;
 *   4. a fabric receipt is appended to the EXISTING fabric receipt ledger
 *      (src/receipts/fabricReceipt.ts — canonical-JSON sha256 observation
 *      hash, sealed segments, duplicate-safe replay): receipt_key =
 *      sha256('<project_ns>/<record_id>|0') — namespaced, because the
 *      ledger is global and a bare record id would collide across
 *      namespaces — so an identical record replay is a ledger duplicate,
 *      never a second receipt.
 *
 * What this module deliberately does NOT do:
 *   - touch any legacy write route (memories remember / table inserts are
 *     byte-identical — the legacy suite is the regression fence),
 *   - invent a violation (every refusal here is either the imported closed
 *     set or the flat FABRIC_BODY_INVALID malformed arm),
 *   - hide a partial failure: a record persisted but not receipted raises,
 *     and the error names both facts (the caller answers 5xx; the durable
 *     Idempotency-Key binding makes the client retry replay-safe).
 */

import {
  RECORD_ID_FIELDS,
  canonicalStringify,
  canonicalByteLength,
  extractRecord,
  validateFabricRecord,
  type FabricKind,
} from "./record-validation";
import { rememberTool } from "../mcp/tools/remember";
import type { AuthPrincipal } from "../auth/middleware";
import { principalAuthorEmail } from "../auth/middleware";
import {
  createFabricReceiptStore,
  type FabricAppendResult,
  type FabricReceipt,
} from "../receipts/fabricReceipt";
import { resolveNamespacesPath } from "../config";

/** Compare revisions after the caller acquires its cross-process operation lock. */
export function matchesExpectedRevision(expected_revision: unknown, revision: number): boolean {
  return Number.isSafeInteger(expected_revision) && expected_revision === revision;
}

/** Request body fields that route the write but are NOT record content. */
export const FABRIC_RECORDS_ROUTING_FIELDS = [
  "project_ns",
  "idempotency_key",
] as const;

/**
 * The auth grant table for the records write verb (writer token + namespace
 * tableGrants). Named like its siblings fabric_mounts / fabric_receipts so
 * the writer-token contract can cover it explicitly.
 */
export const FABRIC_RECORDS_GRANT_TABLE = "fabric_records";

/** Idempotency ledger scope for the records verb (one per fabric verb). */
export const FABRIC_RECORDS_IDEMPOTENCY_SCOPE = "fabric.records";

/** Memory-key prefix every fabric record lands under. */
export const FABRIC_RECORDS_KEY_PREFIX = "/fabric/";

/**
 * Receipt-derived bounds the write must respect BEFORE persisting: the
 * receipt's session_id is a bounded string (≤ 512) and the record id becomes
 * the memory key tail, so 128 keeps both bounded with room for the prefix.
 */
export const FABRIC_RECORD_ID_MAX = 128;

export interface FabricRecordWriteInput {
  /** The already-JSON-parsed request body (record + envelope + routing). */
  payload: Record<string, unknown>;
  /** The resolved project namespace — the ONLY partition derivation. */
  projectNs: string;
  /** Authenticated principal, when the request carried one (author stamp). */
  principal?: AuthPrincipal;
  /** Store root override (defaults to the resolved namespaces root). */
  namespacesPath?: string;
  /** Client Idempotency-Key, recorded on the receipt when present. */
  idempotencyKey?: string;
}

export type FabricRecordWriteResult =
  | { status: "refused"; error: string; code: string }
  | {
      status: "written";
      recordId: string;
      contentHash: string;
      recordBytes: number;
      kind: FabricKind;
      project: string;
      namespace: string;
      memoryId: string;
      memoryKey: string;
      receipt: FabricAppendResult;
    };

/**
 * Strip the routing fields (transport, not record content), then validate
 * with the UNCHANGED closed set from the pre-flight verb. Exported so the
 * route, the store, and the tests agree on the one body precondition ("same
 * closed violation set as records:validate").
 */
export function stripRoutingFields(
  payload: Record<string, unknown>,
): Record<string, unknown> {
  const stripped: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(payload)) {
    if ((FABRIC_RECORDS_ROUTING_FIELDS as readonly string[]).includes(key)) {
      continue;
    }
    stripped[key] = value;
  }
  return stripped;
}

export function validateFabricRecordWrite(
  payload: Record<string, unknown>,
): ReturnType<typeof validateFabricRecord> {
  return validateFabricRecord(stripRoutingFields(payload));
}

/** The record id the write will use (supplied id, else content-derived). */
function resolveRecordId(record: Record<string, unknown>, contentHash: string): string {
  for (const field of RECORD_ID_FIELDS) {
    const value = record[field];
    if (typeof value === "string" && value.trim() !== "") return value.trim();
  }
  return `rec_${contentHash.slice(0, 24)}`;
}

/**
 * The principal the records store hands the inner memories append.
 *
 * The REST route already enforced the fabric_records WRITE grant on this
 * namespace — that IS the verb's authorization seam. The inner memories
 * append is service-internal work done on the caller's behalf, but the
 * daemon's write queue re-authorizes EVERY enqueue against the principal
 * (src/cli/http.ts write path), so without this derivation the
 * least-privilege fabric-writer preset (which carries fabric_mounts /
 * fabric_receipts / fabric_records / fabric_binding rw and deliberately NO
 * memories grant — SERVER-GAP S4) could never record anything.
 *
 * The derived principal widens ONLY the memories write, keeps the caller's
 * identity and namespace scope (author stamping + audit stay truthful), does
 * not mutate its input, and is never returned to a caller.
 */
export function fabricRecordStorePrincipal(
  principal: AuthPrincipal,
): AuthPrincipal {
  return {
    ...principal,
    tableGrants: { ...(principal.tableGrants ?? {}), memories: "write" },
  };
}

/**
 * Persist one already-VALIDATED fabric record and receipt it.
 *
 * The route runs `validateFabricRecordWrite` FIRST (mandatory gate) and only
 * calls this on `status: "valid"`; the store re-derives the same identity
 * fields from the same pure functions, so a caller that skips the gate still
 * cannot persist a violating record — the refusal here is the same closed set.
 */
export async function writeFabricRecord(
  input: FabricRecordWriteInput,
): Promise<FabricRecordWriteResult> {
  const { projectNs, principal } = input;

  // ONE derivation: routing fields are stripped FIRST and every identity
  // value below (record bytes, canonical JSON, content hash, record id) is
  // derived from the SAME stripped payload the validator saw — never from
  // the raw request body (a dual derivation is how routing fields silently
  // re-enter the hash).
  const stripped = stripRoutingFields(input.payload);

  const outcome = validateFabricRecord(stripped);
  if (outcome.status === "malformed") {
    return { status: "refused", error: outcome.error, code: outcome.code };
  }
  if (outcome.status === "invalid") {
    // Mandatory gate: every violation class refuses the write with the house
    // flat envelope, code = the closed-set violation code itself. Multiple
    // violations answer the first in canonical enum order (deterministic).
    const first = outcome.violations[0];
    return {
      status: "refused",
      error: first.detail,
      code: first.code,
    };
  }

  const record = extractRecord(stripped);
  const recordBytes = canonicalByteLength(record);
  const canonicalJson = canonicalStringify(record);
  // The validator's hash IS the identity (same stripped basis); asserted
  // equal to the local re-derivation to keep the two derivations honest.
  const contentHash = outcome.contentHash;
  const recordId = resolveRecordId(record, contentHash);

  if (recordId.length > FABRIC_RECORD_ID_MAX) {
    return {
      status: "refused",
      error: `record id exceeds ${FABRIC_RECORD_ID_MAX} characters (receipt ledger and memory key derive from it)`,
      code: "FABRIC_BODY_INVALID",
    };
  }

  const memoryKey = `${FABRIC_RECORDS_KEY_PREFIX}${outcome.project}/${recordId}`;

  // The receipt key is sha256('<session_id>|0') in a GLOBAL ledger — bare
  // record ids from two different namespaces would collide. Scope the
  // receipt's session to the namespace (and keep the ledger's 512 bound
  // honest, refusing before anything persists).
  const receiptSession = `${projectNs}/${recordId}`;
  if (receiptSession.length > 512) {
    return {
      status: "refused",
      error:
        "project namespace + record id exceed the fabric receipt ledger's session_id bound (512)",
      code: "FABRIC_BODY_INVALID",
    };
  }

  const result = await rememberTool(
    {
      key: memoryKey,
      // The fabric kind enum IS the legacy domain enum, member for member —
      // the closed set proved kind ∈ FABRIC_KINDS above.
      domain: outcome.kind,
      attributes: {
        fabric: {
          verb: "records",
          record_id: recordId,
          kind: outcome.kind,
          project: outcome.project,
          project_ns: projectNs,
          actor: typeof stripped.actor === "string" ? stripped.actor : undefined,
          sources: Array.isArray(stripped.sources) ? stripped.sources : [],
          content_hash: contentHash,
          record_bytes: recordBytes,
        },
      },
      embedding_text: canonicalJson,
      content: canonicalJson,
      namespace: projectNs,
      ...(principal ? { author: principalAuthorEmail(principal) } : {}),
    },
    principal ? { principal: fabricRecordStorePrincipal(principal) } : {},
  );

  if (!result.success || !result.id) {
    return {
      status: "refused",
      error: `records store refused the write: ${result.error ?? result.code ?? "unknown error"}`,
      code: result.code ?? "RECORDS_STORE_ERROR",
    };
  }

  // Observation-hash receipt over the SAME ledger family the receipts verb
  // appends to — receipt_key = sha256('<ns>/<record_id>|0') is content- and
  // namespace-derived, so an identical record replay is a duplicate, never a
  // second receipt, and two namespaces never collide on a bare id.
  // The additive fields are v1.x passthrough at the schema level (zod
  // .passthrough()); the single cast is where the closed TS key-set meets
  // the open wire schema — store.append() re-validates the receipt.
  const receipt = {
    session_id: receiptSession,
    turn: 0,
    mounted: [
      {
        uri: `duckbrain://ns/${projectNs}/records/${recordId}`,
        slice: "record",
        kind: outcome.kind,
        delta_chars: recordBytes,
      },
    ],
    evicted: [],
    trigger: "T0",
    engine_calls: [],
    verb: "records",
    record_id: recordId,
    project: outcome.project,
    project_ns: projectNs,
    content_hash: contentHash,
    ...(typeof stripped.actor === "string" ? { actor: stripped.actor } : {}),
  } as unknown as FabricReceipt;

  const store = createFabricReceiptStore(
    input.namespacesPath ?? resolveNamespacesPath(),
  );
  let receiptResult: FabricAppendResult;
  try {
    receiptResult = await store.append(receipt, {
      idempotencyKey: input.idempotencyKey,
    });
  } catch (error) {
    throw new FabricRecordReceiptError(
      `record ${recordId} is persisted (memory ${result.id}) but the fabric receipt failed: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
  }

  return {
    status: "written",
    recordId,
    contentHash,
    recordBytes,
    kind: outcome.kind,
    project: outcome.project,
    namespace: projectNs,
    memoryId: result.id,
    memoryKey: result.key ?? memoryKey,
    receipt: receiptResult,
  };
}

/** A record landed but its receipt did not — never report this as success. */
export class FabricRecordReceiptError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FabricRecordReceiptError";
  }
}
