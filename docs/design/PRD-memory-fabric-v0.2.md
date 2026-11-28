# PRD: Memory Fabric — source-bound memory layers for Hermes

Version 0.2 (panel-folded), 2026-11-28. Supersedes v0.1.
Owner: Bane. Author: Hermes (CoS plane). Status: DRAFT — build gated on the panel's prerequisites.
Panel: 5 seats + merge, verdict **BUILD WITH CHANGES** (see §15). Rows marked † are panel amendments.

Related: `docs/design/memory-layers-feature-map.md`; board rows DF-2026-23..27, DF-2026-16/17,
DF-2026-14, DF-MCP-HTTP-001.

---

## 1. Problem

Hermes has two memory stores and no fabric between them. The built-in file is global, hard-capped
(measured at 99% of 20,000 chars for weeks) and injected into every turn of every session. The
DuckBrain ledger holds durable records but reaches the model only when the model calls a tool. In
between there is nothing: no per-thread memory, no per-project brief, no way to load the
specification context a particular task needs.

Observable failure: an agent in a long-lived thread re-derives decisions it already made, while the
facts that would prevent that sit in a ledger it never reads, and the store it always reads is full
of unrelated work. Auger already selects the right spec blocks for a task; DuckBrain already holds
durable records. Neither is wired to the other, and neither is wired to the conversation.

## 2. Goal

A memory fabric where **each layer declares where its content comes from, which source is
authoritative, and when it loads**, so a turn receives the smallest set of correct context from the
right source, and the operator can see what was loaded, from where, and why.

## 3. Non-goals

- Replacing the built-in global file. L0 stays native and always injected.
- A second decision ledger. Auger remains authoritative for binding decisions.
- Multi-tenant SaaS. One profile, one operator, several chats and projects.
- Perfect recall. Target: reliable, inspectable, bounded recall with honest receipts.

## 4. Users and scenarios

| Scenario | Today | With the fabric |
|---|---|---|
| Long-running chat topic with its own decisions | Re-derives; global file crowded | L1: what this topic decided, open questions |
| Working inside one repo | Model guesses paths/conventions | L2: authoritative paths, goals, pitfalls |
| Worker picks up a row with a spec reference | Brief carries an id, worker greps | L3: Auger assembles governing blocks for that task |
| "What did we decide about X" | Guess or tool search | L4: bounded tool recall with provenance |
| A private chat | Mixed into the global file | Separate thread tier, isolated, not injected elsewhere |

## 5. Architecture

```
      ┌──────────── Assembler (per turn, bounded) ─────────────┐
      │  L0 global → L1 thread → L2 project → L3 task          │
      └───────▲──────────────▲───────────────▲────────────────┘
              │              │               │
      ┌───────┴──────┐ ┌─────┴──────┐ ┌──────┴───────┐
      │ adapter:     │ │ adapter:   │ │ adapter:     │  ← capabilities, not per-layer code
      │ builtin file │ │ duckbrain  │ │ auger        │
      └───────▲──────┘ └─────▲──────┘ └──────▲───────┘
              │              │               │
      ┌───────┴──────────────┴───────────────┴────────────────┐
      │ Derivation + write plane (off critical path)          │
      └───────────────────────────────────────────────────────┘
```

1. **Layer registry** — declarative L0..L4: bindings, authority, load policy, budget, TTL, isolation.
2. **Adapters** — one per *backend capability*, not per layer: `builtin_file`, `duckbrain`
   (typed selector: table | prefix | key), `auger` (typed selector: task_packet | recall | project),
   `file` (repo brief), `board` (row). † Adding a selector is data; adding a backend is one adapter.
3. **Assembler** — resolves bindings, applies load policy, packs within one effective budget, emits
   a receipt. Warm path single-digit milliseconds.
4. **Write plane** — the components that create L1/L2 state, with idempotency keys (§9).
5. **Derivation plane** — summaries, conclusions, cards, eval. Writes into tiers, never blocks a turn.

† `external_provider` is removed as a binding type: only one external provider may be active, and the
fabric *is* that provider.

## 6. Layers, bindings, and authority

Each layer declares an **ordered authority list**: not "first available wins" but "first source that
is *eligible*, in authority order". † Eligibility is a predicate, and emptiness, staleness, an
unresolved identity, or a wrong-thread record are **not** eligibility:

