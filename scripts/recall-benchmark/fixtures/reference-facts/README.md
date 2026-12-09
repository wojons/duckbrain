# reference-facts corpus (DBR-004)

A multi-hundred-memory **public-domain** recall benchmark corpus for
`scripts/recall-benchmark/run.mjs`: **316 seed documents** and **30 cases**
(26 `expectKeys` cases, 4 refusal cases), namespace `reference-facts`.

## What the documents are

Short factual statements compiled from public-domain data tables (facts are
not copyrightable):

| table | docs | content shape |
| --- | --- | --- |
| US states | 50 | name, postal abbreviation, capital, admission year, nickname |
| chemical elements (IUPAC 1-118) | 118 | name, symbol, atomic number |
| US presidencies 1-47 | 47 | full name, ordinal, term years (both non-consecutive second terms included) |
| Shakespeare plays | 38 | title, First Folio genre (plus Pericles and The Two Noble Kinsmen, outside the Folio) and one settled fact |
| NATO phonetic alphabet | 26 | code word and letter |
| Greek alphabet | 24 | letter and ordinal position |
| solar system | 13 | 8 planets + the 5 IAU-recognized dwarf planets |

## Determinism

`cases.json` is the **byte-exact output** of `generate.mjs` (fixed table
order, no randomness, stable JSON serialization). A fresh checkout
reproduces the benchmark without running the generator; to re-verify:

```bash
node scripts/recall-benchmark/fixtures/reference-facts/generate.mjs /tmp/regen.json
cmp /tmp/regen.json scripts/recall-benchmark/fixtures/reference-facts/cases.json
```

`tests/recall-benchmark.int.test.ts` asserts this byte identity, so an
accidentally hand-edited corpus fails the suite instead of silently skewing
the measurement.

## Running it

```bash
# hermetic keyword-surface run (embeddings disabled, scratch daemon):
node scripts/recall-benchmark/run.mjs --scratch \
  --cases scripts/recall-benchmark/fixtures/reference-facts/cases.json

# against an existing surface (scratch/staging only — this --seed plants
# all 316 documents into the target namespace):
node scripts/recall-benchmark/run.mjs --base-url http://127.0.0.1:<port> --seed \
  --cases scripts/recall-benchmark/fixtures/reference-facts/cases.json \
  --json /tmp/reference-facts-report.json
```

## Case design

- Keys cases query **tokens unique to the target document** in this corpus
  (the generator prints a per-case token-collision audit), so keyword mode
  can satisfy them.
- Cases 21-26 are **paraphrase cases**: every lexical anchor is dropped, so
  they are passable only by semantic ranking. The keyword-surface run is
  expected to miss these honestly — that gap is exactly what the embeddings
  arm measures.
- Cases 27-30 are **refusals**: gibberish, an absent real-world topic, an
  absent modern term, and a stopword-only query.
- The corpus is deliberately distractor-rich (e.g. 117 other element
  documents share the `atomic number` phrasing; 46 other presidents share
  the `president of the United States` phrasing), so precision denominators
  are meaningful at this scale.

See the published report linked from the repository README for measured
results, and the harness's `--json` output for machine-readable rates.
