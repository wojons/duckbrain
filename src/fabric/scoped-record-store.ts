import fs from "fs";
import path from "path";
import { rememberTool } from "../mcp/tools/remember";
import { fabricRecordStorePrincipal, matchesExpectedRevision } from "./record-store";
import { validateFabricRecord, canonicalStringify, sha256Hex, RECORD_MAX_CANONICAL_BYTES } from "./record-validation";
import { acquireNamespaceWriteLock, releaseNamespaceWriteLock } from "../serialization/lock";
import { readFromJsonl } from "../storage/jsonl";
import { createFabricReceiptStore, type FabricReceipt } from "../receipts/fabricReceipt";
import { admitIdempotentWrite, idempotencyBodyHash, recordIdempotentResult } from "../tables/idempotency";
import { resolveNamespacesPath } from "../config";
import type { AuthPrincipal } from "../auth/middleware";

export class ScopedRecordError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}
type RecordState = Record<string, unknown> & { record_id: string; revision: number; tombstone: boolean; namespace: string };

// Records are memory rows; no parallel record database. All revisions use one
// deterministic memory key and carry their full provenance in the row content.
export function readScopedRecord(root: string, ns: string, id: string): RecordState | undefined {
  const dir = path.join(root, ns);
  let latest: RecordState | undefined;
  const walk = (p: string): void => {
    if (!fs.existsSync(p)) return;
    for (const entry of fs.readdirSync(p, { withFileTypes: true })) {
      if (entry.name.startsWith('.')) continue;
      const full = path.join(p, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith('.jsonl')) {
        for (const row of readFromJsonl(full)) {
          const fabric = row.attributes?.fabric as Record<string, unknown> | undefined;
          if (fabric?.contract !== 'scoped-v1' || fabric.record_id !== id) continue;
          const data = JSON.parse(row.content ?? row.embedding_text) as RecordState;
          if (!latest || data.revision > latest.revision) latest = data;
        }
      }
    }
  };
  walk(dir);
  return latest;
}

export async function mutateScopedRecord(input: { root: string; ns: string; id?: string; verb: 'create' | 'update' | 'delete'; body: Record<string, unknown>; principal: AuthPrincipal; idem?: string }): Promise<{ status: number; body: Record<string, unknown>; replay?: boolean }> {
  const { root, ns, verb, body, principal } = input;
  if (path.resolve(root) !== path.resolve(resolveNamespacesPath())) throw new ScopedRecordError(500, 'STORE_ROOT_MISMATCH', 'Store root mismatch');
  const id = input.id ?? (typeof body.id === 'string' ? body.id : typeof body.record_id === 'string' ? body.record_id : `rec_${sha256Hex(canonicalStringify(body)).slice(0, 24)}`);
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(id)) throw new ScopedRecordError(400, 'FABRIC_BODY_INVALID', 'Invalid record id');
  // A separate cross-process operation lock must span the read and async
  // serializer write. Holding the serializer lock itself would deadlock it.
  const lockName = `fabric-${sha256Hex(ns).slice(0, 40)}`;
  let lock = acquireNamespaceWriteLock(root, lockName);
  const deadline = Date.now() + 10000;
  while (!lock && Date.now() < deadline) {
    await new Promise(resolve => setTimeout(resolve, 15));
    lock = acquireNamespaceWriteLock(root, lockName);
  }
  if (!lock) throw new ScopedRecordError(503, 'SERIALIZER_LOCKED', 'Scoped record writer busy');
  try {
    const hash = idempotencyBodyHash({ verb, id, body });
    const scope = 'fabric.scoped-records';
    if (input.idem) {
      const admission = admitIdempotentWrite(ns, { scope, key: input.idem, bodyHash: hash });
      if (admission.kind === 'conflict') throw new ScopedRecordError(409, 'IDEMPOTENCY_CONFLICT', admission.message);
      if (admission.kind === 'replay') return { status: admission.status, body: admission.body as Record<string, unknown>, replay: true };
    }
    const current = readScopedRecord(root, ns, id);
    if (verb === 'create' && current) throw new ScopedRecordError(409, 'RECORD_EXISTS', 'Record already exists');
    if (verb !== 'create' && !current) throw new ScopedRecordError(404, 'RECORD_NOT_FOUND', 'Record not found');
    if (current?.tombstone) throw new ScopedRecordError(410, 'RECORD_DELETED', 'Record deleted');
    // This check is inside the operation lock, after the durable read.
    if (verb !== 'create' && !matchesExpectedRevision(body.expected_revision, current!.revision)) throw new ScopedRecordError(409, 'REVISION_CONFLICT', 'expected_revision does not match current revision');
    const revision = (current?.revision ?? 0) + 1;
    const data = { ...(current ?? {}), ...body, id, record_id: id, namespace: ns, revision, tombstone: verb === 'delete', supersedes: current?.revision ?? null } as RecordState;
    delete data.expected_revision;
    delete data.project_ns;
    delete data.idempotency_key;
    const validation = validateFabricRecord(data);
    if (validation.status === 'malformed') throw new ScopedRecordError(400, validation.code, validation.error);
    if (validation.status === 'invalid') throw new ScopedRecordError(400, validation.violations[0].code, validation.violations[0].detail);
    const serialized = canonicalStringify(data);
    if (Buffer.byteLength(serialized, 'utf8') > RECORD_MAX_CANONICAL_BYTES) throw new ScopedRecordError(400, 'SIZE_OVER_CAP', 'Scoped record exceeds byte cap');
    const result = await rememberTool({ key: `/fabric/scoped/${id}`, domain: validation.kind, attributes: { fabric: { contract: 'scoped-v1', record_id: id, revision } }, embedding_text: serialized, content: serialized, namespace: ns }, { principal: fabricRecordStorePrincipal(principal) });
    if (!result.success) throw new ScopedRecordError(500, result.code ?? 'RECORDS_STORE_ERROR', result.error ?? 'Record write failed');
    const receipt = { session_id: `${ns}/${id}`, turn: revision, mounted: [], evicted: [], trigger: 'T0', engine_calls: [], verb: `scoped-records.${verb}`, record_id: id, project_ns: ns, revision, tombstone: verb === 'delete' } as unknown as FabricReceipt;
    let recorded;
    try { recorded = await createFabricReceiptStore(root).append(receipt); }
    catch { throw new ScopedRecordError(500, 'FABRIC_RECEIPT_WRITE_FAILED', 'Record persisted but receipt failed'); }
    if (recorded.status === 'conflict') throw new ScopedRecordError(500, 'FABRIC_RECEIPT_WRITE_FAILED', 'Record persisted but receipt conflicted');
    const response = { ...data, receipt_id: recorded.receipt_key, persisted: true };
    const status = verb === 'create' ? 201 : 200;
    if (input.idem) await recordIdempotentResult(ns, scope, input.idem, hash, status, response);
    return { status, body: response };
  } finally { releaseNamespaceWriteLock(lock); }
}
