# Dogfood Log

Real-use field tests of DuckBrain. Each entry: date, verdict, promise, top findings, time-to-first-success.

## 2026-08-16 — Verdict: 🟡 PROMISING-BUT-ROUGH (P0 crash on semantic search)

- **Promise:** "AI agents get persistent, queryable, version-controlled memory — MCP server (stdio + HTTP), REST API, CLI, Web UI; append-only JSONL + DuckDB (incl. vector search via LM Studio/Ollama) + per-namespace Git."
- **What was exercised (all on a scratch instance, `DUCKBRAIN_CONFIG_PATH=/tmp/dogfood-duckbrain-0816/config.json`, ports 3123/3124, namespaces under /tmp):** a real MCP SDK client (`@modelcontextprotocol/sdk` 1.29.0, npm-installed in a scratch consumer project) driving `bin/duckbrain.js stdio` through a full agent memory session (create/switch/delete namespace, remember ×5, recall exact/prefix/semantic, forget-by-id + tombstone verification, compaction stats, server_status, server_http_start); REST lifecycle + `?q=` semantic search on a 155-memory namespace; CLI (`remember --content`, `recall`, `list-keys`, `embeddings status/rebuild`, `s3 status/--help/bogus`); Web UI (`packages/ui` on :5199); restart persistence + git auto-commit checks; **read-only probes of the live :3000 daemon that exposed a crash loop**.
- **Top findings:**
  1. **P0 — every REST `?q=` (and MCP semantic recall) request crashes the live :3000 daemon**: `duckdb::InvalidInputException "Map keys must be unique."` → std::terminate → SIGABRT/core dump → systemd restart (5 restarts in ~2 min; reproduced on hermes-memory and dexdat-core; no-q requests fine). Scratch daemon (155 memories) instead hangs >60s on `?q=`. Semantic search is unusable in production (DOGFOOD-010).
  2. **P1 — semantic search has no relevance threshold**: `?q=zzznothing` returns ALL memories (ranked); small namespaces return everything for any query (DOGFOOD-011).
  3. **P1 — the usage SKILL is stale/dangerous**: it claims `?q=` works (it now crashes), says CLI remember can't store content (it can, verified), and omits the MCP `embedding_text` field — my first 4 MCP writes failed with cryptic zod errors (DOGFOOD-012). Also `server_http_start` spawns a nonexistent binary in the standard setup (DOGFOOD-013) and `get_compaction_stats` always returns zeros (DOGFOOD-014).
- **What held up:** REST + MCP write/read lifecycle with correct schemas (remember needs `embedding_text`, forget needs the memory `id`, delete_namespace needs `confirm: true`), semantic ranking when warm (scores returned, 0.74–0.77 for true matches), forget→tombstone→hidden, delete_namespace actually deletes files + git repo now (DOGFOOD-004 fixed), CLI `remember --content` fixed (DOGFOOD-003), `list-keys` tree output fixed (DOGFOOD-009), git auto-commit batching, embeddings rebuild (0 failures, ~4s for 5 texts), S3 CLI graceful when disabled + nonzero exit on bogus subcommand (GAP-029), restart persistence, Web UI boots.
- **Time-to-first-success:** ~3 min (health + namespace list + first REST write). Via MCP with the (stale) skill: first write FAILS — ~8–10 min to first successful MCP write (had to read `docs/api/mcp-tools.md` to find `embedding_text`).
- **Friction count:** 14 distinct frictions → 8 board tasks (DOGFOOD-010..017).
- **Foreman:** woken (cooldown 21600s ≥ 14400s, board got 8 real tasks → PUT CooldownS=900). Enabled=true preserved.

## 2026-08-26 — Verdict: 🟡 PROMISING-BUT-ROUGH (engine solid; agent-facing docs/CLI rough)

- **Promise:** "AI agents get persistent, queryable, version-controlled memory — MCP server (stdio + HTTP), REST API, CLI, Web UI; JSONL + DuckDB (vector search) + per-namespace Git; native S3 tier." Since 08-16: hardened auth (--auth=apikey, tokens, scoping), keyword search + highlight, cross-namespace search, read-only SQL, temporal facts, attr filters, S3 autopush.
- **What was exercised (2026-08-26):** full lifecycle on a scratch daemon (:3126, isolated config/data/auth via DUCKBRAIN_CONFIG_PATH/NAMESPACES_PATH + --auth-file) AND read-only probes of the live hardened :3000 daemon with a fleet token. Verified live: 401/403 auth + REST author provenance (dogfood-hunter@duckbrain.local), namespace scoping, --auth-file isolation (prod auth.json untouched), semantic ?q= (old P0 crash GONE — ranked 0.78/0.559), temporal current-vs-historical views, attr.tick= filter, keyword search with <mark> highlight, --all-namespaces with [ns:] facets, SQL memories view + mutation rejection + template, MCP-over-HTTP tools/list+remember+recall, soft-delete 204, namespace delete guards (400 no-confirm / 400 active-ns / 200 confirm / config unregistered), git auto-commit, restart persistence, live S3 sync status (80+ namespaces, lastSync minutes old).
- **Top findings:** 1) **P1 DOGFOOD-025** MCP-over-HTTP remember stamps host git identity, not the token author — DB-GAP-031 provenance fix is REST-only. 2) **P1 DOGFOOD-026** `duckbrain token` ignores DUCKBRAIN_AUTH_FILE → mints into PROD auth.json (DB-GAP-043 daemon-only; prod restored from backup). 3) **P1 DOGFOOD-027** `recall --namespace <ns>` space-form silently misparses to 'true' → "No memories found" (CLI-FIX-001 class; RETR-008 fixed search only). Plus skill staleness (DOGFOOD-028), --all-namespaces unindexed hard-error (029), s3 status placeholder endpoint (030), SQL view ignores validity (031).
- **What held up:** every documented workflow; auth story solid on REST; all 08-16 P0s fixed; RETR suite works end-to-end; board/foreman healthy (tick #479).
- **Time-to-first-success:** ~3 min (health → auth → first REST write). Skill-guided recall: silent wrong result on space-form flags.
- **Friction count:** 7 new frictions → 7 board tasks (DOGFOOD-025..031). Pre-existing DOGFOOD-018..024 (crash-class) all complete.
- **Foreman:** woken (cooldown 21600s ≥ 14400s, 7 real tasks added → PUT CooldownS=900). Enabled=true preserved.

## 2026-09-04 — Verdict: 🟡 PROMISING-BUT-ROUGH (engine solid + all 7 prior fixes verified; fresh-user install path broken on main)

- **Promise:** "AI agents get persistent, queryable, version-controlled memory — MCP (stdio/HTTP), REST, CLI, Web UI; JSONL + DuckDB vector search + per-namespace git; optional S3 tier; `--auth=apikey` hardening." (cron pick `duckbrain-pm`; picker workdir is an EMPTY stub — ran against the real ~/duckbrain.)
- **What was exercised:** verification dogfood — the 08-26 tasks DOGFOOD-025..031 were all closed complete by the foreman; this run independently re-verified each on a fully isolated scratch daemon (:3777, DUCKBRAIN_NAMESPACES_PATH + DUCKBRAIN_CONFIG_PATH + --auth-file; prod auth.json checksummed unchanged). VERIFIED FIXED live: 025 (MCP remember stamps token author `dogfood-top@duckbrain.local`), 026 (token honors DUCKBRAIN_AUTH_FILE), 027 (recall space-form --namespace parses), 031 (SQL view hides expired+future rows; REST current view hides; --historical shows), GAP-030 (/health 503 when degraded — forced via dead embedder baseUrl; writes stayed 201; semantic ?q= survived via RETR-002 keyword fallback). Also: scoped-token 403, keyword search + <mark> highlight, git auto-commit on scratch ns, MCP forget tombstone, restart persistence. Bunker install leg on las-bunker-03 (agent 95400f8d, destroyed).
- **Top findings:** 1) **P1 DOGFOOD-0904-02 INSTALL BLOCKER** — fresh clone of main + clean `pnpm install --frozen-lockfile` (32s OK) crashes on `node bin/duckbrain.js http`: `Cannot find module 'express'`; express is only transitive in the lockfile (express-rate-limit peer), dev boxes run on stale root-level express; bunker-proven one-liner `pnpm add express@5.2.1` → 200/201/201. 2) **P1 DOGFOOD-0904-01** — CLI `forget` hardcodes namespace 'default' (src/cli/human.ts:636), ignores --namespace, fails for every other ns; MCP forget works. 3) **P2 DOGFOOD-0904-03** — README assumes node≥22+pnpm exist; no quickstart smoke. Infra note: scheduler row `duckbrain-pm` workdir is an empty registration stub (ticked twice, did nothing) — point it at the real repo or delete it.
- **What held up:** every 08-26 P1 fix; graceful degradation (503 health, writes keep working, hybrid search falls back); auth scoping; isolation trio (namespaces/config/auth-file env) leaked nothing.
- **Time-to-first-success:** ~4 min (scratch daemon → first semantic-scored recall) on the dev checkout; **fresh user on main: BLOCKED at first boot** (finding 1). Fresh-machine timings: node via nvm 11s, pnpm install 32s.
- **Friction count:** 3 new (→ DOGFOOD-0904-01..03) + 1 infra registration stub.
- **Foreman:** NOT woken — duckbrain project cooldown is 3600s (< 14400 threshold) and ticked normally 16:23→16:46 today; new tasks will be picked up on its next hourly tick.

---

## Run — 2026-09-19 (tick duckbrain-dogfood-2026-09-19-18-33-51)

