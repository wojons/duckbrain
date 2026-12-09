# DuckBrain release-readiness pass 47 — NO CUT; candidate REBOUND to green tip bb653f72 (tick duckbrain-releng-2026-12-09-06-39-40)

- Lane: duckbrain-releng (verify-only satellite). Measured 2026-12-09T06:44Z–07:00Z. Worker model per lane config: glm-5.3-flash/ollama-cloud — no workers dispatched (verify-only; wave budget 2 unused).
- Product root: `/home/kara/duckbrain`. Authority remote: `origin` = https://github.com/wojons/duckbrain.git (forge: wojons/duckbrain, GitHub). Mirror: `ghgitlab` = git@gitlab.readydedis.com:coding-hermes/duckbrain-mirror.git. Default branch `main` (confirmed by prior `ls-remote --symref`; tip matched by `git ls-remote origin refs/heads/main` this pass).
- Lane workdir `/home/kara/.hermes/stand-in/releng-lane/duckbrain/.coding-hermes/board` resolves through `readlink -f` to the real product board `/home/kara/duckbrain/.coding-hermes/board` — no identity correction owed this pass.
- Carrier sequence: this artifact first, rolling-row board carrier second, ledger record last, delivery after. This document claims phase 1 only.

## Lineage and ordinal

- Established ledger family: namespace `releases`, keys `/releases/duckbrain/duckbrain-releng-<tick>[-passNN]`, enumerated 06:52Z over `namespaces/releases/event/2026-12/*.jsonl`.
- Keys through 2026-12-09: `01-17-29-pass41`, bare `02-02-49`, `02-59-13-pass42`, `03-20-35-pass43`, `04-34-32-pass44` (+ `/correction`), bare `04-56-28`, bare `05-31-46`, `05-48-57-pass45`, `06-16-45-pass46` (+ `/correction`). No key for this tick before this pass; no `pass47` string anywhere in the partition.
- Global ordinal 46 → **47**. This pass mints `/releases/duckbrain/duckbrain-releng-2026-12-09-06-39-40-pass47` AFTER both carriers push.
- Not a re-fire: pass 46 ran under tick `duckbrain-releng-2026-12-09-06-16-45` (artifact `docs/release-evidence-2026-12-09-0616.md`, commit 6770351d; board carrier 45dbe5e2). This tick is a distinct 06:39:40 fire, 23 minutes later, and it measures a product delta the pass-46 record explicitly predicted would arrive ("the next pass owes a candidate rebind + fresh census").

## Product identity and delta

- **Candidate REBOUND**: `09504c8c73509db5cf7903f454acc527ae6e4049` (held from pass 36 through pass 46) → **`bb653f7262232a3484b203a88970a960214cb5a3`**.
- Tip == `origin/main` == local `HEAD` == remote `ls-remote` at freeze 06:52Z; working tree clean except the foreman's in-flight board writes (below).
- Window `6bd5cdbc..bb653f72` = **7 non-merge commits**: 5 product + 2 bookkeeping (pass-46 artifact 6770351d, pass-46 board carrier 45dbe5e2).
- The 5 product commits are the DBR-005 wave landing (worktree `/home/kara/worktrees/duckbrain-DBR-005`, wave manifest base 607c6c13):
  - `cf640fe7` fix(http): register `/api/memories/search` before the `/:id` route — `src/http/routes/memories.ts` (515 lines rewritten), `src/http/readLedger.ts`, `src/surface/capabilities.ts`, new test file.
  - `26b67f3d` feat(http): fresh-install unscoped reads answer 400 naming the missing namespace — new `src/http/routes/defaultNamespaceGuard.ts` (94 lines), `src/http/routes/keys.ts`, `src/http/routes/memories.ts`, new test file.
  - `0fe16b8a` docs(api): document the search route and the fresh-install error contract (`docs/api/http-api.md`, docs-examples classifications).
  - `3b08aef0`, `bb653f72` test(http): fixture/teardown hardening around the new guard (one carries the `test-counts.json` counter bump).
- Ship-path oracle (manifest re-read at this tip): `package.json` `files` = `["bin/duckbrain.js","claude/","dist/"]`; no `docs/`, `src/`, or `tests/` path can reach the published artifact. The product behaviour does ship, because `src/` is compiled into `dist/` at release time.
- Classification: **shipped product moved** → candidate rebind required and performed; census and gates re-derived below, nothing carried blind.

