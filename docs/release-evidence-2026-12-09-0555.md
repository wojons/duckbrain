# DuckBrain release-readiness pass 45 — carry at green tip c3174bc6 (tick duckbrain-releng-2026-12-09-05-48-57)

- Lane: duckbrain-releng (verify-only satellite). Recorded 2026-12-09T05:55Z. Worker model per lane config: glm-5.3-flash/ollama-cloud (no workers dispatched; verify-only; wave budget 2 unused).
- Product root: /home/kara/duckbrain. Authority remote: origin = https://github.com/wojons/duckbrain.git (forge: wojons/duckbrain, GitHub). Mirror remote ghgitlab exists; release authority is origin. Default branch: main.
- Lane workdir /home/kara/.hermes/stand-in/releng-lane/duckbrain resolves its board symlink to /home/kara/duckbrain/.coding-hermes/board (real product board, `readlink -f` resolves through).
- Carrier sequence: this artifact first, rolling-row carrier second, ledger record last, delivery after. This artifact claims phase 1 only.

## Lineage and ordinal

- Established ledger family: namespace `releases`, keys `/releases/duckbrain/duckbrain-releng-<tick>[-passNN]`, enumerated 05:52Z from `/home/kara/duckbrain/namespaces/releases/event/2026-12/{current.jsonl,0001.jsonl}`.
- Prior ordinals today: pass 41 = `duckbrain-releng-2026-12-09-01-17-29-pass41`; pass 42 = `...02-59-13-pass42`; pass 43 = `...03-20-35-pass43`; pass 44 = `...04-34-32-pass44` (+ a `.../pass44/correction` record). Bare read-only fires in between: `02-02-49`, `04-56-28`, `05-31-46`. Yesterday's last carrier pass was 39 (`...2026-12-08-22-04-38-pass39`, artifact d538287d, board 047fdf02).
- No key exists for tick `2026-12-09-05-48-57`: this is a new dispatch, minted as `duckbrain-releng-2026-12-09-05-48-57-pass45` after both carriers push. Global ordinal 44 → 45.
- The immediately prior fire (`05-31-46`) recorded the tip at 607c6c13 with its CI run IN PROGRESS. This pass closes that open leg: exact-SHA CI at 607c6c13 is now success (run 48237580455), and the tip has since advanced to c3174bc6 with its own green run.

## Product identity

- Certified candidate UNCHANGED: 09504c8c73509db5cf7903f454acc527ae6e4049 (pass-36 rebound, product-certified), `git cat-file -e` valid.
- Tip = c3174bc662a1959e5f7f40f5a044abc58cefc771 == origin/main == local HEAD (fetch + rev-parse 05:49Z; both sides identical, no unpushed or behind delta).
- Delta since the pass-39 certified tip ab878865b6767e540e32ea03301eb0221efd1e42 = 4 commits: d538287d (pass-39 evidence doc), 047fdf02 (pass-39 board carrier), 607c6c13 (docs(design) HMF4 memfab-handbook adoption, 27 files), c3174bc6 (foreman board/wave-manifest carrier).
- Filtered diff ab878865..c3174bc6 excluding `.coding-hermes`, `releng`, `reports` = 27 paths, ALL under `docs/design/memfab-handbook/` (print-ready PDFs, per-page PDF/PNG, fonts + their license texts, HTML sources) plus `docs/release-evidence-2026-12-08-2204.md`.
- Ship-path oracle applied to the only non-bookkeeping commit (607c6c13): `package.json` `files` = [`bin/duckbrain.js`, `claude/`, `dist/`]; `npm pack --dry-run --json` at the tip lists 408 files / 1,136,317 B tarball / 3,991,702 B unpacked and **0 paths beginning `docs`**. The handbook can therefore not reach the published artifact.
- Classification: **unchanged shipped product** (docs-class + bookkeeping only). Measurements carried where still valid; every feasible gate re-derived at this tip.

## Census re-derived at the tip (not carried blind)

