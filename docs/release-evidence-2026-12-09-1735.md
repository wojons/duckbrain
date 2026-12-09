# DuckBrain release-readiness pass 61 — NO CUT; carry at candidate f11c4e33, tip 84acee69 (tick duckbrain-releng-2026-12-09-17-35-16)

- Lane: duckbrain-releng (verify-only satellite). Measured 2026-12-09T17:35Z–17:42Z (`date -u` = `2026-12-09T17:38:09Z` at the last measurement). Lane worker model gpt-6.1-terra/openai-codex — no workers dispatched (verify-only; wave budget 2 unused).
- Product root: `/home/kara/duckbrain`. Authority remote `origin` = https://github.com/wojons/duckbrain.git (forge: wojons/duckbrain, GitHub). Mirror `ghgitlab` = git@gitlab.readydedis.com:coding-hermes/duckbrain-mirror.git. Default branch `main`.
- Lane workdir `/home/kara/.hermes/stand-in/releng-lane/duckbrain` carries `.coding-hermes/board` symlinked to `/home/kara/duckbrain/.coding-hermes/board` (verified: `readlink -f` resolves to the product board). Identity agrees, no correction owed.
- Carrier sequence: this artifact first, board carrier second, ledger record third, delivery last. This document claims phase 1 only.

## Lineage and ordinal

- Ledger family (established): namespace `releases`, domain `event`, keys `/releases/duckbrain/duckbrain-releng-<tick>[-passNN]`, partitions `namespaces/releases/event/2026-12/{0001,current}.jsonl`.
- Highest sibling before this pass, enumerated from the partition files (not memory): `/releases/duckbrain/duckbrain-releng-2026-12-09-16-53-44-pass60` → **this pass is ordinal 61**, minted as `/releases/duckbrain/duckbrain-releng-2026-12-09-17-35-16-pass61` after both carriers push.
- Distinct fire, not a re-fire: `git log -30 --format='%h %ad %s%n%b'` grepped for tick id `duckbrain-releng-2026-12-09-17-35-16` returned zero rows (rc 1) before this pass. No carrier anywhere in the checkout names this tick id.
- Cadence note (carried, worsening): twenty-two fires today (pass 41–pass 61 plus the 14:44 ledger-only fire) against a lane the brief schedules daily. Every fire since pass 47 ends in the same carried NO-CUT; the blocker set has not moved since 2026-11-15.

## Product identity and delta

