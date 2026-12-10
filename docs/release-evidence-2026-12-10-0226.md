# DuckBrain release-readiness pass 78 — NO CUT; carry at candidate f11c4e33, tip d5f3eef0 (tick duckbrain-releng-2026-12-10-02-26-45)

Decision: **NO CUT**. Verify-only lane: no tag, Release object, package publication, image build/push, or service action was performed. Measurements 02:27Z–02:40Z on 2026-12-10.

## Bindings

- Lens: release-readiness/cut-decision pass, not a delivery. Carrier sequence: this artifact first, board carrier second, readback carrier third, ledger record fourth, delivery last. This document claims phase 1 only.
- Authority: `wojons/duckbrain` (forge account type `User`, so organization-scope Actions secrets cannot exist), `origin/main`; measured tip `d5f3eef0eda4a5ccdbbe554ca600f0df10f4b0b1` (HEAD == `origin/main` after `git fetch origin`; no advance during measurement; `git status --porcelain` names only the untracked zero-byte `duckbrain.db`).
- Product candidate: `f11c4e33883f83a5eba3640e049f57ee530d7d65` — CARRIED. `git merge-base --is-ancestor` exits 0 against this tip; zero product-path movement (below).
- Baseline tag: `v1.1.0`, peeled `b65ba2e475c106c815d2baab4291983863616e55` (annotated object `6def80e0f0ddfbed700819e25e99a08d7e0e58ca`); `v1.0.0` object `769fe4ed` → `f985433d`. No `v1.2.0` locally or remotely.
- Predecessor of record: pass 77 (tick `duckbrain-releng-2026-12-10-01-41-14`), artifact `docs/release-evidence-2026-12-10-0145.md` at `3ae5b6c2ffb2c3eef59bf23464075d3ca372c6fc`, board carrier `d5f3eef0` — which IS the current tip.
- Ledger family: namespace `releases`, domain `event`, keys `/releases/duckbrain/duckbrain-releng-<tick>[-passNN]`, partitions `namespaces/releases/event/2026-12/{0001,0002,current}.jsonl`.
- Measured by tick `duckbrain-releng-2026-12-10-02-26-45`.

## Lineage — pass 77 closed both legs; this is pass 78

- Family enumeration read from the disk partitions over all three 2026-12 shards: the newest predecessor keys are `/releases/duckbrain/duckbrain-releng-2026-12-10-01-41-14-pass77` (02:02:26Z) **and** its `/pass77/delivery` sibling (02:02:53Z). Pass 77 minted both, so its delivery leg is closed. Max numbered ordinal **77**; this pass is **78**.
- Fires since pass 71: 21-47-13, 22-19-19, 22-48-00, 22-57-52 (pass 73), 23-32-49, 23-58-23, 00-08-20, 00-16-15 (pass 74), 00-49-10, 00-54-59 (pass 75), 01-03-50 (pass 76), 01-41-14 (pass 77), 02-26-45 (this pass) — **13 fires in 279 minutes** on lane `duckbrain-releng`, configured `cooldown_s = 86400` (`~/.hermes/fleet.toml:3485`). The tail gap is **45 minutes** (01:41:14→02:26:45). Sixth measured instance of the admission defect owned by **RELEASE-2026-12-09-001** (P3).
- Following passes 76 and 77: this instance adds no new failure class, so the artifact and the rolling row's `detail` carry it and **no further audit event is appended** to that P3 row. Deliberate, not an omission.

## Product delta

Filtered product-path diff `f11c4e33..d5f3eef0` with the structural exclusion set (`:!releng :!.coding-hermes :!.gitreins :!reports :!docs/release-evidence-* :!docs/evidence`) returns **0 paths**, exit 0.

Unfiltered, `609c2bcf..d5f3eef0` is exactly **3 paths** — `.coding-hermes/board/{tasks,events}.jsonl` and `docs/release-evidence-2026-12-10-0145.md`, i.e. pass 77's own artifact/carrier pair. The single non-bookkeeping-looking path in the wider candidate..tip window remains `docs/evidence/daemon-freshness-2026-12-09-ops-tick.json` (an ops-lane measurement record). No exclusion is reachable from the ship surface: `package.json` `files` is exactly `["bin/duckbrain.js", "claude/", "dist/"]`, so `docs/` is never packaged, and an embed/require grep over `cmd/`, `internal/`, `src/` finds no runtime read of any `docs/` path (only code comments citing doc names).

