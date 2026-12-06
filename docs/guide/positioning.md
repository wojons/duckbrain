# Positioning and Roadmap — A git-native data layer for agent memory

> **Approved category statement.** DuckBrain is a git-native, agent-first memory
> system built on DuckDB, with MCP and HTTP access and namespace-local history;
> the “Supabase-for-DuckDB” phrase is a roadmap analogy for additive generic
> REST, declared-schema, and realtime work — and the declared-schema table REST
> and role/auth layers are merged and verified on `main` (2026-12-03) but are
> not part of a tagged release yet — not a claim of Supabase compatibility or
> managed-service parity.

This page is the **single long-form owner** of DuckBrain's positioning: who it is
for, what exists today, what is planned, and what it is not. The
[README](../../README.md) carries the compact version, and the
[AI Agent Configuration guide](ai-configure.md) and the
[HTTP API reference](../api/http-api.md) link here instead of repeating the
capability matrix — a duplicated matrix drifts, so there is exactly one.

Contract of record: [`docs/specs/SUPA-8-positioning.md`](../specs/SUPA-8-positioning.md).
Where this page and the product disagree, the source code wins and this page is
wrong; please open an issue.

## Who this is for

1. **Agent-platform engineers** who need durable, inspectable memory with MCP
   and HTTP access, running on infrastructure they already own.
2. **Teams that value namespace-local git history** — branch/ref investigation,
   offline-readable JSONL, and per-namespace repositories — over a hosted,
   opaque database service.
3. **Developers evaluating an embedded, agent-first data layer** who need to
   distinguish what DuckBrain is today from what is only planned.

**Use-case fit.**

| Fits well                                                        | Does not fit                                                          |
| ---------------------------------------------------------------- | --------------------------------------------------------------------- |
| Long-lived agent memory you can `git log`, diff, and archive     | OLTP workloads with high-concurrency multi-writer transactions        |
| Per-project / per-namespace isolation with independent history   | Tenant billing, quotas, or a hosted multi-tenant control plane        |
| Offline-first or self-hosted deployments on your own disk        | Drop-in replacement for a hosted backend platform's SDK and protocols |
| Analytical queries over your memory corpus (DuckDB, VSS, httpfs) | Sub-millisecond point lookups at production web scale                 |
| Read-only recall of memory _as it existed_ at a past ref         | Automatic bidirectional replication across regions                    |

## How it works (evidence-backed)

```text
        write path                              read path
        ──────────                              ─────────
  MCP tool / HTTP route / CLI             MCP tool / HTTP route / CLI
             │                                        │
             ▼                                        ▼
   JSONL partitions on local disk            DuckDB query layer
   namespaces/<ns>/<domain>/…                (node-duckdb, VSS vectors)
             │                                        │
             ▼                                        ▼
   namespace git repository           current rows ← manifest index
   (one repo per namespace)           as-of rows   ← git show <ref>:<path>
             │                                       (read-only, no checkout)
             ▼
   optional configured S3 sync
   (inert unless s3.enabled)
```

| Step                                                                                                                                                  | Evidence in this repository                                                                                                 |
| ----------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Append-only JSONL is the storage of record; DuckDB is the query layer                                                                                 | `src/storage/jsonl.ts#appendToJsonl` (append path); `src/duckdb/queries.ts#queryMemories` (query layer); `AGENTS.md#text:uses DuckDB`                                                      |
| Each namespace is its own git repository: `git init` runs inside the namespace directory and namespace files are committed                            | `src/git/autocommit.ts#immediateCommit` (`git init` in the namespace dir); `src/git/autocommit.ts#commitNamespaceWithParams`; `src/git/autocommit.ts#flushNamespaceCommit`                  |
| History is read without checkout: `git show <ref>:<path>` per partition, merged through the manifest, with the same semantics as the DuckDB list path | `src/git/asof.ts#text:git show <ref>:<path>`; `src/git/asof.ts#readRowsAtRef`; `src/git/asof.ts#queryMemoriesAtRef`                                                                        |
| MCP tools and the HTTP API are the two access surfaces; both are mounted by one server factory                                                        | `src/cli/http.ts#createHttpServer`; `src/cli/http.ts#route:/api/memories`; `src/cli/http.ts#route:/mcp`; `src/mcp/server.ts#registerTools`                                                  |
| S3 is an **optional**, configured sync path, gated on config                                                                                          | `src/s3/index.ts#maybeSyncOnCommit`; call sites `src/git/autocommit.ts#maybeSyncOnCommit`; design doc [docs/s3-native.md](../s3-native.md)                                                  |