- **Candidate unchanged**: `f11c4e33883f83a5eba3640e049f57ee530d7d65` (certified at pass 47's correction; carried by passes 48–61).
- Tip = `origin/main` = local `HEAD` = `84acee698a26c7afe16d43539aef37ab4febe92d`. Working tree clean (`git status --porcelain` = 0 lines); `origin/main` re-fetched at 17:38Z and unchanged.
- Product-path diff `f11c4e33..84acee69` with the structural exclusion set (`.coding-hermes`, `releng`, `reports`, `docs/release-evidence-*`, `docs/evidence/*`) = **0 paths**.
- Full delta = **16 paths**, all bookkeeping: `.coding-hermes/board/{tasks,events}.jsonl`, two `.coding-hermes/waves/*.json`, `docs/evidence/daemon-freshness-2026-12-09-ops-tick.json` (ops-lane freshness record, carrier `b905e01f`), and eleven `docs/release-evidence-2026-12-09-*.md` files (this lane's own evidence tree — a `docs/`-root file PREFIX excluded by that prefix pathspec, not by a `docs` directory exclusion).
- Ship-path oracle re-read this pass: `package.json` `files` = `["bin/duckbrain.js","claude/","dist/"]`; `git ls-files dist` is empty, so the shipped `dist/` is a build-time product, not a tracked tree. None of the residual paths is in the ship list; no `src/`, `bin/`, `claude/` or `package.json` path moved.
- Consequence: **no fresh decision owed**; the pass-47 census decision (minor v1.2.0) is carried, bound to the unchanged product tree.

## Census (re-derived this pass at the tip)

- Packaged helper (`coding-hermes-releng/scripts/conventional-commit-census.py`) over `b65ba2e475c106c815d2baab4291983863616e55..84acee698a26c7afe16d43539aef37ab4febe92d`, rc 0: **1147 non-merge**; feat 75, fix 107, perf 25 (material 207), chore 317, docs 113, test 47, ci 5, revert 1, style 1; recognized_conventional 691, other_conventional 396 (board 318, dogfood 22, ops 14, releng 10, evidence 7, qa 7, tables 5, pm 5), non_conventional 60; `sum_check=1147` = 1147.
- Delta vs pass 60's re-derivation (1145 at cc24d5ad) = exactly +2 bookkeeping commits (docs +1 = pass-60's artifact `docs/release-evidence-2026-12-09-1656.md`, chore +1 = pass-60's board carrier). Zero feat/fix/perf movement.
- Breaking markers: 0 subjects, 0 `BREAKING CHANGE` footers. **Semver candidate: minor v1.2.0** (unchanged). Minor is standing releng authority per RELEASE-2026-10-26-001 (owner ruling 2026-11-11); no major proposed, so no owner confirmation is owed for the bump itself. The helper's mechanical `bump_rule=minor` is not the decision here — the zero product-path delta is.

## CI truth (per exact SHA)

- **Tip GREEN: run 48355971925** at `84acee698a26c7afe16d43539aef37ab4febe92d` — `gh run list` → workflow `CI`, `completed/success`, created 16:59:26Z. Check-runs re-read at the exact 40-char SHA: `total_count` 2 — `test` success, `docker` success. This satisfies `release.yml` gate 1 (L34–L55), which requires a push-to-main CI run bound to the exact tagged SHA.
- **Tip's predecessor GREEN**: run 48355500633 at `21ae3aed` (pass-60 artifact carrier), success.
- **Candidate GREEN, re-probed this pass**: check-runs at `f11c4e33883f83a5eba3640e049f57ee530d7d65` return `total_count` 2 — `test` success, `docker` success.
- `gh run list --limit 20`: **18 success / 2 failure** in the window. Both reds are the SAME arm, `README-19-R4` concurrent search, and both are OLDER than this pass's tip:
  - run **48309245537** at `a552614b90175d4af47189b2864d9564377a1319` (pass-56 artifact carrier) — step `Run tests`, `duckdb Conflicting lock` on `default/.search/fts.duckdb`.
  - run **48313291696** at `b1be81e9d988eaf8fa6794e02d11bbc6ec641b9d` (pass-57 artifact carrier) — step `Run tests`, same arm, counters `Test Files 1 failed | 365 passed (366)`, `Tests 1 failed | 3107 passed (3108)`; failed test `8 concurrent processes × 3 searches each all exit 0 with the full hit set`.
- That arm **recovered on every subsequent product-identical tree**: 48309844284, 48310195725, 48312810358, 48313597933, 48316894288, 48340438914, 48341520136, 48351804145, 48352538010, 48355500633, 48355971925 → **2F/11P across 13 product-identical trees** (moved from pass 60's 2F/9P). Still below the 7-failure escalation grade. The reds are already named in pending **INT-CI-106** and the underlying defect in **QA-DUCKBRAIN-033** (P2, pending), so this pass files no duplicate and appends no event.

## Live `/health` payload flipped to degraded on an UNCHANGED process (new measurement this pass)

- Three samples between 17:36:02Z and 17:37:0xZ: HTTP status **200**, body `"status":"degraded"`, `embedding.healthy:false`, `embedding.provider:""`, providers[0] `openai` unhealthy with `timeout: the embed probe exceeded its 8000ms health budget (health-probe budget, NOT DUCKBRAIN_EMBEDDING_TIMEOUT_MS) — the provider may still be usable for real queries`; `keys_error: null`; `deadline_exceeded: []`; `uptime` 197805.00 → 197814.53.
- Same process throughout: listener `:3000` = pid **176825**, started 2026-12-07 05:39:40 −0500, elapsed 2-06:58:28 — identical to the pid and uptime pass 60 measured as **healthy** at 16:55:24Z (uptime 195343.56s).
- Attribution: no rebuild (`dist/bin/duckbrain.js` mtime unchanged 2026-12-09 08:07:24 −0500), no restart, no product change. **The payload flipped healthy → degraded within ~41 minutes on one unchanged process**, which is direct evidence for the environment-coupled thesis of **RELEASE-2026-11-16-002** (P2, pending).
- Correcting one premise of that row, measured this pass: the deploy acceptance leg `/health 200` **is obtainable right now** — the daemon answers HTTP 200 with the degraded body. The 2026-11-16 fire-3 reading (HTTP 503) did not reproduce across three samples. The gate is therefore payload-shaped, not status-code-shaped, at this instant.
- Owner unchanged: **RELEASE-2026-11-16-002**. One audit event appended this pass (recurrence + status-code correction); no new row filed, and the criterion is not relaxed by this lane.

## Fresh read-only gate run this pass

- `pnpm run docs:check` from the product root at the tip: **exit 0** — `docs-check: OK — README.md + CHANGELOG.md + 132 docs/*.md files: fences balanced, local links resolve, Node/pnpm claims match package.json, evidence citations resolve by symbol`; self-test reported RED arms flagged 4 defect classes + version drift + 4 unresolvable citation forms + a CHANGELOG fence, every GREEN arm passed. File count moved 131 → 132 because pass 60's own evidence file is now in `docs/`. Read-only; no tree mutation.

## Publish channel — ABSENT (owner-gated, decisive, unchanged)

- Re-probed live this pass: `npm view duckbrain` → **E404** (`'duckbrain@*' is not in this registry`); repo Actions secrets `total_count` **0** (pass 55 additionally established `gh api users/wojons` → `type: User`, so org- and environment-scoped stores are structurally unavailable).
- `release.yml` step order re-read this pass (116 lines): verify-CI (L34–L55) → setup-node (L57) → setup-pnpm (L62) → build CLI (L67–L71) → **publish package to npm (L75–L85, credential from `secrets.NPM_TOKEN`)** → notes from CHANGELOG (L87–L101) → Release creation (L103–L115, `--verify-tag` at L115). Publication precedes Release creation, so a `v1.2.0` tag today dies at the publication step **after** the tag is public and before the Release object exists — the v1.1.0 orphan pattern repeats.
- Release-tooling inventory re-read (recursive, excluding `node_modules`): `.github/workflows/{ci,perf-baseline,recall-benchmark,release}.yml`, `Dockerfile`, `Dockerfile.dev`, `docker-compose*.yml`. **No** `Makefile`, **no** `.goreleaser*`, **no** `scripts/release*`, **no** release npm script; `scripts/` holds bench/ops/qa helpers only. npm is the single publish channel; no registry is configured for an image push in the release workflow (the `docker` check-run only builds).
- Owned by pending **RELEASE-2026-11-15-001** (owner-gated). Not worker-executable: closing it requires the owner to provision a registry credential and authorize first publication to that channel.

## Tags, releases, version surfaces

- Remote tags re-read (`git ls-remote --tags origin`), unchanged: `v1.0.0` 769fe4ed → peel f985433d; `v1.1.0` 6def80e0 → peel b65ba2e4; both carry `^{}` peel refs, i.e. annotated. Baseline `b65ba2e4` is an ancestor of the tip (used as the census base). `v1.2.0` absent locally and remotely; no tag was created, moved or deleted by this pass.
- `gh release list --limit 10` → `v1.0.0` only (isLatest true, published 2026-09-21T20:05:43Z); **v1.1.0 remains tag-only, no Release object** → pending **RELEASE-2026-11-15-003** stands.
- Version surfaces re-verified this pass: `package.json` 1.2.0; `package-lock.json` `.version` and `.packages[""].version` both 1.2.0; README badge `version-1.2.0`. RELEASE-VERSION-001 stays complete.
- **CHANGELOG [1.2.0] preamble STALE, re-read** (`CHANGELOG.md:7-13`): claims 397 commits (379 non-merge; 28 feat, 35 fix, 4 perf; 67 material) plus post-prep 142/140/25, versus measured **1147 non-merge / 75 feat / 107 fix / 25 perf** at this tip. `CHANGELOG.md` contains no Known-issues heading at all (case-insensitive count → 0), while `release.yml` L87–L101 emits the CHANGELOG section verbatim into the Release body. Owned by pending **RELEASE-2026-11-15-002**; refresh plus the mandatory Known-issues section is owed at the cut commit.

## GitReins verdicts

- **Candidate-bound, task-scoped**: `.gitreins/history/2026-12-09/3ac6d2bc/verdict.json` re-read from `refs/gitreins/history` this pass — `commit` = `f11c4e33883f83a5eba3640e049f57ee530d7d65`, `passed` = false, `pass_class` = `judged`, `tier2_skipped` = false, task DBR-004. Tier 1 PASS (secrets, tests); tier 2 FAIL with two `unclassified`/not-fixed items (`vitest.integration.config.ts` line unresolvable to verify; `src/mcp/tools/recall.ts:459` region unchanged) → capped at needs_review. This is the INT-CI-103 evaluator-cap class. Disclosed, **not** credited as a candidate-wide product red, and not something a cut satisfies.
- **Tip-bound**: `git grep -c 84acee698a26c7afe16d43539aef37ab4febe92d refs/gitreins/history -- '*/verdict.json'` exited 1 with no output and no stderr — a successful search of a PRESENT store (`git ls-tree -r --name-only refs/gitreins/history | grep -c verdict.json` = **800**) that found no tip-bound verdict.
- Hosted CI remains the candidate-wide gate and is green at both the candidate and the tip.

## Dogfood

- Newest `docs/dogfood/` battery remains `2026-11-26-231341-integration.md`; newest `.coding-hermes/evidence/` dogfood record remains `dogfood-2026-11-30-fire5`. Neither is bound to candidate `f11c4e33` or this tip → pending **RELEASE-2026-11-15-005** stands.

## Deployed binary freshness — stale process, fresh build tree

- Listener `:3000` = pid **176825** (`ss -ltnp 'sport = :3000'` → `node`), started **2026-12-07 05:39:40 −0500** (10:39:40Z), elapsed 2-06:58:28 at probe time — still the same pid as passes 57–61.
- Live `/health` uptime 197805.00s matches the pid's elapsed time to the second, so the listener and the measured process are the same object (payload degraded — see the section above).
- Build tree remains FRESH: `dist/bin/duckbrain.js` mtime **2026-12-09 08:07:24 −0500 (13:07:24Z)**, `find src bin -name '*.ts' -newer dist/bin/duckbrain.js` = **0**.
- **The RUNNING service is stale**: pid 176825 still executes the 2026-12-07 build loaded at process start; **12 product commits have landed since that start** (`git rev-list --count --since=2026-12-07T10:39:40Z HEAD -- src bin package.json` = 12, unchanged — this pass's product delta is zero). The rebuild is a no-op; a service redeploy onto the current dist is what remains.
- Ownership unchanged: the surface is owned by pending **RELEASE-2026-12-01-001** (ops-lane event 9092, carrier `b905e01f`, evidence `docs/evidence/daemon-freshness-2026-12-09-ops-tick.json`). No second event is appended from this lane.

## Contention and write-side preflight

- `coding-hermes-releng/scripts/contention-census.sh` run against the checkout: **zero runner matches** (no vitest, `tsc`, build, gitreins guard, selftest or judge). Cwd owners are the `:3000` daemon (176825) and three node MCP stdio servers (2323883, 2324044, 4189610) — probe targets, not runner processes. Six further cwd hits (1546500–1546505) were the census's own helper tree and are gone on re-probe. Read-only measurement admissible.
- Write side: newest wave manifest `duckbrain-foreman-2026-12-09-05-25-07.json`, mtime **2026-12-09T07:10:34Z** (~10.5 h old), `base_sha` 607c6c13, `workers` empty and no `worktree` key → no active wave. This lane launched no build, test, judge, guard or worker (wave budget 2 unused).

## Mirror remote

- `ghgitlab` `main` = `21504179c4b7dd4aba81428a7ba89899508f63e5` (unchanged) vs `origin` `main` = `84acee69`: `git rev-list --left-right --count HEAD...ghgitlab/main` = **147 behind / 0 ahead** → one-sided lag (was 145 at pass 60; the two intervening commits are this lane's own pass-60 carriers), authority strictly ahead, zero mirror-only commits. Not divergence; nothing to reconcile or force. `docs/ops-scheduled-scripts.md:36` documents the mirror sync as manual / on-demand, so the lag is expected; no release-hygiene row filed.

## Board census and open blockers

- **Source of truth is the board FILE on `origin/main`** at `84acee69`: 698 rows = 602 complete + 65 pending + 15 in_progress + 16 blocked (identical to passes 59–60).
- Reader discrepancy (observation, not a board change, unchanged): `boardctl list --json` returns 697 rows (601 complete + 65 pending + 15 in_progress + 16 blocked) — one fewer complete row than the file carries. Recorded so a later pass does not read the difference as a census delta; no row is missing from the committed file.
- Open release-family rows re-read (all still pending): `RELEASE-2026-10-26-001` (canonical cut contract), `RELEASE-2026-11-01-001`, `RELEASE-2026-11-09-001` (rolling), `RELEASE-2026-11-15-001`, `-002`, `-003`, `-005`, `-006`, `RELEASE-2026-11-16-002`, `RELEASE-2026-12-01-001`.
- Rolling row binding before this pass: `commit_hash` = `f11c4e33883f83a5eba3640e049f57ee530d7d65` = certified candidate; `ci_result` GREEN; `guard_result` SKIP; `updated_at` 2026-12-09T16:58:28Z; `detail.artifact` = `docs/release-evidence-2026-12-09-1656.md`; `detail.pass` 60. No stale top-level pointer.

## Gate order and decision

- **NO CUT.** Mechanical blockers in the driver's own gate order, read from `.github/workflows/release.yml`:
  1. **Exact-SHA CI on main — SATISFIED** (run 48355971925 at the tip, test + docker success; candidate re-probed green).
  2. **Publish channel absent (owner-gated)** — RELEASE-2026-11-15-001. The publication step (L75–L85) precedes Release creation (L103–L115), so any tag today orphans.
  3. **Version-prep CHANGELOG refresh at the cut commit** — RELEASE-2026-11-15-002, plus the mandatory Known-issues section in the release notes.
- Authorization is **NOT** the blocker: minor v1.2.0 is standing releng authority per RELEASE-2026-10-26-001 (owner 2026-11-11).
- Standing debts carried (not publication gates): RELEASE-2026-11-15-003 (v1.1.0 backfill), -005 (dogfood pedigree), -006 (tip-CI coin-flip), RELEASE-2026-11-16-002 (health-payload coupling — new measurement appended this pass), RELEASE-2026-12-01-001 (deploy freshness), INT-CI-103, INT-CI-104, INT-CI-105, INT-CI-106, QA-DUCKBRAIN-033.
- Re-ordering unchanged from passes 47–60: the channel gate fires first, so a report leading with authorization or with the changelog buries the one blocker the owner alone can close.

## Side effects

- No tag created, moved or deleted; no Release object; no package publication; no image build or push; no systemd unit started or stopped; no product file touched. No new row filed. **One audit event** appended to RELEASE-2026-11-16-002 (health-payload recurrence + status-code correction). The one rolling row is refreshed. Wave budget 2 unused (verify-only lane).

## Receipts

- Artifact: this file, committed and pushed before the board carrier; its commit SHA and sha256 are bound into the rolling row's `detail`.
- Ledger: `/releases/duckbrain/duckbrain-releng-2026-12-09-17-35-16-pass61` (namespace `releases`, domain `event`), minted after both carriers push; readback against the partition file is the verification.
