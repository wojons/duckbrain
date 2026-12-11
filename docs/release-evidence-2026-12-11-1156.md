# DuckBrain release-readiness pass 109 — NO CUT; product tree CHANGED, candidate re-bound to 57b6f2d6 (tick duckbrain-releng-2026-12-11-11-45-22)

Lane posture: release-engineering satellite, **verify-only**. No tag, Release object, package publication, image build, service restart, product edit, or row creation/closure was performed. WAVE_BUDGET 2 was unused: no worker was dispatched — every finding maps to an existing owner.

Measurement window: 2026-12-11T11:46Z–11:57Z (UTC; host clock is UTC-05). All times UTC unless marked local.

## Fire ordinal

Ledger family enumerated across ALL shards of `namespaces/releases/event/2026-12/` (0001–0003 + current), wide grep `/releases/duckbrain/`: highest numbered record is **pass 108** (`duckbrain-releng-2026-12-11-09-15-50-pass108` + `/delivery`). One later fire exists: `duckbrain-releng-2026-12-11-11-13-31-readiness` (minted 11:32:55Z) — a read-only sweep that minted **no pass number, no carrier, no board write**, and left the rolling row stale by its own statement. Per the skill's suffix-shape rule that fire does not advance the ordinal. **This fire is pass 109.** The board rolling row `RELEASE-2026-11-09-001` was last rebound at pass 105 (08:18:30Z) and is refreshed here.

## Bindings

| Item | Value |
| --- | --- |
| Authority remote | `origin` https://github.com/wojons/duckbrain.git — forge GitHub, owner `wojons` |
| Default branch | `main` |
| Fetch | `git fetch origin --tags`, exit **0** at 11:46Z |
| Authority tip | `57b6f2d63033f048def6622fa2fde6d12d7d6a65` ("chore(board): tick 2026-12-11-09-01-15 closeout") |
| Product candidate | `57b6f2d6` — **re-bound**; pass 105/108 certified tip `c0f97899` with candidate `4a9e2d66`; the range since contains product behaviour (below) |
| Baseline tag | annotated `v1.1.0` `6def80e0` → peels `b65ba2e4`; remote `ls-remote --tags` agrees. No `v1.2.0` locally or remotely |
| Shared checkout | `/home/kara/duckbrain` HEAD `57b6f2d6` = `origin/main`; dirt is untracked `duckbrain.db`, left untouched |
| Write worktree | `/home/kara/duckbrain-wt-releng-1211c` detached at `57b6f2d6` |
| Mirror remote | `ghgitlab`; `rev-list --left-right --count origin/main...ghgitlab/main` = **260 / 0** — one-sided lag, no divergence |
| Delivery thread | `scheduler projects.deliver` read live at 11:52Z: `duckbrain-releng` → `telegram:-1003310984808:2065` |

## Product delta — second shipped change set of the day

Filtered diff `git diff --name-only 4a9e2d66 57b6f2d6 -- . ':!.coding-hermes' ':!docs' ':!releng' ':!reports' ':!skills'` → **9 paths, rc 0**. Relative to the certified tree (`c0f97899..57b6f2d6` — pass 105/108 measured zero product delta from `4a9e2d66` to `c0f97899`):

| Path | Commit | Class |
| --- | --- | --- |
| `src/storage/corruption.ts` (+), `src/storage/corruption-db009-rewrite.test.ts` (+301), `test-counts.json` | `aa1736dd` `fix(storage): DB-009-R2 content-derived rewrite detection for ctime-inert filesystems` | **shipped behaviour (fix)** |
| `src/cli/human.ts` (+90), `src/cli/limit-space-form-qaduckbrain036.test.ts` (+217), `src/cli/list-keys-prefix-help-qaduckbrain043.test.ts` (+218), `src/cli/cli-flag-parity-001.test.ts` | `3d4bd6b1` `fix(cli): list-keys prefix/help contract (QA-DUCKBRAIN-043) + --limit space-form parsing (QA-DUCKBRAIN-036)` | **shipped behaviour (fix)** |
| `scripts/docs-examples/classifications.json`, `docs/guide/cli-reference.md` | `3d4bd6b1`, `5170c3a5` | docs-class; outside the npm `files` allowlist `["bin/duckbrain.js","claude/","dist/"]` — not shipped |
| `.gitreins/tasks.yaml` | `e730e746` etc. | co-harness bookkeeping |

