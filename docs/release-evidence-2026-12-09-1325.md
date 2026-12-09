# DuckBrain release-readiness pass 57 — NO CUT; carry at candidate f11c4e33, tip fd8687ef (tick duckbrain-releng-2026-12-09-13-22-48)

- Lane: duckbrain-releng (verify-only satellite). Measured 2026-12-09T13:25Z–13:29Z (`date -u` = `2026-12-09T13:29:04Z` at the last measurement). Lane worker model gpt-6.1-terra/openai-codex — no workers dispatched (verify-only; wave budget 2 unused).
- Product root: `/home/kara/duckbrain`. Authority remote `origin` = https://github.com/wojons/duckbrain.git (forge: wojons/duckbrain, GitHub). Mirror `ghgitlab` = git@gitlab.readydedis.com:coding-hermes/duckbrain-mirror.git. Default branch `main`.
- Lane workdir `/home/kara/.hermes/stand-in/releng-lane/duckbrain` carries the board symlink to `/home/kara/duckbrain/.coding-hermes/board`; identity agrees, no correction owed.
- Carrier sequence: this artifact first, board carrier second, ledger record third, delivery last. This document claims phase 1 only.

## Lineage and ordinal

- Ledger family (established, read from the STORAGE path this pass): namespace `releases`, keys `/releases/duckbrain/duckbrain-releng-<tick>[-passNN]`, partitions `namespaces/releases/event/2026-12/{0001,current}.jsonl`.
- Highest numbered sibling before this pass: `/releases/duckbrain/duckbrain-releng-2026-12-09-13-00-55-pass56` → **this pass is ordinal 57**, minted as `/releases/duckbrain/duckbrain-releng-2026-12-09-13-22-48-pass57` after both carriers push.
- Distinct fire, not a re-fire: no key anywhere in either partition names tick `duckbrain-releng-2026-12-09-13-22-48`. Pass 56's carriers landed at 13:09:33Z (`a552614b`), 13:12:55Z (`2039b4b9`) and 13:14:55Z (`fd8687ef`); this tick minted at 13:22:48Z, ~8 minutes later.
- Cadence note (carried, unchanged): eighteen fires today (pass 41–pass 57) at roughly 5–60 minute spacing against a lane the brief schedules daily. Every fire since pass 47 has ended in the same carried NO-CUT. The blocker set has not moved since 2026-11-15.

## Product identity and delta

