# DuckBrain release-readiness pass 101 — NO CUT; carry at candidate f11c4e33 / tip cfff0085 (tick duckbrain-releng-2026-12-11-01-09-23)

Lane posture: release-engineering satellite, **verify-only**. No tag, Release object, package publication, image build, service restart, product edit, or row creation/closure was performed. WAVE_BUDGET 2 was unused: no worker was dispatched.
Measurement window: 2026-12-11T01:10Z–01:20Z (UTC; host clock is UTC-05). All times UTC unless marked local.

## Bindings

| Item | Value |
| --- | --- |
| Authority remote | `origin` https://github.com/wojons/duckbrain.git — forge GitHub, owner `wojons` (`owner.type` = `User`, so no organization scope exists) |
| Default branch | `main` |
| Fetch | `git fetch --no-tags origin main`, exit **0**, 01:10Z |
| Authority tip | `cfff0085a6e5a9127ce630ac3aa718a5d10e299a` ("board: rebind RELEASE-2026-11-09-001 rolling row to pass 100 at tip 215c45f9", committed 2026-12-10T17:37:46Z) |
| Product candidate | `f11c4e33883f83a5eba3640e049f57ee530d7d65` — CARRIED (ancestor of the tip; `git merge-base --is-ancestor` exit 0) |
| Baseline tag | annotated `v1.1.0` object `6def80e0f0ddfbed700819e25e99a08d7e0e58ca` → peels `b65ba2e475c106c815d2baab4291983863616e55`; `v1.0.0` object `769fe4ed` → peels `f985433d`. Remote `ls-remote --tags` agrees on both names/peds. No `v1.2.0` locally or remotely. |
| Shared checkout | `/home/kara/duckbrain` HEAD `8b0c8a1a` — **diverged, 1 ahead / 27 behind** `origin/main`; deliberately NOT fast-forwarded or cleaned by this verify-only pass |
| Write worktree | `/home/kara/duckbrain-wt-releng-1211` detached at `cfff0085` (clean at open) |
| Mirror remote | `ghgitlab` (GitLab `coding-hermes/duckbrain-mirror`) `main` = `21504179`; `git rev-list --left-right --count origin/main...ghgitlab/main` = **228 / 0** — one-sided lag, no divergence; not pushed by a verify-only pass |

### Shared-checkout divergence (new this pass)

The shared checkout carries one commit that is **not on the authority**: `8b0c8a1a6a1df0aa8592fb424b034366c6667aab` "fix(board): remove stale test count from INT-CI-038", committed 2026-12-11T01:03:22Z — six minutes before this tick was minted — touching `.coding-hermes/board/tasks.jsonl` only. It is consistent with a sibling's in-flight board write (the foreman shares this checkout), not with a stale read: pass 100 recorded the shared checkout at `fc7ee492` (0 ahead). A verify-only lane does not push another lane's work, so the commit is **preserved untouched and unpushed**. If it is never pushed, its board edit is invisible to every remote reader; that is the owning lane's call, not this one's.

## Product delta — zero shipped paths

- `git diff --name-only f11c4e33 cfff0085 -- . ':!.coding-hermes' ':!docs' ':!releng' ':!reports' ':!skills'` → **0 paths, rc 0**.
- Exclusion set is ship-safe: `package.json` `files` allowlist is `["bin/duckbrain.js","claude/","dist/"]`, so no excluded path can enter the published tarball or the Docker build context inputs.
- Since pass 99's measured tip `845a4d19`, six commits landed — `fa3333af`…`cfff0085` all board/releng bookkeeping — and **none** touches a shipped path. Verdict is therefore BOUND-VIA-ANCESTOR, not product-identical-by-assumption.
- Consequence: no fresh semver decision is owed by the tree. Standing proposal **minor v1.2.0**; no breaking change, so no major is proposed and no owner confirmation for a bump is owed.

## Census (fresh helper run at this tip)

`conventional-commit-census.py b65ba2e4 cfff0085` (v1.1.0 peeled .. tip):

