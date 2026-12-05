---
name: duckbrain-usage
description: >-
  How to USE DuckBrain — the git-backed agent memory system in this repo — as a
  real user: entry points, run commands, the working API/MCP/CLI recipes,
  and the pitfalls that will bite you (?q= semantic search is safe now but
  ranks with a 0.25 score floor, MCP remember needs embedding_text + attributes,
  forget takes a UUID, delete_namespace needs {name, confirm:true}, sticky
  active namespace — remember/recall echo it now, compaction stats/status
  still instance-blind, namespace resolution is explicit param >
  DUCKBRAIN_NAMESPACE > config `defaultNamespace` > 'default' on all three
  write surfaces (HTTP included, since DF-0926-04), CLI `forget`
  hardcodes namespace 'default' so it fails for every other namespace — use
  MCP forget; as-of time travel verified on all three surfaces 2026-09-24 but
  ABSENT from the stale origin/main, whose server silently answers ?as_of=
  with current-state; Web UI is DOA on hardened deployments — hardcodes ns
  'default' + sends zero credentials, DF-0924-05; CLI recall --prefix is
  IGNORED and returns the whole namespace — scope reads with REST ?prefix=
  or MCP keyPrefix; use --flag=value, space-form flags are dropped;
  list-keys hides leaves past depth 3; valid_until is a TOP-LEVEL field, not
  an attribute). Load this
  before integrating DuckBrain into anything or answering "does DuckBrain work?".
version: 1.15.0
category: software-development
---

# DuckBrain Usage — for agents and integrators

DuckBrain gives AI agents persistent, queryable, version-controlled memory.
Append-only JSONL per namespace + DuckDB query layer + per-namespace git repos
+ optional embeddings (vector search). Interfaces: **MCP server (stdio/HTTP),
REST API, CLI, Web UI**.

## Entry points

