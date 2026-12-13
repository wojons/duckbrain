# Evidence — intake-brief matrix correction (2026-12-13)

Owner review found matrix v0 in `docs/design/intake-strategic-backend-initiative.md` repeated stale
`docs/specs/SUPA-3-rest.md` text as current behavior. This note records the correction evidence.
All citations are at the PR-head tree (base `615cdeb5`, correction commit adds to PR #12).

## Targeted test run (verification of implemented features)

```
npx vitest run \
  src/http/routes/tables-grammar.test.ts \
  src/http/routes/tables-like-wildcard.test.ts \
  src/http/routes/tables-rest-range001.test.ts \
  src/http/routes/tables-supa3.test.ts \
  src/http/routes/tables-rest-atomicity.test.ts \
  src/http/routes/tables-evolve-ddlevolve001.test.ts
→ Test Files  6 passed (6) / Tests  96 passed (96) / Duration 2.01s (vitest 5.1.2)
```

Suite-level proof mapping: `tables-like-wildcard` (like/ilike PostgREST `*` wildcard), `tables-rest-range001`
(Range + Content-Range + `Prefer: count=exact`), `tables-supa3` (single JSON object insert, NDJSON batch,
openapi.json `3.1.0`), `tables-rest-atomicity` (key-addressed PUT upsert + one-level embed), `tables-grammar`
(select/projection/CSV + `or/and` refusal), `tables-evolve-ddlevolve001` (view refusal `400 VIEW_UNSUPPORTED`).

## Code citations (authoritative over the SUPA-3 spec doc where they disagree)

- `src/http/routes/tables.ts:25` + `:592` — implemented vocabulary: `eq|ne|neq|gt|gte|lt|lte|like|ilike|in|is|isdistinct|fts|plfts`, negated per column with the `not.` prefix; "full 25-operator coverage table in docs/api/http-api.md".
- `docs/api/http-api.md:1285-1361` — audited operator table: the operators above are IMPLEMENTED; `phfts wfts match imatch cs cd ov sl sr nxr nxl adj` and logic groups `or and not.and not.or` (+ bare `not=`) are DELIBERATELY-ABSENT with named reasons; logic groups are refused whole-request (`400 UNSUPPORTED_QUERY`), never silently dropped.
- `src/http/routes/tables.ts:60-62`, `:1616-1617`, `src/tables/operations.ts:393-399` — one-level embedding over relations declared in `schema.json` (`columns[].references`), via `?embed=` and `select=*,rel(*)`; undeclared relation refuses (`docs/api/http-api.md:1264-1266`).
- `src/http/routes/tables.ts:50`, `:1815` — `PUT /api/ns/:ns/tables/:table/:pk` key-addressed upsert by primary key (REST-ATOMICITY-001).
- `src/http/routes/tables.ts:1668` — POST accepts a JSON array body; NDJSON and `actions` batch (all-or-nothing) also supported (doc header, tests).
- `src/http/routes/tables.ts:213-224`, `:631-635` — `count=exact|planned|estimated` all accepted; planned/estimated served as the exact count, substitution disclosed.
- `src/cli/http.ts:950` — OpenAPI mounted at `GET /api/ns/:ns/openapi.json` (namespace-scoped), OpenAPI `3.1.0` (`tables-supa3.test.ts:697`).
- `src/http/routes/tables.ts:460` — declared views are NOT served by any route (coordinator-internal per DDL-EVOLVE-001); view reads answer `400 VIEW_UNSUPPORTED`.
- Arrow: zero references in `src/http/routes/tables.ts` and `src/tables/*` — not implemented (SUPA-3 doc claim stale).
- Absent (no code references in the tables path): `nullsfirst/nullslast`, `x-www-form-urlencoded` insert, `columns=`, `Prefer: return=*`, `Prefer: resolution=*`, `Prefer: missing=*`, `tx=rollback`, `handling=strict`, `max-affected`, `count()`/GROUP BY aggregates, `vnd.pgrst.object`, stripped nulls. Select renames/casts: not confirmed either way — classified UNVERIFIED in the matrix.

## S3 append claim (provider capability, not categorical)

AWS documents object append for S3 Express One Zone directory buckets:
- https://docs.aws.amazon.com/AmazonS3/latest/userguide/directory-buckets-objects-append.html ("Appending data to objects in directory buckets")
- https://docs.aws.amazon.com/AmazonS3/latest/API/API_PutObject.html (append-offset functionality "only supported for objects in the Amazon S3 Express One Zone" storage class; not supported on directory buckets for the plain header, and classic buckets have no append at all)

Corrected stance: append availability varies by bucket class AND provider (classic S3: whole-object PUT;
S3 Express One Zone directory buckets: append; vendor clouds: their own non-S3-API append operations).
Capability detection per endpoint is mandatory; never assume presence or absence.

## Classification rules used in matrix v1

- **Implemented** — code + targeted test at the PR head.
- **Deliberately absent (named)** — audited absence with a documented reason in `docs/api/http-api.md`.
- **Not implemented** — no code references found in the tables path.
- **Unverified** — not checked against code; explicitly marked rather than classified.
- **Documented deviation** — intentionally different contract (error envelope, auth model, OpenAPI path).

ch:trace row=INIT-BACKEND-004 row=INIT-BACKEND-005 row=INIT-BACKEND-002 spec=docs/design/intake-strategic-backend-initiative.md doc=docs/evidence/2026-12-13-init-matrix-correction.md test=src/http/routes/tables-grammar.test.ts+src/http/routes/tables-like-wildcard.test.ts+src/http/routes/tables-rest-range001.test.ts+src/http/routes/tables-supa3.test.ts+src/http/routes/tables-rest-atomicity.test.ts+src/http/routes/tables-evolve-ddlevolve001.test.ts evidence=this-file witness=none:local-test-run commit=THIS verdict=pending memory=none
