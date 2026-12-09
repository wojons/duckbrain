# DuckBrain release-readiness pass 55 — NO CUT; carry at candidate f11c4e33, tip 5ead345d (tick duckbrain-releng-2026-12-09-12-43-30)

- Lane: duckbrain-releng (verify-only satellite). Measured 2026-12-09T12:46Z–12:58Z (`date -u`). Lane worker model gpt-6.1-terra/openai-codex — no workers dispatched (verify-only; wave budget 2 unused).
- Product root: `/home/kara/duckbrain`. Authority remote `origin` = https://github.com/wojons/duckbrain.git (forge: wojons/duckbrain, GitHub). Mirror `ghgitlab` = git@gitlab.readydedis.com:coding-hermes/duckbrain-mirror.git. Default branch `main` (`git ls-remote --symref origin HEAD` → `refs/heads/main`).
- Lane workdir `/home/kara/.hermes/stand-in/releng-lane/duckbrain/.coding-hermes/board` resolves to the product board `/home/kara/duckbrain/.coding-hermes/board` — no identity correction owed.
- Carrier sequence: this artifact first, rolling-row board carrier second, ledger record last, delivery after. This document claims phase 1 only.

## Lineage and ordinal

- Ledger family: namespace `releases`, keys `/releases/duckbrain/duckbrain-releng-<tick>[-passNN]`, partitions `namespaces/releases/event/2026-12/0001.jsonl` + `current.jsonl`.
- Enumerated from the storage path this pass: 30 keys for stem `duckbrain-releng-2026-12-09`, numbered pass41–pass54 plus bare-tick fires. Max numbered sibling = **pass54** (tick `12-26-30`) → **this pass is ordinal 55**, to be minted as `/releases/duckbrain/duckbrain-releng-2026-12-09-12-43-30-pass55` after both carriers push.
- Distinct fire, not a re-fire: no key exists for tick `12-43-30`. Pass 54 committed at 12:32:17Z (its artifact `fbc6a70c`, board carrier `5ead345d`); this tick minted at 12:43:30Z, ~11 minutes later.
- Cadence note: fifteen fires today (pass41–pass55) at roughly 15–60 minute spacing, against a lane the scheduler runs far more often than daily. Every fire since pass 47 has ended in the same carried NO-CUT; the blocker set has not moved since 2026-11-15.

## Product identity and delta