- `python3 <skill-dir>/scripts/conventional-commit-census.py /home/kara/duckbrain b65ba2e475c106c815d2baab4291983863616e55 c3174bc662a1959e5f7f40f5a044abc58cefc771` → process exit 0 (captured without a pipe), `non_merge_total=1099`, `sum_check=1099 (must equal 1099)`, `bump_rule=minor`.
- Buckets: feat 72, fix 105, perf 25 (material 202), test 44, docs 94, chore 296, ci 5, revert 1, style 1, other_conventional 396 (board 318, dogfood 22, ops 14, releng 10, evidence 7, qa 7, tables 5, pm 5), non_conventional 60, recognized_conventional 643.
- Breaking: `breaking_subjects=0`, `breaking_footers=0` → no major proposed, no owner escalation earned.
- Baseline ancestry: remote v1.1.0 annotated tag 6def80e0 → peel b65ba2e475c106c815d2baab4291983863616e55 (range base, excluded); total commits in range 1170, non-merge 1099.
- Delta vs the pass-39 census (1095 at ab878865): +4 non-merge — the two pass-39 carriers, the handbook docs commit, one board carrier. Material counts identical (72/105/25). Semver candidate unchanged: **minor v1.2.0**.

## CI truth at the tip (per exact SHA, live this pass)

- **GREEN of record: run 48238189420** (event push, branch main, created 2026-12-09T05:43:32Z, completed success) at c3174bc662a1959e5f7f40f5a044abc58cefc771. Check-runs at that exact SHA: `test` 148078408937 success, `docker` 148080245247 success (2/2).
- Prior tip resolved: 607c6c13 → run 48237580455 success (2026-12-09T05:38:46Z); 047fdf02 → run 48174057629 success (2026-12-08T22:13:43Z).
- Green streak: **14 consecutive push-to-main runs** since the docs-gate fix 8c6ea6cb, now extending through 48174057629@047fdf02, 48237580455@607c6c13, 48238189420@c3174bc6. Last red remains 48054578985@59c8787b.
- release.yml gate 1 ("Verify the tagged commit passed CI on main", workflow file lines 34-56) is **SATISFIABLE at this tip**.

## Publish channel — ABSENT (owner-gated), widened probes this pass

- Live probes 05:53Z: `npm view duckbrain` → **E404** (the name has never been published). Repo Actions secrets: `gh secret list --repo wojons/duckbrain` → empty; `gh api repos/wojons/duckbrain/actions/secrets` → `total_count` 0. **`gh api repos/wojons/duckbrain/environments` → `total_count` 0** (this closes the "an environment-scoped secret may exist" caveat raised in the pass-44 correction). `gh api .../actions/variables` → `total_count` 0. `wojons` is a USER account (established pass 35), so organization-scoped secrets are structurally unavailable.
- Gate order read from the workflow source this pass (`.github/workflows/release.yml`): step 1 verify CI on main → step 2 setup + "Build CLI for npm package" → step 3 **"Publish package to npm"** (`NODE_AUTH_TOKEN: secrets.NPM_TOKEN`, plus a `GITHUB_REF_NAME` == `v$version` guard) → step 4 notes from CHANGELOG → step 5 "Create Release". npm publish precedes Release creation, so a tag push today lands a public tag and dies at step 3.
- **RELEASE-2026-11-15-001 remains the decisive gate.** v1.1.0 is the standing proof of this failure shape: tag present on origin, no Release object.

## Tags, Releases, version surfaces

- `gh release list --repo wojons/duckbrain`: **v1.0.0 only** (published 2026-09-21T20:05:43Z, `assets` = 0). Remote tags: v1.0.0 (769fe4ed → peel f985433d), v1.1.0 (6def80e0 → peel b65ba2e4); **v1.2.0 absent**. Local tags match the forge refs exactly (same object/peel pairs), so there is no local/remote tag divergence to reconcile this pass. RELEASE-2026-11-15-003 (v1.1.0 tag-only back-fill decision) stands.
- Version surfaces re-read: `package.json` = 1.2.0; `package-lock.json` top-level and `packages[""].version` = 1.2.0. `git grep -F 1.1.0` over README.md, package.json, bin/, dist/, .github/workflows/ci.yml → **zero hits**. RELEASE-VERSION-001 stays complete.
- `CHANGELOG.md` `## [1.2.0] - 2026-11-03` preamble still claims 397 commits / 379 non-merge / 28 feat / 35 fix / 4 perf versus measured 1099 / 72 / 105 / 25 at this tip → **RELEASE-2026-11-15-002 stands**; the refresh is owed at the cut commit only.

