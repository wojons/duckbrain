# DuckBrain release-readiness pass 37 — carry at green tip (tick duckbrain-releng-2026-12-08-18-46-13)

- Lane: duckbrain-releng (verify-only satellite). Recorded 2026-12-08T19:02Z. Worker model per lane config: glm-5.3-flash/ollama-cloud (no workers dispatched; verify-only; wave budget 2 unused).
- Product root: /home/kara/duckbrain. Authority remote: origin = https://github.com/wojons/duckbrain.git (forge: wojons/duckbrain, GitHub). Mirror remote ghgitlab (gitlab.readydedis.com:coding-hermes/duckbrain-mirror) exists; the release-authority remote is origin. Default branch main.
- Carrier sequence: this artifact first, rolling-row carrier second, ledger record last, delivery after — receipts for phases 2–4 ride the carrier note and the ledger record; this artifact claims only phase 1.

## Lineage and ordinal

- Established ledger family: namespace `releases`, keys `/releases/duckbrain/duckbrain-releng-<tick>-passNN` (enumerated 2026-12-08T18:52Z from `/home/kara/duckbrain/namespaces/releases/event/2026-12/current.jsonl`). Highest suffixed ordinal: pass35 (`duckbrain-releng-2026-12-08-10-42-02-pass35`, ts 10:54:15Z, author totalwindupflightsystems@gmail.com).
- Pass 36 (tick duckbrain-releng-2026-12-08-17-25-40) minted a BARE key (`.../duckbrain-releng-2026-12-08-17-25-40`, ts 17:49:47Z, author foreman-status@duckbrain.local, attrs project/lane/tick/decision/candidate=09504c8c) — the `-pass36` suffix named in its artifact §11 was not used. Read-only bare fires in this family: `09-23-22`, `10-17-58`, `15-34-21`, `15-56-03`, `18-11-14` (ts 18:23:21Z, attrs include candidate 09504c8c, tip b06a595b, ci_run 48124036082). Mapping stated: this pass is **pass 37**, minted as `duckbrain-releng-2026-12-08-18-46-13-pass37` after both carriers push.
- Pass-36 debt reconciliation (verified this pass): its artifact `docs/release-evidence-2026-12-08-1738.md` landed as 6591510f (17:45Z) carrying a self-correction header (added by 36940a56, 17:48Z) admitting its board carrier, ledger record and delivery were "planned, not established". The board carrier indeed never landed: the rolling row RELEASE-2026-11-09-001 `updated_at` still reads 2026-12-08T10:52:58Z (pass 35) and its `foreman_note`/`detail` end at pass 35. Its ledger key was minted before its carrier — an order divergence from the family's carrier-last rule, disclosed here. Its delivery is unverified (no delivery receipt found in the family). This pass's carrier folds pass-36 and pass-37 readings into the rolling row, attributed per pass.

## Product identity

- Certified candidate UNCHANGED: 09504c8c73509db5cf7903f454acc527ae6e4049 (pass-36 rebound, product-certified).
- Tip = b06a595b0287a9779ae211b7df97a03d7565053d == origin/main == local HEAD (fetch 18:47Z, ahead/behind 0/0). Tip movement since candidate: 1 commit (b06a595b, 17:55Z, board carrier "arm DB-SEARCH-LOCK-004 criteria").
- Unfiltered diff 09504c8c..b06a595b = 2 paths: `.coding-hermes/board/tasks.jsonl` + `docs/release-evidence-2026-12-08-1738.md`. Product-path diff with structural exclusions (`.coding-hermes .gitreins docs/release-evidence-* releng reports`) = **ZERO paths** (exit 0, run 18:47Z). Unchanged product class: measurements carried where still valid, feasible gates re-run at the tip.

## Census re-derived at the tip (not carried blind)

- `python3 $SKILL_DIR/scripts/conventional-commit-census.py /home/kara/duckbrain b65ba2e475c106c815d2baab4291983863616e55 b06a595b0287a9779ae211b7df97a03d7565053d` → RC 0: **1090 non-merge**; feat 72, fix 105, perf 25 (material 202), test 44, docs 91, chore 289, ci 5, other_conventional 396 (board 318, dogfood 22, ops 14, releng 10, evidence 7, qa 7, tables 5, pm 5), non_conventional 60, revert 1, style 1; breaking subjects 0, BREAKING CHANGE footers 0; `sum_check 1090 == 1090`; `bump_rule=minor`.
- Baseline ancestry proven: remote v1.1.0 peel b65ba2e475c106c815d2baab4291983863616e55 is an ancestor of the tip (merge-base --is-ancestor, exit 0).
- Delta vs the pass-36 census at the candidate (1087 non-merge, feat 72/fix 105/perf 25): +3 non-merge, all bookkeeping (pass-36 evidence doc, its correction, the b06a595b board carrier); material counts identical. Semver candidate unchanged: **minor v1.2.0; no major proposed; zero breaking markers.**

