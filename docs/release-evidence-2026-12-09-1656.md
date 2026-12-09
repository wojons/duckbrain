# DuckBrain release-readiness pass 60 — NO CUT; carry at candidate f11c4e33, tip cc24d5ad (tick duckbrain-releng-2026-12-09-16-53-44)

- Lane: duckbrain-releng (verify-only satellite). Measured 2026-12-09T16:54:59Z–16:56:23Z (`date -u` = `2026-12-09T16:56:23Z` at the last measurement). Lane worker model gpt-6.1-terra/openai-codex — no workers dispatched (verify-only; wave budget 2 unused).
- Product root: `/home/kara/duckbrain`. Authority remote `origin` = https://github.com/wojons/duckbrain.git (forge: wojons/duckbrain, GitHub). Mirror `ghgitlab` = git@gitlab.readydedis.com:coding-hermes/duckbrain-mirror.git. Default branch `main` (`git ls-remote --symref origin HEAD` → `ref: refs/heads/main`, `cc24d5ad`).
- Lane workdir `/home/kara/.hermes/stand-in/releng-lane/duckbrain` carries `.coding-hermes/board` symlinked to `/home/kara/duckbrain/.coding-hermes/board`; identity agrees, no correction owed.
- Carrier sequence: this artifact first, board carrier second, ledger record third, delivery last. This document claims phase 1 only.

## Lineage and ordinal

- Ledger family (established): namespace `releases`, keys `/releases/duckbrain/duckbrain-releng-<tick>[-passNN]`, partitions `namespaces/releases/event/2026-12/{0001,current}.jsonl`.
- Highest sibling before this pass, enumerated from the partition files (not memory): `/releases/duckbrain/duckbrain-releng-2026-12-09-16-32-01-pass59` → **this pass is ordinal 60**, minted as `/releases/duckbrain/duckbrain-releng-2026-12-09-16-53-44-pass60` after both carriers push.
- Distinct fire, not a re-fire: `git log -8 --format='%h %s%n%b' | grep -c 'duckbrain-releng-2026-12-09-16-53-44'` = **0**, and `git log --all --format='%h %s' | grep 16-53-44` = 0 rows. No carrier anywhere in the checkout names this tick id.
- Cadence note (carried, unchanged): twenty-one fires today (pass 41–pass 60 plus the 14:44 ledger-only fire) against a lane the brief schedules daily. Every fire since pass 47 has ended in the same carried NO-CUT. The blocker set has not moved since 2026-11-15.

## Product identity and delta

