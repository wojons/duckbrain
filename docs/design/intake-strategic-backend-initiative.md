# Design Intake Brief — Strategic Backend Initiative (S3 Sync Correctness, PostgREST Compatibility, Server-Side Functions and Event Triggers)

- **Status:** INTAKE BRIEF. This is a design-intake document that separates agreed goals from unresolved design decisions and defines milestones. It is NOT a finished implementation spec and ships no code. Implementation work is spec-first: each milestone below lands as a bounded board row whose deliverable starts with a spec/decision-record or a verified matrix/battery, not with blind implementation.
- **Amended 2026-12-13 (v1.1):** the compatibility matrix was rebuilt against the ACTUAL code at the PR head (base `615cdeb5`; 96 targeted tests green; evidence in `docs/evidence/2026-12-13-init-matrix-correction.md`). Matrix v0 had repeated stale `docs/specs/SUPA-3-rest.md` text as current behavior; `SUPA-3` the SPEC DOC has drifted from code and the code is authoritative. Unverified features are marked unverified, never classified by assumption.
- **Amended 2026-12-13 (v1.2):** added Strand D — scoped SQL over declared tables over HTTP (owner-directed capability ask, distinct from PostgREST compatibility; upstream PostgREST exposes no arbitrary SQL); trigger timing relative to the write/commit boundary made an open decision (D-C4) with direct HTTP-triggered app functions as a first-class surface; D-A1/M-A1 append wording made conditional per bucket class and provider; near-immediate sync text distinguishes code-available vs production-disabled defaults.
- **Date:** 2026-12-13
- **Base:** `origin/main` `615cdeb5`
- **Board rows filed by this brief:** `INIT-BACKEND-001..008` (new family `INIT-BACKEND`, parent + 7 children)
- **Owner alignment constraint:** the three S3 backup/replication modes that exist today stay: (1) the native S3 sync module (`s3.enabled`, incremental/manual/near-immediate), (2) the external and distinct git-to-S3 remote (git-remote-s3, `s3daily`, in-daemon autopush per AUTOPUSH-001), (3) the weekly archive cron. Git remotes (GitHub) are untouched. The initiative may add correctness and capability to mode (1) but must not absorb, replace, or degrade modes (2)/(3) or any git remote.
- **Rollout gate:** `ROLLOUT-DUCKBRAIN-001` (blocked, owner gate 2026-11-11) requires S3 direct read/write "really wrapped up properly" first. Strand A is the continuation of that wrap-up; nothing here changes the gate's authority.

## What this brief is / is not

| Is | Is not |
|---|---|
| A traceable intake that names agreed goals, unresolved decisions, and milestones per strand | A finished implementation spec (SUPA-series style contracts come AFTER the intake rows) |
| Grounded in measured repo state and upstream PostgREST v16.8 documentation | A compatibility or parity claim — no SQL-equivalence or Supabase-compatibility assertions (SUPA-8 positioning contract remains in force) |
| A filing that creates bounded, testable board rows | Completed work: all rows are filed pending, with no fabricated evidence or pre-claimed tests |

## Current state (measured, cited)

