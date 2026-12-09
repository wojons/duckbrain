# DuckBrain release-readiness pass 51 — NO CUT; carry at candidate f11c4e33, tip 2556ae27 (tick duckbrain-releng-2026-12-09-11-26-10)

- Lane: duckbrain-releng (verify-only satellite). Measured 2026-12-09T11:28Z–11:40Z. Worker model per lane config: glm-5.3-flash/ollama-cloud — no workers dispatched (verify-only; wave budget 2 unused).
- Product root: `/home/kara/duckbrain`. Authority remote `origin` = https://github.com/wojons/duckbrain.git (forge: wojons/duckbrain, GitHub). Mirror `ghgitlab` = git@gitlab.readydedis.com:coding-hermes/duckbrain-mirror.git. Default branch `main`.
- Lane workdir `/home/kara/.hermes/stand-in/releng-lane/duckbrain/.coding-hermes/board` resolves to the product board `/home/kara/duckbrain/.coding-hermes/board` — no identity correction owed.
- Carrier sequence: this artifact first, rolling-row board carrier second, ledger record last, delivery after. This document claims phase 1 only.

## Lineage and ordinal

- Ledger family: namespace `releases`, keys `/releases/duckbrain/duckbrain-releng-<tick>[-passNN]`, enumerated this pass with `dbq ls --ns releases` (family-wide, all 2026-12-09 keys listed).
- Keys on 2026-12-09 through the prior decision: `01-17-29-pass41`, bare `02-02-49`, `02-59-13-pass42`, `03-20-35-pass43`, `04-34-32-pass44` (+ `/correction`), bare `04-56-28`, bare `05-31-46`, `05-48-57-pass45`, `06-16-45-pass46` (+ `/correction`), `06-39-40-pass47` (+ `/correction`), `07-31-08-pass48`, bare `07-49-42`, `08-09-57`, `08-25-58`, `08-34-56`, `08-49-09`, `08-57-59`, `09-26-43`, `09-36-10`, `09-44-09-pass49`, `10-21-06-pass50` (+ `/correction`).
- Max numbered sibling = 50 (minted 10:29Z) → **this pass is ordinal 51**, minted as `/releases/duckbrain/duckbrain-releng-2026-12-09-11-26-10-pass51` after both carriers push.
- Distinct fire, not a re-fire: no key for tick `11-26-10` exists (family enumeration above), and no commit exists after pass 50's carrier `2556ae27` (05:30 local / 10:30Z). This pass measures a state no prior record covers: the tip advanced one bookkeeping commit past pass 50 and CI at that new tip has never been recorded.

## Product identity and delta

