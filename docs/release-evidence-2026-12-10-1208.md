# DuckBrain release readiness sweep — pass 95

Measured by tick `duckbrain-releng-2026-12-10-12-04-47` (verify-only releng satellite).
Measurement window: 2026-12-10T12:04Z – 12:12Z (UTC; `date -u` at probe start 12:07:05Z).

Target: `wojons/duckbrain` (PUBLIC), release-authority remote `origin`
(`https://github.com/wojons/duckbrain.git`), branch `main` (remote default-branch symref not rechecked in this pass). Lane workdir is the stand-in
`/home/kara/.hermes/stand-in/releng-lane/duckbrain`, whose `.coding-hermes/board`
symlink resolves to `/home/kara/duckbrain/.coding-hermes/board`. All git and script
commands ran against the resolved product root.

## Bindings

| Binding | Value |
|---|---|
| Measured tip (authority) | `7e39e40e06b79bca2fd09834bb96aa71250af6ea` |
| Tip commit time | 2026-12-10 11:31:24Z |
| Certified candidate | `f11c4e33883f83a5eba3640e049f57ee530d7d65` (carried) |
| Shared checkout HEAD | `fc7ee49237f0878f78e993384a293ae94a472937` (0 ahead / 9 behind; NOT advanced) |
| Candidate-bound verdict | `.gitreins/history/2026-12-09/3ac6d2bc` (DBR-004) |
| Prior pass | 94, tick `duckbrain-releng-2026-12-10-10-59-03`, same family |
| Evidence carrier | this file, committed from a detached worktree at the fetched tip |

Fetch: `git -C /home/kara/duckbrain fetch --no-tags origin main` exited 0; tip unchanged
across the pass (re-read at 12:12Z). The shared checkout lags the authority and was not
fast-forwarded by this verify-only pass; every read of the committed board and product
tree came from the detached worktree `/home/kara/duckbrain-wt-releng-1210` at `7e39e40e`.

## Decision

**NO CUT.** Authorization is not the blocker: `RELEASE-2026-10-26-001` records the
owner's v1.2.0 minor-cut authority (owner-granted 2026-11-11), and a minor cut needs no
further inscription. The cut is withheld on gates 3 and 4, which both refuse before any
tag could exist — see "Gates in the repository's own order".

## Candidate carry

Product tree is byte-identical to the certified candidate.

- Filtered shipped-path diff `f11c4e33..7e39e40e` over `.coding-hermes`, `docs`,
  `releng`, `reports`, `skills`: **0 paths**, exit 0.
- Unfiltered diff: 39 paths, all inside those trees (board JSONL, `.coding-hermes/waves`,
  `docs/release-evidence-*`, `docs/evidence/`).
- `package.json` `files` allowlist (`bin/duckbrain.js`, `claude/`, `dist/`) is unchanged,
  so no path in the range can enter a published tarball.

Verdict is therefore **carried, not re-decided** at a measured tip of `7e39e40e`.

## Census (re-derived at this tip)

Helper: `coding-hermes-releng/scripts/conventional-commit-census.py`, base = peeled
`v1.1.0` (`b65ba2e475c106c815d2baab4291983863616e55`), tip = `7e39e40e`.

- Range total (with merges): 1281 commits; non-merge: **1210** (sum check 1210 = 1210).
- feat 75, fix 107, perf 25 (material 207); chore 358, docs 135, test 47, ci 5,
  revert 1, style 1; recognized conventional 754; other conventional 396
  (board 318, dogfood 22, ops 14, releng 10, evidence 7, qa 7, tables 5, pm 5);
  non-conventional 60.
- Breaking subjects 0, BREAKING CHANGE footers 0.
- Bump: **minor → v1.2.0** (unchanged; `package.json` already 1.2.0). No major proposed.

**Record-integrity correction (pass 94).** Pass 94's row title carried `census 1204`,
which is pass 86's count measured at `7aea6e2b`; at pass 94's own measured tip
`a11d2eda` the non-merge count is **1209**, and at this tip it is **1210**. The +1 is the
pass-94 publication commit `7e39e40e` (board carrier only). feat/fix/perf are unmoved
across the three endpoints (75 / 107 / 25), so the standing minor proposal is unaffected.

