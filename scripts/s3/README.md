# Deployment note — scripts/s3/

**These scripts are DuckBrain deployment helpers, not part of the product.**

They contain values specific to ONE deployment (the original author's host):
the Hetzner Object Storage endpoint, the `duckbrain` AWS profile name, and
the `s3://duckbrain` bucket layout. They are tracked here as the reviewable,
versioned source of the ops crons on that host ("Deployed as" below) — not as
a general-user feature.

## Using them for your own deployment

Every deployment-specific value is an env var — override, don't edit:

| Hardcoded default | Override via |
|---|---|
| `AWS_PROFILE=duckbrain` | `AWS_PROFILE=<your-profile>` |
| `AWS_ENDPOINT_URL=https://hel1.your-objectstorage.com` | `AWS_ENDPOINT_URL=<your-endpoint>` |
| bucket `duckbrain` / layout `current/git`, `duckbrain/<ns>` | `BUCKET=<your-bucket>` (prefix constants at top of each script) |

In-product equivalent: the daemon's `s3.*` config block (`endpoint`,
`region`, `bucket`, `prefix`, optional `profile`) drives the built-in
auto-push (`src/git/autocommit.ts` → `buildPushEnv`) — provider-agnostic by
construction. These scripts predate that path and are kept for the cron
workflow on the origin host.

## Sync deadline knobs (S3-GIT-007)

Native `s3 sync all push` needs Node.js 22.13 or newer with built-in SQLite
enabled. Its stable
`<namespaces>/.s3state/all-push.guard` file can be empty; do not remove or
replace it to clear a lock. A live process holds the writer lock, and the
OS releases it when the process exits. Stop the existing push and confirm
it has exited before switching between CLI versions.

`duckbrain-s3-native-sync.sh` bounds the native sync at two levels independent
of the run-ledger lock. Both are plain env vars — override, don't edit:

| Knob | Default | Level | Expiry behavior |
|---|---|---|---|
| `S3_SYNC_NAMESPACE_DEADLINE_S` | `300` | per namespace, inside the `duckbrain.js s3 sync all push` call (`src/s3/sync.ts` → `namespaceDeadlineSeconds`) | no-progress window (re-armed on every completed object) AND the deadline floor; the stuck namespace's in-flight SDK calls are aborted and it is skipped with `[S3] sync <ns> timed out after <N>s (S3-GIT-007)`; the pass continues over the remaining namespaces and exits nonzero for the failed one(s). The namespace's TOTAL allowance is derived from its object count (`syncDeadlineBudgetSeconds`), so a large namespace is no longer killed for being large. Only finite positive values are honored — unset, `0`, negative, or non-numeric fall back to `300`. |
| `S3_SYNC_CONCURRENCY` | `8` | per namespace, inside the same call (`src/s3/sync.ts` → `syncConcurrency`) | objects transferred in parallel (clamped 1..32). `1` = the old sequential transfer; the default exists because per-object latency, not bandwidth, was the whole RTO |
| `S3_SYNC_ALL_DEADLINE_S` | `3600` | the whole run: `timeout "$SYNC_ALL_DEADLINE_S" node bin/duckbrain.js s3 sync all push` | `timeout` kills node with `rc=124`; the wrapper logs `FAIL sync-all-deadline rc=124` and exits `1`, so the alert gate counts the run as failed. The value is passed straight to `timeout`: a negative or non-numeric value makes `timeout` exit `125` immediately, and `0` disables the deadline entirely. |

The inner knob exists because one namespace stuck in an SDK call used to hang
the whole pass until the cron watchdog killed the node process ~2h later
(S3-GIT-007); the outer knob is the backstop that bounds the whole run and
makes the failure loud through the alert gate instead of a silent cron.

