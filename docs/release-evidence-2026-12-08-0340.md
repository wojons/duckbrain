# DuckBrain release-readiness pass 31 — re-fire carry (tick duckbrain-releng-2026-12-08-03-28-04)

- Lane: duckbrain-releng (verify-only). Recorded 2026-12-08T03:40Z. Worker model per lane config: morph-kimik31/morph (no workers dispatched; verify-only; wave budget 2 unused).
- Product root: /home/kara/duckbrain. Authority remote: origin = https://github.com/wojons/duckbrain.git (gh: wojons/duckbrain). Carrier: this artifact + rolling-row pass-31 note, committed and pushed (artifact first, board carrier second).
- Fire ordinal: FOURTH firing on 2026-12-08 UTC (pass 28 @ 00:33Z, pass 29 @ 03:04Z, pass 30 @ 03:12Z); pass counter continues across tick ids. Lineage note: the DuckBrain ledger family is sparse — newest key /releases/duckbrain/duckbrain-releng-2026-12-06-10-35-03-pass-01, and passes 28–30 minted no ledger keys (artifact + board carriers only), so the ordinal is derived from the carrier chain (git log pass-N subjects corroborated by artifact record times), consistent with the ledger script's empty-family caveat. No sibling carrier names this tick id (git log grep empty at 03:33Z).

## Tip movement and product-path classification

