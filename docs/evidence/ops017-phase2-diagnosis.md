# OPS-017 Phase 2 diagnosis (attempt 2)

All git work below ran against the byte-verified v2 BACKUP copy
(/home/kara/duckbrain-backups/ops017-v2-20261206T055218Z/git) — never live .git.

## 1. fsck --connectivity-only --no-reflogs on backup
- Exit 2; the ONLY non-dangling errors are the two invalid-sha1-pointer errors:
  - `error: refs/heads/master: invalid sha1 pointer 935f082acfd27bcbaefd2b5f98a216c39a166597`
  - `error: HEAD: invalid sha1 pointer 935f082acfd27bcbaefd2b5f98a216c39a166597`
- 7451 dangling blobs (auto-commit `git add` artifacts — expected, harmless)
- 3 dangling commits: a737345d, a68f85d2, **843aa6b0** (the newest reachable tip itself, orphaned by the bad ref)
- NO missing/corrupt objects other than the 935f082a pointer errors.

## 2. Is 935f082a anywhere in the backup?
- `git cat-file -t 935f082a…` → fatal (not present)
- loose search: 0 matches
- single pack `pack-cc3699d0c0d81267e3c3ad16946df6a33b4bf2f4.pack` (500MB) does not contain it
→ **935f082a is unrecoverable locally. What is missing: exactly the tip commit object 935f082a
(and nothing else — its parent 843aa6b0 and all earlier history are intact).**

## 3. 843aa6b0 ancestry — FULLY INTACT (ARM-B gate passes)
- `git log --oneline 843aa6b0` walks cleanly (20 shown, no errors)
- `git rev-list --count 843aa6b0` → **24,276** reachable commits, all resolvable
- fsck scoped from 843aa6b0 → only the two unrelated dangling commits; zero missing objects

## 4. Reflog (logs/HEAD tail) — the failure story
```
7fc10c69cd -> 843aa6b04f  commit: chore: auto-commit namespace data   (epoch 1795597869)
843aa6b04f -> 935f082a   commit: chore: auto-commit namespace data   (epoch 1795598169)
```
The ref update for 935f082a was written but the commit object itself never landed (auto-commit
cycle ~1795598169); every cycle since then fails with "fatal: could not parse HEAD".
packed-refs still holds master=7fc10c69cd (parent of 843aa6b0); the loose ref file holds the dead 935f082a.

## 5. S3 mirror (read-only checks; NO push/sync run)
- `duckbrain s3 status scheduler --json`: history status **stale, age 3,404,287s (~39.4 days)**;
  lastPushAt 2026-12-05T07:21:39Z with lastPushOk **false**; ledgerComplete false;
  data drift: none in 1000-object bounded sample (`--verify`).
- Single history bundle in bucket: `current/git/scheduler/refs/heads/master/0fa958dc8811ec4a2203f43d28692513ddba97ce.bundle`
  (378,389,333 bytes, dated 2026-10-27). Downloaded to scratch, `git bundle verify` → **okay, complete history**.
  Bundle tip: 0fa958dc on refs/heads/master. `grep 935f082a` over bundle heads → 0 matches.
- 0fa958dc IS an ancestor of 843aa6b0 (`merge-base --is-ancestor` exit 0);
  `rev-list --count 0fa958dc..843aa6b0` → **7,761 commits newer than the bundle**.

## ARM decision
- **ARM-A (restore from S3 bundle): REJECTED** — bundle does not contain 935f082a (or anything newer);
  restoring it would discard 7,761 commits of history that the local repo still has intact.
- **ARM-B (update-ref to 843aa6b0): CHOSEN** — ancestry fully intact, backup byte-verified.
  Lost tip range 843aa6b0..935f082a = exactly ONE never-materialized commit → documented irrecoverable
  gap. The working-tree JSONL files are untouched and cumulative, so no record data is lost; the
  daemon's next successful auto-commit will capture everything 935f082a would have held.
- ARM-C (fresh init): not needed.

## HEAD symref check
Live and backup HEAD both read `ref: refs/heads/master` — already correct; no symref fix required.