```
eligible(source) := reachable
                 ∧ resolves(key)            # identity unambiguous
                 ∧ fresh(revision, ttl)     # or explicitly injectable-as-stale
                 ∧ non_empty
```

A conflict (two eligible sources disagreeing on the same fact class) is recorded in the receipt and
the higher-authority source is injected; it is never resolved by which one happened to answer.

### L0 — global (native)

- Binding: `builtin_file`. Authority: Hermes core. Load: always, eager, full.
- The fabric never writes here; it may propose demotions.

### L1 — thread

- **Write source of truth †**: `duckbrain` selector `prefix:/thread/<profile>/<chat>/<thread>/turn/<id>`
  — append-only, idempotent by turn id, one record per completed turn.
- **Read path †**: a derived rollup (`thread_state` row) is a *fold* of that log, rebuilt at
  `on_pre_compress` and on cadence. The table is a cache, never the authority. If the rollup is
  missing, the log is read; if the log is missing, L1 is not injected.
- Why inverted from v0.1: a one-row-per-thread table is a read-modify-write every turn — lost updates
  on overlapping turns, no history, and a wrong key **destructively overwrites another thread's row**.
  A wrong key on an append family merely orphans a prefix. One failure is recoverable; the other is not.
- Load: eager when thread identity resolves; ~1500 chars; refreshed on change or cadence.
- Compaction †: per-turn appends require a fold-and-prune rule (N turns or MKB, whichever first), or
  L1 blows its ceiling within weeks.

### L2 — project

- Authority order †: `auger` selector `project:<P-ID>` **above** `duckbrain` `table:project_brief`.
  Auger's decisions are authoritative; a DuckBrain brief is a projection and must never shadow them.
  `file:<path>` (checked-in brief) is third, `duckbrain` `prefix:/project/<name>/` fourth.
- Load: eager when a project resolves; ~1200 chars; carries a `staleness` field.
- † A projection whose governing Auger decision has a newer revision is *ineligible*, not "available".
  This is the single change that closes the PRD's named two-truths risk by authority rather than luck.

### L3 — task

- Authority: `auger` selector `task_packet:<task-id>` first; `board` row for task identity and
  acceptance criteria; `duckbrain` `prefix:/task/<id>/` for working state (what was tried).
- **Identity is resolved by the task-brief builder, not the provider †.** The builder creates the
  board row and the Auger packet, so it persists the canonical binding
  `(session_id, platform) → (task_id, revision, packet_locator)`. The provider only executes a lookup
  and fails closed on unresolved or ambiguous identity — never best-match.
- **"Eager" means a local cache read, never a live call †.** Freshness is a mechanism, not a vibe:
  `fresh := sticky(task_id) ∧ cached_revision == current_revision ∧ packet_bytes ≤ cap`.
  Refresh is asynchronous with atomic publication; `on_session_switch` invalidates.
- On miss or stale: prefetch for next turn, or tool for this turn, plus a receipt entry. † A timeout
  must never silently license yesterday's packet for today's task, and "L0 plus a notice" is not by
  itself permission to execute the task.
- † Auger blocks are size-capped and rendered to a compact non-XML form for injection.

### L4 — corpus

- Bindings: `duckbrain` namespaces, `auger` corpora. On demand only, bounded excerpts with provenance.

## 7. Load policy

Three orthogonal dimensions, plus a fourth that v0.1 omitted †.

**Trigger**: `always` (L0) · `on-scope` · `on-match` · `on-cadence` · `on-demand`.
**Delivery**: `eager` (this turn) · `prefetch` (next turn) · `tool`.
**Budget**: per layer, floor and ceiling.
**Failure semantics †**: whether an adapter error abandons the layer or tries the next authority.
Rule: an **error** may try the next authority (it is a fault); **empty or stale** does not (it is an
answer). This resolves the v0.1 contradiction between "timeout skips that layer" and having a
fallback chain at all.

A layer definition reads as one line:
`L3: trigger=on-scope, delivery=cache+eager|prefetch|tool, budget=floor 400/ceil 800, ttl=revision`.

## 8. Budgets and eviction †

One **effective budget** for the whole pack, computed once per turn:

```
effective = model_context − reserve(response + tools) − cost(L0 file) − safety
```

