# DuckBrain release-readiness pass 80 — NO CUT; carry at candidate f11c4e33, tip e555c109 (tick duckbrain-releng-2026-12-10-03-39-11)

Decision: **NO CUT**. Verify-only lane: no tag, Release object, package publication, image build/publish, or service action was performed. Measurements 03:40Z–03:52Z on 2026-12-10.

## Bindings

- Lens: release-readiness/cut-decision pass, not a delivery. Carrier sequence: this artifact first, board carrier second, readback carrier third, ledger record fourth, delivery last. This document claims phase 1 only.
- Authority: `wojons/duckbrain` (forge account type `User`, so organization-scope Actions credentials cannot exist), `origin/main`; measured tip `e555c10926b80814277fd9ad43f9b8cfbc2a819f` (HEAD == `origin/main` after `git fetch origin main`; no advance during measurement; `git status --porcelain` names only the untracked `duckbrain.db`).
- Product candidate: `f11c4e33883f83a5eba3640e049f57ee530d7d65` — CARRIED. Ancestor of this tip; zero shipped-path movement (below).
- Baseline tag: `v1.1.0`, annotated object `6def80e0f0ddfbed700819e25e99a08d7e0e58ca`, peeled `b65ba2e475c106c815d2baab4291983863616e55`; `git ls-remote --tags origin` and the local object agree on both the object and the peel, so no local/forge tag divergence on either tag. `v1.0.0` object `769fe4ed24d48ec79fb29cf7e622075ead82edb7` → peel `f985433d7e288732e78fdeee1942c5ae14ab8cb7`. No `v1.2.0` locally or remotely.
- Predecessor of record: pass 79 (tick `duckbrain-releng-2026-12-10-03-01-47`), artifact `docs/release-evidence-2026-12-10-0303.md` at `ed635752957bfee996afd0d9ac9c7a2e6b1a91dc`, board carrier `61973580`, readback `e555c1099`; ledger keys `/releases/duckbrain/duckbrain-releng-2026-12-10-03-01-47-pass79` and its `/pass79/delivery` sibling both present in the `releases`/`event`/`2026-12` partitions, so pass 79 closed both legs.
- Ledger family: namespace `releases`, domain `event`, keys `/releases/duckbrain/duckbrain-releng-<tick>[-passNN]`, partitions `namespaces/releases/event/2026-12/{0001,0002,current}.jsonl` (1,047,271 / 110,064 / 1,046,573 bytes at read).
- Measured by tick `duckbrain-releng-2026-12-10-03-39-11`.

## Lineage — this is pass 80

- Family enumeration read from the disk partitions with the tick-id-inside-path match: newest duckbrain keys are `…-2026-12-10-03-01-47-pass79` and `…-pass79/delivery`. Max numbered ordinal **79**; this pass is **80**.
- No carrier of THIS tick exists: `git log -12 --format='%h %s%n%b'` grep for `2026-12-10-03-39-11` → no lines. First fire of the tick, not a re-fire.
- Fires today on this lane, from ledger key clock components: 00:16 (pass 74), 00:49 (readiness), 00:54 (pass 75), 01:03 (76), 01:41 (77), 02:26 (78), 03:01 (79), 03:39 (this) — **eight fires in 203 minutes** against a configured `cooldown_s` of 86400. Eighth measured instance of the admission defect owned by **RELEASE-2026-12-09-001** (P3). As at passes 76–79, no new failure class is added, so this artifact and the rolling row's `detail` carry it and no further audit event is appended to that P3 row — deliberate, not an omission.

## Product delta

Filtered shipped-path diff `f11c4e33..e555c109` with the structural exclusion set (`:!.coding-hermes :!docs :!releng :!reports :!skills`) returns **0 paths**, exit 0 (captured before any display filter). Unfiltered, the same range is **34 paths**: `.coding-hermes/board/{tasks,events}.jsonl`, `.coding-hermes/waves/*.json` manifests, `docs/evidence/daemon-freshness-2026-12-09-ops-tick.json`, and passes 69–79's own `docs/release-evidence-*.md` artifacts. No exclusion is reachable from the ship surface: `package.json` `files` is exactly `["bin/duckbrain.js", "claude/", "dist/"]`, so `docs/`, `skills/`, `releng/` and `reports/` are never packaged.

The three commits since pass 79's measured tip `352512a5` are `ed635752` (pass 79 artifact), `61973580` and `e555c109` (board carrier + readback) — bookkeeping only.