## Gates in the repository's own order

Read from `.github/workflows/release.yml`; the repository ships no other release tooling
(no `Makefile` release target, no GoReleaser config, no `scripts/release*`), so the
tag-triggered workflow is the whole publish surface and there is no local dry-run to probe.

| # | Gate | State | Receipt |
|---|---|---|---|
| 1 | Tagged commit carries a green push-to-main CI run | PASS | run `48536265850` at `7e39e40e` (push/main, completed success); check-runs test `149116310808` and docker `149119794810`, both completed/success |
| 2 | Tag name equals `v<package.json version>` | PASS | `v1.2.0` vs `package.json` 1.2.0 |
| 3 | npm publish credential (`secrets.NPM_TOKEN`) | **REFUSES** | `actions/secrets` total_count **0**; `environments` total_count **0**; owner is a User so no organization scope exists; prior pass reported a registry 404 for this name; not rechecked here (`RELEASE-2026-11-15-001`, owner-gated, deferred to 2026-12-15) |
| 4 | Release-notes body from the CHANGELOG section | **REFUSED CONTENT** | `[1.2.0]` preamble still states 397 commits / 379 non-merge / 28 feat / 35 fix / 4 perf / 67 material against the measured 1210 / 75 / 107 / 25 / 207; `grep -c -i 'known issues' CHANGELOG.md` = **0** (`RELEASE-2026-11-15-002`, worker-executable) |

Gate 3 is decisive and it fires *before* the notes step and before Release creation:
the workflow publishes first, so a v1.2.0 tag today would put a public tag on the remote
and then die at the publish step, orphaning it exactly as `v1.1.0` is orphaned.

Gate 4 is the only cut gate a worker can close today, and it needs two things the
prep still lacks: refreshed numeric preamble at the cut commit, and a mandatory
`## Known issues` section. Material for that section is listed below.

## Version surfaces

- `package.json` → 1.2.0; `package-lock.json` root and packages-root → 1.2.0.
- `node bin/duckbrain.js --version` → `duckbrain v1.2.0` (measured live at 12:10Z).
- README badge and `claude` plugin manifest → 1.2.0 (measured in pass 94, carried here;
  no shipped path changed since).

## Release surface

- Release objects: `v1.0.0` **only** (`Latest`, published 2026-09-21T20:05:43Z, 0 assets).
- Tags on the authority remote: `v1.0.0` → object `769fe4ed`, peels `f985433d`;
  `v1.1.0` → object `6def80e0`, peels `b65ba2e4`.
- `v1.1.0` remains **tag-only with no Release object** (`RELEASE-2026-11-15-003` open).
- No `v1.2.0` tag or Release exists locally or remotely. No tag was created, moved or
  deleted by this pass.

## GitReins

- No verdict binds the measured tip: full-40-hex grep for `7e39e40e…` over
  `refs/gitreins/history` returned no paths (exit 1 = no match, not an execution error).
- Candidate judgment, carried: `.gitreins/history/2026-12-09/3ac6d2bc`, `commit` field
  equals `f11c4e33`, `pass_class` = judged, tier1 PASS (secrets clean, 366 files /
  3108 tests), tier2 FAIL with items 1 PASS / 2 NOT_VERIFIABLE, overall `passed` false.
  This is **coverage-class, not a clean pass**: ungraded criteria block the cut without
  an explicit override.

## Dogfood / QA battery (carried, not re-measured)

- Newest candidate-bound battery: `qa-20261209T165645Z`, `tested_sha`
  `bb4cc680431b83682bd2cd59a940906ba56e1ae2` (descendant of the candidate with a
  0-path product delta), RED on tests / ci-pass / upgrade / chaos-resource, with
  chaos-disconnect and ci-act UNVERIFIED. Tracked by `RELEASE-2026-11-15-005`,
  `DB-009-R2`, `QA-DUCKBRAIN-054`.
- A fresh recursive locate has exceeded its budget on two prior passes and the
  repository evidence tree holds no 2026-12-09 battery directory, so the battery path
  remains a **bounded-probe gap**: recorded as carried evidence, not as a fresh
  measurement.

## Deployed surface

