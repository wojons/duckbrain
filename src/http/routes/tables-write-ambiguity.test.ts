/**
 * REST-PK-AMBIGUITY-001 — a pk-addressed PATCH/DELETE on a table holding more
 * than one row with that pk value must REFUSE (409 AMBIGUOUS_PK), never
 * multi-mutate.
 *
 * PHASE 1 FINDING (probe of base 8845fa13): the handlers in
 * src/http/routes/tables.ts are thin adapters — `PATCH ?pk=eq.<v>` delegates
 * to updateTableRows() and `DELETE ?pk=eq.<v>` to deleteTableRows(), both in
 * src/tables/operations.ts (tables.ts:2077 and tables.ts:2126). The
 * multi-row match is not silently mutated today: those functions already
 * count matches (countAmbiguousPkMatches, src/duckdb/table-store.ts:1307)
 * and refuse pre-write — but under error code `PK_AMBIGUOUS`
 * (updateTableRows ~operations.ts:1291, deleteTableRows ~operations.ts:1450)
 * with a message that names neither the pk column nor the number of matching
 * rows. This row's acceptance criteria pin a different contract: code
 * `AMBIGUOUS_PK` (409) naming the pk column/value AND the match count. The
 * tests below drive that exact contract through the real HTTP server against
 * a legacy fixture (two physical rows sharing one pk, written directly to
 * the JSONL — the AC1 insert gate refuses fresh duplicates by design), plus
 * the single-match controls.
 */