- **Candidate unchanged**: `f11c4e33883f83a5eba3640e049f57ee530d7d65` (certified at pass 47's correction; carried by passes 48–60).
- Tip = `origin/main` = local `HEAD` = `cc24d5add985b4eb9cfb5e2fd0ce0907999d68b2`. Working tree clean (`git status --porcelain` empty); `git rev-list --left-right --count HEAD...origin/main` = 0/0.
- Product-path diff `f11c4e33..cc24d5ad` with the structural exclusion set (`.coding-hermes`, `releng`, `reports`, `docs/release-evidence-*`, `docs/evidence/*`) = **0 paths** (empty output, rc 0).
- Full delta = **15 paths**, all bookkeeping: `.coding-hermes/board/{tasks,events}.jsonl`, two `.coding-hermes/waves/*.json`, `docs/evidence/daemon-freshness-2026-12-09-ops-tick.json` (ops-lane freshness record, carrier `b905e01f`), and ten `docs/release-evidence-2026-12-09-*.md` files (this lane's own evidence tree, a `docs/`-root file PREFIX excluded by that prefix pathspec — not by a `docs` directory exclusion).
- Ship-path oracle re-read this pass: `package.json` `files` = `["bin/duckbrain.js","claude/","dist/"]`; `git ls-files dist` is empty, so the shipped `dist/` is a build-time product, not a tracked tree. None of the residual paths is in the ship list, and no `src/`, `bin/`, `claude/` or `package.json` path moved.
- Consequence: **no fresh decision owed**; the pass-47 census decision (minor v1.2.0) is carried, bound to the unchanged product tree.

## Census (re-derived this pass at the tip)

- Packaged helper (`coding-hermes-releng/scripts/conventional-commit-census.py`) over `b65ba2e475c106c815d2baab4291983863616e55..cc24d5add985b4eb9cfb5e2fd0ce0907999d68b2`, rc 0: **1145 non-merge**; feat 75, fix 107, perf 25 (material 207), chore 316, docs 112, test 47, ci 5, revert 1, style 1; recognized_conventional 689, other_conventional 396 (board 318, dogfood 22, ops 14, releng 10, evidence 7, qa 7, tables 5, pm 5), non_conventional 60; `sum_check=1145` = 1145.
- Delta vs pass 59's re-derivation (1143 at bb4cc680) = exactly +2 bookkeeping commits (docs +1 = pass-59's artifact `docs/release-evidence-2026-12-09-1636.md`, chore +1 = pass-59's board carrier). Zero feat/fix/perf movement.
- Breaking markers: 0 subjects, 0 `BREAKING CHANGE` footers. **Semver candidate: minor v1.2.0** (unchanged). Minor is standing releng authority per RELEASE-2026-10-26-001 (owner ruling 2026-11-11); no major is proposed, so no owner confirmation is owed for the bump itself. The helper's mechanical `bump_rule=minor` is not the decision here — the zero product-path delta is.

## CI truth (per exact SHA)

- **Tip GREEN: run 48352538010** at `cc24d5add985b4eb9cfb5e2fd0ce0907999d68b2` — `gh run view` → `event=push`, `headBranch=main`, `conclusion=success`. Check-runs re-read at the exact 40-char SHA: `total_count` 2 — `test` success (started 16:43:01Z), `docker` success (started 16:47:22Z). This satisfies `release.yml` gate 1 (L34–L55), which requires a push-to-main CI run bound to the exact tagged SHA.
- **Tip's predecessor GREEN**: run 48351804145 at `ec17d9cd` (pass-59 artifact carrier), success.
- **Candidate GREEN, re-probed this pass**: check-runs at `f11c4e33883f83a5eba3640e049f57ee530d7d65` return `total_count` 2 — `test` success, `docker` success.
- `gh run list --limit 20`: **18 success / 2 failure** in the window. Both reds are the SAME arm, `README-19-R4` concurrent search, and both are OLDER than this pass's tip:
  - run **48309245537** at `a552614b90175d4af47189b2864d9564377a1319` (pass-56 docs-only artifact carrier) — step `Run tests`, `duckdb Conflicting lock` on `default/.search/fts.duckdb`.
  - run **48313291696** at `b1be81e9d988eaf8fa6794e02d11bbc6ec641b9d` (pass-57 docs-only artifact carrier) — step `Run tests`, same arm, counters `Test Files 1 failed | 365 passed (366)`, `Tests 1 failed | 3107 passed (3108)`; failed test `8 concurrent processes × 3 searches each all exit 0 with the full hit set`, cause `Could not set lock ... Conflicting lock is held`.
- That arm **recovered on every subsequent product-identical tree**: 48309844284 at `2039b4b9`, 48310195725 at `fd8687ef`, 48312810358 at `b905e01f`, 48313597933 at `c9e31340`, 48316894288 at `aaf5ab42`, 48340438914 at `90f6b17e`, 48341520136 at `bb4cc680`, 48351804145 at `ec17d9cd`, and 48352538010 at the tip `cc24d5ad`.
- Flake-arm tally for this arm: **2 failures / 9 passes across 11 product-identical trees** (moved from pass 59's 2F/7P). Still below the 7-failure escalation grade. The newest red's run id is already named in pending **INT-CI-106**, so this pass files no duplicate and appends no event; the underlying product defect remains owned by **QA-DUCKBRAIN-033** (P2, pending). No product change came from this lane.

## Fresh read-only gate run this pass

- `pnpm run docs:check` from the product root at the tip: **exit 0** — `docs-check: OK — README.md + CHANGELOG.md + 131 docs/*.md files: fences balanced, local links resolve, Node/pnpm claims match package.json, evidence citations resolve by symbol`; its self-test reported RED arms flagged 4 defect classes + version drift + 4 unresolvable citation forms + a CHANGELOG fence, every GREEN arm passed. Read-only; no tree mutation.

## Publish channel — ABSENT (owner-gated, decisive, unchanged)

- Re-probed live this pass: `npm view duckbrain` → **E404** (`'duckbrain@*' is not in this registry`); repo Actions secrets `total_count` **0** (pass 55 additionally established `gh api users/wojons` → `type: User`, so org- and environment-scoped stores are structurally unavailable).
- `release.yml` step order re-read this pass: verify-CI (L34–L55) → setup-node (L57) → setup-pnpm (L62) → build CLI (L67–L71) → **publish package to npm (L75–L85, credential from `secrets.NPM_TOKEN`)** → notes from CHANGELOG (L87–L101) → Release creation (L103–L115, `gh release create --verify-tag`). Publication precedes Release creation, so a `v1.2.0` tag today dies at the publication step **after** the tag is public and before the Release object exists — the v1.1.0 orphan pattern repeats.
- Owned by pending **RELEASE-2026-11-15-001** (owner-gated). Not worker-executable: closing it requires the owner to provision a registry credential and authorize first publication to that channel.

## Tags, releases, version surfaces

- Remote tags re-read (`git ls-remote --tags origin`), unchanged: `v1.0.0` 769fe4ed → peel f985433d; `v1.1.0` 6def80e0 → peel b65ba2e4; both carry `^{}` peel refs, i.e. annotated. Baseline `b65ba2e4` is an ancestor of the tip (used as the census base). `v1.2.0` absent locally and remotely; no tag was created, moved or deleted by this pass.
- `gh release list --limit 10` → `v1.0.0` only (isLatest true, published 2026-09-21T20:05:43Z); **v1.1.0 remains tag-only, no Release object** → pending **RELEASE-2026-11-15-003** stands.
- Version surfaces re-verified this pass: `package.json` 1.2.0; `package-lock.json` `.version` and `.packages[""].version` both 1.2.0; README badge `version-1.2.0`. RELEASE-VERSION-001 stays complete.
- **CHANGELOG [1.2.0] preamble STALE, re-read** (`CHANGELOG.md:7-13`): claims 397 commits (379 non-merge; 28 feat, 35 fix, 4 perf; 67 material) plus post-prep 142/140/25, versus measured **1145 non-merge / 75 feat / 107 fix / 25 perf** at this tip. `CHANGELOG.md` contains no Known-issues heading at all (case-insensitive count → 0), while `release.yml` L87–L101 emits the CHANGELOG section verbatim into the Release body. Owned by pending **RELEASE-2026-11-15-002**; refresh plus the mandatory Known-issues section is owed at the cut commit.

## GitReins verdicts

- **Candidate-bound, task-scoped**: `.gitreins/history/2026-12-09/3ac6d2bc/verdict.json` re-read from `refs/gitreins/history` this pass — `commit` = `f11c4e33883f83a5eba3640e049f57ee530d7d65`, `passed` = false, `pass_class` = `judged`, `tier2_skipped` = false, task DBR-004. Tier 1 PASS (secrets, tests); tier 2 FAIL with two `unclassified`/not-fixed items (`vitest.integration.config.ts` line unresolvable to verify; `src/mcp/tools/recall.ts:459` region unchanged) → capped at needs_review. This is the INT-CI-103 evaluator-cap class. Disclosed, **not** credited as a candidate-wide product red, and not something a cut satisfies.
- **Tip-bound**: `git grep -c cc24d5add985b4eb9cfb5e2fd0ce0907999d68b2 refs/gitreins/history -- '*/verdict.json'` exited 1 with no output and no stderr — a successful search of a PRESENT store (`git ls-tree -r --name-only refs/gitreins/history | grep -c verdict.json` = **800**) that found no tip-bound verdict.
- Hosted CI remains the candidate-wide gate and is green at both the candidate and the tip.

## Dogfood

- Newest `docs/dogfood/` battery remains `2026-11-26-231341-integration.md` (re-listed this pass); newest `.coding-hermes/evidence/` dogfood record remains `dogfood-2026-11-30-fire5`. Neither is bound to candidate `f11c4e33` or this tip → pending **RELEASE-2026-11-15-005** stands.

## Deployed binary freshness — unchanged from pass 59, restart still owed

- Listener `:3000` = pid **176825** (`ss -ltnp 'sport = :3000'` → `node`), started **2026-12-07 05:39:40 −0500** (10:39:40Z), elapsed 2-06:15:43 at probe time — still the same pid as passes 57–59.
- Live `/health` at 16:55:24Z: `status healthy`, `uptime` 195343.56s — matching the pid's elapsed time to the second, so the listener and the measured process are the same object. Provider leg healthy (`qwen/qwen3-embedding-8b`, openai provider ok); `deadline_exceeded` empty; `keys_error` null.
- Build tree remains FRESH: `dist/bin/duckbrain.js` mtime **2026-12-09 08:07:24 −0500 (13:07:24Z)**, `find src bin -name '*.ts' -newer dist/bin/duckbrain.js` = **0**.
- **The RUNNING service is stale**: pid 176825 still executes the 2026-12-07 build loaded at process start; **12 product commits have landed since that start** (`git rev-list --count --since=2026-12-07T10:39:40Z HEAD -- src bin package.json` = 12, unchanged — this pass's product delta is zero). Consequence: the rebuild is a no-op; a service redeploy onto the current dist is what remains.
- Ownership unchanged: the surface is owned by pending **RELEASE-2026-12-01-001** (ops-lane event 9092, carrier `b905e01f`, evidence `docs/evidence/daemon-freshness-2026-12-09-ops-tick.json`). No second event is appended from this lane.

## Contention and write-side preflight

- `coding-hermes-releng/scripts/contention-census.sh` run against the checkout: **zero runner matches** (no vitest, `tsc`, build, gitreins guard, selftest or judge). Cwd owners are the `:3000` daemon (176825) and three node MCP stdio servers (2323883, 2324044, 4189610) — probe targets, not runner processes. Seven further cwd hits (1094659 `sleep` plus 1146892–1146897) were confirmed GONE on re-probe: vanished transient helpers of the census itself. Read-only measurement admissible.
- Write side: newest wave manifest `duckbrain-foreman-2026-12-09-05-25-07.json`, mtime **2026-12-09T07:10:34Z** (~9.8 h old), `base_sha` 607c6c13, `workers` empty and no `worktree` key → no active wave. The only nonterminal row with an `updated_at` later than 13:46:49Z (INT-CI-106) is the rolling row itself (16:41:30Z, pass 59's refresh); no new blocker row appeared. This lane launched no build, test, judge, guard or worker (wave budget 2 unused).

## Mirror remote

- `ghgitlab` `main` = `21504179c4b7dd4aba81428a7ba89899508f63e5` (unchanged) vs `origin` `main` = `cc24d5ad`: `git rev-list --left-right --count HEAD...ghgitlab/main` = **145 behind / 0 ahead** → one-sided lag (was 143 behind at pass 59; the two intervening commits are this lane's own pass-59 carriers), authority strictly ahead, zero mirror-only commits. Not divergence; nothing to reconcile or force. `docs/ops-scheduled-scripts.md:36` documents the mirror sync as manual / on-demand, so the lag is expected; no release-hygiene row filed.

## Board census and open blockers

- **Source of truth is the board FILE on `origin/main`** at `cc24d5ad`: 698 rows = 602 complete + 65 pending + 15 in_progress + 16 blocked (identical to pass 59's reading at `bb4cc680`).
- Reader discrepancy (observation, not a board change): `boardctl list --json` returns 697 rows (601 complete + 65 pending + 15 in_progress + 16 blocked) — one fewer complete row than the file carries. Recorded so a later pass does not read the difference as a census delta; no row is missing from the committed file.
- Open release-family rows re-read (all still pending): `RELEASE-2026-10-26-001` (canonical cut contract), `RELEASE-2026-11-01-001`, `RELEASE-2026-11-09-001` (rolling), `RELEASE-2026-11-15-001`, `-002`, `-003`, `-005`, `-006`, `RELEASE-2026-11-16-002`, `RELEASE-2026-12-01-001`.
- Rolling row binding before this pass: `commit_hash` = `f11c4e33883f83a5eba3640e049f57ee530d7d65` = certified candidate; `ci_result` GREEN; `guard_result` SKIP; `updated_at` 2026-12-09T16:41:30Z; `detail.artifact` = `docs/release-evidence-2026-12-09-1636.md`; `detail.pass` 59. No stale top-level pointer.

## Gate order and decision

- **NO CUT.** Mechanical blockers in the driver's own gate order, read from `.github/workflows/release.yml` (re-read in full this pass):
  1. **Publish channel absent (owner-gated)** — RELEASE-2026-11-15-001. The publication step (L75–L85) precedes Release creation (L103–L115), so any tag today orphans.
  2. **Version-prep CHANGELOG refresh at the cut commit** — RELEASE-2026-11-15-002, plus the mandatory Known-issues section in the release notes.
- Authorization is **NOT** the blocker: minor v1.2.0 is standing releng authority per RELEASE-2026-10-26-001 (owner 2026-11-11).
- Standing debts carried (not publication gates): RELEASE-2026-11-15-003 (v1.1.0 backfill), -005 (dogfood pedigree), -006 (tip-CI coin-flip), RELEASE-2026-11-16-002 (deploy-gate environment coupling), RELEASE-2026-12-01-001 (deploy freshness), INT-CI-103, INT-CI-104, INT-CI-105, INT-CI-106, QA-DUCKBRAIN-033.
- Re-ordering unchanged from passes 47–59: the channel gate fires first, so a report leading with authorization or with the changelog buries the one blocker the owner alone can close.

## Side effects

- No tag created, moved or deleted; no Release object; no package publication; no image build or push; no systemd unit started or stopped; no product file touched. No new rows filed and no audit event appended — every re-measured finding tracks an existing open row. The one rolling row is refreshed. Wave budget 2 unused (verify-only lane).

## Receipts

- Artifact: this file, committed and pushed before the board carrier; its commit SHA and sha256 are bound into the rolling row's `detail`.
- Ledger: `/releases/duckbrain/duckbrain-releng-2026-12-09-16-53-44-pass60` (namespace `releases`, domain `event`), minted after both carriers push; readback against the partition file is the verification.
