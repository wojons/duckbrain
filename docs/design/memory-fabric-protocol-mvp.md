# Memory Fabric — Wire Protocol, Config Model, and POC/MVP Definition

Version 1.1-INTEGRATED, 2026-11-29. Supersedes v1.0-draft (whose §0 corrections overlay is now
merged into the body — this document is single-truth). Architecture (two-system ruling):
DuckBrain = storage substrate; Memory Fabric plugin (H3) = first consumer, owns layer logic.
Target audience: the engineer who builds it without talking to us. Evidence base: four parallel
source audits (DuckBrain routes/store, Hermes provider code, auger repo), 2026-11-29.

---

## 1. Protocol — the stable communication layer

**Transport:** HTTP JSON on DuckBrain :3000 behind `x-api-key` (/health and /metrics pre-auth;
everything else refused 401). All fabric routes live under **`/api/fabric/v1/*`** (keeps the
house /api prefix convention). Every fabric request carries `X-Fabric-Version: 1`; a MISSING
header is **400 fail-closed** (no silent default); unknown major = 400
`FABRIC_VERSION_UNSUPPORTED`. Additive fields are minor (v1.x); removal or semantic change is
major and mounts at `/api/fabric/v2/*`. The plugin pins one major and one minor.

**Auth and granting (the real model — the keys route does NOT mint):** mint with
`duckbrain token --role=writer --namespace=<fabric-ns>` on the host (hashed store
`~/.duckbrain/auth.json`, mtime hot-reload, `expiresAt` enforced per request, live revocation).
MVP least privilege = role `writer` (tables.read/write + sql.read/write) + namespaces scoped to
the fabric namespace (403 outside it, audited) + tableGrants on the fabric tables + expiry.
The auth model is a closed 4-role enum + per-table grants; verb-level scopes (`fabric:mounts`
etc.) DO NOT exist and are a named post-MVP DuckBrain workstream — this document prints no
unenforceable scopes. Child capability tokens (delegation) are the same key type,
namespace-scoped + expiry; uri_allowlist and budget ceilings do not exist server-side (budget
ceilings are plugin-side and receipted, never DuckBrain-enforced).

**Error envelope: house flat form** `{"error": "<msg>", "code": "<ENUM>"}`. Retryable codes:
503, `SERIALIZER_LOCKED`, `SUBSCRIBER_LIMIT`. (`EMBEDDING_DEGRADED` is dropped from the MVP
set — no HTTP surface exists for it today.) Plugin retries ×3 with jitter, then degrades to
deterministic-only for the turn — never blocks the user message beyond the hold budget.

**Idempotency:** the substrate machinery (content-hash bindings, fsync-before-ack) exists on
tables writes; the fabric verbs reuse it. Scope: fabric verbs only (`/api/memories` has none —
known gap, named). Receipt dedupe at scale never full-scans (a full scan would parse every
segment line per append): Idempotency-Key replay + monotonic `last_receipt_turn` on the
binding row instead.

**Observability:** every fabric state change surfaces as `duckbrain.change.v1` row-change
events on the declared fabric tables, consumed via **`GET /api/ns/:ns/changes`** (opaque
cursors `dbch1.*`, Last-Event-ID replay, RLS applied on replay and live, `SUBSCRIBER_LIMIT`
503 retryable). Delivery is **commit-gated**: events derive from namespace git commits, so a
mount event appears when the namespace commit lands — that latency is part of the contract.
The ossification watchdog reads ONLY these events + receipts.

### 1.1 The new verbs (one route family; each needs a capability row in
`src/surface/capabilities.ts` — the parity test turns red otherwise)

