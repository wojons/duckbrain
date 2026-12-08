# DuckBrain release-readiness sweep — pass 36

Correction after publication: This artifact is an incomplete draft, not a verified closeout. The board carrier, ledger record and delivery described below were planned, not established by the artifact commit. No fresh package build, full compatibility review, or candidate-bound dogfood run was performed. The running daemon's loaded revision is unverified; file mtimes and launcher inspection alone cannot prove it. An npm E404 does not establish name availability or publication history, and zero repository secrets does not rule out every other credential scope. The commit window count below is inaccurate: the stated diff begins at the artifact commit, before the pass-35 board carrier. The exact-tip CI result applies to 09504c8c, not this evidence carrier. Treat gate priority and all statements about later mutations as provisional; inspect the existing owner rows and current state.

- Tick: `duckbrain-releng-2026-12-08-17-25-40` (live measured 2026-12-08T17:28–17:36Z; delivery target `telegram:-1003310984808:118900`, scheduler `deliver` column, mode `link` — re-read live from schedulerd `-db /home/kara/.hermes/coding-hermes/scheduler.db` this pass)
- Lane: duckbrain-releng (verify-only satellite). Board: `/home/kara/duckbrain/.coding-hermes/board` (stand-in symlink verified: `.coding-hermes/board -> /home/kara/duckbrain/.coding-hermes/board`).
- Decision: **NO CUT** — class CHANGE since pass 35: the docs-gate red (INT-CI-104) is FIXED at the new tip (fix 8c6ea6cb landed 07:21 -0500; four consecutive green push runs since 12:31Z), so the decisive gate is now the owner-gated publish channel (RELEASE-2026-11-15-001), then changelog prep (RELEASE-2026-11-15-002).
- Product candidate REBOUND 98ea7abb4363deff0c725d2d4bd958a7e47da9ad → **09504c8c73509db5cf7903f454acc527ae6e4049** (= HEAD == origin/main, fetched this pass 17:27Z, ahead/behind 0/0). Release-remote authority: `origin = github.com/wojons/duckbrain`.

## 1. Product identity (this pass, live)

`git diff --name-only 9e6460d643a973844770f7931e45f648eb18fd53 09504c8c73509db5cf7903f454acc527ae6e4049` (pass-35 artifact carrier → new tip): 6 commits, of which exactly 2 product paths — `scripts/docs-examples/classifications.json` + `scripts/docs-examples/run.cjs` (the INT-CI-104 fix 8c6ea6cb: host-only namespace fences served-or-classified). The other 5 commits are bookkeeping (`.coding-hermes/board/*`, `.coding-hermes/waves/*`, `.gitreins/tasks.yaml`). Exclusion set for carry checks unchanged: `.coding-hermes .gitreins docs/release-evidence-* releng reports`.

## 2. Census RE-DERIVED at the new tip

`scripts/conventional-commit-census.py` at `/home/kara/duckbrain`, range `b65ba2e475c106c815d2baab4291983863616e55..09504c8c73509db5cf7903f454acc527ae6e4049`: **1087 non-merge**; feat 72, fix 105 (+1 = the docs-examples fix), perf 25 (material 202), test 44, docs 89, chore 289, ci 5, other_conventional 396 (board 318, dogfood 22, ops 14, releng 10, evidence 7, qa 7, tables 5, pm 5), non_conventional 60, revert 1, style 1; breaking subjects 0, BREAKING CHANGE footers 0; `sum_check 1087 == 1087`; `bump_rule=minor` → **minor v1.2.0 unchanged** (no major, no breaking).

## 3. Exact-SHA CI — GREEN at the candidate (class change)