- Certified candidate UNCHANGED: dad311bce1b66d1c13f3ce013460ec7c98438982. Tip = 961f5eba6b17a503438f39f995dbf78e78269642 (the pass-30 board carrier itself).
- Unfiltered diff dad311bc..961f5eba = 6 bookkeeping paths: .coding-hermes/board/tasks.jsonl, .coding-hermes/board/events.jsonl, .coding-hermes/waves/duckbrain-foreman-2026-12-07-23-31-59.json, .gitreins/tasks.yaml, docs/release-evidence-2026-12-08-0033.md, docs/release-evidence-2026-12-08-0304.md. ZERO product paths (board tree, vcs-state cache, wave manifest, and this lane's own evidence tree — all structural exclusions per the pass-29/30 refined exclusion set).
- VERDICT CARRIED from pass 30 without re-census: semver candidate minor (v1.2.0), census 1058 non-merge (feat 72 / fix 104 / perf 25 material), 0 breaking markers. Census re-derived at merge/cut time per lane law.

## Re-anchor

- Fetched 03:31Z and again immediately pre-write (03:39Z, both clean). origin/main == local main == tip 961f5eba (rev-list 0/0 vs origin).
- Remote tags unchanged (ls-remote 03:33Z): v1.0.0 (peel f985433d) and v1.1.0 (peel b65ba2e4). gh release list: v1.0.0 only (published 2026-09-21). v1.1.0 remains tag-only (RELEASE-2026-11-15-003 stands). No tag created, moved, or deleted this pass.

## CI truth at the tip (per exact SHA)

- RED OF RECORD at this tip: run 47977211605 (workflow CI, event push, created 2026-12-08T03:14:18Z, completed failure) at 961f5eba6b17a503438f39f995dbf78e78269642 — the pass-30 board carrier's own run, postdating pass-30's red of record 47975929062 on ccadf561.
- Arm verified by step name + byte-identical summary (job log read live 03:36Z): job `test` fails at step "Run documented examples", summary `blocks=78 executed=52 skipped=24 failed=2 unclassified=0` — identical shape to runs 47948039026 (dad311bc), 47955571106 (INT-CI-104), 47961799300 (0c6bea6d), 47975929062 (ccadf561). Failing examples: docs/guide/cli-reference.md:187 (namespace 'coding-hermes' does not exist) and docs/guide/cli-reference.md:270 (namespace 'hermes-telemetry' does not exist) — the hosted runner has no seeded namespaces. Job `docker` skipped. Inside the SAME run the product suite is GREEN: Test Files 363 passed, Tests 3091 passed.
- The recall-benchmark check on this sha is `success` (run 47979203815, scheduled 03:29:30Z) — a separate scheduled workflow, not the release gate.
- Ownership: the red is owned by INT-CI-104 (pending; filed after pass 28). No new CI row filed — duplicate-dispatch dedupe rule. Pass-28's diagnosis audit event on DOGFOOD-039 remains the causal record.
- ESCALATION TALLY, stated for the owning row: 10 consecutive failing CI runs across main tips 50cda68 (2026-12-07 10:27Z) through 961f5eba (2026-12-08 03:14Z), ~17h window — run ids 47800339533, 47914772173, 47945227155, 47948039026, 47955239178, 47955571106, 47960062891, 47961799300, 47975929062, 47977211605. Escalation-grade; carried on the rolling row every pass until INT-CI-104 lands.
- Cut-blocking unchanged: release.yml gate order requires a green push-to-main run at the tagged sha before publish; the docs-gate red still holds the cut.

## Channel gate — re-probed live 03:34Z

- `npm view duckbrain` → E404 (unchanged; still a FIRST publication if ever released).
- GitHub Actions secrets: 0 (NPM_TOKEN absent). RELEASE-2026-11-15-001 (owner-gated) stands.

## Movable surfaces (fresh probes this fire)

- Deployed surface: :3000 listener is node pid 176825 — the SAME process pass 30 measured (pid match; no restart since). Started 2026-12-07 05:39:40 local, ~13h BEFORE the candidate (dad311bc committed 2026-12-07 23:48:57Z). Stale deployment; RELEASE-2026-12-01-001 stands (rebuild owed).
- Version surface: package.json 1.2.0 at origin/main (read from the committed tree 03:34Z). CHANGELOG [1.2.0] preamble refresh owed at version-prep (RELEASE-2026-11-15-002 stands).
- GitReins binding re-read 03:37Z: refs/gitreins/history carries the candidate SHA in exactly one verdict dir, .gitreins/history/2026-12-07/d45d5e1b/ (commit.patch, proofs.json, verdict.json all name dad311bc). Per pass 30's read of that verdict: passed=false, task-scoped DOGFOOD-039 FAIL with tier2 substance. Still NO PASS verdict binds the candidate; hosted CI remains the candidate-wide gate and is RED.
- Dogfood: newest battery remains docs/dogfood/2026-11-26-231341-integration.md (ls -t first entry 03:37Z, unchanged since pass 28) — still not candidate-bound → RELEASE-2026-11-15-005 stands.

## Open blocker set (re-read from the origin/main committed tree 03:34Z)

All pending: RELEASE-2026-10-26-001 (cut contract: v1.2.0 minor cut AUTHORIZED by owner 2026-11-11), RELEASE-2026-11-15-001, RELEASE-2026-11-15-002, RELEASE-2026-11-15-003, RELEASE-2026-11-15-005, RELEASE-2026-11-15-006, RELEASE-2026-11-16-002, RELEASE-2026-12-01-001, INT-CI-096, INT-CI-097, INT-CI-104. Rolling row RELEASE-2026-11-09-001 pending.

## Decision

- NO CUT, unchanged class. Authorization NOT the blocker (minor cut authorized, RELEASE-2026-10-26-001). Mechanical blockers in gate order:
  1. Exact-SHA docs-gate CI red at every tip since dad311bc — owned by INT-CI-104; escalation tally 10/10.
  2. Absent npm publish channel — owner-gated (RELEASE-2026-11-15-001).
  3. CHANGELOG preamble refresh owed at version-prep (RELEASE-2026-11-15-002).
- No new rows filed this pass: the only finding class (docs-gate red, same arm) already owns INT-CI-104; the tip advance re-anchors into this artifact and the rolling-row note only.

## Side effects

- None. No tag created/moved/deleted, no Release object, no npm publish, no image build/push, no unit started/stopped, no product file touched. Sibling untracked files under docs/design/memfab-handbook/ observed in the shared checkout and left untouched (carriers use explicit pathspecs). Evidence artifact (this file) committed and pushed first; rolling-row pass-31 note carrier committed after it.