**`POST /api/fabric/v1/mounts`** — upsert mount rows + apply budget deltas SERVER-SIDE inside
one transaction envelope. The substrate serializes per-namespace writes (in-process insert
gate + cross-process lockfile with token fencing; 2s bounded wait → retryable 503
`SERIALIZER_LOCKED`; atomic byte-exact rollback), but a plugin read-compute-PATCH of absolute
`token_cost_chars` is an application-level lost update the store cannot see — so the plugin
sends DELTAS, never absolute budgets. Per-turn touches ride the multi-op transaction (one
lock, one audit batch, one fsync per turn per session).
```json
// request
{"session_id":"s-123","turn":14,"project_ns":"proj-acme",
 "mounts":[{"uri":"duckbrain://ns/proj-acme/kinds/prd","slice":"head","pinned":false,
            "source_rule":"recent-5","delta_chars":412},
           {"uri":"file:///home/x/proj/MEMORY.md","slice":"whole","pinned":true,
            "source_rule":"project-load","delta_chars":1800}],
 "unmounts":["duckbrain://ns/proj-old/kinds/brief"],
 "reslices":[{"mount_key":"<hash>","slice":"task-packet"}],
 "idempotency_key":"t14-mounts"}
// response 200
{"applied":2,"rejected":[{"uri":"...","reason":"BUDGET_FLOOR","detail":"L3 floor violated"}],
 "table_version":41}
```
**Mount table (declared table, per-project namespace):** synthetic single PK
`mount_key = hash(session_id|uri|slice)`. The substrate enforces SINGLE-column PKs only
(composite keyColumns are declarable but inert today — no pk-addressing, no dup admission, no
version folding) — that is exactly why the synthetic key exists. Columns: session_id, uri,
slice, mounted_at_turn, last_hit_turn, pinned, token_cost_chars, mounted_by, source_rule (all
expressible: varchar/int64/bigint/boolean). **Slice semantics: slices COEXIST per uri; a
reslice is a new row + unmount of the old (mounted_at history preserved).** Reads: PostgREST
filters on any column (`?session_id=eq.s-123&order=last_hit_turn`) compile to DuckDB WHERE —
adequate for the every-turn fast pass, and namespace-scoped so it never scales fleet-wide
(the project namespace is the only partition unit; never one global fabric table). Errors:
409 `SESSION_IDENTITY_UNRESOLVED` (fail-closed), 422 `SCHEMA`.

**`GET /api/fabric/v1/binding?session_id=`** — reads the binding ROW: a declared fabric table,
single PK = session_id, columns `{profile, platform, chat_id, thread_id, project, task_id,
mode, grade: declared|verified|unknown, last_receipt_turn, last_activity_at}`. **There is no
session store in DuckBrain** — the canonical identity join lives in the PLUGIN (gateway
session-store read), which writes this row. 404 = unbound → session treated unscoped (fail
closed). `last_receipt_turn` doubles as the receipt dedupe gate; `last_activity_at` feeds
retention GC. Binding uniqueness on (chat_id, thread_id) is application-enforced (substrate
uniqueness is single-PK only) — battery item (c) tests it.

**`POST /api/fabric/v1/records:validate`** — **pre-flight verb only.** DuckBrain write paths
are UNCHANGED in MVP: gating them would break every existing consumer (they funnel through
rememberTool without kind/project fields; the real `kind` enum is
person|event|concept|message|config|raw_note — the fabric's closed-enum kinds live in the
validate verb and the plugin). Request: record + `{kind, project,
sources:[{uri, snapshot_hash}], actor:"plugin|deriver|jev"}` →
`{valid:true, record_id, content_hash}` or `{valid:false, violations:[...]}`. Violation closed
set: `KIND_NOT_IN_ENUM`, `PROJECT_MISSING`, `SIZE_OVER_CAP` (new machinery — no per-record cap
exists today, only the 10MB body limit), `MULTI_DECISION_RECORD`,
`SNAPSHOT_CITATION_MISSING`, `HASH_IDEMPOTENCY_CONFLICT` (new — no content-hash dedupe on
memory writes today). Auger citations: (block id, version) or packet digest — bare ids
forbidden.

