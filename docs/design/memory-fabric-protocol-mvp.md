# Memory Fabric — Wire Protocol, Config Model, and POC/MVP Definition

Version 1.0-draft, 2026-11-28. Supersedes the placement notes in PRD v0.4 §2 where they
conflict with the two-system ruling (handbook §7): DuckBrain = storage substrate; Memory
Fabric plugin (H3) = first consumer, owns layer logic. This document defines the STABLE WIRE,
the CONFIG model that determines each layer's sources, and the exact POC/MVP cut. Target
audience: the engineer who builds it without talking to us.

---

## 0. CORRECTIONS FROM THE PANEL AUDIT (2026-11-29, BINDING — supersedes conflicts below)

Four parallel audits (wire protocol, schema/index, UX, Auger) verified every assumption against
real source. Verdict: **no fatal flaws; the MVP is buildable as scoped.** The corrections below
are binding where they contradict sections 1-3:

1. **Composite keys do not exist in the substrate.** PK machinery is single-column end to end
   (declare writes keyColumns:[primary]; PK-addressed verbs take one value). Therefore: mount
   table key = `mount_key = hash(session_id|uri|slice)` (synthetic varchar PK), receipt key =
   `receipt_key = hash(session_id|turn)`; session_id/uri/slice stay plain columns. Decide slice
   semantics: coexisting slices per uri (3-part logical key, reslice = new row + unmount old) is
   the chosen semantics; handbook table 5-1 "keyed by session_id + uri" is corrected here.
2. **The keys route does not mint.** `keys.ts` is a read-only key-tree browser. Minting is the
   `duckbrain token --role=<role> --namespace=<ns>` CLI (hashed store, mtime hot-reload,
   expiresAt enforced per request). The fabric scope set (fabric:mounts etc.) does NOT exist in
   the auth model (closed 4-role enum + tableGrants). MVP auth = role `writer` token scoped to
   the fabric namespace + tableGrants on mount/receipt tables + expiresAt. Verb scopes are a
   named post-MVP DuckBrain workstream; docs must not print unenforceable scopes.
3. **Fabric receipts are a NEW family, not the existing receipts route.** The existing route
   dedupes on receipt_id (2xx duplicate replay, 409 = CONTENT CONFLICT — inverted vs our spec)
   and its schema quarantines URI-shaped strings, so fabric payloads cannot land there. Build
   the fabric receipt ledger as a new append-only family copying the observation_hash pattern
   (canonical-JSON sha256, sealed segments, serialized tail). Semantics: 2xx = replay of
   identical receipt; 409 = conflicting re-append.
4. **Cursor/replay events live on `GET /api/ns/:ns/changes`** (not /api/events/:namespace,
   which is connection-map SSE without cursors). Delivery is commit-gated (events derive from
   namespace git commits) — document the latency; payloads are `duckbrain.change.v1` row-change
   shapes, so mount fanout = declared-table change events. RLS applies on replay and live.
5. **There is no session store in DuckBrain.** The binding row is a declared fabric table
   (single PK = session_id); the session-store join lives in the PLUGIN, which writes the
   binding row. `GET /v1/fabric/binding` reads that table.
6. **records:validate is a pre-flight verb, not a write-path gate.** Enforcing it inside
   existing writes would break every current consumer (they funnel through rememberTool without
   kind/project fields, and `kind`'s real enum is person|event|concept|message|config|raw_note).
   MVP: DuckBrain write paths unchanged; the plugin calls validate BEFORE writes. SIZE caps and
   content-hash dedupe are new machinery (no per-record cap or hash dedupe exists today; only
   the 10MB body limit).
7. **Idempotency exists on tables writes only** (content-hash bindings, fsync-before-ack,
   in-process index). MVP idempotency scope = the new fabric verbs via the same machinery;
   /api/memories has none — named, not hidden. Receipt dedupe at scale: do NOT full-scan; use
   Idempotency-Key replay + a monotonic `last_receipt_turn` on the binding row.
8. **Server-side budget deltas.** The substrate serializes writes (per-ns gate + cross-process
   lockfile, 2s wait → retryable 503 SERIALIZER_LOCKED), but plugin read-compute-PATCH of
   absolute token_cost_chars is an application-level lost update. POST /v1/fabric/mounts applies
   deltas server-side in one transaction envelope; per-turn touches go through the multi-op
   transaction (one lock, one audit batch, one fsync per turn).
9. **Retention is new.** Nothing prunes table rows today. Ship an ops cron: rewrite receipt
   segments older than 30-90 days into a per-(session, day) rollup; GC mounts/bindings for
   sessions inactive K days; segment-consolidation MERGE after.
10. **Namespace scoping:** fabric tables live in the session's PROJECT namespace (the only
    partition unit), never one global table — otherwise every fast-pass read scales with the
    whole fleet.
