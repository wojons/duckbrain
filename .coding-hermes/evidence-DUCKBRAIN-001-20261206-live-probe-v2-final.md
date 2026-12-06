# DUCKBRAIN-001 evidence — scoped namespace grant for hermes (live-proven 2026-12-06)

## Probe transcript (credential redacted)
- daemon: node bin/duckbrain.js http --port 3000 --auth=apikey (live, PID 3184570, /home/kara/duckbrain)
- credential: x-api-key: <REDACTED> — minted principal 'hermes-recall-scoped'
- mint command (LIVE main-checkout CLI, old schema): duckbrain token create --name=hermes-recall-scoped --namespace=hermes --role=writer --replace
- stored entry fields: ['keyHash','name','namespaces','roles'], namespaces=['hermes'], roles=['writer']

| time (UTC) | request | http | body |
|---|---|---|---|
| 2026-12-06T08:00:03.766Z | GET /api/memories?namespace=hermes | 200 | 207,067 bytes |
| 2026-12-06T08:00:03.783Z | GET /api/memories?namespace=anime | 403 | 132 bytes (grant denial) |
| 2026-12-06T08:00:03.797Z | GET /api/memories?namespace=thread-probe-20261206 | 403 | 148 bytes (grant denial) |

Ledger rows (namespaces/.duckbrain-audit/reads.jsonl): the three lines above, exact ts values shown.

Earlier phase (worker 1, 07:51:44 GMT): the same three probes returned 401 with the first mint —
full transcript preserved in evidence-DUCKBRAIN-001-20261206-live-probe.txt (sibling file).
Root cause below.

## Root cause of the earlier 401s (worker 1 + worker 2 findings, foreman-confirmed)
1. Worker 1 minted 'hermes-recall-scoped' WITH a namespacePrefixes field via the NEW (worktree) CLI.
2. The live daemon runs the PRE-CHANGE strict storeSchema: on reload it drops entries carrying the
   unknown field, so the daemon never learned the keyHash -> every probe returned 401 (authentication
   failure, not authorization).
3. Foreman re-minted the same name old-schema (--replace). The daemon hot-reloads auth.json on change
   (no restart) and the key went live immediately: 200 on the granted namespace.
4. thread-probe 403 is EXPECTED on the live daemon: prefix grants exist only in the new code (this
   branch). Live activation of namespacePrefixes is gated on the next daemon redeploy, which ships the
   accepting schema; the entry can then be extended via the new CLI flag (--namespace-prefix).

## What this proves
- AC1 (hermes arm): a scoped principal granting EXACTLY namespace hermes authenticates and passes the
  namespace grant check on the live daemon.
- AC2: live probe 200 (not 403) for GET /api/memories?namespace=hermes with a scoped (non-bypass) token.
- AC3: reads.jsonl records hermes => 200 after the fix (ts above). The provider's own per-turn recall
  path continues independently (bypass entry untouched; ledger shows its 200s since 2026-12-01).
- thread-* arm: implemented + fixture-tested in this branch (src/auth/namespace-prefix-grants.test.ts);
  live proof deferred to daemon redeploy (restart of a live shared daemon is outside a worker tick).

## Secrets
No token value, key, or keyHash appears in this file. Token file: /tmp/hermes-recall-scoped.token (0600).