v0.1 derived per-layer budgets from `remaining_tokens` without stating whether that number already
accounted for the always-injected L0 file; if it did not, every budget was ~5k tokens optimistic.
The measurement point is now specified: `remaining_tokens` is read **after** the system prompt
(including L0 and any static blocks) is assembled and **before** prefetch content is appended; the
fabric records both numbers in the receipt so a future drift is visible.

Eviction is by **value and recoverability**, not scope size:

1. Mandatory floors hold first: L3's floor whenever a task id is resolved, L2's floor when a project
   resolves, L1's floor when a thread resolves.
2. Then rank remaining items by authority, freshness, and marginal value per token.
3. Drop transcript-redundant L1 items first; L3's governing blocks and acceptance criteria are the
   layer this design exists to add and are the last thing to go.
4. If floors alone exceed the effective budget, that is a misconfiguration: the pack reports
   `over_budget:true` with the floor sum, and drops optional content only.

Ordering (smallest scope first) is retained as **deterministic assembly order only** — it is not the
eviction priority. "Smallest first, drop largest first" was self-contradictory beside an always-on L0.

## 9. Write plane †

v0.1 specified reads and left the writers unnamed. Each writer, its hook, and its key:

| State | Writer | Hook | Idempotency |
|---|---|---|---|
| L1 turn record | provider | `sync_turn` | `turn_id` (session + ordinal), append-only |
| L1 rollup | provider | `on_pre_compress`, cadence | rebuild from log; `revision` = fold head |
| L1 fold/prune | provider | same | no-op if head unchanged |
| L2 project brief | promotions + derivation plane (proposal only) | off-path | `(project, revision)` |
| L3 packet | task-brief builder / board integration | off-path, async | `(task_id, revision)` |
| L3 working state | agent tool calls | `sync_turn` / tool | `(task_id, turn_id)` |
| Receipts | assembler | every turn | log offset; never gated on the ledger |
| Evaluation labels | eval runner | scheduled | `(query_id, corpus revision)` |

Rule: the write path must exist in phase 1, or phase 1 ships injection over empty stores and is
dumber than the status quo for months.

## 10. Receipts, provenance, reproduction †

- Receipts go to a **local append-only log with retention plus nightly aggregates** — not into the
  semantic ledger. Reasons: receipts contain the text just injected, so they rank well in corpus
  recall and pollute L4; writing them to DuckBrain makes the store record its own outages circularly;
  per-turn synchronous ledger writes add latency the p95 guard flags.
- A **compact content-addressed digest** may be written to the ledger if queryability is needed; a
  failed receipt write never fails the turn.
- † "Sufficient to reproduce a pack" holds only if every cited revision is immutable. Revisions:
  `builtin_file` = content hash, `duckbrain` = record id + partition, `auger` = corpus/packet hash,
  `board` = row hash, `file` = blob hash. A source that cannot supply an immutable revision is
  recorded as `revision:unavailable` and excluded from the reproduction claim.
- Pack snapshots (content-addressed) are retained for the replay window.
- Stale content is injected only when marked `stale=true`, never silently.

## 11. Failure isolation

| Failure | Behaviour |
|---|---|
| Adapter timeout | Try next authority if configured, else skip layer; receipt `dropped:timeout` |
| Adapter error | Same as timeout; counts toward health score |
| Empty result | Not a failure: receipt `empty`, layer contributes nothing, no fallback |
| Identity unresolved/ambiguous | L1/L3 not injected; receipt `unresolved`; fail closed |
| All scoped layers down | Pack degrades to L0 plus a one-line notice |
| Derivation plane down | Tiers serve last known values; staleness marked |

Circuit breaker is per **adapter + selector pair** (the "group" v0.1 left undefined): N consecutive
faults opens it for a cooldown, and the receipt says `breaker_open`. A degraded source must never add
latency to every turn indefinitely.

## 12. Privacy and isolation

- Thread content in a per-profile namespace, injected only into its own thread.
- † The canonical session→thread binding is written by the component that knows identity (gateway
  session creation / task-brief builder), not inferred by the provider. Unresolved identity fails
  closed rather than guessing.
- Project and task tiers may be shared; they must not contain thread-private material.
- Promotion L1→L2 requires an explicit marker; derivation workers propose, never promote.
- Public rows and public repos never cite a private thread key; provenance is recorded as a source
  class, not a private identifier.
