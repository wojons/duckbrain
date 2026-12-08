# DuckBrain release-readiness pass 33 — candidate rebind, test-only delta (tick duckbrain-releng-2026-12-08-08-49-19)

- Lane: duckbrain-releng (verify-only). Recorded 2026-12-08T08:57Z. Worker model per lane config: morph-kimik31/morph (no workers dispatched; verify-only; wave budget 2 unused).
- Product root: /home/kara/duckbrain. Authority remote: origin = https://github.com/wojons/duckbrain.git (gh: wojons/duckbrain). Carrier sequence: this artifact first, rolling-row pass-33 note second, ledger record last.
- Fire ordinal: pass 33, derived from the carrier chain (rolling-row note carries pass 32) and corroborated by the releases-namespace December partition, whose newest minted duckbrain key is pass30 (tick duckbrain-releng-2026-12-08-03-08-37). LEDGER-LINEAGE CORRECTION to the pass-32 artifact: its claim "passes 28–31 each ... minted no ledger key; the DuckBrain releases namespace still holds exactly one releng key" is REFUTED by the store read 08:53Z — /releases/duckbrain holds minted keys for pass 23, pass 24 (three tick ids), pass 25, pass 26, pass 27, pass 28 (two tick ids), pass 29 and pass 30 in event/2026-12/current.jsonl; passes 31 and 32 are the ones that minted none. Ordinal attribution in this lineage note is store-derived, not prose-derived.

## Tip movement and candidate rebind

- Prior certified candidate: dad311bce1b66d1c13f3ce013460ec7c98438982 (bound pass 28).
- Tip = 98ea7abb4363deff0c725d2d4bd958a7e47da9ad. origin/main == local main (fetched 08:49Z; ahead/behind 0/0). Window a0dc6cfd (pass-32 tip) → tip = 6 commits: the pass-32 evidence carrier (ce87aafd), its board carrier (146b7491), one PRODUCT commit b7e4b6ed (test(sdk): pin SDK README createMemory contract to the live generated document — strengthens DOGFOOD-035), and three foreman board chores (71d9c30b, 29aa4775, 98ea7abb — harvest of stranded rows from tick duckbrain-foreman-2026-12-08-06-56-51).
- CANDIDATE REBOUND dad311bc → 98ea7abb4363deff0c725d2d4bd958a7e47da9ad. Product-path diff dad311bc..98ea7ab with structural exclusions (.coding-hermes, .gitreins, docs/release-evidence-*) = exactly 2 paths: src/sdk/sdk-readme-contract-dogfood035.test.ts (NEW vitest suite) and test-counts.json (manifest re-sync). DELTA CLASS: TEST-ONLY — zero runtime src product code and zero bin paths moved since dad311bc; the rebound follows the pass-28 precedent (test-counts.json + test files count as product-adjacent paths). CI is measured at the tip anyway, so the candidate binding follows it.

## Census re-derived at the new candidate

- Range v1.1.0 (peeled b65ba2e475c106c815d2baab4291983863616e55)..98ea7abb4363deff0c725d2d4bd958a7e47da9ad via the lane's conventional-commit census script: 1074 non-merge commits; feat 72, fix 104, perf 25 (material 201), test 44, docs 86, chore 280, ci 5, other_conventional 396 (board 318, dogfood 22, ops 14, releng 10, evidence 7, qa 7, tables 5, pm 5), non_conventional 60, revert 1, style 1; breaking subjects 0, BREAKING CHANGE footers 0; parser sum_check 1074 == 1074; bump_rule=minor.
- Delta vs the pass-32 census at a0dc6cfd (1068 non-merge): +6 commits (1 test commit + 5 bookkeeping). Material counts feat/fix/perf identical (72/104/25); test 43 → 44 (the SDK contract suite). Semver candidate unchanged: minor v1.2.0. No major proposed.

## CI truth at the candidate (per exact SHA)

