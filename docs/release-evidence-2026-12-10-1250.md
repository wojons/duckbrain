# DuckBrain release-readiness pass 96 — NO CUT; carry at candidate f11c4e33, tip 65ca4685 (tick duckbrain-releng-2026-12-10-12-43-03)

Decision: **NO CUT**. Verify-only lane: no tag, Release object, package publication, image build/publish, or service action was performed. Measurements 12:43Z–12:52Z on 2026-12-10.

## Bindings

- Lens: release-readiness/cut-decision pass, not a delivery. Carrier sequence: this artifact first, board carrier second, readback carrier third, ledger record fourth, delivery last. This document claims phase 1 only.
- Authority: `wojons/duckbrain` (forge owner type `User`), `origin/main` = `65ca4685bbc1fde64e324a25be9cf98b5b8c0e26` (fetched this pass; `git ls-remote origin refs/heads/main` agrees). **The shared checkout at `/home/kara/duckbrain` is STALE at `fc7ee492`** — it was not fast-forwarded by this verify-only pass; all reads and writes ran in the detached worktree `/home/kara/duckbrain-wt-releng-1210` at the authority tip.
- Product candidate: `f11c4e33883f83a5eba3640e049f57ee530d7d65` — CARRIED (fifteenth productive pass at this candidate). Ancestor of the tip; zero shipped-path movement (below).
- Baseline tag: `v1.1.0` annotated object `6def80e0f0ddfbed700819e25e99a08d7e0e58ca` peeling to `b65ba2e475c106c815d2baab4291983863616e55`; `git ls-remote --tags origin` agrees for `v1.1.0` and `v1.0.0` (`769fe4ed…` / `f985433d…`). No `v1.2.0` locally or remotely.
- Predecessor of record: pass 95, tick `duckbrain-releng-2026-12-10-12-04-47`, artifact `docs/release-evidence-2026-12-10-1208.md` at `31179c4a`, corrected copy at `532f91bdfbb6eff8eed2e658436faeca6ed991fd` (sha256 `d934370e63d9ce659ed85a1444be35ef8e2efa035fc37fbf202d7dda19797841`), board carrier `6230559e`, readback `65ca4685`; ledger keys `…-12-04-47-pass95` and `…-pass95/delivery` both present.
- Ledger family: namespace `releases`, domain `event`, keys `/releases/duckbrain/duckbrain-releng-<tick>[-passNN][/delivery|/correction]`, partitions `namespaces/releases/event/2026-12/{*,current}.jsonl`. Ordinal 96 is derived from the live family enumeration (max `pass95`), not from the predecessor artifact's heading. **`pass87` is absent from the family** — the key series jumps 86 → 88; the gap is disclosed, not renumbered.

## Product delta — zero shipped paths

- Filtered diff `git diff --name-only f11c4e33 65ca4685 -- . ':!.coding-hermes' ':!docs' ':!releng' ':!reports' ':!skills'` → **0 paths, rc 0**.
- Unfiltered the same range is **40 paths**, all under `.coding-hermes/ docs/`. Since pass 95's measured tip `7e39e40e` exactly **four** commits landed — `31179c4a` (artifact), `6230559e` (board), `532f91bd` (corrected artifact), `65ca4685` (rebind) — every one of them bookkeeping. No product-path change.
- Consequence: no fresh semver decision is owed by the tree. Standing proposal **minor v1.2.0**; no breaking marker, so no major is proposed and no owner confirmation is owed for the bump.

## Census (re-derived at this tip)

`coding-hermes-releng/scripts/conventional-commit-census.py v1.1.0 65ca4685` → **1,214 non-merge** commits (1,285 including merges).

