# DuckBrain release readiness pass 20 — 2026-12-01T18:50Z (tick duckbrain-releng-2026-12-01-18-50-34)

Target: github.com/wojons/duckbrain (release remote `origin`, GitHub forge, `gh` client, default branch `main`).
Decision: NO CUT — carried; candidate REBOUND (product tree moved since pass 19).
Memory key: `/releases/duckbrain/duckbrain-releng-2026-12-01-18-50-34-pass20` (namespace `releases`).

## Candidate binding

- Candidate: ed8d556389906d70fad3a903262e234cd985c140 = origin/main = HEAD = `git ls-remote refs/heads/main` (re-checked at write time).
- Prior candidate: 00ca0bc2 (pass 17 fingerprint) / 9f2ddbee (pass 19) / b2bd7bb1 (pass 19 re-fire 2 tip). Product tree has MOVED since pass 19: first firing since 2026-11-16.
- `git diff --name-only 9f2ddbee ed8d5563` over product paths: src/ (101 files), src/bin + bin/duckbrain.ts, packages/sdk (generated surface + openapi), .github/workflows/ci.yml, package.json/locks, README, tests/memory_provider, docs. Material, not bookkeeping. PERF-015 attempt-3 premise from pass 19 is RESOLVED (916e5c16 closed PERF-015, merge 3197301f fork-light child). Wave landings since: fabric DF-2026-23..33, DF-2026-25, PERF-015/016/017/018, REST-PK/REST-RANGE/REST-LIKE-WILDCARD, DB-HTTP-001/002, HARDEN-DUCKBRAIN-001/010, AUTH-TOKEN-MINT-001, MCP-SQUASH-GATE-001, CLI-GODMODE-001, DDL-EVOLVE-001, SDK-DIST/SDK consumability, OPS-015 brake, INT-CI-014/041/042/044/045/046 fixes, CORS fix 3fde7e99 (#8), TESTQ month-clock fix, GAP-034 dep refresh, MCP-OPS-S3-TOOLS-001 (e57e3406), plus board/dogfood bookkeeping.

## Census (bump)

Baseline: tag v1.1.0 peeled = b65ba2e475c106c815d2baab4291983863616e55 (matches local object; `ls-remote` peeled). Range `b65ba2e4..ed8d5563`.

- 858 commits total / 803 non-merge.
- Conventional non-merge: feat 52, fix 61, perf 23 → material 136. chore 153, docs 54, ops 14, dogfood 22, test 22, evidence 6, ci 4, style 1, revert 1, PM 7.
- Non-conventional subjects inspected: `board:` (300), `dogfood:` (22), `ops:` (14), `evidence:` (6) — board/ledger/evidence bookkeeping by subject and body; the `dogfood:`/`ops:` entries record findings, not product changes (spot-checked against merge commits; product changes ride separately-classified feat/fix/perf merges).
- Bang subjects `^type(...)!:`: 0. BREAKING CHANGE footers: 0 (grep hit on the phrase = commit 21135690, the pass-19 release doc quoting its own census in prose — doc-only, not a breaking change).
- Bump: minor → v1.2.0. No major proposed. (Bump provisional on complete review; all 803 subjects enumerated, no unclassified material hit remains.)

## CI (exact candidate SHA)

- Run 46675270507 (push, 2026-12-01T15:07:13Z): completed success. Jobs: test 142741256496 success, docker 142744521268 success.
- 20-run window (2026-11-30 21:47Z .. 2026-12-01 15:07Z): 16 green pushes + green scheduled Recall benchmark 46570106005 @ 3ca5ea3d; 3 reds, ALL on bookkeeping-only heads: 46659493245 @ ee86b92d (PM cycle-5 board commit), 46595742691 @ fbd4ef4b (foreman tick closeout board commit), 46521917952 @ 4f2dbd49 (test-counts sync). Each red = test job failure with docker skipped; run 46659493245 attributed: Failed Suites 1 — src/http/routes/fabric-records.test.ts, adjacent to DURABILITY_FSYNC_FAILED probe errors in the log (environment-coupled durability class, cf. RELEASE-2026-11-16-001/-002). Runs 46595742691/46521917952: same suite-class by shape (test job, bookkeeping head); 46595742691's failure detail UNREAD (no `FAIL  src` line retrievable). No red on any product-path head in the window.

## Decisive channel gate (unchanged)

- `npm view duckbrain` → E404: the name has NEVER been published on registry.npmjs.org; any publish is a first publication on that channel.
- `gh api repos/wojons/duckbrain/actions/secrets` → `total_count: 0` (names: []): secrets.NPM_TOKEN is unset.
- `.github/workflows/release.yml` (repo's own publisher, still the only release tooling — no Makefile release target, no scripts/release*, no goreleaser): npm publish step runs BEFORE `gh release create`. A v1.2.0 tag today passes CI, dies at "Publish package to npm", and leaves an orphan public tag — exactly the state v1.1.0 is in.
- RELEASE-2026-11-15-001 remains LIVE and is still the NO-GO channel; unblock = set NPM_TOKEN (or owner decision to scope/rename/ship tag-only).

## Release surface

- Forge Releases: v1.0.0 only (393259139, 2026-09-21T20:05:43Z). Remote tags: v1.0.0 → f985433d (peeled), v1.1.0 → 6def80e0 tag obj peeling to b65ba2e4. v1.1.0 remains tag-only (RELEASE-2026-11-15-003 pending — backfill vs "ships tag-only" decision still open). v1.2.0 absent.

## Version surfaces and CHANGELOG

- package.json 1.2.0 = package-lock root 1.2.0 — that leg of RELEASE-VERSION-001 is FIXED (was 1.1.0 at pass 15).
- Still stale 1.1.0 literals at tip (probed live at ed8d5563): README.md:3 badge; src/cli/human.ts:2887 CLI banner; src/mcp/server.ts:64; src/ssh/client.ts:51 CURRENT_VERSION; src/http/routes/tables.ts:1313; src/http/metrics.test.ts:121,193. .github/workflows/ci.yml:47 asserts the `DuckBrain v1.1.0` help banner, so banner + gate must move together. RELEASE-VERSION-001 LIVE.
- CHANGELOG [1.2.0] preamble (CHANGELOG.md:7) still claims 397/379/28/35/4 + post-prep 142; measured at ed8d5563: 858/803/52/61/23. RELEASE-2026-11-15-002 LIVE (refresh owed at the CUT commit only, not now — no pre-bump of main).

## GitReins and dogfood

- Newest verdict f6f93a0d (/.gitreins/history/2026-12-01/) — commit e57e3406, passed=true, pass_class=degraded, merge_recommendation=needs_review; tier2 6/6 COMPLETE items; fresh full suite 324 files / 2792 tests pass. Product delta e57e3406..ed8d5563 is EMPTY (`git diff` excluding .coding-hermes/.gitreins/docs/.github/test-counts/use.out/.gitignore = no output), so the verdict carries to the candidate at TREE level — carries as BOUND-VIA-ANCESTOR, not exact-SHA; degraded class and needs_review recommendation disclosed per policy.
- No candidate-bound clean-machine dogfood battery at ed8d5563. DOGFOOD-033, QA-DUCKBRAIN-033, QA-DUCKBRAIN-036, QA-DUCKBRAIN-037 pending (probed from the certified remote board today).

## Deployment staleness (re-measured)

- Unit `duckbrain-http.service` (systemd user unit): MainPID 1737933, ExecMainStartTimestamp 2026-12-01 02:02:31 -05, NRestarts=1, /health 200 (curl 2026-12-01 ~19:0xZ).
- dist/bin/duckbrain.js mtime 2026-11-30 16:56:33 -05 (21:56Z). The restart POST-dates the build, so the running daemon serves the on-disk dist — but that dist is STALE versus the candidate: 8 src/bin product .ts files are newer than it (includes e57e3406's MCP s3/ops tools and the TESTQ-2026-12-01-1 month-clock fix plus the 11-30 late fabric/hardening merges). The deployed daemon does not serve the release candidate.
- Filed: RELEASE-2026-12-01-001 (P2 — deploy freshness class of closed RELEASE-2026-11-15-004 recurs).

## Blockers (live statuses from certified remote board, 2026-12-01)

| blocker | status | binds |
| --- | --- | --- |
| RELEASE-2026-10-26-001 | pending | canonical cut contract (owner-authorized minor cut 2026-11-11) |
| RELEASE-2026-11-01-001 | pending | authorization row (unblocked; other gates apply) |
| RELEASE-2026-11-15-001 | pending | CHANNEL: 0 secrets, npm E404 — decider |
| RELEASE-VERSION-001 | pending | stale 1.1.0 surfaces (package-lock leg now fixed) |
| RELEASE-2026-11-15-002 | pending | CHANGELOG preamble counts |
| RELEASE-2026-11-15-003 | pending | v1.1.0 tag-only Release-object decision |
| RELEASE-2026-11-15-005 | pending | dogfood pedigree (QA-DUCKBRAIN-033 pending) |
| RELEASE-2026-11-15-006 | pending | CI deadline flake row |
| RELEASE-2026-11-16-002 | pending | /health 200 gate env-coupled |
| TESTQ-2026-11-13-1 / DOGFOOD-033 / QA-DUCKBRAIN-033/-036/-037 | pending | flake + battery pedigree |
| PERF-015 | complete | blocker RESOLVED (landing closed it) |
| RELEASE-2026-11-15-004 | complete | superseded by new staleness finding RELEASE-2026-12-01-001 |

Board posture at tip: 537 complete / 119 pending / 14 blocked.

## New findings filed this pass

- none via this artifact's own code paths (verify-only pass); RELEASE-2026-12-01-001 (deployed dist staleness) filed on the board.
- Named gap NOT re-run this pass: remote branch census (105 non-default refs — wt/*, foreman/*, ops/*, fix/*, feat/*, qa/*, docs/*, cleanup/*). Exposure (`rev-list --count <ref> ^main`) not measured — objects not fetched; queued for the foreman as a bounded posture arm. Carried as HOLE, not clean.

## Known issues (for any future v1.2.0 release notes — from live board, 2026-12-01)

Deployed daemon staleness (RELEASE-2026-12-01-001); CI test flake classes (fabric/teardown/timeout env-coupled: INT-CI-046, RELEASE-2026-11-15-006, TESTQ-2026-11-13-1); dogfood/QA pedigree rows pending (QA-DUCKBRAIN-033/-036/-037, DOGFOOD-033); version-surface mismatch in shipped CLI banners (RELEASE-VERSION-001).

## What was not mutated

No tag created or moved; no Release object; no npm publish; no image build/push; no unit restart; no product file touched. Mutations this pass: this evidence artifact (committed, pushed), board rows RELEASE-2026-12-01-001 (created) + RELEASE-2026-11-09-001 (pass-20 refresh), release-memory record pass20.
