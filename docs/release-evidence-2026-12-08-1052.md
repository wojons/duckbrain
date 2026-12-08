# DuckBrain release-readiness sweep — pass 35

- Tick: `duckbrain-releng-2026-12-08-10-42-02` (live measured 2026-12-08T10:49:50Z; delivery target `telegram:-1003310984808:118900`, scheduler `deliver` column, mode `link`)
- Lane: duckbrain-releng (verify-only satellite). Board: `/home/kara/duckbrain/.coding-hermes/board` (stand-in symlink verified: `.coding-hermes/board -> /home/kara/duckbrain/.coding-hermes/board`).
- Decision: **NO CUT** — unchanged class. Product candidate **98ea7abb4363deff0c725d2d4bd958a7e47da9ad** UNCHANGED since pass 33/34; tip **9783160093bb971bd70c2b1caee04812ec63b3c4** == origin/main (fetched this pass, ahead/behind 0/0). Release-remote is the authority: `origin = github.com/wojons/duckbrain` (mirror `ghgitlab = coding-hermes/duckbrain-mirror` carries the same branch but was not re-anchored this pass; no divergence claimed).
- Bump proposal (carried, not recounted; census bound to its pass-33 endpoint 98ea7abb): v1.1.0..98ea7abb = 1074 non-merge commits; feat 72, fix 104, perf 25 (material 201); breaking subjects 0, BREAKING CHANGE footers 0 → **minor v1.2.0**.

## 1. Product identity (this pass, live)

`git diff --name-only 98ea7abb4363deff0c725d2d4bd958a7e47da9ad 9783160093bb971bd70c2b1caee04812ec63b3c4 -- . ':(exclude).coding-hermes' ':(exclude).gitreins' ':(exclude)docs/release-evidence-*' ':(exclude)releng' ':(exclude)reports'`

Result: **empty** — the three commits on the window (889d74d1 evidence doc, 1f7d9646 board carrier, 97831600 evidence-boundary correction) are bookkeeping-only; the product tree is byte-identical to the candidate. The candidate/census/CI-at-candidate bindings from passes 33–34 carry unchanged; the new red-binding moves to the new tip (below), and CI at the candidate itself is unchanged from pass 33 (run 48016743233, same arm).

## 2. Exact-SHA CI — RED (live-verified this pass)

Red of record: run **48034487814** at **9783160093bb971bd70c2b1caee04812ec63b3c4** (push, created 2026-12-08T09:56:14Z, completed failure). Jobs read live from the runs API: job `test` FAILURE at step **"Run documented examples"**; job `docker` skipped.

Verified from the run's failed step log this pass (not carried): summary line `blocks=78 executed=52 skipped=24 failed=2 unclassified=0`; the two FAILs are `docs/guide/cli-reference.md:187` (`Error: Namespace 'coding-hermes' does not exist.`) and `docs/guide/cli-reference.md:270` (`Error: Namespace 'hermes-telemetry' does not exist.`) — both host-only namespaces that legitimately exit 1 under the namespace-not-found parity landed in 461a1a32. Same arm previously filed and diagnosed (audit event 9074 on DOGFOOD-039, pass 28).

Fold into the same arm (both read live this pass, byte-identical shape `78/52/24/2`, both product-identical bookkeeping carriers):

- 48033950262 @ 889d74d1 (evidence carrier, 09:53:03Z)
- 48034322095 @ 1f7d9646 (board carrier, 09:55:15Z)

Streak: **21 consecutive failing push-to-main runs**, 2026-12-07T23:31:45Z → 2026-12-08T09:56:14Z (~10.4h), ending 48034487814. The pass-34 correction posture stands and is sharpened here: the newest three runs plus run 48016743233 (candidate) were read in detail inside this pass window against the same summary shape; the intermediate count carries pass-33/34 records and is not offered as per-run log proof for every run. Owning row: **INT-CI-104** (pending, P2); audit event appended on INT-CI-104 this pass with these numbers; no duplicate row filed.

`release.yml`'s first gate requires a green push-to-main run at the exact tagged SHA, so this red alone blocks any cut at the tip or the candidate.

