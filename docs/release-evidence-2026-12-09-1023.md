# DuckBrain release-readiness pass 50 — NO CUT; carry at candidate f11c4e33, tip 47fd8201 (tick duckbrain-releng-2026-12-09-10-21-06)

- Lane: duckbrain-releng (verify-only satellite). Measured 2026-12-09T10:23Z–10:32Z. Worker model per lane config: glm-5.3-flash/ollama-cloud — no workers dispatched (verify-only; wave budget 2 unused).
- Product root: `/home/kara/duckbrain`. Authority remote `origin` = https://github.com/wojons/duckbrain.git (forge: wojons/duckbrain, GitHub). Mirror `ghgitlab` = git@gitlab.readydedis.com:coding-hermes/duckbrain-mirror.git. Default branch `main`.
- Lane workdir `/home/kara/.hermes/stand-in/releng-lane/duckbrain/.coding-hermes/board` resolves to the product board `/home/kara/duckbrain/.coding-hermes/board` — no identity correction owed.
- Carrier sequence: this artifact first, rolling-row board carrier second, ledger record last, delivery after. This document claims phase 1 only.

## Lineage and ordinal

- Ledger family: namespace `releases`, keys `/releases/duckbrain/duckbrain-releng-<tick>[-passNN]`, enumerated this pass over `namespaces/releases/event/2026-12/*.jsonl`.
- Keys after pass 47 (`06-39-40-pass47`): `07-31-08-pass48` (numbered), then carrier-less bare fires `07-49-42`, `08-09-57`, `08-25-58`, `08-34-56`, `08-49-09`, `08-57-59`, `09-26-43`, `09-36-10`, then numbered `09-44-09-pass49`.
- Max numbered sibling = 49 → **this pass is ordinal 50**, minted as `/releases/duckbrain/duckbrain-releng-2026-12-09-10-21-06-pass50` after both carriers push.
- The bare siblings carry ordinals in prose only and committed nothing; they are named here so path-based lineage stays readable. No key for this tick existed before this pass (grep for `duckbrain-releng-2026-12-09-10-21-06` over the namespace returned nothing).
- Distinct fire, not a re-fire: newest prior decision key is `09-44-09-pass49` (record minted 09:51:21Z); this tick is a separate 10:21:06 dispatch and measures a state no prior record covers (the candidate-bound GitReins verdict below).

## Product identity and delta