- Buckets: feat **75**, fix **107**, perf **25**, test **47**, chore **360**, docs **137**, ci **5**, revert **1**, style **1** (recognized-conventional **758**); other conventional **396**; non-conventional **60**; sum check **1214 == 1214**. Material (feat+fix+perf) **207**.
- Breaking: subjects **0**, footers **0**. Bump rule **minor**.
- Delta vs pass 95 (1,210): **+4**, exactly the four pass-95 publication commits; feat/fix/perf unmoved. Bookkeeping note: pass 95's detail carried `recognized_conventional: 745`, which does not reconcile (745+396+60 = 1,201 against its own 1,210 total); this pass's subtotals reconcile to 1,214. Recorded as a bookkeeping arithmetic defect in the predecessor's detail, not a census change.

## CI — exact-SHA truth

- **Tip `65ca4685` is GREEN.** `gh api repos/wojons/duckbrain/commits/65ca4685…/check-runs` → `total_count` **2**, both `completed/success`: `test` (check-run 149148885175, 12:32:30Z) and `docker` (149152447361, 12:33:18Z). Workflow run on the commit: **CI 48545629716** (`push`, `main`, created 12:26:41Z, `success`) — the exact-SHA receipt the release driver consumes.
- Candidate equivalence: 0 filtered shipped-path changes across the range, so the tip run is the candidate-equivalent receipt; no separate candidate-level run exists.
- Stability window (`gh run list --limit 100`, read 12:48Z): **93 success / 7 failure**. The seven failing run ids are `48466755156, 48466544774, 48456968240, 48415309364, 48390904672, 48313291696, 48309245537`; the eighth red carried by passes 83/84/95 (`48243644625`) has **aged out of the 100-run window** (re-checked: it is the second `src/cli/http-mcp-dfmcphttp001.test.ts` red). Every remaining red sits on a bookkeeping-only releng/board carrier, i.e. a product-identical tree.
- Arm attribution re-measured this pass from each run's own `Failed Tests` block (not carried):
  - `readme19r4_fts_lock` (`src/search/concurrent-search-readme19r4.test.ts`, DuckDB `Could not set lock on … fts.duckdb`) — **5F** in window: `48466544774, 48456968240, 48390904672, 48313291696, 48309245537`.
  - `http_mcp` (`src/cli/http-mcp-dfmcphttp001.test.ts`, `DF-MCP-HTTP-001 stateless MCP transport`) — **1F** in window (`48415309364`), **2F** across the eight-red set including the aged-out `48243644625`.
  - `ops008_search_concurrency` (`src/embedding/search-concurrency.test.ts`, `expected 702 to be less than 500` at pooled wall-time assertion) — **1F** (`48466755156`).
  - No new arm, no flaky↔deterministic flip, no gate recovered → no audit event owed.

## GitReins

- No verdict binds the tip: `git grep -l '65ca4685bbc1fde64e324a25be9cf98b5b8c0e26' refs/gitreins/history` → **0** paths over a ref holding **800** `verdict.json` files, so this is measured absence rather than a missing ref.
- Candidate verdict `.gitreins/history/2026-12-09/3ac6d2bc/verdict.json`: `commit` `f11c4e33…`, `passed: false`, `pass_class: judged`, tier 1 `passed: true`, two NOT_VERIFIABLE coverage items — coverage-class, blocks the cut without override. Not credited as a gate receipt in either direction.

## Dogfood / QA — store LOCATED and re-read fresh this pass

- The standing probe gap from pass 84 ("battery directory not found by an unbounded search") is **closed**: the store is `/home/kara/.hermes/qa/evidence/<project>/` and the newest battery is `/home/kara/.hermes/qa/evidence/duckbrain/qa-20261209T165645Z` (harness `bunker-qa.sh`, created 2026-12-09T16:58:48Z, `stage_accounting: complete`, host `bunker-drs-01`).
- Binding: `tested_sha` `bb4cc680431b83682bd2cd59a940906ba56e1ae2`; `f11c4e33` is its **ancestor** and the product-path delta battery→candidate is **0** → **candidate-bound** (same conclusion as passes 84–95, now measured rather than carried).
- Cells (21): `tests` FAIL, `ci-pass` FAIL, `upgrade` FAIL (`npm install -g duckbrain@1.1.0` → E404 registry channel), `chaos-resource` FAIL (3 G cap, no kill/OOM signature → suite result, UNATTRIBUTED); `chaos-disconnect` and `ci-act` UNVERIFIED; `chaos-shutdown` and `docker-deploy` SKIPPED; `fresh-install`, `docker_build`, `launch`, `ui-probe`, `target-binding`, `collect`, `tmpdir-preflight`, `toolchain-bootstrap` OK; `evidence-outside-repo` WARN (evidence resolves outside the checkout).
- Attribution unchanged (DB-009-R2 / QA-DUCKBRAIN-027 / QA-DUCKBRAIN-017-R2; `upgrade` = publish channel). Owner row: RELEASE-2026-11-15-005.

