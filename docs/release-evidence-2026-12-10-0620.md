# DuckBrain release-readiness pass 82 — NO CUT; carry at candidate f11c4e33, tip 7b0a08da (tick duckbrain-releng-2026-12-10-06-03-37)

Decision: **NO CUT**. Verify-only lane: no tag, Release object, package publication, image build/publish, or service action was performed. Measurements 06:04Z–06:20Z on 2026-12-10.

## Bindings

- Lens: release-readiness/cut-decision pass, not a delivery. Carrier sequence: this artifact first, board carrier second, readback carrier third, ledger record fourth, delivery last. This document claims phase 1 only.
- Authority: `wojons/duckbrain` (forge owner type `User`, so organization-scope Actions credentials cannot exist), `origin/main`; measured tip `7b0a08dadb1e2b5b544edc0aff9b75254d5a1f18` (HEAD == `origin/main` after `git fetch origin main`; no advance during measurement; `git status --porcelain` names only the untracked `duckbrain.db`).
- Product candidate: `f11c4e33883f83a5eba3640e049f57ee530d7d65` — CARRIED. `git merge-base --is-ancestor` confirms it is an ancestor of this tip; zero shipped-path movement (below).
- Baseline tag: `v1.1.0` annotated object `6def80e0f0ddfbed700819e25e99a08d7e0e58ca` peeling to `b65ba2e475c106c815d2baab4291983863616e55`; `git ls-remote --tags origin` and the local object agree on object and peel. `v1.0.0` object `769fe4ed24d48ec79fb29cf7e622075ead82edb7` → peel `f985433d7e288732e78fdeee1942c5ae14ab8cb7`. No `v1.2.0` locally or remotely.
- Predecessor of record: pass 80 (tick `duckbrain-releng-2026-12-10-03-39-11`), artifact `docs/release-evidence-2026-12-10-0339.md` at `91757bbbab5ac87dfbb13416a81e40e1d9c29428`, board carrier `e39d3e5d`, readback `e555c1099`... resolved in full as `e555c10926b80814277fd9ad43f9b8cfbc2a819f`; ledger keys `…-03-39-11-pass80` and `…-pass80/delivery` both present.
- Ledger family: namespace `releases`, domain `event`, keys `/releases/duckbrain/duckbrain-releng-<tick>[-passNN]`, partitions `namespaces/releases/event/2026-12/{0001,0002,current}.jsonl` (1,047,271 / 126,928 / 1,046,573 bytes at read).
- Measured by tick `duckbrain-releng-2026-12-10-06-03-37`.

## Lineage — this is pass 82, and pass 81 is a carrier-less fire

