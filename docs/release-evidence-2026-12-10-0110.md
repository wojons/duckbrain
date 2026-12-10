# DuckBrain release-readiness pass 76 — NO CUT; carry at candidate f11c4e33, tip 964e816f (tick duckbrain-releng-2026-12-10-01-03-50)

Decision: **NO CUT**. Verify-only lane: no tag, Release object, package publication, image build/push, or service action was performed. Measurements 01:05Z–01:14Z on 2026-12-10.

## Bindings

- Lens: release-readiness/cut-decision pass, not a delivery. Carrier sequence: this artifact first, board carrier second, ledger record third, delivery last. This document claims phase 1 only.
- Authority: `wojons/duckbrain`, `origin/main`; measured tip `964e816f6c625e627d3917d47874c70086cdbd58` (HEAD == `origin/main` after `git fetch origin main`; no advance; `git status --porcelain` names only the untracked zero-byte `duckbrain.db`).
- Product candidate: `f11c4e33883f83a5eba3640e049f57ee530d7d65` — CARRIED (pass-47 binding). Strict ancestor of this tip; zero product-path movement.
- Baseline tag: `v1.1.0`, peeled `b65ba2e475c106c815d2baab4291983863616e55` (annotated object `6def80e0f0ddfbed700819e25e99a08d7e0e58ca`); fresh `git ls-remote --tags origin` pairs `769fe4ed`→`f985433d` (v1.0.0) and `6def80e0`→`b65ba2e4` (v1.1.0, matching local peels). No `v1.2.0` locally or remotely.
- Predecessor of record: pass 74 (tick `duckbrain-releng-2026-12-10-00-16-15`), artifact `fab58d891434d408b328709d442e25a10b6849c4`, board carrier `964e816f` — which IS the current tip.
- Ledger family: namespace `releases`, domain `event`, keys `/releases/duckbrain/duckbrain-releng-<tick>[-passNN]`, partitions `namespaces/releases/event/2026-12/{0001,current}.jsonl`.
- Measured by tick `duckbrain-releng-2026-12-10-01-03-50`.

## Lineage — pass 75 fired 2m47s earlier and left its delivery leg open

- Family enumeration over both 2026-12 shards: **102 distinct duckbrain keys**, max numbered ordinal **75**. This pass is **76**.
- **Pass 75** (tick `duckbrain-releng-2026-12-10-00-54-59`, key minted 01:01:03.504Z) measured the SAME tip `964e816f`, the SAME run `48439376620`, the SAME census 1176, and decided NO CUT. It declared `carrier: null`, `artifact: null`, `board_write: null` and minted **no `/pass75/delivery` sibling** — so its delivery leg is **UNVERIFIED** and is named here as lane hygiene, not retroactively receipted.
- A further carrier-less fire, `duckbrain-releng-2026-12-10-00-49-10` (readiness key minted 00:52:36Z), sits between pass 74 and pass 75 and also landed no artifact.
- Fires since 22:00Z, from the partition enumeration: 21-47-13, 22-19-19, 22-48-00 (readiness), 22-57-52, 23-32-49 (readiness), 23-58-23 (readiness), 00-08-20 (readiness), 00-16-15 (pass 74), 00-49-10 (readiness), 00-54-59 (pass 75), 01-03-50 (this pass) — **11 fires in ~204 minutes** on lane `duckbrain-releng` configured at `cooldown_s` = `cooldown_pin_s` = 86400. Fourth measured instance of the admission defect owned by **RELEASE-2026-12-09-001** (P3). No new row and no second event: that row's 9102 already records the seven-fires-in-117-minutes instance and this pass adds no new failure class.
- This pass is a **re-fire over an unchanged tip**, and is treated as carry plus one repair: the rolling row's structured `detail` still binds pass 74 / tip `622714c8` (pass 75 landed no board write), so this pass's carrier refreshes it.

## Product delta

Filtered product-path diff `f11c4e33..964e816f` with the structural exclusion set (`:!releng :!.coding-hermes :!.gitreins :!reports :!docs/release-evidence-* :!docs/evidence`) returns **0 paths**, exit 0.

