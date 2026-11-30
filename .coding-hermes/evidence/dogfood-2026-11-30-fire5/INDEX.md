# Dogfood evidence — fire 5, tick `duckbrain-dogfood-2026-11-30-00-00-45`

Fifth inbound dispatch of this tick (gateway census: 19:00:50, 19:29:14, 19:49:06, 20:16:18, 21:11:03).
Fires 1-4 covered HTTP + CLI + stdio-MCP real use (rows DOGFOOD-036/037), two records-only receipts, and the
install leg executed on substitute host bunker-mvp (row DOGFOOD-038 for the designated host). Product surface is
byte-identical to fire 1's measured tree (`git diff --stat 3af6fb10..HEAD -- src bin dist package.json README.md
docs skills` empty; all 45 changed paths are board/log/evidence records).

**This fire's one arm: the documented read-only SQL surface** none of fires 1-4 touched —
`duckbrain query` (README:203,217; docs/guide/cli-reference.md:255-274), plus `search-index`, `list-keys`,
`forget`, and the three saved templates.

## Contents

- `MEASUREMENTS.md` — every number this fire measured, with the exact commands and the mechanism isolation.
- `probe2.sh`, `out2/` — functional matrix on scratch ns `probe5b` (writes, SQL contract, read-only negatives,
  templates, search-index lifecycle, list-keys, forget-by-id, namespace git state).
- `probe3-realdata.sh`, `out3/` — the same verb against the SHIPPED store (`./namespaces`): scheduler
  (259,291 files / 2.73GB / 899,713 rows) and coding-hermes (20,054 files / 140MB / 247,369 rows), with
  `/usr/bin/time` wall/CPU/maxrss per run.
- `perf-attribute.js` — in-process isolation of the cost: raw `read_json` count vs the product's windowed
  `memories` view (DDL copied from `src/duckdb/query-surface.ts:418-430`). Output: `MEASUREMENTS.md` §B.
- `probe4-missingns.sh`, `out4/` — missing-namespace behaviour of five CLI read verbs.
- `config2.json` — the isolated scratch config (namespacesPath under the tick scratch root; real namespaces only
  ever read, never written).
- `timing/` — small-store `/usr/bin/time` runs (0.62-0.67s per `query` invocation = CLI startup floor).

## Rows filed from this fire

- **PERF-019** — `duckbrain query` re-parses the whole namespace on every invocation: 13.8-16.3s and 4.1-4.2GB
  RSS for `SELECT count(*)` on the shipped `scheduler` namespace (259,291 jsonl files), vs 1.9-2.1s on
  coding-hermes (20,054 files); parse dominates, the dedup window adds ~2-3.6s.
- **DOGFOOD-039** — CLI read verbs disagree on a missing namespace: `query`/`recall`/`list-keys` exit 0 with an
  empty result and no diagnostic, while `search`/`status` exit 1 with "Namespace ... does not exist" (HTTP read
  endpoints 404, GAP-025).
- **DOGFOOD-040** — `query --template` row shapes are undocumented: `per-project-status` silently returns NULL
  for priority/enabled/last_tick because it parses `embedding_text` as JSON, not `content`/`attributes`;
  `cost-series` reads `embedding_text.$.totals.estimated_cost_usd` and `attributes.$.date`.

Not filed, recorded in the log instead: `search-index --help` is interpreted as an action ("Unknown
search-index action: --help") although `query --help` works; `search-index status` reports
`gitignored:false` before the index file exists and `true` after; invalid `--domain` values are rejected with a
message that enumerates the enum (good), though the README CLI table never lists the enum.

## Install leg

Not re-run: covered by this tick's fire 4 battery on substitute bunker-mvp (fresh-install OK, tests OK 2556
passed/6 skipped, docker build+compose+deploy+ui-probe OK) whose tested tree is product-identical to this one;
the designated-host clause stays with DOGFOOD-036/DOGFOOD-038.