- **1,228 non-merge** commits; **1,299** including merges (`git rev-list --count`, same range).
- feat **75**, fix **107**, perf **25** (material 207), test 47, chore 365, docs 142, ci 5, revert 1, style 1 → recognized conventional **768**; other conventional **400**; non-conventional 60. Sum check 768+400+60 = 1228 ✓.
- Breaking: subjects **0**; the helper's single `breaking_footers` hit is commit `cfff0085`, whose *body prose* says "BREAKING CHANGE footers, so the standing minor v1.2.0 holds." That is a mention, not a marker — the helper's printed `bump_rule=major` is a mechanical artifact of that match and is **rejected** on both grounds the skill requires: no product path changed in the range, and a breaking marker cannot exist in a bookkeeping commit. Standing bump remains **minor**.
- Delta vs pass 99's endpoint (`845a4d19`, 1,222 non-merge): **+6** — docs +2, chore +1, other-conventional +3, zero movement in feat/fix/perf, exactly the six bookkeeping commits above.
- Basis note: pass 100's rolling-row title states "census 1296/75feat/108fix" measured at `215c45f9` (three commits before this tip). This pass measures 1,299 total / 75 / **107**. The +1 fix in the predecessor's title is not explained by any `fix:` commit in the range and is most likely a different range endpoint or the shared checkout's local-only `fix(board)` commit; the discrepancy is recorded rather than reconciled away, and the numbers above are the helper's output at the stated range.

## Exact-SHA CI

- Workflow run **48606507659** (`CI`, push/main) on `cfff0085` — `completed` / `success`, created 2026-12-10T17:37:51Z.
- Check runs on the same SHA: `test` **149366804768** (success, started 17:37:55Z) and `docker` **149370067596** (success, started 17:42:25Z). `total_count` = 2, both executed.
- Cohort `gh run list --limit 100` read 01:12Z: **91 success / 9 failure** (pass 99 read 92/8 at 16:33Z; the window slid, it did not improve). The nine failing ids are all previously read: `48595333782` (FTS DuckDB lock, README-19-R4, event 9143), `48583889659` (docker job 0 steps = runner acquisition, infra), and the seven carried arm reds `48466755156, 48466544774, 48456968240, 48415309364, 48390904672, 48313291696, 48309245537`. **No new failing arm, no flaky↔deterministic flip**, so no new attribution event is owed; the totals are a window-size change, not a regression.
- Carrier-vs-product separation: the only red touching a recent tip-adjacent commit is the FTS lock on `9bff0d8a` (a pass-99 bookkeeping carrier), already owned by README-19-R4 / INT-CI-106. Product bytes are identical across every red in the window.

## GitReins

- No verdict binds the tip: `git grep -l cfff0085a6e5a9127ce630ac3aa718a5d10e299a refs/gitreins/history` → rc **1**, **0** paths, over a ref holding **2,892** history files (measured absence, not a missing ref).
- Candidate verdict carried: `.gitreins/history/2026-12-09/3ac6d2bc/verdict.json` grades commit `f11c4e33…` for task DBR-004 — `passed: false`, `pass_class: judged`, tier 1 PASS, tier 2 FAIL with ungraded/not-verifiable coverage. Task-scoped, coverage-class; it blocks the cut and is not a release-wide judge. Newest history directory is still `2026-12-09/3ac6d2bc` — no new judgement landed.

## Dogfood / QA — carried, not re-measured

Carried verbatim from pass 99 (no re-run this pass): battery `qa-20261209T165645Z` at `~/.hermes/qa/evidence/duckbrain/`, harness `bunker-qa.sh`, `tested_sha` `bb4cc680` (candidate descendant, 0 shipped-path delta → candidate-bound). Cells: `tests` FAIL, `ci-pass` FAIL, `upgrade` FAIL (npm E404 = publish channel), `chaos-resource` FAIL (UNATTRIBUTED); `chaos-disconnect` and `ci-act` UNVERIFIED. Owner row **RELEASE-2026-11-15-005**. Label: carried, not fresh.

