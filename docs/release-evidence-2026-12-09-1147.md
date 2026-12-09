# DuckBrain release-readiness pass 52 — NO CUT; carry at candidate f11c4e33, tip 2dcffc20 (tick duckbrain-releng-2026-12-09-11-43-50)

- Lane: duckbrain-releng (verify-only satellite). Measured 2026-12-09T11:44Z–11:52Z (`date -u`). Worker model per lane config: gpt-6.1-terra/openai-codex — no workers dispatched (verify-only; wave budget 2 unused).
- Product root: `/home/kara/duckbrain`. Authority remote `origin` = https://github.com/wojons/duckbrain.git (forge: wojons/duckbrain, GitHub). Mirror `ghgitlab` = git@gitlab.readydedis.com:coding-hermes/duckbrain-mirror.git. Default branch `main`.
- Lane workdir `/home/kara/.hermes/stand-in/releng-lane/duckbrain/.coding-hermes/board` resolves to the product board `/home/kara/duckbrain/.coding-hermes/board` — no identity correction owed.
- Carrier sequence: this artifact first, rolling-row board carrier second, ledger record last, delivery after. This document claims phase 1 only.

## Lineage and ordinal

- Ledger family: namespace `releases`, keys `/releases/duckbrain/duckbrain-releng-<tick>[-passNN]`.
- Read from the STORAGE path this pass (`namespaces/releases/event/2026-12/0001.jsonl`, 24 duckbrain rows): pass44 (04-34-32), pass45 (05-48-57), pass46 (06-16-45), pass47 (06-39-40), pass48 (07-31-08), pass49 (09-44-09), pass50 (10-21-06), pass51 (11-26-10). Max numbered sibling = 51 (minted ~11:40Z) → **this pass is ordinal 52**, minted as `/releases/duckbrain/duckbrain-releng-2026-12-09-11-43-50-pass52` after both carriers push.
- **Read-side discrepancy, disclosed:** `dbq ls --ns releases` returns only 6 keys for the whole namespace (1 duckbrain, pass51) while the storage partition holds 24 duckbrain rows back to pass44. The `dbq` listing is therefore not a complete census of this namespace this pass; the ordinal is taken from the partition, which is the store of record. Not filed as a row: it is a read-surface observation, not a release blocker.
- Distinct fire, not a re-fire: no key exists for tick `11-43-50`, and the newest commit before this pass is pass 51's own board carrier `2dcffc20` (11:34Z). Nothing after pass 51 touches product paths.

## Product identity and delta

