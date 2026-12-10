# DuckBrain release-readiness pass 79 — NO CUT; carry at candidate f11c4e33, tip 352512a5 (tick duckbrain-releng-2026-12-10-03-01-47)

Decision: **NO CUT**. Verify-only lane: no tag, Release object, package publication, image build/push, or service action was performed. Measurements 03:03Z–03:14Z on 2026-12-10.

## Bindings

- Lens: release-readiness/cut-decision pass, not a delivery. Carrier sequence: this artifact first, board carrier second, readback carrier third, ledger record fourth, delivery last. This document claims phase 1 only.
- Authority: `wojons/duckbrain` (forge account type `User`, so organization-scope Actions secrets cannot exist), `origin/main`; measured tip `352512a5cfdbc38a49c76556c9571d98257a6339` (HEAD == `origin/main` after `git fetch origin`; no advance during measurement; `git status --porcelain` names only the untracked `duckbrain.db`).
- Product candidate: `f11c4e33883f83a5eba3640e049f57ee530d7d65` — CARRIED. Ancestor of this tip; zero shipped-path movement (below).
- Baseline tag: `v1.1.0`, annotated object `6def80e0f0ddfbed700819e25e99a08d7e0e58ca`, peeled `b65ba2e475c106c815d2baab4291983863616e55`; local `git cat-file -t` says `tag`, local peel, `git ls-remote --tags origin` and `gh api .../git/ref/tags/v1.1.0` all agree on the same object and peel, so no local/forge tag divergence on either tag. `v1.0.0` object `769fe4ed24d48ec79fb29cf7e622075ead82edb7` → `f985433d`. No `v1.2.0` locally or remotely.
- Predecessor of record: pass 78 (tick `duckbrain-releng-2026-12-10-02-26-45`), artifact `docs/release-evidence-2026-12-10-0226.md` at `4266d4b77b05986ed8f732bb100fdc56659c1ffb`, board carrier `008d30db`, ledger key `/releases/duckbrain/duckbrain-releng-2026-12-10-02-26-45-pass78` **and** its `/pass78/delivery` sibling both present on disk, so pass 78 closed both legs.
- Ledger family: namespace `releases`, domain `event`, keys `/releases/duckbrain/duckbrain-releng-<tick>[-passNN]`, partitions `namespaces/releases/event/2026-12/{0001,0002,current}.jsonl`.
- Measured by tick `duckbrain-releng-2026-12-10-03-01-47`.

## Lineage — this is pass 79

- Family enumeration read from the disk partitions (`0001.jsonl` 1,047,271 B, `0002.jsonl` 75,296 B, `current.jsonl` 1,046,573 B): the newest duckbrain keys are `…-2026-12-10-02-26-45-pass78` and `…-pass78/delivery`. Max numbered ordinal **78**; this pass is **79**.
- No carrier of THIS tick exists: `git log -12 --format='%h %s%n%b' | grep 2026-12-10-03-01-47` → empty. This is a first fire of the tick, not a re-fire.
- Fires today (UTC, from artifact commit times): 00:22 (pass 74), 01:13 (76), 01:51 (77), 02:30 (78), ~03:11 (this pass) — **five fires in 169 minutes** on lane `duckbrain-releng`, configured `cooldown_s = 86400`. Seventh measured instance of the admission defect owned by **RELEASE-2026-12-09-001** (P3). As at passes 76–78, no new failure class is added, so the artifact and the rolling row's `detail` carry it and no further audit event is appended to that P3 row — deliberate, not an omission.

## Product delta

Filtered shipped-path diff `f11c4e33..352512a5` with the structural exclusion set (`:!.coding-hermes :!docs :!releng :!reports :!skills`) returns **0 paths**, exit 0.

