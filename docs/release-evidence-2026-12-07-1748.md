# DuckBrain release readiness — pass 23 (2026-12-07)

Measured by tick `duckbrain-releng-2026-12-07-17-48-39` (releng satellite, verify-only).
Supersedes `docs/release-evidence-2026-12-02-2035.md` (pass 21) for candidate binding;
that file remains the record of pass 21. Fire ordinal: first firing of this tick id
(no ledger key for it in any namespace; no carrier commit names it). The global pass
counter continues 21 → 22 (carry-only re-fire of the pass-21 tick, ledger key
`/releases/duckbrain/duckbrain-releng-2026-12-02-20-35-00-pass22`, no artifact by the
zero-path rule) → **23**.

- Product checkout: `/home/kara/duckbrain` (`git remote -v`: origin `wojons/duckbrain`
  = release authority; gitlab mirror `coding-hermes/duckbrain-mirror`; s3daily snapshot
  remote — bystanders, untouched).
- Board carrier: stand-in `.coding-hermes/board` → `/home/kara/duckbrain/.coding-hermes/board`.
- Re-anchored this pass: `git fetch origin` then `origin/main == HEAD ==
  65a9daaa24afd55ee103336da7c914149a947b83` (single capture, fetch after).
- Baseline: tag `v1.1.0`, peeled `b65ba2e475c106c815d2baab4291983863616e55` (unchanged
  on the forge: `ls-remote` v1.0.0 f985433d / v1.1.0 b65ba2e4; no new tags).
- Working-tree census: no test/guard/judge process owns the checkout. Ambient only:
  the serving daemon (PID 176825), two MCP stdio clients, one `s3 sync all push`
  (S3 snapshot lane), and one read-only releng-tick poller (bash/sqlite3, sleeps 90s).
- Sibling residue preserved untouched: `.gitreins/tasks.yaml` (tracked, modified),
  `.tmp-r19r4-proof.mjs`, `docs/design/memfab-handbook/*` (untracked) — none staged.

## Candidate: REBOUND c5391fe5 → 65a9daaa (material)

`git diff --name-only c5391fe5..65a9daaa -- . ':!.coding-hermes' ':!.gitreins'`:
230 paths. Product source moved across src/auth (roles, fabric-token, namespace grants,
tokenAdmin), src/duckdb (BUG-039 extension-safety, lock/open), src/http routes (fabric
records/scoped/kinds, tables DDL-EVOLVE-002/003 + pk-ambiguity + idempotency + filtered
writes, adminTokens, namespaces, memories), src/mcp (server, stdio client + invalid-args
contract DOGFOOD-037, tools), src/s3 (history coverage/push-stall/restore drill), src/tables
(DB-5 adoption, declare, idempotency), src/fabric (record kinds DF-2026-42), src/search
(README-19-R4 inter-process lock), CLI (http/tables/query/human/stdio), src/utils/version.ts,
bin/duckbrain.ts, package.json + both lockfiles, `.github/workflows/ci.yml` +
`perf-baseline.yml` (release.yml UNCHANGED), CHANGELOG/README/docs, SDK regeneration.
Every prior-pass product measurement is superseded; nothing carries.

## Census — v1.1.0..65a9daaa (minor)

`conventional-commit-census.py` over `b65ba2e4..65a9daaa`: 1108 commits total,
1037 non-merge (71 merges). Classes: feat 72, fix 98, perf 25, test 43, docs 77,
chore 260, ci 5, other_conventional 395 (board 317, dogfood 22, ops 14, releng 10,
evidence 7, qa 7, tables 5, pm 5), non_conventional 60 (PM/tick/steward subjects
inspected — bookkeeping; one ships product behaviour already visible as merged PR #8
CORS preflight fix 3fde7e99), revert 1, style 1. Breaking subjects 0; `BREAKING CHANGE`
footers 0. sum_check 1037 = `rev-list --no-merges --count` 1037. Bump: **minor → v1.2.0**
(no major proposed).

## Decision: NO CUT — single decisive gate, owner-gated

1. **Publish channel is still empty (owner-gated).** Re-probed live this pass:
   `npm view duckbrain` = E404 (never published); `actions/secrets` total_count = 0;
   `actions/variables` total_count = 0. `release.yml` (unchanged since the prior
   candidate) publishes npm BEFORE it creates the Release object, so a v1.2.0 tag today
   would pass the CI gate and then die at publish, leaving an orphan tag exactly like
   v1.1.0 (`RELEASE-2026-11-15-001`).
2. **Authorization is NOT the blocker.** The v1.2.0 minor cut was authorized by the
   owner on 2026-11-11 (pending `RELEASE-2026-10-26-001`, canonical cut contract).
   The pass-21 CI red ground has **CLEARED** at the new candidate (below).

## Gate receipts