## Capability matrix

Every row is labeled with one of four statuses. The evidence bar is deliberately
strict: a row may move to “available now” only after the implementation task is
**merged**, its **named tests pass on the target branch**, and the
**source/route exists**. A spec file, a board status, or code on an unmerged
development branch is not release evidence.

**Statuses used in the matrix:** **Available now** · **Verified on `main` — no
tagged release yet** · **Implemented on branch — release evidence pending** ·
**Planned** · **Non-goal**.

| Capability                                                                                  | Status                                               | Evidence / allowed wording                                                                                                                                                                                                                                                                                                                                                                                           |
| ------------------------------------------------------------------------------------------- | ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| DuckDB-backed local query and storage runtime                                               | **Available now**                                    | `src/duckdb/connection.ts#initDuckDB`; `AGENTS.md#text:via node-duckdb` — “uses DuckDB via `node-duckdb`”, not a hosted DuckDB service                                                                                                                                                                                                                                                                              |
| Git repository per namespace; namespace files are committed                                 | **Available now**                                    | `src/git/autocommit.ts#immediateCommit` (`git init`), `src/git/autocommit.ts#commitNamespaceWithParams`, `src/git/autocommit.ts#flushNamespaceCommit` — “namespace-local git history”                                                                                                                                                                                                                                  |
| Read-only recall at a past date, commit, branch, or tag, without checkout                   | **Available now**                                    | `src/git/asof.ts#resolveAsOfRef`, `src/git/asof.ts#readRowsAtRef`, `src/git/asof.ts#queryMemoriesAtRef` — “read-only as-of recall at git refs”                                                                                                                                                                                                                                                                      |
| MCP tools (`remember`, `recall`, `list_keys`, `forget`, `squash`, namespace + server tools) | **Available now**                                    | `src/mcp/tools/remember.ts#rememberTool`, `src/mcp/tools/recall.ts#recallTool`, `src/mcp/tools/list_keys.ts#listKeysTool`, `src/mcp/tools/forget.ts#forgetTool`, `src/mcp/tools/squash.ts#squashTool`, `src/mcp/tools/namespace.ts#createNamespaceTool`, `src/mcp/server.ts#registerTools`; `AGENTS.md#text:MCP tool implementations`                                                                                    |
| HTTP API for memories, keys, namespaces, events, compaction                                 | **Available now**                                    | `src/cli/http.ts#route:/api/memories`, `src/cli/http.ts#route:/api/keys`, `src/cli/http.ts#route:/api/namespaces`, `src/cli/http.ts#route:/api/events`, `src/cli/http.ts#route:/api/compaction`; [HTTP API reference](../api/http-api.md)                                                                                                                                                                          |
| Optional configured S3 sync / push-on-commit                                                | **Available now only where configured**              | `src/s3/index.ts#maybeSyncOnCommit`; call sites `src/git/autocommit.ts#maybeSyncOnCommit`; `s3.enabled: false` by default — “optional configured S3 sync”, never “multi-region HA”                                                                                                                                                                                                                                     |
| fsync / direct write durability modes (SUPA-1)                                              | **Implemented — release evidence pending**           | `src/storage/durability.ts#WriteMode`; `docs/specs/SUPA-1-write-durability.md` is a build contract, not release evidence                                                                                                                                                                                                                                                                                              |
| Per-namespace serialized writes and audit rows (SUPA-2)                                     | **Implemented — release evidence pending**           | `src/serialization/namespaceWriter.ts#NamespaceWriter`; `src/serialization/audit.ts#appendAuditRow`; `src/serialization/auditLedger.ts#AUDIT_DIR`; see the spec `docs/specs/SUPA-2-serialization.md`                                                                                                                                                                                                                  |
| Role grants, pluggable auth backends, token lifecycle (DB-SUPA-4)                           | **Verified on `main` — no tagged release yet**       | `src/auth/middleware.ts#authMiddleware`, `src/auth/roles.ts#ROLE_GRANTS`; named tests `src/auth/roles.test.ts#test:SUPA-4 role grants`, `src/auth/token-lifecycle.test.ts#test:SUPA-4 token lifecycle`, `src/auth/backend-interface.test.ts#test:SUPA-4 AuthBackend interface` green at `e1e9c12b` on 2026-12-03; verified at unit/middleware level, not over a live HTTP server with a configured key store; spec [SUPA-4-auth.md](../specs/SUPA-4-auth.md). Not “available now”                                                                    |
| Declared-schema generic table REST (SUPA-3 / SUPA-6)                                        | **Verified on `main` — no tagged release yet**       | Routes `src/cli/http.ts#route:/api/ns/:ns/tables` and `src/cli/http.ts#route:/api/ns/:ns/openapi.json`; CLI verb `duckbrain tables declare`; named tests `src/http/routes/tables-supa3.test.ts#test:DB-SUPA-3: generic table→REST layer`, `src/http/routes/tables-supa2.test.ts#test:DB-SUPA-2: PATCH/DELETE through NamespaceWriter (schema.json)` green at `e1e9c12b` on 2026-12-03; merged on `main` and verified live 2026-12-03 (transcript [declared-tables-live-2026-12-03.md](../evidence/declared-tables-live-2026-12-03.md)); specs [SUPA-3-rest.md](../specs/SUPA-3-rest.md), [SUPA-6-ddl.md](../specs/SUPA-6-ddl.md). Not “available now” |
| Committed, resumable SSE change feed (SUPA-5)                                               | **Available now**                                    | Route `src/http/routes/realtime.ts#REALTIME_ROUTE_PATH` (`GET /api/ns/:ns/changes`) served by `src/http/routes/realtime.ts#createRealtimeRoutes`, mounted at `src/cli/http.ts#REALTIME_ROUTE_PATH`; implementation `src/http/realtime/`; 8 test files / 25 tests, green 2026-12-03 (`src/http/routes/realtime-e2e.test.ts#test:DB-SUPA-5 realtime end to end`, `src/http/routes/realtime-replay-filter.test.ts#test:DB-SUPA-5 replay allow-lists (DF-0925-01)`); mount re-probed live 2026-12-03 — booted `createHttpServer`, subscription answered 200 `text/event-stream` with `duckbrain.ready.v1`; [HTTP API reference](../api/http-api.md). DF-0925-01 (replay ignored `ops=`) is fixed and covered by the allow-list suite; DF-0925-02 (data/audit split-commit) remains open in [SUPA-5-realtime.md](../specs/SUPA-5-realtime.md) |
| Hosted tenant management, billing, global control plane                                     | **Non-goal**                                         | Not implemented and not implied anywhere in this repository                                                                                                                                                                                                                                                                                                                                                          |
| Full PostgREST query grammar, Supabase Realtime protocol, Supabase client SDK parity        | **Non-goal**                                         | Not implemented and not implied                                                                                                                                                                                                                                                                                                                                                                                      |