- Listener: pid `176825`, started 2026-12-07T10:39:40Z, cwd `/home/kara/duckbrain`,
  argv `node bin/duckbrain.js http --port 3000 …`.
- Artifact on disk is **current**: `dist/bin/duckbrain.js` mtime 2026-12-09T13:07:24Z and
  zero files under `src/` or `bin/` are newer than it.
- The **process** is the stale layer: 12 product-path commits (src, bin,
  `packages/claude`, `package.json`) landed after the 2026-12-07T10:39:40Z start.
  `RELEASE-2026-12-01-001` keeps this open; the restart is an operator action and was
  not performed by this verify-only lane.
- `/health` at 2026-12-10T12:08:15Z: HTTP 200, status `healthy`, uptime 264514 s,
  embedding `healthy: true` on `qwen/qwen3-embedding-8b`, `keys_error` null,
  `deadline_exceeded` []. This is a **change from pass 94's 503** (11:07:59Z). The
  intermittent embedding-probe coupling is already recorded in both directions
  (pass 76 saw 503 then 3×200; pass 86 filed audit event 9129 on the flip to 503), so
  no new audit event is owed for a reading that moved back to green.

## CI stability

- 40-run window (read 12:09Z): **37 success / 3 failure**. Failing run ids:
  `48466755156` @ `e39d3e5d`, `48466544774` @ `91757bbb`, `48456968240` @ `4266d4b7`.
- Prior passes attributed these three runs to the FTS lock (two) and OPS-008 pooled
  wall-time (one). This pass did not independently re-read their logs. The http-mcp
  teardown arm was reported in the broader historical cohort, not in these three runs.
- Attempt-level note carried from pass 94: run `48520450731` passed on **attempt 2**;
  attempt 1 failed "Run tests" on the same FTS lock arm. A release workflow that reads
  only the run conclusion would accept a tree whose first attempt was red. Owned by
  `INT-CI-106` / `RELEASE-2026-11-15-006`.

## Mirror

`ghgitlab` (`gitlab.readydedis.com:coding-hermes/duckbrain-mirror`): **0 ahead / 210
behind** the authority tip (`rev-list --left-right --count 7e39e40e...ghgitlab/main`).
One-sided manual-sync lag, no divergence, nothing to reconcile. Not pushed by a
verify-only pass.

## Board census (before writes)

Read from the detached worktree at the authority tip:

- `tasks.jsonl`: **701 lines / 701 unique ids / 0 duplicate ids**.
- Status: 602 complete, 68 pending, 15 in_progress, 16 blocked.
- `boardctl list --json` projects 700 rows: it omits the `GITREINS-JUDGE` fixture row
  (verified by id-set diff, not by assuming a loss). 601 complete + that fixture = 602.
- Nonterminal `RELEASE-*` rows: 11.
- `events.jsonl` max numeric id **9135**.

## Material for the mandatory `## Known issues` section

The notes artifact that gate 4 consumes owes a Known-issues section sourced from
measured open findings. Open rows that carry user-visible behaviour right now:

- Publish channel has no credential, so neither registry install nor a Release object can
  be produced (`RELEASE-2026-11-15-001`).
- `v1.1.0` ships a tag with no Release object or assets (`RELEASE-2026-11-15-003`).
- The deployed daemon serves a build that predates 12 product commits
  (`RELEASE-2026-12-01-001`).
- CI carries three intermittent product-identical arms: FTS lock under concurrent search
  (`INT-CI-106`), http-mcp teardown ENOTEMPTY (`INT-CI-105`), OPS-008 pooled wall-time.
- Clean-machine battery is red on tests / ci-pass / upgrade / chaos-resource, including
  the DB-009 ctime-detector portability finding (`DB-009-R2`) and the QA-harness
  ANSI-count parser gap (`QA-DUCKBRAIN-054`).
- `/health` embedding probe is intermittently over its 8000 ms budget
  (`RELEASE-2026-11-16-002`).

## Mutations performed

Evidence artifact and board carrier commits only (this file, then the rolling row
`RELEASE-2026-11-09-001` bindings). No tag created or moved. No Release object created.
No package publish. No image build or push. No service restart. No product file touched.
No board row created, closed or deleted. `WAVE_BUDGET 2` unused — this lane is verify-only
and dispatched no workers.