**`POST /api/fabric/v1/receipts`** — append to the **FABRIC RECEIPT LEDGER, a NEW family**.
The existing /api/receipts route cannot take fabric payloads: its schema quarantines
URI-shaped strings, and its 409 means content-conflict (dedupe is on receipt_id). Copy the
proven pattern instead: canonical-JSON sha256 observation hash, append-only sealed segments
with rotation, serialized append tail, torn-line tolerance. Key:
`receipt_key = hash(session_id|turn)`. Semantics: 2xx = identical replay accepted
(duplicate-safe); 409 = conflicting re-append (real conflict). Body: `{session_id, turn,
pack_hash, mounted[], evicted[], trigger:"T0|T1|T2|T3|T5|T7", engine_calls:[{engine:"jev|llm",
verb, cost_tokens, cost_usd, verdict_ref}], hold_ms}` (json columns are first-class in the
substrate — engine_calls fits without a side table). **Retention ships in MVP** (nothing
prunes table rows today): an ops cron that rewrites receipt segments older than 30–90 days
into a per-(session, day) rollup table (the L1 rollup shape — controller rebuild only), GCs
mounts/bindings for sessions inactive K days, then runs segment-consolidation MERGE to keep
segment counts bounded. Dry-run default.

**Receipt storage placement (measured, DF-2026-39):** receipts land in ONE GLOBAL ledger at
the namespaces root — `<root>/.fabric-receipts/fabric-receipts.jsonl` is the active tail,
sealed rotation segments are `<root>/.fabric-receipts/fabric-receipts.NNNN.jsonl`
(monotonic 4-digit), and retention output lives under `<root>/.fabric-receipts/rollups/`.
`per_namespace_ledgers = 0`: there is exactly one ledger for ALL namespaces; a receipt is
NEVER written into the session's own namespace directory. The session's project namespace is
recorded as the `project_ns` COLUMN on each receipt row — attribution data, not a storage
location: it names which project namespace the receipted session belongs to and is a
query/filter dimension over the single ledger; it does not route storage. Per-namespace
ledgers are deliberately NOT shipped — that alternative would require an explicit owner
decision, and none is recorded, so global placement is the design of record. ("The receipt
lands in the session's own namespace" is therefore true only as ATTRIBUTION
(`.receipt.project_ns`), never as physical placement.)

**Existing verbs consumed unchanged:** `query` (filter views Source × Filter × Mode over
tagged records), the changes-stream (subscribe), declared-table reads for mounts/binding. The
mount-table schema evolves via DuckBrain's declare/evolve review — the plugin never runs DDL.

### Scoped durable record contract

The scoped durable record API is the storage/provenance half of agent-controlled
add/update/remove; the plugin half is MFP-043. It lives in the same `/api/fabric/v1` family as
a standalone router (`src/http/routes/fabric-scoped-records.ts` exporting
`createFabricScopedRecordsRoutes`, mounted by the daemon bootstrap exactly like the DF-2026-36
guarded-write sibling) and keeps every family law: real `x-api-key` auth (a principal WITHOUT
the namespace grant or the fabric table grant is refused 403 `FORBIDDEN` and NOTHING
persists; a missing or invalid key is 401), `X-Fabric-Version: 1`, the flat house error
envelope `{error, code}`, and a namespace derived ONLY from the request's namespace field —
never a global table, never a principal-derived default, and unscoped admin credentials are
refused. The verb is ADDITIVE: the legacy `POST /api/fabric/v1/records` verb and the legacy
`/api/memories` routes are untouched, and their suites (`fabric-records.test.ts`, the
memories suite) are the regression fence alongside the contract suite below.

**Wire surface:**

- `POST /api/fabric/v1/scoped-records` — body like the legacy record write:
  `{namespace (project_ns), id, content, kind, project, sources:[{uri, snapshot_hash}],
  actor}` plus optional `session`, `effective_at`, `key`, `domain`, and the retention class;
  `supersedes` identifies the previous revision and is assigned by the server. The retention class
  is `retention_class` and is metadata, not an enforcement policy. Response 201: `{record_id, namespace, revision: 1, receipt_id,
  persisted: true}` — `record_id` echoes the supplied id; `receipt_id` names the fabric
  receipt appended for the write (observation-hash pattern, single global ledger per
  DF-2026-39).
- `GET /api/fabric/v1/scoped-records/:id?namespace=<ns>` — recall by record id: 200 with the
  same `content` and the full provenance (`kind`, `project`, `sources`, `actor`, `session`,
  `effective_at`, `key`, `domain`, `revision`); 404 `{code: "RECORD_NOT_FOUND"}` for an id
  that never existed in the namespace; 410 `{code: "RECORD_DELETED"}` for a tombstoned id —
  deleted is reported SEPARATELY from never-existed, never silently rewritten as a miss.
