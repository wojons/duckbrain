# DuckBrain release-readiness pass 84 — NO CUT; carry at candidate f11c4e33, tip 78cb93bf (tick duckbrain-releng-2026-12-10-07-24-09)

Decision: **NO CUT**. Verify-only lane: no tag, Release object, package publication, image build/publish, or service action was performed. Measurements 07:25Z–07:35Z on 2026-12-10.

## Bindings

- Lens: release-readiness/cut-decision pass, not a delivery. Carrier sequence: this artifact first, board carrier second, readback carrier third, ledger record fourth, delivery last. This document claims phase 1 only.
- Authority: `wojons/duckbrain` (forge owner type `User`, so organization-scope Actions credentials cannot exist), `origin/main`; measured tip `78cb93bfa668a767fd0dcfc7159487beac7e6c47` (`HEAD` == `origin/main`, `git rev-list --left-right --count origin/main...HEAD` = `0 0`; no advance during measurement; `git status --porcelain` names only the untracked `duckbrain.db`).
- Product candidate: `f11c4e33883f83a5eba3640e049f57ee530d7d65` — CARRIED (fourteenth productive pass at this same candidate). Ancestor of this tip; zero shipped-path movement (below).
- Baseline tag: `v1.1.0` annotated object `6def80e0f0ddfbed700819e25e99a08d7e0e58ca` peeling to `b65ba2e475c106c815d2baab4291983863616e55`; local object and `git ls-remote origin 'refs/tags/v1.1.0'` / `'^{}'` agree, and `v1.0.0` agrees at `769fe4ed…` / `f985433d…`. No `v1.2.0` locally or remotely.
- Predecessor of record: pass 83, tick `duckbrain-releng-2026-12-10-06-54-09`, artifact `docs/release-evidence-2026-12-10-0705.md` at `1ca434eafd1938d1cc97689c5aade1dce5eb5928` (sha256 `456b36a17de5ff856053b77b6b187455f9cf2c696f4ea39b6139ed522c511b54`), board carrier `3e8cb9a26f95a83fd9fdc239755aaeff9b8dba12`, readback `78cb93bfa668a767fd0dcfc7159487beac7e6c47`; ledger keys `…-06-54-09-pass83` and `…-pass83/delivery` both present.
- Ledger family: namespace `releases`, domain `event`, keys `/releases/duckbrain/duckbrain-releng-<tick>[-passNN]`, partitions `namespaces/releases/event/2026-12/{0001,0002,current}.jsonl`. Ordinal 84 is derived from the live family listing (83 keys, pass 83 the newest with both a pass and a delivery sibling), not from the predecessor artifact's own heading.
- Fire ordinal correction (small): pass 83 called itself the "twelfth fire today". The ledger family carries **13 distinct ticks** for 2026-12-10 before this one — `00-08-20, 00-16-15, 00-49-10, 00-54-59, 01-03-50, 01-41-14, 02-26-45, 03-01-47, 03-39-11, 05-28-32, 06-03-37, 06-43-31, 06-54-09` — so this is the **fourteenth fire of the day** and pass 84. The pass numbering itself is unaffected.

## Product delta — zero shipped paths