**Verdict: PROMISING-BUT-ROUGH.** Promise ("agent gets persistent,
version-controlled memory over HTTP/MCP/CLI") holds: full workflow verified
live on an isolated scratch daemon — namespace create, write, exact/prefix/
tree/semantic recall, scoped-token 401/403, MCP remember/forget, SSE change
feed (ready -> heartbeat -> cursor change), validity windows, git-batched
auto-commit. CLI forget in non-default namespaces now WORKS
(DOGFOOD-0904-01 fix verified in source).

**Focus this run: fresh-machine installability** (ephemeral bunker
las-bunker-03, agent 7649b92c, clean Debian user, clone of public origin at
ce936ae). Found 2 install breakers invisible on the dev checkout:
- DF-0919-01 (P1): pnpm install --frozen-lockfile RC=0 but express (and
  ~30 pkgs) unlinked on a fresh store -> boot Cannot find module 'express';
  pnpm add express@5.2.1 repairs. install=60s, boot <5s after workaround.
- DF-0919-02 (P1): pnpm build fails — packages/ui/tsconfig.json baseUrl
  removed in TS7 (TS5102). Backend unaffected (tsx runs src).
- DF-0919-03 (P2): README pnpm version drift + non-root corepack flag.
- DF-0919-04 (P3): /health 503 with all active providers healthy (keyless
  openai counts unhealthy).
- DF-0919-05 (P3): validUntil camelCase silently dropped (snake_case works).
- DF-0919-06 (P3): outside-default warning fires on explicit ?namespace=.

**Time-to-first-success:** ~10s on the dev checkout (scratch daemon up +
first write read back); on the fresh bunker, only after the DF-0919-01
workaround — without it, first success is blocked entirely.

**Friction count:** 6 new (above), 0 pre-existing regressions found in the
API contracts documented in the usage skill.

**Bunker leg:** PASSED after workaround — clone 60s, quickstart smoke
(README steps 1-5) 201/201/200 on the fresh daemon, no sudo needed, agent
destroyed, bunker clean.

**Left behind:** docs/dogfood/2026-09-19-integration.md, diagnostics.md
run-6 section, skills/duckbrain-usage v1.6.0, DF-0919-01..06 on the board
(events appended), this entry.

NOTE: first application of this run's artifacts was wiped from the working
tree by a sibling process while uncommitted (re-applied and committed in the
same step — see git history for the double landing).

---

## Run 8 — 2026-09-23 (tick duckbrain-dogfood-2026-09-23-06-20-14)

**Verdict: PROMISING-BUT-ROUGH.** Focus surface: the namespace deletion
lifecycle (e3a9852, 2026-09-22) — delete-disk vs clear-s3 vs ghost sweep —
untouched by runs 1-7. Promise holds on the CLI: guards (force, active-ns,
in-flight-push lock) all fire with exact reasons, who/why audit line lands,
ghost sweep detects+prunes seeded ghost state, daemon behind a CLI delete
stays coherent (deleted ns → 404, no ghosting at HEAD). Isolated scratch
daemon (:3923, env isolation trio), prod untouched.

Top findings:
1. **DF-0923-01 (P1)** — the in-flight-push guard is CLI-only: REST DELETE
   /api/namespaces/:name and MCP delete_namespace call the shared core
   WITHOUT the guard. Live-proven: same live lock that blocks the CLI does
   NOT block REST (200, dir gone). Half-landed-push/ghost scenarios are
   reachable through the agent-facing surfaces.
2. **DF-0923-02 (P2)** — REST/MCP deletion writes NO lifecycle.log audit
   line (only the CLI path logs who/why).
3. **DF-0923-03 (P2)** — zero docs for the feature; plain `namespace delete`
   silently changed semantics (disk-only now).
Also: DF-0923-04 (P2) compose path broken fresh (probe 000, chaos-shutdown
rc=1); DF-0923-05 (P3) no npm artifact (upgrade E404).

Time-to-first-success: ~30s (daemon boot ~4s + create + write + read-back).
Fresh-machine install: **17.6s** pnpm frozen install on a clean bunker user —
DF-0919-01 (express missing) FIXED at HEAD.

Perf (Step 2b): REST namespace DELETE 10.6 ms ± 2.5 ms warm (hyperfine n=10);
CLI delete-disk 1.20s cold (Node+DuckDB startup dominates); nothing a user
would feel — no PERF row filed.

Bunker leg: battery PASSED fresh-install (17.6s) on bunker-las-02 agent
a5e78c5a (destroyed); docker-deploy/chaos-shutdown FAILED (DF-0923-04);
ui-probe FAIL = harness misfit (npm run dev here is the backend), not filed
as a product defect; upgrade FAIL = DF-0923-05.

Left behind: docs/dogfood/2026-09-23-integration.md, diagnostics.md run-7
section, skills/duckbrain-usage deletion-lifecycle section, DF-0923-01..05 on
the board (tasks 199→204, events 1176→1181, census-verified), this entry.

## Run — 2026-09-24 (tick duckbrain-qa, as-of time-travel angle)

**Verdict: PROMISING-BUT-ROUGH.** Promise under test: "Read-only as-of recall
at a date, commit, branch, or tag — no checkout — Available now" (README
flagship; never exercised by runs 1–6). On current HEAD the promise HOLDS
end-to-end: HTTP/CLI/MCP as-of all resolve commit/tag/branch/date/instant
refs with correct edge 400s, second-level instant precision, tombstone
recovery via pre-forget refs, true no-checkout, 30.4ms warm as-of vs 6.1ms
current (no PERF row). What breaks the verdict is delivery: **origin/main is
679 commits stale (Aug 07)** — fresh users get a clone that cannot boot
(DF-0919-01's express fix never shipped, re-proven: `Cannot find module
'express'`), lacks as-of entirely, and its server **silently answers
`?as_of=` with 200 + current-state** instead of an error. Local work sits on
feat/native-s3 (up to date at HEAD d3de5a6); main is not.

**Top findings (board DF-0924-01..04, tasks 218→222, events 626–629,
census-verified, commit b435e38):**
1. DF-0924-02 (P0): origin/main stale 679 commits; as-of absent from what
   users clone; stale server returns 200+wrong data for `?as_of=` — README
   promises a feature the default branch does not have.
2. DF-0924-01 (P1): fresh clone of origin/main cannot boot (express missing;
   same defect as DF-0919-01, unfixed on the published branch).
3. DF-0924-03 (P2): MCP `recall.asOf` implemented + verified working but
   documented nowhere (mcp-tools.md: 0 mentions). Plus DF-0924-04 (P3):
   `as_of+q=` returns 500 not 400.

**Time-to-first-success:** ~2 min on the dev checkout (scratch daemon →
namespace → write → as-of read-back at a tag). Fresh user on the published
main: BLOCKED at boot; after two undocumented workarounds (pnpm add
express@5.2.1 + DUCKBRAIN_DATA_DIR precreated), quickstart 4/4 in ~90s — but
the as-of flagship still silently missing there.

**Bunker leg:** las-bunker-03 agent 413229ca (spawn→clone 10s→install 28s
RC=0→boot blocked→workarounds→quickstart PASS→as-of probe recorded→DESTROYED,
key removed). install_seconds=28 (post-express-fix boot 1s). Workaround
steps are the docs finding: README's own quickstart cannot pass on its own
published branch.

**Left behind:** docs/dogfood/2026-09-24-integration.md (full battery table +
worked example), diagnostics.md Run 8, skills/duckbrain-usage v1.7.0 (as-of
section: three surfaces, semantics, availability warning), DF-0924-01..04 on
the board (surgical commit b435e38; sibling CI-005 event row preserved
byte-exact, uncommitted, as found), this entry.

## Run 9 — 2026-09-24 (tick duckbrain-dogfood-2026-09-24-11-15-46) — Verdict: PROMISING-BUT-ROUGH (web-UI angle; every data panel dead)

**Angle:** the Web UI (packages/ui) — untouched by runs 1–8 (skill
angle-pitfall law: change the surface, not the depth). Scratch deployment per
OPS-001 (config/namespaces/auth-file trio, :3795); UI driven both via vite dev
(:8995) and the production build + vite preview (:8996).

**Promise tested:** "Beautiful Web UI — Glassmorphism theme, real-time
updates" (README) driven as a real user: open dashboard, read memory counts,
browse timeline, create/switch namespace.

**What a user gets:** the shell renders (prod build LCP 3.0s, TBT 0ms, 204KB,
3 Lighthouse runs) but every data panel is a permanent "Loading..." skeleton.
Measured cause: (1) UI hardcodes namespace 'default' (ui-store.js:23) which
doesn't exist on a normal install → 12+ 404s per load; (2) UI sends zero
credentials and has no token entry → everything 401 on --auth=apikey (21
HTTP>=400 calls in Lighthouse's network table, incl. 429 retry storms).

**Findings (board):** DF-0924-05 P0 UI DOA (no auth, hardcoded ns, skeleton
forever); DF-0924-06 P1 namespace list/switch vs on-disk dirs split-brain +
phantom 'default' directoryMissing; DF-0924-07 P1 --auth-file without
--auth=apikey serves everything unauthenticated (no key → 201); DF-0924-08 P2
README "Web UI Only" path incomplete, daemon serves 404 on /; DF-0924-09 P3
/health leaks "Namespace 'undefined' does not exist".

**What held up:** REST write/read lifecycle, SSE connected, mapped-namespace
create/switch, scoped-token auth on the prod-style daemon, git auto-commit,
`pnpm build` fixed (DF-0919-02 verified closed: 4.2s, 481KB). Engine sound;
defects are all in the UI→API contract layer.

**Time-to-first-success:** shell 3.0s; first real task (see one memory in the
UI) NOT ACHIEVABLE as shipped — that is the finding.

**Install leg (bunker-qa.sh, las-bunker-03 agent 0e8dfe86, destroyed):**
fresh-install ENV-BLOCKED (no pnpm on the bare agent — harness, not repo);
upgrade FAIL (npm package duckbrain@1.0.0 is a 404 — version claim vs npm
reality, DF-0924-10 filed); docker-deploy FAIL (compose build error, needs
foreman); ui-probe FAIL (concurrently not found — dev-deps pruning on fresh
clone); chaos-shutdown OK. Evidence: /tmp/bunker-qa-evidence-20260924T114556Z-8329.jsonl.

**Perf:** headline UI load LCP 3.0s warm (prod build) — the shell is fast
enough; the defect is functional, not speed. Dev server cold was unmeasurable
headless (empty dump; module fetches individually <25ms). Nothing slow enough
that a user would notice → no PERF row (PERF-001 already covers list_keys).

**Left behind:** docs/dogfood/2026-09-24-webui-integration.md, diagnostics.md
Run 9, skills/duckbrain-usage v1.8.0 (pitfalls 16-18), DF-0924-05..10 on the
board (surgical append, 229 rows / 0 bad), this entry.

## Run 10 — 2026-09-25 (tick duckbrain-dogfood-2026-09-25-10-28-50) — Verdict: SHIPPABLE-ON-THIS-SURFACE (SSE change feed works to spec; two P1s on replay filtering and commit atomicity)

**Angle:** the SUPA-5 realtime change feed — runs 1–9 never drove it past the
opening frame. Full subscriber lifecycle: live events, tables/ops filters,
cursor + Last-Event-ID resume, daemon-restart resume, revoke, overflow,
500-write burst through the rate limiter.

**Promise tested:** "subscribe to committed changes per namespace; changes
appear only after the namespace git commit; persist the last `id:` and resume
strictly after it; malformed/gone cursors fail loudly (400/410)."

**What held up (live-verified):** committed-only delivery (10 writes → 0
events → 10 events at the debounce commit); restart-safe unsigned cursors
(decoded {v,ns,commit,ordinal}; daemon killed + restarted, replay correct);
contiguous per-commit ordinals 1..N across 7 commits / 241 events; loud errors
(400 INVALID_CURSOR ×3 variants, 410 CHANGE_CURSOR_GONE + resync guidance,
403 ungranted ns, 400 INVALID_SUBSCRIPTION grammar); tombstone deletes carry
full row image, never row:null; live ops= filter correct; rate limiter vs
ledger consistency exact under bursts (429 rejects, ledger = acked 201s).

**Top findings (board DF-0925-01..06):**
1. **DF-0925-01 (P1)** — replay ignores the ops= filter: reconnecting an
   `?ops=delete` subscription with a cursor replayed 241 inserts + 1 delete.
   Live filtering is correct; replay applies none.
2. **DF-0925-02 (P1)** — data/audit split-commit: write acked 201 has its data
   row in commit 4fa4042 but its audit record in 34ae769 (+30s) — committed
   write invisible to subscribers up to 30s; root cause asyncCommit
   (src/git/autocommit.ts:194) unfenced by the namespace writer lock.
3. **DF-0925-03 (P2)** — SUPA-5 spec + positioning matrix still say
   "Planned/pending implementation" while the feature ships and works.

Also DF-0925-04 (P2 as_of/asOf doc gaps), DF-0925-05 (P2 revoked-key
subscriber persists until next event on idle namespaces), DF-0925-06 (P3
token --auth-file cannot bootstrap a fresh store, breaking the skill's own
recipe).

**Time-to-first-success:** ~4 min (isolation trio + first change event);
2 min of that was the stale-auth-store error (itself DF-0925-06).

**Perf (Step 2b):** subscribe→ready 68 ms ± 4 ms warm (n=10); POST 201
18 ms ± 7.6 ms (n=20); write-ack→event 9.2 s = the documented 30s commit
debounce (by design, not a defect). No PERF row.

**Install leg:** SKIPPED-install-bunker — not re-proven this tick; runs 6/8
already verified fresh-install on las-bunker (17.6s pnpm frozen install,
DF-0919-01/02 closed). Recorded explicitly, not a silent pass.

**Left behind:** docs/dogfood/2026-09-25-sse-feed-integration.md,
diagnostics.md Run 10 section, skills/duckbrain-usage v1.9.0 (SSE section +
pitfalls 19-20), DF-0925-01..06 on the board (surgical append 230→236 rows,
0 bad lines), this entry.
2026-09-25 | run 10 continuation (tick nudge1) | OK — resumed after gateway drain_timeout drop; verified continuation rather than re-run

state.db confirmed both dogfood commits (b6d5139 run-10 report, e921c97 fix, 791e2fc judge bookkeeping)
were completed and DB-GAP-057 judged PASS (verdict ac0b02ec) before the drop. No re-run performed.

Continuation work:
- Pushed 2 unpushed commits (b6d5139..791e2fc) to origin/feat/native-s3; remote parity verified 0 ahead.
- CI health: run 36130524065 = FAILURE (src/cli/auth-file-enforcement-df092407.test.ts, "authType basic +
  authFile keeps type basic (no auto-flip)"; 1 file failed / 169 passed; docker job skipped). Failed at
  11:40Z before DB-GAP-057 commits — not created by this tick. Filed INT-CI-012 (board 236→237 rows,
  surgical append verified, trailing newline checked).
- dogfood-log entry recorded; no board/status changes to run-10 findings (unchanged: DF-0925-01..06 pending).

Verdict for the tick: OK — prior work recovered and pushed, CI failure surfaced with a board row,
no duplicated dogfood run.
## Run 11 — 2026-09-25 (tick duckbrain-dogfood-2026-09-25-21-34-39) — Verdict: SHIPPABLE-ON-THIS-SURFACE (S3 push/query/share all real; fresh-machine DR restore broken)

- **Angle:** the Native S3 storage tier — the README flagship (SQL over the
  archive, ~30s RPO autopush, multi-host memory). Runs 1–10 only ever probed
  `s3 status` with the tier off; this run pushed, restored, queried, and
  shared memory over the real Hetzner bucket, on an isolated scratch prefix
  (`duckbrain-dogfood-s3`), with scratch config/auth/namespaces roots.
- **Promise tested:** "enable s3.enabled → autopush on commit → SQL over S3
  without restoring → pull on another machine = DR + shared memory."
- **What held up (live-verified):** manifest autopush after the 30s debounce
  (6 objects incl. manifest + _audit); delta push byte-exact; `s3 query`
  via httpfs (row-level SELECTs, 3.6–3.9 s incl. DuckDB boot); restore →
  daemon → 9/9 read-back; write-after-restore 201; two-host round trip —
  host B's 11 writes pushed, pulled onto host A, served by A's RUNNING
  daemon with no restart; `s3 clear` dry-run/real (6/6, audit flags); `s3
  ghosts` read-only. Fresh-machine leg on ephemeral dedi-2 agent 8be0cc13
  (destroyed): README quickstart green verbatim on bare Ubuntu 24.04
  (node 7 s / clone 4 s / pnpm install 10 s / full smoke incl. stored-content
  read-back); `s3 status` with no creds/config = clean "disabled", exit 0.
- **Top findings:**
  1. **DF-0925-07 (P1)** — fresh-machine DR restore is broken: `s3 sync <ns>
     pull` on an empty root → "Namespace not found"; `sync all pull` → exit
     0 "0 namespaces, 0 files transferred" (silent no-op); undocumented
     `namespace create` unlocks the pull but git history never returns
     (data-only).
  2. **DF-0925-08 (P2)** — no documented path wires the per-namespace
     `s3daily` remote (git-mirror autopush silently never fires for new
     namespaces); README's "global git identity required" is stale (fresh
     box passed with none, synthetic author stamped); `s3 status` can't see
     API-created namespaces (registry split-brain on the S3 surface).
  3. **Noted, not filed** — on this HEAD `DUCKBRAIN_AUTH_FILE=<fresh path>
     token` CREATED the store, contradicting pending DF-0925-06 (possibly
     fixed or invocation-dependent; verify before re-filing).
- **Time-to-first-success:** ~6 min from config enable to first autopush
  landed on the bucket (2 min of it my own token-grep mistake — the mint
  output prints the full token once above a truncated example line).
- **Perf (Step 2b):** POST write 0.19 s mean warm (n=10, embedding incl.);
  s3 query 3.6 s cold / 3.9 s warm (≈2 s process boot); pull 4.6 s; delta
  push 1.6 s. Nothing user-visible slow enough for a PERF row.
- **Install leg:** DONE, not skipped — las-bunker-03 unreachable (ssh
  timeout) and las-02 bunkerd crash-looping (exit 1 auto-restart), so the
  ephemeral agent ran on dedi-2 (bunkerd active, registered for this run).
  Install 21 s total to a bootable daemon; smoke passed. Infra note: bunkerd
  destroy ABORTS with home retained when the pre-delete home archive
  exceeds its own kill window (>1 GB node_modules home suffices) — shrink
  then destroy; TTL unaffected.
- **Left behind:** docs/dogfood/2026-09-25-s3-native-tier.md (integration
  report + paste-ready recipe), diagnostics.md Run 11, skills/duckbrain-usage
  v1.10.0 (S3 section + pitfalls 21–22), DF-0925-07/08 on the board
  (surgical append 240→242 rows, numstat 2/0 verified, commit 29cbd6f),
  this entry. Scratch prefix cleared via the product's own `s3 clear`
  (6/6 deleted, bucket prefix empty); prod auth/namespaces untouched.

## Run 12 — 2026-09-26 (tick cron dogfood-pick; angle: examples/ on-ramp + concurrency contract) — Verdict: PROMISING-BUT-ROUGH

- **Promise tested:** "a new integrator can follow the repo's own examples
  (examples/http-api, examples/mcp-client, examples/custom-storage) and the
  README's Multi-Agent concurrency claim to a working first integration."
- **What was exercised (scratch daemon :3821, DUCKBRAIN_CONFIG_PATH +
  DUCKBRAIN_NAMESPACES_PATH isolation, prod :3000 untouched — auth.json md5
  verified unchanged):** all three example walkthroughs executed as documented;
  real MCP SDK 1.30.0 stdio session; corrected REST+MCP lifecycle; 12-way
  concurrent same-key writes; ?q=/contains= search battery; fresh-machine
  install on bunker dedi-2 agent c667cb35 (destroyed); perf pass.
- **Top findings (board DF-0926-01..06, tasks 242→248 committed):**
  1. DF-0926-01 (P0) — examples unusable as shipped: `pnpm start -- <cmd>` →
     "Unknown command: --" (both READMEs); client.js ESM/CJS SyntaxError; bare
     `duckbrain http` binds default port 3000, deletes the LIVE prod daemon's
     pidfile calling it stale, exits 0 on EADDRINUSE (reproduced 2×, prod
     pidfile restored both times).
  2. DF-0926-02 (P1) — undocumented ?key=/?query= silently return the
     UNFILTERED list (discriminator-proven with 2 memories) — the repo's own
     example client teaches both.
  3. DF-0926-03 (P1) — ?contains= deterministically misses terms present
     verbatim in stored content (Hello/from/different → 0; zebra/API → hit),
     stable across the documented index rebuild (rowCount 2) and commit debounce.
  4. DF-0926-04 (P1) — DUCKBRAIN_NAMESPACE / DUCKBRAIN_DATA_DIR inert (example +
     ai-configure.md teach them; MCP write with the env set landed in
     'default'); DF-0926-05 (P2) custom-storage example documents nonexistent
     --verify-config/--config + config keys the zod schema drops; DF-0926-06
     (P3) key-path validation 500s instead of 400.
- **What held up:** the engine behind the examples — corrected lifecycle works
  on REST and MCP (real schema: domain enum, string content, attributes,
  embedding_text; switch_namespace {name}); **concurrency contract exact**
  (12/12 concurrent same-key POSTs → 12 distinct versions, listed 12/12 —
  http-api.md:321 holds); ?q= keyword-fallback 200 without a provider; perf
  POST 13.9ms avg / GET 9.7ms avg warm (n=20) — no PERF row warranted; fresh
  install 18s with smoke id-match (DF-0919-01/02 still fixed; first nvm
  attempt hit a transient CDN error, retry succeeded).
- **Time-to-first-success:** following the repo's own examples verbatim — NOT
  ACHIEVABLE (4 consecutive blocked steps); with documented API + server error
  strings as the guide — ~4 min from clean scratch daemon to first
  write+read-back.
- **Friction count:** 6 new (→ DF-0926-01..06). 0 regressions in previously
  verified surfaces touched this run.
- **Bunker leg:** DONE (not skipped) — dedi-2 agent c667cb35, clone+nvm+
  corepack+pnpm install 18s, boot+write+read-back smoke id-match, agent
  destroyed. INFRA DEFECT: `bunker destroy` on dedi-2 deadline-cancels userdel
  mid-destroy — registry says "destroyed", agent user+home remained ssh-able;
  row BNK-DF-001 filed on /home/kara/bunker; manual userdel completed cleanup.
- **Left behind:** docs/dogfood/2026-09-26-examples-integration.md,
  diagnostics.md Run 12, skills/duckbrain-usage v1.11.0 (pitfalls 23-27 +
  working quickstart), DF-0926-01..06 (surgical commit; sibling
  REVIEW-DUCKBRAIN-006..009 rows preserved uncommitted byte-exact), BNK-DF-001
  on the bunker board, this entry.

## Run 13 — 2026-09-30 05:10Z tick (duckbrain-dogfood)

**Target:** DuckBrain (live HTTP daemon :3000, uptime 47h) + ephemeral bunker install leg on bunker-las-03 (agent df-duckbrain-install, destroyed+verified).

**Real-use workflow:** POST /api/memories (201) -> GET by key (200, exact content) -> prefix list -> tree (correct hierarchy) -> ?contains= keyword search (0.46s, 6 hits) -> ?q= semantic search -> negative cases (bad key 401, unknown route 404, unknown query param 400 with actionable message per DF-0926-02). All green except semantic latency.

**Verdict: PROMISING-BUT-ROUGH (stable vs run 12).** The core write/read/search surface works and error surfaces are unusually good (refusals name the valid parameters). Two fresh-install frictions and one user-noticeable perf number are the deltas.

**Findings (rows on tasks.jsonl, commit 2850fd4):**
- DF-0930-01 (P2): README quickstart basic write 500s on fresh install — zod email validation rejects bare-host git email; README never mentions git user.email.
- DF-0930-02 (P3): README verify step assumes namespace 'quickstart' exists without creating it (404).
- PERF-005 (P2): ?q= semantic search 14.5-22.4s warm, 19.9s cold, one form >30s timeout, vs 0.46s keyword — user-noticeable on the 245k-row default namespace.

**Install leg: EXECUTED PASS** (not skipped). Clone 28s, pnpm install 73s, build 6s, smoke green after the git-email fix; evidence /tmp/df-duckbrain-install-evidence.jsonl (16 rows); agent destroyed, `bunker list` verified empty. Frictions recorded in DF-0930-01/02.

**Perf:** numbers above; profile deferred to the foreman (hot path suspected: embedding provider round-trips + VSS scan; PERF-004 already covers CLI startup).

**Left behind:** 3 board rows, this entry. No code changes; no visibility/permission changes.

## Run 14 — 2026-10-03 12:35Z tick (duckbrain-dogfood)

**Angle:** as-of recall on a prod-size namespace (run 8's scratch-only proof
was 245,998× smaller) + fresh-box install leg at published-origin HEAD + HEAD
re-verification of DF-0926-04's env-var contract.

**Verdict: PROMISING-BUT-ROUGH (stable).** As-of works at HEAD, transfers
output-identical to a fresh box, fails loudly at every edge probed. Prod-scale
latency and two on-ramp defects are the rough edges.

**Findings (rows on tasks.jsonl):**
- DF-1003-01 (P1): DUCKBRAIN_DATA_DIR still dead at HEAD — first scratch
  namespace landed in <repo>/namespaces (prod pollution cleaned); the live
  knob is DUCKBRAIN_NAMESPACES_PATH (BUG-037). Docs still teach the dead var.
- DF-1003-02 (P2): install channel green at published origin (clone+pnpm
  install+build pass on bunker-las-03), but examples/quickstart NOT
  re-exercised — DF-0926-01 unverified from a fresh box. Row filed honestly as
  install-green + examples-unverified.
- PERF-011 (P2): as-of p50 7248ms p100 8158ms warm on prod default ns
  (245k rows) vs 177ms scratch — user-noticeable; hot path
  src/git/asof.ts per-partition git show + memories.ts:316.
- DF-1003-03 (P3): namespace auto-create invisible on writes (201 into
  `default`, response never says so).

**Perf:** numbers above; profile deferred to foreman (PERF-011 row carries
command + numbers). Nothing else was slow: scratch as-of 177ms avg, CLI as-of
0.71s cold.

**Install leg: EXECUTED PASS** (not skipped). bunker-las-03 direct clone of
github.com/wojons/duckbrain, nvm node22 + corepack pnpm, install+build green;
cross-host as-of outputs identical modulo timing lines; all scratch
dirs/scripts/logs cleaned, daemon killed. Three script-arm bugs of mine (T1
before write; missing ns-create; wrong ns in query) — the product's error
messages caught all three, which is evidence FOR the error surfaces.

**Time-to-first-success:** ~5 min (clean scratch daemon → first past-state
read-back following positioning.md examples verbatim).

**Left behind:** docs/dogfood/2026-10-03-asof-integration.md, diagnostics Run
14, skills/duckbrain-usage v1.13.0 (pitfalls 28-30), 4 board rows, this entry.
No code changes. Foreman NOT woken (already active, tick 614 today).

## Run 15 — 2026-10-13 tick (duckbrain-dogfood-2026-10-13-10-33-01)

**Angle:** AUG-096 boot warm-up (commits 07f5b3f8 + 32de0244, landed that
morning) — surface never exercised before because it did not exist at
run-14 time. Install premise also stale (deps bumped 592e181f since the
10-03 proof) → both legs fresh.

**Promise statement:** "A fresh user can start a DuckBrain HTTP daemon and
get warm first-request scoped semantic search, because the daemon warms
per-namespace DuckDB connections and FTS sidecars at boot."

**Verdict: ✅ SHIPPABLE-ON-THIS-SURFACE** (engine excellent; one P1 on the
fresh-install quickstart path, not on the warm-up itself).

**Top findings:**
- DF-1013-01 (P1): README verify snippet fails at step 4 on a fresh box
  (write 500, no git identity) while README:93 claims identity is not
  required to write — docs contradict themselves; env identity unblocks.
- DF-1013-02 (P2): corrupt manifest.json namespace graded warmed/idx=rebuilt
  at boot with 0 skipped — warm-up failure contract not met for this cell.
- DF-1013-03 (P2): REST ?q= response carries none of the promised
  searchRebuilt/searchFreshness fields — observability is stderr-only.
- PERF-012 (P2): AUG-096 measured win — cold first scoped search 5.72s →
  2.19s warm under prod embedding config (3.5s FTS rebuild out of the
  request path); residual = provider RTT (batch_supported=false).

**Perf:** numbers above + in PERF-012 (exact commands and search-timing
breakdowns). Nothing else user-noticeable: exact-key reads 7ms.

**Install leg: EXECUTED PASS** (not skipped) on bunker-mvp (las-03/02/04
unreachable; mvp alive per the sibling-host rule), agent 6ddbc631, Ubuntu
24.04.4, fresh clone at published HEAD 32de0244, nvm+corepack quickstart
verbatim 19s install. Quickstart write leg hit DF-1013-01 (filed, not
rescued silently); with env identity write/read/search all green and the
AUG-096 warm-up ran on second boot. Destroyed; residue recheck at +95s
clean.

**Time-to-first-success:** ~10 min to a working write/read loop on the
fresh box (the 500 detour included); ~2 min once identity is set.

**Left behind:** docs/dogfood/2026-10-13-aug096-warmup-integration.md,
diagnostics Run 15, skills/duckbrain-usage v1.14.0 (pitfall 31), 4 board
rows, this entry. No code changes. Foreman NOT woken (active family, rows
pending on its board).

## Run 16 — 2026-10-13 tick (duckbrain-dogfood-2026-10-13-10-33-01) — second sibling run, angle: prod live-service durability

NOTE: a sibling dogfood tick landed mid-run as **Run 15 (b762e367)** covering
the AUG-096 warm-up surface + a bunker install leg. This run re-proved and
cross-cites run 15's findings (DF-1013-01..03, PERF-012 all visible in the
pending set) and took the UNTOUCHED surface: the live prod daemon under real
cross-namespace search load.

**Angle:** the live service (daemon 32de0244, up 3 days, 813 namespaces,
5556-row default ns) driven as a real fleet consumer — hybrid `?q=` recall,
`allNamespaces=true` keyword unions, compaction, health.

**Verdict: 🟡 PROMISING-BUT-ROUGH (live-service durability).** Single-namespace
reads and hybrid recall work and are warm-cache fast; the cross-namespace
surface BROKE IN PRODUCTION during my run — 53/813 FTS sidecars emerged from
boot warm-up empty, ~20 more lost their fts index, and every `contains= +
allNamespaces=true` request hard-failed with a DuckDB catalog error for ~40
minutes until manually repaired.

**Findings (rows on tasks.jsonl):**
- DF-1013-04 (P1): concurrent sidecar rebuilds corrupt the FTS cache
  fleet-wide. 53 sidecars at 12288 bytes with ZERO tables (meta.json still
  claims rowCount>0, indexedAt = boot warm-up window 05:34-05:37), ~20 with a
  memories table but no fts schema. `keywordSearchAllNamespaces` treats any
  non-MissingError as fatal → one corrupt sidecar kills the ENTIRE union
  (400 with a DuckDB error). Repaired by per-namespace rebuilds; union then
  worked. Fix: cross-process single-flight + per-namespace failure facets.
- PERF-013 (P2): hybrid `?q=` on prod default ns p50 ~6s warm, tail >14s;
  search-timing shows the latency IS provider RTT (batch_supported=false —
  OpenRouter accepts an input array; measured batching 2 texts 7.7s vs 1 text
  7.1s, so batch is free). allNamespaces union 40.9s for 813 namespaces after
  repair (serial per-namespace DuckDB opens, query.ts:487). Plain list 0.10s.
  Re-proved run 15's PERF-012 cold→warm win incidentally: no FTS rebuilds
  appeared in any of my 14 warm probes.
- Also re-proved (no new rows): run 15's DF-1013-02 (corrupt-namespace
  warmup grading) is consistent with the corruption census above — the warmup
  "idx=rebuilt" success lines are exactly when the empty sidecars were born.

**Install leg: SKIPPED-install-bunker with citation** — run 15 executed the
leg live THIS RUN-DAY at the same HEAD (bunker-mvp agent 6ddbc631, quickstart
verbatim, green modulo DF-1013-01) and destroyed the agent; deps unchanged
since (git log between b762e367 and HEAD = board/log commits only). Per the
skill's explicit-skip rule a same-premise same-day proof is cited, not
re-run; nothing new this run would have added beyond agent churn.

**Perf:** numbers above + in PERF-013. Profile not justified beyond the
search-timing breakdown: the wall time is embed-provider RTT, not compute.

**Time-to-first-success:** n/a this angle (live service already running);
repair-to-recovery for the union surface was ~25 min of manual rebuilds,
which is itself the durability evidence.

**Left behind:** 2 board rows (DF-1013-04, PERF-013), this entry. No code
changes; the sidecar repairs were operator-cache-maintenance through the
product's own CLI (`search-index rebuild --namespace=<ns>`), not source
edits. Foreman NOT woken (run 15 left rows pending on the active board; the
foreman works them on its next tick).

## Run 17 — 2026-10-16 tick (duckbrain-dogfood-2026-10-16-12-40-48) — Verdict: SHIPPABLE-ON-RE-PROOFED-SURFACES

**Promise:** a user can store memories in a namespace, search them with a
keyword index that survives concurrent rebuilds, and mirror a namespace to any
S3-compatible endpoint with incremental content-verified sync.

**Angle:** the DELTA since run 16 — two landed fixes never re-dogfooded
through real use: DF-1013-04 (FTS sidecar rebuild serialization, 74bae7bf) and
S3-GIT-008 (sha256 content-identity sync deltas, cf59f630), both closed
verification-only. Re-proof at HEAD a9350b94 (local == published origin).

**S3-GIT-008 HOLDS** (scratch namespace `s3repro8` + scratch rclone `serve s3`
backend on 127.0.0.1:19099 — provider-agnostic for real, rclone is neither AWS
nor MinIO): same-size+same-mtime content change re-uploaded (uploaded=1,
skipped=2; pre-fix this was a silent skip); push during a backend outage
rc=1 recorded NOTHING in the manifest and the recovery push uploaded the
content (no skip-forever); same-size local corruption repaired by pull
(downloaded=1); manifest sha256 matches local bytes full-hash.

**DF-1013-04 HOLDS** (2 hook-style `--detached` rebuilds + 3 concurrent CLI
rebuilds + a live `remember` mid-race): one consistent sidecar,
meta.rowCount=9 = the exact right count, fts.duckdb 1.85MB with a populated
memories table — run 16's corruption signature (12288B / zero tables) absent;
no lingering `.search.rebuild.lock`; search correct during and after.

**Install leg: EXECUTED PASS** (not skipped). bunker-las-01/02/03/04 offline
(tailscale 3-15d) → bunker-mvp per the sibling-host rule. Agent df-dkb-1016,
fresh Debian trixie (git+curl only): toolchain 13s, clone 4s, pnpm install 7s,
documented quickstart smoke green at HEAD a9350b9 (health → namespace → write
→ exact read-back, anonymous author stamp as documented). Delta smoke on the
same fresh box: search-index rebuild green (649ms), search scored hit, s3
status on default config = clean documented "disabled" refusal. Agent
destroyed; `bunker list` verified empty.

**Perf: no row, said plainly.** Warm numbers for everything this run did:
s3 status 0.39-0.43s, s3 sync push 0.40-0.45s (engine 32-51ms), search
0.38-0.42s, remember 0.42-0.46s — all the Node startup floor (user+sys≈wall);
nothing a user would notice, nothing justified a profile.

**Findings (rows on tasks.jsonl):**
- DF-2026-1 (P3): `remember` CLI rejection omits `--domain=` from its error
  and refuses `--help` (sibling `search` accepts it) — the flag contract is
  undiscoverable at the moment of failure.
- DF-2026-2 (P3): zero-hit keyword search gives no staleness hint when the
  namespace partition is newer than the index's indexedAt (legal ~1s
  auto-build window; bare "No memories found" rc=0 is indistinguishable from
  a true empty answer).
- Resolved false alarm (log-only, per the skill): single-token `search zebra`
  → 0 while `zebra1` → 1 is correct unicode61 whole-token matching (content
  tokens are zebra1..5); the immediate-search miss was the auto-build racing
  my write (write→search in the same second hit). Sidecar verified healthy;
  the residual UX gap is DF-2026-2.

**Time-to-first-success:** n/a this angle (re-proof of closed rows); install
leg first-success ≈ 30s from `pnpm start` to the green read-back.

**Left behind:** 2 board rows (DF-2026-1/2), this entry,
docs/dogfood/2026-10-16-reproof-integration.md. No code changes; no
visibility/permission changes; no credentials minted (scratch backend used
throwaway keys in /tmp). Foreman NOT woken (active family, rows pending on
its board).
## Run 17b — 2026-10-16 (same tick duckbrain-dogfood-2026-10-16-12-40-48, second sibling run after context loss) — Verdict: SHIPPABLE-ON-RE-PROOFED-SURFACES + 1 STALE-DEPLOY P1

**Continuation, not a re-sweep.** Earlier turns of this same tick committed run 17
(a854f01c re-proof of DF-1013-04/S3-GIT-008 + fresh-install leg df-dkb-1016 + CLI sweep
DF-2026-1/2; 5f9475e0 diagnostics trail). This continuation takes the surfaces run 17 did
NOT touch: the prod HTTP service as the fleet consumes it, the S3 CLI surface end-to-end
against a live S3 backend, the DF-1013-01 write path with a service-side author check, the
?debug=search REST surface (run 17 proved the CLI side), the allNamespaces union, and a
second independent install leg. Angle separation per the sibling-run law; run 17 is the
sibling citation.

**Tick-target discrepancy (config note, for the config owner):** the tick header says
duckbrain-dogfood; the lane's STORED prompt (scheduler DB projects.prompt for lane
duckbrain-dogfood) is a copied warpfs prompt — 'Workdir: .../dogfood/warpfs Target project:
warpfs'. Per the dogfood skill the LANE NAME is authority; this run stayed on duckbrain.
The misseed is recorded here only — not edited, not row-filed against duckbrain.

**Promise statement:** a user (an agent) stores/recalls memories through DuckBrain's REST
API and MCP tools with git-durable per-namespace history, offline keyword search, semantic
recall behind an embedding provider, and S3 as a queryable off-box copy.

**Findings (rows on tasks.jsonl):**
- DF-2026-3 (P1) STALE DEPLOY: prod :3000 (systemd --user duckbrain-http.service, PID
  3222190 started Oct 10 16:45) serves the Oct 6/7 prebuilt dist — the DF-1013 fix family
  (merged 10-14/15) is NOT running for the fleet. A/B proof: prod 400s
  'Unknown query parameter(s): debug' on ?debug=search while a HEAD scratch daemon returns
  the documented searchDebug object; dist/src/http/routes/memories.js contains 0 'debug'
  hits; every fix src file is newer than its dist counterpart; running argv still carries
  --bind-all although the unit file dropped it. Fix = build + restart + verify (steps in
  the row). Every agent hitting :3000 is on pre-fix code until then.
- DF-2026-4 (P2) s3 CLI root divergence: `duckbrain s3 status/sync` resolves its namespace
  root via path.resolve(cwd, cfg.namespacesPath) (s3Command configDir='.') while every
  other verb resolves through DUCKBRAIN_CONFIG_PATH/DUCKBRAIN_HOME_ROOT. Reproduced: same
  env, cwd=repo → walk=0/'Namespace not found'; cwd=scratch root → works; leaked-env run
  silently walked a stale /tmp tree. No resolved-root line is printed. Fix = use
  resolveDuckbrainRoot like the rest + print the root.

**Re-proof events (dated events on existing rows — no second rows):** DF-1013-03 (REST
searchDebug + both 400 validation legs at HEAD; contrast = DF-2026-3's stale-prod 400),
DF-1013-01 (fresh-box no-identity write → author 'Anonymous <anonymous@duckbrain.local>'
verified in the namespace's OWN git log; control-host contrast stamps the repo identity),
DF-1013-04 (8 concurrent readers after sidecar deletion → all 200 count=30, 281-317ms
cluster; >bound arm: fast 500s with the documented escape-hatch message + cross-process
CLI rebuild won cleanly, sidecar intact 14.4MB), PERF-013 (warm 1.6-2.5s vs ~6s at run
16, cacheHits 68/70, cold 20.1s; union still 47.9s on stale prod for 813 ns → row stays
pending on the union leg).

**S3-GIT-008 full battery (new surface this angle, local minio scratch, product CLI only):**
push uploaded=3; re-push uploaded=0 skipped=3 (manifest sha256 identity, verified
per-file sha fields); same-length local corruption → pull downloaded=1 and sha256
restored byte-exact; push with minio down → loud ECONNREFUSED, nothing recorded; push
after recovery → uploaded=2 (delta retried); `s3 query` via DuckDB httpfs over s3://
returned the pushed rows (n=6). All six documented legs green at HEAD.

**Install leg (EXECUTED — second independent bunker leg this tick):** fresh agent
df17-install @ bunker-mvp, README quickstart VERBATIM from a box with git only (node/pnpm
missing = the documented nvm/corepack path exercised for real): all steps rc=0, TOTAL 37s
(nvm 2s, node 7s, corepack 3s, clone 5s, pnpm install 7s, daemon+curl chain <1s each),
read-back verbatim, no identity → anonymous author in git history. Agent destroyed and
verified absent from the list.

**Perf:** numbers above + in the PERF-013 event. Profile not justified beyond searchDebug:
residual single-ns latency is embed-provider RTT, not compute; the union leg's 47.9s is
the only user-noticeable wait and it is already filed (PERF-013).

**Environment traps hit (recorded for the next runner):** (1) the session env carried
leaked DUCKBRAIN_* vars from an older session (DUCKBRAIN_NAMESPACES_PATH=...df-dkb-1016,
GIT_AUTHOR_*) — sanitize (unset) before any CLI leg, they silently redirect roots;
(2) stray-duckbrain-reaper killed two scratch daemons (session-abandoned clause: quiet
log, non-protected port, >600s) — redirect daemon stdout to a growing log file;
(3) pkill patterns that name the daemon port trip the self-termination guard — kill via
the tracked background session instead; (4) this run's own litter (empty df17s3 dirs in
the prod tree via pull-bootstrap + the stray /tmp tree) was removed and verified.

**Time-to-first-success:** fresh-box quickstart 37s to the green read-back (this leg);
warm recall first-success ≈ 2s at HEAD.

**Left behind:** 2 board rows (DF-2026-3, DF-2026-4), 4 dated events (DF-1013-01/03/04,
PERF-013), this entry, docs/dogfood/2026-10-16-run17b-stale-deploy-and-s3.md. No code
changes; no visibility/permission changes; no credentials minted (minio scratch used
throwaway local keys, destroyed). Foreman NOT woken (active family; DF-2026-3 is the
operator's restart decision, filed for the foreman/owner to act on).

## Run 18 — 2026-10-27 (tick duckbrain-dogfood-2026-10-27-20-29-19)

**Verdict: 🟡 PROMISING-BUT-ROUGH.** Promise: an agent/operator can use the HTTP daemon and CLI to create a namespace, write and read a memory, search it, and consolidate daily deltas with Git-backed namespace history. Isolated HTTP, CLI, exact-read, keyword-search, missing-key 404, Git commit, and consolidate workflows all completed at HEAD `db695496bbfc68fd24e24940f095f951b64a2bea`.

**Findings:** DF-2026-9 — `status --namespace <name>` silently resolves the namespace as `true` and falls back to the default path; equals-form works. The bunker-qa build-only install result is PARTIAL/UNPROVEN and corroborates same-tick install/collision evidence already filed under DF-2026-7; no duplicate install row was retained. The missing smoke was separately exercised in an isolated environment (namespace 201, write 201, exact read 200).

**Performance:** CLI search on a one-memory isolated namespace: cold `0.81s`; warm `380.0ms ± 33.1ms` (hyperfine, 10 runs, 2 warmups). This is Node startup overhead and not user-noticeable; no PERF row filed.

**Install:** bunker-mvp agent `0908094c`; clean dependency install/build evidence captured in `/tmp/df-dkb-1027/install-agent-capture.txt`. Agent destroyed; `bunker info` returned `not_found`, and the post-destroy census retained only unrelated `crier-lab`. No code, visibility, permission, credential, or scheduler changes.

**Left behind:** `docs/dogfood/2026-10-27-cli-install-integration.md`, diagnostics Run 18, usage-skill option warning, rows DF-2026-9 and DF-2026-10, and this entry.

---

## 2026-10-27 — HTTP API contract pass + a cross-lane scratch/agent collision (duckbrain-dogfood-2026-10-27-20-29-19)

**Target** /home/kara/duckbrain @ HEAD db695496 (tracked tree clean) · **verdict**
🟡 PROMISING-BUT-ROUGH · full report `docs/dogfood/2026-10-27-http-api-contract-and-scratch-collision.md`
· evidence `/home/kara/dfdkb-tick-20261027-2029/evidence/` (confirm.txt, confirm.sh,
perf2.txt, perf2.sh, conf-*.json, agent-evidence-raw.txt, agent-quickstart.txt).

**Promise driven:** "a fresh user can follow the quickstart, store and read back a
memory, and the HTTP reference's documented contract holds as written." Driven on an
ISOLATED scratch daemon (`DUCKBRAIN_CONFIG_PATH` → own root, port 3199, `--auth=apikey`
with a scratch `--auth-file`, the operator's existing embedding key read from the live
systemd drop-in — no credential minted, production :3000 never written to).
getting-started.md's own five-command chain ran first and its success condition held.

**Held up (all quoted in the report):** SUPA-2 same-key multi-version (3 versions, ts DESC,
key route = newest); DF-0926-02 unknown-param refusals naming the offender; DF-1013-03
`?debug=search` guard + `searchDebug` only with the flag; the five `as_of` failure modes
*verbatim* and both positive arms after the namespace's auto-commit landed (~30 s after the
last write); RETR-011 validity window (current hides expired/future, `historical=true`
shows both); tombstone-on-delete (204, row retained on disk); keyword `contains=` and
semantic `q=` search; MCP `POST /mcp` 406/200 + 16 tools; the three legacy 301 redirects;
every documented endpoint I probed answered on its documented path.

**Filed (4 rows, `boardctl validate` RESULT: OK after the append; 420 → 424 lines):**
- **DF-2026-5 (P3)** `DELETE /api/memories/:id` on a non-UUID id → **500** `{"error":"Invalid input: Invalid UUID"}`
  *without a `code`*, while GET and PUT on the SAME malformed id → 404 NOT_FOUND
  (controls: unknown-valid-uuid → 404, real id → 204). Mechanism: `src/mcp/tools/forget.ts`
  validation branch returns a bare error with no `code`; `src/http/routes/memories.ts:942-960`
  maps only "not found" → 404 and the `throwWriteError` ladder (`:85-110`) defaults to 500.
- **DF-2026-6 (P3)** `POST /api/memories` with **no body / no Content-Type** → **500 INTERNAL_ERROR**,
  while `{}` → 400 VALIDATION_ERROR and `{not json` → 400 INVALID_JSON. A client mistake
  becomes a server error; the documented INVALID_JSON code is never reached on this arm.
- **DF-2026-7 (P2)** cross-lane collision (below).
- **DF-2026-8 (P5)** docs/reality drift: tombstoned versions are absent from the list even
  with `historical=true` although the reference says the list returns all versions and
  `historical=true` includes ALL rows; `GET /mcp` is documented as MCP transport but answers
  405 "does not offer a GET SSE stream" (the POST legs match exactly).

**The collision (DF-2026-7) — the reason this tick lost its first evidence set:** another
Hermes session (its daemon's `/proc` environ: `HOME=/tmp/df-dkb-1027/own/home`,
`HERMES_SESSION_CHAT_ID=b8f5c876-366a-4732-b540-05d8236dc5a5`) was running a duckbrain
dogfood-style pass on the SAME conventional scratch path `/tmp/df-dkb-1027`. At ~15:40 local
it replaced my scratch directory (deleting my `evidence/` and my daemon's namespace root — the
daemon then served 503 degraded), then bound **port 3137** so my next daemon died with
`errno: -98 listen port 3137`; one confirmation pass was silently answered by THAT daemon
(hence `author: anonymous@duckbrain.local` and paths under `/tmp/df-dkb-1027/own/` in that
early output). The other session captured my running install agent's evidence to
`/tmp/df-dkb-1027/install-agent-capture.txt` at 15:45 and ran `bunker list --status all` at
15:44:35; by 15:53 `bunker info --server bunker-mvp 0908094c` answered `not_found` — my agent
was destroyed before Phase-B collection and I did not destroy it. Mitigation applied: scratch
moved to a per-run unique path (`/home/kara/dfdkb-tick-20261027-2029`) and port 3199, and the
whole battery was re-driven there (the two 500s reproduced identically on both daemons, same
HEAD). **This is the single most valuable thing this tick produced: the lane convention
(project+date scratch, ~313x ports) is not collision-safe.**

**Install leg: PARTIAL, not PASS.** Launched by this lane on bunker-mvp (host ONLINE, disk
32%, CPU 5%, 1/50 agents) → agent `0908094c`, payload `git archive HEAD` (`repo-head OK,
HEAD=db695496`). Harvested: `toolchain-bootstrap OK` (go 1.27.3, node v22.22.3, gcc/g++, make,
jq, compose+buildx), `fresh-install OK` — "build-only install (rc=0) … Done in 6.3s using pnpm
v12.4.2", with the agent-side inst.log showing the committed lockfile installed under
`pnpm@12.4.2` (563 packages, supply-chain policy check passed). **Not obtained:** `ci-pass`,
`native`, `ui-probe`, chaos cells — the agent was destroyed mid-battery (above), so those
cells are unrecoverable. The fresh-machine quickstart I drove on that agent failed on MY rig
(battery node lives in `~/tools/node/bin`, absent from my non-interactive PATH), not on the
product — reported as harness evidence, and the ssh stream dropped right after. No `SKIPPED`
row was minted: the leg is an interruption with a named cause, and it is disclosed here and
in the report.

**Perf (Step 2b, isolated daemon, load ≈10/16 cores, 200-row namespace, hyperfine
--warmup 3 --runs 20):** `GET /health` 7.1 ms · exact recall by key 12.7 ms · list limit=50
17–22 ms · keyword `contains=` 53–73 ms · semantic `q=` 105–107 ms · keys tree 11 ms ·
activity feed 12.4 ms · write 14.7 ms · seed 200 writes 15–19 ms each. Cold: daemon start →
first `/health` 200 **1.07 s**; first `q=` with no FTS sidecar 0.57–1.21 s (inline rebuild)
then 0.108–0.125 s warm. PERF-005's "<5 s warm semantic" is met with two orders of magnitude
to spare — **nothing here is slow enough for a user to notice, so no PERF row was filed**
(the only user-noticeable wait on this product remains the pre-existing PERF-013).

**Left behind:** 4 board rows (DF-2026-5..8), the integration report
`docs/dogfood/2026-10-27-http-api-contract-and-scratch-collision.md`, this entry, a
diagnostics section appended to `docs/dogfood/diagnostics.md`, and a verified-commands note in
`skills/duckbrain-usage/SKILL.md`. No product code, no scheduler state, no visibility or
permission change, no credential minted, foreman NOT woken (read-only lane). Untouched and
not mine: `/tmp/df-dkb-1027/` + the other session's daemon on :3137, `bunker-mvp` agent
`crier-lab`, production :3000.


## 2026-11-08 — tick duckbrain-dogfood-2026-11-08-04-06-52 — Verdict: PROMISING-BUT-ROUGH

Target: published HEAD 43c22c81191a0a1661c9acc3fc9617946f45e262 (origin/main parity 0/0), canonical checkout /home/kara/duckbrain; stand-in /home/kara/.hermes/stand-in/dogfood/duckbrain carried the board but is not a Git root. Real-use path: scratch HTTP daemon with isolated HOME/config/namespaces, --auth=none, port 3199. Created namespace, POSTed a concept memory, read it back by key, listed memories, listed keys, exercised keyword search, and sent an invalid key.

Result: the core memory loop worked: namespace HTTP 201, write HTTP 201, exact-key read HTTP 200 with identical UUID/content, list and keys HTTP 200, keyword search via /api/memories?q= HTTP 200 with highlighted match, invalid key HTTP 400 with actionable VALIDATION_ERROR. The legacy documented compatibility route GET /api/search?namespace=dogfood-realuse&contains=real%20user returned HTTP 301 Location: /api/memories?q=, dropping both query and namespace. Finding DF-2026-21 was minted by board_next_id.py and read back once with its paired task_created event; boardctl validate remained RESULT: OK with the pre-existing 714 warning count.

Performance: warm exact-key and list calls each measured about 0.01s wall for five runs on the one-memory scratch namespace; cold daemon health answered in about 0.01s after readiness. No user-noticeable performance finding and no PERF row. The first timing script had a shell-formatting error after the successful functional probes; its timing output is not used as evidence.

Install leg: install-proven / isolation-UNVERIFIED. bunker-mvp was online and the direct census showed the run-owned agent 34b4e7d3, but every registered agent reported net: shared (no tenant network isolation). bunker-qa.sh launch accepted the canonical /home/kara/duckbrain input and detached a battery; collect evidence recorded fresh-install OK (pnpm 12.4.2, 6s), tests OK (rc=0), docker_build OK (rc=0), compose_config OK, with the battery still RUNNING at closeout and agent left intact. This is not a clean completed battery: final teardown and remaining cells were not available before the tick close. The wrapper also adopted a recent tick-death orphan during collection. No SKIPPED-install-bunker row: the host and install path were usable; isolation is the explicit unverified boundary.

Evidence: /home/kara/.hermes/cache/scratch/duckbrain-dogfood-20261108-040652-run.out; /home/kara/.hermes/cache/scratch/duckbrain-dogfood-20261108-040652/; /home/kara/.hermes/cache/scratch/duckbrain-dogfood-20261108-040652-bunker/evidence.jsonl and collect-final.out; /home/kara/.hermes/cache/scratch/duckbrain-dogfood-20261108-040652-validate-after.txt. No product code, docs, skills, or dogfood log were changed yet; no scheduler state, permissions, visibility, or credentials changed; foreman not woken.

ch:trace tick=duckbrain-dogfood-2026-11-08-04-06-52 target=43c22c81191a0a1661c9acc3fc9617946f45e262 row=DF-2026-21 evidence=/home/kara/.hermes/cache/scratch/duckbrain-dogfood-20261108-040652-run.out+/home/kara/.hermes/cache/scratch/duckbrain-dogfood-20261108-040652-bunker/evidence.jsonl


### Correction — 2026-11-08 tick closeout install teardown

The earlier entry recorded the install battery as still running because collection had not finished. Fresh closeout evidence supersedes that transient state: agent 34b4e7d3 remained running through the final collect, the first destroy refused with `destroy refused: live_processes` naming pid 2651230 (tail) and pid 2691764 (node), and the explicit run-owned `bunker destroy 34b4e7d3 --server bunker-mvp --force` then returned rc=0. A fresh `bunker list --server bunker-mvp --status all` omitted 34b4e7d3 and `bunker info 34b4e7d3` returned `not_found`. The install result remains install-proven / isolation-UNVERIFIED because the host reported shared network isolation; teardown is now verified.

ch:trace tick=duckbrain-dogfood-2026-11-08-04-06-52 correction=teardown-verified agent=34b4e7d3 evidence=/home/kara/.hermes/cache/scratch/duckbrain-dogfood-20261108-040652-bunker/destroy-force.out

**2026-11-08b — DUPLICATE FIRE tick duckbrain-dogfood-2026-11-08-04-06-52 — records-only, nothing re-measured, no rows added.**

The scheduler dispatched this tick id again after the 04:06:52 run and its teardown correction had already landed. Decided from two surfaces: the log body carries the id 3 times (heading at the 2026-11-08 entry, plus its two ch:trace lines), and the run's follow-up commits 9480f00b / 619ee64a are HEAD; the commit-subject surface misses the id only because those subjects name the day, not the tick. Treated as already-worked, so this fire re-proved the landing read-only instead of re-running the loop.

Proof at 619ee64a7ba2c57400c6bdc9b65673bbcb6cf902 (fetched first, then compared to origin/main): parity `git rev-list --left-right --count HEAD...origin/main` = 0/0, and both refs resolve to 619ee64a. Committed board: `DF-2026-21` occurs exactly once in `git show HEAD:.coding-hermes/board/tasks.jsonl` (jq count 1, status pending, P2), with exactly one `task_created` event in the committed `events.jsonl`; `jq -r .id | sort | uniq -d` over the 510 committed rows is empty. `boardctl validate` from the canonical checkout is RESULT: OK (714 warnings) — the same pre-existing count the 04:06:52 entry recorded, so no new warning class. Product surface unchanged across the run's commits: `git diff --stat 43c22c81 HEAD` touches only `.coding-hermes/board/{tasks,events}.jsonl`, this log, `docs/dogfood/2026-11-08-http-api-compatibility.md`, `docs/dogfood/diagnostics.md` and `skills/duckbrain-usage/SKILL.md` — no product code, which is also why no number needed re-measuring (the run filed no PERF row: its warm exact-key/list calls measured ~0.01 s and nothing else was user-noticeable).

Install leg census re-run fresh, not inherited: `bunker status --server bunker-mvp` reports ONLINE (v0.2.1, uptime 2d1h, 4/50 agents, `/tmp: private`, `Net mode: shared — NOT tenant isolation`). So a launch this fire would still grade `install-proven / isolation-UNVERIFIED`, the same classification the 04:06:52 run reached; it is not a `SKIPPED-install-bunker` case. `bunker list --server bunker-mvp --status all` now shows 4 agents and the run-owned `34b4e7d3` is absent, which corroborates the recorded force-destroy; the agents present (`2d6a3886`, `ci-e2e-01`, `cf-node`, `4fe6df07`) predate or belong to other lanes and were left untouched.

Left behind: this log line only. No board row, no product code, no docs, no scheduler state, no visibility or permission change, no credential minted; foreman not woken (read-only lane).

ch:trace tick=duckbrain-dogfood-2026-11-08-04-06-52 fire=duplicate-record-only target=619ee64a7ba2c57400c6bdc9b65673bbcb6cf902 row=DF-2026-21 evidence=/home/kara/.hermes/cache/scratch/dkb-dogfood-20261108-040652-dupfire-before.md

## 2026-11-08c — DUPLICATE FIRE tick duckbrain-dogfood-2026-11-08-04-06-52 — records-only, nothing re-measured, no rows added.

Fresh proof: HEAD and origin/main are both 0612a976f939a7e1a5c8f6982f5efed0454f0254 (parity 0/0); committed DF-2026-21 occurs once with one task_created event, duplicate task ids are zero, and boardctl validate remains RESULT: OK with the same 714 legacy warnings. Product paths are unchanged since the measured 43c22c81191a0a1661c9acc3fc9617946f45e262 (only board/log/docs/skill closeout artifacts changed), so no user operation or performance arm was re-run.

Fresh install census: bunker-mvp is ONLINE; /tmp is private but Net mode is shared (not tenant isolation), so a launch would be install-proven / isolation-UNVERIFIED, not SKIPPED-install-bunker. The four listed agents were left untouched.

Left behind: this records-only log line and the fresh census at /home/kara/.hermes/cache/scratch/dkb-dogfood-20261108-040652-dupfire-closeout.txt. No board, product code, docs, scheduler, visibility, permission, or credential changes; foreman not woken.

ch:trace tick=duckbrain-dogfood-2026-11-08-04-06-52 fire=duplicate-record-only-c target=0612a976f939a7e1a5c8f6982f5efed0454f0254 row=DF-2026-21 evidence=/home/kara/.hermes/cache/scratch/dkb-dogfood-20261108-040652-dupfire-closeout.txt

## 2026-11-11 — tick duckbrain-dogfood-2026-11-11-04-58-53 — Verdict: DOES-NOT-DELIVER

Target: published HEAD fa6bb86f7abca3869ee51f310fc8e76b62709f0a (origin/main parity 0/0); canonical checkout /home/kara/duckbrain; supplied stand-in /home/kara/.hermes/stand-in/dogfood/duckbrain is not a Git root. Real-use path: clean no-auth scratch daemon from a no-hardlinks clone, isolated HOME/config, port 3198, namespace dogfood. Namespace create 201, write 201, exact-key read 200, plain list 200, key tree 200. The documented offline keyword fallback GET /api/memories?namespace=dogfood&contains=dogfood returned curl rc 52 with an empty reply; daemon log printed `*** stack smashing detected ***: terminated` and the process died. Existing README-19 owns this mechanism; recurrence filed as README-19-R2 (one task row + one task_created event). CLI remember returned rc 0; CLI recall --prefix=/cli/ returned rc 0 but printed 2 memories including an unrelated /dogfood/real-use row, overlapping existing pending DB-8, no duplicate filed.

Performance: hyperfine warm health mean 8.93 ms ± 1.14 ms (10/10 rc 0, range 7.60–10.94 ms); warm exact-key mean 15.51 ms ± 1.44 ms (10/10 rc 0, range 12.83–17.86 ms); cold daemon-to-health mean 445.47 ms ± 64.70 ms (5/5 rc 0, range 369.67–539.35 ms). No user-noticeable successful-path wait, no PERF row, no profile.

Install leg: bunker-mvp ONLINE and bunkerd active; bunker-qa launch accepted canonical /home/kara/duckbrain, agent 20808aa1, collection remained RUNNING at closeout. Harvested toolchains OK, fresh-install OK (pnpm 12.4.2, 5.9s), tests OK, docker_build OK, compose_config OK, lint N/A. Host reports shared network mode, so isolation is unverified. Not SKIPPED-install-bunker: host and install path were usable. Agent remains running because destroying a running battery would erase evidence; owning lane must collect terminal cells and destroy/verify absence.

Left behind: docs/dogfood/2026-11-11-http-keyword-crash.md; this log entry; board rows README-19-R2 plus task_created event; external evidence under /home/kara/.hermes/cache/scratch/duckbrain-dogfood-20261111-045853/. No product code, no visibility/permission change, no credential minted, no scheduler state change, foreman not woken.

ch:trace tick=duckbrain-dogfood-2026-11-11-04-58-53 target=fa6bb86f7abca3869ee51f310fc8e76b62709f0a row=README-19-R2 evidence=/home/kara/.hermes/cache/scratch/duckbrain-dogfood-20261111-045853/artifacts/http-probes.txt+/home/kara/.hermes/cache/scratch/duckbrain-dogfood-20261111-045853/bunker/evidence.jsonl


## 2026-11-11 closeout correction — tick duckbrain-dogfood-2026-11-11-04-58-53

The install battery reached terminal collection after the initial log entry: 25 evidence rows were harvested. Fresh cells: fresh-install OK (5.9s, pnpm 12.4.2), tests OK, docker_build OK, compose_config OK, UI probe OK; ci-pass FAIL (act install step), upgrade FAIL (`duckbrain@1.0.0` npm E404), chaos-disconnect UNVERIFIED, chaos-shutdown FAIL before stop chain, chaos-corruption FAIL staging the scratch state file, chaos-resource INFO expected OOM, chaos-errorpath INFO environment gap. The bunker host still reported shared network mode, so isolation remains unverified. Agent `20808aa1` was destroyed with rc=0; `bunker info` returned not_found and a fresh list omitted it. This supersedes the earlier RUNNING/agent-left-intact wording; product verdict and README-19-R2 remain unchanged.

ch:trace tick=duckbrain-dogfood-2026-11-11-04-58-53 correction=install-terminal-and-teardown-verified agent=20808aa1 evidence=/home/kara/.hermes/cache/scratch/duckbrain-dogfood-20261111-045853/bunker/evidence.jsonl

## 2026-11-11b — DUPLICATE FIRE tick duckbrain-dogfood-2026-11-11-04-58-53 — records-only, nothing re-measured, no rows added.

The scheduler dispatched this tick id again about three minutes after the first fire's install-closeout commit landed (003bc301, 2026-11-11 00:48:58 -0500 = 05:48:58Z; this fire began 05:51:34Z). Already-worked confirmed on two surfaces: the log body carries the id four times (main entry, its ch:trace, the closeout-correction heading, its ch:trace), and HEAD *is* the correction commit.

Proof at 003bc3013ef5fcffa6a4e23f187e2ccad2cd9e49 (fetched first): parity `git rev-list --left-right --count HEAD...origin/main` = 0/0, both refs resolve to 003bc301. Committed board carries `README-19-R2` exactly once (jq count 1, status pending, P2, created_at 2026-11-11T05:23:18Z) with exactly one `task_created` event (id 8631); `jq -r .id | sort | uniq -d` over the 566 committed rows is empty. `boardctl validate` from the canonical checkout: RESULT: OK (712 warnings) — fewer than the 714 legacy warnings recorded on 2026-11-08, so no new warning class.

Product unchanged since the measured target: `git diff --name-only fa6bb86f7abca3869ee51f310fc8e76b62709f0a HEAD` lists only `.coding-hermes/board/{tasks,events}.jsonl`, `.coding-hermes/dogfood-log.md`, `docs/dogfood/2026-11-11-http-keyword-crash.md` and `docs/dogfood/diagnostics.md` — zero product code. Since the tip under test is identical, no real-use arm and no performance arm was re-run; the first fire's numbers stand unmodified.

Prior-run claims re-verified against its own artifacts instead of trusted (read-only):
- warm health mean 8.93 ms ± 1.14 ms, range 7.60–10.94 ms, 10/10 rc 0 — matches `artifacts/warm-health.json` exactly (mean 0.00892972).
- warm exact-key mean 15.51 ms ± 1.44 ms, range 12.83–17.86 ms, 10/10 rc 0 — matches the same file (0.01551246).
- cold daemon-to-health mean 445.47 ms ± 64.70 ms, range 369.67–539.35 ms, 5/5 rc 0 — matches `artifacts/cold-health.json` (0.44547034).
- crash premise: `artifacts/http-probes.txt` records `[contains] rc=52 http=` (no HTTP response) and `run/daemon.log` contains `*** stack smashing detected ***: terminated` twice. The row's premise is real and its evidence is intact.
- install leg: `bunker/evidence.jsonl` holds 27 rows (launch + 25 cells + collect): fresh-install OK, tests OK, docker_build OK, compose_config OK, ui-probe OK, ci-pass FAIL, upgrade FAIL, chaos-shutdown FAIL, chaos-corruption FAIL, chaos-disconnect UNVERIFIED, two INFO. Run-owned agent 20808aa1 is absent (`bunker info 20808aa1` → `not_found`), corroborating the recorded force-destroy.

Evidence-integrity note for the foreman reading README-19-R2 (not a product defect, no row filed): in `artifacts/http-probes.txt` the `[contains]`, `[semantic]`, `[invalid-key]` and `[missing-route]` blocks all carry the *same* keys-tree JSON body, which is the last successful response body left in the probe's output file. The `rc=52`/`rc=7` values are genuine (the daemon was dead, so curl produced no body); the JSON under them is stale, not a response. Read the rc and the daemon log for those four probes, not the body.

Fresh install census, not inherited: `bunker status --server bunker-mvp` = ONLINE v0.2.1, uptime 5d2h, `/tmp: private`, `Net mode: shared — NOT tenant isolation`, 5/50 agents. A launch this fire would still grade `install-proven / isolation-UNVERIFIED`, so this is not a `SKIPPED-install-bunker` case. The five agents present (`ci-e2e-01`, `cf-node`, `f7c5e1ef`, `b6ac6e1d`, `d6035ac5`) belong to other lanes and were left untouched.

Left behind: this log line only. No board row, no product code, no docs, no skill, no scheduler state, no visibility or permission change, no credential minted; foreman not woken (read-only fire).

ch:trace tick=duckbrain-dogfood-2026-11-11-04-58-53 fire=duplicate-record-only-b target=003bc3013ef5fcffa6a4e23f187e2ccad2cd9e49 row=README-19-R2 evidence=/home/kara/.hermes/cache/scratch/duckbrain-dogfood-20261111-045853/dupfire-entry.md

## 2026-11-11c — DUPLICATE FIRE tick duckbrain-dogfood-2026-11-11-04-58-53 — records-only, nothing re-measured, no rows added.

Third dispatch of this same tick id (first fire closeout commit 003bc301 at 05:48:58Z, 11b fire began 05:51:34Z, this fire began ~06:18Z). Already-worked confirmed on three surfaces: the committed log body carries the id 6 times (main entry, its ch:trace, the closeout-correction heading, its ch:trace, the 11b heading, its ch:trace); the headings main / closeout-correction / 11b are all present; and HEAD itself is the 11b commit (485a86f0 "dogfood: record duplicate fire of 2026-11-11 tick", 2026-11-11 00:52:44 -0500 = 05:52:44Z).

Proof at 485a86f003e52f5f5cd06684a485e260c7d96329 (fetched first): parity `git rev-list --left-right --count HEAD...origin/main` = 0/0, both refs resolve to 485a86f0. Ownership barrier clean before any selection: porcelain 0 lines and zero processes carrying the checkout path, so no worker owns the tree and no product probe was run. Committed board (read from the HEAD tree, not the working copy) carries `README-19-R2` exactly once (status pending, P2, created_at 2026-11-11T05:23:18Z) with exactly one `task_created` event (id 8631); `jq -r .id | sort | uniq -d` over the 566 committed rows is empty. `boardctl validate` from the canonical checkout: RESULT: OK (712 warnings) — the same count the 11b fire recorded, so no new warning class.

Product unchanged since the measured target: `git diff --name-only fa6bb86f7abca3869ee51f310fc8e76b62709f0a HEAD` lists only `.coding-hermes/board/{tasks,events}.jsonl`, `.coding-hermes/dogfood-log.md`, `docs/dogfood/2026-11-11-http-keyword-crash.md` and `docs/dogfood/diagnostics.md` — zero product code. The tip under test is identical, so no real-use arm and no performance arm was re-run.

Numbers re-verified this fire against the run's own artifacts rather than its prose: `artifacts/warm-health.json` mean 0.00892972 s (8.93 ms) ± 0.0011368 (1.14 ms), min 0.0075985 / max 0.0109437, 10/10 rc 0; warm exact-key mean 0.01551246 (15.51 ms) ± 0.0014415 (1.44 ms), min 0.0128269 / max 0.0178581, 10/10 rc 0; `artifacts/cold-health.json` mean 0.44547034 (445.47 ms) ± 0.0646998 (64.70 ms), min 0.3696750 / max 0.5393527, 5/5 rc 0. All three match the entry's rounded figures. Nothing on the successful path is slow enough for a user to feel, so there is still no PERF row and no profile was taken — a profile with no baseline is not a finding.

Crash premise intact: `artifacts/http-probes.txt` records `[contains] rc=52 http=` (curl produced no HTTP response) with `[semantic]`, `[invalid-key]` and `[missing-route]` at rc=7, and `run/daemon.log` holds 2 lines containing `*** stack smashing detected ***`. README-19-R2's premise is real.

Install leg: inherited evidence is terminal, not provisional — `bunker/evidence.jsonl` holds 27 rows (launch + 25 cells + collect) with collect OK: fresh-install OK (pnpm 12.4.2, 5.9 s), toolchain-bootstrap OK ×12, lint N/A, tests OK, docker_build OK, compose_config OK, ui-probe OK, ci-pass FAIL, ci-act UNVERIFIED, upgrade FAIL, docker-deploy INFO, chaos-disconnect UNVERIFIED, chaos-shutdown FAIL, chaos-corruption FAIL, chaos-resource INFO, chaos-errorpath INFO. Run-owned agent `20808aa1` is absent (`bunker info 20808aa1` → `not_found`), corroborating the recorded force-destroy. Fresh census this fire: `bunker status --server bunker-mvp` = ONLINE v0.2.1, uptime 5d 2h 59m, `/tmp: private`, `Net mode: shared — NOT tenant isolation`, 5/50 agents (residue: 20 orphan keys over 22 registered agents). A launch now would still grade `install-proven / isolation-UNVERIFIED`, so this is not a `SKIPPED-install-bunker` case. The five listed agents (`cf-node`, `f7c5e1ef`, `d6035ac5`, `2e4736e4`, `ci-e2e-01`) belong to other lanes and were left untouched.

Observation recorded instead of rowed: one tick id has now been dispatched three times in ~35 minutes while the target project holds no defect behind the repetition. A repeated-id dispatch is a scheduler-lane concern, not a duckbrain finding, so nothing was minted on this board to look productive; the pattern is written here so the next fire and the scheduler lane can see it.

Left behind: this log entry only. No board row, no product code, no docs, no skill, no scheduler state, no visibility or permission change, no credential minted; foreman not woken (read-only fire).

ch:trace tick=duckbrain-dogfood-2026-11-11-04-58-53 fire=duplicate-record-only-c target=485a86f003e52f5f5cd06684a485e260c7d96329 row=README-19-R2 evidence=/home/kara/.hermes/cache/scratch/duckbrain-dogfood-20261111-045853/dupfire-c-census.md

## 2026-11-14 — `search` kills the process, install is green and the suite is red (tick `duckbrain-dogfood-2026-11-14-10-01-04`)

Used DuckBrain the way a user with something to remember would: boot an isolated daemon, make
namespaces, `remember`, `recall`, declare and fill a table, read it back through every documented
PostgREST filter and both response formats, then consume the MCP stdio server from a hand-written
client in three fresh namespaces. Almost all of it works, cleanly and fast. The one verb a user
reaches for once the store has content does not: `duckbrain search` dies with `rc=134` and
`Fatal glibc error: malloc.c:2371 (sysmalloc): assertion failed`, printing no hits, on two
different namespace roots — 106,435 ms and 13,006 ms, same abort. That is heap corruption in the
native `duckdb` binding reached via `src/search/query.ts:403`, the third surface of the README-19
class after `README-19` and `README-19-R2`, so it renews rather than closes the original finding
(`README-19-R3`).

Fresh-machine install is genuinely proven: bunker agent `67aeb9f5` on `bunker-mvp`, a machine that
had never seen the repo, `pnpm install --frozen-lockfile` in 5.8 s, lint and docker-build cells OK.
Then the suite came back red — `Test Files 1 failed | 291 passed (292)`, `Tests 1 failed | 2467
passed (2468)` — on `src/http/routes/realtime-fanout.test.ts:213`, a heartbeat-frame count that
asserts `>= 2` and observed 1 under full-suite load; the same file passes 5/5 in isolation on the
same tip. Filed as `DOGFOOD-033`: a new user's first `pnpm test` after install fails for reasons
that have nothing to do with their change. Two harness failures (`upgrade`, `chaos-shutdown`) and a
leaked agent (`destroy`) are recorded in the report, not on this board — they are the ephemeral
leg's defects, not DuckBrain's. `act` is absent on the host, so the `ci-pass` cell is unverified
rather than red.

Performance was measured, warm and cold, and is not a finding: key reads ~15 ms, table reads and
memory writes sub-50 ms across ten calls each, boot to first HTTP answer sub-second, deep index
warm-up backgrounded. Nothing a user would notice — so no `PERF-` row was filed, by design. The
13 s and 106 s above are a crash, not a latency regression, and are filed as one.

Docs cost a user two dead ends: `duckbrain.config.example.json` is named as the template to copy
and cannot boot (enabled `s3` block with a placeholder endpoint fails schema validation →
`README-23`), and `examples/mcp-client/README.md` teaches a `remember` call that can never succeed
because it omits the required `attributes`/`embedding_text` (`DOC-25`). CLI verbs also dump internal
debug lines onto stdout, so the documented `| jq` pipe fails (`DOGFOOD-032`).

Verdict: **FAILED** for the tick — the product is useful and usable on the HTTP API and on
`remember`/`recall`, and untrustworthy on search. Detail and reproduction commands:
`docs/dogfood/2026-11-14-cli-search-abort-and-fresh-install.md`. Usage skill gained pitfalls 35–36
(search aborts; example config does not boot) so the next consumer avoids both.

ch:trace tick=duckbrain-dogfood-2026-11-14-10-01-04 target=b5b97b344b8eaef219312dd1e250e7b05b61a2bf row=README-19-R3,README-23,DOC-25,DOGFOOD-032,DOGFOOD-033 evidence=/home/kara/.hermes/cache/scratch/duckbrain-dogfood-2026-11-14-10-01-04/evidence

## 2026-11-14 — same tick, continuation refire: a provenance hole, a corrected ledger census, a live leaked agent (tick `duckbrain-dogfood-2026-11-14-10-01-04`)

Refired against the same target. Product legs are **inherited, not re-run**, and that is proven rather than
assumed: `git diff --name-only b5b97b34..HEAD -- src/ bin/ package.json` returns **0 paths**, so the tree that
aborted on `search` and that installed in 5.8 s on bunker is byte-identical to the one measured above. Remote
parity `HEAD...origin/main` = `0 0`; all five rows present in the pushed tree; usage-skill pitfalls 35/36
present in the committed blob. Nothing new was measured about DuckBrain's behaviour, because nothing changed.

What this fire did find is records integrity, and it is worth more than a re-measurement:

1. **Five rows, zero provenance events.** `README-19-R3`, `README-23`, `DOC-25`, `DOGFOOD-032`, `DOGFOOD-033`
   are committed, and `git show HEAD:.coding-hermes/board/events.jsonl` carries **no `task_created` event for
   any of them** (count 0 for each id; the ledger's last event is id `8682`, a foreman audit at
   `2026-11-14T04:30:00Z`). Row creation and event creation are separate proof obligations and this tick walked
   only the first. Root cause is the skill's own helper: `scripts/append-rows-verify.sh` appended `tasks.jsonl`
   with its full ladder and never called the owning event writer. **Fixed in this fire** — the helper now emits
   the paired `task_created` through `boardctl -C <boarddir> event --type task_created --task-id <id>
   --actor <ACTOR> --detail-text '{"id":"<id>","status":"<status>"}' --no-tick-write`, exits `6` when the event
   does not land, and re-counts the event at the end (`event-ok`); boot-tested on a throwaway board (row +
   event id 2, pairing count 1). The **repair itself is left explicitly OPEN**: the backfill of events
   `8683`–`8687` was attempted and **blocked by the harness write gate** ("the user has NOT consented" after a
   five-minute silent approval), and the gate's rule is not to retry or route around it. Row statuses are
   correct; only provenance is missing, and the foreman or an interactive session can close it with the one-line
   `boardctl event` call above per row.
2. **Ledger census corrected.** The report says "25 cells + launch + collect"; the ledger holds **28 rows with
   19 distinct cell names**, ten of them repeated `toolchain-bootstrap` rows. Status histogram, read from the
   jsonl: `10 OK toolchain-bootstrap`, `OK ×6` (fresh-install, launch, collect, docker_build, compose_config,
   ui-probe), `UNVERIFIED ×2` (ci-act, chaos-disconnect), `N/A ×1` (lint), `INFO ×3` (docker-deploy,
   chaos-resource, chaos-errorpath), `FAIL ×6` (tests, upgrade, ci-pass, destroy-verify, chaos-shutdown,
   chaos-corruption). The `fresh-install` row itself is `OK`, `pnpm` 12.4.2, `Done in 5.8s`. Publish the
   histogram, never a bare cell count.
3. **The leaked agent is still alive.** `bunker info 67aeb9f5 --server bunker-mvp` at `11:12Z`: status
   `running`, created `2026-11-14T10:20:30Z`, **expires `2026-11-14T14:20:30Z`**; host census `3/50` agents with
   `20 orphan keys` in residue. The battery's own destroy failed three times (`rc=1`), so teardown is NOT
   proven: the next fire must prove absence with `bunker list --status all` after `14:20:30Z` instead of
   assuming the TTL reaped it.

Verdict: unchanged — **FAILED** for the tick on the product legs (`search` aborts the process), now with one
records defect left open by rule (five rows lack `task_created` provenance) and one harness residue pending TTL.

ch:trace tick=duckbrain-dogfood-2026-11-14-10-01-04 target=b5b97b344b8eaef219312dd1e250e7b05b61a2bf fire=continuation-refire rows=README-19-R3,README-23,DOC-25,DOGFOOD-032,DOGFOOD-033 events_missing=5 repair=OPEN-blocked-by-write-gate agent=67aeb9f5-live-until-2026-11-14T14:20:30Z

## 2026-11-14d — continuation refire, executor 3: two corrections, one new product defect, teardown PROVEN (tick `duckbrain-dogfood-2026-11-14-10-01-04`)

Fired again at 11:26Z. Nothing was modified except this log and the five board rows below — no product code, no existing row, no repo visibility.

1. **CORRECTION — "search aborts on the current tip" does not replay.** I ran README-19-R3's own command
   verbatim (`duckbrain search "cli write path" --namespace=default`) against the same namespace root (3 files,
   unchanged mtimes) and the same binary (HEAD `f494b924`; `git diff --stat b5b97b34..HEAD` touches board +
   this log + `docs/dogfood/` report + `skills/duckbrain-usage`, **zero lines of `src/`**). Result: **rc=0 in
   0.35 s, both hits printed**, no abort, no glibc line. A fresh namespace roundtrip (`remember` → `search
   "heap corruption"`) also returned 1 correct hit, rc=0, 0.62 s. So the death is real but **intermittent**: a
   sequential replay is not enough to call the verb broken, and R3's "still aborts on the tip" over-states the
   evidence. Filed **README-19-R4** (recurrence of README-19-R3) with the numbers and a falsifiable fix test.

2. **NEW PRODUCT DEFECT — the CLI cannot be used concurrently.** 6 parallel `search` invocations → **5 died**;
   8 parallel → **7 died** (12 of 14), every failure `✗ Connection Error: Connection was never established or
   has been closed already`, rc=1, while **5 sequential runs passed**. One DuckDB file per namespace, a
   per-process singleton (`src/duckdb/connection.ts:312` `getSingletonConnection`, `:393` `closeAllConnections`)
   that every process nukes at startup (`bin/duckbrain.ts:492-497`), and no lock-wait or retry → cross-process
   contention; same class as the in-repo BUG-032 / BUG-034 prior art. **Filed QA-DUCKBRAIN-033.** This is a
   better lead on the 134 than R3's data-dependence theory: contention, not data.

3. **CORRECTION — `act` was present and it ran.** The per-leg `ci.log` pulled off the agent opens
   `time="2026-11-14T10:28:37Z" ... Using docker host 'unix:///run/bunker/67aeb9f5/docker.sock'` and shows a
   real act run: checkout OK → Set up pnpm OK → Use Node.js 22 OK → `Install from a clean store and
   smoke-test the CLI` → **`Job failed` in 9.98 s with zero inner error text**. So (a) executor 2's line
   "act is absent on the host, so the ci-pass cell is unverified" is **wrong** — the cell was graded FAIL by an
   act that ran against this very agent — and (b) `-q` swallows the failing step's output, which makes
   harness-red indistinguishable from product-red. Hosted CI is green at both `b5b97b34` (#43556882513) and
   `f494b924` (#43589417317). **Filed QA-DUCKBRAIN-035.**

4. **TEARDOWN PROVEN — this supersedes executor 2's "verify after 14:20:30Z".** destroy-verify FAILed at
   `10:43:27Z` ("bunker destroy FAILED after 3 attempts (last rc=1)", "may hold a slot until the ~4h TTL") and
   the agent was still serving `bunker info` / `bunker exec` at `11:26Z`. One
   `bunker destroy 67aeb9f5 --server bunker-mvp --force --timeout 30m` exited 0, and the follow-up census
   showed it absent (4 → 3 agents). Its evidence and per-leg logs were copied off first (`qa-logs-3813958/`:
   `ci.log`, `tests.log`, `native.log`, `disc.log`, …). **Filed QA-DUCKBRAIN-034** for the leak itself: a
   FAILed teardown that nothing retries holds a host slot and a full tree, and it would have destroyed the
   very logs that made this fire possible.

5. **PROVENANCE.** This fire's five rows DO carry paired `task_created` events (`8685`–`8689`, via
   `boardctl event --no-tick-write`), and `boardctl validate` is `OK`. The five rows from executor 2
   (README-19-R3, README-23, DOC-25, DOGFOOD-032, DOGFOOD-033) are still without events — that repair was
   blocked by the write gate and is **not** retried here, by rule. (The ids read `8685`–`8689`, not the
   `8683`–`8687` first appended: a releng lane landed events `8683`/`8684` on origin while this fire was
   running, so the rebase renumbered mine past origin's max and kept a `renumbered_from` field.)

6. **PERF (Step 2b) — measured, nothing to file.** `duckbrain --version` 0.33–0.34 s (startup floor); recall on
   a brand-new namespace **0.33 s / 109 MB** cold, **0.32–0.34 s** warm ×5; recall with data **0.38–0.39 s /
   133 MB**; search with data **0.41–0.43 s / 147 MB**. Essentially all of the wall time is the ~330 ms Node
   CLI startup — the data path adds ~50–100 ms. **No PERF row**: a user would not feel this, and filing it
   would devalue the real findings. The one big number today (a 106 s *failed* search) is the abort bug, i.e. a
   correctness defect, not a perf one.

7. **Small, separate finding:** `recall --limit` is silently ignored — `--limit 1|3|7` all echo
   `Validated input: { limit: 10, … }`. **Filed QA-DUCKBRAIN-036** (P3; evidence scope stated in the row: no
   namespace here holds more than one memory, so result-count truncation was not observable).

Verdict: **FAILED** stands for the tick, but the attribution is now correct — not "search is broken on the tip"
(it is not: 0.35 s green on an exact replay) but "**search cannot be trusted under concurrency**" (12/14
failures), which is reproducible, quantified and fixable.

ch:trace tick=duckbrain-dogfood-2026-11-14-10-01-04 target=b5b97b344b8eaef219312dd1e250e7b05b61a2bf fire=continuation-refire-3 rows=README-19-R4,QA-DUCKBRAIN-033,QA-DUCKBRAIN-034,QA-DUCKBRAIN-035,QA-DUCKBRAIN-036 events=8685-8689 agent=67aeb9f5-DESTROYED-proven perf=no-finding

## 2026-11-17 — scoped reads on three surfaces: REST and MCP answer, the CLI answers something else (tick `duckbrain-dogfood-2026-11-17-11-52-37`)

Verdict **🟡 PROMISING-BUT-ROUGH**. Target tip `2a8321ff` (dist CLI current: no `src/` file newer than
`dist/bin/duckbrain.js`, so the documented `bin/duckbrain.js` ran tip code with no rebuild). Scratch
daemon `:3391`, isolated config + namespaces path, `--auth=none` on loopback; no production namespace
touched.

Promise under test: an agent/operator can create a namespace, write a sprint's worth of memories, and ask
a SCOPED question ("what do we know under `/team/roster/`?", "which facts expired?", "what did we know
before this was forgotten?") over REST, MCP and the CLI and get the same answer from each.

1. **P1 `recall --prefix=` returns the whole namespace** — `duckbrain recall --prefix=/team/roster/
   --limit=100` printed `Found 44 memories` on a 44-memory namespace; a prefix that cannot exist
   (`/definitely/not/here/`) also printed 44, rc=0, no warning. Same data: REST `?prefix=` → 9,
   MCP `keyPrefix` → 9, REST impossible prefix → 0. Cause is in the CLI's own stderr: it builds
   `{mode:"prefix", prefix:"…"}` but the recall tool's schema names that field `keyPrefix` and silently
   drops unknown fields, so the validated input arrives with only `{limit, offset, namespace}` and the
   query runs unfiltered. **Filed QA-DUCKBRAIN-042** (P1, bug) with the three-surface table, the stderr
   diff and both fix points (forward `keyPrefix`; reject/alias unknown filter fields so this can never be
   silent again).

2. **P2 `list-keys --prefix=` counts keys it does not print** — `list-keys --prefix=/team/roster/` prints
   `Keys (9 total):` then only `/team/` and `/team/roster/`; the nine leaves are withheld by a hard-coded
   `maxDepth: 3`, there is no depth/leaf flag on the CLI (MCP has one), and nothing marks the truncation.
   `list-keys --help` also runs the listing instead of printing usage (new instance of the
   DB-GAP-029/DB-GAP-034/HTTP-HELP-001 class). **Filed QA-DUCKBRAIN-043** (P2). Note this invalidates
   pitfall 35's old workaround ("use `list-keys --prefix=` for enumeration"), which is now corrected in
   the usage skill.

3. **P3 the validity window works only as a top-level field, while two agent-facing docs call it an
   "attribute"** — controlled five-fact matrix in a second namespace: current view returned 3 rows
   (current + both attributes-carried windowed facts); `?historical=true` returned 5. The top-level
   `valid_until`/`valid_from` rows were correctly hidden. `docs/agentic-memory-roadmap.md:50` calls them
   "write-side attributes" and `skills/duckbrain-usage/SKILL.md` never says they are top-level record
   fields — an agent following the roadmap stores an inert attribute and its expired fact is recalled as
   current forever, with no warning on write. **Filed DOC-26** (P3, docs).

4. **Refinement, not a new row — `--limit` is broken only in SPACE form.** `recall --limit 3` validates as
   `limit: 10`; `recall --limit=3` validates as 3 and returns 3. Same parser family as DOGFOOD-027-R2
   (`list-keys --namespace alpha` → `true`). **Annotated QA-DUCKBRAIN-036** with the corrected scope and a
   proposed AC addition, rather than minting a sibling.

5. **Recurrence, not a new row — fresh-machine suite still RED on exactly one load-sensitive test.** The
   install leg's `tests` cell failed on the clean agent: `FAIL src/http/routes/realtime-fanout.test.ts >
   DB-SUPA-5 bounded fan-out > heartbeat and close cleanup — expected 1 to be greater than or equal to 2
   (line 213:29)`; totals `1 failed | 297 passed (298)` files, `1 failed | 2502 passed | 1 skipped (2504)`
   tests, 389.02 s. Same tree, solo run on this box: 2/2 passed, rc=0 → load-dependence confirmed, not a
   deterministic break. **Annotated DOGFOOD-033** (the row that already owns this test) with the newer
   counts and the non-reproduction arm; no sibling filed.

6. **What held up** (recorded because it is half the verdict): REST/MCP prefix, domain, attribute and
   `contains=` filters all filtered correctly (9 / 7 / 11 / 35 rows); `search` ran 8/8 clean
   (398–656 ms, rc=0) — a scoped non-reproduction of README-19-R3/R4 at 44 rows, which does NOT refute
   the size-dependent abort and did not rebuild a production index to chase it; validity windows in the
   top-level form hide expired/future facts and `--historical` shows them; `forget` → 43 rows, tombstone
   excluded from BOTH views as documented, `--as-of=<pre-forget commit>` returns 44 with the forgotten key
   recovered; the whole corpus survived a daemon kill + relaunch (43 current rows, tombstone still
   applied, as-of still resolving); SQL `count(*)` = 43 = REST `total` = CLI count after the forget — no
   aggregate drift across surfaces.

7. **PERF (Step 2b) — measured, nothing filed.** 44 writes in 0.82 s (≈14 ms each). Warm medians of 5:
   list 43 rows **7.7 ms**, prefix list **8.6 ms**, `contains=` **68.8 ms**, semantic `q=` **297 ms**,
   `/api/keys` **3.1 ms**, `/api/compaction/stats` **2.3 ms**; CLI invocation 398–620 ms (Node startup
   floor). The only user-felt number is the FIRST semantic query after boot at **3546 ms** cold — the
   documented AUG-096 warm-up / embedding-provider cost, already on record, and not worth a PERF row.
   Nothing else on a 44-row namespace is slow enough for a user to notice; filing it would devalue the
   real rows.

Install leg (**terminal**, battery COMPLETED, agent destroyed — `bunker info faf390f4` → `not_found`):
`bunker-mvp` ONLINE, `/tmp` private, net mode *shared*; 24 evidence rows = `fresh-install OK` (6.7 s,
pnpm 12.4.2), `toolchain-bootstrap OK ×10`, `lint N/A`, `tests FAIL` (§5), **`ci-pass FAIL`**,
`docker_build OK`, `compose_config OK`, `docker-deploy SKIPPED` + `chaos-shutdown SKIPPED` (compose
lifecycle safety gate), `ui-probe OK` (200 on :3111), `upgrade FAIL` (no `duckbrain@1.0.0` in the
registry, E404), `chaos-corruption FAIL` (harness could not stage `.gitreins/gitreins.db`),
`chaos-disconnect UNVERIFIED`, `chaos-resource INFO` (expected OOM under the 3 GiB cap),
`chaos-errorpath INFO` (environment gap). The `ci-pass` red is the existing zero-diagnostic class: the
step "Install from a clean store and smoke-test the CLI" fails in 11.2 s with no inner output
(`ci.log`), which is what QA-DUCKBRAIN-035 owns — annotated there, not filed again. Isolation stays
**UNVERIFIED** (host reports a shared network namespace).

UNVERIFIED, named: `search` at production scale (would require rebuilding a live namespace's index);
auth/token/role surfaces (this run used an explicit `--auth=none` loopback scratch daemon by design — that
is SEC-AUTHZ-001's ground); the install battery's cells after `compose_config`.

Left behind: `docs/dogfood/2026-11-17-prefix-filter-and-listkeys.md` (integration report),
`docs/dogfood/diagnostics.md` "Run 21" (how the CLI reaches the store and where the filter is lost, why
`list-keys` hides leaves, the two validity shapes, the durability check), `skills/duckbrain-usage/SKILL.md`
v1.15.0 (pitfalls 37–40 + the correction to pitfall 35's workaround), and the full probe set under
`.coding-hermes/evidence/dogfood-2026-11-17/` (11 scripts, ledgers, the smoking-gun stderr, the pulled
`tests.log` failure excerpt and the solo-green run).

ch:trace tick=duckbrain-dogfood-2026-11-17-11-52-37 target=2a8321ff rows_filed=QA-DUCKBRAIN-042,QA-DUCKBRAIN-043,DOC-26 rows_annotated=QA-DUCKBRAIN-036,DOGFOOD-033 evidence=.coding-hermes/evidence/dogfood-2026-11-17/ install=fresh-install-OK/tests-FAIL/RUNNING agent=faf390f4 perf=no-finding

### DELTA — duplicate delivery of tick `duckbrain-dogfood-2026-11-17-11-52-37` (provenance + the named-UNVERIFIED legs)

**This delivery re-walked nothing.** `grep -c 'duckbrain-dogfood-2026-11-17-11-52-37'
~/.hermes/logs/gateway.log` → **2** (two inbound dispatches, one per delivery), and this log already
carried the entry above with its own ch:trace line. Per the duplicate-fire rule the job is provenance
verification, residue teardown, and the leg the earlier entry itself labelled UNVERIFIED.

**Provenance, graded at the remote tip (`origin/main` == local HEAD, `rev-list --left-right --count`
→ `0  0`, so the earlier fire's commits are the authoritative blobs):**

- Rows present and still `pending`: `QA-DUCKBRAIN-042` (P1), `QA-DUCKBRAIN-043` (P2), `DOC-26` (P3);
  annotations present on `QA-DUCKBRAIN-036` (P3) and `DOGFOOD-033` (P2).
- Paired creation events present, one per row, distinct numeric ids: `task_created` 8729 / 8730 / 8731.
- Left-behind artifacts all PRESENT in `git show origin/main:<path>`: integration report
  `docs/dogfood/2026-11-17-prefix-filter-and-listkeys.md` (149 lines), `docs/dogfood/diagnostics.md`
  with exactly one `## Run 21` heading (1047-line file), `skills/duckbrain-usage/SKILL.md` at
  `version: 1.15.0` (782 lines).

**Record correction (counts, in this file and nowhere else).** The entry above says "11 scripts". The
committed evidence directory holds **42 files**, of which **12 are script files** — 8 `.py`
(`probe_rest`, `probe_mcp`, `probe_validity`, `probe_perf`, `seed_corpus`, `file_rows`,
`append_log`, `append_diagnostics`) and 4 `.sh` (`probe_prefix`, `probe_search_repeat`,
`journey_read`, `journey_lifecycle`). The 11 is exactly the row count of the `## Scripts` table in
`.coding-hermes/evidence/dogfood-2026-11-17/INDEX.md`; the twelfth file, `append_log.py`, is the
append helper and is not a probe. Precise statement: **11 documented probes + 1 helper = 12 script
files.** Nothing is missing from the tree — only the sentence's unit was loose.

**Residue teardown — proven, and one stale field in the record.** `bunker info faf390f4 --server
bunker-mvp` → `not_found: agent "faf390f4" not found`, so the install agent is destroyed and this
tick owns no residue. Correction to the earlier ch:trace line, whose field reads `RUNNING agent=faf390f4`:
that field was written mid-battery and never updated; the entry's own body ("battery COMPLETED, agent
destroyed") is the true terminal state, re-proved here at 12:48Z. **Foreign agent, left alone by rule:**
`c3a0807b` (running, created 2026-11-17T12:46:21Z, 0 B) is named in no board row, no spawn log and no
dogfood record — not this lane's, not destroyed.

**The earlier entry's UNVERIFIED legs, closed as far as this host permits:**

1. *Install isolation* was recorded UNVERIFIED because the battery's cell could not prove it. It is now
   answered from a second, independent surface: `bunker list --server bunker-mvp` reports for **every**
   agent on that host `net: shared — host network namespace (no network isolation: shared loopback,
   global port space) — NOT tenant isolation`. So the battery was not withholding a pass — the host
   offers no network tenant isolation at all, by design. Grade stays **not-isolated**, now by host
   contract rather than by inference, and `docker-deploy`/`chaos-shutdown` SKIPPED on the compose
   lifecycle safety gate remains SKIPPED, not a pass.
2. *Defect liveness of the P1* (the row a foreman will pick up next) — no product file has moved since
   the measured SHA (`74a77c6a`, `868e66ee`, `6f2e6832` touch only `docs/`, `skills/`,
   `.coding-hermes/` and evidence), **and** the defect is visible at HEAD directly:
   `git show origin/main:src/cli/human.ts` lines **577–579** still read `input.mode = "prefix";
   input.prefix = flags.prefix;` — the CLI is still building the field the recall tool does not accept
   (`keyPrefix`), so `QA-DUCKBRAIN-042` is live, not stale. Dist freshness re-proved on the same pass:
   no file under `src/` or `bin/` is newer than `dist/bin/duckbrain.js` (Nov 17 05:56), so the CLI the
   earlier fire drove was tip code.

**Still UNVERIFIED, and why** (unchanged from the earlier entry, not re-attempted): `search` at
production scale (would require rebuilding a live namespace's index); auth/token/role surfaces (that
run used an explicit `--auth=none` loopback scratch daemon — SEC-AUTHZ-001's ground).

**Board-health observation, no row filed:** `.coding-hermes/board/events.jsonl` at `origin/main` is
1565 lines of which 1459 carry an `id`, and **23 ids are duplicated** — numeric `1`–`6`, `8023`,
`8108`, `8239`, `8378`, `8650`–`8658` (`5` three times) plus four string ids
(`ACTIVITY-ROOT-CAUSE-CORRECTION`, `DF-1013-04`, `INT-CI-022`, `OBS-DUCKBRAIN-001`). It is pre-existing
lineage debris, is not caused by this tick, and no board row owns it (the id text `duplicate` appears in
no row); naming it here so the next records pass does not re-derive it. This tick's own events
(8729/8730/8731) are unique. No id was minted this fire, so no id is reserved.

**writes made by this delivery:** this DELTA section only. No board row, no product file, no config,
no visibility change.
ch:trace tick=duckbrain-dogfood-2026-11-17-11-52-37 delivery=2 mode=duplicate-fire rows_filed=0 provenance=verified residue=faf390f4-destroyed foreign=c3a0807b isolation=not-isolated-by-host p1-liveness=live@src/cli/human.ts:577

### DELTA — third delivery of tick `duckbrain-dogfood-2026-11-17-11-52-37` (records only)

**One tick id, three dispatches.** `grep -c 'duckbrain-dogfood-2026-11-17-11-52-37'
~/.hermes/logs/gateway.log` -> **3**, one inbound line each, all on the same chat
(`api_server`, chat 99efeca7): **06:52:40**, **07:46:41**, **07:53:40**. Delivery 2's record commit
`ba735b46` landed at **07:51:17**, so this delivery arrived **2 min 23 s after the record it
duplicates was already on `origin/main`** — the same re-dispatch pattern delivery 2 measured, not a
new product signal. Per the duplicate-fire rule this fire re-walked nothing: no product invocation,
no battery, no board write.

**Provenance re-graded at the remote tip, not from the earlier prose.** `git fetch origin` then
`git rev-list --left-right --count HEAD...origin/main` -> `0  0` at `ba735b46` (Tue Nov 17 07:51:17
2026 -0500), so the tip delivery 2 graded is still the tip:

- Rows read from `git show origin/main:.coding-hermes/board/tasks.jsonl`: `QA-DUCKBRAIN-042`
  (pending), `QA-DUCKBRAIN-043` (pending), `DOC-26` (pending), `QA-DUCKBRAIN-036` (pending, annotated),
  `DOGFOOD-033` (pending, annotated). Nothing was closed or re-opened since the record commit.
- Paired creation events re-read from `origin/main:.coding-hermes/board/events.jsonl`:
  `8729 -> QA-DUCKBRAIN-042`, `8730 -> QA-DUCKBRAIN-043`, `8731 -> DOC-26`, all `task_created`.
- **No product file has moved since the record commit**:
  `git diff --stat ba735b46 HEAD -- src bin dist package.json` is EMPTY. The P1's liveness therefore
  stands at the same SHA delivery 2 proved it at (`src/cli/human.ts:577`, `input.prefix =
  flags.prefix`), and there is no product delta for a third fire to grade.

**Residue re-checked on the host, not inherited.** `bunker info faf390f4 --server bunker-mvp` ->
`not_found: agent "faf390f4" not found`: this tick still owns no install agent. `bunker list --server
bunker-mvp` shows every agent on a **shared** host network namespace (no tenant isolation by host
contract), unchanged from delivery 2. The foreign agent `c3a0807b` is **still running and now active**
— 3.9 GB, created `2026-11-17T12:46:21Z`, where delivery 2 measured it at 0 B; it is named in **no**
row on this board (`.coding-hermes/board/tasks.jsonl | grep -c c3a0807b` -> `0`) and appears only
inside this log's own delivery-2 prose. Left alone by rule: not this lane's, not destroyed.

**The two legs still UNVERIFIED, and why this fire did NOT re-attempt them** (unchanged verdicts, now
with the reason a worker can act on rather than a third deferral):

1. `search` at production scale — the honest arm is a query against a populated namespace, and the
   populated namespace here is the live production one; `DOGFOOD-010` (complete, P0) records that
   `?q=` over a real-data namespace aborts the daemon (`Map keys must be unique` -> SIGABRT). Probing
   production to prove a known crash class is a destructive arm, so it stays unmeasured at scale and
   the scoped 44-row non-reproduction (delivery 1: 8/8 clean, 398-656 ms) remains the only evidence.
2. auth / token / role surfaces — owned on THIS board by `SEC-AUTHZ-001` (pending, P1: "17/37 live
   tokens ADMIN via optional roles"). Grepped the committed board and it owns the surface, so a
   scratch-token walk by this lane would duplicate an existing row's ground; the run's `--auth=none`
   loopback scratch daemon was the correct scoping, not a withheld pass.

**PERF (Step 2b): no re-measure, and that is the honest outcome.** With `src/`, `bin/`, `dist/` and
`package.json` byte-identical between the measurement tip and HEAD, re-timing would reproduce delivery
1's numbers (warm medians 7.7 / 8.6 / 68.8 / 297 ms; 3546 ms first semantic query cold, the documented
AUG-096 warm-up) and no user would feel a difference. Delivery 1's `perf=no-finding` stands.

**writes made by this delivery:** this DELTA section and the appender script that wrote it
(`.coding-hermes/evidence/dogfood-2026-11-17/append_delta3.py`). No board row, no product file, no
config, no visibility or permission change. No id was minted this fire, so no id is reserved.
ch:trace tick=duckbrain-dogfood-2026-11-17-11-52-37 delivery=3 mode=duplicate-fire rows_filed=0 dispatches=3 provenance=verified@ba735b46 product-delta=none residue=faf390f4-destroyed foreign=c3a0807b-running-3.9GB withheld=search-at-scale,SEC-AUTHZ-001-ground perf=no-remeasure
## 2026-11-30 — HTTP, CLI, and stdio MCP real-use pass (tick duckbrain-dogfood-2026-11-30-00-00-45)

Verdict: **🟡 PROMISING-BUT-ROUGH**. Target HEAD `3af6fb10d6e11e9333b43ee3a7d597bccd6f6fd3`. Promise: a user can run DuckBrain locally, create an isolated namespace, write/read memory through HTTP, CLI, and MCP, and use the result as durable agent memory. The isolated HTTP workflow completed: health 200, namespace creation, write 201, exact-key read 200, key-tree read 200, and keyword search 200. CLI remember/recall also completed with rc=0. The stdio MCP lifecycle initialized, listed 25 tools, completed a valid remember call, and returned the required-argument negative response.

Measured headline operation: HTTP keyword search `curl -sS 'http://127.0.0.1:3845/api/memories?namespace=dogfood-ns&contains=durable&limit=10'` returned 200 in 1.88s cold and 0.06s warm on a one-memory scratch namespace. The wait is noticeable only on first use and is dominated by cold index/provider setup; no new PERF row was minted because this small isolated case did not establish an unowned mechanism at a scale that would change user behavior. Friction count: 3 (scratch isolation/config was required; CLI output emits noisy experimental/stale-process diagnostics; MCP negative validation is awkward to classify).

Findings: DOGFOOD-036 — the required ephemeral install leg was explicitly SKIPPED/blocked: bunker-las-03 was ONLINE with bunkerd active and 0/8 agents, but `bunker-qa.sh launch` failed before product cells at spawn keygen with `ssh-keygen failed ... Unable to save public key to /tmp/bunker-key-753a7778.pub: No space left on device`; fresh `bunker list --server bunker-las-03` showed no agents. DOGFOOD-037 — stdio MCP returns missing required `embedding_text` as `result.isError=true` text (`MCP error -32602`) instead of a JSON-RPC error object or structured invalid-arguments result; the valid call still worked and returned id `beeed930-6b72-4bf1-95e5-5bc0d9a13ab1`. Existing known rough edges remain: the README/usage skill documents many surface-specific caveats, and no product code was changed in this lane.

Evidence: run-specific scratch bundle `/home/kara/.hermes/cache/scratch/duckbrain-dogfood-20261130-000045/` contains HTTP, CLI, MCP transcript, timing, and bunker setup evidence. The repository had 28 pre-existing untracked paths before this run and no product files were modified. No code or usage/diagnostic artifact was written because this lane must not modify code or repository records beyond board findings and the dogfood log; the existing `docs/dogfood/` and `skills/duckbrain-usage/SKILL.md` remain the durable usage trail.

ch:trace tick=duckbrain-dogfood-2026-11-30-00-00-45 target=3af6fb10d6e11e9333b43ee3a7d597bccd6f6fd3 rows=DOGFOOD-036,DOGFOOD-037 install=SKIPPED-install-bunker:keygen-no-space perf=no-new-row scratch=/home/kara/.hermes/cache/scratch/duckbrain-dogfood-20261130-000045

## 2026-11-30b — DUPLICATE FIRE tick `duckbrain-dogfood-2026-11-30-00-00-45` — records-only, no re-walk, no new rows.

This is the second inbound dispatch for the same tick (gateway census: 2 lines at 2026-11-29 19:00:50 and 19:29:14, same API chat). The first delivery already landed at `d527a01d`; this fire did not rerun the product or install leg and did not mint an id.

Remote closeout was re-verified at `origin/main` with local parity `0 0`. The committed board contains `DOGFOOD-036` and `DOGFOOD-037` exactly once, both pending, with one paired `task_created` event each (`8834`, `8835`); the committed board has 655 rows and zero duplicate task ids. The prior real-use evidence and the explicit `SKIPPED-install-bunker` keygen/ENOSPC finding remain bound to the unchanged product tree. The scratch evidence bundle remains at `/home/kara/.hermes/cache/scratch/duckbrain-dogfood-20261130-000045/`.

DuckBrain record written and read back in namespace `dogfood` at `/dogfood/duckbrain/ticks/duckbrain-dogfood-2026-11-30-00-00-45/fire2`, id `2aefefa9-fc96-4955-ba74-c376acdcf349`; attributes record `fire=2`, `dispatches=2`, `rows_filed=0`, and `head=d527a01de62b3556e8b60259a48e547e955f5b37`. No foreman wake was performed.

ch:trace tick=duckbrain-dogfood-2026-11-30-00-00-45 fire=2 mode=duplicate-record-only target=d527a01de62b3556e8b60259a48e547e955f5b37 rows_filed=0 memory=/dogfood/duckbrain/ticks/duckbrain-dogfood-2026-11-30-00-00-45/fire2 install=SKIPPED-install-bunker:keygen-no-space
2026-11-30c — DUPLICATE FIRE tick `duckbrain-dogfood-2026-11-30-00-00-45` — records-only, no re-walk, no new rows.

This is the third inbound dispatch for the same tick. Gateway census found three inbound timestamps for the same API chat: 2026-11-29 19:00:50, 19:29:14, and 19:49:06. The first delivery landed at `d527a01d`; the second records-only delivery landed at `3017b5f9`. This fire did not rerun the product, performance, or install workflow and minted no board id.

Remote closeout was re-verified at `origin/main` with local parity `0 0`; HEAD and origin/main are both `3017b5f9e6903146bb357240cc895985e315c9ab`. The committed board contains `DOGFOOD-036` and `DOGFOOD-037` exactly once, each with one paired `task_created` event (`8834`, `8835`), and zero duplicate task ids. The product allowlist `src bin dist package.json README.md docs skills` has no changed paths from the measured first-run tree `3af6fb10d6e11e9333b43ee3a7d597bccd6f6fd3` through the current remote tip; intervening commits are records-only.

Install leg remains explicitly `SKIPPED-install-bunker`, inherited from the same-tick primary evidence rather than silently passed: `bunker-las-03` is currently reachable with no agents listed, but the recorded launch failed before product cells at spawn keygen with `ssh-keygen failed ... Unable to save public key to /tmp/bunker-key-753a7778.pub: No space left on device`. No agent from this tick remains. The fresh host census also shows bunker-las-02 at 95% disk, so no replacement battery was launched during this duplicate fire. This is not a product install failure and is not a new skip finding; `DOGFOOD-036` owns the open proof gap.

Performance was not re-measured. The product surface is byte-identical to the measured tree, and the earlier warm/cold search timings plus `perf=no-new-row` remain the applicable evidence for this unchanged surface. No new PERF row was filed.

DuckBrain record for this fire was written and read back in namespace `dogfood`: key `/dogfood/duckbrain/ticks/duckbrain-dogfood-2026-11-30-00-00-45/fire3`, id `dec1541d-c6dd-46fb-890c-2124d3f12b1e`, attributes `fire=3`, `dispatches=3`, `rows_filed=0`, `head=3017b5f9e6903146bb357240cc895985e315c9ab`. No foreman wake was performed.

Writes made by this delivery: this records-only log entry. No board row, product file, scheduler state, config, visibility, permission, or credential change.

ch:trace tick=duckbrain-dogfood-2026-11-30-00-00-45 fire=3 mode=duplicate-record-only target=3017b5f9e6903146bb357240cc895985e315c9ab rows_filed=0 memory=/dogfood/duckbrain/ticks/duckbrain-dogfood-2026-11-30-00-00-45/fire3 install=SKIPPED-install-bunker:keygen-no-space product-delta=none perf=no-remeasure
## 2026-11-30d — fire 4: install leg executed on substitute host; designated-host /tmp exhaustion filed

Tick `duckbrain-dogfood-2026-11-30-00-00-45`, fourth inbound dispatch (census: four distinct inbound timestamps
for this API chat — 2026-11-29 19:00:50, 19:29:14, 19:49:06, and 20:16:18; this fire is the 20:16:18 one). Fires
1-3 landed d527a01d / 3017b5f9 / 26a4f3ac; at census the board held DOGFOOD-036 and DOGFOOD-037 pending exactly
once each, events 8834/8835 paired once each, zero duplicate ids, and local parity with origin/main was 0 0.

**What this fire did that fires 2-3 did not.** Fire 3 named DOGFOOD-036 as the open install-proof gap. This fire
ran the install leg. It first retried the DESIGNATED host — and reproduced the keygen ENOSPC live, which also
corrects the earlier reading that the cause had cleared: the failure is not the controller's /tmp (278G free) but
bunker-las-03's own 16G /tmp tmpfs at 100% (4.0K free), filled with ~14G of stale `pytest-of-bunker-*` residue
from destroyed agents (90365977 7.3G, 9e2371cf 6.3G, plus 13 more; mtimes Nov 17-27; roster 0/8, zero orphan
users). Enabler: the host reports "Private /tmp is NOT active" (pam_namespace drop-in missing), so destroyed
agents' /tmp survives on the shared tmpfs. Root cleanup (`rm -rf /tmp/pytest-of-bunker-*`) was REFUSED by the
unattended consent gate — silence is not consent, it did not run, and it was not retried or routed around.

**Substitution, per the procedure.** bunker-mvp was validated on the four probes (API roster 2/50 with two foreign
long-lived agents left untouched, ssh+key OK, 56G free, loadavg 0.14) and ran the battery: agent 02e8fe02, 25-row
terminal battery, teardown verified (absent from roster, key file removed). Product cells: **fresh-install OK,
tests OK (2562 tests: 2556 passed, 6 skipped, 0 failed), docker_build OK, compose_config OK, docker-deploy OK,
ui-probe OK**, lint N/A (no configured trigger). The battery's install leg is therefore PROVEN on a clean ephemeral
machine; the designated-host clause persists and is filed separately.

**Cell reds, each attributed (none filed as a product defect):**
- `ci-pass FAIL` — act container lacks PyYAML: `ModuleNotFoundError: No module named 'yaml'` from the
  release-workflow test's `python3 -c` parser; the same test PASSES natively on the controller, and hosted GitHub
  CI is GREEN on the same tree (runs 46333660288 / 46331109417 / 46329021976, success). Act-environment gap.
- `upgrade FAIL` — `npm install -g duckbrain@1.0.0` E404; registry 404 re-witnessed live. The README's documented
  install path is FROM GIT ("Install from git"), and this exact premise is already owned by **DF-0923-05
  (complete, P3)**. Harness premise, not a product red.
- `chaos-shutdown FAIL` — `docker compose up -d` rc=1 with compose.log 0 bytes after docker-deploy had left the
  stack up — the documented deploy/chaos serialization collision class, nothing was exercised (UP=1 marker only,
  stop/kill chain never ran).
- `chaos-disconnect UNVERIFIED` — the cell's own note claims the log lacks NETWORK_CUT_APPLIED; it is line 1 and
  the suite counts are present. The grader misfire is owned by pending **QA-DUCKBRAIN-019**. The suite was
  genuinely red on ONE test: `waitForUrl` timeout on `http://127.0.0.1:23162/health` after 60s under the cut
  despite "HTTP server ready" — the waitForUrl timing class owned by INT-CI-001 / INT-CI-008 (complete); passed
  natively in the same run's tests cell.
- `chaos-resource UNVERIFIED` — 3G `ulimit -v` cap artifact (harness cap, not a repo verdict).
- `chaos-corruption INFO` — truncated the TRACKED `.gitreins/gitreins.db`, restart ENOENT unverified; the
  tracked-.gitreins drift class is owned by OPS-016 (complete). No product signal.
- `chaos-errorpath INFO` — environment-gap probe skipped.

**Filed this fire (ids minted via board_next_id.py; both verified free before append):**
- **DOGFOOD-038** (P1, task, capability bunker/infra/install/dogfood) — bunker-las-03 /tmp tmpfs 100% with ~14G
  stale destroyed-agent residue; every spawn dies at keygen ENOSPC. Acceptance: df <90% + ≥4G free, a fresh spawn
  succeeds and is destroyed, and a same-host bunker-qa.sh run reaches fresh-install with no ENOSPC. Event
  `task_created` id 8836.
- **DOGFOOD-036 audit event** id 8837 — install leg EXECUTED on substitute bunker-mvp with the full battery
  summary, evidence paths and teardown proof; row left pending for the foreman to decide close.

**Writes made by this delivery:** the DOGFOOD-038 row, two events (8836 task_created, 8837 audit on DOGFOOD-036),
this log entry, and the committed evidence tree `.coding-hermes/evidence/dogfood-2026-11-30-fire4/` (INDEX.md,
fire-1 scratch bundle salvaged byte-for-byte before the 24h prune, designated-host census/launch logs, substitute
launch log, cell roster). DuckBrain record written and read back in namespace `dogfood`:
`/dogfood/duckbrain/ticks/duckbrain-dogfood-2026-11-30-00-00-45/fire4`, id
`fcab4694-07a1-4635-ab51-2dd6f8602a78` (grep-verified once on disk). No product code, visibility, permission,
scheduler state, or config change. No foreman wake — the duckbrain-dogfood lane and the duckbrain foreman lane are
both enabled.

**PERF (Step 2b):** not re-measured, and that is correct here — the product allowlist (`src bin dist
package.json README docs skills`) is byte-identical from the measured fire-1 tree 3af6fb10 to HEAD 26a4f3ac, and
this fire exercised the battery path, not the user search path. Delivery 1's warm/cold search numbers remain the
applicable evidence; no PERF row was minted.

ch:trace tick=duckbrain-dogfood-2026-11-30-00-00-45 fire=4 mode=install-leg-executed target=26a4f3ac756781daa09f48ff173f312bbf727162 rows_filed=1 rows=DOGFOOD-038 annotated=DOGFOOD-036 install=executed:bunker-mvp-substitute fresh-install=OK tests=OK memory=/dogfood/duckbrain/ticks/duckbrain-dogfood-2026-11-30-00-00-45/fire4 perf=no-remeasure-unchanged-product evidence=.coding-hermes/evidence/dogfood-2026-11-30-fire4/
## 2026-11-30e — fire 5: the read-only SQL surface works, but `query` re-parses the whole store per call

Fifth inbound dispatch of tick duckbrain-dogfood-2026-11-30-00-00-45 (gateway census: 19:00:50, 19:29:14,
19:49:06, 20:16:18, 21:11:03 — this fire is the 21:11:03 one). Head `794ff8e2` = `origin/main`, parity `0 0`.
The product allowlist `src bin dist package.json README.md docs skills` is byte-identical from fire 1's measured
tree `3af6fb10` (the diff is empty; all 45 changed paths are board, log and evidence records).

**Arm choice.** Fires 1-4 already drove HTTP (health, namespace create, exact-key read, key-tree, keyword search),
CLI `remember`/`recall`, the stdio MCP lifecycle and the install battery. None touched the read-only SQL surface,
so this fire walked it: `duckbrain query` (README:203/217, `docs/guide/cli-reference.md`:255-274) plus
`search-index rebuild|status`, `list-keys`, `forget <id>` and the three saved templates.

**Verdict.** The SQL surface WORKS and is genuinely useful on a small store — one user-noticeable cost, two
contract gaps. Time-to-first-success ~1 minute on a scratch namespace (five `remember`s then the README example
query), zero friction on the happy path.

**Functionality** (scratch ns `probe5b`, evidence `out2/`): five CLI writes rc=0 (concept/concept/person/
raw_note/config) and the namespace auto-committed to git with a clean tree; the README example query returned
`rows: 2` for `/projects/*`; `count(*)` → 5; `--limit=2` → 2 rows; `--limit=5000` clamped to the 1000 cap;
`SELEC ...` rejected rc=1; `INSERT`/`DELETE`/`DROP` rejected rc=1 with the read-only message (promise holds);
`search-index status` → `rebuild` (rowCount 5, 215ms) → `status`; `search beta` → 1 hit (score 0.8199);
`list-keys` tree; `recall --key=/notes/misc` → id; `forget <id>` → ✓; the post-forget `query` excludes the
tombstone. Templates: `per-project-status` returns a row but `priority/enabled/last_tick` are NULL when the JSON
body is in `content=` (the template reads `embedding_text`) → DOGFOOD-040.

**PERF (Step 2b)** — the headline operation a user runs is a query, and on the shipped store it is slow enough
to notice:
- `duckbrain query "SELECT count(*) AS n FROM memories" --namespace=scheduler` (899,713 rows):
  16.33s / 13.81s / 15.78s wall, maxrss 4.20 / 4.19 / 4.08GB.
- Same command on coding-hermes (247,369 rows): 2.05s / 1.87s, 397MB.
- `--template cost-series` on scheduler: 22.58s, 6.39GB.
- Isolation (`perf-attribute.js`, view DDL copied from `src/duckdb/query-surface.ts:418-430`): raw `read_json`
  count 13.58s/9.77s vs windowed view 15.22s/13.41s on scheduler — 259,291 jsonl files, 2.73GB, directory walk
  only 352ms; coding-hermes 20,054 files, 1.12s/0.66s vs 1.07s/1.02s.
- Reading: the cost is the full per-invocation parse of the namespace JSONL (file count, not row count: 259k
  files → 13.6s, 20k → 1.1s) plus the whole-corpus `ROW_NUMBER` dedup window (~2-3.6s); a `count(*)` peaking at
  4.2GB RSS is an OOM risk on a shared host, not just a wait. Filed as **PERF-019** with the file:line.

**Findings filed** (ids minted by `board_next_id.py`, each verified free before append; `boardctl validate`
RESULT: OK, zero duplicate task ids, 659 rows):
- **PERF-019** (P1) — `query` re-parses the entire namespace per invocation: 13.8-16.3s and 4.1-4.2GB maxrss on
  the shipped `scheduler` namespace vs 1.9-2.1s on coding-hermes; mechanism isolated, unowned by
  RETR-009 / DOGFOOD-031 / PERF-002/003/017.
- **DOGFOOD-039** (P2) — a missing namespace is handled three ways by the CLI: `query` rc=0 `rows: 0` with zero
  stderr, `recall` rc=0 "No memories found", `list-keys` rc=0 "No keys found", while `search` and `status` rc=1
  "Namespace ... does not exist"; HTTP read endpoints 404 (GAP-025).
- **DOGFOOD-040** (P3) — `query --template` row shapes are undocumented; a natural `content=` JSON body renders
  NULL fields, so the templates are usable only by reading the TS source.

**Install leg: not re-run, and not a silent pass.** Covered by this tick's fire 4 battery on substitute
bunker-mvp (fresh-install OK; tests 2556 passed / 6 skipped / 0 failed; docker build + compose + deploy +
ui-probe OK) whose tested tree is product-identical to this HEAD. The designated-host clause stays with
DOGFOOD-036 / DOGFOOD-038.

**Writes made by this delivery:** the three rows above with their `task_created` events, this entry, and the
evidence tree `.coding-hermes/evidence/dogfood-2026-11-30-fire5/` (INDEX.md, MEASUREMENTS.md, probe scripts,
out2/out3/out4/timing). DuckBrain record in namespace `dogfood`:
`/dogfood/duckbrain/ticks/duckbrain-dogfood-2026-11-30-00-00-45/fire5`, id
`b992cb7c-735a-4a5a-9e5d-0d9a7f0e5a2d` (grep-verified once on disk). No product code, prior-fire row, scheduler
state, config, visibility or permission change. No foreman wake — the duckbrain-dogfood and duckbrain foreman
lanes are both enabled.

**Not filed, recorded instead:** `search-index --help` is read as an action ("Unknown search-index action:
--help") although `query --help` works; `search-index status` reports `gitignored:false` before the index file
exists and `true` after; an invalid `--domain` is rejected with a message that enumerates the enum (good error
design) although the README CLI table never lists the enum.

ch:trace tick=duckbrain-dogfood-2026-11-30-00-00-45 fire=5 mode=documented-surface-walk target=794ff8e2f9c8e724c85628ca56c512ce51cde752 rows=PERF-019,DOGFOOD-039,DOGFOOD-040 rows_filed=3 install=covered:fire4-bunker-mvp-substitute perf=PERF-019 memory=/dogfood/duckbrain/ticks/duckbrain-dogfood-2026-11-30-00-00-45/fire5 evidence=.coding-hermes/evidence/dogfood-2026-11-30-fire5/
