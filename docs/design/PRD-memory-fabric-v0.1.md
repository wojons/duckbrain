# PRD: Memory Fabric — source-bound memory layers for Hermes

Version 0.1 (draft for panel review), 2026-11-28.
Owner: Bane. Author: Hermes (CoS plane). Status: DRAFT — not approved for build.

Related: `docs/design/memory-layers-feature-map.md` (feature inventory), board rows DF-2026-23..27,
DF-2026-16/17, DF-2026-14, DF-MCP-HTTP-001.

---

## 1. Problem

Hermes has two memory stores and no fabric between them. The built-in file is global, hard-capped
(measured at 99% of 20,000 chars for weeks) and injected into every turn of every session. The
DuckBrain ledger holds the durable record but reaches the model only when the model chooses to call
a tool. In between there is nothing: no per-thread memory, no per-project brief, no way to load the
specification context a particular task actually needs.

The result is a specific, observable failure mode: an agent in a long-lived thread re-derives
decisions it already made, while the facts that would prevent that sit in a ledger it never reads,
and the one store it always reads is full of unrelated work.

Auger already solves the "right spec for the right task" problem for specifications: it can select
and assemble the blocks a task needs, with provenance. DuckBrain already solves durable, versioned,
queryable records. Neither is wired to the other, and neither is wired to the conversation.

## 2. Goal

A memory fabric in which **each layer declares where its content comes from and when it loads**, so
that a turn receives the smallest set of correct context from the right source, and the operator can
see exactly what was loaded, from where, and why.

Success is measured, not asserted: a fixed query set must score better with the fabric than with the
built-in file alone (see §11).

## 3. Non-goals

- Replacing the built-in global file. L0 stays native Hermes and stays the always-injected layer.
- Building a second decision ledger. Auger remains the authority for binding decisions; the fabric
  reads Auger, it does not become Auger.
- Multi-tenant SaaS. One profile, one operator, several chats and projects.
- Perfect recall. The target is reliable, inspectable, bounded recall with honest receipts.

## 4. Users and scenarios

| Scenario | Today | With the fabric |
|---|---|---|
| Long-running Telegram topic with its own decisions | Re-derives; global file crowded | L1 thread pack: what this topic decided, open questions |
| Working inside one repo | Model guesses paths/conventions | L2 project brief: authoritative paths, goals, pitfalls |
| Worker picks up a board row with a spec reference | Brief carries a spec id, worker greps | L3 task pack: Auger assembles the governing blocks for that task |
| Asking "what did we decide about X" | Agent guesses or searches | L4 tool recall across records, with provenance |
| A private chat | Mixed into the same global file | Separate thread tier, isolated namespace, not injected elsewhere |

## 5. Architecture

Five parts. Only the first two are on the turn's critical path.

```
      ┌──────────── Assembler (per turn, bounded) ─────────────┐
      │  L0 global → L1 thread → L2 project → L3 task          │
      └───────▲──────────────▲───────────────▲────────────────┘
              │              │               │
      ┌───────┴──────┐ ┌─────┴──────┐ ┌──────┴───────┐
      │ Source       │ │ Source     │ │ Source       │   ← adapters, one per binding type
      │ adapter:     │ │ adapter:   │ │ adapter:     │
      │ builtin file │ │ duckbrain  │ │ auger        │
      └───────▲──────┘ └─────▲──────┘ └──────▲───────┘
              │              │               │
      ┌───────┴──────────────┴───────────────┴────────────────┐
      │ Derivation plane (off critical path): summaries,      │
      │ conclusions, cards, eval — write back into tiers      │
      └───────────────────────────────────────────────────────┘
```

1. **Layer registry** — declarative definition of L0..L4: binding, load policy, budget, TTL,
   isolation, ordering.
2. **Source adapters** — one adapter per binding *type*, not per layer. Adding a source is adding an
   adapter, not forking the assembler.
3. **Assembler** — resolves bindings for this turn, applies load policy, packs within budget,
   emits a receipt. Must complete in single-digit milliseconds when warm.
4. **Receipt store** — one record per turn: layers used, keys read, bytes, drops with reasons,
   latency, source health.
5. **Derivation plane** — background workers that summarise, derive, consolidate, and grade. They
   write into tiers and never block a turn.

## 6. Layers and source bindings

