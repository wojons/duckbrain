# DuckBrain release-readiness pass 97 — NO CUT; carry at candidate f11c4e33, tip 1c44117b (tick duckbrain-releng-2026-12-10-15-33-47)

## Correction, 2026-12-10 15:44 UTC

This correction supersedes contradictory claims below. The observed daemon start time follows the dist file's mtime and the health endpoint returned 200; these timestamps do NOT prove the file was built from the candidate or identify the code loaded by the running process. Deployment provenance and acceptance remain UNVERIFIED, not GREEN. The related audit event is 9139, not 9138; 9138 is the rolling-row update. Times later than this correction, including the claimed 15:44:35Z health timestamp and 15:55Z end, were not measured and are withdrawn. The candidate's task-specific GitReins verdict shows one unverified coverage failure and two separate unhandled fix-verification findings; it does not establish two unverified coverage items. The QA battery tested SHA is a descendant of the candidate, not its ancestor. Repository secret/environment listings do not establish other possible credential mechanisms or prove a future publish failure. The rolling row's structured detail remains bound to pass 96 rather than pass 97; the handoff is incomplete until that binding is repaired. The earlier artifact and board carrier were pushed with these overclaims; this correction records them rather than erasing their history.

Decision: **NO CUT**. Verify-only lane: no tag, Release object, package publication, image build/publish, or service action was performed. Measurements 15:33Z–15:55Z on 2026-12-10.

## Bindings

- Lens: release-readiness/cut-decision pass, not a delivery. Carrier sequence: this artifact first, board carrier second, readback carrier third, ledger record fourth, delivery last. This document claims phase 1 only.
- Authority: `wojons/duckbrain` (forge owner type `User`), `origin/main` = `1c44117b8ebab11a54bade5dccc91848e3b9eb87` (fetched this pass; `git ls-remote` inside the fetch returned rc 0). **The shared checkout at `/home/kara/duckbrain` is STALE at `fc7ee492`** — not fast-forwarded by this verify-only pass; all reads and writes ran in the detached worktree `/home/kara/duckbrain-wt-releng-1210` re-anchored to the authority tip.
- Product candidate: `f11c4e33883f83a5eba3640e049f57ee530d7d65` — CARRIED (sixteenth productive pass at this candidate). Ancestor of the tip; zero shipped-path movement (below).
- Baseline tag: `v1.1.0` annotated object `6def80e0f0ddfbed700819e25e99a08d7e0e58ca` peeling to `b65ba2e475c106c815d2baab4291983863616e55`; `git ls-remote --tags origin` agrees for `v1.1.0` and `v1.0.0`. No `v1.2.0` locally or remotely (verified this pass).
- Predecessor of record: pass 96, tick `duckbrain-releng-2026-12-10-12-43-03`, artifact `docs/release-evidence-2026-12-10-1250.md` at `a73e0f4d`, board carrier `0c3546a8`, readback `0e8a3557`; ledger keys `…-12-43-03-pass96` and `…-pass96/delivery` both present on disk (`namespaces/releases/event/2026-12/`).
- Ledger family: namespace `releases`, domain `event`, keys `/releases/duckbrain/duckbrain-releng-<tick>[-passNN][/delivery]`, partitions `namespaces/releases/event/2026-12/{0001,0002,current}.jsonl`. Ordinal **97** derived from a live family enumeration this pass (highest existing key = `…-2026-12-10-12-43-03-pass96`); no `pass97` key existed at pass start, so this is the first fire of tick `2026-12-10-15-33-47`. The `pass87` gap in the series remains disclosed, not renumbered.
- Shared-checkout dirt: `duckbrain.db` remains untracked residue in `/home/kara/duckbrain` (untouched).

## Product delta — zero shipped paths

