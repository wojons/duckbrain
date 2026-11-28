# Memory layers: feature map for DuckBrain as the Hermes memory provider

Status: design map, not an implementation plan. Written 2026-11-28.
Owner intent: DuckBrain becomes the memory provider with a feature set comparable to Honcho's,
configurable enough to be useful, with the global layer kept and scoped layers added below it.
Related board rows: DF-2026-23 (tiers), DF-2026-24 (thread identity), DF-2026-25 (provider source
drift), DF-2026-26 (turn-aware budget), DF-2026-27 (receipts), DF-2026-14 (provider existence),
DF-2026-16 (no L1 to L2 demotion), DF-2026-17 (no recall quality gate), DB-3 (session-start
injection for other agents), DF-MCP-HTTP-001 (MCP over HTTP).

---

## 1. What "same feature set as Honcho" actually means

Grounded in Honcho's architecture page and in Hermes's Honcho provider documentation. Honcho is not
a key-value store with search; it is a **representation engine**: messages are written fast, then
background workers derive conclusions, summaries and peer cards, and a query-time agent answers from
those representations with traceable premises.

| Honcho capability | Mechanism | Relevance to us |
|---|---|---|
| Workspaces | Top-level isolation, auth per workspace | Maps to DuckBrain namespaces |
| Peers | Any entity (user, agent, NPC); representation spans sessions | Maps to author / identity, not namespaces |
| Sessions | Interaction threads with temporal bounds | Maps to our thread tier |
| Scopes | Named groups of sessions that bound recall | Maps to project tier |
| Messages | Unit of ingestion; can be documents, emails, actions | Maps to our record append |
| Deriver | Per-message background extraction of conclusions | We have nothing |
| Summarizer | Short and long session summaries | We have nothing |
| Dreamer | Periodic consolidation: dedupe, deepen, update cards | We have compaction, not reasoning |
| Dialectic | Inline agent that searches conclusions, traces premises, synthesizes | We have plain recall |
| Vector collections | Conclusions stored for semantic retrieval | We have embeddings per record |
| Config cascade | Workspace → peer → session, feature flags | We have flat env/settings |
| Batch writes | Up to 100 messages per call | We have single appends |

And the Hermes-side settings surface we would be matched against (from the Honcho provider doc):

- `recallMode`: `hybrid` (inject + tools), `context` (inject only), `tools` (tools only)
- `contextTokens`, `contextCadence`, `dialecticCadence`, `dialecticDepth`, `dialecticDepthLevels`
- `dialecticReasoningLevel`, `dialecticDynamic`, `dialecticMaxChars`, `dialecticMaxInputChars`
- `writeFrequency` (async / turn / session / N), `saveMessages`, `messageMaxChars`
- `observationMode` (directional / unified) plus a per-peer `observation` block
- `sessionStrategy` (per-session / per-directory / per-repo / global)
- `pinUserPeer`, `userPeerAliases`, `runtimePeerPrefix`, `a2aSessions` (gateway identity mapping)
- Five tools: profile, search, context, reasoning, conclude
- A `hermes <provider>` CLI family: status, strategy, peer, mode, tokens, identity, sync, sessions, map

That is the bar. Not all of it should be copied — several of those knobs exist to paper over a
remote multi-tenant service. But the **shape** is right: a small set of orthogonal knobs, a recall
mode, cadences, budgets, identity mapping, and reasoning depth.

---

## 2. What the Hermes provider contract gives us

Verified by reading the installed source (`agent/memory_provider.py`, `agent/memory_manager.py`,
`agent/agent_init_memory_provider.py`).

Available hooks:

| Hook | What we can do with it |
|---|---|
| `initialize(session_id, **kwargs)` | Bind profile, platform, agent context, workspace, parent session |
| `is_available()` / `unavailable_reason()` | Fail-open readiness gate |
| `system_prompt_block()` | Static text, cached |
| `prefetch(query, session_id)` | Per-turn injected context; must be fast, background-fill |
| `queue_prefetch(...)` | Background recall after a turn |
| `recall_status()` | What the LAST prefetch injected |
| `sync_turn(user, assistant, session_id, messages, turn_author)` | Persist a completed turn |
| `on_turn_start(turn_number, message, remaining_tokens, model, platform, tool_count, author_*)` | Live budget signals |
| `on_session_switch(new_session_id, parent_session_id, reset, rewound)` | Rebind on reset / resume / branch |
| `on_session_end(messages)` | Boundary extraction |
| `on_pre_compress(messages)` | Extract before compression; can checkpoint |
| `on_delegation(task, result, child_session_id)` | Observe child work from the parent |
| `identity_signature()` | Bust a cached agent when identity mapping changes |
| `get_tool_schemas()` / `handle_tool_call()` | Expose our own tools |
| `get_config_schema()` / `save_config()` | Declarative settings UI |
| `backup_paths()` | Let Hermes back up our state |

Contract limits that shape the design:

1. **No chat or thread identity.** A grep for `chat_id` / `thread_id` across the memory surface
   returns zero occurrences. We get `session_id` and `platform`. Thread-scoped memory therefore
   needs a join back to the session store (DF-2026-24), and that join must fail open.
2. **One external provider at a time.** `memory.provider` is a single string, so all tiers live
   inside one provider. The built-in file memory keeps running alongside, which is exactly the
   global layer.
3. **`prefetch` is on the critical path.** Recall must be background-filled and cached; a blocking
   query would add latency to every turn.
4. **Profile multiplexing.** One gateway process serves several profiles; the provider must bind
   all state from `hermes_home` at initialize and never rebind per call.

---

## 3. The feature map

Legend for **Where**: `BAKED` = in the provider, always on · `CFG` = provider setting ·
`SVC` = companion service or worker (needs its own process) · `CORE` = requires a Hermes core change ·
`ROW` = already covered by a board row.

### A. Layers and scoping

| # | Feature | Honcho equivalent | DuckBrain today | Where | Phase |
|---|---|---|---|---|---|
| A1 | Global layer | Workspace-level memory | Built-in MEMORY.md, 20k chars, full | BAKED | 0 |
| A2 | Thread layer (chat/topic) | Session | None | CFG + join | 1 |
| A3 | Project layer | Scope | One namespace chosen at init, no second tier | CFG | 1 |
| A4 | Task / working set | Recent messages | None | BAKED | 2 |
| A5 | Long-term corpus | Vector collections | Namespaces + embeddings, tool access only | BAKED (tools) | 1 |
| A6 | Scope cascade (project default, thread override) | Workspace → peer → session | None | CFG | 3 |
| A7 | Per-tier budget | `contextTokens` | One flat char constant | CFG | 1 |
| A8 | Promotion (thread → project → global) | Dreamer / cards | Manual only | CFG | 3 |
| A9 | Demotion (global file → ledger) | — | DF-2026-16, closed as design only | CFG | 2 |
| A10 | TTL / expiry per tier | — | `valid_until` exists on records, unused by provider | CFG | 3 |

### B. Write path

| # | Feature | Honcho equivalent | DuckBrain today | Where | Phase |
|---|---|---|---|---|---|
| B1 | Persist each turn | `saveMessages` | Not implemented (`sync_turn` no-op) | BAKED | 2 |
| B2 | Write cadence | `writeFrequency` async/turn/session/N | — | CFG | 2 |
| B3 | Batch append | 100-message batches | Single append | BAKED | 2 |
| B4 | Message size cap and chunking | `messageMaxChars` | — | CFG | 2 |
| B5 | Turn author attribution | `turn_author` | Not read | BAKED | 2 |
| B6 | Bot / A2A turn isolation | `a2aSessions` | — | CFG | 4 |
| B7 | Write-time PII / secret scrub | Dashboard + `honcho_conclude` PII class | Scrub exists in some ingesters only | SVC | 3 |
| B8 | Idempotent re-ingest | — | REST idempotency row open | SVC | 3 |

### C. Derivation and reasoning