- **Candidate unchanged**: `f11c4e33883f83a5eba3640e049f57ee530d7d65` (certified at pass 47's correction, carried by passes 48/49/50).
- Tip = `origin/main` = local `HEAD` = `git ls-remote` = `2556ae2786d8e25b7c09587ba818e0470b4c7b8b`; fetch 11:28Z, working tree clean, no unpushed commits.
- Product-path diff `f11c4e33..2556ae27` = **5 paths, zero product**: `.coding-hermes/board/events.jsonl`, `.coding-hermes/board/tasks.jsonl`, `.coding-hermes/waves/duckbrain-foreman-2026-12-08-19-51-57.json`, `.coding-hermes/waves/duckbrain-foreman-2026-12-09-05-25-07.json`, `docs/release-evidence-2026-12-09-1023.md`. The two intervening commits are `7f82a71a` (pass-50 evidence doc) and `2556ae27` (pass-50 board carrier).
- Ship-path oracle re-read: `package.json` `files` = `["bin/duckbrain.js","claude/","dist/"]`; no `src/`, `bin/` or `dist/` path moved → shipped artifact tree identical across the carry.
- Consequence: **no fresh census owed** — the pass-47 census is carried, bound to the unchanged product tree. Re-ran the packaged census at the candidate as a checksum only: RC 0, `sum_check=1119`, `bump_rule=minor` (identical to the carried binding).

## Census (carried, SHA-bound)

- Range `v1.1.0^{commit}(b65ba2e4)..f11c4e33` = **1119 non-merge** over 1190 total; feat 75, fix 107, perf 25 (material 207), test 47, docs 101, chore 301, ci 5, revert 1, style 1; recognized_conventional 663, other_conventional 396, non_conventional 60.
- Breaking: subjects 0, footers 0 → no major proposed. **Semver candidate: minor v1.2.0** (unchanged).
- Tip-inclusive count re-derived this pass: `v1.1.0..2556ae27` = 1194 total / **1123 non-merge** (1119 product + 4 bookkeeping commits landed after the candidate: `d1ac96fb`, `47fd8201`, `7f82a71a`, `2556ae27`).

## CI truth (per exact SHA)

- **Candidate GREEN of record: run 48248608242** at `f11c4e33` (workflow CI, push on main, created 2026-12-09T07:02:30Z) — check-runs `test` success, `docker` success, re-read live at the exact SHA this pass.
- **Tip GREEN at the new tip: run 48281789301** at `2556ae27` (created 2026-12-09T10:30:18Z, completed success) — check-runs `test` success (started 10:30:22Z) and `docker` success (started 10:35:16Z), read live at the exact 40-char SHA. This is the first record of CI at this tip.
- No red in the window since `6770351d` run 48243644625 (ENOTEMPTY teardown at `src/cli/http-mcp-dfmcphttp001.test.ts:53`, product-identical tree, owned by pending `INT-CI-105`).
- `release.yml` gate 1 ("tagged commit passed CI on main") is satiable at this tip.

## Publish channel — ABSENT (owner-gated, decisive, unchanged)

- Re-probed live 11:29Z: `npm view duckbrain` → `npm error 404` (never published); `actions/secrets` total_count **0**; `actions/variables` total_count **0**; `environments` total_count **0**; `gh api users/wojons` → `type: User` (org-scoped and environment-scoped secrets structurally unavailable).
- `release.yml` step order read from the file this pass: verify-CI → build CLI → **Publish package to npm** (`NODE_AUTH_TOKEN: ${{ secrets.NPM_TOKEN }}`) → Write notes from CHANGELOG → **Create Release**. With `NPM_TOKEN` absent, a `v1.2.0` tag today dies at the npm step *after* the tag is public and before the Release object exists — the v1.1.0 orphan pattern repeats.
- Owned by pending **RELEASE-2026-11-15-001** (owner-gated). Not worker-executable: closing it requires the owner to provision an npm credential and authorize first publication.

## Tags, releases, version surfaces

- Remote tags unchanged and local == remote: `v1.0.0` 769fe4ed→f985433d (annotated; Release object present, 0 assets), `v1.1.0` 6def80e0→b65ba2e4 (annotated; **tag-only, no Release object**). `v1.2.0` absent. `gh release list` → `v1.0.0` only.
- Owned by pending **RELEASE-2026-11-15-003** (v1.1.0 backfill).
- `package.json` version = **1.2.0**; version surfaces remain unified at 1.2.0 (RELEASE-VERSION-001 stays complete).
- **CHANGELOG [1.2.0] preamble STALE**: claims `397 commits (379 non-merge; 28 feat, 35 fix, 4 perf; 67 material)` at `CHANGELOG.md:9-11` versus measured 1190/1119 (75/107/25, material 207) at the candidate. Neither the DBR-004 (reference-facts recall benchmark) nor the DBR-005 (search route order, fresh-install 400) wave is cited. Owned by pending **RELEASE-2026-11-15-002**; refresh plus the mandatory Known-issues section is owed at the cut commit.

## GitReins verdicts

- **Candidate-bound**: `.gitreins/history/2026-12-09/3ac6d2bc/verdict.json` → `commit = f11c4e33883f83a5eba3640e049f57ee530d7d65`, `passed=false`, `pass_class=judged`, `merge_recommendation=needs_review`. Task-scoped (grades DBR-004; tier-1 PASS, all three criteria bands pass, FAIL is two unclassified fix_verification findings = the INT-CI-103 evaluator-cap class). Disclosed, **not** credited as a candidate-wide product red, and not something a cut satisfies. Hosted CI remains the candidate-wide gate and is green.
- **Tip-bound**: full-SHA grep for `2556ae2786d8e25b7c09587ba818e0470b4c7b8b` over `refs/gitreins/history` → no matches (bookkeeping tip; expected).

## Dogfood

- Newest battery still `docs/dogfood/2026-11-26-231341-integration.md`; no candidate-bound battery → pending **RELEASE-2026-11-15-005** stands.

## Deployed binary freshness

- Listener `:3000` = pid **176825** (unchanged since 2026-12-07); `systemctl is-active duckbrain-http.service` = `inactive` (served by an out-of-band process).
- `dist/bin/duckbrain.js` mtime 2026-12-07 17:27 local (22:27Z); **18** `src/`+`bin/` `.ts` files newer than dist. Loaded revision unverified; rebuild-then-restart owed → pending **RELEASE-2026-12-01-001** stands.
- Note: the `duckbrain` CLI on PATH prints its own STALE BUILD banner (dist 115824s older than src), independently confirming the same staleness class.

## Contention and write-side preflight

- Checkout-owning processes: daemon pid 176825 (`node bin/duckbrain.js http`), two MCP stdio servers (pids 2323883, 2324044 `node bin/duckbrain.js stdio`), and one ambient `duckbrain s3 sync all push` (pid 3422787, ~15 min elapsed) that pushes namespace data to S3 and does not write `main`. No build, test, judge or guard owns the checkout → read-only measurement admissible.
- Newest wave manifests are `duckbrain-foreman-2026-12-09-05-25-07.json` (mtime 2026-12-09 02:10) and `-19-51-57.json`; no wave dispatched this pass.

## Gate order and decision

- **NO CUT.** Mechanical blockers in the driver's own gate order, read from `.github/workflows/release.yml`:
  1. **Publish channel absent (owner-gated)** — RELEASE-2026-11-15-001. The npm step precedes Create Release, so any tag today orphans.
  2. **Version-prep CHANGELOG refresh at the cut commit** — RELEASE-2026-11-15-002, plus the mandatory Known-issues section in the release notes.
- Authorization is **NOT** the blocker: minor v1.2.0 is standing releng authority per RELEASE-2026-10-26-001 (owner 2026-11-11).
- Standing debts carried (not publication gates): RELEASE-2026-11-15-003 (v1.1.0 backfill), -005 (dogfood pedigree), RELEASE-2026-12-01-001 (deploy freshness), INT-CI-105, INT-CI-103.

## Side effects

- No tag created, moved or deleted; no Release object; no npm publish; no image build/push; no service restart; no product file touched. No new rows filed — every re-measured finding tracks an existing open row. Wave budget 2 unused (verify-only lane).

## Receipts

- Artifact: this file. Committed and pushed before the board carrier; the board carrier follows it.
- Ledger: `/releases/duckbrain/duckbrain-releng-2026-12-09-11-26-10-pass51` (namespace `releases`), minted after both carriers push.
