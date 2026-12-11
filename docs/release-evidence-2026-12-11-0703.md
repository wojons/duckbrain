# DuckBrain release-readiness pass 102 — NO CUT; product tree CHANGED, candidate re-bound to 4a9e2d66 (tick duckbrain-releng-2026-12-11-07-03-49)

Lane posture: release-engineering satellite, **verify-only**. No tag, Release object, package publication, image build, service restart, product edit, or row creation/closure was performed. WAVE_BUDGET 2 was unused: no worker was dispatched — no finding this pass is independently owned work.

Measurement window: 2026-12-11T07:04Z–07:10Z (UTC; host clock is UTC-05). All times UTC unless marked local.

## Bindings

| Item | Value |
| --- | --- |
| Authority remote | `origin` https://github.com/wojons/duckbrain.git — forge GitHub, owner `wojons` |
| Default branch | `main` |
| Fetch | `git fetch --no-tags origin main`, exit **0** at 07:04Z |
| Authority tip | `4a9e2d66fe865ab7bb242a3ce00daea2e80669ed` ("chore(board): S3-HISTORY-PUSH-STALL-001 block closed", committed 2026-12-10T23:58:04 -05 = 2026-12-11T04:58:04Z) |
| Product candidate | `4a9e2d66` — **re-bound**; the previous candidate `f11c4e33` is an ancestor, but the tree is no longer product-identical (see delta below) |
| Baseline tag | annotated `v1.1.0` `6def80e0` → peels `b65ba2e4`; `v1.0.0` `769fe4ed` → peels `f985433d`. Remote `ls-remote --tags` agrees on both names and peds. No `v1.2.0` locally or remotely. |
| Shared checkout | `/home/kara/duckbrain` HEAD `4a9e2d66` — **0 ahead / 0 behind** `origin/main`; dirt is `M .gitreins/tasks.yaml` and untracked `duckbrain.db`, both left untouched |
| Write worktree | `/home/kara/duckbrain-wt-releng-1211b` detached at `4a9e2d66` |
| Mirror remote | `ghgitlab` `main`; `git rev-list --left-right --count origin/main...ghgitlab/main` = **245 / 0** — one-sided lag, no divergence, not pushed by a verify-only pass |

Pass 101 certified `cfff0085` with candidate `f11c4e33`. **Seventeen commits landed since** — for the first time since pass 99 the range contains product behaviour, so the carry is void and every product gate is re-measured here.

## Product delta — this is a real product change, not a carry

Filtered diff `git diff --name-only f11c4e33 4a9e2d66 -- . ':!.coding-hermes' ':!docs' ':!releng' ':!reports' ':!skills'` → **9 paths, rc 0**:

| Path | Commit | Class |
| --- | --- | --- |
| `src/s3/sync.ts` (+268), `src/s3/cli.ts` (+108), `src/s3/sync-prune-remote-s3readamp002.test.ts` (+453), 2 test stubs, `test-counts.json` | `413c5441` `feat(s3): bounded remote prune on s3 sync push (--prune-remote)` | **shipped behaviour (new feature)** |
| `src/cli/human.ts` (+28), `src/cli/cli-flag-parity-001.test.ts` (+54) | `dc0ca727` `fix(cli): forward --namespace on duckbrain squash` | **shipped behaviour (fix)** |
| `src/cli/cli-stdout-dogfood032.test.ts` | `ba324efb`, `d4ebb2c3` — `test(cli)` teardown drain | test-only, no shipped behaviour |
| `.gitreins/tasks.yaml` | `d4ebb2c3` | co-harness bookkeeping |

Per-commit path inspection, not a net diff: `fc80a8b0` is board-only; `f2e234ea` is `test-counts.json`-only. Ship-path oracle: `package.json` `files` allowlist is `["bin/duckbrain.js","claude/","dist/"]`; `src/**` reaches the tarball only through `dist/`, which `release.yml` builds (`pnpm run build:cli`) — so the two `src` commits are ship-relevant and the test commits are not.

