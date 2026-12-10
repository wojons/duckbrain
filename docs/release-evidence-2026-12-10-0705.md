# DuckBrain release-readiness pass 83 — NO CUT; carry at candidate f11c4e33, tip fb1986cb (tick duckbrain-releng-2026-12-10-06-54-09)

Decision: **NO CUT**. Verify-only lane: no tag, Release object, package publication, image build/publish, or service action was performed. Measurements 06:55Z–07:10Z on 2026-12-10.

## Bindings

- Lens: release-readiness/cut-decision pass, not a delivery. Carrier sequence: this artifact first, board carrier second, readback carrier third, ledger record fourth, delivery last. This document claims phase 1 only.
- Authority: `wojons/duckbrain` (forge owner type `User`, so organization-scope Actions credentials cannot exist), `origin/main`; measured tip `fb1986cbd4476b3e7e9d3b46d3e7811a3498ab71` (`HEAD` == `origin/main`, `git rev-list --left-right --count origin/main...HEAD` = `0 0`; no advance during measurement; `git status --porcelain` names only the untracked `duckbrain.db`).
- Product candidate: `f11c4e33883f83a5eba3640e049f57ee530d7d65` — CARRIED. Ancestor of this tip; zero shipped-path movement (below).
- Baseline tag: `v1.1.0` annotated object `6def80e0f0ddfbed700819e25e99a08d7e0e58ca` peeling to `b65ba2e475c106c815d2baab4291983863616e55`; local object and `git ls-remote origin 'refs/tags/v1.1.0'`/`'^{}'` agree. No `v1.2.0` locally or remotely.
- Predecessor of record: pass 82, tick `duckbrain-releng-2026-12-10-06-03-37`, artifact `docs/release-evidence-2026-12-10-0620.md` at `3620c49f735c8a698826e243d781b0cd26e59cb0`, board carrier `f0b858c17801773c43fc6f8fd0658c184236f3e8`, readback `fb1986cbd4476b3e7e9d3b46d3e7811a3498ab71`; ledger keys `…-06-03-37-pass82` and `…-pass82/delivery` both present.
- Intermediate fire: `duckbrain-releng-2026-12-10-06-43-31` left one ledger key (`…-06-43-31-readiness`, id `f32d9277-1fc5-4dcf-b068-f15689ef8147`), no artifact, no board carrier, no delivery sibling; its own record labels the sweep partial and hands an FTS-attribution correction to follow-up. **This pass verifies that correction independently and discharges it** (below).
- Ledger family: namespace `releases`, domain `event`, keys `/releases/duckbrain/duckbrain-releng-<tick>[-passNN]`, partitions `namespaces/releases/event/2026-12/{0001,0002,current}.jsonl`.

## Record-integrity correction (the material change this pass)

Pass 82's artifact and its board event **9122** stated the README-19-R4 FTS-lock arm moved 4F → **6F**, naming run `48466755156` at `e39d3e5d` as one of six FTS-lock reds. That attribution is wrong, and this pass measured it from the run's own failed-test output:

- **Run `48466755156` did not fail on FTS.** Its only failing test is `src/embedding/search-concurrency.test.ts > semanticSearch on-the-fly concurrency (OPS-008) > pooled wall time tracks ceil(misses/concurrency) × RTT, not misses × RTT`, at `src/embedding/search-concurrency.test.ts:291:21`, with the log line `[OPS-008] K=8 C=4 latency=100ms → elapsed=702ms (serial floor 800ms, pooled ≈ 200ms, budget 500ms)`. The same log shows `✓ src/search/concurrent-search-readme19r4.test.ts (1 test) 24076ms` — the FTS test **passed** in that run. `grep -c 'Conflicting lock is held'` on its failed-step log = **0**.
- **Run `48466544774` at `91757bbb` is the genuine FTS red** (`Conflicting lock is held` ×2, `src/search/concurrent-search-readme19r4.test.ts:176:11`). Pass 82 was right about that one.
- Corrected arm tallies, re-derived per run by failed-test name over the same `gh run list --limit 100` window (92 success / 8 failure, read 06:56Z):

