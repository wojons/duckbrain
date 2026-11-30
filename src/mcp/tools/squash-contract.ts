/**
 * Shared squash/compaction gate — the destructive-op contract BOTH surfaces
 * must apply (row MCP-SQUASH-GATE-001).
 *
 * Compaction rewrites committed history: JSONL → Parquet, tombstone removal,
 * optional git-history squash. Before this module the REST route carried the
 * full gate (admin role + dry-run-by-default + confirmation) while the MCP
 * `squash` tool applied none of it — its `dryRun` defaulted to false, so a
 * bare tools/call compacted the store with no admin role and no confirmation.
 *
 * This module is the single source of that gate's policy (required role,
 * default dry-run, confirmation requirement and its exact refusal message and
 * code). src/mcp/tools/squash.ts and src/http/routes/compaction.ts both
 * consume it, and src/surface/squash-gate-parity.test.ts drives BOTH
 * transports through one shared table so they cannot drift again.
 */

import type { Role } from "../../auth/roles";

/**
 * Rewriting a namespace's storage is an administrator action. A namespace
 * grant is not enough — this is the same role list the REST route has mounted
 * since SURFACE-HTTP-OPS-001, now shared with the MCP tool.
 */
export const SQUASH_REQUIRED_ROLES: readonly Role[] = ["admin"];

/** A call that does not explicitly opt into the write is a preview. */
export const SQUASH_DEFAULT_DRY_RUN = true;

/** Machine-readable refusal code when a real run is not confirmed. */
export const SQUASH_CONFIRMATION_CODE = "CONFIRMATION_REQUIRED";

/**
 * The confirmation refusal message, shared verbatim by both surfaces so a
 * client sees the same instruction whichever transport it used.
 */
export const SQUASH_CONFIRMATION_MESSAGE =
  "Confirmation required. Send dryRun=false with confirm=true to compact.";

export interface SquashWriteIntent {
  /** Omitted (or true) = preview; only `false` asks for a real run. */
  dryRun?: boolean;
  /** Required exactly `true` whenever `dryRun` is false. */
  confirm?: boolean;
}

export type SquashWriteDecision =
  | { allowed: true; dryRun: boolean }
  | {
      allowed: false;
      code: typeof SQUASH_CONFIRMATION_CODE;
      message: string;
    };

/**
 * The confirmation half of the gate, applied identically by both surfaces:
 * a body that does not opt in to the write is a preview, and a body that
 * does must also carry `confirm: true`, so a stale client that omits
 * `dryRun` can never compact by accident.
 */
export function resolveSquashWrite(
  intent: SquashWriteIntent,
): SquashWriteDecision {
  const dryRun = intent.dryRun ?? SQUASH_DEFAULT_DRY_RUN;
  if (!dryRun && intent.confirm !== true) {
    return {
      allowed: false,
      code: SQUASH_CONFIRMATION_CODE,
      message: SQUASH_CONFIRMATION_MESSAGE,
    };
  }
  return { allowed: true, dryRun };
}