- Retention: thread ~180d, task ~7d, project indefinite with review, L0 human-curated, receipts
  shorter than either.

## 13. Metrics and acceptance

- **Fixed evaluation set**: 40 queries with expected keys/blocks and expected refusals across thread,
  project, task, corpus classes. † It needs a named labeler and a resolution rule for disputed labels;
  without one it cannot gate a phase.
- **Primary**: correct-context rate at the configured budget, denominators printed.
- **Guards**: wrong-context rate, stale-injection rate, conflict-injection rate († new: how often two
  eligible sources disagreed), p95 assembly latency, receipt completeness, tokens per turn,
  `over_budget` count.
- **Acceptance**: beats L0-only on correct-context rate for thread and task classes by a stated
  margin, no regression on wrong-context rate, every turn receipted, zero unresolved-identity
  injections.

## 14. Rollout

| Phase | Deliverable | Gate |
|---|---|---|
| 0 | Provider source reconciled so the loaded file is the repo file (DF-2026-25) | hashes match; drift test in CI |
| 0.5 † | **Identity + authority prerequisites**: canonical session→thread/task binding written by the owning component; eligibility predicate; authority order per layer | two threads never share a row; an empty projection never shadows a newer Auger decision |
| 1 | Layer registry + adapters (builtin, duckbrain log+rollup) + receipts + write path | L1 works end to end in one real thread; a receipt reproduces the pack |
| 2 | Load policy, effective budget, eviction by value | budget behaviour and `over_budget` proven by test |
| 3 | Auger adapter for L3 + builder-owned task identity | one real board row yields the governing blocks, cached, never blocking |
| 4 | Derivation plane: summariser, then conclusions | summaries improve the eval set, not just exist |
| 5 | Cards, aliases, consolidation, migration | optional; gated on eval |

† Phase 0.5 is a new hard precondition. The panel's fatal-flaw finding is that L1's correctness key
is the one datum the provider contract withholds; deferring identity makes isolation unenforceable.

## 15. Panel verdicts (binding amendments)

Panel: `openrouter/openai/gpt-6.1-sol`, `openrouter/x-ai/grok-4.7`, `openrouter/moonshotai/kimi-k3`,
`openrouter/z-ai/glm-5.3`, `openrouter/qwen/qwen3.8-max-prime`; merge `openrouter/anthropic/claude-fable-5`.
Verdict **BUILD WITH CHANGES**. Folded above; the three must-changes map to §6 (authority), §6/§9
(L1 inversion), and §8/§10 (budget + receipts).

Accepted in full:

1. Authority-ordered bindings with an eligibility predicate; conflicts recorded, authority wins.
2. L1 inverted: append-only log is truth, table is a derived rollup; fail closed on identity.
3. One effective budget accounting for L0 and reserves; eviction by value/recoverability; receipts to
   local telemetry with content-addressed snapshots.

Accepted with scope: the panel's suggestion to collapse ten binding types into adapter capabilities
(§5) and to move task-identity ownership to the brief builder (§6 L3).

Rejected: none. The panel raised no change that conflicts with an owner constraint.

**Fatal flaw recorded, not waived**: L1's key — *which thread am I in?* — is exactly what the provider
contract does not supply. This design is only buildable if identity and authority become prerequisites
(phase 0.5) rather than implementation details.

## 16. Risks

| Risk | Mitigation |
|---|---|
| Silent authority drift (panel's #7) | authority order + eligibility + conflict receipts; eval includes conflict/supersession cases |
| Latency from a slow adapter | cache read only on eager path; async refresh; per-selector breaker |
| Lost updates on L1 | append-only log keyed by turn id; rollup rebuilt, never incrementally patched |
| Over-budget packs | one effective budget; `over_budget` counted; floors declared |
| Receipt store pollution | local log + digests only; ledger optional |
| Cost creep from derivation | LLM-cost features off by default, cadence-gated, budgeted |
| Tier model ships before provider is in version control | phase 0 is a hard precondition |

## 17. Open questions carried forward

1. Does L0 keep its 20k budget once tiers exist, or shrink?
2. Conclusions as pointers to Auger decision ids, or only what Auger never sees?
3. Who pays for derivation (lanes, cadence, model)?
4. Retention isolation proof between thread-private and public tiers.
5. Whether identity eventually lands as a core contract field, retiring the join.
