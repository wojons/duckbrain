# Decision: three absences are decisions, not backlog (ABSENCE-DECISIONS-001)

**Status:** decided (2026-12-01) — DuckBrain does not encrypt at rest, does not
ship an admin UI, and does not scale horizontally. Each is a written position
with an adopter alternative and a measurable falsifier, not a silent gap.
**Row:** HORIZON-DECISIONS-001. **Companion:** [`docs/guide/positioning.md`](../guide/positioning.md)
(the capability matrix is the other half of this decision; where the two
disagree, the matrix and the source code win and this file is wrong).

## The measurement

Measured read-only on the checked-out tree on 2026-12-01:

```
grep -rli 'encrypt' src/ | wc -l                                   → 0
grep -rniE 'encryption at rest|admin ui|horizontal scal' docs/ | wc -l → 0
```

The three absences were real but undocumented: a reader could not tell whether
they were unbuilt, rejected, or forgotten. That ambiguity is what this document
removes. Absence is a decision only when it says what it refuses, who benefits
from the alternative, and what evidence would overturn it.

## 1. Encryption at rest — not implemented

**What we do not do.** No column, field, or file encryption. No key management,
no KMS integration, no per-namespace keys. Namespace data is plaintext
append-only JSONL committed into a per-namespace git repository
(`src/git/autocommit.ts:287`, `:352`, `:407`) and queried through DuckDB over
those files. `src/` contains zero references to encryption.

**Why.** The storage of record is inspectable, diffable, offline-readable files
and history read without checkout (`src/git/asof.ts:126`, `:212`, `:361`).
Transparent encryption would have to decrypt inside `git show`-equivalent reads
at arbitrary refs, which is the product's core read path, and would make the
"`git log`, diff, and archive" promise in
[positioning](../guide/positioning.md) false. Key management is a hosted-service
concern, and the capability matrix lists tenant management and a global control
plane as **Non-goal**.

**The adopter alternative.** Encrypt the boundary, not the product: a LUKS
(or equivalent) volume for the data directory, or server-side encryption
(SSE-KMS) on the S3 bucket when the optional sync path is configured
(`src/git/autocommit.ts:181-183`). Operators who need tenant isolation beyond
that run separate DuckBrain instances on separate volumes/hosts.

**Measurable falsifier.** Write a known canary string into a namespace, then read
it back at the committed ref. Partitions are `<domain>/<YYYY-MM>/current.jsonl`
(`getPartitionPath`, `src/storage/jsonl.ts:47-58`; a live example is
`namespaces/9router/event/2026-08/current.jsonl`), so the probe is:

```bash
git -C namespaces/<ns> show HEAD:<domain>/<YYYY-MM>/current.jsonl | grep <canary>
```

Run on 2026-12-01 against a namespace committed by the current code, this prints
the canary in plaintext (exit 0), which confirms this decision. The decision is
superseded the day that probe exits 1 with no match, or prints ciphertext, for
data DuckBrain itself wrote — then encryption at rest exists and the matrix must
list it.

## 2. Admin UI — not built

**What we do not do.** No web console: no namespace browser, no key/token
management screen, no user-management UI, no settings UI. The shipped surfaces
are the CLI (`duckbrain …`), the MCP tool set, and the HTTP API
(`src/cli/http.ts:367`, mounts at `:477-481`), plus logs and the Prometheus
`/metrics` endpoint for observation.

**Why.** The primary client is an agent, and a second browser-facing
authorization surface must be kept in lock-step with the role model in
`src/auth/middleware.ts` and `src/auth/roles.ts` — a UI bug in that layer is a
privilege-escalation bug, not a cosmetic one. An admin console is the hosted
control plane in miniature, which the matrix already lists as **Non-goal**
([positioning](../guide/positioning.md) capability matrix).

**The adopter alternative.** Script the CLI or the documented HTTP API; both
are the supported contract. For dashboards, scrape `/metrics` with Prometheus
and graph it in Grafana. Teams that want a UI should build it against the REST
API inside their own auth boundary rather than expecting one to ship here.

**Measurable falsifier.** Name a documented operator task that cannot be
completed through CLI, MCP, or HTTP without hand-editing files on disk under a
live namespace. If such a task exists and recurs in operator reports, this
absence is a gap, not a decision, and a build row must be filed instead of a
TODO being left here.

## 3. Horizontal scale — not supported

**What we do not do.** No clustering, no consensus, no sharding of one namespace
across hosts, no read replicas serving fresh writes, no multi-region replication.
DuckDB is embedded in the process, writes to a namespace are serialized
per-namespace (`src/serialization/namespaceWriter.ts`), and a namespace's
storage of record is a git repository on one filesystem. Running several
namespaces on several hosts is the operator's partitioning, not product
horizontal scale.

**Why.** The product promise is durable, inspectable, git-backed memory on
infrastructure you own; a distributed write path would trade the git history and
durability semantics (SUPA-1, SUPA-2) for throughput the agent-memory workload
does not need. The matrix already marks "Sub-millisecond point lookups at
production web scale", "high-concurrency multi-writer transactions", and
"automatic bidirectional replication across regions" as **Does not fit**, and
cites replication precedents only as context, explicitly not as evidence of
DuckBrain replication or HA ([positioning](../guide/positioning.md) [1], [4]).

**The adopter alternative.** Scale vertically (CPU, RAM, and disk for DuckDB),
then partition by namespace across independent DuckBrain instances and route by
namespace at your own gateway. Use S3 sync for backup and disaster recovery, not
as a live multi-writer tier.

**Measurable falsifier.** Produce sustained load where one namespace's write
throughput is the bottleneck after vertical scaling and namespace partitioning,
with measured evidence (sustained per-namespace write queue depth and p99 write
latency at saturation) that the real workload cannot avoid. If that evidence
appears, this decision is wrong and the row must become a design effort.

## Drift rule

If any of the three becomes a build, file its own row and delete that section
here in the same change — a decision document that keeps a shipped capability in
the "not implemented" list is the same documentation drift the capability matrix
rule exists to prevent.