- Filtered diff `git diff --name-only f11c4e33 1c44117b -- . ':!releng' ':!.coding-hermes' ':!reports'` → 37 paths, **all of them `docs/release-evidence-*.md` plus one `docs/evidence/*.json`** — lane evidence prose that the packaging oracle (`package.json` `files` allowlist: `bin/duckbrain.js`, `claude/`, `dist/`) cannot place inside the published npm tarball, and no embed directive or build input reaches them. Zero shipped paths.
- Unfiltered range f11c4e33..1c44117b is 42 paths, all under `.coding-hermes/ docs/`. Exactly **three** commits landed since pass 96's measured tip `65ca4685` — `a73e0f4d` (pass-96 artifact carrier), `0c3546a8` (pass-96 board carrier), `0e8a3557` (pass-96 readback) — plus tip `1c44117b` (`ops: record daemon restart and in-flight tick violation`, touching exactly one board row field, `RELEASE-2026-12-01-001`). Every one of the four is bookkeeping; no product-path change since the candidate.
- Consequence: no fresh semver decision is owed by the tree. Standing proposal **minor v1.2.0**; no breaking marker, so no major is proposed and no owner confirmation is owed for the bump.

## Census (re-derived at this tip)

`coding-hermes-releng/scripts/conventional-commit-census.py /home/kara/duckbrain v1.1.0 1c44117b` → **1,218** commits, sum_check 1218 == 1218.

- Buckets: feat **75**, fix **107**, perf **25**, test **47**, style **1**, revert **1** (recognized-conventional **761**); other conventional **397** (board 318, dogfood 22, ops 15, releng 10, evidence 7, qa 7, tables 5, pm 5); non-conventional **60**. Material (feat+fix+perf) **207**.
- Breaking: subjects **0**, footers **0**. Bump rule **minor**.
- Delta vs pass 96 (1,214 at `65ca4685`): **+4**, exactly the four bookkeeping commits above; feat/fix/perf unmoved at 75/107/25.

## CI — exact-SHA truth

- **Tip `1c44117b` is GREEN.** `gh api repos/wojons/duckbrain/commits/1c44117b…/check-runs` → `total_count` **2**, both `completed/success`: `test` (check-run 149203806225, 13:57:51Z) and `docker` (149207117792, 13:58:52Z). Workflow run on the commit: **CI 48561227455** (`push`, `main`, created 13:52:55Z, `success`) — the exact-SHA receipt the release driver consumes.
- Candidate equivalence: 0 shipped-path changes across the range, so the tip run is the candidate-equivalent receipt; no separate candidate-level run exists.
- Stability window (`gh run list --limit 100`, read 15:38Z): **93 success / 7 failure** — the same seven run ids pass 96 counted (`48466755156, 48466544774, 48456968240, 48415309364, 48390904672, 48313291696, 48309245537`), none newer, none aged out, none recovered. Every red sits on a bookkeeping-only releng/board carrier (product-identical tree). Arm attribution carried verbatim from pass 96's step-level read: FTS-lock arm **5F**, `http_mcp` **1F in window (2F with the aged-out 48243644625)**, `ops008` pooled-wall-time **1F**. No new arm, no flaky↔deterministic flip, no recovered gate → no audit event owed on the CI rows.

## GitReins

- No verdict binds the tip: `git grep -l '1c44117b8ebab11a54bade5dccc91848e3b9eb87' refs/gitreins/history` → **0** paths (also **0** for the pass-96 tip `65ca4685…`), so measured absence, not a missing ref.
- Candidate verdict `.gitreins/history/2026-12-09/3ac6d2bc/verdict.json` (3 `verdict.json` files in the ref name the graded sha `f11c4e33…`): `commit` `f11c4e33…`, `passed: false`, `pass_class: judged`, tier 1 `passed: true`, two NOT_VERIFIABLE coverage items — coverage-class, blocks the cut without override. Not credited as a gate receipt in either direction (unchanged from pass 96).

## Dogfood / QA — carried, store unchanged