Unfiltered, the same range is **33 paths**: `.coding-hermes/board/{tasks,events}.jsonl`, two `.coding-hermes/waves/*.json` manifests, `docs/evidence/daemon-freshness-2026-12-09-ops-tick.json` (an ops-lane measurement record for RELEASE-2026-12-01-001), and pass 69–78's own `docs/release-evidence-*.md` artifacts. No exclusion is reachable from the ship surface: `package.json` `files` is exactly `["bin/duckbrain.js", "claude/", "dist/"]`, so `docs/`, `skills/`, `releng/` and `reports/` are never packaged.

The five commits since the last measured tip `d5f3eef0` are pass 78's artifact + four board carriers (`4266d4b7`, `008d30db`, `66435533`, `88f0c2a4`, `352512a5`) — bookkeeping only.

Consequence: no fresh semver decision is owed. The standing proposal is **minor v1.2.0** (75 feat, 0 breaking markers), so no major is proposed and no owner confirmation is owed for the bump.

## Census (re-derived at the current tip)

Helper: `python3 scripts/conventional-commit-census.py /home/kara/duckbrain v1.1.0 352512a5` — exit 0.

- Range: `v1.1.0` .. tip = **1,185 non-merge** commits (`sum_check` 1185 = 1185).
- Buckets: feat **75**, fix **107**, perf **25**, test **47**, chore **339**, docs **129**, ci **5**, revert **1**, style **1**; recognized_conventional **729**, other_conventional **396** (board 318, dogfood 22, ops 14, releng 10, evidence 7, qa 7, tables 5, pm 5), non_conventional **60**.
- Breaking: subjects **0**, footers **0** — `bump_rule` **minor**. Material (feat+fix+perf) **207**.
- Delta vs pass 78's endpoint (1,180): **+5**, exactly the five bookkeeping commits above. Zero category movement in feat/fix/perf.

## CI — exact-SHA truth (per-SHA, not latest-on-main)

- **Tip `352512a5` is GREEN.** Run **48460453042** (`CI`, `push`, `main`, created 02:56:10Z) → `completed/success`. `gh run list --commit 352512a5…` confirms event `push`, branch `main`, conclusion `success` — the same predicate `release.yml`'s first step evaluates before publishing.
- **Candidate `f11c4e33`**: product tree identical to the tip (0 filtered product paths), so the tip run is the candidate-equivalent receipt. No separate candidate-level run exists.
- Stability window (`gh run list --limit 40` at 03:05Z): **37 success / 3 failures**, all three on product-identical trees:
  - `48456968240` at `4266d4b7` — `test` failed at step **"Run tests"**; the failure line is `IO Error: Could not set lock on file /tmp/r19r4-nsroot-*/default/.search/fts.duckdb: Conflicting lock is held in …/node` inside `src/search/concurrent-search-readme19r4.test.ts` (README-19-R4 arm). The commit's only changed path is `docs/release-evidence-2026-12-10-0226.md`.
  - `48390904672` at `01898dbb` — same README-19-R4 arm (`child 3 exited 1`); commit is `.coding-hermes/board` only.
  - `48415309364` at `61ba46ff` — `http-mcp` teardown `ENOTEMPTY` at `src/cli/http-mcp-dfmcphttp001.test.ts:53:17` (INT-CI-105 arm); commit is `.coding-hermes/board` only.