- `PATCH /api/fabric/v1/scoped-records/:id?namespace=<ns>` — body `{expected_revision,
  content}`: optimistic concurrency. The `expected_revision` check lives in BOTH the route
  and the store (`src/fabric/record-store.ts`): a match writes revision + 1 with a new
  `receipt_id` and `persisted: true`; a mismatch is 409 `{error, code: "REVISION_CONFLICT"}`
  and the stored revision and content are left UNCHANGED. Two simultaneous PATCHes carrying
  the same `expected_revision` produce exactly one winner and one typed conflict (the
  substrate serializes per-namespace writes).
- `DELETE /api/fabric/v1/scoped-records/:id?namespace=<ns>` — body `{expected_revision}`:
  tombstone semantics. A matching revision appends a DELETE receipt (the delete receipt is
  named by `receipt_id`) and tombstones the row; the record is NEVER physically removed
  without an explicit owner-policy flag plus receipt — the retention GC (dry-run default) is
  the only reaper. Subsequent recall answers 410 `RECORD_DELETED`.

**Idempotency key:** substrate bindings scoped to the verb — an identical idempotency key
with identical content replays the stored FIRST result (same `record_id`, same `receipt_id`,
same revision; no second version, no second receipt); the same key with changed content is
refused 409 before any write.

**Size cap:** the family cap (`RECORD_MAX_CANONICAL_BYTES`) is enforced server-side BEFORE
any write; an oversized payload is refused 400 with a machine-readable `code` and persists
nothing. Record persistence, receipt append, and idempotency binding are separate writes;
if a receipt or binding fails after the memory append, the request fails but the record may
already be durable. This is not an atomic transaction and a retry may encounter an existing
record or revision conflict; operators must reconcile the receipt ledger.

**Contract tests:** `pnpm exec vitest run src/http/routes/fabric-records.test.ts src/http/routes/fabric-record-contract.test.ts` — the DF-2026-41 suite
(`fabric-record-contract.test.ts`) exercises the whole surface above over loopback HTTP
against an ISOLATED test store (fresh tmpdir namespaces root, real `x-api-key` auth
principals via the apikey auth middleware — never production data, never the live daemon)
and fences the legacy `/api/memories` contract in the same app. Implementing commit: bound
at close-out by the foreman for board row DF-2026-41 (ch:trace commit=none:foreman-will-bind).

## 2. Config — the layer/source model (plugin-side)

**Location: `~/.hermes/memory-fabric/<profile>.yaml`** (git-backed). NOT inside the plugin
dir — the plugin manager can clobber or move plugin-tree files on update; the plugin ships
only defaults/templates, and `backup_paths()` returns the profile paths so `hermes backup`
covers them. One file per profile; stacking higher-overrides-lower, one effective value per
key:

```yaml
profile: cos            # or: coding, unscoped (fail-closed default)
layers:
  - id: L2-project
    source: duckbrain            # duckbrain | file | connector:auger | builtin
    uri: "duckbrain://ns/{project}/kinds/*"
    ceiling: 1200                # chars; floor: 0
    rules: [recent-5, prd-on-load]
  - id: L3-task
    source: connector:auger      # CLI/file-artifact transport (MVP), read-only
    uri: "auger://spec/{task_block_id}/*"   # id-space: author-chosen <task> block ids
    ceiling: 800; floor: 400
    pin: while_task_resolves
    rules: [packet-on-task]
  - id: L-file
    source: file
    uri: "file://{workspace}/MEMORY.md"
    ceiling: 2000; rules: [on-mention]
rules:                          # git-backed scripts, versioned, testable
  recent-5: {on: project_load, take: last_n_completed:5, from: L2-project}
  prd-on-load: {on: project_load, take: kind:prd}
  packet-on-task: {on: task_resolve, take: kind:spec_packet, digest_cite: required}
  on-mention: {on: path_or_mention_hit, take: whole}
engines:
  fast_pass: deterministic
  typed_decisions: jev          # tag grading on ambiguity, eligibility, eviction ties
  semantic_diff: {engine: llm, lane: glm-5.3-flash@zai, every_n_turns: 5, budget_usd_per_day: 0.50}
  compact_injection: off        # T4 flag
hold: {soft_ms: 150, hard_skip: true}
triggers: {t2_every_n_user_msgs: 5, t3_token_floor_pct: 25, t5_cold_turns: 8}
```

