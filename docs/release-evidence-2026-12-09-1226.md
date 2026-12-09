# DuckBrain release-readiness pass 54 — NO CUT; carry at candidate f11c4e33, tip e6be2c71 (tick duckbrain-releng-2026-12-09-12-26-30)

- Lane: duckbrain-releng (verify-only satellite). Measured 2026-12-09T12:28Z–12:34Z (`date -u`). Lane worker model gpt-6.1-terra/openai-codex — no workers dispatched (verify-only; wave budget 2 unused).
- Product root: `/home/kara/duckbrain`. Authority remote `origin` = https://github.com/wojons/duckbrain.git (forge: wojons/duckbrain, GitHub). Mirror `ghgitlab` = git@gitlab.readydedis.com:coding-hermes/duckbrain-mirror.git. Default branch `main` (`git ls-remote --symref origin HEAD` → `refs/heads/main`).
- Lane workdir `/home/kara/.hermes/stand-in/releng-lane/duckbrain/.coding-hermes/board` resolves to the product board `/home/kara/duckbrain/.coding-hermes/board` — no identity correction owed.
- Carrier sequence: this artifact first, rolling-row board carrier second, ledger record last, delivery after. This document claims phase 1 only.

## Lineage and ordinal

- Ledger family: namespace `releases`, keys `/releases/duckbrain/duckbrain-releng-<tick>[-passNN]`, partitions `namespaces/releases/event/2026-12/0001.jsonl` + `current.jsonl`.
- Read from the storage path this pass: 29 key hits for stem `duckbrain-releng-2026-12-09`, numbered pass41 through pass53 plus bare-tick fires and correction keys. Max numbered sibling = **pass53** (tick `11-58-24`, minted with no correction) → **this pass is ordinal 54**, to be minted as `/releases/duckbrain/duckbrain-releng-2026-12-09-12-26-30-pass54` after both carriers push.
- Distinct fire, not a re-fire: no key exists for tick `12-26-30`. The two commits ahead of the pass-53 measurement are pass 53's own artifact `0a1c6ed8` and its board carrier `e6be2c71`; neither touches a product path (see below).
- Lane cadence note: fourteen fires today (pass41–pass54) at roughly 15–60 minute spacing. Every one since pass 47 has ended in the same carried NO-CUT; the blocker set has not moved since 2026-11-15. This is the lane operating as designed (a daily readiness sweep the lane is scheduled far more often than daily), not evidence of new churn.

## Product identity and delta