Consequence: no fresh semver decision is owed. The standing proposal is **minor v1.2.0** (75 feat, 0 breaking markers), so no major is proposed and no owner confirmation is owed for the bump.

## Census (re-derived at the current tip)

Helper: `python3 scripts/conventional-commit-census.py /home/kara/duckbrain v1.1.0 e555c109…` (resolved from the `coding-hermes-releng` skill directory) — exit 0.

- Range: `v1.1.0` .. tip = **1,188 non-merge** commits (`sum_check` 1188 = 1188).
- Buckets: feat **75**, fix **107**, perf **25**, test **47**, chore **341**, docs **130**, ci **5**, revert **1**, style **1**; recognized_conventional **732**, other_conventional **396** (board 318, dogfood 22, ops 14, releng 10, evidence 7, qa 7, tables 5, pm 5), non_conventional **60**. Material (feat+fix+perf) **207**.
- Breaking: subjects **0**, footers **0** — `bump_rule` **minor**.
- Delta vs pass 79's endpoint (1,185): **+3**, exactly the three bookkeeping commits above; docs +1, chore +2, zero movement in feat/fix/perf.

## CI — exact-SHA truth (per-SHA, not latest-on-main)

- **Tip `e555c109` is GREEN.** `gh api repos/wojons/duckbrain/commits/e555c109…/check-runs` → `total_count` 3, every run `completed/success`: `test` (check-run 148868325530), `docker` (148870479697), `recall-benchmark` (148876101088). Workflow runs on the commit: **CI 48463147486** (`push`, `main`, created 03:17:00Z, `success`) and **48465427652** (`schedule`, `success`).
- **Candidate `f11c4e33`**: product tree identical to the tip (0 filtered product paths), so the tip run is the candidate-equivalent receipt. No separate candidate-level run exists.
- **Stability window** (`gh run list --limit 40`, 03:44Z): **37 success / 3 failure** — the same three reds pass 79 measured, all on product-identical bookkeeping trees:
  - `48456968240` at `4266d4b7` — CI `test` failed at step "Run tests"; README-19-R4 FTS lock arm (`Could not set lock on file …/.search/fts.duckdb`). Commit changes only `docs/release-evidence-2026-12-10-0226.md`.
  - `48415309364` at `61ba46ff` — http-mcp teardown `ENOTEMPTY` (`src/cli/http-mcp-dfmcphttp001.test.ts:53:17`, INT-CI-105 arm). Commit is `.coding-hermes/board` only.
  - `48390904672` at `01898dbb` — same README-19-R4 lock arm. Commit is `.coding-hermes/board` only.
- No new failure class and no new run on the arm since pass 79; the 100-run cohort tallies (README-19-R4 **4F**, http-mcp teardown **2F**, documented-examples **7F** historical/pre-candidate) are carried unchanged from pass 79's attribution and were not re-derived this pass.
- Release significance unchanged: the FTS arm is a reproduccer for a filed product defect (`QA-DUCKBRAIN-033`, `README-19-R4`), so a green tip run does not make the concurrency path trustworthy.

## Correction — the candidate-bound GitReins verdict is coverage-class, not cap-class

- No verdict binds the tip: `git grep -l 'e555c10926b80814277fd9ad43f9b8cfbc2a819f' refs/gitreins/history` exit 1, **0** paths, over a **100**-directory history ref.
- Positive control hits the candidate: `f11c4e33…` appears in 3 paths under `.gitreins/history/2026-12-09/3ac6d2bc/`. Reading that verdict's own `commit` field confirms it grades `f11c4e33883f83a5eba3640e049f57ee530d7d65`, task **DBR-004**.
- **Correction to pass 79's prose** ("task-scoped DBR-004 cap-class FAIL"): `pass_class` is **`judged`**, not a cap death, and `tier2_skipped` is false. Tier 1 **PASSED** (secrets: gitleaks clean + builtin cross-check clean over 493,171 files; tests: 366 files / 3,108 tests passed). Tier 2's three criteria each carry `rubric_band: pass`, but one coverage item came back `NOT_VERIFIABLE` ("uncovered failure path: embeddings-arm numbers depend on external provider routing") and `passed` is therefore **false**.
- Consequence: the candidate carries a task-scoped, coverage-class red, not a product regression and not a judge-cap budget death. It is not credited as a gate receipt either way; the cut is blocked by the gates below, not by this row.

## Publish channel — no credential in any applicable scope

