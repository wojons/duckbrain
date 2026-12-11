# DF-CLOSURE-EVID-001 provenance

ch:trace row=DF-CLOSURE-EVID-001

Purpose: source-verify the three fields (`reasoning`, `commit_hash`, `worker_summary`)
that `.coding-hermes/board/tasks.jsonl` currently carries as `null` for six closed rows
(DB-002, DF-0925-01, DF-0925-03, DF-2026-2, RELEASE-2026-10-07-002, RELEASE-CUT-001), so
the board-closure WARN can be backfilled from real evidence instead of invented text.

Scope and limits of this work:

- Research only. **This artifact does not modify the board.** The foreman owns every
  board edit; nothing here is a claim that the board was updated.
- Every hash below is a full, resolvable object in this repository. Each was verified
  with `git cat-file -t` / `git log -1` and, where relevant, `git merge-base
  --is-ancestor <hash> HEAD`.
- `reasoning`, `commit_hash` and `worker_summary` are proposed as **non-empty strings**
  for all six rows, per the row's acceptance criteria. Where a row currently stores
  `reasoning` as an array, the conversion is specified as a verbatim join — no entry is
  paraphrased, truncated or reordered.
- Where a row has no product commit, that is stated explicitly and the proposed
  `commit_hash` names the **administrative** commit that recorded the close. No verified
  success is implied where the evidence says otherwise (notably RELEASE-CUT-001's failed
  artifact leg, DF-0925-01's red CI at closeout, and DF-0925-03's tier-1 test failure).

Two facts drive most of the findings:

1. **The nulls are migration-era field loss, not later corruption.** `DB-002` already
   carries `reasoning=null, commit_hash=null, worker_summary=null` in the first commit
   that put the row into JSONL (`814a178f`, the JSONL-normalization tick), while its
   `completed_at` and `foreman_note` survived. The closeout text for the four
   tick-era rows lives in `.coding-hermes/board/events.jsonl` (`task_completed` events),
   not in the task rows.
2. **IDs were reused in this repo.** `DB-002` exists twice in history: a 2026-07-11 code
   fix and the 2026-08-01 investigation row that is live today. Keying a backfill on the
   id substring in `git log` attributes the wrong commit.

---

## Row DB-002

**Published row state now:** `status=complete`, `priority=P2`,
`completed_at=2026-08-01 21:16:47.755094`, `updated_at=2026-08-01 21:16:47.755094`,
`reasoning=null`, `commit_hash=null`, `worker_summary=null`; `foreman_note` present.