11. **Prefix + envelope:** route = `/api/fabric/v1/*` (keeps the /api convention); missing
    X-Fabric-Version = 400 fail-closed (no silent default); error envelope = house flat
    `{error, code}` unless the family declares the nested form deliberately — DECIDED: flat.
    `table_version` is fabric-route-owned state. Budget ceilings are plugin-side and receipted,
    not DuckBrain-enforced. EMBEDDING_DEGRADED/LOCK_HELD: LOCK_HELD := SERIALIZER_LOCKED
    (real); EMBEDDING_DEGRADED dropped from the MVP retryable set.
12. **Plugin config location:** profiles live at `~/.hermes/memory-fabric/<profile>.yaml`
    (git-backed), NOT inside the plugin dir — the plugin manager can clobber/move plugin-tree
    files on update; plugin ships only defaults/templates; backup_paths() must return the
    profile paths so `hermes backup` covers them.
13. **Plugin runtime contract:** `is_available()` must stay network-free (configured-but-
    unreachable backend is a normal state with its own UX: deterministic-only turn, receipt
    gap, status tool — battery item h). T0 mounts run in initialize(), NOT prefetch() — the
    manager bounds external prefetch at 8s and a cold turn-1 fetch would blow it (turn 1 may
    legitimately show no recall indicator; document it). Tools are prefixed `fabric_*`;
    handle_tool_call takes **kwargs; zero module-level profile state (multiplexing contract).
    FILE-layer ingestion hashes `previous_content` from notify_memory_tool_write — never
    old_text string-matching.
14. **Install/grant UX (locked):** install = clone into `~/.hermes/plugins/memory/memory-fabric/`
    (or catalog later) → `hermes memory setup memory-fabric` wizard (provider entry, deps,
    schema prompts, secret to .env via save_env_value, non-secrets to config) → start new
    session → recall indicator. Grant = `duckbrain token --role=writer --namespace=<fabric-ns>`
    on the host; least privilege = namespace-scoped + tableGrants + expiry. Off-switch =
    `hermes plugins disable memory-fabric` (built-in memory unaffected). Monitoring day one =
    `hermes memory-fabric receipt|audit` CLI + DuckBrain SSE `changes` stream + ossification
    watchdog reading events+receipts only; plugin failures log to `~/.hermes/logs/agent.log`,
    errors via `hermes logs errors`; hold latency lives in receipts (`hold_ms`).
15. **Auger corrections:** AUG-216 does not exist — the landed packet/locator work is
    AUG-121 (packet + sha256 digest bound to approval), AUG-124 (lifecycle states, version
    1.0), AUG-138 (decision-ref ledger edges); retrieval is AUG-214/215, still pending. Task
    packets are CLI/file-artifact (`auger spec task-packet --task ID`, digest JSON), NOT
    HTTP-served; the read-only API (`auger api`, loopback :8768, OpenAPI parity-gated, 10
    routes) serves blocks (/specs/{blockId} with source locators) but not task packets, and
    its /specs corpus contains zero task blocks. Therefore: MVP connector transport = CLI/
    file-artifact (stated, not implied); uri id-space = author-chosen `<task>` block ids (NOT
    AUG row ids; mapping via `auger spec context`); slices map whole-only for MVP (one packet,
    one digest); provenance cites (block id, version) or packet digest — bare ids forbidden.
    Connector read-only, fail-closed: absent Auger = skip/unmount L3 with a receipted
    connector-unavailable event, never a session error. DuckBrain/auger double-mount caveat:
    dedupe by digest before mounting both L2 and L3.