- **Candidate unchanged**: `f11c4e33883f83a5eba3640e049f57ee530d7d65` (certified at pass 47's correction; carried by passes 48–53).
- Tip = `origin/main` = local `HEAD` = `e6be2c7116de4a5001922db049b34504607dc191`; `git rev-list --left-right --count v1.1.0...HEAD` = `0 1201`; working tree clean; local `main` tracking `origin/main` with no ahead/behind.
- Product-path diff `f11c4e33..e6be2c71` with the structural exclusion set (`:!releng`, `:!.coding-hermes`, `:!reports`, `:(exclude)docs/release-evidence-*`) = **0 paths** (empty output, exit 0).
- Full delta = 8 paths, all bookkeeping: `.coding-hermes/board/tasks.jsonl`, `.coding-hermes/board/events.jsonl`, `.coding-hermes/waves/duckbrain-foreman-2026-12-08-19-51-57.json`, `.coding-hermes/waves/duckbrain-foreman-2026-12-09-05-25-07.json`, `docs/release-evidence-2026-12-09-1023.md`, `-1126.md`, `-1147.md`, `-1158.md`.
- Ship-path oracle re-read: `package.json` `files` = `["bin/duckbrain.js","claude/","dist/"]`. No `src/`, `bin/` or `dist/` path moved; the four residual paths are this lane's own evidence docs at the `docs/` root, which the ship list does not include.
- Consequence: **no fresh census owed**; the pass-47 census is carried, bound to the unchanged product tree.

## Census

- **Carried at the candidate** (`v1.1.0^{commit}(b65ba2e4)..f11c4e33`): 1119 non-merge over 1190 total; feat 75, fix 107, perf 25 (material 207), test 47, docs 101, chore 301, ci 5, revert 1, style 1; recognized_conventional 663, other_conventional 396, non_conventional 60. Breaking: subjects 0, footers 0.
- **Re-derived tip-inclusive this pass** (`v1.1.0..e6be2c71`, no-merges, packaged census helper, RC 0): **1130 non-merge over 1201 total**; feat 75, fix 107, perf 25, chore 308, docs 105, test 47, ci 5, revert 1, style 1; recognized_conventional 674, other_conventional 396, non_conventional 60; `sum_check=1130` = 1130. Delta vs the candidate = 11 bookkeeping commits (chore +7, docs +4), zero feat/fix/perf movement.
- **Semver candidate: minor v1.2.0** (unchanged; no major proposed — breaking subjects 0 and BREAKING CHANGE footers 0 are marker-scan results, and the substantive API surface this range adds is additive: search route registration order, fresh-install namespace error contract, benchmark reporting fields).

## CI truth (per exact SHA)

- **Candidate GREEN: run 48248608242** at `f11c4e33` — check-runs re-read this pass at the exact 40-char SHA: `docker` success, `test` success.
- **Tip GREEN: run 48298599389** at `e6be2c7116de4a5001922db049b34504607dc191` (push, created 2026-12-09T12:08:59Z, completed success) — jobs read from the run: `test` success with 27 executed steps, `docker` success with 8 executed steps. This is the run carrying the pass-53 board carrier.
- `gh run list --limit 20`: 19 success, 1 failure. The single failure is run **48243644625** at `6770351d` (created 06:25:35Z; ENOTEMPTY `rmdir` in the afterAll teardown of `src/cli/http-mcp-dfmcphttp001.test.ts` on a product-identical tree), owned by pending `INT-CI-105`; no new red in the window, and every run after it is green.
- No run exists yet for any commit after `e6be2c71` (there is none — the tip is the newest commit).
- `release.yml` gate 1 ("Verify the tagged commit passed CI on main", L34–L55) is satiable at this tip.

## Publish channel — ABSENT (owner-gated, decisive, unchanged)

- Re-probed live 12:28Z: `npm view duckbrain` → `E404 Not Found` (the package has never been published); repo Actions secrets `total_count` **0**. Carried from pass 53 (same session window, unchanged repo state): actions/variables 0, environments 0, `gh api users/wojons` → `type: User`, so org-scoped and environment-scoped secret stores are structurally unavailable.
- `release.yml` step order (re-read from source at pass 53, unchanged tree since): verify-CI (L34) → setup-node/pnpm (L57–L65) → build CLI (L67) → publish package to npm (L75, `NODE_AUTH_TOKEN` from `secrets.NPM_TOKEN`, L85) → notes from CHANGELOG (L87–L101) → create Release (L103, `--verify-tag` at L112). Publish precedes Release creation, so a `v1.2.0` tag today dies at the npm step *after* the tag is public and before the Release object exists — the v1.1.0 orphan pattern repeats.
- Owned by pending **RELEASE-2026-11-15-001** (owner-gated). Not worker-executable: closing it requires the owner to provision an npm credential and authorize first publication to that channel.

## Tags, releases, version surfaces

- Remote tags unchanged (`git ls-remote --tags origin`; local `git tag --list --format` agrees): `v1.0.0` 769fe4ed→peel f985433d, `v1.1.0` 6def80e0→peel b65ba2e4; both annotated. `v1.2.0` absent locally and remotely (`git ls-remote origin refs/tags/v1.2.0` empty). `gh release list` → `v1.0.0` only (Latest, published 2026-09-21T20:05:43Z); **v1.1.0 remains tag-only, no Release object** → pending **RELEASE-2026-11-15-003** stands.
- Version surfaces re-verified: `package.json` 1.2.0, `package-lock.json` root 1.2.0, README badge `version-1.2.0`. A literal scan for `1.1.0` across `bin/`, `src/cli/` and `.github/workflows/ci.yml` returns zero hits; `ci.yml:47` derives `VERSION` from `package.json`, so banner and gate move together by construction. RELEASE-VERSION-001 stays complete.
- **CHANGELOG [1.2.0] preamble STALE**: `CHANGELOG.md:7-13` claims 397 commits (379 non-merge; 28 feat, 35 fix, 4 perf; 67 material; post-prep 142) versus measured **1201 / 1130 / 75 / 107 / 25** at this tip, and it cites neither the DBR-004 (reference-facts recall benchmark) nor the DBR-005 (search route order, fresh-install 400) work. `release.yml` L92–L96 slurps that section verbatim into the Release body, so the stale counts would ship. Owned by pending **RELEASE-2026-11-15-002**; the refresh plus the mandatory Known-issues section is owed at the cut commit.

## GitReins verdicts

- **Candidate-bound, task-scoped**: `.gitreins/history/2026-12-09/3ac6d2bc/verdict.json` in `refs/gitreins/history` grades DBR-004 at `f11c4e33`, `passed=false`, `pass_class=judged`. Tier-1 PASS; tier-2 bands PASS on substance and the FAIL is two unclassified fix_verification findings (the INT-CI-103 evaluator-cap class). Disclosed, **not** credited as a candidate-wide product red, and not something a cut satisfies.
- **Tip-bound**: full 40-char SHA grep for `e6be2c7116de4a5001922db049b34504607dc191` over `refs/gitreins/history` → 0 matches (search executed on the ref, exit 1 = no match). The history ref carries 800 `verdict.json` paths, so the store is present and searched, not missing.
- Prior-pass verdict `.gitreins/history/2026-12-09/00dd1c11/verdict.json` (DBR-005 at `5f514663`, task-scoped) is carried as disclosed context, not credited.
- Hosted CI remains the candidate-wide gate and is green at both the candidate and the tip.

## Dogfood

- Newest battery remains `docs/dogfood/2026-11-26-231341-integration.md` (`ls -t` at 12:31Z); no battery is bound to the candidate or the tip → pending **RELEASE-2026-11-15-005** stands.

## Deployed binary freshness

- Listener `:3000` = pid **176825** (unchanged since 2026-12-07); `systemctl is-active duckbrain-http.service` = `inactive` (the served process is out-of-band, not the unit).
- `dist/bin/duckbrain.js` mtime 2026-12-07 17:27:27 −0500 (22:27:27Z); **18** files under `src/`+`bin/` (`*.ts`) are newer than dist. Loaded revision unverified; the rebuild-and-redeploy debt → pending **RELEASE-2026-12-01-001** stands.

## Contention and write-side preflight

- Checkout-owning processes at 12:28Z–12:33Z (`/proc/*/cwd` on the separator-terminated prefix `/home/kara/duckbrain`): `:3000` daemon pid 176825; MCP stdio servers pids 2323883, 2324044, 4189610 (`node` from the repo root); plus a transient `bash`+`sleep` pair (pids 422812/422816) that is this harness's own env-passthrough wrapper and is excluded. No vitest, `tsc`, pnpm build, gitreins guard, selftest or judge owns the checkout → read-only measurement admissible.
- Write-side census: newest wave manifest `duckbrain-foreman-2026-12-09-05-25-07.json` (`base_sha` 607c6c13, worker list empty) and `duckbrain-foreman-2026-12-08-19-51-57.json`; no active wave. This lane launched no build, test, judge, guard or worker (wave budget 2 unused).

## Mirror remote

- `ghgitlab` `main` = `21504179c4b7dd4aba81428a7ba89899508f63e5` ("tick event duckbrain-foreman-2026-12-06-23-56-18", 2026-12-06T20:11−0500) against `origin` `main` = `e6be2c71`; `git rev-list --left-right --count origin/main...ghgitlab/main` = `130 0` → **one-sided lag, authority strictly ahead, zero mirror-only commits**. Not divergence; nothing to reconcile or force.
- The lag is expected: `docs/ops-scheduled-scripts.md:36` documents `duckbrain-mirror-sync.sh` as a manual / on-demand sync, not a scheduled one. No release-hygiene row filed (the authority surface is `origin`; the mirror is an out-of-band backup). Recorded here so the next pass does not re-diagnose it as a fork.

## Board census

- Status census: 602 complete, 64 pending, 16 blocked, 15 in_progress (697 rows). `boardctl validate` → **RESULT: OK** (748 pre-existing legacy warnings), unchanged from pass 53. One board line carries a legacy shape that breaks a `title|ascii_downcase` projection (jq "explode input must be a string"); it is pre-existing and did not block any release row read.
- Open release-family rows re-read individually: `RELEASE-2026-10-26-001` (canonical cut contract, pending), `RELEASE-2026-11-01-001` (pending), `RELEASE-2026-11-09-001` (rolling, pending, `commit_hash` = f11c4e33, `ci_result` GREEN, deferred-defer_reason records its supersession by RELEASE-2026-10-26-001 and is carried unchanged), `RELEASE-2026-11-15-001/-002/-003/-005/-006`, `RELEASE-2026-11-16-002`, `RELEASE-2026-12-01-001` — all still pending.
- Blocker rows carried, all still nonterminal: INT-CI-096/097/099/103/105 pending, INT-CI-102/104 in_progress; DOGFOOD-033/037/039/040 in_progress, DOGFOOD-036/038 pending; QA-DUCKBRAIN-033/034 pending.
- Rolling row binding intact (`commit_hash` = f11c4e33 = certified candidate); no stale top-level pointer.

## Gate order and decision

- **NO CUT.** Mechanical blockers in the driver's own gate order, read from `.github/workflows/release.yml`:
  1. **Publish channel absent (owner-gated)** — RELEASE-2026-11-15-001. The npm step (L75) precedes create-Release (L103), so any tag today orphans.
  2. **Version-prep CHANGELOG refresh at the cut commit** — RELEASE-2026-11-15-002, plus the mandatory Known-issues section in the release notes.
- Authorization is **NOT** the blocker: minor v1.2.0 is standing releng authority per RELEASE-2026-10-26-001 (owner 2026-11-11).
- Standing debts carried (not publication gates): RELEASE-2026-11-15-003 (v1.1.0 backfill), -005 (dogfood pedigree), -006 (tip-CI coin-flip), RELEASE-2026-11-16-002 (deploy-gate environment coupling), RELEASE-2026-12-01-001 (deploy freshness), INT-CI-103, INT-CI-105.
- Re-ordering is unchanged from passes 47–53: the channel gate fires first, so a report leading with authorization or with the changelog buries the one blocker a worker can close.

## Side effects

- No tag created, moved or deleted; no Release object; no npm publish; no image build/push; no systemd unit started or stopped; no product file touched. No new rows filed — every re-measured finding tracks an existing open row and no new red appeared in the window. Wave budget 2 unused (verify-only lane). The only board write is the one rolling row (note append + structured detail refresh + `ci_result` GREEN, `updated_at` stamp).

## Receipts

- Artifact: this file, committed and pushed before the board carrier; its commit SHA and sha256 are bound into the rolling row's `detail`.
- Ledger: `/releases/duckbrain/duckbrain-releng-2026-12-09-12-26-30-pass54` (namespace `releases`, domain `event`), minted after both carriers push; readback against the partition file is the verification.
