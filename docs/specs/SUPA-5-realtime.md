# SUPA-5 — Realtime Change Feed: Committed Append-Log SSE

- **Board row:** DB-SUPA-5 (P1, complexity 2)
- **Spec row:** DB-SUPA-10 (SPEC SET B)
- **Status:** Shipped (2026-09-25) — implemented and covered by the named tests below; open defects are listed under Known Issues
- **Evidence:** route `src/http/routes/realtime.ts` (`GET /api/ns/:ns/changes`, exported from `src/http/routes/index.ts`, mounted at `src/cli/http.ts:511`); implementation modules `src/http/realtime/hub.ts`, `src/http/realtime/replay.ts`, `src/http/realtime/cursor.ts`, `src/http/realtime/wire.ts`; test suites `src/http/routes/realtime-wire.test.ts`, `src/http/routes/realtime-routes.test.ts`, `src/http/routes/realtime-cursor.test.ts`, `src/http/routes/realtime-e2e.test.ts`, `src/http/routes/realtime-auth.test.ts`, `src/http/routes/realtime-fanout.test.ts`, `src/http/routes/realtime-replay.test.ts` (7 suites, 20 tests, green 2026-09-25) plus the legacy-isolation suite `src/http/routes/events.test.ts`; HTTP reference `docs/api/http-api.md` ("Realtime Change Feed (SUPA-5)")
- **Companion specs:** `docs/specs/SUPA-1-write-durability.md`, `docs/specs/SUPA-2-serialization.md`, `docs/specs/SUPA-3-rest.md`, and `docs/specs/SUPA-4-auth.md`

## Problem Statement

DuckBrain's legacy `createEventsRoutes` scaffold in `src/http/routes/events.ts` (a process-local `Map<string, Response[]>` with an unversioned `connected` payload broadcasting caller-supplied data) is **not** the DB-SUPA-5 contract; it remains legacy behavior and must not be represented as DB-SUPA-5 implementation. DB-SUPA-5 is implemented separately (see **Status** above) with its own durable, committed change feed.

The serializer provides an ordering seam but not an external cursor. `WriteOperation` is `insert | update | delete` and `WriteRequest` carries namespace, table, operation, row image, principal, and `seq` (`src/serialization/types.ts:3-18`). `NamespaceWriter` assigns `seq` while enqueueing (`src/serialization/namespaceWriter.ts:491-506`), sorts a flush batch by `seq` (`:670-680`), appends data then accepted audit rows (`:763-799`), schedules a namespace git commit (`:801-809`), and returns the accepted sequence (`:811-813`). That `seq` is process-local and resets after restart; it is neither an external cursor nor evidence that a namespace-git commit exists.

DB-SUPA-5 supplies one additive, committed-only change feed. The namespace append/audit log is the changelog; there is no broker, global event database, or best-effort process-memory history. Version 1 is SSE. WebSocket is deferred because the stated requirements are server-to-client ordered notifications and resumable replay, both served by SSE with ordinary HTTP auth, proxy behavior, and `Last-Event-ID` support. A future WebSocket transport may consume the same committed event records and cursor contract only after a separate compatibility decision.

## Acceptance Criteria

### Contract: committed change record and wire event

The implementation extends the accepted audit record written through `src/serialization/audit.ts` and `NamespaceWriter`; it does not treat the current untyped `/api/events/:namespace/broadcast` body as a change record. For each accepted write, the serializer appends one canonical change record to an `_audit/*.jsonl` chunk after the data append, in the same namespace flush. The accepted row persists the operation, table, row image/tombstone, key material, and `targetPath` (the namespace-relative data JSONL path) needed for replay. It does **not** persist an audit-file path or any commit-local total-order field: the committed tree identifies the audit segment and a git commit boundary does not exist when the serializer appends a row. A change becomes externally replayable only when the namespace repository contains a commit that includes both its data row and its corresponding accepted audit row.

DB-SUPA-5 makes `_audit/` an append-only segmented ledger with a reconstructable physical order; it is not a manifest partition. `_audit/current.jsonl` is the initial segment. Once it is sealed/full, it is never shortened or reopened for append. Rotated segments are zero-padded numeric names (`0001.jsonl`, `0002.jsonl`, …), are created monotonically with no numeric gap/backfill, and are never rewritten, deleted, renamed, or reordered. Canonical ledger traversal is **always** `current.jsonl` first, then numeric segments in ascending numeric order, with records inside each segment ordered by physical non-blank line number. `src/storage/jsonl.ts:82-111` already provides zero-padded numeric-name generation; the DB-SUPA-5 audit append implementation must enforce the stronger immutable-segment invariant above rather than relying on generic JSONL rotation, generic filename sorting, manifest membership, timestamps, or process-local `seq`.

