# PRD: Memory Fabric v0.4 — API & Surface Alignment Edition

Version 0.4, 2026-11-28. Extends v0.3 (mount-controller model, panel-folded, verdict BUILD WITH
CHANGES / no fatal flaw @ f6fc3535). v0.3's design sections carry forward unchanged — this edition
adds what Bane asked for: **the complete alignment of the DuckBrain API, the DuckBrain changes, the
Hermes API, and everything else we touch, manage, know, and understand.** Every surface below is
measured (live probe or installed source), not assumed; unverified items are marked.

---

## 1. What already exists on each side (measured today)

### DuckBrain HTTP daemon (127.0.0.1:3000, systemd `duckbrain`, healthy)

- `/health` — open (status, uptime, embedding provider health, durability mode, deadline report).
- `/metrics` — open (Prometheus).
- Everything else returns **401 `x-api-key` required** — probed live: `/openapi.json`, `/docs`,
  `/api/*` all authenticate; the API key is held in the DuckBrain service config, *not* in Hermes
  `.env` (only the sync-lane key is there). **Gap: the fabric's operator surfaces need a documented
  key-distribution path.**
- Route families (file-verified in `src/http/routes/`, names are the contract areas):
  `memories` (CRUD + hybrid/contains/timerange/as-of retrieval, pagination, valid-until),
  `namespaces` (CRUD, census, delete lifecycle, drift warning), `keys` (API-key management — the
  base for capability grants), `tables` (Supabase-style REST: declare/evolve DDL, RLS, atomicity,
  idempotent writes), `receipts` (exists today — the fabric's receipt store lands on this),
  `events` + `realtime` (event stream with cursor/replay/fanout — mount events can publish here),
  `ops`, `users`, `activity` (+ author aggregation), `compaction`, `s3` (incl. ghost listing),
  `namespace-census`, serving paths.

### DuckBrain MCP server (stdio via `bin/hermes-mcp-wrapper.sh`, 24 tools)

`remember`, `recall`, `search`, `query`, `list_keys`, `create_namespace`, `list_namespaces`,
`switch_namespace`, `forget`, `table_insert/select/update/delete`, `tables_declare`, `squash`,
`create_profile`/`list_profiles`/`select_profiles`/`update_profile`, `server_status`,
`server_http_start`, `get_compaction_stats`, `table_list`, `read_resource`/`list_resources`.
**No mount, tag, binding, or capability tools exist yet — the entire mount surface is new.**

### Hermes provider contract (installed source, measured in v0.2 session; unchanged)

`initialize(session_id, platform, hermes_home, agent_context, agent_identity, agent_workspace,
parent_session_id, user_id)` — **no chat_id/thread_id**. Hooks: `system_prompt_block`, `prefetch`,
`queue_prefetch`, `sync_turn`, `on_turn_start(remaining_tokens, model, platform, tools)`,
`on_pre_compress`, `on_session_switch(reset)`, `on_session_end`, `on_delegation`,
`get_tool_schemas`, `handle_tool_call`, `recall_status`, `identity_signature`, `backup_paths`.
`memory.provider` = single string; builtin file runs alongside as L0.

### Hermes core facts that shape the work (verified in installed source)

- Delegation forks set `skip_memory=True` (managed_worker / curator / background_review);
  `agent_init._init_memory` treats it as skipping the external provider while the builtin memory
  toolset still loads.
- The session store carries chat_id/thread_id (the DF-2026-24 join); the gateway stamp
  (profile/platform/chat/thread) is where canonical identity comes from.
- Provider caches are prefix caches: churn in a tail-appended prefetch payload does not invalidate a
  cached system prefix — but only under the v0.3 placement invariants (§3 v0.3).

## 2. Alignment matrix — every change, on the side that owns it

### A. New DuckBrain API surface (the build)

| # | Addition | Shape | Serves |
|---|---|---|---|
| A1 | **Mount table** | declared table via existing `tables_declare` (columns: session_id, uri, slice_filter, mounted_at_turn, last_hit_turn, pinned, token_cost, mounted_by, ttl) — plus a typed accessor; not a new storage engine | Active Mount Table |
| A2 | **Mount controller service** | off-HTTP daemon lane next to the existing server: fast pass (deterministic rule eval on turn events), semantic pass (scheduled worker, Mount Diff emitter) | the two-speed controller |
| A3 | **Mount rules registry** | git-backed JSONL rule sets (versioned, testable), loaded by A2; rule = signal predicate → mount/reslice/unmount action | "load 5 recent completed tasks on project load" as a rule |
| A4 | **`mount_session` MCP tool** | new MCP verb taking capability token + tags; validates against A5 before any mount | delegation children (skip_memory workaround) |
| A5 | **Capability tokens** | extends `keys` route: fork-issued, expiring, URI-allowlisted (⊆ parent's mounted catalog), read-only, budget-ceiling, dies with child | mount_session security |
| A6 | **Provenance write validation** | extends `remember`/`table_insert` write path: closed-enum `kind`, canonical `project` mandatory, size caps, one-decision-per-record, content-hash idempotency, snapshot citation | many-to-many store integrity |
| A7 | **Filter views / query planner** | extends `query`/`recall`: `Source × Filter × Mode` views over tagged records | CoS + coding views |
| A8 | **Tag & binding registry** | session→(profile, platform, chat, thread, project, task, mode) bindings, graded declared/verified/unknown; source = gateway session store join (DF-2026-24) | identity, fail-closed |
| A9 | **Mount events on the event stream** | publish mount/reslice/unmount to existing `events`+`realtime` (cursor/replay) | observability, debugging |
| A10 | **Receipts extension** | extends existing `receipts` route: per-turn pack receipts + mount diffs + guard metrics (pin accretion, restatement rate, unscoped writes, supersession rate) | §6 eval + anti-ossification alarms |

### B. Hermes-side changes (the shim + core asks)

| # | Change | Where |
|---|---|---|
| B1 | Slim the provider shim: relay identity + session-store join on `initialize`; render prefetch payload (tail-append-only, never re-rendered); stable system base via `system_prompt_block` | deployed plugin (~/.hermes/plugins/duckbrain — reconcile with repo first, DF-2026-25) |
| B2 | Fast-pass turn signal relay: `sync_turn`/`on_turn_start` feed (paths touched, cwd, ticket ids, remaining_tokens) to A2 — shim forwards, controller decides | shim |
| B3 | `on_pre_compress` → consolidation trigger only | shim |
| B4 | `get_tool_schemas` exposes `mount_session` (A4) to children only when a capability token is present | shim |
| B5 | Upstream ask 1: chat_id/thread_id on the provider contract (already filed as DF-2026-24) | hermes core |
| B6 | Upstream ask 2: delegation tag relay / stop hardcoding `skip_memory=True` for tagged forks | hermes core (issue to file) |
| B7 | Config: `memory.provider=duckbrain` stays; new `memory_fabric.*` settings live in DuckBrain's own config, NOT Hermes config (single-string constraint respected) | config |

### C. Everything else we touch, manage, know (the ops circumference)

- **Identity store**: the gateway session store becomes a *read* dependency of DuckBrain (A8). The
  join is temporary until B5 lands; document it as such in both repos.
- **Derivation lanes**: semantic pass and derivers run on a subscription cadence (off critical
  path) — needs a lane in the scheduler with its own budget; model choice for the semantic pass is
  an open decision (cheap sub lane; NOT the session's own model).
- **Eval harness**: 40-query fixed set (v0.2 §13) + mount classes (wrong-mount rate, cold-unmount
  accuracy, reslice precision, ossification guards) — runs on a cron, writes receipts.
- **Crons/automation**: existing DuckBrain sync lanes keep working; new lanes for semantic pass +
  eval + ossification watchdog (alarm on sustained pin accretion).
- **Credentials**: DuckBrain HTTP key distribution (operator surfaces, A10 dashboards) needs a
  documented path today — currently only the service config holds it.
- **Repos in play**: `duckbrain` (A1–A10, shim), `auger` (AUG-216 packet/locator format), `hermes`
  upstream (B5/B6), `operator`/scheduler (lanes for A2 semantic pass + eval), specs repo
  (coding-hermes-director stays the spec source).
- **Migration/back-compat**: builtin file untouched (L0); existing DuckBrain records get a
  backfill pass to add `kind`/`project` tags or land in the quarantined unscoped namespace
  (write-ineligible until classified) — no silent reclassification.
- **What we must know / watch**: prompt-cache behavior per provider (the prefetch-channel claim is
  verified for prefix caches; re-verify per provider on switch), embedding lane health (qwen3-embed
  8b @ openai-compat, $2/day brake), DuckBrain durability mode (buffered), and the stale
  `.search.rebuild.lock` class (DF-2026-16) that must not be misread as mount failures.

## 3. Phases (v0.3 §8) mapped to the alignment matrix

| Phase | Deliverable | Matrix items |
|---|---|---|
| 0 | Provider file reconciliation | DF-2026-25 (precondition) |
| 0.5 | Identity binding + shim slim-down | A8, B1, B2 (fail-closed per v0.3 §4) |
| 1 | Provenance writes + Mount table + fast pass v1 | A1, A3, A6, A9, B2 |
| 2 | Semantic pass + Mount Diff (advisory, receipted) | A2, A10 |
| 3 | Auger connector + filter views | A7 + AUG-216 |
| 4 | Compaction re-base, unmount economics, capability tokens for children | B3, B4, A5 |
| 5 | CoS overlay composition + delegation tag relay (or MCP-only) | B4, B6, phase-5 eval |

## 4. Ticket map (updated; unchanged from v0.3 §10 except augmentation)

- **DF-2026-28..33** (duckbrain): as in v0.3 §10, now with matrix anchors — 28=A1+A3, 29=A2,
  30=A6+A7, 31=A4+A5+A8, 32=connector framework+AUG-216 consumer, 33=compaction re-base+A10.
- **DF-2026-23..27**: re-scoped to shim (B1–B4) — 23 shim integration, 24 identity join + B5,
  25 drift, 26 budgets, 27 receipts (now on the existing receipts route).
- **AUG-216** (auger): stabilize packet/locator format consumed by the connector.
- **New upstream issue** (hermes): delegation tag relay / `skip_memory` (B6) — file when phase 4
  approaches.
- **Cards**: `memory-fabric` initiative, one card per phase 0→5, unassigned until dispatch; every
  row and card cites PRD v0.4 §2 matrix anchors.

## 5. Open decisions this edition settles or surfaces

1. Settled: receipts land on the existing receipts route; mount events on the existing
   events/realtime stream; mount table is a declared table, not a new engine; capability tokens
   extend the existing keys route.
2. Surfaced, owner input welcome: semantic-pass model choice (which cheap sub lane), DuckBrain HTTP
   key distribution for operator dashboards, whether `docs`/`openapi.json` should stay key-gated
   (they are today).
3. Unchanged fatal prerequisite: canonical identity (phase 0.5) — in v0.3's amplified form: a bad
   binding now pollutes the shared many-to-many store permanently.
