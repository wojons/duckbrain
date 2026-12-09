# DuckBrain release-readiness pass 63 — NO CUT; carry at candidate f11c4e33, tip 67671be1 (tick duckbrain-releng-2026-12-09-18-19-35)

Decision: **NO CUT**. Verify-only lane: no tag, Release object, package publication, image build/push, or service action was performed. Measurements 18:19Z–18:27Z on 2026-12-09.

## Bindings

- Lens: this is a release-readiness/cut-decision pass, not a delivery. Carrier sequence: this artifact first, board carrier second, ledger record third, delivery last. This document claims phase 1 only.
- Authority: `wojons/duckbrain`, `origin/main`; measured tip `67671be1abaffc364e465cf23e0c5b0b6524721c` (HEAD == origin/main, fetch 18:20Z no advance, working tree clean except one inherited draft, below).
- Product candidate: `f11c4e33883f83a5eba3640e049f57ee530d7d65` — CARRIED, not re-derived (bound at pass 47's correction; only three product-moving commits have landed since 09504c8c, all before pass 47).
- Baseline tag: `v1.1.0`, peeled `b65ba2e475c106c815d2baab4291983863616e55` (annotated object `6def80e0`), local peel == remote peel this pass.
- Prior certified pass: pass 61 (tick `duckbrain-releng-2026-12-09-17-35-16`), artifact `docs/release-evidence-2026-12-09-1735.md`, commit `f2802f43aa4353d3868ede7e81064529ae505f6f`.
- Ledger family: namespace `releases`, domain `event`, keys `/releases/duckbrain/duckbrain-releng-<tick>[-passNN]`, partitions `namespaces/releases/event/2026-12/{0001,current}.jsonl`.

## Lineage — a stranded fire 62, and why this is pass 63

- The immediate predecessor fired as tick `duckbrain-releng-2026-12-09-17-50-27`. It minted `/releases/duckbrain/duckbrain-releng-2026-12-09-17-50-27-pass62` at `2026-12-09T18:01:13.838Z` (author `hermes-mcp-http@duckbrain.local`, `attributes={}`) and then stopped: no artifact commit, no board carrier, no update to the rolling row. Its only artifact is the untracked draft `docs/release-evidence-2026-12-09-1750.md` in the checkout, whose own footer reads "This artifact is a draft until committed and pushed."
- Classification: LEDGER-ONLY / UNLANDED fire, not a first fire and not a completed pass. Its draft is the artifact-series ordinal anchor (self-labeled 1750, pass 62), so this pass continues the artifact series at **pass 63** rather than renumbering.
- This pass lands that draft unchanged in the same commit as its own artifact, so pass 62's measurements stop being invisible; the draft's "board refresh, memory write and delivery are planned" line stays true about pass 62's own carrier set, which this pass supplies.
- Distinct fire, not a re-fire: the only key under this pass's own tick id is the scheduler's spawn-bookkeeping key `/fleet/projects/duckbrain-releng/ticks/duckbrain-releng-2026-12-09-18-19-35` (telemetry namespace, no decision record). No artifact, row note or carrier names this tick id.
- Cadence (carried, worsening): 34 distinct decision keys were already minted today before this pass (pass 41→pass 62 plus one `-sweep` fire and four correction keys) against a lane the brief schedules daily. Every fire since pass 47 ends in the same carried NO-CUT; the blocker set has not moved since 2026-11-15.

## Product delta

`git diff --name-only f11c4e33 67671be1` with the structural exclusion set (`:!.coding-hermes`, `:!releng`, `:!reports`, `:!docs/release-evidence-*`, `:!docs/evidence`) returns **0 paths**. The full delta since the pass-61 tip (`84acee69`) is 2 bookkeeping commits — pass 61's artifact `f2802f43` and its board carrier `67671be1` — both inside the excluded evidence/board trees and outside the `package.json` ship list (`bin/duckbrain.js`, `claude/`, `dist/`).

Consequence: no fresh semver decision is owed. The pass-47 proposal stands — **minor v1.2.0**, 0 breaking markers.

## Census (re-derived at the tip, rc 0)

`v1.1.0^{commit}..67671be1`: **1,149 non-merge** commits (range total 1,220). feat 75, fix 107, perf 25, chore 318, docs 114, test 47, ci 5, revert 1, style 1, recognized conventional 693, non-conventional 60. Breaking subjects 0, breaking footers 0. Material (feat+fix+perf) = 207.

The mechanical `bump_rule=minor` agrees with the product-path evidence but is not itself the decision: the product paths did not move this pass, so the bump is carried from pass 47, not re-invented.

## Hosted CI (exact SHA)

- Tip `67671be1`: **GREEN** — run **48364498710**, workflow CI, push on main, check-runs `test` success and `docker` success (read live).
- Predecessor `f2802f43`: run **48364205702** success.
- Candidate `f11c4e33`: check-runs 2/2 success re-probed (no new hosted run named).
- Newest-20 window: **18 success / 2 failure**. Both reds are the same known arm — the README-19-R4 concurrent-search DuckDB lock — at `a552614b` (run 48309245537, pass 56's docs-only carrier) and `b1be81e9` (run 48313291696, pass 57's carrier). Across the product-identical trees that followed, the arm passed 13 times (48309844284, 48310195725, 48312810358, 48313597933, 48316894288, 48340438914, 48341520136, 48351804145, 48352538010, 48355500633, 48355971925, 48364205702, 48364498710): **2F/13P across 15 product-identical trees**, below the 7-failure escalation grade. The reds are already named in pending INT-CI-106 and the defect in QA-DUCKBRAIN-033, so this pass files no duplicate row and appends no event to them.

## Publish channel (decisive gate — unchanged)

- `npm view duckbrain` → **404** (registry has no package).
- Repository Actions secrets: `total_count` **0**. Organization/environment credential scopes were not inspected this pass; a zero repository count alone does not prove no applicable credential exists, so the claim is scoped to what was measured.
- `.github/workflows/release.yml`: publication to npm is step `Publish package to npm` (L75-85, `NODE_AUTH_TOKEN` from `secrets.NPM_TOKEN`) and the Release object is created later at `Create Release` (L103-112). A v1.2.0 tag today therefore still publishes nothing and orphans the tag exactly as v1.1.0 did.
- Owner row: **RELEASE-2026-11-15-001** (P1, owner-gated). Authorization is NOT the blocker: the minor cut carries standing releng authority from RELEASE-2026-10-26-001 (owner decision 2026-11-11).

## Version surfaces and release notes

- CONSISTENT: `package.json` 1.2.0; `package-lock.json` root `.version` and `.packages[""].version` 1.2.0; README badge 1.2.0; zero `1.1.0` hits in README.md, package.json, bin/duckbrain.js, dist/bin/duckbrain.js, .github/workflows/ci.yml. The CLI banners read the package version at runtime (`src/cli/human.ts` `readVersion()`), so banner and manifest cannot diverge on this build.
- CHANGELOG `[1.2.0]` preamble (CHANGELOG.md:7-13, written 2026-11-03) still claims 397 commits / 379 non-merge / 28 feat / 35 fix / 4 perf against the measured 1,149 / 75 / 107 / 25, cites none of the newer shipped behaviour, and the file carries **no Known issues heading**. Row **RELEASE-2026-11-15-002** stands: notes refresh plus a mandatory Known-issues section at the cut commit.

## Release surface and tooling

- Remote tags: `v1.0.0` (object `769fe4ed` → commit `f985433d`) and `v1.1.0` (object `6def80e0` → commit `b65ba2e4`); no `v1.2.0`. Local peels match the remote.
- `gh release list` = **v1.0.0 only** (Latest, published 2026-09-21T20:05:43Z). v1.1.0 remains tag-only with no Release object → **RELEASE-2026-11-15-003** stands.
- Tooling inventory (recursive, re-read this pass): `.github/workflows/release.yml` is the only publisher; no Makefile release target, no goreleaser file, no `scripts/release*`, no `release*` script at root. Workflows present: `ci.yml`, `perf-baseline.yml`, `recall-benchmark.yml`, `release.yml`. npm is the only channel, which is why the channel gate above is decisive.

## Deployed surface (`:3000`)

- Listener pid **176825**, started 2026-12-07 05:39:40 −0500 (10:39:40Z), uptime 200,592s at first sample — unchanged process across passes 57–63.
- `dist/bin/duckbrain.js` mtime 2026-12-09 08:07:24 −0500 (13:07:24Z), **0** `src`/`bin` TypeScript files newer than it: build tree FRESH, running process STALE (12 product commits behind). **RELEASE-2026-12-01-001** stands; the rebuild-then-restart pair is owed by that row, not by a release cut.

## Health payload — both directions observed on one build

- This pass, three samples, no restart, no rebuild: 18:22:53.713Z, 18:25:23.106Z, 18:25:26.126Z → **HTTP 503**, `status=degraded`, `embedding.healthy=false`, providers `[{id: openai, note: "timeout: the embed probe exceeded its 8000ms health budget (health-probe budget, NOT DUCKBRAIN_EMBEDDING_TIMEOUT_MS)"}]`, `deadline_exceeded=[]`.
- Pass 62's own readings (~17:52–18:00Z) were HTTP 200 and healthy on the same pid; pass 61 read HTTP 200 + degraded at 17:36Z. The same build and process therefore produced 200/healthy, 200/degraded and 503/degraded within ~50 minutes.
- Meaning for RELEASE-2026-11-16-002: the criterion leg `/health 200` is obtainable and unobtainable on one unchanged tree, so it is environment-coupled, not a product regression. This is the both-directions evidence that row's reshape decision needs. One audit event is appended to RELEASE-2026-11-16-002 this pass; no new row is filed.

## Other carried gates

- GitReins: no verdict binds tip `67671be1` (full-40-hex grep over `refs/gitreins/history` = 0 matches). Candidate-bound, task-scoped verdict `3ac6d2bc` binds `f11c4e33` with tier-1 PASS and overall tier-2 FAIL / needs_review under fix-verification caps — not a candidate-wide product verdict, disclosed and not credited. **RELEASE-2026-11-15-006**/INT-CI-103 class unchanged.
- Dogfood: newest `docs/dogfood/` battery is still `2026-11-26-231341-integration.md`; not bound to candidate or tip → **RELEASE-2026-11-15-005** stands.
- Mirror: `ghgitlab` main `21504179` vs authority `67671be1` → **149 behind / 0 ahead**, one-sided lag (was 147 at pass 61; the two intervening commits are this lane's own carriers). Expected manual sync per `docs/ops-scheduled-scripts.md`; not divergence, nothing to reconcile.
- Docs gate: `pnpm run docs:check` from the product root, exit **0** — self-test RED arms flagged 4 defect classes + version drift + 4 unresolvable citation forms + a CHANGELOG fence, every GREEN arm passed; 134 docs files before this artifact (135 with it).
- Board census from the file: **698 rows** = 602 complete + 65 pending + 15 in_progress + 16 blocked.
- Contention: `contention-census.sh` over the checkout found zero runner/builder/judge matches; the five Node processes holding the checkout as cwd are the `:3000` daemon family (started 2026-12-05/06/07), not contention. No wave manifest names a worktree (newest manifest `duckbrain-foreman-2026-12-09-05-25-07`, mtime 02:10).

## Decision and gate order (driver's own refusal order)

NO CUT. Blocking gates in the order the release path hits them:

1. **Publish channel absent** — registry 404, zero repository Actions secrets, and the workflow's npm step precedes Release creation, so a tag today orphans. RELEASE-2026-11-15-001, owner-gated.
2. **Release notes unprepped** — CHANGELOG `[1.2.0]` preamble stale and no Known-issues heading. RELEASE-2026-11-15-002.
3. Standing debts, not cut gates: deploy freshness RELEASE-2026-12-01-001, health coupling RELEASE-2026-11-16-002, v1.1.0 Release backfill RELEASE-2026-11-15-003, dogfood pedigree RELEASE-2026-11-15-005, CI flake RELEASE-2026-11-15-006 / INT-CI-106 / QA-DUCKBRAIN-033.

Authorization is not the blocker (standing minor authority, RELEASE-2026-10-26-001). No major bump is proposed: 0 breaking subjects and 0 breaking footers, and no owner confirmation is owed for v1.2.0.

## Side effects

No tag created, moved or deleted; no Release object; no package publication; no image build or push; no service restart or unit action; no product file touched; no row created or closed; one audit event appended to RELEASE-2026-11-16-002; wave budget 2 unused (verify-only, no worker dispatched). The pass-62 draft is committed by this pass and labeled as such.

## Planned writes (not yet claimed)

- Board carrier: rolling row RELEASE-2026-11-09-001 note append + structured `detail` refresh (candidate, tip, CI run, census, health, deploy, ledger key).
- Ledger: `/releases/duckbrain/duckbrain-releng-2026-12-09-18-19-35-pass63` in namespace `releases`, domain `event`, minted after both carriers push, with `candidate`, `tip`, `decision`, `pass` attributes.
- Delivery: report to the delivery thread after the ledger readback.
