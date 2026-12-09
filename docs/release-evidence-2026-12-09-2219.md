# DuckBrain release-readiness pass 72 — NO CUT; carry at candidate f11c4e33, tip 61ba46ff (tick duckbrain-releng-2026-12-09-22-19-19)

Decision: **NO CUT**. Verify-only lane: no tag, Release object, package publication, image build/push, or service action was performed. Measurements 22:19Z-22:34Z on 2026-12-09.

## Bindings

- Lens: release-readiness/cut-decision pass, not a delivery. Carrier sequence: this artifact first, board carrier second, ledger record third, delivery last. This document claims phase 1 only.
- Authority: `wojons/duckbrain`, `origin/main`; measured tip `61ba46ff2841c3b329845eb79c9143b76a02c70c` (HEAD == `origin/main` == `FETCH_HEAD`; `git status --porcelain` names only the untracked live `duckbrain.db`).
- Product candidate: `f11c4e33883f83a5eba3640e049f57ee530d7d65` — CARRIED (bound at pass 47's correction). `git merge-base --is-ancestor` exits 0 against this tip; zero product-path movement since.
- Baseline tag: `v1.1.0`, peeled `b65ba2e475c106c815d2baab4291983863616e55` (annotated object `6def80e0f0ddfbed700819e25e99a08d7e0e58ca`); fresh `git ls-remote --tags origin` pairs `769fe4ed`->`f985433d` (v1.0.0) and `6def80e0`->`b65ba2e4` (v1.1.0). No `v1.2.0` locally or remotely. Local peels match the remote.
- Prior certified pass: pass 71 (tick `duckbrain-releng-2026-12-09-21-47-13`), artifact `4d7b6e29febfc0a6a24303ae43955bb00f6b6c7e` (green run 48414664774), board carrier `61ba46ff` — which IS the current tip (its own run is RED; see CI section).
- Ledger family: namespace `releases`, domain `event`, keys `/releases/duckbrain/duckbrain-releng-<tick>[-passNN]`, partitions `namespaces/releases/event/2026-12/{0001,current}.jsonl`.
- Measured by tick `duckbrain-releng-2026-12-09-22-19-19`.

## Lineage — pass 72

- Pass 71 landed its full carrier set: artifact `4d7b6e29` (green run 48414664774) and board carrier `61ba46ff`. Its ledger records `/releases/duckbrain/duckbrain-releng-2026-12-09-21-47-13-pass71` and `...-pass71/delivery` are both present in the `2026-12` partition, so its delivery leg is verified.
- Distinct fire, not a re-fire: `grep -c 'duckbrain-releng-2026-12-09-22-19-19'` over `2026-12/0001.jsonl` returns 0; pass 71 completed at 22:01:03Z, ~18 minutes before this tick's spawn at 22:19:22Z. Ordinal continues at **pass 72**.
- Prior keys enumerated family-wide before writing (latest 6): `...-20-19-50-pass68` (+correction/delivery/delivery-receipt), `...-20-43-51-pass69`, `...-21-08-33-readiness`, `...-21-15-15-pass70` (+/delivery), `...-21-47-13-pass71` (+/delivery). No `/delivery` gap to correct.
- Cadence: see the new measured finding below. It is no longer a prose aside — this pass measured the admission path from the live scheduler database.

## Product delta

Filtered product-path diff `f11c4e33..61ba46ff` with the structural exclusion set (`:!.coding-hermes :!.gitreins :!releng :!reports :!docs/release-evidence-* :!docs/evidence`) returns **0 paths**, exit 0.

Unfiltered, candidate..tip is **27 paths**: 2 board JSONL files (`.coding-hermes/board/{tasks,events}.jsonl`), 2 wave manifests under `.coding-hermes/waves/`, the ops-lane freshness record `docs/evidence/daemon-freshness-2026-12-09-ops-tick.json`, and 22 `docs/release-evidence-*.md` artifacts. Each exclusion is structural (board tree, vcs-state, evidence trees, named carrier paths); none is reachable from the `package.json` ship list (`bin/duckbrain.js`, `claude/`, `dist/`).

Consequence: no fresh semver decision is owed. The pass-47 proposal stands — **minor v1.2.0**, 0 breaking markers.

## Census (re-derived at the current tip)

Helper: `python3 scripts/conventional-commit-census.py /home/kara/duckbrain b65ba2e4 61ba46ff` — exit 0.

- Range: `v1.1.0` peeled `b65ba2e4` .. `61ba46ff` = **1,169 non-merge** commits.
- Buckets: feat **75**, fix **107**, perf **25**, chore **329**, docs **123**, test **47**, ci **5**, revert **1**, style **1**; recognized_conventional **713**, other_conventional **396** (board 318, dogfood 22, ops 14, releng 10, evidence 7, qa 7, tables 5, pm 5), non_conventional **60**.
- Breaking: subjects 0, footers 0 — `bump_rule` **minor**. Material (feat+fix+perf) **207**.
- Delta vs pass 71 endpoint `aac8e069` (1,167): **+2**, exactly its artifact `4d7b6e29` and its carrier `61ba46ff`; zero category movement. Sum_check 1169 = 1169.

## CI — exact-SHA truth (per-SHA, not latest-on-main)

- **Tip `61ba46ff` is RED.** Run **48415309364** (push, main, created 21:59:46Z) concluded failure. Job `test` failed at step `Run tests` (step 16); `docker` skipped; steps 17-22 (surface-parity doc, documented examples, test-counts assert, config-unchanged assert, integration, red-proof) never ran because the test step aborted first.
- Failing arm, named by step + counters, not by run id: file `src/cli/http-mcp-dfmcphttp001.test.ts`, suite `DF-MCP-HTTP-001 stateless MCP transport`, `afterAll` at line 53 — `Error: ENOTEMPTY: directory not empty, rmdir '/tmp/duckbrain-mcp-http-lMM4G3/namespaces'` (errno -39). Counters: `Test Files 1 failed | 365 passed (366)`, `Tests 3108 passed (3108)` — every test that ran passed; the teardown rmdir raced the scratch daemon's async commit.
- Attribution: this is the arm already owned by **INT-CI-105** (P2, pending, filed 06:50Z from run 48243644625 at `6770351d`, same file, same `afterAll` ENOTEMPTY class). Second independent occurrence → the tally for this arm moves **1F -> 2F**. This tip is a **board-only carrier** (`git show --stat 61ba46ff` = `.coding-hermes/board/tasks.jsonl`, 1 insertion / 1 deletion) and its tree is product-identical to the candidate (filtered diff 0 paths), so the red is a **carrier red on a product-identical tree**, not a product red and not a new finding class. An audit event is appended to INT-CI-105 in this pass's board carrier naming the new run id as the red of record.
- Candidate-equivalent receipt (last green at a product-identical tree): tip `aac8e069` run **48408311784** green (test + docker success); refresh `4d7b6e29` run **48414664774** green. The candidate's own earlier greens (`9dafeabb` 48401966146, `e0033147` 48397376786) are retained, not re-asserted.
- Stability window: `gh run list --limit 40` at 22:28Z = **36 success / 4 failure**, two distinct arms, both on product-identical trees:
  - http-mcp teardown arm (INT-CI-105): run 48415309364 at `61ba46ff` (21:59Z) — 1F in window, 2F across today.
  - README-19-R4 concurrent-search DuckDB FTS lock arm (RELEASE-2026-11-15-006 / INT-CI-106 / QA-DUCKBRAIN-033): runs 48390904672 at `01898dbb`, 48313291696 at `b1be81e9`, 48309245537 at `a552614b` — 3F over >=20 passing product-identical trees, below the 7-failure escalation grade, already owned.
- Neither failure was introduced by the measured carrier commits; both occurred on product-identical trees and the current exact-tip CI gate remains red.

## NEW measured finding — cadence / admission (this pass, from the live scheduler DB)

Prior passes carried "scheduler-owned cadence surface, reported not filed". This pass measured the mechanism, so it is now a finding with a cause rather than an aside.

- Live scheduler DB resolved from the running daemon's own `-db` argument (pid 1023023): `/home/kara/.hermes/coding-hermes/scheduler.db`.
- Lane config for `duckbrain-releng`: `cooldown_s = 86400`, `admission_mode = cooldown`, `cooldown_pin_s = 86400` (pinned by `api`), `enabled = 1`, deliver `telegram:-1003310984808:118900`.
- Actual behaviour: **43 ticks** for this lane on 2026-12-09 (first spawn 00:31:46-05, last 17:19:19-05 = 22:19Z). `admit_reason` = `early` for **40**, `resume:board_wake` for 3.
- At each early admission `cooldown_remaining_s` reads ~85,300-86,300 — i.e. the lane is admitted roughly 20 minutes into a 24-hour cooldown, every time.
- The `urgency` column at those admissions reads **5.00000000057e11** (a sentinel-scale value, ~500 billion). The relationship between that value and early admission is unverified; these database observations alone do not establish the cause.
- Fleet scope, same query's highest-count lanes today: multiple releng satellites show the shape — consensus-releng 46 ticks (40 early), dagger-v2-releng 46 (43), boardctl-releng 45 (40), duckbrain-releng 43 (40), task-router-releng 43 (40), gitreins-releng 42 (38), warpfs-releng 42 (38), voice-mode-releng 42 (35), monitoring-releng 40 (36), crier-releng 39 (35), muster-releng 39 (34), auger-releng 35 (34), code-factory-releng 32 (27). Urgency reads 2.7e11-5.0e11 on all of them.
- Activity on THIS lane alone: 25 dated `docs/release-evidence-2026-12-09-*.md` files exist in the checkout. Their individual decisions and product deltas were not independently audited in this pass.
- Owning surface is the scheduler / fleet-ops plane, not DuckBrain product code: a DuckBrain worker cannot change admission behaviour. Filed as exactly one P3 row (**RELEASE-2026-12-09-001**) with fleet-ops acceptance criteria, following the `QA-DUCKBRAIN-001` precedent on this board ("fleet-ops work, not a <lane>-lane mutation"). No second row, no per-fire duplicate.

## Publish channel

Carried **UNVERIFIED**, not re-asserted as absence:

- `npm view duckbrain version` at 22:26Z: exit 1, `E404` (proves the NAME is unresolvable now, not that it was never published and not that publishing would fail).
- `gh api repos/wojons/duckbrain/actions/secrets --jq .total_count` = **0** — repository scope only; organization and environment scopes NOT inspected.
- `.github/workflows/release.yml` step order is unchanged (product tree unchanged since pass 47): tag-on-main CI verify, CLI build, registry publish with `NODE_AUTH_TOKEN` from `secrets.NPM_TOKEN` (L77/L85), then Release creation (L108-L112). A registry step ahead of Release creation keeps an orphaned tag a RISK, not a proven outcome.
- Owner-gated debt: **RELEASE-2026-11-15-001** (P1, deferred 2026-12-15). Nothing this pass could move it.

## Version surfaces (all re-read fresh)

- `package.json` -> `1.2.0`; `README.md:3` badge -> `version-1.2.0-blue.svg`; `node bin/duckbrain.js --version` -> `duckbrain v1.2.0`. `RELEASE-VERSION-001` is `complete` on the board and the surfaces agree with it.

## Release notes

- `CHANGELOG.md` `## [1.2.0]` preamble (written 2026-11-03) still states 397 commits / 379 non-merge / 28 feat / 35 fix / 4 perf / 67 material against this pass's measured 1,169 / 75 / 107 / 25 / 207. No `Known issues` heading exists. **RELEASE-2026-11-15-002** (P2, worker-executable, already owned) stands. The mandatory Known-issues material is this artifact's open-findings set.

## Release surface and tooling

- Remote tags: `v1.0.0` (object 769fe4ed -> commit f985433d) and `v1.1.0` (object 6def80e0 -> commit b65ba2e4); no `v1.2.0`. `gh release list --repo wojons/duckbrain` = v1.0.0 only (Latest, published 2026-09-21T20:05:43Z). v1.1.0 remains tag-only -> **RELEASE-2026-11-15-003**.
- Release tooling re-inspected: `.github/workflows/release.yml` is the only publisher. No Makefile, no goreleaser file, no `scripts/release*`, no release npm script, no release docs. Standing repo doctrine gap (DuckBrain ships no release script of its own); cited by path only, never invoked from a verify-only pass — and it offers no dry-run mode, so there is nothing safe to exercise.

## GitReins and dogfood

- No verdict binds tip `61ba46ff`: full-40-hex grep over `refs/gitreins/history -- '*/verdict.json'` returns empty, exit 1 (status captured before any pipeline).
- Positive control on the same store and pathspec: the same grep for candidate `f11c4e33` returns `refs/gitreins/history:.gitreins/history/2026-12-09/3ac6d2bc/verdict.json`, so the store and pathspec are sound and the tip result is a real no-match. That candidate verdict remains task-scoped FAIL disclosed-not-credited (INT-CI-103 cap class).
- Dogfood: newest battery is still `docs/dogfood/2026-11-26-231341-integration.md`; no battery binds the candidate or the tip by measured HEAD -> **RELEASE-2026-11-15-005**.

## Deployed surface

- Listener `:3000` = node pid **176825**, started `Mon Dec 7 05:39:40 2026` local (10:39:40Z), elapsed 2d11:53 at 22:33Z; one uninterrupted process across passes 57-72.
- `dist/bin/duckbrain.js` has **0** newer `src`/`bin` `.ts` files, so the BUILD TREE is fresh relative to the working tree. The LOADED JavaScript revision is **UNVERIFIED**: `/health` carries no commit or build-id field, so start time plus dist mtime cannot prove which revision the process executes -> **RELEASE-2026-12-01-001**.
- `/health` one sample 22:26:14Z: HTTP 200 in ~2 ms, `status=healthy`, `embedding.healthy=true` (openai / qwen/qwen3-embedding-8b), `keys_error=null`, `uptime=215193s`, `deadline_exceeded=[]`. Both-directions evidence unchanged from pass 63's audit event 9095 on RELEASE-2026-11-16-002, so no second event is appended.

## Mirror, board census, contention

- `ghgitlab` (GitLab mirror) `0 ahead / 169 behind` origin/main at 22:25Z — one-sided lag by design (manual sync), not divergence.
- `tasks.jsonl` = **698 rows** (602 complete / 65 pending / 15 in_progress / 16 blocked) — unchanged from pass 71.
- Contention census at 22:24Z: zero runner matches naming the checkout; cwd owners are the `:3000` daemon family (176825 + node helpers 2323883/2324044/4189610); newest wave manifest `duckbrain-foreman-2026-12-09-05-25-07` (mtime 02:10:34) names no worktree.

## Docs gate

- `pnpm run docs:check` exit **0** over 143 docs files pre-artifact (this one makes 144), self-test arms all passing (4 defect classes + version drift + 4 unresolvable citation forms + CHANGELOG fence).

## Open blockers (in driver order, with owning rows)

1. **Publish channel** — UNVERIFIED (npm 404 + 0 repository secrets + org/env scopes uninspected; registry step precedes Release creation). **RELEASE-2026-11-15-001** (P1, owner-gated, deferred 2026-12-15).
2. **Release notes** — CHANGELOG preamble stale, no Known-issues heading. **RELEASE-2026-11-15-002** (P2, worker-executable, already owned).
3. Standing debts, not cut gates: deploy provenance **RELEASE-2026-12-01-001**, health coupling **RELEASE-2026-11-16-002**, v1.1.0 Release backfill **RELEASE-2026-11-15-003**, dogfood pedigree **RELEASE-2026-11-15-005**, README-19-R4 flake arm **RELEASE-2026-11-15-006 / INT-CI-106 / QA-DUCKBRAIN-033**, http-mcp teardown arm **INT-CI-105**.
4. New this pass: **RELEASE-2026-12-09-001** (P3) — lane cadence/admission defect; fleet-ops work, not DuckBrain product work.

Authorization is not the blocker (standing minor authority, **RELEASE-2026-10-26-001**). No major bump is proposed: 0 breaking subjects and 0 breaking footers, so no owner confirmation is owed for v1.2.0. Both cut blockers are unchanged from passes 47-71: gate 1 is owner-money, gate 2 is worker-executable and already owned.

## Rule-fired lines

- Unchanged product paths + unchanged gates -> carry, not re-decide; census re-derived only because bookkeeping commits move full-history totals.
- A tip red on a board-only carrier whose tree is product-identical to the candidate folds into the owning arm's tally and becomes that tip's red of record; it is not a product finding and does not re-open the candidate.
- A tally that MOVES is stated on the owning row (INT-CI-105 event), not in chat alone.
- A probe that answers "the surface cannot be measured" (loaded revision, publish credentials beyond repository scope) is recorded UNVERIFIED, never clean.
- A fleet-wide condition whose fix lives on another plane (scheduler admission) is filed once with fleet-ops criteria, not dispatched to a project worker.

## Side effects

No tag created, moved or deleted; no Release object; no package publication; no image build or push; no service restart or unit action; no product file touched; no existing row closed; wave budget 2 unused (verify-only lane, no worker dispatched).

## Planned writes (not yet claimed)

- Board carrier: rolling row **RELEASE-2026-11-09-001** note append + structured `detail` refresh (pass 72, candidate, tip, CI run, census, health, deploy, ledger key); audit event on **INT-CI-105** (new occurrence); one new P3 row **RELEASE-2026-12-09-001** (cadence/admission).
- Ledger: `/releases/duckbrain/duckbrain-releng-2026-12-09-22-19-19-pass72` in namespace `releases`, domain `event`, minted after both carriers push.
- Delivery: report to the duckbrain-releng delivery thread (`telegram:-1003310984808:118900`) after the ledger readback.

## Evidence table

| Gate | Probe | Reading | Status |
|---|---|---|---|
| Tip identity | `git rev-parse HEAD origin/main FETCH_HEAD` | 61ba46ff on all three, tree clean | PASS |
| Product delta | filtered diff f11c4e33..61ba46ff | 0 paths (27 unfiltered, all bookkeeping) | PASS (carry) |
| Semver census | census helper, v1.1.0-peeled..tip, rc 0 | 1,169 non-merge; 75/107/25; breaking 0; minor | PASS |
| Exact-SHA CI at tip | run list + run view at 61ba46ff | run 48415309364 RED at step Run tests | KNOWN ARM (INT-CI-105, 2nd occurrence) |
| Candidate-equivalent CI | run list at aac8e069 / 4d7b6e29 | 48408311784 and 48414664774 both success | PASS |
| CI stability | run list --limit 40 | 36 S / 4 F, two arms, both product-identical | KNOWN-REDS (below escalation) |
| Publish channel | registry read (exit 1) + Actions secrets | 404 on the name; 0 repo secrets; org/env unscoped | UNVERIFIED (owner-gated) |
| Version surfaces | package.json / README / binary | 1.2.0 on all read | PASS |
| Release notes | CHANGELOG preamble | stale counts, no Known-issues heading | BLOCKER (RELEASE-2026-11-15-002) |
| Tags / Releases | ls-remote + release list | v1.0.0 Release only; v1.1.0 tag-only; no v1.2.0 | STANDING DEBT |
| Release tooling | tree inventory | workflow-only publisher, no repo release script | DOCTRINE GAP (carried) |
| Deploy provenance | dist mtime + /health | build tree fresh; loaded revision unprovable | UNVERIFIED (RELEASE-2026-12-01-001) |
| GitReins | full-40 grep over history ref | no tip verdict; positive control hits 3ac6d2bc | UNVERIFIED (no candidate verdict) |
| Dogfood | docs/dogfood newest | 2026-11-26, binds neither candidate nor tip | UNVERIFIED (RELEASE-2026-11-15-005) |
| Docs gate | `pnpm run docs:check` | exit 0, 143 files, self-test arms sound | PASS |
| Lane admission | scheduler.db ticks for this lane | 43 ticks, 40 `early`, urgency 5.0e11, cooldown 86400 | NEW FINDING (RELEASE-2026-12-09-001) |
