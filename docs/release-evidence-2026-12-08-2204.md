# DuckBrain release-readiness pass 39 — carry at green tip (tick duckbrain-releng-2026-12-08-22-04-38)

- Lane: duckbrain-releng (verify-only satellite). Recorded 2026-12-08T22:12Z. Worker model per lane config: glm-5.3-flash/ollama-cloud (no workers dispatched; verify-only; wave budget 2 unused).
- Product root: /home/kara/duckbrain. Authority remote: origin = https://github.com/wojons/duckbrain.git (forge: wojons/duckbrain, GitHub). Mirror remote ghgitlab exists; release authority is origin. Default branch main.
- Carrier sequence: this artifact first, rolling-row carrier second, ledger record last, delivery after. This artifact claims phase 1 only.

## Lineage and ordinal

- Established ledger family: namespace `releases`, keys `/releases/duckbrain/duckbrain-releng-<tick>[-passNN]`, enumerated 22:08Z from `/home/kara/duckbrain/namespaces/releases/event/2026-12/current.jsonl` (15 keys for 2026-12-08).
- Prior ordinals: pass 37 = `duckbrain-releng-2026-12-08-18-46-13-pass37` (19:06:24Z, carrier at tip b06a595b). Pass 38 = `duckbrain-releng-2026-12-08-21-00-44-pass38` (21:13:17Z, read-only, no carrier). Bare read-only fires in between: `20-38-20` (20:44:16Z), `21-30-58` (21:36:42Z). This fire is **pass 39**, minted as `duckbrain-releng-2026-12-08-22-04-38-pass39` after both carriers push.
- No key exists for tick `2026-12-08-22-04-38` before this pass: this is a new dispatch carrying the prior decision, not a re-fire of the same tick.

## Product identity

- Certified candidate UNCHANGED: 09504c8c73509db5cf7903f454acc527ae6e4049 (pass-36 rebound, product-certified).
- Tip = ab878865b6767e540e32ea03301eb0221efd1e42 == origin/main (fetch 22:05Z). Tip movement since the candidate: 6 commits — the two pass-37 carriers (d13ca94a, 955c5bc5), two foreman board carriers (26c83c98, 832e0ede) and two wave-manifest board carriers, all bookkeeping.
- Unfiltered diff 09504c8c..ab878865 = 6 paths: `.coding-hermes/board/tasks.jsonl`, `.coding-hermes/waves/duckbrain-foreman-2026-12-08-19-34-27.json`, `.coding-hermes/waves/duckbrain-foreman-2026-12-08-19-51-57.json`, `.gitreins/tasks.yaml`, `docs/release-evidence-2026-12-08-1738.md`, `docs/release-evidence-2026-12-08-1902.md`. **Product-path diff = ZERO paths** (18:47Z-verified class, unchanged by these commits: every path is board, wave manifest, vcs state or release-evidence).
- Classification: unchanged product class — measurements carried where still valid, all feasible gates re-run at this tip.

## Census re-derived at the tip (not carried blind)

- `python3 $SKILL_DIR/scripts/conventional-commit-census.py /home/kara/duckbrain b65ba2e475c106c815d2baab4291983863616e55 ab878865b6767e540e32ea03301eb0221efd1e42` → RC 0: **1095 non-merge**; feat 72, fix 105, perf 25 (material 202), test 44, docs 92, chore 294, ci 5, other_conventional 396 (board 318, dogfood 22, ops 14, releng 10, evidence 7, qa 7, tables 5, pm 5), non_conventional 60, revert 1, style 1; breaking subjects 0, BREAKING CHANGE footers 0; `sum_check 1095 == 1095`; `bump_rule=minor`.
- Baseline ancestry: remote v1.1.0 peel b65ba2e4 is an ancestor of the tip (proven in prior passes; the range resolves cleanly).
- Delta vs the pass-37 census at b06a595b (1090): +5 non-merge, all bookkeeping (2 evidence docs, 2 releng/board carriers, 1 wave-manifest carrier); material counts identical (72/105/25). Semver candidate unchanged: **minor v1.2.0; no major proposed; zero breaking markers.**

## CI truth at the tip (per exact SHA, verified live this pass)