- `gh api repos/wojons/duckbrain/actions/secrets` → `{"total_count":0,"secrets":[]}`.
- `gh api repos/wojons/duckbrain/environments` → `{"total_count":0,...}` (the endpoint answers an OBJECT; the projection is `.total_count`).
- `gh api repos/wojons/duckbrain` → `owner.type: User`, `private: false`, `visibility: public`, `default_branch: main`; an organization scope does not exist.
- Net: **no credential in any applicable Actions scope**, while `.github/workflows/release.yml` publishes before it creates anything durable: "Publish package to npm" (line 75, `NODE_AUTH_TOKEN` from `secrets.NPM_TOKEN` at line 77, `npm publish --access public` at line 85) runs **before** "Write release notes from CHANGELOG" (line 87) and "Create Release" (line 103/112). A `v1.2.0` tag at this tip passes "Verify the tagged commit passed CI on main" (line 34, satisfied by run 48463147486) and the tag-vs-package-version assertion (`v1.2.0` == `1.2.0`), then dies at the publish step with an empty token — leaving a public orphan tag, the same state `v1.1.0` is in.
- `npm view duckbrain version` → **E404**; the package name is unresolvable in the public registry.
- Owner-gated debt: **RELEASE-2026-11-15-001** (P1, `deferred: true`, `defer_review_by: 2026-12-15`, not yet due). Nothing a worker can do this pass.

## Gate order for the cut (read from the driver, not inherited)

1. Exact-SHA CI green on the tagged commit — **PASSES** (run 48463147486 on `e555c109`).
2. Tag name vs `package.json` version — **PASSES** (`v1.2.0` == `1.2.0`).
3. Registry publish credential — **REFUSES**: zero secrets in every applicable scope, and this step sits **before** notes and Release creation.
4. Notes body — **REFUSED CONTENT**: the CHANGELOG section is copied verbatim into the release body and its numbers are wrong (below).

The publish channel is a decisive pre-tag gate here, so the cut is blocked ahead of the notes fix; both must clear.

## Version surfaces — all agree at 1.2.0

- `package.json` `1.2.0`; `package-lock.json` `.version` `1.2.0`; `README.md:3` badge `version-1.2.0-blue`; CLI probe `node bin/duckbrain.js --version` → `duckbrain v1.2.0`.
- `.github/workflows/ci.yml:47` derives the version (`node -p "require('./package.json').version"`) instead of grepping a literal, so banner and gate move together by construction.
- `packages/sdk` `0.1.0` and `packages/ui` `0.0.0` are workspace-internal and outside the npm `files` allowlist; they are not release surfaces.
- Verdict: item 3 of **RELEASE-2026-11-15-002** stays resolved (pass 77, audit event 9107). Items 1 (stale CHANGELOG preamble + missing Known-issues section) and 4 (tarball bin-path normalization) remain.
- Disclosure: the CLI probe printed `[duckbrain] Cleared stale DuckDB connections` (startup cleanup). No product file and no release artifact was touched, but the probe is not claimed side-effect-free.

## Release notes

- `CHANGELOG.md`'s `[1.2.0]` preamble still states **397 commits / 379 non-merge / 28 feat / 35 fix / 4 perf / 67 material** (post-prep 142/140/25) against this pass's measured **1,188 / 75 / 107 / 25 / 207**.
- `grep -ic 'known issues' CHANGELOG.md` = **0** (exit 1) — the mandatory Known-issues section is absent.
- `release.yml` line 96 copies that section verbatim, so publishing today would print numbers roughly 790 commits wrong on a public release page.
- **RELEASE-2026-11-15-002** (P2, worker-executable, already owned) stands; its Known-issues material is this artifact's open-findings set. Scope a dispatch to items 1 and 4 only.

## Live deploy surface — seventh consecutive deferral

- Listener `:3000` = node pid **176825** (`ss -ltnp`), the same uninterrupted process across passes 57–80.
- Uptime 234,104 s at 03:41Z against a 03:41Z clock read puts the process start at **2026-12-07T10:39:40Z**, matching pass 79's `/proc` arithmetic.
- `dist/bin/duckbrain.js` mtime **2026-12-09T13:07:24Z**; `find src bin -name '*.ts' -newer dist/bin/duckbrain.js` = **0**, so the build tree itself is current.
- Process start precedes that dist rebuild by 50h28m, and `bin/duckbrain.js` prefers the precompiled `dist/bin/duckbrain.js` when present (PERF-004), so the live socket **serves a pre-2026-12-09T13:07 build** and every `src/` fix inside it is unserved.
- Row premise note: **RELEASE-2026-12-01-001**'s title still names the 2026-11-30T21:56Z dist mtime and "8 files newer"; both facts were superseded by the 2026-12-09 rebuild (0 newer files now). The row's finding class — a running process older than its build — persists and is what the event records. The title is left intact; the audit event carries the current measurement.
- This is the **seventh consecutive deferral** (12-05, 12-08, 12-09, 12-10 ×4) of that row. One audit event is appended to it in this carrier; the row's own next-fire instruction is **not executed** (verify-only lane — an operator service action is a mutation this pass must not perform).