| Gate | State at this pass | Receipt |
|---|---|---|
| Exact-SHA hosted CI | GREEN at candidate | run 47867857862 (`CI`, push/main, head_sha 65a9daaa, completed 2026-12-07T16:33:11Z): jobs test + docker both success via `commits/<sha>/check-runs` |
| CI window (20 runs) | 8 consecutive greens since the last red | red run 47800339533 @ 50cda687 10:27:30Z (test failed, docker skipped; failing step UNREAD — the immediately following commit 034085bf re-synced test-counts and CI returned green; class owned by INT-CI-096) |
| Counts manifest | 360 suites / 3076 tests at HEAD, CI assertion green | `test-counts.json` @ 65a9daaa + run 47867857862 (GAP-012 class satisfied at tip; INT-CI-096 row still pending — audit event appended, no duplicate) |
| Publish channel | ABSENT (owner-gated) | npm view duckbrain E404; actions/secrets 0; actions/variables 0 (2026-12-07) |
| Version surfaces | UNIFIED — blocker resolved | `git grep "1\.1\.0" HEAD -- README.md .github/workflows/ci.yml src bin` = zero hits; package.json 1.2.0; RELEASE-VERSION-001 complete 2026-12-03T03:24:26Z (removed from open blockers) |
| CHANGELOG [1.2.0] preamble | STALE | claims 397 total / 379 non-merge (28 feat / 35 fix / 4 perf); measured at candidate 1108 total / 1037 non-merge with 72/98/25 (RELEASE-2026-11-15-002; refresh owed at the cut commit; 0c0d3e77 fixed the migration-guide section on 12-03 but not the preamble) |
| GitReins verdict | No candidate-bound verdict | newest PASS verdicts bind 48d6e894 (fb860cad, 3f9bb9a0 — README-22); delta 48d6e894..65a9daaa includes executable src/mcp paths → carries nothing (not BOUND-VIA-ANCESTOR). Task verdicts at 11263e01 (df3e2ad3 tier1-only PASS; 70d1eb0c, 59db2def failed) and 5dc26cde (e17c451a, ee7c9ac1 failed) are DOGFOOD-037 worker judgments (row in_progress, foreman-owned, not a release gate) — disclosed, not credited |
| Dogfood battery | STALE | newest `docs/dogfood/2026-11-26-231341-integration.md`; lane fired today (DOGFOOD-037 in_progress) but no candidate-bound battery (RELEASE-2026-11-15-005) |
| Deployed build | SPLIT: rebuild fresh, process stale | `dist/bin/duckbrain.js` rebuilt 2026-12-07 11:39:49Z with ZERO product `.ts` files newer (`find src bin -name '*.ts' -newer` = empty) — the rebuild arm that RELEASE-2026-12-01-001 tracked is fixed. Serving process PID 176825 started 10:39:40Z, BEFORE the rebuild → it executes the pre-5dc26cde build (≥1 product commit stale); restart still owed |
| Deploy posture | DRIFTED from the unit | `duckbrain-http.service` inactive (MainPID=0, empty ActiveEnterTimestamp) while an out-of-band `node bin/duckbrain.js http --port 3000 --auth=apikey` process serves — covered as evidence on RELEASE-2026-12-01-001 (audit event), no new row |
| Release objects | v1.1.0 still tag-only | `gh release list` = v1.0.0 only (2026-09-21); remote tags v1.0.0 f985433d + v1.1.0 b65ba2e4; v1.2.0 absent locally and remotely (RELEASE-2026-11-15-003) |

## Release tooling inventory (unchanged)

`.github/workflows/release.yml` authoritative, trigger `push: tags: v*`; in-script gates:
tag equals `v<package.json version>` → the tagged commit's push-to-main CI run must be
`success` (API query) → npm publish → `gh release create --verify-tag`. No Makefile
release target, no `scripts/release*`, no goreleaser, no image build in the workflow.
The repo's own path is used at cut time; no fallback invented here.

## Disposition this pass

- Rolling row `RELEASE-2026-11-09-001` refreshed to pass 23 (candidate rebound, census,
  GREEN CI, blockers updated: RELEASE-VERSION-001 removed as complete; INT-CI-096 kept
  with its premise currently satisfied at tip).
- Audit events (no duplicate rows): INT-CI-096 (fresh counts 360/3076 + green run id),
  RELEASE-2026-12-01-001 (fresh deploy numbers + unit/out-of-band drift).
- Ledger: `/releases/duckbrain/duckbrain-releng-2026-12-07-17-48-39-pass23` (namespace
  `releases`), read back after write.
- No tag created, moved, or deleted. No Release object. No npm publish. No image build
  or push. No unit started/stopped/restarted. No product file touched. Wave budget 2
  unused: the lane verifies only, and every remaining blocker is an owner decision
  (channel credentials) or a row a foreman already owns.
- Board census: 17 non-terminal P0/P1 rows at the tip (pass 22: 37).

## Open blockers carried

`RELEASE-2026-10-26-001` (cut contract; minor authorized 2026-11-11),
`RELEASE-2026-11-15-001` (channel: npm first publication + zero Actions secrets —
decisive), `RELEASE-2026-11-15-002` (CHANGELOG preamble, cut-time), `RELEASE-2026-11-15-003`
(v1.1.0 tag-only decision), `RELEASE-2026-11-15-005` (dogfood binding),
`RELEASE-2026-11-15-006`, `RELEASE-2026-11-16-002`, `RELEASE-2026-12-01-001` (deployed
process stale; rebuild arm now fixed, restart owed), `INT-CI-096` (row pending; class
green at tip), `INT-CI-097` (teardown flake row).

## Gate order (from release.yml, not inherited)

Green exact-SHA CI (now satisfied at the candidate) → tag equals package.json version
(1.2.0, surfaces unified) → npm credentials (ABSENT — fires here) → Release creation.
The cut is held by check 3 of that list.