Remaining range commits are board/gitreins bookkeeping (`57b6f2d6`, `deb9e9a5`, `15ddafea`, `ab49392a`, `711ec9cd`, `1338f3f1`, `0a60c592`, `c0f97899`, `84fa2432`, `2af27107`, `cbb5e3c5`) — per-commit path inspection, not a net-diff claim.

**Semver: minor stands at v1.2.0.** +2 `fix` into an already-unreleased 1.2.0. `breaking_subjects=0`; the helper's single `breaking_footers` hit is again `cfff0085`'s body prose ("BREAKING CHANGE footers, so the standing minor v1.2.0 holds") — a mention in a bookkeeping commit, **rejected** as in pass 102; `bump_rule=major` is that prose artifact. No owner confirmation owed.

## Census (fresh helper run at this tip)

`conventional-commit-census.py b65ba2e4 57b6f2d6` (v1.1.0 peeled .. tip):

- **1,259 non-merge**; **1,331** including merges (`rev-list --count`).
- feat **76**, fix **111**, perf **25** → material 212. chore 384, docs 146, test 49, ci 6, revert 1, style 1 → recognized conventional 799; other_conventional 400; non_conventional 60.
- Delta vs pass 105/108 census (1247/76/109/25): **+12 non-merge, +0 feat, +2 fix** — `aa1736dd` + `3d4bd6b1` plus the day's bookkeeping commits.

## Exact-SHA CI

- **Tip `57b6f2d6`: run `48763387842`, `completed` / `success`**, created 10:24:50Z. Check-runs: `test` (started 10:24:54Z, success), `docker` (10:29:58Z, success); `total_count` 2, both executed.
- `aa1736dd` and `3d4bd6b1` are inside this run's push; the run's `test` job executed the count assert on the landed tree.
- Cohort `gh run list --limit 30`: **27 success / 3 failure / 0 cancelled** — improvement from pass 102's 92/8 window. The 3 reds are the carried FTS-lock / runner-acquisition / count-assert arms already attributed to **INT-CI-106 / QA-DUCKBRAIN-033 / README-19-R4** families; no new unattributed arm.

## GitReins — one degraded PASS on the storage fix; two needs_review-capped FAILs on the CLI fix

Verdicts under `.gitreins/history/2026-12-11/` (filesystem read; the dir is gitignored at `.gitignore:65`):

| Run | Graded commit | Task | passed | class | Note |
| --- | --- | --- | --- | --- | --- |
| `05493e3f` | `aa1736dd` | DB-009-R2 | true | degraded | tier1 PASS, fix_verification **0 findings**; tier2 Coverage ungraded — evaluator z.ai glm-5.3-flash **429 ×3** |
| `9d3fca58` | `3d4bd6b1` | DB-009-R2 | **false** | judged | capped `needs_review` by 1 unhandled unclassified finding ("flagged line content could not be resolved" on `corruption-db009-rewrite.test.ts`) |
| `e40ef9df` | `3d4bd6b1` | QA-DUCKBRAIN-043 | **false** | judged | capped `needs_review`; rationale claims "the supplied patch only mutates `.gitreins/tasks.yaml` … no list-keys change was landed" |
| `f5cbc1ca` | `deb9e9a5` | DF-CLOSURE-EVID-001 | true | degraded | tier2 coverage ungraded (z.ai 429); tier1 PASS, fix_verification 0 findings |

