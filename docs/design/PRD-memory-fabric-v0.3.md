# PRD: Memory Fabric v0.3 — the DuckBrain Mount Controller

Version 0.3 (mount-model rebuild), 2026-11-28. Supersedes v0.2. Owner: Bane.
Status: DRAFT — panel re-review pending before rows/cards are cut.
Direct source: Bane's Gemini session "Hermes Agent Memory Architecture" (share 7004b14b…), plus his
verbal directives: storage ≠ presentation; DuckBrain is the bridge; Auger never needs its own memory;
stackable layered memory; compaction is housekeeping, not the swap mechanism; never skip memory loads.
Related: PRD v0.2 (panel-folded, five-seat verdict BUILD WITH CHANGES — its authority/eligibility,
receipts, and budget disciplines carry forward unchanged); DF-2026-23..27; feature map @ 02b2051c.

---

## 1. The shift from v0.2 in one paragraph

v0.2 made memory a per-turn *injection* problem: a provider-side assembler resolved bindings each
turn. Bane's model makes it an *operating-system* problem: sessions are **born tagged** and mount
their own memory; a **Mount Controller** inside DuckBrain continuously compares the loaded working
set against the session's evolving intent and **mounts, reslices, and unmounts** layers mid-session —
every turn for deterministic signals, every N turns for semantic ones — without touching the cached
system prompt. Memory is decoupled from threads: records are **written by provenance** and **read by
filter**, so a thread that synthesized three projects can hand the exact right slice to a fourth
thread that is coding one of them. The Hermes provider becomes a thin, dumb shim.

## 2. Non-negotiable constraints (unchanged, verified)

- One external provider (single `memory.provider` string); the builtin file stays L0 global, untouched.
- Provider contract supplies no chat_id/thread_id — canonical session→thread/task identity binding
  remains a hard prerequisite (phase 0.5). Tags *reduce* inferred identity but never replace it.
- Delegation forks in Hermes core set `skip_memory=True` against the external provider (verified in
  installed source: managed_worker/curator/background_review forks; `agent_init._init_memory`).
  Children therefore bootstrap via DuckBrain's `mount_session(tags=…)` MCP tool on turn 1, or via a
  tag payload relayed in the delegation spec once a small Hermes hook lands upstream.
- Auger remains the authority for binding decisions; the fabric reads it.
- Public repos never receive private paths/hosts/keys.

## 3. Architecture

```
        Hermes session (CLI / gateway thread / cron / delegated worker)
              │  born with tags {projects, mode, task_id, inherit_from}
              ▼
   ┌──────────────────────── DuckBrain Mount Controller ───────────────────────┐
   │  Active Mount Table (per session, stateful)                               │
   │    {uri, slice_filter, mounted_at_turn, last_hit_turn, pinned, token_cost}│
   │                                                                           │
   │  FAST PASS (every turn, deterministic, zero LLM):                         │
   │    file paths touched · repo cwd · ticket/entity ids · remaining_tokens   │
   │    → immediate mount / reslice / unmount against versioned rules          │
   │                                                                           │
   │  SEMANTIC PASS (every N turns, off critical path):                        │
   │    small model over (last N turns + intent, current table, catalog)       │
   │    → structured Mount Diff: mount(uri,slice) / reslice(uri,from,to)       │
   │                              / unmount(uri) [topic cold K turns]          │
   └───────▲───────────────────────────▲───────────────────────────▲───────────┘
           │ mount URIs                │ provenance store          │ receipts
   ┌───────┴────────┐        ┌─────────┴─────────┐       ┌────────┴────────┐
   │ Connectors     │        │ Records tagged    │       │ Local append-   │
   │ auger · file · │◄──────►│ {project, kind,   │       │ only log +      │
   │ board · native │        │ source_thread,    │       │ content-addr    │
   └────────────────┘        │ confidence, rev}  │       │ pack snapshots  │
                             └───────────────────┘       └─────────────────┘
```

Delivery contract (cache-safe, this is why swapping never costs a prompt-cache bust) — † with the
placement invariants the panel required:
- `system_prompt_block()` — **stable base only**: session identity + the mount protocol text. Never
  per-turn content. † The block and `get_tool_schemas` are **immutable for the session's lifetime**;
  mutable identity (mode/tags, a mid-session retag) moves into the prefetch payload, because a
  changed system block busts the cached prefix for every subsequent turn.
- `prefetch()` — the rendered Active Mount Table payload, injected on the per-turn user-message
  channel. † The payload is **tail-append-only and adjacent to the current user message**, persisted
  as that turn's content, and **never re-rendered in place** at a retained position.
- Mounts/reslices/unmounts can happen on any turn. † The fast pass performs **table-state updates
  only**; connector materialization (Auger XML, DuckDB queries, repo reads) is pre-staged off the
  per-turn hook (queue_prefetch) — a rule application that must read a source is queued, not run.