## Deploy health

- `/health` at 03:41Z: **HTTP 200**, `status: healthy`, `embedding.healthy: true`, `deadline_exceeded: []`, uptime 234,104 s.
- Combined record across passes 74–80: pass 76 measured 503 then 3×200 minutes apart on one build; every other pass read only 200. The coupling defect owned by **RELEASE-2026-11-16-002** remains intermittent, not continuous. Reading unchanged from pass 79 → no event appended.

## Release surface

- Tags: `v1.0.0` and `v1.1.0` only, object/peel parity with the forge confirmed; no `v1.2.0` anywhere.
- Release objects: `gh release list --repo wojons/duckbrain` → **v1.0.0** (`Latest`, 2026-09-21T20:05:43Z) only. `v1.1.0` remains tag-only (**RELEASE-2026-11-15-003**, P3).
- Tooling inventory: workflow-only. No `Makefile`, no goreleaser config, no `scripts/release*`, no npm release target; `Dockerfile` exists but the release path never builds or pushes an image. `release.yml` plus `ci.yml`/`perf-baseline.yml`/`recall-benchmark.yml` are the whole surface.

## Dogfood

- Newest batteries on disk: `.coding-hermes/evidence/dogfood-2026-11-30-fire5` (and `-fire4`), `qa-20261129T121210Z`. None declares a HEAD on the candidate's lineage with a zero product-path delta, so no battery binds the candidate or this tip.
- **RELEASE-2026-11-15-005** (P2) stands unchanged: the last battery at the candidate's pedigree recorded 12 of 14 parallel search failures, and `QA-DUCKBRAIN-033` is still open.

## Repository-owned gates run this pass

- Docs gate: `node scripts/docs-check.js` → exit **0**; "README.md + CHANGELOG.md + 150 docs/*.md files: fences balanced, local links resolve, Node/pnpm claims match package.json, evidence citations resolve by symbol" (pre-artifact count; this artifact adds a 151st docs file after landing).
- Contention census (`contention-census.sh /home/kara/duckbrain`): no runner owning the checkout — the only cwd holders are the long-running :3000 probe target and shell helpers; newest wave manifest `duckbrain-foreman-2026-12-09-05-25-07.json` names no worktree and its mtime is 2026-12-09T02:10. No competing build/test/judge run.
- Board census: 699 rows, **0** duplicate ids; nonterminal 97 (pending 66, blocked 16, in_progress 15).
- Mirror `ghgitlab`: `git rev-list --left-right --count ghgitlab/main...HEAD` → **0 ahead / 188 behind**. Lag is bookkeeping-only (every carrier lands on `origin`); a mirror push is not part of this verify-only pass, so the mirror stays behind and that is disclosed rather than repaired.

## Open blockers (worker-relevant, ordered by the driver's gate order)

1. **RELEASE-2026-11-15-001** (P1, owner-gated, deferred to 2026-12-15) — registry credential absent in every scope; blocks gate 3.
2. **RELEASE-2026-11-15-002** (P2, worker-executable) — CHANGELOG preamble numbers + missing Known-issues section (gate 4) and tarball bin-path normalization.
3. **RELEASE-2026-11-15-005** (P2) — no candidate-bound dogfood battery; 12/14 parallel-search failures at the last pedigree.
4. **RELEASE-2026-11-15-006** (P2) — intermittent arms (README-19-R4 lock at 4F, http-mcp teardown at 2F) on product-identical trees.
5. **RELEASE-2026-12-01-001** (P2) — deployed daemon older than its build, seventh deferral (operator action).
6. **RELEASE-2026-12-09-001** (P3) — releng lane admission churn: 8 fires in 203 minutes on an 86400 s cooldown.

## Decision

NO CUT, carry at candidate `f11c4e33…` with fresh exact-tip CI on `e555c109…`. The only gate a worker can close today is **RELEASE-2026-11-15-002** items 1 and 4. The channel gate is owner-gated and not due until 2026-12-15; nothing in this pass changes that.