Unfiltered, candidate..tip is **30 paths** (pass 75's artifact + pass 74's evidence/carrier pair + `INT-CI-105` acceptance rewrite at `94079e08` + wave manifests under `.coding-hermes/waves/`). The `94079e08` change touches only `.coding-hermes/board/tasks.jsonl` (1 line: `INT-CI-105` acceptance rewritten to be executable, note appended). No exclusion is reachable from the `package.json` ship surface.

Consequence: no fresh semver decision is owed. The pass-47 proposal stands — **minor v1.2.0**, 0 breaking markers, so no major is proposed and no owner confirmation is owed for the bump.

## Census (re-derived at the current tip)

Helper: `python3 scripts/conventional-commit-census.py /home/kara/duckbrain b65ba2e4 964e816f` — exit 0.

- Range: `v1.1.0` peeled `b65ba2e4` .. `964e816f` = **1,176 non-merge** commits (`sum_check` 1176 = 1176).
- Buckets: feat **75**, fix **107**, perf **25**, test **47**, revert **1**, style **1**; recognized_conventional **720**, other_conventional **396** (board 318, dogfood 22, ops 14, releng 10, evidence 7, qa 7, tables 5, pm 5), non_conventional **60**.
- Breaking: subjects 0, footers 0 — `bump_rule` **minor**. Material (feat+fix+perf) **207**.
- Delta vs pass 74 endpoint `622714c8` (1,173): **+3** — pass 74's artifact, the `INT-CI-105` acceptance rewrite, and pass 74's board carrier. Zero category movement.

## CI — exact-SHA truth (per-SHA, not latest-on-main)

- **Tip `964e816f` is GREEN.** Run **48439376620** (push, main, created 00:23:58Z), `gh run list --commit <full sha>` returns `completed/success`; `gh api repos/wojons/duckbrain/commits/964e816f.../check-runs` reports `test: success` (00:28:10Z) and `docker: success` (00:29:01Z). Pass 74 could only cite `622714c8`'s run 48428367083; both tips are green.
- **Candidate `f11c4e33`**: product tree identical to the tip, so the tip run is the candidate-equivalent receipt.
- Stability window (`gh run list --limit 40` at 01:12Z): **37 success / 3 failures**. Newest-20 subset: **18 success / 2 failures**. Every failing tree has a **zero** filtered product-path delta against the candidate (re-verified per SHA this pass; all three are ancestors of the tip):
  - 48415309364 at `61ba46ff` — job `test` failed at step **"Run tests"**, docker skipped. Identity: `src/cli/http-mcp-dfmcphttp001.test.ts > DF-MCP-HTTP-001 stateless MCP transport`, `ENOTEMPTY: directory not empty, rmdir '/tmp/duckbrain-mcp-http-*/namespaces'` — a teardown failure with every test passing. Owned by **INT-CI-105** (now carrying executable acceptance). No recurrence since; arm tally **1F** in this window.
  - 48390904672 at `01898dbb` and 48313291696 at `b1be81e9` — the README-19-R4 concurrent-search DuckDB FTS lock arm (`Conflicting lock is held` on `.search/fts.duckdb`). FLAKY-ARM tally **2F** in this 40-run window. **The count fell from pass 74's 3F because the window SLID, not because an arm was fixed** — the older `a552614b` red (48309245537) dropped out of range while two green runs entered. Below the 7-failure escalation grade; already named in **RELEASE-2026-11-15-006 / INT-CI-106 / QA-DUCKBRAIN-033** → no duplicate row, no new event.

## LIVE STATE CHANGE — `/health` answered 503 degraded, then 200 healthy (new evidence)