The SSE data payload is a JSON object with this versioned schema. All field names are lower camel case. Unknown fields must be ignored by v1 consumers; required fields may not be omitted.

| Field | Required | Type and rule |
|---|---:|---|
| `version` | yes | integer literal `1` |
| `cursor` | yes | opaque restart-safe cursor defined below; also sent as SSE `id` |
| `namespace` | yes | namespace name, equal to the route `:ns` |
| `table` | yes | declared table name, including `memories` |
| `op` | yes | `insert`, `update`, or `delete` copied from `WriteRequest.op` |
| `row` | yes | post-operation row image for insert/update; tombstone row image for delete |
| `position` | yes | `{ commit: <40-hex SHA>, ordinal: <positive integer> }`; `ordinal` is derived post-commit as the one-based index of accepted change records newly added by that commit in canonical audit-ledger segment+line order |
| `committedAt` | yes | ISO-8601 time when the containing namespace commit was created, not client time |
| `tombstone` | yes | `true` only for `delete`; `false` otherwise |
| `schemaVersion` | yes | positive integer copied from the declared table entry in `schema.json`; `1` for the built-in `memories` compatibility entry |
| `key` | yes | object containing every declared key column and value; for `memories`, `{ "id": <id> }` |
| `transaction` | no | reserved opaque batch identifier; absent in v1 because SUPA-2 has only per-table batch atomicity |

A delete is never represented as `row: null`: consumers need a deterministic identity and enough tombstone context to invalidate local state. Its `row` is the tombstone record actually appended, `tombstone` is `true`, and `key` contains the declared key columns. A serializer request for a delete that lacks all declared key columns fails validation before enqueue; it cannot generate an unaddressable deletion event.

### Contract: route, grammar, authorization, and transport decision

The module is `src/http/routes/realtime.ts`, exported from `src/http/routes/index.ts` and mounted by `createHttpServer` in `src/cli/http.ts` (line 511) after the existing auth middleware and before `errorHandler`. The current `/api/events/:namespace` route remains legacy during a documented deprecation window but is not the DB-SUPA-5 contract and must not publish DB-SUPA-5 records.

`GET /api/ns/:ns/changes` is the only v1 subscription route. It requires the SUPA-4 namespace grant plus `tables.read` on every selected table. Its query grammar is deliberately small:

| Parameter | Grammar | Semantics |
|---|---|---|
| `tables` | absent, or comma-separated declared table names | absent means every table the principal may read; present selects an allow-list, duplicates are rejected, and an unauthorized or unknown table makes the whole request fail without revealing a partial stream |
| `ops` | absent, or comma-separated subset of `insert,update,delete` | absent means all three; duplicate or unknown token is `400 INVALID_SUBSCRIPTION` |
| `cursor` | one opaque cursor | resume after that committed event; mutually exclusive with a non-identical `Last-Event-ID` |

A successful response is `200 text/event-stream` with `Cache-Control: no-cache, no-transform`, `Connection: keep-alive`, and `X-Accel-Buffering: no`. Each change uses `event: duckbrain.change.v1`, `id: <cursor>`, and one `data: <JSON>` line. A successful connection first emits `event: duckbrain.ready.v1` with `{ "version": 1, "namespace": "...", "head": <latest committed cursor or null> }`; that control event is not a data change and has no SSE id. The server emits a comment heartbeat `: heartbeat` every 15 seconds.

WebSocket is **not in v1**. The implementation must not add a WebSocket route, dependency, or dual protocol. A later proposal must prove a client-to-server requirement or materially lower replay/fan-out cost while preserving the exact event JSON and cursor semantics above.

### Contract: cursor, ordering, delivery, and replay

A cursor is opaque ASCII in the form `dbch1.<base64url(canonical-json)>`, where canonical JSON is exactly `{ "v": 1, "ns": <namespace>, "commit": <40-hex SHA>, "ordinal": <positive integer> }` with keys in that order and no whitespace. It is deliberately **not signed**: a restart-safe HMAC would require a durable shared secret, key identifiers, rotation grace, and multi-process configuration that DB-SUPA-5 does not otherwise need. Clients store and replay the cursor verbatim and must not construct it. On every request the server decodes it, verifies exact encoding/version/namespace, proves that `commit` is reachable from that namespace's retained first-parent history, and proves that `ordinal` names exactly one committed accepted audit record. Any malformed, wrong-version, wrong-namespace, unreachable, or impossible position is `400 INVALID_CURSOR`. Cursor validation grants no access; SUPA-4 authorization filtering still runs before replay. A cursor never contains a serializer `seq` or depends on an ephemeral process secret.