Where section 1-3 text contradicts items 1-15, section 0 wins.

---

## 1. Protocol — the stable communication layer

**Transport:** HTTP JSON on DuckBrain :3000 (`x-api-key` auth; key minted per consumer via the
existing keys route). MCP verbs mirror the same operations for tool-facing use. All fabric
requests carry `X-Fabric-Version: 1`; server refuses unknown major versions with 400
`FABRIC_VERSION_UNSUPPORTED` (never silently interprets).

**Versioning rule:** additive fields are minor (v1.x); any field removal/semantic change is
major (v2) and runs on a new URL prefix `/v2/fabric/*`. The plugin pins one major and one minor.

### 1.1 New verbs (the only additions to the existing surface)

**`POST /v1/fabric/mounts`** — upsert mount rows for a session.
```json
// request
{"session_id":"s-123","turn":14,"mounts":[{"uri":"duckbrain://ns/proj-acme/kinds/prd","slice":"head","pinned":false,"source":"rule:recent-5"},{"uri":"file:///home/x/proj/MEMORY.md","slice":"whole","pinned":true,"source":"rule:project-load"}],
 "unmounts":["duckbrain://ns/proj-old/kinds/brief"],"reslices":[{"uri":"duckbrain://ns/proj-acme/kinds/prd","slice":"task-packet"}]}
// response 200
{"applied":2,"rejected":[{"uri":"...","reason":"BUDGET_FLOOR","detail":"L3 floor would be violated"}],"table_version":41}
```
Row shape stored per session: `{session_id, uri, slice, mounted_at_turn, last_hit_turn, pinned,
token_cost_chars, mounted_by, source_rule}`. Idempotent by `(session_id, uri, slice)`.
Errors: 409 `SESSION_IDENTITY_UNRESOLVED` (fail-closed path; mounts refused), 422 `SCHEMA`.

**`GET /v1/fabric/binding?session_id=`** — read the canonical tag/binding row
`{profile, platform, chat_id, thread_id, project, task_id, mode, grade: declared|verified|unknown}`
stored server-side (session-store join until upstream DF-2026-24 lands). 404 = unbound;
plugin then treats session as unscoped.

**`POST /v1/fabric/records:validate`** — provenance gate used by every write.
Request: the record + `{kind, project, sources:[{uri, snapshot_hash}], actor:"plugin|deriver|jev"}`.
Response 200 `{valid:true, record_id, content_hash}` or 200 `{valid:false, violations:[...]}`.
Violations (closed set): `KIND_NOT_IN_ENUM`, `PROJECT_MISSING`, `SIZE_OVER_CAP`,
`MULTI_DECISION_RECORD`, `SNAPSHOT_CITATION_MISSING`, `HASH_IDEMPOTENCY_CONFLICT`.

**`POST /v1/fabric/receipts`** — append per-turn receipt (append-only, content-addressed).
`{session_id, turn, pack_hash, mounted:[...], evicted:[...], trigger:"T0|T1|T2|T3|T5|T7",
engine_calls:[{engine:"jev|llm", verb, cost_tokens, cost_usd, verdict_ref}], hold_ms}`.
Errors: 409 duplicate `(session_id, turn)`; replay-safe.

**Existing verbs consumed unchanged:** `remember`/record writes (via validate), `query`
(filter views `Source × Filter × Mode`), `events` subscribe (cursor/replay — T8, mount-event
fanout), `keys` (capability mint/revoke for delegation children), `tables` (mount-table storage
is a declared table; the plugin never runs DDL directly — schema evolves via DuckBrain's
declare/evolve review).

### 1.2 Cross-cutting protocol rules

- **Idempotency everywhere:** every mutating verb accepts `Idempotency-Key`; replays return the
  original result (content-hash based).
- **Error envelope:** `{"error":{"code":"<ENUM>","detail":"...","retryable":bool}}`. Retryable
  codes: 503, `LOCK_HELD`, `EMBEDDING_DEGRADED`. Plugin retries ×3 with jitter, then degrades to
  deterministic-only for the turn (never blocks the user message beyond the hold budget).