- **No verdict binds the tip:** full-SHA grep `57b6f2d6…` over `.gitreins/history/` → **0 matches (exit 1, measured absence)**.
- `05493e3f` is the first verdict covering the new storage fix — PASS with tier-2 coverage ungraded (provider 429), i.e. **degraded, not clean**.
- The two FAILs share the pass-102 mechanism — **INT-CI-103** ("tier-2 evaluator caps verdicts needs_review on unhandled unclassified findings") — and are **contradicted by mechanical ground truth**:
  - `e40ef9df`'s premise is false on its face: `git show --stat 3d4bd6b1` shows `src/cli/human.ts` **+90** and the two new test files **+217/+218** — the list-keys change IS landed, and the tip CI `test` job ran the suite including those tests green.
  - `9d3fca58`'s unhandled finding (test-counts content resolution) is contradicted by run `48763387842`'s green count assert on the same tree.
- Neither verdict id appears anywhere on the board (`grep 9d3fca58|e40ef9df tasks.jsonl events.jsonl` → 0); the foreman's closeout commit named the INT-CI-103 quirk generally but these two runs are unattributed. **One audit event appended on INT-CI-103 this pass** (event 9173); no duplicate row.
- Consequence for the cut unchanged: the candidate has **no clean exact-SHA verdict**; the newest judged verdicts on the newest product commit are FAILs on self-contradictory rationales.

## Dogfood / QA — carried, still stale

Newest battery remains `qa-20261209T165645Z` (`~/.hermes/qa/evidence/duckbrain/`, no newer directory), `tested_sha bb4cc680`, owner row **RELEASE-2026-11-15-005**. `bb4cc680` predates both shipped commits → candidate coverage **UNVERIFIED** for `57b6f2d6`. Carried cells retained at their measured SHA.

## Publish channel — unchanged, both gates re-measured and still refusing

- Registry credential gate: `gh api .../actions/secrets` → `total_count` **0** (re-measured 11:52Z). Owner type User; no org/environment scope. Owner row **RELEASE-2026-11-15-001** (P1, owner-gated, deferred to 2026-12-15, not due).
- Publish surface: `gh release list` → **v1.0.0 only** (Latest, 2026-09-21T20:05:43Z). `v1.1.0` still tag-only (owner row RELEASE-2026-11-15-003, P3).
- Notes gate re-measured at the tip: `CHANGELOG.md` `## [1.2.0] - 2026-11-03`, preamble still claims *397 commits / 379 non-merge / 28 feat / 35 fix / 4 perf / 67 material* against the measured **1,331 / 1,259 / 76 / 111 / 25 / 212**; `grep -ic 'known issues'` = **0**; last touched `0c0d3e77` (2026-12-03). The extraction would publish a section omitting **both** of today's fixes. Owner row **RELEASE-2026-11-15-002** (P2, worker-executable — still the only cut gate a worker can close).

## Version surfaces and tooling

- `package.json` `.version` = **1.2.0** at the tip (package-lock/README/plugin.json agreement carried from pass 102 — no version surface commit since `0c0d3e77`).
- Release tooling still **workflow-only** (`.github/workflows/release.yml`); no Makefile, no `.goreleaser*`, no `scripts/release*` — standing `tooling_gap` unchanged.

## Deployment and health

- `:3000` listener PID **1542010**, started **2026-12-10 21:44:21 -05 = 2026-12-11T02:44:21Z** — unchanged since pass 102. `dist/bin/duckbrain.js` mtime **2026-12-11T03:47:57Z**, still **63 min after process start**; `aa1736dd`/`3d4bd6b1` post-date both → **the deployed daemon contains neither of today's fixes**. Loaded-build identity remains UNVERIFIED (owner row **RELEASE-2026-12-01-001**; pass 102's audit event already covers this exact state — no new event, the PID is byte-identical).
- `/health` at 11:50:48Z: HTTP **200**, `status: "healthy"`, `embedding.healthy: true`. This flips pass 102's degraded reading back — the flap is now observed in both directions twice; owner row **RELEASE-2026-11-16-002** stays the deploy-gate leg's owner. Reading recorded on the rolling row, no extra event.

## Board census (before this pass's writes)

- `tasks.jsonl`: **703 lines** — 605 complete, 65 pending, 17 in_progress, 16 blocked (sums 703).
- `events.jsonl` max numeric id **9172** (100 legacy string-id events aside) → this pass's audit event takes **9173**.
- Non-terminal `RELEASE-*` rows: 12 (carried count; no new rows filed this pass).

