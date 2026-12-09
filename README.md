# DuckBrain 🧠🦆

[![Version](https://img.shields.io/badge/version-1.2.0-blue.svg)](https://github.com/wojons/duckbrain)
[![License](https://img.shields.io/badge/license-Apache%202.0-blue.svg)](LICENSE)
[![TypeScript](https://img.shields.io/badge/TypeScript-7.0-blue.svg)](https://www.typescriptlang.org/)
[![DuckDB](https://img.shields.io/badge/DuckDB-v1.4-orange.svg)](https://duckdb.org/)

> A distributed, event-sourced, version-controlled memory system for AI agents. Built on DuckDB + Git.

![DuckBrain Banner](assets/brand/banner/banner.png)

## What is DuckBrain?

DuckBrain provides AI agents with **persistent, queryable, version-controlled memory** — without running a traditional database. Memories are stored as append-only JSONL files, queried via DuckDB (including vector search), and fully versioned by Git.

**Core Value:** Agents can remember and learn across sessions with full history, zero-cost branching, and collaborative sharing — all without database operations.

## Positioning: A git-native data layer for agent memory

> DuckBrain is a git-native, agent-first memory system built on DuckDB, with MCP and HTTP access and namespace-local history; the “Supabase-for-DuckDB” phrase is a roadmap analogy for additive generic REST, declared-schema, and realtime work — and the declared-schema table REST and role/auth layers are merged and verified on `main` (2026-12-03) but are not part of a tagged release yet — not a claim of Supabase compatibility or managed-service parity.

Full positioning — the complete capability matrix, source notes, and as-of walkthrough — lives in **[docs/guide/positioning.md](docs/guide/positioning.md)**. That page is the single owner of the long matrix; this section is the compact version.

### What exists now

| Capability                                                                    | Status                                                         |
| ----------------------------------------------------------------------------- | -------------------------------------------------------------- |
| DuckDB-backed local query/storage runtime (via `node-duckdb`)                 | Available now                                                  |
| Git repository per namespace; namespace files are committed                   | Available now                                                  |
| Read-only as-of recall at a date, commit, branch, or tag — no checkout        | Available now                                                  |
| MCP tools (`remember`, `recall`, `list_keys`, `forget`, `squash`, namespaces) | Available now                                                  |
| HTTP API (`/api/memories`, `/api/keys`, `/api/namespaces`, …)                 | Available now                                                  |
| Optional S3 sync / push-on-commit                                             | Available only where configured (`s3.enabled`, off by default) |

### Why git-native

- **Namespace-local history.** Each namespace is its own git repository: `git init` runs inside the namespace directory and its files are committed (`src/git/autocommit.ts`), so `git log`, `git diff`, `git branch`, and `git tag` work on your memory directly.
- **Time travel without checkout.** `resolveAsOfRef` accepts an ISO-8601 date, commit hash, branch, or tag and reads the namespace's files at that ref (`git show <ref>:<path>`) — read-only, with no worktree mutation (`src/git/asof.ts`; see the [as-of recall walkthrough](docs/guide/positioning.md#git-history-refs-and-what-rollback-means-here)).
- **Inspectable storage.** Memories are append-only JSONL files you can read, copy, and archive while DuckBrain is stopped; DuckDB is the query layer over them, not a locked store.
- **“Rollback” means operator recovery, not an undo API.** An operator can inspect and recover a prior revision through the namespace's git history; there is no undo endpoint, merge UI, or automatic branch lifecycle, and recovery needs that commit to exist locally in the namespace repo.

### Verified on `main` — no tagged release yet

Both layers below are merged on `main` and were re-verified live on 2026-12-03 at
commit `e1e9c12b`. What does not exist yet is a tagged release or a published npm
package — the newest release-readiness pass still records NO CUT
([docs/release-evidence-2026-12-02-2035.md](docs/release-evidence-2026-12-02-2035.md)) —
so installation is from git.

- **Declared-schema generic table REST (SUPA-3 / SUPA-6).** `duckbrain tables declare` writes the persistent registry (`namespaces/<ns>/schema.json`), and the declared table then answers over REST. Verified 2026-12-03 at `e1e9c12b`: declared `widgets (id integer primary key, name varchar)`; `POST /api/ns/dbr002-probe/tables/widgets` returned `201 {"inserted":1}` for two rows; `GET …/tables/widgets` returned both rows; the primary-key filter `GET …/tables/widgets?id=eq.2` returned only `{"id":2,"name":"beta"}`; and the served `GET /api/ns/dbr002-probe/openapi.json` returned OpenAPI 3.1.0 documenting `…/tables/widgets` (get, post, patch, delete) and `…/tables/widgets/{pk}` (put) with parameters `id,name,select,order,limit,offset,count,Range`. Named tests: `src/http/routes/tables-supa3.test.ts` (34 green). Evidence and full transcript: [docs/evidence/declared-tables-live-2026-12-03.md](docs/evidence/declared-tables-live-2026-12-03.md).
- **Role grants, pluggable auth backends, and token lifecycle (DB-SUPA-4).** Implemented in `src/auth/middleware.ts` and `src/auth/roles.ts`; the named suites are green at the same commit — `src/auth/roles.test.ts` (8), `src/auth/token-lifecycle.test.ts` (12), `src/auth/backend-interface.test.ts` (7). Verified at unit/middleware level in that run, not over a live HTTP server with a configured key store.

See [docs/guide/positioning.md](docs/guide/positioning.md) for the full five-status matrix and the evidence bar behind every label.

### What this is not

- Not a clone, drop-in replacement, or API-compatible equivalent of Supabase; no hosted control plane, billing, or managed-service parity.
- Not a PostgREST deployment and not derived from PostgREST code — PostgREST is a REST server for PostgreSQL and does not run on SQLite or DuckDB.
- Not multi-region HA, synchronous replication, or point-in-time recovery: S3 support is an optional, configured sync path, inert unless you enable it.
- Not production-certified: no uptime, latency, or durability claim without a linked measurement. See the [performance baseline](scripts/perf/baseline.json) — measured read latency (p50/p95 at limit=10 and 100), write throughput (buffered + fsync) and restore throughput (files/s + bytes/s) for the small, medium and large fixture size classes — for measured results and limitations.

## Features

- 🧠 **Hierarchical Memory Keys** — Filesystem-style paths (`/projects/mcp/schema`)
- 🔍 **Vector Search** — Built-in similarity search with DuckDB VSS
- 🌳 **Git Version Control** — Full audit trail, branching, time-travel
- 🚀 **Multiple Interfaces** — MCP server, HTTP API, CLI, Web UI
- 👥 **Multi-Agent Ready** — shared memory store with per-namespace isolation; HTTP mode with worktrees for concurrent access (no agent-to-agent protocol — agents coordinate through the store, not via wire messaging)
- 🎨 **Beautiful Web UI** — Glassmorphism theme, real-time updates
- 📱 **Keyboard Shortcuts** — Power-user friendly navigation
- ☁️ **Native S3 Storage Tier** — Incremental sync, push-on-commit, SQL over S3 via DuckDB httpfs, multi-host memory

## Recall benchmark

Retrieval quality is measured, not claimed: a 30-case benchmark over the
**316-memory public-domain `reference-facts` corpus** (50 US states, 118
chemical elements, 47 US presidencies, 38 Shakespeare plays, 26 NATO code
words, 24 Greek letters, 13 solar-system bodies; byte-reproducible from its
committed generator), run through `scripts/recall-benchmark/run.mjs` in
`--base-url` mode at **topK 10 and 50**, in keyword mode and with
embeddings enabled (`qwen/qwen3-embedding-8b`, 4096 dims). The published
report states dataset size, topK, every rate with its denominator
(recall/precision/correct-refusal/unanswered) and the harness limits —
including the semantic candidate-pool bound (`max(topK × 10, 100)` rows)
and the absence of a relevance score floor, which are the two results most
easy to misread at this scale.

See the [published recall report](scripts/recall-benchmark/reports/2026-12-09-reference-facts.md)
for the measured numbers and the machine JSON reports committed alongside
it. The corpus and its generator live under
`scripts/recall-benchmark/fixtures/reference-facts/`, and
`tests/recall-benchmark.int.test.ts` proves the corpus byte-reproducible
and the harness end-to-end on a bounded slice.

## Quick Start

### Installation

> **Install from git** using the instructions below. The release workflow
> contains an npm publish step, but publication requires an `NPM_TOKEN` and
> owner authorization; actual publication is outside this change's scope.
> Do not assume a registry release exists until it has been verified. Once
> cloned, the optional bare `duckbrain` command comes from a symlink — see
> "The `duckbrain` CLI" below.

#### quick start (one command)

```bash
git clone https://github.com/wojons/duckbrain.git
cd duckbrain
./launch.sh install    # deps + CLI build + agent client setup (idempotent)
```

`./launch.sh install` installs dependencies, builds the CLI, and prints the
configured agent client — the MCP server entry for Claude Desktop / Cursor and
the one-command Claude Code hooks installer. To also configure the Claude Code
hooks in the same pass, give it a namespace and a settings file:

```bash
DUCKBRAIN_AGENT_NAMESPACE=my-project \
DUCKBRAIN_AGENT_SETTINGS="$HOME/.claude/settings.json" \
  ./launch.sh install
```

The same install path is exercised end to end by the clean-machine smoke test:
`pnpm run smoke:install` clones the repo into a temp dir, runs
`./launch.sh install` twice (idempotency proof), configures an agent client
into a scratch settings file, starts the installed server against scratch
config/namespaces on a scratch port, and prints successful remember and recall
responses:

```bash
pnpm run smoke:install
```

Prefer the step-by-step path? See Prerequisites below.

#### Prerequisites

You need **git**, **Node.js 22 or 24**, and **pnpm 12** (why: the note below). The repository pins the tested pnpm release (`12.4.2`) in `package.json`. On a fresh Debian/Ubuntu box that only has git:

```bash
# Node.js 22 (or 24) via nvm (~11s on a fresh box), or install from nodejs.org / your distro's packages
curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.7/install.sh | bash
. ~/.nvm/nvm.sh   # or open a new shell
nvm install 22 && nvm use 22

# pnpm 12.4.2 via corepack, installed without writing to root-owned /usr/bin
mkdir -p ~/.local/bin
corepack enable pnpm --install-directory ~/.local/bin
export PATH="$HOME/.local/bin:$PATH"
corepack prepare pnpm@12.4.2 --activate
pnpm --version  # expect 12.4.2
```

> **Node version note:** the bundled duckdb dependency ships prebuilt binaries only for Node.js 22 and 24 (duckdb 1.4.4 has prebuilds for node ABI v127 and v137, none for v147). On Node.js 26 or newer `pnpm install` currently **fails**: it falls back to building duckdb from source, and that build needs Python's `distutils` module, which was removed in Python 3.12+. Use Node.js 22 or 24 until upstream ships prebuilds for the newer ABI.

Add `$HOME/.local/bin` to your shell profile so `pnpm` remains on `PATH` in new shells.

`duckbrain.config.json` is instance-local and untracked — the repo ships `duckbrain.config.example.json` as the template; the defaults work out of the box.

**Fresh-host extras** (labelled by feature, full detail in the [Getting Started Guide](docs/guide/getting-started.md)): a **git identity** (`git config --global user.name` / `user.email` — or a per-namespace `git -C <namespace> config user.name user.email`, or the `DUCKBRAIN_GIT_AUTHOR_NAME` / `DUCKBRAIN_GIT_AUTHOR_EMAIL` env pair) is **not required to run, write or read the memory store**. On an **unauthenticated** daemon (`--auth=none`, which the verify snippet below uses) a write with no identity configured is stamped with the deterministic anonymous author `Anonymous <anonymous@duckbrain.local>` (DF-1013-01) and the per-namespace git commits are likewise attributed to it (best-effort — the JSONL record is durable either way); a **keyed** daemon (`--auth=apikey`, the default) stamps the API key's name (`<key-name>@duckbrain.local`) on the row instead. A `user.email` that is a bare host address with no dot in the domain (e.g. `dogfood@localhost`) is treated as unset (the memory schema requires a TLD-bearing address) — the anonymous author is used in that case too (GIT-IDENTITY-001: no fabricated identity is ever written into a namespace repo's config). The **S3 storage tier** needs `git-remote-s3` + AWS CLI (in a Python venv); the **integration test suite** needs `sshpass`.

```bash
# Step-by-step alternative to the one-command quick start above
# (./launch.sh install does this plus the CLI build and agent client setup):
git clone https://github.com/wojons/duckbrain.git
cd duckbrain

# Install dependencies
pnpm install

# Start the development server (API + Web UI; the API runs with an explicit
# --auth=none because the default is apikey — see "Verify the install" below)
pnpm run dev
```

### Verify the install

Paste in order; the last command must print the memory you stored:

```bash
# 1. start the HTTP daemon in the background (--auth=none = explicit local-only
#    unauthenticated mode; dropping the flag requires API keys, see step 5 note)
pnpm start http --port=3000 --auth=none &

# 2. wait for health (usually 200; a fresh install may answer 503 "degraded"
#    while the embedding probe is unmet, or while the keys probe has not
#    settled yet — that is not an install failure; keep going once /health
#    answers)
curl -s http://127.0.0.1:3000/health

# 3. create a scratch namespace (409 "already exists" is fine — keep going)
curl -s -X POST http://127.0.0.1:3000/api/namespaces \
  -H 'Content-Type: application/json' -d '{"name":"quickstart"}'
printf 'namespace ready\n'

# 4. write a memory
curl -s -X POST 'http://127.0.0.1:3000/api/memories?namespace=quickstart' \
  -H 'Content-Type: application/json' \
  -d '{"key":"/quickstart/hello","domain":"concept","content":"first memory from the quickstart"}'

# 5. read it back — expect the stored content in the response
curl -s 'http://127.0.0.1:3000/api/memories/key/quickstart/hello?namespace=quickstart'
```

Success looks like: the final read returns a JSON memory object with `"key": "/quickstart/hello"` and `"content": "first memory from the quickstart"`. Connection refused on step 2 means the daemon didn't start — check the background job's output. A 404 ("Namespace does not exist") on steps 4–5 means step 3's namespace create didn't land on this daemon — the create is idempotent, so re-run it and write again. A write that fails with a 500 naming `user.name`/`user.email` should not occur anymore: with no git identity the write is stamped `Anonymous <anonymous@duckbrain.local>` (see "Fresh-host extras" above). The snippet above starts the daemon with `--auth=none` explicitly because the default is now `apikey` — a fresh daemon with no `--auth` flag requires API-key authentication and rejects unauthenticated writes with 401. For anything but local development, bootstrap a key store (`duckbrain token` creates the store if missing) and start with `--auth=apikey` (see [docs/api/http-api.md](docs/api/http-api.md)). Stop the background daemon with `kill %1` when done.

When exposing the daemon past loopback, note the DNS-rebinding host guard: `--allowed-hosts` / `DUCKBRAIN_ALLOWED_HOSTS` extend the accepted Host headers instead of `--bind-all` — see [docs/guide/deployment.md](docs/guide/deployment.md). To pick up later releases from source, update the same clone (`git pull && pnpm install`). Registry availability must be verified separately.

### Running DuckBrain

**MCP Server Mode (for Claude/Cursor):**

```bash
pnpm start stdio
```

**HTTP Server Mode (MCP-over-HTTP + REST API):**

```bash
# API-key auth is ON by default — pass the key store via ~/.duckbrain/auth.json
# (duckbrain token) and send X-API-Key, or opt out explicitly for local use:
pnpm start http --port=3000                 # default: --auth=apikey
pnpm start http --port=3000 --auth=none     # explicit local-only, unauthenticated
```

**HTTP Server Mode with Unix socket** (for MCP-over-HTTP over a permissioned filesystem socket):

```bash
pnpm start http --port=3000 --unix-socket=/tmp/duckbrain.sock --unix-socket-mode=0660 --unix-socket-group=duckbrain
```

**The `duckbrain` CLI**

The sections below run `duckbrain <command>` directly. A repo clone does not put
`duckbrain` on PATH or in `node_modules/.bin` — run it via the repo's bin script,
symlink it once to get the bare command (after `pnpm install`; the CLI resolves
its dependencies from the clone), or invoke it through node:

```bash
# one-time: put duckbrain on PATH (run from the repo root; the repo must stay
# in place — undo later by removing the symlink)
ln -s "$PWD/bin/duckbrain.js" ~/.local/bin/duckbrain

# no global install needed: run it through node instead. Dependencies first:
# `pnpm install` -- the CLI needs node_modules to resolve tsx.
node bin/duckbrain.js <command>
```

A package-manager global install is not documented here: registry publication
has not been verified, and pnpm 12's local tarball install has previously omitted
the gated duckdb native-binding download, causing the CLI to crash at startup.

## CLI memory verbs

The memory verbs the CLI ships. Summaries are the wording of `duckbrain --help`'s
command list, except where the verb prints its own description in `<verb> --help`:

| Verb             | Summary                                                            |
| ---------------- | ------------------------------------------------------------------ |
| `remember <key>` | Append a memory to the active namespace (or `--namespace=<name>`). |
| `memory demote`  | Move one complete L1 entry to hermes-memory (`--apply` writes the record, pointer, and journal; default dry-run). Refuses entries over 500 chars or containing redaction markers. |
| `recall`         | Query memories. Defaults to a prefix search over the whole store.  |
| `search <query>` | Full-text keyword search over memories (content, key, attributes). |
| `search-index`   | Manage the keyword search index (rebuild\|status\|install-hooks)   |
| `query`          | Read-only SQL over a namespace's memory store.                     |
| `list-keys`      | Browse memory structure                                            |
| `forget <id>`    | Delete a memory                                                    |
| `squash`         | Compact old partitions                                             |
| `status`         | Show system status                                                 |
| `config`         | Show or set configuration                                          |
| `servers`        | Manage server connections (list\|add\|remove)                      |
| `service`        | Manage systemd service                                             |

Three examples, verbatim from the CLI's own `Examples:` block:

```bash
duckbrain remember /contacts/alice --domain=person --attr='{"name":"Alice"}' --content='Met at conference'
duckbrain search "GAP-020"
duckbrain query "SELECT key, timestamp FROM memories WHERE key LIKE '/projects/%'"
```

Saved `query --template` row shapes: `incidents-by-day` selects `/incidents/%` keys and extracts `YYYY-MM-DD` as the day (no JSON fields); `per-project-status` selects `/fleet/projects/%/status` keys such as `/fleet/projects/alpha/status` and reads `embedding_text` JSON paths `$.priority`, `$.enabled`, and `$.last_tick`; `cost-series` selects `/usage/%` keys and reads `attributes.$.date` and `embedding_text.$.totals.estimated_cost_usd`. See the [CLI reference](docs/guide/cli-reference.md#saved-template-row-shapes) for defaults and runnable examples.

The HTTP server listens on TCP (default `127.0.0.1:3000`) and, when `--unix-socket` is given, on a Unix domain socket as well. Socket permissions are applied after bind (`--unix-socket-mode`, default `0660`) and the socket can be chowned to a group with `--unix-socket-group` (name or numeric GID). Stale socket files are removed automatically on startup.

**Declared tables (REST):** `duckbrain tables declare <ns> <table> --column name=type ...` writes the table declaration the table→REST layer serves — see [docs/api/http-api.md](docs/api/http-api.md#declare-a-table). The layer is merged on `main` and verified end to end on 2026-12-03 (declare → insert → read → primary-key filter → served `openapi.json`; [evidence](docs/evidence/declared-tables-live-2026-12-03.md)); what is missing is a tagged release, not the feature.

**Declared-schema adoption (schema.json vs legacy):** declared tables live in one of two on-disk shapes — the SUPA-6 persistent `namespaces/<ns>/schema.json` document (the DDL surface: evolution, declared relations, views) or the historical `tables/<table>.table.json` legacy declaration. A 2026-11-08 live census measured **0 `schema.json` vs 949 legacy `*.table.json`** declarations, so the adoption tooling exists to close that gap safely. It is READ-ONLY to measure and rename-only (never deletes) to adopt:

```bash
# Census — READ-ONLY. Scans the namespaces root (DUCKBRAIN_NAMESPACES_PATH
# honored; --root scans a copy instead) and prints per-namespace: schema.json
# declaration count, legacy .table.json count, write volume (data rows +
# last write day), plus topWriteVolume (the top-3 write-volume namespaces
# with their declaration status).
duckbrain tables census [--root <path>]

# Adopt — converts every legacy declaration in ONE namespace into schema.json
# through the same fenced, validated, journaled write path as `tables declare`,
# then renames each legacy file to <name>.table.json.adopted (never deletes).
# Idempotent; all-or-nothing; --dry-run prints the plan without writing.
duckbrain tables adopt <namespace> [--dry-run] [--root <path>]
```

A live census run looks like this (trimmed):

```json
{
  "totals": { "schemaTableCount": 0, "legacyTableCount": 949, "dataRows": 123456 },
  "namespaces": [
    { "ns": "agents", "schemaTableCount": 0, "legacyTableCount": 2,
      "dataRows": 4000, "lastWriteDay": "2026-12-06", "declarationStatus": "legacy" }
  ],
  "topWriteVolume": [ "…first three rows, with schema.json/legacy counts…" ]
}
```

Two safeguards ride along: the HTTP server prints a **WARNING at startup** listing namespaces that receive writes without a `schema.json` declaration (warn only — nothing is refused), and an owner may set a **cutoff** (`duckbrain.config.json` `"schemaAdoption": { "cutoff": "<ISO-8601>" }` or env `DUCKBRAIN_SCHEMA_ADOPTION_CUTOFF`) after which writes to tables still NOT declared in schema.json are refused with `403 SCHEMA_ADOPTION_CUTOFF`. Unset (the default) means zero behavior change; declared tables are never affected.

**Web UI quickstart (serve the built UI from the daemon):**

The HTTP daemon serves the compiled Web UI itself once `packages/ui/dist` exists — no dev server needed. Three steps:

```bash
# 1. build the UI (first time, and after UI changes)
pnpm install
pnpm build

# 2. start the daemon (--auth=none = explicit local-only unauthenticated mode;
#    the default is apikey — see "Verify the install" above)
pnpm start http --port=3000 --auth=none

# 3. open it
#    http://localhost:3000
```

**Important:** the Web UI is served **unauthenticated only** when `--auth=none` is passed.
With the default `--auth=apikey`, a browser navigating to `http://localhost:3000/` receives
HTTP `401 Unauthorized` (a JSON body, not a page) because browsers do not send the `X-API-Key`
header. The UI's own JavaScript client includes the header; a bare browser navigation does not.
Use `--auth=none` for isolated local exploration, or configure a token as described in
[docs/api/http-api.md](docs/api/http-api.md) for anything beyond quick local testing.

Deep links work too (`http://localhost:3000/tree`, `http://localhost:3000/timeline`, etc.) — the daemon serves `index.html` for any non-API path. API routes (`/api/*`, `/health`, `/mcp`, …) always take precedence over the static files and answer JSON. If you skip step 1, `GET /` returns a `UI_NOT_BUILT` JSON hint pointing back here instead of a page.

**Web UI dev mode (hot reload):**

```bash
# terminal 1 — the API daemon
pnpm start http --port=3000 --auth=none

# terminal 2 — the Vite dev server (hot reload); proxies /api to the daemon
cd packages/ui
pnpm run dev
```

In dev mode the UI runs on its own port (default `http://localhost:8989`) and proxies API calls to the daemon. If the daemon runs on a different port, point the proxy at it with `DUCKBRAIN_API_PORT`:

```bash
DUCKBRAIN_API_PORT=4123 pnpm run dev
```

### Daily consolidation digest

`duckbrain consolidate` scans one UTC day's JSONL deltas across all namespaces, dedupes repeated content, and prints per-namespace stats and previews plus a digest block (unlike the embeddings commands, it tolerates a missing `default` namespace — the dry-run just reports 0 namespaces). Dry-run by default; `--write-digest` (or `DUCKBRAIN_API_KEY` set) POSTs the digest as a memory in the `duckbrain` namespace (key `/project/duckbrain/digest/<date>`):

```bash
duckbrain consolidate --date=2026-09-19     # read-only: digest to stdout
duckbrain consolidate --write-digest        # requires DUCKBRAIN_API_KEY
```

### Nightly session distiller

`duckbrain distill-sessions` (DF-2026-18) turns Hermes chat sessions in `state.db` into durable, hash-keyed records — decisions, verified findings, open items — under `/session/<date>/<session-id>/<hash>` in the `sessions` namespace. Cron/system sessions are skipped, secrets are redacted, corrupt transcripts are refused loudly, and reruns over unchanged input write zero new records. Dry-run first:

```bash
duckbrain distill-sessions --dry-run        # read-only: lists what would be written
duckbrain distill-sessions                  # nightly write pass (see cron line in docs/guide/session-distillation.md)
```

### Remote Access over SSH

DuckBrain can be reached through an SSH tunnel. Run the dry pre-flight `duckbrain ssh-test --host=<user@server>` first — it opens no connection and prints the exact remote command plus a ready-to-paste Claude Desktop MCP entry; `ssh-connect` then creates the local socket-backed tunnel:

```bash
duckbrain ssh-test --host=user@server        # pre-flight: prints tunnel command + MCP config, exits 0
duckbrain ssh-connect --host=user@server --name=prod
```

See [docs/guide/deployment.md](docs/guide/deployment.md) for the full tunnel flow (socket paths, SSH flags, lifecycle, remote CLI execution).

### Native S3 Storage Tier (opt-in)

DuckBrain can back memory onto any S3-compatible object store (Hetzner Object Storage, MinIO, AWS S3, …) as a first-class storage tier: incremental sync, push-on-commit, SQL over S3 via DuckDB's httpfs extension, and multi-host memory (pull on another machine = DR + shared memory). The module is **inert by default** (`s3.enabled: false`); activate it by setting `s3.enabled: true` in `duckbrain.config.json`:

```json
{
  "s3": {
    "enabled": true,
    "endpoint": "https://s3.<your-region>.your-provider.com",
    "bucket": "my-duckbrain",
    "prefix": "duckbrain",
    "pushOnCommit": true
  }
}
```

Credentials are never stored in config (it's git-tracked) — export them in the daemon/CLI environment: `AWS_PROFILE=<your-profile>` (or `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY`). The endpoint resolves **env-first** for `s3 status`/`s3 sync`/`s3 query` — `AWS_ENDPOINT_URL_S3`, then `AWS_ENDPOINT_URL`, then `s3.endpoint` — while the push-on-commit child keeps `s3.endpoint` and only lets `AWS_ENDPOINT_URL_S3` through (`AWS_ENDPOINT_URL` is replaced by the config value); use `AWS_ENDPOINT_URL_S3` when you need one env var to move both. Then:

```bash
duckbrain s3 status          # verify bucket listing works
duckbrain s3 sync all push   # first full push (subsequent pushes are delta-only)
duckbrain s3 query "SELECT count(*) FROM read_json_auto('s3://duckbrain/<ns>/event/2026-08/current.jsonl')"  # SQL over S3
```

**One-time per-namespace wiring for the git mirror.** `pushOnCommit` has two independent halves: the JSONL/manifest delta sync (automatic as soon as the daemon picks up the config) and the git-mirror auto-push (AUTOPUSH-001), which pushes each namespace's git repo to the canonical `s3daily` remote. Nothing creates that remote for you, and a namespace with no remotes is silently skipped — so its git history never reaches S3 while the JSONL tier syncs fine. Wire each namespace once (paths relative to `namespacesPath`, default `./namespaces`):

```bash
cd namespaces/<ns>
git remote add s3daily s3://duckbrain/current/git/<ns>
git remote get-url s3daily   # verify: prints the s3:// remote URL
```

After that the daemon runs `git push --set-upstream s3daily <branch>` on every commit flush (~30s debounce); a namespace whose `git remote` output does not list `s3daily` is not being mirrored. See [docs/s3-native.md](docs/s3-native.md#in-daemon-auto-push-to-the-canonical-s3daily-remote) for the mechanism.

Restart the MCP/HTTP daemon after activating so autocommit picks up `pushOnCommit`. See [docs/s3-native.md](docs/s3-native.md) for the full design.

#### Fresh-machine DR restore (paste-able)

`pull` restores from the bucket, not from local state — on a machine with an empty (or absent) `namespaces/` root, `sync <ns> pull` bootstraps the namespace dir and `sync all pull` enumerates the REMOTE prefix. The exact sequence on a fresh machine:

```bash
# 0. one-time: repo, deps, config, credentials
git clone <your-duckbrain-fork-or-release> && cd duckbrain && pnpm install
#    set the s3 block from the section above in duckbrain.config.json, then:
export AWS_PROFILE=<your-profile>          # or AWS_ACCESS_KEY_ID/AWS_SECRET_ACCESS_KEY

# 1. restore ALL namespaces (works into an empty or missing namespaces/ root)
duckbrain s3 sync all pull

# 2. reinit git tracking — a pull is DATA-ONLY: git history never travels
#    through S3 objects, so each restored namespace has no .git yet
for d in namespaces/*/; do (cd "$d" && git init -q \
  && git config user.email "duckbrain@localhost.localdomain" \
  && git config user.name "DuckBrain" \
  && git add -A && git commit -q -m "restore: reinit tracking after S3 pull" || true); done

# 3. start the serving daemon
pnpm start http --port=3000 &
curl -s http://127.0.0.1:3000/health
```

Notes: a restored namespace arrives data-only (JSONL + manifest files; the loop in step 2 recreates its git repo, and the daemon self-heals any namespace still missing a commit). A bootstrap pull never touches `namespaceMappings` — if you want the namespace registered in config, `duckbrain namespace create <ns>` afterward. The pull summary prints per-namespace downloaded counts; if namespaces exist on S3 but ALL fail to restore, `sync all pull` prints a loud warning and exits nonzero — a restore is never a silent zero.

#### Namespace deletion lifecycle

Namespace deletion is TWO separate operations (implemented in `src/namespaces/lifecycle.ts`):

- **`duckbrain namespace delete-disk <ns> --force [--requested-by=<who>] [--reason=<why>]`** — deletes the LOCAL namespace only (directory + config mapping + per-namespace S3 sync manifest, so scheduled pushes stop). **S3 objects are kept** and stay retrievable via pull / git clone. Requires `--force`; refuses while a push is in flight; writes a who/why line to `<namespaces>/.s3state/lifecycle.log`.
- **`duckbrain namespace clear-s3 <ns> --dry-run | --yes --requested-by=<who> --reason=<why>`** (alias `duckbrain s3 clear <ns> …`) — DESTROYS the namespace's remote S3 objects only; never touches local disk. Dry-run by default; `--yes` plus who/why executes.
- **`duckbrain s3 ghosts [--sweep --yes --requested-by=<who>]`** — lists (or prunes) sync manifests/config mappings whose namespace directory is gone, so dead namespaces stop failing every push cadence.

⚠️ **Semantic change:** plain `namespace delete <ns> --force` used to take a `--purge` boolean and destroy the remote copy; it now means **disk-only** (identical to `delete-disk`, S3 objects kept — `delete <ns> --force --purge` remains as a legacy alias for the same disk-only path). Scripts written against the old behavior silently preserve S3 state; move remote destruction to `clear-s3` explicitly.

See [docs/s3-native.md](docs/s3-native.md#namespace-deletion--delete-disk-vs-clear-s3) for the full decision table.

## Screenshots

### Memory Tree View

![Tree View](assets/screenshots/tree-view.png)

### Timeline View

![Timeline View](assets/screenshots/timeline-view.png)

### Keyboard Shortcuts

![Keyboard Shortcuts](assets/screenshots/keyboard-shortcuts.png)

## Architecture

```
┌─────────────────┐     ┌─────────────────┐     ┌─────────────────┐
│   MCP Client    │     │   HTTP Client   │     │   Web Browser   │
└────────┬────────┘     └────────┬────────┘     └────────┬────────┘
         │                       │                       │
         └───────────────────────┼───────────────────────┘
                                 │
                    ┌─────────────▼─────────────┐
                    │      DuckBrain Core       │
                    │  ┌─────────────────────┐  │
                    │  │   MCP Tools         │  │
                    │  │   - remember()      │  │
                    │  │   - recall()        │  │
                    │  │   - forget()        │  │
                    │  │   - list_keys()     │  │
                    │  │   (+ 8 more MCP     │  │
                    │  │     tools — see     │  │
                    │  │     MCP Tools)      │  │
                    │  └─────────────────────┘  │
                    └─────────────┬─────────────┘
                                  │
                    ┌─────────────▼─────────────┐
                    │      Storage Layer        │
                    │  ┌─────────────────────┐  │
                    │  │   JSONL Files     │  │
                    │  │   Manifest Index  │  │
                    │  │   Git Versioning  │  │
                    │  └─────────────────────┘  │
                    └─────────────┬─────────────┘
                                  │
                    ┌─────────────▼─────────────┐
                    │      Query Engine         │
                    │  ┌─────────────────────┐  │
                    │  │   DuckDB + VSS      │  │
                    │  │   Vector Search     │  │
                    │  │   Full-text Search  │  │
                    │  └─────────────────────┘  │
                    └───────────────────────────┘
```

## MCP Tools

DuckBrain exposes these MCP tools (available over stdio and MCP-over-HTTP at `POST /mcp`):

- **`remember`** — Store a memory with key, domain, and content
- **`recall`** — Query memories by key, domain, or semantic similarity
- **`list_keys`** — List available memory keys (guardrail against hallucinations)
- **`forget`** — Mark a memory as tombstoned
- **`squash`** — Compact old memory partitions (JSONL → Parquet, remove tombstones)
- **`get_compaction_stats`** — Report repository compaction health
- **`s3_status`** / **`s3_sync`** / **`s3_ghosts`** — S3 durability: report sync state, push/pull a namespace, list or clear ghost sync state (admin; ghost clear is dry-run by default)
- **`namespaces_prune`** — Prune dead namespace registry mappings (dry-run by default; real prune needs `dryRun:false` + `confirm:true`)
- **`consolidate`** — Read-only cross-namespace daily consolidation digest
- **`create_namespace`** / **`list_namespaces`** / **`switch_namespace`** / **`delete_namespace`** — Namespace management (each namespace is its own git repo)
- **`server_status`** — Check whether the HTTP server is listening (TCP port and/or Unix socket), report PID and MCP-over-HTTP endpoints
- **`server_http_start`** — Trigger the HTTP server to start as a detached background process (port, socket, permissions, auth, rate-limit)

The strongest destructive S3 verb (`s3 clear`, which deletes every remote object under a namespace) is deliberately **not** an MCP tool; it stays an explicit HTTP/CLI operator action with its own dry-run and who/why. `s3 query`/`s3 config` also stay off MCP for their documented cost/credential and host-locality reasons. See [MCP Tools Reference](docs/api/mcp-tools.md#operations-and-s3-tools-mcp-ops-s3-tools-001).

## HTTP API

The HTTP server (`pnpm start http`, default `http://127.0.0.1:3000`) also serves a REST API under `/api/` for scripts, dashboards, and non-MCP clients. Core read routes (all verified against a live daemon):

| Route                        | Description                                                                                                                     |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/keys`              | Hierarchical memory key tree (`?namespace=`, `?prefix=`, `?depth=`)                                                             |
| `GET /api/memories`          | Query memories — filters (`?namespace=`, `?domain=`, `?contains=`), pagination (`?limit=`, `?offset=`), semantic search (`?q=`) |
| `GET /api/memories/key/:key` | Latest memory for a key path (`?namespace=`)                                                                                    |
| `GET /api/memories/:id`      | Single memory by ID (`?namespace=`)                                                                                             |

The daemon requires API keys **by default** (`--auth=apikey`), so clients must send the key header; keys are configured in `~/.duckbrain/auth.json`. Only an explicit `--auth=none` (local/test mode) serves these routes unauthenticated. See [Using API Key Authentication](docs/api/http-api.md#using-api-key-authentication).

```bash
# Key tree
curl -H "X-API-Key: <key>" "http://localhost:3000/api/keys?namespace=default"

# Query memories (keyword filter ?contains= works offline)
curl -H "X-API-Key: <key>" "http://localhost:3000/api/memories?namespace=default&limit=10"

# Semantic search — needs a reachable embedding provider (see note below)
curl -H "X-API-Key: <key>" "http://localhost:3000/api/memories?namespace=default&q=connection+pooling"

# Latest memory for a key path
curl -H "X-API-Key: <key>" "http://localhost:3000/api/memories/key/benchmarks/models/deepseek-v4-pro?namespace=default"

# Single memory by ID
curl -H "X-API-Key: <key>" "http://localhost:3000/api/memories/fda1ce7a-4ec4-487b-ae66-403d04b0c30c?namespace=default"
```

- Namespace-scoped routes default to `default` when `?namespace=` is omitted.
- Semantic search (`?q=`) uses hybrid semantic + keyword retrieval when an embedding provider is reachable. If embeddings are unavailable but the keyword index is available, the endpoint returns **200** with keyword-only results and a `degraded: {"mode":"keyword-only","reason":"..."}` marker; this is an explicit degraded response, not a semantic result. If both search legs are unavailable, it fails closed with **503 `EMBEDDINGS_UNAVAILABLE`** and an actionable error. Keyword search (`?contains=`) remains available offline.
- There is **no `/api/memory` route** — `/api/memory`, `/api/memory/key/...`, and `/api/memory/:id` all return 404 `ROUTE_NOT_FOUND`. The plural `/api/memories` is the correct prefix.

Full endpoint reference (writes, namespaces, SSE events, compaction, auth): [HTTP API Reference](docs/api/http-api.md).

## Embeddings & Semantic Search

DuckBrain supports semantic (`query`) search via a **content-addressed embedding cache**. Design principles (Bane, 2026-08-02):

- **Embeddings are NEVER stored in git.** Vectors live in a per-namespace cache dir (`.embeddings/`, auto-gitignored) keyed by `sha256(modelId + contentHash)`. They're derivable artifacts, not source of truth — cloning a namespace gives you the JSONL memories, and the cache rebuilds locally.
- **Model-agnostic.** Each model gets its own cache namespace (`lmstudio/qwen3`, `ollama/nomic`, …). Different people can use different embedding models on the same repo without corrupting each other.
- **Cache-assisted rebuild.** `duckbrain embeddings rebuild` hashes every unique `embedding_text`, embeds only cache misses, and skips hits. Unchanged content rebuilds instantly; new content or a model switch means a slower cold rebuild ("old ones can take a while").
- **Git hooks.** `duckbrain embeddings install-hooks` installs `post-checkout` / `post-merge` / `post-rewrite` hooks that fire a **detached** rebuild after clone/pull — git operations never block on embedding.

**Providers** (config `embedding.provider` or `DUCKBRAIN_EMBEDDING_PROVIDER`): `lmstudio` (default, OpenAI-compatible), `ollama`, `openai`, or `auto` (probe in order). Model via `embedding.model` / `DUCKBRAIN_EMBEDDING_MODEL`; base URL via `embedding.baseUrl` / `DUCKBRAIN_EMBEDDING_BASE_URL`; API key via `DUCKBRAIN_EMBEDDING_API_KEY`; dimensions via `DUCKBRAIN_EMBEDDING_DIMENSIONS` (default 384).

```bash
duckbrain embeddings status                          # cache stats, models, hooks
duckbrain embeddings rebuild --namespace=my-ns       # cache-assisted rebuild
duckbrain embeddings rebuild --force                 # re-embed everything
duckbrain embeddings install-hooks --namespace=my-ns # hooks → detached rebuild on clone/pull
duckbrain embeddings providers                       # list providers + env overrides
```

**Default namespace.** `embeddings status` / `rebuild` / `install-hooks` / `providers` all target the **default** namespace unless `--namespace=` is given; on a fresh install with no `default` namespace yet they fail with `Namespace 'default' not found` — pass `--namespace=<name>` or create the namespace first.

Semantic search (`recall` with `query`) ranks candidates by cosine similarity using cached vectors, embedding cache misses on the fly (capped) so a cold clone still works.

**Prerequisites & failure behavior.** Semantic (`?q=`) search uses hybrid retrieval when an embedding provider is reachable: LM Studio or Ollama with a loaded embedding model, or `DUCKBRAIN_EMBEDDING_API_KEY` for the `openai` provider. Check `GET /health` first — its `embedding` block reports `healthy` plus per-provider `providers[]` entries (`id`/`healthy`/`note`). When no provider can embed but the keyword index is available, `?q=` returns **HTTP 200** with keyword-only results and an explicit `degraded` marker (`mode: "keyword-only"` plus a reason); clients must not interpret that response as semantically ranked. When both legs are unavailable, the endpoint fails closed with **HTTP 503 `EMBEDDINGS_UNAVAILABLE`** and an actionable message. Keyword search (`?contains=`) remains available offline. A reachable provider is not necessarily a usable one (`/models` can answer 200 while every embed 401s/timeouts): run `pnpm ops:embedding-preflight` to prove the path end to end — it exits 1 (fail closed) on that asymmetric state and never prints the key. See the [preflight & provider diagnosis runbook](docs/guide/embeddings.md#preflight--provider-diagnosis-ops-004).

## Requirements

- Node.js 22 or 24 (duckdb prebuilds; Node.js 26 or newer fails `pnpm install` — see Prerequisites)
- Git
- DuckDB (bundled)

## Documentation

Full documentation is available at:

- 📖 [Getting Started Guide](docs/guide/getting-started.md)
- 📐 [Positioning & Roadmap](docs/guide/positioning.md) — what exists now, what is planned, what this is not
- 🔧 [MCP Tools API Reference](docs/api/mcp-tools.md)
- 🌐 [HTTP API Reference](docs/api/http-api.md)
- 🤖 [AI-Agent Integration Guide](docs/guide/ai-configure.md)
- 🧠 [Embeddings & Semantic Search](docs/guide/embeddings.md)
- ☁️ [Native S3 Storage Tier](docs/s3-native.md)
- 🎓 [DuckBrain Usage Skill](skills/duckbrain-usage/SKILL.md)
- 🏗️ [Architecture](.planning/PROJECT.md)

### Validating the documentation

`pnpm docs:check` runs the deterministic docs validator
([scripts/docs-check.js](scripts/docs-check.js)) over README.md and every
`docs/**/*.md` file. It checks that fenced code blocks are balanced (every
opening fence closed), that local relative links resolve to real files
(extensionless links resolve to `<name>.md`, matching how GitHub renders
them), that the Node.js / pnpm prerequisite claims in this README agree
with `engines.node` and `packageManager` in `package.json`, and that every
evidence citation in the `path/to/file.ts#Symbol` form resolves against the
file it names (`#Symbol`, `#route:/api/...`, `#test:Suite`, `#text:literal` —
line-number citations are not used and are not checked). It exits nonzero
with one actionable line per problem, never executes the commands inside
documented fences, and first runs its own red/green fixtures so a rule that
can no longer fire is caught. Run it before committing documentation changes:

```bash
pnpm docs:check
```

`node scripts/docs-check.js --self-test` runs just the red/green fixture test
against a temporary directory; `--no-self-test` skips the fixtures and grades
the tree only.

## Contributing

Contributions welcome! Please read [CONTRIBUTING.md](CONTRIBUTING.md) for details.

## License

DuckBrain uses **Split Licensing** to protect the project while remaining open source:

### Code: Apache License 2.0

All source code in this repository is licensed under the **Apache License 2.0** — a permissive license with explicit patent protection.

```
Copyright 2025 DuckBrain Contributors

Licensed under the Apache License, Version 2.0 (the "License");
you may not use this file except in compliance with the License.
You may obtain a copy of the License at

    http://www.apache.org/licenses/LICENSE-2.0

Unless required by applicable law or agreed to in writing, software
distributed under the License is distributed on an "AS IS" BASIS,
WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
See the License for the specific language governing permissions and
limitations under the License.
```

**Why Apache 2.0?**

- ✅ Permissive — use in commercial and private projects
- ✅ Patent protection — includes explicit patent grant
- ✅ Compatible with GPLv3 — can be combined
- ✅ Industry standard — used by Kubernetes, TensorFlow, Android

### Brand Assets: CC BY-NC-ND 4.0

The brand assets (logo, mascot, banners) in `/assets/brand/` are **excluded** from the Apache 2.0 license.

They are licensed under **Creative Commons Attribution-NonCommercial-NoDerivatives 4.0 International**:

- ✅ **Attribution (BY)** — You must give credit to DuckBrain
- ✅ **NonCommercial (NC)** — You may not use commercially
- ✅ **NoDerivatives (ND)** — You may not modify or create derivatives

**What this means:**

- You CAN view and download assets as part of the repository
- You CAN refer to DuckBrain in documentation and tutorials
- You CANNOT use the logo for your own projects without permission
- You CANNOT sell merchandise with the DuckBrain logo
- You CANNOT create modified versions of the mascot

See [`assets/brand/LICENSE-ASSETS.md`](assets/brand/LICENSE-ASSETS.md) for full details.

### Trademarks

"DuckBrain" and the DuckBrain logo are trademarks of the DuckBrain project. See [`TRADEMARK_POLICY.md`](TRADEMARK_POLICY.md) for usage guidelines.

### ⚠️ Experimental Licensing — Feedback Requested

We're currently evaluating our licensing strategy and would love your input!

**Open questions:**

- Is CC BY-NC-ND too restrictive for community use?
- Should we provide explicit fair-use guidelines for tutorials?
- Would a "Community Assets" license be beneficial for forks?

**Share your thoughts:**

- Open an issue with label `licensing`
- Start a discussion on GitHub Discussions

Your feedback will directly shape our licensing approach.

## Acknowledgments

Built with:

- [DuckDB](https://duckdb.org/) — The fast in-process analytical database
- [MCP SDK](https://github.com/modelcontextprotocol/typescript-sdk) — Model Context Protocol
- [TanStack](https://tanstack.com/) — Query, Table, Virtual — Modern React data tooling
- [Zustand](https://github.com/pmndrs/zustand) — Small, fast state management
- [Vite](https://vitejs.dev/) — Next generation frontend tooling

---

<p align="center">
  <img src="assets/brand/mascot/mascot.png" width="200" alt="DuckBrain Mascot">
  <br>
  <em>"Remember everything, forget nothing."</em>
</p>
