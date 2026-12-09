# DuckBrain release-readiness pass 46 — NO CUT at green tip 6bd5cdbc (tick duckbrain-releng-2026-12-09-06-16-45)

- Lane: duckbrain-releng (verify-only satellite). Recorded 2026-12-09T06:24Z. Worker model per lane config: glm-5.3-flash/ollama-cloud — no workers dispatched (verify-only, wave budget 2 unused).
- Product root: /home/kara/duckbrain. Authority remote: origin = https://github.com/wojons/duckbrain.git (forge: wojons/duckbrain, GitHub). Mirror remote ghgitlab = git@gitlab.readydedis.com:coding-hermes/duckbrain-mirror.git. Default branch: main (`git ls-remote --symref origin HEAD` → refs/heads/main).
- Lane workdir /home/kara/.hermes/stand-in/releng-lane/duckbrain resolves `.coding-hermes/board` through `readlink -f` to the real product board /home/kara/duckbrain/.coding-hermes/board.
- Carrier sequence: this artifact first, rolling-row carrier second, ledger record last, delivery after. This artifact claims phase 1 only.

## Lineage and ordinal

- Established ledger family: namespace `releases`, keys `/releases/duckbrain/duckbrain-releng-<tick>[-passNN]`, enumerated 06:20Z over `/home/kara/duckbrain/namespaces/releases/event/2026-12/{current.jsonl,0001.jsonl}`.
- Keys found for 2026-12-09: `01-17-29-pass41`, bare `02-02-49`, `02-59-13-pass42`, `03-20-35-pass43`, `04-34-32-pass44` (+ `/pass44/correction`), bare `04-56-28`, bare `05-31-46`, `05-48-57-pass45`. No key for this tick before this pass.
- Global ordinal 45 → 46. This pass mints `/releases/duckbrain/duckbrain-releng-2026-12-09-06-16-45-pass46` AFTER both carriers push.
- Prior carrier pass 45 (tick `-05-48-57`) committed artifact 872683a8, correction 27f4dab9, board carrier 6bd5cdbc; its structured detail bound tip c3174bc6 / 1099 non-merge / run 48238189420.

## Product identity and delta

- Certified product candidate UNCHANGED: `09504c8c73509db5cf7903f454acc527ae6e4049` (rebound at pass 36; `git cat-file -e` valid).
- Tip = `6bd5cdbc9e6c8437c93fed4e7ba7f99f53a87c87` == origin/main == local HEAD == FETCH_HEAD (fetch 06:23Z, no advance; working tree clean).
- Product-path diff `git diff --name-only c3174bc6..6bd5cdbc -- . ':!.coding-hermes' ':!releng' ':!reports'` = exactly one path, `docs/release-evidence-2026-12-09-0555.md` — the lane's own evidence doc, which the ship-path oracle excludes (see below).
- The four window commits are all bookkeeping: 872683a8 + 27f4dab9 (pass-45 evidence doc and its dated correction), d2324f64 (foreman board carrier — the mid-pass sibling commit disclosed by pass 45), 6bd5cdbc (pass-45 rolling-row carrier).
- Ship-path oracle: package.json `files` = `bin/duckbrain.js`, `claude/`, `dist/`; no `docs` path can reach the published artifact (measured at pass 45 by `npm pack --dry-run`: 408 files / 1,136,317 B / 0 docs paths; re-reading the manifest at this tip gives the same three entries).
- Classification: **unchanged shipped product (bookkeeping + evidence only)**. Measurements carried where still valid; every cheaply re-derivable gate re-measured at this tip.

## Census (re-derived at this tip, not carried blind)

- `python3 <skill-dir>/scripts/conventional-commit-census.py /home/kara/duckbrain b65ba2e475c106c815d2baab4291983863616e55 6bd5cdbc9e6c8437c93fed4e7ba7f99f53a87c87` → exit 0, `non_merge_total=1103`, `sum_check=1103 (must equal 1103)`, `bump_rule=minor`.
- Buckets: feat 72, fix 105, perf 25 (material 202), test 44, docs 96, chore 298, ci 5, revert 1, style 1, recognized_conventional 647, other_conventional 396 (board 318, dogfood 22, ops 14, releng 10, evidence 7, qa 7, tables 5, pm 5), non_conventional 60.
- Breaking: `breaking_subjects=0`, `breaking_footers=0` → no major proposed, no owner escalation earned.
- Range `v1.1.0^{commit}..6bd5cdbc` = 1174 total commits / 1103 non-merge (71 merge commits, included in the total, excluded from the buckets).
- Delta vs pass 45 (1099 at c3174bc6): +4 non-merge — 2 docs (the pass-45 artifact + correction) and 2 board carriers. Material counts identical (72/105/25). Semver candidate unchanged: **minor v1.2.0**.

## CI truth at the tip (per exact SHA)