| # | Feature | Honcho equivalent | DuckBrain today | Where | Phase |
|---|---|---|---|---|---|
| C1 | Session summary | Summarizer | None | SVC | 3 |
| C2 | Short vs long summary | Summarizer tiers | None | SVC | 3 |
| C3 | Conclusions (derived facts) | Deriver | Decisions live in Auger, not here | SVC | 3 |
| C4 | Conclusion provenance to premises | Dialectic trace | Record-level provenance only | SVC | 3 |
| C5 | Peer / entity card | Peer card + Dreamer | None | SVC | 4 |
| C6 | Consolidation pass | Dreamer | Compaction only (storage, not meaning) | SVC | 4 |
| C7 | Contradiction detection | Dreamer reconcile | None | SVC | 4 |
| C8 | Query-time synthesis | Dialectic chat | None | CFG (optional) | 3 |
| C9 | Reasoning depth levels | `dialecticReasoningLevel` | — | CFG | 3 |
| C10 | Compress-time extraction | — | Hook exists (`on_pre_compress`), unused | BAKED | 2 |
| C11 | Delegation observation | — | Hook exists, unused | BAKED | 3 |

### D. Recall and assembly

| # | Feature | Honcho equivalent | DuckBrain today | Where | Phase |
|---|---|---|---|---|---|
| D1 | Semantic recall | Vector over conclusions | `?q=` over records | BAKED | 0 |
| D2 | Keyword / FTS recall | — | Offline index with known defects | BAKED | 0 |
| D3 | Exact key lookup | — | Yes, strongest path | BAKED | 0 |
| D4 | Prefix / family scan | — | Yes | BAKED | 0 |
| D5 | Hybrid fusion with score floors | — | Ad hoc | CFG | 2 |
| D6 | Rerank / MMR diversity | — | None | CFG | 2 |
| D7 | Multi-candidate expansion | Dialectic multi-pass | Not in provider | CFG | 2 |
| D8 | Budget-aware truncation | `contextTokens` | Fixed constant | CFG | 1 |
| D9 | Recall mode hybrid/context/tools | `recallMode` | Prefetch only | CFG | 1 |
| D10 | Cadenced refresh | `contextCadence` | Per turn, cached by query string | CFG | 2 |
| D11 | Cold vs warm prompt strategy | Cold/warm dialectic | None | SVC | 3 |
| D12 | Skill matching in pack | — | Present (keyword) | BAKED | 0 |
| D13 | Receipts: what was injected, why | `recall_status` | Counter only | CFG | 1 |
| D14 | Quality gate with denominators | — | DF-2026-17 pending | SVC | 2 |

### E. Identity and isolation

| # | Feature | Honcho equivalent | DuckBrain today | Where | Phase |
|---|---|---|---|---|---|
| E1 | Per-profile isolation | Workspaces | Namespace from env/workspace | BAKED | 0 |
| E2 | Per-chat / per-thread identity | Session + peer | Missing (contract gap) | CORE + join | 1 |
| E3 | Multi-human chat attribution | Peer mapping | `turn_author` unused | BAKED | 2 |
| E4 | Identity aliases | `userPeerAliases`, `runtimePeerPrefix` | None | CFG | 4 |
| E5 | Observation direction (who models whom) | `observeMe` / `observeOthers` | None | CFG | 4 |
| E6 | Agent self-representation | AI peer card | None | SVC | 4 |
| E7 | Cross-profile shared memory | Explicit provider | Separate namespaces, no sharing | CFG | 4 |

### F. Governance and operations

| # | Feature | Honcho equivalent | DuckBrain today | Where | Phase |
|---|---|---|---|---|---|
| F1 | Retention policy per tier | Server-side config | S3 lifecycle only | CFG | 3 |
| F2 | Redaction and audit of writes | Dashboard | Append-only audit lines | BAKED | 2 |
| F3 | Quota / spend guard | — | None | CFG | 3 |
| F4 | Backup and restore of provider state | — | S3 sync, restore drill row open | SVC | 3 |
| F5 | Health and degradation surface | `status` CLI | `/health`, fail-open in provider | BAKED | 0 |
| F6 | Migration between providers | `migrate` | None | SVC | 4 |
| F7 | Eval harness for recall | — | None | SVC | 2 |

