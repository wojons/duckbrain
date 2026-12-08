# DuckBrain release-readiness pass 28 — tick duckbrain-releng-2026-12-08-00-21-04

- Lane: duckbrain-releng (verify-only). Recorded 2026-12-08T00:33Z. Worker model per lane config: morph-kimik31/morph (lane executed by the scheduler tick; no workers dispatched).
- Product root: /home/kara/duckbrain. Authority remote: origin = https://github.com/wojons/duckbrain.git (gh: wojons/duckbrain). Mirror ghgitlab (gitlab.readydedis.com:coding-hermes/duckbrain-mirror) and s3daily backup noted; authority measurements taken from origin only.
- DECISION: NO CUT (unchanged class). Minor cut remains authorized by owner 2026-11-11 (RELEASE-2026-10-26-001, canonical cut contract) — authorization is NOT the blocker. The cut is held by an exact-SHA CI red (docs-examples gate) plus the absent publish channel (owner-gated).

## Candidate

- REBOUND 2f144073 (pass 27) -> dad311bce1b66d1c13f3ce013460ec7c98438982. origin/main == HEAD == ls-remote at freeze (fetched 00:24Z, rev-list 0/0).
- Product tree MOVED materially since pass 27: 22 non-bookkeeping paths — src/cli/human.ts, query.ts, namespace-guard.ts (DOGFOOD-039 not-found parity + DOGFOOD-032 JSON stdout), 13 src/cli + src/http test files (incl. QA-042 fixture staging and the INT-CI-102 deflake), test-counts.json, docs/guide/cli-reference.md (DOGFOOD-040 template docs), scripts/docs-examples/classifications.json, README.md, packages/sdk/README.md.

## Census (v1.1.0^{commit}..dad311bc)

- Baseline: remote tag v1.1.0 peeled b65ba2e475c106c815d2baab4291983863616e55 (ancestor of candidate; ls-remote re-read this pass — remote tags remain exactly v1.0.0 f985433d and v1.1.0 b65ba2e4).
- 1058 non-merge commits (skill census script, sum_check 1058): feat 72, fix 104, perf 25 (material 201), test 43, docs 81, chore 271, ci 5, other_conventional 395 (board 317, dogfood 22, ops 14, releng 10, evidence 7, qa 7, tables 5, pm 5), non_conventional 60, revert 1, style 1.
- Breaking: 0 bang subjects, 0 BREAKING CHANGE footers. SEMVER: minor, v1.2.0 stands; no major proposed.

## CI truth (per exact SHA)

- RED OF RECORD: run 47948039026 at dad311bc (push, completed failure). Job `test` fails at step "Run documented examples" (`pnpm test:docs-examples`): 78 blocks — 52 executed, 24 skipped, 2 FAILED — docs/guide/cli-reference.md:187 (queries --namespace=coding-hermes) and :270 (queries --namespace=hermes-telemetry) exit 1 with "Namespace ... does not exist". Docker job skipped.
- Causal chain: 461a1a32 (DOGFOOD-039 not-found parity — correct per its row: query/recall/list-keys now exit 1 on missing namespaces, matching search/status) collides with two documented examples that exercise host-only namespaces which exist on Bane's host but not on a fresh CI runner. The DOGFOOD-040 docs pass (8c8effd5) reclassified only the newly added template blocks (309/324/339); blocks 187/270 were never staged or reclassified. No board row owned this red before this pass (targeted search for docs-example/cli-reference/docs-gate rows returned none).
- The vitest suite itself PASSED at dad311bc: the QA-042 fixture red (run 47945227155 at 050b98a4, 4 failed in src/cli/recall-prefix-keyprefix-qa042.test.ts) is fixed by dad311bc's file-level beforeAll namespace staging.
- Last greens: 47935989095 @ 153748e4 (product fix), 47938764230 @ e981ee87, 47936618032 @ 6f3941a4 (bookkeeping), 47927644439 @ 60cd4df8.
- release.yml gate order makes this red cut-blocking: a tagged sha must have a green push-to-main run before any publish step.

## GitReins / judge evidence

- Verdict .gitreins/history/2026-12-07/d45d5e1b/verdict.json (task DOGFOOD-039, judged 2026-12-07T23:55:50Z, engine 0.23.0) binds the candidate EXACTLY (its `commit` field is dad311bc…; the foreman recovery-closeout ran it in this checkout).
- Overall passed=false. Facts inside it: both required PROOF suites exit 0 (namespace-not-found-parity 9/9; QA-042 prefix 7/7); the wiring grep criterion shows band pass but status NOT_VERIFIABLE → tier2 Coverage FAILED; fix_verification capped the verdict at needs_review via 4 unhandled (fail-closed) findings; the second_opinion ("no evidence provided") is contradicted by the same verdict's own tool_calls (25 proofs) — a judge-quality artifact, not product evidence.
- tier-1 full-suite red (tables-rls001.test.ts, 2 failures, 503 vs 201) was proven an environment/parallelism flake by the judge's own isolation rerun (exit 0, 10/10 pass); that file was last touched by commits outside this change.
- Classification: task-scoped FAIL at the exact candidate — disclosed, NOT credited as candidate-wide release evidence. No PASS verdict binds dad311bc. The candidate-wide gate is hosted CI, which is RED.

