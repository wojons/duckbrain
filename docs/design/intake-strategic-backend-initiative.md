# Design Intake Brief — Strategic Backend Initiative (S3 Sync Correctness, PostgREST Compatibility, Server-Side Functions and Event Triggers)

- **Status:** INTAKE BRIEF. This is a design-intake document that separates agreed goals from unresolved design decisions and defines milestones. It is NOT a finished implementation spec and ships no code. Implementation work is spec-first: each milestone below lands as a bounded board row whose deliverable starts with a spec/decision-record or a verified matrix/battery, not with blind implementation.
- **Date:** 2026-12-13
- **Base:** `origin/main` `615cdeb5`
- **Board rows filed by this brief:** `INIT-BACKEND-001..007` (new family `INIT-BACKEND`, parent + 6 children)
- **Owner alignment constraint:** the three S3 backup/replication modes that exist today stay: (1) the native S3 sync module (`s3.enabled`, incremental/manual/near-immediate), (2) the external and distinct git-to-S3 remote (git-remote-s3, `s3daily`, in-daemon autopush per AUTOPUSH-001), (3) the weekly archive cron. Git remotes (GitHub) are untouched. The initiative may add correctness and capability to mode (1) but must not absorb, replace, or degrade modes (2)/(3) or any git remote.
- **Rollout gate:** `ROLLOUT-DUCKBRAIN-001` (blocked, owner gate 2026-11-11) requires S3 direct read/write "really wrapped up properly" first. Strand A is the continuation of that wrap-up; nothing here changes the gate's authority.

## What this brief is / is not

| Is | Is not |
|---|---|
| A traceable intake that names agreed goals, unresolved decisions, and milestones per strand | A finished implementation spec (SUPA-series style contracts come AFTER the intake rows) |
| Grounded in measured repo state and upstream PostgREST v16.8 documentation | A compatibility or parity claim — no SQL-equivalence or Supabase-compatibility assertions (SUPA-8 positioning contract remains in force) |
| A filing that creates bounded, testable board rows | Completed work: all rows are filed pending, with no fabricated evidence or pre-claimed tests |

## Current state (measured, cited)

- **Native S3 module shipped and configurable** — `docs/s3-native.md`: incremental sync, push-on-commit (~30s RPO piggybacking the gitBatching debounce), SQL-over-S3 via DuckDB httpfs, per-namespace state in `.s3state/<ns>.json`, cross-process lock, exclusions for rebuildable files. `S3-PHASE1-001` verified the Phase-1 ACs live. Known-closed correctness items: `S3Q-FIX-002` (dead-holder lock), `S3-READ-AMPLIFICATION-002` (additive-only push; stale remote fragments persist, bounded remote-prune verb), `S3-DR-HISTORY-001` (`pull --with-history`), `DF-0925-07/08` (fresh-machine DR restore gaps), `PUSH-001` (autopush gating), `OPS-009/011/012` (duplicate-bundle ref collisions, loose-object push stalls, self-heal coverage gaps).
- **PostgREST-shaped REST exists as a pinned SUBSET** — `docs/specs/SUPA-3-rest.md` (merged and verified on `main` 2026-12-03 per `SUPA-8`): generic table REST at `/api/ns/:ns/tables/:table` with exactly `select`, `eq`, `neq`, `gte`, `lte`, `in`, `order` (asc/desc/-col), `limit`, `offset`, `count=exact`; JSON-array body / NDJSON bulk; CSV + Arrow Accept; OpenAPI at `/api/openapi.json`. It **explicitly rejects** (`400 UNSUPPORTED_QUERY`): `like`, `ilike`, `is`, `not.`, `or.`, `and.`, aliased/computed select, embedded resources, full-text, casts. That rejection list is the honest gap between today's surface and upstream PostgREST.
- **Realtime committed change feed shipped** — `docs/specs/SUPA-5-realtime.md`: SSE `GET /api/ns/:ns/changes`, versioned event schema, restart-safe cursor, immutable zero-padded audit segments with canonical traversal, `position: {commit, ordinal}` ordering derived post-commit. This is the substrate Strand C triggers build on.
- **Sandboxed JS/WASM function runtime shipped** — `docs/api/custom-tools.md` (`MCP-CUSTOM-RUNTIME-001/002`, both complete): fresh Worker per call, V8 heap ceiling, `node:vm` realm with no host injection, WASM instantiated with empty import namespace, wall-clock budget, fail-closed capabilities, `src/mcp/custom-runtime.ts`. These are MCP tools, not HTTP-routable functions and not event triggers — that is Strand C's new scope.
- **Auth and roles** — `SUPA-4` (merged on `main`): API-key/basic auth, per-role grants (`tables.read`/`tables.write`), token lifecycle (`TOKEN-ROLES-001` fixed). No JWT-role-switching model.
- **Declared schema adoption is at zero in production** — `ADOPT-DECLARED-001` (949 legacy `.table.json` vs 0 `schema.json`); `DB-5` (pending) tracks adoption; `DECLARE-MIGRATE-001` (blocked) owns migration and stays owner-gated. PostgREST-compat work must run against BOTH declaration shapes, not assume `schema.json`.