Consequence: no fresh semver decision is owed. The pass-47 proposal stands — **minor v1.2.0**, 0 breaking markers, so no major is proposed and no owner confirmation is owed for the bump.

## Census (re-derived at the current tip)

Helper: `python3 scripts/conventional-commit-census.py /home/kara/duckbrain v1.1.0 d5f3eef0` — exit 0.

- Range: `v1.1.0` .. tip = **1,180 non-merge** commits (`sum_check` 1180 = 1180).
- Buckets: feat **75**, fix **107**, perf **25**, test **47**, revert **1**, style **1**; recognized_conventional **724**, other_conventional **396** (board 318, dogfood 22, ops 14, releng 10, evidence 7, qa 7, tables 5, pm 5), non_conventional **60**.
- Breaking: subjects 0, footers 0 — `bump_rule` **minor**. Material (feat+fix+perf) **207**.
- Delta vs pass 77's endpoint `609c2bcf` (1,178): **+2** — pass 77's artifact commit `3ae5b6c2` and its board carrier `d5f3eef0`. Zero category movement in every bucket.

## CI — exact-SHA truth (per-SHA, not latest-on-main)

- **Tip `d5f3eef0` is GREEN.** Run **48452081687** (`push`, `main`, created 01:53:32Z) → `completed/success`. `gh api repos/wojons/duckbrain/commits/d5f3eef0…/check-runs` reports two jobs, both terminal success: `test` 01:53:36Z→01:59:27Z, `docker` 01:59:30Z→02:00:14Z.
- **Candidate `f11c4e33`**: product tree identical to the tip (0 filtered product paths), so the tip run is the candidate-equivalent receipt. No separate candidate-level run exists.
- Stability window (`gh run list --limit 40` at 02:33Z): **38 success / 2 failures** — window arithmetic, not a fix:
  - `48415309364` at `61ba46ff` — `test` failed at step **"Run tests"**, `docker` skipped. The commit's entire diff is `.coding-hermes/board/tasks.jsonl`; identity is the `http-mcp` teardown `ENOTEMPTY` arm owned by **INT-CI-105**. Arm tally **1F**.
  - `48390904672` at `01898dbb` — the README-19-R4 concurrent-search DuckDB FTS lock arm. Arm tally **2F**.
  - **Correction to pass 77's sentence "same three ids, not a sliding-window recomputation":** the window did slide by two runs this pass, so the third product-identical red `48313291696` at `b1be81e9` **aged out** rather than being fixed. Its arm is unchanged (the same DuckDB FTS lock class); the 2F/38S reading counts the two ids still inside the window and is not evidence of a repair. Total across the three known product-identical trees remains 3F; nothing approaches the 7-failure escalation grade; all three are already named in **RELEASE-2026-11-15-006 / INT-CI-106 / QA-DUCKBRAIN-033** → no duplicate row, no new event.

## Live deploy surface — fifth consecutive deferral

- Listener `:3000` = node pid **176825** (`ss -ltnp`), the same uninterrupted process across passes 57–78.
- `/proc` start arithmetic (stat field 22 vs `/proc/stat btime`, 100 Hz) → **start 2026-12-07T10:39:40Z**; `ps -o lstart` agrees (`Mon Dec 7 05:39:40 2026`, elapsed 2-15:48).
- Process cmdline is `node bin/duckbrain.js http --port 3000 …`, and `bin/duckbrain.js` prefers the precompiled `dist/bin/duckbrain.js` when present (PERF-004).
- `dist/bin/duckbrain.js` mtime is **2026-12-09T13:07:24Z** (unchanged since pass 77).
- Process start precedes the dist rebuild by 50h28m, so the running daemon **serves a pre-2026-12-09T13:07 build** and every `src/` fix that landed into that rebuild is unserved on the live socket.
- This is the **fifth consecutive deferral** (12-05, 12-08, 12-09, 12-10 ×2) of **RELEASE-2026-12-01-001**. One audit event is appended to that row in this carrier; the row's own next-fire instruction is left intact and **not executed** (verify-only lane — an operator service restart is a mutation this pass must not perform).

## Deploy health — 3/3 green

