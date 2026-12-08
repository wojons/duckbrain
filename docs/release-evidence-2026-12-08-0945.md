# DuckBrain release readiness — pass 34 (re-fire carry)

- Measured by tick `duckbrain-releng-2026-12-08-09-41-02` (duckbrain-releng lane), 2026-12-08T09:50:46Z.
- Product checkout: `/home/kara/duckbrain` (board symlink resolves through the lane stand-in `/home/kara/.hermes/stand-in/releng-lane/duckbrain/.coding-hermes/board` → `/home/kara/duckbrain/.coding-hermes/board`; readlink resolution equals the real product board, no identity correction owed).
- Authority remote: `origin` = https://github.com/wojons/duckbrain (mirrors `ghgitlab` gitlab.readydedis.com, `s3daily` not probed this fire; authority remote unchanged from prior passes).
- Verify-only pass: no build, no test battery, no judge, no tag, no Release object, no publish, no unit restart, no product file touched.

## Fire ordinal and lineage

- Ledger family `/releases/duckbrain/duckbrain-releng-*` enumerated via the packaged ordinal script: max pass-N = 33, max refire-N = 3. This fire mints `duckbrain-releng-2026-12-08-09-41-02-pass-34` (pass-N grammar continued).
- Previous pass: **pass 33** (tick `duckbrain-releng-2026-12-08-08-49-19`, key `...-pass33`, record minted 09:07:04Z) — candidate rebound dad311bc → 98ea7ab, evidence `docs/release-evidence-2026-12-08-0853.md` @ 689ae473, board carrier 28ec1a96.
- Sibling fire **`duckbrain-releng-2026-12-08-09-23-22`** (record minted 09:28:51Z, 13 minutes before this tick): NO CUT, read-only assessment, no evidence artifact and no board carrier (suffix-less ledger key, note-only). Its readings (tip 28ec1a96, zero product delta, CI 48025730813 failing) are carried and re-verified live here rather than re-derived.
- No earlier fire of THIS tick id exists: git log of the product repo shows no carrier naming `2026-12-08-09-41-02`, and the family ledger has no key for it. This is the first fire of this tick, globally pass 34.

## Decision

**NO CUT** — unchanged product tree since candidate 98ea7abb; every remaining blocker is either the exact-SHA CI red owned by INT-CI-104 or an owner-gated surface. Authorization is NOT the blocker: the minor v1.2.0 cut carries standing releng authority (owner ruling 2026-11-11, rows RELEASE-2026-10-26-001 / RELEASE-2026-11-01-001).

## Candidate binding

- Candidate (product): `98ea7abb4363deff0c725d2d4bd958a7e47da9ad` (committed 2026-12-08T03:08:10-05:00, "chore(board): harvest stranded board rows ...", bookkeeping subject over a test-only delta per pass 33).
- Tip: `28ec1a9637e437d37c98655dec2e7d941dfd3d9b` — HEAD == origin/main (fetched 09:47Z this fire; both `git rev-parse` agree; local is 0/0 with the remote).
- Product-path diff `98ea7abb..28ec1a96` with exclusions `':!.coding-hermes' ':!.gitreins' ':!docs/release-evidence-*.md' ':!releng' ':!reports'` → **EMPTY (zero paths)**. Unchanged product confirmed live; census carried, bound to its original endpoint (v1.1.0 peeled b65ba2e4..98ea7ab, measured pass 33).
- Shared checkout residue (preserved untouched): modified `.coding-hermes/waves/duckbrain-foreman-2026-12-08-06-56-51.json` (foreman correction note) + untracked `docs/design/memfab-handbook/*` pile (sibling doc build). Neither is a product path; both excluded from carriers by pathspec-scoped commits.

## Census (carried, pass-33 binding)

