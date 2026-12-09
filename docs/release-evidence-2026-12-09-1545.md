# DuckBrain release-readiness pass 58 — NO CUT; carry at candidate f11c4e33, tip aaf5ab42 (tick duckbrain-releng-2026-12-09-15-36-26)

- Lane: duckbrain-releng (verify-only satellite). Measured 2026-12-09T15:39Z–15:45Z (`date -u` = `2026-12-09T15:45:08Z` at the last measurement). Lane worker model gpt-6.1-terra/openai-codex — no workers dispatched (verify-only; wave budget 2 unused).
- Product root: `/home/kara/duckbrain`. Authority remote `origin` = https://github.com/wojons/duckbrain.git (forge: wojons/duckbrain, GitHub). Mirror `ghgitlab` = git@gitlab.readydedis.com:coding-hermes/duckbrain-mirror.git. Default branch `main`.
- Lane workdir `/home/kara/.hermes/stand-in/releng-lane/duckbrain` carries the board symlink to `/home/kara/duckbrain/.coding-hermes/board`; identity agrees, no correction owed.
- Carrier sequence: this artifact first, board carrier second, ledger record third, delivery last. This document claims phase 1 only.

## Lineage and ordinal

- Ledger family (established): namespace `releases`, keys `/releases/duckbrain/duckbrain-releng-<tick>[-passNN]`, partitions `namespaces/releases/event/2026-12/{0001,current}.jsonl`.
- Highest numbered sibling before this pass: `/releases/duckbrain/duckbrain-releng-2026-12-09-13-22-48-pass57` → **this pass is ordinal 58**, minted as `/releases/duckbrain/duckbrain-releng-2026-12-09-15-36-26-pass58` after both carriers push.
- A second prior fire carries the non-standard key shape `/releases/duckbrain/duckbrain-releng-2026-12-09-14-44-12-sweep` (timestamp 2026-12-09T14:49:45Z). It minted a ledger record only: its own text states "Full readiness carrier and board refresh remain undone. Delivery pending." No artifact commit and no board refresh followed it. This pass therefore supplies the missing carrier for that fire's measurements, and its substantive claims were re-verified below rather than inherited (the INT-CI-106 row it cites does exist — see the CI section).
- Distinct fire, not a re-fire: no key anywhere in either partition names tick `duckbrain-releng-2026-12-09-15-36-26`. Pass 57's carriers landed at 13:37Z-ish (`b1be81e9` artifact, `c9e31340` board); the 14:44 fire minted its key at 14:49:45Z; this tick minted at 15:36:26Z.
- Cadence note (carried, unchanged): nineteen fires today (pass 41–pass 58 plus the 14:44 ledger-only fire) at roughly 5–60 minute spacing against a lane the brief schedules daily. Every fire since pass 47 has ended in the same carried NO-CUT. The blocker set has not moved since 2026-11-15.

## Product identity and delta