- **GREEN of record: run 48239937969** (event push, branch main, created 2026-12-09T05:57:22Z, completed success, 5m45s) at `6bd5cdbc9e6c8437c93fed4e7ba7f99f53a87c87`. Check-runs at that exact SHA read live 06:20Z: `docker` 148086353300 success, `test` 148084238041 success (2/2).
- Window run ids all success: 48239397073@d2324f64, 48239710223@872683a8, 48239774121@27f4dab9, 48239937969@6bd5cdbc. Pass 45 left the first three IN PROGRESS and claimed none green; they are terminal success now.
- Green streak: pass 45 counted 14 consecutive green push-to-main runs since the docs-gate fix 8c6ea6cb; these four extend it to **18 consecutive** (derived by arithmetic over the pass-45 count, not recounted from run #1). Last red remains 48054578985@59c8787b.
- `release.yml` gate 1 ("Verify the tagged commit passed CI on main") is **SATISFIABLE at this tip**.

## Publish channel — ABSENT (owner-gated, decisive)

- Probed live this pass: `npm view duckbrain` → **E404** (06:21Z, name has never been published); `gh secret list --repo wojons/duckbrain` → empty output (zero Actions secrets); `gh api repos/wojons/duckbrain/environments --jq .total_count` → **0**.
- Carried from pass 45 (measured 05:53Z, not re-probed here): `actions/variables` total_count 0, and `wojons` is a USER account, so organization-scoped secrets are structurally unavailable.
- Gate order re-read from `.github/workflows/release.yml` this pass: (1) verify the tagged commit passed CI on main → (2) build CLI for npm package → (3) **Publish package to npm** (`NODE_AUTH_TOKEN: secrets.NPM_TOKEN`, with a `GITHUB_REF_NAME == v$version` guard) → (4) notes from CHANGELOG → (5) Create Release. npm publish precedes Release creation, so a v1.2.0 tag today would pass the CI gate, die at step 3, and repeat the v1.1.0 orphan-tag state.
- **RELEASE-2026-11-15-001 remains the decisive gate.**

## Tags, Releases, version surfaces

- `gh release list --repo wojons/duckbrain`: **v1.0.0 only** (Latest, published 2026-09-21T20:05:43Z).
- Remote tags: v1.0.0 `769fe4ed` → peel `f985433d`; v1.1.0 `6def80e0` → peel `b65ba2e4`. Local tag objects match the forge refs exactly (same object/peel pairs) — no local/remote divergence. **v1.2.0 absent** locally and remotely.
- v1.1.0 has no Release object → RELEASE-2026-11-15-003 stands.
- Version surfaces: `package.json` = 1.2.0; `package-lock.json` top-level (line 3) and `packages[""]` (line 9) = 1.2.0; `git grep -l -F 1.1.0` over README.md, package.json, bin/, dist/, .github/workflows/ci.yml → exit 1, zero hits. RELEASE-VERSION-001 stays complete.
- `CHANGELOG.md` headings: `[1.2.0] - 2026-11-03`, `[1.1.0] - 2026-10-21`, `[1.0.0] - 2026-04-03`, `[0.1.0] - 2026-03-15`. The `[1.2.0]` preamble still claims 397 commits / 379 non-merge / 28 feat / 35 fix / 4 perf versus measured 1174 / 1103 / 72 / 105 / 25 at this tip → **RELEASE-2026-11-15-002 stands** (refresh owed at the cut commit only).

## GitReins, dogfood, deployed surface

- GitReins history ref `refs/gitreins/history` resolves to `6a8b03dc00be64f4f26899fca8829a1dca2d8072` with **798** verdict.json files. Full-40-char grep `git grep -l 6bd5cdbc9e6c8437c93fed4e7ba7f99f53a87c87 refs/gitreins/history -- '*/verdict.json'` → **exit 1, no candidate-bound verdict**.
- Nearest bindings, task-scoped and disclosed not credited: `.gitreins/history/2026-12-08/4aaef12b` → commit 8c6ea6cb, passed=false, pass_class=degraded (tier1 FAIL); `.gitreins/history/2026-12-08/efe429e9` → commit 9bf04105, passed=false, pass_class=judged. No verdict binds the candidate 09504c8c either. Hosted CI is the candidate-wide gate and is GREEN at the tip.
- Dogfood: newest battery is still `docs/dogfood/2026-11-26-231341-integration.md` (`ls -t` first entry) → no candidate-bound battery → **RELEASE-2026-11-15-005 stands**.
- Deployed :3000 listener **pid 176825 unchanged** (started 2026-12-07 05:39:40 host-local, `node bin/duckbrain.js http --port 3000 --bind-all --auth=apikey …`). Served artifact `dist/bin/duckbrain.js` mtime 2026-12-07 17:27:27 -0500; **10** files under `src/`/`bin/` (`-name '*.ts'`) are newer than it. The loaded revision stays unverified beyond that class → **RELEASE-2026-12-01-001 stands** (rebuild-then-restart owed; never restart on this evidence alone).

## Checkout contention census (hard preflight, 06:20Z)

- `/proc/*/cwd` sweep on prefix `/home/kara/duckbrain`: 4 ambient pids — 176825 (the :3000 daemon), 2323883 / 2324044 / 4189610 (MCP stdio servers). No build, test, judge, or guard owns the checkout.
- Active wave: newest manifest `.coding-hermes/waves/duckbrain-foreman-2026-12-09-05-25-07.json` (base 607c6c13, wave_size 2, rows DBR-004 + DBR-005). Its DBR-005 worker is LIVE — a `vitest run` process tree rooted in **/home/kara/worktrees/duckbrain-DBR-005**, i.e. OUTSIDE the product checkout. Three `gitreins guard` processes are also running. This lane launched no build or test and touched no worktree.
- Forward-looking observation (not a blocker): DBR-004 (scripts/recall-benchmark/, tests/, README benchmark section) and DBR-005 (src/http/routes/ registration, missing-namespace error shape, docs/) both touch shipped product paths. When they merge, the next pass sees the first non-zero product delta since 09504c8c was certified and owes a candidate rebind + fresh census.

## Open blocker set (board read at the tip, 06:20Z)

- Release-relevant nonterminal rows, unchanged in class from pass 45: RELEASE-2026-10-26-001 (canonical cut contract, pending — carries the standing minor-cut authority, owner 2026-11-11), RELEASE-2026-11-01-001, **RELEASE-2026-11-15-001 (decisive)**, -002, -003, -005, -006, RELEASE-2026-11-16-002, RELEASE-2026-12-01-001, INT-CI-096/-097/-102/-103/-104, DOGFOOD-033/-040. Rolling row RELEASE-2026-11-09-001 pending (detail as of pass 45).
- No new blocker was measured this pass; every finding tracks an existing open row, so no duplicate row is filed (duplicate-dispatch dedupe).
- INT-CI-104 (docs-gate red on "Run documented examples") stays in_progress on the board, but its arm is closed on main by 8c6ea6cb and 18 consecutive push runs are green; the row's own closeout is the foreman's, not this lane's.

## Decision

- **NO CUT, unchanged shipped product.** AUTHORIZATION is NOT the blocker — the minor v1.2.0 cut carries standing releng authority per RELEASE-2026-10-26-001 (owner ruling 2026-11-11). Mechanical gates in the release driver's OWN order (`.github/workflows/release.yml`):
  1. **Exact-SHA CI green on main** — SATISFIED (run 48239937969 at 6bd5cdbc, test + docker success).
  2. **Build CLI for npm package** — not exercised at a tag; package.json version 1.2.0 already matches the proposed tag string.
  3. **Publish package to npm** — **BLOCKED, owner-gated** (RELEASE-2026-11-15-001): npm E404, zero repository secrets, zero environments, user-owned account. First publication on the channel requires owner confirmation plus the NPM_TOKEN.
  4. **Notes from CHANGELOG** — would emit the stale `[1.2.0]` preamble; the refresh is owed at the cut commit (RELEASE-2026-11-15-002), and the notes MUST carry a `## Known issues` section sourced from the open QA/dogfood rows.
  5. **Create Release** — unreachable until step 3 passes.
- Standing product debts, NOT publication gates: deploy freshness (RELEASE-2026-12-01-001), dogfood pedigree (RELEASE-2026-11-15-005), v1.1.0 back-fill decision (RELEASE-2026-11-15-003), flake/gate closeouts (RELEASE-2026-11-15-006, RELEASE-2026-11-16-002, INT-CI-096/-097/-102/-103/-104, DOGFOOD-033/-040).
- Row writes this pass: rolling row RELEASE-2026-11-09-001 gets a pass-46 note append plus a structured detail refresh (binding moves from pass-45's c3174bc6/1099/48238189420 to 6bd5cdbc/1103/48239937969). **No new rows.** Wave budget 2 unused — every remaining blocker is owner-gated or foreman-owned, and this lane does not develop.

## Side effects

None on product or environment: no tag created, moved, or deleted; no Release object; no npm publish or pack upload; no image build or push; no unit started, stopped, or restarted; no product file touched; no row created or closed. Board: one rolling-row note append + structured detail refresh + `updated_at` stamp.

## Mutations in order (this pass)

1. This evidence artifact, committed and pushed from the shared checkout with an explicit pathspec.
2. Board carrier: rolling row RELEASE-2026-11-09-001 — `foreman_note` pass-46 append, `detail` structured refresh, `updated_at` stamp; committed with an explicit pathspec and pushed; read back from origin/main.
3. Ledger record `/releases/duckbrain/duckbrain-releng-2026-12-09-06-16-45-pass46` in namespace `releases`, minted AFTER both carriers push, citing only SHAs that already exist.
4. Delivery of this pass's decision and evidence table to the scheduler delivery channel, after the ledger readback.
