# DuckBrain release-readiness pass 115 — NO CUT; product tree CHANGED again, candidate re-bound to `3a431dfc` (tick `duckbrain-releng-2026-12-11-15-49-22`)

Lane posture: release-engineering satellite, **verify-only**. No tag, Release object, package publication, image build, service restart, product edit, or row closure was performed. WAVE_BUDGET 2 was unused — no worker dispatched; every finding maps to an existing owner row.

Measurement window: 2026-12-11T15:50Z–16:05Z (UTC; host clock is UTC-05). All times UTC unless marked local.

## Fire ordinal

Ledger family enumerated across every shard of `namespaces/releases/event/2026-12/` (0001, 0002, 0003, current) with a lane-qualified key grep `/releases/duckbrain/duckbrain-releng-2026-12-11-`. Highest numbered record is **pass 114** (`duckbrain-releng-2026-12-11-14-53-50-pass114` plus `/correction`, `/delivery`, `/delivery-addendum`). No key of any shape exists for tick `15-49-22`, and no `-15-` hour key exists at all, so this is **not** a re-fire. **This fire is pass 115.**

Board corroboration: `RELEASE-2026-11-09-001.updated_at` = `2026-12-11T15:07:49Z` (pass 114 carrier); the only rows touched in the 15:00Z hour are `RELEASE-2026-11-09-001`, `DB-009-R2` (worker), and `BUG-040` (foreman) — none is a releng sibling.

## Bindings

| Item | Value |
| --- | --- |
| Authority remote | `origin` https://github.com/wojons/duckbrain.git — forge GitHub, owner `wojons` |
| Default branch | `main` (`git ls-remote --symref origin HEAD` → `refs/heads/main`, exit 0) |
| Fetch | `git fetch --no-tags origin main`, exit **0** at 15:50Z; `ls-remote --tags` exit **0** |
| Authority tip | `3a431dfc92d63d6000cc0e4e52997fe68562a5dc` — "chore(board): tick 2026-09-24-16-55-15 closeout — DB-009-R2 rework landed (72efc1af)" |
| Product candidate | `3a431dfc` — **re-bound**; product behaviour changed inside this range (below) |
| Baseline tag | annotated `v1.1.0` `6def80e0` → peels `b65ba2e4`; remote `v1.1.0^{}` = `b65ba2e4` (parity). `v1.0.0` `769fe4ed` → `f985433d`, agrees. No `v1.2.0` ref locally or on the remote |
| Shared checkout | `/home/kara/duckbrain` HEAD `3a431dfc`, `rev-list --left-right --count HEAD...origin/main` = **0 / 0**; dirt is untracked `duckbrain.db` and `.memory-fabric.tags`, left untouched |
| Write worktree | `/home/kara/duckbrain-wt-releng-1211e`, detached at `3a431dfc` |
| Mirror remote | `ghgitlab` (gitlab.readydedis.com, `duckbrain-mirror`); `origin/main...ghgitlab/main` = **270 / 0** — one-sided lag, ghgitlab tip `21504179` (2026-12-07), no divergence |
| Delivery thread | `scheduler projects.deliver` read live at 15:59Z: `duckbrain-releng` → `telegram:-1003310984808:2065` |

## Product delta — third shipped change set of the day

`57b6f2d6..3a431dfc` = **10 commits**, of which **3 paths** are product:

| Path | Commit | Class |
| --- | --- | --- |
| `src/storage/corruption.ts`, `src/storage/corruption-db009-rewrite.test.ts`, `test-counts.json` | `72efc1af` `fix(storage): DB-009-R2 verify digest uses one sampling rule on write and hit` | **shipped behaviour (fix)** |

Filtered diff `git diff --name-only 57b6f2d6 3a431dfc -- . ':!releng' ':!.coding-hermes' ':!reports'` → **3 paths, rc 0**. The remaining 9 commits are board/gitreins bookkeeping (`3a431dfc`, `b1894f20`, `50d0e2cc`, `9d5a7485`, `13cb9c9f`, `1b9b99ac`, `1b54bf0e`, `bb6f8f60`, `35bbb218`) — per-commit path inspection, not a net-diff claim. `.gitreins/history/` bytes inside the range are gitignored store churn.

**Semver: minor stands at v1.2.0.** +1 `fix` into an already-unreleased 1.2.0. `breaking_subjects=0`; the helper's single `breaking_footers` hit is `cfff0085`, whose body prose contains the phrase — rejected again as in passes 102/109/114. `bump_rule=major` is that prose artifact, not a shipped breaking change.

## Census (fresh helper run at this tip)

`conventional-commit-census.py b65ba2e4 3a431dfc` (v1.1.0 peeled .. tip):