## CI truth at the tip (per exact SHA, verified live this pass)

- **GREEN of record at the tip: run 48124036082** (event push, created 2026-12-08T17:55:22Z, completed success 18:02:07Z) at b06a595b0287a9779ae211b7df97a03d7565053d; check-runs at that exact SHA read live 18:52Z: `test` 147682079454 success, `docker` 147686223127 success (2/2 completed). This independently verifies the 18-11-14 sibling fire's ci_run binding (read, not credited blind).
- Green streak: 7 consecutive push-to-main runs since the docs-gate fix 8c6ea6cb — 48060501448@8c6ea6cb (12:31:23Z), 48062513296@4e110e6a (12:43:05Z), 48063243597@9bf04105 (12:47:19Z), 48069720447@09504c8c (13:24:01Z), 48122174827@6591510f (17:45:52Z), 48122788355@36940a56 (17:49:01Z), 48124036082@b06a595b (17:55:22Z). Last red: 48054578985@59c8787b (11:56:15Z).
- The docs-gate red class (INT-CI-104: "Run documented examples", blocks=78 executed=52 skipped=24 failed=2, cli-reference.md:187/:270 host-only namespaces) was fixed by 8c6ea6cb (scripts/docs-examples/classifications.json + run.cjs, 07:21 local). The INT-CI-104 row itself remains `in_progress` (judge-resolution attempts capped needs_review per board commit 09504c8c) — the red class is closed on main while the row's own closeout stays with its owner; no audit event this pass (same posture as pass 36: the owner documents the flip via its own carriers 09504c8c and 09bf04105).
- release.yml gate 1 (a green push-to-main run at the exact tagged SHA) is **SATISFIABLE at this tip**.

## Publish channel — ABSENT (owner-gated), re-probed this pass

- Live probes 18:53Z: `npm view duckbrain` → **E404** from registry.npmjs.org (name never published — channel unreserved but available); `gh api repos/wojons/duckbrain/actions/secrets` → **0**; `actions/variables` → **0**. Carried from pass 35 (proven in-window): `wojons` is a USER account (`gh api /users/wojons` says `User`), so org/environment-scoped secrets are structurally impossible — no credential scope can reach release.yml's "Publish package to npm" step, which runs BEFORE "Create Release". A v1.2.0 tag today would still orphan. **RELEASE-2026-11-15-001 is the decisive gate** and requires owner action (mint the npm token, register repository secret `NPM_TOKEN`, approve first publication on the channel).

## Tags, Releases, version surfaces

- `git ls-remote --tags origin` 18:53Z: v1.0.0 (769fe4ed → peel f985433d), v1.1.0 (6def80e0 → peel b65ba2e4); both identical to the local peels; **v1.2.0 absent** locally and remotely. `gh release list --repo wojons/duckbrain`: **v1.0.0 only** (published 2026-09-21T20:05:43Z) → RELEASE-2026-11-15-003 (v1.1.0 tag-only back-fill decision) stands.
- Version surfaces re-read this pass: `package.json` = **1.2.0**; `git grep -F '1.1.0'` over README.md, ci.yml, src/, bin/, package.json → **zero hits** (surfaces unified since the pass-28 window; RELEASE-VERSION-001 stays complete). `CHANGELOG.md` `## [1.2.0] - 2026-11-03` preamble (lines 7–9) still claims 397 commits / 379 non-merge / 28 feat / 35 fix versus the measured 1090 non-merge, 72/105/25 at this tip → **RELEASE-2026-11-15-002 stands**; the refresh is owed at the cut commit only (criterion A on the rolling row), together with the mandatory Known issues section in the release notes.

## GitReins, dogfood, deployed surface

- GitReins: full-SHA greps of candidate 09504c8c and tip b06a595b over `refs/gitreins/history` → **no matches** (exit 1, 18:54Z) — no verdict binds either SHA. Task-scoped verdicts disclosed, not credited candidate-wide: `.gitreins/history/2026-12-07/d45d5e1b` binds dad311bc (DOGFOOD-039, passed=false), `.gitreins/history/2026-12-08/031e266e` binds b7e4b6ed (DOGFOOD-035, passed=false). Hosted CI remains the candidate-wide gate and is GREEN at the tip.
- Dogfood: newest battery is still `docs/dogfood/2026-11-26-231341-integration.md` (ls -t first entry 18:54Z, unchanged since pass 28) — no candidate-bound battery → **RELEASE-2026-11-15-005 stands**. Known-issues source for the eventual cut notes (open rows re-read from the board at the tip 18:47Z): QA-DUCKBRAIN-033/-037/-038/-039, DOGFOOD-033/-040 in_progress, INT-CI-096/-097/-102/-103/-104 pending or in_progress.
- Deployed :3000 listener **pid 176825 unchanged** (pgrep 18:55Z; started 2026-12-07 10:39:40Z; cmdline `node bin/duckbrain.js http --port 3000 --bind-all --auth=apikey ...`). Served artifact `dist/bin/duckbrain.js` mtime 2026-12-07T22:27Z (17745 bytes); **10 `.ts` files under src/ + bin/ carry newer mtimes** (3 runtime product files: src/cli/human.ts, src/cli/query.ts, src/cli/namespace-guard.ts; 7 test files). Loader exposes no commit field, so the loaded revision stays unverified beyond the artifact-vs-source class → **RELEASE-2026-12-01-001 stands** (rebuild-then-restart owed; never restart on this evidence alone).