### G. Surfaces

| # | Feature | Honcho equivalent | DuckBrain today | Where | Phase |
|---|---|---|---|---|---|
| G1 | Config schema for the UI | implicit | None | BAKED | 1 |
| G2 | Tool set | profile/search/context/reasoning/conclude | MCP server, separate | BAKED | 2 |
| G3 | CLI family | `hermes <provider> ...` | None | CORE-ish | 3 |
| G4 | HTTP + MCP serving | API | Yes, MCP-over-HTTP pending | ROW | 2 |
| G5 | Session mapping command | `map`, `sessions` | None | CFG | 3 |

---

## 4. Proposed settings surface

Declared through `get_config_schema()` so the settings UI and `hermes memory setup` can render it.
Every key has a default that reproduces today's behaviour, so enabling the new provider changes
nothing until a knob is moved.

| Key | Default | Purpose |
|---|---|---|
| `recallMode` | `hybrid` | `hybrid` / `context` / `tools` |
| `tierBudget.global` | `0` (builtin owns it) | Chars reserved for the global block |
| `tierBudget.thread` | `1500` | Thread tier cap |
| `tierBudget.project` | `1200` | Project tier cap |
| `tierBudget.task` | `800` | Working-set cap |
| `tierBudgetFloor` | `300` | Minimum per enabled tier |
| `tierBudgetCeiling` | `4000` | Hard cap for one pack |
| `budgetFromTokens` | `true` | Derive pack size from `on_turn_start.remaining_tokens` |
| `contextCadence` | `1` | Turns between non-cached tier refreshes |
| `recallCadence` | `1` | Turns between semantic lookups |
| `rerank` | `off` | `off` / `mmr` / `cross-encoder` |
| `multiCandidate` | `3` | Candidates per tier before trimming |
| `summarize` | `session-end` | `off` / `session-end` / `cadence` |
| `deriveConclusions` | `off` | Enables the derivation worker |
| `conclusionBudget` | `400` | Chars of conclusions in the pack |
| `cards` | `off` | Entity/peer cards |
| `writeTurns` | `async` | `off` / `async` / `turn` / `session` / N |
| `writeScrub` | `secrets` | `off` / `secrets` / `secrets+pii` |
| `threadIdentity` | `session-join` | `off` / `session-join` / `native` when the field lands |
| `observation` | `unified` | `directional` / `unified` |
| `retention.thread` | `180d` | Thread tier TTL |
| `retention.task` | `7d` | Working-set TTL |
| `promotion` | `manual` | `manual` / `evidence-backed` |
| `receipts` | `on` | Write injection receipts |
| `qualityGate` | `off` | Fail loudly when recall precision drops below a floor |

Design rule: any knob that costs an LLM call is **off by default**. Cadence, budget and mode knobs
are free and can default to "something useful". This is the same discipline Honcho follows with
`dialecticCadence`, and it is what keeps a memory provider from becoming a token tax.

---

## 5. Baked in vs companion service

The question is not "which features are nice" but "which features need a process that outlives a
turn". A provider hook runs inside the agent's turn and must return fast; anything that reasons over
history has to happen elsewhere.

**Baked into the provider** — cheap, per-turn, no extra process:

- Tier selection, budgets, truncation, packing (A2–A9, D8)
- Exact, prefix, keyword and cached-vector recall (D1–D5)
- Receipts and `recall_status` (D13)
- Turn persistence with async flush (B1–B5)
- Compress-time extraction (C10)
- Identity from the session join (E2 partially)
- Config schema, tools, health (G1, G2, F5)

**Companion service** — needs its own loop, queue, or schedule:

- Session summaries and long-form rollups (C1–C2)
- Conclusion derivation and contradiction reconcile (C3–C7)
- Entity cards (C5)
- Query-time synthesis / dialectic (C8–C9)
- Quality gate harness with a fixed query set (D14, F7)
- Backup/restore drills and migration (F4, F6)
- Scrub-and-reingest of historical data (B7)

