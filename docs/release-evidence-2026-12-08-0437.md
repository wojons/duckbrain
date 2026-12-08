# DuckBrain release-readiness pass 32 — re-fire carry (tick duckbrain-releng-2026-12-08-04-37-33)

- Lane: duckbrain-releng (verify-only). Recorded 2026-12-08T04:45Z. Worker model per lane config: morph-kimik31/morph (no workers dispatched; verify-only; wave budget 2 unused).
- Product root: /home/kara/duckbrain. Authority remote: origin = https://github.com/wojons/duckbrain.git (gh: wojons/duckbrain). Carrier sequence: this artifact first, rolling-row pass-32 note second, ledger record last.
- Fire ordinal: pass 32. No sibling carrier names this tick id (git log grep for duckbrain-releng-2026-12-08-04 returned empty at 04:41Z). Lineage: passes 28–31 each published an artifact + board carrier and minted no ledger key; the DuckBrain releases namespace still holds exactly one releng key (duckbrain-releng-2026-12-06-10-35-03-pass-01), so the ordinal is derived from the carrier chain, corroborated by the rolling-row pass-31 note at 2026-12-08T03:41Z.

## Tip movement and product-path classification

- Certified candidate UNCHANGED: dad311bce1b66d1c13f3ce013460ec7c98438982.
- Tip = a0dc6cfdb5fc0b9e38f0c8f0354a720ad06e33f6 (the pass-31 board carrier). origin/main == local main (ahead/behind 0/0 after fetch).
- Unfiltered diff dad311bc..a0dc6cfd = 7 bookkeeping paths: .coding-hermes/board/events.jsonl, .coding-hermes/board/tasks.jsonl, .coding-hermes/waves/duckbrain-foreman-2026-12-07-23-31-59.json, .gitreins/tasks.yaml, docs/release-evidence-2026-12-08-0033.md, docs/release-evidence-2026-12-08-0304.md, docs/release-evidence-2026-12-08-0340.md.
- Product-path diff dad311bc..a0dc6cfd with structural exclusions = ZERO paths. Unchanged product class: measurements carried, feasible gates re-run at the new tip.

## Census re-derived at the tip (not carried blind)

- Range v1.1.0 (peeled b65ba2e475c106c815d2baab4291983863616e55)..a0dc6cfd via the lane's conventional-commit census script: 1068 non-merge commits; feat 72, fix 104, perf 25 (material 201), test 43, docs 85, chore 276, ci 5, other_conventional 396 (board 318, dogfood 22, ops 14, releng 10, evidence 7, qa 7, tables 5, pm 5), non_conventional 60, revert 1, style 1; breaking subjects 0, BREAKING CHANGE footers 0; parser sum_check 1068 == 1068; bump_rule=minor.
- Delta vs the pass-28 census at dad311bc (1058 non-merge): +10 commits, all bookkeeping (4 releng evidence docs, board carriers, board tree) — material counts feat/fix/perf identical (72/104/25). Semver candidate unchanged: minor v1.2.0. No major.

## CI truth at the tip (per exact SHA)

- RED OF RECORD: run 47980772059 (workflow CI, event push, created 2026-12-08T03:41:25Z, completed failure) at a0dc6cfdb5fc0b9e38f0c8f0354a720ad06e33f6 — the pass-31 board carrier's own run.
- Arm verified by step name + byte-identical summary read live 04:42Z: job `test` fails at step "Run documented examples", summary `blocks=78 executed=52 skipped=24 failed=2 unclassified=0`. Failing examples: docs/guide/cli-reference.md:187 (namespace 'coding-hermes' does not exist) and docs/guide/cli-reference.md:270 (namespace 'hermes-telemetry' does not exist) — host-only namespaces absent on a fresh runner. Job `docker` skipped. Inside the SAME run the product suite is GREEN: Test Files 363 passed (363), plus the bin CLI E2E suite 1/1.
- Ownership: INT-CI-104 (pending, updated 2026-12-08T01:08:46Z) owns this red class. No new row filed (duplicate-dispatch dedupe). Pass-28's diagnosis audit event 9074 on DOGFOOD-039 remains the causal record.
- FLAKY-ARM TALLY, CORRECTED this pass. The streak carried since pass 30 stated "10 consecutive failing runs across main tips 2026-12-07 10:27Z through 2026-12-08 03:14Z (~17h)". Re-derived from the full push-run listing, that window is wrong: it contains a block of GREEN push runs at 2026-12-07 21:51Z–22:53Z (47927644439 @60cd4df8, 47935989095 @153748e4, 47936618032 @6f3941a4, 47938764230 @e981ee87, plus 8 more greens back to 20:00Z). The true consecutive streak is 10 failing push-to-main runs, 2026-12-07T23:31:45Z → 2026-12-08T03:41:25Z (~4.2h): 47945227155 @050b98a4, 47948039026 @dad311bc, 47955239178 @a02ad331, 47955571106 @c9d04955, 47960062891 @2e699d71, 47961799300 @0c6bea6d, 47975929062 @ccadf561, 47977144981 @ac9f606c, 47977211605 @961f5eba, 47980772059 @a0dc6cfd. The pass-31 list also omitted 47977144981 (@ac9f606c, created 03:13:47Z) while including two pre-green failures (47914772173 @2f144073 20:43:57Z, 47800339533); noting both fixes so the owning row carries a tree-true number. Same arm on every run spot-checked (47977144981 and 47980772059 both fail at "Run documented examples" with blocks=78 executed=52 skipped=24 failed=2).
- Cut-blocking unchanged: release.yml step 1 reads the exact tagged commit's push-to-main CI run through the API and refuses to publish unless the conclusion is success. The docs-gate red therefore holds the cut.