- 01:07:00.011Z: `/health` **HTTP 503**, `status=degraded`, `embedding.healthy=false`, provider `openai` note: "timeout: the embed probe exceeded its 8000ms health budget (health-probe budget, NOT DUCKBRAIN_EMBEDDING_TIMEOUT_MS) — the provider may still be usable for real queries". `keys_error=null`, `deadline_exceeded=[]`.
- 01:07:5x–01:08:2xZ, three consecutive probes: **HTTP 200**, `status=healthy`, `embedding.healthy=true`, provider note `ok` (first probe wall 2.77 s, then 0.004 s / 0.003 s).
- Both directions measured on ONE build, minutes apart, with no deploy between them. Passes 74 and 75 both read HTTP 200 healthy at 00:20Z and ~01:05Z, so this is the first degraded reading in the recent record. Cause is provider latency against an 8 s health-probe budget; the daemon was not restarted (uptime 224,838 s at 01:07Z). This is the coupling defect owned by **RELEASE-2026-11-16-002** (a deploy gate whose leg literally reads `/health` 200 becomes unobtainable for reasons outside the product). One audit event is appended to that row in this carrier; the row's wording is not relaxed.
- Host load at measurement: loadavg 8.43 on 16 cores (ambient, not this lane).

## Publish channel

Carried **UNVERIFIED**, not re-asserted as absence:

- `npm view duckbrain version` at 01:06:47Z: `npm error 404` (name unresolvable now — proves neither that it was never published nor that publishing would fail).
- `gh api repos/wojons/duckbrain/actions/secrets --jq .total_count` = **0** — repository scope only; organization and environment scopes NOT inspected.
- `.github/workflows/release.yml` order re-read: registry publish with `NODE_AUTH_TOKEN` from `secrets.NPM_TOKEN` (line 77/85) precedes Release creation (line 108/112), so an absent credential keeps an orphaned tag a RISK, not a proven outcome.
- Owner-gated debt: **RELEASE-2026-11-15-001** (P1, `deferred: true`, `defer_review_by: 2026-12-15`, not yet due). Nothing this pass could move it.

## Version surfaces (all re-read fresh)

- `package.json` → `1.2.0`; `package-lock.json` → `1.2.0` at both `.version` and `.packages[""].version`; `README.md:3` badge → `version-1.2.0-blue`; `node bin/duckbrain.js --version` → `duckbrain v1.2.0`. All four agree (RELEASE-VERSION-001 stays `complete`).
- Disclosure on that binary probe: it printed `[duckbrain] Cleared stale DuckDB connections` before the banner — the CLI's startup cleanup on the shared checkout. No product file and no release artifact was touched; the probe is not described as mutation-free.

## Release notes

- `CHANGELOG.md` has 4 `## [` sections; the `1.2.0` preamble still states 397 commits / 379 non-merge / 28 feat / 35 fix / 4 perf / 67 material against this pass's measured 1,176 / 75 / 107 / 25 / 207. `grep -ic 'known issues' CHANGELOG.md` = **0** (exit 1). **RELEASE-2026-11-15-002** (P2, worker-executable, already owned) stands untouched since 2026-11-16. The mandatory Known-issues material is this artifact's open-findings set.

## Release surface and tooling

- Remote tags re-probed: `v1.0.0` (object `769fe4ed` → commit `f985433d`) and `v1.1.0` (object `6def80e0` → commit `b65ba2e4`); peels match local; no `v1.2.0`. `gh release list --repo wojons/duckbrain --limit 5` = **v1.0.0 only** (Latest, 2026-09-21T20:05:43Z). v1.1.0 remains tag-only → **RELEASE-2026-11-15-003**.
- Tooling re-inspected: `.github/workflows/{ci,release,perf-baseline,recall-benchmark}.yml` are the only automation. No `Makefile`, no `goreleaser*`, no `scripts/release*`, and the npm script inventory (`build … test:run`) contains no release/publish/bump target — DuckBrain still ships no release script of its own (standing repo doctrine gap). Cited by path only, never invoked from a verify-only pass; the workflow offers no dry-run mode, so there is nothing safe to exercise.

## GitReins and dogfood

