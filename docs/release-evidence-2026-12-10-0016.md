# DuckBrain release-readiness pass 74 — NO CUT; carry at candidate f11c4e33, tip 622714c8 (tick duckbrain-releng-2026-12-10-00-16-15)

Decision: **NO CUT**. Verify-only lane: no tag, Release object, package publication, image build/push, or service action was performed. Measurements 00:17Z–00:25Z on 2026-12-10.

## Bindings

- Lens: release-readiness/cut-decision pass, not a delivery. Carrier sequence: this artifact first, board carrier second, ledger record third, delivery last. This document claims phase 1 only.
- Authority: `wojons/duckbrain`, `origin/main`; measured tip `622714c8a49442d1aa4b2f5a91fec5c3b85be578` (HEAD == `origin/main` after `git fetch origin main`; no advance; `git status --porcelain` names only the untracked live `duckbrain.db`).
- Product candidate: `f11c4e33883f83a5eba3640e049f57ee530d7d65` — CARRIED (bound at pass 47's correction). Ancestor of this tip; zero product-path movement.
- Baseline tag: `v1.1.0`, peeled `b65ba2e475c106c815d2baab4291983863616e55` (annotated object `6def80e0f0ddfbed700819e25e99a08d7e0e58ca`); fresh `git ls-remote --tags origin` pairs `769fe4ed`→`f985433d` (v1.0.0) and `6def80e0`→`b65ba2e4` (v1.1.0, matching local peels). No `v1.2.0` locally or remotely.
- Prior certified pass: pass 73 (tick `duckbrain-releng-2026-12-09-22-57-52`), artifact `8462f4f8154b807e284626ea52a664a892e118b5` (green run 48427637404), board carrier `622714c8` — which IS the current tip (its own run 48428367083 is GREEN).
- Ledger family: namespace `releases`, domain `event`, keys `/releases/duckbrain/duckbrain-releng-<tick>[-passNN]`, partitions `namespaces/releases/event/2026-12/{0001,current}.jsonl`.
- Measured by tick `duckbrain-releng-2026-12-10-00-16-15`.

## Lineage — pass 74 and three carrier-less fires

- Pass 73 landed its full pair: artifact `8462f4f8` + board carrier `622714c8` (the current tip), and minted `...-22-57-52-pass73` plus its `.../pass73/delivery` sibling → its delivery leg is verified.
- **Three carrier-less ledger-only fires** sit between pass 73 and this pass, each minting a `-readiness` key and nothing else:
  - `duckbrain-releng-2026-12-09-23-32-49-readiness` (minted 2026-12-09T23:37:09.006Z)
  - `duckbrain-releng-2026-12-09-23-58-23-readiness` (minted 2026-12-10T00:05:41.074Z)
  - `duckbrain-releng-2026-12-10-00-08-20-readiness` (minted 2026-12-10T00:12:56.546Z)
- All three measured the SAME tip `622714c8`, the SAME run 48428367083 and the SAME census 1173/75/107/25, and all decided NO CUT. That is corroboration, not duplication. None of them claimed a pass ordinal, so the numbered series continues from max minted (73) at **pass 74**. The 00:08:20 fire declared itself partial ("no new committed artifact or board update; delivery receipt not established") and owed measurements it left open — run 48428367083 is now terminal success, so its open CI leg is discharged here by re-read, not by quoting it.
- Cadence: **seven fires in 117 minutes** since 22:19:19Z (22:19:19, 22:48:00, 22:57:52, 23:32:49, 23:58:23, 00:08:20, 00:16:15) on a lane configured at `cooldown_s` = `cooldown_pin_s` = 86400. This is the largest measured instance of the admission defect filed as **RELEASE-2026-12-09-001** (P3); an audit event appends to that row in this pass's carrier. No new row.

## Product delta

Filtered product-path diff `f11c4e33..622714c8` with the structural exclusion set (`:!releng :!.coding-hermes :!.gitreins :!reports :!docs/release-evidence-* :!docs/evidence`) returns **0 paths**, exit 0.

Unfiltered, candidate..tip is **29 paths** (28 at pass 73 + pass 73's own artifact/carrier pair): `.coding-hermes/board/{tasks,events}.jsonl`, wave manifests under `.coding-hermes/waves/`, `docs/evidence/daemon-freshness-2026-12-09-ops-tick.json`, and `docs/release-evidence-*.md` artifacts. Every exclusion is structural and verified against the prior evidence commit's real paths; none is reachable from the `package.json` ship list (`bin/duckbrain.js`, `claude/`, `dist/`).

Consequence: no fresh semver decision is owed. The pass-47 proposal stands — **minor v1.2.0**, 0 breaking markers, so no major is proposed and no owner confirmation is owed for the bump.

## Census (re-derived at the current tip)

Helper: `python3 scripts/conventional-commit-census.py /home/kara/duckbrain b65ba2e4 622714c8` — exit 0.

- Range: `v1.1.0` peeled `b65ba2e4` .. `622714c8` = **1,173 non-merge** commits.
- Buckets: feat **75**, fix **107**, perf **25**, test **47**, revert **1**, style **1**; recognized_conventional **717**, other_conventional **396** (board 318, dogfood 22, ops 14, releng 10, evidence 7, qa 7, tables 5, pm 5), non_conventional **60**.
- Breaking: subjects 0, footers 0 — `bump_rule` **minor**. Material (feat+fix+perf) **207**. `sum_check` 1173 = 1173.
- Delta vs pass 73 endpoint `81cf488e` (1,171): **+2**, exactly its artifact `8462f4f8` and its carrier `622714c8`; zero category movement.

## CI — exact-SHA truth (per-SHA, not latest-on-main)

- **Tip `622714c8` is GREEN.** Run **48428367083** (push, main, created 23:13:43Z), `gh run list --commit <full sha>` returns it `completed/success`; `gh api repos/wojons/duckbrain/commits/622714c8.../check-runs` reports `test: success` (23:18:34Z) and `docker: success` (23:19:28Z).
- **Candidate `f11c4e33`** re-probed: both check-runs read `success`. Product tree identical to the tip, so the tip run is the candidate-equivalent receipt.
- Stability window (`gh run list --limit 40` at 00:21Z): **36 success / 4 failures**. Newest-20 subset: **18 success / 2 failures**. Every failing tree has a **zero** filtered product-path delta against the candidate (verified per SHA this pass), i.e. product-identical:
  - 48415309364 at `61ba46ff` — job `test` failed at step **"Run tests"**, docker skipped. Identity: `src/cli/http-mcp-dfmcphttp001.test.ts > DF-MCP-HTTP-001 stateless MCP transport`, `Error: ENOTEMPTY: directory not empty, rmdir '/tmp/duckbrain-mcp-http-lMM4G3/namespaces'` (annotation + `--log-failed`), counters `Test Files 1 failed | 365 passed (366)`, `Tests 3108 passed (3108)` — a teardown failure with every test passing. Owned by **INT-CI-105**; no recurrence on the four later trees, tally stays **2F**.
  - 48390904672 at `01898dbb`, 48313291696 at `b1be81e9`, 48309245537 at `a552614b` — the README-19-R4 concurrent-search DuckDB FTS lock arm ("8 concurrent processes x 3 searches each all exit 0 with the full hit set", `Conflicting lock is held` on `.search/fts.duckdb`). FLAKY-ARM tally **3F** over 20+ passing product-identical trees, below the 7-failure escalation grade; already named in **RELEASE-2026-11-15-006 / INT-CI-106 / QA-DUCKBRAIN-033** → no duplicate row, no new event.
- No new red this pass; no attribution owed for a run that post-dates this artifact's commit.

## Publish channel

Carried **UNVERIFIED**, not re-asserted as absence:

- `npm view duckbrain version` at 00:20Z: `npm error 404` (name unresolvable now — proves neither that it was never published nor that publishing would fail).
- `gh api repos/wojons/duckbrain/actions/secrets --jq .total_count` = **0** — repository scope only; organization and environment scopes NOT inspected.
- `.github/workflows/release.yml` order is unchanged (product tree unchanged since pass 47): registry publish with `NODE_AUTH_TOKEN` from `secrets.NPM_TOKEN` precedes Release creation, so an absent credential keeps an orphaned tag a RISK, not a proven outcome.
- Owner-gated debt: **RELEASE-2026-11-15-001** (P1, `deferred: true`, `defer_review_by: 2026-12-15`). Nothing this pass could move it.

## Version surfaces (all re-read fresh)

- `package.json` → `1.2.0`; `package-lock.json` → `1.2.0` at both `.version` and `.packages[""].version`; `README.md:3` badge → `version-1.2.0-blue`; `node bin/duckbrain.js --version` → `duckbrain v1.2.0`. All four agree (RELEASE-VERSION-001 stays `complete`).
- Disclosure on that binary probe: it printed `[duckbrain] Cleared stale DuckDB connections` before the banner — the CLI's startup cleanup on the shared checkout. No product file and no release artifact was touched; the probe is not described as mutation-free.

## Release notes

- `CHANGELOG.md` `## [1.2.0] - 2026-11-03` preamble still states 397 commits / 379 non-merge / 28 feat / 35 fix / 4 perf / 67 material against this pass's measured 1,173 / 75 / 107 / 25 / 207. `grep -ic 'known issues' CHANGELOG.md` = **0** (exit 1). **RELEASE-2026-11-15-002** (P2, worker-executable, already owned) stands; the lockfile-drift item it also named is repaired in this tree. The mandatory Known-issues material is this artifact's open-findings set.

## Release surface and tooling

- Remote tags re-probed: `v1.0.0` (object 769fe4ed → commit f985433d) and `v1.1.0` (object 6def80e0 → commit b65ba2e4); peels match local; no `v1.2.0`. `gh release list --repo wojons/duckbrain` = **v1.0.0 only** (Latest, 2026-09-21T20:05:43Z). v1.1.0 remains tag-only → **RELEASE-2026-11-15-003**.
- Tooling re-inspected: `.github/workflows/*.yml` are the only automation. No `Makefile`, no `goreleaser*`/`.goreleaser*`, no `scripts/release*`, no release/publish/bump npm script — DuckBrain still ships no release script of its own (standing repo doctrine gap). Cited by path only, never invoked from a verify-only pass; it also offers no dry-run mode, so there is nothing safe to exercise.

## GitReins and dogfood

- No verdict binds tip `622714c8`: full-40-hex `git grep` over `refs/gitreins/history -- '*/verdict.json'` → empty, **rc 1** (status captured before any pipeline). The same probe for pass 73's artifact `8462f4f8` is also empty (rc 1).
- Positive control on the same store and pathspec: the same grep for candidate `f11c4e33` returns `refs/gitreins/history:.gitreins/history/2026-12-09/3ac6d2bc/verdict.json` → the store and pathspec are sound, so the tip result is a real no-match. That candidate verdict remains task-scoped FAIL, disclosed and not credited (INT-CI-103 cap class). Store size: 800 commits under `refs/gitreins/history`.
- Dogfood: newest battery is still `docs/dogfood/2026-11-26-231341-integration.md`; no battery binds the candidate or the tip by measured HEAD → **RELEASE-2026-11-15-005**.

## Deployed surface

- Listener `:3000` = node pid **176825** (`ss -ltnp`), started 2026-12-07 05:39:40 -0500 (10:39:40Z), elapsed 222,043 s at 00:20Z — one uninterrupted process across passes 57–74. Co-resident `bin/duckbrain.js stdio` children (2323883, 2324044, 4189610) are long-lived MCP stdio servers, not runners.
- `dist/bin/duckbrain.js` mtime 2026-12-09 08:07:24 -0500 (13:07:24Z) with **0** newer `src`/`bin` `.ts` files → the BUILD TREE is fresh relative to the working tree. The LOADED JavaScript revision is **UNVERIFIED**: `/health` carries no commit or build-id field → **RELEASE-2026-12-01-001**.
- `/health` 00:20:24.987Z: HTTP **200** in 0.59 s wall (curl `time_total`), `status=healthy`, `embedding.healthy=true` (openai / `qwen/qwen3-embedding-8b`, provider note `ok`), `keys_error=null`, `uptime=222043.76`, `deadline_exceeded=[]`. Both-directions evidence unchanged from pass 63's audit event 9095 on RELEASE-2026-11-16-002, so no second event is appended.

## Mirror, board census, contention

- `ghgitlab` (GitLab mirror) = **173 ahead / 0 behind** `origin/main` — one-sided lag by design (manual sync), not divergence.
- `tasks.jsonl` = **699 rows** (602 complete / 66 pending / 15 in_progress / 16 blocked) — unchanged vs pass 73; no census movement.
- Contention census (`scripts/contention-census.sh /home/kara/duckbrain`): **zero** runner matches naming the checkout. cwd owners are the `:3000` daemon family (pid 176825 + stdio children 2323883/2324044/4189610). Newest wave manifest `duckbrain-foreman-2026-12-09-05-25-07` (mtime 2026-12-09 02:10:34, base_sha `607c6c13`) names no worktree. Measurement unblocked.

## Docs gate

- `pnpm run docs:check` exit **0** — `README.md` + `CHANGELOG.md` + 145 `docs/*.md` files; self-test RED arms flagged 4 defect classes + version drift + 4 unresolvable citation forms + a CHANGELOG fence, every GREEN arm passed.

## Open blockers (driver order, with owning rows)

1. **Publish channel** — UNVERIFIED (npm 404 + 0 repository secrets + org/env scopes uninspected; registry step precedes Release creation). **RELEASE-2026-11-15-001** (P1, owner-gated, deferred 2026-12-15).
2. **Release notes** — CHANGELOG preamble stale (1,173/75/107/25/207 measured vs 397/379/28/35/4 written), no Known-issues heading. **RELEASE-2026-11-15-002** (P2, worker-executable, already owned).
3. Standing debts, not cut gates: deploy provenance **RELEASE-2026-12-01-001**, health coupling **RELEASE-2026-11-16-002**, v1.1.0 Release backfill **RELEASE-2026-11-15-003**, dogfood pedigree **RELEASE-2026-11-15-005**, README-19-R4 flake arm **RELEASE-2026-11-15-006 / INT-CI-106 / QA-DUCKBRAIN-033**, http-mcp teardown arm **INT-CI-105**.
4. Lane-level: **RELEASE-2026-12-09-001** (P3) — admission/cadence defect; fleet-ops work, not DuckBrain product work. This pass adds the seven-fires-in-117-minutes instance as an audit event.

Authorization is not the blocker (standing minor authority, **RELEASE-2026-10-26-001**). No major bump is proposed. The cut remains held by gate 1 (owner money/credentials) and gate 2 (worker-executable, already owned) — unchanged from passes 47–73.

## Rule-fired lines

- Unchanged product paths + unchanged gate state → carry, not re-decide; the census is re-derived because bookkeeping commits move full-history totals.
- A carrier-less sibling that measured the same tip, run and counters is corroboration; it does not mint the decision's carrier, so this pass owes it and names each one in lineage.
- A failed step is not a test identity: each red is attributed by step name plus failure-summary counters, and a teardown ENOTEMPTY with `Tests 3108 passed` is identified as such, not as a functional failure.
- A tip red on a product-identical tree folds into the owning arm's tally; an unchanged count mints no new event.
- A fleet-wide condition whose fix lives on another plane (scheduler admission) gets events on its existing row, never a per-fire duplicate row.
- A probe that answers "the surface cannot be measured" (loaded revision, publish credentials beyond repository scope) is recorded UNVERIFIED, never clean.

## Side effects

No tag created, moved or deleted; no Release object; no package publication; no image build or push; no service restart or unit action; no product file touched; no existing row closed; no worker dispatched (wave budget 2 unused — verify-only lane).

## Planned writes (not yet claimed)

- Board carrier: rolling row **RELEASE-2026-11-09-001** — title refresh, note append, structured `detail` refresh (pass 74, tip `622714c8`, CI run 48428367083 GREEN, census 1,173/75/107/25, blockers); audit event on **RELEASE-2026-12-09-001** naming the five fires measured since 22:19:19Z on an 86400 s cooldown (the row's stored `detail` currently says pass 73 / tip `81cf488e`; this refresh repairs that stale binding).
- Ledger: `/releases/duckbrain/duckbrain-releng-2026-12-10-00-16-15-pass74` and its `/pass74/delivery` sibling in namespace `releases`, domain `event`, minted after both carriers push and their CI reaches terminal state.
- Delivery: report to the duckbrain-releng delivery thread (`telegram:-1003310984808:118900`) after the ledger readback.

## Evidence table

| Gate | Probe | Reading | Status |
|---|---|---|---|
| Tip identity | `git rev-parse HEAD origin/main` | both `622714c8`, tree clean but `duckbrain.db` | PASS |
| Product delta | filtered diff f11c4e33..622714c8 | 0 paths (29 unfiltered, all bookkeeping) | PASS (carry) |
| Semver census | census helper, v1.1.0-peeled..tip, rc 0 | 1,173 non-merge; 75/107/25; breaking 0; minor | PASS |
| Exact-SHA CI at tip | run 48428367083 + check-runs at 622714c8 | test success 23:18:34Z, docker success 23:19:28Z | PASS |
| Candidate CI | check-runs at f11c4e33 | test + docker success | PASS (tree-identical) |
| CI stability | run list --limit 40 | 36 S / 4 F, all four on product-identical trees | KNOWN ARMS |
| Publish channel | registry read + Actions secrets | 404 on the name; 0 repo secrets; org/env unscoped | UNVERIFIED (owner-gated) |
| Version surfaces | package.json / lock / README / binary | 1.2.0 on all four | PASS |
| Release notes | CHANGELOG preamble | stale counts, no Known-issues heading | BLOCKER (RELEASE-2026-11-15-002) |
| Tags / Releases | ls-remote + release list | v1.0.0 Release only; v1.1.0 tag-only; no v1.2.0 | STANDING DEBT |
| Release tooling | tree inventory | workflow-only publisher, no repo release script | DOCTRINE GAP (carried) |
| Deploy provenance | dist mtime + /health | build tree fresh; loaded revision unprovable | UNVERIFIED (RELEASE-2026-12-01-001) |
| GitReins | full-40 grep over history ref | no tip verdict (rc 1); positive control hits 3ac6d2bc | UNVERIFIED (no candidate verdict) |
| Dogfood | docs/dogfood newest | 2026-11-26, binds neither candidate nor tip | UNVERIFIED (RELEASE-2026-11-15-005) |
| Docs gate | `pnpm run docs:check` | exit 0, 145 docs files, RED/GREEN arms sound | PASS |
| Lane admission | scheduler cadence vs fires | 7 fires in 117 min on 86400 s cooldown | NEW INSTANCE (RELEASE-2026-12-09-001) |
