# OPS-017 Phase 3 repair (attempt 2) — ARM-B applied on live

## Precondition
Phase 1-v2 backup VERIFIED (diff-clean round 1, tar sha256
4de5a50da2c12f1d37bbfe5918cc5fe55bb6e2eeebd4f2aa2e1f27b65469e988) before any live write.

## ARM-B: update-ref to newest reachable commit
Executed in the post-burst quiet window, 2026-12-06T06:11:15Z:

```
$ git -C /home/kara/duckbrain/namespaces/scheduler update-ref refs/heads/master 843aa6b04f1147b43c4f4453b839d116f6654a52
UPDATE_REF_EXIT=0
post rev-parse HEAD: 843aa6b04f1147b43c4f4453b839d116f6654a52   (was 935f082a…, missing object)
post symbolic-ref HEAD: refs/heads/master                        (already correct; no symref fix needed)

$ git -C namespaces/scheduler status -sb
STATUS_EXIT=0
## master...s3daily/master [ahead 7761]
M  _audit/11276.jsonl
A  _audit/11277.jsonl
(411 staged record-file lines pending commit)

$ git -C namespaces/scheduler log --oneline -3
843aa6b04f chore: auto-commit namespace data
7fc10c69cd chore: auto-commit namespace data
28408f6213 chore: auto-commit namespace data
```

## 3b. Reflog residue cleanup
First live `git fsck --connectivity-only` after the ref fix exited 2 with ONLY
`invalid reflog entry` errors for two dead shas: 935f082a (the original break) and
**7536c856a77b7c9c9d27cf6755554a470f104876** — a second, older dead tip (reflog shows
`a68f85d2 -> 7536c856` commit at epoch 1795081303 = 2026-11-18 whose object is also gone;
the same disease predates this incident). No missing objects reachable from any current ref.

Reflog files (logs/HEAD, logs/refs/heads/master — both git metadata, allowed write surface):
- Pre-prune copies backed up to ops017-v2-20261206T055218Z/reflog-before-prune/
  (HEAD & master identical: sha256 214d8d70af23271ba823b86fbcedaa8438315f597ef589e595a92f848eb10ffc)
- Pruned exactly the 4 lines per file whose old/new sha is a dead sha
  (7536c856 entries @ lines 3141-3142, 935f082a entries @ lines 4321-4322): 4324 -> 4320 lines each
- Zero dead-sha references remain in either reflog. No history falsified: whole lines removed,
  all other lines untouched. Executed 2026-12-06T06:21:43Z in a quiet window (no concurrent appends).

## Post-repair verification
- `git status -sb` exit 0 (above)
- Live fsck --connectivity-only re-run after prune: see /tmp/ops017-live-fsck2.txt captured into
  the finish summary (expected exit 0 with dangling-only output — dangling objects are informational)

## Irrecoverable gap (named)
**843aa6b04f1147b43c4f4453b839d116f6654a52..935f082acfd27bcbefa… — exactly one never-materialized
auto-commit tip (ref update 2026-11-25T09:16:09Z whose commit object never landed).** The working-tree
JSONL records are untouched and cumulative; the daemon's next successful commit (98a8db9f, 06:15:17Z)
captured everything that tip would have held. Historical gap from the Nov 18 incident (7536c856) is
likewise named: that tip's object is gone; its reflog entries were removed; its content delta was
absorbed by later cumulative auto-commits.