- Three consecutive `/health` probes at 02:28Z: **HTTP 200** each, wall times sub-100 ms. Combined record across passes 74–78: pass 76 saw 503 then 3×200 on one build; passes 74, 75, 77, 78 read only 200. The coupling defect owned by **RELEASE-2026-11-16-002** remains intermittent, not continuous. No event appended this pass (reading unchanged from pass 77's 3/3).

## Publish channel — zero credentials in every applicable scope (shape correction)

- `gh api repos/wojons/duckbrain/actions/secrets --jq '{total_count,names:[.secrets[].name]}'` → `{"names":[],"total_count":0}`.
- `gh api repos/wojons/duckbrain/environments` → `{"total_count":0,"environments":[]}`. **Correction to pass 77's wording** ("→ `[]`"): the endpoint answers an OBJECT, not an array; the correct projection is `.total_count` = **0**, and the placeholder `|length` returns 2 (the object's own key count) — a shape trap that reads as "two environments". Conclusion is unchanged: **no environment scope holds a secret**.
- `gh api users/wojons --jq .type` → `User`; `gh api orgs/wojons/actions/secrets` → 404 because the organization scope does not exist. The 404 is a scope-does-not-exist answer, not an uninspected surface.
- Net: there is **no credential in any applicable Actions scope**. `.github/workflows/release.yml` runs the registry-publish step (`NODE_AUTH_TOKEN` from `secrets.NPM_TOKEN`) **before** Release creation, so on a tag push the fail-closed verify step passes, the publish step fails for a missing token, and no Release object is created — the tag is left public and orphaned. RISK with a measured cause, not an unverified possibility.
- `npm view duckbrain version --registry https://registry.npmjs.org` at 02:28Z → **E404** (name unresolvable).
- Owner-gated debt: **RELEASE-2026-11-15-001** (P1, `deferred: true`, `defer_review_by: 2026-12-15`, not yet due). Nothing this pass could move it.

## Version surfaces — all agree

- `package.json` → `1.2.0`; `package-lock.json` → `1.2.0`; `README.md:3` badge → `version-1.2.0-blue`; `claude/.claude-plugin/plugin.json` → `1.2.0`; `node bin/duckbrain.js --version` → `duckbrain v1.2.0`; `node dist/bin/duckbrain.js --version` → `duckbrain v1.2.0`.
- `.github/workflows/ci.yml:47` derives the version (`node -p "require('./package.json').version"`) instead of grepping a literal, so the banner gate and the banner move together by construction.
- Verdict: the third item of **RELEASE-2026-11-15-002** stays resolved (recorded at pass 77, audit event 9107). Items 1 (stale CHANGELOG preamble) and 4 (npm tarball bin normalization) remain.
- Disclosure: both binary probes printed `[duckbrain] Cleared stale DuckDB connections` (CLI startup cleanup). No product file and no release artifact was touched, but the probe is not claimed side-effect-free.

## Release notes

- `CHANGELOG.md` has 4 `## [` sections; the `1.2.0` preamble still states **397 commits / 379 non-merge / 28 feat / 35 fix / 4 perf / 67 material** against this pass's measured **1,180 / 75 / 107 / 25 / 207**. `grep -ic 'known issues' CHANGELOG.md` = **0** (exit 1).
- **RELEASE-2026-11-15-002** (P2, worker-executable, already owned) stands untouched since 2026-11-16 apart from its resolved version-surface item. The mandatory Known-issues material is this artifact's open-findings set.

## Release surface and tooling

- Remote tags re-probed: `v1.0.0` (object `769fe4ed` → commit `f985433d`) and `v1.1.0` (object `6def80e0` → commit `b65ba2e4`); peels match local; no `v1.2.0`. `gh release list --repo wojons/duckbrain --limit 6` = **v1.0.0 only** (Latest, published 2026-09-21T20:05:43Z). v1.1.0 remains tag-only → **RELEASE-2026-11-15-003**.
- Tooling re-inspected: `.github/workflows/{ci,release,perf-baseline,recall-benchmark}.yml` are the only automation, all `active`. No `Makefile`, no `goreleaser*`, no `scripts/release*`, and the npm script inventory contains no release/publish/bump target — DuckBrain still ships **no release script of its own**, the standing repo doctrine gap. The workflow offers no dry-run mode, so there is nothing safe to exercise from a verify-only pass; it is cited by path and gate inventory only, never invoked.

