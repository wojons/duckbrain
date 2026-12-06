# OPS-017 Phase 1-v2 backup (attempt 2, quiet-window convergence)

## Result: VERIFIED (diff-clean, round 1)

Backup: /home/kara/duckbrain-backups/ops017-v2-20261206T055218Z

## Method
The live daemon (duckbrain-http.service, pid 1737933) mutates namespaces/scheduler/.git in one burst per
auto-commit cycle: journal shows `git add` + failed `commit` ("fatal: could not parse HEAD") at ~:17-26s past
every 5th minute (observed local timestamps 00:00:26, 00:05:22, 00:10:21, 00:15:18, 00:20:17, 00:25:22,
00:30:24, 00:35:17, 00:40:17, 00:45:17 on Dec 6 = 05:00:26Z..05:45:17Z UTC).

Sequence (round 1 of max 4):
1. Waited for the ~05:50:17Z burst to settle (pass 1 started 05:52:18Z, i.e. ~2 min after burst start).
2. `rsync -a` live .git -> backup/git  (05:52:18Z -> 05:52:23Z, 888,166,220 bytes)
3. `sleep 90`; incremental `rsync -a` second pass (05:53:53Z -> 05:53:53Z)
4. `diff -r` live vs backup: **exit 0, 0 differing lines** (next burst not due until ~05:55:17Z)

## Proof lines
- DIFF_EXIT=0 round=1 stamp=20261206T055218Z difflines=0
- Git snapshot tar: git-snapshot-20261206T055218Z.tar.gz (846,606,116 bytes)
  SHA-256: 4de5a50da2c12f1d37bbfe5918cc5fe55bb6e2eeebd4f2aa2e1f27b65469e988
- Records manifest refreshed (preservation, not a mutation gate — working tree is never touched by the repair):
  records-manifest.sha256, 259527 files (phase0 inventory had 259526; one file appended by live traffic since)
- Data tree rsynced to backup/data/ WITHOUT re-verification per brief (3.7G)

## Attribution note (attempt-2 lesson)
`hermes-worker-proc_ab6ca1642685.scope` observed in ps — that is a DF-2026-42 CI suite running
`pnpm test:run` inside /home/kara/worktrees/duckbrain-DF-2026-42, not an OPS-017 writer.
/proc scan found **no process** with cwd or open work inside /home/kara/duckbrain/namespaces/scheduler*.
No concurrent OPS-017 worker exists; no collision.

## Write surfaces used
/home/kara/duckbrain-backups/ops017-v2-20261206T055218Z/ only. No live .git mutation in this phase.
