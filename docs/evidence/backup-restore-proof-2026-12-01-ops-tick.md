# Backup/restore proof — 2026-12-01 (ops tick, manual run; not yet scheduled)

Row: S3-RESTORE-DRILL-001. Ran the restore drill by hand this tick because the
last stored proof is 2026-11-05 (25 days old) and nothing scheduled has ever
run it: `systemctl list-timers --user --all` (42 timers) and
`systemctl list-timers --all` (22 timers) contain NO restore-proof/restore
unit. `node bin/duckbrain.js s3 status` prints no `lastRestoreProofAt` field,
so the row's arm 3 remains unmet — this file is the manual proof only.

Script under test: `scripts/restore-proof.sh` (helper
`scripts/proofs/restore-proof-s3.mjs`). Everything below is a real run against
the live Hetzner bucket (endpoint `https://hel1.your-objectstorage.com`,
`AWS_PROFILE=duckbrain`) at 2026-12-01 10:17-10:19 UTC, while the hourly push
`duckbrain-s3-sync.service` was NOT running (it had completed successfully at
05:15:10 -05; both drill passes ran after it finished — no concurrent writer).
Machine-readable result: `backup-restore-proof-2026-12-01-ops-tick.json` in
this directory.

## Run 1 — clean restore (exit 0)

    AWS_PROFILE=duckbrain scripts/restore-proof.sh --namespaces "hermes chat-archive"

- namespace census before: hermes 32 files / 15,863,195 bytes;
  chat-archive 623 files / 163,087,809 bytes (baseline 655 files, 178,951,004 bytes)
- throwaway prefix `restore-proof/20261201T101725Z` (pre-push census objects=0)
- push 39s (hermes 5s, chat-archive 34s), remote objects 657 == 655 files + 2 checksum ledgers — PASS
- local source tree deleted, then restored from the prefix by
  `duckbrain s3 sync all pull` with the namespace list enumerated from the REMOTE
- restore wall clock: 39s (engine exit 0); chat-archive — 623 files / 163,087,809 bytes in 31.2s (files/sec 19.98)
- namespace list: PASS (chat-archive hermes); file count: PASS (655);
  per-file sha256: PASS on ALL 655 files — no differences
- scratch daemon (port 28929, no embedding provider, /health 503 degraded by design):
  namespace census == restored set; known-key read
  `GET /api/memories/key/unblock-agent/ticks/unblock-2026-12-01T04:17-0500?namespace=hermes -> HTTP 200` (2562 bytes)
- cleanup on exit: `{"deleted":657,"remaining":0}` — the throwaway prefix removed every object it created

    [restore-proof] PASS — restore is byte-identical for 655 files across 2 namespace(s),
    and a scratch daemon read a known key out of the restored tree.

PROJECTION (not measured; labelled by the script): scheduler 259,367 files ->
~3.6h, pokemon-global 49,683 -> ~0.7h, fleet-quality 29,091 -> ~0.4h at the
measured sequential rate (0.0501s/object, S3_SYNC_CONCURRENCY=8).

## Run 2 — negative control, `--fault corrupt-one` (exit 1 by design)

    AWS_PROFILE=duckbrain scripts/restore-proof.sh --namespaces hermes --fault corrupt-one

- prefix `restore-proof/20261201T101907Z`, baseline 32 files / 15,863,195 bytes
- faulted object: `restore-proof/20261201T101907Z/hermes/event/2026-11/current.jsonl` (1,044,193 bytes overwritten with same-length garbage)
- the ENGINE refused: pull exit 1, named the key in its own output —

      [S3] pull hermes/event/2026-11/current.jsonl FAILED (integrity): ledger-sha256:
      sha256 0a69a9da... != ledger fd09f644... — corrupt bytes NOT written

- `NEGATIVE CONTROL RESULT: PASS — fault 'corrupt-one' was caught AT THE ENGINE (exit 1, key named, no unproven bytes written).`
- cleanup on exit: `{"deleted":33,"remaining":0}`

## What this does NOT prove

- It is still a MANUAL proof: no timer exists, arm 3 (`s3 status` printing
  `lastRestoreProofAt` + DEGRADED when older than 14 days) is unimplemented,
  and arm 4 (two consecutive scheduled runs) cannot exist until the timer does.
  The large namespaces (scheduler 259,367 files / 2.8 GB) remain exercised only
  by projection, not measurement.
- During the run the CLI printed `STALE BUILD: dist/ is 31377s older than
  src/` — the shipped surface served dist code for this proof (QA-DUCKBRAIN-026
  covers the stale-dist preference; both runs still passed on it).
