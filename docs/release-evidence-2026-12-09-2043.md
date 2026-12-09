# DuckBrain release-readiness pass 69 — NO CUT; carry at candidate f11c4e33, tip e0033147 (tick duckbrain-releng-2026-12-09-20-43-51)

Decision: **NO CUT**. Verify-only lane: no tag, Release object, package publication, image build/push, or service action was performed. Measurements 20:44Z–20:52Z on 2026-12-09.

## Bindings

- Lens: release-readiness/cut-decision pass, not a delivery. Carrier sequence: this artifact first, board carrier second, ledger record third, delivery last. This document claims phase 1 only.
- Authority: `wojons/duckbrain`, `origin/main`; measured tip `e0033147d6e22270d5e4b1026a5a83f0fe736f76` (HEAD == `origin/main` == local `main`; `git fetch --no-tags origin main` exited 0 with no advance; `git status --porcelain --branch` reads `## main...origin/main` with no dirty paths).
- Product candidate: `f11c4e33883f83a5eba3640e049f57ee530d7d65` — CARRIED (bound at pass 47's correction; `git merge-base --is-ancestor` exits 0 against this tip; zero product-path movement since).
- Baseline tag: `v1.1.0`, peeled `b65ba2e475c106c815d2baab4291983863616e55` (annotated object `6def80e0f0ddfbed700819e25e99a08d7e0e58ca`); local peels == remote peels (`git ls-remote --tags origin` pairs `769fe4ed`→`f985433d`, `6def80e0`→`b65ba2e4`). Both tags are ancestors of `origin/main`; no `v1.2.0` exists locally or remotely.
- Prior certified pass: pass 68 (tick `duckbrain-releng-2026-12-09-20-19-50`), artifact `docs/release-evidence-2026-12-09-2019.md` at `562a0acdfa0fa1ae0cc4927003d697d8c9b3d539`, board carrier `e0033147` (the current tip).
- Ledger family: namespace `releases`, domain `event`, keys `/releases/duckbrain/duckbrain-releng-<tick>[-passNN]`, partitions `namespaces/releases/event/2026-12/{0001,current}.jsonl`.
- Measured by tick `duckbrain-releng-2026-12-09-20-43-51`.

## Lineage — pass 69

- Pass 68 landed its full carrier set: artifact `562a0acd` (green run 48397006364) and board carrier `e0033147` (green run 48397376786). Its ledger family on disk carries `/…-20-19-50-pass68`, `/…-pass68/correction`, `/…-pass68/delivery` and `/…-pass68/delivery-receipt` (four keys enumerated in both `2026-12` partitions), so its delivery leg is verified in the store.
- Pass 68's own correction discloses that its primary record carried a hand-extended `artifact_commit` (`562a0acd5b0e…`); the resolved value `562a0acdfa0fa1ae0cc4927003d697d8c9b3d539` is used here and in this pass's ledger record. No other binding was affected.
- Distinct fire, not a re-fire: `grep -c 'duckbrain-releng-2026-12-09-20-43-51'` over both `2026-12` partitions returns **0** for each file, and the newest carrier set (pass 68) closed at 20:24Z, ~19 minutes before this tick's mint at 20:43:51Z. Ordinal continues at **pass 69**.
- Cadence (carried, unchanged): the lane is briefed `cooldown_s = 86400` yet has now produced 69 carrier-bearing passes and 50+ `/releases/duckbrain/` keys on 2026-12-09 alone. Every fire since pass 47 ends in the same carried NO-CUT with an unchanged blocker set. Scheduler-owned admission surface — reported here and in delivery, not filed as a product row.

## Product delta

`git diff --name-only f11c4e33 e0033147 -- . ':!releng' ':!.coding-hermes' ':!.gitreins' ':!reports' ':!docs/release-evidence-*' ':!docs/evidence/*'` returns **0 paths** (exit 0, empty `wc -l` = 0).

Unfiltered, the candidate..tip delta is **24 paths**: 2 board JSONL files (`.coding-hermes/board/{tasks,events}.jsonl`), 2 wave manifests under `.coding-hermes/waves/`, the ops-lane freshness record `docs/evidence/daemon-freshness-2026-12-09-ops-tick.json` (last touched by the ops lane at `b905e01f`, "restart deferred on in-flight lanes"), and 19 `docs/release-evidence-*.md` artifacts. Each exclusion is structural (board tree, vcs-state, evidence trees, named carrier paths) and none is reachable from the `package.json` ship list (`bin/duckbrain.js`, `claude/`, `dist/`).

Consequence: no fresh semver decision is owed. The pass-47 proposal stands — **minor v1.2.0**, 0 breaking markers.

## Census (re-derived at the current tip)

Helper: `coding-hermes-releng/scripts/conventional-commit-census.py`, repo root `/home/kara/duckbrain`, base `b65ba2e475c106c815d2baab4291983863616e55` (peeled `v1.1.0`), tip `e0033147d6e22270d5e4b1026a5a83f0fe736f76`, exit 0.

- Non-merge total **1,163**; `sum_check=1163 = 1163`.
- feat **75**, fix **107**, perf **25**, chore **326**, docs **120**, test **47**, ci **5**, revert **1**, style **1**; recognized conventional **707**, other-conventional **396** (board 318, dogfood 22, ops 14, releng 10, evidence 7, qa 7, tables 5, pm 5), non-conventional **60**.
- Breaking subjects **0**, breaking footers **0**. Helper `bump_rule=minor`; material (feat+fix+perf) = **207**.
- Delta vs pass 68's endpoint `f550c97e` (1,161 non-merge): **+2**, exactly the two commits past that tip (`562a0acd` artifact, `e0033147` carrier), both non-merge; zero category movement in feat/fix/perf (75/107/25 unchanged).

## Hosted CI (exact SHA)

- Tip `e0033147`: **GREEN** — run **48397376786** (workflow CI, `event=push` on `main`, created 20:24:55Z); check-runs at the 40-char SHA read live: `test` **success** (20:29:20Z) and `docker` **success** (20:30:04Z).
- Predecessor carrier: artifact commit `562a0acd` run 48397006364 success; prior tip `f550c97e` run 48391980635 success.
- Newest-40 window (`gh run list --limit 40`): **37 success / 3 failures** — identical membership to pass 68's tally, no new reds this pass.
- All three reds are the same arm on product-identical trees: run **48390904672** (`01898dbb`, 19:51Z), **48313291696** (`b1be81e9`, 13:31Z), **48309245537** (`a552614b`, 13:09Z). Failing job `test`, step `Run tests`, `docker` skipped; identity `src/search/concurrent-search-readme19r4.test.ts > README-19-R4: concurrent search on one namespace > 8 concurrent processes × 3 searches each all exit 0 with the full hit set`, `AssertionError: child 3 exited 1 … IO Error: Could not set lock on file .../default/.search/fts.duckdb: Conflicting lock is held`.
- FLAKY-ARM TALLY: **3F / ≥20 product-identical trees passed** — below the 7-failure escalation grade. The arm is already named in **INT-CI-106** and **QA-DUCKBRAIN-033**, so this pass files no duplicate row and appends no event.

## Publish channel (carried UNVERIFIED)

- `npm view duckbrain version` → **exit status 1** (captured directly, no pipeline), `npm error code E404` / `404 Not Found - GET https://registry.npmjs.org/duckbrain` at 20:47Z. Proves the NAME is unresolvable in the public registry now; does not prove publication history or credential absence.
- `gh api repos/wojons/duckbrain/actions/secrets --jq .total_count` → **0**. Repository scope only; **organization and environment scopes were NOT inspected**.
- Therefore **publishing readiness is UNVERIFIED**; an orphaned tag is a **risk**, not a proven outcome.
- `.github/workflows/release.yml` (carried, product path unchanged): `npm publish --access public` sits at L85 with `NODE_AUTH_TOKEN: secrets.NPM_TOKEN` at L77, and Release creation runs at L108–L112 behind an existence check — so an absent credential still fails after the tag is public, the shape that left `v1.1.0` tag-only.
- Owner row: **RELEASE-2026-11-15-001** (P1, `deferred: true`, `defer_review_by: 2026-12-15`). Authorization is NOT the blocker: the minor cut carries standing releng authority from **RELEASE-2026-10-26-001** (owner decision 2026-11-11).

## Version surfaces and release notes

- Read fresh this pass: `package.json` **1.2.0**; `package-lock.json` root and `packages[""].version` both **1.2.0**; README badge (`README.md:3`) **`version-1.2.0-blue.svg`**; `node bin/duckbrain.js --version` prints **`duckbrain v1.2.0`**; `node bin/duckbrain.js help` prints **`DuckBrain v1.2.0 - AI Memory System`**, exactly the string `.github/workflows/ci.yml` greps against the version read from `package.json`. All surfaces CONSISTENT.
- CHANGELOG re-read: `grep -ic 'known issues' CHANGELOG.md` → **0** (exit 1) — no Known-issues heading exists. The `[1.2.0]` preamble (written 2026-11-03) still claims 397 commits / 379 non-merge / 28 feat / 35 fix / 4 perf against the measured 1,163 non-merge / 75 / 107 / 25. Row **RELEASE-2026-11-15-002** stands: notes refresh plus a mandatory Known-issues section at the cut commit, whose fresh material is the open-findings set this artifact carries.

## Release surface and tooling

- Remote tags (fresh `ls-remote`): `v1.0.0` (object `769fe4ed` → commit `f985433d`) and `v1.1.0` (object `6def80e0` → commit `b65ba2e4`); no `v1.2.0`. Local peels match the remote.
- `gh release list --repo wojons/duckbrain` = **v1.0.0 only** (Latest, published 2026-09-21T20:05:43Z). `v1.1.0` remains tag-only with no Release object → **RELEASE-2026-11-15-003** stands.
- Tooling inventory (re-inspected, product tree unchanged): `.github/workflows/release.yml` is the only publisher. No `Makefile`, no goreleaser file, no `scripts/release*`, no `release*` npm script (scripts: `build build:cli deps:lockstep dev dev:api dev:docker docker:build docker:run docs:check docs:surface ops:check ops:embedding-preflight sdk:build sdk:check sdk:gen smoke:install start start:http start:ui stop test test:cli-e2e test:docs-examples test:http test:integration test:mutation test:mutation:stryker test:run`). npm is the only distribution channel. **DuckBrain still ships no repository-owned release script or release docs** — the standing repo-level doctrine gap; this lane cites the workflow and gate set by path rather than invoking it.

## Deployed surface (`:3000`)

Each fact labelled by what it actually shows:

- Listener: `ss -ltnp` → `node` pid **176825** on `0.0.0.0:3000`. HEALTH `uptime` **209,192s** at 20:46Z is consistent with the Dec 7 start recorded by prior passes — one uninterrupted process across passes 57–69.
- Build tree: `dist/bin/duckbrain.js` mtime **2026-12-09T13:07Z**; `find src bin -name '*.ts' -newer dist/bin/duckbrain.js` returns **0 files** → the BUILD TREE is fresh relative to the working tree.
- **The loaded JavaScript revision is UNVERIFIED**: `/health` carries no commit or build-id field, so process start plus dist mtime cannot prove which revision pid 176825 executes. **RELEASE-2026-12-01-001** stands as the row owing a rebuild-then-restart with provenance (ops lane last re-measured it at `b905e01f` and deferred the restart on in-flight lanes).

## Health payload

- One sample, no restart, no rebuild: 20:46:13Z → **HTTP 200** in 3.23 ms, `status=healthy`, `embedding.healthy=true` (`openai` / `qwen/qwen3-embedding-8b`), `keys_error=null`. Adds a sample to the carried record; no second audit event appended.

## Other gates

- GitReins: no verdict binds tip `e0033147` — `git grep -l '<full-40-hex>' refs/gitreins/history -- '*/verdict.json'` → **exit 1**, empty (status captured before any pipeline). Store size **800** verdicts (`git ls-tree -r refs/gitreins/history --name-only | grep -c verdict.json`). Positive control: the same search for candidate `f11c4e33` → **exit 0**, `refs/gitreins/history:.gitreins/history/2026-12-09/3ac6d2bc/verdict.json`, so the store and pathspec are sound and the tip result is a real no-match. Candidate verdict `3ac6d2bc` is task-scoped and previously read FAIL under the INT-CI-103 cap class — disclosed, not credited candidate-wide. **RELEASE-2026-11-15-006** unchanged.
- Dogfood: newest battery is still `docs/dogfood/2026-11-26-231341-integration.md`; no battery binds candidate or tip → **RELEASE-2026-11-15-005** stands.
- Mirror: `git rev-list --left-right --count ghgitlab/main...origin/main` = **0 ahead / 163 behind** (161 at pass 68). One-sided lag with the authority strictly ahead; manual sync by design per `docs/ops-scheduled-scripts.md` — not divergence, nothing to reconcile.
- Board census from the committed file: **698 rows** = 602 complete + 65 pending + 15 in_progress + 16 blocked (`wc -l` = 698; `jq -r .status | sort | uniq -c` reconciled) — unchanged from pass 68.
- Contention: `contention-census.sh /home/kara/duckbrain` → **zero** runner matches naming the checkout; cwd owners are the `:3000` daemon family (176825 plus node helpers 2323883 / 2324044 / 4189610). Newest wave manifest `duckbrain-foreman-2026-12-09-05-25-07` (mtime 02:10:34, `base_sha` `607c6c13`) names no worktree. No competing run launched.
- Docs gate: `pnpm run docs:check` → **exit 0**, `docs-check: OK — README.md + CHANGELOG.md + 140 docs/*.md files: fences balanced, local links resolve, Node/pnpm claims match package.json, evidence citations resolve by symbol`; the `--self-test` RED-arm arm read `self-test: RED arms flagged 4 defect classes + version drift + 4 unresolvable citation forms + a CHANGELOG fence, every GREEN arm passed`.

## Decision and gate order (driver's own refusal order)

NO CUT. Blocking gates in the order the release path hits them:

1. **Publish channel readiness UNVERIFIED** — registry E404 for the package name, zero repository Actions secrets, org/environment scopes not inspected, and the workflow's npm step (L85, token L77) precedes Release creation (L108–L112). Filing status: RELEASE-2026-11-15-001, owner-gated (not worker-executable), deferred to 2026-12-15.
2. **Release notes unprepped** — CHANGELOG `[1.2.0]` preamble stale (397/379/28/35/4 vs 1,163/75/107/25) and no Known-issues heading. RELEASE-2026-11-15-002.
3. Standing debts, not cut gates: deploy provenance RELEASE-2026-12-01-001, health coupling RELEASE-2026-11-16-002, v1.1.0 Release backfill RELEASE-2026-11-15-003, dogfood pedigree RELEASE-2026-11-15-005, CI flake RELEASE-2026-11-15-006 / INT-CI-106 / QA-DUCKBRAIN-033.

Authorization is not the blocker (standing minor authority, RELEASE-2026-10-26-001). No major bump is proposed: 0 breaking subjects and 0 breaking footers, and no owner confirmation is owed for v1.2.0. Both blocking gates are unchanged from passes 47–68; nothing this pass moved them, and nothing this pass could move: gate 1 is owner-money, gate 2 is worker-executable and already owned.

## Side effects

No tag created, moved or deleted; no Release object; no package publication; no image build or push; no service restart or unit action; no product file touched; no row created or closed; no audit event appended; wave budget 2 unused (verify-only lane, no worker dispatched).

## Planned writes (not yet claimed)

- Board carrier: rolling row RELEASE-2026-11-09-001 note append + structured `detail` refresh (pass 69, candidate, tip, CI run, census, health, deploy, ledger key).
- Ledger: `/releases/duckbrain/duckbrain-releng-2026-12-09-20-43-51-pass69` in namespace `releases`, domain `event`, minted after both carriers push.
- Delivery: report to `telegram:-1003310984808:118900` after the ledger readback.

## Evidence table

| Gate | Probe | Reading | Status |
|---|---|---|---|
| Tip identity | `git rev-parse HEAD origin/main` | e0033147 both, tree clean | PASS |
| Product delta | filtered `git diff --name-only` f11c4e33..e0033147 | 0 paths (24 unfiltered, all bookkeeping) | PASS (carry) |
| Semver census | census helper, v1.1.0-peeled..tip, rc 0 | 1,163 non-merge; 75/107/25; breaking 0; minor | PASS |
| Exact-SHA CI | check-runs at e0033147 | run 48397376786; test + docker success | PASS |
| CI stability | `gh run list --limit 40` | 37 S / 3 F, all known README-19-R4 arm | KNOWN-RED (below escalation) |
| Publish channel | `npm view` (exit 1) + Actions secrets | E404; 0 repo secrets; org/env unscoped | UNVERIFIED (owner-gated) |
| Version surfaces | package.json / lock / README / binary | 1.2.0 on all four | PASS |
| Release notes | CHANGELOG preamble | stale counts, no Known-issues heading | BLOCKER (RELEASE-2026-11-15-002) |
| Tags / Releases | ls-remote + `gh release list` | v1.0.0 Release only; v1.1.0 tag-only; no v1.2.0 | STANDING DEBT |
| Release tooling | tree inventory | workflow-only publisher, no repo release script | DOCTRINE GAP (carried) |
| GitReins | full-40 grep at tip; positive control | no tip verdict; candidate verdict task-scoped | UNVERIFIED |
| Dogfood | newest battery | 2026-11-26, unbound to candidate | UNVERIFIED (carried) |
| Deploy | pid / uptime / dist mtime | 176825, 209,192s, dist 13:07Z, 0 newer sources | LOADED REVISION UNVERIFIED |
| Health | one `/health` sample | HTTP 200, healthy, embedding ok | PASS |
| Mirror | `rev-list --left-right --count` | 0 ahead / 163 behind | EXPECTED LAG |
| Docs gate | `pnpm run docs:check` | exit 0 over 140 docs; self-test arms pass | PASS |
