# DuckBrain release readiness — NO CUT (pass 99)

Measured by tick `duckbrain-releng-2026-12-10-16-27-17` (release-engineering satellite, verify-only).
Observation window: 2026-12-10 16:27Z–16:36Z. All times UTC unless stated.

Lane posture: verify-only. No tag, no release object, no build artifact, no service mutation, no
product edit was made. Wave budget 2 was unused: no worker was dispatched.

## Bindings

| Item | Value |
| --- | --- |
| Authority remote | `origin` https://github.com/wojons/duckbrain.git (forge: GitHub, owner `wojons`) |
| Default branch | `main` (from `git ls-remote --symref origin HEAD`) |
| Fetch | branch-only `git fetch --no-tags origin main`, exit 0 at 16:29Z |
| Authority tip | `845a4d1999165df42d68a34605c1faa18c6f5a37` |
| Product candidate | `f11c4e33883f83a5eba3640e049f57ee530d7d65` |
| Shared checkout | `/home/kara/duckbrain` HEAD `fc7ee492`, 0 ahead / 21 behind; deliberately NOT fast-forwarded (verify-only) |
| Write worktree | `/home/kara/duckbrain-wt-releng-1210` detached at `845a4d19` (clean) |
| Baseline tag | annotated `v1.1.0` object `6def80e0f0ddfbed700819e25e99a08d7e0e58ca` peels to `b65ba2e475c106c815d2baab4291983863616e55`; `merge-base --is-ancestor` against `origin/main` exit 0 |
| Mirror remote | `ghgitlab` (GitLab `coding-hermes/duckbrain-mirror`), one-sided lag behind origin; not pushed by a verify-only pass |

Product-path delta `f11c4e33..845a4d19` with the lane's own evidence paths excluded (`releng`,
`.coding-hermes`, `reports`, `docs/release-readiness`, `docs/release-evidence-*`, `docs/evidence`)
returns ZERO paths. The raw unfiltered delta is 42 paths: board files, wave manifests, and release or operational evidence documents. `package.json` `files` allowlist is `bin/duckbrain.js`, `claude/`, `dist/` — no excluded
path can enter the published tarball, so the exclusion set is ship-safe and the verdict is
BOUND-VIA-ANCESTOR rather than product-identical-by-assumption.

## Census (fresh, this pass)

`conventional-commit-census.py` over `b65ba2e4..845a4d19`:

- 1222 non-merge commits; 1293 including merges (`git rev-list --count`, same range)
- feat 75, fix 107, perf 25, breaking subjects 0, breaking footers 0
- chore 364, docs 140, test 47, ci 5, revert 1, style 1
- recognized conventional 765 + other conventional 397 + non-conventional 60 = 1222 (sum_check reconciles)
- helper `bump_rule=minor`; product-path inspection does not contradict it → **v1.2.0 proposal**

The count is unchanged from the pass-98 reading at this same tip, as expected: no product commit
has landed since `f11c4e33`.

## Exact-tip CI

- Workflow run `48584245135` (`CI`, push/main) on `845a4d19` — completed, success, created 15:45:04Z.
- Check runs on the same SHA: `test` `149286082664` (success, started 15:45:08Z),
  `docker` `149289525479` (success, started 15:51:01Z). Both jobs executed their steps.
- Later carrier CI: run `48595333782` on bookkeeping commit `9bff0d8a159379425e7ff685a0848aa47cb97152` failed the Run tests step: `src/search/concurrent-search-readme19r4.test.ts` encountered a DuckDB FTS lock; 1 test file failed and 365 passed. This is the existing README-19-R4 issue, not a newly attributed product change. Run `48595177047` on `57983303972c18b972342d77cc9bb9ccd25566c7` was still running when checked.
- Cohort, last 100 runs at 16:33Z: 92 success, 8 failure. Only the newest failure was re-read this
  pass — `48583889659` on `fa3333af`: `test` job success with 27 steps, `docker` job failure with
  **0 steps**, i.e. runner acquisition never started the job. That is an infrastructure red on a
  product-identical bookkeeping tree, not a product signal; the seven older failures are carried
  from prior passes (INT-CI-106, QA-DUCKBRAIN-033, README-19-R4, RELEASE-2026-11-15-006) and were
  not re-read this pass.

## Release surface and gates

- Forge Release objects: `v1.0.0` only (Latest, published 2026-09-21T20:05:43Z). The `v1.1.0` tag
  exists on origin with NO Release object — owned by RELEASE-2026-11-15-003 (P3, owner backfill).
