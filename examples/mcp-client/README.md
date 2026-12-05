# MCP Client Example

This example demonstrates how to use DuckBrain as an MCP server with a client.

## Setup

1. Install DuckBrain:

```bash
pnpm install --frozen-lockfile
```

2. Configure your MCP client (e.g., Claude Desktop) to use DuckBrain:

**Claude Desktop Config** (`~/Library/Application Support/Claude/claude_desktop_config.json`):

```json
{
  "mcpServers": {
    "duckbrain": {
      "command": "node",
      "args": ["/path/to/duckbrain/bin/duckbrain.js", "stdio"],
      "env": {
        "DUCKBRAIN_NAMESPACE": "claude",
        "DUCKBRAIN_NAMESPACES_PATH": "/path/to/duckbrain/namespaces"
      }
    }
  }
}
```

3. Restart Claude Desktop

## Namespace Resolution

`DUCKBRAIN_NAMESPACE` is what isolates one agent's memory from another's. The
namespace an operation uses is resolved in this order (first one set wins):

1. an explicit parameter — the `remember` tool's `namespace` argument, the
   CLI's `--namespace=<name>`, or the HTTP API's `?namespace=<name>`
2. `DUCKBRAIN_NAMESPACE` from the agent's `env` block
3. `defaultNamespace` in `duckbrain.config.json`
4. `default`

So the config above makes every `remember`/`recall`/`list_keys` call that does
not name a namespace land in `claude`. The env var is applied at runtime only —
it is never written back into `duckbrain.config.json`. To change the namespace
for good, use the `switch_namespace` tool or
`duckbrain config set defaultNamespace <name>`.

`DUCKBRAIN_NAMESPACES_PATH` is the separate "where is memory stored" knob: it
is the directory that holds the namespace repositories (default
`<duckbrain root>/namespaces`). It is a runtime-only override and is never
persisted into the config. `DUCKBRAIN_HOME_ROOT` overrides the install root
itself — that is the other isolation knob.

## Usage

Once configured, DuckBrain provides these tools to Claude:

- `remember` - Store a memory
- `recall` - Query memories
- `list_keys` - List memory keys
- `forget` - Remove a memory

## Example Conversation

**You:** "Remember that my favorite color is blue"

**Claude:** Uses `remember` with the fields the schema requires — `key`, `domain`,
`embedding_text` and `attributes`:

```json
{
  "key": "/preferences/favorite_color",
  "domain": "person",
  "embedding_text": "My favorite color is blue",
  "attributes": {}
}
```

Two details trip up first-time callers. The memory's text goes in
`embedding_text` — `content` is only an optional byte-faithful payload on the
write path and cannot stand in for it. And `attributes` is required, not
optional: pass `{}` when the memory has no structured metadata. `domain` is one
of `person`, `event`, `concept`, `message`, `config`, `raw_note`; a fact about
you is `person`. The key is a filesystem-style path, so it starts with `/`.

**You:** "What's my favorite color?"

**Claude:** Uses `recall` with `key="/preferences/favorite_color"` and returns
"blue" (the stored memory's `embedding_text`).

**You:** "What do you know about me?"

**Claude:** Uses `list_keys` to discover available memory keys, then `recall` to retrieve them.

## When the stdio subprocess dies (DB-8)

An MCP stdio server is a child process owned by the client that spawned it, and
the MCP SDK's `StdioClientTransport` has no reconnect: if that child dies (crash,
OOM kill, daemon restart, a shell that reaps it), **every** later `tools/call` on
the same client fails — the session never recovers on its own. Nothing is wrong
with your config or with DuckBrain's data; the transport is simply gone.

The recovery is one call: tear the session down, spawn a fresh subprocess, and
replay the call **once** — but only for a read. DuckBrain ships that policy as
`recallOverStdio` in `src/mcp/stdio-client.ts` (also usable as a session, when
you want to keep one child alive across many calls):

```ts
import { recallOverStdio } from "duckbrain/dist/src/mcp/stdio-client";

const outcome = await recallOverStdio(
  { key: "/projects/myapp/database" },
  { env: { DUCKBRAIN_NAMESPACE: "claude" }, budgetMs: 45_000 },
);

outcome.result;   // the recall payload
outcome.retries;  // 0 = first attempt worked, 1 = a fresh subprocess answered
outcome.pid;      // the subprocess that actually produced the answer
```

Rules the client enforces, so you do not have to rediscover them:

- **Reads are replayed once, writes never.** A replay is limited to an allowlist
  of idempotent tools (`recall`, `list_keys`, `search`, `table_select`, ...).
  A `remember`/`update`/`forget`/table mutation that hits a dead child raises an
  error with `retries: 0` — it may already have been applied, and a silent
  replay would be a duplicate write.
- **One retry, never a loop.** A second failure surfaces as
  `StdioCallError` (`MCP_STDIO_DROPPED`), naming both attempts.
- **Bounded by your budget.** `budgetMs` covers connect + call + reconnect +
  retry; a retry that cannot finish before the deadline is not attempted
  (`MCP_STDIO_BUDGET_EXCEEDED`).
- **The retry is announced**, one line on stderr, so a lane log shows the drop
  and the replay instead of a mysterious slow call.

If you would rather not handle any of this, run the HTTP server
(`duckbrain http`) and use the streamable-HTTP MCP endpoint — the transport then
belongs to the daemon and outlives your process.

## Testing

Test the MCP connection:

```bash
# Run DuckBrain in stdio mode
node bin/duckbrain.js stdio
```

(Do not use the `--`-separator spelling (`pnpm start` + `--` + `stdio`) here:
under the repo's pinned pnpm the separator is forwarded to the CLI verbatim
and DuckBrain exits with `Unknown command: --`.)