## Publish channel — still no credential in any applicable scope

- `gh api repos/wojons/duckbrain/actions/secrets` → **0**; `environments` → **0**; owner type `User` (no organization scope exists to hold one).
- `npm view duckbrain version` → **E404** (name unresolvable in the public registry).
- `gh release list` → **v1.0.0 only** (Latest). `v1.1.0` remains an orphan tag with no Release object. No `v1.2.0` anywhere.
- `.github/workflows/release.yml` still publishes (`npm publish --access public`, line 85, `NODE_AUTH_TOKEN: secrets.NPM_TOKEN` line 77) **before** the notes step (98) and Release creation (`gh release create … --verify-tag`, 112–115): a tag push at this tip fails after the tag is public. Owner-gated: **RELEASE-2026-11-15-001** (P1, deferred to 2026-12-15, not due).

## Version surfaces and release tooling

- Version surfaces all **1.2.0**: `package.json`, `package-lock.json`, README badge (`version-1.2.0-blue`), `claude/.claude-plugin/plugin.json`. Tag-vs-version for `v1.2.0` passes (gate 2).
- Repository-owned release tooling is **workflow-only**: no `Makefile`, no `.goreleaser*`, no `scripts/release*`; the four workflows are `ci.yml`, `release.yml`, `perf-baseline.yml`, `recall-benchmark.yml`. Nothing to exercise as a local dry-run, so the cut path is `gh release create` behind the credential gate — the standing `tooling_gap`, not a new finding.
- Docs gate: `node scripts/docs-check.js` → **exit 0**, "README.md + CHANGELOG.md + 156 docs/*.md files: fences balanced, local links resolve, Node/pnpm claims match package.json, evidence citations resolve by symbol".

## Gate order for the cut (read from the driver)

1. Exact-SHA CI green on the tagged commit — **PASSES** (run 48545629716 on `65ca4685`).
2. Tag name vs `package.json` version — **PASSES** for `v1.2.0` (== `1.2.0`).
3. Registry publish credential — **REFUSES** (zero secrets and zero environments in every applicable scope; the step precedes notes and Release creation).
4. Notes body — **REFUSED CONTENT** (`CHANGELOG.md` `[1.2.0]` preamble still states 397/379/28/35/4/67 against 1,214/75/107/25/207 measured; `grep -ic 'known issues'` = 0; `OPS-014` cited 0 times in the `[1.2.0]` section).

Gate 3 is decisive and precedes gate 4; neither is bypassable by this lane. Authorization is **not** the blocker (standing minor authority, RELEASE-2026-10-26-001, owner-granted 2026-11-11).

## Deploy acceptance — tenth deferral; daemon still predates the tree

