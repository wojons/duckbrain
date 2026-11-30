# Fire 5 measurements — `duckbrain query` (read-only SQL verb), tick duckbrain-dogfood-2026-11-30-00-00-45

Product HEAD measured: 794ff8e2f9c8e724c85628ca56c512ce51cde752 (= origin/main; product allowlist
`src bin dist package.json README.md docs skills` unchanged from 3af6fb10, the tree fires 1-4 ran).

## A. CLI end-to-end, shipped default config (`duckbrain.config.json`, namespacesPath ./namespaces)

| command | ns | rows | wall (3 runs) | maxrss |
|---|---|---|---|---|
| `duckbrain query "SELECT count(*) AS n FROM memories"` | scheduler | 899,713 | 16.33s / 13.81s / 15.78s | 4.20GB / 4.19GB / 4.08GB |
| same | coding-hermes | 247,369 | 2.05s / 1.87s | 397MB / 398MB |
| `... ORDER BY timestamp DESC LIMIT 5` | scheduler | 5 | 16.35s | 4.40GB |
| `... --template incidents-by-day` | scheduler | 0 | 15.43s | 4.40GB |
| `... --template cost-series` | scheduler | 0 | 22.58s | 6.39GB |
| `... --template per-project-status` | coding-hermes | 91 | 2.47s | 598MB |

Timing word: `/usr/bin/time -f '%e real %U user %S sys %M maxrss'`, rc captured per run in `out3/*.rc`.
`sched-topkeys` has a LIMIT so no cap note; `count(*)` runs carry the "results auto-capped at 1000 rows" stderr note.

## B. Mechanism isolation (same process, temp DB, the product's own view DDL copied from
`src/duckdb/query-surface.ts:418-430`), `perf-attribute.js`:

| ns | jsonl files | jsonl bytes | dir walk | raw `read_json` count(*) | windowed `memories` count(*) |
|---|---|---|---|---|---|
| scheduler | 259,291 | 2,734,013,313 | 352ms | 13.58s / 9.77s | 15.22s / 13.41s |
| coding-hermes | 20,054 | 140,405,047 | 35ms | 1.12s / 0.66s | 1.07s / 1.02s |

Reading: `collectNamespaceJsonl` is not the cost (0.35s). The read_json parse of the whole namespace is
(10-13.6s for 259k files), and the whole-corpus `ROW_NUMBER() OVER (PARTITION BY id ...)` dedup window adds
~2-3.6s on top. Cost tracks FILE COUNT (259k → 13.6s vs 20k → 1.1s at 20x fewer bytes), not row count alone.
`scheduler` holds 259,291 files under 5 partition dirs (e.g. `event/2026-11/` alone = 428 files) for 899,812
live rows after dedup (1,687,990 raw rows).

## C. Small-store floor (scratch ns probe5b, 5 memories): 0.62 / 0.67 / 0.64s per `query` invocation —
the Node+CLI startup floor; nothing user-noticeable at this size.

## D. Functional matrix, scratch ns `probe5b` (`probe2.sh`, `out2/`)

- 5 `remember` writes rc=0 (domains concept/concept/person/raw_note/config); namespace auto-committed to git
  (6 commits, tracked `_audit/`, `concept/`, `config/`, `person/`, `raw_note/`, clean `git status`).
- README line 217 example → `rows: 2` with the two `/projects/*` keys and timestamps.
- `count(*)` → 5; `LIKE '/projects/%'` → 2; `--limit=2` → 2 rows (cap note says "auto-capped at 2 rows");
  `--limit=5000` → clamped, 5 rows, note says 1000.
- `SELEC key FROM memories` → rc=1 `Statement rejected: only read-only SELECT statements are allowed (got 'selec')`.
- `INSERT`/`DELETE`/`DROP` → rc=1 with the full read-only rejection message. Read-only promise holds.
- Templates: `per-project-status` returned the `/fleet/projects/alpha/status` row with
  `priority/enabled/last_tick` NULL although its content was `{"state":"green","owner":"dogfood"}` (the template
  parses `embedding_text` as JSON, not `content`/`attributes` — undocumented); `incidents-by-day` and
  `cost-series` → 0 rows on a namespace without those key shapes.
- `search-index status` (no index) → `indexExists:false, gitignored:false`; `rebuild` → `rowCount 5,
  sourceFiles 5, durationMs 215`; `status` → `indexExists:true, gitignored:true`; `search beta` → 1 hit
  (score 0.8199); `search zzznotpresent` → `No memories found`.
- `list-keys` → 5 keys tree; `recall --key=/notes/misc` → id `af9b5f45-...`; `forget <id>` → `✓ Forgotten ...`;
  `query` after forget → 4 rows (tombstone excluded).

## E. Missing-namespace matrix (`probe4-missingns.sh`, `out4/`), namespace `ns-typo-typo`

| verb | rc | body |
|---|---|---|
| `query "SELECT count(*) FROM memories"` | 0 | `columns: ` / `rows: 0`, zero stderr |
| `recall` | 0 | `No memories found` |
| `list-keys` | 0 | `No keys found` |
| `search hello` | 1 | `✗ Namespace 'ns-typo-typo' does not exist` |
| `status` | 1 | `Error: Namespace 'ns-typo-typo' does not exist. Run 'duckbrain namespace list' ...` |

No namespace directory was created by any of them. HTTP read endpoints 404 on unknown namespaces
(`docs/api/http-api.md`, GAP-025), so the CLI's silent-empty verbs are the odd ones out.

## Exclusions

- `out3/*.out` for scheduler carry real fleet keys/timestamps (`/fleet/projects/...`), all already public in the
  repo's own namespaces store; no credentials or secrets are present in any copied file.
- The 4.1GB `namespaces/scheduler` store itself is NOT copied into the evidence tree — only the measured numbers.
