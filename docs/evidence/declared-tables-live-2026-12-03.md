# Declared-schema table REST — live end-to-end verification (2026-12-03)

**What this proves:** the declared-tables layer (SUPA-3 generic table→REST on the
SUPA-6 declared-schema registry) answers end to end on the current tree — declare,
insert, read, primary-key filter, and a served `openapi.json` — with no
project-specific code path involved.

- Measured at: `e1e9c12b7c0d7274489599f3f7fb2d24d53ddad0` (`origin/main` at the time
  of measurement; worktree `/home/kara/worktrees/duckbrain-DBR-002`, branch
  `wt/DBR-002`).
- Build under test: `pnpm install --frozen-lockfile` + `pnpm build:cli`
  (`tsc -p tsconfig.build.json`); `bin/duckbrain.js` prefers `dist/`, so the run
  below exercised the freshly built tree, not a stale artifact.
- Environment: Node `v22.22.3`, pnpm `12.4.2`, scratch install root
  (`DUCKBRAIN_HOME_ROOT`), `--auth=none` server on `127.0.0.1:47347`.

Later README/docs commits change no product file; the transcript is bound to the
commit above.

## Transcript (verbatim, one run)

```text
$ git rev-parse HEAD
e1e9c12b7c0d7274489599f3f7fb2d24d53ddad0

$ node --version
v22.22.3

$ DUCKBRAIN_HOME_ROOT=<scratch>/home node bin/duckbrain.js tables declare dbr002-probe widgets --column id=integer --column name=varchar --primary id
[duckbrain] Cleared stale DuckDB connections
Declared table 'widgets' in <scratch>/home/namespaces/dbr002-probe/schema.json (schema.json, SUPA-6).

Next steps:
  1. Start the HTTP server (if it is not already running):
       duckbrain http --auth=none
  2. Insert a row:
       curl -s -X POST "http://localhost:3000/api/ns/dbr002-probe/tables/widgets" \
         -H 'Content-Type: application/json' -d '{"id": 1, "name": "a"}'
  3. Read rows:
       curl -s "http://localhost:3000/api/ns/dbr002-probe/tables/widgets"
  4. Generated OpenAPI:
       curl -s "http://localhost:3000/api/ns/dbr002-probe/openapi.json"

The declaration lives in <scratch>/home/namespaces/dbr002-probe/schema.json; further "duckbrain tables declare" runs merge into the same file.
(exit 0)

$ cat namespaces/dbr002-probe/schema.json
{
  "schemaVersion": 1,
  "tables": {
    "widgets": {
      "schemaVersion": 1,
      "storage": {
        "path": "tables/widgets/current.jsonl"
      },
      "rowShape": "object",
      "keyColumns": [
        "id"
      ],
      "columns": [
        {
          "name": "id",
          "type": "float64",
          "nullable": false
        },
        {
          "name": "name",
          "type": "string",
          "nullable": true
        }
      ]
    }
  },
  "views": {}
}

$ node bin/duckbrain.js http --port=47347 --auth=none &
(server pid 493629; /health)
{"status":"healthy","durability":{"defaultMode":"buffered","overrides":{}}}

$ curl -s -X POST http://127.0.0.1:47347/api/ns/dbr002-probe/tables/widgets -H 'content-type: application/json' -d '{"id":1,"name":"alpha"}'
{"inserted":1}
(HTTP 201)

$ same POST, second row id=2 name=beta
{"inserted":1}
(HTTP 201)

$ curl -s http://127.0.0.1:47347/api/ns/dbr002-probe/tables/widgets
[{"id":1,"name":"alpha"},{"id":2,"name":"beta"}]
(HTTP 200)

$ curl -s 'http://127.0.0.1:47347/api/ns/dbr002-probe/tables/widgets?id=eq.2'
[{"id":2,"name":"beta"}]
(HTTP 200)

$ curl -s http://127.0.0.1:47347/api/ns/dbr002-probe/openapi.json
(HTTP 200)
openapi: 3.1.0 | info.title: DuckBrain tables — namespace 'dbr002-probe'
paths:
  /api/ns/dbr002-probe/tables/widgets -> get,post,patch,delete
  /api/ns/dbr002-probe/tables/widgets/{pk} -> put
  /api/ns/dbr002-probe/tables/_transaction -> post
  /api/ns/dbr002-probe/tables -> get
  /api/ns/dbr002-probe/tables/{table}/declare -> post
  /api/ns/dbr002-probe/tables/{table}/alter -> post
  /api/memories -> get,post
  /api/memories/key/{key} -> get
  /api/memories/{id} -> get,put,delete
  /api/events/{namespace} -> get
filter params: id,name,select,order,limit,offset,count,Range

$ kill 493629
teardown done
```