## Checkout contention census (hard preflight, 18:55Z)

`/proc/*/cwd` prefix sweep `/home/kara/duckbrain`: pid 176825 (the :3000 daemon), 2069200 (`node --import tsx bin/duckbrain.ts s3 sync all push` — ambient client, cwd the checkout), 2323883 + 2324044 (MCP stdio servers); pids 2303156–2303159 vanished mid-census (this shell's own helpers). No build, test, judge, or guard process owns the checkout (pgrep for selftest/gitreins guard/vitest/pytest: only the earlyoom oom- daemon pattern match, no actual test process).

## Open blocker set (board read at origin/main tip, 18:47Z)

RELEASE-2026-10-26-001 pending (cut contract: v1.2.0 minor cut carries standing authority; owner authorization recorded 2026-11-11), RELEASE-2026-11-15-001 pending, RELEASE-2026-11-15-002 pending, RELEASE-2026-11-15-003 pending, RELEASE-2026-11-15-005 pending, RELEASE-2026-11-15-006 pending, RELEASE-2026-11-16-002 pending, RELEASE-2026-12-01-001 pending, INT-CI-096 pending, INT-CI-097 pending, INT-CI-102 in_progress, INT-CI-103 pending, INT-CI-104 in_progress. Rolling row RELEASE-2026-11-09-001 pending.

## Decision

- **NO CUT, unchanged class.** AUTHORIZATION is NOT the blocker (minor v1.2.0 carries standing releng authority per RELEASE-2026-10-26-001). Mechanical gates in the release driver's own order:
  1. **Owner-gated publish channel** (RELEASE-2026-11-15-001) — decisive: mint the npm token, register it as repository secret `NPM_TOKEN`, approve first publication on the channel. Everything else is ready to move the moment this lands.
  2. **Version-prep at the cut commit** (RELEASE-2026-11-15-002 criterion A): rewrite the `[1.2.0]` numeric preamble to the counts measured at the exact tag SHA (1090-class, re-measure at freeze), cite OPS-014, keep the heading shape release.yml's awk matches, tag `v1.2.0` == package.json version.
  3. Release notes MUST carry the mandatory `## Known issues` section sourced from the open QA/dogfood rows (section GitReins/dogfood above).
- Standing product debts, NOT publication gates: deploy freshness (RELEASE-2026-12-01-001), dogfood pedigree (RELEASE-2026-11-15-005), v1.1.0 back-fill decision (RELEASE-2026-11-15-003), flake/gate closeouts (RELEASE-2026-11-15-006, RELEASE-2026-11-16-002, INT-CI-096/-097/-102/-103/-104, DOGFOOD-033/-040).
- No new rows filed this pass: every re-measured finding tracks an existing open row (duplicate-dispatch dedupe); the rolling row carries the refresh. Wave budget 2 unused (verify-only; every remaining blocker is owner-gated or foreman-owned).

## Side effects

None. No tag created, moved, or deleted; no Release object; no npm publish; no image build or push; no unit started or stopped; no product file touched; no row created or closed. Sibling untracked pile `docs/design/memfab-handbook/*` preserved untouched; commits use explicit pathspecs.

## Mutations in order (this pass)

1. This evidence artifact, committed and pushed from the shared checkout at the tip with an explicit pathspec (receipt: the carrier note carries the commit SHA + blob sha256).
2. Board carrier: rolling row RELEASE-2026-11-09-001 — `foreman_note` pass-37 append (folding pass-36's unlanded reading), `detail` structured refresh (pass 37, candidate, tip, CI green of record, census, decisive gate, artifact binding, memory key), `updated_at` stamp; committed with an explicit pathspec and pushed; read back from origin/main.
3. Ledger record `/releases/duckbrain/duckbrain-releng-2026-12-08-18-46-13-pass37` in namespace `releases`, minted AFTER both carriers push, citing only SHAs that already exist.
4. Delivery to `telegram:-1003310984808:118900` (scheduler `deliver` column, mode `link`, re-read by pass 36 from the live scheduler DB), after the ledger readback; receipt cited in the delivery, not pre-claimed here.
