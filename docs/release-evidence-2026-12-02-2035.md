# DuckBrain release readiness — pass 21 (2026-12-02)

Measured by tick `duckbrain-releng-2026-12-02-20-35-00` (releng satellite, verify-only).
Supersedes `docs/release-evidence-2026-12-01-1850.md` (pass 20) for candidate binding;
that file remains the record of pass 20.

- Product checkout: `/home/kara/duckbrain` (`git remote -v`: origin `wojons/duckbrain`;
  gitlab mirror `coding-hermes/duckbrain-mirror`; s3daily snapshot remote — only origin
  is the release authority).
- Board carrier: `/home/kara/.hermes/stand-in/releng-lane/duckbrain/.coding-hermes/board`
  → `/home/kara/duckbrain/.coding-hermes/board`.
- Certified product candidate: `c5391fe573424800075de348006b1f215e6b270a`
  (`feat(cli): tables list|select|insert|update|delete ...`, CLI-TABLES-VERBS-001).
- Evidence/carrier tip: `07a3b27bc73122237c5ab3bc152ceb5753f99db3`
  (`chore(board): close CLI-TABLES-VERBS-001 + tick closeout`). Delta candidate→tip is
  bookkeeping only (`.coding-hermes/board/*`, `.coding-hermes/waves/*`, `.gitreins/tasks.yaml`);
  product-path diff empty.
- Baseline: tag `v1.1.0`, peeled commit `b65ba2e475c106c815d2baab4291983863616e55`.
- Fire ordinal: first firing of this tick id (no ledger key for it; no commit in the last
  8 carries the tick id). Ledger family continues at
  `/releases/duckbrain/duckbrain-releng-2026-12-02-20-35-00-pass21`.

## Decision: NO CUT

Two independent grounds, both mechanical:

1. **Exact-SHA CI is RED at the candidate.** Run `46963805846` (`CI`, push/main,
   `c5391fe5`) completed **failure**: job `test` (`143758962344`) fails at
   "Assert test-counts.json matches live suite" with
   `GAP-012 drift: test-counts.json (325 suites, 2811 tests) != live (326 suites, 2815 tests)`,
   and job `docker` (`143760999662`) was skipped as a consequence. The carrier tip
   `07a3b27b` re-fails identically in run `46967159624`. The repo's `release.yml` refuses to
   publish unless the exact tagged commit has a green push-to-main run, so a tag pushed now
   cannot produce a Release object.
2. **Publish channel is still empty (owner-gated).** `npm view duckbrain` = 404 (name never
   published); `actions/secrets` total_count = 0; `actions/variables` total_count = 0. A
   `v1.2.0` tag today passes the green-CI gate only after the red above is fixed, then dies
   at the npm publish step and leaves an orphan tag exactly like v1.1.0
   (`RELEASE-2026-11-15-001`).

## Census — v1.1.0..c5391fe5 (minor)

`conventional-commit-census.py` over `v1.1.0^{commit}..c5391fe5`:
910 total / 847 non-merge. Classes: feat 55, fix 65, perf 23, test 23,
other_conventional 389 (board 312, dogfood 22, ops 14, releng 10, qa 7, evidence 6,
tables 5, pm 5), non_conventional 60 (PM/tick/steward subjects; inspected, no shipped
behaviour that is not already covered by a conventional product commit),
revert 1, style 1. Breaking subjects 0, `BREAKING CHANGE` footers 0.
sum_check 847 = `git rev-list --no-merges --count` 847. Bump: **minor → v1.2.0**.

Material movement since pass 20 (`ed8d5563`..`c5391fe5`): 52 commits, 7 material
non-merge, **26 changed product paths** — fabric binding/record store, auth fabric-token,
HTTP query route + fabric-binding route, CLI `http`/`tables`/`human`, MCP tables tools,
surface capabilities/parity, `test-counts.json`, api docs. Candidate re-derived, not carried.

## Gate receipts