- Family enumeration over the disk partitions with a tick-id-inside-path match: the highest numbered suffix is **81**, minted by tick `duckbrain-releng-2026-12-10-05-28-32` at 05:39:07Z (present once, in shard `0002.jsonl` only — not in `current.jsonl`).
- That fire left **no delivery sibling key**, **no evidence artifact**, and **no board carrier**: `git log -15 --format='%h %s%n%b'` grep for `2026-12-10-05-28-32` returns nothing, and no releng commit exists between `965e3f5a` (03:50Z, pass 80's follow-up) and `7b0a08da` (05:29Z, the QA tick). Its key's content describes the same tip, the same census and the same NO-CUT decision this pass re-derived independently. Classified as a **carrier-less ledger-only fire** — the pass is real, its published record is the key alone, and it is not credited with any gate receipt.
- This fire's tick id appears in no commit subject or body: first fire of THIS tick, not a re-fire. Ordinal continues to **pass 82**.
- Fires today on this lane, from ledger key clock components: 00:16 (74), 00:49 (readiness), 00:54 (75), 01:03 (76), 01:41 (77), 02:26 (78), 03:01 (79), 03:39 (80), 05:28 (81), 06:03 (this) — **ten fires in 347 minutes** against a configured `cooldown_s` of 21600 (board header) / a pinned daily cooldown. Tenth measured instance of the admission defect owned by **RELEASE-2026-12-09-001** (P3); no new failure class, so no further audit event is appended to that row.

## Product delta — zero shipped paths

- Filtered diff `git diff --name-only f11c4e33 7b0a08da -- . ':!.coding-hermes' ':!docs' ':!releng' ':!reports' ':!skills'` → **0 paths, exit 0** (status captured before any display filter).
- Unfiltered, the same range is **35 paths**: 30 `docs/` (29 release-evidence artifacts from passes 67–80 plus `docs/evidence/daemon-freshness-2026-12-09-ops-tick.json`), 2 `.coding-hermes/board/{tasks,events}.jsonl`, 2 `.coding-hermes/waves/*.json`, 1 `docs/evidence/` JSON. No exclusion is reachable from the ship surface: `package.json` `files` is exactly `["bin/duckbrain.js", "claude/", "dist/"]`, so `docs/`, `skills/`, `releng/`, `reports/` and `.coding-hermes/` are never packaged.
- The two commits after pass 81's measured tip are `7b0a08da` (duckbrain-qa: files DB-009-R2 + QA-DUCKBRAIN-054, annotates 027/039 — board and QA evidence only) and, before it, `965e3f5a` (board: records carrier CI failures). Bookkeeping only.
- Consequence: no fresh semver decision is owed by the tree. The standing proposal is **minor v1.2.0** (75 feat, 0 breaking markers), so no major is proposed and no owner confirmation is owed for the bump.

## Census (re-derived at the current tip)

Helper: the skill's `scripts/conventional-commit-census.py` over `/home/kara/duckbrain`, range `v1.1.0`..`7b0a08da`, exit 0.

- Range: **1,192 non-merge** commits (`sum_check` 1192 = 1192).
- Buckets: feat **75**, fix **107**, perf **25**, test **47**, chore **344**, docs **131**, ci **5**, revert **1**, style **1**; recognized_conventional **736**, other_conventional **396** (board 318, dogfood 22, ops 14, releng 10, evidence 7, qa 7, tables 5, pm 5), non_conventional **60**. Material (feat+fix+perf) **207**.
- Breaking: subjects **0**, footers **0** — `bump_rule` **minor**.
- Delta against pass 80's endpoint (1,188): **+4** — docs +1, chore +3, zero movement in feat/fix/perf. The four are passes 80 and 81's bookkeeping plus the two QA rows.

## CI — exact-SHA truth (per-SHA, not latest-on-main)

- **Tip `7b0a08da` is GREEN.** `gh api repos/wojons/duckbrain/commits/7b0a08da…/check-runs` → `total_count` **2**, both `completed/success`: `test` (check-run 148924903396) and `docker` (148926818779). Workflow run on the commit: **CI 48479978639** (`push`, `main`, created 05:29:54Z, `success`). This is the exact-SHA receipt the release driver consumes (it verifies the tagged commit passed CI on main).
- **Candidate `f11c4e33`**: product tree identical to the tip (0 filtered product paths), so the tip run is the candidate-equivalent receipt. No separate candidate-level run exists. Note the check-run count is 2 here rather than pass 80's 3 because the scheduled `recall-benchmark` run landed on `e555c109`, not on this tip; `Performance baseline` 48473010540 ran on `965e3f5a`.
- **Stability window** (`gh run list --limit 40`, 06:12Z): **35 success / 5 failure**. Over `--limit 100`: **8 failures**. Classified by failing step and failure-summary line, all on product-identical bookkeeping trees:
  - README-19-R4 FTS lock arm (`Could not set lock on file …/.search/fts.duckdb`, `src/search/concurrent-search-readme19r4.test.ts`) — **6 reds**: `48466755156` at `e39d3e5d`, `48466544774` at `91757bbb`, `48456968240` at `4266d4b7`, `48390904672` at `01898dbb`, `48313291696` at `b1be81e9`, `48309245537` at `a552614b`. Two of these (`48466544774`, `48466755156`) are **new since pass 80** and are this lane's OWN artifact and board carriers.
  - http-mcp teardown `ENOTEMPTY` (`src/cli/http-mcp-dfmcphttp001.test.ts:53:17`, INT-CI-105 arm) — **2 reds**: `48415309364` at `61ba46ff`, `48243644625` at `6770351d`.
- **The chronic tally MOVED: README-19-R4 4F → 6F over the 100-run cohort** (pass 80 read 4F). 7+ on one arm is the escalation threshold; at 6F this is stated on the owning row `INT-CI-106` (which carried no note at all until this pass) rather than re-filed. The http-mcp arm is unchanged at 2F.
- Release significance unchanged: the FTS arm is a reproducer for a filed product defect (`QA-DUCKBRAIN-033`, `README-19-R4`), so a green tip run does not make the concurrency path trustworthy — but a carrier red on a bookkeeping-only tree is not a product regression and is not attributed as one.

## Dogfood / QA — a candidate-bound battery EXISTS and it is RED (corrects pass 81's "unverified")

This is the material change since pass 80/81.

- Newest battery: `qa-20261209T165645Z`, created 2026-12-09T16:58:48Z, harness `bunker-qa.sh`, `stage_accounting: complete`, `stages_missing: none`, 30 evidence rows, 36,966 bytes.
- **Binding**: its `tested_sha` is `bb4cc680431b83682bd2cd59a940906ba56e1ae2`, which is a **descendant** of the candidate; `git diff --name-only bb4cc680 f11c4e33 -- <shipped paths>` → **0 paths**. Lineage in the descendant direction with a zero product-path delta, so the battery is **candidate-bound** per the release rule, not UNVERIFIED.
- **Cell verdicts (21)**: `target-binding` OK, `launch` OK, `toolchain-bootstrap` OK ×10, `fresh-install` OK, `docker_build` OK, `collect` OK, `tmpdir-preflight` OK, `ui-probe` OK, `lint` N/A, `evidence-outside-repo` WARN; **`tests` FAIL**, **`ci-pass` FAIL**, **`upgrade` FAIL**, **`chaos-resource` FAIL**; `chaos-disconnect` UNVERIFIED, `ci-act` UNVERIFIED; `chaos-shutdown` and `docker-deploy` SKIPPED.
- Attribution per red cell:
  - `tests` / `ci-pass` — the act leg reports `Test Files 2 failed | 364 passed`, `Tests 3 failed | 3104 passed`, naming `src/cli/unix-socket-flag.test.ts:198` (pidfile-unwritable message assertion) and `src/storage/corruption-db009-rewrite.test.ts` (DB-009 identity observation). The DB-009 half is owned by **DB-009-R2** (P2, pending, filed 05:29Z from THIS battery: the ctime detector is inert on the clean JIT filesystem, 3 guard tests fail). The unix-socket-flag half is environment-sensitive-teardown class, adjacent to **QA-DUCKBRAIN-027** (pending, "6 environment-sensitive tests fail in the canonical checkout under a fresh dist") and the act leg to **QA-DUCKBRAIN-017-R2** (pending).
  - `upgrade` — `npm install -g duckbrain@1.1.0` → E404: the published package does not exist. This is a consequence of the empty publish channel, owned by **RELEASE-2026-11-15-001**, not a product defect.
  - `chaos-resource` — rc=1 under the 3 GiB cap with **no kill/OOM signature** and **no recoverable failing test name**; the cap did not kill the runner, so this is a suite result with unattributed identity. Recorded as UNATTRIBUTED; not re-filed (QA-lane ownership, cell already in the battery).
- Consequence for the cut contract: **RELEASE-2026-11-15-005's premise changes** from "no candidate dogfood battery" to "a candidate-bound battery exists and is red on 4 cells, 3 of them owned". The gate is still unmet, but for a measured reason instead of an absence. Recorded as an audit event on that row.
- Fresh material for the CHANGELOG `Known issues` section, which is still absent (below): DB-009 ctime-detector inertness (DB-009-R2), the FTS lock arm at 6F, the http-mcp teardown arm at 2F, and the seven-namespace-scale `chaos-resource` attribution gap.

## Publish channel — no credential in any applicable scope

- `gh api repos/wojons/duckbrain/actions/secrets` → `{"total_count":0,"secrets":[]}`.
- `gh api repos/wojons/duckbrain/environments` → `{"total_count":0}`.
- `gh api repos/wojons/duckbrain` → owner.type `User`, public, default_branch `main`; no organization scope exists to hold a credential.
- `.github/workflows/release.yml` publishes **before** it creates anything durable: "Publish package to npm" (line 75, `NODE_AUTH_TOKEN` from `secrets.NPM_TOKEN` at line 77, `npm publish --access public` at line 85) precedes "Write release notes from CHANGELOG" (line 87) and "Create Release" (line 103/112). A `v1.2.0` tag at this tip satisfies "Verify the tagged commit passed CI on main" (line 34, run 48479978639) and the tag-vs-version assertion, then dies at the publish step with an empty token — leaving a public orphan tag, the state `v1.1.0` is already in.
- `npm view duckbrain version` → **E404**; the name is unresolvable in the public registry.
- Owner-gated debt: **RELEASE-2026-11-15-001** (P1, `deferred: true`, `defer_review_by: 2026-12-15`, not yet due). Nothing a worker can do this pass.

## Notes body — still stale (gate 4)

- `CHANGELOG.md` `## [1.2.0] - 2026-11-03` preamble still states "397 commits (379 non-merge; 28 `feat`, 35 `fix`, 4 `perf`; 67 material)" and a post-prep range of 142/140/25. Measured at this tip: **1,192 non-merge / 75 feat / 107 fix / 25 perf / 207 material**. The numbers are off by roughly 3x and the section is the literal body the release driver copies.
- The section cites nothing from OPS-014 (crash attribution + systemd memory caps) and carries **no `Known issues` section** — which is now the one place a release body must state the four measured open findings above.
- Item 3 of **RELEASE-2026-11-15-002** (split version surfaces) stays resolved and re-verified this pass: `package.json` 1.2.0, `package-lock.json` `.version` 1.2.0, `README.md:3` badge `version-1.2.0`, `node bin/duckbrain.js --version` → `duckbrain v1.2.0`, help banner → `DuckBrain v1.2.0 - AI Memory System`, and `ci.yml:47` derives the version from `package.json` so banner and gate move together by construction. Items 1 (preamble + Known issues), 2 (OPS-014) and 4 (tarball bin-path normalization) remain.

## Gate order for the cut (read from the driver, not inherited)

1. Exact-SHA CI green on the tagged commit — **PASSES** (run 48479978639 on `7b0a08da`).
2. Tag name vs `package.json` version — **PASSES** for `v1.2.0` (== `1.2.0`).
3. Registry publish credential — **REFUSES**: zero secrets in every applicable scope, and this step precedes notes and Release creation.
4. Notes body — **REFUSED CONTENT**: the CHANGELOG section copied into the body is stale by ~3x and has no Known-issues section.

Gate 3 is decisive and sits before gate 4, so the cut is blocked at the publish channel ahead of the notes fix; both must clear, and neither is owner-authorized to bypass.

## Deploy acceptance — the running daemon still predates the tree it serves

- `:3000` listener is **PID 176825**, `node bin/duckbrain.js http --port 3000 …`, cwd `/home/kara/duckbrain`, started **2026-12-07T10:39:40Z** (uptime 242,738 s at probe).
- `dist/bin/duckbrain.js` mtime **2026-12-09T13:07:24Z** — newer than the process, so the running daemon holds the pre-rebuild module graph; a rebuild does not reach a live process.
- **13 product-path commits** landed after the daemon started (`src/`, `bin/`, `package.json`, `packages/`), including `461a1a32` (CLI read-verb not-found parity), `153748e4` (machine-parseable read-verb JSON), `2f144073` (ignored list-keys namespace rejection) and `5dc26cde` (MCP invalid-args error contract). The deployed surface therefore predates four shipped defect fixes.
- `/health` at 06:05Z answers `status: degraded` with the embedding provider `healthy:false` and the note "timeout: the embed probe exceeded its 8000ms health budget (health-probe budget, NOT the embedding TIMEOUT setting) — the provider may still be usable for real queries". This is the environment-coupled health leg already owned by **RELEASE-2026-11-16-002**; the payload does not distinguish a dead provider from a slow probe, so it is reported, not diagnosed.
- Ownership: **RELEASE-2026-12-01-001** (P2, pending) carries this freshness class. Its stated basis ("dist mtime 2026-11-30, 8 src files newer") is superseded — the dist has since been rebuilt — while the class **recurs** in a stronger form: the process, not the dist, is now the stale layer. Recorded as an audit event on that row with the new basis.

## GitReins

- No verdict binds the tip: `git grep -l '7b0a08da…' refs/gitreins/history` exit **1**, **0** paths, over a ref holding **800** `verdict.json` files (ref present, `git rev-parse --verify` exit 0 — so this is measured absence, not a missing ref).
- The candidate-scoped verdict at `.gitreins/history/2026-12-09/3ac6d2bc/` grades `f11c4e33` under task **DBR-004**: `pass_class: judged`, tier 1 PASSED, tier 2 with one `NOT_VERIFIABLE` coverage item (`passed: false`). Carried unchanged from pass 80's correction; not credited as a gate receipt in either direction.

## Board census

- `tasks.jsonl`: **701 rows** — 602 complete, 68 pending, 15 in_progress, 16 blocked; zero duplicate ids. Events max numeric id **9119** (`task_created` DB-009-R2 and QA-DUCKBRAIN-054, 05:29:29Z), so this pass's three audit events take 9120–9122.
- Four new rows since pass 80's census: DB-009-R2, QA-DUCKBRAIN-054 (both QA-authored 05:29Z), plus passes 80/81's own bookkeeping. None adds a release-blocker class beyond those already carried.

## Blockers holding the cut (gate order)

1. **RELEASE-2026-11-15-001** (P1, owner-gated, deferred to 2026-12-15) — no npm credential in any scope; gate 3 refuses before anything publishes.
2. **RELEASE-2026-11-15-002** (P2, worker-executable) — CHANGELOG preamble ~3x stale, OPS-014 uncited, no Known-issues section; gate 4 refuses content.
3. **RELEASE-2026-11-15-005** (P2) — premise corrected: candidate-bound battery exists and is red (`tests`, `ci-pass`, `upgrade`, `chaos-resource`), 3 of 4 attributed to open rows.
4. **QA-DUCKBRAIN-033** / **README-19-R4** / **INT-CI-106** — the concurrency defect and its 6F hosted arm.
5. **RELEASE-2026-11-15-003** (P3, owner) — `v1.1.0` tag exists with no Release object; the published surface is still v1.0.0 only.
6. **RELEASE-2026-12-01-001** (P2) — deployed daemon predates 13 shipped product commits.
7. **RELEASE-2026-12-09-001** (P3) — lane admission defect, tenth fire today.

## Planned writes (not yet performed at artifact-commit time)

- Board: rolling row `RELEASE-2026-11-09-001` title/note/detail refresh to pass 82 at this tip; audit events on `RELEASE-2026-11-15-005` (battery binding + cell attribution), `INT-CI-106` (arm tally 4F→6F), `RELEASE-2026-12-01-001` (freshness basis corrected to process-age).
- Ledger: key `/releases/duckbrain/duckbrain-releng-2026-12-10-06-03-37-pass82` plus a `/delivery` sibling.

## Disclosure

- The CLI probe `node bin/duckbrain.js --version` printed `[duckbrain] Cleared stale DuckDB connections` before its output. No product file, release artifact or service was modified, but the probe is not claimed side-effect-free.
- `duckbrain.db` remains untracked residue in the checkout and was not touched.

## Correction (appended by pass 83, tick `duckbrain-releng-2026-12-10-06-54-09`)

The CI section above, and board event **9122** on `INT-CI-106`, counted **six** README-19-R4 FTS-lock reds in the 100-run window and named run `48466755156` at `e39d3e5d` as one of them. That attribution is wrong and is superseded here; the original text is preserved above as the record of what pass 82 measured.

- Run `48466755156`'s only failing test is `src/embedding/search-concurrency.test.ts:291:21` — `OPS-008 pooled wall time` (`K=8 C=4 latency=100ms → elapsed=702ms … budget 500ms`), and the same run's log shows `✓ src/search/concurrent-search-readme19r4.test.ts (1 test) 24076ms`. `grep -c 'Conflicting lock is held'` on its failed-step log = 0.
- Run `48466544774` at `91757bbb` is the genuine FTS red (lock ×2 at `concurrent-search-readme19r4.test.ts:176:11`), as stated above.
- Corrected tallies over the same window (92 success / 8 failure), re-derived per run by failing test name: **readme19r4_fts_lock 5** (was stated 6), **http_mcp_enotempty 2** (unchanged), **ops008_search_concurrency 1** (separated from the FTS arm). The FTS arm moved 4F → 5F, two short of the 7-failure escalation threshold, and the OPS-008 timing arm is the distinct arm pass 81 had already named.
- Full per-run classification table and the rebind receipts: `docs/release-evidence-2026-12-10-0705.md`. The rolling row `RELEASE-2026-11-09-001` carries the corrected `ci_cohort_100` and this file's new hash.