## 3. Publish channel — ABSENT (owner-gated), pass-34 correction leg closed

Live probes this pass (10:46Z):

- `npm view duckbrain` → **E404** from registry.npmjs.org — package never published (RELEASE-2026-11-15-001 remains owner-gated).
- Repository Actions secrets: **0**; repository Actions variables: **0**.
- Repository environments: **none exist** (empty list) → no environment-scoped secrets can exist.
- `orgs/wojons/actions/secrets` → **404 Not Found**, and `gh api /users/wojons` → `"User"`: the repo owner is a **personal account**, so org-level secrets are structurally impossible, not merely unchecked.

This resolves the pass-34 correction item "org/environment credentials were not checked": within GitHub's permission model there is no credential scope that could reach `release.yml`'s npm publish step. First publication on the npm channel still requires explicit owner action (mint the token, add it as the repository secret, and approve first publish) — the cut stays owner-gated on RELEASE-2026-11-15-001 regardless of code readiness.

## 4. Tags, Releases, version surfaces

- Remote tags (ls-remote this pass): v1.0.0 (object 769fe4ed → peel f985433d), v1.1.0 (object 6def80e0 → peel b65ba2e4) — unchanged; v1.2.0 absent. Release list: **v1.0.0 only** (published 2026-09-21) → RELEASE-2026-11-15-003 (v1.1.0 tag-only orphan / back-fill decision) stands.
- `package.json` version: **1.2.0** (live read); version surfaces unified since 2026-12-03 (RELEASE-VERSION-001 complete, carried).
- `CHANGELOG.md` `## [1.2.0] - 2026-11-03` preamble still claims 397 total / 379 non-merge / 28 feat / 35 fix / 4 perf / 142 post-prep (read live this pass) versus the pass-33-candidate measurement 1074 non-merge and 72/104/25 → RELEASE-2026-11-15-002 stands; the refresh is owed **at the cut commit only** (criterion (A) on RELEASE-2026-11-09-001).

## 5. GitReins verdicts

Full-SHA grep of tip 97831600… over `refs/gitreins/history`: **no matches** (exit 1) — no verdict binds the tip. No exact-candidate verdict for 98ea7abb either (carried from pass 33/34). Task-scoped verdicts remain disclosed, not credited candidate-wide: 2026-12-08/031e266e binds b7e4b6ed (DOGFOOD-035, passed=false), d45d5e1b binds dad311bc (DOGFOOD-039, passed=false). Hosted CI is the candidate-wide gate and it is RED.

## 6. Deployed surface (content-bound this pass)

- Listener on :3000: `node`, pid **176825** (unchanged since pass 27; started 2026-12-07, `/health` 200 healthy at 10:46:54Z, uptime 86833.5s); unit context: process runs in the repo cwd outside the systemd unit (duckbrain-http.service inactive in prior passes — not re-opened).
- Process resolution (live this pass): `cwd = /home/kara/duckbrain`; cmdline `node bin/duckbrain.js http --port 3000 ...`; `bin/duckbrain.js` is the PERF-004 launcher which prefers `dist/bin/duckbrain.js` → the **served artifact is dist/bin/duckbrain.js**.
- Artifact-content binding: `git diff --quiet HEAD -- dist/` exit 0 and HEAD == origin/main → **served dist blob == origin/main committed dist** (content-level, correcting the pass-34 caveat that mtimes alone prove nothing).
- Staleness (product measurement, files classified): `dist/bin/duckbrain.js` mtime 2026-12-07 17:27:27 −05 with **3 runtime product source files newer** (`src/cli/human.ts`, `src/cli/query.ts`, `src/cli/namespace-guard.ts`, ≈22:37Z) plus 7 newer test files. Only 3 of the 10 newer `.ts` files are production code (pass-34 correction resolved by classification, not mtime inference). The running build lacks the last three CLI runtime-source changes → **RELEASE-2026-12-01-001 stands** (rebuild-then-restart owed; never restart on this evidence alone).

## 7. Dogfood

