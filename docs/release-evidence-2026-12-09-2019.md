# DuckBrain release-readiness pass 68 — NO CUT; carry at candidate f11c4e33, tip f550c97e (tick duckbrain-releng-2026-12-09-20-19-50)

Decision: **NO CUT**. Verify-only lane: no tag, Release object, package publication, image build/push, or service action was performed. Measurements 20:20Z–20:27Z on 2026-12-09.

## Bindings

- Lens: release-readiness/cut-decision pass, not a delivery. Carrier sequence: this artifact first, board carrier second, ledger record third, delivery last. This document claims phase 1 only.
- Authority: `wojons/duckbrain`, `origin/main`; measured tip `f550c97e493a574f47d79f7f702fa1d9d958d1aa` (HEAD == `origin/main` == local `main`; `git fetch --no-tags origin main` exited 0 with no advance; `git status --porcelain --branch` reads `## main...origin/main` with no dirty paths).
- Product candidate: `f11c4e33883f83a5eba3640e049f57ee530d7d65` — CARRIED (bound at pass 47's correction; `git merge-base --is-ancestor` exits 0 against this tip; zero product-path movement since).
- Baseline tag: `v1.1.0`, peeled `b65ba2e475c106c815d2baab4291983863616e55` (annotated object `6def80e0f0ddfbed700819e25e99a08d7e0e58ca`); local peels == remote peels (`git ls-remote --tags origin` pairs `769fe4ed`→`f985433d`, `6def80e0`→`b65ba2e4`). Both tags are ancestors of `origin/main`; no `v1.2.0` exists locally or remotely.
- Prior certified pass: pass 67 (tick `duckbrain-releng-2026-12-09-19-43-34`), artifact `docs/release-evidence-2026-12-09-1948.md` at `4ef8de6d`, board carrier `01898dbb`, CI-disclosure carrier `f550c97e` (the current tip).
- Ledger family: namespace `releases`, domain `event`, keys `/releases/duckbrain/duckbrain-releng-<tick>[-passNN]`, partitions `namespaces/releases/event/2026-12/{0001,current}.jsonl`.

## Lineage — pass 68

- Pass 67 landed its full carrier set: artifact `4ef8de6d` (green run 48390517736), board carrier `01898dbb` (red run 48390904672, attributed in its own disclosure carrier), disclosure carrier `f550c97e` (green run 48391980635), and keys `...-19-43-34-pass67` **and** `...-19-43-34-pass67/delivery` — so pass 67's delivery leg is verified in the store, unlike pass 66's.
- **One intervening ledger-only fire, discharged here:** `/releases/duckbrain/duckbrain-releng-2026-12-09-20-06-00-readiness` exists in partition `0001.jsonl`, written 2026-12-09T20:10:07.069Z, with a self-contained NO-CUT summary. It minted **no artifact and no board carrier** — the tip at 20:06Z was still `f550c97e`, committed 19:57Z. Its measurements are reproduced independently below (separate probes, not quoted) and its open items are carried; it is therefore a key-without-carrier fire, not a pass. Ordinal continues at **pass 68**.
- Distinct fire, not a re-fire: `grep -c 'duckbrain-releng-2026-12-09-20-19-50'` over both `2026-12` partitions returns **0** for each file, and no release has ever been published for this project, so the delivery channel cannot order fires — ordinal is established from the carrier chain (pass 67 = last carrier set) as the skill requires.
- Cadence (carried, worsening): the lane is briefed `cooldown_s = 86400` yet produced 67 carrier-bearing passes and 47+ `/releases/duckbrain/` keys on 2026-12-09 alone (34 by pass 63, 41 by pass 64, 43 by pass 65, 45 by pass 66, 47 before this pass). Every fire since pass 47 ends in the same carried NO-CUT with an unchanged blocker set. Scheduler-owned admission surface — reported here and in delivery, not filed as a product row.

## Product delta

`git diff --name-only f11c4e33 f550c97e -- . ':!releng' ':!.coding-hermes' ':!.gitreins' ':!reports' ':!docs/release-evidence-*' ':!docs/evidence/*'` returns **0 paths** (exit 0, empty).

Unfiltered, the candidate..tip delta is **23 paths**: 2 board JSONL files (`.coding-hermes/board/{tasks,events}.jsonl`), 2 wave manifests under `.coding-hermes/waves/`, the ops-lane record `docs/evidence/daemon-freshness-2026-12-09-ops-tick.json`, and 18 `docs/release-evidence-*.md` artifacts. Each exclusion is structural (board tree, vcs-state, evidence trees, named carrier paths) and none is reachable from the `package.json` ship list (`bin/duckbrain.js`, `claude/`, `dist/`).

Consequence: no fresh semver decision is owed. The pass-47 proposal stands — **minor v1.2.0**, 0 breaking markers.

## Census (re-derived at the current tip)

Helper: `coding-hermes-releng/scripts/conventional-commit-census.py`, repo root `/home/kara/duckbrain`, base `b65ba2e475c106c815d2baab4291983863616e55` (peeled `v1.1.0`), tip `f550c97e493a574f47d79f7f702fa1d9d958d1aa`, exit 0.

- Non-merge total **1,161**; `sum_check=1161 = 1161`.
- feat **75**, fix **107**, perf **25**, chore **318**, test **47**, revert **1**, style **1**; recognized conventional **705**, other-conventional **396** (board 318, dogfood 22, ops 14, releng 10, evidence 7, qa 7, tables 5, pm 5), non-conventional **60**.
- Breaking subjects **0**, breaking footers **0**. Helper `bump_rule=minor`; material (feat+fix+perf) = **207**.
- Delta vs pass 67's endpoint `3fcdc11a` (1,158 non-merge): **+3**, exactly the three commits past that tip (`4ef8de6d` artifact, `01898dbb` carrier, `f550c97e` disclosure carrier), all non-merge; zero category movement in feat/fix/perf (75/107/25 unchanged).

## Hosted CI (exact SHA)

- Tip `f550c97e`: **GREEN** — run **48391980635** (workflow CI, `event=push` on `main`, created 19:57:28Z, 5m4s); check-runs at the 40-char SHA read live: `test` **success** (19:57:32Z) and `docker` **success** (20:01:42Z).
- Predecessor carriers: `4ef8de6d` run 48390517736 success; `3fcdc11a` run 48388667625 success; `8b05e37a` run 48388043322 success.
- Newest-20 window: **19 success / 1 failure**. Newest-40 window: **37 success / 3 failures**.
- All three reds are the same arm on product-identical trees: run **48390904672** (`01898dbb`, 19:51Z), **48313291696** (`b1be81e9`, 13:31Z), **48309245537** (`a552614b`, 13:09Z). Failing job `test`, step **`Run tests`**, `docker` skipped; identity `src/search/concurrent-search-readme19r4.test.ts > README-19-R4: concurrent search on one namespace > 8 concurrent processes × 3 searches each all exit 0 with the full hit set`, `AssertionError: child 3 exited 1 … IO Error: Could not set lock on file .../default/.search/fts.duckdb: Conflicting lock is held`, counters **Test Files 1 failed | 365 passed (366)**, duration 155.46s.
- FLAKY-ARM TALLY (basis: `gh run list --limit 40`, read at 20:22Z; membership verified per run): **3F / ≥20 product-identical trees passed** — `01898dbb` differs from the candidate by one board line (`git show --stat` = `tasks.jsonl`, 1 insertion 1 deletion). Below the 7-failure escalation grade. The arm is already named in **INT-CI-106** and **QA-DUCKBRAIN-033**, so this pass files no duplicate row and appends no event; run 48390904672 is the red of record for `01898dbb` and is folded into the tally here as pass 67 requested.

## Publish channel (carried UNVERIFIED, corrected posture)

- `npm view duckbrain version` → **E404** at 20:20:48Z. Proves the NAME is unresolvable in the public registry now; does not prove publication history or credential absence.
- `gh api repos/wojons/duckbrain/actions/secrets --jq .total_count` → **0**. Repository scope only; **organization and environment scopes were NOT inspected**.
- Therefore **publishing readiness is UNVERIFIED**; an orphaned tag is a **risk**, not a proven outcome. (Pass 66's correction is carried verbatim in posture; no new evidence either way this pass.)
- `.github/workflows/release.yml` (carried, product path unchanged): `npm publish --access public` sits at L85 with `NODE_AUTH_TOKEN: secrets.NPM_TOKEN` at L77, and `gh release create` only runs at L108–L112 behind an existence check — so an absent credential still fails after the tag is public, the shape that left `v1.1.0` tag-only.
- Owner row: **RELEASE-2026-11-15-001** (P1, `deferred: true`, `defer_review_by: 2026-12-15`). Authorization is NOT the blocker: the minor cut carries standing releng authority from **RELEASE-2026-10-26-001** (owner decision 2026-11-11).

## Version surfaces and release notes

- Read fresh this pass: `package.json` **1.2.0**; `package-lock.json` root and `packages[""].version` both **1.2.0**; README badge (`README.md:3`) **1.2.0**; and — re-measured rather than carried — `node bin/duckbrain.js help` prints **`DuckBrain v1.2.0 - AI Memory System`**, which is exactly the string `.github/workflows/ci.yml:48` greps against the version read from `package.json`. All four surfaces CONSISTENT, and the banner/gate pair moves together as RELEASE-2026-11-15-002 requires.
- CHANGELOG re-read: `grep -ic 'known issues' CHANGELOG.md` → **0** (exit 1) — no Known-issues heading exists. The `[1.2.0]` preamble (written 2026-11-03) still claims 397 commits / 379 non-merge / 28 feat / 35 fix / 4 perf against the measured 1,161 non-merge / 75 / 107 / 25, and cites none of the newer shipped behaviour. Row **RELEASE-2026-11-15-002** stands: notes refresh plus a mandatory Known-issues section at the cut commit, whose fresh material is the open-findings set this artifact carries.

## Release surface and tooling

- Remote tags (fresh `ls-remote`): `v1.0.0` (object `769fe4ed` → commit `f985433d`) and `v1.1.0` (object `6def80e0` → commit `b65ba2e4`); no `v1.2.0`. Local peels match the remote.
- `gh release list --repo wojons/duckbrain` = **v1.0.0 only** (Latest, published 2026-09-21T20:05:43Z). `v1.1.0` remains tag-only with no Release object → **RELEASE-2026-11-15-003** stands.
- Tooling inventory (carried; no product-path movement): `.github/workflows/release.yml` is the only publisher. No `Makefile`, no goreleaser file, no `scripts/release*`, no `release*` npm script (scripts: `build build:cli deps:lockstep dev dev:api dev:docker docker:build docker:run docs:check docs:surface ops:check ops:embedding-preflight sdk:build sdk:check sdk:gen smoke:install start start:http start:ui stop test test:cli-e2e test:docs-examples test:http test:integration test:mutation test:mutation:stryker test:run`). npm is the only distribution channel. **DuckBrain still ships no repository-owned release script or release docs** — the repo-level doctrine gap is the standing reason this lane's cut path is a workflow file plus hand-built notes.

## Deployed surface (`:3000`)

Each fact labelled by what it actually shows:

- Listener: `ss -ltnp` → `node` pid **176825** on `0.0.0.0:3000`; `ps -o lstart` → **Mon Dec 7 05:39:40 2026** local (−0500) = 2026-12-07T10:39:40Z, elapsed 2-09:41:26 at 20:21Z. HEALTH `uptime` 207,686s at 20:21Z is consistent with that start — one uninterrupted process across passes 57–68.
- Build tree: `dist/bin/duckbrain.js` mtime **2026-12-09T13:07:24Z**; `find src bin -name '*.ts' -newer dist/bin/duckbrain.js` returns **0 files** → the BUILD TREE is fresh relative to the working tree.
- **The loaded JavaScript revision is UNVERIFIED**: `/health` carries no commit or build-id field, so process start plus dist mtime cannot prove which revision pid 176825 executes; the "12 product commits behind" figure carried by passes 47–66 remains an inference from timestamps, not a measurement. **RELEASE-2026-12-01-001** stands as the row owing a rebuild-then-restart with provenance.

## Health payload

- One sample, no restart, no rebuild: 20:21Z → **HTTP 200** in 2.19 ms, `status=healthy`, `embedding.healthy=true`, `deadline_exceeded=[]`, `keys_error=null`.
- The both-directions evidence for the environment-coupled class stands from pass 63 (HTTP 503 / degraded / embedding unhealthy at 18:22:53–18:25:26Z; 200/healthy at ~18:41Z; 200/degraded at 17:36Z) on this same pid and build, already appended as audit event **9095** to **RELEASE-2026-11-16-002**. This pass adds a sample to the artifact only and appends **no** second event.

## Other gates

- GitReins: no verdict binds tip `f550c97e` — `git grep -l '<full-40-hex>' refs/gitreins/history -- '*/verdict.json'` → **exit 1**, empty (status captured before any pipeline). Store size **800** verdicts. Positive control: the same search for candidate `f11c4e33` → **exit 0**, `refs/gitreins/history:.gitreins/history/2026-12-09/3ac6d2bc/verdict.json`, so the store and pathspec are sound and the tip result is a real no-match. Candidate verdict `3ac6d2bc` is task-scoped and previously read FAIL under the INT-CI-103 cap class — disclosed, not credited candidate-wide. **RELEASE-2026-11-15-006** unchanged.
- Dogfood: newest battery is still `docs/dogfood/2026-11-26-231341-integration.md` (mtime order); no battery binds candidate or tip → **RELEASE-2026-11-15-005** stands.
- Mirror: `git rev-list --left-right --count ghgitlab/main...origin/main` = **0 ahead / 161 behind** (158 at pass 67). One-sided lag with the authority strictly ahead; manual sync by design per `docs/ops-scheduled-scripts.md` — not divergence, nothing to reconcile.
- Board census from the committed file: **698 rows** = 602 complete + 65 pending + 15 in_progress + 16 blocked (`wc -l` = 698; `jq -r .status | sort | uniq -c` reconciled).
- Contention: `contention-census.sh /home/kara/duckbrain` → **zero** runner matches naming the checkout; cwd owners are the `:3000` daemon family (176825 plus node helpers 2323883 / 2324044 / 3853720–3853727 / 4189610). Newest wave manifest `duckbrain-foreman-2026-12-09-05-25-07` (mtime 02:10:34, `base_sha` `607c6c13`) names no worktree. No competing run launched.
- Docs gate: `pnpm run docs:check` → **exit 0**, `docs-check: OK — README.md + CHANGELOG.md + 139 docs/*.md files: fences balanced, local links resolve, Node/pnpm claims match package.json, evidence citations resolve by symbol`, with the `--self-test` RED-arm arm reading `self-test: RED arms flagged 4 defect classes + version drift + 4 unresolvable citation forms + a CHANGELOG fence, every GREEN arm passed`; re-run after this artifact landed (140 docs) — result in the board carrier note.

## Decision and gate order (driver's own refusal order)

NO CUT. Blocking gates in the order the release path hits them:

1. **Publish channel readiness UNVERIFIED** — registry E404 for the package name, zero repository Actions secrets, org/environment scopes not inspected, and the workflow's npm step (L85, token L77) precedes Release creation (L108–L112). Filing status: RELEASE-2026-11-15-001, owner-gated (not worker-executable), deferred to 2026-12-15.
2. **Release notes unprepped** — CHANGELOG `[1.2.0]` preamble stale (397/379/28/35/4 vs 1,161/75/107/25) and no Known-issues heading. RELEASE-2026-11-15-002.
3. Standing debts, not cut gates: deploy provenance RELEASE-2026-12-01-001, health coupling RELEASE-2026-11-16-002, v1.1.0 Release backfill RELEASE-2026-11-15-003, dogfood pedigree RELEASE-2026-11-15-005, CI flake RELEASE-2026-11-15-006 / INT-CI-106 / QA-DUCKBRAIN-033.

Authorization is not the blocker (standing minor authority, RELEASE-2026-10-26-001). No major bump is proposed: 0 breaking subjects and 0 breaking footers, and no owner confirmation is owed for v1.2.0. Both blocking gates are unchanged from passes 47–67; nothing this pass moved them, and nothing this pass could move: gate 1 is owner-money, gate 2 is worker-executable and already owned.

## Side effects

No tag created, moved or deleted; no Release object; no package publication; no image build or push; no service restart or unit action; no product file touched; no row created or closed; no audit event appended; wave budget 2 unused (verify-only lane, no worker dispatched).

## Planned writes (not yet claimed)

- Board carrier: rolling row RELEASE-2026-11-09-001 note append + structured `detail` refresh (pass 68, candidate, tip, CI run, census, health, deploy, ledger key).
- Ledger: `/releases/duckbrain/duckbrain-releng-2026-12-09-20-19-50-pass68` in namespace `releases`, domain `event`, minted after both carriers push.
- Delivery: report to `telegram:-1003310984808:118900` after the ledger readback.