| Surface | How to start | Notes |
|---|---|---|
| HTTP daemon | `node bin/duckbrain.js http --port 3000 --auth=apikey` | REST on `/api/*`, MCP on `POST /mcp`; `--unix-socket` also supported; auth REQUIRED on hardened deployments — every request sends `-H 'X-API-Key: <token>'` (401 without it); mint tokens with `duckbrain token --namespace=<ns>` |
| MCP stdio | `node bin/duckbrain.js stdio` | for Claude/Cursor-style clients |
| CLI | `node bin/duckbrain.js <cmd>` | remember, recall, search, search-index, query, token, list-keys, forget (⚠ broken outside the 'default' ns — see pitfall #14), namespace(s), squash, embeddings, status, s3, consolidate, config, servers, pull, push, remote (multi-host sync verbs — see [docs/guide/getting-started.md "Multi-host git sync CLI"](../../docs/guide/getting-started.md)) |
| Config | `duckbrain.config.json` | `defaultNamespace`, `namespaceMappings`, `embedding`, `gitBatching` |
| Env override | `DUCKBRAIN_NAMESPACE=<ns>` | the per-agent active namespace; wins over the config's `defaultNamespace`, loses to an explicit param, never persisted (DF-0926-04) |
| Env override | `DUCKBRAIN_NAMESPACES_PATH=/path` | point a scratch instance at isolated data (never touch real namespaces for tests) |
| Env override | `DUCKBRAIN_CONFIG_PATH=/path` | redirect the config FILE location (GAP-022); env overrides are never persisted back into the file |

## The right way (verified 2026-08-16/17)

```bash
# 1. CREATE the namespace first — this is what git-inits it (versioning!)
curl -X POST http://127.0.0.1:3000/api/namespaces -H 'Content-Type: application/json' -H 'X-API-Key: <token>' \
  -d '{"name":"my-project"}'

# 2. Write — domain MUST be one of: person|event|concept|message|config|raw_note
curl -X POST "http://127.0.0.1:3000/api/memories?namespace=my-project" \
  -H 'Content-Type: application/json' -H 'X-API-Key: <token>' \
  -d '{"key":"/projects/myapp/db","domain":"concept","content":"PostgreSQL + PgBouncer","attributes":{"confidence":"high"}}'

# 3. Read — exact key, prefix list, key tree, semantic search
curl -H 'X-API-Key: <token>' "http://127.0.0.1:3000/api/memories/key/projects/myapp/db?namespace=my-project"
curl -H 'X-API-Key: <token>' "http://127.0.0.1:3000/api/memories?namespace=my-project&prefix=/projects/&limit=50"
curl -H 'X-API-Key: <token>' "http://127.0.0.1:3000/api/keys?namespace=my-project"
curl -H 'X-API-Key: <token>' "http://127.0.0.1:3000/api/memories?namespace=my-project&q=postgres"   # semantic; items carry .score

# 4. MCP-over-HTTP — the Accept header is REQUIRED or tools/list returns empty
curl -X POST http://127.0.0.1:3000/mcp -H 'Content-Type: application/json' \
  -H 'Accept: application/json, text/event-stream' -H 'X-API-Key: <token>' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
# remember/recall via tools/call; remember REQUIRES "attributes": {} AND the
# content field is "embedding_text" (NOT "content") — see pitfall #1
```

## Legacy HTTP compatibility routes

`GET /api/search` is a legacy 301 alias, but its current redirect implementation only reads `q` and redirects to `/api/memories?q=`. Do not use it for keyword search with `contains=` or for a namespaced request until DF-2026-21 is fixed; use `GET /api/memories?q=<term>&namespace=<ns>` directly. The same compatibility surface should preserve the query parameters and namespace when repaired.

## Authentication

Hardened deployments run the daemon with `--auth=apikey`; then EVERY request
above must carry `-H 'X-API-Key: <token>'` — omitting it returns **401**.
Credentials live in `~/.duckbrain/auth.json` as an `apiKeys` array of
`{key, name, namespaces?}` objects. Mint a scoped token with
`duckbrain token --namespace=<ns>[,<ns>...]`: when `namespaces` is present the
token may ONLY touch those namespaces (**403** otherwise); absent =
unrestricted. With `--auth=apikey` the API stamps the `author` of every memory
write from the token `name` (client-supplied `?author=` is ignored).
Authoritative reference: `docs/guide/configuration.md` (Authentication
Configuration).

**Auth-store override (DB-GAP-043, shipped 2026-08-25):** both `http` and
`token` accept `--auth-file=<path>` (env fallback `DUCKBRAIN_AUTH_FILE`).
The daemon reads users/apiKeys from that file instead of
`~/.duckbrain/auth.json`; `token` writes new tokens there. An explicit
auth-file that is missing or unparseable is a FATAL startup error — never a
silent fallback to the production store. Use this for every scratch/test
daemon so it can never clobber the real auth store (see "Testing your
changes safely").

MCP stdio (`node bin/duckbrain.js stdio`) works with any SDK client
(`@modelcontextprotocol/sdk`); a full working client session (create ns →
remember → recall → semantic recall → forget by UUID → delete ns with
`confirm: true`) is in `docs/dogfood/2026-08-16-integration.md`.

Full transcript, error table, and copy-paste recipes: `docs/dogfood/2026-08-07-integration.md`.

## RETR query surface (shipped 2026-08-18/19)

The CLI beyond remember/recall — verified against `--help` on 2026-08-26:

- **`duckbrain search "<query>"`** — offline full-text keyword search over
  content, key, and attributes. The index refreshes itself when it is missing
  or older than the newest write (bounded + single-flight, DB-GAP-047), so a
  read never needs a manual rebuild first. Hits print a **highlighted snippet**
  (`highlightedSnippet`), not just the raw row. `--limit=<n>` (default 10).
- **`duckbrain search --all-namespaces "<query>"`** (RETR-007) — union of
  keyword hits over every namespace with a rebuilt index; each hit shows its
  source namespace. Namespaces without an index are **skipped with a stderr
  warning** — the union never rebuilds them (only single-namespace reads
  auto-refresh), so run `search-index rebuild` to pull one into the union.
- **`duckbrain search-index <rebuild|status|install-hooks>`** — manage the
  keyword index. `rebuild` is the escape hatch for a namespace the bounded
  auto-build refuses (`DUCKBRAIN_SEARCH_AUTOBUILD_MAX_ROWS`, default 5000).
- **`duckbrain query "SELECT ..." [--namespace=<ns>] [--limit=<n>]`** — read-only
  SQL over a `memories` view (latest record per id, tombstones excluded;
  mutating statements rejected; results auto-capped at 1000 rows). Templates:
  `--template incidents-by-day|per-project-status|cost-series`. ⚠️ The view is
  the RAW latest-record-per-id store — **no validity window is applied**
  (expired `valid_until` / future `valid_from` rows ARE visible via SQL, where
  the recall layer and REST current view hide them). Validity filtering is a
  recall-layer feature; see `--historical` below.
- **`duckbrain token`** — `--name=<name>` (author identity), `--namespace=<ns>`
  grants, `--auth-file=<path>` override (DB-GAP-043).
- **`duckbrain recall --historical`** (RETR-011) — include ALL rows regardless
  of validity window. Default = current view only. Paired with
  `valid_from`/`valid_until` on writes — these are **TOP-LEVEL record
  fields**: set them beside `key`/`content` in the write body, never inside
  `attributes` (a window nested in `attributes` is inert — the fact stays
  "current" forever). A memory written with a validity
  window is hidden from the current view before `valid_from` or after
  `valid_until`; `--historical` shows it. `--as-of=<ref>` reads the namespace
  as of a git ref or ISO date (see the as-of section below — verified
  end-to-end 2026-09-24).
- **`duckbrain recall --attr=<name>=<value>`** (repeatable) — filter rows by
  attribute, e.g. `--attr=domain=config --attr=tick=403`.

### As-of time travel (verified end-to-end 2026-09-24, all three surfaces)

Read the namespace state **at a git ref or instant** — ref forms: full/short
commit SHA, branch, tag, or ISO-8601 date/datetime (date-only = that day's
end-of-day UTC bound; datetime = second-level precision). Works on HTTP
(`?as_of=`), CLI (`recall --as-of=<ref>`; space form `--as-of <ref>` also
parses), and MCP (`recall` argument `asOf` — implemented and verified, but
un-raw-documented in docs/api/mcp-tools.md as of this date; DF-0924-03).

```bash
# HTTP — tag, short SHA, date all resolve
curl "http://127.0.0.1:3000/api/memories?namespace=<ns>&as_of=v1-point"
curl "http://127.0.0.1:3000/api/memories?namespace=<ns>&as_of=2026-09-24T10:04:41Z"
# CLI
node bin/duckbrain.js recall --namespace=<ns> --as-of=v1-point
# MCP-over-HTTP (works today)
tools/call recall {"namespace":"<ns>","asOf":"v1-point"}
```

Verified semantics (dogfood 2026-09-24, scratch daemon): commit/tag/branch/
date/instant all resolve correctly; instant precision is genuine (a probe
between two commits 20s apart returned exactly the pre-commit-2 state);
`as_of` before the first commit → clean 400 `No commit found at or before`;
unknown ref → clean 400; worktree untouched (true no-checkout); the
**forget-then-time-travel recovery** works: DELETE a memory, then
`as_of=<pre-forget commit>` returns the deleted row. `as_of` combined with
`q=`/`contains=` is rejected — currently with a 500 (DF-0924-04), treat any
5xx there as client error and fix your query. Cost: ~30ms warm as-of vs ~6ms
current on a small namespace — no reason to avoid it.

⚠️ **Availability warning (DF-0924-02):** as-of exists only on current HEAD —
origin/main is months stale and its server answers `?as_of=` with **200 +
current-state** (silently wrong) instead of an error. Verify your daemon has
`src/git/asof.ts` (or that `as_of=<date-before-first-commit>` returns 400)
before trusting any as-of answer.

## Namespace deletion lifecycle (shipped 2026-09-22, e3a9852 — verified live 2026-09-23)

Two DIFFERENT operations — never conflate them. One-line CLI semantics:

```
duckbrain namespace delete-disk <ns> --force --requested-by=<who> [--reason=<why>]   # local dir+mapping+manifest gone; S3 KEPT; audited; refuses mid-push
duckbrain namespace clear-s3 <ns> --dry-run | --yes --requested-by=<who> --reason=<why>  # S3 objects DESTROYED; disk untouched; dry-run default
duckbrain s3 ghosts [--sweep --yes --requested-by=<who>]   # list/prune manifests+mappings whose ns dir is gone
```

- **`duckbrain namespace delete-disk <ns> --force [--requested-by=<who>] [--reason=<why>]`**
  removes the LOCAL namespace (dir + config mapping + the per-ns S3 sync
  manifest `<namespaces>/.s3state/<ns>.json`) and STOPS scheduled pushes. S3
  objects are KEPT and retrievable (pull / git clone). Requires --force;
  refuses while a push is in flight (live sync lock or git-remote-s3 helper);
  active-namespace guard; writes one who/why JSONL line to
  `<namespaces>/.s3state/lifecycle.log`. Legacy alias:
  `namespace delete <ns> --force --purge` = same code path. NOTE: plain
  `namespace delete` now means DISK-ONLY — old scripts expecting purge
  semantics must move to `clear-s3`.
- **`duckbrain s3 clear <ns> --dry-run` / `--yes --requested-by=<who> --reason=<why>`**
  (also `duckbrain namespace clear-s3 <ns>`) DESTROYS the namespace's remote
  S3 objects. Never touches disk; dry-run lists what would go; refuses
  without --yes; audited.
- **`duckbrain s3 ghosts [--sweep --yes --requested-by=<who>]`** — detects
  manifests/mappings whose namespace dir is gone (ghost-push class); sweep
  prunes them, S3 untouched. (Known wart: sweep logs TWO audit lines.)

CAVEATS (live-proven 2026-09-23, rows DF-0923-01/02): the in-flight-push
guard and the lifecycle audit are CLI-only. REST
`DELETE /api/namespaces/:name` (body `{"confirm":true}`) and MCP
`delete_namespace {name, confirm:true}` use the shared core WITHOUT the push
guard and WITHOUT audit — avoid those two surfaces while a push may be in
flight; use the CLI delete-disk for operator deletions.

## Daily consolidation (`duckbrain consolidate`, CONSOLIDATE-001)

Cross-namespace daily pass — verified against `consolidate --help` and a
live dry run:

- **`duckbrain consolidate [--date=YYYY-MM-DD]`** — scans the target UTC
  day's JSONL deltas across every namespace under `namespaces/` (only the
  target month's partition is read per namespace), dedupes repeated content
  (content-hash of `embedding_text`), and prints per-namespace
  `rows | unique | duplicates` stats plus capped `HH:MM author: text`
  previews, then a digest block. `--date` defaults to **yesterday UTC**;
  an invalid day (`2026-02-30`) exits 1 with a usage line.
- **`--write-digest`** — POST the digest to the DuckBrain HTTP API as a
  memory in namespace `duckbrain` (key
  `/project/duckbrain/digest/<date>`, domain `config`). Requires
  `DUCKBRAIN_API_KEY` — and is ALSO triggered implicitly whenever
  `DUCKBRAIN_API_KEY` is set in the environment. Without it the command is
  read-only: the digest prints under a `# digest (dry-run — …)` line and
  nothing is written.
- **`--digest-content=FILE`** — use FILE's text as the digest content
  instead of the auto-built digest (the cron agent's summarized version).
- **`--help, -h`** — full usage. Environment: `DUCKBRAIN_API_KEY`
  (X-API-Key for the digest write), `DUCKBRAIN_API_URL` (default
  `http://127.0.0.1:3000`).

⚠ Running with `DUCKBRAIN_API_KEY` exported flips the command into write
mode even without `--write-digest` — unset it when you want a dry run.

Real dry run in this repo (empty store — 0 namespaces with deltas):

```bash
$ env -u DUCKBRAIN_API_KEY node bin/duckbrain.js consolidate
# duckbrain consolidate 2026-09-19 (UTC): 0 namespace(s) with deltas, 0 delta rows (0 unique, 0 duplicates)
# digest (dry-run — set DUCKBRAIN_API_KEY or pass --write-digest to post):
# duckbrain consolidate digest 2026-09-19 (UTC)
namespaces scanned: 0
total delta rows: 0 (0 unique, 0 duplicates)
```

## Realtime change feed (SUPA-5)

Subscribe to **committed** changes for one namespace via SSE — `GET
/api/ns/<ns>/changes`. A change appears only after its namespace git commit
lands (pending writes are never published), events are `duckbrain.change.v1`
with an opaque `dbch1.<…>` cursor (also the SSE `id`), and a
`duckbrain.ready.v1` frame (no `id`) opens every stream. Heartbeat comment
every 15 s. SSE-only in v1 — the legacy `/api/events/:namespace` route is a
different, unversioned contract with no resume; do not confuse them.

```bash
# 1. The namespace MUST already exist (404 otherwise) — create it if needed
#    (see "The right way" above), then subscribe:
curl -N "http://127.0.0.1:3000/api/ns/my-project/changes" -H 'X-API-Key: <token>'

# 2. Optional filters: tables (comma list, all readable tables if omitted),
#    ops (subset of insert,update,delete)
curl -N "http://127.0.0.1:3000/api/ns/my-project/changes?tables=memories&ops=insert,update" \
  -H 'X-API-Key: <token>'

# 3. Persist the last `id:` line verbatim, then RESUME strictly after it
#    (?cursor=… or the SSE-standard Last-Event-ID header — equivalent):
curl -N "http://127.0.0.1:3000/api/ns/my-project/changes?cursor=dbch1.<stored>" \
  -H 'X-API-Key: <token>'

# 4. Cursor expired (pruned / >7-day / >10k-event window) → HTTP 410
#    CHANGE_CURSOR_GONE. Reconnecting alone does NOT recover: resync =
#    reconnect WITHOUT a cursor (live-only from now) + fresh snapshot from
#    GET /api/memories?namespace=<ns> + reconcile by declared key.
```

Guarantees: committed-only, ordered within the namespace subscription,
**at-least-once** — dedupe by `cursor` (or `position.commit`+`ordinal`) and
apply rows idempotently by declared key; no exactly-once promise. A subscriber
that stops reading is overflow-disconnected alone (`duckbrain.overflow.v1` + last
cursor); a revoked grant ends the stream (`duckbrain.revoked.v1`). Full wire
schema, error table, and grammar: see
[Realtime Change Feed (SUPA-5)](../../docs/api/http-api.md#realtime-change-feed-supa-5).

### Live-verified feed semantics (dogfood run 10, 2026-09-25)

Verified end-to-end on a scratch daemon (isolation trio, :3799): committed-only
delivery (10 writes → 0 events → 10 events when the 30s debounce commit
lands); cursor resume strictly-after (reconnect with ordinal-1 cursor →
exactly ordinal 2); Last-Event-ID ≡ ?cursor; **daemon restart does not break
resume** (cursor replayed correctly after kill+relaunch — no secret state);
ordinals contiguous 1..N per commit across 7 commits / 241 events; malformed
cursor → 400 INVALID_CURSOR, impossible ordinal → 400, commit gone →
**410 CHANGE_CURSOR_GONE** with resync guidance, cursor cross-namespace → 400,
unknown tables/ops token → 400 INVALID_SUBSCRIPTION, no key → 401, ungranted
namespace → 403; deletes arrive as op=delete with a full tombstone row image
and `key:{id}` — never `row:null`; cursor = `dbch1.<base64url({v,ns,commit,ordinal})>`,
unsigned and hand-decodable.

⚠️ **Two defects found that run — read before building on the feed:**

19. **Replay ignores the `ops=` filter (DF-0925-01, P1).** Live `?ops=insert`
    filtered correctly (1 insert delivered, 0 deletes) while an insert+delete
    committed in one window. The SAME subscription reconnected with a cursor
    replayed all 242 events (241 inserts + the delete). Until fixed: a
    reconnected stream is effectively UNFILTERED — resubscribe without a
    cursor and resnapshot via `GET /api/memories`, or filter client-side.
20. **Data/audit split-commit (DF-0925-02, P1).** Under write bursts a row's
    data line can land in commit N while its audit (change) record lands in
    commit N+1 (+30s): the write is acked 201 and committed, but subscribers
    see no event for it for up to 30s, and commit N permanently holds a data
    row with no accepted audit record at that ref. Root cause: `asyncCommit`
    (src/git/autocommit.ts:194) is not fenced by the namespace writer lock.
    Consumers must tolerate a ≤30s committed-but-unpublished window and dedupe
    by `key.id` (an event may arrive long after the row became readable).

Also: the write→event latency is the `gitBatching.maxSeconds` debounce
(default 30s), BY DESIGN (committed-only trade) — don't file it as a bug.
`token --auth-file` refuses to CREATE a store (DF-0925-06): bootstrap with
`echo '{"apiKeys":[]}' > <path>` before the first mint.

## S3 storage tier (verified end-to-end 2026-09-25, run 11)

Two independent paths — know which one you mean:

1. **Manifest/JSONL sync** (`s3.enabled` + `pushOnCommit: true` in config →
   restart daemon): every namespace commit auto-PUTs JSONL partitions +
   `manifest.json` + `_audit/current.jsonl` to `s3://<bucket>/<prefix>/<ns>/`
   within ~30s (debounce) + `intervalSec`. Delta-only, byte-exact. This is
   what `s3 query` reads.
2. **Git-mirror autopush** (AUTOPUSH-001): pushes the namespace GIT repo to
   the `s3daily` remote per commit. ONE-TIME setup per namespace — nothing
   creates this remote for you, and without it the git half silently does
   nothing (DF-0925-08; documented in README + docs/s3-native.md + here):

   ```bash
   cd <namespacesPath>/<ns>       # default namespacesPath: ./namespaces
   git remote add s3daily s3://duckbrain/current/git/<ns>
   git remote get-url s3daily     # verify: prints the s3:// remote URL
   ```

   `git remote add` failing with `remote s3daily already exists` means the
   namespace is already wired. A namespace whose `git remote` output lacks
   `s3daily` is not mirrored — its S3 prefix shows JSONL/manifest objects but
   no git bundles.

```bash
# query the bucket WITHOUT restoring (httpfs; Hetzner needs forcePathStyle)
duckbrain s3 query "SELECT key, domain FROM read_json_auto('s3://<bucket>/<prefix>/<ns>/concept/2026-09/current.jsonl')"
# 3.6–3.9s wall including node+DuckDB boot. Works on Hetzner/R2/MinIO/AWS.

# second host: SHARED MEMORY (data-only — NOT full DR, see pitfall 21)
duckbrain namespace create <ns>      # REQUIRED before first pull
duckbrain s3 sync <ns> pull          # downloaded=6 files
# writes on the second host need pushOnCommit:true (config) or manual:
duckbrain s3 sync <ns> push          # uploaded=2 skipped=4 style output
# a RUNNING daemon on either host serves pulled rows with NO restart.
```

Safety: `duckbrain s3 clear <ns> --dry-run | --yes --requested-by=<who>
--reason=<why>` destroys ONLY the namespace's remote objects; `s3 ghosts`
lists sync state outliving its namespace dir (read-only without --sweep).
Credentials stay in AWS env/profile, never config. `AWS_ENDPOINT_URL_S3` is
the one env var that overrides the endpoint on BOTH sync and push paths.

## Pitfalls that WILL bite you (verified live 2026-08-16/17 against source + scratch daemon)

1. **MCP `remember` content field is `embedding_text`, NOT `content`**
   (REST uses `content` — same field, two names). Passing `content:` fails with
   `-32602 ... expected string, received undefined at embedding_text`.
   `attributes` is required (`{}` ok) — omitting it gives
   `-32602 expected record, received undefined at attributes`.
   `forget` takes the memory **UUID** (from recall), not the key —
   `{"id":"<uuid>","namespace":"..."}` tombstones the memory.
   `delete_namespace` takes **`name`** (not `namespace`) plus `confirm: true`
   and DOES delete files + git repo (DOGFOOD-004 fixed).
2. **REST `?q=` / MCP `query=` semantic search is SAFE now (DOGFOOD-010
   fixed)** — the old crash (`duckdb::InvalidInputException "Map keys must be
   unique."` → SIGABRT) is gone: reads use an explicit all-VARCHAR `read_json`
   schema + `ignore_errors`, so duplicate keys in real-world JSONL can no
   longer abort the daemon. A scratch-daemon `?q=` battery returned 200 /
   clean errors and never aborted. If `?q=` errors, the message is an
   embedding-provider problem (model unloaded / not pulled), not a crash.
3. **Semantic search RANKS with a score floor, it does not hard-filter
   (DOGFOOD-011 fixed):** results carry `score` (`items[].score` on REST,
   `score` per hit in MCP recall), and candidates below `DEFAULT_MIN_SCORE`
   (0.25, `>=` inclusive) are dropped; `DUCKBRAIN_SEARCH_MIN_SCORE` env
   overrides it, `0` disables filtering. With some embedding models (e.g.
   ollama nomic-embed-text) unrelated text can still score 0.36–0.38, so a
   garbage query can return hits on small namespaces — treat scores as the
   ranking signal, don't assume 0 hits for nonsense.
4. **Active namespace is sticky ACROSS processes.** A `switch_namespace` in one
   stdio session redirects later separate sessions' namespace-less writes —
   it persists `defaultNamespace` into `duckbrain.config.json`, so every
   later process resolves omitted-namespace calls to the switched namespace.
   **FIXED in DOGFOOD-017: remember/recall responses now echo the namespace
   actually used, and remember adds a `warning` when the write lands outside
   the `'default'` namespace.** Still ALWAYS pass `namespace` explicitly to
   every write/read if the destination matters — the echo is a guardrail,
   not a replacement for intent.
5. **`server_http_start` WORKS now (DOGFOOD-013 fixed)** — projectRoot is
   derived from the module path (bounded walk-up for `bin/duckbrain.js`)
   instead of `cwd/..`, and child stderr is captured and surfaced, so failures
   report the real error. Start HTTP daemons yourself anyway for
   production use; the tool is for on-demand scratch servers.
6. **`get_compaction_stats` always returns zeros** in any configured deployment
   (DOGFOOD-014, open) — it hardcodes the legacy `cwd/.duckbrain/namespaces/default`
   instead of the active namespace. Don't trust its numbers.
7. **`server_status` is instance-blind (DOGFOOD-015, open)** — it reports the
   default port 3000 + a shared pidfile path, so a scratch-config process
   describes the LIVE daemon. Not "my instance" status.
8. **Semantic recall on a cold cache is slow/fragile** — first query embeds up
   to 50 candidates on the fly (LM Studio timeout aborts at ~10s when the model
   is cold). Run `duckbrain embeddings rebuild --namespace=<ns>` first; warm
   semantic recall then takes ~1.5–4s and returns `score` per hit. DOGFOOD-002
   fix verified: failures now surface as `isError=true` / HTTP 500 with detail
   (provider fallback: auto tries lmstudio → ollama → … on embed failure).
9. **CLI `remember --content=` WORKS now** (DOGFOOD-003 fixed): content is
   persisted as `embedding_text` and recalled correctly. `list-keys` prints a
   readable tree (DOGFOOD-009 fixed).
10. **Default namespace: HTTP and CLI resolve it DIFFERENTLY.** The CLI
    (`--namespace` omitted) uses `defaultNamespace` from the config — NOT
    `'default'`. The **HTTP API** (`?namespace=` omitted) uses the literal
    **`'default'`** namespace (README: "Namespace-scoped routes default to
    `default` when `?namespace=` is omitted") — regardless of config
    `defaultNamespace` (verified live 2026-08-26: no-ns `/api/memories`
    returned `default` data while config `defaultNamespace` was
    `my-project`). An agent omitting `?namespace=` on HTTP reads/
    writes the real `'default'` namespace while believing it uses the config
    default — ALWAYS pass `namespace` explicitly on HTTP.
11. **Domain enum** — `person|event|concept|message|config|raw_note` everywhere.
12. **Temp-file hygiene** — every daemon spawn/crash leaves
    `/tmp/duckbrain-<pid>-*.db` files (DOGFOOD-016, open); they accumulate.
    Harmless but untidy.
13. **All-embedding-providers-down degraded state (recurred 3+× Aug 21-23):**
    `/health` shows `embedding.healthy:false` for lmstudio ("No models
    loaded"), ollama ("model not in /api/tags"), openai ("missing
    DUCKBRAIN_EMBEDDING_API_KEY"). Writes + exact/prefix recall keep working
    (JSONL path); only VSS/semantic recall misses new entries. Recovery is
    HOST-side: `lms load` the configured model in LM Studio (it does not
    auto-reload after host reboot/daemon restart), `ollama pull <model>`, and
    export DUCKBRAIN_EMBEDDING_API_KEY before daemon start. Verify with
    `curl -s localhost:3000/health` until `healthy:true`.
    **GAP-030 (shipped, verified 09-04):** degraded `/health` now returns HTTP
    **503** (200 only when healthy), so code-level monitors can watch the
    status code. The probes are 30s-TTL cached — give a state change ~30s to
    show up. In the degraded window writes still 201 and semantic `?q=` still
    returns results (RETR-002 fusion falls back to the keyword/BM25 leg;
    those scores are keyword ranks, NOT cosine similarities — don't compare
    them to healthy-mode scores). Cold-boot race: for the first seconds
    `keys_error` can read `Namespace 'undefined' does not exist`, then
    self-clears; harmless but ugly.
14. **CLI `forget` outside 'default' namespaces — FIXED (verified live
    09-19):** the hardcoded `namespace:"default"` was replaced by
    `flags.namespace || getDefaultNamespace()` in `forgetCommand`
    (src/cli/human.ts); `duckbrain forget <id> --namespace=<ns>` now
    tombstones in the right namespace.
15. **Fresh clone boot (re-verified 09-19, DF-0919-01/02 open):** two breakers
    now stand between a fresh user and a running daemon. (a) On an empty
    store, `pnpm install --frozen-lockfile` RC=0 but leaves express (and ~30
    others) unlinked -> boot dies with `Cannot find module 'express'`;
    `pnpm add express@5.2.1` relinks and the daemon then boots. (b)
    `pnpm build` fails: `packages/ui/tsconfig.json:18` still has `baseUrl`,
    removed in TypeScript 7 (TS5102); the backend runs from src via tsx, so
    skip the UI build. Also README says pnpm 11+ but corepack installs 12.4.2,
    and bare `corepack enable pnpm` needs sudo — use
    `corepack enable pnpm --install-directory ~/.local/bin` (DF-0919-03).
    The daemon is otherwise fully functional fresh: quickstart passes, but
    expect `/health` 503 while lmstudio+ollama are healthy because the
    keyless openai provider counts as unhealthy (DF-0919-04).
16. **The Web UI cannot complete a real task as shipped (verified 09-24,
    DF-0924-05..08):** it hardcodes namespace `default` (ui-store.js:23),
    sends no credentials at all (api-client.js has no auth header and there
    is no token input), and every panel 404s/401s forever behind permanent
    "Loading..." skeletons. Do not demo the UI against an auth=apikey
    daemon or a non-default namespace — it will look broken because it is.
    The API underneath those panels works (verified same-run over REST).
17. **`--auth-file` relocates the store AND implies apikey (DF-0924-07, then
    REVIEW-DUCKBRAIN-006):** a daemon started with `--auth-file=<store>` but
    WITHOUT `--auth=apikey` enforces apikey anyway (keyless requests 401) and
    logs an auto-enable banner. Since REVIEW-DUCKBRAIN-006 the CLI default is
    `apikey` outright: a fresh `duckbrain http` with no `--auth` rejects
    unauthenticated reads and writes. `--auth=none` is the explicit unsafe
    opt-out (the daemon warns). Always pass `--auth=apikey` on scratch daemons
    that handle anything sensitive.
18. **GET /api/namespaces and /switch see only config namespaceMappings
    (DF-0924-06):** a namespace that exists on disk (created by direct
    writes) is invisible to the list and returns 404 from switch — while
    writes to the same name succeed. On a fresh install the list shows a
    phantom `default` with `directoryMissing:true`. Trust the write path's
    answer over the list.
21. **S3 pull is NOT a DR restore (DF-0925-07, P1).** On a fresh machine
    `s3 sync <ns> pull` errors "Namespace not found" and
    `s3 sync all pull` exits 0 with "0 namespaces, 0 files transferred" —
    silent no-op, not a restore. Pull enumerates LOCAL namespaces only; you
    must `duckbrain namespace create <ns>` first (undocumented), and even
    then the namespace git history does NOT come back (data-only restore).
    Treat any pull reporting 0 restored against a non-empty prefix as a
    failure. Verified against a real Hetzner bucket 2026-09-25.
22. **The `s3daily` git-mirror remote is never wired for new namespaces
    (DF-0925-08).** Autopush's git-half needs
    `git remote add s3daily s3://duckbrain/current/git/<ns>` per namespace;
    nothing CREATES it, so an unwired namespace's git history never reaches S3
    (its JSONL manifest tier keeps syncing — that half is independent). Now
    documented in README.md (Native S3 flow), docs/s3-native.md (required
    one-time setup + activation checklist step 3) and the S3 section above;
    the remote is per-namespace state, so wiring is still a manual ops step —
    verify with `git -C <namespacesPath>/<ns> remote get-url s3daily`.
23. **The examples/ tree is stale against the real API (DF-0926-01..05,
    verified 2026-09-26).** `pnpm start -- <cmd>` fails (`Unknown command: --`
    — use `node bin/duckbrain.js <cmd>`); `client.js` is ESM in a CJS repo
    (run it as `.mjs`); the example POST/remember payload needs
    `domain` (enum: person/event/concept/message/config/raw_note),
    string `content`, and (MCP) `embedding_text` — the example sends none of
    those; key paths must start with `/` (and key-format validation currently
    500s, DF-0926-06); `custom-storage` documents a `--verify-config` flag and
    `--config=<file>` that do not exist. Follow
    `docs/api/http-api.md` + the server's own 400 messages, not the examples.
24. **`?key=` and `?query=` on GET /api/memories are silently ignored
    (DF-0926-02).** They are not in the documented query table, yet the
    endpoint 200s and returns the UNFILTERED list — a client that thinks it
    queried one key gets every memory. Use `GET /api/memories/key/:key`
    (single key), `?contains=` (keyword), `?q=` (semantic), or `?prefix=`.
25. **`?contains=` keyword search misses common terms (DF-0926-03).** On a
    2-row namespace, `contains=zebra` hit but `Hello`/`from`/`different`
    — all verbatim in stored content — returned 0, stable across an index
    rebuild (rowCount 2) and the commit debounce. Cross-check any
    "not found" against `?q=` (its keyword fallback DID match "hello") or the
    raw JSONL before trusting a negative.
26. **`DUCKBRAIN_NAMESPACE` IS honored (fixed in DF-0926-04); there is NO
    data-dir env knob (DF-1003-01: purged from the docs 2026-10-04 —
    it was PID-file-only and never the memory store).** The namespace env var had ZERO readers in `src/` while
    the mcp-client example and the config blocks in
    `docs/guide/ai-configure.md` recommended it — every agent so configured
    silently shared namespace `default`. It is now read by the config layer
    (`applyEnvOverrides`), so the resolved order is **explicit param
    (`--namespace=`, `?namespace=`, the `remember` tool's `namespace` arg) >
    `DUCKBRAIN_NAMESPACE` > config `defaultNamespace` > `default`** on all three
    write surfaces. It is a RUNTIME override and is never written back into
    `duckbrain.config.json` (GAP-007 invariant), which makes it the right knob
    on a shared box: a sibling's `switch_namespace` (which DOES persist into the
    config, see pitfall 4) cannot move an env-pinned agent. For memory storage
    isolation use `DUCKBRAIN_NAMESPACES_PATH` (namespaces dir, runtime-only,
    never persisted) or `DUCKBRAIN_HOME_ROOT` (install-root override).
27. **Default port is 3000 and a failed bind still "succeeds" (DF-0926-01).**
    `duckbrain http` without `--port` binds 3000 — the prod daemon's port on
    this box. When the port is taken the boot log prints
    `HTTP server started at http://127.0.0.1:3000`, then `Removed stale
    pidfile`, deletes the LIVE daemon's `/tmp/duckbrain-http-3000.pid`,
    writes its own pid into it, and exits 0 on EADDRINUSE. Always pass an
    explicit scratch `--port`, and check the pidfile after any port-conflict
    boot (prod pid 4066723 had to be restored twice during the 09-26 run).

28. **As-of at prod scale is 7.2s p50 warm (PERF-011).** On the prod daemon
    (`:3000`, default ns, 245k rows) `GET /api/memories?namespace=default&as_of=…`
    takes 7.2–8.2s warm vs 177ms on a 2-memory scratch ns. If an as-of call
    "hangs", it is this, not a dead server — set client timeouts ≥15s and
    prefer `?contains=` (0.46s) when semantic precision is not needed.
29. **Namespace auto-create is invisible on writes (DF-1003-03).** POSTing a
    memory to a namespace that does not exist 201s into `default` (or the
    configured default); the response body does not name the effective
    namespace and the only trace is a server-side WARN. ALWAYS
    `POST /api/namespaces {"name":…}` first (this also git-inits the ns, so
    as-of works), then write.
30. **Scripting as-of? Stamp T1 AFTER the write + after the 30s autocommit
    batch.** The git batching window (`gitBatching.maxSeconds=30`) means a
    commit for a just-written memory does not exist yet; an as_of at/before
    your write instant correctly 400s "No commit found at or before".
    Wait ≥32s after the write before freezing the timestamp you will query.

31. **AUG-096 boot warm-up is default-ON (verify 2026-10-13).** A fresh
    daemon warms EVERY namespace (DuckDB singleton + FTS sidecar rebuild)
    fire-and-forget after listen(); `DUCKBRAIN_WARM_NAMESPACES=0` opts out.
    Verify with `DUCKBRAIN_SEARCH_TIMING=1`: `keyword_ms` ≈130 = warm
    sidecar, ≈3500 = the request paid the inline rebuild. Measured: first
    scoped `?q=` search on fresh boot 5.72s cold → 2.19s warm (prod
    embedding config; residual is provider RTT — batch_supported=false,
    PERF-012). Two traps: (a) a corrupt manifest.json is graded
    `warmed ... idx=rebuilt` at boot — only the API's request-time 500 tells
    the truth (DF-1013-02); (b) the REST `?q=` response carries no
    freshness/rebuild diagnostics at all (DF-1013-03) — stderr is the only
    observable. Benchmarks: `bin/duckbrain.js` prefers a precompiled
    `dist/` — after pulling new commits run `pnpm build:cli` first or you
    bench week-old code.

32. **`remember` CLI requires `--domain=<d>` and won't tell you that
    (DF-2026-1).** Omitting it fails with the valid-value enum only
    (`"person"|"event"|"concept"|"message"|"config"|"raw_note"`) — no flag
    name — and `remember --help` is rejected while `search --help` works.
    Just pass `--domain=concept` (or `raw_note` for scratch). Same class:
    after writing a brand-new token, an immediate `search` can print
    "No memories found" rc=0 for ~1s while the auto-build races your write
    (DF-2026-2) — re-run, or `search-index rebuild --namespace=<ns>` first
    when scripting assert-on-first-search.

33. **CLI option spelling matters: use `--namespace=<name>` for `status`**
   (verified 2026-10-27, DF-2026-9). The equals form resolves the requested
   namespace and configured path. The space form `--namespace <name>` is
   currently misparsed as the boolean value `true` and exits successfully while
   showing the default path. Treat that output as untrusted until fixed; check
   the printed namespace/path before scripting against `status`.

34. **Probing the S3 tier on a scratch box: `rclone serve s3` is a working
   userspace S3 endpoint** (verified 2026-10-16, run 17):
    `rclone serve s3 <root> --addr 127.0.0.1:PORT --auth-key ACC,SECRET`,
    then a scratch config with `s3.enabled+endpoint+forcePathStyle:true` and
    `AWS_ENDPOINT_URL` env — DuckBrain's sync engine runs against it
    unmodified (path-style SigV4). Two traps: (a) inline `:s3,...:`
    connection strings mangle `endpoint=` URIs — use `RCLONE_CONFIG_*` env
    vars instead; (b) check `ss -tln` first — a fleet dashboard can hold your
    planned port, and @aws-sdk reports the foreign HTML as an opaque
    "mismatched tags <meta> and </head>" parse error instead of naming the
    impostor.

35. **`duckbrain search` aborts the process instead of returning hits
   (re-measured 2026-11-14, README-19-R3).** On tip `b5b97b34` the keyword
   verb dies with `rc=134` and `Fatal glibc error: malloc.c:2371
   (sysmalloc): assertion failed` — heap metadata corruption in the native
   `duckdb` binding, not an embeddings problem (`search` is documented as
   pure full-text). Two runs on two namespace roots: 106,435 ms then
   13,006 ms, same abort, no hits printed either time. Do not put `search`
   in a script or agent loop on this build; use `recall --key=` for one key,
   or the HTTP API's `?prefix=` / `?contains=<term>` (which answers 200 on the
   same store). ⚠️ Do NOT fall back to the CLI's `list-keys --prefix=` for
   enumeration — that prefix filter is itself broken on the same build (see
   pitfall 38): it answers with a count and no keys. Same
   native-heap class as README-19 / README-19-R2 (daemon
   `*** stack smashing detected ***`); `src/search/query.ts:403`
   (`keywordSearch`) is the hot path.

36. **The shipped `duckbrain.config.example.json` does not boot
   (re-measured 2026-11-14, README-23).** It ships an *enabled* `s3` block
   whose endpoint is a placeholder, and the config schema rejects it, so
   the daemon exits before serving — even though `README.md:98` calls that
   file the template to copy. Boot from a 3-key config instead:
   `{"defaultNamespace":"default","namespacesPath":"./<dir>","gitBatching":
   {"maxLines":100,"maxSeconds":30,"enabled":true}}`.

37. **CLI `recall --prefix=<p>` returns the WHOLE namespace and says so
   confidently (measured 2026-11-17, QA-DUCKBRAIN-042).** On a 44-memory
   namespace, `duckbrain recall --prefix=/team/roster/ --limit=100` printed
   `Found 44 memories` and listed every prefix; a prefix that cannot exist
   returned 44 too, rc=0, no warning. Same data over REST
   (`?prefix=/team/roster/`) gave 9 items, over MCP (`keyPrefix`) 9. The CLI
   parses the flag and then drops it — its own stderr shows
   `Tool called with input: {…,"mode":"prefix","prefix":"…"}` followed by
   `Validated input: { limit, offset, namespace }` — because the recall tool's
   schema names the filter `keyPrefix` and silently ignores unknown fields.
   **Until fixed: scope reads with REST `?prefix=` or MCP `keyPrefix`; treat
   any CLI `--prefix` result as unfiltered.**
38. **`list-keys` counts keys it does not print, and `--help` runs the
   listing (measured 2026-11-17, QA-DUCKBRAIN-043).**
   `duckbrain list-keys --prefix=/team/roster/` prints `Keys (9 total):` and
   then only the directory nodes `/team/` and `/team/roster/` — the nine
   leaves are withheld by a hard-coded `maxDepth: 3`, there is no
   `--depth`/leaf flag on the CLI, and nothing marks the truncation. Use the
   HTTP `?prefix=` listing (which returns the keys) when you need the leaves.
   `list-keys --help` also executes the listing instead of printing usage
   (same class as `s3 --help`, `token --help`, `http --help`).
39. **CLI flags: the `--flag=value` form works, at least two `--flag value`
   forms are silently dropped (refines QA-DUCKBRAIN-036, measured
   2026-11-17).** `recall --limit 3` validates as `limit: 10` while
   `--limit=3` validates as 3; `list-keys --namespace alpha` misparses to
   `true` (DOGFOOD-027-R2). Always write `--flag=value` in scripts and agent
   prompts; a space-form flag does not error, it is discarded.
40. **The validity window is a TOP-LEVEL record field, not an attribute
   (measured 2026-11-17, DOC-26).** `{"valid_until": "2026-10-01T00:00:00Z",
   …}` at the top level hides the fact from the current view and surfaces it
   under `?historical=true`; the SAME value nested inside `"attributes"`
   is inert and the fact stays "current" forever, with no warning on write.
   The API reference says this; `docs/agentic-memory-roadmap.md` (T-4) now
   states the same top-level shape (corrected by DOC-26).

## HTTP examples quickstart (the working path, 2026-09-26)

Boot a scratch daemon and run the on-ramp flow that actually works (explicit
port, env-isolated store; schema = what the server actually validates):

```bash
mkdir -p /tmp/db-scratch/namespaces
cat > /tmp/db-scratch/cfg.json <<JSON
{"defaultNamespace":"default","authorEmail":"me@example.test",
 "namespacesPath":"/tmp/db-scratch/namespaces"}
JSON
DUCKBRAIN_CONFIG_PATH=/tmp/db-scratch/cfg.json \
DUCKBRAIN_NAMESPACES_PATH=/tmp/db-scratch/namespaces \
node bin/duckbrain.js http --port=3821 --auth=none &

# write (the real schema — domain enum, string content, attributes, embedding_text)
curl -s -X POST localhost:3821/api/memories -H 'Content-Type: application/json' \
  -d '{"key":"/examples/http/test","domain":"concept","content":"Hello!",
       "attributes":{},"embedding_text":"Hello!"}'
# read one key (documented route — NOT ?key=, which is silently ignored)
curl -s localhost:3821/api/memories/key/%2Fexamples%2Fhttp%2Ftest
# search: ?contains= (keyword, offline) or ?q= (semantic; keyword-fallback 200
# without a provider). ?query=/?key= are silently ignored (DF-0926-02).
curl -s 'localhost:3821/api/memories?contains=hello&limit=5'
```

MCP stdio: `node bin/duckbrain.js stdio` with the same DUCKBRAIN_*_PATH envs.
`remember` needs `{key, content, domain, attributes, embedding_text}`;
`switch_namespace` takes `{name}` and persists into duckbrain.config.json;
`forget` takes the memory `id` UUID. N concurrent same-key POSTs are N
independent versions (verified 12/12 distinct ids, 2026-09-26).

## Testing your changes safely

```bash
mkdir -p /tmp/db-test /tmp/db-test-home
# Scratch daemon with ISOLATED auth store (DB-GAP-043): --auth-file redirects
# the auth store, so the scratch daemon can NEVER clobber the production
# ~/.duckbrain/auth.json. Mint the scratch token FIRST — a missing --auth-file
# is created on first mint, parent dirs included (DF-0925-06).
node bin/duckbrain.js token --name=scratch --namespace=dogfood-ns --auth-file=/tmp/db-test-home/auth.json
# Then start the daemon (the store now exists — http still refuses a missing one):
DUCKBRAIN_NAMESPACES_PATH=/tmp/db-test node bin/duckbrain.js http --port 3999 \
  --auth=apikey --auth-file=/tmp/db-test-home/auth.json
# Env alternative: DUCKBRAIN_AUTH_FILE=/tmp/db-test-home/auth.json (both http and token honor it).
# Then point every curl/CLI call at :3999 and /tmp/db-test (with -H 'X-API-Key: <token>' — auth is ON).
# Never write to the live :3000 daemon's
# namespaces — other fleet agents' memories live there (80+ namespaces in production use).
# ⚠️ ALWAYS also set DUCKBRAIN_CONFIG_PATH=/tmp/db-test-config.json (a copy of the repo config):
# create_namespace / namespace registration PERSISTS the mapping into the config file even when
# DUCKBRAIN_NAMESPACES_PATH redirects the data dir (GAP-007 class; proven tick #410 — scratch
# instance leaked a dogfood012 mapping into the repo duckbrain.config.json).
# For semantic-search work, point embeddings at a loaded model, e.g. copy the config to
# /tmp/db-test-config.json with embedding.provider=ollama / model=nomic-embed-text and add
# DUCKBRAIN_CONFIG_PATH=/tmp/db-test-config.json (DUCKBRAIN_NAMESPACES_PATH still isolates data).
```

## Verified against HEAD db695496 (2026-10-27) — HTTP API contract + scratch hygiene

Run on an isolated daemon (`DUCKBRAIN_CONFIG_PATH` → own root, `--auth=apikey` +
scratch `--auth-file`, `DUCKBRAIN_SEARCH_TIMING=1`). Everything below was observed
live; the full transcript is `docs/dogfood/2026-10-27-http-api-contract-and-scratch-collision.md`.

**Verified command recipes**

```bash
# first-touch semantic query pays an inline FTS rebuild, then goes warm (~30x cheaper)
curl -s "http://127.0.0.1:3199/api/memories?namespace=$NS&q=<terms>&debug=search" -H "X-API-Key: $K"
# -> searchDebug.indexRebuilt true on the first call after a boot, false afterwards
# ~1.2s cold in a fresh 200-row namespace, ~0.11s warm (provider RTT dominates)

# memory-as-of (time travel) — needs the namespace's auto-commit to exist first
git -C "$ROOT/namespaces/$NS" log --format='%h %cI %s'   # expect 'chore: auto-commit namespace data'
curl -s "http://127.0.0.1:3199/api/memories?namespace=$NS&as_of=2026-10-27" -H "X-API-Key: $K"
curl -s "http://127.0.0.1:3199/api/memories?namespace=$NS&as_of=$(git -C "$ROOT/namespaces/$NS" rev-parse HEAD)"

# validity window: the CURRENT view hides both expired and not-yet-valid rows
curl -s "http://127.0.0.1:3199/api/memories?namespace=$NS&prefix=/k" -H "X-API-Key: $K"                        # 0 rows
curl -s "http://127.0.0.1:3199/api/memories?namespace=$NS&prefix=/k&historical=true" -H "X-API-Key: $K"       # both rows
```

## @duckbrain/sdk — tarball consumer, verified 2026-11-23

```bash
# build the sdk dist, pack the real tarball (NOT the file: linkage of the example)
npm run sdk:build
cd packages/sdk && npm pack --pack-destination /tmp/df-sdk-<run>
# npm pack packages/sdk from the repo ROOT fails with a bogus git ls-remote
# (ssh://git@github.com/packages/sdk.git) — always pack from inside packages/sdk.
```

```ts
import { DuckBrainApiError, NamespaceClient } from "@duckbrain/sdk";
const c = new NamespaceClient({ baseUrl: "http://127.0.0.1:<port>", namespace: "<ns>" });
await c.declare_table({ path: { table: "notes" }, body: { columns: [...], primary: "id", force: true } });
await c.run_table_transaction({ body: { actions: [{ op: "insert", table: "<any>", row: {...} }] } });
```

- `createMemory` requires **key, domain, content**: a missing field comes back
  as a typed `DuckBrainApiError` 400 naming the missing fields; the README
  Coverage section does not state the contract (DOGFOOD-035).
- Mutating ANY table is generic via `run_table_transaction` ({table, op} per
  action) and declaring too (`declare_table` path param) — but the row-**select**
  ops are fixture-bound (`list_notes`, `list_lane_scores`) and
  `DuckBrainClientBase.call` is `protected`, so a tarball consumer currently
  cannot READ a self-declared non-fixture table without hand-rolled fetch
  (DOGFOOD-034).
- The namespace prefix in the generated spec (`sdk_fixture`) is rewritten by the
  client's `namespace` option (packages/sdk/src/runtime.ts); the table name is not.

**Known rough edges at this HEAD (rows filed, do not re-file)**

* `DELETE /api/memories/<non-uuid>` → **500** `{"error":"Invalid input: Invalid UUID"}` (no
  `code`); `GET`/`PUT` on the same malformed id → 404 NOT_FOUND (DF-2026-5).
* `POST /api/memories` with **no body / no Content-Type** → **500** INTERNAL_ERROR, while
  `{}` → 400 VALIDATION_ERROR and malformed JSON → 400 INVALID_JSON (DF-2026-6). Always
  send a JSON body, even an empty object, unless you are probing the defect on purpose.
* A deleted (tombstoned) version is invisible in *every* list view, including
  `historical=true`, although the reference says the list returns all versions (DF-2026-8).
  Use `git log -p` in the namespace if you must audit a deletion.
* `GET /mcp` answers 405 ("does not offer a GET SSE stream") even though the reference lists
  it; use `POST /mcp` with `Accept: application/json, text/event-stream` (406 without it).

**Scratch hygiene — make the scratch and the port UNIQUE PER RUN.** Two concurrent lanes
picked `/tmp/df-<proj>-<MMDD>` and `~313x` independently on 2026-10-27: one lane's evidence
directory and namespace root were deleted and its bunker agent was collected by the other
(DF-2026-7). Prefer `$HOME/<proj>-tick-<tick-label>/` when `/` is under pressure, draw a port
per run (`--port` 3199-style or a random free port), and put `DUCKBRAIN_CONFIG_PATH` +
`--auth-file` inside it. A scratch daemon whose token you minted stamps
`<token-name>@duckbrain.local`; if a response says `anonymous@duckbrain.local` or a path under
a scratch root you did not create, you are talking to a DIFFERENT lane's daemon — stop and
re-probe before attributing anything.
