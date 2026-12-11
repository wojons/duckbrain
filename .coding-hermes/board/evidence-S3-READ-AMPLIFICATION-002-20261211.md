# Evidence — S3-READ-AMPLIFICATION-002 (bounded remote prune on `s3 sync push`)

Tick: duckbrain-foreman-2026-12-11-03-03-09. Product commit: 413c5441 (feat(s3): bounded remote prune).
Carrier above product: ba324efb (test(cli): drain-retry teardown in cli-stdout-dogfood032 — verdict-persistence gate repair, test-only).

## RED (pre-fix) — src/s3/sync-prune-remote-s3readamp002.test.ts, before implementation
    Test Files  1 failed (1)
          Tests  11 failed (11)
Evidence captured pre-fix at /tmp/red-s3readamp002.txt (worker run).

## GREEN (post-fix) — same suite
    Tests  11 passed (11)
Focused regression (whole src/s3/): 28 files / 217 tests, all pass.
Full suite (post-rebase tree, counts manifest basis): 367 files / 3121 tests PASS.
    Test Files  367 passed (367)
          Tests  3121 passed (3121)
Counts manifest sync (same commit as product, 413c5441):
    test-counts.json synced to live suite: 367 suites, 3121 tests
    test-counts.json test counts match live suite (367 suites, 3121 tests)
test-counts.json:3-4 carries suites=367 tests=3121 — the POST-change counts including this row's 11 new tests.
CI counts-assert: exact-head run on 413c5441 conclusion=success (includes "Assert test-counts.json matches live suite").
`pnpm tsc --noEmit` clean; `pnpm build:cli` clean.

## BOUNDED / GUARD proofs (in-suite, mock S3)
- FAILIF guard: an object present in the fresh local walk is never planned for deletion (size/ETag drift included).
- --prune-max below plan size refuses and deletes nothing.
- --yes and --requested-by are both required for real deletion; without them the run is a dry-run plan print.
- Manifest guard: the plan is built from a fresh local walk inside the same run, never a cached manifest file.

## LIVE ARM (production bucket s3://duckbrain, authorized: standing owner authorization 2026-11-11 recorded on parent row S3-READ-AMPLIFICATION-001; row carries no owner-gate marker)

Dry-run (no --yes), plan printed, nothing deleted:
    [S3] prune coding-hermes: DRY-RUN — 10002 remote object(s) absent from the fresh local manifest (57613669 bytes) would be deleted; nothing was deleted. Re-run with --yes --requested-by=<who>.
Plan contents verified: 10001 x duckbrain/coding-hermes/config/2026-08/NNNN.jsonl (incl. 0001.jsonl 46312914B) + duckbrain/coding-hermes/.keys/meta.json (stale old keys layout; local is .keys/keys.json 4.6MB). NO manifest-present object in the plan. The partition parquet was never mirrored (walkLocal excludes .parquet as rebuildable) and is not in the plan.

Real run (--prune-remote --yes --requested-by=duckbrain-foreman-2026-12-11-03-03-09 --prune-max=10500):
    [S3] prune coding-hermes: deleted=10002 failed=0 (57613669 bytes reclaimed, plan guarded by a fresh local manifest of 10074 file(s))
    [S3] push coding-hermes: uploaded=2 downloaded=0 skipped=10072 in 332225ms

Post-prune re-LIST / wildcard read probes:
- `duckbrain s3 query "SELECT count(*) FROM read_json_auto('s3://duckbrain/duckbrain/coding-hermes/config/2026-08/*.jsonl')"` -> IO Error: No files found that match the pattern ... in ~2s. The read-plan LIST matches 0 objects: the 10,001 stale fragments are GONE and the ~58m20s read-amplification refusal no longer triggers (scan is inside the default budget).
- `duckbrain s3 query ... read_parquet('s3://duckbrain/duckbrain/coding-hermes/config/2026-08/*.parquet')` -> No files found in 2.789s: no parquet was ever mirrored (by design); the compacted partition's data lives in the namespace git store.

Data-integrity checks for the deletion:
- Local namespaces/coding-hermes/config/2026-08/ holds only data-1796956851155.parquet (3374998 bytes, 113,309 records — the compaction output verified on parent row 001, which absorbed current.jsonl's rows; local current.jsonl is absent by compaction design).
- The namespace git store HEAD tracks config/2026-08/data-1796956851155.parquet (blob 2d4eec87d107ddee02b800d984d57626387e261a), so DR rides the separately-synced git-history layer; the deleted remote objects were stale mirror copies of data already compacted.

Known residual (NOT this row): per-namespace s3 status shows history=stale age=44d and 5 unpushed live files — that is the S3-HISTORY-PUSH-STALL-001 block's standing mirror-hygiene context, unchanged by this row.