| File | Deployed as | Role |
|------|-------------|------|
| `duckbrain-s3-sync-all.sh` | systemd user timer `duckbrain-s3-sync.timer` (1 h after the previous pass) | **the** `s3 sync all push` entry point (S3-SYNC-STOPPED-001): clears a crashed run's stale `.s3state/.lock`, then `exec`s the SOURCE CLI (`node --import tsx bin/duckbrain.ts`) so a landed fix runs without a rebuild. The engine writes the run record + per-namespace push records that `s3 status` and the two freshness gauges read |
| `duckbrain-s3-unified.sh` | cron (15 min) | the wrapper: one cron for all layers, internal cadence via markers; holds the flock |
| `duckbrain-s3-native-sync.sh` | called by the wrapper every run | native data-delta sync (`duckbrain.js s3 sync all push`) + the stale-`.s3state/.lock` recovery |
| `duckbrain-s3-daily.sh` | called by the wrapper ≤ once/24h | git-history layer entry — `exec`s `duckbrain-s3-push.sh current/git s3daily` |
| `duckbrain-s3-weekly.sh` | called by the wrapper ≤ once/7d | tar.xz snapshot of all namespace repos → `archives/weekly/`, keeps the newest 12, verifies remote size before deleting the local tarball |
| `duckbrain-s3-push.sh` | called by `duckbrain-s3-daily.sh` | full git-history push of every namespace repo (S3-GIT-002 backoff/state, S3-GIT-003 forced full pass) |
| `s3-alert-gate.sh` | called by the wrapper on **every** run (EXIT trap) | **the** S3 alert implementation (S3-ALERT-001/002): counts consecutive failed wrapper runs, resets on any clean run, delivers via `hermes send` at `S3_ALERT_THRESHOLD` and re-alerts every `S3_REALERT_EVERY`, appends every alert to the fallback/audit log |
| `test-alert-gate.sh` | — | hermetic harness for the gate: threshold crossing, re-alert cadence, delivery-failure fallback, per-job isolation, killed runs, and the wrapper wiring |
| `test-component-completeness.sh` | — | hermetic guard: every component the wrapper invokes is tracked here, the S3 alert path is single-sourced, and no untracked alert helper is deployed |
| `test-push-backoff.sh` | — | hermetic harness for backoff/state (S3-GIT-002) and the forced full pass (S3-GIT-003): 11 runs, real `file://` pushes, no mocks |
| `test-duplicate-bundle-repair.sh` | — | hermetic harness for the duplicate-bundle repair (stub `aws` + stub remote helper) |
| `test-fd-inheritance.sh` | — | hermetic harness for the S3-GIT-006 flock-fd fix (the child must not inherit the lock fd) |

**Completeness invariant:** every script the wrapper invokes must exist in
`$SCRIPTS_DIR` **and** be tracked here. The wrapper resolves
`$SCRIPTS_DIR/${name}.sh` for `native`, `git`, `weekly`, and the alert gate; a
component that lives only in the deployed directory is unversioned, untestable,
and cannot be rolled back — which is exactly how the S3-GIT-007 stall hid
(2026-10-03: the native layer, deployed 2026-09-30, was never committed).

## The S3 alert is ONE implementation (S3-ALERT-002)

`s3-alert-gate.sh` is the only S3 alert implementation. It is called by
`duckbrain-s3-unified.sh`'s `EXIT` trap on every run, so the alert decision and
the backup run share a single signal source (the wrapper's exit status, which
already folds in every failing layer) and a single delivery path
(`hermes send`, with the fallback/audit log).

A second, deployment-only net (`duckbrain-s3-alert.sh`, a log-tailer over
`duckbrain-s3-native.log`) predates the gate. It was committed only on the
unmerged `feat/native-s3` branch (68d09d6e) and never reached `main`; it is
**retired** and pending decommission on the origin host. Do not re-add it, and
do not edit it in place: every `FAIL` line it counted is written by a non-zero
`native-sync` exit, which the wrapper already reports to the gate. See
`docs/ops-scheduled-scripts.md` §"S3 alert path" for the cron mapping, the
decommission command, and the one honest gap (a `SIGKILL`ed wrapper runs no
trap, so it is not counted).


## Remote-side loss: the periodic forced full pass (S3-GIT-003)

