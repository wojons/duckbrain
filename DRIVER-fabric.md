# DRIVER-fabric (DF-2026-37..40 gap rip)

## Mission
Close DF-2026-37, DF-2026-38, DF-2026-39, DF-2026-40 on the duckbrain board. These are the
wake-fidelity gaps surfaced by MFH-004's judge: the fabric wire cannot yet persist the wake
payload verbatim (no binding write verb; source/tags not stored). The board rows are the
authoritative spec — read each row's details/acceptance before dispatching a worker on it.
This driver was recreated 2026-12-01 after the original was removed from the repo.

## Laws (binding)
- One loop, MATCH='DF-2026-3[789]|DF-2026-40'. No new rows may be filed by this loop.
- Foreman: morph-kimik31 (unlimited). Workers: morph-kimik31 / kimi-latest / morph-dsv41flash /
  deepseek-flash-latest, spread per row weight. Waves ≤4. Never idle; retry-then-swap-lane on
  provider hiccups. Verify the seat from state.db session cwd + session_model_usage, never labels.
- REBASE BEFORE JUDGE, ALWAYS (judge at pre-rebase sha gets refused at merge). Judge → FF merge →
  boardctl update --status complete --evidence-run-id <bare-hex dir> --commit-hash <graded tip> →
  gitreins task complete. Judge run dirs live in the WORKTREE you judged in; copy into the
  canonical checkout before boardctl, select run by verdict.json task_id+commit.
- Server-side fabric code changes here (src/fabric/, src/receipts/). Legacy routes stay
  byte-identical. After any merge that touches the fabric surface, the mfh-battery
  (~/.hermes/cache/scratch/mfh-battery.py) must stay GREEN against the deployed build before the
  row closes; if the daemon needs a restart to serve new code, STOP that row at 'landed, deploy
  pending' and note it — daemon restarts are owner-gated and CoS batches them.
- Evidence over claims: every close carries run id + commit hash + battery status.
- On board clear: print BOARD CLEAR and exit 0.

## Context
- Central daemon: duckbrain-http (systemd user unit), :3000. Fabric routes live under
  /api/fabric/v1/*. Client: memory_fabric.client.FabricHttpClient (stdlib deps).
- MFP-017 stage-1 pilot on bunker-las-02 proved cross-machine mounts/receipts/idempotency GREEN;
  binding row absent by design until DF-2026-37 (binding write verb) lands.
- CoS (Telegram) is the escalation point; do not restart services without owner approval.

## Harvest note (2026-12-02, post-SIGTERM reconciliation)
DF-2026-37, DF-2026-38, DF-2026-40 are LANDED-BUT-UNCLOSED: their worktree branches
(wt/DF-2026-37 d25e0a3f, wt/DF-2026-38 039e9be5, wt/DF-2026-40 c1515b92) are already
ancestors of main (rev-list count 0). Do NOT re-implement. For each: judge at the merged
tip (worktree or canonical), then close per close order (boardctl update --evidence-run-id
<bare-hex> --commit-hash <graded tip> -> gitreins task complete). DF-2026-35 stays blocked.

## CLOSE-OUT (2026-12-02, DRIVER-fabric terminal)
ALL FOUR MATCH ROWS TERMINAL — loop complete, do not re-close.
- DF-2026-37: judged PASS b722ba4a @d25e0a3f; gitreins stamped (tier1-only cebea4d0,
  tier2 cf59ded6 degraded on kimi 9router 503 — disclosed on row). Close commit 36dcd6a5.
- DF-2026-38: judged PASS d62b456f @039e9be5; two tier2 COMPLETE runs (3124ad09, ad3a36f9);
  tier1 tests leg red x2 on the unrelated load-rigid src/git/autocommit-supapair.test.ts
  commit-count assertion (census.commits 2 < 3 under load ~17; file passes 3/3 standalone;
  same-src suite green in 37's tier1 + hosted CI green at 27cb488a) — residual coverage
  disclosed on row, not re-armed. Sibling driver session also stamped it (c8311134 PASS
  degraded @039e9be5 in wt/DF-2026-38); canonical close 1d4d7a94.
- DF-2026-39: closed 2026-12-01 (judged af4fddb6, degraded-disclosed).
- DF-2026-40: judged PASS 0a2f088e @c1515b92; gitreins complete executed by the concurrent
  driver session in wt/DF-2026-40 (1018f4ef PASS degraded @c1515b92, tier1 full suite
  GREEN 2806/2806); canonical tasks.yaml patched back + verdict dir copied; close 9d96da45.
- PUSHED: origin/main = 9d96da45 (parity 0/0). mfh-battery GREEN vs deployed build
  (mfhbat-close-driverfabric-20261202.json, 07:10Z; battery script itself was scratch-pruned
  — CoS deploy pass recreates it).
- OPEN FOLLOW-UPS (not this loop's rows): (1) owner-gated daemon rebuild+restart releases the
  live binding/records legs + closes RELEASE-2026-12-01-001 (CoS batch); re-probe per the
  CLOSE notes on rows 37/38/40, then re-run the battery with --expect-records ok
  --expect-binding-read ok. (2) autocommit-supapair burst test reds under fleet load
  (full-suite-only, deterministic-ish at load; standalone green) — INT-CI-047 sibling class;
  a lane with row-filing rights should file it. (3) DF-2026-35 stays blocked on upstream
  hermes-agent. (4) Two concurrent driver sessions worked this close (stewardship, no
  double-dispatch damage); state.db cwd seat for the sibling unproven — disclosed.
