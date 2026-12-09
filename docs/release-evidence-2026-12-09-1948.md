# DuckBrain release-readiness pass 67 — NO CUT; carry at candidate f11c4e33, tip 3fcdc11a (tick duckbrain-releng-2026-12-09-19-43-34)

Decision: **NO CUT**. Verify-only lane: no tag, Release object, package publication, image build/push, or service action was performed. Measurements 19:44Z–19:49Z on 2026-12-09.

## Bindings

- Lens: release-readiness/cut-decision pass, not a delivery. Carrier sequence: this artifact first, board carrier second, ledger record third, delivery last. This document claims phase 1 only.
- Authority: `wojons/duckbrain`, `origin/main`; measured tip `3fcdc11a854d04f6a35b667094167f86add58684` (HEAD == `origin/main` == local `main`, `git fetch --no-tags origin main` exited 0 with no advance; `git status --porcelain --branch` reads `## main...origin/main` with no dirty paths).
- Product candidate: `f11c4e33883f83a5eba3640e049f57ee530d7d65` — CARRIED (bound at pass 47's correction; still an ancestor of the tip — `git merge-base --is-ancestor` exit 0 — and zero product-path movement since).
- Baseline tag: `v1.1.0`, peeled `b65ba2e475c106c815d2baab4291983863616e55` (annotated object `6def80e0f0ddfbed700819e25e99a08d7e0e58ca`); local peel == remote peel this pass (`git ls-remote --tags origin` pairs `769fe4ed`→`f985433d` and `6def80e0`→`b65ba2e4`). Both tags are ancestors of `origin/main`.
- Prior certified pass: pass 66 (tick `duckbrain-releng-2026-12-09-19-28-30`), artifact `docs/release-evidence-2026-12-09-1928.md` at `55fae0ae`, board carrier `8b05e37a`, and a follow-up correction carrier `3fcdc11a` ("chore(board): correct pass 66 release evidence overclaims", `tasks.jsonl` only).
- Ledger family: namespace `releases`, domain `event`, keys `/releases/duckbrain/duckbrain-releng-<tick>[-passNN]`, partitions `namespaces/releases/event/2026-12/{0001,current}.jsonl`.

## Lineage — pass 67

- Pass 66 landed its artifact (`55fae0ae`) and board carrier (`8b05e37a`) and minted `/releases/duckbrain/duckbrain-releng-2026-12-09-19-28-30-pass66`; a later correction carrier (`3fcdc11a`) rewrote one row line and states that its correction is recorded under that same pass-66 key. No `/pass66/delivery` key exists in either partition (full-key `rg` over both files), so pass 66's **delivery leg is unverified** — its correction text is landed, its chat delivery is not provable from the store.
- Distinct fire, not a re-fire: `rg -c 'duckbrain-releng-2026-12-09-19-43-34'` over both `2026-12` partitions returns no match (exit 1) for either file; the newest keys under any `duckbrain-releng-2026-12-09` stem are pass 66's. Ordinal continues at **pass 67**.
- Cadence (carried, worsening): the lane is briefed `cooldown_s = 86400` (`.hermes/fleet.toml:3485`) yet has produced 66 passes and 45+ `/releases/duckbrain/` keys on 2026-12-09 alone. Every fire since pass 47 ends in the same carried NO-CUT with an unchanged blocker set. Scheduler-owned admission surface — reported here and in the delivery, not filed as a product row.

## Product delta

`git diff --name-only f11c4e33 3fcdc11a -- . ':!releng' ':!.coding-hermes' ':!reports' ':!docs/release-evidence-*' ':!docs/evidence/*'` returns **0 paths** (exit 0, empty).

Unfiltered, the candidate..tip delta is 22 paths: 2 board JSONL files, 2 wave manifests under `.coding-hermes/waves/`, the ops-lane record `docs/evidence/daemon-freshness-2026-12-09-ops-tick.json`, and 19 `docs/release-evidence-*.md` artifacts. Each exclusion is structural (board tree, vcs-state, evidence trees, named carrier paths) and none of them is reachable from the `package.json` ship list (`bin/duckbrain.js`, `claude/`, `dist/`).

Consequence: no fresh semver decision is owed. The pass-47 proposal stands — **minor v1.2.0**, 0 breaking markers.

## Census (re-derived at the current tip)

Helper: `coding-hermes-releng/scripts/conventional-commit-census.py`, repo root `/home/kara/duckbrain`, base `b65ba2e475c106c815d2baab4291983863616e55` (peeled `v1.1.0`), tip `3fcdc11a854d04f6a35b667094167f86add58684`, exit 0.

- Non-merge total **1,158**; `sum_check=1158 = 1158`.
- feat **75**, fix **107**, perf **25**, chore **323**, docs **118**, test **47**, ci **5**, revert **1**, style **1**; recognized conventional **702**, other-conventional **396** (board 318, dogfood 22, ops 14, releng 10, evidence 7, qa 7, tables 5, pm 5), non-conventional **60**.
- Breaking subjects **0**, breaking footers **0**. Helper `bump_rule=minor`; material (feat+fix+perf) = **207**.
- Delta vs pass 66's endpoint `9c0fd13` (1,155 non-merge): **+3**, exactly the three commits past that tip (`55fae0ae` artifact, `8b05e37a` carrier, `3fcdc11a` correction), all non-merge; zero category movement in feat/fix/perf. Full-history total therefore **1,229** (pass 66's 1,226 + those 3) with the merge count **71** carried, since the helper reports non-merge only.