## Census (re-derived, census helper, exit 0)

- `conventional-commit-census.py /home/kara/duckbrain b65ba2e475c106c815d2baab4291983863616e55 bb653f7262232a3484b203a88970a960214cb5a3` → `non_merge_total=1110`, `sum_check=1110 (must equal 1110)`, `bump_rule=minor`.
- Buckets: feat 73, fix 106, perf 25 (material 204), test 46, docs 98, chore 299, ci 5, revert 1, style 1; recognized_conventional 654, other_conventional 396 (board 318, dogfood 22, ops 14, releng 10, evidence 7, qa 7, tables 5, pm 5), non_conventional 60.
- Range `v1.1.0^{commit}..bb653f72` = 1181 total commits (71 merges excluded from the buckets) / 1110 non-merge.
- Delta vs pass 46 (1103 at 6bd5cdbc): **+7 non-merge** — feat +1, fix +1, test +2, docs +2, chore +1.
- Breaking: `breaking_subjects=0`, `breaking_footers=0` → no major proposed, no owner escalation earned. Semver candidate: **minor v1.2.0** (unchanged).

## CI truth at the tip (per exact SHA)

- **GREEN of record: run 48245271761** at `bb653f7262232a3484b203a88970a960214cb5a3` (workflow CI, event push, branch main, created 2026-12-09T06:37:56Z, completed success). Check-runs at that exact SHA read live 06:52Z: `test` 148102076156 success (06:42:44Z), `docker` 148104197290 success (06:43:32Z) — 2/2.
- Window runs: 48243644625 at 6770351d (pass-46 docs commit) FAILED; 48243930638 at 45dbe5e2 success; 48245271761 at bb653f72 success.
- The 6770351d red is **already owned**: the foreman filed `INT-CI-105` at 06:50:15Z (uncommitted on the board at measurement time) naming run 48243644625, `src/cli/http-mcp-dfmcphttp001.test.ts` afterAll `ENOTEMPTY` rmdir of `/tmp/duckbrain-mcp-http-*`, classified diff-orthogonal (green at parent 45dbe5e2 and at bb653f72). This lane files no duplicate.
- `release.yml` gate 1 ("Verify the tagged commit passed CI on main") is SATISFIABLE at this tip: the push-to-main run bound to this exact SHA concluded success.

## Publish channel — ABSENT (owner-gated, decisive, unchanged)

- Probed live this pass (06:52Z): `npm view duckbrain` → **E404** (name never published); `gh secret list --repo wojons/duckbrain` → empty (zero Actions secrets); `gh api .../environments` → `total_count 0`; `gh api .../actions/variables` → `total_count 0`. `wojons` is a user account, so org-scoped secrets are structurally unavailable.
- The repository's own documentation states the requirement explicitly: `README.md:78` and `docs/release-artifact-scope.md:20-24` — publication needs an `NPM_TOKEN` secret and **owner authorization**; "the step's presence is not evidence that a package has been published".
- Gate order re-read from `.github/workflows/release.yml` this pass: (1) verify tagged commit passed CI on main → (2) build CLI for npm package → (3) publish package to npm (step env `NODE_AUTH_TOKEN: secrets.NPM_TOKEN`, guard `GITHUB_REF_NAME == v$version`) → (4) write release notes from CHANGELOG → (5) create Release (refuses if the Release already exists). Publish precedes Release creation, so a v1.2.0 tag today passes gate 1, dies at gate 3, and repeats the v1.1.0 orphan-tag state.
- **RELEASE-2026-11-15-001 remains the decisive gate.**
- Tooling inventory (root, recursive): `.github/workflows/{ci,perf-baseline,recall-benchmark,release}.yml`; no `scripts/release*`, no `.goreleaser*`, no Makefile, no `release` npm script. `ci.yml`'s docker job builds with `push: false` and no registry configured → image publication is not part of any release path. `release.yml` is the only publisher.

## Tags, Releases, version surfaces