For each first-parent namespace commit from the replay boundary through `HEAD`, the server compares that child `_audit/` tree with its first parent using git tree/object reads; it never derives chunk membership from `manifest.json`. It first discovers every child `_audit/*.jsonl` path, validates the fixed segment set/order (`current.jsonl`, then consecutive zero-padded numeric segments), and checks each parent segment's bytes are an exact prefix of the corresponding child segment. The only permitted changes are suffix lines added to the active append target and/or newly created monotonically numbered segments; a new numeric segment contributes all of its lines. The server collects those newly added lines in canonical segment+line order, filters to accepted change records, validates each record's operation/table/row/key/`targetPath` and the referenced data row at the same child ref, and derives ordinals `1..N` from the resulting sequence. It emits only after every changed audit line is accounted for and all accepted records validate. Rewrite, truncation, deletion, rename, numeric gap/backfill, line mutation, malformed accepted record, target/data mismatch, or an unaccounted-for audit change is `500 CHANGELOG_CORRUPT`, never a silently skipped event.

The committed position is `(commit SHA, derived ordinal)`. Across commits, order is first-parent namespace git history oldest-to-newest; within a commit it is canonical audit-ledger segment+line order. The ordinal is calculated only from the parent→child committed diff, so multiple serializer flushes collected by one debounced commit and rows appended before a process restart are ordered together without a pre-commit reset counter, timestamp, sequence, or other mutable total-order state. This defines a total order **within one namespace subscription** only. It makes no ordering claim across namespaces, processes before lock fencing, or a client-issued request order that has not reached the serializer.

No uncommitted accepted write is delivered as a change event. Before the namespace commit, it is an internal pending append with a process-local `seq`; it has no externally resumable cursor and is invisible to subscribers. The ready control event may report the latest committed head only. This intentionally trades immediate process-local notification for restart-safe semantics: every emitted change has `position.commit`, and every reconnect can replay it after process restart. Metrics may count pending writes but must never expose them as `durable`, `committed`, or a cursor.

Delivery is at-least-once. On reconnect, a supplied cursor resumes strictly after that cursor; a disconnect after the server wrote bytes but before the client persisted the id may yield a duplicate. Consumers deduplicate by `cursor` (or `position.commit` plus `position.ordinal`) and apply rows idempotently by declared key. The service does not promise exactly-once delivery, global ordering, or delivery after a client loses its cursor.

### Behavioral acceptance criteria