- **Candidate unchanged**: `f11c4e33883f83a5eba3640e049f57ee530d7d65` (certified at pass 47's correction; carried by passes 48–58).
- Tip = `origin/main` = local `HEAD` = `aaf5ab4295bf3b5e07e09dc3b7b9f95f4271cfd2`. The shared checkout arrived 1 behind and was fast-forwarded read-only-clean (`git status --porcelain` empty before and after; `git rev-list --left-right --count HEAD...origin/main` = `0 1` → `0 0` after).
- Product-path diff `f11c4e33..aaf5ab42` with the structural exclusion set (`.coding-hermes`, `docs`) = **0 paths** (empty output, rc 0).
- Full delta = **13 paths**, all bookkeeping: `.coding-hermes/board/{tasks,events}.jsonl`, two `.coding-hermes/waves/*.json` manifests (`duckbrain-foreman-2026-12-08-19-51-57.json`, `duckbrain-foreman-2026-12-09-05-25-07.json`), `docs/evidence/daemon-freshness-2026-12-09-ops-tick.json`, and eight `docs/release-evidence-2026-12-09-*.md` files (this lane's own evidence tree).
- Ship-path oracle re-read: `package.json` `files` = `["bin/duckbrain.js","claude/","dist/"]`. No `src/`, `bin/` or `dist/` path moved; none of the residual paths is in the ship list.
- Consequence: **no fresh decision owed**; the pass-47 census decision (minor v1.2.0) is carried, bound to the unchanged product tree. The range counts below are re-derived at this tip, not carried, so bookkeeping growth stays visible.

## Census (re-derived this pass at the tip)

- Packaged helper (`coding-hermes-releng/scripts/conventional-commit-census.py`) over `b65ba2e475c106c815d2baab4291983863616e55..aaf5ab4295bf3b5e07e09dc3b7b9f95f4271cfd2`, rc 0: **1141 non-merge**; feat 75, fix 107, perf 25 (material 207), chore 314, docs 110, test 47, ci 5, revert 1, style 1; recognized_conventional 685, other_conventional 396, non_conventional 60; `sum_check=1141` = 1141.
- Delta vs pass 57's re-derivation (1137) = exactly +4 bookkeeping commits (docs +1 = the pass-57 artifact; chore +3 = board carriers and the CI-tracking row). Zero feat/fix/perf movement.
- Breaking markers: 0 subjects, 0 `BREAKING CHANGE` footers. **Semver candidate: minor v1.2.0** (unchanged). Minor is standing releng authority per RELEASE-2026-10-26-001 (owner ruling 2026-11-11); no major is proposed, so no owner confirmation is owed for the bump itself.

## CI truth (per exact SHA)

- **Tip GREEN: run 48316894288** at `aaf5ab4295bf3b5e07e09dc3b7b9f95f4271cfd2` (created 2026-12-09T13:51:01Z, completed success). Check-runs re-read at the exact 40-char SHA: `total_count` 2 — `test` success (140…223), `docker` success (148351519387).
- **Candidate GREEN**: check-runs at `f11c4e33883f83a5eba3640e049f57ee530d7d65` return 2, `test` success and `docker` success.
- `gh run list --limit 20`: **18 success / 2 failure** in the window. Both reds are the SAME arm, `README-19-R4` concurrent search:
  - run **48309245537** at `a552614b` (pass 56's docs-only artifact carrier) — step `Run tests`, `duckdb Conflicting lock` on `default/.search/fts.duckdb`.
  - run **48313291696** at `b1be81e9` (pass 57's docs-only artifact carrier) — step `Run tests`, same arm, counters `Test Files 1 failed | 365 passed (366)` and `Tests 1 failed | 3107 passed (3108)`; failed test `8 concurrent processes × 3 searches each all exit 0 with the full hit set`, cause `Could not set lock ... Conflicting lock is held`.
- That arm **recovered on every subsequent product-identical tree**: run 48309844284 at `2039b4b9`, 48310195725 at `fd8687ef`, 48312810358 at `b905e01f`, 48313597933 at `c9e31340`, and 48316894288 at the tip `aaf5ab42`.
- Flake-arm tally for this arm: **2 failures / 5 passes across 7 product-identical trees** — moved from pass 57's 1F/2P, still below the 7-failure escalation grade. The newest red's run id is already named in pending **INT-CI-106** ("CI: concurrent search test fails on DuckDB FTS lock", P1, created 2026-12-09T13:46:49Z, reasoning quotes run 48313291696 at b1be81e9), so this pass files no duplicate and appends no event; the underlying product defect remains owned by **QA-DUCKBRAIN-033** (P2, pending). No product change came from this lane.
- `release.yml` gate 1 ("Verify the tagged commit passed CI on main", L34–L55) is satiable at this tip.

## Publish channel — ABSENT (owner-gated, decisive, unchanged)

- Re-probed live this pass: `npm view duckbrain` → **E404** (never published); repo Actions secrets `total_count` **0**; Actions variables `total_count` **0** (pass 55 additionally established `gh api users/wojons` → `type: User`, so org- and environment-scoped stores are structurally unavailable).
- `release.yml` step order (carried; tree product-identical to the candidate): verify-CI (L34) → setup-node/pnpm (L62) → build CLI (L67–L71) → package publication step (L75–L85, credential from `secrets.NPM_TOKEN`) → notes from CHANGELOG (L87–L101) → Release creation (L103, `gh release create --verify-tag` L112–L115). Publication precedes Release creation, so a `v1.2.0` tag today dies at the publication step **after** the tag is public and before the Release object exists — the v1.1.0 orphan pattern repeats.
- Owned by pending **RELEASE-2026-11-15-001** (owner-gated). Not worker-executable: closing it requires the owner to provision a registry credential and authorize first publication to that channel.

## Tags, releases, version surfaces

- Remote tags re-read (`git ls-remote --tags origin`), local agrees: `v1.0.0` 769fe4ed → peel f985433d; `v1.1.0` 6def80e0 → peel b65ba2e4; both carry `^{}` peel refs, i.e. annotated. Baseline `b65ba2e4` is an ancestor of the tip (`git merge-base --is-ancestor` = yes). `v1.2.0` absent locally and remotely.
- `gh release list --limit 10` → `v1.0.0` only (Latest, published 2026-09-21T20:05:43Z); **v1.1.0 remains tag-only, no Release object** → pending **RELEASE-2026-11-15-003** stands.
- Version surfaces re-verified this pass: `package.json` 1.2.0, `package-lock.json` `.version` and `.packages[""].version` both 1.2.0, README badge `version-1.2.0`. RELEASE-VERSION-001 stays complete.
- **CHANGELOG [1.2.0] preamble STALE, re-read** (`CHANGELOG.md:7-13`): claims 397 commits (379 non-merge; 28 feat, 35 fix, 4 perf; 67 material) plus post-prep 142/140/25, versus measured **1141 non-merge / 75 feat / 107 fix / 25 perf** at this tip. `CHANGELOG.md` contains no Known-issues heading at all (`grep -i 'known issue'` → no match), while `release.yml` L92–L96 emits the section verbatim into the Release body. Owned by pending **RELEASE-2026-11-15-002**; refresh plus the mandatory Known-issues section is owed at the cut commit.

## GitReins verdicts

- **Candidate-bound, task-scoped**: `.gitreins/history/2026-12-09/3ac6d2bc/verdict.json` re-read from `refs/gitreins/history` this pass — `commit` = `f11c4e33883f83a5eba3640e049f57ee530d7d65`, `passed` = false, `pass_class` = `judged`, `tier2_skipped` = false, tier1 PASS / stage tier2 FAIL on a PROOF criterion. It grades DBR-004; the FAIL is the INT-CI-103 evaluator-cap class. Disclosed, **not** credited as a candidate-wide product red, and not something a cut satisfies.
- **Tip-bound**: `git grep <full tip sha> refs/gitreins/history -- '*/verdict.json'` exited 1 with zero matched files and no stderr — a successful search of a present store (800 `verdict.json` paths under the ref) that found no tip-bound verdict.
- Hosted CI remains the candidate-wide gate and is green at both the candidate and the tip.

## Dogfood

- Newest `docs/dogfood/` battery remains `2026-11-26-231341-integration.md` (re-listed this pass). The later `.coding-hermes/evidence/dogfood-2026-11-30-fire5/` record declares a product tree byte-identical to `3af6fb10`; neither is bound to candidate `f11c4e33` or this tip → pending **RELEASE-2026-11-15-005** stands.

## Deployed binary freshness — unchanged from pass 57, restart still owed

- Listener `:3000` = pid **176825** (`ss -ltnp 'sport = :3000'` → `node`), started **2026-12-07 05:39:40 −0500**, still the same pid as pass 57.
- Live `/health` at 15:42:41Z: `status healthy`, `uptime` 190979.9s — matching the pid's elapsed time to the second, so the listener and the measured process are the same object. Provider leg healthy (`qwen/qwen3-embedding-8b`, openai provider ok); no `deadline_exceeded` entries.
- Build tree remains FRESH: `dist/bin/duckbrain.js` mtime **2026-12-09 08:07:24 −0500 (13:07:24Z)**, `find src bin -name '*.ts' -newer dist/bin/duckbrain.js` = **0**.
- **The RUNNING service is stale**: pid 176825 still executes the 2026-12-07 build loaded at process start; **12 product commits have landed since that start** (`git rev-list --count --since=2026-12-07T10:39:40Z HEAD -- src bin package.json` = 12, unchanged — this pass's product delta is zero). Consequence: the rebuild is a no-op; a service redeploy onto the current dist is what remains.
- Ownership unchanged: the surface is owned by pending **RELEASE-2026-12-01-001** (ops-lane event 9092, carrier `b905e01f`, evidence `docs/evidence/daemon-freshness-2026-12-09-ops-tick.json`). No second event is appended from this lane.

## Contention and write-side preflight

- `coding-hermes-releng/scripts/contention-census.sh` run against the checkout: **zero runner matches** (no vitest, `tsc`, build, gitreins guard, selftest or judge). Cwd owners are the `:3000` daemon (176825), MCP stdio servers (2323883, 2324044, 4189610), and a transient pid set (4107118, 4107134–38) that had already exited when probed (`/proc/<pid>/comm` → gone). Read-only measurement admissible.
- Write side: newest wave manifest `duckbrain-foreman-2026-12-09-05-25-07.json`, mtime **2026-12-09T07:10:34Z** (~8.5 h old), `base_sha` 607c6c13, names no worktree → no active wave. No row carried an `updated_at` later than 13:46:49Z (the foreman's INT-CI-106 creation) before this pass wrote. This lane launched no build, test, judge, guard or worker (wave budget 2 unused).

## Mirror remote

- `ghgitlab` `main` = `21504179c4b7dd4aba81428a7ba89899508f63e5` (unchanged) vs `origin` `main` = `aaf5ab42`: `git rev-list --left-right --count` = **0 ahead / 141 behind** → one-sided lag, authority strictly ahead, zero mirror-only commits. Not divergence; nothing to reconcile or force. `docs/ops-scheduled-scripts.md:36` documents the mirror sync as manual / on-demand, so the lag is expected; no release-hygiene row filed.

## Board census and open blockers

- **Source of truth is the board FILE on `origin/main`** (the shared checkout was behind by one commit at read time, so the first working-tree read undercounted; corrected before writing): 698 rows = 602 complete + 65 pending + 15 in_progress + 16 blocked.
- Open release-family rows re-read (all still pending): `RELEASE-2026-10-26-001` (canonical cut contract), `RELEASE-2026-11-01-001`, `RELEASE-2026-11-09-001` (rolling), `RELEASE-2026-11-15-001`, `-002`, `-003`, `-005`, `-006`, `RELEASE-2026-11-16-002`, `RELEASE-2026-12-01-001`.
- Rolling row binding before this pass: `commit_hash` = `f11c4e33` = certified candidate; `ci_result` GREEN; `guard_result` SKIP; `updated_at` 2026-12-09T13:33:06Z. No stale top-level pointer.

## Gate order and decision

- **NO CUT.** Mechanical blockers in the driver's own gate order, read from `.github/workflows/release.yml`:
  1. **Publish channel absent (owner-gated)** — RELEASE-2026-11-15-001. The publication step (L75–L85) precedes Release creation (L103–L115), so any tag today orphans.
  2. **Version-prep CHANGELOG refresh at the cut commit** — RELEASE-2026-11-15-002, plus the mandatory Known-issues section in the release notes.
- Authorization is **NOT** the blocker: minor v1.2.0 is standing releng authority per RELEASE-2026-10-26-001 (owner 2026-11-11).
- Standing debts carried (not publication gates): RELEASE-2026-11-15-003 (v1.1.0 backfill), -005 (dogfood pedigree), -006 (tip-CI coin-flip), RELEASE-2026-11-16-002 (deploy-gate environment coupling), RELEASE-2026-12-01-001 (deploy freshness), INT-CI-103, INT-CI-105, INT-CI-106, QA-DUCKBRAIN-033.
- Re-ordering unchanged from passes 47–57: the channel gate fires first, so a report leading with authorization or with the changelog buries the one blocker the owner alone can close.

## Side effects

- No tag created, moved or deleted; no Release object; no package publication; no image build or push; no systemd unit started or stopped; no product file touched. No new rows filed and no audit event appended — every re-measured finding tracks an existing open row (the newest CI red is already named in INT-CI-106). The one rolling row is refreshed. The shared checkout was fast-forwarded from `c9e31340` to `aaf5ab42` with a clean tree. Wave budget 2 unused (verify-only lane).

## Receipts

- Artifact: this file, committed and pushed before the board carrier; its commit SHA and sha256 are bound into the rolling row's `detail`.
- Ledger: `/releases/duckbrain/duckbrain-releng-2026-12-09-15-36-26-pass58` (namespace `releases`, domain `event`), minted after both carriers push; readback against the partition file is the verification.