## GitReins, dogfood, deployed surface

- GitReins: `git grep -c c3174bc6...cefc771 refs/gitreins/history` (full 40-char SHA) → exit 1, zero hits. **No candidate-bound verdict exists.** Task-scoped verdicts disclosed but not credited candidate-wide: `.gitreins/history/2026-12-07/d45d5e1b` (binds dad311bc, DOGFOOD-039, passed=false), `.gitreins/history/2026-12-08/031e266e` (binds b7e4b6ed, DOGFOOD-035, passed=false). Hosted CI remains the candidate-wide gate and is GREEN at the tip.
- Dogfood: newest battery is still `docs/dogfood/2026-11-26-231341-integration.md` (`ls -t` first entry, unchanged since pass 28) → no candidate-bound battery → **RELEASE-2026-11-15-005 stands**. Known-issues source for eventual cut notes: QA-DUCKBRAIN-033/-037/-038/-039, DOGFOOD-033/-040 in progress; INT-CI-096/-097/-102/-103/-104 pending or in progress (board read at the tip).
- Deployed :3000 listener **pid 176825 unchanged**, bound 0.0.0.0:3000, cwd /home/kara/duckbrain. Served artifact `dist/bin/duckbrain.js` mtime 2026-12-07T17:27:27Z; `bin/duckbrain.js` wrapper mtime 2026-11-06T23:21:10Z; 10+ `src/**/*.ts` files are newer than dist (runtime files include src/cli/human.ts, src/cli/query.ts, src/cli/namespace-guard.ts). The loaded revision therefore stays unverified beyond the artifact-vs-source class → **RELEASE-2026-12-01-001 stands** (rebuild-then-restart owed; never restart on this evidence alone).

## Checkout contention census (hard preflight, 05:53Z)

- `/proc/*/cwd` prefix sweep `/home/kara/duckbrain`: 4 ambient pids — 176825 (the :3000 daemon), 2323883 / 2324044 / 4189610 (MCP stdio servers). Four transient pids seen mid-sweep (1438344-1438347) were this session's own `npm pack --dry-run` helpers and had exited. `pgrep -af 'vitest|gitreins guard|tsc |npm run build'` → no matches. No build, test, judge, or guard owns the checkout; no competing run launched; no worker worktree touched.
- Working tree clean (`git status --porcelain` empty) at the start of the pass; commits below use explicit pathspecs.

## Open blocker set (board read at origin/main tip, 05:52Z)

- Nonterminal census from `jq -r '.status' tasks.jsonl | sort | uniq -c`: 65 pending, 13 in_progress, 16 blocked, 602 complete.
- Release-relevant: RELEASE-2026-10-26-001 pending (canonical cut contract; standing minor-cut authority recorded, owner 2026-11-11; its agent-safe (A) half landed 2026-11-03), RELEASE-2026-11-01-001 pending, RELEASE-2026-11-15-001 pending (decisive), -002 pending, -003 pending, -005 pending, -006 pending, RELEASE-2026-11-16-002 pending, RELEASE-2026-12-01-001 pending, INT-CI-096/-097/-102/-103/-104, DOGFOOD-033/-040. Rolling row RELEASE-2026-11-09-001 pending (last refreshed at pass 39, binding tip ab878865).

## Observations carrying no new row

- 607c6c13 committed **12 MB** of binary design artifacts (27 files: PDFs, per-page PNGs, TTFs and their license texts) into the public repository. It is a deliberate "adopt ... (settle, unblock agent)" commit for the memfab handbook deliverable, the pack oracle proves none of it ships (0 `docs` paths in the tarball), and no board row owns repo weight. Recorded here as an observation only — filing would re-dispatch settled work. If repo weight becomes a release concern, it belongs to a repo-hygiene row, not to the cut.
- The pass-44 correction's caveat ("an environment or organization secret may still exist") is now measured closed for this repository: environments 0, variables 0, user-owned account.