- **Auth:** consumer key = scope set `fabric:mounts, fabric:binding:read, records:write,
  receipts:append, events:subscribe`. Child capability tokens (A5) are this same key type with
  `uri_allowlist`, `exp`, and a budget ceiling — no new auth mechanism.
- **Observability:** every verb emits a mount/record/receipt event on the existing event stream;
  the ossification watchdog reads only events + receipts.

## 2. Config — the layer/source model (plugin-side, git-backed)

Config lives in the plugin (NOT DuckBrain). Shape (one file per profile, JSONL/YAML, layered
stacking higher-overrides-lower, one effective value per key):

```yaml
profile: cos            # or: coding, unscoped (fail-closed default)
layers:
  - id: L2-project
    source: duckbrain            # duckbrain | file | connector:auger | builtin
    uri: "duckbrain://ns/{project}/kinds/*"
    ceiling: 1200                # chars; floor: 0
    rules: [recent-5, prd-on-load]
  - id: L3-task
    source: connector:auger      # auger packets via its connector
    uri: "auger://spec/{task_id}/*"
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
  packet-on-task: {on: task_resolve, take: kind:spec_packet}
  on-mention: {on: path_or_mention_hit, take: whole}
engines:
  fast_pass: deterministic
  typed_decisions: jev          # tag grading on ambiguity, eligibility, eviction ties
  semantic_diff: {engine: llm, lane: glm-5.3-flash@zai, every_n_turns: 5, budget_usd_per_day: 0.50}
  compact_injection: off        # T4 flag
hold: {soft_ms: 150, hard_skip: true}
triggers: {t2_every_n_user_msgs: 5, t3_token_floor_pct: 25, t5_cold_turns: 8}
```

Layer count, layer sources, per-layer rules/conditions, budgets, and engine assignments are ALL
config decisions — no code change to re-shape memory. `source:` is the mapping Bane asked for:
each layer names where its content comes from; the plugin resolves sources through the wire.
Auger is just `source: connector:auger` — it is a consumer of the same wire, needing no
DuckBrain-side knowledge of its model.

## 3. POC/MVP — defined cut

**In scope (build order):**
1. **P0 precondition:** reconcile deployed provider file vs repo (DF-2026-25); identity join via
   session-store read (temporary, documented, replaced by DF-2026-24 upstream fields).
2. **DuckBrain fabric verbs:** the four verbs in §1.1 + capability keys (A5) + mount-table
   declared table (A1). Provenance validate (A6) minimum: KIND/PROJECT/SIZE/HASH checks.
3. **Plugin skeleton:** initialize/tags (fail-closed → unscoped), config loader (§2, one
   profile: `coding`), T0 fast-pass mounts from config, prefetch tail delivery, L0 untouched,
   mount table CRUD through the wire, cold-K unmount, receipts append every turn.
4. **File slices:** kind=FILE load-on-rule/unmount (MEMORY.md class).
5. **Test battery (acceptance):** (a) tagged spawn self-mounts ≥1 slice from config, receipt
   reproduces the pack; (b) untagged session → unscoped, mounts refused 409, writes quarantined;
   (c) two threads never share a binding key; (d) cold-K unmount frees budget; (e) config change
   (ceiling 1200→800) takes effect next session with no code change; (f) Jev ambiguity call
   receipted; LLM lane failure → deterministic-only turn (no user-visible stall); (g) wire
   version mismatch → clean 400 refusal.

**Explicitly OUT of MVP (named, not forgotten):** semantic Mount Diff execution (emit
advisory-only diffs, log them, do not act), Auger connector end-to-end (wire-compatible client
stub only), overlay composition across profiles (single profile only), capability-token child
flows (mint/verify unit-tested, no live delegation), T4 compact injection, T8 event-driven
loads, eval harness beyond the battery above.

**Answer to "is this hand-off ready":** the DESIGN is complete (handbook §§0-7 + this
protocol/config/MVP doc = buildable without conversation). The two preconditions that gate a
clean start are measured and named: provider file drift (DF-2026-25) and the identity join
(DF-2026-24 upstream ask, temporary read workaround specified in §1.1). Open items O1-O6
(handbook §4) remain owner decisions but none block the MVP scope above.