## GitReins and dogfood

- No verdict binds tip `d5f3eef0`: full-40-hex `git grep -c d5f3eef0eda4a5ccdbbe554ca600f0df10f4b0b1 refs/gitreins/history` → empty. Positive control on the same store: a grep for `f11c4e33883f83a5eba3640e049f57ee530d7d65` hits `.gitreins/history/2026-12-09/3ac6d2bc/{verdict.json,commit.patch,proofs.json}`, so the store and pathspec are sound and the tip result is a real no-match.
- The candidate-bound verdict that does exist is **task-scoped FAIL for DBR-004** (`passed: false`, `pass_class: judged`, `.commit = f11c4e33…`). Its tier1 passed; tier2 failed as "Coverage FAILED — not verifiable — needs human review" while the criterion's own text reads PASS, and `fix_verification` reported two unhandled findings capping the verdict at needs_review. That is the INT-CI-103 judge-cap class, already disclosed at passes 47–77 and **not credited** either way — neither a candidate PASS nor a product red.
- Dogfood: newest battery is still `docs/dogfood/2026-11-26-231341-integration.md`; nothing under `docs/dogfood/` binds the candidate or the tip by measured HEAD → **RELEASE-2026-11-15-005**.

## Mirror, board census, contention

- `ghgitlab` (GitLab mirror) = `origin/main` **180 ahead / 0 behind** — one-sided manual-sync lag, not divergence (pass 77 read 178; +2 = the two tip commits).
- `tasks.jsonl` = **699 rows** (602 complete / 66 pending / 15 in_progress / 16 blocked) — identical to passes 74–77; zero duplicate row ids; no row was created or closed by this pass. `events.jsonl` carries **24 pre-existing duplicate ids** (legacy vintage, disclosed, not touched).
- Contention: `scripts/contention-census.sh /home/kara/duckbrain` reports **zero** runner matches naming the checkout; cwd owners are the `:3000` daemon family (pid 176825 plus long-lived `stdio` MCP children) and this probe's own transient helpers. No wave manifest newer than 2026-12-09 02:10. Measurement unblocked.

## Docs gate

- `pnpm run docs:check` exit **0** — README.md + CHANGELOG.md + the `docs/*.md` tree: fences balanced, local links resolve, Node/pnpm claims match `package.json`, evidence citations resolve by symbol. Pre-artifact read was **148** files; re-run after this artifact was written reads **149**. `git status --porcelain` after the gate is unchanged — the checker writes nothing.

## Open blockers (driver order, with owning rows)

1. **Publish channel** — zero credentials in every applicable scope (0 repository secrets, `.total_count` 0 environments, no organization scope because the owner account is a User), while `release.yml` runs the registry step before Release creation. **RELEASE-2026-11-15-001** (P1, owner-gated, deferred 2026-12-15, not yet due).
2. **Release notes** — CHANGELOG preamble stale (1,180/75/107/25/207 measured vs 397/379/28/35/4 written), no Known-issues section. **RELEASE-2026-11-15-002** (P2, worker-executable, already owned); its version-surface item is resolved and should drop out of the dispatch.
3. Standing debts, not cut gates: deploy staleness **RELEASE-2026-12-01-001** (fifth deferral), health coupling **RELEASE-2026-11-16-002**, v1.1.0 Release backfill **RELEASE-2026-11-15-003**, dogfood pedigree **RELEASE-2026-11-15-005**, flake arm **RELEASE-2026-11-15-006 / INT-CI-106 / QA-DUCKBRAIN-033**, http-mcp teardown arm **INT-CI-105**.
4. Lane-level: **RELEASE-2026-12-09-001** (P3) — admission/cadence defect; fleet-ops work, not DuckBrain product work. Recorded here and in the rolling row detail; no further event.

Authorization is not the blocker (standing minor authority, **RELEASE-2026-10-26-001**). No major bump is proposed. The cut is held by gate 1 (owner money/credentials) and gate 2 (worker-executable, already owned) — unchanged from passes 47–77. The mechanical gate order is the driver's own: a missing notes artifact and an unproven credential both refuse before authorization is consulted.

## Rule-fired lines