- **GREEN of record: run 48149460329** (push, created 2026-12-08T20:04:17Z, completed success) at ab878865b6767e540e32ea03301eb0221efd1e42. Check-runs at that exact SHA read 22:07Z: `test` 147772326884 completed success, `docker` 147776211827 completed success (2/2).
- Green streak: **11 consecutive push-to-main runs** since the docs-gate fix 8c6ea6cb — 48060501448@8c6ea6cb, 48062513296@4e110e6a, 48063243597@9bf04105, 48069720447@09504c8c, 48122174827@6591510f, 48122788355@36940a56, 48124036082@b06a595b, 48137615292@d13ca94a, 48137928612@955c5bc5, 48146479507@26c83c98, 48149460329@ab878865. Last red: 48054578985@59c8787b (11:56:15Z).
- The docs-gate red class (INT-CI-104: "Run documented examples", cli-reference.md:187/:270 host-only namespaces) is closed on main by 8c6ea6cb. The INT-CI-104 row itself remains `in_progress` (judge-resolution capped needs_review) — an owner closeout, not a product gate.
- release.yml gate 1 (a green push-to-main run at the exact tagged SHA) is **SATISFIABLE at this tip**.

## Publish channel — ABSENT (owner-gated), re-probed this pass

- Live probes 22:07Z: `npm view duckbrain` → **E404** from registry.npmjs.org (name never published); `gh api repos/wojons/duckbrain/actions/secrets` → **total_count 0**. `wojons` is a USER account (established pass 35), so org/environment-scoped secrets are structurally impossible: no credential scope can reach release.yml's "Publish package to npm" step, which runs BEFORE "Create Release".
- **RELEASE-2026-11-15-001 remains the decisive gate**: a v1.2.0 tag today publishes publicly, dies in the npm step, and leaves an orphan tag — the exact state v1.1.0 sits in.

## Tags, Releases, version surfaces

- `gh release list --repo wojons/duckbrain`: **v1.0.0 only** (published 2026-09-21T20:05:43Z). Remote tags: v1.0.0 (769fe4ed → peel f985433d), v1.1.0 (6def80e0 → peel b65ba2e4); **v1.2.0 absent**. RELEASE-2026-11-15-003 (v1.1.0 tag-only back-fill decision) stands.
- Version surfaces re-read: `package.json` = **1.2.0**; `package-lock.json` root and `packages[""]` = **1.2.0**; `git grep -nF 1.1.0` over README.md, .github/workflows/ci.yml, src/, bin/, package.json → **zero hits** (the only 1.1.0 strings in the tree are transitive dependency versions in package-lock). Surfaces are unified; RELEASE-VERSION-001 stays complete.
- `CHANGELOG.md` `## [1.2.0] - 2026-11-03` preamble still claims 397 commits / 379 non-merge / 28 feat / 35 fix / 4 perf versus measured 1095 non-merge / 72 / 105 / 25 at this tip → **RELEASE-2026-11-15-002 stands**; the refresh is owed at the cut commit only.

## GitReins, dogfood, deployed surface

- GitReins: full-SHA greps of tip ab878865b6767e540e32ea03301eb0221efd1e42 and candidate 09504c8c73509db5cf7903f454acc527ae6e4049 over `refs/gitreins/history` → **no matches** (exit 1, 22:09Z). No candidate-bound verdict exists. Task-scoped verdicts disclosed but not credited candidate-wide: `.gitreins/history/2026-12-07/d45d5e1b` binds dad311bc (DOGFOOD-039, passed=false), `.gitreins/history/2026-12-08/031e266e` binds b7e4b6ed (DOGFOOD-035, passed=false). Hosted CI remains the candidate-wide gate and is GREEN at the tip.
- Dogfood: newest battery is still `docs/dogfood/2026-11-26-231341-integration.md` (`ls -t` first entry, unchanged since pass 28) → no candidate-bound battery → **RELEASE-2026-11-15-005 stands**. Known-issues source for the eventual cut notes: QA-DUCKBRAIN-033/-037/-038/-039, DOGFOOD-033/-040 in progress; INT-CI-096/-097/-102/-103/-104 pending or in progress (board read at the tip).
- Deployed :3000 listener **pid 176825 unchanged** (pgrep 22:06Z; started Mon 2026-12-07 05:39:40 local = 10:39:40Z, elapsed 1d11h29m; cmdline `node bin/duckbrain.js http --port 3000 --bind-all --auth=apikey --rate-limit 1500 --unix-socket=/tmp/duckbrain.sock ...`; cwd /home/kara/duckbrain). Served artifact `dist/bin/duckbrain.js` mtime 2026-12-07T17:27:27Z is NEWER than the process start, so the daemon is running a build older than the artifact on disk; `bin/duckbrain.js` wrapper mtime 2026-11-06T23:21:10Z. **10 `.ts` files under src/ are newer than dist** (3 runtime product files: src/cli/human.ts, src/cli/query.ts, src/cli/namespace-guard.ts; 7 test files). The loader exposes no commit field, so the loaded revision stays unverified beyond the artifact-vs-source class → **RELEASE-2026-12-01-001 stands** (rebuild-then-restart owed; never restart on this evidence alone).

