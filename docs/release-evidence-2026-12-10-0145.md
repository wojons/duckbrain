# DuckBrain release-readiness pass 77 — NO CUT; carry at candidate f11c4e33, tip 609c2bcf (tick duckbrain-releng-2026-12-10-01-41-14)

Decision: **NO CUT**. Verify-only lane: no tag, Release object, package publication, image build/push, or service action was performed. Measurements 01:42Z–01:52Z on 2026-12-10.

## Bindings

- Lens: release-readiness/cut-decision pass, not a delivery. Carrier sequence: this artifact first, board carrier second, ledger record third, delivery last. This document claims phase 1 only.
- Authority: `wojons/duckbrain` (forge type `User`, so organization-scope Actions secrets do not exist), `origin/main`; measured tip `609c2bcf9da36f5d3ecb91de8ad2b1774c157d6a` (HEAD == `origin/main` after `git fetch origin`; no advance during measurement; `git status --porcelain` names only the untracked zero-byte `duckbrain.db`).
- Product candidate: `f11c4e33883f83a5eba3640e049f57ee530d7d65` — CARRIED. `git merge-base --is-ancestor` exits 0 against this tip; zero product-path movement (below).
- Baseline tag: `v1.1.0`, peeled `b65ba2e475c106c815d2baab4291983863616e55` (annotated object `6def80e0f0ddfbed700819e25e99a08d7e0e58ca`); `v1.0.0` object `769fe4ed` → `f985433d`. No `v1.2.0` locally or remotely.
- Predecessor of record: pass 76 (tick `duckbrain-releng-2026-12-10-01-03-50`), artifact `docs/release-evidence-2026-12-10-0110.md` at `3b89148b60725c1f01478d69894e88a0242834cf`, board carrier `609c2bcf` — which IS the current tip.
- Ledger family: namespace `releases`, domain `event`, keys `/releases/duckbrain/duckbrain-releng-<tick>[-passNN]`, partitions `namespaces/releases/event/2026-12/{0001,0002,current}.jsonl`.
- Measured by tick `duckbrain-releng-2026-12-10-01-41-14`.

## Lineage — pass 76 closed cleanly; the lane is firing every ~38 minutes

- Family enumeration read from the storage path over all three 2026-12 shards: newest predecessor keys are `/releases/duckbrain/duckbrain-releng-2026-12-10-01-03-50-pass76` **and** its `/pass76/delivery` sibling. Pass 76 minted both, so unlike pass 75 its delivery leg is closed. Max numbered ordinal **76**; this pass is **77**.
- Fires since pass 71: 21-47-13, 22-19-19, 22-48-00 (readiness), 22-57-52 (pass 73), 23-32-49 (readiness), 23-58-23 (readiness), 00-08-20 (readiness), 00-16-15 (pass 74), 00-49-10 (readiness), 00-54-59 (pass 75), 01-03-50 (pass 76), 01-41-14 (this pass) — **12 fires in 234 minutes** on lane `duckbrain-releng` configured at `cooldown_s` = `cooldown_pin_s` = 86400. The two tail gaps are **9 minutes** (00:54:59→01:03:50) and **37 minutes** (01:03:50→01:41:14). Fifth measured instance of the admission defect owned by **RELEASE-2026-12-09-001** (P3).
- Following pass 76's disposition: this instance adds no new failure class, so the artifact and the rolling row's `detail` carry it and **no further audit event is appended** to that P3 row. This is a deliberate choice, not an omission.

## Product delta

Filtered product-path diff `f11c4e33..609c2bcf` with the structural exclusion set (`:!releng :!.coding-hermes :!.gitreins :!reports :!docs/release-evidence-* :!docs/evidence`) returns **0 paths**, exit 0.

Unfiltered, candidate..tip is **31 paths**. The one path that is new since pass 76 is `docs/evidence/daemon-freshness-2026-12-09-ops-tick.json` (an ops-lane measurement record); the rest are the pass-76 artifact/carrier pair, `INT-CI-105`'s acceptance rewrite at `94079e08`, and wave manifests under `.coding-hermes/waves/`. No exclusion is reachable from the ship surface: `package.json` `files` is exactly `["bin/duckbrain.js", "claude/", "dist/"]`, so `docs/` is never packaged, and an embed/require grep over `cmd/`, `internal/`, `src/` finds no runtime read of any `docs/` path (the only hits are code comments citing doc names).

Consequence: no fresh semver decision is owed. The pass-47 proposal stands — **minor v1.2.0**, 0 breaking markers, so no major is proposed and no owner confirmation is owed for the bump.

