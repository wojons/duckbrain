# DuckBrain release-readiness pass 70 — NO CUT; carry at candidate f11c4e33, tip 9dafeabb (tick duckbrain-releng-2026-12-09-21-15-15)

Decision: **NO CUT**. Verify-only lane: no tag, Release object, package publication, image build/push, or service action was performed. Measurements 21:16Z–21:23Z on 2026-12-09.

## Bindings

- Lens: release-readiness/cut-decision pass, not a delivery. Carrier sequence: this artifact first, board carrier second, ledger record third, delivery last. This document claims phase 1 only.
- Authority: `wojons/duckbrain`, `origin/main`; measured tip `9dafeabbcd1cc688ceaef4a50f35868d0c7ea2ee` (HEAD == `origin/main`; working tree clean).
- Product candidate: `f11c4e33883f83a5eba3640e049f57ee530d7d65` — CARRIED (bound at pass 47's correction); `git merge-base --is-ancestor` exits 0 against this tip; zero product-path movement since.
- Baseline tag: `v1.1.0`, peeled `b65ba2e475c106c815d2baab4291983863616e55` (annotated object `6def80e0f0ddfbed700819e25e99a08d7e0e58ca`); fresh `git ls-remote --tags origin` pairs `769fe4ed`→`f985433d` (v1.0.0) and `6def80e0`→`b65ba2e4` (v1.1.0). No `v1.2.0` locally or remotely. Local peels match the remote.
- Prior certified pass: pass 69 (tick `duckbrain-releng-2026-12-09-20-43-51`), artifact `09a31894f9eb434b7c153f7c35fe365b15a14e2c` (green run 48401705771), board carrier `e0033147d6e22270d5e4b1026a5a83f0fe736f76` (green run 48397376786).
- Ledger family: namespace `releases`, domain `event`, keys `/releases/duckbrain/duckbrain-releng-<tick>[-passNN]`, partitions `namespaces/releases/event/2026-12/{0001,current}.jsonl`.
- Measured by tick `duckbrain-releng-2026-12-09-21-15-15`.

## Lineage — pass 70

- Pass 69 landed its full carrier set: artifact `09a31894` (green run 48401705771) and board carrier `9dafeabb` (green run 48401966146, the current tip). Its ledger record `/releases/duckbrain/duckbrain-releng-2026-12-09-20-43-51-pass69` is present in both `2026-12` partitions.
- Distinct fire, not a re-fire: `grep -c 'duckbrain-releng-2026-12-09-21-15-15'` over both `2026-12` partitions returns **0** for each file, and the newest carrier set (pass 69) closed at 20:49Z, ~26 minutes before this tick's mint at 21:15:15Z. Ordinal continues at **pass 70**.
- Prior keys enumerated before writing (family-wide, not by suffix shape): `…-19-03-30-pass65`(+`/delivery`), `…-19-28-30-pass66`, `…-19-43-34-pass67`(+`/delivery`), `…-20-19-50-pass68`(+`/correction`,`/delivery`,`/delivery-receipt`), `…-20-43-51-pass69`. Pass 66 has no `/delivery` key of its own — its delivery leg was discharged by pass 67's record; carried as-is, no new correction owed.
- Cadence (carried, unchanged): the lane is briefed `cooldown_s = 86400` yet has now produced 70 carrier-bearing passes on 2026-12-09 alone. Every fire since pass 47 ends in the same carried NO-CUT with an unchanged blocker set. Scheduler-owned admission surface — reported here and in delivery, not filed as a product row.

## Product delta

`git diff --name-only f11c4e33 9dafeabb -- . ':!releng' ':!.coding-hermes' ':!.gitreins' ':!reports' ':!docs/release-evidence-*' ':!docs/evidence/*'` returns **0 paths**.

Unfiltered, candidate..tip is **21 paths**: 2 board JSONL files (`.coding-hermes/board/{tasks,events}.jsonl`), 2 wave manifests under `.coding-hermes/waves/`, the ops-lane freshness record `docs/evidence/daemon-freshness-2026-12-09-ops-tick.json`, and 20 `docs/release-evidence-*.md` artifacts (now including this pass's predecessor). Each exclusion is structural (board tree, vcs-state, evidence trees, named carrier paths); none is reachable from the `package.json` ship list (`bin/duckbrain.js`, `claude/`, `dist/`).

Consequence: no fresh semver decision is owed. The pass-47 proposal stands — **minor v1.2.0**, 0 breaking markers.

## Census (re-derived at the current tip)

Helper: `coding-hermes-releng/scripts/conventional-commit-census.py`, repo root `/home/kara/duckbrain`, base `b65ba2e4` (peeled `v1.1.0`), tip `9dafeabb`, exit 0.

- Non-merge total **1,165**; `sum_check=1165 = 1165`.
- feat **75**, fix **107**, perf **25**, test **47**, revert **1**, style **1**; recognized conventional **709**, other-conventional **396** (board 318, dogfood 22, ops 14, releng 10, evidence 7, qa 7, tables 5, pm 5), non-conventional **60**.
- Breaking subjects **0**, breaking footers **0**. Helper `bump_rule=minor`; material (feat+fix+perf) = **207**.
- Delta vs pass 69's measured tip `e0033147` (1,163 non-merge): **+2**, exactly `09a31894` (artifact) and `9dafeabb` (carrier); zero category movement (75/107/25 unchanged).

## Hosted CI (exact SHA)

- Tip `9dafeabb`: **GREEN** — run **48401966146** (workflow CI, `event=push` on `main`, created 20:48:59Z); check-runs at the 40-char SHA read live: `test` **success** (completed 20:53:20Z) and `docker` **success** (completed 20:54:20Z).
- Predecessor artifact commit `09a31894`: run 48401705771 success; prior tip `e0033147`: run 48397376786 success.
- Newest-40 window (`gh run list --limit 40`): **37 success / 3 failures** — identical membership to pass 69's tally, no new reds this pass. The three reds are `01898dbb` (48390904672, 19:51Z), `b1be81e9` (48313291696, 13:31Z), `a552614b` (48309245537, 13:09Z).
- All three are the same arm on product-identical trees: failing job `test`, step `Run tests`, `docker` skipped; identity `src/search/concurrent-search-readme19r4.test.ts > README-19-R4 … > 8 concurrent processes × 3 searches each`, `AssertionError: child 3 exited 1 … Conflicting lock is held` on `default/.search/fts.duckdb`.
- FLAKY-ARM TALLY: **3F / ≥20 product-identical trees passed** — below the 7-failure escalation grade. The arm is already named in **INT-CI-106** and **QA-DUCKBRAIN-033**; this pass files no duplicate row and appends no event.

## Publish channel (UNVERIFIED, carried)

- `npm view duckbrain version` → **exit status 1** captured directly (no pipeline), `404 Not Found - GET https://registry.npmjs.org/duckbrain` at 21:18Z. Proves the NAME is unresolvable now; does not prove publication history or credential absence.
- `gh api repos/wojons/duckbrain/actions/secrets --jq .total_count` → **0**. Repository scope only; **organization and environment scopes were NOT inspected**.
- Therefore **publishing readiness is UNVERIFIED**; an orphaned tag is a **risk**, not a proven outcome. `.github/workflows/release.yml` (carried, product path unchanged): `npm publish --access public` sits at L85 with `NODE_AUTH_TOKEN: secrets.NPM_TOKEN` at L77, and Release creation runs at L108–L112 behind an existence check — an absent credential still fails after the tag is public, the shape that left `v1.1.0` tag-only.
- Owner row: **RELEASE-2026-11-15-001** (P1, `deferred: true`, `defer_review_by: 2026-12-15`). Authorization is NOT the blocker: the minor cut carries standing releng authority from **RELEASE-2026-10-26-001** (owner decision 2026-11-11).

## Version surfaces and release notes

- Read fresh this pass: `package.json` **1.2.0**; `package-lock.json` root and `packages[""].version` both **1.2.0**; README badge (`README.md:3`) **`version-1.2.0-blue.svg`**; `node bin/duckbrain.js --version` → **`duckbrain v1.2.0`**; `node bin/duckbrain.js help` → **`DuckBrain v1.2.0 - AI Memory System`**, exactly the string `.github/workflows/ci.yml` greps against the version in `package.json`. All surfaces CONSISTENT.
- CHANGELOG re-read: `grep -ic 'known issues' CHANGELOG.md` → **0** (exit 1). The `[1.2.0]` preamble (written 2026-11-03) still claims 397 commits / 379 non-merge / 28 feat / 35 fix / 4 perf against the measured 1,165 / 75 / 107 / 25, and cites none of the newer shipped behaviour. Row **RELEASE-2026-11-15-002** stands: notes refresh plus a mandatory Known-issues section at the cut commit, whose fresh material is the open-findings set this artifact carries.

## Release surface and tooling

- `gh release list --repo wojons/duckbrain` = **v1.0.0 only** (Latest, published 2026-09-21T20:05:43Z). `v1.1.0` remains tag-only with no Release object → **RELEASE-2026-11-15-003** stands.
- Tooling inventory (re-inspected, product tree unchanged): `.github/workflows/release.yml` is the only publisher. No Makefile, no goreleaser file, no `scripts/release*`, no `release*` npm script. npm is the only distribution channel. **DuckBrain still ships no repository-owned release script or release docs** — the standing repo-level doctrine gap; this lane cites the workflow and gate set by path rather than invoking it (no dry-run mode exists, and the driver mutates the dist tree, so it is never invoked from a verify-only pass).

## Deployed surface (`:3000`)

Each fact labelled by what it actually shows:

- Listener: `ss -ltnp` → `node` pid **176825** on `0.0.0.0:3000` — one uninterrupted process across passes 57–70.
- Build tree: `dist/bin/duckbrain.js` mtime **2026-12-09 08:07 local (13:07Z)**; `find src bin -name '*.ts' -newer dist/bin/duckbrain.js` returns **0 files** → the BUILD TREE is fresh relative to the working tree.
- **The loaded JavaScript revision is UNVERIFIED**: `/health` carries no commit or build-id field, so process start plus dist mtime cannot prove which revision pid 176825 executes. **RELEASE-2026-12-01-001** stands as the row owing a rebuild-then-restart with provenance (ops lane last re-measured it at `b905e01f` and deferred the restart on in-flight lanes).

## Health payload

- One sample, no restart, no rebuild: 21:18Z → **HTTP 200** in 2.65 ms, `status=healthy`, `embedding.healthy=true` (`openai` / `qwen/qwen3-embedding-8b`), `keys_error=null`, `uptime=211,117s`. Adds a sample to the carried record; no second audit event appended.

## Other gates

- GitReins: no verdict binds tip `9dafeabb` — `git grep -l '<full-40-hex>' refs/gitreins/history -- '*/verdict.json'` → **exit 1**, empty (status captured before any pipeline). Store size **800** verdicts. Positive control: the same search for candidate `f11c4e33` → **exit 0**, `refs/gitreins/history:.gitreins/history/2026-12-09/3ac6d2bc/verdict.json`, so the store and pathspec are sound and the tip result is a real no-match. Candidate verdict `3ac6d2bc` is task-scoped and previously read FAIL under the INT-CI-103 cap class — disclosed, not credited candidate-wide. **RELEASE-2026-11-15-006** unchanged.
- Dogfood: newest battery is still `docs/dogfood/2026-11-26-231341-integration.md`; no battery binds candidate or tip → **RELEASE-2026-11-15-005** stands.
- Mirror: `git rev-list --left-right --count ghgitlab/main...origin/main` = **0 ahead / 165 behind** (163 at pass 69). One-sided lag with the authority strictly ahead; manual sync by design per `docs/ops-scheduled-scripts.md` — not divergence, nothing to reconcile.
- Board census from the committed file: **698 rows** = 602 complete + 65 pending + 15 in_progress + 16 blocked (`wc -l` = 698; `jq -r .status | sort | uniq -c` reconciled) — unchanged from pass 69.
- Contention: `contention-census.sh /home/kara/duckbrain` → **zero** runner matches naming the checkout; cwd owners are the `:3000` daemon family (176825 plus node helpers 2323883 / 2324044 / 4189610, and 204636 / 331374–331382). Newest wave manifest `duckbrain-foreman-2026-12-09-05-25-07` (mtime 02:10:34, `base_sha` `607c6c13`) names no worktree. No competing run launched.
- Docs gate: `pnpm run docs:check` → **exit 0**, `docs-check: OK — README.md + CHANGELOG.md + 141 docs/*.md files: fences balanced, local links resolve, Node/pnpm claims match package.json, evidence citations resolve by symbol`; the `--self-test` RED-arm read `self-test: RED arms flagged 4 defect classes + version drift + 4 unresolvable citation forms + a CHANGELOG fence, every GREEN arm passed`.

## Decision and gate order (driver's own refusal order)

NO CUT. Blocking gates in the order the release path hits them:

1. **Publish channel readiness UNVERIFIED** — registry 404 for the package name, zero repository Actions secrets, org/environment scopes not inspected, and the workflow's npm step (L85, token L77) precedes Release creation (L108–L112). Filing status: RELEASE-2026-11-15-001, owner-gated (not worker-executable), deferred to 2026-12-15.
2. **Release notes unprepped** — CHANGELOG `[1.2.0]` preamble stale (397/379/28/35/4 vs 1,165/75/107/25) and no Known-issues heading. RELEASE-2026-11-15-002.
3. Standing debts, not cut gates: deploy provenance RELEASE-2026-12-01-001, health coupling RELEASE-2026-11-16-002, v1.1.0 Release backfill RELEASE-2026-11-15-003, dogfood pedigree RELEASE-2026-11-15-005, CI flake RELEASE-2026-11-15-006 / INT-CI-106 / QA-DUCKBRAIN-033.

Authorization is not the blocker (standing minor authority, RELEASE-2026-10-26-001). No major bump is proposed: 0 breaking subjects and 0 breaking footers, and no owner confirmation is owed for v1.2.0. Both blocking gates are unchanged from passes 47–69; nothing this pass could move them: gate 1 is owner-money, gate 2 is worker-executable and already owned.

## Side effects

No tag created, moved or deleted; no Release object; no package publication; no image build or push; no service restart or unit action; no product file touched; no row created or closed; no audit event appended; wave budget 2 unused (verify-only lane, no worker dispatched).

## Planned writes (not yet claimed)

- Board carrier: rolling row RELEASE-2026-11-09-001 note append + structured `detail` refresh (pass 70, candidate, tip, CI run, census, health, deploy, ledger key).
- Ledger: `/releases/duckbrain/duckbrain-releng-2026-12-09-21-15-15-pass70` in namespace `releases`, domain `event`, minted after both carriers push.
- Delivery: report to the duckbrain-releng delivery thread after the ledger readback.

## Evidence table

| Gate | Probe | Reading | Status |
|---|---|---|---|
| Tip identity | `git rev-parse HEAD origin/main` | 9dafeabb both, tree clean | PASS |
| Product delta | filtered `git diff --name-only` f11c4e33..9dafeabb | 0 paths (21 unfiltered, all bookkeeping) | PASS (carry) |
| Semver census | census helper, v1.1.0-peeled..tip, rc 0 | 1,165 non-merge; 75/107/25; breaking 0; minor | PASS |
| Exact-SHA CI | check-runs at 9dafeabb | run 48401966146; test + docker success | PASS |
| CI stability | `gh run list --limit 40` | 37 S / 3 F, all known README-19-R4 arm | KNOWN-RED (below escalation) |
| Publish channel | `npm view` (exit 1) + Actions secrets | 404; 0 repo secrets; org/env unscoped | UNVERIFIED (owner-gated) |
| Version surfaces | package.json / lock / README / binary | 1.2.0 on all four | PASS |
| Release notes | CHANGELOG preamble | stale counts, no Known-issues heading | BLOCKER (RELEASE-2026-11-15-002) |
| Tags / Releases | ls-remote + `gh release list` | v1.0.0 Release only; v1.1.0 tag-only; no v1.2.0 | STANDING DEBT |
| Release tooling | tree inventory | workflow-only publisher, no repo release script | DOCTRINE GAP (carried) |
| Deploy provenance | dist mtime + `/health` | build tree fresh; loaded revision unprovable | UNVERIFIED (RELEASE-2026-12-01-001) |
| Docs gate | `pnpm run docs:check` | exit 0, 141 files, self-test arms sound | PASS |
