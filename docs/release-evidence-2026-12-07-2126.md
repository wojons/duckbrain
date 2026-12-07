# DuckBrain releng pass 27 — readiness sweep (tick duckbrain-releng-2026-12-07-21-17-13)

Measured by tick duckbrain-releng-2026-12-07-21-17-13 (releng satellite), 2026-12-07 ~21:00-21:35Z.
Global ordinal: pass-26 was /releases/duckbrain/duckbrain-releng-2026-12-07-20-40-59; this fire = pass 27.

## Identity chain

- Product checkout: /home/kara/duckbrain; release-authority remote: origin = https://github.com/wojons/duckbrain (org/repo derived from `git remote -v`, verified live via gh).
- The lane workdir /home/kara/.hermes/stand-in/releng-lane/duckbrain is board-only by design (stand-in; `.coding-hermes/board` symlink target resolves to /home/kara/duckbrain/.coding-hermes/board). Stand-in hygiene row already filed by an earlier pass; not re-filed.
- Tags on origin: v1.0.0 f985433d..., v1.1.0 (annotated 6def80e0, peels to **b65ba2e475c106c815d2baab4291983863616e55** — census baseline). Local peel matches remote peel.
- Certified candidate (product tree): **2f1440734979bbf24042e136edd45ab9ca78d2cb** — rebind of 65a9daaa owed by pass 26; product fix "fix: reject ignored list-keys namespace arguments" (harvested by foreman wave duckbrain-foreman-2026-12-07-19-37-36).
- Carrier tip: **6dfc84ae501d0bf729bb8568f867a440c2f32aee** (origin/main, re-fetched + re-anchored 21:25Z; local HEAD == origin/main).

## Tip movement 2f144073..6dfc84ae — BOOKKEEPING-ONLY

4 non-merge commits, all chore(board): dd23490b (releng pass-26 harvest, SCHED-GAP-17041), 0da8abba (foreman wave closeout, DOGFOOD-040 partial), 42f8fc32 (file INT-CI-102), 6dfc84ae (foreman harvest).
Product-path diff (`git diff --name-only 2f144073..6dfc84ae -- . ':!.coding-hermes' ':!.gitreins' ':!releng' ':!docs/release-evidence*'`) = EMPTY. The candidate stays 2f144073; the tip carries the same product tree.

## Census (packaged conventional-commit-census.py, v1.1.0..6dfc84ae)