- Wider cohort (`--limit 100` at 03:06Z, 13 failures / 87 successes), attributed by check-run annotations — every failure is on a product-identical bookkeeping tree:
  - **README-19-R4 DuckDB FTS lock arm: 4F** — `48309245537` at `a552614b` (pass 56 carrier; named in `fd8687ef`'s correction), `48313291696` at `b1be81e9`, `48390904672` at `01898dbb`, `48456968240` at `4266d4b7`.
  - **http-mcp teardown ENOTEMPTY arm (INT-CI-105): 2F** — `48243644625` at `6770351d`, `48415309364` at `61ba46ff`.
  - **"Run documented examples" arm: 7F**, all in the pre-candidate 2026-12-08 cluster (`48033950262` `889d74d1`, `48034322095` `1f7d9646`, `48034487814` `97831600`, `48043872643` `9e6460d6`, `48044312584` `058f8da2`, `48052230934` `561b6ff1`, `48054578985` `59c8787b`); newest at 2026-12-08T11:56:15Z, none since, and all precede the candidate `f11c4e33` (2026-12-09T06:57:10Z). Named historical arm, not a current-tree red.
- **Correction to pass 78's audit event 9111:** its README-19-R4 tally of **3F** omitted `48309245537` at `a552614b`, whose red pass 56's own correction commit (`fd8687ef`) had already named. The arm stands at **4F** over this 100-run cohort. Still below the 7-failure escalation grade; no new row is filed because **RELEASE-2026-11-15-006 / INT-CI-106 / QA-DUCKBRAIN-033** already own the arm and the underlying concurrency defect.
- Release significance: the arm is a **reproducer for a filed product defect**, not pure flake — `QA-DUCKBRAIN-033` (P2, pending) records 12 of 14 parallel `duckbrain search` calls failing, and `README-19-R4` (P2, complete) records the same class. A green tip run does not make the concurrency path trustworthy.

## Live deploy surface — sixth consecutive deferral

- Listener `:3000` = node pid **176825** (`ss -ltnp`), the same uninterrupted process across passes 57–79.
- `/proc` start arithmetic (stat field 22 = 141771225, `/proc/stat` btime 1795222268, 100 Hz) → **start 2026-12-07T10:39:40Z**; `ps -o lstart` agrees (`Mon Dec 7 05:39:40 2026`); `/health` uptime 231,873 s at 03:04:14Z is consistent.
- `dist/bin/duckbrain.js` mtime is **2026-12-09T13:07:24Z** (unchanged since pass 77); `find src bin -name '*.ts' -newer dist/bin/duckbrain.js` = **0**, so the build tree itself is current.
- Process start precedes the dist rebuild by 50h28m, and `bin/duckbrain.js` prefers the precompiled `dist/bin/duckbrain.js` when present (PERF-004), so the live socket **serves a pre-2026-12-09T13:07 build** and every `src/` fix inside that rebuild is unserved.
- This is the **sixth consecutive deferral** (12-05, 12-08, 12-09, 12-10 ×3) of **RELEASE-2026-12-01-001**. One audit event is appended to that row in this carrier; the row's own next-fire instruction is left intact and **not executed** (verify-only lane — an operator service restart is a mutation this pass must not perform).

## Deploy health

- `/health` at 03:04:14Z: **HTTP 200**, `status: healthy`, `embedding.healthy: true` (provider `openai`, model `qwen/qwen3-embedding-8b`, note `ok`), `keys_error: null`, `deadline_exceeded: []`, uptime 231,873 s.
- Combined record across passes 74–79: pass 76 measured 503 then 3×200 minutes apart on one build; every other pass read only 200. The coupling defect owned by **RELEASE-2026-11-16-002** remains intermittent, not continuous. Reading unchanged from pass 78's 3/3 → no event appended.

## Publish channel — no credential in any applicable scope

- `gh api repos/wojons/duckbrain/actions/secrets` → `{"names":[],"total_count":0}`.
- `gh api repos/wojons/duckbrain/environments` → `{"total_count":0,"names":[]}` — the endpoint answers an OBJECT; the correct projection is `.total_count` = **0** (a `|length` projection answers 2, the object's own key count — the shape trap corrected at pass 78).
- `gh api repos/wojons/duckbrain` → `owner.type: User`, `private: false`, `visibility: public`, `default_branch: main`; an organization scope therefore does not exist.
- Net: there is **no credential in any applicable Actions scope**. `.github/workflows/release.yml` (tag-triggered, four gates plus build) verifies the tagged commit's push-to-main CI, builds the CLI, then runs the registry-publish step (`NODE_AUTH_TOKEN` from `secrets.NPM_TOKEN`, npm publish at line 85) **before** notes generation (line 87) and Release creation (line 112). A `v1.2.0` tag at this tip would pass the CI-verify step (run 48460453042 is `push`/`main`/`success` on the exact SHA) and the tag-vs-package-version assertion (`v1.2.0` == `1.2.0`), then fail at the publish step with an empty token — leaving the tag public and orphaned, the same state `v1.1.0` is in.
- `npm view duckbrain version` → **E404** (name unresolvable in the public registry).
- Owner-gated debt: **RELEASE-2026-11-15-001** (P1, `deferred: true`, `defer_review_by: 2026-12-15`, not yet due). Nothing a worker can do this pass.

## Version surfaces — all agree at 1.2.0

- `package.json` `1.2.0`; `package-lock.json` `.version` **and** `.packages[""].version` `1.2.0`; `README.md:3` badge `version-1.2.0-blue`; `node bin/duckbrain.js --version` → `duckbrain v1.2.0`.
- `packages/sdk` `0.1.0` and `packages/ui` `0.0.0` are workspace-internal packages, not release surfaces; they do not ship in the npm `files` allowlist.
- `.github/workflows/ci.yml:47` derives the version (`node -p "require('./package.json').version"`) instead of grepping a literal, so banner and gate move together by construction.
- Verdict: the third item of **RELEASE-2026-11-15-002** stays resolved (pass 77, audit event 9107). Items 1 (stale CHANGELOG preamble + missing Known-issues section) and 4 (npm tarball bin-path normalization) remain.
- Disclosure: the CLI probe printed `[duckbrain] Cleared stale DuckDB connections` (startup cleanup). No product file and no release artifact was touched, but the probe is not claimed side-effect-free.

## Release notes

- `CHANGELOG.md` carries four `## [` sections (`1.2.0`, `1.1.0`, `1.0.0`, `0.1.0`); the `[1.2.0]` preamble still states **397 commits / 379 non-merge / 28 feat / 35 fix / 4 perf / 67 material** (post-prep 142/140/25) against this pass's measured **1,185 / 75 / 107 / 25 / 207**. `grep -ic 'known issues' CHANGELOG.md` = **0** (exit 1).
- `release.yml` copies that section verbatim into the Release body, so publishing today would print numbers that are ~780 commits wrong on a public release page.
- **RELEASE-2026-11-15-002** (P2, worker-executable, already owned) stands; its Known-issues material is this artifact's open-findings set. Scope a dispatch to items 1 and 4 only.

## Release surface and tooling

- `gh release list --repo wojons/duckbrain --limit 5` = **v1.0.0 only** (Latest, published 2026-09-21T20:05:43Z). `v1.1.0` remains **tag-only** → **RELEASE-2026-11-15-003** (owner decision: retroactive Release objects for an already-public tag).
- Tooling re-inspected: `.github/workflows/{ci,release,perf-baseline,recall-benchmark}.yml` are the only automation. No `Makefile`, no `.goreleaser*`, no `scripts/release*`, and the npm script inventory carries no release/publish/bump target — DuckBrain still ships **no release script of its own** (standing repo doctrine gap). The workflow offers no dry-run mode, so nothing is exercisable from a verify-only pass; it is cited by path and gate inventory only, never invoked.

## GitReins and dogfood

- No verdict binds tip `352512a5`: full-40-hex `git grep` over `refs/gitreins/history` → empty. Positive control on the same store: `f11c4e33…` hits `.gitreins/history/2026-12-09/3ac6d2bc/{verdict.json,commit.patch,proofs.json}`, so the store and pathspec are sound and the tip result is a real no-match. `refs/gitreins/history` holds **1** history dir.
- The candidate-bound verdict that does exist is **task-scoped** — the pass-78 reading stands: DBR-004, `passed: false`, `pass_class: judged`, graded at `f11c4e33`, tier2 "Coverage FAILED — not verifiable" while the criterion text reads PASS (the INT-CI-103 judge-cap class). Not credited either way.
- Dogfood: newest battery is still `docs/dogfood/2026-11-26-231341-integration.md` (target HEAD `dec736f4f6d2f525cad0e29e5b1882809945cea4`, verdict *incomplete*; first search 23.9 s, warm 0.59 s). No battery binds the candidate or the tip by measured HEAD → **RELEASE-2026-11-15-005** stands. The last FAILED battery (b5b97b34, 12-of-14 parallel search failures) is the same defect class as QA-DUCKBRAIN-033 and the 4F CI arm above.

## Mirror, board census, contention, docs gate

- `ghgitlab` mirror = `origin/main` **185 ahead / 0 behind** — one-sided manual-sync lag, not divergence (pass 78 read 180; +5 = this window's commits).
- `tasks.jsonl` = **699 rows** (602 complete / 66 pending / 15 in_progress / 16 blocked); zero duplicate row ids; no row created or closed by this pass. `events.jsonl` max numeric id **9111**; the 24 pre-existing duplicate event ids recorded at passes 74–78 are legacy vintage, disclosed, not touched.
- Contention: `scripts/contention-census.sh /home/kara/duckbrain` reports **zero runner matches naming the checkout**; cwd owners are the `:3000` daemon family (pid 176825 plus long-lived stdio MCP children) and this probe's own helpers. Newest wave manifest `duckbrain-foreman-2026-12-09-05-25-07.json` (mtime 2026-12-09 02:10:34) names no worktree. Measurement unblocked.
- `pnpm run docs:check` exit **0** — README + CHANGELOG + the `docs/*.md` tree: fences balanced, links resolve, Node/pnpm claims match `package.json`, citations resolve by symbol. Pre-artifact count 149 files; 150 with this artifact.

## Open blockers (driver order, with owning rows)

The order below is `release.yml`'s own gate order, not a priority list: notes, then build, then publish credentials, then Release creation. Authorization is NOT a blocker (standing minor authority, RELEASE-2026-10-26-001, owner-granted 2026-11-11).

1. **Release notes** — CHANGELOG `[1.2.0]` preamble stale by ~780 commits and no Known-issues section. **RELEASE-2026-11-15-002** (P2, worker-executable, already owned; scope to items 1 and 4). This is the one gate a worker can close today.
2. **Publish credentials** — zero credentials in every applicable scope while the publish step precedes Release creation. **RELEASE-2026-11-15-001** (P1, owner-gated, deferred to 2026-12-15, not yet due).
3. **Candidate-level gates** — no dogfood battery at the candidate (**RELEASE-2026-11-15-005**); the concurrency defect QA-DUCKBRAIN-033 (P2 pending) plus its 4F CI reproducer arm (**RELEASE-2026-11-15-006 / INT-CI-106**). The 7F documented-examples arm is historical and pre-candidate.
4. **Release surface** — `v1.1.0` tag-only, no Release object. **RELEASE-2026-11-15-003** (P3, owner decision).
5. **Post-cut acceptance** — deployed daemon serves a pre-rebuild build. **RELEASE-2026-12-01-001** (P2, sixth deferral; does not gate the tag, gates post-cut acceptance).
6. **Lane-level** — admission/cadence defect **RELEASE-2026-12-09-001** (P3), fleet-ops ownership.

## Rule-fired lines

- An ordinal comes from the disk partition family including the predecessor's delivery sibling, not from artifact prose or memory → this pass mints 79.
- A tally that a predecessor understated is corrected in the row that owns the arm, with the omitted run id named — not silently re-stated.
- A red on a bookkeeping-only tree is classified by the product-path diff, not the run's colour alone; a failing step name plus its counters identifies the arm, never the run id alone.
- A failing arm that reproduces a filed product defect is reported as a defect reproducer, not as CI flake.
- A row item verified as already done stays an event on the owning row; this pass adds no event where the reading did not move (health, version surfaces).

## Side effects

No tag created, moved or deleted; no Release object; no package publication; no image build or push; no service restart or unit action; no product file touched; no row created or closed; no worker dispatched (wave budget 2 unused — verify-only lane). One CLI version probe cleared stale DuckDB connections on the shared checkout (disclosed above).

## Planned writes (not yet claimed)

- Board carrier: rolling row **RELEASE-2026-11-09-001** — title refresh, note append, structured `detail` key-merge (pass 79, tip `352512a5`, CI run 48460453042 GREEN, census 1,185/75/107/25, blockers, arm correction). Two audit events: **RELEASE-2026-12-01-001** (sixth consecutive deferral) and **RELEASE-2026-11-15-006** (tally correction 3F → 4F).
- Readback carrier: `detail.board_carrier` + `detail.readback` key-merge once the board commit exists.
- Ledger: `/releases/duckbrain/duckbrain-releng-2026-12-10-03-01-47-pass79` and its `/pass79/delivery` sibling in namespace `releases`, domain `event`, minted after both carriers push.
- Delivery: report to the duckbrain-releng delivery thread (`telegram:-1003310984808:118900`) after the ledger readback.

## Evidence table

| Gate | Probe | Reading | Status |
|---|---|---|---|
| Tip identity | `git rev-parse HEAD origin/main` | both `352512a5`, clean but untracked `duckbrain.db` | PASS |
| Product delta | filtered diff f11c4e33..352512a5 | 0 shipped paths; unfiltered 33, all bookkeeping/evidence; `docs/` outside the `files` allowlist | PASS (carry) |
| Semver census | census helper, v1.1.0..tip, rc 0 | 1,185 non-merge; 75/107/25; breaking 0; minor | PASS |
| Exact-SHA CI at tip | run 48460453042, push/main | `completed/success` 02:56:10Z | PASS |
| CI stability | run list --limit 40 / --limit 100 | 37S/3F; 87S/13F, all product-identical trees; arms 4F + 2F + 7F historical | KNOWN ARMS |
| Publish channel | repo secrets + environments + owner type | 0 repo secrets, `.total_count` 0 env, org scope N/A (User) | BLOCKER (owner-gated) |
| Version surfaces | package / lock / README / binary | all `1.2.0`; ci.yml derives the version | PASS |
| Release notes | CHANGELOG preamble + Known-issues grep | 397/379/28/35/4 vs 1,185/75/107/25; 0 headings | BLOCKER (RELEASE-2026-11-15-002) |
| Tags / Releases | ls-remote + ref API + release list | v1.0.0 Release only; v1.1.0 tag-only, no divergence; no v1.2.0 | STANDING DEBT |
| Release tooling | tree inventory | workflow-only publisher, no repo release script | DOCTRINE GAP (carried) |
| Deploy provenance | /proc start vs dist mtime | process 2026-12-07T10:39:40Z < build 2026-12-09T13:07:24Z → stale build served | FAIL → RELEASE-2026-12-01-001 (6th deferral) |
| Deploy health | `/health` @03:04Z | 200 healthy, embedding ok, deadline_exceeded [] | PASS this pass |
| GitReins | full-40 grep over history ref | no tip verdict; candidate verdict task-scoped FAIL (cap class) | UNVERIFIED (no candidate verdict) |
| Dogfood | docs/dogfood newest | 2026-11-26, binds neither candidate nor tip | UNVERIFIED (RELEASE-2026-11-15-005) |
| Docs gate | `pnpm run docs:check` | exit 0, 149 pre-artifact / 150 with this file | PASS |
| Lane admission | cadence vs fires | 5 fires in 169 min on 86400 s cooldown | INSTANCE (RELEASE-2026-12-09-001) |