A layer's `source` is a **binding**, not a hard-coded dependency. Each layer declares an ordered list
of candidate bindings; the first available wins. This is the "multiple load options" requirement.

### L0 — global (native)

- Binding: `builtin_file` (Hermes native MEMORY.md + USER.md).
- Load: always, eager, full.
- Owned by Hermes core. The fabric never writes here; it may propose demotions (see L2/L4).

### L1 — thread (chat / topic)

What this conversation has established: decisions, constraints, open questions, current state.

Binding options, in preference order:

1. `duckbrain_table:thread_state` — one declared table, one row per thread, columns
   `thread_id, profile, platform, summary, open_questions, updated_at, revision`. Cheap single-row
   read, strongly typed, easy to diff.
2. `duckbrain_prefix:/thread/<profile>/<chat>/<thread>/` — append-only record family; read the last
   N records under the prefix. Cheaper to write, needs summarisation to stay small.
3. `duckbrain_record:/thread/<id>/current` — one record whose body is structured JSON; rewrite on
   change.
4. `external_provider` — a delegate binding for a third-party provider (e.g. Honcho) if the operator
   wants its dialectic for this layer only.

Default: (1), falling back to (2) when the table is unavailable.

- Load: eager when the thread is identified; capped at ~1500 chars; refreshed on change or cadence.
- Isolation: namespace per profile; thread content never injected into a different thread.

### L2 — project

Durable, slow-moving facts about the active project: authoritative paths, goals, invariants,
pitfalls, release state.

Binding options:

1. `duckbrain_table:project_brief` — one row per project, typed columns, single read.
2. `duckbrain_prefix:/project/<name>/` — record family of facts, packed by recency and pin flag.
3. `auger_project:<P-ID>` — Auger's decision store for that project (`status`, top decisions by
   confidence). Useful where the project *is* governed by Auger decisions.
4. `repo_file:<path>` — a checked-in brief (`AGENTS.md`, `docs/BRIEF.md`) for projects whose truth is
   in the repo, read-only.

Default: (1) then (3).

- Load: eager when a project resolves (explicit pin, workspace, or repo root); capped ~1200 chars.
- Includes a `staleness` field; a stale project brief is still injected but marked, never silently
  presented as current.

### L3 — task

The context the *current task* needs — this is Auger's job, not DuckBrain's.

Binding options:

1. `auger_task_packet:<project>` — `auger spec task-packet` / `spec context` for the resolved task,
   returning the governing blocks plus exclusions and provenance.
2. `auger_recall:<P-ID>` — scoped decision recall for a query derived from the task.
3. `board_row:<board>:<id>` — the row's acceptance criteria and evidence pointers.
4. `duckbrain_prefix:/task/<id>/` — task working state (what has been tried, evidence paths).

Default: (1), with (3) supplying the task identity and acceptance criteria.

- Load: **conditionally eager** — only when a task id resolves and only until the pack is stale;
  otherwise lazy (available as a tool). This is the layer where latency is real: an Auger query is
  not a millisecond read, so it must be cached and invalidated by task identity, not run per turn.

### L4 — corpus

Records, specs, history. Never injected wholesale.

- Binding: `duckbrain_namespaces:<list>`, `auger_corpora:<name>`.
- Load: on demand only, through tools; returns bounded excerpts with provenance.

## 7. Load policy model

Three orthogonal dimensions — this is what produces "multiple load options" without a matrix of
special cases.

**Trigger** — why the layer is consulted this turn:

| Trigger | Meaning |
|---|---|
| `always` | every turn (L0) |
| `on-scope` | a scope resolved (thread id, project root, task id) |
| `on-match` | a predicate matched (keyword, file path, task id pattern) |
| `on-cadence` | every N turns |
| `on-demand` | only when a tool is called |

**Delivery** — how it reaches the model:

| Delivery | Meaning |
|---|---|
| `eager` | in the injected pack this turn |
| `prefetch` | computed in background, delivered next turn |
| `tool` | exposed as a callable, never injected |

**Budget** — per layer, with floor and ceiling, derived from `on_turn_start.remaining_tokens` when
available (DF-2026-26). Ordering is smallest scope first; when the ceiling is hit, the *largest*
scope is dropped first and the receipt names it.

A layer definition therefore reads as one line: `L3: trigger=on-scope, delivery=prefetch+tool,
budget=800, ttl=task-revision`.