## Decision

- **NO CUT, unchanged shipped product.** AUTHORIZATION is NOT the blocker (minor v1.2.0 carries standing releng authority per RELEASE-2026-10-26-001, owner ruling 2026-11-11). Mechanical gates in the release driver's OWN order (`.github/workflows/release.yml`):
  1. **Exact-SHA CI green on main** — SATISFIED (run 48238189420 at c3174bc6, test + docker success).
  2. **Build CLI for npm package** — not exercised at a tag; package.json version 1.2.0 already matches the proposed tag string.
  3. **Publish package to npm** — **BLOCKED, owner-gated** (RELEASE-2026-11-15-001): no `NPM_TOKEN` in any reachable credential scope, name never published, first publication requires owner confirmation.
  4. **Notes from CHANGELOG** — would emit the stale `[1.2.0]` preamble; the refresh is owed at the cut commit (RELEASE-2026-11-15-002), and notes MUST carry a `## Known issues` section sourced from the open QA/dogfood rows.
  5. **Create Release** — unreachable until step 3 passes; a tag pushed now would repeat the v1.1.0 orphan-tag state.
- Standing product debts, NOT publication gates: deploy freshness (RELEASE-2026-12-01-001), dogfood pedigree (RELEASE-2026-11-15-005), v1.1.0 back-fill decision (RELEASE-2026-11-15-003), flake/gate closeouts (RELEASE-2026-11-15-006, RELEASE-2026-11-16-002, INT-CI-096/-097/-102/-103/-104, DOGFOOD-033/-040).
- Row writes this pass: the rolling row RELEASE-2026-11-09-001 gets a pass-45 note append plus a structured detail refresh (its binding was stale by four fires and four commits: ab878865/1095/48149460329 → c3174bc6/1099/48238189420). **No new rows**: every re-measured finding tracks an existing open row (duplicate-dispatch dedupe). Wave budget 2 unused — every remaining blocker is owner-gated or foreman-owned, and this lane does not develop.

## Side effects

None on product or environment. No tag created, moved, or deleted; no Release object; no npm publish; no image build or push; no unit started, stopped or restarted; no product file touched. Board: one rolling-row note append + detail refresh + updated_at stamp.

## Mutations in order (this pass)

1. This evidence artifact, committed and pushed from the shared checkout with an explicit pathspec.
2. Board carrier: rolling row RELEASE-2026-11-09-001 — `foreman_note` pass-45 append, `detail` structured refresh, `updated_at` stamp; committed with an explicit pathspec and pushed; read back from origin/main.
3. Ledger record `/releases/duckbrain/duckbrain-releng-2026-12-09-05-48-57-pass45` in namespace `releases`, minted AFTER both carriers push, citing only SHAs that already exist.
4. Delivery of this pass's decision and evidence table to the scheduler delivery channel, after the ledger readback.

## Dated correction — mid-pass tip advance (recorded 2026-12-09T05:57Z)

- The measured product tip of this pass is c3174bc662a1959e5f7f40f5a044abc58cefc771 (green: run 48238189420, test + docker success). While this pass was writing its artifact, the sibling foreman tick committed **d2324f64** into the same shared checkout ("chore(board): tick duckbrain-foreman-2026-12-09-05-25-07 — rows DBR-004/DBR-005 in_progress, dispatch channel + seat notes"), a 2-line change to `.coding-hermes/board/tasks.jsonl` only.
- Delta class: **bookkeeping** — zero shipped paths, so the census, the candidate binding and the NO-CUT decision are unchanged and are not re-derived. Per-SHA CI lines for the window: c3174bc6 → run 48238189420 success; d2324f64 → run 48239397073 IN PROGRESS at 05:56Z (product CI, not a verdict); this artifact's own carrier 872683a8 → run 48239710223 IN PROGRESS. Neither pending run is claimed as green.
- No sibling product work was pushed over: d2324f64 was already committed locally before this artifact's commit, and this pass pushed only its own path.