| run id | commit | failing test | arm |
|---|---|---|---|
| 48466755156 | e39d3e5d | `src/embedding/search-concurrency.test.ts:291` (OPS-008 pooled wall time, 702ms > 500ms budget) | **ops008_search_concurrency** |
| 48466544774 | 91757bbb | `src/search/concurrent-search-readme19r4.test.ts:176` (Conflicting lock is held) | readme19r4_fts_lock |
| 48456968240 | 4266d4b7 | `src/search/concurrent-search-readme19r4.test.ts` (lock ×4) | readme19r4_fts_lock |
| 48415309364 | 61ba46ff | `src/cli/http-mcp-dfmcphttp001.test.ts:53` (ENOTEMPTY) | http_mcp_enotempty |
| 48390904672 | 01898dbb | `src/search/concurrent-search-readme19r4.test.ts` (lock ×2) | readme19r4_fts_lock |
| 48313291696 | b1be81e9 | `src/search/concurrent-search-readme19r4.test.ts` (lock ×2) | readme19r4_fts_lock |
| 48309245537 | a552614b | `src/search/concurrent-search-readme19r4.test.ts` (lock ×2) | readme19r4_fts_lock |
| 48243644625 | 6770351d | `src/cli/http-mcp-dfmcphttp001.test.ts:53` (ENOTEMPTY) | http_mcp_enotempty |

  Totals: **readme19r4_fts_lock 5**, **http_mcp_enotempty 2**, **ops008_search_concurrency 1** — 8, equal to the window's failure count. The FTS arm therefore moved 4F → **5F**, not 6F, and the seventh red pass 82 counted is a distinct arm that pass 81 had already named correctly ("NEW CI arm OPS-008 search-concurrency timing"). All eight reds sit on product-identical bookkeeping trees; none is a product regression at this tip.
- Consequence for the gate: the FTS arm is **5F**, i.e. two short of the 7-failure escalation threshold, and the OPS-008 timing arm is a real second arm rather than a duplicate. Pass 82's escalation language ("at 6F, one red short") is superseded; the arm is load-sensitive flake at this evidence weight, while the underlying concurrency defect remains owned by **QA-DUCKBRAIN-033 / README-19-R4 / INT-CI-106**.
- Where the correction lands: a dated correction block appended to the pass-82 artifact (original text preserved), a correction event on `INT-CI-106` superseding event 9122's tally and attribution, and the rolling row's `ci_cohort_100` rebind to these numbers. The pass-82 artifact's hash changes by that append, so its bound field is re-stated on the row rather than left pointing at a hash that no longer exists.

## Product delta — zero shipped paths