- **Native S3 module: code merged and configurable; production enablement is a deployment setting, not assumed** — `docs/s3-native.md`: incremental sync, push-on-commit (~30s RPO piggybacking the gitBatching debounce), SQL-over-S3 via DuckDB httpfs, per-namespace state in `.s3state/<ns>.json`, cross-process lock, exclusions for rebuildable files. Repository defaults keep `s3.enabled: false` and `s3.pushOnCommit: false`, so the near-immediate push-on-commit mode is CODE-AVAILABLE but DISABLED unless a deployment enables it explicitly — verify the live deployment config before claiming any RPO is actually in effect. `S3-PHASE1-001` verified the Phase-1 ACs live on an explicitly-enabled deployment. Known-closed correctness items: `S3Q-FIX-002` (dead-holder lock), `S3-READ-AMPLIFICATION-002` (additive-only push; stale remote fragments persist, bounded remote-prune verb), `S3-DR-HISTORY-001` (`pull --with-history`), `DF-0925-07/08` (fresh-machine DR restore gaps), `PUSH-001` (autopush gating), `OPS-009/011/012` (duplicate-bundle ref collisions, loose-object push stalls, self-heal coverage gaps).
- **PostgREST-shaped REST: the CODE runs far ahead of the stale SUPA-3 spec doc** — `src/http/routes/tables.ts` + `src/tables/` are authoritative; `docs/specs/SUPA-3-rest.md` has drifted (it still claims views are served read-only, an Arrow accept path, a root `/api/openapi.json`, and a narrower grammar). Verified at the PR head with 96 targeted tests (evidence: `docs/evidence/2026-12-13-init-matrix-correction.md`): a 25-operator filter vocabulary — `eq neq/ne gt gte lt lte like ilike in is isdistinct fts plfts` with per-column `not.` negation — audited per operator in `docs/api/http-api.md` (deliberately-absent operators carry named reasons); `or`/`and` logic groups are refused by name (`400 UNSUPPORTED_QUERY`, `REST-LOGIC-FILTERS-001`), never silently dropped; `like/ilike` accept PostgREST `*` wildcards with `\` escapes (`REST-LIKE-WILDCARD-001`); Range-header + `Content-Range` + `X-Total-Count` with `count=exact|planned|estimated` (planned/estimated served as the exact count, disclosed; `REST-RANGE-001`); one-level embedding over `schema.json`-declared relations (`?embed=` and `select=*,rel(*)`; `REST-SELECT-001`); inserts via single JSON object, JSON array body, NDJSON, and an all-or-nothing `actions` batch; upsert via `PUT /api/ns/:ns/tables/:table/:pk` keyed by primary key (`REST-ATOMICITY-001`); CSV accept. Views are NOT served (declared views are coordinator-internal per DDL-EVOLVE-001; view reads answer `400 VIEW_UNSUPPORTED`), and Arrow is NOT implemented (zero references in the tables path). OpenAPI is namespace-scoped: `GET /api/ns/:ns/openapi.json`, OpenAPI 3.1.0 (`src/cli/http.ts:950`).
- **Realtime committed change feed shipped** — `docs/specs/SUPA-5-realtime.md`: SSE `GET /api/ns/:ns/changes`, versioned event schema, restart-safe cursor, immutable zero-padded audit segments with canonical traversal, `position: {commit, ordinal}` ordering derived post-commit. This is the substrate Strand C triggers build on.
- **Sandboxed JS/WASM function runtime shipped** — `docs/api/custom-tools.md` (`MCP-CUSTOM-RUNTIME-001/002`, both complete): fresh Worker per call, V8 heap ceiling, `node:vm` realm with no host injection, WASM instantiated with empty import namespace, wall-clock budget, fail-closed capabilities, `src/mcp/custom-runtime.ts`. These are MCP tools, not HTTP-routable functions and not event triggers — that is Strand C's new scope.
- **Auth and roles** — `SUPA-4` (merged on `main`): API-key/basic auth, per-role grants (`tables.read`/`tables.write`), token lifecycle (`TOKEN-ROLES-001` fixed). No JWT-role-switching model.
- **Declared schema adoption: measure before citing counts** — `ADOPT-DECLARED-001` decided new tables declare `schema.json` while legacy `.table.json` stays canonical for existing tables; `DB-5` (pending) tracks adoption and `DECLARE-MIGRATE-001` (blocked) owns migration, owner-gated. No numeric adoption count is asserted in this brief — measure the production store read-only before quoting any count. PostgREST-compat work must run against BOTH declaration shapes; note one-level embedding requires a `schema.json`-declared relation (`columns[].references`).

## Non-negotiable S3 facts (must be stated in every downstream spec)

1. **Append is a per-endpoint capability, never an assumption.** Classic Amazon S3 buckets have no append: every PUT replaces a whole object. But the categorical claim "S3 has no append" is FALSE as stated: AWS S3 Express One Zone directory buckets support appending data to objects (PutObject append-offset, directory buckets only — docs.aws.amazon.com `directory-buckets-objects-append.html`, `API_PutObject.html`), and several vendors expose append through their own non-S3-API operations (OSS/COS/OBS). Capability therefore varies by BOTH bucket class and provider; a sync design must DETECT append support per endpoint at runtime, treat "no append" as the documented default, and never infer capability from endpoint compatibility alone.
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
- **M-A1 (INIT-BACKEND-002):** provider capability probe + sync-correctness decision record resolving D-A1..D-A6 with probe evidence (append capability per bucket class and provider — classic buckets absent, S3 Express One Zone directory buckets present; conditional-write presence per endpoint; negative control).
- **M-A2 (INIT-BACKEND-003):** correctness battery proving the decision record: concurrent-writer fail-closed, ordering reconstruction under shuffled arrival, tombstone/rewrite propagation, dead-writer recovery — all against a scratch bucket, never production.

## Strand B: PostgREST compatibility vs upstream v16.8

**Agreed goals (owner-directed, this intake):**
- Substantially complete PostgREST compatibility, measured against ACTUAL upstream PostgREST behavior (docs tag `v16.8`, latest release at intake time) — never against "arbitrary SQL equivalence". PostgREST turns a PostgreSQL database into a REST API; DuckBrain is DuckDB/JSONL-backed, so parity is defined at the HTTP API/client contract level, not the SQL level, and deviations are documented, not papered over.
- Real-client proof: compatibility is demonstrated with real PostgREST-convention clients (postgrest-js pinned version; postgrest-py optional follow-up) against a scratch daemon, with a written per-feature pass/fail list.

**Upstream v16.8 surface inventory (source: PostgREST docs `docs/references/api/*.rst` at tag v16.8):** filters `eq neq gt gte lt lte like ilike match imatch in is isdistinct fts/plfts/phfts/wfts` (+ automatic tsvector conversion on text/json), array/range ops `cs cd ov sl sr`, `any/all` modifiers, logical `or(...)`, `and(...)`, `not.` negation, JSON column paths (`->`, `->>`), select renames (`col:alias`) and casts (`col::type`), order with `nullsfirst/nullslast`, Range header pagination, counts `exact/planned/estimated`, inserts (JSON, `x-www-form-urlencoded`, bulk), `columns=` projection, upsert via `Prefer: resolution=merge-duplicates|ignore-duplicates`, PUT with `on_conflict`, `Prefer: return=representation|minimal|headers-only`, `Prefer: missing=default|exact`, `Prefer: tx=rollback`, `handling=strict`, `max-affected`, functions-as-RPC (GET/POST args, scalar, SETOF, table-valued, inlining, variadic, hoisted function settings), resource embedding (to-one/to-many/m2m/computed, embedded filters/order/limit, aggregates inside embeddings, `count()` aggregates with automatic GROUP BY), media handlers (CSV, `vnd.pgrst.object` singular, stripped nulls), OpenAPI output, multi-schema exposure, transactions (access mode, isolation, tx-scoped settings, pre-request, impersonated roles), PGRST-coded error JSON, admin/observability endpoints.

**Compatibility matrix v1 (code-verified at the PR head; 96 targeted tests; full evidence in `docs/evidence/2026-12-13-init-matrix-correction.md`):**

Classification legend — **Implemented**: code + targeted test at the PR head. **Deliberately absent**: audited absence with a named reason in `docs/api/http-api.md`. **Not implemented**: no code references found in the tables path. **Unverified**: not checked against code — never guessed. **Documented deviation**: intentionally different contract.

| Upstream PostgREST v16.8 feature | DuckBrain at PR head | Classification |
|---|---|---|
| `eq neq/ne gt gte lt lte in` | `src/http/routes/tables.ts:592`; audited table `docs/api/http-api.md:1287-1293`; grammar tests | Implemented |
| `like`/`ilike` incl. PostgREST `*` wildcard + `\` escapes | `tables-like-wildcard` suite; `docs/api/http-api.md:1291-1292,1319-1328` | Implemented |
| `is` (null/true/false/unknown), `isdistinct` | `docs/api/http-api.md:1294-1295` | Implemented |
| per-column `not.` negation (SQL three-valued logic) | `docs/api/http-api.md:1329-1333` | Implemented |
| `fts`/`plfts` (AND whole tokens, no stemmer; independent of the memories FTS sidecar) | `docs/api/http-api.md:1296-1297,1334-1343` | Implemented (subset semantics: no language config/tsquery) |
| `phfts wfts match imatch cs cd ov sl sr nxr nxl adj` | audited with named reasons | Deliberately absent |
| `or()/and()/not.and/not.or` logic groups | refused whole-request, `400 UNSUPPORTED_QUERY` naming the key (`REST-LOGIC-FILTERS-001`; `docs/api/http-api.md:1352-1361`) | Documented deviation (named refusal, never silent) |
| JSON column paths (`->`, `->>`); select renames/casts | not checked | Unverified |
| `order=col.asc/.desc` multi-key | `docs/api/http-api.md:1363-1364` | Implemented |
| `nullsfirst/nullslast` | no code references | Not implemented |
| Range header + `Content-Range` + `X-Total-Count` | `tables-rest-range001` suite (incl. empty table + CSV) | Implemented |
| `count=exact|planned|estimated` (planned/estimated served as exact, disclosed) | `src/http/routes/tables.ts:213-224,631-635` | Implemented with disclosed substitution |
| Insert: single JSON object | `tables-supa3` tests | Implemented |
| Insert: JSON array body | `src/http/routes/tables.ts:1668`; `tables-supa3` tests | Implemented |
| Insert: NDJSON batch | `tables-supa3` tests | Implemented (upstream bulk shapes differ — the client battery must exercise this) |
| Insert: `x-www-form-urlencoded`, `columns=` | no code references | Not implemented |
| All-or-nothing `actions` batch (insert/update/upsert/delete) | route doc header; `src/http/routes/tables.ts:1697+` | Implemented (beyond upstream) |
| PATCH/DELETE on keyed tables | keyed tables; `405` on keyless | Implemented |
| Upsert via `PUT /tables/:table/:pk` by primary key | `src/http/routes/tables.ts:50,1815`; `REST-ATOMICITY-001` | Implemented (different shape than upstream PUT-on-collection + `on_conflict`) |
| `Prefer: resolution=merge-duplicates\|ignore-duplicates`, `on_conflict` query param | no code references | Not implemented |
| `Prefer: return=representation\|minimal\|headers-only` | no code references; writes return created rows; `X-Durability*` headers per SUPA-1 | Not implemented (durability headers are a documented deviation) |
| `Prefer: missing=*`, `tx=rollback`, `handling=strict`, `max-affected` | no code references | Not implemented |
| One-level embedding over declared relations (`?embed=` / `select=*,rel(*)`) | `src/http/routes/tables.ts:60-62,1616-1617`; `REST-SELECT-001` | Implemented (requires a `schema.json`-declared relation; undeclared refuses) |
| Multi-level/m2m embedding, aggregates inside embeds, `count()`/GROUP BY | no code references | Not implemented |
| Views as read-only resources | declared views are coordinator-internal; view reads `400 VIEW_UNSUPPORTED` (`src/http/routes/tables.ts:460`; DDL-EVOLVE-001 suite) | Not implemented (SUPA-3 doc claim is stale) |
| Media: CSV (embeds JSON-encoded cells) | `REST-SELECT-001` CSV tests | Implemented |
| Media: Arrow IPC stream | zero references in the tables path | Not implemented (SUPA-3 doc claim is stale) |
| Media: `vnd.pgrst.object` singular, stripped nulls | no code references | Not implemented |
| OpenAPI at `GET /api/ns/:ns/openapi.json` (3.1.0, registry-derived) | `src/cli/http.ts:950`; `tables-supa3.test.ts:690-697` | Implemented (path/scope deviation from upstream root) |
| PGRST-coded error JSON | `{error, code, fields}` envelope with `VALIDATION_ERROR` / `UNSUPPORTED_QUERY` / `VIEW_UNSUPPORTED` | Documented deviation |
| JWT authenticator/anonymous role switching | API-key/basic + role grants (`SUPA-4`) | Documented deviation |
| Functions as RPC | sandboxed JS/WASM runtime exists as MCP tools (`MCP-CUSTOM-RUNTIME-001`); no REST RPC | Strand C scope |
| Multi-schema exposure, transactions/isolation preferences, admin/observability, plan endpoint | namespace = schema analog; `SUPA-2` single-writer writes; metrics partial (`OBSDB` family) | Documented deviation / partial / unverified |

**Correction log (v0 → v1, 2026-12-13):** v0 cited the stale `SUPA-3` spec doc and was WRONG about: `like/ilike/is/isdistinct/not./fts/plfts` (implemented, not rejected), Range-header counts and `planned/estimated` (implemented), one-level embedding (implemented), JSON-array insert and key-addressed PUT upsert (implemented), views (NOT served — `400 VIEW_UNSUPPORTED`), Arrow (NOT implemented), OpenAPI path (`/api/ns/:ns/openapi.json` 3.1.0, not a root `/api/openapi.json`). The numeric `schema.json` production-adoption claim was removed (measure before citing). No v1 row is classified without code, test, or doc evidence — or an explicit unverified mark.

The matrix is the CONTRACT for "substantially complete": the goal is that the real-client battery passes on every feature classified Implemented after the remaining rows are either implemented, re-classified as documented deviations, or explicitly ruled out of scope with owner sign-off (D-B1..D-B5).

**Unresolved design decisions:** D-B1 which gaps are implemented vs permanently documented deviations (embedding-vs-views is the big one); D-B2 FTS operator mapping onto DuckDB FTS; D-B3 RPC mapping onto Strand C functions; D-B4 error-code mapping policy for clients that branch on `PGRST` codes; D-B5 compatibility version-pin policy (pin v16.8, re-pin cadence on upstream releases).

**Milestones:**
- **M-B1 (INIT-BACKEND-004):** compatibility matrix completion — the brief already carries matrix v1 (code-verified at the PR head; correction evidence in `docs/evidence/2026-12-13-init-matrix-correction.md`); this row closes the remaining UNVERIFIED rows by scratch-daemon probe, then resolves D-B1..D-B5 via the gap-triage table.
- **M-B2 (INIT-BACKEND-005):** real-client conformance battery — pinned postgrest-js against a scratch daemon; per-feature pass/fail report feeding gap triage; failing features are filed, never silently green.

## Strand C: server-side functions and event triggers

**Agreed goals (owner-directed, this intake):**
- Server-side functions that are routable over HTTP (the Supabase Edge-Functions analog). A sandboxed JS/WASM runtime already exists and already enforces the audited trust boundary — but it is the AVAILABLE substrate, not a mandated one: the runtime choice for the functions surface (including any alternative such as Lua) is an open decision owned by D-C6, and nothing in this initiative makes JS/WASM compulsory.
- Data/API event triggers and direct HTTP-triggered app functions: a trigger may bind to data changes (the SUPA-5 committed change feed supplies `position {commit, ordinal}` ordering and cursor replay as one candidate source) and to API events, and HTTP-invoked app functions are a first-class surface in their own right — invocation is NOT restricted to reacting after a data commit. WHEN a trigger fires relative to the write/commit boundary (pre-write, post-write pre-commit, post-commit, or async) is an OPEN decision (D-C4); only the committed change feed itself is already commit-bound.
- The Lua runtime question is OPEN. This brief makes no Lua decision. The decision record must present an evidence-based comparison (sandbox maturity, capability model, operational cost, WASM-coverage of the motivating use cases) and an owner ruling is required before any Lua work is dispatched. Absence of a ruling blocks only the Lua item, not JS/WASM work.

**Unresolved design decisions:** D-C1 invocation/routing model (route shape, versioning, cold-start vs persistent worker, concurrency limits); D-C2 transaction semantics — upstream PostgREST runs functions inside the request's database transaction; DuckBrain has single-writer serialized writes with per-table batch atomicity (`SUPA-2`) and no shared cross-resource transaction, so v1 function semantics must be honestly specified (likely: functions cannot participate in the caller's write transaction; writes they perform go through the same serialized writer) rather than implied; D-C3 capability model for data access (scoped table grants via SUPA-4, explicit opt-in, no ambient network/filesystem — fail-closed per the existing trust boundary); D-C4 trigger delivery semantics AND timing (per-table ordering bound to commit+ordinal, at-least-once vs at-most-once, idempotency key contract, bounded retry, dead-letter surface; the trigger firing point relative to the write/commit boundary — pre-write, post-write pre-commit, post-commit, or async — is an OPEN decision, not fixed to post-commit); D-C5 API-event trigger scope (which HTTP events are triggerable; auth-event exclusion); D-C6 runtime choice for the functions surface — OPEN and owner-gated: Lua is one candidate, the existing JS/WASM sandbox is another (available, not compulsory); the decision record must compare with evidence before any ruling.

**Milestones:**
- **M-C1 (INIT-BACKEND-006):** functions + triggers design intake decision record resolving D-C1..D-C5 (D-C6 recorded as open pending owner ruling), including the sandbox-isolation and transaction-semantics contracts, as a SUPA-style spec draft.
- **M-C2 (INIT-BACKEND-007):** trigger semantics conformance battery + functions isolation test suite — ordering, replay, redelivery, failure injection for triggers; escape/resource/timeout probes for functions (extends `MCP-CUSTOM-RUNTIME-002`'s trust boundary to the HTTP path).

## Strand D: scoped SQL over declared tables over HTTP

**Agreed goal (owner-directed, this intake):** broad SQL operations across declared JSONL tables available over HTTP — reads with joins and aggregation first-class, in addition to (not instead of) the PostgREST wire-compatibility work in Strand B. This is a DuckBrain capability ask: **upstream PostgREST itself exposes no arbitrary SQL endpoint**, so nothing in Strand B implies, requires, or may be justified by SQL exposure, and the two strands stay separately classified. The owner's aspirational end-state is full SQL over HTTP; that aspiration stays on record while the exact SAFE contract — which statements, which join/aggregation shapes, what transaction semantics mutations get — is left OPEN as the central decision (D-S5). There is **no raw unrestricted SQL promise**: whatever ships is bounded, declared-table-scoped, authorized, and audited.

**Boundaries already fixed by existing code and contracts (the spec builds on these, it does not re-decide them):**
- Reads ride the existing DuckDB table-store path (`src/duckdb/table-store.ts`: values via prepared-statement placeholders, identifier positions from the declared schema) — no string-interpolated SQL, no access to undeclared files.
- Mutations, when in scope, go through the existing SUPA-2 namespace writer (validate → ordered append → audit + change record → commit). Raw DuckDB writes that bypass the writer are out of scope.
- Authorization and RLS: a SQL surface inherits the SUPA-4 grant model and the RLS-001 row-level policy behavior the table REST already enforces (`tables-rls001` suite) — SQL must never become a grant or RLS bypass.
- Bounded execution: statement timeout, row and memory caps, namespace-scoped only, killable queries; no cross-namespace scope.

**Unresolved design decisions:** D-S1 read-surface shape (endpoint grammar: single-statement POST vs query-template registry vs both); D-S2 join/aggregation scope (which declared relations, fanout caps, result-size contract); D-S3 mutation-statement scope (INSERT/UPDATE/DELETE mapping onto writer operations, or reads-only v1); D-S4 RLS/grant enforcement mechanics under SQL (policy pushdown vs post-filter refusal vs statement rewriting); D-S5 transaction and concurrency exact contract (single statement per request vs multi-statement unit; interplay with the single-writer queue) — OPEN; D-S6 dialect disclosure (DuckDB SQL, not Postgres dialect — documented as such, never claimed as Postgres-compatible SQL).

**Milestones:**
- **M-D1 (INIT-BACKEND-008):** discovery + spec draft `docs/specs/SQL-1-sql-over-tables.md`: inventory the existing safe building blocks (table store, RLS-001, grants, writer), a bounded read-surface contract (joins and aggregation over DECLARED tables only), mutation semantics via the writer, authorization/RLS enforcement plan, bounded-execution limits, and the explicit out-of-scope list (no raw unrestricted SQL, no undeclared-file access, no writer bypass). Acceptance: D-S1..D-S6 each decided-with-evidence or marked OPEN-owner-required, plus at least one negative contract (a request that must be refused) with its exact refusal error.

## Cross-strand test doctrine (applies to every row)

- **Real-client tests:** client-visible compatibility claims require the pinned real client (postgrest-js) in the loop, not grammar mirrors alone.
- **Function isolation/transactions:** every function-surface AC includes escape probes (no realm bridge, no import resolution), resource exhaustion (heap ceiling kills sandbox, server survives), timeout kill, and an explicit write-transaction semantics test (no partial cross-resource state on function failure).
- **Event semantics:** ordering proof (shuffled arrival, commit+ordinal reconstruction), replay from cursor, redelivery on reconnect, failure-injection (handler throws / times out) with defined delivery outcome, no silent event loss.
- **S3 correctness:** chaos battery on a scratch bucket only; production bucket and production namespaces untouched; multiwriter proof before any multi-writer enablement.
- **SQL surface (Strand D):** grant/RLS-bypass probes (a SQL read must return exactly the rows the table REST returns for the same principal), bounded-execution probes (timeout and cap enforcement, killable query), and a writer-serialization test for any mutation path (mutation via SQL goes through the namespace writer or is refused).
- **E2E:** scratch instance only — `DUCKBRAIN_DATA_DIR` + temp config recipe (never the `:3000` production daemon; never a deploy or restart in this initiative).
- **Proof discipline:** every AC names its proof (T|C|M); no test is claimed green before it runs; anti-gaming criteria included per row.

## Non-goals and guardrails

- No deployment, no service restarts, no production-data mutation in this initiative's intake.
- No code in this intake commit — docs + board rows only; implementation rows dispatch spec-first.
- No SQL-equivalence, Supabase-compatibility, or managed-service-parity claims (SUPA-8 governs wording).
- No raw unrestricted SQL over HTTP is promised anywhere in this initiative: Strand D is bounded, declared-table-only, authorized and audited, and its exact safe-scope/transaction contract stays open until the owner rules (D-S5).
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
| INIT-BACKEND-006 | C | M-C1 | Functions/triggers spec draft + decisions D-C1..D-C5 (D-C4 timing + D-C6 runtime open) | 001 |
| INIT-BACKEND-007 | C | M-C2 | Trigger semantics + function isolation batteries | 006 |
| INIT-BACKEND-008 | D | M-D1 | SQL-over-declared-tables discovery + spec draft (secure reads/joins/aggregation, writer mutations, RLS/grants, bounded execution) | 001 |

---

ch:trace row=INIT-BACKEND-001 row=INIT-BACKEND-002 row=INIT-BACKEND-003 row=INIT-BACKEND-004 row=INIT-BACKEND-005 row=INIT-BACKEND-006 row=INIT-BACKEND-007 row=INIT-BACKEND-008 spec=docs/design/intake-strategic-backend-initiative.md doc=docs/design/intake-strategic-backend-initiative.md test=none:docs-only-intake-no-executable-check evidence=none:intake-ships-no-executable-artifact witness=none:docs-only-intake verdict=pending commit=THIS memory=none