- **AC-1 (v1 wire shape):** GIVEN an authorized subscriber and a committed insert, update, and delete for one declared table, WHEN it reads the three `duckbrain.change.v1` events, THEN every payload validates against the required v1 schema, each event has an SSE id equal to `cursor`, and the delete contains a tombstone row plus declared key rather than `row: null`. **Checks:** `realtime-wire.test.ts` / `"v1 event schema and tombstone row image"`; `realtime-e2e.test.ts` / `"insert update delete stream"`.
- **AC-2 (SSE-only route and grammar):** GIVEN a v1 server, WHEN a client opens `/api/ns/nsA/changes` with valid `tables`, `ops`, and optional cursor grammar, THEN it receives SSE and the requested subset; WHEN it uses an unknown, duplicate, or malformed token, THEN it receives `400 INVALID_SUBSCRIPTION`; and no WebSocket endpoint exists. **Checks:** `realtime-routes.test.ts` / `"strict subscription grammar"`, `"SSE is the sole v1 transport"`.
- **AC-3 (committed cursor, not sequence):** GIVEN a write accepted by `NamespaceWriter` with a process-local `seq`, WHEN the debounce commit has not yet happened, THEN no change event is emitted and no resumable cursor exists; WHEN the namespace commit including data and accepted audit rows completes, THEN a fresh process derives each cursor ordinal from that commit's parent→child audit diff, validates the reachable commit and derived position, and resumes without any server secret, HMAC key, or pre-commit ordinal state. **Checks:** `realtime-cursor.test.ts` / `"does not publish pre-commit sequence"`, `"cursor replays after process restart without secret state"`, `"tampered or unreachable cursor is invalid"`; `realtime-replay.test.ts` / `"multiple flush batches in one commit derive contiguous ordinals"`, `"restart before commit derives no duplicate or reset ordinal"`.
- **AC-4 (namespace ordering and at-least-once):** GIVEN two committed changes in one namespace and two independently connected authorized clients, WHEN both subscribe before the changes and one reconnects using the first event id, THEN each live client observes the same commit/ordinal order, and the reconnect receives the second event (with duplicate first-event delivery permitted only if it resumes from an earlier persisted cursor). **Checks:** `realtime-e2e.test.ts` / `"two clients receive identical ordered positions"`, `"reconnect is at-least-once"`.
- **AC-5 (row and authorization filtering):** GIVEN a principal allowed to read only `tableA`, WHEN it subscribes without `tables`, THEN it receives only `tableA` changes; WHEN it requests `tableB` or a mixed authorized/unauthorized list, THEN the request is denied before replay and leaks no `tableB` event, key, cursor, count, or history boundary. **Checks:** `realtime-auth.test.ts` / `"implicit table filter"`, `"explicit unauthorized table is all-or-nothing"`.
- **AC-6 (bounded fan-out and liveness):** GIVEN a subscriber that stops draining and another that continues draining, WHEN the slow subscriber exceeds the configured event or byte queue bound, THEN only that subscriber receives `duckbrain.overflow.v1` containing its last delivered cursor and the connection closes; the healthy subscriber continues in order, heartbeats continue every 15 seconds, and request close removes timer and queue state. **Checks:** `realtime-fanout.test.ts` / `"slow subscriber overflow is isolated"`, `"heartbeat and close cleanup"`.
- **AC-7 (replay boundaries):** GIVEN a valid cursor within retained history, WHEN a subscriber reconnects, THEN replay compares each first-parent commit's complete `_audit/` ledger tree, derives its positions in canonical `current.jsonl`-then-numeric-segment line order, and starts strictly after that cursor before live delivery begins with no gap in committed positions; GIVEN a cursor older than configured retained history or whose referenced commit is pruned, WHEN it reconnects, THEN the initial request returns `410 CHANGE_CURSOR_GONE` with no partial SSE body and a documented full-resync instruction. **Checks:** `realtime-replay.test.ts` / `"all audit chunks are discovered before replay"`, `"current then numeric segment order is not lexicographic"`, `"strictly-after replay boundary"`, `"pruned history returns 410"`.
- **AC-8 (rotated-audit integrity):** GIVEN one namespace commit whose accepted audit records span an appended `current.jsonl` and a newly created numbered `_audit/*.jsonl` chunk, WHEN replay reads the commit, THEN it emits every newly added accepted record exactly once in derived contiguous ordinal order; WHEN a parent-prefix violation, numeric gap/backfill, rewrite, truncation, deletion, malformed accepted record, or target/data mismatch exists, THEN replay fails `CHANGELOG_CORRUPT` rather than silently continuing. **Checks:** `realtime-replay.test.ts` / `"multiple flush batches in one commit derive contiguous ordinals"`, `"restart before commit derives no duplicate or reset ordinal"`, `"current then numeric segment order is not lexicographic"`, `"parent prefix violation numeric gap rewrite or deletion fails closed"`.

## Edge Cases