| Gate | State at this pass | Receipt |
|---|---|---|
| Exact-SHA hosted CI | RED | run 46963805846 @ c5391fe5 (test fail, docker skipped); carrier 46967159624 @ 07a3b27b also RED |
| Prior green run | success (previous tip) | 46945999204 @ 19e228bb |
| GitReins verdict | PASS, pass_class=degraded, exact candidate | `.gitreins/history/2026-12-02/5198c217` (also `8037bf21`, `d18a42e0`) — tier1 PASS, tier2 PASS with one Coverage criterion **ungraded** because the reviewer LLM died on a 429 (z.ai/glm-5.3-flash), fix_verification PASS, overall PASS, merge_recommendation needs_review |
| Channel (npm + secrets) | ABSENT | npm view duckbrain 404; actions/secrets 0; actions/variables 0 |
| Version surfaces | DRIFT | package.json 1.2.0 vs 1.1.0 at README.md:3, src/cli/human.ts:2888, src/mcp/server.ts:64, src/ssh/client.ts:51, src/http/routes/tables.ts:1332, and the CI assertion .github/workflows/ci.yml:47 |
| CHANGELOG [1.2.0] preamble | STALE | claims 397 total / 379 non-merge (28 feat / 35 fix / 4 perf); measured at this candidate 910 total / 847 non-merge with 55/65/23 |
| Dogfood battery | STALE | newest `docs/dogfood/2026-11-26-231341-integration.md` (2026-11-26); no candidate-bound battery |
| Deployed daemon | STALE | unit `duckbrain-http.service` ActiveEnterTimestamp 2026-12-01 02:02:31 -05, MainPID 1737933, NRestarts 1; `dist/bin/duckbrain.js` mtime 2026-11-30 16:56:33 -05; 27 `src/**/*.ts` newer than the artifact |
| Release objects | v1.1.0 tag-only | `gh release list` = v1.0.0 only; remote tags v1.0.0, v1.1.0 (peeled b65ba2e4); v1.1.0 has no Release object; v1.2.0 absent |

## Documented examples harness (DOCS-EXAMPLES-001)

Every fenced bash block in `docs/api/http-api.md` (39) and
`docs/guide/cli-reference.md` (34) is classified in
`scripts/docs-examples/classifications.json` and either executed verbatim
against a scratch daemon by `pnpm test:docs-examples` (a `ci.yml` step in the
`test` job) or skipped with a machine-readable reason code. The suite fails
when any block is unclassified or its documented outcome does not hold, and its
red arm catches a re-introduced `?select=` projection defect by naming
`docs/api/http-api.md:1208`. Observed output on the certified tree:

    blocks=73 executed=49 skipped=24 failed=0 unclassified=0

## Release tooling inventory

`.github/workflows/release.yml` is authoritative and triggers on `push: tags: v*`.
In-script gates: tag equals `v<package.json version>`; the tagged commit's push-to-main CI
run must be `success` (queried via API, suite not re-run); npm publish; then
`gh release create --verify-tag` with generated notes. No Makefile release target, no
`scripts/release*`, no goreleaser, no image build in the workflow.

## Disposition this pass

- **No new row** for the count-drift red: `INT-CI-096` (pending, 2026-12-02T16:58Z) already
  owns the GAP-012 manifest class. Appended one audit event carrying the fresh numbers and
  the recurrence count instead of opening a duplicate.
- Rolling row `RELEASE-2026-11-09-001` refreshed to pass 21 (candidate, tip, census, CI,
  blockers).
- No tag created, moved, or deleted. No Release object. No npm publish. No image build or
  push. No unit started/stopped/restarted. No product file touched.

## Blockers carried

`RELEASE-2026-10-26-001` (cut contract; minor cut authorized by owner 2026-11-11),
`RELEASE-2026-11-15-001` (channel: npm first publication + zero Actions secrets),
`RELEASE-VERSION-001` (version surfaces), `RELEASE-2026-11-15-002` (CHANGELOG preamble),
`RELEASE-2026-11-15-003` (v1.1.0 tag-only), `RELEASE-2026-11-15-005` (dogfood),
`RELEASE-2026-11-15-006` (OPS-002 deadline-test coin flip), `RELEASE-2026-11-16-002`
(deploy gate coupling), `RELEASE-2026-12-01-001` (stale deployed build),
`INT-CI-096` (count-drift recurrence), `INT-CI-097` (fabric-records teardown flake).

## Gate order (from release.yml, not inherited)

Mechanical preconditions fire before authorization is ever consulted: green exact-SHA CI →
tag equals package.json version → npm credentials → Release creation. The cut is held by
checks 1 and 3 of that list, both named above.