## Re-anchor and channel gate (live probes this fire)

- Remote tags unchanged (git ls-remote 04:39Z): v1.0.0 object 769fe4ed peeling to f985433d; v1.1.0 object 6def80e0 peeling to b65ba2e4 — both identical to the local peel. gh release list: v1.0.0 only (published 2026-09-21T20:05:43Z). v1.1.0 remains tag-only (RELEASE-2026-11-15-003 stands).
- `npm view duckbrain` → E404 (unchanged; still a first publication if ever released). GitHub Actions secrets total_count = 0, variables total_count = 0. RELEASE-2026-11-15-001 (owner-gated channel) stands and a v1.2.0 tag would still orphan.
- No tag created, moved, or deleted this pass.

## Movable surfaces (fresh probes this fire)

- Deployed surface: :3000 listener is node pid 176825 — the SAME process measured on passes 27–31 (no restart). Started 2026-12-07 05:39:40 host-local, which predates the candidate dad311bc (2026-12-07 23:48:57Z). dist/bin/duckbrain.js mtime 2026-12-07T17:27:27Z with 9 newer product src .ts files (cli human/query/namespace-guard and 6 test files). Stale deployment; RELEASE-2026-12-01-001 stands (rebuild then restart owed).
- Version surface: package.json 1.2.0 at origin/main (read from the committed tree 04:41Z). CHANGELOG [1.2.0] preamble still claims 397 commits / 379 non-merge / 28 feat / 35 fix / 4 perf versus the measured 1068 non-merge / 72 / 104 / 25 → RELEASE-2026-11-15-002 stands (refresh owed at version-prep).
- GitReins binding re-read 04:43Z: refs/gitreins/history carries the candidate SHA in exactly one verdict dir, .gitreins/history/2026-12-07/d45d5e1b/ (commit.patch, proofs.json, verdict.json each name dad311bc). Per passes 28–31: passed=false, task-scoped DOGFOOD-039 FAIL with tier2 substance. Still NO PASS verdict binds the candidate; hosted CI remains the candidate-wide gate and is RED.
- Dogfood: newest battery remains docs/dogfood/2026-11-26-231341-integration.md (ls -t first entry 04:43Z, unchanged since pass 28) — still not candidate-bound → RELEASE-2026-11-15-005 stands.
- Release tooling inventory (unchanged): .github/workflows/release.yml is the repository's own publish path (exact-SHA CI verification, then npm publish step); no Makefile release target, no goreleaser config, no scripts/release*. It is cited here, not invoked: the cut is not authorized by the gates and the workflow's first gate is red.

## Open blocker set (re-read from the origin/main committed tree 04:41Z)

All pending: RELEASE-2026-10-26-001 (cut contract: v1.2.0 minor cut carries standing authority — owner-approval arm B removed 2026-11-09, plus a recorded 2026-11-11 owner authorization), RELEASE-2026-11-15-001, RELEASE-2026-11-15-002, RELEASE-2026-11-15-003, RELEASE-2026-11-15-005, RELEASE-2026-11-15-006, RELEASE-2026-11-16-002, RELEASE-2026-12-01-001, INT-CI-096, INT-CI-097, INT-CI-104. Rolling row RELEASE-2026-11-09-001 pending.

## Decision

- NO CUT, unchanged class. AUTHORIZATION is NOT the blocker (minor cut carries standing authority per RELEASE-2026-10-26-001). Mechanical blockers in the driver's own gate order:
  1. Exact-SHA CI red at every tip since dad311bc — the release workflow's first gate; owned by INT-CI-104; consecutive streak 10 (corrected window, §CI truth).
  2. Absent npm publish channel (0 Actions secrets; npm name unclaimed) — owner-gated, RELEASE-2026-11-15-001.
  3. CHANGELOG [1.2.0] preamble refresh owed at version-prep — RELEASE-2026-11-15-002.
- No new rows filed this pass: the only finding class (docs-gate red, same arm) already owns INT-CI-104; the tip advance and the tally correction re-anchor into this artifact, the INT-CI-104 audit event, and the rolling-row note.

## Side effects

- None. No tag created/moved/deleted, no Release object, no npm publish, no image build/push, no unit started/stopped, no product file touched. Sibling untracked files under docs/design/memfab-handbook/ observed in the shared checkout and left untouched (carriers use explicit pathspecs). Census: no build/test/judge process owned the checkout (only the :3000 daemon pid 176825 and three MCP stdio servers running bin/duckbrain.js stdio).