> **Note on evidence.** The `docs/specs/` files are design contracts. Code on a
> development branch, a spec file, or a completed board row is not proof that a
> capability has been released. SUPA-3/6 (declared-schema table REST) and
> DB-SUPA-4 (role/auth controls) are **Verified on `main` — no tagged release
> yet**: both layers are merged on `main` and were re-verified on 2026-12-03 at
> commit `e1e9c12b` — declared tables live over HTTP (transcript:
> [declared-tables-live-2026-12-03.md](../evidence/declared-tables-live-2026-12-03.md)),
> role/auth at unit/middleware level with the named suites green — matching the
> README's “Verified on `main`” section. SUPA-5 (SSE change
> feed) is **Available now**: the route is merged
> on `main`, the route/source exists, the named tests ran green on this tree on
> 2026-12-03 (8 test files / 25 tests), and the mount was re-probed live the same
> day (subscription returned `text/event-stream`). Statuses change only through
> the review rule below, never by assumption.

**Drift rule.** When a SUPA task lands, the documentation owner re-runs this
matrix before public copy changes: merge state, the named tests on the target
branch, and the existence of the source/route are all checked, and the row is
relabeled only if all three hold. A merged-but-unverified task may read
“implemented on `<branch>`; release evidence pending” only when the branch/commit
and green test evidence are linked; once the merge to `main` and the linked
green-test/live verification exist (as for SUPA-3/6 and DB-SUPA-4 on
2026-12-03), the row reads “verified on `main` — no tagged release yet”.