- `gh release list --repo wojons/duckbrain`: **v1.0.0 only** (Latest, published 2026-09-21T20:05:43Z).
- Remote tags: v1.0.0 `769fe4ed` → peel `f985433d`; v1.1.0 `6def80e0` → peel `b65ba2e4`. Local annotated tag objects match the forge refs (both `git cat-file -t` = `tag`). **v1.2.0 absent** locally and remotely; no tag created, moved, or deleted by this pass.
- v1.1.0 carries no Release object → RELEASE-2026-11-15-003 stands.
- Version surfaces: `package.json` 1.2.0; `package-lock.json` root and `packages[""]` 1.2.0; `git grep -F 1.1.0` over README/package.json/bin/dist/ci.yml returns no hits. RELEASE-VERSION-001 stays complete.
- `CHANGELOG.md` [1.2.0] preamble still claims **397 commits / 379 non-merge / 28 feat / 35 fix / 4 perf** versus measured **1181 / 1110 / 73 / 106 / 25** → RELEASE-2026-11-15-002 stands (refresh owed at the cut commit only).
- **New uncited material for that notes refresh**: the [1.2.0] section predates the DBR-005 wave and cites neither the `/api/memories/search` route-ordering fix (search no longer resolving as a memory id) nor the fresh-install 400 contract naming the missing `namespace` parameter. The notes also owe a `## Known issues` section sourced from the open QA/dogfood rows (DOGFOOD-033/-036/-037/-038/-040, QA-DUCKBRAIN-033/-034, INT-CI-097/-102/-104/-105).

## GitReins, dogfood, deployed surface

- GitReins history ref `refs/gitreins/history` = `6a8b03dc00be64f4f26899fca8829a1dca2d8072` with **798** verdict.json files. Full-40-char grep for `bb653f7262232a3484b203a88970a960214cb5a3` → **0 matches: no candidate-bound verdict** (none binds 09504c8c either).
- Nearest task-scoped bindings, disclosed and NOT credited: `.gitreins/history/2026-12-08/4aaef12b` → commit 8c6ea6cb, passed=false, pass_class=degraded (tier1 tests-step timeout flake); `.gitreins/history/2026-12-08/efe429e9` → commit 9bf04105, passed=false, judged. Hosted CI is the candidate-wide gate and is GREEN at the tip.
- Dogfood: newest battery remains `docs/dogfood/2026-11-26-231341-integration.md` (`ls -t` first) → no candidate-bound battery → RELEASE-2026-11-15-005 stands.
- Deployed :3000 daemon: **pid 176825**, started 2026-12-07 05:39:40 (host-local), `node bin/duckbrain.js http --port 3000 --bind-all --auth=apikey …`, unchanged. Served artifact `dist/bin/duckbrain.js` mtime 2026-12-07 17:27:27 -0500 — i.e. the dist tree was rebuilt AFTER the process started, so the in-memory code predates the file on disk. **18** files under `src/`/`bin/` (`*.ts`) are newer than dist (was 10 at pass 46; the 5 new product commits added 8). Loaded revision stays unverified beyond that class → RELEASE-2026-12-01-001 stands, now quantified at 18 (rebuild-then-restart owed; this lane never restarts a service on this evidence).

## Checkout contention census (hard preflight, 06:44Z)

- `/proc/*/cwd` sweep on separator-terminated prefix `/home/kara/duckbrain`: ambient pids 176825 (the :3000 daemon), 2323883 / 2324044 / 4189610 (MCP stdio servers), plus 2708715 / 2708840 / 2914906 / 2914907 / 2914908 (short-lived CLI/MCP helpers, gone on re-read) and 2914782 / 2914787 (cwd `namespaces/muster`).
- One live non-MCP process: pid **2772416**, `node --import tsx bin/duckbrain.ts http --port=28232 --auth=apikey --auth-file=/mnt/ssd/tmp/duckbrain-bug039-*/auth.json`, elapsed ~5m at 06:44Z, parent reparented to `systemd --user`. It is an ad-hoc BUG-039 probe instance on a non-default port with its own auth file, not a build, test, judge, or guard on the candidate. No vitest/guard/selftest process owns the checkout this pass.
- Wave manifest: newest `.coding-hermes/waves/duckbrain-foreman-2026-12-09-05-25-07.json` (mtime 2026-12-09 00:40:48 -0500, base 607c6c13, wave_size 2, rows DBR-004 + DBR-005). **DBR-005's product work has since merged** (the 5 commits above); **DBR-004** (`scripts/recall-benchmark/`) did not land in this window. Both board rows still read `pending` / `worker_status: in_progress` — a foreman close-out debt, not a release gate.
- This lane launched no build, test, judge, or guard; it touched no worktree and no product file.
- Write side: the board was dirty with a sibling foreman's in-flight rows at measurement (`M .coding-hermes/board/{tasks,events}.jsonl`; `INT-CI-105` added 06:50:15Z, event id 9087). Reconciled before staging — see the carrier note below.