- `:3000` listener is still **PID 176825**, `node bin/duckbrain.js http --port 3000 …`, started **2026-12-07T05:39:40 local (10:39:40Z)**, elapsed ~3 d at probe.
- `dist/bin/duckbrain.js` mtime **2026-12-09T08:07:24 local (13:07:24Z)** — the artifact on disk is current, but the process predates it. **13 product-path commits** (`src/ bin/ package.json packages/ claude/`) landed after the daemon started; pass 95 recorded 12 for the same window (basis difference unresolved, both readings agree the process is stale).
- `/health` answered **HTTP 200** at 12:46:40Z in 0.0036 s, `status: healthy`, embedding `healthy: true` (qwen/qwen3-embedding-8b, provider note "ok"), `keys_error: null`, `deadline_exceeded: []`. Unchanged from pass 95's 200; both flip directions are already on record (pass 76 503, pass 95 200), so no new audit event.
- Environment-coupled leg owned by **RELEASE-2026-11-16-002**; freshness class owned by **RELEASE-2026-12-01-001** (tenth deferral, operator action).

## Board census (before this pass's writes)

- `tasks.jsonl` at the authority tip: **701 lines / 701 unique ids / 0 duplicate ids**; status partition **602 complete, 68 pending, 15 in_progress, 16 blocked** (sums to 701). 11 nonterminal `RELEASE-*` rows.
- Events: max numeric id **9136**, so this pass's writer event (if any) takes 9137+. No event is owed: no new failing arm, no class flip, no recovered gate.
- No row was created or closed by this lane.

## Blockers holding the cut (gate order)

1. **RELEASE-2026-11-15-001** (P1, owner-gated, deferred to 2026-12-15) — no npm credential in any scope; gate 3 refuses before anything publishes.
2. **RELEASE-2026-11-15-002** (P2, worker-executable) — CHANGELOG preamble ~3x stale, OPS-014 uncited, zero Known-issues sections; gate 4 refuses content. The only gate a worker can close today.
3. **RELEASE-2026-11-15-005** (P2) — candidate-bound battery RED on 4 cells, 3 attributed; now re-read from the store instead of carried.
4. **INT-CI-106 / QA-DUCKBRAIN-033 / README-19-R4** — FTS lock arm **5F**, http-mcp **1F in window / 2F across the eight-red set**, OPS-008 pooled-wall-time **1F**; every red sits on a product-identical bookkeeping tree.
5. **RELEASE-2026-11-15-003** (P3, owner) — `v1.1.0` tag exists with no Release object; published surface is still v1.0.0 only.
6. **RELEASE-2026-12-01-001** (P2) — deployed daemon predates 13 shipped product commits; `/health` leg green again.
7. **RELEASE-2026-12-09-001** (P3) — lane admission: **24** ticks with ledger keys preceded this one (25th distinct tick of the day) against a pinned daily cooldown; no new event (no new failure class).
- Mirror `ghgitlab` is **0 ahead / 214 behind**; a verify-only pass does not push another lane's mirror.
- Shared checkout `/home/kara/duckbrain` is **stale at `fc7ee492`** (behind the authority tip); not fast-forwarded in verify-only mode, disclosed as an observation.

## Rule fired

`coding-hermes-releng` §Evidence: a gate that was previously "not found" is a named probe gap until a bounded path is found — the QA battery store (`~/.hermes/qa/evidence/<project>/`) was located this pass and its cells re-read, so the dogfood leg is a fresh reading rather than a carry; the conclusion did not move.

## Planned writes (not yet performed at artifact-commit time)

- Board: rolling row `RELEASE-2026-11-09-001` title/note/`detail` rebind to pass 96 at this tip (census 1214, tip CI 48545629716, arm re-attribution 5F/1F(2F)/1F, battery located and bound, 200 health, tenth deploy deferral).
- Ledger: key `/releases/duckbrain/duckbrain-releng-2026-12-10-12-43-03-pass96` plus a `/delivery` sibling.

## Disclosure

- Read-only probes only: `git` reads, `gh` reads (check-runs, run lists, six failed-run logs for arm attribution), `npm view`, one `/health` GET, one docs-gate run. No tag, Release, publication, image build, service restart or configuration change.
- The `/health` GET hit the live `:3000` daemon; a GET does not mutate its store, but the daemon is not claimed untouched in its internal metric counters.
- `duckbrain.db` remains untracked residue in the shared checkout and was not touched. WAVE_BUDGET 2 unused — this lane is verify-only.
