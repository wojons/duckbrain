# Native S3 push outcome integrity — 2026-12-14 UTC

## What was observed

The incident sample at 01:38 UTC showed `duckbrain_s3_last_push_age_seconds=757498` and `duckbrain_s3_unpushed_files=1236`. The former was an oldest-namespace aggregate, not an age for every namespace. That release could incorrectly substitute a local manifest timestamp (also written by pull) for a clean-push timestamp. The latter is a local estimate from mtimes and manifest entries, not a remote inventory or a prediction of files lost in restore.

Systemd invocation `8705caeb5cd14ce8b443130205da96d4` finished at 01:02:35 UTC, reporting 361/361 succeeded, zero failed and 21 transfers. It reported zero uploads and failures for `9router` (31 skips), `anime` (15 skips), and clean control `acme-iso-mfh003` (10 skips). The start of the next invocation `2971c39e558f4a6ea6a11184f35a8539` replaced the run ledger with `startedAt=2026-12-14T02:02:37.586Z, finishedAt=null`; the legacy ledger retained no prior-run history. The per-namespace records and read-only S3 checksum-ledger GETs tied to the second invocation were:

| Namespace | Namespace attempt UTC | Remote ledger last modified UTC | Ledger | Clean push on this host |
|---|---|---|---|---|
| `9router` | 02:02:47.997 | 02:02:47 | false; 16 unbacked / 31 paths | 2026-12-05 07:13:07.690 |
| `anime` | 02:02:56.175 | 02:02:55 | false; 9 unbacked / 15 paths | 2026-12-05 07:13:12.850 |
| `acme-iso-mfh003` | 02:02:54.024 | 02:02:53 | true; 0 unbacked / 10 paths | 2026-12-14 02:02:54.024 |

Both incomplete namespace records had `lastPushOk=false`, `failedUploads=0`, and `failures=0`; the systemd journal logged them with `failed=0`. The corresponding local manifests lacked SHA-256 for exactly the 16 and 9 paths flagged by the published ledgers. Read-only `ListObjectsV2` found that all 25 listed single-part ETags matched the MD5 of the corresponding local file bytes. In these samples the data existed; the ledger was missing evidence. The old engine proved equality to skip the PUT, then copied only existing hash fields. It could do that forever on a legacy/no-manifest entry. The aggregate counted object failures but not uncovered paths or rejected data PUTs, so it could report success while publishing `complete:false`.

After invocation `2971c39e558f4a6ea6a11184f35a8539` finished, the run ledger read `finishedAt=2026-12-14T02:16:09.909Z`, `ok=true`, `attempted=361`, `succeeded=361`, `failed=0`, `uploaded=117`, matching the journal. Restricting the census to on-disk namespace records with `lastPushAttemptAt` inside those exact start/end bounds gives **247 incomplete and 114 clean**, totaling the same 361 namespaces. All 247 incomplete records had zero reported upload and ledger-PUT failures. The three S3 ledger reads above are spot checks, not a remote census.

## Restore controls and safety boundary

Used only reads against production S3 (`GetObject`, `ListObjectsV2`, and `s3 sync <namespace> pull` to a new local root with an explicitly separate configuration). No production object was PUT, deleted, or overwritten by this investigation; no service/timer was changed. The normal timer remained independent of this audit.

