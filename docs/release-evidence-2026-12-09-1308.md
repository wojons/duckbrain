# DuckBrain release-readiness pass 56 — NO CUT; carry at candidate f11c4e33, tip 4161d5a3 (tick duckbrain-releng-2026-12-09-13-00-55)

- Lane: duckbrain-releng (verify-only satellite). Measured 2026-12-09T13:03Z–13:09Z (`date -u` = `2026-12-09T13:08:38Z` at the last measurement). Lane worker model gpt-6.1-terra/openai-codex — no workers dispatched (verify-only; wave budget 2 unused).
- Product root: `/home/kara/duckbrain`. Authority remote `origin` = https://github.com/wojons/duckbrain.git (forge: wojons/duckbrain, GitHub). Mirror `ghgitlab` = git@gitlab.readydedis.com:coding-hermes/duckbrain-mirror.git. Default branch `main` (`git ls-remote --symref origin HEAD` → `refs/heads/main`).
- Lane workdir `/home/kara/.hermes/stand-in/releng-lane/duckbrain/.coding-hermes/board` resolves to the product board `/home/kara/duckbrain/.coding-hermes/board` — no identity correction owed.
- Carrier sequence: this artifact first, rolling-row board carrier second, ledger record last, delivery after. This document claims phase 1 only.

## Lineage and ordinal

- Ledger family: namespace `releases`, keys `/releases/duckbrain/duckbrain-releng-<tick>[-passNN]`, partitions `namespaces/releases/event/2026-12/0001.jsonl` + `current.jsonl`.
- Enumerated from the storage path this pass (`rg -o` over both partition files): highest numbered sibling is `/releases/duckbrain/duckbrain-releng-2026-12-09-12-43-30-pass55` → **this pass is ordinal 56**, minted as `/releases/duckbrain/duckbrain-releng-2026-12-09-13-00-55-pass56` after both carriers push.
- Distinct fire, not a re-fire: `rg -c 'duckbrain-releng-2026-12-09-13-00-55'` over the partition returns no match. Pass 55's carriers landed at 12:47:40Z (`17b0e07d`) and 12:48:25Z (`4161d5a3`); this tick minted at 13:00:55Z, ~12 minutes later.
- Cadence note: seventeen fires today (pass41–pass56) at roughly 15–60 minute spacing against a lane the brief schedules daily. Every fire since pass 47 has ended in the same carried NO-CUT; the blocker set has not moved since 2026-11-15.

## Product identity and delta

