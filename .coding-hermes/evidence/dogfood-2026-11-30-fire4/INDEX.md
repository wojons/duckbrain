# Dogfood evidence — tick duckbrain-dogfood-2026-11-30-00-00-45 (fire 4)

Committed 2026-11-30 by the duckbrain dogfood lane. This tree makes the fire-4
findings re-readable after the 24h scratch prune. Target HEAD at run end:
26a4f3ac756781daa09f48ff173f312bbf727162 (product allowlist `src bin dist
package.json README.md docs skills` byte-identical since the measured fire-1 tree
3af6fb10d6e11e9333b43ee3a7d597bccd6f6fd3).

## Files

- `las03-launch.log` — fire-4 attempt on the DESIGNATED host bunker-las-03,
  rc=1 at spawn keygen: `ssh-keygen failed ... Unable to save public key to
  /tmp/bunker-key-8258d1a1.pub: No space left on device`. Setup evidence; no
  agent was created.
- `las03-tmp-census.txt` — root census of bunker-las-03 /tmp from fire 4:
  16G tmpfs at 100%, ~14G of stale `pytest-of-bunker-*` residue owned by uids
  of destroyed agents (mtimes Nov 17-27), roster 0/8 / 0 orphan users.
- `mvp-occupancy-prelaunch.txt` — substitute-host roster at launch (2 foreign
  long-lived agents, left untouched) and the slot count.
- `fire4b-launch.log` — launch record on substitute bunker-mvp: identity bound,
  agent 02e8fe02, evidence path, sha256.
- `fire4b-cells.tsv` — the 29-row battery roster as collected.
- `fire1-scratch/` — the fire-1 scratch bundle salvaged byte-for-byte from
  `~/.hermes/cache/scratch/duckbrain-dogfood-20261130-000045/` before the 24h
  prune: HTTP/CLI/MCP transcripts, timings (cold/warm), scratch daemon config,
  namespace fixtures, and the fire-1 entry text. NO EXCLUSIONS: the bundle held
  no credentials or real user data (config.json is the `--auth=none` loopback
  scratch daemon; keys.json is a namespace-listing API response). `metrics/`
  was mode 700 in scratch and remains so here. The per-namespace scratch git
  repos (`namespaces/*/.git`, each a throwaway DuckBrain namespace repo) were
  STRIPPED from this committed copy — their JSONL content ships as plain files;
  no content was excluded.

## Not committed here

- The battery's per-cell logs and full evidence JSONL stay in the durable
  out-of-tree store the harness owns:
  `~/.hermes/qa/evidence/duckbrain/duckbrain-dogfood-2026-11-30-00-00-45-fire4b/qa-evidence.jsonl`
  and `~/.hermes/qa/evidence/duckbrain/qa-20261130T015623Z/` (EVIDENCE-SHA256
  37152f75c2ab2ca2dfed9fd7247bd25b64f2fe5968ca54c378a4709d2d86b971).
  Those paths are durable (`~/.hermes/qa`), not scratch.

## Verdict

fresh-install OK, tests OK (2562 tests: 2556 passed, 6 skipped, 0 failed) on a
clean ephemeral host; installability PROVEN on substitute bunker-mvp because the
designated host bunker-las-03 is spawn-blocked by /tmp tmpfs exhaustion
(filed as DOGFOOD-038; unattended cleanup consent-gated, not executed).
Battery reds attributed in the dogfood-log entry and the DOGFOOD-036 audit event;
none is a product defect.