## Publish channel — unchanged, and it still refuses before publication

- `gh api repos/wojons/duckbrain/actions/secrets` → `total_count` **0**; `environments` → `total_count` **0**; owner type `User`.
- `npm view duckbrain version` → **E404**.
- `gh release list` → **v1.0.0 only** (`isLatest: true`, published 2026-09-21T20:05:43Z, not draft, not prerelease). `v1.1.0` remains a tag with **no Release object**.
- `.github/workflows/release.yml` publishes to the registry **before** notes extraction and Release creation, so a tag pushed at this tip would fail after the tag is public. Owner-gated: **RELEASE-2026-11-15-001** (P1, deferred to 2026-12-15, not due).

## Version surfaces and release tooling

- Version surfaces re-read on the tip tree agree: `package.json` 1.2.0, `package-lock.json` 1.2.0 (root and `packages[""]`), README badge `version-1.2.0-blue`, so `ci.yml`'s banner grep and the tag-vs-version rule agree for `v1.2.0`. `claude/.claude-plugin/plugin.json` and the two CLI banners were **not** re-read this pass; their 1.2.0 reading is carried from pass 84 and audited by pass 92's event 9134.
- `CHANGELOG.md` `[1.2.0]` still opens with the 2026-11-03 preamble (397 commits / 379 non-merge / 28 feat / 35 fix / 4 perf / 67 material) against the measured 1,299 / 1,228 / 75 / 107 / 25 / 207, and `grep -ic 'known issues'` = **0**. Gate 4 remains **REFUSED CONTENT** (RELEASE-2026-11-15-002 — the only gate a worker can close). Last CHANGELOG touch is `0c0d3e77`, 2026-12-03.
- Release tooling is still workflow-only: no `Makefile`, no `.goreleaser*`, no `scripts/release*`; `.github/workflows/{ci,release,perf-baseline,recall-benchmark}.yml`. Nothing local to dry-run, so the cut path remains `gh release create` behind the credential gate — the standing `tooling_gap`, not a new finding.

## Deployment and health

- `:3000` listener is now PID **1728240**, `node bin/duckbrain.js http --port 3000 --bind-all --auth=apikey --rate-limit 1500 --unix-socket=/tmp/duckbrain.sock …`, started **2026-12-10T18:31:01Z** (local 13:31:01). Pass 99 observed PID 2359303 started 13:47:37Z, so the daemon was restarted again between the two fires — an operator action this lane did not perform.
- `dist/bin/duckbrain.js` mtime **2026-12-09T13:07:24Z**, i.e. the process start post-dates both the build and the current tip commit (17:37:46Z). **Zero** commits have landed since the process started (`git log --since=2026-12-10T18:31:01Z origin/main` → 0). The pass-84 finding "daemon predates 13 shipped product commits" is therefore **no longer true of the running process**; what remains true is that no loaded-commit field exists, so loaded-build identity is UNVERIFIED (RELEASE-2026-12-01-001).
- `/health` at 2026-12-11T01:12Z: **HTTP 200** in 0.0041 s, `status: healthy`, `uptime` 24,056 s, embedding provider `openai` `qwen/qwen3-embedding-8b` `healthy: true`, `deadline_exceeded: []`. The leg flapped earlier on 2026-12-10 (503 degraded, embedding probe over its 8 s budget); the flap owner stays **RELEASE-2026-11-16-002** and this is its second consecutive green observation, not a recovery verdict.

## Gate order for the cut (read from the publisher, not from prior passes)

1. Exact-SHA CI green on the tagged commit — **PASSES** (run 48606507659 on `cfff0085`, both jobs executed).
2. Tag name vs `package.json` version — **PASSES** for `v1.2.0`.
3. Registry publish credential — **REFUSES** (0 secrets in every applicable scope; the publish step precedes notes and Release creation).
4. Notes body — **REFUSED CONTENT** (stale preamble, zero Known-issues sections).

