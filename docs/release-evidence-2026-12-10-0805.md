# DuckBrain release-readiness pass 85 — NO CUT; carry at candidate f11c4e33, tip fc7ee492 (tick duckbrain-releng-2026-12-10-07-54-41)

Decision: **NO CUT**. Verify-only lane: no tag, Release object, package publication, image build/publish, or service action was performed. Measurements 07:55Z–08:05Z on 2026-12-10.

## Bindings

- Lens: release-readiness/cut-decision pass, not a delivery. Carrier sequence: this artifact first, board carrier second, readback carrier third, ledger record fourth, delivery last. This document claims phase 1 only.
- Authority: `wojons/duckbrain` (PUBLIC, forge owner type `User`, so organization-scope Actions credentials cannot exist), default branch `main`, `origin/main`.
- Measured tip `fc7ee49237f0878f78e993384a293ae94a472937` (`HEAD` == `origin/main`; `git rev-list --left-right --count origin/main...HEAD` = `0 0`; `git status --porcelain` names only the untracked `duckbrain.db`). No advance during measurement.
- Product candidate: `f11c4e33883f83a5eba3640e049f57ee530d7d65` — CARRIED (fifteenth productive pass at this same candidate). Ancestor of this tip; zero shipped-path movement (below).
- Baseline tag: `v1.1.0` annotated object `6def80e0f0ddfbed700819e25e99a08d7e0e58ca` peeling to `b65ba2e475c106c815d2baab4291983863616e55`; `v1.0.0` at `769fe4ed…` / `f985433d…`. Local and `git ls-remote --tags origin` agree. No `v1.2.0` tag locally or remotely.
- Predecessor of record: pass 84, tick `duckbrain-releng-2026-12-10-07-24-09`, artifact `docs/release-evidence-2026-12-10-0733.md` at `63c498f22324bcddf654408cc5a3be1bccf285a0`, board carriers `2150ff04` (CI 48496939491) and readback `fc7ee492` (CI 48498422993); ledger keys `…-07-24-09-pass84` and `…-pass84/delivery` both present in the storage partitions.
- Ledger family: namespace `releases`, domain `event`, keys `/releases/duckbrain/duckbrain-releng-<tick>[-passNN]`, partitions `namespaces/releases/event/2026-12/{0001,0002,current}.jsonl`.
- Fire ordinal: the storage partitions carry **14 distinct prior ticks** for 2026-12-10 (`00-08-20, 00-16-15, 00-49-10, 00-54-59, 01-03-50, 01-41-14, 02-26-45, 03-01-47, 03-39-11, 05-28-32, 06-03-37, 06-43-31, 06-54-09, 07-24-09`) and **no** key for `07-54-41`, so this is the **fifteenth fire of the day** and pass 85. Pass 84 established the same count minus itself (fourteenth), so the ordinals continue without a correction this pass.

## Product delta — zero shipped paths

