# Upgrading 1.1.0 → 1.2.0 on a real namespace tree — live verification (2026-12-03)

**What this proves:** the 1.2.0 binary reads an existing 1.1.0-era namespace tree
as-is. No data migration runs, no data/audit/manifest file is rewritten, legacy
`tables/<table>.table.json` declarations still resolve, and both audit-record
shapes (pre-`contentHash` row-image records and `contentHash` records) are
accepted by the changelog census. It also records the two facts the CHANGELOG's
Upgrading section relies on: a legacy declaration still WINS over a same-name
`schema.json` entry, and `duckbrain query` cannot read declared tables.

- Measured at: `c550fdb78f2d3c97e647da8b41b02a7f89d1e61b` (`origin/main` at the
  time of measurement; worktree `/home/kara/worktrees/duckbrain-CHANGELOG-MIGRATION-001`,
  branch `wt/CHANGELOG-MIGRATION-001`).
- Build under test: `pnpm build:cli` (`tsc -p tsconfig.build.json`) from that
  commit; `bin/duckbrain.js` prefers `dist/`, so the run below exercised the
  fresh build, not a stale artifact.
- Environment: Node `v22.22.3`, pnpm `12.4.2`, scratch install root
  (`DUCKBRAIN_HOME_ROOT`), `--auth=none` daemon on `127.0.0.1:47363`.
- Both fixtures are **copies** of live namespace trees, `chmod -R a-w` after the
  copy. The live trees under `/home/kara/duckbrain/namespaces/` were only read.

## Fixtures (real trees, copied read-only)

| Tree | Created | What it carries |
|---|---|---|
| `auger-readme-20261024-232820` | 2026-10-24 (during the 1.1.0 window) | 14 legacy `tables/*.table.json`, no `schema.json`, 3 `contentHash` change records |
| `anime` | 2026-09-20/21 (before the 1.1.0 tag) | 2 legacy table declarations, 6 row-image change records (no `contentHash`) |

Both `manifest.json` files still declare namespace format `"1.0"`.

## Transcript (verbatim, one run)