- No verdict binds tip `964e816f`: full-40-hex `git grep -c 964e816f…c6bd58 refs/gitreins/history` → empty, **rc 1** (status captured without a pipeline this pass).
- Positive control on the same store: `git grep -l f11c4e33…d7d65 refs/gitreins/history -- '*/verdict.json'` → `.gitreins/history/2026-12-09/3ac6d2bc/verdict.json`, rc 0. The store and pathspec are sound, so the tip result is a real no-match. That candidate verdict remains task-scoped FAIL, disclosed and not credited (INT-CI-103 cap class).
- Dogfood: newest battery is still `docs/dogfood/2026-11-26-231341-integration.md`; no battery binds the candidate or the tip by measured HEAD → **RELEASE-2026-11-15-005**.

## Deployed surface

- Listener `:3000` = node pid **176825** (`ss -ltnp`), uptime 224,838 s at 01:07Z — the same uninterrupted process across passes 57–76. Co-resident `bin/duckbrain.js stdio` child 4189610 is a long-lived MCP stdio server, not a runner.
- `dist/bin/duckbrain.js` mtime 2026-12-09 08:07:24 -0500 (13:07:24Z) with **0** newer `src`/`bin` `.ts` files → the BUILD TREE is fresh relative to the working tree. The LOADED JavaScript revision is **UNVERIFIED**: `/health` carries no commit or build-id field → **RELEASE-2026-12-01-001**.

## Mirror, board census, contention

- `ghgitlab` (GitLab mirror) = **176 ahead / 0 behind** `origin/main` — one-sided lag by design (manual sync), not divergence.
- `tasks.jsonl` = **699 rows** (602 complete / 66 pending / 15 in_progress / 16 blocked), zero duplicate ids — unchanged vs passes 74 and 75.
- Contention census (`scripts/contention-census.sh /home/kara/duckbrain`): **zero** runner matches naming the checkout. cwd owners are the `:3000` daemon family plus this probe's own transient helpers (vanished before attribution) and stdio child 4189610. Newest wave manifest `duckbrain-foreman-2026-12-09-05-25-07` (mtime 2026-12-09 02:10:34, base_sha `607c6c13`) names no worktree. Measurement unblocked.

## Docs gate

