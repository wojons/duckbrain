# Recall benchmark — reference-facts corpus (DBR-004), 2026-12-09

Published recall measurement over a **multi-hundred-memory public-domain
corpus with embeddings enabled**, produced by the existing harness
(`scripts/recall-benchmark/run.mjs`) in `--base-url` mode against hermetic
scratch daemons, using the case fixture at
`scripts/recall-benchmark/fixtures/reference-facts/cases.json`.

- **Dataset size: 316 memories** (50 US states, 118 chemical elements, 47 US
  presidencies, 38 Shakespeare plays, 26 NATO code words, 24 Greek letters,
  13 solar-system bodies), namespace `reference-facts`, 30 cases
  (26 `expectKeys`, 4 refusals; cases 21-26 are paraphrase-only).
- **topK: 10** (primary arms) and **50** (full-candidate-pool comparison —
  see the harness limits section for why topK=50 exists).
- **Retrieval modes measured**: keyword (FTS sidecar; daemon run with
  `DUCKBRAIN_EMBEDDING_PROVIDER=none`) and hybrid semantic+keyword
  (`qwen/qwen3-embedding-8b`, 4096 dimensions, via the OpenRouter-compatible
  API with `DUCKBRAIN_EMBEDDING_PROVIDER_ORDER=deepinfra,siliconflow`).
- Every rate below is stated **with its denominator** (numerator/denominator
  = value), matching the harness's own report format. Unanswered cases
  count as unanswered, never as correct.

## Results (as measured 2026-12-09)

| rate (n/d = v) | keyword topK=10 | keyword topK=50 | embeddings topK=10 | embeddings topK=50 |
| --- | --- | --- | --- | --- |
| case pass rate | 27/30 = 0.900 | 29/30 = 0.967 | 21/30 = 0.700 | 26/30 = 0.867 |
| key recall (macro) | 23/26 = 0.885 | 25/26 = 0.962 | 21/26 = 0.808 | 26/26 = 1.000 |
| key recall (micro) | 24/27 = 0.889 | 26/27 = 0.963 | 22/27 = 0.815 | 27/27 = 1.000 |
| precision (micro) | 24/65 = 0.369 | 26/183 = 0.142 | 22/260 = 0.085 | 27/717 = 0.038 |
| correct refusal rate | 4/4 = 1.000 | 4/4 = 1.000 | 0/4 = 0.000 | 0/4 = 0.000 |
| unanswered rate | 1/30 = 0.033 | 1/30 = 0.033 | 0/30 = 0.000 | 0/30 = 0.000 |
| harness verdict / exit | FAIL / 1 | FAIL / 1 | FAIL / 1 | FAIL / 1 |

The harness verdict is `PASS` only when zero cases miss AND micro precision
clears `--min-precision` (0.5 here). All four published runs are honest
FAILs, and each fail is attributable:

- **Keyword misses** (both topK): case 23 ("a precious yellow metal" → gold)
  has zero lexical overlap with the element document and stays unanswered —
  a genuine blind spot of exact-token retrieval. At topK=50 the broad
  `president`-token match pool grows wide enough for cases 21/25 to carry
  their targets home with many extras (recall up, precision down).
- **Embeddings misses at topK=10** (cases 12, 21, 22, 23, 25 + refusals) are
  dominated by a **structural harness limit**, not ranking quality: the
  semantic leg's candidate pool is `max(topK × 10, 100)` rows (capped at
  1000), so at topK=10 only 100 of 316 documents were ever ranked (~32%
  pool coverage). At topK=50 the pool covers the whole corpus and
  **key recall reaches 27/27 = 1.000** — every paraphrase case (21, 22, 23,
  25) passes. The 8B embedding model ranks every expected document,
  including zero-lexical-overlap paraphrases, into the top 50.
- **Refusals 0/4 in both embeddings runs**: the hybrid surface in this
  configuration has no relevance score floor — every query, including
  `qxzzvpp` and `kilimanjaro`, returns a full top-k of nearest neighbors.
  Keyword mode refuses all four correctly. If correct refusal matters to
  your deployment, keyword or a score-floored hybrid is the honest choice
  today.
- **Precision at this scale**: precision (micro) denominators count every
  returned row across key cases. Semantic mode always returns a full top-k,
  so precision decays with k (0.085 @10, 0.038 @50). The corpus is
  deliberately distractor-rich (117 other elements share the `atomic
  number` phrasing; 46 other presidents share `president of the United
  States`), so extras are meaningful negatives, not noise.

## How the runs were produced

Hermetic scratch daemons (temp data dir + namespaces root, deliberately
nonexistent config path, `--auth=none`, port 24501/24502, stores removed
and listeners verified gone after the runs). Harness invocations, one per
published JSON:

```bash
node scripts/recall-benchmark/run.mjs --base-url http://127.0.0.1:<port> --seed \
  --cases scripts/recall-benchmark/fixtures/reference-facts/cases.json \
  --limit 10 --min-precision 0.5 \
  --json scripts/recall-benchmark/reports/2026-12-09-reference-facts.keyword.json

# same invocation with --limit 50 for the topk50 JSONs; the embeddings
# daemons additionally carry:
#   DUCKBRAIN_EMBEDDING_PROVIDER=openai
#   DUCKBRAIN_EMBEDDING_BASE_URL=https://openrouter.ai/api/v1
#   DUCKBRAIN_EMBEDDING_MODEL=qwen/qwen3-embedding-8b
#   DUCKBRAIN_EMBEDDING_DIMENSIONS=4096
#   DUCKBRAIN_EMBEDDING_PROVIDER_ORDER=deepinfra,siliconflow
#   DUCKBRAIN_EMBEDDING_API_KEY=<from the ambient environment; never committed>
```

The embeddings vector cache was pre-warmed before the measured pass
(`duckbrain embeddings rebuild` to 316/316, 0 failures), so the published
runs measure steady-state retrieval, not cold-cache filling. Re-seeding
before each measured run is an upsert; content hashes are unchanged, so the
cache stays valid.

Machine reports (committed alongside this file, produced by the runs
above):

- `2026-12-09-reference-facts.keyword.json` — keyword, topK 10
- `2026-12-09-reference-facts.keyword-topk50.json` — keyword, topK 50
- `2026-12-09-reference-facts.embeddings.json` — embeddings, topK 10
- `2026-12-09-reference-facts.embeddings-topk50.json` — embeddings, topK 50

Each carries `seeded: 316`, `topK`, a `limits` object (per-query result
cap, precision gate, request/health timeouts), per-case results with
returned keys and the `degraded` marker where a query fell back to the
keyword leg, and every rate with numerator + denominator.

## Harness limits — what this benchmark does NOT measure

1. **Retrieval quality only, within one surface configuration.** Latency,
   throughput, durability, auth/multi-tenant behavior, and write-path
   behavior are out of scope (see `scripts/perf/baseline.json` for the
   performance baseline).
2. **The semantic candidate pool is bounded at `max(topK × 10, 100)` rows**
   (`MAX_CANDIDATES` 1000, `src/mcp/tools/recall.ts`). At topK=10 over a
   316-memory namespace this ranks ~32% of the corpus per query; the
   topK=10 embeddings recall (0.815 micro) is a pool-truncated number, not
   the model's ranking ceiling. The topK=50 arm exists to measure the
   full-pool ranking (1.000).
3. **No relevance score floor in this configuration** — semantic mode
   returns a full top-k for any query, so correct-refusal behavior cannot
   be measured meaningfully on the semantic leg (0/4 here), and precision
   denominators are inflated by design of the top-k interface.
4. **Scoring semantics**: a case passes when every expected key is present
   in the returned set; extras lower precision but do not fail the case.
   `expectRefusal` requires an empty result. A request error is
   unanswered + miss, never a correct refusal.
5. **Provider instability window disclosed.** The OpenRouter lane for
   `qwen/qwen3-embedding-8b` fronts multiple upstreams with very different
   tails (Nebius up to 30s+; see `src/embedding/providers.ts`). Three
   pre-pin passes served 7/30, 7/30 and 6/30 of their queries from the
   keyword fallback (the README-11 `degraded: keyword-only` marker); the
   two retained pre-pin run files show exactly which cases degraded. None
   of them are the published numbers; after pinning
   `DUCKBRAIN_EMBEDDING_PROVIDER_ORDER=deepinfra,siliconflow` the published
   runs had **zero degraded queries** (verified per-case in the committed
   JSONs).
6. **Run-to-run variance**: with routing pinned, repeat runs were
   deterministic in misses-set (runs 4 and 5 identical: 21/30, recall
   22/27, refusals 0/4) except case 12 (both Grover Cleveland presidencies)
   which flips across the top-10 boundary between runs — a borderline
   ranking, disclosed rather than cherry-picked. The published embeddings
   topK=10 JSON is the final run of the series.
7. **Single host, single namespace, `--auth=none` scratch daemons**, topK
   capped by the harness at ≤ 1000 per query; embeddings via a
   cloud-compatible API key present in the ambient environment (never
   printed or committed). Nothing here measures production namespace data
   or a deployment's actual configured provider.

## Related

- Small nightly fixture (20 cases over 24 memories, keyword scratch):
  `scripts/recall-benchmark/cases.json` + the DF-2026-17 nightly workflow.
- Corpus + generator + determinism proof:
  `scripts/recall-benchmark/fixtures/reference-facts/README.md`.
- Integration contract (byte-reproducibility, bounded `--base-url --seed`
  run, report-field assertions):
  `tests/recall-benchmark.int.test.ts`.