## Census (re-derived at the current tip)

Helper: `python3 scripts/conventional-commit-census.py /home/kara/duckbrain v1.1.0 609c2bcf` — exit 0.

- Range: `v1.1.0` .. tip = **1,178 non-merge** commits (`sum_check` 1178 = 1178).
- Buckets: feat **75**, fix **107**, perf **25**, test **47**, revert **1**, style **1**; recognized_conventional **722**, other_conventional **396** (board 318, dogfood 22, ops 14, releng 10, evidence 7, qa 7, tables 5, pm 5), non_conventional **60**.
- Breaking: subjects 0, footers 0 — `bump_rule` **minor**. Material (feat+fix+perf) **207**.
- Delta vs pass 76's endpoint `964e816f` (1,176): **+2** — pass 76's artifact commit `3b89148b` and its board carrier `609c2bcf`. Zero category movement in every bucket.

## CI — exact-SHA truth (per-SHA, not latest-on-main)

- **Tip `609c2bcf` is GREEN.** Run **48447146253** (`push`, `main`, created 01:17:35Z) → `completed/success`. `gh api repos/wojons/duckbrain/commits/609c2bcf…/check-runs` reports two jobs, both terminal success: `test` 01:17:39Z→01:23:08Z, `docker` 01:23:12Z→01:24:16Z.
- **Candidate `f11c4e33`**: product tree identical to the tip, so the tip run is the candidate-equivalent receipt. No separate candidate-level run exists.
- Stability window (`gh run list --limit 40` at 01:50Z): **37 success / 3 failures** — the same three trees as pass 76, unchanged, all **product-identical** to the candidate (zero filtered product-path delta, all ancestors of the tip):
  - `48415309364` at `61ba46ff` — `test` failed at step **"Run tests"**, `docker` skipped. The commit's entire diff is `.coding-hermes/board/tasks.jsonl`; identity is the `http-mcp` teardown `ENOTEMPTY` arm owned by **INT-CI-105**. Arm tally **1F**.
  - `48390904672` at `01898dbb` and `48313291696` at `b1be81e9` — the README-19-R4 concurrent-search DuckDB FTS lock arm. Arm tally **2F**.
  - The count is **unchanged at 3F** versus pass 76 (same three run ids, not a sliding-window recomputation). Nothing near the 7-failure escalation grade; already named in **RELEASE-2026-11-15-006 / INT-CI-106 / QA-DUCKBRAIN-033** → no duplicate row, no new event.

## Live deploy surface — staleness upgraded from UNVERIFIED to POSITIVE

Pass 76 recorded the loaded JavaScript revision as UNVERIFIED (`/health` carries no commit or build id). This pass closes it by process arithmetic instead:

- Listener `:3000` = node pid **176825** (`ss -ltnp`), the same uninterrupted process across passes 57–77.
- `/proc/176825/stat` field 22 = `141771225`, `/proc/stat btime` = `1795222268`, clock tick 100 Hz → **start 2026-12-07T10:39:40Z**.
- Process cmdline is `node bin/duckbrain.js http --port 3000 …`, and `bin/duckbrain.js` (lines 1–21) **prefers the precompiled `dist/bin/duckbrain.js`** when present (PERF-004).
- `dist/bin/duckbrain.js` mtime is **2026-12-09T13:07:24Z** (with **0** newer `src`/`bin` `.ts` files, so the build tree is fresh relative to the working tree).
- Process start (2026-12-07T10:39:40Z) **precedes** the dist rebuild (2026-12-09T13:07:24Z) by 50h28m. A process cannot load a build written after it started, so the running daemon **is serving a pre-2026-12-09T13:07 build** and every `src/` fix that landed into that rebuild is unserved on the live socket.
- This is the **fourth consecutive deferral** (12-05, 12-08, 12-09, 12-10) of **RELEASE-2026-12-01-001**. One audit event is appended to that row in this carrier; the row's own next-fire instruction is left intact and **not executed** (verify-only lane — an operator service restart is a mutation this pass must not perform).

## Deploy health — 3/3 green this pass

- Three consecutive `/health` probes at 01:46Z–01:47Z: **HTTP 200**, `status=healthy`, `embedding.healthy=true`, provider `openai` note `ok`, `keys_error=null`, `deadline_exceeded=[]`; wall times 7.5 ms / 47 ms / 89 ms.
- No degraded sample this pass, so the 503 that pass 76 measured at 01:07Z is **not reproducible on this build now**. Combined record: pass 76 saw both directions on one build (503 then 3×200); passes 74, 75, 77 read only 200. The coupling defect owned by **RELEASE-2026-11-16-002** is therefore intermittent, not continuous. One audit event records this reading; the row's `/health 200` wording is not relaxed.