## Open blocker set (board read at the tip, 06:52Z)

- Board census: 95 nonterminal rows — 16 blocked, 13 in_progress, 66 pending.
- Release-relevant nonterminal rows, class unchanged from pass 46: **RELEASE-2026-10-26-001** (canonical cut contract; carries the standing minor-cut authority — owner ruling 2026-11-11), RELEASE-2026-11-01-001, **RELEASE-2026-11-15-001 (decisive)**, -002, -003, -005, -006, RELEASE-2026-11-16-002, RELEASE-2026-12-01-001, INT-CI-096/-097/-099/-102/-103/-104/-105, DOGFOOD-033/-036/-037/-038/-040, QA-DUCKBRAIN-033/-034. Rolling row RELEASE-2026-11-09-001 pending.
- No new blocker was measured that lacks an owner: the only new red since pass 46 (run 48243644625 at 6770351d) was filed as INT-CI-105 by the foreman before this pass measured it, so this lane files **no duplicate row**.
- Ownership note carried for the foreman: DBR-005's shipped work is merged at bb653f72 with exact-SHA CI green, while its board row is still `pending`; DBR-004's scope is unmerged. This is close-out, not new work.

## Decision

- **NO CUT.** Authorization is not the blocker — the minor v1.2.0 cut carries standing releng authority per RELEASE-2026-10-26-001 (owner 2026-11-11). Mechanical gates in the release driver's own order:
  1. **Exact-SHA CI green on main** — SATISFIED (run 48245271761 at bb653f72; test + docker success, read at the exact SHA).
  2. **Build CLI for npm package** — not exercised at a tag this pass; `package.json` version 1.2.0 already matches the proposed tag string, and `dist/` is the tree the gate builds.
  3. **Publish package to npm** — **BLOCKED, owner-gated** (RELEASE-2026-11-15-001): npm E404, zero repository secrets, zero environments/variables, user-owned account, and the repo's own docs require owner authorization for first publication.
  4. **Release notes from CHANGELOG** — would emit the stale `[1.2.0]` preamble and omit the DBR-005 changes (RELEASE-2026-11-15-002); the refresh is owed at the cut commit and must carry a `## Known issues` section from the open QA/dogfood rows.
  5. **Create Release** — unreachable until gate 3 passes; the workflow also refuses an existing Release name, so the tag cannot be worked around after the fact.
- Standing product debts, NOT publication gates: deploy freshness (RELEASE-2026-12-01-001, 18 files), dogfood pedigree (RELEASE-2026-11-15-005), v1.1.0 back-fill decision (RELEASE-2026-11-15-003), flake/gate close-outs (RELEASE-2026-11-15-006, RELEASE-2026-11-16-002, INT-CI-096/-097/-099/-102/-103/-104/-105, DOGFOOD-033/-036/-037/-038/-040).
- Row writes this pass: rolling row RELEASE-2026-11-09-001 gets a pass-47 note append plus a structured `detail` refresh rebinding pass 46's `09504c8c / 1103 / 48239937969` to `bb653f72 / 1110 / 48245271761`. **No new rows.** Wave budget 2 unused — every remaining blocker is owner-gated or foreman-owned, and this lane does not develop.

## Side effects

None on product or environment: no tag created, moved, or deleted; no Release object; no npm publish or pack upload; no image build or push; no unit started, stopped, or restarted; no product file touched; no row created or closed. Board: one rolling-row note append + structured detail refresh + `updated_at` stamp.

## Mutations in order (this pass)

1. This evidence artifact, committed and pushed from the shared checkout with an explicit pathspec.
2. Board carrier: rolling row RELEASE-2026-11-09-001 — `foreman_note` pass-47 append, `detail` structured refresh, `updated_at` stamp; committed with an explicit pathspec and pushed; read back from origin/main.
3. Ledger record `/releases/duckbrain/duckbrain-releng-2026-12-09-06-39-40-pass47` in namespace `releases`, minted AFTER both carriers push, citing only SHAs that already exist.
4. Delivery of this pass's decision and evidence table to the scheduler delivery channel, after the ledger readback.