- Registry: `npm view duckbrain version` answers E404 for the current package lookup. Historical publication is unverified. First publication to a new channel requires explicit owner approval.
- Actions credentials: repository secrets `total_count` 0, environments `total_count` 0. Organization secrets and other credential mechanisms are unverified. The workflow requires `NPM_TOKEN`; its availability and any actual publish failure are unverified.
- Repository publisher is a single tag-triggered workflow, `.github/workflows/release.yml`, with no
  dry-run mode. Cited, never invoked from this verify-only pass. Its step order is: (1) verify the
  tagged commit's green push-to-main run, (2) build the CLI, (3) registry publish guarded on
  tag==package.json version, (4) extract the CHANGELOG section into notes, (5) create the Release
  object with `--verify-tag`. Because step 3 precedes steps 4–5, the registry credential gate is
  a pre-tag gate: failure there would leave a tag without a Release object. The outcome is unverified.
- Version surfaces: `package.json` 1.2.0, `package-lock.json` 1.2.0 (root + `packages[""]`), README
  badge 1.2.0. CHANGELOG `[1.2.0]` preamble states 397 total, 379 non-merge, 28 feat,
  35 fix, and 4 perf against the measured 1293 total, 1222 non-merge, 75 feat, 107 fix, and 25 perf; it lacks a `## Known issues` section
  (RELEASE-2026-11-15-002, worker-executable).

## Verdicts and QA

- GitReins: `.gitreins/history/2026-12-09/3ac6d2bc/verdict.json` grades commit
  `f11c4e33883f83a5eba3640e049f57ee530d7d65` (the candidate) for task DBR-004 — `passed` false,
  `pass_class` judged, stage tier1 PASS, stage tier2 FAIL with coverage not verifiable. This is a
  task-scoped verdict, not a release-wide judge.
- Dogfood/QA: carried from the pass-98 reading, not re-run this pass. Battery
  `qa-20261209T165645Z` tested `bb4cc680`, a descendant of the candidate with a zero product-path
  delta; four cells FAIL and two UNVERIFIED. Owner RELEASE-2026-11-15-005.

## Deployment and health

- Running daemon PID 2359303, started 2026-12-10 08:47:37 -0500 (13:47:37Z), cwd
  `/home/kara/duckbrain`, serving `bin/duckbrain.js http --port 3000 --bind-all --auth=apikey`.
- Loaded build: `dist/bin/duckbrain.js` mtime 2026-12-09 08:07:24 -0500 (13:07:24Z). The process
  start post-dates the build, which is consistent with a fresh load but does not prove loaded-build
  identity — provenance remains UNVERIFIED (RELEASE-2026-12-01-001).
- `/health` at 16:30:57Z: HTTP 200, `status` healthy, embedding provider `openai`
  `qwen/qwen3-embedding-8b` healthy, uptime 9799s, `deadline_exceeded` empty.
- The 16:08Z fire of this lane recorded 503 degraded twice with an embedding probe exceeding 8s.
  The leg has returned different statuses; loaded-build identity across observations is unverified. RELEASE-2026-11-16-002 owns the issue.

## Repair landed this pass

The rolling row RELEASE-2026-11-09-001 carried a stale structured binding: its `detail` was still
pass 96 (`measured_tip` 65ca4685, tip run 48545629716, artifact `docs/release-evidence-2026-12-10-1250.md`)
while its title already named pass 97. Pass 97, pass 98 and the 16:08Z fire each reported the
handoff as incomplete and none repaired it. Pass 99 attempted a rebind at tip 845a4d19; its initial carrier contained overstatements corrected in this revision. The 16:08Z fire did have a readiness ledger key.

## Decision

**NO CUT.** The product tree is unchanged at the certified candidate, so no census or gate is
re-decided; exact-tip CI is green. What holds the cut is mechanical and ordered by the publisher's
own step sequence:

1. gate 3 — registry credential (RELEASE-2026-11-15-001, owner-gated, deferred): UNVERIFIED; the workflow requires NPM_TOKEN, and failure after tag push would leave an orphan tag.
2. gate 4 — notes content (RELEASE-2026-11-15-002): stale CHANGELOG counts, no Known issues section.
3. dogfood at the candidate (RELEASE-2026-11-15-005): 4 FAIL / 2 UNVERIFIED.
4. CI tallies on product-identical trees (INT-CI-106, QA-DUCKBRAIN-033, README-19-R4,
   RELEASE-2026-11-15-006).
5. `v1.1.0` Release backfill (RELEASE-2026-11-15-003, owner).
6. deployed-binary freshness (RELEASE-2026-12-01-001) and the health leg (RELEASE-2026-11-16-002).
7. lane admission churn (RELEASE-2026-12-09-001).

Authorization is NOT the blocker: RELEASE-2026-10-26-001 records the owner's v1.2.0 authorization
(2026-11-11), and a minor cut is within standing releng authority once the gates above are green.
No new row was filed: every observation this pass has an existing owner.