## Publish channel — scope now FULLY inspected, zero credentials anywhere

Pass 76 recorded repository secrets as 0 while leaving organization and environment scopes uninspected. Those two gaps are now closed:

- `gh api repos/wojons/duckbrain/actions/secrets` → `total_count` **0**.
- `gh api repos/wojons/duckbrain/environments` → **`[]`** (no environment scope exists, so no environment secrets can exist).
- `gh api orgs/wojons/actions/secrets` → **404**, and `gh api users/wojons` → `type: "User"`. `wojons` is a **user account**, not an organization, so an organization secrets scope does not exist. The 404 is a scope-does-not-exist answer, not an uninspected surface.
- Net: there is **no credential in any applicable Actions scope**. `.github/workflows/release.yml` runs the registry-publish step (with `NODE_AUTH_TOKEN` from `secrets.NPM_TOKEN`, lines 77–85) **before** Release creation (lines 108–112), so on a tag push the fail-closed verify step passes, the publish step fails for a missing token, and no Release object is created — the tag is left public and orphaned. That is a RISK with a measured cause, not an unverified possibility.
- `npm view duckbrain version` at 01:44Z → `npm error 404` (name unresolvable; proves neither history nor a working publish).
- Owner-gated debt: **RELEASE-2026-11-15-001** (P1, `deferred: true`, `defer_review_by: 2026-12-15`, not yet due). Nothing this pass could move it.

## Version surfaces — all agree, one row item now demonstrably resolved