v1.1.0 (peeled `b65ba2e475c106c815d2baab4291983863616e55`)..98ea7ab = **1074 non-merge**; feat 72, fix 104, perf 25 (material 201), test 44; breaking subjects 0, BREAKING CHANGE footers 0; sum_check 1074. → **minor, v1.2.0 proposed; no major.** No breaking-marker review owed (zero candidate hits).

## CI truth (per-SHA)

- Red of record at the tip: run **48025730813** @ 28ec1a96 (push, main), created 09:04:54Z, completed **failure**. Job `test` fails step **"Run documented examples"**: FAIL `docs/guide/cli-reference.md:187` (namespace `coding-hermes` does not exist) + `:270` (namespace `hermes-telemetry` does not exist), both host-only namespaces; summary **blocks=78 executed=52 skipped=24 failed=2 unclassified=0** — byte-identical arm to every spot-checked run since dad311bc. Subsequent steps (test-counts assert, integration, red-proof) skipped; `docker` job skipped. Product vitest suite green inside the same run (step "Run tests" ✓).
- Owning row: **INT-CI-104** (P2, pending, created 2026-12-08T01:08:46Z). No new row filed (dedupe rule); audit event appended this pass with the refreshed streak.
- ESCALATION TALLY: **18 consecutive failing push-to-main runs, 2026-12-07T23:31:45Z → 2026-12-08T09:04:54Z (~9.6h)** — pass 33's sixteen (47945227155, 47948039026, 47955239178, 47955571106, 47960062891, 47961799300, 47975929062, 47977144981, 47977211605, 47980772059, 47988478475, 47988548413, 48003731710, 48005017430, 48009574781, 48016743233) plus this window's **48025081125 @ 689ae473** (09:00:59Z, pass-33 evidence carrier) and **48025730813 @ 28ec1a96** (09:04:54Z, pass-33 board carrier). Both new heads are bookkeeping-only carriers with product trees byte-identical to the candidate (verified via the zero product-path diff above), so they fold into the SAME known arm per the flaky-arm fold rule; newest red of record = 48025730813. Last green push run: 47938764230 @ e981ee87, 2026-12-07T22:53:14Z. Scheduled workflows (Performance baseline 47986984981, Recall benchmark 47979203815) are separate workflows and do not interrupt the streak.
- The arm sits exactly where `release.yml`'s first gate reads: the workflow refuses to publish unless the tagged sha has a green push-to-main run, so this red alone blocks any cut at any tip since dad311bc.

## GitReins verdicts

- Full-SHA grep of tip `28ec1a9637e437d37c98655dec2e7d941dfd3d9b` over `refs/gitreins/history` → **no matches** (empty output, exit 1 = grep found nothing). No exact-tip verdict exists.
- Candidate 98ea7ab: no exact-candidate verdict (pass-33 grep, unchanged tip-side state; the candidate is an ancestor of the tip with zero product delta, so a candidate-side absence would not be cured at the tip).
- Newest candidate-family verdicts remain task-scoped, disclosed not credited: `2026-12-08/031e266e` binds b7e4b6ed (DOGFOOD-035, passed=false, tier2 PROOF fail on packages/sdk/README.md); `2026-12-07/d45d5e1b` binds dad311bc (DOGFOOD-039, passed=false).

## Dogfood

- Newest battery remains `docs/dogfood/2026-11-26-231341-integration.md` (2026-11-26) — not candidate-bound. **RELEASE-2026-11-15-005** stands. DOGFOOD-033/035/040 are in the foreman's active block (wave manifest 06-56-51; INT-CI-103 evaluator-cap fix is the unblocker, dispatched into `/home/kara/worktrees/gitreins-INT-CI-103`, a DIFFERENT repo — no contention with this checkout).

## Publish channel (owner-gated)

- `npm view duckbrain version` → **E404** (live 09:49Z): package never published; any publish is a first publication.
- `gh api repos/wojons/duckbrain/actions/secrets --jq .total_count` → **0** (live 09:49Z): no `secrets.NPM_TOKEN`; release.yml npm publish cannot authenticate.
- **RELEASE-2026-11-15-001** stands, owner-gated. A v1.2.0 tag would still orphan (tag-only like v1.1.0).