- `on_pre_compress` — **deep housekeeping boundary only**: consolidate records, re-base the working
  set, fold per-turn appends. It is no longer the primary swap mechanism (v0.2's conditional-eager
  L3 becomes just one mount with a TTL).

## 4. Tagged session bootstrapping

Every spawn path carries a small tag set:

```json
{ "projects": ["auger", "duckbrain", "h3"],
  "mode": "synthesis",          // synthesis | coding | review | cos | triage
  "task_id": null,
  "inherit_from": ["thread_cos_12"] }
```

DuckBrain evaluates tags against mount rules at `initialize()` and builds the initial Active Mount
Table. † **Tags are a pure function of the canonical session→task binding, not free-form client
metadata.** Each tag is graded `declared / verified / inferred / unknown`; missing or unverifiable
tags **fail closed**: `mode=unscoped`, mounts = `{L0 only}`, `projects=[]`, `task_id=null`,
`inherit_from=∅`, and deriver writes are quarantined to an unscoped namespace and ineligible under
the authority predicate. Tags are **never inferred** at `initialize()` — a missing-tag failure is
loud and safe; a wrong-tag failure silently mounts project B's decisions and launders them into the
shared store as confident provenance.

Examples (these are the spec-by-example for mount rules):
- `mode=synthesis` over 3 projects → PRD summaries + last 5 completed tasks **per project**.
- `mode=coding`, `project=auger`, `task=DF-42` → auger architecture + DF-42 spec packet + recent
  auger decisions; the other two projects **not mounted**.
- `inherit_from` a thread → mounts the *filterable records* of that thread, never its raw transcript.

## 5. Many-to-many memory: write by provenance, read by filter

- **Write**: background derivers never bury decisions inside a thread-private blob. Records are
  tagged `{project, kind, source_thread, confidence, revision}`; `kind ∈ {prd, decision, code_arch,
  task_packet, recent_completed_task, open_question}`.
- **Read**: a view is `Source × Filter × Mode`. The CoS view filters
  `{projects:[A,B,C], kinds:[prd, decision, recent_completed_task(5)]}` — cross-project picture, no
  code noise. The coding view filters `{projects:[A], task:DF-42, kinds:[decision, code_arch,
  task_packet]}` — pulls exactly the decisions made over in the synthesis thread plus A's code
  context, zero bleed from B and C.
- Promotion/demotion between kinds is a derivation-plane proposal; authority rules from v0.2 §6
  still apply (an Auger-governed fact outranks any projection; conflicts recorded, never resolved by
  whichever source answered).

## 6. What carries forward from v0.2 verbatim