## Non-negotiable S3 facts (must be stated in every downstream spec)

1. **Normal S3 has no append.** The Amazon S3 API has no AppendObject: every PUT replaces a whole object. Vendor "append" APIs (OSS/COS/OBS) are NOT S3-API operations and must never be assumed from `endpoint`-compatibility. "Append where the provider supports it" means capability-DETECTED per endpoint, with a documented default of no-append (immutable segments).
2. **Generic CAS is not universal.** S3 conditional writes (`If-Match` / `If-None-Match` on PUT) are supported on some endpoints and absent or partial on others (older MinIO builds, some S3-compatible gateways). A sync design must probe conditional-write support at runtime, degrade to a NON-atomic documented mode or refuse, and never silently claim compare-and-set correctness where the backend does not provide it.
3. **Unique immutable segments alone do NOT establish ordering or consistency.** Unique names give identity, not order. With concurrent uploads, retries, or out-of-arrival reads, segment-set membership is non-deterministic; wall-clock timestamps across hosts are not a trusted order. A total order requires a separate ordering authority: a manifest/ledger that assigns monotonically increasing positions (SUPA-5 already defines the shape: sealed zero-padded segments + canonical traversal + commit-bound `position {commit, ordinal}`) plus a defined reader reconciliation rule. Any spec claiming "ordered" without that authority is rejected.
4. **Multi-writer conflict: fail closed until proven.** The existing `.s3state` lock is single-host. Two writers on the same namespace from different hosts (or one host plus a recovery run) is exactly the duplicate-bundle class already observed (`OPS-009`, `S3-GIT-002`, `OPS-012`). Until a concurrency test battery PROVES conflict-safety (one winner, loser fails closed, no partial/torn remote state, deterministic recovery), any multi-writer path must refuse or serialize through a verified lease/epoch mechanism. Best-effort merge is out of scope.
5. **Rewrites and tombstones must propagate.** Local compaction/rewrite and deletes create stale remote objects (proven: `S3-READ-AMPLIFICATION-001/002`). Sync correctness includes remote-prune semantics with a bounded object census, and tombstone semantics aligned with the store's existing tombstone model — not silent divergence between local and remote reads.

## Strand A: S3 sync correctness and modes

**Agreed goals (owner-directed, this intake):**
- Efficient incremental sync stays the default (delta on changed files), manual sync (`duckbrain s3 sync`) stays a first-class mode, and near-immediate sync (push-on-commit, ~30s debounce piggyback) stays the low-RPO mode.
- Correctness outranks speed: append-where-supported with proof of correctness, immutable-segment alternative everywhere else, conflict-safe by construction, honest rewrites/tombstones.
- All existing modes preserved (see owner-alignment constraint above).

