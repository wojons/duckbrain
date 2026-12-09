# DuckBrain release-readiness pass 73 — NO CUT; carry at candidate f11c4e33, tip 81cf488e (tick duckbrain-releng-2026-12-09-22-57-52)

Decision: **NO CUT**. Verify-only lane: no tag, Release object, package publication, image build/push, or service action was performed. Measurements 22:58Z–23:12Z on 2026-12-09. This pass carries the carrier obligation the 22:48Z ledger-only sibling fire explicitly left open ("Board and committed artifact not refreshed this pass").

## Bindings

- Lens: release-readiness/cut-decision pass, not a delivery. Carrier sequence: this artifact first, board carrier second, ledger record third, delivery last. This document claims phase 1 only.
- Authority: `wojons/duckbrain`, `origin/main`; measured tip `81cf488e152bb6cfeaf9d6defea5887f56a47165` (HEAD == `origin/main` == `FETCH_HEAD` after `git fetch origin --tags --prune`; `git status --porcelain` names only the untracked live `duckbrain.db`).
- Product candidate: `f11c4e33883f83a5eba3640e049f57ee530d7d65` — CARRIED (bound at pass 47's correction). `git merge-base --is-ancestor` exits 0 against this tip; zero product-path movement since.
- Baseline tag: `v1.1.0`, peeled `b65ba2e475c106c815d2baab4291983863616e55` (annotated object `6def80e0f0ddfbed700819e25e99a08d7e0e58ca`); fresh `git ls-remote --tags origin` pairs `769fe4ed`→`f985433d` (v1.0.0) and `6def80e0`→`b65ba2e4` (v1.1.0). No `v1.2.0` locally or remotely (`ls-remote | grep -c v1.2.0` = 0).
- Prior certified pass: pass 72 (tick `duckbrain-releng-2026-12-09-22-19-19`), artifact `1e1f7d22` (green run 48421769588), board carrier `81cf488e` — which IS the current tip (its own run is GREEN; see CI).
- Ledger family: namespace `releases`, domain `event`, keys `/releases/duckbrain/duckbrain-releng-<tick>[-passNN]`, partitions `namespaces/releases/event/2026-12/{0001,current}.jsonl`.
- Measured by tick `duckbrain-releng-2026-12-09-22-57-52`.

## Lineage — pass 73 (and two lane-hygiene findings)

- Pass 72 landed its full pair: key `...-22-19-19-pass72` (author `totalwindupflightsystems@gmail.com`, timestamp 22:39:53Z). Its `...-pass72/delivery` sibling is **ABSENT** from the family → pass 72's delivery leg is UNVERIFIED. Reported as lane hygiene, not repaired retroactively.
- **Carrier-less sibling fire at 22:48:00** (`/releases/duckbrain/duckbrain-releng-2026-12-09-22-48-00-readiness`, minted 22:53:37Z, no pass attribute): it measured the SAME tip `81cf488e`, the SAME run 48422197839, the SAME candidate `f11c4e33`, and decided NO_CUT — but committed no artifact and made no board write, and its own body states so. It is corroboration, not a duplicate decision, and its owed carrier is discharged HERE. No `-passNN` ordinal was minted by it, so the numbered series continues from max minted (72) at **pass 73**.
- Distinct fire, not a re-fire: this tick id (`...-22-57-52`) appears in no family key; the 22:48 fire is a different tick. Three fires now sit inside 39 minutes (22:19:19Z, 22:48:00Z, 22:57:52Z) on a lane configured at `cooldown_s`/`cooldown_pin_s` = 86400 — a second measured instance of the admission defect filed as **RELEASE-2026-12-09-001** (an audit event appends to it in this pass's carrier; no new row).
- Prior keys enumerated family-wide before drafting (tail of sorted unique key set): `...-20-19-50-pass68` (+correction/delivery/delivery-receipt), `...-20-43-51-pass69`, `...-21-08-33-readiness`, `...-21-15-15-pass70` (+/delivery), `...-21-47-13-pass71` (+/delivery), `...-22-19-19-pass72`, `...-22-48-00-readiness`.

## Product delta

Filtered product-path diff `f11c4e33..81cf488e` with the structural exclusion set (`:!releng :!.coding-hermes :!reports :!docs/release-evidence-* :!docs/evidence`) returns **0 paths**, exit 0.

Unfiltered, candidate..tip is **28 paths** (27 at pass 72 + pass 72's own artifact/carrier pair): `.coding-hermes/board/{tasks,events}.jsonl`, wave manifests under `.coding-hermes/waves/`, `docs/evidence/daemon-freshness-2026-12-09-ops-tick.json`, and `docs/release-evidence-*.md` artifacts. Every exclusion is structural and verified against the prior evidence commit's real paths; none is reachable from the `package.json` ship list (`bin/duckbrain.js`, `claude/`, `dist/`).

Consequence: no fresh semver decision is owed. The pass-47 proposal stands — **minor v1.2.0**, 0 breaking markers.

## Census (re-derived at the current tip)

Helper: `python3 scripts/conventional-commit-census.py /home/kara/duckbrain b65ba2e4 81cf488e` — exit 0.

- Range: `v1.1.0` peeled `b65ba2e4` .. `81cf488e` = **1,171 non-merge** commits.
- Buckets: feat **75**, fix **107**, perf **25**, chore **330**, docs **124**, test **47**, ci **5**, revert **1**, style **1**; recognized_conventional **715**, other_conventional **396** (board 318, dogfood 22, ops 14, releng 10, evidence 7, qa 7, tables 5, pm 5), non_conventional **60**.
- Breaking: subjects 0, footers 0 — `bump_rule` **minor**. Material (feat+fix+perf) **207**. `sum_check` 1171 = 1171.
- Delta vs pass 72 endpoint `61ba46ff` (1,169): **+2**, exactly its artifact `1e1f7d22` and its carrier `81cf488e`; zero category movement.

## CI — exact-SHA truth (per-SHA, not latest-on-main)

- **Tip `81cf488e` is GREEN.** Run **48422197839** (push, main, created 22:37:30Z), jobs `test: success` and `docker: success`; `gh api repos/wojons/duckbrain/commits/81cf488e.../check-runs` reports both `completed/success` (test started 22:37:34Z, docker 22:42:42Z). This clears pass 72's red of record at `61ba46ff`.
- The `61ba46ff` red (run 48415309364, `Run tests` step, `src/cli/http-mcp-dfmcphttp001.test.ts` `afterAll` ENOTEMPTY teardown) is owned by **INT-CI-105** and did not recur in the next two trees; its tally therefore stays at **2F** across today and is below the 7-failure escalation grade. No new audit event is owed — pass 72 already appended the second-occurrence event.
- Stability window (`gh run list --limit 8` at 23:00Z): **7 success / 1 failure** — the single failure is 48415309364 at product-identical tree `61ba46ff`. Pass 72's wider `--limit 40` reading (36 S / 4 F, two known arms) is carried, not re-taken.
- The README-19-R4 concurrent-search DuckDB FTS lock arm (RELEASE-2026-11-15-006 / INT-CI-106 / QA-DUCKBRAIN-033) recorded no new occurrence in this window; the three known reds remain the pass-72 set.

## Publish channel

Carried **UNVERIFIED**, not re-asserted as absence:

- `npm view duckbrain version` at 23:01Z: `npm error 404` (name unresolvable now — proves neither that it was never published nor that publishing would fail).
- `gh api repos/wojons/duckbrain/actions/secrets --jq .total_count` = **0** — repository scope only; organization and environment scopes NOT inspected.
- `.github/workflows/release.yml` order is unchanged (product tree unchanged since pass 47): tag-on-main CI verify, CLI build, registry publish with `NODE_AUTH_TOKEN` from `secrets.NPM_TOKEN`, then Release creation. A registry step ahead of Release creation keeps an orphaned tag a RISK, not a proven outcome.
- Owner-gated debt: **RELEASE-2026-11-15-001** (P1, `deferred: true`, `defer_review_by: 2026-12-15`). Nothing this pass could move it.

## Version surfaces (all re-read fresh)

- `package.json` → `1.2.0`; `package-lock.json` → `1.2.0` at both `.version` and `.packages[""].version`; `README.md` badge → `version-1.2.0-blue`; `node bin/duckbrain.js --version` → `duckbrain v1.2.0`. All four surfaces now agree, and with RELEASE-VERSION-001 (`complete`).
- State change vs the 2026-11-16 wording of RELEASE-2026-11-15-002: the lockfile drift it named (lock 1.1.0) is **repaired** in the tree. The remaining items of that row — stale CHANGELOG preamble and missing Known-issues heading — are unchanged, so the row stands.
- Note on the binary probe: `node bin/duckbrain.js --version` printed `[duckbrain] Cleared stale DuckDB connections` to stdout before the banner. That is the CLI's startup cleanup on the shared checkout; it touched no product file and no release artifact. Disclosed, not treated as mutation-free.

## Release notes

- `CHANGELOG.md` `## [1.2.0] - 2026-11-03` preamble still states 397 commits / 379 non-merge / 28 feat / 35 fix / 4 perf / 67 material against this pass's measured 1,171 / 75 / 107 / 25 / 207. No `Known issues` heading exists. **RELEASE-2026-11-15-002** (P2, worker-executable, already owned) stands. The mandatory Known-issues material is this artifact's open-findings set.

## Release surface and tooling

- Remote tags: `v1.0.0` (object 769fe4ed → commit f985433d) and `v1.1.0` (object 6def80e0 → commit b65ba2e4); no `v1.2.0`. `gh release list --repo wojons/duckbrain` = v1.0.0 only (Latest, published 2026-09-21T20:05:43Z). v1.1.0 remains tag-only → **RELEASE-2026-11-15-003**.
- Release tooling re-inspected: `.github/workflows/{ci,release,perf-baseline,recall-benchmark}.yml` are the only automation. No `Makefile`, no `goreleaser*`/`.goreleaser*`, no `scripts/release*`, no release/publish/bump npm script (package.json scripts: build/dev/docker/docs/ops/sdk/smoke/start/stop/test families only). Standing repo doctrine gap (DuckBrain ships no release script of its own); cited by path only, never invoked from a verify-only pass — and it offers no dry-run mode, so there is nothing safe to exercise.

## GitReins and dogfood

- No verdict binds tip `81cf488e`: full-40-hex grep over `refs/gitreins/history -- '*/verdict.json'` returns empty, exit 1 (status captured before any pipeline).
- Positive control on the same store and pathspec: the same grep for candidate `f11c4e33` returns `refs/gitreins/history:.gitreins/history/2026-12-09/3ac6d2bc/verdict.json` (control exit 0), so the store and pathspec are sound and the tip result is a real no-match. That candidate verdict remains task-scoped FAIL disclosed-not-credited (INT-CI-103 cap class).
- Dogfood: newest battery is still `docs/dogfood/2026-11-26-231341-integration.md`; no battery binds the candidate or the tip by measured HEAD → **RELEASE-2026-11-15-005**.

## Deployed surface

- Listener `:3000` = node pid **176825**, elapsed 2d12:24 at 23:00Z (started 2026-12-07 ~10:36Z); one uninterrupted process across passes 57-73. Co-resident `bin/duckbrain.js stdio` children (2323883, 2324044, 4189610) are long-lived MCP stdio servers, not runners.
- `dist/bin/duckbrain.js` mtime 2026-12-09T08:07:24Z with **0** newer `src`/`bin` `.ts` files → the BUILD TREE is fresh relative to the working tree. The LOADED JavaScript revision is **UNVERIFIED**: `/health` carries no commit or build-id field → **RELEASE-2026-12-01-001**.
- `/health` one sample 23:00:19Z: HTTP 200 in ~7 ms, `status=healthy`, `embedding.healthy=true` (openai / qwen/qwen3-embedding-8b), `keys_error=null`, `uptime=217237s`, `deadline_exceeded=[]`. Both-directions evidence unchanged from pass 63's audit event 9095 on RELEASE-2026-11-16-002, so no second event is appended.

## Mirror, board census, contention

- `ghgitlab` (GitLab mirror) `171 ahead / 0 behind` origin/main at 23:01Z — one-sided lag by design (manual sync), not divergence.
- `tasks.jsonl` = **699 rows** (602 complete / 66 pending / 15 in_progress / 16 blocked) — +1 vs pass 72's 698, exactly the P3 row `RELEASE-2026-12-09-001` pass 72 filed. No other census movement.
- Contention census at 23:02Z (`scripts/contention-census.sh /home/kara/duckbrain`): **zero** runner matches naming the checkout. cwd owners are the `:3000` daemon family (176825 + stdio children 2323883/2324044/4189610) plus one transient pid that had already exited between the sweep and attribution. Newest wave manifest `duckbrain-foreman-2026-12-09-05-25-07` (mtime 02:10:34, base_sha 607c6c13) names no worktree. Measurement unblocked.

## Docs gate

- `pnpm run docs:check` exit **0** over 144 docs files pre-artifact (this one makes 145); self-test RED arms flag 4 defect classes + version drift + 4 unresolvable citation forms + a CHANGELOG fence, every GREEN arm passed.

## Open blockers (in driver order, with owning rows)

1. **Publish channel** — UNVERIFIED (npm 404 + 0 repository secrets + org/env scopes uninspected; registry step precedes Release creation). **RELEASE-2026-11-15-001** (P1, owner-gated, deferred 2026-12-15).
2. **Release notes** — CHANGELOG preamble stale (1,171/75/107/25/207 measured vs 397/379/28/35/4 written), no Known-issues heading; lockfile-drift item repaired. **RELEASE-2026-11-15-002** (P2, worker-executable, already owned).
3. Standing debts, not cut gates: deploy provenance **RELEASE-2026-12-01-001**, health coupling **RELEASE-2026-11-16-002**, v1.1.0 Release backfill **RELEASE-2026-11-15-003**, dogfood pedigree **RELEASE-2026-11-15-005**, README-19-R4 flake arm **RELEASE-2026-11-15-006 / INT-CI-106 / QA-DUCKBRAIN-033**, http-mcp teardown arm **INT-CI-105**.
4. Lane-level: **RELEASE-2026-12-09-001** (P3) — lane admission/cadence defect; fleet-ops work, not DuckBrain product work. This pass adds its second measured instance as an audit event.

Authorization is not the blocker (standing minor authority, **RELEASE-2026-10-26-001**). No major bump is proposed: 0 breaking subjects and 0 breaking footers, so no owner confirmation is owed for v1.2.0. The cut remains held by gate 1 (owner money) and gate 2 (worker-executable, already owned) — unchanged from passes 47–72.

## Rule-fired lines

- Unchanged product paths + unchanged gates → carry, not re-decide; census re-derived only because bookkeeping commits move full-history totals.
- A carrier-less sibling fire that measured the same tip/run/candidate is corroboration; it does not mint the decision's carrier, so this pass owes it and names it in lineage.
- A missing `-passNN/delivery` sibling is a measured lane-hygiene gap for that fire and is never repaired retroactively.
- A tip red that clears on the next product-identical tree folds into the owning arm's tally; the tally does not move, and no new event is minted for an unchanged count.
- A fleet-wide condition whose fix lives on another plane (scheduler admission) gets events on its existing row, never a per-fire duplicate row.
- A probe that answers "the surface cannot be measured" (loaded revision, publish credentials beyond repository scope) is recorded UNVERIFIED, never clean.

## Side effects

No tag created, moved or deleted; no Release object; no package publication; no image build or push; no service restart or unit action; no product file touched; no existing row closed; wave budget 2 unused (verify-only lane, no worker dispatched).

## Planned writes (not yet claimed)

- Board carrier: rolling row **RELEASE-2026-11-09-001** note append + structured `detail` refresh (pass 73, tip `81cf488e`, CI run 48422197839 GREEN, census 1,171/75/107/25, blockers); audit event on **RELEASE-2026-12-09-001** naming the 22:48:00Z and 22:57:52Z fires as the second measured instance. (The row's stored `detail` still says pass 71 / tip `aac8e069`; this refresh repairs that stale binding.)
- Ledger: `/releases/duckbrain/duckbrain-releng-2026-12-09-22-57-52-pass73` and its `/pass73/delivery` sibling in namespace `releases`, domain `event`, minted after both carriers push and their CI reaches terminal state.
- Delivery: report to the duckbrain-releng delivery thread (`telegram:-1003310984808:118900`) after the ledger readback.

## Evidence table

| Gate | Probe | Reading | Status |
|---|---|---|---|
| Tip identity | `git rev-parse HEAD origin/main FETCH_HEAD` | 81cf488e on all three, tree clean but `duckbrain.db` | PASS |
| Product delta | filtered diff f11c4e33..81cf488e | 0 paths (28 unfiltered, all bookkeeping) | PASS (carry) |
| Semver census | census helper, v1.1.0-peeled..tip, rc 0 | 1,171 non-merge; 75/107/25; breaking 0; minor | PASS |
| Exact-SHA CI at tip | run 48422197839 + check-runs at 81cf488e | test success, docker success, completed | PASS |
| Prior tip red | run 48415309364 at 61ba46ff | INT-CI-105 arm; no recurrence; tally 2F | KNOWN ARM (unchanged) |
| CI stability | run list --limit 8 | 7 S / 1 F (the known arm) | PASS (window) |
| Publish channel | registry read + Actions secrets | 404 on the name; 0 repo secrets; org/env unscoped | UNVERIFIED (owner-gated) |
| Version surfaces | package.json / lock / README / binary | 1.2.0 on all four | PASS |
| Release notes | CHANGELOG preamble | stale counts, no Known-issues heading | BLOCKER (RELEASE-2026-11-15-002) |
| Tags / Releases | ls-remote + release list | v1.0.0 Release only; v1.1.0 tag-only; no v1.2.0 | STANDING DEBT |
| Release tooling | tree inventory | workflow-only publisher, no repo release script | DOCTRINE GAP (carried) |
| Deploy provenance | dist mtime + /health | build tree fresh; loaded revision unprovable | UNVERIFIED (RELEASE-2026-12-01-001) |
| GitReins | full-40 grep over history ref | no tip verdict; positive control hits 3ac6d2bc | UNVERIFIED (no candidate verdict) |
| Dogfood | docs/dogfood newest | 2026-11-26, binds neither candidate nor tip | UNVERIFIED (RELEASE-2026-11-15-005) |
| Docs gate | `pnpm run docs:check` | exit 0, 144 files, RED/GREEN arms sound | PASS |
| Lane admission | scheduler cadence vs 3 fires in 39 min | 22:19:19Z / 22:48:00Z / 22:57:52Z on 86400s cooldown | NEW INSTANCE (RELEASE-2026-12-09-001) |