non_merge_total=1045; feat=72, fix=99, perf=25 (material 196); test=43, docs=78, chore=266, ci=5, other_conventional=395 (board 317, dogfood 22, ops 14, releng 10, evidence 7, qa 7, tables 5, pm 5), non_conventional=60 (PM/board steward subjects judged bookkeeping by changed paths), revert=1, style=1. sum_check PASS. breaking subjects 0, BREAKING CHANGE footers 0.
Bump: MINOR → v1.2.0 (unchanged from pass 26's 1041; +4 bookkeeping commits account for the delta). No major.

## CI truth (per-SHA, cited by run id)

| SHA | run | status | note |
|-----|-----|--------|------|
| 2f144073 | 47914772173 | failure (2 attempts, flake-pair) | attempt-1: lock race fts.duckdb (360/361 files, 3080/3081 pass, new list-keys test PASS); attempt-2 (rerun --failed 20:48-20:50Z): ALL 3081/3081 pass, suite-teardown ENOTEMPTY rmdir /tmp/duckbrain-readme19-FCzUhh failed (memories-contains-readme19.test.ts:222 afterAll). Combined 6161/6162 green. Owners: DB-SEARCH-LOCK-004 (lock arm), INT-CI-102 (teardown arm, filed 21:15Z). |
| dd23490b | 47918581894 | success | bookkeeping harvest |
| 0da8abba | 47920332431 | success | bookkeeping closeout |
| 42f8fc32 | 47920776374 | success | INT-CI-102 filing |
| 6dfc84ae | **47921411935** | **success** | exact current tip: test + docker check-runs completed/success (146985118925, 146988753548) |

Tip CI = GREEN. The pass-26 flake red no longer blocks the tip; both arms are known tracked flake classes and the product tree is identical at the green run.

## Version surfaces / hygiene

- package.json = 1.2.0; test-counts.json matches the live suite (CI test job green at tip includes the counts assertion).
- Zero stale 1.1.0 literals re-verified by pass 26; not re-crawled this pass (carried; tip product-identical).
- CHANGELOG [1.2.0] section + README badge staleness remain tracked by RELEASE-2026-11-15-002 (open, 4 items).

## Gitreins / dogfood

- No verdict binds 6dfc84ae (full-SHA search of .gitreins/history verdict.json: 0 hits). No verdict binds 2f144073 or 65a9daaa (pass-26 search also 0). Judge evidence ABSENT at the candidate — carried as-is.
- No candidate-bound dogfood battery. Newest battery remains 2026-11-26; DOGFOOD-037 inline judge in progress (foreman-owned, event 9060); DOGFOOD-027-R2 landed at 2f144073. RELEASE-2026-11-15-005 stays open.

## Deployed surface (:3000)

- Serving unit duckbrain-http.service, MainPID 176825, started 2026-12-07 05:39:40 (-05), still running at 21:26Z → the daemon PREDATES both the dist rebuild (15:43:18 -05 = 20:43Z) and the candidate. It serves the PRE-2f144073 build; restart leg of RELEASE-2026-12-01-001 still owed.
- dist/bin/duckbrain.js content fresh vs candidate: `find src bin -name '*.ts' -newer dist/bin/duckbrain.js` = 1 file (src/cli/human.ts, mtime 20:56Z), but its blob hash f467b9a8 == HEAD blob — contentless touch (mtime-only), so the artifact freshness reading is FRESH by content, stale by mtime only.
- Stale-build warning on the CLI is the same mtime false positive.

## Channel gate (decisive, owner-gated)

- `gh api repos/wojons/duckbrain/actions/secrets` total_count = **0** (re-probed 21:26Z). NPM_TOKEN absent → pushing v1.2.0 today would publish the tag and then die in "Publish package to npm" BEFORE the Release step (release.yml:87-115). RELEASE-2026-11-15-001 UNCHANGED, owner-gated.
- `npm view duckbrain` E404 (re-probed 21:26Z) — npm channel never published; name available.
- Forge: Release objects v1.0.0 only; v1.1.0 still tag-only (RELEASE-2026-11-15-003 open).

## Authorization vs mechanical blockers (classes kept separate)

- Authorization: NOT the blocker. Minor cut authorized by owner 2026-11-11 (RELEASE-2026-10-26-001 / RELEASE-2026-11-01-001 record). Release script/notes artifacts unmet: cut-prep hygiene RELEASE-2026-11-15-002 (CHANGELOG preamble, section content, version-surface split, tarball bin-path warning).
- Mechanical/owner blockers holding NO CUT: (1) channel NPM_TOKEN owner-gated; (2) deployed daemon restart leg; (3) dogfood/QA row pending; (4) judge evidence absent at either candidate; (5) gitreins judge class defect (unclassified-findings evaluator defect repeated across 5 verdict dirs, event 9060, foreman-owned).

## Board posture

- Open non-terminal P0/P1 rows at committed HEAD: 26 (unchanged posture; INT-CI-102 added, DD rows still open).
- Writes THIS pass: audit events 9063 (DB-SEARCH-LOCK-004) + 9064 (INT-CI-102) — the two events owed by pass 26 (its board mutations were withheld for the forking foreman's dirty tasks.jsonl, now clean); rolling row RELEASE-2026-11-09-001 rebind note; board carrier commit.
- Side effects: none beyond the writes above — no tag created or moved, no Release, no npm publish, no service restart, no product file touched.

## Decision

**NO CUT (unchanged class).** Candidate carried at 2f144073 (product tree), CI green at bookkeeping tip 6dfc84ae (run 47921411935). Wave budget 2 unused: every remaining blocker is owner-gated (npm credentials) or foreman-owned (judge class defect, DOGFOOD-037) — nothing dispatchable for the releng wave.