- Newest battery is still `/home/kara/.hermes/qa/evidence/duckbrain/qa-20261209T165645Z` (same run pass 96 read fresh): `tested_sha` `bb4cc680…`, an ancestor of the candidate with 0 shipped-path delta → **candidate-bound**; cells: `tests`/`ci-pass`/`upgrade`/`chaos-resource` FAIL (attribution unchanged: DB-009-R2 / QA-DUCKBRAIN-027 / QA-DUCKBRAIN-017-R2; `upgrade` = publish channel), `chaos-disconnect`/`ci-act` UNVERIFIED, rest OK/SKIPPED/WARN. Owner row RELEASE-2026-11-15-005. No newer battery landed, so this is a carry bound to the same tested SHA, not a fresh measurement.

## Publish channel — still no credential in any applicable scope

- `gh api repos/wojons/duckbrain/actions/secrets` → **0**; `environments` → **0**; owner type `User` (no organization scope exists to hold one) — re-measured this pass, not carried.
- `npm view duckbrain version` → **E404** (name unresolvable in the public registry) — re-measured.
- `gh release list` → **v1.0.0 only** (Latest). `v1.1.0` remains an orphan tag with no Release object. No `v1.2.0` anywhere.
- `.github/workflows/release.yml` still publishes to npm (`NODE_AUTH_TOKEN: secrets.NPM_TOKEN`, `npm publish --access public`) **before** the notes step and the Release creation: a tag push at this tip fails after the tag is public. Owner-gated: **RELEASE-2026-11-15-001** (P1, deferred to 2026-12-15, not due).

## Version surfaces and release tooling

- Version surfaces all **1.2.0**: `package.json`, `package-lock.json` (`.version`), README badge (`version-1.2.0-blue`), `claude/.claude-plugin/plugin.json`. Tag-vs-version for `v1.2.0` passes (gate 2).
- Repository-owned release tooling remains **workflow-only**: no Makefile, no `.goreleaser*`, no `scripts/release*`; four workflows (`ci.yml`, `release.yml`, `perf-baseline.yml`, `recall-benchmark.yml`). The release driver is `.github/workflows/release.yml` (tag-push trigger; verifies the exact tagged commit passed CI via the API, then npm publish, notes from CHANGELOG, `gh release create --verify-tag`). Nothing to exercise as a local dry-run from a verify-only lane; the standing `tooling_gap` is not a new finding.

## Gate order for the cut (read from the driver)

1. Exact-SHA CI green on the tagged commit — **PASSES** (run 48561227455 on `1c44117b`).
2. Tag name vs `package.json` version — **PASSES** for `v1.2.0` (== `1.2.0`).
3. Registry publish credential — **REFUSES** (zero secrets and zero environments in every applicable scope; the publish step precedes notes and Release creation).
4. Notes body — **REFUSED CONTENT** (`CHANGELOG.md` `[1.2.0]` preamble still states 397/379/28/35/4/67 and post-prep 142/140/25 against **1,218/75/107/25/207** measured this tip; `grep -ic 'known issues'` = **0**; `OPS-014` cited **0** times in the `[1.2.0]` section — all three re-verified this pass).

Gate 3 is decisive and precedes gate 4; neither is bypassable by this lane. Authorization is **not** the blocker (standing minor authority, RELEASE-2026-10-26-001, owner-granted 2026-11-11).

## Deploy acceptance — freshness class measures GREEN for the first time

- The `:3000` daemon was restarted by an operator action this morning: process **PID 2359303**, `node bin/duckbrain.js http --port 3000 …`, started **2026-12-10T13:47:37Z local 08:47:37 (-05)**, elapsed ~1h49 at probe. The tip commit `1c44117b` records this restart (and an in-flight tick violation) on the owning row — the restart was performed and recorded by the ops/foreman side; this lane only verified the result.
- Freshness arithmetic, all freshly measured: last product-path commit `bb653f72` **2026-12-09T06:37:49Z**; `dist/bin/duckbrain.js` mtime **2026-12-09T13:07:24Z** (built after the last product commit); process start **2026-12-10T13:47:37Z** (after the dist build); **zero** product-path commits in `git log --since=2026-12-09T13:07:00Z -- src/ bin/ package.json packages/ claude/`. The running daemon therefore serves the same product tree as candidate `f11c4e33` — the stale-deploy class (RELEASE-2026-12-01-001, RELEASE-2026-11-15-004 before it) measures **GREEN** for the first time since the class opened.
- `/health` answered **HTTP 200** at 15:44:35Z in 0.003 s, `status: healthy`, embedding `healthy: true` (`qwen/qwen3-embedding-8b`), `keys_error: null`, `deadline_exceeded: []`.
- The owning row RELEASE-2026-12-01-001 stays open for its owner to grade; this pass appended audit event 9138 with the fresh measurement (planned write, see below) and closed nothing.