**Semver: minor stands at v1.2.0.** +1 `feat` (413c5441) and +2 `fix` into an already-unreleased 1.2.0. No breaking change: `breaking_subjects=0`; the helper's single `breaking_footers` hit is `cfff0085`'s body prose ("BREAKING CHANGE footers, so the standing minor v1.2.0 holds") — a mention, and a bookkeeping commit cannot carry a product break. The helper's printed `bump_rule=major` is that prose artifact and is **rejected**, same as pass 101. No owner confirmation is owed for a major that does not exist.

## Census (fresh helper run at this tip)

`conventional-commit-census.py b65ba2e4 4a9e2d66` (v1.1.0 peeled .. tip):

- **1,245 non-merge** commits; **1,316** including merges (`git rev-list --count`).
- feat **76**, fix **109**, perf **25** → **material 210**. test 49, chore 376, docs 143, ci 5, revert 1, style 1 → recognized conventional **785**; other conventional **400**; non-conventional **60**. Sum 785+400+60 = 1245 ✓.
- Delta vs pass 101 (1,228 / 75 / 107 / 25): **+17 non-merge, +1 feat, +2 fix** — exactly `413c5441` + `dc0ca727` (and `fc80a8b0`'s board-only `fix(board)` subject, which the subject-prefix classifier counts and the path classifier does not).

## Exact-SHA CI

- **Tip `4a9e2d66`: run `48717160271`, `completed` / `success`**, created 04:58:13Z. Check runs: `test` **149754412531** (success, started 04:58:17Z), `docker` **149756667073** (success, 05:03:54Z); `total_count` 2, both executed.
- The `test` job's own steps confirm the count gate executed and passed at this SHA: **"Assert test-counts.json matches live suite" → success**, **"Assert config unchanged after tests" → success**. Neither is skipped.
- `413c5441`: run `48706884194` success, both jobs. `d4ebb2c3`: check-runs 2/2 success.
- **New red, resolved in-range:** run **`48699871252`** on `dc0ca727` (created 02:39:44Z) failed step **"Assert test-counts.json matches live suite"**, `docker` skipped. Cause: `dc0ca727` landed without the manifest sync; `f2e234ea` (`chore(ci): sync test-counts.json to 3110`) repaired it 10 minutes later, and `413c5441` then carried the count to 3121 in-commit. Not a product defect and not a new failing arm — the tip runs the same step green.
- Cohort `gh run list --limit 100` read 07:05Z: **92 success / 8 failure / 0 cancelled**. The eight reds: `48699871252` (the GAP-012 count assert above), `48595333782` (FTS DuckDB lock, README-19-R4), `48583889659` (docker job 0 steps = runner acquisition), and the five carried arm reds `48466755156, 48466544774, 48456968240, 48415309364, 48390904672`. **No new unattributed arm**, so no new attribution row is owed.

## GitReins — three judged FAILs landed on the candidate's product commits

Verdicts under `.gitreins/history/2026-12-11/` (directory mtime, UTC):

| Run | Graded commit | Task | passed | class | Note |
| --- | --- | --- | --- | --- | --- |
| `6d06c0e4` | `dc0ca727` | S3-READ-AMPLIFICATION-001 | true | degraded | tier-2 INCOMPLETE, PROOF ungraded |
| `1e3a5f64` | `413c5441` | S3-READ-AMPLIFICATION-002 | true | degraded | tier-2 INCOMPLETE |
| `7d3bafce` | `413c5441` | S3-READ-AMPLIFICATION-002 | true | degraded | evaluator **429** (z.ai glm-5.3-flash) — ungraded coverage |
| `a28e0884` | `413c5441` | S3-READ-AMPLIFICATION-002 | **false** | judged | "Gate fails: test-counts.json not synced after adding 11 tests" |
| `8c41d2f0` | `ba324efb` | S3-READ-AMPLIFICATION-002 | **false** | judged | needs_review cap |
| `095a1870` | `d4ebb2c3` | S3-READ-AMPLIFICATION-002 | **false** | judged | needs_review cap |

- **No verdict binds the tip:** `grep -rl 4a9e2d66fe865ab7bb242a3ce00daea2e80669ed .gitreins/history/` → exit **1**, **0** matches (`.gitreins/history/` is gitignored at `.gitignore:65`, so this is a filesystem read, not a `git grep` against the index; measured absence).
- The three FAILs share one mechanism: each verdict's tier-2 prose says the work is implemented and the gates are met (`8c41d2f0`: "Feature implemented with passing dedicated tests and safety gates"; `095a1870`: "Task delivers bounded prune with tests and count sync; all gates satisfied"), then `Stage fix_verification` raises exactly one **unhandled unclassified** finding about `test-counts.json` (`a28e0884`: "flagged line content could not be resolved"; `095a1870`: "flagged code still present at test-counts.json:3 — region unchanged") and caps the verdict at `needs_review` → `Overall: FAIL`.
- That claim is **contradicted by the mechanical gate at the tip**: the manifest is `suites 367 / tests 3121` at both `413c5441` and `4a9e2d66`, and run `48717160271`'s assert step passes on those exact bytes. The finding is an evaluator fix-verification defect, not a product defect — and it is already owned by **INT-CI-103** (P1, "tier-2 evaluator FAIL-caps verdicts needs_review on unhandled unclassified findings"). Reported as an audit event on that row; **no duplicate row filed**.
- Consequence for the cut: the candidate has **no clean exact-SHA verdict**, and the newest judged verdict on the newest product commit is a FAIL whose own rationale is self-contradictory. This is an open, unverified judgement gate — not a green one.

## Dogfood / QA — carried battery is now STALE against the candidate

- Newest battery `qa-20261209T165645Z` at `~/.hermes/qa/evidence/duckbrain/`, harness `bunker-qa.sh`, `stage_accounting: complete`, `evidence_rows: 30`, **`tested_sha` `bb4cc680`** (manifest + every row agree).
- `bb4cc680` predates `dc0ca727` (02:35Z) and `413c5441` (03:34Z) by two days, and the range in between now contains two shipped-behaviour commits. Per the release gate, **candidate coverage is UNVERIFIED for the new tree** — the carried cells (`tests` FAIL, `ci-pass` FAIL, `upgrade` FAIL=E404 publish channel, `chaos-resource` FAIL unattributed, `chaos-disconnect`/`ci-act` UNVERIFIED) are retained at their measured SHA and are not a verdict on `4a9e2d66`. Owner row **RELEASE-2026-11-15-005**.

## Publish channel — unchanged, and it still refuses before publication

- `gh api .../actions/secrets` → `total_count` **0**; `environments` → `total_count` **0**; owner type `User`, so no org/environment scope exists to inherit.
- `npm view duckbrain version` → **E404**.
- `gh release list` → **v1.0.0 only** (`isLatest: true`, published 2026-09-21T20:05:43Z, not draft, not prerelease). `v1.1.0` remains a tag with **no Release object**.
- Gate order read from the publisher itself (`.github/workflows/release.yml` at the tip), not inherited: (1) "Verify the tagged commit passed CI on main" → `GITHUB_TOKEN`, **passes** for `4a9e2d66`; (2) "Build CLI for npm package" → `pnpm install --frozen-lockfile` + `pnpm run build:cli`; (3) "Publish package to npm" → needs `secrets.NPM_TOKEN`, and inside it the tag↔`package.json` check (`v1.2.0` ✓) — **REFUSES: no secret in any scope**; (4) "Write release notes from CHANGELOG" → awk-extracts the `## [1.2.0]` block; (5) "Create Release" (immutable, refuses an existing tag's Release).
- Gate 3 is decisive and precedes gate 4. Neither is bypassable by this lane.

## Notes gate — still REFUSED CONTENT, and now also missing the new feature

- `CHANGELOG.md` `[1.2.0]` is still dated **2026-11-03** with its original preamble: *397 commits / 379 non-merge / 28 feat / 35 fix / 4 perf / 67 material* against the measured **1,316 / 1,245 / 76 / 109 / 25 / 210**.
- `grep -ic 'known issues'` = **0** — the mandatory Known-issues section is still absent.
- Last touch `0c0d3e77` (2026-12-03). Consequence: the awk extraction would publish a section that **does not mention `s3 sync push --prune-remote` or `squash --namespace`** — the two product changes the candidate adds. Fresh material for the row's Known-issues/entries scope: **RELEASE-2026-11-15-002** (P2, worker-executable — the only cut gate a worker can close today).

## Version surfaces and release tooling

- Re-read on the tip tree, all agree at **1.2.0**: `package.json` `.version` 1.2.0, `package-lock.json` root **and** `packages[""].version` 1.2.0, README badge `version-1.2.0-blue`, `claude/.claude-plugin/plugin.json` 1.2.0. So the CI banner/version gate and the tag-vs-version rule agree for `v1.2.0`.
- Release tooling is still **workflow-only**: no `Makefile`, no `.goreleaser*`, no `scripts/release*` (recursive inventory). `.github/workflows/{ci,release,perf-baseline,recall-benchmark}.yml`. There is nothing local to dry-run — the script-and-docs convention is unimplemented, which remains the standing `tooling_gap`, not a new finding.
- `dist/` is gitignored (`.gitignore:5`), so the published artifact can only exist after the workflow's build step; a local `npm pack` from a clean worktree would not represent it. Build receipt is therefore the exact-SHA CI job (`docker` success at `4a9e2d66`), not a local build — and no local build was run, to avoid mutating a shared cache and the certifying tree.

## Deployment and health — the daemon is stale again, and /health is degraded

- `:3000` listener is PID **1542010** (`node`), started **2026-12-10 21:44:21 -05 = 2026-12-11T02:44:21Z**. Pass 101 observed PID 1728240 started 18:31:01Z, so the daemon was restarted again between the two fires — an operator action this lane did not perform.
- `dist/bin/duckbrain.js` mtime **2026-12-10 22:47:57 -05 = 2026-12-11T03:47:57Z** — **63 minutes AFTER the process started**. The build on disk therefore post-dates the build the running process loaded, and `413c5441` (03:34:54Z) sits between them: **the deployed daemon does not contain `--prune-remote`**, and the dist it is serving is not the dist on disk.
- 12 commits landed since the process started; 3 touch shipped paths (`ba324efb`, `d4ebb2c3` test-only; `413c5441` product). No loaded-commit field exists anywhere in the daemon surface, so loaded-build identity remains **UNVERIFIED** (RELEASE-2026-12-01-001). Pass 101's "the running daemon now post-dates the tip and build" is **superseded by this measurement** — recorded as an audit event on that row, not as a new row.
- `/health` at **07:08:53Z**: HTTP **200** in 0.0023 s but body **`status: "degraded"`**, `embedding.healthy: false`, provider `openai`, model `qwen/qwen3-embedding-8b`, note *"timeout: the embed probe exceeded its 8000ms health budget (health-probe budget, NOT DUCKBRAIN_EMBEDDING_TIMEOUT_MS)"*, `uptime` 15,871 s, `deadline_exceeded: []`.
- This is the **third flip** of that leg (503-degraded on 2026-12-10, green at pass 101 01:12Z, degraded again now). Pass 101 explicitly declined a recovery verdict on two green reads; this pass confirms the flap is live in both directions. Owner row **RELEASE-2026-11-16-002** stays the deploy-gate leg's owner; its criterion (`HTTP 200` on a provider-coupled endpoint) cannot pass deterministically.

## Board census (before this pass's writes)

- `tasks.jsonl` at the tip: **703 lines / 703 unique ids / 0 duplicates** — 604 complete, 69 pending, 14 in_progress, 16 blocked (sums to 703; +1 row vs pass 101 = the S3-HISTORY-PUSH-STALL row).
- `events.jsonl` max numeric id **9156**, so this pass's appends take 9157+.
- Non-terminal `RELEASE-*` rows: **12**.
- No row was created and no row was closed. Every finding this pass maps to an existing owner, so filing new rows would re-dispatch owned work.

## Blockers holding the cut (publisher gate order)

1. **RELEASE-2026-11-15-001** (P1, owner-gated, deferred to 2026-12-15, not due) — gate 3: zero registry credentials in any applicable scope; the publish step precedes notes and Release creation.
2. **RELEASE-2026-11-15-002** (P2, worker-executable) — gate 4: CHANGELOG preamble ~3× stale, zero Known-issues sections, and it omits both new product changes.
3. **Judgement gate** — no exact-SHA verdict binds `4a9e2d66`; the newest judged verdict on the newest product commit (`a28e0884` on `413c5441`) is FAIL on a rationale the tip CI contradicts. Owned by **INT-CI-103** / **JUDGE-DUCKBRAIN-001** / **QA-DUCKBRAIN-028**.
4. **RELEASE-2026-11-15-005** (P2) — dogfood battery `bb4cc680` now predates the candidate's shipped changes: coverage UNVERIFIED.
5. **INT-CI-106 / QA-DUCKBRAIN-033 / README-19-R4 / RELEASE-2026-11-15-006** — arm tallies: FTS lock, http-mcp, OPS-008 wall-time; every red on a product-identical bookkeeping tree.
6. **RELEASE-2026-11-16-002** (P2) — the `/health` deploy leg is environment-coupled and flapped a third time this pass.
7. **RELEASE-2026-12-01-001** (P2) — deploy provenance UNVERIFIED; the running daemon predates the newest shipped commit and the on-disk dist.
8. **RELEASE-2026-11-15-003** (P3, owner) — `v1.1.0` is tag-only; the published surface is still v1.0.0.

Authorization is **not** the blocker: RELEASE-2026-10-26-001 records the owner's v1.2.0 authorization (2026-11-11), and a minor cut sits within standing releng authority once the gates above are green. Gates 3 and 4 refuse mechanically regardless.

## Decision

**NO CUT.** The product tree changed, so this is a fresh decision rather than a carry: exact-tip CI is green and the version surfaces agree at 1.2.0, but two mechanical gates (registry credential, notes content) refuse, the judgement gate has no clean exact-SHA verdict on the candidate, and the deployment/dogfood evidence no longer matches the tree. No gate changed direction in a way that a worker can close beyond the notes row, so no new row and no closure is owed.

## Rule fired

`coding-hermes-releng` §evidence: a changed product path voids a carried census and re-opens every product gate — "unchanged product paths" is decided by one filtered diff at stated endpoints, and this range's diff is non-empty, so pass 101's carry could not be repeated. Also §verdicts: a FAIL whose own tier-2 prose and the exact-SHA CI control contradict it is an evaluator defect to report on its owning row, never a product finding and never grounds to relax a criterion.

## Planned writes (not performed at artifact-commit time)

- Board: rolling row **RELEASE-2026-11-09-001** rebind to pass 102 at `4a9e2d66` (title/summary/note, census 1245/76/109, tip CI 48717160271, cohort 92/8, new candidate binding).
- Board audit events (one per owning row, no new rows): **RELEASE-2026-12-01-001** (daemon predates `413c5441` and the on-disk dist → deployed build lacks `--prune-remote`), **RELEASE-2026-11-16-002** (`/health` degraded at 07:08:53Z, third flip), **RELEASE-2026-11-15-005** (battery `bb4cc680` stale vs new shipped changes → coverage UNVERIFIED), **RELEASE-2026-11-15-002** (census delta + the two product changes the notes section must carry), **INT-CI-103** (three new needs_review-capped FAILs `a28e0884`/`8c41d2f0`/`095a1870` contradicted by run 48717160271's count assert).
- Ledger: `/releases/duckbrain/duckbrain-releng-2026-12-11-07-03-49-pass102` plus a `/delivery` sibling (namespace `releases`, domain `event`).

## Disclosure

- Read-only probes only: `git` reads and one mirror ref fetch, `gh` reads, `npm view`, one `/health` GET, one conventional census, one contention census, one verdict-table read. No tag, Release, publish, image build, service restart, product-file edit, row creation or closure.
- The `/health` GET hit the live `:3000` daemon; it does not mutate the store, but the daemon's internal counters are not claimed untouched.
- Contention preflight (`contention-census.sh`) found no runner owning the checkout: only long-lived servers holding `cwd=/home/kara/duckbrain` (the probe target), no guard/test/build runner, and the newest wave manifest (`duckbrain-foreman-2026-12-11-03-03-09.json`, base `036bef8b`, mtime 2026-12-10T22:06:49 -05) names no worktree and has closed.
- The shared checkout was read but not written, fast-forwarded, reset or cleaned; its `M .gitreins/tasks.yaml` and untracked `duckbrain.db` are left exactly as found. `M .gitreins/tasks.yaml` is a tracked-file dirt left by the S3 wave, not a co-harness artifact-deadlock ignore case — noted, not repaired, by a verify-only pass.
- Evidence for cells not re-measured this pass is labelled carried and bound to its own SHA.