**Unresolved design decisions (must be resolved in the Strand A spec/decision record, not pre-decided here):**
- **D-A1 Capability detection:** how the engine probes append/conditional-write support per endpoint (method, cached where, negative-control verified), and the refusal/degradation policy per unsupported feature.
- **D-A2 Segment + manifest scheme:** whether per-namespace change sets land as sealed immutable segments with a manifest ordering authority (reusing the SUPA-5 `_audit` invariant: zero-padded, sealed-never-rewritten, canonical traversal) vs today's file-mirror diff; exact manifest commit/epoch record and reader reconciliation rule.
- **D-A3 CAS availability handling:** behavior matrix when `If-Match`/`If-None-Match` is absent (refuse vs serialized single-writer mode with explicit disclosure).
- **D-A4 Multi-writer lease/epoch:** the exact mechanism that makes two-host writes either impossible (fail closed) or provably serialized, plus the recovery path after a dead writer.
- **D-A5 Rewrite/tombstone propagation:** bounded remote-prune semantics (extends the closed `S3-READ-AMPLIFICATION-002` verb), tombstone record shape on S3, and read-side reconciliation when local and remote disagree.
- **D-A6 RPO truth table:** per-mode RPO claims (manual / cron / push-on-commit) written as measured contracts, no aspirational numbers.

**Milestones:**
- **M-A1 (INIT-BACKEND-002):** provider capability probe + sync-correctness decision record resolving D-A1..D-A6 with probe evidence (append absent on S3-API endpoint; conditional-write presence per endpoint; negative control).
- **M-A2 (INIT-BACKEND-003):** correctness battery proving the decision record: concurrent-writer fail-closed, ordering reconstruction under shuffled arrival, tombstone/rewrite propagation, dead-writer recovery — all against a scratch bucket, never production.

## Strand B: PostgREST compatibility vs upstream v16.8

**Agreed goals (owner-directed, this intake):**
- Substantially complete PostgREST compatibility, measured against ACTUAL upstream PostgREST behavior (docs tag `v16.8`, latest release at intake time) — never against "arbitrary SQL equivalence". PostgREST turns a PostgreSQL database into a REST API; DuckBrain is DuckDB/JSONL-backed, so parity is defined at the HTTP API/client contract level, not the SQL level, and deviations are documented, not papered over.
- Real-client proof: compatibility is demonstrated with real PostgREST-convention clients (postgrest-js pinned version; postgrest-py optional follow-up) against a scratch daemon, with a written per-feature pass/fail list.

**Upstream v16.8 surface inventory (source: PostgREST docs `docs/references/api/*.rst` at tag v16.8):** filters `eq neq gt gte lt lte like ilike match imatch in is isdistinct fts/plfts/phfts/wfts` (+ automatic tsvector conversion on text/json), array/range ops `cs cd ov sl sr`, `any/all` modifiers, logical `or(...)`, `and(...)`, `not.` negation, JSON column paths (`->`, `->>`), select renames (`col:alias`) and casts (`col::type`), order with `nullsfirst/nullslast`, Range header pagination, counts `exact/planned/estimated`, inserts (JSON, `x-www-form-urlencoded`, bulk), `columns=` projection, upsert via `Prefer: resolution=merge-duplicates|ignore-duplicates`, PUT with `on_conflict`, `Prefer: return=representation|minimal|headers-only`, `Prefer: missing=default|exact`, `Prefer: tx=rollback`, `handling=strict`, `max-affected`, functions-as-RPC (GET/POST args, scalar, SETOF, table-valued, inlining, variadic, hoisted function settings), resource embedding (to-one/to-many/m2m/computed, embedded filters/order/limit, aggregates inside embeddings, `count()` aggregates with automatic GROUP BY), media handlers (CSV, `vnd.pgrst.object` singular, stripped nulls), OpenAPI output, multi-schema exposure, transactions (access mode, isolation, tx-scoped settings, pre-request, impersonated roles), PGRST-coded error JSON, admin/observability endpoints.

