# DuckBrain release-readiness pass 53 — NO CUT; carry at candidate f11c4e33, tip 6777c637 (tick duckbrain-releng-2026-12-09-11-58-24)

- Lane: duckbrain-releng (verify-only satellite). Measured 2026-12-09T11:59Z–12:07Z (`date -u`). Worker model per lane config: gpt-6.1-terra/openai-codex — no workers dispatched (verify-only; wave budget 2 unused).
- Product root: `/home/kara/duckbrain`. Authority remote `origin` = https://github.com/wojons/duckbrain.git (forge: wojons/duckbrain, GitHub). Mirror `ghgitlab` = git@gitlab.readydedis.com:coding-hermes/duckbrain-mirror.git. Default branch `main` (`git ls-remote --symref origin HEAD` → `refs/heads/main`).
- Lane workdir `/home/kara/.hermes/stand-in/releng-lane/duckbrain/.coding-hermes/board` resolves to the product board `/home/kara/duckbrain/.coding-hermes/board` — no identity correction owed.
- Carrier sequence: this artifact first, rolling-row board carrier second, ledger record last, delivery after. This document claims phase 1 only.

## Lineage and ordinal

- Ledger family: namespace `releases`, keys `/releases/duckbrain/duckbrain-releng-<tick>[-passNN]`.
- Read from the STORAGE path this pass (`namespaces/releases/event/2026-12/0001.jsonl` + `current.jsonl`): 27 duckbrain keys for 2026-12-09, numbered pass41 through pass52 (plus bare-tick fires and two correction keys). Max numbered sibling = pass52 (tick 11-43-50, minted with its correction) → **this pass is ordinal 53**, to be minted as `/releases/duckbrain/duckbrain-releng-2026-12-09-11-58-24-pass53` after both carriers push.
- The pass-52 correction landed as repo commit `6777c637` ("correct release ledger listing claim"): `dbq ls` had returned a limited six-key page; a higher limit returned 479 keys. This pass reads the partition directly and does not rely on `dbq ls`, so the discrepancy is closed at the record level.
- Distinct fire, not a re-fire: no key exists for tick `11-58-24`; the newest commits before this pass are pass 52's artifact `75918b64`, its board carrier `ea9d92b4`, and the ledger-listing correction `6777c637` (all 11:48–11:52Z). Nothing after the candidate touches product paths (see below).

## Product identity and delta