- RED OF RECORD: run 48016743233 (workflow CI, event push, created 2026-12-08T08:08:14Z) at 98ea7abb4363deff0c725d2d4bd958a7e47da9ad — job `test` fails at step 18 "Run documented examples", summary `blocks=78 executed=52 skipped=24 failed=2 unclassified=0` (read live 08:12Z). Failing examples identical to pass 28's diagnosis: docs/guide/cli-reference.md:187 (namespace 'coding-hermes' does not exist) and docs/guide/cli-reference.md:270 (namespace 'hermes-telemetry' does not exist) — host-only namespaces absent on a fresh runner. Job `docker` skipped.
- Arm spot-checks on the new runs: run 48003731710 at b7e4b6ed (the product-test commit's own run) fails the SAME step — the new SDK contract suite did NOT add a red arm; inside run 48016743233 the docs-gate block is the only failing step, so the new suite passed there.
- FLAKY-ARM TALLY EXTENDED: 16 consecutive failing push-to-main runs, 2026-12-07T23:31:45Z → 2026-12-08T08:08Z (~8.7h): the pass-32 ten (47945227155 @050b98a4, 47948039026 @dad311bc, 47955239178 @a02ad331, 47955571106 @c9d04955, 47960062891 @2e699d71, 47961799300 @0c6bea6d, 47975929062 @ccadf561, 47977144981 @ac9f606c, 47977211605 @961f5eba, 47980772059 @a0dc6cfd) plus 47988478475 @ce87aafd, 47988548413 @146b7491, 48003731710 @b7e4b6ed, 48005017430 @71d9c30b, 48009574781 @29aa4775, 48016743233 @98ea7abb. Last green: 47938764230 @e981ee87 (2026-12-07T22:53:14Z). Escalation-grade; owned by INT-CI-104 (pending); audit event appended this pass with the refreshed numbers. No new row filed (duplicate-dispatch dedupe).
- Cut-blocking unchanged: release.yml step 1 reads the exact tagged commit's push-to-main CI run through the API and refuses to publish unless the conclusion is success. The docs-gate red therefore holds the cut AT the candidate itself.

## Re-anchor and channel gate (live probes this fire)

- Remote tags unchanged (git ls-remote 08:49Z): v1.0.0 object 769fe4ed peeling to f985433d; v1.1.0 object 6def80e0 peeling to b65ba2e4 — both identical to the local peel. gh release list re-read 08:53Z: v1.0.0 only (published 2026-09-21T20:05:43Z) — no sibling publication race. v1.1.0 remains tag-only (RELEASE-2026-11-15-003 stands).
- `npm view duckbrain` → E404 (live 08:54Z; still a first publication if ever released). GitHub Actions secrets total_count = 0 (live 08:52Z). RELEASE-2026-11-15-001 (owner-gated channel) stands and a v1.2.0 tag would still orphan.
- No tag created, moved, or deleted this pass.

## Movable surfaces (fresh probes this fire)

- Deployed surface: :3000 listener is node pid 176825 — the SAME process measured on passes 27–32 (no restart; started 2026-12-07 05:39:40 host-local, predates the candidate). dist/bin/duckbrain.js mtime 2026-12-07T22:27Z (unchanged since pass 32) with 10 newer product src .ts files (up from 9; the SDK test commit does not ship in dist, the growth is in src/). Stale deployment; RELEASE-2026-12-01-001 stands (rebuild then redeploy owed).
- Version surface: package.json 1.2.0 (read from the working tree of the checked-out candidate). CHANGELOG [1.2.0] preamble still claims 397 commits / 379 non-merge / 28 feat / 35 fix / 4 perf versus the measured 1074 non-merge / 72 / 104 / 25 → RELEASE-2026-11-15-002 stands (refresh owed at version-prep).
- GitReins binding re-read 08:52Z: NO verdict binds the new candidate 98ea7ab (git grep of the full SHA over refs/gitreins/history: no matches, exit 1 — searched, not assumed). NEW since pass 32: verdict dir .gitreins/history/2026-12-08/031e266e binds b7e4b6ed4bff58a670cb273fdc5c0cae16666c05 (one commit pre-tip; delta to the tip is board-only), task DOGFOOD-035, passed=false, pass_class=judged — tier1 PASS (secrets cross-check + tests scanners), tier2 FAIL at the PROOF leg on packages/sdk/README.md. Task-scoped worker judgment, disclosed NOT credited candidate-wide. The prior-candidate binding d45d5e1b (dad311bc, DOGFOOD-039, passed=false task-scoped) now names the prior candidate. Hosted CI remains the candidate-wide gate and is RED.
- Dogfood: newest battery remains docs/dogfood/2026-11-26-231341-integration.md (ls -t first entry 08:52Z, unchanged since pass 28) — still not candidate-bound → RELEASE-2026-11-15-005 stands. DOGFOOD-033 in_progress, DOGFOOD-040 in_progress (board chores 71d9c30b/29aa4775 record its blocked-verification recovery; INT-CI-103 dispatched as the unblocker row — both re-read from the board 08:50Z).
- Release tooling inventory (unchanged): .github/workflows/release.yml is the repository's own publish path (exact-SHA CI verification, then npm publish step); no Makefile release target, no goreleaser config, no scripts/release*. It is cited here, not invoked: the cut is not authorized by the gates and the workflow's first gate is red.

## Open blocker set (re-read from the board 08:50Z)

Rolling row RELEASE-2026-11-09-001 pending. Cut contract RELEASE-2026-10-26-001 (pending; v1.2.0 minor cut carries standing authority — 2026-11-11 owner authorization). Release-pending: RELEASE-2026-11-15-001 (owner-gated channel), RELEASE-2026-11-15-002 (changelog preamble), RELEASE-2026-11-15-003 (v1.1.0 tag-only), RELEASE-2026-11-15-005 (dogfood stale), RELEASE-2026-11-15-006 (CI coin-flip), RELEASE-2026-11-16-002 (deploy gate leg env-coupled), RELEASE-2026-12-01-001 (deploy stale). CI/QA family: INT-CI-096 (test-counts drift class; premise currently satisfied at the candidate), INT-CI-097 (fabric-records teardown flake), INT-CI-103 (gitreins tier-2 evaluator fail-cap), INT-CI-104 (the docs-gate red — this pass's red of record), DOGFOOD-033 (fresh-machine suite RED, in_progress), DOGFOOD-040 (in_progress).

## Decision

- NO CUT, unchanged class. AUTHORIZATION is NOT the blocker (minor cut carries standing authority per RELEASE-2026-10-26-001). Mechanical blockers in the driver's own gate order:
  1. Exact-SHA CI red at the candidate 98ea7ab and at every tip since dad311bc — the release workflow's first gate; owned by INT-CI-104; consecutive streak 16 (~8.7h).
  2. Absent npm publish channel (0 Actions secrets; npm name unclaimed) — owner-gated, RELEASE-2026-11-15-001.
  3. CHANGELOG [1.2.0] preamble refresh owed at version-prep — RELEASE-2026-11-15-002.
- One structured repair this pass: the rolling row's detail object had been note-only since pass 23 and carried the pass-23 candidate (65a9daaa) while the note chain carried passes 27–32 — the pass-33 carrier refreshes the structured detail to the live candidate so structured readers stop seeing a nine-passes-stale binding.

## Side effects

- None. No tag created/moved/deleted, no Release object, no npm publish, no image build/push, no unit started/stopped, no product file touched. Sibling residue observed in the shared checkout and left untouched: modified .coding-hermes/waves/duckbrain-foreman-2026-12-08-06-56-51.json (foreman-owned) and the untracked docs/design/memfab-handbook/ pile. Census: no build/test/judge process owned the checkout (only the :3000 daemon pid 176825 and MCP stdio servers). Carriers use explicit pathspecs so none of the sibling residue is swept.