## Five arms, all observed

| Arm | Request | Observed |
|---|---|---|
| Declare | `duckbrain tables declare dbr002-probe widgets --column id=integer --column name=varchar --primary id` | exit 0; `schema.json` with `keyColumns: ["id"]`, `columns: id:float64, name:string` |
| Insert | `POST /api/ns/dbr002-probe/tables/widgets` ×2 | `201` / `{"inserted":1}` each |
| Read | `GET /api/ns/dbr002-probe/tables/widgets` | `200`, both rows in insertion order |
| Primary-key filter | `GET …/tables/widgets?id=eq.2` | `200`, only `{"id":2,"name":"beta"}` |
| Served OpenAPI | `GET /api/ns/dbr002-probe/openapi.json` | `200`, OpenAPI `3.1.0`, `…/tables/widgets` (get,post,patch,delete) + `…/tables/widgets/{pk}` (put), filter params `id,name,select,order,limit,offset,count,Range` |

## Named tests at the same commit

```text
$ pnpm exec vitest run src/auth/roles.test.ts src/auth/token-lifecycle.test.ts \
    src/auth/backend-interface.test.ts src/http/routes/tables-supa3.test.ts
 Test Files  4 passed (4)
      Tests  61 passed (61)
```

Per file: `src/http/routes/tables-supa3.test.ts` 34 · `src/auth/token-lifecycle.test.ts`
12 · `src/auth/roles.test.ts` 8 · `src/auth/backend-interface.test.ts` 7.

## What this does NOT establish

- **No tagged release, no published package.** The newest release-readiness pass
  ([release-evidence-2026-12-02-2035.md](../release-evidence-2026-12-02-2035.md),
  pass 21) still records `NO CUT`: exact-SHA CI red on a `test-counts.json`
  drift and an empty publish channel (`npm view duckbrain` 404, zero Actions
  secrets). "Merged and verified on `main`" is the claim here; "released on
  npm" is not.
- **Role grants are verified at unit/middleware level here**, not by driving a
  live HTTP server with a configured key store and the five-principal matrix
  from `docs/specs/SUPA-4-auth.md` AC-1. The named auth suites above are green;
  that is the evidence, no more.
- **Durability mode** during this run was `buffered` (server default), not the
  SUPA-1 fsync/direct modes.
- The transcript exercised a scratch install root; it says nothing about the
  host's deployed daemon or its data.

## Reproduce

```bash
cd <repo> && pnpm install --frozen-lockfile && pnpm build:cli
export DUCKBRAIN_HOME_ROOT=$(mktemp -d)
node bin/duckbrain.js tables declare ns1 widgets --column id=integer --column name=varchar --primary id
node bin/duckbrain.js http --port=47347 --auth=none &   # then, once /health is up:
curl -s -X POST localhost:47347/api/ns/ns1/tables/widgets -H 'content-type: application/json' -d '{"id":1,"name":"alpha"}'
curl -s 'localhost:47347/api/ns/ns1/tables/widgets?id=eq.1'
curl -s localhost:47347/api/ns/ns1/openapi.json
```