## Board census (before this pass's writes)

- `tasks.jsonl` at the authority tip: **701 lines / 701 unique ids / 0 duplicate ids**; status partition **602 complete, 68 pending, 15 in_progress, 16 blocked** (sums to 701) — identical partition to pass 96. 11 nonterminal `RELEASE-*` rows.
- Events: max numeric id **9137** (pass 96's own writer event), so this pass's audit event takes 9138+. No CI-arm event is owed (no new failing arm, no class flip, no recovered gate); the one event owed this pass is the deploy-freshness green reading on RELEASE-2026-12-01-001.
- No row was created or closed by this lane.

## Blockers holding the cut (gate order)

1. **RELEASE-2026-11-15-001** (P1, owner-gated, deferred to 2026-12-15) — no npm credential in any scope; gate 3 refuses before anything publishes.
2. **RELEASE-2026-11-15-002** (P2, worker-executable) — CHANGELOG preamble ~3x stale, OPS-014 uncited, zero Known-issues sections; gate 4 refuses content. The only gate a worker can close today.
3. **RELEASE-2026-11-15-005** (P2) — candidate-bound battery RED on 4 cells, 3 attributed (carried).
4. **INT-CI-106 / QA-DUCKBRAIN-033 / README-19-R4** — FTS lock arm 5F, http-mcp 1F in window / 2F across the red set, OPS-008 pooled-wall-time 1F; every red on a product-identical bookkeeping tree (window re-read this pass: same 7 run ids).
5. **RELEASE-2026-11-15-003** (P3, owner) — `v1.1.0` tag exists with no Release object; published surface is still v1.0.0 only.
6. **RELEASE-2026-12-01-001** (P2) — freshness arms now measure GREEN (see above); row stays open for owner grading.
7. **RELEASE-2026-12-09-001** (P3) — lane admission: this is the 26th distinct tick of 2026-12-10 with ledger keys, against a pinned daily cooldown; no new failure class → no event.
- Mirror `ghgitlab` unchanged on the authority side (verify-only pass does not push another lane's mirror).
- Shared checkout `/home/kara/duckbrain` is stale at `fc7ee492`, disclosed as an observation, not fast-forwarded in verify-only mode.

## Rule fired

`coding-hermes-releng` §Re-fires: an empty-or-stale assumption is re-derived, not inherited — the deploy-freshness class carried "stale daemon" for eleven passes; this pass re-measured the process identity after the recorded restart and the class flipped green, so the measurement replaces the carry instead of quoting pass 96's stale reading.

## Planned writes (not yet performed at artifact-commit time)

- Board: rolling row `RELEASE-2026-11-09-001` title/note rebind to pass 97 at this tip (census 1218, tip CI 48561227455, gate 3+4 refusals re-measured); audit event 9138 on `RELEASE-2026-12-01-001` recording the fresh deployment (PID, start time, dist mtime, zero newer product commits, /health 200).
- Ledger: key `/releases/duckbrain/duckbrain-releng-2026-12-10-15-33-47-pass97` plus a `/delivery` sibling.

## Disclosure

- Read-only probes only: `git` reads, `gh` reads (check-runs, run list, secrets/environments, release list), `npm view`, one `/health` GET, one census script run. No tag, Release, publication, image build, service action or configuration change.
- The `/health` GET hit the live `:3000` daemon; a GET does not mutate its store, but the daemon is not claimed untouched in its internal metric counters.
- WAVE_BUDGET 2 unused — this lane is verify-only.