- **1,269 non-merge**; **1,341** including merges.
- feat **76**, fix **112**, perf **25** → material **213**. chore 392, docs 147, test 49, ci 6, revert 1, style 1 → recognized conventional **809**; other_conventional **400** (`board=`321, `dogfood=`22, `ops=`15, `releng=`10, `evidence=`7, `qa=`7, `tables=`5, `pm=`5); non_conventional **60**. Sum check 809+400+60 = 1,269 ✓.
- Delta vs pass 114 (1264/76/111/25) and pass 109 (1259/76/111/25): **+5 non-merge** since 13cb9c9f, **+1 fix** (`72efc1af`), **+1 material**.
- The census base is unchanged (`b65ba2e4`), so the bucket counts are comparable across passes.

## Exact-SHA CI — GREEN on the tip

- **Run `48817933129`**, `completed` / `success`, created **15:49:29Z** (push, `main`, tip `3a431dfc`).
- Check-runs on the full SHA: `total_count` **2**, both executed — `test` (15:49:32Z → 15:54:38Z, success) and `docker` (15:54:42Z → 15:55:29Z, success). Zero-step or skipped-job caveat does not apply.
- `test` job executed 21 substantive steps including **Run tests**, **Assert test-counts.json matches live suite**, **Run integration tests**, and **Red-proof gate (mutation verification)** — the new `72efc1af` tree is graded by the suite that owns the fix, not a name match.
- Cohort `gh run list --limit 20`: **18 success / 2 failure / 0 cancelled**. Both reds fail the same step, **"Run documented examples"** — `711ec9cd` (run `48761892776`) and `3d4bd6b1` (run `48757963357`) — i.e. the **INT-CI-104** docs-examples arm already rowed and repaired by `5170c3a5`. No new unattributed arm.

## GitReins — the new product commit carries a needs_review-capped FAIL with all criteria green

Verdicts under `.gitreins/history/2026-12-11/` (filesystem read; the dir is gitignored):

| Run | Graded commit | Task | passed | class | Note |
| --- | --- | --- | --- | --- | --- |
| `61a650a2` | `72efc1af` | DB-009-R2 | **false** | judged | tier1 PASS; **both** tier-2 criteria band **pass**; `Coverage` = NOT_VERIFIABLE; capped `needs_review` by **2 unhandled unclassified findings** ("flagged line content could not be resolved", "code location could not be resolved") |
| `3d7d27b1` | `50d0e2cc` | DB-009-R2 | **false** | judged | one **substantive FAIL**: write path hashed full content while the hit path hashed a head+tail window, so unchanged chunks >4096 B were re-read each scan. That is exactly what `72efc1af` fixes |
| `e40ef9df` | `3d4bd6b1` | QA-DUCKBRAIN-043 | false | judged | carried; needs_review-capped on a self-contradicting rationale |
| `9d3fca58` | `3d4bd6b1` | DB-009-R2 | false | judged | carried; needs_review-capped |
| `05493e3f` | `aa1736dd` | DB-009-R2 | true | degraded | carried; tier-2 coverage ungraded (provider 429) |

- **No verdict binds the tip `3a431dfc`**: unpiped `git grep -l <full 40-hex tip>` over `refs/gitreins/history` → **exit 1, 0 paths**. Positive control on `72efc1af…` → **exit 0, 3 paths**, so the probe shape is sound and this is measured absence, not a broken search.
- The judgement gate therefore stays **NOT GREEN**: the newest product commit's only verdict is a FAIL whose failure cause is an evaluator cap (INT-CI-103), not a criterion. `3d7d27b1`'s substantive finding is **resolved in-tree** by `72efc1af`, which is a real improvement over pass 109's state (two criteria-clean but capped FAILs, plus one degraded PASS).
- Both new runs are unattributed on the board → **one audit event appended on INT-CI-103** this pass. No duplicate row: INT-CI-103 (P1, pending) already owns "tier-2 FAIL-caps verdicts on unhandled unclassified findings".

## Dogfood / QA — carried, still stale