- **Candidate unchanged**: `f11c4e33883f83a5eba3640e049f57ee530d7d65` (certified at pass 47's correction, carried by passes 48/49).
- Tip = `origin/main` = local `HEAD` = `47fd820127edd96941648f620fd87fd9c14cf0cd`; working tree clean; no unpushed commits.
- Product-path diff `f11c4e33..47fd8201` excluding `.coding-hermes/`, `releng/`, `reports/` = **0 paths**. The two intervening commits (`d1ac96fb` foreman closeout, `47fd8201` releng pass-47 correction) are board-only.
- Ship-path oracle re-read: `package.json` `files` = `["bin/duckbrain.js","claude/","dist/"]`. Shipped artifact tree identical across the carry.
- Consequence: **no fresh census owed** — the pass-47 census is carried, bound to the unchanged product tree.

## Census (carried, SHA-bound)

- Range `v1.1.0^{commit}(b65ba2e4)..f11c4e33` = **1119 non-merge** over 1190 total; feat 75, fix 107, perf 25 (material 207), test 47, docs 101, chore 301, ci 5, revert 1, style 1; recognized_conventional 663, other_conventional 396, non_conventional 60.
- Breaking: subjects 0, footers 0 → no major proposed. **Semver candidate: minor v1.2.0** (unchanged).
- Tip-inclusive count `v1.1.0..47fd8201` = 1121 non-merge (1119 product + 2 board commits landed after the candidate) — matches the bare-fire records' 1121.
- Artifact-drift note: the pass-47 artifact file documents bb653f72 / 1110 / run 48245271761 while the rolling row was corrected to f11c4e33 / 1119 / 48248608242 and no pass-47 artifact revision was committed. This artifact restores one artifact↔row binding at the corrected candidate; the earlier file stays as the historical record of the pre-correction measurement.

## CI truth (per exact SHA)

- **Candidate GREEN of record: run 48248608242** at `f11c4e33` (workflow CI, push on main, created 2026-12-09T07:02:30Z, completed success) — jobs `test` success, `docker` success, re-read live this pass.
- **Tip GREEN: run 48249901769** at `47fd8201` (created 2026-12-09T07:11:32Z, success) — jobs `test` success, `docker` success, read at the exact SHA.
- Window since: no new push runs (tip unchanged since 07:11Z).
- Last red in the window: **run 48243644625** at `6770351d` (pass-46 docs-only carrier) — `test` failure, `docker` skipped. Failing step is `Run tests`; failure summary `Test Files 1 failed | 363 passed (364)`, `Tests 3093 passed`, error `ENOTEMPTY: directory not empty, rmdir '/tmp/duckbrain-mcp-http-*/namespaces'` at `src/cli/http-mcp-dfmcphttp001.test.ts:53` (afterAll teardown, no assertion failure). Product-identical tree to the candidate (that commit adds one docs file). **Already owned by pending `INT-CI-105` (filed 06:50:15Z by the foreman, naming run 48243644625)** — no duplicate row filed. FLAKY-ARM TALLY for this arm across product-identical trees: 1 fail / 1 pass at pass-47 measurement (green at parent 45dbe5e2 and at bb653f72); unchanged since, so no tally move to report on the owning row.
- `release.yml` gate 1 ("tagged commit passed CI on main") is satiable at this tip.

## Publish channel — ABSENT (owner-gated, decisive, unchanged)

- Live probes this pass: `npm view duckbrain` → **E404** (`404 Not Found - GET https://registry.npmjs.org/duckbrain`); `gh api repos/wojons/duckbrain/actions/secrets` → `total_count 0`; `gh api .../environments` → `total_count 0`. `wojons` is a user account, so org-scoped secrets are structurally unavailable.
- Gate order re-read from `.github/workflows/release.yml`: (1) verify tagged commit passed CI on main → (2) build CLI for npm package → (3) publish package to npm (`NODE_AUTH_TOKEN: secrets.NPM_TOKEN`, guarded by `GITHUB_REF_NAME == v$version`) → (4) notes from CHANGELOG → (5) create Release (refuses an existing name). Publication precedes Release creation, so a v1.2.0 tag today passes gate 1 and dies at gate 3, reproducing the v1.1.0 orphan state.
- **RELEASE-2026-11-15-001 remains the decisive gate.**

## GitReins — first candidate-bound verdict measured (correction to passes 48/49)

- History ref `refs/gitreins/history` = `0d75d7c8b0358eb711233808ac6c1928df638c9e`. Full-40-char grep for `f11c4e33883f83a5eba3640e049f57ee530d7d65` now returns **1 hit**: `.gitreins/history/2026-12-09/3ac6d2bc/{verdict.json,proofs.json,commit.patch}`.
- Read out of the ref: `passed=false`, `pass_class=judged`, `.commit = f11c4e33…` — a **task-scoped verdict for DBR-004**, evaluated 2026-12-09T07:09:31Z.
  - tier1: PASS (secrets clean via gitleaks+builtin cross-check; tests scanner ok).
  - Criteria: all three DBR-004 criteria bands read **pass** (316-memory corpus, topK 10/50, harness limits backed by `src/mcp/tools/recall.ts:459` pool bound; README report link resolves; committed machine JSON figures match the report).
  - tier2: FAIL, `needs_review` **capped** by 2 unclassified `fix_verification` findings (an unresolvable flagged line in `vitest.integration.config.ts`; a pre-existing `recall.ts:459` region outside the graded diff) — the same evaluator-cap class tracked by **INT-CI-103**.
  - The same run also shows advisory injection-flag noise quoted from test output; it is scanner output, not a product finding.
- Classification: **task verdict at the candidate, FAIL-by-cap, NOT a candidate-wide product red, and NOT a release gate that a cut can satisfy.** No prior pass named it — passes 48/49 recorded "no candidate-bound verdict"; that statement is corrected here (their CI and census claims are unaffected).
- Ownership: DBR-004 (still `in_progress`, carries the verdict in its note, close path = re-judge after INT-CI-103, deferred 2026-12-14) and INT-CI-103 (pending). This lane files **no duplicate row**.
- Candidate-wide VCS gate remains hosted CI (green above). A candidate-wide readiness verdict still does not exist; that gap is stated, not filled.

## Dogfood and deployed surface

- Dogfood: newest battery remains `docs/dogfood/2026-11-26-231341-integration.md` — **no candidate-bound battery** → RELEASE-2026-11-15-005 stands.
- Deployed :3000 daemon: pid **176825**, `node bin/duckbrain.js http --port 3000 --bind-all --auth=apikey …`, started 2026-12-07 05:39:40 host-local (10:39:40Z); `/health` returns `status:healthy`, embedding provider healthy (`qwen/qwen3-embedding-8b`), `deadline_exceeded: []`.
- Served artifact `dist/bin/duckbrain.js` mtime **2026-12-07 17:27:27 -0500** — the dist tree was rebuilt ~7h AFTER the process started, so the in-memory code predates the file on disk. **18** files under `src/`/`bin/` (`*.ts`) are newer than dist (unchanged since pass 47). Loaded revision stays unverified beyond that class → **RELEASE-2026-12-01-001 stands** (rebuild-then-restart owed; this lane never restarts a service on this evidence).

## Tags, Releases, version surfaces

- `gh release list --repo wojons/duckbrain`: **v1.0.0 only** (Latest, 2026-09-21T20:05:43Z).
- Remote tags: v1.0.0 `769fe4ed` → peel `f985433d`; v1.1.0 `6def80e0` → peel `b65ba2e4`. **v1.2.0 absent locally and remotely**; no tag created, moved, or deleted.
- v1.1.0 carries no Release object → RELEASE-2026-11-15-003 stands.
- Version surfaces re-probed and consistent: `package.json` 1.2.0, `package-lock.json` root 1.2.0, README badge `version-1.2.0`, both CLI banners render from `readVersion()` (no literal), `.github/workflows/ci.yml:47` derives VERSION from package.json. **RELEASE-VERSION-001 stays complete.**
- `CHANGELOG.md` [1.2.0] preamble still claims **397 commits / 379 non-merge / 28 feat / 35 fix / 4 perf** versus measured **1121 / 1119 / 75 / 107 / 25** → **RELEASE-2026-11-15-002 stands** (refresh owed at the cut commit, with a `## Known issues` section from open QA/dogfood rows; the section also predates the DBR-004 and DBR-005 waves).

## Checkout contention census (hard preflight, 10:25Z)

- `/proc/*/cwd` sweep on separator-terminated prefix `/home/kara/duckbrain`: daemon 176825, MCP stdio servers 2323883 / 2324044 / 4189610, plus short-lived readers under `namespaces/releases/event/2026-12` (this pass's own greps) that were gone on re-read.
- No vitest, guard, selftest or judge process owns the checkout. Wave manifest `.coding-hermes/waves/duckbrain-foreman-2026-12-09-05-25-07.json` reads `status: delivered`, `finished_at 2026-12-09T07:10:00Z`, zero listed workers; both its rows (DBR-004, DBR-005) have landed their product work.
- Working tree clean at measurement; no sibling writer held the board this pass.
- This lane launched no build, test, judge, guard or worktree operation and touched no product file.

## Open blocker set (board read at the tip, 10:26Z)

- Board census: 697 rows — 602 complete, 64 pending, 15 in_progress, 16 blocked (95 nonterminal).
- Release-relevant nonterminal rows, class unchanged: **RELEASE-2026-10-26-001** (canonical cut contract, carries the standing minor-cut authority from the owner's 2026-11-11 ruling), RELEASE-2026-11-01-001, **RELEASE-2026-11-15-001 (decisive)**, -002, -003, -005, -006, RELEASE-2026-11-16-002, RELEASE-2026-12-01-001, INT-CI-103/-105, and the rolling row RELEASE-2026-11-09-001 (pending).
- No new blocker was measured this pass: the only red in the window is INT-CI-105's, the capped judge is owned by DBR-004 + INT-CI-103, and the deploy staleness is RELEASE-2026-12-01-001's. This lane files **no new rows**.

## Decision

- **NO CUT.** Authorization is not the blocker — the minor v1.2.0 cut carries standing releng authority per RELEASE-2026-10-26-001 (owner 2026-11-11). Mechanical gates in the driver's own order:
  1. **Exact-SHA CI green on main** — SATISFIED (48248608242 at f11c4e33; 48249901769 at tip).
  2. **Build CLI for npm package** — not exercised at a tag; package.json 1.2.0 matches the proposed tag string.
  3. **Publish package to npm** — **BLOCKED, owner-gated** (RELEASE-2026-11-15-001): E404 package, zero secrets, zero environments.
  4. **Release notes from CHANGELOG** — would emit the stale [1.2.0] preamble and omit DBR-004/-005 (RELEASE-2026-11-15-002).
  5. **Create Release** — unreachable until gate 3 passes.
- Standing product debts, not publication gates: deploy freshness (RELEASE-2026-12-01-001), dogfood pedigree (-005), v1.1.0 back-fill (-003), flake/gate close-outs (-006, RELEASE-2026-11-16-002, INT-CI-103/-105).
- Wave budget 2 unused: every remaining blocker is owner-gated or already foreman-owned; this lane verifies, it does not develop.

## Side effects

None on product or environment: no tag created, moved, or deleted; no Release object; no package publication or upload; no image build or push; no unit started, stopped, or restarted; no product file touched; no row created or closed. Board: one rolling-row note append + structured `detail` refresh + `updated_at` stamp.

## Mutations in order (this pass)

1. This evidence artifact, committed and pushed from the shared checkout with an explicit pathspec.
2. Board carrier: rolling row RELEASE-2026-11-09-001 — pass-50 note append, structured `detail` refresh (pass, candidate, tip CI, gitreins field corrected to the measured verdict), `updated_at` stamp; committed with an explicit pathspec and pushed; read back from origin/main.
3. Ledger record `/releases/duckbrain/duckbrain-releng-2026-12-09-10-21-06-pass50` in namespace `releases`, minted AFTER both carriers push, citing only SHAs that already exist.
4. Delivery of this pass's decision and evidence table to the scheduler delivery channel, after the ledger readback.