- **Commit race:** the broadcaster may inspect only commits reachable from namespace `HEAD`; it must re-read `HEAD` after subscribing to avoid missing a commit between replay and live registration. The implementation uses a per-namespace feed lock: capture `HEAD`, register subscriber, replay through that head, then deliver later heads in order.
- **Audit/data mismatch, segment rotation, or restart:** replay enumerates the entire committed `_audit/` tree at each child and parent ref, not a manifest partition and not only `current.jsonl`. It requires the fixed canonical ledger order: `current.jsonl`, then consecutive numeric segments in ascending number, each line in physical order. Every parent segment must be an exact byte prefix of the child; only suffix additions to the active target and/or wholly new consecutive numeric segments are permitted. A commit containing several flushes, or rows appended before a writer restart, is one parent→child diff and gets derived ordinals only after commit. Missing/rewritten/truncated/deleted segments, a numeric gap/backfill, a malformed accepted row, target/data mismatch, or any unaccounted-for audit change is corrupt for realtime purposes. Do not invent an event from a data line or silently miss a rotated chunk. Stop that subscription with `500 CHANGELOG_CORRUPT`, log commit/path/line, and require repair; a later commit must not silently skip the bad position.
- **Git commit failure:** `src/git/autocommit.ts:64-124` is currently best-effort and logs a failure. The realtime implementation therefore polls/observes successful reachable `HEAD` movement, not timer execution. A failed commit leaves writes pending and unpublished; this is deliberately observable in metrics and health, not a live event.
- **New namespace first write:** current `commitNamespaceWithParams` synchronously initializes and commits a first namespace write (`src/git/autocommit.ts:144-155`). The change feed may publish only after that resulting commit is readable.
- **Authorization changes during an open stream:** authorize at connection, on every replayed event, and before every live enqueue. A revoked grant ends the stream with `event: duckbrain.revoked.v1` then close; it never continues to leak queued rows.
- **Subscriber limits:** default limits are 100 subscribers per process, 256 queued events and 1 MiB queued payload bytes per subscriber, maximum replay 10,000 events or seven days of first-parent commits, whichever is reached first. Reaching a limit is a specified overflow or `410`, not a memory-growth exception. Configuration is the `realtime` block in `DuckBrainConfigSchema` (`src/config/index.ts:108`).
- **Row images and PII:** authorization is applied before serialization to a subscriber queue. A change record may be retained in namespace git history for authorized auditors, but row-image redaction is not a v1 feature; table access is the boundary.
- **Legacy events route:** existing `/api/events/:namespace`, its broadcast POST, and stats endpoint are not a compatible resume protocol. They may coexist temporarily but must be marked legacy and cannot share active-connection state with the change feed.

## Non-Goals

- No WebSocket, Supabase Realtime protocol, Phoenix channels, client broadcast, presence, or client-to-client messaging in v1.
- No exactly-once delivery, cross-namespace transaction ordering, global sequence number, or guarantee that a write becomes visible before its namespace git commit.
- No separate Kafka/Redis/NATS/event-store dependency; the committed namespace append/audit log is the changelog.
- No best-effort replay from process memory after restart; if a cursor cannot be resolved from committed history, the answer is `410 CHANGE_CURSOR_GONE` and full resync.
- No new row-level security model; this feed consumes SUPA-4 namespace/table grants and does not weaken them.
- No promise that the current `src/http/routes/events.ts` scaffold already provides this contract.

## Dependencies

- **DB-SUPA-2 serialization — required.** The feed consumes `WriteRequest`, accepted audit records, flush fencing, and the per-namespace writer. Its pre-commit `seq` remains internal; the feed must not expose it as a cursor or use it to order committed changes. DB-SUPA-5 adds the `_audit` append-only segment invariant to the audit append path; all externally visible ordering is derived from the committed parent→child audit diff.
- **Namespace git commits — required.** `src/git/autocommit.ts:6-15` distinguishes immediate working-tree writes from debounced history. DB-SUPA-5 needs an observable successful commit boundary, first-parent traversal, parent/child git tree-object comparison, and canonical `_audit` segment+line reconstruction; the existing `src/git/asof.ts:111-257` proves ref resolution and no-checkout reads but only knows memory manifests today.
- **DB-SUPA-4 auth — required.** `tables.read` and namespace grants gate subscription, replay, and live delivery. The middleware order in `createHttpServer` (`src/cli/http.ts:261-359`) must remain auth before routes.
- **DB-SUPA-6 declared DDL — required for generic tables.** It supplies table keys and schema versions. `memories` may use the built-in compatibility key `id` while generic table changes wait for declared schemas.
- **Existing source touchpoints:** legacy isolation touches `src/http/routes/events.ts` and `events.test.ts`; the shipped implementation lives in `src/http/routes/realtime.ts` (route export in `src/http/routes/index.ts`), `src/http/realtime/{hub,replay,cursor,wire}.ts`, and the mount in `src/cli/http.ts` (:511); it builds on `src/serialization/audit.ts` (accepted replay record with `targetPath`), `src/serialization/namespaceWriter.ts` (append-only `_audit` segment enforcement and post-commit notifier seam), `src/storage/jsonl.ts:82-111` (numeric segment-name basis), `src/git/asof.ts` (committed-ledger tree/object reader), and `src/config/index.ts` (bounded feed configuration). No cursor-signing key, secret store, pre-commit commit-order state, or manifest-based audit membership is a dependency.

## Test Plan