- **Candidate unchanged**: `f11c4e33883f83a5eba3640e049f57ee530d7d65` (certified at pass 47's correction; carried by passes 48–52).
- Tip = `origin/main` = local `HEAD` = `6777c637d2a3c7b12b13b12b0303b3a8738dff14`; `git rev-list --left-right --count HEAD...origin/main` = `0 0`; working tree clean.
- Product-path diff `f11c4e33..6777c637` = **0 product paths**. Full delta = 7 paths, all bookkeeping: `.coding-hermes/board/tasks.jsonl`, `.coding-hermes/board/events.jsonl`, `.coding-hermes/waves/duckbrain-foreman-2026-12-08-19-51-57.json`, `.coding-hermes/waves/duckbrain-foreman-2026-12-09-05-25-07.json`, `docs/release-evidence-2026-12-09-1023.md`, `docs/release-evidence-2026-12-09-1126.md`, `docs/release-evidence-2026-12-09-1147.md`.
- Ship-path oracle re-read: `package.json` `files` = `["bin/duckbrain.js","claude/","dist/"]`; no `src/`, `bin/` or `dist/` path moved → shipped artifact tree identical across the carry.
- Consequence: **no fresh census owed** — the pass-47 census is carried, bound to the unchanged product tree. Re-ran the packaged census at the candidate as a checksum only: RC 0, `sum_check=1119`, `bump_rule=minor`.

## Census

- **Carried at the candidate** (`v1.1.0^{commit}(b65ba2e4)..f11c4e33`): 1119 non-merge over 1190 total; feat 75, fix 107, perf 25 (material 207), test 47, docs 101, chore 301, ci 5, revert 1, style 1; recognized_conventional 663, other_conventional 396, non_conventional 60. Breaking: subjects 0, footers 0.
- **Re-derived tip-inclusive this pass** (`v1.1.0..6777c637`, no-merges): **1128 non-merge over 1199 total**; feat 75, fix 107, perf 25, chore 307, docs 104, test 47, ci 5, revert 1, style 1; sum_check 1128 = 1128. Delta vs the candidate = 9 bookkeeping commits (chore +6, docs +3, zero feat/fix/perf).
- **Semver candidate: minor v1.2.0** (unchanged; no major proposed, breaking markers absent in both the candidate and tip ranges).

## CI truth (per exact SHA)

- **Candidate GREEN: run 48248608242** at `f11c4e33` — check-runs re-read this pass at the exact 40-char SHA: `test` success, `docker` success.
- **Tip GREEN: run 48295710679** at `6777c637d2a3c7b12b13b12b0303b3a8738dff14` (push, created 2026-12-09T11:51:56Z, completed success); both check-runs (2) and both run jobs read `test` success, `docker` success. This is the run that carries the pass-52 board carrier and the ledger-listing correction commit.
- Window runs 48295274384 (`ea9d92b4`), 48295123561 (`75918b64`), 48292705025, 48292384558, 48281789301 — all success. Last red in the window remains run 48243644625 at `6770351d` (ENOTEMPTY `rmdir` in the afterAll teardown of `src/cli/http-mcp-dfmcphttp001.test.ts`, product-identical tree), owned by pending `INT-CI-105`; no new red.
- `release.yml` gate 1 ("Verify the tagged commit passed CI on main", L34–L55) is satiable at this tip.

## Publish channel — ABSENT (owner-gated, decisive, unchanged)

- Re-probed live 12:00Z: `npm view duckbrain` → `E404 Not Found` (never published); repo Actions secrets `total_count` **0**; actions/variables **0**; environments **0**; `gh api users/wojons` → `type: User` (org-scoped and environment-scoped secrets structurally unavailable).
- `release.yml` step order re-read from source this pass: verify-CI (L34) → setup-node/pnpm (L57–L65) → build CLI (L67) → **Publish package to npm** (L75, `NODE_AUTH_TOKEN: ${{ secrets.NPM_TOKEN }}`, L85) → Write notes from CHANGELOG (L87) → **Create Release** (L103, `gh release create --verify-tag`, L112–L115). With `NPM_TOKEN` absent, a `v1.2.0` tag today dies at the npm step *after* the tag is public and before the Release object exists — the v1.1.0 orphan pattern repeats.
- Owned by pending **RELEASE-2026-11-15-001** (owner-gated). Not worker-executable: closing it requires the owner to provision an npm credential and authorize first publication.

## Tags, releases, version surfaces

- Remote tags unchanged (`git ls-remote --tags origin`, `gh api repos/wojons/duckbrain/tags`): `v1.0.0` 769fe4ed→peel f985433d, `v1.1.0` 6def80e0→peel b65ba2e4; both local objects are annotated (`git cat-file -t v1.1.0` = `tag`). `v1.2.0` absent locally and remotely (`git ls-remote origin refs/tags/v1.2.0` empty). `gh release list` → `v1.0.0` only (Latest, 2026-09-21T20:05:43Z); **v1.1.0 remains tag-only, no Release object** → pending **RELEASE-2026-11-15-003**.
- Version surfaces re-verified: `package.json` 1.2.0, `package-lock.json` root 1.2.0, README badge 1.2.0. The remaining `1.1.0` strings in the lockfile are transitive dependency versions (console-control-strings, des.js, gopd, media-typer, …), not product version stamps. No stale 1.1.0 literal in `bin/`, `src/cli/`, or `ci.yml`. RELEASE-VERSION-001 stays complete.
- **CHANGELOG [1.2.0] preamble STALE**: `CHANGELOG.md:7-13` claims 397 commits (379 non-merge; 28 feat, 35 fix, 4 perf; 67 material; post-prep 142) versus measured **1199 / 1128 / 75 / 107 / 25** at this tip, and it cites neither the DBR-004 (reference-facts recall benchmark) nor the DBR-005 (search route order, fresh-install 400) work. `release.yml` L92–L96 slurps that section verbatim into the Release body, so the stale counts would ship. Owned by pending **RELEASE-2026-11-15-002**; refresh plus the mandatory Known-issues section is owed at the cut commit.

## GitReins verdicts

- **Candidate-bound, task-scoped**: `.gitreins/history/2026-12-09/3ac6d2bc/verdict.json` grades DBR-004 at `f11c4e33`, `passed=false`, `pass_class=judged`, `merge_recommendation=needs_review` — tier-1 PASS, all three criteria bands PASS; the FAIL is two unclassified fix_verification findings (the INT-CI-103 evaluator-cap class). Disclosed, **not** credited as a candidate-wide product red and not something a cut satisfies.
- **New since pass 52**: `.gitreins/history/2026-12-09/00dd1c11/verdict.json` grades DBR-005 at `5f514663` (a bookkeeping board-carrier commit), `pass_class=judged`. Task-scoped, tip-unrelated; disclosed, not credited.
- **Tip-bound**: full 40-char SHA grep for `6777c637d2a3c7b12b13b12b0303b3a8738dff14` over `refs/gitreins/history` → 0 matches (search executed on the ref, exit 1 = no match, not an error). The history ref carries 800 verdict.json paths. Hosted CI remains the candidate-wide gate and is green.

## Dogfood

- Newest battery remains `docs/dogfood/2026-11-26-231341-integration.md` (`ls -t` at 12:01Z); no candidate-bound battery → pending **RELEASE-2026-11-15-005** stands.

## Deployed binary freshness

- Listener `:3000` = pid **176825** (unchanged since 2026-12-07); `systemctl is-active duckbrain-http.service` = `inactive` (served by an out-of-band process).
- `dist/bin/duckbrain.js` mtime 2026-12-07 17:27:27 −0500 (22:27:27Z); **18** `src/`+`bin/` `.ts` files newer than dist. Loaded revision unverified; rebuild-then-restart owed → pending **RELEASE-2026-12-01-001** stands.

## Contention and write-side preflight

- Checkout-owning processes at 12:02Z (`/proc/*/cwd` on the separator-terminated prefix `/home/kara/duckbrain`): `:3000` daemon pid 176825, MCP stdio servers pids 2323883, 2324044, 4189610 (`node bin/duckbrain.js stdio`). No vitest, `tsc`, `pnpm build`, gitreins guard, selftest or judge owns the checkout → read-only measurement admissible.
- Newest wave manifests unchanged (`duckbrain-foreman-2026-12-09-05-25-07.json`, `-19-51-57.json`); no wave dispatched this pass.

## Board census

- Status census: 602 complete, 64 pending, 16 blocked, 15 in_progress (697 rows). `boardctl validate` → **RESULT: OK** (748 pre-existing legacy warnings; no new errors introduced by this pass's read-only measurements; board untouched so far).
- Open release-family rows re-read individually: `RELEASE-2026-10-26-001` (cut contract, pending), `RELEASE-2026-11-01-001` (pending), `RELEASE-2026-11-09-001` (rolling, pending; `commit_hash` = f11c4e33, `ci_result` GREEN, pass 52 detail), `RELEASE-2026-11-15-001` (publish channel, pending), `-002` (version-prep, pending), `-003` (v1.1.0 backfill, pending), `-005` (dogfood pedigree, pending), `-006` (tip-CI coin-flip, pending), `RELEASE-2026-11-16-002` (deploy-gate environment coupling, pending), `RELEASE-2026-12-01-001` (deploy freshness, pending).
- Blocker rows carried: INT-CI-096/097/099/102/103/104/105, DOGFOOD-033/036/037/038/040, QA-DUCKBRAIN-033/034 — all still nonterminal.
- The rolling row's pass-52 binding is intact (`commit_hash` = f11c4e33, matching the certified candidate); no stale top-level field this pass.

## Gate order and decision

- **NO CUT.** Mechanical blockers in the driver's own gate order, read from `.github/workflows/release.yml`:
  1. **Publish channel absent (owner-gated)** — RELEASE-2026-11-15-001. The npm step (L75) precedes Create Release (L103), so any tag today orphans.
  2. **Version-prep CHANGELOG refresh at the cut commit** — RELEASE-2026-11-15-002, plus the mandatory Known-issues section in the release notes.
- Authorization is **NOT** the blocker: minor v1.2.0 is standing releng authority per RELEASE-2026-10-26-001 (owner 2026-11-11).
- Standing debts carried (not publication gates): RELEASE-2026-11-15-003 (v1.1.0 backfill), -005 (dogfood pedigree), RELEASE-2026-12-01-001 (deploy freshness), INT-CI-105, INT-CI-103.

## Side effects

- No tag created, moved or deleted; no Release object; no npm publish; no image build/push; no service restart; no product file touched. No new rows filed — every re-measured finding tracks an existing open row. Wave budget 2 unused (verify-only lane). Board write is the one rolling row (note append + structured detail refresh + `updated_at` stamp).

## Receipts

- Artifact: this file, committed and pushed before the board carrier.
- Ledger: `/releases/duckbrain/duckbrain-releng-2026-12-09-11-58-24-pass53` (namespace `releases`, domain `event`), minted after both carriers push; readback against the partition file is the verification.