- Filtered diff `git diff --name-only f11c4e33 fc7ee492 -- . ':!.coding-hermes' ':!docs' ':!releng' ':!reports' ':!skills'` → **0 paths, rc 0**.
- Unfiltered, the same range is **38 paths** (pass 84 measured 37 at `78cb93bf`; the +1 is pass 84's own artifact `docs/release-evidence-2026-12-10-0733.md` — `tasks.jsonl` and `events.jsonl` were already inside the 37), and **0** fall outside `.coding-hermes/ docs/ releng/ reports/ skills/`.
- Since pass 84's measured tip `78cb93bf`, exactly three commits landed, all of them pass 84's own publication: `63c498f2` (artifact), `2150ff04` (board carrier), `fc7ee492` (readback). Paths: `docs/release-evidence-2026-12-10-0733.md`, `.coding-hermes/board/{tasks,events}.jsonl`. No product-path change.
- Consequence: no fresh semver decision is owed by the tree. Standing proposal **minor v1.2.0**; no breaking marker, so no major is proposed and no owner confirmation is owed for the bump.

## Census (re-derived at this tip)

`coding-hermes-releng/scripts/conventional-commit-census.py v1.1.0 fc7ee492` → **1,201 non-merge** commits.

- Buckets: feat **75**, fix **107**, perf **25**, test **47**, chore **350**, docs **134**, ci **5**, revert **1**, style **1** (recognized-conventional subtotal **745**); other conventional **396**; non-conventional **60**; sum check **1201 == 1201**. Material (feat+fix+perf) **207**.
- Breaking: subjects **0**, footers **0**. Bump rule **minor**.
- Delta vs pass 84's endpoint (1,198): **+3**, exactly the three pass-84 publication commits — docs **+1**, chore **+2**; zero movement in feat/fix/perf.

## CI — exact-SHA truth

- **Tip `fc7ee492` is GREEN.** Workflow run **CI 48498422993** (`push`, `main`, created 07:45:40Z, `success` at 07:50:49Z) on `fc7ee49237f0878f78e993384a293ae94a472937` — this is the exact-SHA receipt the tag driver consumes (`release.yml` step 1 queries `gh run list --commit <sha> --workflow CI` and requires `event==push`, `headBranch==main`, `conclusion==success`).
- Check-runs on the same commit: `total_count` **2**, both `completed/success` — `test` (check-run 148986399509, 07:50:02Z) and `docker` (148988521442, 07:50:49Z).
- Preceding tips also green: `78cb93bf` 48493128919, `2150ff04` 48496939491, `63c498f2` 48496829880.
- Stability window (`gh run list --limit 100`, read 07:56Z): **92 success / 8 failure**; the eight failing run ids are **identical** to passes 83 and 84 (`48466755156, 48466544774, 48456968240, 48415309364, 48390904672, 48313291696, 48309245537, 48243644625`). Arm tallies therefore **carry unchanged** — `readme19r4_fts_lock` **5F**, `http_mcp_enotempty` **2F**, `ops008_search_concurrency` **1F** — all eight reds sit on product-identical bookkeeping trees. No re-attribution and no new audit event owed this pass.

## GitReins

- No verdict binds the tip: `git grep -l 'fc7ee49237f0878f78e993384a293ae94a472937' refs/gitreins/history` → rc **1**, **0** paths, over a ref holding **800** `verdict.json` files, so this is measured absence rather than a missing ref.
- Candidate verdict `.gitreins/history/2026-12-09/3ac6d2bc/verdict.json`: `commit` `f11c4e33…`, `passed: false`, `pass_class: judged`, `tier2_skipped: false`, tier 1 `passed: true`. Carried coverage-class from pass 80's correction; not credited as a gate receipt in either direction. No new history dir has landed.

## Version hygiene

- `package.json` **1.2.0** (pass 84 carried the other surfaces at the same value: `package-lock.json`, README badge `version-1.2.0-blue`, `claude/.claude-plugin/plugin.json`). Tag `v1.2.0` absent → tag-vs-version **PASSES**.
- No `v1.2.0` Release object exists; published surface is still `v1.0.0` only (`gh release list` → single entry, 2026-09-21T20:05:43Z).

## Release tooling (repository-owned, used instead of an ad-hoc fallback)

- `.github/workflows/release.yml` — tag-push driver (`v*`): (1) verify the tagged commit's CI push run on main by API, (2) build the CLI (`pnpm install --frozen-lockfile`, `pnpm run build:cli`), (3) `npm publish --access public` guarded by tag-equals-`package.json` version, (4) extract the `## [<version>]` section from `CHANGELOG.md` via `awk` into a notes file, (5) `gh release create --notes-file --verify-tag` and refuse an existing Release.
- No `Makefile` release target, no `goreleaser.yml`, no `scripts/release*`. `Dockerfile`/`Dockerfile.dev` exist, but image publish is not part of the driver.
- Driver gate order (read from the workflow, not inherited from the prior pass): CI verification → npm credential → tag/version equality → npm publish → notes extraction → Release creation. The npm credential step precedes notes and Release creation, so gate 3 is decisive.
- Cited, not invoked: this verify-only pass ran no tag, no dry-run (the driver offers none), and no build.

## Gates

1. Exact-SHA CI green on the tagged commit — **PASSES** (run 48498422993 on `fc7ee492`).
2. Tag name vs `package.json` version — **PASSES** for `v1.2.0` (== `1.2.0`).
3. Registry publish credential — **REFUSES** (`gh api repos/wojons/duckbrain/actions/secrets` → `total_count` **0**; `environments` → **0**; forge owner type `User`). Re-probed this pass: `npm view duckbrain` → **404**, i.e. the package name is unclaimed, so the publish step itself would proceed if a token existed. Nothing was published.
4. Notes body — **REFUSED CONTENT** (`CHANGELOG.md` `[1.2.0]` preamble still states 397/379/28/35/4/67 against **1,201**/75/107/25/207 measured; `grep -ic 'known issues'` = 0; `OPS-014` cited 0 times in the `[1.2.0]` section). Unchanged since pass 84 — `CHANGELOG.md` is not in the 38-path delta.

Gate 3 is decisive and precedes gate 4; neither is bypassable by this lane.

## Deployed-binary staleness

- `:3000` listener is still **PID 176825**, `node bin/duckbrain.js http --port 3000 …`, started **2026-12-07T05:39:40 local (10:39:40Z)**, elapsed **249,482 s** at probe.
- `dist/bin/duckbrain.js` mtime **2026-12-09T13:07:24Z** and `--version` answers `duckbrain v1.2.0`; the process predates the rebuild, so the running daemon holds the pre-rebuild module graph.
- **13 product-path commits** landed after the daemon started (`src/`, `bin/`, `package.json`, `packages/`, `claude/`) — same filter and count as pass 84, re-derived this pass.
- `/health` answered **HTTP 200 `healthy`** at 07:57:43Z (uptime 249,482 s) with embedding `healthy: true`, provider `openai` / `qwen/qwen3-embedding-8b`, `keys_error: null`. This is a **CHANGE** from pass 84's 503 degraded: the embedding leg recovered on the same daemon, so the `/health` deploy-gate leg is now green while the build-freshness leg is not. Reported as a state change, not as a fix shipped by this lane.
- Freshness class owned by **RELEASE-2026-12-01-001** (tenth deferral, operator action); the environment-coupled health leg is owned by **RELEASE-2026-11-16-002**.

## Board census (before this pass's writes)

- `tasks.jsonl`: **701 lines / 701 unique ids / 0 duplicate ids**; status partition **602 complete, 68 pending, 15 in_progress, 16 blocked** (sums to 701).
- Events: max numeric id **9127** (pass 84's `task_updated`), 1,959 lines, so this pass's writer events take 9128+.
- Nonterminal `RELEASE-*` rows: 10 (`RELEASE-2026-10-26-001`, `2026-11-01-001`, `2026-11-09-001`, `2026-11-15-00{1,2,3,5,6}`, `2026-11-16-002`, `2026-12-01-001`, `2026-12-09-001`). No row was created or closed by this lane.

## Blockers holding the cut (driver gate order)

1. **Gate 3 first: RELEASE-2026-11-15-001** (P1, owner-gated, deferred to 2026-12-15) — no npm credential in any scope; the driver refuses before notes extraction and Release creation.
2. **Gate 4 next: RELEASE-2026-11-15-002** (P2, worker-executable) — CHANGELOG preamble ~3x stale, OPS-014 uncited, zero Known-issues sections. This is the only cut gate a worker can close today.
3. **RELEASE-2026-11-15-005** (P2) — candidate-bound battery `qa-20261209T165645Z` (`tested_sha` `bb4cc680…`, descendant of the candidate, 0-path shipped delta) red on 4 cells: `tests`, `ci-pass`, `upgrade`, `chaos-resource`; `chaos-disconnect` and `ci-act` UNVERIFIED. Carried, not re-measured this pass (bounded probe gap named below).
4. **INT-CI-106 / QA-DUCKBRAIN-033 / README-19-R4** — FTS lock arm **5F**, http-mcp teardown **2F**, OPS-008 pooled-wall-time arm **1F**; all eight reds on product-identical bookkeeping trees.
5. **RELEASE-2026-11-15-003** (P3, owner) — `v1.1.0` tag exists with no Release object; published surface is still `v1.0.0` only.
6. **RELEASE-2026-12-01-001** (P2) — deployed daemon predates 13 shipped product commits. `/health` leg now green (200), freshness leg still red.
7. **RELEASE-2026-12-09-001** (P3) — lane admission: **fifteenth** fire today (14 prior ticks with ledger keys) against a pinned daily cooldown; no new event appended (no new failure class).
- Mirror `ghgitlab` (`gitlab.readydedis.com:coding-hermes/duckbrain-mirror.git`): **re-measured** this pass — `git ls-remote ghgitlab refs/heads/main` → `21504179c4b7dd4aba81428a7ba89899508f63e5`, and `git rev-list --left-right --count 21504179…...fc7ee492` → **0 ahead / 201 behind** (pass 84 measured 198 behind at `78cb93bf`; the +3 is pass 84's own publication triple). One-sided lag, not divergence: no mirror-only commits. A verify-only pass does not push another lane's mirror.

## Coverage gap named this pass

- The QA battery was **not re-measured** (carried from pass 83/84 with its `tested_sha` binding). Product paths are unchanged across the interval, so the carried binding holds, but this pass contributes no fresh battery execution.

## Rule fired

`coding-hermes-releng` §Evidence: carried evidence is labelled carried, and a gate that answers "disabled/unreachable" is a named coverage gap, not a clean pass — the QA battery and the mirror comparison were not re-measured this pass and are labelled accordingly.

## Planned writes (not yet performed at artifact-commit time)

- Board: rolling row `RELEASE-2026-11-09-001` title/note/detail rebind to pass 85 at this tip (census 1201, tip CI 48498422993, unchanged arm tallies, `/health` 200 reading, tenth deploy deferral, battery carried).
- Ledger: key `/releases/duckbrain/duckbrain-releng-2026-12-10-07-54-41-pass85` plus a `/delivery` sibling.

## Disclosure

- Read-only probes only: `git` reads, `gh` reads, one `npm view`, one `/health` GET. No tag, Release, publication, image build, service restart or configuration change.
- The `/health` probe hit the live `:3000` daemon; a GET does not mutate its store, but the daemon is not claimed untouched in its internal metric counters.
- `duckbrain.db` remains untracked residue in the checkout and was not touched.
