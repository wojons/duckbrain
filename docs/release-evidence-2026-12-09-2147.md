# DuckBrain release-readiness pass 71 — NO CUT; carry at candidate f11c4e33, tip aac8e069 (tick duckbrain-releng-2026-12-09-21-47-13)

Decision: **NO CUT**. Verify-only lane: no tag, Release object, package publication, image build/push, or service action was performed. Measurements 21:48Z-21:55Z on 2026-12-09.

## Bindings

- Lens: release-readiness/cut-decision pass, not a delivery. Carrier sequence: this artifact first, board carrier second, ledger record third, delivery last. This document claims phase 1 only.
- Authority: `wojons/duckbrain`, `origin/main`; measured tip `aac8e0695664f43d1079324fb10c91eff3d5e47c` (HEAD == `origin/main`; working tree clean).
- Product candidate: `f11c4e33883f83a5eba3640e049f57ee530d7d65` — CARRIED (bound at pass 47's correction); `git merge-base --is-ancestor` exits 0 against this tip; zero product-path movement since.
- Baseline tag: `v1.1.0`, peeled `b65ba2e475c106c815d2baab4291983863616e55` (annotated object `6def80e0f0ddfbed700819e25e99a08d7e0e58ca`); fresh `git ls-remote --tags origin` pairs `769fe4ed`->`f985433d` (v1.0.0) and `6def80e0`->`b65ba2e4` (v1.1.0). No `v1.2.0` locally or remotely. Local peels match the remote.
- Prior certified pass: pass 70 (tick `duckbrain-releng-2026-12-09-21-15-15`), artifact `780b62f0cdbcb9b694ec5efc9044ea2580dcb732` (green run 48407870464), board carrier `aac8e0695664f43d1079324fb10c91eff3d5e47c` (green run 48408311784) — which IS the current tip.
- Ledger family: namespace `releases`, domain `event`, keys `/releases/duckbrain/duckbrain-releng-<tick>[-passNN]`, partitions `namespaces/releases/event/2026-12/{0001,current}.jsonl`.
- Measured by tick `duckbrain-releng-2026-12-09-21-47-13`.

## Lineage — pass 71

- Pass 70 landed its full carrier set: artifact `780b62f0` (green run 48407870464) and board carrier `aac8e069` (green run 48408311784, the current tip). Its ledger record `/releases/duckbrain/duckbrain-releng-2026-12-09-21-15-15-pass70` and `/releases/duckbrain/duckbrain-releng-2026-12-09-21-15-15-pass70/delivery` are present in `2026-12` current partition.
- Distinct fire, not a re-fire: `grep -c 'duckbrain-releng-2026-12-09-21-47-13'` over both `2026-12` partitions returns 0 for each file, and the newest carrier set (pass 70) closed at 21:23Z, ~24 minutes before this tick's mint at 21:47:13Z. Ordinal continues at **pass 71**.
- Prior keys enumerated before writing (family-wide, latest 5 shown): `...-20-19-50-pass68` (+correction/delivery/delivery-receipt), `...-20-43-51-pass69`, `...-21-15-15-pass70` (+/delivery). No `/delivery` gap to correct from pass 70.
- Cadence (carried, unchanged): the lane is briefed `cooldown_s = 86400` yet has now produced 71 carrier-bearing passes on 2026-12-09 alone. Every fire since pass 47 ends in the same carried NO-CUT with an unchanged blocker set. Scheduler-owned admission surface — reported here and in delivery, not filed as a product row.

## Product delta

`git diff --name-only f11c4e33 aac8e069 -- . ':!releng' ':!.coding-hermes' ':!.gitreins' ':!reports' ':!docs/release-evidence-*' ':!docs/evidence/*'` returns **0 paths**.

Unfiltered, candidate..tip is **21 paths**: 2 board JSONL files (`.coding-hermes/board/{tasks,events}.jsonl`), 2 wave manifests under `.coding-hermes/waves/`, the ops-lane freshness record `docs/evidence/daemon-freshness-2026-12-09-ops-tick.json`, and 21 `docs/release-evidence-*.md` artifacts (now including this pass's predecessor). Each exclusion is structural (board tree, vcs-state, evidence trees, named carrier paths); none is reachable from the `package.json` ship list (`bin/duckbrain.js`, `claude/`, `dist/`).

Consequence: no fresh semver decision is owed. The pass-47 proposal stands — **minor v1.2.0**, 0 breaking markers.

## Census (re-derived at the current tip)

Helper: `python3 scripts/conventional-commit-census.py /home/kara/duckbrain v1.1.0 aac8e069` — exit 0.

- Range: `v1.1.0` peeled `b65ba2e4` .. `aac8e069` = **1,167 non-merge** commits (1,238 with merges).
- Buckets: feat **75**, fix **107**, perf **25**, chore **328**, docs **122**, test **47**, ci **5**, revert **1**, style **1**; recognized_conventional **711**, other_conventional **396** (board 318, dogfood 22, ops 14, releng 10, evidence 7, qa 7, tables 5, pm 5), non_conventional **60**.
- Breaking: subjects 0, footers 0 — `bump_rule` **minor**. Material (feat+fix+perf) **207**.
- Delta vs pass 70 endpoint `9dafeabb` (1,165): **+2**, exactly its artifact `780b62f0` and its carrier `aac8e069`; zero category movement. Sum_check 1167 = 1167.

## CI — exact-SHA truth (per-SHA, not latest-on-main)

- Tip (candidate-equivalent) `aac8e069`: **GREEN** — `gh api repos/wojons/duckbrain/commits/aac8e069/check-runs` reads `test success`, `docker success`; `gh run list --commit aac8e069` = run **48408311784** (push, main, success). This tip carries the rolling-row board carrier; product tree unchanged, so this is the candidate-equivalent receipt.
- Prior tip `9dafeabb`: run **48401966146** green (test + docker success) — retained as prior carrier receipt, not re-asserted as tip.
- Artifact `780b62f0`: run **48407870464** green.
- Stability window: `gh run list --limit 40` at 21:51Z = **38 success / 2 failure** in the newest 40 when filtered to push/main; the only failures are the known README-19-R4 concurrent-search DuckDB FTS lock arm on product-identical trees:
  - `01898dbb` run 48390904672 (board carrier, 1 board line)
  - `b1be81e9` run 48313291696
  - `a552614b` run 48309245537
  - Each: job `test` failed at step `Run tests`, job `docker` skipped; test file `src/search/concurrent-search-readme19r4.test.ts` — `AssertionError child 3 exited 1 with "IO Error: Could not set lock on file .../default/.search/fts.duckdb: Conflicting lock is held"`; counters `Test Files 1 failed | 365 passed (366)`. All product-identical to candidate, so tallied as **FLAKY-ARM** (3F over >=20 passing product-identical trees), below the 7-failure escalation grade, already named in **INT-CI-106** / **QA-DUCKBRAIN-033** — no duplicate row, no event.
- No new red this pass; the tip's own run is green.

## Publish channel

Carried **UNVERIFIED**, not re-asserted as absence:

- `npm view duckbrain` at 21:50Z: exit 1, `E404` (proves the NAME is unresolvable now, not that it was never published and not that publishing would fail).
- `gh api repos/wojons/duckbrain/actions/secrets --jq .total_count` = **0** — repository scope only; organization and environment scopes NOT inspected, so the credential absence is unverified beyond that scope.
- ` .github/workflows/release.yml` order is still: verify tag on main (CI green), `pnpm build:cli`, `npm publish` with `NODE_AUTH_TOKEN=secrets.NPM_TOKEN` (L77/L85), then `gh release create` (L108-L112). An orphaned tag is therefore a RISK not a proven outcome.
- Owner-gated debt: **RELEASE-2026-11-15-001** (P1, deferred 2026-12-15). No probe re-ran to prove otherwise.

## Version surfaces (all re-read fresh)

- `package.json` **1.2.0**
- `package-lock.json` root `1.2.0` and `packages[""].version` **1.2.0**
- `README.md:3` badge **1.2.0**
- `node bin/duckbrain.js --version` → `duckbrain v1.2.0`
- `node bin/duckbrain.js help` banner → `DuckBrain v1.2.0 - AI Memory System` (matches the `ci.yml:48` grep string)
- All four consistent — PASS.

## Release notes

- `CHANGELOG.md` already carries `## [1.2.0] - 2026-11-03` with Added/Changed/Fixed groups, but its preamble quotes **397 commits (379 non-merge; 28 feat, 35 fix, 4 perf)** against measured **1,167 (75/107/25)** and has **no `Known issues` heading** (`grep -ic 'known issues' CHANGELOG.md` exit 1).
- Worker-executable, already owned: **RELEASE-2026-11-15-002** (P2). No new row.

## Tags / Releases (fresh ls-remote + gh)

- `git ls-remote --tags origin` at 21:51Z: `769fe4ed -> f985433d` (v1.0.0), `6def80e0 -> b65ba2e4` (v1.1.0); `git rev-parse v1.1.0` == remote peel, `git rev-parse v1.1.0^{commit}` = `b65ba2e4`. No `v1.2.0` locally or remotely.
- `gh release list --repo wojons/duckbrain --limit 5` = **v1.0.0 only** (2026-09-21T20:05:43Z). v1.1.0 remains **tag-only** — standing debt **RELEASE-2026-11-15-003** (P3).
- No `v1.2.0` tag or Release object exists.

## Release tooling (re-inspected)

- `.github/workflows/release.yml` is still the **only** publisher — no `Makefile`, no `goreleaser.yml`, no `scripts/release*`, no `release*` npm script, no release docs. The skill doctrine gap (repo should ship a release script + docs) is carried as a named observation, not a new blocker beyond the existing notes/tooling rows.

## Deployed surface (each fact labelled)

- Listener `:3000` = pid **176825**, started `2026-12-07T10:39:40Z`, uptime **213314s** at 21:54Z (consistent with that start; one uninterrupted process across passes 57-71).
- `dist/bin/duckbrain.js` mtime **2026-12-09T08:07:24Z** with **0 newer** `src/bin/*.ts` sources — the BUILD TREE is fresh.
- The LOADED JavaScript revision is **UNVERIFIED** (`/health` carries no commit or build id), so staleness by commit is an inference from timestamps, not a measurement — debt **RELEASE-2026-12-01-001**.
- Health at 21:54Z: **HTTP 200** in ~2ms, `status healthy`, `embedding.healthy true`, `deadline_exceeded []`, `keys_error null`. Both-directions audit (probe returning 200 vs degraded payload) unchanged from pass 63's audit event **9095** on **RELEASE-2026-11-16-002**, so no second event.

## GitReins

- No verdict binds the tip `aac8e069` (full-40-hex `grep` over `refs/gitreins/history -- '*/verdict.json'` exit 1, status captured before pipeline; store size ~800).
- Positive control passes: same grep for candidate `f11c4e33` exit 0 → `.gitreins/history/2026-12-09/3ac6d2bc/verdict.json` (task-scoped, previously read FAIL under INT-CI-103 cap class — disclosed, not credited candidate-wide).
- No new verdict this pass.

## Dogfood / QA

- Newest battery `docs/dogfood/2026-11-26-231341-integration.md` — binds neither candidate nor tip; debt **RELEASE-2026-11-15-005** (P2).
- No new battery on disk this window; `~/.hermes/qa/evidence/duckbrain/` re-census not needed (product diff zero, pedigree unchanged).

## Mirror

- `ghgitlab` (GitLab mirror) `0 ahead / 165 behind` origin/main at 21:51Z — one-sided lag by design (manual sync), not divergence.

## Board census

- `tasks.jsonl` = **698 rows** (602 complete / 65 pending / 15 in_progress / 16 blocked) — unchanged from pass 70. Contention census at 21:51Z: zero runner matches naming the checkout; cwd owners are the `:3000` daemon family (176825 + node helpers 2323883/2324044/4189610); newest wave manifest `duckbrain-foreman-2026-12-09-05-25-07` names no worktree.

## Docs gate

- `pnpm run docs:check` exit **0** over **143** docs files (142 pre-artifact + this one), self-test arms all passing (4 defect classes + version drift + 4 citation forms + CHANGELOG fence).

## Open blockers (in driver order, with owning rows)

1. **RELEASE-2026-11-15-001** (P1, deferred 2026-12-15) — publish channel UNVERIFIED (npm 404 + 0 repo secrets + org/env unscoped; workflow npm step precedes Release). Owner-gated; no worker dispatch.
2. **RELEASE-2026-11-15-002** (P2) — CHANGELOG [1.2.0] preamble stale + no Known-issues heading. Worker-executable, already owned.
3. Standing debts, not cut gates: deploy provenance **RELEASE-2026-12-01-001**, health coupling **RELEASE-2026-11-16-002**, v1.1.0 Release backfill **RELEASE-2026-11-15-003**, dogfood pedigree **RELEASE-2026-11-15-005**, CI flake **RELEASE-2026-11-15-006 / INT-CI-106 / QA-DUCKBRAIN-033**.

Authorization is not the blocker (standing minor authority, **RELEASE-2026-10-26-001**). No major bump is proposed: 0 breaking subjects and 0 breaking footers, and no owner confirmation is owed for v1.2.0. Both blocking gates are unchanged from passes 47-70; nothing this pass could move them: gate 1 is owner-money, gate 2 is worker-executable and already owned.

## Side effects

No tag created, moved or deleted; no Release object; no package publication; no image build or push; no service restart or unit action; no product file touched; no row created or closed; no audit event appended; wave budget 2 unused (verify-only lane, no worker dispatched).

## Planned writes (not yet claimed)

- Board carrier: rolling row **RELEASE-2026-11-09-001** note append + structured `detail` refresh (pass 71, candidate, tip, CI run, census, health, deploy, ledger key).
- Ledger: `/releases/duckbrain/duckbrain-releng-2026-12-09-21-47-13-pass71` in namespace `releases`, domain `event`, minted after both carriers push.
- Delivery: report to the duckbrain-releng delivery thread after the ledger readback.

## Evidence table

| Gate | Probe | Reading | Status |
|---|---|---|---|
| Tip identity | `git rev-parse HEAD origin/main` | aac8e069 both, tree clean | PASS |
| Product delta | filtered `git diff --name-only` f11c4e33..aac8e069 | 0 paths (21 unfiltered, all bookkeeping) | PASS (carry) |
| Semver census | census helper, v1.1.0-peeled..tip, rc 0 | 1,167 non-merge; 75/107/25; breaking 0; minor | PASS |
| Exact-SHA CI | check-runs at aac8e069 | run 48408311784; test + docker success | PASS |
| CI stability | `gh run list --limit 40` | 38 S / 2 F counted; 3F over >=20 product-identical (known arm) | KNOWN-RED (below escalation) |
| Publish channel | `npm view` (exit 1) + Actions secrets | 404; 0 repo secrets; org/env unscoped | UNVERIFIED (owner-gated) |
| Version surfaces | package.json / lock / README / binary | 1.2.0 on all four | PASS |
| Release notes | CHANGELOG preamble | stale counts, no Known-issues heading | BLOCKER (RELEASE-2026-11-15-002) |
| Tags / Releases | ls-remote + `gh release list` | v1.0.0 Release only; v1.1.0 tag-only; no v1.2.0 | STANDING DEBT |
| Release tooling | tree inventory | workflow-only publisher, no repo release script | DOCTRINE GAP (carried) |
| Deploy provenance | dist mtime + `/health` | build tree fresh; loaded revision unprovable | UNVERIFIED (RELEASE-2026-12-01-001) |
| Docs gate | `pnpm run docs:check` | exit 0, 143 files, self-test arms sound | PASS |