- **Candidate unchanged**: `f11c4e33883f83a5eba3640e049f57ee530d7d65` (certified at pass 47's correction; carried by passes 48–57).
- Tip = `origin/main` = local `HEAD` = `fd8687ef7cd654f4fe98689fad0ab65abca6d9f4` (pass 56's correction commit); `git rev-list --left-right --count HEAD...origin/main` = `0 0`; working tree clean (`git status --porcelain` empty).
- Product-path diff `f11c4e33..fd8687ef` with the structural exclusion set (`.coding-hermes`, `docs`) = **0 paths** (empty output, rc 0).
- Full delta = **11 paths**, all bookkeeping: `.coding-hermes/board/{tasks,events}.jsonl`, two `.coding-hermes/waves/*.json` manifests (`duckbrain-foreman-2026-12-08-19-51-57.json`, `duckbrain-foreman-2026-12-09-05-25-07.json`), and seven `docs/release-evidence-2026-12-09-{1023,1126,1147,1158,1226,1243,1308}.md` files (this lane's own evidence tree).
- Ship-path oracle re-read: `package.json` `files` = `["bin/duckbrain.js","claude/","dist/"]`. No `src/`, `bin/` or `dist/` path moved; the residual paths are board state, wave manifests and this lane's own evidence docs, none of which is in the ship list.
- Consequence: **no fresh decision owed**; the pass-47 census decision (minor v1.2.0) is carried, bound to the unchanged product tree. The range counts below are re-derived at this tip, not carried, so the bookkeeping growth is visible.

## Census (re-derived this pass at the tip)

- Packaged helper (`coding-hermes-releng/scripts/conventional-commit-census.py`) over `b65ba2e475c106c815d2baab4291983863616e55..fd8687ef7cd654f4fe98689fad0ab65abca6d9f4`, rc 0: **1137 non-merge**; feat 75, fix 107, perf 25 (material 207), chore 311, docs 109, test 47, ci 5, revert 1, style 1; recognized_conventional 681, other_conventional 396, non_conventional 60; `sum_check=1137` = 1137.
- Delta vs pass 56's re-derivation (1134) = exactly +3 bookkeeping commits (docs +2 = the pass-56 artifact and its correction; chore +1 = the pass-56 board carrier). Zero feat/fix/perf movement.
- Breaking markers: 0 subjects, 0 `BREAKING CHANGE` footers. **Semver candidate: minor v1.2.0** (unchanged). Minor is standing releng authority per RELEASE-2026-10-26-001 (owner ruling 2026-11-11); no major is proposed, so no owner confirmation is owed for the bump itself.

## CI truth (per exact SHA)

- **Tip GREEN: run 48310195725** at `fd8687ef7cd654f4fe98689fad0ab65abca6d9f4` (created 2026-12-09T13:15:03Z, completed success). Check-runs re-read at the exact 40-char SHA: `total_count` 2 — `test` success, `docker` success.
- **Candidate GREEN: run 48248608242** at `f11c4e33` — still inside the newest-20 window, conclusion success.
- `gh run list --limit 20`: **19 success / 1 failure** in the window. The single red is pass 56's own docs-only artifact carrier `a552614b` (run **48309245537**, `test` failed at "Run tests", `docker` skipped) on the `README-19-R4` concurrent-search arm — duckdb `Conflicting lock` on `default/.search/fts.duckdb`. **It recovered on the two following product-identical trees**: run **48309844284** at `2039b4b9` success and run **48310195725** at `fd8687ef` success. Flake-arm tally for this arm: **1 failure / 2 passes across three product-identical trees** — below escalation grade (7+); the arm is owned by pending `QA-DUCKBRAIN-033`, which is not a release gate. No product change came from this lane.
- `release.yml` gate 1 ("Verify the tagged commit passed CI on main", L34–L55) is satiable at this tip.

## Publish channel — ABSENT (owner-gated, decisive, unchanged)

- Re-probed live this pass: `npm view duckbrain` → **E404** (never published); repo Actions secrets `total_count` **0**; Actions variables `total_count` **0** (pass 55 additionally established `gh api users/wojons` → `type: User`, so org- and environment-scoped stores are structurally unavailable).
- `release.yml` step order (carried; tree product-identical to the candidate): verify-CI (L34) → setup-node/pnpm (L57–L65) → build CLI (L67–L71) → package publication step (L77–L85, credentials from `secrets.NPM_TOKEN`) → notes from CHANGELOG (L87–L101) → Release creation (L112, `--verify-tag` L115). Publication precedes Release creation, so a `v1.2.0` tag today dies at the publication step **after** the tag is public and before the Release object exists — the v1.1.0 orphan pattern repeats.
- Owned by pending **RELEASE-2026-11-15-001** (owner-gated). Not worker-executable: closing it requires the owner to provision a registry credential and authorize first publication to that channel.

## Tags, releases, version surfaces

- Remote tags unchanged, local agrees: `v1.0.0` 769fe4ed → peel f985433d; `v1.1.0` 6def80e0 → peel b65ba2e4; both annotated. `v1.2.0` absent locally and remotely.
- `gh release list --limit 10` → `v1.0.0` only (Latest, published 2026-09-21T20:05:43Z); **v1.1.0 remains tag-only, no Release object** → pending **RELEASE-2026-11-15-003** stands.
- Version surfaces re-verified this pass: `package.json` 1.2.0, `package-lock.json` `.version` and `.packages[""].version` both 1.2.0, README badge `version-1.2.0`. RELEASE-VERSION-001 stays complete.
- **CHANGELOG [1.2.0] preamble STALE, re-read** (`CHANGELOG.md:7-13`): claims 397 commits (379 non-merge; 28 feat, 35 fix, 4 perf; 67 material) plus post-prep 142/140/25, versus measured **1137 non-merge / 75 feat / 107 fix / 25 perf** at this tip. `release.yml` L92–L96 emits that section verbatim into the Release body, and the section carries no Known-issues block. Owned by pending **RELEASE-2026-11-15-002**; refresh plus the mandatory Known-issues section is owed at the cut commit.

## GitReins verdicts

- **Candidate-bound, task-scoped**: `.gitreins/history/2026-12-09/3ac6d2bc/verdict.json` in `refs/gitreins/history` re-read this pass — `commit` = `f11c4e33883f83a5eba3640e049f57ee530d7d65`, `passed` = false, `pass_class` = `judged`, tier1 PASS. It grades DBR-004; the FAIL is the INT-CI-103 evaluator-cap class. Disclosed, **not** credited as a candidate-wide product red, and not something a cut satisfies.
- **Tip-bound**: `git grep` for `fd8687ef` over `refs/gitreins/history` returns no match; the store is present and searched (800 `verdict.json` paths under the ref).
- Hosted CI remains the candidate-wide gate and is green at both the candidate and the tip.

## Dogfood

- Newest `docs/dogfood/` battery remains `2026-11-26-231341-integration.md` (re-listed this pass). The later `.coding-hermes/evidence/dogfood-2026-11-30-fire5/` record declares a product tree byte-identical to `3af6fb10`; neither is bound to candidate `f11c4e33` or this tip → pending **RELEASE-2026-11-15-005** stands.

## Deployed binary freshness — premise MOVED this pass

- Listener `:3000` = pid **176825** (`ss -ltnp 'sport = :3000'` → `node`), started **2026-12-07 05:39:40 −0500** (`ps -o lstart`), elapsed 2-02:47 at measurement; `readlink /proc/176825/cwd` = `/home/kara/duckbrain`; argv runs `bin/duckbrain.js http --port 3000` from the repo root.
- Live `/health` at 13:28:26Z: `status healthy`, `uptime 182925.5s` — which matches the pid's elapsed time to the second, so the listener and the measured process are the same object.
- **Build tree is now FRESH**: `dist/bin/duckbrain.js` mtime **2026-12-09 08:07:24 −0500 (13:07:24Z)**, and `find src bin -name '*.ts' -newer dist/bin/duckbrain.js` = **0** (pass 56 measured 18 newer and an 2026-12-07 dist mtime). The rebuild landed mid-pass-56 (between its early freshness read and its 13:08:38Z record); its actor is unidentified — no git trace exists because `dist/` is not tracked — so the *source state* it was built from is UNVERIFIED, though it postdates every tracked source file in the worktree.
- **The RUNNING service is stale, and the debt has changed shape**: `bin/duckbrain.js` prefers the precompiled dist entry and loads it at process start, so pid 176825 still executes the 2026-12-07 build. **12 product commits have landed since that start** (`git rev-list --count --since=2026-12-07T10:39:40Z HEAD -- src bin package.json` = 12), the newest being `bb653f72` (2026-12-09 01:37:49 −0500). Two of them are daemon-visible: `26b67f3d` feat(http) unscoped-read 400 and `cf640fe7` fix(http) search-route ordering ahead of `/:id`.
- Consequence: **RELEASE-2026-12-01-001 stands, with a corrected remedy** — a rebuild is now a no-op; what remains is a service restart/redeploy onto the current dist. Deploy staleness is a standing debt, not a publication gate.
- **Ownership reconciled, not duplicated**: the rebuild turned out to be the `duckbrain-ops` lane's own tick (`duckbrain-ops-2026-12-09-13-02-23`), which landed mid-pass as `b905e01f` with event **9092** on the same row and evidence `docs/evidence/daemon-freshness-2026-12-09-ops-tick.json` — arms build PASS, freshness-relation PASS, restart DEFERRED (foreign lanes in flight), daemon MainPID 176825 / start 2026-12-07 05:39:41 −0500 / health 200, and three unserved product commits named (`26b67f3d`, `cf640fe7`, `461a1a32`). That record is the owner of this surface, so this pass appends **no** second event: its own count is the raw total of 12 product-path commits since process start, whereas the ops record names the three that change served behaviour, and both agree that the running process predates the rebuild.

## Contention and write-side preflight

- Checkout-owning processes (`ls -l /proc/*/cwd` on the separator-terminated prefix `/home/kara/duckbrain`): `:3000` daemon pid 176825; MCP stdio servers pids 2323883, 2324044, 4189610 (node from the repo root); one transient pid set (1440277/1440283–86) that had already exited when probed (no-comm pids). The single `pgrep` hit was this harness's own env-passthrough wrapper, not a test runner. No vitest, `tsc`, pnpm build, gitreins guard, selftest or judge owned the checkout → read-only measurement admissible.
- Write side: newest wave manifests `duckbrain-foreman-2026-12-09-05-25-07.json` (mtime 02:10 local) and `duckbrain-foreman-2026-12-08-19-51-57.json`; no active wave. No board row carries `updated_at` later than pass 56's rolling-row write (13:11:06Z), so no sibling wrote during this window. This lane launched no build, test, judge, guard or worker (wave budget 2 unused).

## Mirror remote

- `ghgitlab` `main` = `21504179c4b7dd4aba81428a7ba89899508f63e5` vs `origin` `main` = `fd8687ef`: `git rev-list --left-right --count ghgitlab/main...origin/main` = **0 ahead / 137 behind** → one-sided lag, authority strictly ahead, zero mirror-only commits. Not divergence; nothing to reconcile or force. `docs/ops-scheduled-scripts.md:36` documents `duckbrain-mirror-sync.sh` as a manual / on-demand sync, so the lag is expected; no release-hygiene row filed.

## Board census and open blockers

- **Source of truth is the board FILE**, `tasks.jsonl`: 697 rows = 602 complete + 64 pending + 15 in_progress + 16 blocked — byte-level census unchanged from pass 56.
- Open release-family rows re-read (all still pending): `RELEASE-2026-10-26-001` (canonical cut contract), `RELEASE-2026-11-01-001`, `RELEASE-2026-11-09-001` (rolling), `RELEASE-2026-11-15-001`, `-002`, `-003`, `-005`, `-006`, `RELEASE-2026-11-16-002`, `RELEASE-2026-12-01-001`.
- Rolling row binding at read time: `commit_hash` = `f11c4e33` = certified candidate; `ci_result` GREEN; `updated_at` 2026-12-09T13:11:06Z. No stale top-level pointer.

## Gate order and decision

- **NO CUT.** Mechanical blockers in the driver's own gate order, read from `.github/workflows/release.yml`:
  1. **Publish channel absent (owner-gated)** — RELEASE-2026-11-15-001. The publication step (L77–L85) precedes Release creation (L112), so any tag today orphans.
  2. **Version-prep CHANGELOG refresh at the cut commit** — RELEASE-2026-11-15-002, plus the mandatory Known-issues section in the release notes.
- Authorization is **NOT** the blocker: minor v1.2.0 is standing releng authority per RELEASE-2026-10-26-001 (owner 2026-11-11).
- Standing debts carried (not publication gates): RELEASE-2026-11-15-003 (v1.1.0 backfill), -005 (dogfood pedigree), -006 (tip-CI coin-flip), RELEASE-2026-11-16-002 (deploy-gate environment coupling), RELEASE-2026-12-01-001 (deploy freshness, premise corrected this pass), INT-CI-103, INT-CI-105, QA-DUCKBRAIN-033.
- Re-ordering unchanged from passes 47–56: the channel gate fires first, so a report leading with authorization or with the changelog buries the one blocker the owner alone can close.

## Side effects

- No tag created, moved or deleted; no Release object; no package publication; no image build/push; no systemd unit started or stopped; no product file touched. No new rows filed and no audit event appended — every re-measured finding tracks an existing open row, and the one surface whose premise moved mid-pass (`RELEASE-2026-12-01-001`) is already owned by the ops lane's event 9092 in the same window. The one rolling row is refreshed. Wave budget 2 unused (verify-only lane).

## Receipts

- Artifact: this file, committed and pushed before the board carrier; its commit SHA and sha256 are bound into the rolling row's `detail`.
- Ledger: `/releases/duckbrain/duckbrain-releng-2026-12-09-13-22-48-pass57` (namespace `releases`, domain `event`), minted after both carriers push; readback against the partition file is the verification.

## Mid-pass tip advance (recorded 13:31Z)

- `origin/main` advanced `fd8687ef` → `b905e01f` while this pass was writing (the push of this artifact was rejected non-fast-forward, then fetched). Range `fd8687ef..b905e01f` touches exactly four paths: `.coding-hermes/board/{tasks,events}.jsonl`, `docs/evidence/daemon-freshness-2026-12-09-ops-tick.json`, and this artifact (carried into the rebase).
- **Product-path diff `f11c4e33..b905e01f` = 0 paths** → the carried decision and the census hold; the advance is bookkeeping-only (board + ops evidence + this lane's own artifact).
- Per-SHA CI across the window: `fd8687ef` run **48310195725** success; `b905e01f` run **48312810358** IN PROGRESS at 13:31Z (`test` in progress, check-run count 1). Its outcome is not predicted here and is re-polled before delivery.

## Flake account — pass 56's carrier red, closed by recovery

- Pass 56's docs-only artifact commit `a552614b` went red (run 48309245537) on `README-19-R4` while its two neighbours on product-identical trees passed (48309844284 at `2039b4b9`, 48310195725 at `fd8687ef`). That pair-wise evidence upgrades the classification from "flake suspected" to "flake observed on this arm" and is recorded here rather than in a new row: the arm already sits under pending `QA-DUCKBRAIN-033`. No retry, patch or re-judge was attempted from this verify-only lane.