## Channel gate (owner-gated) — re-probed live 00:26Z

- `npm view duckbrain` → E404 (package never published; any publish is a FIRST publication on the channel).
- GitHub Actions secrets: 0. Actions variables: 0. NPM_TOKEN absent.
- Consequence unchanged: a v1.2.0 tag passes the CI gate (if it were green) then dies at "Publish package to npm" and orphans the tag exactly like v1.1.0 → RELEASE-2026-11-15-001 stands (owner-gated).

## Release surface and tooling

- gh release list: v1.0.0 only (2026-09-21). v1.1.0 remains tag-only (no Release object — RELEASE-2026-11-15-003). v1.2.0 absent locally and remotely. No tags created or moved this pass.
- Repository-owned release path: .github/workflows/release.yml (tag == v<package.json version> → green push-to-main CI at the tagged sha → npm publish → gh release create --verify-tag). No Makefile release target, no scripts/release*, no goreleaser, no image build. The workflow was exercised by no tag this pass.

## Version surfaces and changelog

- Version surfaces UNIFIED: `git grep -nF '1.1.0'` over README.md, .github/workflows/ci.yml, src, bin, package.json returns zero hits; package.json 1.2.0. RELEASE-VERSION-001 stays complete.
- CHANGELOG [1.2.0] preamble (line 7+) still claims 397 total / 379 non-merge (28 feat / 35 fix / 4 perf) against measured 1058 non-merge (72/104/25) → RELEASE-2026-11-15-002 stands; refresh owed at version-prep.

## Dogfood

- Newest battery remains docs/dogfood/2026-11-26-231341-integration.md — no candidate-bound battery exists → RELEASE-2026-11-15-005 stands. The foreman's judge ran task-scoped suites at the candidate (see GitReins section), which does not substitute for a clean-machine battery.

## Deployed surface (re-measured AFTER the judge run)

- duckbrain-http.service: inactive (MainPID 0, empty ActiveEnterTimestamp). The :3000 listener is the out-of-band `node bin/duckbrain.js http --port 3000` process, PID 176825, started 10:39:40Z — it predates every build and fix discussed here.
- dist/bin/duckbrain.js mtime 22:27Z (rebuilt after pass 27), but 3 newer product src files exist (human.ts, query.ts, namespace-guard.ts — written 23:29–23:49Z) plus 6 test files; the judge's tier-1 output printed the STALE BUILD banner (dist 4624s older than src). Post-judge re-check confirms the judge did NOT rebuild dist (no judge-side deploy mutation).
- RELEASE-2026-12-01-001 stays open: rebuild-then-restart of the serving process is owed; the running process serves a pre-DOGFOOD-032/039 build.

## Board posture and side effects

- Rolling row RELEASE-2026-11-09-001 refreshed with the pass-28 note (this pass = fire 28). Audit event filed on DOGFOOD-039 (id assigned at append) carrying the docs-gate red diagnosis — the foreman's DOGFOOD-040-block recovery wave (manifest duckbrain-foreman-2026-12-07-23-31-59.json, recovery-closeout, NO worker dispatch) already owns green-tip verification; no new blocker row minted, no duplicate.
- No open blocker changed state this pass: RELEASE-2026-10-26-001 (contract), -11-15-001/-002/-003/-005/-006/-11-16-002/-12-01-001, INT-CI-096/097 remain pending; RELEASE-VERSION-001 stays complete.
- Wave budget 2 unused (verify-only lane; every blocker is owner-gated or owned by the foreman's active recovery wave).
- Working-tree sibling residue preserved untouched: .gitreins/tasks.yaml (foreman task registration for DOGFOOD-039/INT-CI-102), untracked docs/design/memfab-handbook/* pile, untracked wave manifest.
- Side effects: none — no tag created/moved/deleted, no Release object, no npm publish, no image build/push, no unit started/stopped/restarted, no product file touched. Evidence artifact (this file) committed and pushed; board carrier committed and pushed after it.

## Remaining cut sequence (once gates clear) — for the record, not executed

1. Foreman recovery wave lands CI green at its tip (docs-examples blocks 187/270 staged or reclassified; QA-042 already fixed).
2. Owner provisions the npm channel: create the npm package publication + set the NPM_TOKEN Actions secret (RELEASE-2026-11-15-001) — or rules the cut source/Release-only and releases the channel gate explicitly.
3. Version-prep commit: CHANGELOG [1.2.0] preamble refresh + cite accumulated rows; verify ci.yml counts gate.
4. Tag v1.2.0 at a tip whose push-to-main run is green; release.yml publishes; verify Release object + npm listing + tag-peeled commit identity chain.