All suites below exist on disk and run through `pnpm test` (green 2026-09-25: 8 suites / 31 tests including the legacy isolation suite). The DF-0925-01 regression suite `src/http/routes/realtime-replay-filter.test.ts` landed later (commit `8381dc88`) and is green on `main` as of 2026-12-06.

| Suite and named check | Acceptance criteria |
|---|---|
| `src/http/routes/realtime-wire.test.ts` — `v1 event schema and tombstone row image` | AC-1 |
| `src/http/routes/realtime-routes.test.ts` — `strict subscription grammar`; `SSE is the sole v1 transport` | AC-2 |
| `src/http/routes/realtime-cursor.test.ts` — `does not publish pre-commit sequence`; `cursor replays after process restart without secret state`; `tampered or unreachable cursor is invalid` | AC-3 |
| `src/http/routes/realtime-e2e.test.ts` — `insert update delete stream`; `two clients receive identical ordered positions`; `reconnect is at-least-once` | AC-1, AC-4 |
| `src/http/routes/realtime-auth.test.ts` — `implicit table filter`; `explicit unauthorized table is all-or-nothing` | AC-5 |
| `src/http/routes/realtime-fanout.test.ts` — `slow subscriber overflow is isolated`; `heartbeat and close cleanup` | AC-6 |
| `src/http/routes/realtime-replay.test.ts` — `all audit chunks are discovered before replay`; `multiple flush batches in one commit derive contiguous ordinals`; `restart before commit derives no duplicate or reset ordinal`; `current then numeric segment order is not lexicographic`; `strictly-after replay boundary`; `pruned history returns 410`; `parent prefix violation numeric gap rewrite or deletion fails closed` | AC-3, AC-7, AC-8 |
| `src/http/realtime/change-feed-replay.test.ts` — `accepted PATCH replays as an update change record for the new row image`; `accepted DELETE replays as a tombstone entry carrying the last row image`; `two rewrites of one row inside a single commit window do not poison the feed` | AC-2 (DB-SUPA-2 rework: rewrite-based table mutations are replayed) |
| `src/http/routes/realtime-replay-filter.test.ts` — `DB-SUPA-5 replay allow-lists (DF-0925-01)` | AC-2, AC-5 (replay enforces the `ops=`/`tables=` allow-lists; DF-0925-01 regression) |
| Existing `src/http/routes/events.test.ts` revised as `legacy events route remains isolated` | Regression proof that current broadcast scaffolding is not accidentally treated as the committed feed |

The E2E fixture (`src/http/realtime/fixtures.ts`) runs two actual HTTP SSE clients against one server, writes through `NamespaceWriter`, forces a namespace commit, collects both streams, restarts the server, and resumes from the captured first event id. It also exercises a deliberately slow response sink so queue bounds are verified rather than inferred from unit spies.

### Row resolution for in-place rewrite producers

Most records come from the append-only serializer, whose data line is present at
the child commit. The REST table layer (`src/http/routes/tables.ts`) instead
rewrites a table's JSONL file in place, so replay resolves its records in a
bounded order: (1) `contentHash` at the child ref; (2) `contentHash` at the
parent ref — required for a physical delete, whose line the child no longer
carries, and for an update superseded by a later rewrite inside one debounced
commit; (3) for non-tombstone records only, the committed row carrying the
record's declared `key`, which covers a row image superseded before it was ever
committed. A tombstone must always name a row that was genuinely committed
before the delete, and a digest that matches no committed line still fails
closed as `CHANGELOG_CORRUPT` — the fallbacks only ever select a real committed
row image, never a fabricated one.

## Known Issues

- **DF-0925-01 (P1) — FIXED on `main` (status flipped 2026-12-06 under DOCS-SPEC-DRIFT-001):** SSE replay previously ignored the `ops=` filter — a resuming `?ops=<op>` subscription replayed every committed op, not only the requested subset; live delivery filtered correctly. Fixed by commit `8381dc88` (`fix(realtime): enforce ops/tables allow-list in SSE replay (DF-0925-01)`), which enforces the `ops=`/`tables=` allow-lists during replay. Covered by the named suite `src/http/routes/realtime-replay-filter.test.ts#test:DB-SUPA-5 replay allow-lists (DF-0925-01)`, present and green on `main`.
- **DF-0925-02 (P1) — OPEN (reported 2026-09-25):** data/audit split-commit — a write's data row and its accepted audit row can land in different namespace commits, leaving the change temporarily invisible to subscribers (async commit not fenced by the namespace writer lock).