```text
$ git rev-parse HEAD
c550fdb78f2d3c97e647da8b41b02a7f89d1e61b

$ node --version
v22.22.3

$ pnpm --version
12.4.2

$ pnpm build:cli
$ tsc -p tsconfig.build.json
(exit 0)

$ stat -c '%y %n' namespaces-manifest files (live tree, read-only reference)
2026-10-24 18:33:04.334549210 -0500 .../auger-readme-20261024-232820/manifest.json
2026-09-20 20:51:45.709420483 -0500 .../anime/manifest.json

$ chmod -R a-w <scratch>/home/namespaces/*
$ ls -la <scratch>/home/namespaces/*/manifest.json
-r-------- 1 kara kara 225 Sep 20 20:51 .../anime/manifest.json
-r-------- 1 kara kara 157 Oct 24 18:33 .../auger-readme-20261024-232820/manifest.json

$ sha256 baseline of data/audit/manifest files
30 <scratch>/data-before.sha256

$ grep '"version"' <scratch>/home/namespaces/*/manifest.json
  "version": "1.0",
  "version": "1.0",

$ DUCKBRAIN_HOME_ROOT=<scratch>/home node bin/duckbrain.js status --namespace=auger-readme-20261024-232820
DuckBrain Status
================
Namespace: auger-readme-20261024-232820
Path: <scratch>/home/namespaces/auger-readme-20261024-232820
Status: OK
(exit 0)

$ DUCKBRAIN_HOME_ROOT=<scratch>/home node bin/duckbrain.js status --namespace=anime
Namespace: anime
Status: OK
(exit 0)

$ DUCKBRAIN_HOME_ROOT=<scratch>/home node bin/duckbrain.js tables list auger-readme-20261024-232820
[{"name":"assumption","format":"jsonl-objects","columns":[{"name":"id","type":"varchar"},…],"primary":"id","glob":"tables/assumption.jsonl"},
 …
 {"name":"project","format":"jsonl-objects",…,"primary":"id","glob":"tables/project.jsonl"}]
(exit 0; all 14 legacy declarations listed — long JSON elided here with …)

$ DUCKBRAIN_HOME_ROOT=<scratch>/home pnpm exec tsx scripts/changelog-corrupt-census.ts \
    --root <scratch>/home/namespaces --ns auger-readme-20261024-232820,anime \
    --json <scratch>/census.json --samples 5 --jobs 1
anime	1 commits	6 changes	clean
auger-readme-20261024-232820	1 commits	3 changes	clean
root=<scratch>/home/namespaces namespaces=2 commits=2 poisoned_namespaces=0 poisoned_commits=0 errored=0 elapsed_ms=76
json=<scratch>/census.json
(exit 0)

$ cat <scratch>/census.json
{
  "root": "<scratch>/home/namespaces",
  "namespacesScanned": 2,
  "namespacesSkipped": 0,
  "commitsScanned": 2,
  "namespacesCorrupt": 0,
  "corruptCommits": 0,
  "namespacesErrored": 0,
  "corrupt": [],
  "namespaces": [
    {
      "namespace": "anime",
      "head": "96954edba11a19a979c29a2aa47d06b036a0e2fd",
      "commits": 1,
      "derivedChanges": 6,
      "corruptCommits": 0,
      "classes": {},
      "samples": [],
      "samplesTruncated": 0,
      "status": "clean",
      "error": null
    },
    {
      "namespace": "auger-readme-20261024-232820",
      "head": "fa10c0faf0b9347e6d6b62d1a90db2936dc41327",
      "commits": 1,
      "derivedChanges": 3,
      "corruptCommits": 0,
      "classes": {},
      "samples": [],
      "samplesTruncated": 0,
      "status": "clean",
      "error": null
    }
  ]
}

$ DUCKBRAIN_HOME_ROOT=<scratch>/home node bin/duckbrain.js http --port=47363 --auth=none &
[duckbrain] HTTP server started at http://127.0.0.1:47363
[duckbrain] HTTP server ready
[duckbrain] Namespace warm-up: 2 namespace(s) warmed, 0 skipped, 401ms total

$ curl -s http://127.0.0.1:47363/health   # HTTP status
200

$ curl -s 'http://127.0.0.1:47363/api/memories?namespace=auger-readme-20261024-232820&limit=1'
{"items":[{"id":"640d83b5-d7cc-42f0-b1e8-138fb3f9a6aa","key":"/auger/P-20261024233304/D-001",
"domain":"concept","content":"Question:. Decision D-001: we chose single SQLite file. …",
"attributes":{},"timestamp":"2026-10-24T23:33:04.949Z","author":"foreman-status@duckbrain.local",
"isTombstone":false,"action":"add"}],"total":2,"offset":0,"limit":1

$ curl -s 'http://127.0.0.1:47363/api/ns/auger-readme-20261024-232820/tables/option?limit=3'
[{"id":"D-001-O1","decision_id":"D-001","label":"single SQLite file","costs":"","breaks":"","active":true},
 {"id":"D-001-O2","decision_id":"D-001","label":"Postgres","costs":"","breaks":"","active":false},
 {"id":"D-001-O3","decision_id":"D-001","label":"flat JSONL only","costs":"","breaks":"","active":false}]

$ curl -s 'http://127.0.0.1:47363/api/ns/auger-readme-20261024-232820/openapi.json'
{"openapi":"3.1.0","info":{"title":"DuckBrain tables — namespace 'auger-readme-20261024-232820'",
"version":"1.2.0","description":"Generated from the declared table registry (namespaces/<ns>/tables/*…

$ curl -s 'http://127.0.0.1:47363/api/events/auger-readme-20261024-232820/stats'
{"namespace":"auger-readme-20261024-232820","activeConnections":0,"allNamespaces":[]}

$ kill <server-pid>
(exit 0)

$ re-hash and diff against the 30-file baseline
30a31
> 2cd1afa88584033fcb0c817f3220376b08f3d47d2bdcd87ddc790dc03adf667e  ./.duckbrain-audit/reads.jsonl

$ find <scratch>/home/namespaces -newer <scratch>/data-before.sha256 -not -path '*/.git/*'
<scratch>/home/namespaces
<scratch>/home/namespaces/.duckbrain-audit
<scratch>/home/namespaces/.duckbrain-audit/reads.jsonl
```