## Hosted CI (exact SHA)

- Tip `3fcdc11a`: **GREEN** — run **48388667625**, workflow CI, `event=push` on `main`, created 19:40:26Z, now `completed/success` (`gh run list --commit <full sha>`; the run was `in_progress` at 19:40Z when pass 66's window closed).
- Predecessor carriers: `8b05e37a` run 48388043322 success; `55fae0ae` run 48387399698 success; `9c0fd138` run 48383334927 success.
- Newest-20 window: **19 success / 1 failure**. The single red is `b1be81e9` run **48313291696** — job `test` failed at step **`Run tests`**, job `docker` skipped (`actions/runs/48313291696/jobs`). That is the known README-19-R4 concurrent-search DuckDB FTS lock arm on a tree with a 0-path product diff against the candidate; it is already named in pending **INT-CI-106** and **QA-DUCKBRAIN-033**. The arm has recovered on every later product-identical tree (2F across ≥18 trees measured in passes 58–66, now 1F inside this window because run 48309245537 at `a552614b` aged out) — below the escalation grade, so this pass files no duplicate row and appends no event.

## Publish channel (decisive gate — UNVERIFIED, not proven absent)

Carrying pass 66's correction rather than repeating its overclaim:

- `npm view duckbrain version` → **E404** at 19:46:55Z (`'duckbrain@*' is not in this registry`). This proves the package NAME is not resolvable in the public registry now; it does not prove publication history or credential absence.
- `gh api repos/wojons/duckbrain/actions/secrets --jq '.total_count'` → **0**. Repository-scope secrets only; **organization and environment scopes were NOT inspected**, so this does not establish that no applicable credential exists.
- Therefore: **publishing readiness is UNVERIFIED**. An orphaned tag is a **risk**, not a proven outcome.
- `.github/workflows/release.yml` (carried — product path unchanged since the candidate): the npm publish step sits at L75–L85 (`NODE_AUTH_TOKEN` from `secrets.NPM_TOKEN`) and the Release object is created later at L103–L112, so if that credential is absent the tag goes public before any release object exists — the same shape that left `v1.1.0` tag-only.
- Owner row: **RELEASE-2026-11-15-001** (P1, `deferred: true`, `defer_review_by: 2026-12-15`, reason "Owner must provision npm publishing credential"). Authorization is NOT the blocker: the minor cut carries standing releng authority from **RELEASE-2026-10-26-001** (owner decision 2026-11-11).

## Version surfaces and release notes

- `package.json` version read fresh this pass: **1.2.0**; `package-lock.json` root `version` and `packages[""].version` both **1.2.0** (fresh `rg`). README badge and runtime banner behaviour carried from pass 63 (product tree byte-identical). CONSISTENT.
- CHANGELOG re-read: `rg -ic 'known issues' CHANGELOG.md` → **0 hits (exit 1)** — the file still carries no Known-issues heading. The `[1.2.0]` preamble (written 2026-11-03) still claims 397 commits / 379 non-merge / 28 feat / 35 fix / 4 perf against the measured 1,158 non-merge / 75 / 107 / 25, and cites none of the newer shipped behaviour. Row **RELEASE-2026-11-15-002** stands: notes refresh plus a mandatory Known-issues section at the cut commit.

## Release surface and tooling

- Remote tags (fresh `ls-remote`): `v1.0.0` (object `769fe4ed` → commit `f985433d`) and `v1.1.0` (object `6def80e0` → commit `b65ba2e4`); no `v1.2.0`. Local peels match the remote.
- `gh release list --repo wojons/duckbrain` = **v1.0.0 only** (Latest, published 2026-09-21T20:05:43Z). `v1.1.0` remains tag-only with no Release object → **RELEASE-2026-11-15-003** stands.
- Tooling inventory (carried, no product-path movement): `.github/workflows/release.yml` is the only publisher; no Makefile release target, no goreleaser file, no `scripts/release*`, no `release*` npm script at root. npm is the only distribution channel.

## Deployed surface (`:3000`)

Measured facts, each labelled by what it actually shows (pass 66's correction applied):

- Listener: `ss -ltnp` → `node` pid **176825** on `0.0.0.0:3000`; `ps -o lstart` → started **Mon Dec 7 05:39:40 2026** local (−0500) = 2026-12-07T10:39:40Z, elapsed 2-09:08:55 at 19:48Z. HEALTH payload uptime 205,639s at 19:47:00Z is consistent with that start — one uninterrupted process across passes 57–67.
- Build tree: `dist/bin/duckbrain.js` mtime **2026-12-09T13:07:24Z**; `find src bin -name '*.ts' -newer dist/bin/duckbrain.js` returns **0 files** → the build tree is FRESH relative to the working tree.
- **The loaded JavaScript revision is UNVERIFIED**: `/health` carries no commit or build-id field, so process start plus dist mtime cannot prove which revision pid 176825 executes, and the "12 product commits behind" figure carried by passes 47–66 is an inference from timestamps, not a measurement. **RELEASE-2026-12-01-001** stands as the row that owes a rebuild-then-restart with provenance, not as a proven 12-commit lag.

## Health payload

- One sample, no restart, no rebuild: 19:47:00.681Z → **HTTP 200**, `status=healthy`, `embedding.healthy=true` (openai `qwen/qwen3-embedding-8b`), `deadline_exceeded=[]`, `keys_error=null`.
- The both-directions evidence for the environment-coupled class stands from pass 63 (HTTP 503 / degraded / embedding unhealthy at 18:22:53–18:25:26Z; 200/healthy at ~18:41Z; 200/degraded at 17:36Z) on this same pid and build, already appended as audit event 9095 to **RELEASE-2026-11-16-002**. This pass adds a sample to the artifact only and appends **no** second event.

## Other gates

- GitReins: no verdict binds tip `3fcdc11a` — `git grep -l '<full-40-hex>' refs/gitreins/history -- '*/verdict.json'` returns **exit 1** with empty output. Positive control passes: the same search for candidate `f11c4e33` returns `refs/gitreins/history:.gitreins/history/2026-12-09/3ac6d2bc/verdict.json`, so the store and pathspec are sound and the tip result is a real no-match. Candidate verdict `3ac6d2bc` is task-scoped and previously read FAIL under the INT-CI-103 cap class — disclosed, not credited candidate-wide. **RELEASE-2026-11-15-006** unchanged.
- Dogfood: newest battery is still `docs/dogfood/2026-11-26-231341-integration.md` (mtime order verified); no battery binds candidate or tip → **RELEASE-2026-11-15-005** stands.
- Mirror: `git rev-list --left-right --count ghgitlab/main...origin/main` = **0 ahead / 158 behind** (155 at pass 66). One-sided lag with the authority strictly ahead; manual sync by design per `docs/ops-scheduled-scripts.md` — not divergence, nothing to reconcile.
- Board census from the committed file: **698 rows** = 602 complete + 65 pending + 15 in_progress + 16 blocked (`wc -l` = 698; `jq -r .status | sort | uniq -c` reconciled).
- Contention: `contention-census.sh /home/kara/duckbrain` → **zero** runner matches naming the checkout; cwd owners are the `:3000` daemon family (176825 plus node helpers 2323883 / 2324044 / 4189610). Newest wave manifest `duckbrain-foreman-2026-12-09-05-25-07` (mtime 02:10:34, `base_sha` `607c6c13`) names no worktree. No competing run launched.
- Docs gate: `pnpm run docs:check` from the product root — result recorded in the board carrier note after this artifact landed; see the carrier for the exit status over the tree INCLUDING this file.

## Decision and gate order (driver's own refusal order)

NO CUT. Blocking gates in the order the release path hits them:

1. **Publish channel readiness UNVERIFIED** — registry E404 for the package name, zero repository Actions secrets, org/environment scopes not inspected, and the workflow's npm step precedes Release creation. Filing status: RELEASE-2026-11-15-001, owner-gated (not worker-executable).
2. **Release notes unprepped** — CHANGELOG `[1.2.0]` preamble stale and no Known-issues heading. RELEASE-2026-11-15-002.
3. Standing debts, not cut gates: deploy provenance RELEASE-2026-12-01-001, health coupling RELEASE-2026-11-16-002, v1.1.0 Release backfill RELEASE-2026-11-15-003, dogfood pedigree RELEASE-2026-11-15-005, CI flake RELEASE-2026-11-15-006 / INT-CI-106 / QA-DUCKBRAIN-033.

Authorization is not the blocker (standing minor authority, RELEASE-2026-10-26-001). No major bump is proposed: 0 breaking subjects and 0 breaking footers, and no owner confirmation is owed for v1.2.0.

## Side effects

No tag created, moved or deleted; no Release object; no package publication; no image build or push; no service restart or unit action; no product file touched; no row created or closed; no audit event appended; wave budget 2 unused (verify-only lane, no worker dispatched).

## Planned writes (not yet claimed)

- Board carrier: rolling row RELEASE-2026-11-09-001 note append + structured `detail` refresh (pass 67, candidate, tip, CI run, census, health, deploy, ledger key).
- Ledger: `/releases/duckbrain/duckbrain-releng-2026-12-09-19-43-34-pass67` in namespace `releases`, domain `event`, minted after both carriers push.
- Delivery: report to `telegram:-1003310984808:118900` after the ledger readback.
