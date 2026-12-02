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
