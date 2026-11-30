/**
 * Memory Fabric mount observability contract.
 *
 * Fabric mount rows are declared-table rows, not a second event protocol. A
 * committed write to a namespace's `fabric_mounts` table is observed by the
 * canonical DB-SUPA-5 route, `GET /api/ns/:ns/changes`, and delivered as the
 * same `duckbrain.change.v1` event family with the same opaque `dbch1`
 * cursors, `Last-Event-ID` replay, authorization, row policy, and commit
 * gating as every other declared table.
 *
 * This module names that association for producers and consumers; it does not
 * create a route, bypass the commit gate, or alter the legacy
 * `/api/events/:namespace` scaffold (which is deliberately not a change-feed
 * contract).
 */

import { createHash } from "crypto";
import { z } from "zod";
import { CHANGE_EVENT_NAME, type ChangeEventV1 } from "../realtime/wire";

/** The declared fabric mount table in a per-project namespace. */
export const FABRIC_MOUNT_TABLE = "fabric_mounts";

/**
 * Fabric mount changes surface as duckbrain.change.v1 on the existing
 * commit-gated realtime stream.
 */
export const FABRIC_MOUNT_EVENT = CHANGE_EVENT_NAME;

/** The canonical subscription route (mounted as `REALTIME_ROUTE_PATH`). */
export const FABRIC_MOUNT_STREAM_PATH = "/api/ns/:ns/changes";

/** SSE replay header understood by the canonical route. */
export const FABRIC_MOUNT_LAST_EVENT_ID_HEADER = "Last-Event-ID";

/** Synthetic single-PK column; DuckBrain does not address composite keys. */
export const FABRIC_MOUNT_KEY = "mount_key";

/** Canonical signed-int64 text used by the turn-counter columns. */
const INT64_TEXT = /^-?(0|[1-9][0-9]*)$/;

/**
 * Protocol row shape for one mount slice. Turn counters use DB-SUPA-6's
 * canonical int64 STRING representation; `token_cost_chars` is a finite
 * JSON integer count. `mount_key` is always derived, never client-asserted.
 */
export const FabricMountRowSchema = z
  .object({
    mount_key: z.string().regex(/^[0-9a-f]{64}$/),
    session_id: z.string().min(1),
    uri: z.string().min(1),
    slice: z.string().min(1),
    mounted_at_turn: z.string().regex(INT64_TEXT),
    last_hit_turn: z.string().regex(INT64_TEXT),
    pinned: z.boolean(),
    token_cost_chars: z.number().int().nonnegative(),
    mounted_by: z.string().min(1),
    source_rule: z.string().min(1),
  })
  .strict();

export type FabricMountRow = z.infer<typeof FabricMountRowSchema>;

export interface FabricMountRowInput {
  session_id: string;
  uri: string;
  slice: string;
  mounted_at_turn: string;
  last_hit_turn: string;
  pinned: boolean;
  token_cost_chars: number;
  mounted_by: string;
  source_rule: string;
}

/**
 * Derive the synthetic single-PK mount key:
 * `sha256(session_id|uri|slice)`. The literal `|` separator is part of the
 * protocol identity and prevents field-boundary ambiguity.
 */
export function fabricMountKey(
  session_id: string,
  uri: string,
  slice: string,
): string {
  return createHash("sha256")
    .update(`${session_id}|${uri}|${slice}`, "utf-8")
    .digest("hex");
}

/** Build a protocol-shaped mount row and its derived synthetic key. */
export function fabricMountRow(input: FabricMountRowInput): FabricMountRow {
  return {
    mount_key: fabricMountKey(input.session_id, input.uri, input.slice),
    session_id: input.session_id,
    uri: input.uri,
    slice: input.slice,
    mounted_at_turn: input.mounted_at_turn,
    last_hit_turn: input.last_hit_turn,
    pinned: input.pinned,
    token_cost_chars: input.token_cost_chars,
    mounted_by: input.mounted_by,
    source_rule: input.source_rule,
  };
}

/**
 * Legacy `tables/fabric_mounts.table.json` declaration accepted by the
 * route's table registry. Turn counters are canonical int64 strings
 * (physically `varchar`); `token_cost_chars` uses DuckDB `bigint`.
 */
export const FABRIC_MOUNT_TABLE_DECLARATION = {
  name: FABRIC_MOUNT_TABLE,
  format: "jsonl-objects",
  glob: `${FABRIC_MOUNT_TABLE}/current.jsonl`,
  primary: FABRIC_MOUNT_KEY,
  schemaVersion: 1,
  columns: [
    { name: FABRIC_MOUNT_KEY, type: "varchar" },
    { name: "session_id", type: "varchar" },
    { name: "uri", type: "varchar" },
    { name: "slice", type: "varchar" },
    { name: "mounted_at_turn", type: "varchar" },
    { name: "last_hit_turn", type: "varchar" },
    { name: "pinned", type: "boolean" },
    { name: "token_cost_chars", type: "bigint" },
    { name: "mounted_by", type: "varchar" },
    { name: "source_rule", type: "varchar" },
  ],
} as const;

/**
 * The tables selector a fabric consumer sends to the existing route. It is a
 * normal declared-table subscription, not a fabric-specific query grammar.
 */
export function fabricMountChangesQuery(): string {
  return `tables=${FABRIC_MOUNT_TABLE}`;
}

/** Narrow a parsed `duckbrain.change.v1` payload to a fabric mount change. */
export function isFabricMountEvent(
  event: Pick<ChangeEventV1, "table">,
): boolean {
  return event.table === FABRIC_MOUNT_TABLE;
}