## Checkout contention census (hard preflight, 22:06Z)

- `/proc/*/cwd` prefix sweep `/home/kara/duckbrain`: 4 pids, all ambient — 176825 (the :3000 daemon), 2323883 and 2324044 and 4189610 (MCP stdio servers). `pgrep -af 'vitest|gitreins guard|tsc'` matched only this session's own shell wrapper. No build, test, judge, or guard process owns the checkout; no competing run launched.
- Working tree residue: untracked `docs/design/memfab-handbook/*` sibling handbook build only (22 entries). Preserved untouched; commits use explicit pathspecs.

## Open blocker set (board read at origin/main tip, 22:05Z)

RELEASE-2026-10-26-001 pending (canonical cut contract: v1.2.0 minor cut carries standing authority; owner authorization recorded 2026-11-11), RELEASE-2026-11-01-001 pending, RELEASE-2026-11-15-001 pending (decisive), RELEASE-2026-11-15-002 pending, RELEASE-2026-11-15-003 pending, RELEASE-2026-11-15-005 pending, RELEASE-2026-11-15-006 pending, RELEASE-2026-11-16-002 pending, RELEASE-2026-12-01-001 pending, INT-CI-096 pending, INT-CI-097 pending, INT-CI-102 in_progress, INT-CI-103 pending, INT-CI-104 in_progress, DOGFOOD-033/-040 in_progress. Rolling row RELEASE-2026-11-09-001 pending (last refreshed at pass 37, tip b06a595b).

## Decision

- **NO CUT, unchanged class.** AUTHORIZATION is NOT the blocker (minor v1.2.0 carries standing releng authority per RELEASE-2026-10-26-001, owner ruling 2026-11-11). Mechanical gates in the release driver's own order:
  1. **Owner-gated publish channel** (RELEASE-2026-11-15-001) — decisive: mint the npm token, register repository secret `NPM_TOKEN`, approve first publication on the channel.
  2. **Version-prep at the cut commit** (RELEASE-2026-11-15-002 criterion A): rewrite the `[1.2.0]` numeric preamble to the counts measured at the exact tag SHA (1095-class, re-measure at freeze), cite OPS-014, keep the heading shape release.yml's awk matches, tag `v1.2.0` == package.json version.
  3. Release notes MUST carry the mandatory `## Known issues` section sourced from the open QA/dogfood rows.
- Standing product debts, NOT publication gates: deploy freshness (RELEASE-2026-12-01-001), dogfood pedigree (RELEASE-2026-11-15-005), v1.1.0 back-fill decision (RELEASE-2026-11-15-003), flake/gate closeouts (RELEASE-2026-11-15-006, RELEASE-2026-11-16-002, INT-CI-096/-097/-102/-103/-104, DOGFOOD-033/-040).
- Row filed/refreshed this pass: the rolling row RELEASE-2026-11-09-001 gets a pass-39 note append plus a structured detail refresh, because its binding was stale by six bookkeeping commits and four fires (b06a595b/1090 → ab878865/1095, CI red-of-record refreshed to the green tip). **No new rows**: every re-measured finding tracks an existing open row (duplicate-dispatch dedupe). Wave budget 2 unused (verify-only; every remaining blocker is owner-gated or foreman-owned).

## Side effects

None on product or environment. No tag created, moved, or deleted; no Release object; no npm publish; no image build or push; no unit started, stopped or restarted; no product file touched. Board: one rolling-row note append + detail refresh + updated_at stamp. Sibling untracked `docs/design/memfab-handbook/*` pile preserved untouched.

## Mutations in order (this pass)

1. This evidence artifact, committed and pushed from the shared checkout with an explicit pathspec (receipt: the carrier note carries the commit SHA and blob sha256).
2. Board carrier: rolling row RELEASE-2026-11-09-001 — `foreman_note` pass-39 append, `detail` structured refresh (pass 39, candidate, tip, CI green of record, census, decisive gate, artifact binding, memory key), `updated_at` stamp; committed with an explicit pathspec and pushed; read back from origin/main.
3. Ledger record `/releases/duckbrain/duckbrain-releng-2026-12-08-22-04-38-pass39` in namespace `releases`, minted AFTER both carriers push, citing only SHAs that already exist.
4. Delivery of this pass's decision and evidence table to the configured delivery channel, after the ledger readback; the delivery receipt is cited there, not pre-claimed here.
