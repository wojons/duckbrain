# DuckBrain release-readiness pass 29 — re-fire carry (tick duckbrain-releng-2026-12-08-03-01-34)

- Lane: duckbrain-releng (verify-only). Recorded 2026-12-08T03:04Z. Worker model per lane config: morph-kimik31/morph (no workers dispatched; verify-only).
- Product root: /home/kara/duckbrain. Authority remote: origin = https://github.com/wojons/duckbrain.git (gh: wojons/duckbrain). Carrier: pass-29 artifact + rolling-row note, committed and pushed.
- Fire ordinal context: this is the SECOND firing on 2026-12-08 UTC (pass 28 artifact docs/release-evidence-2026-12-08-0033.md, tick duckbrain-releng-2026-12-08-00-21-04, recorded 00:33Z). Pass counter continues across tick ids.

## Tip movement and product-path classification

- Certified candidate UNCHANGED: dad311bce1b66d1c13f3ce013460ec7c98438982. Tip advanced twice after pass 28, both bookkeeping-only:
  - 2e699d71 — files row INT-CI-104 (board tasks.jsonl + events.jsonl only).
  - 0c6bea6d — foreman residue settle (wave manifest + .gitreins/tasks.yaml only).
- Product-path diff dad311bc..tip 0c6bea6d: ZERO product paths. Residual = .gitreins/tasks.yaml (vcs-state, structural exclusion) and docs/release-evidence-2026-12-08-0033.md (this lane's own evidence tree, structural exclusion — note: the lane's evidence files live at docs/release-evidence-*.md at the docs/ root, so the pass-28 exclusion pathspec docs/release-evidence/ missed them; the exclusion set is refined this pass).
- VERDICT CARRIED from pass 28 without re-census: semver candidate minor (v1.2.0), census 1058 non-merge (feat 72 / fix 104 / perf 25 material), 0 breaking markers. Census re-derived at merge/cut time per lane law, not re-run on unchanged product.

## Re-anchor

- Fetched 03:03Z. origin/main == local main == tip 0c6bea6d (rev-list 0/0). Remote tags unchanged: v1.0.0 (f985433d) and v1.1.0 (b65ba2e4) — no tag created, moved, or deleted this pass.
- gh release list: v1.0.0 only (published 2026-09-21). v1.1.0 remains tag-only (RELEASE-2026-11-15-003 stands).

## CI truth at the NEW tip (per exact SHA)

- Zero product paths changed, but CI re-measured at the new tip per carry rule: run 47961799300 at 0c6bea6d46ec890ba75d8ce17e59380bc711c556 (CI, completed failure). Same failing arm as the pass-28 red of record: job `test` fails at step 18 "Run documented examples"; summary line blocks=78 executed=52 skipped=24 failed=2 unclassified=0 — byte-identical shape to pass 28's run 47948039026 at dad311bc and INT-CI-104's run 47955571106. Docker job skipped.
- RED OF RECORD at this tip: run 47961799300. The red is owned by INT-CI-104 (filed after pass 28 by the integration lane, status pending); pass 28's diagnosis audit event on DOGFOOD-039 remains the causal record. No new CI row filed — the finding already owns its row (duplicate-dispatch dedupe rule).
- Cut-blocking unchanged: release.yml gate order requires a green push-to-main run at the tagged sha before publish; docs-gate red still holds the cut.

## Channel gate — re-probed live 03:03Z

- `npm view duckbrain` → E404 (unchanged; still a FIRST publication if ever released).
- GitHub Actions secrets: 0. NPM_TOKEN absent. RELEASE-2026-11-15-001 (owner-gated) stands.

## Unchanged carries (bound to candidate dad311bc; no re-measurement on zero-delta product)

- GitReins: no PASS verdict binds the candidate (task-scoped DOGFOOD-039 FAIL disclosed in pass 28); hosted CI is the candidate-wide gate and is RED.
- Dogfood: newest battery docs/dogfood/2026-11-26-231341-integration.md still not candidate-bound → RELEASE-2026-11-15-005 stands.
- Deployed surface: the :3000 listener predates current builds; rebuild-then-restart owed → RELEASE-2026-12-01-001 stands (not re-probed this fire; process state could not have moved absent a restart, and the row owns it).
- Version/changelog: package.json 1.2.0; CHANGELOG [1.2.0] preamble still stale vs the carried 1058-count → RELEASE-2026-11-15-002 stands (refresh owed at version-prep, cut-gated).
- Open blocker set unchanged: RELEASE-2026-10-26-001 / -11-15-001 / -11-15-002 / -11-15-003 / -11-15-005 / -11-15-006 / -11-16-002 / -12-01-001, INT-CI-096, INT-CI-097, INT-CI-104 (new since pass 28, owns the CI red).

## Decision

- NO CUT, unchanged class. Authorization NOT the blocker (minor cut authorized by owner 2026-11-11, RELEASE-2026-10-26-001). Mechanical blockers, in gate order: (1) exact-SHA docs-gate CI red at every tip since dad311bc — owned by INT-CI-104; (2) absent npm publish channel — owner-gated (RELEASE-2026-11-15-001); (3) CHANGELOG preamble refresh owed at version-prep (RELEASE-2026-11-15-002).
- No new rows filed this pass: the only finding class (docs-gate red) already owns INT-CI-104; the tip advances re-anchor into this artifact only.