Gate 3 is decisive and precedes gate 4. Neither is bypassable by this lane.

## Board census (before this pass's writes)

- `tasks.jsonl` at the tip: **702 lines / 702 unique ids / 0 duplicates** — 602 complete, 69 pending, 15 in_progress, 16 blocked (sums to 702; +1 row vs pass 99 = pass 100's RELEASE-2026-12-10-001).
- `events.jsonl` max numeric id **9148** (pass 100's rolling-row rebind), so this pass's appends take 9149+.
- Non-terminal RELEASE-* rows: 16 (unchanged in class). No row was created or closed by this lane; the only planned board write is the rolling row's rebind and one audit event on the deploy-freshness row.

## Blockers holding the cut (gate order)

1. **RELEASE-2026-11-15-001** (P1, owner-gated, deferred to 2026-12-15) — no registry credential in any applicable scope; gate 3 refuses before anything publishes.
2. **RELEASE-2026-11-15-002** (P2, worker-executable) — CHANGELOG preamble ~3× stale, zero Known-issues sections; the only gate a worker can close today.
3. **RELEASE-2026-11-15-005** (P2) — candidate-bound dogfood battery red on 4 cells (carried).
4. **INT-CI-106 / QA-DUCKBRAIN-033 / README-19-R4 / RELEASE-2026-11-15-006** — arm tallies: FTS lock 5F, http-mcp, OPS-008 wall-time; every red on a product-identical bookkeeping tree.
5. **RELEASE-2026-11-15-003** (P3, owner) — `v1.1.0` tag with no Release object; published surface is still v1.0.0.
6. **RELEASE-2026-12-01-001** (P2) — deploy provenance unverified (no loaded-commit field); the specific staleness claim is superseded by the 18:31Z restart, recorded as an audit event this pass.
7. **RELEASE-2026-12-09-001 / RELEASE-2026-12-10-001** (P3/P2) — lane admission churn and the stale-live-board mechanism; this pass is the **first fire of 2026-12-11** per the ledger family (pass 100 was the last key of 2026-12-10), and it ran entirely from a detached worktree at the authority tip rather than the stale shared board path.

Authorization is **not** the blocker: RELEASE-2026-10-26-001 records the owner's v1.2.0 authorization (2026-11-11) and a minor cut sits within standing releng authority once the gates above are green.

## Decision

**NO CUT.** Product tree unchanged at the certified candidate; exact-tip CI green; the mechanical gates (registry credential, notes content) and the carried QA/arm evidence hold the cut. Nothing this pass changed a gate's direction, so no new row and no closure is owed.

## Rule fired

`coding-hermes-releng` §Evidence: a helper's mechanical `bump_rule` does not decide semver — a bookkeeping commit whose body *mentions* a breaking footer must not be read as a major. Also §readiness: "unchanged product paths" is decided by one filtered diff at the stated endpoints with a ship-safe exclusion set, not by a subject-prefix tally.

## Planned writes (not performed at artifact-commit time)

- Board: rolling row `RELEASE-2026-11-09-001` rebind to pass 101 at `cfff0085` (census 1,228/1,299, tip CI 48606507659, cohort 91/9, new pinned worktree path, divergence note) plus one audit event on `RELEASE-2026-12-01-001` recording that the running daemon now post-dates the tip and build (provenance still UNVERIFIED).
- Ledger: `/releases/duckbrain/duckbrain-releng-2026-12-11-01-09-23-pass101` plus a `/delivery` sibling.

## Disclosure

- Read-only probes only: `git` reads and one mirror ref fetch, `gh` reads, `npm view`, one `/health` GET, one census and one contention-census run. No tag, Release, publish, image build, service restart, product-file edit, row creation or closure.
- The `/health` GET hit the live `:3000` daemon; it does not mutate the store, but the daemon's internal counters are not claimed untouched.
- The shared checkout was read but not written, fast-forwarded, reset or cleaned; its untracked `duckbrain.db` and its unpushed `8b0c8a1a` are left exactly as found.