**Compatibility matrix v0 (spec-cited; live-probe verification is INIT-BACKEND-005's job):**

| Upstream PostgREST v16.8 feature | DuckBrain today | Classification |
|---|---|---|
| GET/HEAD tables+views, plain select, eq/neq/gte/lte/in, order asc/desc/-col, limit/offset, count=exact, Content-Range | Supported on declared tables/views (`SUPA-3`) | Compatible subset |
| JSON-array bulk insert, `x-www-form-urlencoded` insert, `columns=` | NDJSON + single-object supported; JSON-array/urlecoded/columns= not documented | Gap |
| Upsert (`Prefer: resolution=*`, PUT, `on_conflict`) | Absent (`405`/unsupported; keyed tables only PATCH/DELETE) | Gap |
| `Prefer: return=*`, `missing=*`, `tx=rollback`, `handling=strict`, `max-affected` | Absent; `X-Durability*` headers instead | Gap (documented deviation for durability headers) |
| `like/ilike/match/imatch`, `is/isdistinct`, `not.`, `or()/and()` | Explicitly `400 UNSUPPORTED_QUERY` (`SUPA-3` AC-2) | Gap (deliberate rejection today) |
| FTS operators + auto tsvector | Absent as REST operator (separate memories FTS sidecar exists, different mechanism) | Gap |
| Array/range ops `cs/cd/ov/sl/sr`, `any/all` | Absent | Gap |
| JSON column paths, renames, casts | Absent (aliased/computed select rejected) | Gap |
| `nullsfirst/nullslast`, Range header pagination, planned/estimated counts | Absent | Gap |
| Resource embedding + aggregates (`count()`, GROUP BY, embed spreads) | Absent; declared VIEWS are the join surface (`SUPA-3`, `DB-SUPA-6`) | Architectural deviation — decide embed-vs-views policy, do not silently promise |
| Functions as RPC | Absent as REST; sandboxed functions exist as MCP tools (`MCP-CUSTOM-RUNTIME-001`) | Strand C scope |
| Media: CSV, Arrow stream | CSV + Arrow supported (`SUPA-3`) | Partial (no `vnd.pgrst.object`, no stripped nulls) |
| OpenAPI | Supported at `/api/openapi.json`, declared-resources-only | Partial (path, param coverage) |
| Error shape `PGRSTxxxxx` codes | `{error, code, fields}` envelope | Documented deviation (client-visible; must be mapped in the client battery) |
| JWT authenticator/anonymous role switching | API-key/basic + role grants (`SUPA-4`) | Different auth model — document, do not claim |
| Multi-schema exposure, transactions/isolation controls, admin/observability, plan endpoint | Namespace = schema analog; single-writer serialized writes (`SUPA-2`); admin/metrics partial (`OBSDB` family) | Documented deviation / partial |

The matrix is the CONTRACT for "substantially complete": the goal is that the real-client battery passes on every feature classified Compatible after gaps are either implemented or explicitly re-classified as documented deviations with owner sign-off.

**Unresolved design decisions:** D-B1 which gaps are implemented vs permanently documented deviations (embedding-vs-views is the big one); D-B2 FTS operator mapping onto DuckDB FTS; D-B3 RPC mapping onto Strand C functions; D-B4 error-code mapping policy for clients that branch on `PGRST` codes; D-B5 compatibility version-pin policy (pin v16.8, re-pin cadence on upstream releases).

**Milestones:**
- **M-B1 (INIT-BACKEND-004):** verified compatibility matrix artifact — every row cites an upstream doc section and a DuckBrain probe result on a scratch daemon; zero claims without probes; out-of-scope items named with reasons.
- **M-B2 (INIT-BACKEND-005):** real-client conformance battery — pinned postgrest-js against a scratch daemon; per-feature pass/fail report feeding gap triage; failing features are filed, never silently green.

## Strand C: server-side functions and event triggers

**Agreed goals (owner-directed, this intake):**
- Server-side functions that are routable over HTTP (the Supabase Edge-Functions analog), executed in DuckBrain's existing sandboxed runtime — JS/WASM is the existing, default substrate; no new runtime ships without an owner ruling.
- Data/API event triggers: triggers fire on committed data changes (building on the SUPA-5 committed change feed: `position {commit, ordinal}` ordering, cursor replay) and on API events, with explicit delivery semantics.
- The Lua runtime question is OPEN. This brief makes no Lua decision. The decision record must present an evidence-based comparison (sandbox maturity, capability model, operational cost, WASM-coverage of the motivating use cases) and an owner ruling is required before any Lua work is dispatched. Absence of a ruling blocks only the Lua item, not JS/WASM work.

**Unresolved design decisions:** D-C1 invocation/routing model (route shape, versioning, cold-start vs persistent worker, concurrency limits); D-C2 transaction semantics — upstream PostgREST runs functions inside the request's database transaction; DuckBrain has single-writer serialized writes with per-table batch atomicity (`SUPA-2`) and no shared cross-resource transaction, so v1 function semantics must be honestly specified (likely: functions cannot participate in the caller's write transaction; writes they perform go through the same serialized writer) rather than implied; D-C3 capability model for data access (scoped table grants via SUPA-4, explicit opt-in, no ambient network/filesystem — fail-closed per the existing trust boundary); D-C4 trigger delivery semantics (per-table ordering bound to commit+ordinal, at-least-once vs at-most-once, idempotency key contract, bounded retry, dead-letter surface); D-C5 API-event trigger scope (which HTTP events are triggerable; auth-event exclusion); D-C6 Lua (open, owner-gated).