## Side effects

- None. No tag created/moved/deleted, no Release object, no npm publish, no image build/push, no unit started/stopped/restarted, no product file touched. Evidence artifact (this file) committed and pushed first; rolling-row note carrier committed after it.

## Pass 30 — re-fire carry (tick duckbrain-releng-2026-12-08-03-08-37)

Recorded 2026-12-08T03:12Z. Third firing on 2026-12-08 UTC, ~8 minutes after pass 29; pass counter continues across tick ids. Lane duckbrain-releng (verify-only; morph-kimik31/morph per lane config, no workers dispatched).

### Tip movement and product-path classification

- Fetched 03:10Z. origin/main == local main == tip ccadf56156f4ba10030d2cea02b93f814693e25f — the pass-29 board carrier itself. rev-list 0/0.
- Product-path diff dad311bc..ccadf561: ZERO material paths (exclusions releng/.coding-hermes/.gitreins/reports/docs/CHANGELOG.md/README.md). Unfiltered delta = 6 bookkeeping paths: board tasks/events, one wave manifest, .gitreins/tasks.yaml, and this lane's own two evidence files.
- VERDICT CARRIED from pass 29 without re-census: semver candidate minor (v1.2.0), census 1058 non-merge (feat 72 / fix 104 / perf 25), 0 breaking markers.

### CI truth at the tip (per exact SHA)

- NEW RED OF RECORD at ccadf561: run 47975929062 (CI, completed failure, created 2026-12-08T03:04:45Z — the pass-29 carrier push's own run, postdating pass-29's red of record 47961799300 on the SAME sha). Arm verified byte-identical this fire: job `test` step "Run documented examples", summary `blocks=78 executed=52 skipped=24 failed=2 unclassified=0`; job `docker` skipped. Same known red, owned by INT-CI-104 (pending). No new CI row — duplicate-dispatch dedupe rule.
- Escalation tally, stated for the owning row: 9 consecutive failing CI runs across main tips 50cda68 (12-07 10:27Z) through ccadf561 (12-08 03:04Z), ~17h window — run ids 47800339533, 47914772173, 47945227155, 47948039026, 47955239178, 47955571106, 47960062891, 47961799300, 47975929062. Escalation-grade; carried in the rolling row note every pass until INT-CI-104 lands.

### Movable-surface re-checks (fresh probes this fire)

- npm: E404 on `npm view duckbrain` — still a would-be FIRST publication. GitHub Actions secrets: 0 (NPM_TOKEN absent). RELEASE-2026-11-15-001 (owner-gated) stands.
- GitReins binding re-read: verdict .gitreins/history/2026-12-07/d45d5e1b binds the EXACT candidate dad311bc, passed=false, Overall FAIL (DOGFOOD-039 task-scoped; tier2 judged with substantive proofs, coverage needs_review + 4 unhandled fix_verification findings). Still no PASS verdict binds the candidate; hosted CI remains the candidate-wide gate and is RED.
- Deployed surface: :3000 listener node pid 176825 started 2026-12-07 05:39:40 local — 13h BEFORE the candidate (dad311bc committed 2026-12-07 23:48:57Z). Stale deployment; RELEASE-2026-12-01-001 stands (rebuild-then-restart owed).
- Version surface: package.json 1.2.0 at origin/main; CHANGELOG [1.2.0] preamble refresh owed at version-prep (RELEASE-2026-11-15-002 stands).
- Tags/releases: remote tags v1.0.0 (peel f985433d) and v1.1.0 (peel b65ba2e4) unchanged, no tag moved; gh release list still v1.0.0 only — v1.1.0 remains tag-only (RELEASE-2026-11-15-003 stands).
- Board: full open blocker set re-read from origin/main, all pending: RELEASE-2026-10-26-001, RELEASE-2026-11-15-001/-002/-003/-005/-006, RELEASE-2026-11-16-002, RELEASE-2026-12-01-001, INT-CI-096, INT-CI-097, INT-CI-104. Rolling row RELEASE-2026-11-09-001 pending.

### Decision

- NO CUT, unchanged class. Authorization NOT the blocker (minor cut authorized by owner 2026-11-11, RELEASE-2026-10-26-001). Mechanical blockers in gate order: (1) docs-gate CI red at every tip since dad311bc (INT-CI-104); (2) absent npm publish channel, owner-gated (RELEASE-2026-11-15-001); (3) CHANGELOG preamble refresh owed at version-prep (RELEASE-2026-11-15-002).
- No new rows: the only finding class is the same-arm red, already owned by INT-CI-104; the 9/9 escalation tally is stated here and on the rolling row.

### Side effects

- None. No tag created/moved/deleted, no Release object, no npm publish, no unit restarted, no product file touched. This Pass 30 section and the rolling-row pass-30 note are the only writes.