- **Candidate unchanged**: `f11c4e33883f83a5eba3640e049f57ee530d7d65` (certified at pass 47's correction; carried by passes 48–55).
- Tip = `origin/main` = local `HEAD` = `5ead345dc0ff34a94049185b781b2c479071b596` (pass 54's board carrier); `git rev-list --left-right --count v1.1.0...HEAD` = `0 1203`; working tree clean; local `main` equal to `origin/main` (`git ls-remote origin refs/heads/main` matches).
- Product-path diff `f11c4e33..5ead345d` with the structural exclusion set (`:!releng`, `:!.coding-hermes`, `:!reports`, `:!docs/release-evidence-*`) = **0 paths** (empty output).
- Full delta = 9 paths, all bookkeeping: `.coding-hermes/board/tasks.jsonl`, `.coding-hermes/board/events.jsonl`, two `.coding-hermes/waves/*.json` manifests, and five `docs/release-evidence-2026-12-09-{1023,1126,1147,1158,1226}.md` files.
- Ship-path oracle re-read: `package.json` `files` = `["bin/duckbrain.js","claude/","dist/"]`. No `src/`, `bin/` or `dist/` path moved; the residual paths are this lane's own evidence docs at the `docs/` root, absent from the ship list.
- Consequence: **no fresh census owed**; the pass-47 census is carried, bound to the unchanged product tree.

## Census

- **Carried at the candidate** (`v1.1.0^{commit}(b65ba2e4)..f11c4e33`): 1119 non-merge over 1190 total; feat 75, fix 107, perf 25 (material 207), test 47, docs 101, chore 301, ci 5, revert 1, style 1.
- **Re-derived tip-inclusive this pass** (`v1.1.0..5ead345d`, no-merges, packaged census helper, RC 0): **1132 non-merge over 1134 total**; feat 75, fix 107, perf 25, chore 309, docs 106, test 47, ci 5, revert 1, style 1; recognized_conventional 676, other_conventional 396, non_conventional 60; `sum_check=1132` = 1132. Delta vs the candidate = 13 bookkeeping commits (chore +8, docs +5), zero feat/fix/perf movement.
- **Semver candidate: minor v1.2.0** (unchanged). Breaking markers: 0 subjects, 0 footers. Minor v1.2.0 is standing releng authority per RELEASE-2026-10-26-001 (owner ruling 2026-11-11); no major is proposed, so no owner confirmation is owed for the bump itself.

## CI truth (per exact SHA)

- **Candidate GREEN: run 48248608242** at `f11c4e33` — check-runs re-read at the exact 40-char SHA: `test` success, `docker` success.
- **Tip GREEN: run 48302636721** at `5ead345dc0ff34a94049185b781b2c479071b596` (push, created 2026-12-09T12:32:25Z, completed success) — check-runs at the exact SHA: `docker` success, `test` success.
- `gh run list --limit 20`: 19 success, 1 failure. The single failure is run **48243644625** at `6770351d` (created 06:25:35Z; ENOTEMPTY `rmdir` in the afterAll teardown of `src/cli/http-mcp-dfmcphttp001.test.ts` on a product-identical tree), owned by pending `INT-CI-105`; no new red in the window and every run after it is green.
- `release.yml` gate 1 ("Verify the tagged commit passed CI on main", L34–L55) is satiable at this tip.

## Publish channel — ABSENT (owner-gated, decisive, unchanged)

- Re-probed live this pass: `npm view duckbrain` → `E404 Not Found` (never published); repo Actions secrets `total_count` **0**; Actions variables `total_count` **0**; `gh api users/wojons` → `type: User`, so org-scoped and environment-scoped secret stores are structurally unavailable.
- `release.yml` step order (re-read from source; tree unchanged): verify-CI (L34) → setup-node/pnpm (L57–L65) → build CLI (L67–L71) → publish package to npm (L75–L85, `NODE_AUTH_TOKEN` from `secrets.NPM_TOKEN`) → notes from CHANGELOG (L87–L101) → create Release (L103, `--verify-tag` at L112). Publish precedes Release creation, so a `v1.2.0` tag today dies at the npm step *after* the tag is public and before the Release object exists — the v1.1.0 orphan pattern repeats.
- Owned by pending **RELEASE-2026-11-15-001** (owner-gated). Not worker-executable: closing it requires the owner to provision an npm credential and authorize first publication to that channel.

## Tags, releases, version surfaces

- Remote tags unchanged (`git ls-remote --tags origin`; local agrees): `v1.0.0` 769fe4ed→peel f985433d, `v1.1.0` 6def80e0→peel b65ba2e4; both annotated. `v1.2.0` absent locally and remotely.
- `gh release list --limit 10` → `v1.0.0` only (Latest, published 2026-09-21T20:05:43Z); **v1.1.0 remains tag-only, no Release object** → pending **RELEASE-2026-11-15-003** stands.
- Version surfaces re-verified: `package.json` 1.2.0, `package-lock.json` root 1.2.0, README badge `version-1.2.0`. RELEASE-VERSION-001 stays complete.
- **CHANGELOG [1.2.0] preamble STALE**: `CHANGELOG.md:7-13` claims 397 commits (379 non-merge; 28 feat, 35 fix, 4 perf; 67 material; post-prep 142) versus measured **1203 / 1132 / 75 / 107 / 25** at this tip. `release.yml` L92–L96 slurps that section verbatim into the Release body, so the stale counts would ship. Owned by pending **RELEASE-2026-11-15-002**; the refresh plus the mandatory Known-issues section is owed at the cut commit.

## GitReins verdicts

- **Candidate-bound, task-scoped**: `.gitreins/history/2026-12-09/3ac6d2bc/verdict.json` in `refs/gitreins/history` grades DBR-004 at `f11c4e33`, `passed=false`, `pass_class=judged`. Tier-1 PASS; the FAIL is two unclassified fix_verification findings (the INT-CI-103 evaluator-cap class). Disclosed, **not** credited as a candidate-wide product red, and not something a cut satisfies.
- **Tip-bound**: full 40-char SHA grep for `5ead345dc0ff34a94049185b781b2c479071b596` over `refs/gitreins/history` → exit 1, 0 matches (the ref carries 800 `verdict.json` paths, so the store is present and searched, not missing).
- Hosted CI remains the candidate-wide gate and is green at both the candidate and the tip.

## Dogfood

- Newest `docs/dogfood/` battery remains `2026-11-26-231341-integration.md`. A later record exists at `.coding-hermes/evidence/dogfood-2026-11-30-fire5/` (fire 5 of tick `duckbrain-dogfood-2026-11-30-00-00-45`) whose INDEX declares a product tree byte-identical to `3af6fb10`; neither is bound to candidate `f11c4e33` or this tip → pending **RELEASE-2026-11-15-005** stands.

## Deployed binary freshness

- Listener `:3000` = pid **176825** (unchanged since 2026-12-07); `systemctl is-active duckbrain-http.service` = `inactive` (the served process is out-of-band, not the unit).
- `dist/bin/duckbrain.js` mtime 2026-12-07 17:27:27 −0500 (22:27:27Z); **18** files under `src/`+`bin/` (`*.ts`) are newer than dist. The CLI's own startup warning corroborates it: "STALE BUILD: dist/ is 115824s older than src/". Loaded revision unverified; the rebuild-and-redeploy debt → pending **RELEASE-2026-12-01-001** stands.

## Contention and write-side preflight

- Checkout-owning processes (`/proc/*/cwd` on the separator-terminated prefix `/home/kara/duckbrain`): `:3000` daemon pid 176825; MCP stdio servers pids 2323883, 2324044, 4189610 (`node` from the repo root); a transient bash group seen earlier in the pass (pids 721615–721627) vanished by the time it was attributed — no-comm pids, this harness's own env-passthrough wrapper. No vitest, `tsc`, pnpm build, gitreins guard, selftest or judge owns the checkout → read-only measurement admissible.
- Write-side census: newest wave manifests `duckbrain-foreman-2026-12-09-05-25-07.json` and `duckbrain-foreman-2026-12-08-19-51-57.json`; no active wave. This lane launched no build, test, judge, guard or worker (wave budget 2 unused).

## Mirror remote

- `ghgitlab` `main` against `origin` `main` (`5ead345d`): `git rev-list --left-right --count origin/main...ghgitlab/main` = `132 0` → **one-sided lag, authority strictly ahead, zero mirror-only commits**. Not divergence; nothing to reconcile or force. `docs/ops-scheduled-scripts.md:36` documents `duckbrain-mirror-sync.sh` as a manual / on-demand sync, so the lag is expected; no release-hygiene row filed.

## Board census and open blockers

- Status census: 602 complete, 64 pending, 15 in_progress, 16 blocked (697 rows) — unchanged from pass 54.
- Open release-family rows re-read: `RELEASE-2026-10-26-001` (canonical cut contract, pending), `RELEASE-2026-11-01-001` (pending), `RELEASE-2026-11-09-001` (rolling, pending, `commit_hash` = f11c4e33), `RELEASE-2026-11-15-001/-002/-003/-005/-006`, `RELEASE-2026-11-16-002`, `RELEASE-2026-12-01-001` — all still pending.
- Rolling row binding intact (`commit_hash` = f11c4e33 = certified candidate); no stale top-level pointer.

## Gate order and decision

- **NO CUT.** Mechanical blockers in the driver's own gate order, read from `.github/workflows/release.yml`:
  1. **Publish channel absent (owner-gated)** — RELEASE-2026-11-15-001. The npm step (L75) precedes create-Release (L103), so any tag today orphans.
  2. **Version-prep CHANGELOG refresh at the cut commit** — RELEASE-2026-11-15-002, plus the mandatory Known-issues section in the release notes.
- Authorization is **NOT** the blocker: minor v1.2.0 is standing releng authority per RELEASE-2026-10-26-001 (owner 2026-11-11).
- Standing debts carried (not publication gates): RELEASE-2026-11-15-003 (v1.1.0 backfill), -005 (dogfood pedigree), -006 (tip-CI coin-flip), RELEASE-2026-11-16-002 (deploy-gate environment coupling), RELEASE-2026-12-01-001 (deploy freshness), INT-CI-103, INT-CI-105.
- Re-ordering unchanged from passes 47–54: the channel gate fires first, so a report leading with authorization or with the changelog buries the one blocker a worker can close.

## Side effects

- No tag created, moved or deleted; no Release object; no package publish; no image build/push; no systemd unit started or stopped; no product file touched. No new rows filed — every re-measured finding tracks an existing open row and no new red appeared in the window. Wave budget 2 unused (verify-only lane). The only board write is the one rolling row (note append + structured detail refresh + `ci_result` GREEN, `updated_at` stamp).

## Receipts

- Artifact: this file, committed and pushed before the board carrier; its commit SHA and sha256 are bound into the rolling row's `detail`.
- Ledger: `/releases/duckbrain/duckbrain-releng-2026-12-09-12-43-30-pass55` (namespace `releases`, domain `event`), minted after both carriers push; readback against the partition file is the verification.