Newest battery remains `qa-20261209T165645Z` (`~/.hermes/qa/evidence/duckbrain/`, no newer directory), 30 evidence rows, `evidence_sha256 950ec391e0e2d8875be2139f687c2c58b41ab0ae46229900d5354173c5481cce`, harness `bunker-qa.sh`, `stage_accounting: complete`, created 2026-12-09T16:58:48Z. `tested_sha bb4cc680` is **carried** from passes 109/110 (this build's manifest exposes no `tested_sha` field). `bb4cc680` predates all three of today's shipped commits → candidate coverage **UNVERIFIED**; owner row **RELEASE-2026-11-15-005**.

## Publish channel — both gates re-measured, still refusing

- **Gate 3 (credentials): REFUSES.** `gh api repos/wojons/duckbrain/actions/secrets` → `total_count` **0**. Owner type is User, so no organization scope exists; with zero secrets `release.yml`'s npm publish step dies before the Release step. Owner-gated **RELEASE-2026-11-15-001** (deferred 2026-12-15, not due).
- **Publish surface.** `gh release list --json tagName,isLatest,publishedAt` → **v1.0.0 only** (Latest, 2026-09-21T20:05:43Z). `gh release view v1.1.0` → **release not found**: `v1.1.0` is still a tag with no Release object (**RELEASE-2026-11-15-003**, P3, owner). No Release exists for v1.2.0.
- **Gate 4 (notes): REFUSES CONTENT.** `CHANGELOG.md ## [1.2.0] - 2026-11-03` preamble still claims **397 commits / 379 non-merge / 28 feat / 35 fix / 4 perf / 67 material** against measured **1,341 / 1,269 / 76 / 112 / 25 / 213**; `grep -ic 'known issues'` = **0**. Last touched `0c0d3e77` (2026-12-03). The extraction would publish a section omitting all three of today's fixes. **RELEASE-2026-11-15-002** (P2, worker-executable — the only cut gate a worker can close).

## Version surfaces and tooling

- **CONSISTENT at 1.2.0**: `package.json` `.version` 1.2.0, `package-lock.json` root 1.2.0, README badge 1.2.0. The CLI resolves its version at runtime from the nearest `package.json` (`src/utils/version.ts` `readVersion()`), so there is no compiled-in stale literal — the RELEASE-VERSION-001 split does not recur on this tree (row still pending, closing is not this lane's write).
- Release tooling remains **workflow-only**: `.github/workflows/release.yml` (tag push `v*`; five gates in order — verify the tagged commit passed CI on main → build CLI → registry publish → write the CHANGELOG section → create the Release with `--verify-tag`). No Makefile release target, no `.goreleaser*`, no `scripts/release*`; a `Dockerfile` exists for the image leg. **No dry-run mode**, so there is nothing for a verify-only pass to exercise — the `release.yml` inventory is cited, not invoked.

## Deployment and health

- `:3000` listener **pid 1542010**, started **2026-12-11T02:44:21Z** (13:12 elapsed, RSS 1.26 GB) — unchanged since passes 102/109/110/114. `dist/bin/duckbrain.js` mtime **2026-12-11T03:47:57Z**, **63 min after** process start and **older than three shipped product commits** (`aa1736dd` ~09:44Z, `3d4bd6b1` ~09:50Z, `72efc1af` ~15:40Z). The deployed daemon contains none of today's fixes; loaded-build identity stays **UNVERIFIED** (**RELEASE-2026-12-01-001**; same class as passes 102/110/114, no new event).
- **FD growth — live and accelerating.** `BUG-040` (pending, P2) recorded **943 open fds / 920 temp DB files at 12.5 h uptime** (updated 15:27:28Z). Re-measured this pass: **981 fds at 13:12 uptime (16:01Z)** — **+38 fds in ~34 minutes**, i.e. a store-open-per-request leak still climbing on the running build. This is a second, later reading on an existing owner row, not a new finding: one audit event appended on **BUG-040**.
- `/health` at 15:56:52Z: HTTP **200**, `status: "healthy"`, `uptime` 47,550 s, `embedding.openai qwen/qwen3-embedding-8b healthy=true`, `keys_error: null`, `deadline_exceeded: []`. The RELEASE-2026-11-16-002 flap has now been observed in both directions twice (pass 102 degraded; passes 105/109/110/114/115 healthy), so the deploy gate leg is environment-coupled rather than code-red.

## Board census (before this pass's writes)

- `tasks.jsonl`: **704 lines** — 605 complete, 66 pending, 17 in_progress, 16 blocked (sums 704).
- `events.jsonl`: max numeric id **9183** (legacy string-id events aside); this pass's appends start at 9184.
- Non-terminal `RELEASE-*` rows: 12 carried; **no new row filed this pass** — every measurement lands on an existing owner.

## Blockers holding the cut (publisher gate order)

1. **RELEASE-2026-11-15-001** (P1, owner-gated, deferred 2026-12-15) — gate 3: zero registry credentials; the publish step precedes notes and Release creation, so a tag today would orphan.
2. **RELEASE-2026-11-15-002** (P2, worker-executable) — gate 4: CHANGELOG preamble ~2.6× stale against the measured census, zero Known-issues sections, omits today's three fixes.
3. **Judgement gate** — no exact-SHA verdict binds `3a431dfc`; the newest product commit `72efc1af` carries `61a650a2` FAIL, capped `needs_review` with every criterion green (INT-CI-103); `3d7d27b1`'s substantive digest-mismatch finding is fixed in-tree by `72efc1af`.
4. **RELEASE-2026-11-15-005** (P2) — dogfood battery `bb4cc680` stale vs all three shipped commits; coverage UNVERIFIED.
5. **INT-CI-104** — docs-examples arm: both cohort reds this window are that step, already repaired by `5170c3a5`; no new arm.
6. **RELEASE-2026-11-16-002** (P2) — `/health` flap, healthy this reading.
7. **RELEASE-2026-12-01-001** (P2) + **BUG-040** — daemon build predates all three shipped commits; fd leak measured growing (+38 in 34 min).
8. **RELEASE-2026-11-15-003** (P3, owner) — `v1.1.0` tag-only; published surface still v1.0.0.

Authorization is **not** the blocker: **RELEASE-2026-10-26-001** records the owner's v1.2.0 authorization. Gates 3 and 4 refuse mechanically regardless, and this lane is verify-only.

## Lane admission (churn)

Re-measured from the daemon-served scheduler DB (`/home/kara/.hermes/coding-hermes/scheduler.db`, confirmed as the running `schedulerd`'s `-db` argument): **18 `duckbrain-releng` admissions** in the UTC day (8 committed, 9 dry_run, 1 running), basis `spawned_at >= 2026-12-10T19:00` because the column stores host-local -05 timestamps while tick ids are UTC. Pass 114 recorded 20 at 14:53Z under a stated UTC-day basis; **20 measured earlier cannot be less than 18 measured later under the same basis**, so the predecessor's figure is not reproducible here — reported as a **measurement-basis divergence**, not a downward trend, and no new audit event is added (RELEASE-2026-12-09-001 stays the owner, last event 9180). Either way the ratio against `cooldown_s 86400` is unchanged: ~18× over-admission per day.

## Decision

**NO CUT.** The product tree changed again (`72efc1af`, a storage-correctness fix), so the pass-114 carry is void and the candidate is re-bound to `3a431dfc`: exact-tip CI is **GREEN** with the suite and integration legs executed, the version surfaces agree at 1.2.0, and the new commit's own judge findings are criteria-clean. The cut is still held by mechanical gates — zero registry credentials (gate 3), a CHANGELOG preamble ~2.6× stale with no Known-issues section (gate 4), no exact-SHA judgement, and dogfood coverage UNVERIFIED — plus two deployment facts (stale daemon build, growing fd leak). No new row is owed: every measurement lands on an existing owner, and no gate changed direction in a way a worker can close beyond the notes row that was already worker-executable.

## Rule fired

`coding-hermes-releng` §evidence — a changed shipped path voids a carry and re-opens the product gates, so the pass re-censused and re-read exact-tip CI instead of inheriting pass 114. §verdicts — `3d7d27b1`'s substantive FAIL was **resolved in-tree** by the newer commit, while `61a650a2`'s FAIL is an evaluator cap on unhandled unclassified findings with every criterion green: that is an evaluator defect to report on INT-CI-103, never a product finding and never grounds to relax a criterion. §ordinal — the pass ordinal comes from the ledger key family (max live = 114), not from artifact lineage or the board's `fireN` series.

## Planned writes (executed after this artifact)

- **Artifact**: this file, committed to `origin/main` and pushed before the board carrier.
- **Board**: rolling row **RELEASE-2026-11-09-001** rebind (title, appended note, structured `detail` refresh — pass 115, tip `3a431dfc`, run `48817933129`, census 1269/76/112/25); audit event on **INT-CI-103** (runs `61a650a2`, `3d7d27b1`); audit event on **BUG-040** (fd 943 → 981 in ~34 min).
- **Ledger**: `/releases/duckbrain/duckbrain-releng-2026-12-11-15-49-22-pass115` + `/delivery` sibling (namespace `releases`, domain `event`), disk-verified; `namespaces/` is gitignored (`.gitignore:13`), so the ledger is not a repo carrier.
- **Delivery**: `telegram:-1003310984808:2065` (scheduler `projects.deliver`, read live 15:59Z).

## Disclosure

- Read-only probes: git reads + two fetches, `gh` reads (run list/view/check-runs/annotations count, release list/view, actions secrets), one `/health` GET, one `/proc/<pid>/fd` count, one scheduler-DB read, one conventional census, one contention census, one mirror rev-list.
- Contention preflight (`contention-census.sh`): no runner owns the checkout; the only wave manifest (`duckbrain-2026-09-24-16-55-15-nudge2-nudge1.json`, mtime 15:49:09Z) names no worktree; the only `duckbrain-releng` tick in `running` state is this one.
- A worker worktree `/home/kara/worktrees/duckbrain-DB-009-R2c` sits at `72efc1af` (the shipped commit) — presence only, not exercised.
- The shared checkout was read, never written; its untracked `duckbrain.db` and `.memory-fabric.tags` are left as found. Artifact and board carriers are committed from the detached worktree `/home/kara/duckbrain-wt-releng-1211e` at `3a431dfc`.
- Cells not re-measured this pass are labelled carried and bound to their own SHA.