The only difference after the whole run is the daemon's own read ledger at the
NAMESPACES ROOT (`.duckbrain-audit/reads.jsonl`, host audit state). Every one of
the 30 namespace data/audit/manifest files is byte-identical, and no file inside
either namespace tree is newer than the copy.

## Legacy declaration vs. same-name `schema.json` (writable third copy)

```text
$ DUCKBRAIN_HOME_ROOT=<shadow> node bin/duckbrain.js tables declare auger-readme-20261024-232820 project \
    --column id=varchar --column name=varchar --column migrated=varchar --primary id
Declared table 'project' in <shadow>/namespaces/auger-readme-20261024-232820/schema.json (schema.json, SUPA-6).
(exit 0)

$ grep -n '"migrated"' <shadow>/namespaces/auger-readme-20261024-232820/schema.json
25:          "name": "migrated",

$ DUCKBRAIN_HOME_ROOT=<shadow> node bin/duckbrain.js tables list auger-readme-20261024-232820
legacy glob present:        1          # tables/project.jsonl
schema.json storage present: 0         # tables/project/current.jsonl absent
declared-only column present: 0        # 'migrated' absent → LEGACY declaration wins

$ mv <shadow>/namespaces/auger-readme-20261024-232820/tables/project.table.json <shadow>/project.table.json.bak
$ DUCKBRAIN_HOME_ROOT=<shadow> node bin/duckbrain.js tables list auger-readme-20261024-232820
legacy glob present:        0
schema.json storage present: 1
declared-only column present: 1        # now served from schema.json
```

## The instruction the old Migration Guide gave does not exist

```text
$ pnpm run migrate:v1
Error: ERR_PNPM_NO_SCRIPT
  × Missing script: migrate:v1
(exit 1)
```

## `duckbrain query` is memories-only

```text
$ DUCKBRAIN_HOME_ROOT=<scratch>/home node bin/duckbrain.js query \
    "SELECT key FROM memories LIMIT 1" --namespace=auger-readme-20261024-232820
columns: key
rows: 1
{"key":"/auger/P-20261024233304/seed"}
(exit 0)

$ DUCKBRAIN_HOME_ROOT=<scratch>/home node bin/duckbrain.js query \
    "SELECT id FROM project LIMIT 1" --namespace=auger-readme-20261024-232820
✗ Query failed: Catalog Error: Table with name project does not exist!
(exit 1)
```

## What this does NOT establish

- **Nothing about 1.0.x binaries.** The pre-1.1.0 tree above is read by the
  1.2.0 binary, which is what "existing data keeps working" needs; no 1.0.x
  binary was built or run.
- **No tagged 1.2.0 release.** This is `origin/main` at the commit above; the
  repository's release-readiness passes still record `NO CUT`
  ([release-evidence-2026-12-02-2035.md](../release-evidence-2026-12-02-2035.md)).
- **No write-path migration check.** The trees were read-only, so this transcript
  says nothing about how a 1.2.0 INSERT would lay out new rows beyond what the
  existing tests cover.
- The census reports `commitsScanned: 1` per tree because both fixture copies
  carry a single-commit history snapshot; it validates every audit line in that
  snapshot, not the live trees' full history.

## Reproduce

```bash
cd <repo> && pnpm install --frozen-lockfile && pnpm build:cli
S=$(mktemp -d)/home
mkdir -p "$S/namespaces"
cp -a /path/to/namespaces/auger-readme-20261024-232820 "$S/namespaces/"
cp -a /path/to/namespaces/anime "$S/namespaces/"
chmod -R a-w "$S/namespaces"/*
DUCKBRAIN_HOME_ROOT="$S" node bin/duckbrain.js status --namespace=auger-readme-20261024-232820
DUCKBRAIN_HOME_ROOT="$S" node bin/duckbrain.js tables list auger-readme-20261024-232820
DUCKBRAIN_HOME_ROOT="$S" pnpm exec tsx scripts/changelog-corrupt-census.ts \
  --root "$S/namespaces" --ns auger-readme-20261024-232820,anime --json /tmp/census.json
DUCKBRAIN_HOME_ROOT="$S" node bin/duckbrain.js http --port=47363 --auth=none &
# then: curl localhost:47363/health; curl 'localhost:47363/api/ns/<ns>/tables/option?limit=3'
```