## Version surface and changelog

- `package.json` version **1.2.0**; version surfaces unified (RELEASE-VERSION-001 complete since pass 28; unchanged product).
- `CHANGELOG.md` `[1.2.0]` preamble still claims "397 commits (379 non-merge; 28 feat, 35 fix, 4 perf)" versus measured 1074 non-merge with 72/104/25 → **RELEASE-2026-11-15-002** stands; refresh owed at version-prep.

## Deployed binary staleness

- Serving process: PID **176825**, `node bin/duckbrain.js http --port 3000 ...`, started 2026-12-07 05:39:40 host-local (UTC-5), unchanged across passes 27-34. Three `node bin/duckbrain.js stdio*` MCP servers also live; no build/test/judge process owned the checkout (process census via pgrep, 09:46Z).
- `dist/bin/duckbrain.js` mtime 2026-12-07 22:27Z; **10** product `src/**/*.ts` files newer than the built artifact (find -newer count, live) → the daemon does not serve the candidate. **RELEASE-2026-12-01-001** stands (rebuild-then-restart owed).

## Tags and releases

- Remote tags: **v1.0.0**, **v1.1.0** (unchanged). `gh release list` → **v1.0.0 only** (published 2026-09-21). v1.1.0 remains tag-only; v1.2.0 absent. **RELEASE-2026-11-15-003** stands. No existing tag moved or deleted.

## Release tooling inventory (cited, NOT invoked)

- `.github/workflows/release.yml` — the repository's own release path (exact-SHA CI verification, then npm publish). No Makefile release target, no goreleaser config, no `scripts/release*`. Read-only pass: not exercised; its first gate is closed by the CI red above.

## Open blockers, in gate order

| # | Blocker | Owner | Class |
|---|---------|-------|-------|
| 1 | Exact-SHA CI red at every tip since dad311bc — "Run documented examples" arm (18-run streak) | INT-CI-104 (pending) | Mechanical, worker-fixable |
| 2 | npm publish channel absent: E404 + 0 Actions secrets | RELEASE-2026-11-15-001 | Owner-gated |
| 3 | CHANGELOG [1.2.0] preamble stale (397/379 vs 1074; 28/35/4 vs 72/104/25) | RELEASE-2026-11-15-002 | Mechanical, at version-prep |
| 4 | Deployed :3000 daemon stale (10 newer src files, PID 176825 pre-candidate) | RELEASE-2026-12-01-001 | Mechanical |
| 5 | No candidate-bound dogfood battery (newest 2026-11-26) | RELEASE-2026-11-15-005 | Mechanical, foreman-owned |
| 6 | No exact-candidate/tip GitReins verdict; newest verdicts task-scoped FAIL | (coverage gap; DOGFOOD block) | Mechanical, foreman-owned |

No new RELEASE-* rows filed this pass: every finding re-measured tracks to an existing open row.

## Mutations-in-order (this pass)

1. Evidence artifact committed: `docs/release-evidence-2026-12-08-0945.md` (this file), sha256 recorded in the board carrier note, committed as the docs(releng) carrier.
2. Board carrier: rolling row RELEASE-2026-11-09-001 note append (pass 34) + INT-CI-104 audit event (streak 18), committed as the chore(board) carrier; both pushed to origin/main.
3. Ledger record minted: `/releases/duckbrain/duckbrain-releng-2026-12-08-09-41-02-pass-34` (after both carriers push).
4. Delivery: tick report (release decision + evidence table).

Side effects: none beyond the bookkeeping carriers. No tag created/moved/deleted, no Release object, no npm publish, no Docker push, no unit restart, no product file touched. Carrier CI will run on the pushed heads and is expected RED on the pre-existing documented-examples arm (INT-CI-104) — carrier reds on product-identical trees fold into the same tally and are not new product findings.
