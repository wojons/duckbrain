# DUCKBRAIN-001 closeout — 2026-12-06, tick duckbrain-foreman-2026-12-06-07-29-29

## What landed (origin/main c0525cf9, pushed, unpushed=0)
- namespacePrefixes[] prefix-grant support: roles.ts (single decision point),
  middleware.ts (REST), tokenAdmin.ts (mint validation, /^[a-z0-9_-]+$/),
  storeSchema.ts (zod optional field), human.ts (CLI --namespace-prefix),
  adminTokens.ts (HTTP admin), mcp/tools/token.ts (MCP), plus 10 fixture tests
  (src/auth/namespace-prefix-grants.test.ts). Gate: pnpm test:run 347 files /
  2965 tests PASS. Worktree wt/DUCKBRAIN-001 merged FF into main.
- Live proof, hermes arm: scoped principal 'hermes-recall-scoped'
  (namespaces=['hermes'], roles=['writer']) minted OLD-schema via the live
  daemon's own build; GET /api/memories?namespace=hermes => 200 (207,067 B),
  anime => 403, thread-probe => 403; ledger rows ts 2026-12-06T08:00:03Z in
  namespaces/.duckbrain-audit/reads.jsonl. The daemon HOT-RELOADS auth.json on
  every change (no restart needed for schema-compatible entries).
- CLI surface deployed: pnpm build:cli (tsc) — bin/duckbrain.js now serves the
  new code for CLI invocations. The RUNNING :3000 daemon still runs the old
  build (in-memory); it was NOT restarted.

## Root cause of the Nov 25-30 403 flood and of the interim 401s
1. Grant check was exact-match only: no scoped principal could ever hold
   'hermes' or thread-*; recall only worked via an unscoped bypass entry.
2. The hot-reload DROPS entries carrying fields unknown to the running build's
   strict store schema: a namespacePrefixes entry minted by new code is
   invisible to the old daemon (every probe 401s) while the file on disk looks
   correct. Confirmed twice: worker-1's mint (401 x3), and the gitreins judge's
   own probe mint (judge item 3).
3. Store POISONING, confirmed verbatim: with a new-field entry present, the OLD
   CLI refuses ALL store writes — "auth store does not match the auth store
   schema: apiKeys.83: Unrecognized key: namespacePrefixes. Refusing to
   overwrite it." Mint/revoke/replace are all blocked until the CLI build
   catches up. Stale builds also silently DISCARD the --namespace-prefix flag
   with exit 0 (judge item 2) — a stale-CLI mint quietly mints a weaker entry.

## GitReins verdict (attempt 1): 09f34938, FAIL — deploy-gated arm
- Item 1 PASS: fixture tests cover prefix match/non-match (10 new tests green).
- Item 2 FAIL: the documented CLI (stale deployed dist/) silently drops the
  prefix flag — real hazard, documented above; the new build fixes the silent
  path, but a loud post-mint verification probe is still an open idea.
- Item 3 FAIL: live :3000 daemon does not accept prefix grants until it is
  redeployed. Judge's stray probe entries (judge-probe-db001,
  judge-prefix-db001) were minted during its probe and have been REVOKED after
  pnpm build:cli un-poisoned the store. Verdict kept as attempt evidence; task
  DUCKBRAIN-001 intentionally left in_progress as the post-deploy re-judge
  handle.

## NAMED BLOCKER — why the daemon was not redeployed this tick
systemctl --user cat duckbrain-http shows the unit ExecStart WITHOUT
--bind-all, while the RUNNING process (PID 3184570) has --bind-all. The unit
was edited after spawn; combined with duckbrain-tailnet-socat (:3001 ->
127.0.0.1:3000) this reads as deliberate loopback hardening not yet applied.
Restarting now would either re-expose :3000 (re-adding --bind-all) or silently
change the listen surface (current unit). Owner decision required:
1) confirm the hardened loopback-only ExecStart is intended, 2) pnpm build:cli
is already done, 3) systemctl --user restart duckbrain-http, 4) re-mint
'hermes-recall-scoped' with --namespace-prefix thread-, 5) re-probe
hermes=200/anime=403/thread-probe=200, 6) gitreins judge DUCKBRAIN-001 (task
left in_progress) and close the row.

## Off-by-one
Debug finding submitted post-debug: submission sub_1eecbe (queued),
class live-daemon-strict-schema-drops-unknown-auth-entry-fields.
