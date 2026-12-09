# DuckBrain release-readiness pass 64 — NO CUT; carry at candidate f11c4e33, tip bad353f3 (tick duckbrain-releng-2026-12-09-18-39-48)

Decision: **NO CUT**. Verify-only lane: no tag, Release object, package publication, image build/push, or service action was performed. Measurements 18:39Z–18:45Z on 2026-12-09.

## Bindings

- Lens: release-readiness/cut-decision pass, not a delivery. Carrier sequence: this artifact first, board carrier second, ledger record third, delivery last. This document claims phase 1 only.
- Authority: `wojons/duckbrain`, `origin/main`; measured tip `bad353f3b6583108bd5c1b5e6d48314957040ef2` (HEAD == `origin/main`, fetch at 18:39Z no advance, `git status --porcelain` empty).
- Product candidate: `f11c4e33883f83a5eba3640e049f57ee530d7d65` — CARRIED (bound at pass 47's correction; still an ancestor of the tip; zero product-path movement since).
- Baseline tag: `v1.1.0`, peeled `b65ba2e475c106c815d2baab4291983863616e55` (annotated object `6def80e0f0ddfbed700819e25e99a08d7e0e58ca`); local peel == remote peel this pass (`git ls-remote --tags origin`).
- Prior certified pass: pass 63 (tick `duckbrain-releng-2026-12-09-18-19-35`), artifact `docs/release-evidence-2026-12-09-1819.md` at `f0ac528c570d7d2b8c26695373365044622fa05d`, board carrier `bad353f3`.
- Ledger family: namespace `releases`, domain `event`, keys `/releases/duckbrain/duckbrain-releng-<tick>[-passNN]`, partitions `namespaces/releases/event/2026-12/{0001,current}.jsonl`.

## Lineage — pass 64

- The immediate predecessor pass 63 landed its full carrier set (artifact `f0ac528c`, board carrier `bad353f3`, ledger key `/releases/duckbrain/duckbrain-releng-2026-12-09-18-19-35-pass63`), so the ordinal continues at **pass 64** with no orphan to adopt.
- Pass 62 (tick `duckbrain-releng-2026-12-09-17-50-27`) remains the known stranded fire; pass 63 landed its draft `docs/release-evidence-2026-12-09-1750.md` and said so. No further action is owed on it.
- Distinct fire, not a re-fire: no artifact, row note, carrier or ledger key names `duckbrain-releng-2026-12-09-18-39-48`; the only key under this tick id in any namespace is scheduler spawn bookkeeping.
- Cadence (carried, still worsening): **41** `/releases/duckbrain/` decision keys were already minted on 2026-12-09 before this pass (pass 41 → pass 63 plus unnumbered fires and six correction keys) against a lane the brief schedules daily (`cooldown_s = 86400` on both the projects row and the fleet mirror). Every fire since pass 47 ends in the same carried NO-CUT; the blocker set has not moved since 2026-11-15. Scheduler-owned admission surface — reported here and in the delivery, not filed as a product row.

## Product delta

`git diff --name-only f11c4e33 bad353f3` with the structural exclusion set (`:!.coding-hermes`, `:!releng`, `:!reports`, `:!docs/release-evidence-*`, `:!docs/evidence/*`) returns **0 paths**. The 2 commits since the pass-63-measured tip `67671be1` are that pass's own artifact and board carrier, both inside the excluded trees and outside the `package.json` ship list (`bin/duckbrain.js`, `claude/`, `dist/`).

Consequence: no fresh semver decision is owed. The pass-47 proposal stands — **minor v1.2.0**, 0 breaking markers.

## Census (re-derived at the tip, rc 0)

`v1.1.0^{commit}` (`b65ba2e4`) `..bad353f3`: **1,151 non-merge** commits (range total 1,222, of which 71 merges). feat 75, fix 107, perf 25, chore 319, docs 115, test 47, ci 5, revert 1, style 1; recognized conventional 695, non-conventional 60; `sum_check=1151` reconciled against `git rev-list --count --no-merges`. Breaking subjects 0, breaking footers 0. Material (feat+fix+perf) = 207.

The mechanical `bump_rule=minor` agrees with the product-path evidence but is not itself the decision: the product paths did not move this pass, so the bump is carried from pass 47, not re-invented.

## Hosted CI (exact SHA)

- Tip `bad353f3`: **GREEN** — run **48374467473**, workflow CI, `event=push` on `main` (gate 1 of `release.yml` requires exactly that), check-runs `test` success and `docker` success read live at the 40-character SHA.
- Predecessor `f0ac528c`: run 48364205702 success; `67671be1`: run 48364498710 success.
- Candidate `f11c4e33`: check-runs 2/2 success re-probed this pass (no hosted run is named at that SHA).
- Newest-20 window: **18 success / 2 failure**. Both reds are the same known arm — the README-19-R4 concurrent-search DuckDB FTS lock — at `a552614b` (run 48309245537, pass 56's docs-only carrier) and `b1be81e9` (run 48313291696, pass 57's carrier). Each of the 14 later CI runs sits on a tree with a **0-path** product diff against the candidate (verified per SHA: 2039b4b9, fd8687ef, b905e01f, c9e31340, aaf5ab42, 90f6b17e, bb4cc680, ec17d9cd, cc24d5ad, 21ae3aed, 84acee69, f2802f43, 67671be1, bad353f3), i.e. **2F/14P across 16 product-identical trees** — below the 7-failure escalation grade. The reds are already named in pending INT-CI-106 and the defect in QA-DUCKBRAIN-033, so this pass files no duplicate row and appends no event.

## Publish channel (decisive gate — unchanged)

- `npm view duckbrain` → **404** (registry has no package, probed 18:40Z).
- Repository Actions secrets: `total_count` **0**. Organization/environment credential scopes were **not** inspected; a zero repository count alone does not prove no applicable credential exists, so the claim is scoped to what was measured.
- `.github/workflows/release.yml`: publication to npm is step `Publish package to npm` (L75–L85, `NODE_AUTH_TOKEN` from `secrets.NPM_TOKEN`); the Release object is created later at `Create Release` (L103–L112). A v1.2.0 tag today therefore still publishes nothing and orphans the tag exactly as v1.1.0 did.
- Owner row: **RELEASE-2026-11-15-001** (P1, owner-gated, `deferred: true`). Authorization is NOT the blocker: the minor cut carries standing releng authority from **RELEASE-2026-10-26-001** (owner decision 2026-11-11, pending row).

## Version surfaces and release notes

- CONSISTENT: `package.json` 1.2.0; `package-lock.json` root `.version` and `.packages[""].version` 1.2.0; README badge 1.2.0 (`README.md:3`). The CLI banners read the package version at runtime (`src/cli/human.ts` `readVersion()`), so banner and manifest cannot diverge on this build.
- CHANGELOG `[1.2.0]` preamble (`CHANGELOG.md:7-13`, written 2026-11-03) still claims 397 commits / 379 non-merge / 28 feat / 35 fix / 4 perf against the measured 1,151 / 75 / 107 / 25, cites none of the newer shipped behaviour, and the file carries **no Known-issues heading** (`grep -i 'known issues'` → no hit). Row **RELEASE-2026-11-15-002** stands: notes refresh plus a mandatory Known-issues section at the cut commit.

## Release surface and tooling

- Remote tags: `v1.0.0` (object `769fe4ed` → commit `f985433d`) and `v1.1.0` (object `6def80e0` → commit `b65ba2e4`); no `v1.2.0`. Local peels match the remote.
- `gh release list` = **v1.0.0 only** (Latest, published 2026-09-21T20:05:43Z). v1.1.0 remains tag-only with no Release object → **RELEASE-2026-11-15-003** stands.
- Tooling inventory (re-read): `.github/workflows/release.yml` is the only publisher; no Makefile release target, no goreleaser file, no `scripts/release*`, no `release*` npm script at root. Workflows present: `ci.yml`, `perf-baseline.yml`, `recall-benchmark.yml`, `release.yml`. npm is the only channel, which is why the channel gate above is decisive.

## Deployed surface (`:3000`)

- Listener pid **176825**, started 2026-12-07 05:39:40 −0500 (10:39:40Z), uptime 201,672s at 18:41Z and 201,742s at 18:42Z — the same process across passes 57–64.
- `dist/bin/duckbrain.js` mtime 2026-12-09 13:07:24Z, **0** `src`/`bin` TypeScript files newer than it: build tree FRESH. The running process still executes the 2026-12-07 build; **12** product-path commits landed between the process start and the dist build (`git log --since=2026-12-07T10:39:40Z --until=2026-12-09T13:07:24Z -- src bin claude package.json .github`), so the process is STALE by 12. **RELEASE-2026-12-01-001** stands; the rebuild-then-restart pair is owed by that row, not by a release cut.

## Health payload — both directions again, on one build

- This pass, three samples, no restart, no rebuild: 18:40:54.074Z, 18:41:5xZ, 18:42:0xZ → **HTTP 200**, `status=healthy`, `embedding.healthy=true`, provider `openai` note `ok`, `deadline_exceeded=[]`, uptime 201,672 → 201,742s (same pid).
- Pass 63 read **HTTP 503 / degraded / embedding unhealthy** (embed probe over its 8000 ms health budget) at 18:22:53–18:25:26Z on this same pid; pass 62 read 200/healthy ~17:52–18:00Z; pass 61 read 200/degraded at 17:36Z.
- Meaning: one unchanged build and pid produce 200/healthy, 200/degraded and 503/degraded inside ~70 minutes. The `/health 200` criterion leg is environment-coupled, not a product regression. The both-directions evidence was already appended as audit event 9095 to **RELEASE-2026-11-16-002** by pass 63; this pass adds a fourth sample to the artifact only and appends **no** second event, because a duplicate event on an owned row is not new evidence.

## Other carried gates

- GitReins: no verdict binds tip `bad353f3` (full-40-hex grep over `refs/gitreins/history` = 0 matches). Candidate-bound, task-scoped verdict `3ac6d2bc` binds `f11c4e33` with tier-1 PASS and overall tier-2 FAIL / needs_review under fix-verification caps — not a candidate-wide product verdict, disclosed and not credited. **RELEASE-2026-11-15-006** / INT-CI-103 class unchanged.
- Dogfood: newest `docs/dogfood/` battery is still `2026-11-26-231341-integration.md`; not bound to candidate or tip → **RELEASE-2026-11-15-005** stands.
- Mirror: `ghgitlab` main `21504179` vs authority `bad353f3` → **151 behind / 0 ahead**, one-sided lag (148 at pass 62, 149 at pass 63; the two intervening commits are this lane's own carriers). Expected manual sync per `docs/ops-scheduled-scripts.md`; not divergence, nothing to reconcile.
- Docs gate: `pnpm run docs:check` from the product root, exit **0** — self-test RED arms flagged 4 defect classes + version drift + 4 unresolvable citation forms + a CHANGELOG fence, every GREEN arm passed; 135 docs files before this artifact (136 with it).
- Board census from the file: **698 rows** = 602 complete + 65 pending + 15 in_progress + 16 blocked (`wc -l` = 698).
- Contention: `contention-census.sh` over the checkout found **zero** runner/builder/judge matches; the cwd owners are the `:3000` daemon family (176825 plus 2293013/2323883/2324044/4189610 stdio servers). Newest wave manifest `duckbrain-foreman-2026-12-09-05-25-07` names no worktree.

## Decision and gate order (driver's own refusal order)

NO CUT. Blocking gates in the order the release path hits them:

1. **Publish channel absent** — registry 404, zero repository Actions secrets, and the workflow's npm step precedes Release creation, so a tag today orphans AFTER the tag is public. RELEASE-2026-11-15-001, owner-gated (not worker-executable).
2. **Release notes unprepped** — CHANGELOG `[1.2.0]` preamble stale and no Known-issues heading. RELEASE-2026-11-15-002.
3. Standing debts, not cut gates: deploy freshness RELEASE-2026-12-01-001, health coupling RELEASE-2026-11-16-002, v1.1.0 Release backfill RELEASE-2026-11-15-003, dogfood pedigree RELEASE-2026-11-15-005, CI flake RELEASE-2026-11-15-006 / INT-CI-106 / QA-DUCKBRAIN-033.

Authorization is not the blocker (standing minor authority, RELEASE-2026-10-26-001). No major bump is proposed: 0 breaking subjects and 0 breaking footers, and no owner confirmation is owed for v1.2.0.

## Side effects

No tag created, moved or deleted; no Release object; no package publication; no image build or push; no service restart or unit action; no product file touched; no row created or closed; no audit event appended; wave budget 2 unused (verify-only, no worker dispatched).

## Planned writes (not yet claimed)

- Board carrier: rolling row RELEASE-2026-11-09-001 note append + structured `detail` refresh (pass 64, candidate, tip, CI run, census count, health, deploy, ledger key).
- Ledger: `/releases/duckbrain/duckbrain-releng-2026-12-09-18-39-48-pass64` in namespace `releases`, domain `event`, minted after both carriers push.
- Delivery: report to `telegram:-1003310984808:118900` after the ledger readback.