## Blockers holding the cut (publisher gate order)

1. **RELEASE-2026-11-15-001** (P1, owner-gated, deferred 2026-12-15) — gate 3: zero registry credentials; publish step precedes notes and Release creation.
2. **RELEASE-2026-11-15-002** (P2, worker-executable) — gate 4: CHANGELOG ~2.6× stale preamble, zero Known-issues sections, omits both of today's fixes.
3. **Judgement gate** — no exact-SHA verdict binds `57b6f2d6`; newest product commit `3d4bd6b1` carries two needs_review-capped FAILs (`9d3fca58`, `e40ef9df`) contradicted by the tip's green count assert; `aa1736dd` only degraded PASS. Owned by INT-CI-103 / JUDGE-DUCKBRAIN-001 / QA-DUCKBRAIN-028.
4. **RELEASE-2026-11-15-005** (P2) — dogfood battery `bb4cc680` stale vs both shipped commits; coverage UNVERIFIED.
5. **INT-CI-106 / QA-DUCKBRAIN-033 / README-19-R4** — carried arm tallies; cohort now 27/3 in the last 30 runs, no new arm.
6. **RELEASE-2026-11-16-002** (P2) — `/health` flap continues (healthy this reading after pass 102's degraded).
7. **RELEASE-2026-12-01-001** (P2) — daemon PID 1542010 predates both shipped commits; deployed build lacks them.
8. **RELEASE-2026-11-15-003** (P3, owner) — `v1.1.0` tag-only; published surface still v1.0.0.

Authorization is **not** the blocker: RELEASE-2026-10-26-001 records the owner's v1.2.0 authorization (2026-11-11). Gates 3 and 4 refuse mechanically regardless.

## Decision

**NO CUT.** Product tree changed again (two fixes), candidate re-bound to `57b6f2d6`; exact-tip CI is green and the version surfaces agree at 1.2.0, but the registry-credential gate and notes gate refuse mechanically, the judgement gate has no clean exact-SHA verdict on the candidate, and dogfood coverage is UNVERIFIED. The rolling row is rebound and the two unattributed needs_review FAILs are reported on INT-CI-103; no new row and no closure is owed — no gate changed direction in a way a worker can close beyond the notes row.

## Rule fired

`coding-hermes-releng` §evidence: a changed product path voids the carry (pass 105/108's carried verdict is void from `aa1736dd` on) and re-opens every product gate. §verdicts: a needs_review cap raised by an unhandled unclassified finding whose premise the exact-SHA CI and the commit's own diff contradict is an evaluator defect (INT-CI-103) to report on the owning row — never a product finding, never grounds to relax a criterion.

## Planned writes (executed after this artifact)

- Board: rolling row **RELEASE-2026-11-09-001** rebind to pass 109 at `57b6f2d6` (title/note, census 1259/76/111/25, tip CI 48763387842 GREEN, candidate re-bind); one audit event on **INT-CI-103** (runs `9d3fca58` + `e40ef9df`, event 9173).
- Ledger: `/releases/duckbrain/duckbrain-releng-2026-12-11-11-45-22-pass109` + `/delivery` sibling (namespace `releases`, domain `event`), disk-verified.
- Delivery: `telegram:-1003310984808:2065` (scheduler `projects.deliver`, read live 11:52Z).

## Disclosure

- Read-only probes: git reads + one fetch, `gh` reads (runs, check-runs, release list, secrets), one `/health` GET, one conventional census, one contention census, one mirror rev-list, one projects API read.
- Contention preflight (`contention-census.sh`): no runner owning the checkout; newest wave manifest (`duckbrain-foreman-2026-12-11-09-01-15.json`, mtime 05:24:21Z) names no worktree and has closed.
- The shared checkout was read but not written; its untracked `duckbrain.db` left as found. Board and artifact carriers are committed from the detached worktree `/home/kara/duckbrain-wt-releng-1211c` at `57b6f2d6`.
- Evidence for cells not re-measured this pass is labelled carried and bound to its own SHA.
