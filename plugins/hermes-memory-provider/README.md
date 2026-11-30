# hermes-memory-provider — DuckBrain as Hermes' memory channel

Makes the DuckBrain ledger an **automatic** memory channel for Hermes instead of a
toolbox the model has to remember to open.

## Why

The ledger held the fleet's durable facts, but `~/.hermes/config.yaml` had
`memory.provider: ''`, so the only automatic channel was the injected
`MEMORY.md` file (19,945 / 20,000 chars). Every fact the agent "remembered"
came from that file; DuckBrain was reached only when the model chose to call an
MCP tool, which in practice meant it was written by cron and read by nobody.

## What it does

| Hook | Behaviour |
|---|---|
| `is_available()` | token file present + `GET /health` answers within 1.5 s |
| `initialize()` | resolves the **global** namespace (`DUCKBRAIN_NAMESPACE`, else `agent_workspace`, else basename(cwd) when that namespace directory exists, else `hermes-memory`) and then the **project** namespace when it is distinct; selects the interactive or cron/scheduler starting budget; records `hermes_home` for the session-record join |
| `on_turn_start()` | stores `remaining_tokens` and derives the per-turn character budget, clamped to the configured floor and ceiling; older callers that omit it keep the starting budget |
| `on_session_switch()` | rebinds the session identity: `reset=True` drops the memo and cached packs so the next build resolves the new record lazily; `reset=False` (resume/branch/compression) rebinds and reads the new session's record immediately |
| `system_prompt_block()` | one line telling the model the ledger is live and must be checked before asserting durable facts |
| `queue_prefetch()` | background thread → one `GET /api/memories?namespace=…&q=…&limit=6` per active tier, cached per query (90 s TTL) |
| `prefetch()` | returns the cached pack, never blocks the turn |
| `recall_status()` | counts what the **last** pack injected (from the last receipt), `None` before the first pack |
| `on_pre_compress()` | hands the compressor a compact digest so the ledger state survives context compaction |
| `sync_turn()` | deliberately a **no-op** — durable user-content writes stay with the foreman/cron sync (a per-turn writer is what produced 16k junk namespaces) |
| `get_tool_schemas()` | empty — the duckbrain MCP server already exposes the tool surface |

## Tiered recall scopes

One prefetch can carry up to three layers. The global layer is the historical
single namespace and keeps its historical block format **byte-for-byte**; the
scoped layers are added only when they resolve and return records.

| Tier | Namespace source | Block |
|---|---|---|
| global | `DUCKBRAIN_NAMESPACE` → `agent_workspace` → basename(cwd) → `hermes-memory` | `<duckbrain-recall namespace="…" records="…">` (no `scope` attribute) |
| project | `DUCKBRAIN_PROJECT_NAMESPACE` → `agent_workspace` → basename(cwd), only when different from global | `<duckbrain-recall scope="project" namespace="…" records="…">` |
| thread | session record `chat_id` + `thread_id` from `<hermes_home>/state.db` (`DUCKBRAIN_STATE_DB` overrides), `f"thread-{safe-identity}"`, only when an identity resolves | `<duckbrain-recall scope="thread" namespace="…" records="…">` |

- **Independent budgets.** The global tier keeps the full
  `on_turn_start()` budget. Each scoped tier defaults to
  `clamp(global_budget // 4, 100, 400)` characters for its record lines.
  Override one tier without moving the others with
  `DUCKBRAIN_PROJECT_TIER_BUDGET` or `DUCKBRAIN_THREAD_TIER_BUDGET` (positive
  integer, read at build time).
- **Independent fetches.** Every tier issues its own bounded
  `GET /api/memories` for its own namespace, in global → project → thread
  order. If a scoped tier is unavailable or empty it contributes no block.
- **Global immunity.** The global block is built first and is never reordered,
  retagged or reformatted by a neighbouring tier. Removing the project or
  thread tier leaves the global block byte-identical, and a global-only pack is
  exactly the legacy output.