Authority + eligibility predicates (§6); receipts + content-addressed pack snapshots (§10, now
extended with mount/unmount/reslice events); one effective budget after L0 with floors (§8 — the
mount table's `token_cost` column is how budgets are enforced); failure isolation and per-adapter
circuit breakers (§11); identity phase-0.5 prerequisite (§14); eval discipline (§13, plus new mount
classes: wrong-mount rate, cold-unmount accuracy, reslice precision).

## 7. Load policy (replaced)

v0.2's trigger × delivery × budget matrix collapses into the two-speed controller:

| Concern | v0.2 | v0.3 |
|---|---|---|
| When layers load | trigger per layer | tags at spawn + fast pass per turn |
| Mid-session changes | on-cadence / on-match only | Mount Diff every N turns (semantic pass) |
| Who decides | assembler in provider | Mount Controller in DuckBrain |
| Delivery channel | eager/prefetch/tool | prefetch (dynamic) + stable system base + tools |
| Eviction | value-ranked per pack | unmount coldest unpinned first (`last_hit_turn`), pinned floors hold |

The semantic pass is **advisory by default**: its diffs apply automatically but every application is
receipted with the triggering evidence, and any diff can be pinned against by an explicit user
directive ("keep this mounted"). A wrong-mount that survives K semantic passes is an eval failure
(§13), not a silent condition.

## 8. Rollout

| Phase | Deliverable | Gate |
|---|---|---|
| 0 | Provider file reconciled with repo (DF-2026-25) | hashes match, drift test in CI |
| 0.5 | Canonical session→thread/task identity binding; shim slim-down (relay identity, deliver prefetch; stable system base) | two threads never share a key; shim holds no layer logic |
| 1 | Provenance record model + write plane; Active Mount Table schema; fast-pass rules v1 | one tagged spawn self-mounts correctly; receipt reproduces the pack |
| 2 | Semantic pass + Mount Diff worker (advisory mode, receipted) | diff precision measured on eval set |
| 3 | Auger connector (spec packets, decisions, project slices) + filter views | coding view pulls synthesis-thread decisions with zero cross-project bleed |
| 4 | Compaction re-base/consolidation; unmount economics; budgets enforced via token_cost | cache stays warm across swaps (measured); budget floors hold |
| 5 | Overlay composition for CoS; delegation tag relay (upstream hook) or MCP-only path | CoS composition case passes eval |

## 9. New open questions (v0.3)

1. Mode taxonomy: is {synthesis, coding, review, cos, triage} the right starter set, and who assigns
   mode on spawn paths we don't control (cron, gateway)?
2. Semantic-pass model: which cheap sub lane runs it, at what cadence, with what token cap?
3. `mount_session` MCP tool security: what stops a compromised child from mounting another thread's
   private slices? (Answer shape: tags allow-listed by profile, private-thread slices excluded by
   default, mounts receipted.)
4. Does `inherit_from` ever expose raw transcripts, or only derived records? (Proposed: derived only.)
5. Who owns the `skip_memory` upstream fix — Hermes core issue, or do we live on the MCP bootstrap?

## 10. Ticket/card map (correct boards, pending panel)

| Where | Row | One-line spec |
|---|---|---|
| duckbrain | DF-2026-28 | Active Mount Table + fast-pass controller (deterministic rules v1) |
| duckbrain | DF-2026-29 | Semantic pass + Mount Diff worker (advisory, receipted) |
| duckbrain | DF-2026-30 | Provenance record model + filter views (Source × Filter × Mode) |
| duckbrain | DF-2026-31 | Tagged bootstrapping + `mount_session` MCP tool + delegation path |
| duckbrain | DF-2026-32 | Connector framework + Auger connector (packets, decisions, slices) |
| duckbrain | DF-2026-33 | Compaction re-base/consolidation (housekeeping scope, demoted) |
| duckbrain | DF-2026-23..27 | kept: shim integration tier (23), identity (24), drift (25), budgets (26), receipts (27) — re-scoped to thin-shim under this PRD |
| auger | AUG-216 (new) | Stabilize packet/locator format consumed by the connector (builds on AUG-214/215) |
| hermes (upstream) | via DF-2026-24 | chat_id/thread_id fields; separately: delegation tag relay / stop hardcoding skip_memory |

## 11. Panel verdicts (v0.3, binding) †

Panel: same five seats + fable-5 merge. Verdict **BUILD WITH CHANGES**, fatal flaw: **none**.
~385 s, ≈$1.27. All three must-changes folded above; the remaining findings folded here:

1. **Tags + identity (Q3/Q7, RISK 1)** — folded into §4: fail-closed untagged sessions, quarantined
   writes, never inferred. Identity stays the phase-0.5 fatal prerequisite; a bad binding in v0.3
   writes permanent cross-session view-trusted pollution (worse than v0.2), offset by tags being
   explicit, receipted join keys that make mistagging detectable.
2. **`mount_session` capability token (Q4, RISK 2)** — children receive a fork-issued,
   server-enforced, expiring capability: URI allowlist ⊆ the parent's already-mounted catalog,
   strictly read-only (no pin, no retag, no write, no inherit), a token ceiling carved from the
   session budget that cannot override floors, `mounted_by` ownership rows, TTL = delegation
   lifetime, mounts die with the child session.
3. **Cache + fast-pass invariants (Q2, RISK 3)** — folded into the delivery contract: immutable
   system block and tool schemas, tail-append-only prefetch payload, fast pass = table-state updates
   only with materialization pre-staged.
4. **Write-time record discipline (Q5, RISK 4)** — closed-enum `kind` + canonical `project`
   mandatory (write rejected otherwise), per-kind size caps, one-decision-per-record with stable
   subject keys, content-hash idempotency (re-derivation is a no-op, not revision spam), records
   cite the content-addressed snapshots they derived from.
5. **Hit definition + eviction (Q6)** — a "hit" is an explicit citation or tool use; injection
   counts do NOT keep a mount hot. Standing kinds (decisions, acceptance criteria, security
   constraints, open questions) are pin-eligible by default because cold ≠ irrelevant. Eviction is
   replacement-cost-aware: an expensive synthesized packet is not evicted to keep a trivially
   re-fetchable repo file.
6. **Anti-ossification guards (Q8)** — the named six-month failure is confident laundering plus pin
   accretion until the Mount Table degenerates into a hand-maintained always-injected blob. Guard
   metrics added to §6's eval: pin-accretion rate, manual-restatement rate, unscoped-write count,
   and deriver confidence vs later-authority supersession rate. Sustained growth = alarm, not a
   tuning note.

Rejected: none. The panel raised no change conflicting with an owner constraint.

Cards: one initiative `memory-fabric`; cards per phase 0→5 in §8 order, each citing PRD v0.3 §s and
row ids; kanban cards stay UNASSIGNED per fleet convention until dispatch.