- **Candidate unchanged**: `f11c4e33883f83a5eba3640e049f57ee530d7d65` (certified at pass 47's correction; carried by passes 48/49/50/51).
- Tip = `origin/main` = local `HEAD` = `2dcffc205e44b219c447ecc45d2025cf8362e484`; `git rev-list --left-right --count HEAD...origin/main` = `0 0` (no unpushed, no behind).
- Product-path diff `f11c4e33..2dcffc20` = **0 paths**. Full delta = 6 paths, all bookkeeping: `.coding-hermes/board/tasks.jsonl`, `.coding-hermes/board/events.jsonl`, `.coding-hermes/waves/duckbrain-foreman-2026-12-08-19-51-57.json`, `.coding-hermes/waves/duckbrain-foreman-2026-12-09-05-25-07.json`, `docs/release-evidence-2026-12-09-1023.md`, `docs/release-evidence-2026-12-09-1126.md`. The six commits after the candidate are `d1ac96fb`, `47fd8201`, `7f82a71a`, `2556ae27` (carried from pass 51) plus `8ee8f55e` and `2dcffc20` (pass 51's own artifact and board carrier).
- Ship-path oracle re-read: `package.json` `files` = `["bin/duckbrain.js","claude/","dist/"]`; no `src/`, `bin/` or `dist/` path moved → shipped artifact tree identical across the carry.
- Consequence: **no fresh census owed** — the pass-47 census is carried, bound to the unchanged product tree. Re-ran the packaged census at the candidate as a checksum only: RC 0, `sum_check=1119`, `bump_rule=minor` (identical to the carried binding).

## Census (carried, SHA-bound)

- Range `v1.1.0^{commit}(b65ba2e4)..f11c4e33` = **1119 non-merge** over 1190 total; feat 75, fix 107, perf 25 (material 207), test 47, docs 101, chore 301, ci 5, revert 1, style 1; recognized_conventional 663, other_conventional 396, non_conventional 60.
- Breaking: subjects 0, footers 0 → no major proposed. **Semver candidate: minor v1.2.0** (unchanged).
- Tip-inclusive count re-derived this pass: `v1.1.0..2dcffc20` = 1196 total / **1125 non-merge** (1119 product + 6 bookkeeping commits landed after the candidate).

## CI truth (per exact SHA)

- **Candidate GREEN: run 48248608242** at `f11c4e33` — check-runs re-read live this pass at the exact 40-char SHA: `test` success, `docker` success.
- **Tip GREEN: run 48292705025** at `2dcffc205e44b219c447ecc45d2025cf8362e484` (created 2026-12-09T11:34:11Z, completed success); check-runs at the exact SHA: `test` success (started 11:34:14Z), `docker` success (started 11:40:23Z). This is the first CI record at this tip.
- Window runs 48292384558 (8ee8f55e), 48281789301 (2556ae27), 48281529112 (7f82a71a), 48249901769, 48249820487, 48248608242 — all success. Last red in the window remains run 48243644625 at `6770351d` (ENOTEMPTY teardown at `src/cli/http-mcp-dfmcphttp001.test.ts:53`, product-identical tree), owned by pending `INT-CI-105`.
- `release.yml` gate 1 ("tagged commit passed CI on main") is satiable at this tip.

## Publish channel — ABSENT (owner-gated, decisive, unchanged)

- Re-probed live 11:45Z: `npm view duckbrain` → `E404 Not Found` (never published); repo Actions secrets `total_count` **0**; actions/variables **0**; environments **0**; `gh api users/wojons` → `type: User` (org-scoped and environment-scoped secrets structurally unavailable).
- `release.yml` step order re-read from source this pass: verify-CI (L34) → build CLI (L67) → **Publish package to npm** (L75, `NODE_AUTH_TOKEN: ${{ secrets.NPM_TOKEN }}`) → Write notes from CHANGELOG (L87) → **Create Release** (L103). With `NPM_TOKEN` absent, a `v1.2.0` tag today dies at the npm step *after* the tag is public and before the Release object exists — the v1.1.0 orphan pattern repeats.
- Owned by pending **RELEASE-2026-11-15-001** (owner-gated). Not worker-executable: closing it requires the owner to provision an npm credential and authorize first publication.

## Tags, releases, version surfaces

- Remote tags unchanged: `v1.0.0` 769fe4ed→peel f985433d, `v1.1.0` 6def80e0→peel b65ba2e4 (both annotated). Local tag objects match the forge refs (`git cat-file -t v1.1.0` = `tag`, peel = b65ba2e4). `v1.2.0` absent locally and remotely. `gh release list` → `v1.0.0` only (Latest, 2026-09-21T20:05:43Z); **v1.1.0 remains tag-only, no Release object**.
- Owned by pending **RELEASE-2026-11-15-003** (v1.1.0 backfill).
- `package.json` version = **1.2.0**; version surfaces remain unified at 1.2.0 (RELEASE-VERSION-001 stays complete).
- **CHANGELOG [1.2.0] preamble STALE**: `CHANGELOG.md:9-11` claims 397 commits (379 non-merge; 28 feat, 35 fix, 4 perf; 67 material) versus measured 1190/1119 (75/107/25, material 207) at the candidate. Neither the DBR-004 (reference-facts recall benchmark) nor the DBR-005 (search route order, fresh-install 400) work is cited. Owned by pending **RELEASE-2026-11-15-002**; refresh plus the mandatory Known-issues section is owed at the cut commit.

## GitReins verdicts

- **Candidate-bound**: `.gitreins/history/2026-12-09/3ac6d2bc/verdict.json` present in `refs/gitreins/history` → grades DBR-004 at `f11c4e33`, `passed=false`, `pass_class=judged`, `merge_recommendation=needs_review`. Task-scoped (tier-1 PASS, all three criteria bands pass; the FAIL is two unclassified fix_verification findings = the INT-CI-103 evaluator-cap class). Disclosed, **not** credited as a candidate-wide product red, and not something a cut satisfies. Hosted CI remains the candidate-wide gate and is green.
- **Tip-bound**: full-SHA grep for `2dcffc205e44b219c447ecc45d2025cf8362e484` over `refs/gitreins/history` → no matches (bookkeeping tip; expected).

## Dogfood

- Newest battery still `docs/dogfood/2026-11-26-231341-integration.md` (`ls -t` at 11:46Z); no candidate-bound battery → pending **RELEASE-2026-11-15-005** stands.

## Deployed binary freshness

- Listener `:3000` = pid **176825** (unchanged since 2026-12-07); `systemctl is-active duckbrain-http.service` = `inactive` (served by an out-of-band process).
- `dist/bin/duckbrain.js` mtime 2026-12-07 17:27:27 local (22:27:27Z); **18** `src/`+`bin/` `.ts` files newer than dist. Loaded revision unverified; rebuild-then-restart owed → pending **RELEASE-2026-12-01-001** stands.
- Note: the `duckbrain` CLI on PATH prints its own STALE BUILD banner (dist older than src), independently confirming the same staleness class.

## Contention and write-side preflight

- Checkout-owning processes at 11:45Z (`/proc/*/cwd` on the separator-terminated prefix `/home/kara/duckbrain`): `:3000` daemon pid 176825, MCP stdio servers pids 2323883, 2324044 and 4189610 (`node bin/duckbrain.js stdio`). No vitest, `tsc`, `pnpm build`, gitreins guard, selftest or judge owns the checkout → read-only measurement admissible.
- Newest wave manifests remain `duckbrain-foreman-2026-12-09-05-25-07.json` and `-19-51-57.json`; no wave dispatched this pass.

## Board census

- Status census: 602 complete, 64 pending, 16 blocked, 15 in_progress (697 rows).
- Open release-family rows re-read individually: `RELEASE-2026-10-26-001` (cut contract, pending), `RELEASE-2026-11-01-001` (pending), `RELEASE-2026-11-09-001` (rolling, pending), `RELEASE-2026-11-15-001` (publish channel, pending), `-002` (version-prep hygiene, pending), `-003` (v1.1.0 backfill, pending), `-005` (dogfood pedigree, pending), `-006` (tip-CI coin-flip, pending), `RELEASE-2026-11-16-002` (deploy-gate environment coupling, pending), `RELEASE-2026-12-01-001` (deploy freshness, pending).
- Blocker rows carried: INT-CI-096/097/099/102/103/104/105, DOGFOOD-033/036/037/038/040, QA-DUCKBRAIN-033/034 — all still nonterminal.
- **Stale top-level binding, repaired this pass**: the rolling row's `commit_hash` read `6dfc84ae501d0bf729bb8568f867a440c2f32aee`, which is a 2026-12-07 harvest commit (`chore(board): harvest stranded board rows from tick duckbrain-foreman-2026-12-07-19-37-36`), not the certified candidate. Pass 51 refreshed `detail` but left the top-level field stale. Corrected to `f11c4e33` in this pass's carrier and disclosed in the row note.

## Gate order and decision

- **NO CUT.** Mechanical blockers in the driver's own gate order, read from `.github/workflows/release.yml`:
  1. **Publish channel absent (owner-gated)** — RELEASE-2026-11-15-001. The npm step precedes Create Release, so any tag today orphans.
  2. **Version-prep CHANGELOG refresh at the cut commit** — RELEASE-2026-11-15-002, plus the mandatory Known-issues section in the release notes.
- Authorization is **NOT** the blocker: minor v1.2.0 is standing releng authority per RELEASE-2026-10-26-001 (owner 2026-11-11).
- Standing debts carried (not publication gates): RELEASE-2026-11-15-003 (v1.1.0 backfill), -005 (dogfood pedigree), RELEASE-2026-12-01-001 (deploy freshness), INT-CI-105, INT-CI-103.

## Side effects

- No tag created, moved or deleted; no Release object; no npm publish; no image build/push; no service restart; no product file touched. No new rows filed — every re-measured finding tracks an existing open row. Wave budget 2 unused (verify-only lane). Board write is the one rolling row (note append + structured detail refresh + stale `commit_hash` repair + `updated_at` stamp).

## Receipts

- Artifact: this file. Committed and pushed before the board carrier; the board carrier follows it.
- Ledger: `/releases/duckbrain/duckbrain-releng-2026-12-09-11-43-50-pass52` (namespace `releases`), minted after both carriers push.