Skipping on unchanged refs is what makes the steady state cheap, but the skip is
keyed on **local** refs: when a ref or bundle is lost on the S3 side with no
local change, the namespace is never re-pushed and the loss is silent. Two
mechanisms in `duckbrain-s3-push.sh` restore the accidental self-heal the
pre-S3-GIT-002 layer had:

| mechanism | when it fires | notes |
|---|---|---|
| `DUCKBRAIN_S3_FORCE_FULL=1` | explicit full pass: every namespace **not** in failure backoff is pushed even when its refs are unchanged | on-demand recovery after a known remote-side loss; inherited by the git layer through the wrapper, so `DUCKBRAIN_S3_FORCE_FULL=1 ~/.hermes/scripts/duckbrain-s3-unified.sh` works as-is |
| `DUCKBRAIN_S3_FULL_PASS_INTERVAL_S` (default `604800` = 7d, `0`/non-numeric disables) | automatic: a namespace whose last **successful** push is at least that old is re-pushed even when its refs are unchanged | the only mechanism that can notice a wipe with no local change; the git layer itself runs at most once/24h, so the full pass is spread over the namespaces roughly weekly |

The default interval is 7 days because it matches the weekly archive cadence and
is the shortest cadence that both (a) bounds how long a remote-side wipe can
survive and (b) keeps re-push volume far below the pre-S3-GIT-002 behaviour of
pushing all ~140 repos on every 15-minute tick — roughly 1/7 of the fleet per
day instead of the whole fleet every run. A forced re-push of an unchanged
*healthy* namespace is cheap (the helper lists the remote refs and no-ops); it is
the probe that detects the divergent one.

Wiring: the **weekly** layer (`duckbrain-s3-weekly.sh`, deployed but not tracked
here) is the tar.xz snapshot upload, not a git push, so it is not the place to
force a git re-push from. The git layer is invoked by `duckbrain-s3-unified.sh`
(→ `duckbrain-s3-daily.sh` → this script), at most once per 24h; the age rule
needs no wrapper change because the layer decides per namespace. Both knobs are
plain environment variables, so the wrapper passes them through unchanged and
adds no cadence of its own.

Evidence (per-namespace line + roll-ups, in `duckbrain-<remote>.log`, i.e.
`duckbrain-s3daily.log` for the daily git layer):

```
2026-09-18T21:01:06Z force-push ns-one (age 1789765164s >= 604800s since last_success)
2026-09-18T21:01:06Z skip Hermes DAGger (up-to-date e5391b66cd0a)
2026-09-18T21:01:06Z forced-full: 1 namespace(s) re-pushed despite unchanged refs (env=0 age=1): ns-one
2026-09-18T21:01:06Z forced-full-age: periodic full re-push fired for 1 namespace(s) (interval 604800s since last_success): ns-one
2026-09-18T21:01:06Z OK: pushed=1 skipped=2 failed=0 forced=1 remote_repos=0 duration_s=1
```

Honesty rules: `forced=N` counts *decisions* (the summary line carries it
alongside `pushed/skipped/failed`); a forced push that fails is reported as
`FAIL push <ns>` plus `forced-full: FAILED for:` plus a `PARTIAL` stdout line
carrying the forced count and a `FORCED-FULL PARTIAL` line; and a forced pass
that could not cover namespaces sitting in failure backoff prints a `NOTICE`
line naming them instead of a bare green summary (exit code stays honest —
`1` only when an attempted push failed). A forced pass never overrides the
backoff ladder: that is what keeps one rejecting namespace from consuming the
backup budget.

## Duplicate-bundle ref collisions (self-healed)

`git-remote-s3` stores one bundle per ref **tip**:

```
s3://<bucket>/<subprefix>/<ns>/refs/heads/<branch>/<tipsha>.bundle
```

The directory IS the ref and the filename IS the tip, so normally exactly one
bundle exists. Two racing pushes each write a bundle with a *different* tip sha
under the same ref; from then on every push to that ref is refused and it never
self-heals:

* client side: `error: dst refspec refs/heads/master matches more than one`
* helper side: `! [remote rejected] master (multiple bundles exists on server. Run git-s3 doctor to fix.)`