- **Thread identity comes from the session record.** `resolve_thread_identity()`
  joins the current session id to `sessions.chat_id` / `sessions.thread_id` in
  `<hermes_home>/state.db` (see [Thread tier identity](#thread-tier-identity-df-2026-24)
  below). The join is a workaround for a missing upstream field and is guarded:
  any failure means the thread tier is absent, never an exception.
- **One receipt.** A multi-tier pack still writes exactly one receipt, and its
  `keys` field is the deduplicated union of every injected record key. The key
  prefix, `event` domain and once-per-build rule are unchanged.

## Thread tier identity (DF-2026-24)

Hermes hands a memory provider a `session_id` and a `platform`, not the chat or
thread that session belongs to. The thread tier therefore joins the session
record itself:

```sql
SELECT chat_id, chat_type, thread_id FROM sessions WHERE id = ?
```

- **Location.** `<hermes_home>/state.db`, where `hermes_home` comes from
  `initialize()`. `DUCKBRAIN_STATE_DB` overrides the full path for hosts whose
  store lives elsewhere. The database is opened with
  `sqlite3.connect("file:<path>?mode=ro", uri=True, timeout=1.0)` — read-only,
  never created, never written.
- **Guard.** `sqlite3` is imported lazily inside the join. Any failure — missing
  file, missing record, locked/busy database, permissions, malformed row, or a
  raising reader — returns `None` after at most ~1 second. `None` means the
  thread tier is absent: the pack is the normal global/project pack and no
  exception reaches the turn. A record with both `chat_id` and `thread_id`
  blank is also treated as no identity.
- **Identity.** Non-blank ids are joined as `chat_id:thread_id` and passed
  through the existing safe segment, giving a namespace such as
  `thread-chat-a-thread-1`. Different `(chat, thread)` pairs therefore get
  different tiers; equal pairs get exactly the same tier. A chat-only record
  still gets a stable tier keyed on its `chat_id`.
- **Memoization.** The resolved identity is cached per `session_id`, including
  a negative `None` result, so a turn does not re-open the store. `initialize()`
  and every session switch invalidate it.
- **`on_session_switch`.** `reset=True` is a genuinely new conversation: the
  memo and cached packs are dropped, and the next build resolves the new
  session's record (or degrades to global-only). `reset=False` is a
  resume/branch/compression: the provider rebinds to the new `session_id` and
  reads its own record immediately, so a new session in the same thread
  recovers the same tier. The hook never builds a pack.
- **This is a workaround.** The upstream Hermes contract should pass `chat_id`
  and `thread_id` (or an opaque `session_context` mapping) into
  `MemoryProvider.initialize()` and `on_turn_start()`. That request is recorded
  as board row **DF-2026-35** on the duckbrain board. When it lands, delete the
  provider-side join and read the ids from the hook arguments instead.

## Injection receipts

The pack is no longer opaque. Every pack build (`queue_prefetch` → the
background `_build_pack`) writes **exactly one receipt** to DuckBrain, so the
operator and the next turn can answer *"which memories did you load, and why"*
without re-running the query by hand.

- **Key prefix** (documented contract):
  `/receipts/<namespace>/<session-id>/<utc-timestamp>`
  e.g. `/receipts/hermes-memory/smoke-20261028/2026-11-30T06:52:07Z`
- **Record:** domain `event`, `content` = a JSON string with

  | field | meaning |
  |---|---|
  | `session` | session id the turn belongs to |
  | `scope` | DuckBrain namespace the pack was read from |
  | `keys` | ledger keys actually injected (empty when nothing was) |
  | `records` | `len(keys)` — the number `recall_status()` reports |
  | `characters_used` | `len(pack)` — what the injection cost |
  | `budget_remaining` | this turn's budget minus `characters_used` |
  | `reason` | `""` when records were injected, else a cause: `no-records-returned`, `provider-down`, `no-query`, `no-token` |
  | `query` | the (truncated) query the pack was built for |
  | `timestamp` | UTC stamp, same value as the key suffix |

- **Read back** through the existing HTTP API (no server changes):

  ```bash
  curl -s -H "x-api-key: $TOKEN" \
    "http://127.0.0.1:3000/api/memories/key/receipts/hermes-memory/<session>/<stamp>"
  # recent receipts for a namespace:
  curl -s -H "x-api-key: $TOKEN" \
    "http://127.0.0.1:3000/api/memories?namespace=<ns>&prefix=/receipts/&limit=20"
  ```

- **One per turn, never two.** The write lives in `_build_pack`, the single
  place where a turn's outcome is known — never in `prefetch()`, because a
  cache hit is the same turn and a second receipt would double-count it.
- **Fail open.** The POST is bounded (`DUCKBRAIN_RECEIPT_TIMEOUT`, default 3 s,
  capped below `DUCKBRAIN_TIMEOUT`) and every failure is counted and swallowed.
  The receipt is also kept in memory (`_last_receipt`), so `recall_status()`
  stays honest when the durable write could not land.

## Invariants

- **Fail open.** Every call is bounded (`DUCKBRAIN_TIMEOUT`, default 6 s) and every
  exception returns `""`. A dead DuckBrain must never block or break a turn.
- **Bounded pack.** The global layer uses at most 10% of the estimated
  remaining context, clamped to 300–2,000 chars, with a prefix guarantee — a
  pack that spills its cap silently loses the middle records. The interactive
  and cron/scheduler starting budgets remain 1,200 and 600 chars respectively
  when `remaining_tokens` is unavailable. Scoped tiers are bounded separately
  (see above) and never consume the global layer's envelope.
- **No user writes — one narrow exception.** `sync_turn()` stays a no-op:
  durable user content belongs to the foreman/cron sync. The only thing a turn
  writes is its injection receipt (observability only, one per pack build).
- **Additive.** Hermes keeps the built-in provider active; this adds a second
  channel. `MEMORY.md` is not replaced.

## Context-aware budget

At four estimated characters per token, `on_turn_start()` derives the character
budget as `remaining_tokens * 4 // 10`, then applies the floor and ceiling. A
turn with little context receives the floor; a turn with ample context never
receives more than the ceiling. Zero and negative values also resolve to the
floor. If `remaining_tokens` is omitted or `None`, the budget selected by
`initialize()` is retained.

The defaults are **300 chars floor** and **2,000 chars ceiling**. Set
`DUCKBRAIN_BUDGET_FLOOR` or `DUCKBRAIN_BUDGET_CEILING` to override either limit;
both are read at runtime on each budget derivation, not only at module import.

## Install

```bash
cp -r plugins/hermes-memory-provider ~/.hermes/plugins/duckbrain
hermes config set memory.provider duckbrain
hermes memory status          # expect: Provider: duckbrain / available ✓
```

Takes effect for sessions started after the change (a running gateway picks it
up when it next constructs an agent). Cron sessions pass `skip_memory=True` by
design, so fleet ticks do not use the provider.

## Smoke test

```bash
/home/kara/.hermes/hermes-agent/venv/bin/python plugins/hermes-memory-provider/smoke_test.py
```

Expected: `available: True`, a `<duckbrain-recall>` pack of ~1,200 chars, a
`on_pre_compress` block of similar size, a fail-open empty string against a dead
port, and `stats()` with `failures: 0`.

## Known limits

- **Recall quality is unmeasured** (board row DF-2026-17): `q=cooldown` returns
  sync-status noise rather than doctrine, and `q=zzzznothinglikethis` returns
  three records. Until that gate exists, treat the pack as pointers to verify,
  not as truth.
- **Namespace drift** (DF-2026-15): 16,251 registry entries vs 955 directories,
  98.3 % of them `auger-pytest-*` residue. Recall is only as good as the
  namespace it is pointed at.