- Filtered diff `git diff --name-only f11c4e33 78cb93bf -- . ':!.coding-hermes' ':!docs' ':!releng' ':!reports' ':!skills'` → **0 paths, rc 0**.
- Unfiltered, the same range is **37 paths** (pass 83 measured 36 at `fb1986cb`; the +1 is pass 83's own board carrier touching `.coding-hermes/board/tasks.jsonl`), and **0** fall outside `.coding-hermes/ docs/ releng/ reports/ skills/`.
- Since pass 83's measured tip `fb1986cb`, exactly three commits landed, all of them pass 83's own publication: `1ca434ea` (artifact), `3e8cb9a2` (board carrier), `78cb93bf` (readback). No product-path change.
- Consequence: no fresh semver decision is owed by the tree. Standing proposal **minor v1.2.0**; no breaking marker, so no major is proposed and no owner confirmation is owed for the bump.

## Census (re-derived at this tip)

`coding-hermes-releng/scripts/conventional-commit-census.py v1.1.0 78cb93bf` → **1,198 non-merge** commits.

- Buckets: feat **75**, fix **107**, perf **25**, test **47**, chore **348**, docs **133**, ci **5**, revert **1**, style **1** (recognized-conventional subtotal **742**); other conventional **396**; non-conventional **60**; sum check **1198 == 1198**. Material (feat+fix+perf) **207**.
- Breaking: subjects **0**, footers **0**. Bump rule **minor**.
- Delta vs pass 83's endpoint (1,195): **+3** — docs +1 and chore +2, exactly the three pass-83 publication commits; zero movement in feat/fix/perf. The script's `unrecognized_types` family labels print slightly differently from the predecessor's hand tally (`releng` 10 vs 11, `qa` 7 vs 8); the three buckets reconcile to the range total exactly, so this is a labelling difference, not drift.

## CI — exact-SHA truth

- **Tip `78cb93bf` is GREEN.** `gh api repos/wojons/duckbrain/commits/78cb93bf…/check-runs` → `total_count` **2**, both `completed/success`: `test` (check-run 148968699437, completed 07:14:21Z) and `docker` (148971395830, 07:15:05Z). Workflow run on the commit: **CI 48493128919** (`push`, `main`, created 07:08:37Z, `success`) — the exact-SHA receipt the release driver consumes.
- Candidate equivalence: 0 filtered shipped-path changes across the range, so the tip run is the candidate-equivalent receipt; no separate candidate-level run exists.
- Stability window (`gh run list --limit 100`, read 07:29Z): **92 success / 8 failure**, and the eight failing run ids are **identical** to pass 83's table (`48466755156, 48466544774, 48456968240, 48415309364, 48390904672, 48313291696, 48309245537, 48243644625`). Arm tallies therefore **carry unchanged** — `readme19r4_fts_lock` **5F**, `http_mcp_enotempty` **2F**, `ops008_search_concurrency` **1F** — and no re-attribution or new event is owed this pass. The three carrier runs pass 83 pushed (`1ca434ea` 48491904572, `3e8cb9a2` 48492111766, `78cb93bf` 48493128919) are all green.

## GitReins

- No verdict binds the tip: `git grep -l '78cb93bfa668a767fd0dcfc7159487beac7e6c47' refs/gitreins/history` → rc **1**, **0** paths, over a ref holding **800** `verdict.json` files, so this is measured absence rather than a missing ref.
- Candidate verdict `.gitreins/history/2026-12-09/3ac6d2bc/verdict.json`: `commit` `f11c4e33…`, `passed: false`, `pass_class: judged`, `tier2_skipped: false`, tier 1 `passed: true`. Coverage-class carried from pass 80's correction; not credited as a gate receipt in either direction. Newest history dir is still `2026-12-09/3ac6d2bc` — no new judgement has landed.

## Dogfood / QA — carried, not re-measured

- Carried verbatim from pass 83: newest battery `qa-20261209T165645Z` (harness `bunker-qa.sh`, created 2026-12-09T16:58:48Z, `stage_accounting: complete`), `tested_sha` `bb4cc680431b83682bd2cd59a940906ba56e1ae2`, a descendant of the candidate with a 0-path shipped delta → **candidate-bound**. Cells: `tests` FAIL, `ci-pass` FAIL, `upgrade` FAIL, `chaos-resource` FAIL; `chaos-disconnect` and `ci-act` UNVERIFIED. Attribution unchanged (DB-009-R2 / QA-DUCKBRAIN-027 / QA-DUCKBRAIN-017-R2; `upgrade` = npm E404 = publish channel; `chaos-resource` UNATTRIBUTED).
- This pass attempted a fresh locate of the battery store and did **not** re-measure it: an unbounded filesystem search for the battery directory exceeded its 180 s budget, and the repository's `.coding-hermes/evidence/` tree holds no 2026-12-09 battery. The gate state is therefore **carried, not fresh**, and the battery location is a standing probe gap for the next pass (bounded path, not a filesystem walk).

## Publish channel — still no credential in any applicable scope

- `gh api repos/wojons/duckbrain/actions/secrets` → `total_count` **0**; `environments` → `total_count` **0**; owner type `User` (no organization scope exists).
- `npm view duckbrain version` → **E404** (name unresolvable in the public registry).
- `gh release list` → **v1.0.0 only** (`isLatest: true`, published 2026-09-21T20:05:43Z). `gh release view v1.1.0` → **`release not found`**: `v1.1.0` remains an orphan tag with no Release object. No `v1.2.0` anywhere.
- `.github/workflows/release.yml` still publishes (line 85, `NODE_AUTH_TOKEN` from `secrets.NPM_TOKEN` at line 77) **before** the notes step and Release creation (103/112), so a tag push at this tip would fail after the tag is public. Owner-gated: **RELEASE-2026-11-15-001** (P1, deferred to 2026-12-15, not due).

## Version surfaces and release tooling

- Version surfaces all **1.2.0**: `package.json`, `package-lock.json`, README badge (`version-1.2.0-blue`), `claude/.claude-plugin/plugin.json`; `ci.yml:47` derives the CLI banner from `package.json` (`grep -Fq "DuckBrain v${VERSION} - AI Memory System"`), so banner and gate move together. Tag-vs-version for `v1.2.0` passes.
- Repository-owned release tooling is still **workflow-only**: no `Makefile`, no `.goreleaser*`, no `scripts/release*`; `.github/workflows/{ci,release,perf-baseline,recall-benchmark}.yml`. There is nothing to exercise as a local dry-run, so the cut path remains `gh release create` behind the credential gate — a standing tooling gap (`tooling_gap` on the rolling row), not a new finding this pass.
- Docs gate: `node scripts/docs-check.js` → **exit 0**, "README.md + CHANGELOG.md + 153 docs/*.md files: fences balanced, local links resolve, Node/pnpm claims match package.json".

## Deploy acceptance — ninth deferral; daemon still predates the tree and answers 503

- `:3000` listener is still **PID 176825**, `node bin/duckbrain.js http --port 3000 …`, started **2026-12-07T05:39:40 local (10:39:40Z)**, elapsed 2 days 21 h at probe.
- `dist/bin/duckbrain.js` mtime **2026-12-09 08:07:24 local (13:07:24Z)** — the rebuild is current, but the process predates it, so the running daemon holds the pre-rebuild module graph. **13 product-path commits** landed after the daemon started (`src/`, `bin/`, `package.json`, `packages/`, `claude/`).
- `/health` answered **HTTP 503** at 07:27:34Z in 0.3666 s with `status: degraded`, embedding `healthy: false`, provider note "timeout: the embed probe exceeded its 8000ms health budget (health-probe budget, NOT DUCKBRAIN_EMBEDDING_TIMEOUT_MS)". The status code is unmoved from pass 83's 503, so no new audit event is appended; the reading is carried in the rolling row. Reported, not diagnosed: the payload does not distinguish a dead provider from a slow probe. Environment-coupled leg owned by **RELEASE-2026-11-16-002**; freshness class owned by **RELEASE-2026-12-01-001** (ninth deferral, operator action).

## Gate order for the cut (read from the driver)

1. Exact-SHA CI green on the tagged commit — **PASSES** (run 48493128919 on `78cb93bf`).
2. Tag name vs `package.json` version — **PASSES** for `v1.2.0` (== `1.2.0`).
3. Registry publish credential — **REFUSES** (zero secrets in every applicable scope; step precedes notes and Release creation).
4. Notes body — **REFUSED CONTENT** (`CHANGELOG.md` `[1.2.0]` preamble still states 397/379/28/35/4/67 against 1,198/75/107/25/207 measured; `grep -ic 'known issues'` = 0; `OPS-014` cited 0 times in the `[1.2.0]` section).

Gate 3 is decisive and precedes gate 4; neither is bypassable by this lane.

## Board census (before this pass's writes)

- `tasks.jsonl`: **701 lines / 701 unique ids / 0 duplicate ids**; status partition **602 complete, 68 pending, 15 in_progress, 16 blocked** (sums to 701).
- Events: max numeric id **9126** (pass 83's audit event on RELEASE-2026-11-16-002), so this pass's writer events take 9127+.
- No row was created or closed by this lane.

## Blockers holding the cut (gate order)

1. **RELEASE-2026-11-15-001** (P1, owner-gated, deferred to 2026-12-15) — no npm credential in any scope; gate 3 refuses before anything publishes.
2. **RELEASE-2026-11-15-002** (P2, worker-executable) — CHANGELOG preamble ~3x stale, OPS-014 uncited, zero Known-issues sections; gate 4 refuses content. This is the only gate a worker can close today.
3. **RELEASE-2026-11-15-005** (P2) — candidate-bound battery exists and is red on 4 cells, 3 of them attributed (carried).
4. **INT-CI-106 / QA-DUCKBRAIN-033 / README-19-R4** — FTS lock arm **5F**, http-mcp teardown **2F**, OPS-008 pooled-wall-time arm **1F**; all eight reds sit on product-identical bookkeeping trees.
5. **RELEASE-2026-11-15-003** (P3, owner) — `v1.1.0` tag exists with no Release object; published surface is still v1.0.0 only.
6. **RELEASE-2026-12-01-001** (P2) — deployed daemon predates 13 shipped product commits and answers `/health` 503.
7. **RELEASE-2026-12-09-001** (P3) — lane admission: **fourteenth** fire today (13 prior ticks with ledger keys) against a pinned daily cooldown; no new event appended (no new failure class).
- Mirror `ghgitlab` is `0` ahead / `198` behind; a verify-only pass does not push another lane's mirror.

## Rule fired

`coding-hermes-releng` §Evidence: carried evidence is labelled carried, and a gate that answers "disabled/unreachable" is a named coverage gap, not a clean pass — the QA battery was not re-measured this pass and is labelled accordingly.

## Planned writes (not yet performed at artifact-commit time)

- Board: rolling row `RELEASE-2026-11-09-001` title/note/detail rebind to pass 84 at this tip (census 1198, tip CI 48493128919, unchanged arm tallies, 503 health reading, ninth deploy deferral, battery carried).
- Ledger: key `/releases/duckbrain/duckbrain-releng-2026-12-10-07-24-09-pass84` plus a `/delivery` sibling.

## Disclosure

- Read-only probes only: `git` reads, `gh` reads, `npm view`, one `/health` GET, one docs-gate run. No tag, Release, publication, image build, service restart or configuration change.
- The `/health` probe hit the live `:3000` daemon; a GET does not mutate its store, but the daemon is not claimed untouched in its internal metric counters.
- `duckbrain.db` remains untracked residue in the checkout and was not touched.