**Milestones:**
- **M-C1 (INIT-BACKEND-006):** functions + triggers design intake decision record resolving D-C1..D-C5 (D-C6 recorded as open pending owner ruling), including the sandbox-isolation and transaction-semantics contracts, as a SUPA-style spec draft.
- **M-C2 (INIT-BACKEND-007):** trigger semantics conformance battery + functions isolation test suite — ordering, replay, redelivery, failure injection for triggers; escape/resource/timeout probes for functions (extends `MCP-CUSTOM-RUNTIME-002`'s trust boundary to the HTTP path).

## Cross-strand test doctrine (applies to every row)

- **Real-client tests:** client-visible compatibility claims require the pinned real client (postgrest-js) in the loop, not grammar mirrors alone.
- **Function isolation/transactions:** every function-surface AC includes escape probes (no realm bridge, no import resolution), resource exhaustion (heap ceiling kills sandbox, server survives), timeout kill, and an explicit write-transaction semantics test (no partial cross-resource state on function failure).
- **Event semantics:** ordering proof (shuffled arrival, commit+ordinal reconstruction), replay from cursor, redelivery on reconnect, failure-injection (handler throws / times out) with defined delivery outcome, no silent event loss.
- **S3 correctness:** chaos battery on a scratch bucket only; production bucket and production namespaces untouched; multiwriter proof before any multi-writer enablement.
- **E2E:** scratch instance only — `DUCKBRAIN_DATA_DIR` + temp config recipe (never the `:3000` production daemon; never a deploy or restart in this initiative).
- **Proof discipline:** every AC names its proof (T|C|M); no test is claimed green before it runs; anti-gaming criteria included per row.

## Non-goals and guardrails

- No deployment, no service restarts, no production-data mutation in this initiative's intake.
- No code in this intake commit — docs + board rows only; implementation rows dispatch spec-first.
- No SQL-equivalence, Supabase-compatibility, or managed-service-parity claims (SUPA-8 governs wording).
- Legacy declaration migration stays owner-gated (`DECLARE-MIGRATE-001`); compat work must not force `schema.json` adoption.
- `ROLLOUT-DUCKBRAIN-001` authority unchanged; Strand A merely feeds its gate.
- The git-to-S3 remote (git-remote-s3) and all git remotes are external and distinct; no strand modifies their mechanics.

## Milestone-to-row map

| Row | Strand | Milestone | Bounded outcome | Depends on |
|---|---|---|---|---|
| INIT-BACKEND-001 | all | M-0 umbrella | Brief accepted; decisions ruled; children sequenced | — |
| INIT-BACKEND-002 | A | M-A1 | Probe evidence + decision record D-A1..D-A6 | 001 |
| INIT-BACKEND-003 | A | M-A2 | Correctness battery green on scratch bucket | 002 |
| INIT-BACKEND-004 | B | M-B1 | Verified compat matrix vs upstream v16.8 | 001 |
| INIT-BACKEND-005 | B | M-B2 | postgrest-js conformance battery + gap list | 004 |
| INIT-BACKEND-006 | C | M-C1 | Functions/triggers spec draft + decisions D-C1..D-C5 (D-C6 open) | 001 |
| INIT-BACKEND-007 | C | M-C2 | Trigger semantics + function isolation batteries | 006 |

---

ch:trace row=INIT-BACKEND-001 row=INIT-BACKEND-002 row=INIT-BACKEND-003 row=INIT-BACKEND-004 row=INIT-BACKEND-005 row=INIT-BACKEND-006 row=INIT-BACKEND-007 spec=docs/design/intake-strategic-backend-initiative.md doc=docs/design/intake-strategic-backend-initiative.md test=none:docs-only-intake-no-executable-check evidence=none:intake-ships-no-executable-artifact witness=none:docs-only-intake verdict=pending commit=THIS memory=none