**What actually happened.** Investigation-only close; no code change. The row was created
2026-08-01 19:49 (events.jsonl id 14) after a tick-219 context load failed with
`DUCKDB_CONNECTION_LOST` on the default namespace over stdio MCP. Tick 220 closed it
(events.jsonl id 15, verdict: "investigation complete — daemon lock root cause verified,
stdio servers exonerated, 6 stale daemons killed, no code fix needed"). Root cause: the
production `:3000` daemon holds the exclusive DuckDB write lock on
`namespaces/default/duckdb.db` (single-writer); the two stdio servers named at tick 219
were already dead; a read-only open also blocked; six stale `tsx` test daemons
(ports 34149 / 31360 / 45982 / 40228 / 47655 / 49319) were reaped and held no locks;
HTTP `:3000` fallback was healthy and is the documented path.

**Proposed `commit_hash`: `9e4519429a9740850f0e53a87ac638f8b971d11f`**
`chore(foreman): Tick #220 — DB-002 investigation complete (daemon lock root cause
verified), board updated (event 16)`, 2026-08-01 21:16:59 -0500.

- Label: **ADMINISTRATIVE CLOSEOUT — not a product commit.** Its diff touches only
  `.coding-hermes/board/tasks.parquet` and `events.parquet` (binary board state). No
  product commit exists for this row; none should be implied.
- Readable record of the same close: `814a178f2adc02507e912704ab004569f3d09b73`
  `board: tick #336 — JSONL-NORM-001: JSONL canonical store, untrack board.db/parquet
  (Bane directive 08-07)` (2026-08-07), which introduced the human-readable
  `events.jsonl` rows 13-16 and the `tasks.jsonl` row for DB-002. That commit is also
  where the row's three fields are first observed as `null`.

**Proposed `reasoning` (string).** Derived only from the row's `foreman_note` and
events.jsonl 13-16: root cause verified as the production `:3000` daemon's exclusive
DuckDB write lock on the default namespace (single-writer); the two stdio MCP servers
named in tick 219 were dead at verification (only PID 2078916 held the default-namespace
handle) and are exonerated; read-only open also blocked; six stale `tsx` test daemons
killed (held no locks); HTTP `:3000` fallback verified as the documented path (write 201
/ delete 204). No code fix: closing as expected single-writer behaviour, not a defect.

**Proposed `worker_summary` (string).** "Investigation-only close, no code change:
production `:3000` daemon's exclusive DuckDB write lock on the default namespace is the
root cause; the tick-219 stdio servers were already dead and exonerated; 6 stale tsx test
daemons reaped; HTTP `:3000` fallback verified as the documented path."

**Attribution hazard — DO NOT use the 2026-07-11 commits.** Both belong to a different,
earlier DB-002 row under the pre-JSONL `tasks.md` schema:

- `b4b57b2553a1a550f05aa64b2fa03668489e5a76` `fix(DB-002): root-cause DuckDB singleton
  connection corruption` (2026-07-11) — `src/duckdb/connection.ts`, `src/mcp/tools/recall.ts`.
- `a518bd6b09a5a213a8afd8141d5c7b0a7868909d` `chore: mark DB-002 complete on task board`
  (2026-07-11) — `.coding-hermes/tasks.md` only.

---

## Row DF-0925-01

**Published row state now:** `status=complete`, `completed_at=2026-09-28 22:55:00`,
`worker_status=complete`; `reasoning`, `commit_hash`, `worker_summary` absent.

**What actually happened.** Product fix landed via a worktree and merge. Primary source is
events.jsonl id 1 (`task_completed`, 2026-09-28 22:55, tick 607), which carries
`commit_hash: "8381dc8"` and `worker_summary: "ops/tables allow-list in SSE replay: live
replay delivers only filtered events; regression suite green"`, plus a foreman note naming
the ancestor check and the 3-file/15-test targeted run.

Git verification:

- Implementation: `8381dc88d86eca71302f4b2c128961f728475acd`
  `fix(realtime): enforce ops/tables allow-list in SSE replay (DF-0925-01)`
  (2026-09-25 22:05:24 -0500) — `src/http/realtime/hub.ts` (+32/-2) and a new 321-line
  `src/http/routes/realtime-replay-filter.test.ts`.
- Merge: `cca13c7a5347ddfb6271c3b2599121e222b1f176`
  `Merge branch 'wt/DF-0925-01' into feat/native-s3` (parents: first-parent `0ce3565c`,
  second parent `8381dc8`).
- Both are ancestors of this branch's HEAD; the test file exists at HEAD.

**Proposed `commit_hash`: `8381dc88d86eca71302f4b2c128961f728475acd`** (product commit).

**Proposed `reasoning` (string).** The replay loop re-delivered from the change feed
without applying the subscriber's resolved `ops=`/`tables=` allow-list, so a resumed
subscription with `ops=delete` replayed all 241 inserts plus the single delete (live
subscription filtered correctly, which is what exposed the asymmetry). The fix applies
the same allow-list predicate in the replay path as in the live enqueue
(`src/http/realtime/hub.ts`). Coverage: 6 regression tests in
`realtime-replay-filter.test.ts`, targeted realtime suites 2 files / 11 tests PASS at
close. GitReins verdict `9d51bda0`: tier-1 secrets+tests PASS (178 suites / 1412 tests),
tier-2 COMPLETE.

**Proposed `worker_summary` (string).** "ops/tables allow-list enforced in the SSE replay
path (`src/http/realtime/hub.ts`) with a 6-case regression suite
(`src/http/routes/realtime-replay-filter.test.ts`); landed via merge `cca13c7`, judged
PASS (`9d51bda0`)."

**Contradictions / caveats that must not be hidden.**

- CI on the exact closeout commit `567c7ac` was RED (run 36277098223, failing the AGENTS.md
  test-count assertion). That is an unrelated documentation-count break, filed separately
  as INT-CI-013. The honest close reason is "fix landed + judge PASS", not "green CI at
  the closeout commit".
- The same tick reported the full local battery as not green (176/178 suites,
  1412/1412 tests, 2 pre-existing config-cleanup failures) and explicitly refused to claim
  a green full battery.

---

## Row DF-0925-03

**Published row state now:** `status=complete`, `completed_at=2026-09-28 22:55:00`,
`worker_status=complete`; `reasoning`, `commit_hash`, `worker_summary` absent.

**What actually happened.** Documentation fix landed. Primary source is events.jsonl id 2
(`task_completed`, 2026-09-28 22:55, tick 607): `commit_hash: "d0ae858"`,
`worker_summary: "SUPA-5 marked shipped in positioning.md + spec with open-defect notes"`.

Git verification:

- Implementation: `d0ae858574e1f09615c76b88ec2ec0755e67aa1d`
  `docs(realtime): mark SUPA-5 change feed shipped with evidence + open defects
  (DF-0925-03)` (2026-09-25 22:15:28 -0500) — `docs/guide/positioning.md` (+/-),
  `docs/specs/SUPA-5-realtime.md`, `docs/specs/SUPA-8-positioning.md`,
  `docs/dogfood/2026-09-25-sse-feed-integration.md`.
- Merge: `accf1cbc88787b9d6b0eca78cd86bed6a776c9d3`
  `Merge branch 'wt/DF-0925-03' into feat/native-s3` (second parent `d0ae858`).
- Pre-rebase twin of the same content: `0ce3565c851b2f90e9edf2979d44cfaaaffc5b7d`.
- `d0ae858`, `accf1cbc` and the positioning doc are all present on this branch.

**Proposed `commit_hash`: `d0ae858574e1f09615c76b88ec2ec0755e67aa1d`** (product commit).

**Proposed `reasoning` (string).** The docs claimed a shipped, live-verified capability was
"Planned / pending implementation", violating the positioning page's own strict-evidence
doctrine in the under-claim direction. Live verification in the filing run established the
feed works: ready/change/heartbeat frames, `dbch1` cursor decode `{v,ns,commit,ordinal}`,
400 INVALID_CURSOR on a bad cursor, 410 CHANGE_CURSOR_GONE with resync guidance,
restart-safe replay, contiguous per-commit ordinals 1..N across 7 commits / 241 events. The
fix flips the capability matrix row to available/shipped with named on-disk test files as
evidence and records open defects DF-0925-01/02 in the same edit.

**Proposed `worker_summary` (string).** "SUPA-5 change feed marked shipped in
`docs/guide/positioning.md`, `docs/specs/SUPA-5-realtime.md` and `SUPA-8-positioning.md`
with named test evidence; open defects DF-0925-01/02 noted in the same edit."

**Contradiction — a judge FAIL exists, and here is exactly what failed.** Commit
`976887e8d2ad26d8f601bf980338244db0f152f4` (`verdict: DF-0925-03 — FAIL`, 2026-09-26)
graded `0ce3565c` (the pre-rebase twin) at `.gitreins/history/2026-09-26/fb047b9a/`:

- `stages.tier2`: **PASS** — "SUPA-5 is documented as SHIPPED in both the spec and
  positioning matrix with named on-disk test evidence (7 suites/20 tests verified green),
  open defects DF-0925-01/02 noted, no live Planned remnants, and the change is docs-only."
- `stages.tier1`: FAIL — secrets PASS, tests FAIL. The only failing suite is
  `src/http/routes/memories-pagination-gap024.test.ts` (pagination response equality,
  GAP-024), unrelated to this docs change.

So the row was closed on tier-2 acceptance of the actual criteria plus foreman verification
of the landed diff, while tier-1 was red on an unrelated suite. Backfilled text must say
that, not "judge PASS".

---

## Row DF-2026-2

**Published row state now:** `status=complete`, `completed_at=2026-10-22T09:56Z`,
`updated_at=2026-10-16T13:40:00Z`; `reasoning` is a 2-element ARRAY;
`commit_hash`, `worker_summary` absent.

**What actually happened.** Fix landed, then the row was closed by the PM tick after an
earlier worker-liveness failure. Git verification:

- Product commit: `f048cb3335280e73695b4c29a36074e3f4cc1d5c`
  `fix: zero-hit search hints at a stale index instead of bare silence. Addresses
  DF-2026-2.` (2026-10-20 09:42:43 -0500) — `src/search/query.ts` (+19),
  `src/search/search-freshness-dbgap047.test.ts` (+91),
  `docs/guide/cli-reference.md` (+6). Single parent, no merge; ancestor of HEAD; the test
  file exists at HEAD.
- Closure: `a91d753b9f3124ede0023d4e159133528a25fcca`
  `board(duckbrain): PM tick duckbrain-pm-2026-10-22-09-26-32 — dispatchability pass`
  (2026-10-22 04:55:57 -0500) flipped this row `failed → complete` and set
  `completed_at=2026-10-22T09:56Z`; `reasoning` was appended (entry 2) in that diff.

**Proposed `commit_hash`: `f048cb3335280e73695b4c29a36074e3f4cc1d5c`** (product commit).

**`reasoning` conversion (preserve meaning).** Join the two existing array entries
verbatim, in order, with a blank line between them (`"\n\n"`). Entry 1 records the defect
and fix direction; entry 2 records the PM verification, containment, the falsified
acceptance criterion and the replacement proof. Entry 2 is the only record that the
original command-level AC is unsatisfiable as written — it must not be dropped.

**Proposed `worker_summary` (string).** "Zero-hit keyword search now prints a staleness
hint when the namespace partition is newer than `meta.indexedAt`; landed as `f048cb33`
with a 15-test RED-proven freshness test and a CLI-reference hint section. Closed on
product evidence after an earlier worker-liveness failure."

**Contradictions / caveats.**

- The row first FAILED on worker liveness (foreman event: "worker liveness failure — no
  commits or file modifications after 10+ minutes; worktree cleaned"), yet the worker's
  commit is an ancestor of HEAD. The failure reason and the closure reason differ; the
  backfill must state that the failure was liveness-only, not product.
- The original acceptance command is falsified as written: the CLI requires `--domain`
  and a `/key`-shaped key, and a fresh write auto-builds the index so a genuine zero-hit
  produces no hint. Only the stale/row-bound arm yields the hint. This is recorded in
  reasoning entry 2 and in the row's `foreman_note`.

---

## Row RELEASE-2026-10-07-002

**Published row state now:** `status=complete`, `type=release`, `priority=3` (number),
`completed_at=2026-10-22T09:56Z`, `updated_at=null`, `blocked_reason` retained;
`reasoning` is a 1-element ARRAY; `commit_hash`, `worker_summary` absent.

**What actually happened.** No product commit of its own. This was a readiness re-sweep
whose only blocker was owner authorization to cut v1.1.0; its evidence block explicitly
says no cut authorization existed. The v1.1.0 cut landed 2026-10-20/21 (see
RELEASE-CUT-001), so the PM tick of 2026-10-22 folded this row into RELEASE-CUT-001:
"one job, one id: superseded by RELEASE-CUT-001". Closure commit:
`a91d753b9f3124ede0023d4e159133528a25fcca` (same PM tick; row `pending → complete`,
`reasoning` added, `completed_at` set).

**Proposed `commit_hash`: `a91d753b9f3124ede0023d4e159133528a25fcca`**

- Label: **ADMINISTRATIVE SUPERSESSION — not a product commit** (`tasks.jsonl` only,
  8 insertions / 8 deletions across 8 rows in one dispatchability pass; three of the eight
  are the release/DF rows cited here). No product commit exists for this row. In the same
  diff `reasoning` went `null → array[1]` and `status` went `pending → complete`.

**Proposed `reasoning` (string).** Preserve the single existing array entry verbatim: the
sweep's GO condition was "pending Bane authorization — CI green on HEAD"; that condition
was resolved by the landed v1.1.0 cut (`b65ba2e4` in origin/main; tag, version 1.1.0 and
CHANGELOG verified the same tick); the row carried no acceptance criteria of its own and no
decision the tag's landing does not already satisfy, so it was superseded by
RELEASE-CUT-001 rather than executed.

**Proposed `worker_summary` (string).** "Readiness re-sweep only — no code or release
artifact of its own. Blocked on owner authorization for v1.1.0; superseded 2026-10-22 by
RELEASE-CUT-001 after the v1.1.0 cut landed."

**Contradictions / caveats.**

- Its `evidence` block and `blocked_reason` still describe the pre-cut state (package.json
  1.0.0, only the v1.0.0 tag, no artifact attachment). They are stale relative to the
  close; the supersession text in `reasoning` is the authority, and the backfill must not
  restate the stale block as current.
- `updated_at` is `null` (never set), so field ordering cannot date the close; use
  `completed_at` plus the closure commit.
- `priority` is the number `3` while sibling rows use `"P1"/"P2"/"P3"` strings — a schema
  inconsistency noted only; out of scope to change.

---

## Row RELEASE-CUT-001

**Published row state now:** `status=complete`, `completed_at=2026-10-22T09:56Z`,
`updated_at=2026-10-02T03:17:30.757305+00:00` (stale: predates the close);
`reasoning` is a 2-element ARRAY; `commit_hash`, `worker_summary` absent.

**What actually happened.** The v1.1.0 release cut landed. Git verification:

- Release commit: `b65ba2e475c106c815d2baab4291983863616e55`
  `chore(release): v1.1.0 — bump package + user-visible version constants, add the 1.1.0
  changelog entry covering v1.0.0..HEAD` (2026-10-20 22:37:27 -0500) — CHANGELOG (+74),
  `package.json`, `README.md`, `bin/duckbrain.ts` and four version constants.
  Ancestor of HEAD.
- Annotated tag object `v1.1.0` = `6def80e0f0ddfbed700819e25e99a08d7e0e58ca`, whose target
  commit is `b65ba2e4` — i.e. the tag ref is an annotated-tag object, not a commit. The
  `commit_hash` field must carry `b65ba2e4`, never `6def80e0`.
- Closure commit: `a91d753b9f3124ede0023d4e159133528a25fcca` (PM tick 2026-10-22; row
  `pending → complete`, `completed_at` set, `reasoning` converted `string → array[2]` by
  appending the PM close entry — the pre-close entry is unchanged).

**Proposed `commit_hash`: `b65ba2e475c106c815d2baab4291983863616e55`** (release-prep
product commit that the closeout evidence names as the tag commit).

**Proposed `reasoning` (string).** Join both existing entries verbatim, in order, with a
blank line between them. Entry 1 is the measured filing basis (HEAD `main` 2026-10-02:
package.json 1.0.0, only `v1.0.0` tag, CHANGELOG top 1.0.0, 229 commits since v1.0.0,
3 feat, 0 BREAKING, CI 10/12 green; three required steps of which only version-prep is
engineering). Entry 2 is the PM close evidence (exactly one `v1.1.0` tag, annotated
2026-10-20 22:37:41, message "DuckBrain v1.1.0"; `b65ba2e4` contained in origin/main;
`ls-remote` tag = `6def80e0`; package.json 1.1.0; CHANGELOG `## [1.1.0] - 2026-10-21`)
plus the explicit follow-up that the release workflow artifact leg failed.

**Proposed `worker_summary` (string).** "v1.1.0 cut landed: release-prep commit `b65ba2e4`
(tag `v1.1.0` → annotated object `6def80e0`) with package.json 1.1.0 and a CHANGELOG
section covering v1.0.0..v1.1.0; tag/version leg verified in origin/main. The release.yml
artifact publication leg failed and is tracked separately."

**Contradictions / caveats that must not be hidden.**

- Tag/version leg succeeded, but the published-artifact leg did NOT: the closeout's own
  text cites `gh run 39539627477` on release.yml at that tag as FAILURE (release job
  reached 11 real steps) and `gh release list` showing only "Release v1.0.0". Backfilled
  text must not read as "release fully shipped".
- No owner-authorization record is cited in the row or its evidence, even though the row
  was filed OWNER-GATED and its own text says a ticking process cannot self-grant it. The
  close asserts the measured landing only; that gap is recorded here rather than papered
  over.
- `updated_at` (2026-10-02) predates `completed_at` (2026-10-22) — the close did not
  refresh `updated_at`.

---

## Cross-row findings

1. **Two of the six rows have no product commit** — DB-002 (investigation-only) and
   RELEASE-2026-10-07-002 (superseded). Their `commit_hash` can only honestly name an
   ADMINISTRATIVE commit, and the accompanying text must label it as such.
2. **ID reuse is live in this repo** (DB-002: 2026-07-11 code fix vs 2026-08-01
   investigation). Any backfill must key on the row's creation era, not on the id
   substring in `git log`.
3. **The close path never wrote `commit_hash`/`worker_summary` into the task rows.** For
   DF-0925-01 and DF-0925-03 every revision of `tasks.jsonl` across the close window was
   checked: the rows go `pending → complete` with `completed_at`/`worker_status` only,
   and both fields stay absent. The values exist solely in the `task_completed` events
   (events.jsonl ids 1 and 2), which git corroborates.
4. **The nulls are migration-era.** The first JSONL appearance of DB-002 (`814a178f`) already
   has the three fields as `null`, with `completed_at`/`foreman_note` intact.
5. **Board truncation recovery reverted and re-closed three of these rows.**
   `b88f6badb851d1c3ff1ed534c9a5780790105dfa` (2026-10-20) truncated the board
   (BOARD-INTEGRITY-002); `26d4a6c2e2ac0b40ee0dcecf499d3276bcd7eceb` and
   `e3c6613052aca84b79f3e3b5683e62c8a145b739` (2026-10-21) restored rows from the
   pre-close snapshot `7410c484535da7a74a5ed557028009e7d9d279cc`, which put
   RELEASE-CUT-001 back to `pending`, RELEASE-2026-10-07-002 to `open` and DF-2026-2 to
   `failed`; `a91d753b` (2026-10-22) re-closed all three. A backfill must not treat those
   intermediate states as the record.
6. **One judge FAIL is attached to a row closed complete** (DF-0925-03, verdict `976887e8`:
   tier-2 PASS on the criteria, tier-1 red only on the unrelated
   `memories-pagination-gap024` suite). The close is defensible but is not "judge PASS".

## Proposed field table (the six tuples the acceptance criterion checks)

| row | commit_hash | reasoning | worker_summary |
|---|---|---|---|
| DB-002 | 9e4519429a9740850f0e53a87ac638f8b971d11f (ADMIN closeout) | derived from events 13-16 + foreman_note | investigation-only; no code change |
| DF-0925-01 | 8381dc88d86eca71302f4b2c128961f728475acd (product) | derived from event 1 + event 661 + 4818f49 | ops/tables allow-list in SSE replay + 6-case suite |
| DF-0925-03 | d0ae858574e1f09615c76b88ec2ec0755e67aa1d (product) | derived from event 2 + verdict 976887e8 | SUPA-5 marked shipped with evidence |
| DF-2026-2 | f048cb3335280e73695b4c29a36074e3f4cc1d5c (product) | join existing 2 entries verbatim | zero-hit stale-index hint + 15-test suite |
| RELEASE-2026-10-07-002 | a91d753b9f3124ede0023d4e159133528a25fcca (ADMIN supersession) | existing 1 entry verbatim | re-sweep only; superseded by the cut |
| RELEASE-CUT-001 | b65ba2e475c106c815d2baab4291983863616e55 (product release) | join existing 2 entries verbatim | v1.1.0 tag/version landed; artifact leg failed |

## Verification log (commands actually run in this worktree)

- `git cat-file -t <hash>` / `git log -1 --format='%H %ad %s' --date=iso <hash>` for every
  hash cited — all resolve to commits except `6def80e0`, which resolves to the annotated
  tag object for `v1.1.0` (documented above).
- `git merge-base --is-ancestor {8381dc8,d0ae858,f048cb33,b65ba2e4} HEAD` → 0 for each.
- `git show <rev>:.coding-hermes/board/tasks.jsonl | jq` at `79f05b43`, `26d4a6c2`,
  `3a00f929`, `3c2050d9`, `a91d753b` and HEAD to establish when each row gained its
  `status`/`completed_at`/`reasoning` and to prove the truncation-recovery reversion.
- `a91d753b` changed-row census by diffing serialized rows per id: 8 rows
  (DB-SUPA-4, DF-2026-2, MUSTER-001, QA-DUCKBRAIN-013, README-12,
  RELEASE-2026-10-07-002, RELEASE-CUT-001, ROLLOUT-DUCKBRAIN-001). For the three rows here
  the same diff closed them and converted `reasoning` from `null`/`string` to arrays
  (`null→array[1]`, `string[1]→array[2]`, `string[1]→array[2]`).
- `git show 976887e8:.gitreins/history/2026-09-26/fb047b9a/verdict.json | jq` for the
  tier split quoted above.
- `git cat-file -e HEAD:<path>` for `src/http/routes/realtime-replay-filter.test.ts`,
  `src/search/search-freshness-dbgap047.test.ts`, `docs/guide/positioning.md` — all exist.

## Residual unknowns (stated, not invented)

- DB-002 has no product commit and no acceptance gate beyond the investigation; the
  investigator's raw probe output (lsof/read-only-open timings) exists only in the tick
  audit text quoted in events.jsonl, not as a file artifact.
- RELEASE-CUT-001's owner authorization is not recorded anywhere in this repository; the
  close rests on measured tag/version containment only.
- The release.yml artifact-leg failure (`gh run 39539627477`) is cited from the row's own
  closeout text; this research did not re-query GitHub, so that specific claim is
  second-hand to this artifact.