**Written absence decisions.** The positioning limits above are backed by [ABSENCE-DECISIONS-001](../decisions/ABSENCE-DECISIONS-001-encryption-admin-scale.md):
no encryption at rest, no admin UI, and no horizontal scale are refusals with a
named adopter alternative and a measurable falsifier each — not pending backlog.

## Git history, refs, and what “rollback” means here

> Each namespace can have its own git history; DuckBrain resolves an as-of input
> as a date, commit, branch, or tag and reads the files at that ref without
> checkout. (`docs/specs/SUPA-8-positioning.md`)

`src/git/asof.ts#resolveAsOfRef` accepts:

- an **ISO-8601 date/datetime** — resolved to the nearest commit at-or-before
  that instant (`git rev-list -1 --before=… HEAD`; a date-only value is
  inclusive of the whole day, normalized to an explicit end-of-day UTC bound so
  the result does not depend on the host timezone);
- a **commit hash** (full or short), a **branch name**, or a **tag** — resolved
  directly via `git rev-parse --verify <ref>^{commit}`.

Invalid input throws a readable error rather than crashing, and a namespace
without git history is reported as such.

Read it:

```bash
# CLI — recall the namespace as it was at a past date or ref
duckbrain recall --namespace=my-ns --as-of=2026-08-10
duckbrain recall --namespace=my-ns --as-of=<sha|branch|tag>

# HTTP — same resolution path
curl "http://localhost:3000/api/memories?namespace=my-ns&as_of=2026-08-10"
```

Both routes resolve through `resolveAsOfRef`; the HTTP `as_of` parameter is
documented in the [HTTP API reference](../api/http-api.md), and the
memory-as-of feature is described in the
[agentic memory roadmap](../agentic-memory-roadmap.md). Reads run
`git show <ref>:<path>` per partition and never mutate the worktree, index, or
HEAD (`src/git/asof.ts#text:This module NEVER writes`).

**Branch and ref investigation** works the way git works: each namespace is a
normal repository under your data directory, so `git log`, `git diff`,
`git branch`, `git tag`, and `git show` all apply to it directly. There is no
separate UI, service, or API layer in front of that history.

**“Rollback” in this documentation means:** an operator can **inspect and
recover a prior revision** through the namespace's own git history — for example
by reading an old ref, or by checking out or restoring files in the namespace
repository. It does **not** mean every API mutation has an undo endpoint: there
is no undo route, no merge UI, no automatic branch lifecycle, and no claim of
unlimited recovery. As-of reads also depend on the history present locally in
that namespace repository; a shallow or pruned clone cannot resolve a commit it
does not have.

## What this is not

- **Not** a clone, drop-in replacement, or API-compatible equivalent of
  Supabase, and **not** an implementation of Supabase's Realtime, Auth, or
  client-SDK protocols. Supabase documents a broader backend platform [6]; this
  page uses that only as contrast.
- **Not** a hosted or managed service. There is no tenant console, no billing,
  no global control plane, and no managed operational completeness claim.
- **Not** a PostgREST deployment, and not derived from PostgREST code. PostgREST
  is a standalone REST server for **PostgreSQL** [2]; it does not run on SQLite
  or DuckDB, and DuckBrain does not implement the full PostgREST query grammar.