`duckbrain-s3-push.sh` repairs this itself, per namespace, right before that
namespace's push (inside the wrapper's `flock`; skipped, with a log line, when a
`git-remote-s3` helper is already pushing the same namespace — a concurrent push
could add a third bundle):

1. list the objects under `<url>/refs/heads/<branch>/` and keep the `*.bundle`
   ones — `LOCK#`, `*.lock`, `PROTECTED#` and `.zip` are ignored, exactly as the
   upstream helper does;
2. if more than one bundle exists, the **keeper** is the one whose sha equals the
   local branch tip, else the newest by `LastModified`;
3. every other bundle is copied to
   `s3://<bucket>/quarantine/git/<ns>/<branch>/<sha>.bundle`, the copy's size is
   verified, and only then is the original deleted from the ref path;
4. a bundle whose sha is **not** in the local repo is never deleted (loud
   `repair-skip` line), and if bundles still remain the log says so — the push
   then fails exactly as it did before. A repair is never counted as a pass
   failure, and a non-`s3://` URL template makes zero `aws` calls.

### Rollback

Copy the quarantined object back onto the ref path and the ref is exactly as it
was before the repair:

```bash
AWS_PROFILE=duckbrain AWS_ENDPOINT_URL=https://hel1.your-objectstorage.com \
  aws s3 cp \
  "s3://duckbrain/quarantine/git/<ns>/<branch>/<sha>.bundle" \
  "s3://duckbrain/current/git/<ns>/refs/heads/<branch>/<sha>.bundle"
```

Only while no push is running: afterwards the ref holds two bundles again and
the next pass repairs it again. The same command with the bucket/prefix of the
`archives/git` (weekly) target restores that copy.

## Harness output: per-case ledger + roster contract (`exit 3`)

`test-duplicate-bundle-repair.sh` prints one `PASS:`/`FAIL:` line per assertion and
then a per-case ledger, so a green total can never hide a case that did not run:

```
-----
case ledger:
case A: 17 assertions PASS
case B: 6 assertions PASS
case C: 4 assertions PASS
case D: 6 assertions PASS
case E: 5 assertions PASS
case F: 5 assertions PASS
case G: 8 assertions PASS
roster: 7/7 cases, 51/51 assertions
harness: 51 passed, 0 failed
```

The **roster** — the expected case ids and their expected assertion counts
(`A=17 B=6 C=4 D=6 E=5 F=5 G=8`, 51 total) — is declared inside the script, next
to the ledger logic. Dropping an assertion from a case, or losing a whole case,
is therefore caught by the contract instead of being discovered later:

```
PARTIAL: case A ran 16/17 assertions
PARTIAL: case C did not run (0/4 assertions)
```

Exit codes:

| code | meaning |
|------|---------|
| 0 | every assertion PASS **and** the roster was fully satisfied |
| 1 | at least one assertion FAILed |
| 2 | precondition failure (missing `duckbrain-s3-push.sh`, or the real `git-remote-s3` is not on `PATH`) |
| 3 | **incomplete run** — a case did not run, a case ran fewer assertions than the roster declares, a case ran that the roster does not declare, or the skip hook names an unknown case. The green `harness: N passed, M failed` line is never printed for these: the final line is `harness: INCOMPLETE — roster contract not satisfied (see SKIP/PARTIAL above); exit 3`. |

### Test-only skip hook

`DUCKBRAIN_S3_HARNESS_SKIP_CASE` (comma-separated case ids) marks those cases
`SKIP` and skips their bodies. It exists so the roster contract can be exercised
without editing the script, and it can only make a run *less* green:

```bash
$ DUCKBRAIN_S3_HARNESS_SKIP_CASE=G bash scripts/s3/test-duplicate-bundle-repair.sh
case G: 0 assertions SKIP
SKIP: case G — forced by DUCKBRAIN_S3_HARNESS_SKIP_CASE (test-only) (0/8 assertions)
roster: 6/7 cases, 43/51 assertions
harness: INCOMPLETE — roster contract not satisfied (see SKIP/PARTIAL above); exit 3
$ echo $?
3
```

Normal runs must not set it.