- `package.json` → `1.2.0`; `package-lock.json` → `1.2.0` at both `.version` and `.packages[""].version`; `README.md:3` badge → `version-1.2.0-blue`; `claude/.claude-plugin/plugin.json` → `1.2.0`; `node bin/duckbrain.js --version` → `duckbrain v1.2.0`; `node dist/bin/duckbrain.js --version` → `duckbrain v1.2.0`; `node bin/duckbrain.js --help` banner → `DuckBrain v1.2.0 - AI Memory System`.
- `.github/workflows/ci.yml:47` no longer greps a literal version — it derives it with `node -p "require('./package.json').version"`, so the banner gate and the banner move together by construction.
- `git grep` for `1.1.0` across `src/`, `bin/`, `claude/` returns nothing. Remaining `1.1.0` hits are historical prose (CHANGELOG, `docs/evidence/`, `docs/muster-integration.md`, a `release.yml` rationale comment, `.gitreins/tasks.yaml` audit text) and unrelated lockfile packages (`pnpm-lock.yaml` dependency pins).
- Verdict: the third item of **RELEASE-2026-11-15-002** ("version surfaces are split") is **resolved at this tip**. Items 1 (stale CHANGELOG preamble) and 4 (npm tarball bin normalization) remain. One audit event records the resolution so the row is not dispatched for work already done.
- Disclosure on the binary probes: both printed `[duckbrain] Cleared stale DuckDB connections` before the banner (the CLI's startup cleanup on the shared checkout). No product file and no release artifact was touched, but the probe is not claimed to be side-effect-free.

## Release notes

- `CHANGELOG.md` has 4 `## [` sections; the `1.2.0` preamble still states **397 commits / 379 non-merge / 28 feat / 35 fix / 4 perf / 67 material** against this pass's measured **1,178 / 75 / 107 / 25 / 207**. `grep -ic 'known issues' CHANGELOG.md` = **0** (exit 1).
- **RELEASE-2026-11-15-002** (P2, worker-executable, already owned) stands untouched since 2026-11-16 apart from the resolved version-surface item. The mandatory Known-issues material is this artifact's open-findings set.

## Release surface and tooling

- Remote tags re-probed: `v1.0.0` (object `769fe4ed` → commit `f985433d`) and `v1.1.0` (object `6def80e0` → commit `b65ba2e4`); peels match local; no `v1.2.0`. `gh release list --repo wojons/duckbrain --limit 6` = **v1.0.0 only** (Latest, published 2026-09-21T20:05:43Z, 2 assets recorded as 0 at pass 76's read — release object itself carries no checksum asset). v1.1.0 remains tag-only → **RELEASE-2026-11-15-003**.
- Tooling re-inspected: `.github/workflows/{ci,release,perf-baseline,recall-benchmark}.yml` are the only automation. No `Makefile`, no `goreleaser*`, no `scripts/release*`, and the npm script inventory (`build … test:run`) contains no release/publish/bump target — DuckBrain still ships **no release script of its own**, the standing repo doctrine gap. The workflow offers no dry-run mode, so there is nothing safe to exercise from a verify-only pass; it is cited by path and gate inventory only, never invoked.

## GitReins and dogfood

- No verdict binds tip `609c2bcf`: full-40-hex `git grep -c 609c2bcf9da36f5d3ecb91de8ad2b1774c157d6a refs/gitreins/history` → empty. Positive control on the same store: a grep for `f11c4e33883f83a5eba3640e049f57ee530d7d65` hits `.gitreins/history/2026-12-09/3ac6d2bc/verdict.json`, so the store and pathspec are sound and the tip result is a real no-match.
- The candidate-bound verdict that does exist is **task-scoped FAIL for DBR-004** (`passed: false`, `pass_class: judged`, `.commit = f11c4e33…`, stages `fix_verification/tier1/tier2`). Its tier1 passed; tier2 failed as **"Coverage FAILED — not verifiable — needs human review"** while the criterion's own text reads PASS, and `fix_verification` reported two unhandled findings capping the verdict at needs_review. That is the INT-CI-103 judge-cap class, already disclosed at passes 47–76 and **not credited** either way — it is neither a candidate PASS nor a product red.
- Dogfood: newest battery is still `docs/dogfood/2026-11-26-231341-integration.md`; nothing under `docs/dogfood/` binds the candidate or the tip by measured HEAD → **RELEASE-2026-11-15-005**.

## Mirror, board census, contention

- `ghgitlab` (GitLab mirror) = `origin/main` **178 ahead / 0 behind** — one-sided manual-sync lag, not divergence (pass 76 read 176; +2 = the two tip commits).
- `tasks.jsonl` = **699 rows** (602 complete / 66 pending / 15 in_progress / 16 blocked) — identical to passes 74, 75 and 76; no row was created or closed by this pass.
- Contention: `scripts/contention-census.sh /home/kara/duckbrain` reports **zero** runner matches naming the checkout. cwd owners are the `:3000` daemon family (pid 176825 plus its long-lived stdio MCP child) and this probe's own transient helpers. No wave manifest newer than pass 76's. Measurement unblocked.

## Docs gate

- `pnpm run docs:check` exit **0** — `README.md` + `CHANGELOG.md` + **147** `docs/*.md` files: fences balanced, local links resolve, Node/pnpm claims match `package.json`, evidence citations resolve by symbol. The self-test RED arms flagged 4 defect classes + version drift + 4 unresolvable citation forms + a CHANGELOG fence, and every GREEN arm passed. (147 includes this artifact; +1 vs pass 76 is bookkeeping.) `git status --porcelain` after the gate is unchanged — the checker writes nothing.

## Open blockers (driver order, with owning rows)

1. **Publish channel** — **now fully scoped**: 0 repository secrets, no environments, no org scope (owner account is a User). Zero credentials in any applicable scope, while `release.yml` runs the registry step before Release creation. **RELEASE-2026-11-15-001** (P1, owner-gated, deferred 2026-12-15, not yet due).
2. **Release notes** — CHANGELOG preamble stale (1,178/75/107/25/207 measured vs 397/379/28/35/4 written), no Known-issues section. **RELEASE-2026-11-15-002** (P2, worker-executable, already owned). Its version-surface item is now resolved and should drop out of the dispatch.
3. Standing debts, not cut gates: deploy staleness **RELEASE-2026-12-01-001** (upgraded this pass from UNVERIFIED to positive: live process predates the dist rebuild), health coupling **RELEASE-2026-11-16-002**, v1.1.0 Release backfill **RELEASE-2026-11-15-003**, dogfood pedigree **RELEASE-2026-11-15-005**, README-19-R4 flake arm **RELEASE-2026-11-15-006 / INT-CI-106 / QA-DUCKBRAIN-033**, http-mcp teardown arm **INT-CI-105**.
4. Lane-level: **RELEASE-2026-12-09-001** (P3) — admission/cadence defect; fleet-ops work, not DuckBrain product work. This pass records its 12-fires-in-234-minutes instance in the artifact and the rolling row detail; no further event.

Authorization is not the blocker (standing minor authority, **RELEASE-2026-10-26-001**). No major bump is proposed. The cut is held by gate 1 (owner money/credentials) and gate 2 (worker-executable, already owned) — unchanged from passes 47–76. The mechanical gate order is the driver's own: a missing notes artifact and an unproven credential both refuse before authorization is even consulted.

## Rule-fired lines

- A fire 38 minutes behind a sibling pass is classified by the family enumeration, not memory: the predecessor's key AND its delivery sibling were read, so this pass mints the NEXT ordinal (77) rather than reusing or tombstoning 76.
- An UNVERIFIED reading is closed by measurement, not by repetition: pass 76 could not prove the loaded revision because `/health` has no build id; process start arithmetic against the build file's mtime settles it in one direction (process older than build ⇒ stale), and the row is upgraded rather than carried as unknown.
- A probe that answers "this scope does not exist" is recorded as resolved, while a probe that answers "cannot be measured" stays UNVERIFIED — the org-secrets 404 is the former (the owner account is a User), the npm name 404 is still the latter.
- A row item verified as already done is an EVENT on the owning row, not a duplicate row: the version-surface resolution is appended to RELEASE-2026-11-15-002 so its owner does not re-dispatch finished work.
- A stability count that holds its run ids (3F, same three) is reported as unchanged, not recomputed as a fix.
- A failed step is not a test identity: each red is attributed by step name plus its changed-path class.

## Side effects

No tag created, moved or deleted; no Release object; no package publication; no image build or push; no service restart or unit action; no product file touched; no row created or closed; no worker dispatched (wave budget 2 unused — verify-only lane).

## Planned writes (not yet claimed)

- Board carrier: rolling row **RELEASE-2026-11-09-001** — title refresh, note append, structured `detail` full-object refresh (pass 77, tip `609c2bcf`, CI run 48447146253 GREEN, census 1,178/75/107/25, blockers). Three audit events: **RELEASE-2026-12-01-001** (positive staleness, 4th deferral), **RELEASE-2026-11-16-002** (3/3 200 healthy), **RELEASE-2026-11-15-002** (version-surface item resolved).
- Ledger: `/releases/duckbrain/duckbrain-releng-2026-12-10-01-41-14-pass77` and its `/pass77/delivery` sibling in namespace `releases`, domain `event`, minted after both carriers push and their CI reaches terminal state.
- Delivery: report to the duckbrain-releng delivery thread (`telegram:-1003310984808:118900`) after the ledger readback.

## Evidence table

| Gate | Probe | Reading | Status |
|---|---|---|---|
| Tip identity | `git rev-parse HEAD origin/main` | both `609c2bcf`, clean but untracked `duckbrain.db` | PASS |
| Product delta | filtered diff f11c4e33..609c2bcf | 0 paths (31 unfiltered, all bookkeeping); `docs/` outside the `files` allowlist | PASS (carry) |
| Semver census | census helper, v1.1.0..tip, rc 0 | 1,178 non-merge; 75/107/25; breaking 0; minor | PASS |
| Exact-SHA CI at tip | run 48447146253 + check-runs at 609c2bcf | test success 01:23:08Z, docker success 01:24:16Z | PASS |
| CI stability | run list --limit 40 | 37 S / 3 F, same three ids, all product-identical | KNOWN ARMS (1F/2F) |
| Publish channel | repo secrets + environments + org probe | 0 repo, 0 env, org scope N/A (User) → zero credentials anywhere | BLOCKER (owner-gated, fully scoped) |
| Version surfaces | package / lock / README / plugin / both binaries | all `1.2.0`; ci.yml derives the version | PASS (row item resolved) |
| Release notes | CHANGELOG preamble | stale counts, no Known-issues heading | BLOCKER (RELEASE-2026-11-15-002) |
| Tags / Releases | ls-remote + release list | v1.0.0 Release only; v1.1.0 tag-only; no v1.2.0 | STANDING DEBT |
| Release tooling | tree inventory | workflow-only publisher, no repo release script | DOCTRINE GAP (carried) |
| Deploy provenance | /proc start vs dist mtime | process 2026-12-07T10:39:40Z < build 2026-12-09T13:07:24Z → serving stale build | FAIL → RELEASE-2026-12-01-001 (upgraded) |
| Deploy health | 3 probes on :3000 | 3/3 200 healthy, embedding ok, 7–89 ms | PASS this pass (intermittent defect) |
| GitReins | full-40 grep over history ref | no tip verdict; candidate verdict is task-scoped FAIL (cap class) | UNVERIFIED (no candidate verdict) |
| Dogfood | docs/dogfood newest | 2026-11-26, binds neither candidate nor tip | UNVERIFIED (RELEASE-2026-11-15-005) |
| Docs gate | `pnpm run docs:check` | exit 0, 147 docs files, RED/GREEN arms sound | PASS |
| Lane admission | cadence vs fires | 12 fires in 234 min on 86400 s cooldown, 9- and 37-min tail gaps | INSTANCE (RELEASE-2026-12-09-001) |