**Needs Hermes core**:

- `chat_id` / `thread_id` (or an opaque session-context map) in `initialize` and `on_turn_start` (E2)
- A per-tier budget concept, if we want Hermes's own truncation to respect it
- A provider CLI namespace (G3)

The companion services are the "mini app" layer: small, single-purpose, each with its own durable
state and its own failure mode, talking to the same HTTP API the provider uses. They must never be
on the turn's critical path — the provider reads whatever they last wrote and degrades to the
previous value when they are down. Concretely: a summarizer worker, a derivation worker, and an
eval runner. Three processes, not one monolith.

---

## 6. Layering for "small things"

The point of tiers is that a small thing (a thread's decision, a one-line preference, a project path)
should be findable without competing with a 1.6 GB specification corpus.

Proposed shape for a gateway chat turn:

| Tier | Contents | Budget | Written by | Read by |
|---|---|---|---|---|
| L0 global | Durable cross-profile rules, standing preferences | builtin file, 20k chars | agent, human review | always injected |
| L1 thread | What this chat/topic decided, open questions, current state | ~1500 chars | provider on turn end | every turn in that thread |
| L2 project | Authoritative paths, goals, known pitfalls for the active project | ~1200 chars | lane/agent writes | when a project resolves |
| L3 task | Active task id, evidence pointers, next action | ~800 chars | in-session | while a task is open |
| L4 corpus | Records, specs, history | unbounded | ingesters | on demand via tools / recall |

Ordering rule: smallest scope first, then wider, stopping at the ceiling. A turn with a nearly full
context gets L0 and L1 only; a turn with room gets all four. Nothing is silently dropped without a
receipt saying it was dropped.

Promotion: a fact moves up a tier only when it is (a) cited by more than one thread, or (b) explicitly
promoted, or (c) contradicted nowhere for N days. Demotion: L0 entries move to L2/L4 with a pointer
line, which is DF-2026-16's design.

---

## 7. Phases mapped to work

| Phase | Work | Rows |
|---|---|---|
| 0 | Reconcile provider source so the loaded file is the repo file; pin a test | DF-2026-25 |
| 1 | Tier model + thread identity + turn-aware budgets + receipts + config schema | DF-2026-23, -24, -26, -27 |
| 2 | Turn persistence, hybrid fusion, rerank, recall mode, compress-time extraction | new rows |
| 3 | Summarizer + derivation services, conclusion budget, retention, quality gate | DF-2026-17, new rows |
| 4 | Cards, identity aliases, observation modes, consolidation, migration | new rows |
| 5 | Provider CLI, MCP-over-HTTP serving, eval dashboard | DF-MCP-HTTP-001, new rows |

Sequencing rule: phase 1 must land before phase 3, because the derivation services write into tiers
that do not exist until the tier model does. Doing it the other way produces summaries with nowhere
to live and a second migration.

---

## 8. Open questions

1. **Does Hermes's built-in file keep its 20k budget, or shrink** once tiers exist? Shrinking it
   frees context but moves the same content into a tier that must then always be loaded.
2. **Is thread identity acceptable as a session-store join**, or do we insist on the core field
   first? The join works today and fails open; the field is cleaner but outside our release control.
3. **Conclusions vs Auger decisions.** Auger already records binding decisions with provenance.
   A second derivation engine in DuckBrain risks two truths. Either DuckBrain stores conclusions as
   pointers to Auger decision ids, or it derives only what Auger never sees (personal preference,
   thread state).
4. **Who pays for derivation.** A summarizer and a deriver are LLM calls per session. The fleet is
   already concurrency-bound; this work belongs on a subscription lane with a cadence, not on every
   turn.
5. **Retention and privacy by tier.** A thread tier holding private conversation must not be
   retrievable from a project or public context. That is a namespace and key-prefix boundary, not a
   prompt instruction.
6. **What "useful" is measured against.** Today there is no number. DF-2026-17's benchmark is the
   gate: until a fixed query set scores, every claim about the new layers is an impression.