- Filtered diff `git diff --name-only f11c4e33 fb1986cb -- . ':!.coding-hermes' ':!docs' ':!releng' ':!reports' ':!skills'` → **0 paths, rc 0** (status captured before any display filter).
- Unfiltered, the same range is **36 paths**, of which **0** fall outside `.coding-hermes/ docs/ releng/ reports/ skills/` (`| grep -vc '^\(\.coding-hermes\|docs\|releng\|reports\|skills\)/'` → 0). `package.json` `files` is exactly `["bin/duckbrain.js", "claude/", "dist/"]`, so nothing in this range is packaged.
- Since pass 82's measured tip `7b0a08da`, exactly three commits landed, all of them pass 82's own publication: `3620c49f` (this lane's pass-82 artifact), `f0b858c1` (board carrier, `tasks.jsonl` +1/−1 and `events.jsonl` +4), `fb1986cb` (readback). No product-path change.
- Consequence: no fresh semver decision is owed by the tree. Standing proposal **minor v1.2.0**; no breaking marker, so no major is proposed and no owner confirmation is owed for the bump.

## Census (re-derived at this tip)

`git log --no-merges --format='%h %s' v1.1.0..fb1986cb` → **1,195 non-merge** commits.

- Buckets: feat **75**, fix **107**, perf **25**, test **47**, chore **346**, docs **132**, ci **5**, revert **1**, style **1** (recognized-conventional total **739**); non-conventional families unchanged (board 318, dogfood 22, ops 14, PM 13, releng 11, qa 8, evidence 7, OPS-015 7, qa-cron 6, tables 5, pm 5). Material (feat+fix+perf) **207**.
- Breaking: subjects **0** (`^[0-9a-f]+ [a-z]+(\([^)]*\))?!:` → 0), footers **0** (`^BREAKING[ -]CHANGE:` → 0). Bump rule **minor**.
- Delta vs pass 82's endpoint (1,192): **+3** — docs +1 and chore +2, exactly the three pass-82 publication commits; zero movement in feat/fix/perf.

## CI — exact-SHA truth

- **Tip `fb1986cb` is GREEN.** `gh api repos/wojons/duckbrain/commits/fb1986cb…/check-runs` → `total_count` **2**, both `completed/success`: `test` (check-run 148945614677, completed 06:22:31Z) and `docker` (148947679694, 06:23:21Z). Workflow run on the commit: **CI 48486210762** (`push`, `main`, created 06:17:52Z, `success`) — the exact-SHA receipt the release driver consumes.
- Candidate equivalence: 0 filtered shipped-path changes across the range, so the tip run is the candidate-equivalent receipt; no separate candidate-level run exists.
- Stability window (`gh run list --limit 100`, read 06:56Z): **92 success / 8 failure**, all eight classified above by failing test. Two consecutive carrier tips (`f0b858c1` run 48485291565, `3620c49f` run 48484994176) are green, as is the readback tip.

## GitReins

- No verdict binds the tip: `git grep -l 'fb1986cbd4476b3e7e9d3b46d3e7811a3498ab71' refs/gitreins/history` → rc **1**, **0** paths, over a ref holding **800** `verdict.json` files (ref verified present), so this is measured absence rather than a missing ref.
- Candidate verdict `.gitreins/history/2026-12-09/3ac6d2bc/verdict.json`: `commit` `f11c4e33…`, task **DBR-004**, `passed: false`, `pass_class: judged`, tier 1 `passed: true`. Coverage-class outcome carried from pass 80's correction; not credited as a gate receipt in either direction. No new judgement has landed since (`ls -dt .gitreins/history/*/*/ | head -1` → `2026-12-09/3ac6d2bc`).

## Dogfood / QA — carried, unchanged

- Newest battery remains `qa-20261209T165645Z` (harness `bunker-qa.sh`, created 2026-12-09T16:58:48Z, `stage_accounting: complete`), `tested_sha` `bb4cc680431b83682bd2cd59a940906ba56e1ae2`, a descendant of the candidate with a 0-path shipped delta → **candidate-bound**. Cells: `tests` FAIL, `ci-pass` FAIL, `upgrade` FAIL, `chaos-resource` FAIL; `chaos-disconnect` and `ci-act` UNVERIFIED. Attribution unchanged (DB-009-R2 / QA-DUCKBRAIN-027 / QA-DUCKBRAIN-017-R2; `upgrade` = npm E404 = publish channel; `chaos-resource` UNATTRIBUTED). No newer battery exists in the repo (`.qa/` holds no battery receipts) or in the harness cache, so the gate state is carried, not re-measured — this pass does not claim a fresh battery.

## Publish channel — still no credential in any applicable scope

- `gh api repos/wojons/duckbrain/actions/secrets` → `total_count` **0**; `environments` → `total_count` **0**; owner type `User` (no organization scope exists).
- `npm view duckbrain version` → **404** (name unresolvable in the public registry).
- `gh release list` → **v1.0.0 only** (`isLatest: true`, published 2026-09-21T20:05:43Z). `gh release view v1.1.0` → **`release not found`**: `v1.1.0` remains an orphan tag with no Release object. No `v1.2.0` anywhere.
- `.github/workflows/release.yml` still publishes (line 85, `NODE_AUTH_TOKEN` from `secrets.NPM_TOKEN`) **before** the notes step (87) and Release creation (103/112), so a tag push at this tip would fail after the tag is public. Owner-gated: **RELEASE-2026-11-15-001** (P1, deferred to 2026-12-15, not due).

## Deploy acceptance — daemon still predates the tree it serves, and now answers 503

- `:3000` listener is still **PID 176825**, `node bin/duckbrain.js http --port 3000 …`, started **2026-12-07T05:39:40 local (10:39:40Z)**, elapsed 2 days 20 h at probe.
- `dist/bin/duckbrain.js` mtime **2026-12-09 08:07:24 local (13:07:24Z)** — a rebuild exists and is current, but the process predates it, so the running daemon holds the pre-rebuild module graph.
- **13 product-path commits** landed after the daemon started (`src/`, `bin/`, `package.json`, `packages/`, `claude/`), including `461a1a32`, `153748e4`, `2f144073`, `5dc26cde`.
- `/health` answered **HTTP 503** on both probes this pass — `06:58Z` in 8.004 s and `06:59Z` in 0.0024 s — with `status: degraded`, embedding `healthy: false`, provider note "timeout: the embed probe exceeded its 8000ms health budget (health-probe budget, NOT DUCKBRAIN_EMBEDDING_TIMEOUT_MS) — the provider may still be usable for real queries". Pass 82 recorded the same payload behind an HTTP 200; the **status code has now moved to 503**, which is what a health-checked deployment would read as down. Reported, not diagnosed: the payload does not distinguish a dead provider from a slow probe. Environment-coupled leg owned by **RELEASE-2026-11-16-002**; freshness class owned by **RELEASE-2026-12-01-001** (ninth deferral, operator action).

## Gate order for the cut (read from the driver)

1. Exact-SHA CI green on the tagged commit — **PASSES** (run 48486210762 on `fb1986cb`).
2. Tag name vs `package.json` version — **PASSES** for `v1.2.0` (== `1.2.0`).
3. Registry publish credential — **REFUSES** (zero secrets in every applicable scope; step precedes notes and Release creation).
4. Notes body — **REFUSED CONTENT** (`CHANGELOG.md` `[1.2.0]` preamble still states 397/379/28/35/4/67 against 1,195/75/107/25/207 measured; zero "Known issues" sections; OPS-014 uncited).

Gate 3 is decisive and precedes gate 4; both remain owner-or-worker obligations, neither is bypassable by this lane.

## Board census (before this pass's writes)

- `tasks.jsonl`: **701 lines / 701 unique ids / 0 duplicate ids**; status partition **602 complete, 68 pending, 15 in_progress, 16 blocked** (partition sums to 701 rows; rows / unique ids / duplicate lines reported separately as required).
- Events: max numeric id **9123** (pass 82's last audit event on RELEASE-2026-12-01-001), so this pass's events take 9124+.
- No row was created or closed by this lane; 15 in_progress rows are sibling-lane work, none of them a release gate.

## Blockers holding the cut (gate order)

1. **RELEASE-2026-11-15-001** (P1, owner-gated, deferred to 2026-12-15) — no npm credential in any scope; gate 3 refuses before anything publishes.
2. **RELEASE-2026-11-15-002** (P2, worker-executable) — CHANGELOG preamble ~3x stale, OPS-014 uncited, no Known-issues section; gate 4 refuses content.
3. **RELEASE-2026-11-15-005** (P2) — candidate-bound battery exists and is red on 4 cells, 3 of them attributed.
4. **INT-CI-106 / QA-DUCKBRAIN-033 / README-19-R4** — FTS lock arm **5F** (corrected this pass) plus http-mcp teardown **2F** and the newly separated **OPS-008 pooled-wall-time arm 1F**.
5. **RELEASE-2026-11-15-003** (P3, owner) — `v1.1.0` tag exists with no Release object; published surface is still v1.0.0 only.
6. **RELEASE-2026-12-01-001** (P2) — deployed daemon predates 13 shipped product commits and now answers `/health` 503.
7. **RELEASE-2026-12-09-001** (P3) — lane admission: **twelfth** fire today (00:16, 00:49, 00:54, 01:03, 01:41, 02:26, 03:01, 03:39, 05:28, 06:03, 06:43, 06:54) against a pinned daily cooldown; no new event appended (no new failure class).

## Planned writes (not yet performed at artifact-commit time)

- Board: correction block appended to `docs/release-evidence-2026-12-10-0620.md`; correction event on `INT-CI-106` (supersedes event 9122's tally/attribution); audit event on `RELEASE-2026-11-16-002` recording the 503 status-code move; rolling row `RELEASE-2026-11-09-001` title/note/detail rebind to pass 83 at this tip, including corrected `ci_cohort_100` arms and both artifact hashes.
- Ledger: key `/releases/duckbrain/duckbrain-releng-2026-12-10-06-54-09-pass83` plus a `/delivery` sibling.

## Disclosure

- Read-only probes only: `git` reads, `gh` reads, `npm view`, two `/health` GETs, one `curl` to the local daemon. No tag, Release, publication, image build, service restart or configuration change.
- The `/health` probes hit the live `:3000` daemon; a GET does not mutate its store, but the daemon is not claimed untouched in its internal metric counters.
- `duckbrain.db` remains untracked residue in the checkout and was not touched.