- **Not** SQLite — DuckBrain's runtime storage engine is DuckDB [5]. SQLite
  appears on this page only as ecosystem category context [3].
- **Not** multi-region HA, point-in-time recovery, or synchronous replication.
  S3 support is an **optional, configured** sync path
  ([docs/s3-native.md](../s3-native.md)); it is inert unless you enable it, and
  DuckBrain has no Litestream- or LiteFS-style continuous replication [1][4].
- **Not** production-certified. No uptime, latency, throughput, durability, or
  security certification claim appears here without a linked measurement or
  operational evidence artifact. See the [performance baseline](../../scripts/perf/baseline.json) — read latency (p50/p95 at limit=10 and 100), write throughput (buffered + fsync) and restore throughput (files/s + bytes/s) for the small, medium and large fixture size classes — for measured results and limitations.

## Source notes

External comparisons on this page carry one of three labels. Nothing below is a
DuckBrain dependency or lineage claim.

- **Primary evidence** — an official project source directly supports a factual
  statement about _that_ project.
- **Analogy** — a category comparison that orients the reader; it does not imply
  code reuse, API parity, or architecture inheritance.
- **Precedent** — an independently built example showing that an embedded-database
  deployment pattern exists.

|  ID | Label                                                                | Source                                                           | Access date | Permitted use                                                                                                                          |
| --: | -------------------------------------------------------------------- | ---------------------------------------------------------------- | ----------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| [1] | Precedent                                                            | How it works — Litestream, <https://litestream.io/how-it-works/> | 2026-09-11  | Ecosystem precedent: continuous replication of an embedded database to object storage. Not a DuckBrain dependency or implementation.   |
| [2] | Primary evidence (PostgREST boundary); Analogy (resource derivation) | PostgREST Documentation, <https://postgrest.org/>                | 2026-09-11  | Establishes that PostgREST serves **PostgreSQL** as a REST API. It does **not** run on SQLite or DuckDB.                               |
| [3] | Primary evidence (SQLite category)                                   | About SQLite, <https://sqlite.org/about.html>                    | 2026-09-11  | Category context only: SQLite is an embedded SQL database engine. DuckBrain is not SQLite.                                             |
| [4] | Precedent                                                            | LiteFS — Distributed SQLite, <https://fly.io/docs/litefs/>       | 2026-09-11  | Ecosystem precedent: a distributed filesystem built for SQLite replication. Not evidence of DuckBrain replication, HA, or shared code. |
| [5] | Primary evidence (DuckDB category)                                   | DuckDB, <https://duckdb.org/>                                    | 2026-09-11  | Category context for DuckDB as an analytical, in-process database; runtime integration claims here cite this repository instead.       |
| [6] | Primary evidence (comparison boundary)                               | Supabase Docs, <https://supabase.com/docs/>                      | 2026-09-11  | Supports contrast with a broader backend platform; it supports contrast, not parity.                                                   |

All URLs above were opened and returned HTTP 200 on the access date shown.

**Permitted relationship sentence.** DuckBrain borrows the _orientation_ of
database-derived APIs from projects such as PostgREST [2], while its git-native
namespace history is its own source-supported design; SQLite replication tools
such as Litestream [1] and LiteFS [4] are ecosystem precedents, not DuckBrain
dependencies or lineage.

Repository-evidence citations in this page use the `path/to/file.ts#Symbol` form
(named functions, constants, route literals, and test suites — never line
numbers) so they survive code movement; `pnpm docs:check` resolves every one of
them against the file it names and fails on a citation whose symbol is gone.
The `docs/specs/*` contracts and `AGENTS.md` are primary sources for DuckBrain's
own behavior and are re-checked whenever this page changes.

## Rejected phrasings

Terms such as “Supabase-inspired”, “serverless”, “zero-ops”, “multi-tenant”, and
“production-ready” are rejected by default, as is any phrasing that asserts
PostgREST grammar or protocol compatibility: each would require direct, current,
linked evidence, and none is available today. Report a page that uses one as an
issue, with the line, and this matrix gets re-checked.