- An ordinal is derived from the disk partition family, not from artifact prose or memory: the predecessor's key AND its delivery sibling were read, so this pass mints the NEXT ordinal (78).
- A stability count that fell from 3F to 2F is reported as **window arithmetic** when an id aged out; a lower count is not a repair until the arm's own run list says so.
- A projection that answers a plausible number from the wrong shape (`|length` on an object → 2 "environments") is a probe defect: the predecessor's conclusion was re-derived from `.total_count` rather than inherited, and the shape trap is disclosed beside the corrected claim.
- A row item verified as already done stays an EVENT on the owning row, never a duplicate row; this pass adds no event where the reading did not move (health 3/3, version surfaces).

## Side effects

No tag created, moved or deleted; no Release object; no package publication; no image build or push; no service restart or unit action; no product file touched; no row created or closed; no worker dispatched (wave budget 2 unused — verify-only lane). Two CLI version probes cleared stale DuckDB connections on the shared checkout (disclosed above).

## Planned writes (not yet claimed)

- Board carrier: rolling row **RELEASE-2026-11-09-001** — title refresh, note append, structured `detail` key-merge (pass 78, tip `d5f3eef0`, CI run 48452081687 GREEN, census 1,180/75/107/25, blockers). One audit event: **RELEASE-2026-12-01-001** (fifth consecutive deferral).
- Readback carrier: `detail.board_carrier` + `detail.readback` key-merge once the board commit exists.
- Ledger: `/releases/duckbrain/duckbrain-releng-2026-12-10-02-26-45-pass78` and its `/pass78/delivery` sibling in namespace `releases`, domain `event`, minted after both carriers push and their CI reaches terminal state.
- Delivery: report to the duckbrain-releng delivery thread (`telegram:-1003310984808:118900`) after the ledger readback.

## Evidence table

| Gate | Probe | Reading | Status |
|---|---|---|---|
| Tip identity | `git rev-parse HEAD origin/main` | both `d5f3eef0`, clean but untracked `duckbrain.db` | PASS |
| Product delta | filtered diff f11c4e33..d5f3eef0 | 0 paths; unfiltered 3, all bookkeeping; `docs/` outside the `files` allowlist | PASS (carry) |
| Semver census | census helper, v1.1.0..tip, rc 0 | 1,180 non-merge; 75/107/25; breaking 0; minor | PASS |
| Exact-SHA CI at tip | run 48452081687 + check-runs at d5f3eef0 | test success 01:59:27Z, docker success 02:00:14Z | PASS |
| CI stability | run list --limit 40 | 38 S / 2 F; third known id aged out of the window | KNOWN ARMS (3F total) |
| Publish channel | repo secrets + environments + org probe | 0 repo secrets, `.total_count` 0 env, org scope N/A (User) | BLOCKER (owner-gated) |
| Version surfaces | package / lock / README / plugin / both binaries | all `1.2.0`; ci.yml derives the version | PASS |
| Release notes | CHANGELOG preamble | stale counts, no Known-issues heading | BLOCKER (RELEASE-2026-11-15-002) |
| Tags / Releases | ls-remote + release list | v1.0.0 Release only; v1.1.0 tag-only; no v1.2.0 | STANDING DEBT |
| Release tooling | tree inventory | workflow-only publisher, no repo release script | DOCTRINE GAP (carried) |
| Deploy provenance | /proc start vs dist mtime | process 2026-12-07T10:39:40Z < build 2026-12-09T13:07:24Z → serving stale build | FAIL → RELEASE-2026-12-01-001 (5th deferral) |
| Deploy health | 3 probes on :3000 | 3/3 200 | PASS this pass (intermittent defect) |
| GitReins | full-40 grep over history ref | no tip verdict; candidate verdict is task-scoped FAIL (cap class) | UNVERIFIED (no candidate verdict) |
| Dogfood | docs/dogfood newest | 2026-11-26, binds neither candidate nor tip | UNVERIFIED (RELEASE-2026-11-15-005) |
| Docs gate | `pnpm run docs:check` | exit 0, 148 pre-artifact / 149 with this file | PASS |
| Lane admission | cadence vs fires | 13 fires in 279 min on 86400 s cooldown, 45-min tail gap | INSTANCE (RELEASE-2026-12-09-001) |