No candidate-bound battery: newest battery is still `docs/dogfood/2026-11-26-231341-integration.md` → RELEASE-2026-11-15-005 stands. Live row statuses this pass: DOGFOOD-033 in_progress, DOGFOOD-040 in_progress (INT-CI-103 dispatched as its unblocker, still pending). The 2026-11-26 battery remains uncredited (the sibling fire 10-17-58's "dist build unbound" note matches the pass-33/34 reading).

## 8. Checkout contention census

`/proc/*/cwd` census with the equality-or-separator prefix `/home/kara/duckbrain`: pids 176825 (the listener, above), 2323883, 2324044, 4189610 — the three extras are `node bin/duckbrain.js stdio` MCP sessions (ambient clients, not writers). Non-owned pids return Permission denied (harness sandbox) — census scoped to readable entries, no build, test, or judge process owns the checkout. The sibling foreman's **staged** wave manifest `duckbrain-foreman-2026-12-08-06-56-51.json` and the untracked `docs/design/memfab-handbook/*` pile are preserved untouched and excluded from this pass's commits.

## 9. Release tooling (cited, not invoked)

Still exactly one: `.github/workflows/release.yml` — gate 1 exact-SHA CI success, then npm publish, **then** Release creation (publish-before-Release order confirmed in prior passes and unchanged in the tree). No Makefile release target, no scripts/release*, no goreleaser config, no Docker image build. Nothing invoked: the workflow's own order makes any tag today an orphan on the npm channel (section 3).

## 10. Sibling fires of this window (lineage)

- `duckbrain-releng-2026-12-08-09-23-22` (ledger record 09:28:51Z): read-only, no artifact, no board carrier.
- `duckbrain-releng-2026-12-08-10-17-58` (ledger record 10:27:37Z, 15 min before this tick): read-only, no artifact, no board carrier; its record measured the same tip/candidate and left the org/env credential leg unresolved — closed here (section 3). Its record names run 48034487814, matching this pass's red of record.
- Neither wrote the board (rolling row `updated_at` = 2026-12-08T09:55:36Z = pass 34). This pass is **pass 35** of the rolling row: a different tick id, new dispatch carrying the same candidate per the re-fire rules — not a re-fire of 09-41-02.
- Ledger lineage: keys exist for passes 20–33 (with siblings) plus pass 34; passes for the two bare sibling keys above carry no suffix; this pass mints `/releases/duckbrain/duckbrain-releng-2026-12-08-10-42-02-pass35` after both carriers push.

## 11. Mechanical gate order for the next cut attempt

1. Exact-SHA CI green at the intended tagged SHA — blocked today by the docs-examples arm (INT-CI-104): `docs/guide/cli-reference.md:187` and `:270` exercise host-only namespaces; the fix row / docs-classification decision already sits with the foreman via audit event 9074.
2. Publish channel: owner must mint the npm token and register it before `release.yml` can pass gate 2 (RELEASE-2026-11-15-001).
3. Version-prep at the cut commit: CHANGELOG `[1.2.0]` numeric preamble refresh to the counts measured at that exact SHA (RELEASE-2026-11-15-002 / criterion (A)).
4. Deploy freshness is a standing product debt (RELEASE-2026-12-01-001) but not a publication gate.

Authorization is **not** the blocker: the minor v1.2.0 cut carries standing releng authority per RELEASE-2026-10-26-001 (owner authorization 2026-11-11).

## 12. Side effects

No tag created/moved/deleted; no Release object; no npm publish; no image build/push; no unit started/stopped; no product file touched; no row created (the one re-measured finding tracks the existing INT-CI-104/INT-CI-103/RELEASE-* rows; audit event appended on INT-CI-104); wave budget 2 unused (every remaining blocker is owner-gated or foreman-owned). Mutations of record: the evidence artifact commit, the board carrier commit (event + rolling-row note + structured detail), and the ledger record.

## 13. Mutations in order (this pass)

1. Evidence artifact committed and pushed (this file).
2. Board carrier: INT-CI-104 audit event + RELEASE-2026-11-09-001 note append + structured detail refresh, committed and pushed.
3. Ledger record minted at `/releases/duckbrain/duckbrain-releng-2026-12-08-10-42-02-pass35`.
4. Delivery to `telegram:-1003310984808:118900`.