* Positive: `acme-iso-mfh003` pull exited 0: 10 downloaded, 10 verified, 0 unverified, 0 failed; a recursive byte comparison against the live data files was identical.
* Negative: `9router` pull exited 16, flagging exactly the ledger's 16 unbacked paths even though 32 remote files could be downloaded and individually checked. Individually verifiable bytes do not make an incomplete declared snapshot a clean restore.
* In disposable MinIO, seed an equal data object before the source manifest exists, then run the patched engine through a request-recording proxy. The push issues no PUT of the equal data object, publishes the complete SHA-256 ledger, and a fresh-root pull verifies and reproduces the exact bytes. The suite also exercises a missing-ledger control.
* In the engine regression tests a path removed between walk and read reports `incomplete`, a rejected data PUT reports `failed`, and an equal object with no prior manifest reports `success`. An incomplete pass exits nonzero. The run UUID correlates the latest run record, namespace records written by that pass, and journal messages; it is not a metric label.
* Review regressions exercise abandoned empty, truncated, and dead-owner PID files, plus two competing processes: exactly one takes the run lock, backdating the lock does not displace it, and killing the owner lets the next pass publish a terminal record. Loopback scrapes report invalid run records as `unknown`, and invalid namespace state as a failed scan without coverage values. A valid legacy manifest without a hash remains readable; a valid legacy run remains readable for status without asserting a completeness-aware success.
* A namespace record that claims modern success without a complete ledger fails the scan. A valid failed attempt can still carry the timestamp of an earlier clean push. Removing the manifest from a known-clean loopback fixture preserves that clean age but counts every local file as uncovered; a timestamp alone cannot establish path coverage.
* The loopback scrape also counts a same-size rewrite whose observed mtime changed before push completion, and a size change with preserved mtime. Matching manifest metadata leaves the count at zero; neither drift case resets the last clean timestamp. This checks local metadata, not byte identity or remote inventory.

## Existing work and deployment

This changes outcome reporting and evidence publication, not the future generation protocol. Reuse existing implementation-board rows rather than filing parallel items:

- [S3-LEDGER-COMPLETENESS-001](https://github.com/wojons/duckbrain/blob/40cfd22ccdb19898b82c8ec9b9d4075d78cf911c/.coding-hermes/board/tasks.jsonl#L516) — regression in the completeness contract.
- [S3-SYNC-STOPPED-001](https://github.com/wojons/duckbrain/blob/40cfd22ccdb19898b82c8ec9b9d4075d78cf911c/.coding-hermes/board/tasks.jsonl#L492) — freshness and timer contract.
- [OBSDB-007](https://github.com/wojons/duckbrain/blob/40cfd22ccdb19898b82c8ec9b9d4075d78cf911c/.coding-hermes/board/tasks.jsonl#L463) / Hermes `t_9dab8781` — fleet-monitor ownership, existing scrape job, and delivery proof. [PR #7](https://github.com/wojons/duckbrain/pull/7) is a prior probe, not a rules deployment. Extend `ops/monitoring/duckbrain.rules.yml`; do not add a second scrape job or notifier.
- [S3-RESTORE-DRILL-001](https://github.com/wojons/duckbrain/blob/40cfd22ccdb19898b82c8ec9b9d4075d78cf911c/.coding-hermes/board/tasks.jsonl#L518) — restore verification. This audit does not replace fleet restore drills, or cover git-history/archives.

Test the rules with `promtool check rules ops/monitoring/duckbrain.rules.yml` and `promtool test rules ops/monitoring/duckbrain.rules.test.yml`. Controls cover stale/never-clean, growing versus high-but-flat backlog, a bad versus successful run, one missing target series alongside healthy telemetry, and complete scrape-job absence. Loopback `/metrics` tests exercise the real handler with positive and negative local state. Upon an approved rollout, keep the thresholds aligned with the hourly timer (3h age, sustained; increase of more than 50 files over an hour, sustained) and capture actual fleet scrape and notification delivery under OBSDB-007. Do not use production S3 mutations as alert injections.

A separate read-only invocation of the candidate sampler over the production local tree measured all 361 namespaces in 2.5s (5s budget), reporting oldest clean age 759850s and an estimated 1154 uncovered local files. This was not a live deployment or a remote inventory, and the sample is later than 01:38 UTC.

With the review's stricter state validation, a second read-only scan still accepted all 361 namespaces within the budget (3.214s), reporting an oldest clean age of 760760s and 1154 estimated uncovered files. This verifies compatibility with the existing local state, not the health of the remote backup.

After adding the outcome-consistency and missing-manifest checks, the same read-only scan accepted all 361 namespaces in 2.398s, reporting oldest clean age 761389s and 1154 estimated uncovered files.

The PR does not deploy code or alerts. A separate safety review is required before any production remediation push (including a checksum-ledger PUT). Require a new, correlated clean run and representative fresh-root restore checks after rollout before declaring the production backup healthy. Current assessment: not verified healthy.