- `pnpm run docs:check` exit **0** — `README.md` + `CHANGELOG.md` + 146 `docs/*.md` files; self-test RED arms flagged 4 defect classes + version drift + 4 unresolvable citation forms + a CHANGELOG fence, every GREEN arm passed. (146 includes pass 74's artifact; the gate count moved by bookkeeping only.)

## Open blockers (driver order, with owning rows)

1. **Publish channel** — UNVERIFIED (npm 404 + 0 repository secrets + org/env scopes uninspected; registry step precedes Release creation). **RELEASE-2026-11-15-001** (P1, owner-gated, deferred 2026-12-15, not yet due).
2. **Release notes** — CHANGELOG preamble stale (1,176/75/107/25/207 measured vs 397/379/28/35/4 written), no Known-issues section. **RELEASE-2026-11-15-002** (P2, worker-executable, already owned).
3. Standing debts, not cut gates: deploy provenance **RELEASE-2026-12-01-001**, health coupling **RELEASE-2026-11-16-002**, v1.1.0 Release backfill **RELEASE-2026-11-15-003**, dogfood pedigree **RELEASE-2026-11-15-005**, README-19-R4 flake arm **RELEASE-2026-11-15-006 / INT-CI-106 / QA-DUCKBRAIN-033**, http-mcp teardown arm **INT-CI-105**.
4. Lane-level: **RELEASE-2026-12-09-001** (P3) — admission/cadence defect; fleet-ops work, not DuckBrain product work. This pass records its 11-fires-in-204-minutes instance in the artifact and row detail but appends no further event.

Authorization is not the blocker (standing minor authority, **RELEASE-2026-10-26-001**). No major bump is proposed. The cut remains held by gate 1 (owner money/credentials) and gate 2 (worker-executable, already owned) — unchanged from passes 47–75.

## Rule-fired lines

- A re-fire 3 minutes behind a sibling pass is classified by the family enumeration, not by memory: the sibling's key is read, its carrier-less disposition and missing delivery key are named, and this pass mints the NEXT ordinal rather than reusing or tombstoning it.
- A carrier-less sibling's `carrier: null` is honored only while its stated condition holds; here the row's structured `detail` still named pass 74 / tip `622714c8` after two fires, which IS a record-chain state change and restores the carrier obligation.
- A stability count that MOVES (3F → 2F) carries its measurement basis: the window slid and dropped an older red; it is not reported as a fix.
- A failed step is not a test identity: each red is attributed by step name plus failure-summary counters.
- A live `/health` regression instance gets ONE audit event on its existing owning row, with both directions measured on one build; no new row, no criterion relaxation.
- A probe that answers "the surface cannot be measured" (loaded revision, publish credentials beyond repository scope) is recorded UNVERIFIED, never clean.

## Side effects

No tag created, moved or deleted; no Release object; no package publication; no image build or push; no service restart or unit action; no product file touched; no row created or closed; no worker dispatched (wave budget 2 unused — verify-only lane).

## Planned writes (not yet claimed)

- Board carrier: rolling row **RELEASE-2026-11-09-001** — title refresh, note append, structured `detail` full-object refresh (pass 76, tip `964e816f`, CI run 48439376620 GREEN, census 1,176/75/107/25, blockers); one audit event on **RELEASE-2026-11-16-002** carrying the 503/200 both-directions reading.
- Ledger: `/releases/duckbrain/duckbrain-releng-2026-12-10-01-03-50-pass76` and its `/pass76/delivery` sibling in namespace `releases`, domain `event`, minted after both carriers push and their CI reaches terminal state.
- Delivery: report to the duckbrain-releng delivery thread (`telegram:-1003310984808:118900`) after the ledger readback.

## Evidence table

| Gate | Probe | Reading | Status |
|---|---|---|---|
| Tip identity | `git rev-parse HEAD origin/main` | both `964e816f`, clean but untracked `duckbrain.db` | PASS |
| Product delta | filtered diff f11c4e33..964e816f | 0 paths (30 unfiltered, all bookkeeping) | PASS (carry) |
| Semver census | census helper, v1.1.0-peeled..tip, rc 0 | 1,176 non-merge; 75/107/25; breaking 0; minor | PASS |
| Exact-SHA CI at tip | run 48439376620 + check-runs at 964e816f | test success 00:28:10Z, docker success 00:29:01Z | PASS |
| CI stability | run list --limit 40 | 37 S / 3 F, all three on product-identical trees | KNOWN ARMS |
| Publish channel | registry read + Actions secrets | 404 on the name; 0 repo secrets; org/env unscoped | UNVERIFIED (owner-gated) |
| Version surfaces | package.json / lock / README / binary | 1.2.0 on all four | PASS |
| Release notes | CHANGELOG preamble | stale counts, no Known-issues heading | BLOCKER (RELEASE-2026-11-15-002) |
| Tags / Releases | ls-remote + release list | v1.0.0 Release only; v1.1.0 tag-only; no v1.2.0 | STANDING DEBT |
| Release tooling | tree inventory | workflow-only publisher, no repo release script | DOCTRINE GAP (carried) |
| Deploy health | 4 probes on :3000 | 503 degraded (embed 8 s budget timeout) then 3× 200 healthy | NEW INSTANCE (RELEASE-2026-11-16-002) |
| Deploy provenance | dist mtime + /health | build tree fresh; loaded revision unprovable | UNVERIFIED (RELEASE-2026-12-01-001) |
| GitReins | full-40 grep over history ref | no tip verdict (rc 1); positive control hits 3ac6d2bc | UNVERIFIED (no candidate verdict) |
| Dogfood | docs/dogfood newest | 2026-11-26, binds neither candidate nor tip | UNVERIFIED (RELEASE-2026-11-15-005) |
| Docs gate | `pnpm run docs:check` | exit 0, 146 docs files, RED/GREEN arms sound | PASS |
| Lane admission | cadence vs fires | 11 fires in ~204 min on 86400 s cooldown | NEW INSTANCE (RELEASE-2026-12-09-001) |