- **Candidate unchanged**: `f11c4e33883f83a5eba3640e049f57ee530d7d65` (certified at pass 47's correction; carried by passes 48–56).
- Tip = `origin/main` = local `HEAD` = `4161d5a32b1c5a5df399230a1e5affb9cb545176` (pass 55's board carrier); `git rev-list --left-right --count v1.1.0...HEAD` = `0 1205`; working tree clean (`git status --porcelain` empty); `ls-remote --symref origin HEAD` returns `4161d5a3`.
- Product-path diff `f11c4e33..4161d5a3` with the structural exclusion set (`:!releng`, `:!.coding-hermes`, `:!reports`, `:!docs/release-evidence-*`) = **0 paths** (empty output, rc 0).
- Full delta = 10 paths, all bookkeeping: `.coding-hermes/board/{tasks,events}.jsonl`, two `.coding-hermes/waves/*.json` manifests (`duckbrain-foreman-2026-12-08-19-51-57.json`, `duckbrain-foreman-2026-12-09-05-25-07.json`), and six `docs/release-evidence-2026-12-09-{1023,1126,1147,1158,1226,1243}.md` files.
- Ship-path oracle re-read: `package.json` `files` = `["bin/duckbrain.js","claude/","dist/"]`. No `src/`, `bin/` or `dist/` path moved; the residual paths are board state and this lane's own evidence docs at the `docs/` root, absent from the ship list.
- Consequence: **no fresh decision owed**; the pass-47 census is carried, bound to the unchanged product tree.

## Census

- **Carried at the candidate** (`v1.1.0^{commit}(b65ba2e4)..f11c4e33`): 1119 non-merge over 1190 total; feat 75, fix 107, perf 25 (material 207), test 47, docs 101, chore 301, ci 5, revert 1, style 1.
- **Re-derived tip-inclusive this pass** (`v1.1.0^{commit}..4161d5a3`, packaged census helper, rc 0): **1134 non-merge**; feat 75, fix 107, perf 25, chore 310, docs 107, test 47, ci 5, revert 1, style 1; recognized_conventional 678, other_conventional 396, non_conventional 60; `sum_check=1134` = 1134. Delta vs pass 55's re-derivation = exactly +2 commits (chore +1 = 17b0e07d's carrier-adjacent bookkeeping, docs +1 = the pass-55 artifact), zero feat/fix/perf movement. `rev-list --count v1.1.0..HEAD` = 1205 including merges.
- **Semver candidate: minor v1.2.0** (unchanged). Breaking subjects 0, BREAKING CHANGE footers 0. Minor is standing releng authority per RELEASE-2026-10-26-001 (owner ruling 2026-11-11); no major is proposed, so no owner confirmation is owed for the bump itself.

## CI truth (per exact SHA)

- **Candidate GREEN: run 48248608242** at `f11c4e33` — still in the newest-20 window, conclusion success.
- **Tip GREEN: run 48305439662** at `4161d5a32b1c5a5df399230a1e5affb9cb545176` (push, created 2026-12-09T12:48:29Z, completed success) — check-runs re-read at the exact 40-char SHA: `total_count` 2, `docker` success, `test` success.
- `gh run list --limit 20`: **20 of 20 success** — no red inside the window this pass. The single red carried since pass 55 (run 48243644625 at `6770351d`, ENOTEMPTY teardown in `src/cli/http-mcp-dfmcphttp001.test.ts`, product-identical tree) has aged out of the 20-run window and remains owned by pending `INT-CI-105`; it is not a new finding.
- `release.yml` gate 1 ("Verify the tagged commit passed CI on main", L34–L55) is satiable at this tip.

## Publish channel — ABSENT (owner-gated, decisive, unchanged)

- Re-probed live this pass: `npm view duckbrain` → `E404 Not Found` (never published); repo Actions secrets `total_count` **0**; Actions variables `total_count` **0**; (pass 55 additionally established `gh api users/wojons` → `type: User`, so org-scoped and environment-scoped secret stores are structurally unavailable).
- `release.yml` step order (carried; the tree is product-identical to the candidate): verify-CI (L34) → setup-node/pnpm (L57–L65) → build CLI (L67–L71) → publish package to npm (L75–L85, `NODE_AUTH_TOKEN` from `secrets.NPM_TOKEN`) → notes from CHANGELOG (L87–L101) → create Release (L103, `--verify-tag` L112). Publish precedes Release creation, so a `v1.2.0` tag today dies at the npm step *after* the tag is public and before the Release object exists — the v1.1.0 orphan pattern repeats.
- Owned by pending **RELEASE-2026-11-15-001** (owner-gated). Not worker-executable: closing it requires the owner to provision an npm credential and authorize first publication to that channel.

## Tags, releases, version surfaces

- Remote tags unchanged (`git ls-remote --tags origin`; local agrees): `v1.0.0` 769fe4ed→peel f985433d, `v1.1.0` 6def80e0→peel b65ba2e4; both annotated. `v1.2.0` absent locally and remotely.
- `gh release list --limit 10` → `v1.0.0` only (Latest, published 2026-09-21T20:05:43Z); **v1.1.0 remains tag-only, no Release object** → pending **RELEASE-2026-11-15-003** stands.
- Version surfaces re-verified this pass: `package.json` 1.2.0, `package-lock.json` `.version` and `.packages[""].version` both 1.2.0, README badge `version-1.2.0`. RELEASE-VERSION-001 stays complete.
- **CHANGELOG [1.2.0] preamble STALE, re-read** (`CHANGELOG.md:7-13`): claims 397 commits (379 non-merge; 28 feat, 35 fix, 4 perf; 67 material) and post-prep 142/140/25, versus measured **1205 / 1134 / 75 / 107 / 25** at this tip. `release.yml` L92–L96 slurps that section verbatim into the Release body, so the stale counts would ship. Owned by pending **RELEASE-2026-11-15-002**; the refresh plus the mandatory Known-issues section is owed at the cut commit.

## GitReins verdicts

- **Candidate-bound, task-scoped**: `.gitreins/history/2026-12-09/3ac6d2bc/verdict.json` in `refs/gitreins/history` re-read this pass — `commit` = `f11c4e33883f83a5eba3640e049f57ee530d7d65`, `passed` = false, `pass_class` = `judged`. It grades DBR-004; the FAIL is the INT-CI-103 evaluator-cap class. Disclosed, **not** credited as a candidate-wide product red, and not something a cut satisfies.
- **Tip-bound**: `git grep -c '4161d5a3' refs/gitreins/history` → exit 1, no match; the store is present and searched (`ls-tree -r --name-only refs/gitreins/history | rg -c '/verdict\.json$'` = 800).
- Hosted CI remains the candidate-wide gate and is green at both the candidate and the tip.

## Dogfood

- Newest `docs/dogfood/` battery remains `2026-11-26-231341-integration.md` (re-listed this pass). A later record exists at `.coding-hermes/evidence/dogfood-2026-11-30-fire5/` whose INDEX declares a product tree byte-identical to `3af6fb10`; neither is bound to candidate `f11c4e33` or this tip → pending **RELEASE-2026-11-15-005** stands.

## Deployed binary freshness

- Listener `:3000` = pid **176825** (`ss -ltnp 'sport = :3000'` → `node`, pid=176825, unchanged since 2026-12-07); served out-of-band (pass 55 measured `systemctl is-active duckbrain-http.service` = `inactive`).
- `dist/bin/duckbrain.js` mtime 2026-12-07 17:27:27 −0500 (22:27:27Z); **18** files under `src/`+`bin/` (`*.ts`) are newer than dist (`find src bin -name '*.ts' -newer dist/bin/duckbrain.js`). The rebuild-and-redeploy debt → pending **RELEASE-2026-12-01-001** stands.

## Contention and write-side preflight

- Checkout-owning processes (`ls -l /proc/*/cwd` on the separator-terminated prefix `/home/kara/duckbrain`): `:3000` daemon pid 176825; MCP stdio servers pids 2323883, 2324044, 4189610 (`node` from the repo root). One `pgrep` hit was this harness's own env-passthrough wrapper (a no-comm pid, not a test runner). No vitest, `tsc`, pnpm build, gitreins guard, selftest or judge owns the checkout → read-only measurement admissible.
- Write-side census: newest wave manifests `duckbrain-foreman-2026-12-09-05-25-07.json` and `duckbrain-foreman-2026-12-08-19-51-57.json`; no active wave. No board row has `updated_at` later than pass 55's carrier (12:48:30Z), so no sibling wrote during this window. This lane launched no build, test, judge, guard or worker (wave budget 2 unused).

## Mirror remote

- `ghgitlab` `main` = `21504179c4b7dd4aba81428a7ba89899508f63e5` vs `origin` `main` = `4161d5a3`: `git rev-list --count 21504179..origin/main` = **134** → one-sided lag, authority strictly ahead, zero mirror-only commits (the mirror tip is an ancestor of the authority tip). Not divergence; nothing to reconcile or force. `docs/ops-scheduled-scripts.md:36` documents `duckbrain-mirror-sync.sh` as a manual / on-demand sync, so the lag is expected; no release-hygiene row filed.

## Board census and open blockers

- **Source of truth is the board FILE**, `tasks.jsonl`: 697 rows = 602 complete + 64 pending + 15 in_progress + 16 blocked — byte-level census unchanged from pass 55 (verified by `jq -s length` = 697 and a per-status recount, not by `boardctl list`).
- Observation (not a finding, no row filed): `boardctl -C /home/kara/duckbrain list --json` returns **696** rows here and omits complete row `GITREINS-JUDGE`, which carries no `acceptance_criteria`/`detail` keys. Any census taken through that reader undercounts by this row; the file-level jq census above is the authoritative count.
- Open release-family rows re-read (all still pending): `RELEASE-2026-10-26-001` (canonical cut contract), `RELEASE-2026-11-01-001`, `RELEASE-2026-11-09-001` (rolling), `RELEASE-2026-11-15-001`, `-002`, `-003`, `-005`, `-006`, `RELEASE-2026-11-16-002`, `RELEASE-2026-12-01-001`.
- Rolling row binding intact: `commit_hash` = `f11c4e33` = certified candidate; `ci_result` GREEN; `updated_at` 2026-12-09T12:48:17Z. No stale top-level pointer.

## Gate order and decision

- **NO CUT.** Mechanical blockers in the driver's own gate order, read from `.github/workflows/release.yml`:
  1. **Publish channel absent (owner-gated)** — RELEASE-2026-11-15-001. The npm step (L75) precedes create-Release (L103), so any tag today orphans.
  2. **Version-prep CHANGELOG refresh at the cut commit** — RELEASE-2026-11-15-002, plus the mandatory Known-issues section in the release notes.
- Authorization is **NOT** the blocker: minor v1.2.0 is standing releng authority per RELEASE-2026-10-26-001 (owner 2026-11-11).
- Standing debts carried (not publication gates): RELEASE-2026-11-15-003 (v1.1.0 backfill), -005 (dogfood pedigree), -006 (tip-CI coin-flip), RELEASE-2026-11-16-002 (deploy-gate environment coupling), RELEASE-2026-12-01-001 (deploy freshness), INT-CI-103, INT-CI-105.
- Re-ordering unchanged from passes 47–55: the channel gate fires first, so a report leading with authorization or with the changelog buries the one blocker the owner alone can close.

## Side effects

- No tag created, moved or deleted; no Release object; no package publish; no image build/push; no systemd unit started or stopped; no product file touched. No new rows filed — every re-measured finding tracks an existing open row and no new red appeared in the window. Wave budget 2 unused (verify-only lane). The only board write is the one rolling row (note append + structured detail refresh + `ci_result` GREEN, `updated_at` stamp).

## Receipts

- Artifact: this file, committed and pushed before the board carrier; its commit SHA and sha256 are bound into the rolling row's `detail`.
- Ledger: `/releases/duckbrain/duckbrain-releng-2026-12-09-13-00-55-pass56` (namespace `releases`, domain `event`), minted after both carriers push; readback against the partition file is the verification.

## Correction — this artifact's own carrier CI went RED after the commit (recorded 13:14Z)

- Carrier `a552614b90175d4af47189b2864d9564377a1319` (docs-only: one added file) produced hosted run **48309245537**, conclusion **failure**: job `test` failed at step 16 "Run tests"; job `docker` skipped. Suite totals `1 failed | 3107 passed (3108)` tests, `1 failed | 365 passed (366)` files.
- Failing arm: `src/search/concurrent-search-readme19r4.test.ts > README-19-R4: concurrent search on one namespace > 8 concurrent processes × 3 searches each all exit 0 with the full hit set` — duckdb IO error `Could not set lock on file ".../default/.search/fts.duckdb": Conflicting lock is held … (PID 14685)`; child 2 exited 1 while two siblings returned `RESULT OK 12`.
- Classification: **load/lock flake on a product-identical tree**, not a product change from this pass. `git show --stat a552614b` names only `docs/release-evidence-2026-12-09-1308.md`; the preceding tip `4161d5a3` passed run 48305439662 seven minutes earlier on the identical product tree, and candidate `f11c4e33` remains green in run 48248608242. The arm is owned by pending **QA-DUCKBRAIN-033** (concurrent documented CLI) and cited by RELEASE-2026-11-15-005.
- No product patch, retry, or re-judge was attempted from this verify-only lane, and no second board carrier was minted to record the lane's own red. The board carrier `2039b4b9`'s run **48309844284** was `in_progress` at record time (13:14:33Z); its outcome is not predicted here.
- Scope correction to the CI section above: "20 of 20 success — no red inside the window" is true of the 13:03Z–13:09Z measurement window only; this lane's own carriage after that window went red as described above.
