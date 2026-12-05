# DuckBrain session hooks for Claude Code

DB-3: the non-Hermes integration for DuckBrain. This directory ships two
Claude Code hooks, a plugin manifest, and a settings installer:

| Hook | When | What it does | Default |
| --- | --- | --- | --- |
| `duckbrain-session-start.mjs` | `SessionStart` | Reads today's recent keys and top keyword hits from the DuckBrain HTTP API and prints a bounded context block. | enabled |
| `duckbrain-journal-stop.mjs` | `Stop` | Captures decision/finding/open-item lines from the transcript as hash-keyed `raw_note` memories. | opt-in |

Both hooks exit `0` and print nothing when DuckBrain is unavailable. A memory
server outage never blocks an agent start or changes a turn.

## Requirements

- Node.js 22 or newer (`node --version`)
- A reachable DuckBrain HTTP daemon (`/health` returns 200)
- The API key in the environment when the daemon uses `--auth=apikey`:

```bash
export DUCKBRAIN_API_KEY='…'   # never paste a key into settings or config.json
export DUCKBRAIN_URL='http://127.0.0.1:3000'  # optional
```

The hooks accept `DUCKBRAIN_TOKEN` as a fallback spelling for the key. No
credential is written to the plugin directory, `config.json`, or Claude's
settings file.

## Install with the settings installer (recommended)

From the repository root:

```bash
export DUCKBRAIN_API_KEY='…'

# One command for one Claude Code installation:
node claude/install.mjs --namespace my-project

# Same, with the opt-in Stop journal enabled:
node claude/install.mjs --namespace my-project --journal
```

The command:

1. copies `hooks/` and `lib/` to `~/.claude/duckbrain-hooks/`;
2. writes `~/.claude/duckbrain-hooks/config.json` (URL, namespace, keywords,
   journal flag — no secret);
3. merges managed `SessionStart` and `Stop` entries into
   `~/.claude/settings.json`, preserving every unrelated hook and setting;
4. backs the original settings up once as
   `settings.json.duckbrain-backup`.

Restart Claude Code after installing. Use a scratch settings file to prove the
installer without touching your real configuration:

```bash
SCRATCH="$(mktemp -d)"
node claude/install.mjs \
  --settings "$SCRATCH/settings.json" \
  --install-dir "$SCRATCH/duckbrain-hooks" \
  --namespace demo \
  --dry-run

node claude/install.mjs \
  --settings "$SCRATCH/settings.json" \
  --install-dir "$SCRATCH/duckbrain-hooks" \
  --namespace demo

cat "$SCRATCH/settings.json"
node claude/install.mjs \
  --settings "$SCRATCH/settings.json" \
  --install-dir "$SCRATCH/duckbrain-hooks" \
  --uninstall
```

`--dry-run` prints the resulting settings JSON and writes nothing. `--uninstall`
removes only managed hook entries and the copied runtime; unrelated settings
and hooks stay in place. The runtime directory is marked
`.duckbrain-install.json` on first install, so a refresh or uninstall refuses to
overwrite/delete a foreign non-empty `--install-dir` by mistake.

## Install as a Claude Code plugin

This directory is also a local marketplace/plugin root:

```text
/plugin marketplace add /absolute/path/to/duckbrain/claude
/plugin install duckbrain@duckbrain-local
```

Claude prompts for the namespace, URL, keywords, and journal flag from the
plugin's user configuration. Export `DUCKBRAIN_API_KEY` in the environment that
launches Claude Code; secrets are deliberately not plugin options.

## What the SessionStart snapshot contains

The hook calls two documented HTTP endpoints against the configured namespace:

```text
GET /api/memories?namespace=<ns>&after=<local-midnight ISO>&limit=8
GET /api/memories?namespace=<ns>&contains=<keyword>&limit=5
```

It renders at most 8 recent rows (deduped, newest first) and at most 5 keyword
hits, wrapped in a `duckbrain-session-snapshot` block. The output is capped well
below Claude Code's 10,000-character hook-output limit. Empty data renders
nothing, so an empty namespace does not add noise to every session.

`after` is local midnight in the agent's timezone; DuckBrain returns the rows
whose timestamps fall inside "today".

## Opt-in decision journal

The `Stop` hook writes only when `journal` is `true` in `config.json` or
`DUCKBRAIN_HOOK_JOURNAL=1` is set. It:

- reads only the last 2 MiB of the transcript;
- scans the newest assistant messages first;
- extracts the same `decision` / `finding` / `open_item` classes as
  `src/cli/session-distiller.ts`;
- redacts token/key/password patterns before writing;
- writes at most 5 records per stop via `POST /api/memories`;
- uses deterministic `/session/<date>/<session>/<hash16>` keys and checks the
  exact key first, so re-running a stop writes zero duplicates.

Record attributes include `session_id`, `session_date`,
`session_source=claude-code`, `record_type`, `message_hash`, and
`distilled_by=claude-code-journal-hook`.

Disable it again without uninstalling the hook:

```bash
node claude/install.mjs --namespace my-project --no-journal
```

## Configuration precedence

Each field resolves as:

```text
DUCKBRAIN_HOOK_*  →  CLAUDE_PLUGIN_OPTION_*  →  DUCKBRAIN_*  →  config.json  →  default
```

Useful variables:

| Variable | Meaning | Default |
| --- | --- | --- |
| `DUCKBRAIN_API_KEY` | HTTP `X-API-Key` value (environment only) | unset |
| `DUCKBRAIN_URL` | Daemon base URL | `http://127.0.0.1:3000` |
| `DUCKBRAIN_NAMESPACE` | Namespace to read/write | `default` |
| `DUCKBRAIN_HOOK_KEYWORDS` | Comma-separated hit keywords | project dir + namespace |
| `DUCKBRAIN_HOOK_JOURNAL` | Enable the Stop journal (`1`/`true`) | off |
| `DUCKBRAIN_HOOK_TIMEOUT_MS` | Total per-hook HTTP budget, clamped 100–5000 ms | `1500` |
| `DUCKBRAIN_HOOK_MAX_CHARS` | Snapshot output cap, up to 9500 | `6000` |
| `DUCKBRAIN_HOOK_CONFIG` | Alternate config file | `<plugin-root>/config.json` |
| `DUCKBRAIN_HOOK_DEBUG` | Print safe error/summary text to stderr | off |

The hooks read the key at request time, so rotating it only requires restarting
Claude Code with the new environment.

## Graceful degradation

- Connection refused, DNS failure, timeout, 401/403, 5xx, malformed JSON, or a
  missing transcript: exit `0` with no stdout/stderr.
- One snapshot leg failing does not discard the other; only when both recent and
  every keyword query fail does the hook stay silent.
- The journal checks an overall deadline and stops before it can become a long
  Stop-hook delay.

Set `DUCKBRAIN_HOOK_DEBUG=1` only while diagnosing; it writes a one-line error
to stderr (still exit 0).

## Tests

```bash
pnpm exec vitest run src/integrations/claude-session-hooks.test.ts
```

The suite uses fake local HTTP servers and scratch settings files. It never
writes to a live namespace.
