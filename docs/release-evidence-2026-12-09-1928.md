# DuckBrain release-readiness pass 66 — NO CUT; carry at candidate f11c4e33, tip 9c0fd13 (tick duckbrain-releng-2026-12-09-19-28-30)

Decision: **NO CUT**. Verify-only lane: no tag, Release object, package publication, image build/push, or service action was performed. Measurements 19:28Z–19:33Z on 2026-12-09.

## Bindings

- Lens: release-readiness/cut-decision pass, not a delivery. Carrier sequence: this artifact first, board carrier second, ledger record third, delivery last. This document claims phase 1 only.
- Authority: `wojons/duckbrain`, `origin/main`; measured tip `9c0fd13866dcb679dff8e4bf8570ea2a288e759e` (HEAD == `origin/main`, `git fetch --no-tags origin main` at 19:28Z exited 0 with no advance, `git status --porcelain` empty).
- Product candidate: `f11c4e33883f83a5eba3640e049f57ee530d7d65` — CARRIED (bound at pass 47's correction; still an ancestor of the tip; zero product-path movement since).
- Baseline tag: `v1.1.0`, peeled `b65ba2e475c106c815d2baab4291983863616e55` (annotated object `6def80e0f0ddfbed700819e25e99a08d7e0e58ca`); local peel == remote peel this pass (`git ls-remote --tags origin`, object/peel pairs `769fe4ed`→`f985433d` and `6def80e0`→`b65ba2e4`).
- Prior certified pass: pass 65 (tick `duckbrain-releng-2026-12-09-19-03-30`), artifact `docs/release-evidence-2026-12-09-1908.md` at `5d2e0755b5c4a22066fd5f403acfca897ab183ce`, board carrier `9c0fd138`.
- Ledger family: namespace `releases`, domain `event`, keys `/releases/duckbrain/duckbrain-releng-<tick>[-passNN]`, partitions `namespaces/releases/event/2026-12/{0001,current}.jsonl`.

## Lineage — pass 66

- The immediate predecessor pass 65 landed its full carrier set (artifact `5d2e0755`, board carrier `9c0fd138`, ledger keys `…-19-03-30-pass65` and `…-pass65/delivery`), so the ordinal continues at **pass 66** with no orphan to adopt.
- Distinct fire, not a re-fire: no artifact, row note, carrier or ledger key names `duckbrain-releng-2026-12-09-19-28-30`; the newest key under any `duckbrain-releng-2026-12-09` stem is pass 65's (19:14:41Z decision, 19:24:00Z delivery).
- Cadence (carried, still worsening): **45** `/releases/duckbrain/` keys were already minted on 2026-12-09 before this pass (pass 41 → pass 65 plus unnumbered fires and correction/delivery keys) against a lane the brief schedules daily (`cooldown_s = 86400`). Every fire since pass 47 ends in the same carried NO-CUT; the blocker set has not moved since 2026-11-15. Scheduler-owned admission surface — reported here and in the delivery, not filed as a product row.

## Product delta

`git diff --name-only f11c4e33 9c0fd13 -- . ':!releng' ':!.coding-hermes' ':!reports' ':!docs/release-evidence-*' ':!docs/evidence/*'` returns **0 paths** (exit 0). Unfiltered, the candidate..tip delta is 21 paths.

The 4 commits since pass 64's measured tip `bad353f3` are all bookkeeping: `69295681` (pass 64 artifact), `b76127f1` (pass 64 board carrier), `5d2e0755` (pass 65 artifact), `9c0fd138` (pass 65 board carrier). The single path that survives the four `releng`/board exclusions alone is `docs/evidence/daemon-freshness-2026-12-09-ops-tick.json`, an ops-lane freshness record; it is excluded by the `docs/evidence/*` evidence-tree pathspec and is outside the `package.json` ship list (`bin/duckbrain.js`, `claude/`, `dist/`), so it cannot reach a published artifact.

Consequence: no fresh semver decision is owed. The pass-47 proposal stands — **minor v1.2.0**, 0 breaking markers.

## Census (re-derived at the current tip, not carried)

Helper: `coding-hermes-releng/scripts/conventional-commit-census.py`, repo root `/home/kara/duckbrain`, base `b65ba2e475c106c815d2baab4291983863616e55` (peeled `v1.1.0`), tip `9c0fd13866dcb679dff8e4bf8570ea2a288e759e`, exit 0.

- Range total **1,226** commits, of which **71** merges → **1,155 non-merge** (`non_merge_total=1155`, `sum_check=1155`).
- feat **75**, fix **107**, perf **25**, chore **321**, docs **117**, test **47**, ci **5**, revert **1**, style **1**; recognized conventional **699**, other-conventional **396**, non-conventional **60**.
- Breaking subjects **0**, breaking footers **0**. Helper `bump_rule=minor`; material (feat+fix+perf) = **207**.
- Delta vs pass 65's carried endpoint `bad353f3` (1,151 non-merge): **+4**, exactly the four bookkeeping carriers named above; zero category movement in feat/fix/perf.

## Hosted CI (exact SHA)

- Tip `9c0fd13`: **GREEN** — run **48383334927**, workflow CI, `event=push` on `main`, created 19:13:38Z; `gh api repos/wojons/duckbrain/commits/<40-hex>/check-runs` read live: `test` completed/success, `docker` completed/success (`total_count` 2).
- Predecessor `5d2e0755`: run 48383046598 success. `b76127f1`: run 48377870395 success. `69295681`: run 48377400687 success.
- Newest-20 window: **18 success / 2 failure**. Both reds are the same known arm — README-19-R4 concurrent-search DuckDB FTS lock — at `b1be81e9` (run 48313291696, pass 57's carrier; failing job `test`, failing step `Run tests`, job `docker` skipped) and `a552614b` (run 48309245537). Both sit on trees with a 0-path product diff against the candidate, both are already named in pending INT-CI-106 and QA-DUCKBRAIN-033, and this pass files no duplicate row and appends no event. The tally is unchanged from pass 65 (same two runs; the two new runs are successes).

## Publish channel (decisive gate — unchanged)

- `npm view duckbrain version` → **404 Not Found** (`'duckbrain@*' is not in this registry`), probed 19:29Z. The shell pipeline's exit status through `head` is not the npm status; the 404 body is the receipt.
- Repository Actions secrets: `total_count` **0**. Organization/environment credential scopes were **not** inspected; a zero repository count alone does not prove no applicable credential exists, so the claim is scoped to what was measured.
- `.github/workflows/release.yml` (carried — product path unchanged since the candidate): publication to npm is the step at L75–L85 (`NODE_AUTH_TOKEN` from `secrets.NPM_TOKEN`); the Release object is created later at L103–L112. A v1.2.0 tag today therefore still publishes nothing and orphans the tag exactly as v1.1.0 did.
- Owner row: **RELEASE-2026-11-15-001** (P1, owner-gated, `deferred: true`). Authorization is NOT the blocker: the minor cut carries standing releng authority from **RELEASE-2026-10-26-001** (owner decision 2026-11-11, pending row).

## Version surfaces and release notes

- `package.json` version read fresh this pass: **1.2.0**; `package-lock.json` root and `packages[""]` both **1.2.0**. README badge and the runtime `readVersion()` banner behaviour are carried from pass 65 (product tree byte-identical). CONSISTENT.
- CHANGELOG re-read this pass: `[1.2.0]` preamble (`CHANGELOG.md:7-13`, written 2026-11-03) still claims 397 commits / 379 non-merge / 28 feat / 35 fix / 4 perf against the measured 1,155 / 75 / 107 / 25, cites none of the newer shipped behaviour, and the file carries **no Known-issues heading** (`grep -ic 'known issues' CHANGELOG.md` → 0, exit 1). Row **RELEASE-2026-11-15-002** stands: notes refresh plus a mandatory Known-issues section at the cut commit.

## Release surface and tooling

- Remote tags (fresh `ls-remote`): `v1.0.0` (object `769fe4ed` → commit `f985433d`) and `v1.1.0` (object `6def80e0` → commit `b65ba2e4`); no `v1.2.0`. Local peels match the remote.
- `gh release list` = **v1.0.0 only** (Latest, published 2026-09-21T20:05:43Z). v1.1.0 remains tag-only with no Release object → **RELEASE-2026-11-15-003** stands.
- Tooling inventory: `.github/workflows/release.yml` is the only publisher; no Makefile release target, no goreleaser file, no `scripts/release*`, no `release*` npm script at root. Carried (no product-path movement); npm is the only channel, which is why the channel gate above is decisive.

## Deployed surface (`:3000`)

- Listener pid **176825** (`node`), started 2026-12-07 05:39:40 −0500 (10:39:40Z); health payload uptime 204,676s at 19:30:57Z — the same process across passes 57–66.
- `dist/bin/duckbrain.js` mtime 2026-12-09 13:07:24Z, **0** `src`/`bin` TypeScript files newer than it: build tree FRESH. The running process still executes the 2026-12-07 build; **12** product-path commits landed between the process start and the dist build (`git log --since=2026-12-07T10:39:40Z --until=2026-12-09T13:07:24Z --oneline -- src bin claude package.json .github`), so the process is STALE by 12. **RELEASE-2026-12-01-001** stands; the rebuild-then-restart pair is owed by that row, not by a release cut.

## Health payload

- One sample this pass, no restart, no rebuild: 19:30:57Z → **HTTP 200**, `status=healthy`, `embedding.healthy=true`, `deadline_exceeded=[]`, on pid 176825.
- The both-directions evidence stands from pass 63 (HTTP 503 / degraded / embedding unhealthy at 18:22:53–18:25:26Z; 200/degraded at 17:36Z) on this same pid and build, already appended as audit event 9095 to **RELEASE-2026-11-16-002**. This pass adds a sample to the artifact only and appends **no** second event, because a duplicate event on an owned row is not new evidence.

## Other carried gates

- GitReins: no verdict binds tip `9c0fd13` — full-40-hex grep over `refs/gitreins/history` with the `*/verdict.json` pathspec returned exit 1 (no match) after a proven inventory of **2,892** paths / **800** verdict files; the same grep for the candidate's full SHA returned 1 hit as positive control. Candidate-bound, task-scoped verdict `3ac6d2bc` binds `f11c4e33` with tier-1 PASS and overall tier-2 FAIL / needs_review under fix-verification caps — not a candidate-wide product verdict, disclosed and not credited. **RELEASE-2026-11-15-006** / INT-CI-103 class unchanged.
- Dogfood: newest `docs/dogfood/` battery is still `2026-11-26-231341-integration.md`; not bound to candidate or tip → **RELEASE-2026-11-15-005** stands.
- Mirror: `ghgitlab` main vs authority `9c0fd13` → **155 behind / 0 ahead** (`git rev-list --left-right --count ghgitlab/main...origin/main`; 153 at pass 65). One-sided lag, authority strictly ahead, expected manual sync per `docs/ops-scheduled-scripts.md`; not divergence, nothing to reconcile.
- Board census from the file: **698 rows** = 602 complete + 65 pending + 15 in_progress + 16 blocked (`wc -l` = 698).
- Docs gate: `pnpm run docs:check` from the product root, exit **0**, run twice — at 19:32Z over the tree as found (137 docs/*.md) and at 19:34Z over this artifact included (138 docs/*.md): "docs-check: OK — README.md + CHANGELOG.md + **137** docs/*.md files: fences balanced, local links resolve, Node/pnpm claims match package.json, evidence citations resolve by symbol"; self-test RED arms flagged 4 defect classes + version drift + 4 unresolvable citation forms + a CHANGELOG fence, every GREEN arm passed.
- Contention: `contention-census.sh` over the checkout found **zero** runner matches naming the checkout. cwd owners are the `:3000` daemon family (176825 plus stdio node servers 2324044 / 4189610), one long-lived bash shell parked in `namespaces/warpfs/event/2026-12`, and a set of transient PIDs that had already exited by the time of attribution. Newest wave manifest `duckbrain-foreman-2026-12-09-05-25-07` (mtime 02:10:34, `base_sha` `607c6c13`) names no worktree. No competing run launched.

## Decision and gate order (driver's own refusal order)

NO CUT. Blocking gates in the order the release path hits them:

1. **Publish channel absent** — registry 404, zero repository Actions secrets, and the workflow's npm step precedes Release creation, so a tag today orphans AFTER the tag is public. RELEASE-2026-11-15-001, owner-gated (not worker-executable).
2. **Release notes unprepped** — CHANGELOG `[1.2.0]` preamble stale and no Known-issues heading. RELEASE-2026-11-15-002.
3. Standing debts, not cut gates: deploy freshness RELEASE-2026-12-01-001, health coupling RELEASE-2026-11-16-002, v1.1.0 Release backfill RELEASE-2026-11-15-003, dogfood pedigree RELEASE-2026-11-15-005, CI flake RELEASE-2026-11-15-006 / INT-CI-106 / QA-DUCKBRAIN-033.

Authorization is not the blocker (standing minor authority, RELEASE-2026-10-26-001). No major bump is proposed: 0 breaking subjects and 0 breaking footers, and no owner confirmation is owed for v1.2.0.

## Side effects

No tag created, moved or deleted; no Release object; no package publication; no image build or push; no service restart or unit action; no product file touched; no row created or closed; no audit event appended; wave budget 2 unused (verify-only, no worker dispatched).

## Planned writes (not yet claimed)

- Board carrier: rolling row RELEASE-2026-11-09-001 note append + structured `detail` refresh (pass 66, candidate, tip, CI run, census, health, deploy, ledger key).
- Ledger: `/releases/duckbrain/duckbrain-releng-2026-12-09-19-28-30-pass66` in namespace `releases`, domain `event`, minted after both carriers push.
- Delivery: report to `telegram:-1003310984808:118900` after the ledger readback.