Layer count, sources, per-layer rules/conditions, budgets, engine assignments: ALL config —
no code change to reshape memory. `source:` is the mapping: each layer names where its
content comes from; the plugin resolves sources through the wire. Auger is
`source: connector:auger` — a consumer-side connector over Auger's read-only surface
(loopback `auger api` :8768, OpenAPI parity-gated, 10 routes; task packets via
`auger spec task-packet --task ID` CLI/file-artifact — packets are NOT HTTP-served today, and
the api's /specs corpus contains zero task blocks). The connector is read-only and fail-closed:
absent backend = skip/unmount the layer with a receipted connector-unavailable event, never a
session error. Dedupe by packet digest before mounting so L2 (duckbrain-served Auger
decisions) and L3 never double-mount the same bytes. Provenance cites (block id, version) or
packet digest. Auger board truth: packet/locator stabilization is AUG-121/124/138 (landed);
AUG-214/215 retrieval still pending; "AUG-216" does not exist.

## 3. POC/MVP — defined cut

**In scope (build order):**
1. **P0 preconditions:** provider file drift reconciliation (deployed shim vs repo,
   hash-identical or fix first); identity join via plugin-side gateway session-store read
   (temporary, documented, replaced when upstream chat_id/thread_id fields land).
2. **DuckBrain fabric route family** `/api/fabric/v1/*` (+ capability rows): mounts verb with
   server-side deltas (transaction envelope, multi-op touches), binding declared table,
   records:validate pre-flight, fabric receipt ledger (new family, observation-hash pattern),
   retention ops cron.
3. **Plugin skeleton:** initialize with tag grading fail-closed (unscoped), config loader from
   `~/.hermes/memory-fabric/` (one profile: `coding`), T0 mounts executed in **initialize()**
   (NOT prefetch — the manager bounds external prefetch at 8s; a cold turn-1 fetch would blow
   it, and turn 1 may legitimately show no recall indicator — documented), prefetch tail
   delivery (system base immutable), mount table CRUD through the wire, cold-K unmount,
   receipts every turn. Runtime contract: `is_available()` network-free; configured-but-
   unreachable backend is a NORMAL state (deterministic-only turn, receipt gap, status surface
   — battery item h); tools prefixed `fabric_*`; `handle_tool_call(**kwargs)`; zero
   module-level profile state (multiplexing contract); FILE-layer ingestion hashes
   `previous_content` from notify_memory_tool_write, never old_text matching.
4. **File slices:** kind=FILE load-on-rule/unmount (MEMORY.md class), served by location +
   window, never forked into storage.
5. **Acceptance battery:** (a) tagged spawn self-mounts ≥1 slice from config; receipt
   reproduces the pack; (b) untagged session → unscoped; mounts refused; writes quarantined;
   (c) two threads never share a binding key (application-enforced — substrate uniqueness is
   single-PK only); (d) cold-K unmount frees budget; (e) config change (ceiling 1200→800)
   effective next session, no code change; (f) Jev ambiguity call receipted; LLM lane failure
   → deterministic-only turn, no user-visible stall; (g) missing/wrong X-Fabric-Version →
   clean 400 refusal; (h) backend down → no activation flap, deterministic-only turn.

**Explicitly OUT of MVP (named, not forgotten):** semantic Mount Diff execution (advisory-only
diffs, logged, not acted on); Auger connector end-to-end (wire-compatible CLI-transport client
stub only; battery has no auger:// case); overlay composition across profiles (single profile);
capability-token child flows live (mint/verify unit-tested only); T4 compact injection; T8
event-driven loads; eval harness beyond the battery; verb-level auth scopes; composite-PK
substrate support; HTTP-served Auger packets.

**Hand-off readiness:** the design is complete and source-verified (handbook HMF4 v0.4.3
§§0-7 + this integrated document = buildable without conversation). Named preconditions:
provider drift (P0) and the temporary identity join. Open items O1-O6 remain owner decisions;
none block the MVP scope above.