Run **48069720447**@09504c8c73509db5cf7903f454acc527ae6e4049 completed **success** (push, created 2026-12-08T13:24:01Z). Green streak 4 push-to-main runs: 48060501448@8c6ea6cb (12:31Z, first green after the fix), 48062513296@4e110e6a (12:43Z), 48063243597@9bf04105 (12:47Z), 48069720447@09504c8c (13:24Z). The 21-run red streak recorded by pass 35 ended with 48054578985@59c8787b (failure, 11:56Z); 48052230934@561b6ff1 (11:41Z) was its predecessor. `release.yml` gate 1 (a green push-to-main run at the exact tagged SHA) is now **SATISFIABLE at this tip**. The INT-CI-104 row itself remains `in_progress` (judge-resolution attempts capped needs_review per board commit 09504c8c; the foreman's own carriers document the green streak) — no audit event appended this pass: the owner documents the flip itself.

## 4. Publish channel — ABSENT (owner-gated), re-probed this pass

Live probes 17:31Z: `npm view duckbrain` → **E404** from registry.npmjs.org (name never published — channel unreserved but available); `gh api repos/wojons/duckbrain/actions/secrets` → **0**. Carried from pass 35 (proven inside this window): Actions variables 0, repository environments none, and `wojons` is a USER account (`gh api /users/wojons` says `User`) so org-scoped secrets are structurally impossible — no credential scope can reach `release.yml`'s "Publish package to npm" step, which runs BEFORE "Create Release". A v1.2.0 tag today still orphans: **RELEASE-2026-11-15-001 is the decisive gate** and requires owner action (mint the npm token, register it as repository secret `NPM_TOKEN`, approve first publication on the channel).

## 5. Tags, Releases, version surfaces

- `git ls-remote --tags origin` this pass: v1.0.0 (769fe4ed → peel f985433d), v1.1.0 (6def80e0 → peel b65ba2e4); **v1.2.0 absent** locally and remotely. `gh api repos/wojons/duckbrain/releases`: **v1.0.0 only** (published 2026-09-21, zero assets) → RELEASE-2026-11-15-003 (v1.1.0 orphan back-fill decision) stands.
- Version surfaces re-read this pass, all unified at **1.2.0**: `package.json` root, `package-lock.json` root, `README.md:3` badge; CLI banner is dynamic `DuckBrain v${readVersion()} - AI Memory System` (`bin/duckbrain.ts:49`) asserted by `ci.yml:47` against package.json. RELEASE-VERSION-001 stays complete (carried); RELEASE-2026-11-15-002's split-surfaces item narrows to the npm tarball bin-path normalization warning only.

## 6. Changelog

`CHANGELOG.md` `## [1.2.0] - 2026-11-03` preamble still claims 397 total / 379 non-merge / 28 feat / 35 fix / 4 perf / post-prep 142/140/25 (read live this pass) versus the measured 1087 non-merge, 72/105/25 at this tip → **RELEASE-2026-11-15-002 stands**; the refresh is owed at the cut commit only (criterion (A) on the rolling row). OPS-014 remains uncited in the [1.2.0] section (grep 0 hits this pass).

## 7. GitReins verdicts

Full-SHA grep of tip 09504c8c73509db5cf7903f454acc527ae6e4049 over `refs/gitreins/history`: **no matches** (exit 1, this pass) — no verdict binds the tip. No exact-candidate verdict for 98ea7abb either (carried from passes 33–35). Task-scoped verdicts disclosed, not credited candidate-wide: `2026-12-08/031e266e` binds b7e4b6ed (DOGFOOD-035, passed=false), `d45d5e1b` binds dad311bc (DOGFOOD-039, passed=false). Hosted CI is the candidate-wide gate and is **GREEN at this tip**.

## 8. Deployed surface (:3000)

Listener **pid 176825** unchanged (pgrep this pass; cwd `/home/kara/duckbrain`; started 2026-12-07; cmdline `node bin/duckbrain.js http --port 3000 ...`; served artifact = `dist/bin/duckbrain.js` via the PERF-004 launcher). `dist/bin/duckbrain.js` mtime 2026-12-07 22:27:27Z (stat this pass); **10 `.ts` files under `src/` + `bin/` carry newer mtimes** (find census this pass; pass 35's classification of this same census class: 3 runtime product files + 7 tests). Freshness class **RELEASE-2026-12-01-001 stands** (rebuild-then-restart owed; never restart on this evidence alone).

## 9. Dogfood / QA known issues

Newest battery is still `docs/dogfood/2026-11-26-231341-integration.md` — no candidate-bound battery (**RELEASE-2026-11-15-005** stands). Open product findings owed to the release notes' mandatory Known issues section (re-read this pass): QA-DUCKBRAIN-033 (concurrent CLI search: 12 of 14 parallel calls die rc=1), -037 (docker compose false-green: every request 401s while healthchecks report healthy), -038 (recall metrics counter escapes the namespaces root), -039 (fresh install never builds the CLI), plus pending -030/-031/-032/-034/-035/-036 and DOGFOOD-033/-040 in_progress.

## 10. Checkout contention census

`/proc/*/cwd` prefix sweep `/home/kara/duckbrain`: pids 176825 (the :3000 listener) + 2323883/2324044/4189610 (MCP stdio sessions) — ambient clients, no build, test, judge, or guard process owns the checkout (same census shape as pass 35; unreadable pids are the sandbox refusal, not writers). The untracked `docs/design/memfab-handbook/*` pile is preserved untouched and excluded from this pass's commits; the foreman's wave manifest landed via its own carriers (561b6ff1, 59c8787b).

## 11. Sibling fires of this window (lineage)

- `duckbrain-releng-2026-12-08-15-34-21` + `duckbrain-releng-2026-12-08-15-56-03`: ledger records only (latter minted 16:01:58Z, author `foreman-status@duckbrain.local`); **READ-ONLY carries at the SAME tip 09504c8c** — no artifact, no board carrier, rolling row untouched (its `updated_at` reads pass-35's 10:52:58Z until this pass's carrier). Their readings corroborate this pass's measurements: census 1087 non-merge feat 72/fix 105/perf 25, CI 48069720447 green, channel absent, no verdict at head — two independent measurements converge on the same bindings.
- Pass ordinal: the family's highest numbered key is `...-10-42-02-pass35`; bare suffix-less keys (09-23-22, 10-17-58, 15-34-21, 15-56-03) are read-only fires minting no carrier. This pass mints `/releases/duckbrain/duckbrain-releng-2026-12-08-17-25-40-pass36` after both carriers push.

## 12. Mechanical gate order for the next cut attempt (REORDERED — docs-gate now green)

1. **Owner-gated publish channel** (RELEASE-2026-11-15-001): mint the npm token, register it as repository secret `NPM_TOKEN`, approve first publication on the channel.
2. **Version-prep at the cut commit** (RELEASE-2026-11-15-002 criterion (A)): rewrite the `[1.2.0]` numeric preamble to the counts measured at that exact SHA, cite OPS-014, keep the heading shape release.yml's awk matches; tag `v1.2.0` == package.json version (release.yml verifies tag==version and slurps the section verbatim).
3. **Release notes MUST carry the mandatory `## Known issues` section** sourced from section 9 (open QA rows + dogfood partials) — make it an acceptance criterion of the cut row.
4. Standing product debts, NOT publication gates: deploy freshness (RELEASE-2026-12-01-001), dogfood pedigree (RELEASE-2026-11-15-005), v1.1.0 back-fill decision (RELEASE-2026-11-15-003), flake/gate closeouts (RELEASE-2026-11-15-006, RELEASE-2026-11-16-002, INT-CI-096/-097/-103/-104, DOGFOOD-033/-040).

Authorization is **NOT** the blocker: the minor v1.2.0 cut carries standing releng authority per RELEASE-2026-10-26-001 (owner authorization 2026-11-11).

## 13. Side effects

No tag created/moved/deleted; no Release object; no npm publish; no image build/push; no unit started/stopped; no product file touched; no new row filed (every re-measured finding tracks an existing open row; no audit event needed — INT-CI-104's owner documents the green flip itself). Wave budget 2 unused (every remaining blocker is owner-gated or foreman-owned). Mutations of record: the evidence artifact commit (this file), the board carrier commit (rolling-row note append + structured detail refresh), the ledger record, and delivery.

## 14. Mutations in order (this pass)

1. Evidence artifact committed and pushed (this file).
2. Board carrier: RELEASE-2026-11-09-001 note append + structured detail refresh, committed and pushed.
3. Ledger record minted at `/releases/duckbrain/duckbrain-releng-2026-12-08-17-25-40-pass36`.
4. Delivery to `telegram:-1003310984808:118900`.