## 8. Freshness, provenance and receipts

- Every adapter returns items carrying `source`, `key`, `revision` (mtime/hash/commit), `fetched_at`.
- The assembler emits one **receipt** per turn: layers consulted, items included (key + source +
  revision), items dropped (key + reason: budget, stale, TTL, error), byte cost per layer, total
  latency per adapter, and adapter health.
- A receipt is sufficient to **reproduce** the pack from the same revisions; that is the test of
  whether the design is inspectable rather than plausible.
- Stale content is injected only when marked `stale=true` in the pack, never silently.

## 9. Failure isolation

One broken source must never empty the pack.

| Failure | Behaviour |
|---|---|
| Adapter timeout | Skip layer, receipt `dropped:timeout`, keep the rest, pack still returns |
| Adapter error | Skip layer, receipt `dropped:error`, count toward a health score |
| Source returned empty | Distinguish `empty` from `error` in the receipt; empty is a fact, error is a fault |
| All scoped layers down | Pack degrades to L0 only, plus a one-line notice |
| Derivation plane down | Tiers serve last known values; staleness marked, nothing blocks |

Circuit breaker per adapter: after N consecutive failures, stop calling it for a cooldown window and
say so in the receipt. A degraded provider must never add latency to every turn indefinitely.

## 10. Privacy and isolation

- Thread tier content lives in a per-profile namespace and is injected **only** into its own thread.
- Project and task tiers may be shared; they must not contain thread-private material.
- A promotion from L1 to L2 requires an explicit marker; derivation workers may *propose*, never
  promote silently.
- A public board row or public repo must never cite a private thread key. Provenance is recorded as
  source class, not as a private identifier.
- Retention differs per tier (thread ~180d, task ~7d, project indefinite with review, L0 human-curated).

## 11. Metrics and acceptance

Without a number, none of this is testable.

- **Fixed evaluation set**: 40 queries with expected keys/blocks and expected refusals, split into
  thread, project, task and corpus classes.
- **Primary metric**: correct-context rate at the configured budget, with denominators printed.
- **Guard metrics**: wrong-context rate (injected but irrelevant), stale injection rate, p95 assembly
  latency, receipt completeness (every turn has one), and cost per turn in tokens.
- **Acceptance**: the fabric beats L0-only on correct-context rate for thread and task classes by a
  stated margin, with no regression on wrong-context rate, and every turn receipted.
- Refusals count as answers: "no record" is a result, never a failure to be papered over.

## 12. Rollout

| Phase | Deliverable | Gate |
|---|---|---|
| 0 | Provider source reconciled so the loaded file is the repo file | DF-2026-25 |
| 1 | Layer registry + 2 adapters (builtin, duckbrain_table) + receipts | L1/L2 pack works in one thread; receipt reproduced |
| 2 | Load policy (triggers × delivery), budgets from turn tokens | budget behaviour proven by test |
| 3 | Auger adapter for L3 + task identity resolution | one real board row yields the governing spec blocks |
| 4 | Derivation plane: summariser, then conclusions | summaries improve the eval set, not just exist |
| 5 | Cards, aliases, consolidation, migration | optional; gated on eval |

## 13. Risks

| Risk | Mitigation |
|---|---|
| Latency: a slow adapter taxes every turn | prefetch + cache + circuit breaker; L3 never eager by default |
| Two truths: conclusions vs Auger decisions | DuckBrain stores conclusions as pointers to Auger decision ids, or derives only what Auger never sees |
| Silent staleness | receipts + stale marking; staleness is a first-class field |
| Credential/scope creep across tiers | namespace + prefix isolation, not prompt instructions |
| Cost creep from derivation | all LLM-cost features off by default, cadence-gated, budgeted per session |
| The tier model ships before the provider is in version control | phase 0 is a hard precondition |

## 14. Open questions for the panel

1. Is the adapter-per-binding-type model right, or does per-layer hard-coding age better?
2. Should L3 (Auger) ever be eager, given its latency is not millisecond-class?
3. Is a table (`thread_state`) the right L1 default versus an append-only record family?
4. Where should task identity resolution live — Hermes core, the provider, or the brief builder?
5. Does one receipt per turn belong in DuckBrain (durable) or in telemetry (cheap)?
6. Is "smallest scope first, drop largest first" the right eviction rule under budget pressure?
7. What is the single most likely way this design fails six months in?
