/**
 * Human Operator CLI Commands
 *
 * Provides human-readable CLI commands for managing memories.
 * These commands call the underlying MCP tools internally.
 *
 * Commands:
 * - remember <key> --domain=<domain> [--content=<text>|--text=<text>|stdin] --attr=<json> [--namespace=<name>]
 * - recall [options]
 * - list-keys [options]
 * - forget <id> [--namespace=<name>] [--reason=<reason>]
 * - config show|set
 * - namespaces list|add
 * - status [--namespace=<name>]
 * - ssh-test --host=<user@server>
 */

import { readVersion } from "../utils/version";
import { recallTool } from "../mcp/tools/recall";
import { resolveNamespacePath } from "../mcp/tools/shared";
import { resolveAsOfRef } from "../git/asof";
import { searchTool } from "../mcp/tools/search";
import { listKeysTool } from "../mcp/tools/list_keys";
import { rememberTool } from "../mcp/tools/remember";
import { safeJsonStringify } from "../utils/serialize";
import { parseTimeRange } from "../utils/timerange";
import { forgetTool } from "../mcp/tools/forget";
import { updateMemoryRecord } from "../mcp/tools/update";
import { squashTool, getCompactionStatsTool } from "../mcp/tools/squash";
import { executeSegmentConsolidation } from "../storage/segment-consolidation";
import { getConfig, setConfig, registerNamespace } from "../config/index";
import { resolveNamespacesPath } from "../config/index";
import { auditNamespace, describeCorruption } from "../storage/corruption";
import { deleteNamespaceFromDisk } from "../namespaces/lifecycle";
// PERF-004 — lazy S3: clearNamespaceFromS3/planS3Clear pull in
// @aws-sdk/client-s3; defer to the clear-s3 command that actually needs it
// so read-only CLI paths (recall/list-keys/status) never load the SDK.
async function loadLifecycleS3(): Promise<
  typeof import("../namespaces/lifecycle.js")
> {
  return (await import("../namespaces/lifecycle.js")) as typeof import("../namespaces/lifecycle.js");
}
// PERF-004 — lazy s3 CLI subtree (s3/cli imports s3/client → AWS SDK).
async function loadS3Cli(): Promise<typeof import("../s3/cli.js")> {
  return (await import("../s3/cli.js")) as typeof import("../s3/cli.js");
}
import { queryCommand } from "./query";
import {
  assertNamespaceExists,
  isKnownNamespace,
  namespaceNotFoundError,
} from "./namespace-guard";
import { consolidateCommand } from "./consolidate";
import { recallMetricsCommand } from "./recall-metrics";
import { distillSessionsCommand } from "./session-distiller";
import {
  connectToRemote,
  checkRemoteInstall,
  installRemote,
} from "../ssh/client";
import { createTunnel, listTunnels } from "../ssh/tunnel";
import { resolveAuthStorePath } from "./http";
import type { Role } from "../auth/roles";
import { hashApiKey, writeAuthStoreFile } from "../auth/storeSchema";
// AUTH-TOKEN-MINT-001: shared mint/list/revoke contract (also used by the HTTP
// route and the MCP tools) — no second code path for grants or validation.
import {
  SQL_SCOPE_GRANTS,
  TokenAdminError,
  grantTokenRolesInFile,
  listTokensInFile,
  normalizeNamespacePrefixes,
  revokeTokenInFile,
  sqlPolicyFromScope,
  summarizeEntry,
  validateGrantTargets,
} from "../auth/tokenAdmin";
import {
  FABRIC_WRITER_ROLE,
  FABRIC_WRITER_TABLE_GRANT,
  FABRIC_WRITER_TOKEN_KIND,
  FabricTokenError,
  buildFabricWriterTokenEntry,
  canonicalExpiresAt,
  expiresAtFromDuration,
  fabricWriterTableGrants,
} from "../auth/fabric-token";
import type { TableGrant } from "../auth/roles";
import { waitForNamespaceCommit } from "../git/autocommit";
import { execSync } from "child_process";
import http from "http";
import fs from "fs";
import path from "path";
import os from "os";

function getDefaultNamespace(): string {
  return getConfig().defaultNamespace || "default";
}

/**
 * Parse command-line arguments
 * Returns object with positional args and named flags
 */
function parseArgs(args: string[]): {
  positional: string[];
  flags: Record<string, string>;
} {
  const positional: string[] = [];
  const flags: Record<string, string> = {};

  for (const arg of args) {
    if (arg.startsWith("--")) {
      // CLI-TRUNC-001: split at the FIRST "=" only. `split("=")` returned
      // every segment and the destructure kept the first two, so any value
      // containing "=" (an assignment, a URL query string, base64 padding)
      // was silently truncated at the first "=" (`--content="rc=1 dims=4096"`
      // stored "rc"). indexOf keeps the whole remainder.
      const body = arg.slice(2);
      const eq = body.indexOf("=");
      const key = eq === -1 ? body : body.slice(0, eq);
      const value = eq === -1 ? undefined : body.slice(eq + 1);
      flags[key] = value === undefined || value === "" ? "true" : value;
    } else if (arg.startsWith("-")) {
      // Short flags
      flags[arg.slice(1)] = "true";
    } else {
      positional.push(arg);
    }
  }

  return { positional, flags };
}

/**
 * Format memory output for human readability
 * Handles BigInt serialization that DuckDB may return
 */
function formatMemory(memory: any): string {
  return safeJsonStringify(memory, 2);
}

/**
 * Allowed flags for the `remember` command. Any flag outside this set is a
 * typo (e.g. `--conent`) and must be rejected loudly rather than silently
 * ignored — the old parseArgs dropped unknown flags, which let bad invocations
 * store the key as the record body instead of the intended content.
 *
 * `--help`/`-h` are handled BEFORE this check (DF-2026-1); they are not
 * remember-specific flags and must stay out of the set.
 */
const REMEMBER_FLAGS = new Set([
  "domain",
  "attr",
  "namespace",
  "wait",
  "embedding-text",
  "content",
  "text",
  "valid-from",
  "valid-until",
]);

/** The domain enum, in the order the tool's validation prints it. */
const DOMAIN_VALUES = [
  "person",
  "event",
  "concept",
  "message",
  "config",
  "raw_note",
] as const;

/**
 * DF-2026-1: name the flag when the domain contract is violated.
 *
 * The CLI defaults `domain` to "general" when --domain is omitted, so the
 * single most common invocation mistake fails deep inside the tool's zod
 * validation with a bare `Invalid option: expected one of "person"|…` — a
 * message that names the allowed values but never the flag that carries
 * them, at exactly the moment the user needs it. This appends the flag
 * contract to that ONE message. Validation itself is untouched: the same
 * invocations fail with the same exit code.
 */
export function withDomainFlagHint(message: string): string {
  const isDomainEnumFailure =
    /Invalid option/i.test(message) && /"raw_note"/.test(message);
  if (!isDomainEnumFailure || message.includes("--domain=")) return message;
  return `${message} — pass --domain=<d> (one of: ${DOMAIN_VALUES.join("|")})`;
}

/**
 * Minimal reader surface readStdinBody needs from a Readable stream. Defined as
 * a structural interface so tests can inject a fake reader without touching the
 * real process.stdin fd (which hangs under vitest).
 */
interface StdinLike {
  isTTY?: boolean;
  once(
    event: "data" | "end" | "close" | "error",
    listener: (...a: any[]) => void,
  ): unknown;
}

/**
 * Read a body from stdin when content is piped (non-TTY). Returns the trimmed
 * body, or empty string when stdin is a terminal or produces no data.
 *
 * DOGFOOD-003: the previous implementation stored the KEY as embedding_text by
 * default; the CLI had no way to provide a real memory body. We now prefer an
 * explicit --content/--text flag, and fall back to a piped stdin body when no
 * flag is given. If stdin is a terminal (no pipe) we keep the legacy behaviour
 * of defaulting the body to the key.
 */
async function readStdinBody(
  reader: StdinLike,
  timeoutMs: number = 1000,
): Promise<string> {
  // A real terminal has no piped body to read.
  if (reader.isTTY) return "";
  return new Promise<string>((resolve) => {
    let data = "";
    let settled = false;
    const done = (value: string) => {
      if (!settled) {
        settled = true;
        resolve(value);
      }
    };
    // Guard against a non-emitting stream (vitest stdin never fires 'end').
    const timer = setTimeout(() => done(data), timeoutMs);
    reader.once("end", () => {
      clearTimeout(timer);
      done(data);
    });
    reader.once("data", (chunk: any) => {
      data += typeof chunk === "string" ? chunk : chunk.toString();
    });
    reader.once("error", () => {
      clearTimeout(timer);
      done("");
    });
    reader.once("close", () => {
      clearTimeout(timer);
      done(data);
    });
  });
}

/** Exported for testing: resolves the body text for a remember invocation. */
export async function resolveRememberBody(
  flags: Record<string, string>,
  key: string,
  reader?: StdinLike,
): Promise<string> {
  // Explicit content flag wins (--content, --text, legacy --embedding-text).
  const explicit = flags.content || flags.text || flags["embedding-text"];
  if (explicit) return explicit;
  // Otherwise try a piped stdin body.
  const body = await readStdinBody(reader ?? process.stdin);
  return body.trim() || key;
}

/**
 * Remember command
 */
async function rememberCommand(args: string[]): Promise<void> {
  // DF-2026-1: `remember --help` used to be rejected as an unknown flag while
  // sibling verbs (recall/search/forget/namespaces/token) printed usage — the
  // one verb with the richest flag contract was also the least discoverable.
  // Handle help BEFORE parsing so it never reaches the unknown-flag gate.
  if (args.includes("--help") || args.includes("-h")) {
    console.log("Usage: duckbrain remember <key> [options]");
    console.log("");
    console.log(
      "Append a memory to the active namespace (or --namespace=<name>).",
    );
    console.log("");
    console.log("Options:");
    console.log(
      "  --domain=<d>       Domain partition: person|event|concept|message|config|raw_note",
    );
    console.log(
      "  --content=<text>   Memory body (stdin is used when omitted; --text is an alias)",
    );
    console.log("  --text=<text>      Alias for --content");
    console.log("  --embedding-text=<text>  Legacy alias for --content");
    console.log(
      '  --attr=<json>      Attributes as JSON (e.g. \'{"name":"Alice"}\')',
    );
    console.log(
      "  --namespace=<name> Target namespace (default: config defaultNamespace)",
    );
    console.log(
      "  --valid-from=<iso> Validity window start (ISO-8601; absent = valid now)",
    );
    console.log(
      "  --valid-until=<iso> Validity window end (ISO-8601; absent = valid indefinitely)",
    );
    console.log(
      "  --wait             Wait for the namespace commit to land before exiting",
    );
    console.log("  --help, -h         Show this help message");
    return;
  }

  // Space-form normalization for the value-taking remember flags (same
  // treatment as recall/search/forget). parseArgs only splits on "=" so a
  // bare `--domain concept` parses domain as the literal "true" and leaks
  // the value into positionals — a silent wrong-namespace write when the
  // flag is --namespace. --wait is deliberately absent: it is boolean and
  // must not swallow the following token.
  const { positional, flags } = parseArgs(
    normalizeSpaceFormFlags(args, [
      "--domain",
      "--attr",
      "--namespace",
      "--content",
      "--text",
      "--embedding-text",
      "--valid-from",
      "--valid-until",
    ]),
  );

  // Reject unknown flags loudly (scoped to remember only — do NOT change
  // parseArgs globally; other commands keep their loose flag handling).
  for (const flag of Object.keys(flags)) {
    if (!REMEMBER_FLAGS.has(flag)) {
      console.error(`Error: unknown flag '--${flag}' for 'remember'.`);
      console.error(
        "Valid flags: --domain=<d> --attr=<json> --namespace=<name> --wait --content=<text> --text=<text> --embedding-text=<text> --valid-from=<iso> --valid-until=<iso>",
      );
      console.error(
        "Usage: duckbrain remember <key> --domain=<domain> [--content=<text> | --text=<text>] [--attr=<json>] [--namespace=<name>] [--valid-from=<iso>] [--valid-until=<iso>] [--wait]",
      );
      process.exit(1);
    }
  }

  if (positional.length < 1) {
    console.error(
      "Usage: duckbrain remember <key> --domain=<domain> [--content=<text> | --text=<text>] [--attr=<json>] [--namespace=<name>] [--valid-from=<iso>] [--valid-until=<iso>] [--wait]",
    );
    process.exit(1);
  }

  const key = positional[0];
  const domain = flags.domain || "general";
  const namespace = flags.namespace || getDefaultNamespace();
  // Content/body precedence: explicit flag > piped stdin body > key fallback.
  const embeddingText = await resolveRememberBody(flags, key);
  let attributes = {};

  if (flags.attr) {
    try {
      attributes = JSON.parse(flags.attr);
    } catch (error) {
      console.error("Error: --attr must be valid JSON");
      process.exit(1);
    }
  }

  try {
    const result = await rememberTool({
      key,
      domain: domain as
        "message" | "person" | "event" | "concept" | "config" | "raw_note",
      attributes,
      embedding_text: embeddingText,
      namespace,
      // RETR-011: optional validity window — passthrough from the flags;
      // omitted fields keep the legacy always-current behavior.
      ...(flags["valid-from"] !== undefined
        ? { valid_from: flags["valid-from"] }
        : {}),
      ...(flags["valid-until"] !== undefined
        ? { valid_until: flags["valid-until"] }
        : {}),
    });

    if (result.success) {
      // CLI-WAIT-001: --wait previously advertised a guarantee it did not
      // provide — the flag was parsed and silently ignored, and the row
      // always reported "will be committed in batch" (the commit landing
      // only via the process-exit flush, invisible to the caller). With
      // --wait we flush the namespace's debounce window NOW and resolve
      // when its async commit(+push) chain has settled, so the caller can
      // immediately git-verify. Without the flag the legacy buffered
      // behavior is byte-identical.
      if (flags.wait) {
        try {
          await waitForNamespaceCommit(resolveNamespacePath(namespace));
          console.log(
            `✓ Remembered ${key} (ID: ${result.id}) - committed to git (namespace: ${namespace})`,
          );
        } catch (error) {
          // Waiting must never turn a successful write into a failure —
          // the row is already durable. Report and keep exit 0.
          console.warn(
            `[Git] Auto-commit warning for ${namespace}: ${
              error instanceof Error ? error.message : error
            }`,
          );
          console.log(
            `✓ Remembered ${key} (ID: ${result.id}) - will be committed in batch`,
          );
        }
      } else {
        console.log(
          `✓ Remembered ${key} (ID: ${result.id}) - will be committed in batch`,
        );
      }
    } else {
      // DF-2026-1: name the flag the user is missing (see withDomainFlagHint).
      console.error(
        "✗ Failed to remember:",
        withDomainFlagHint(String(result.error ?? "unknown error")),
      );
      process.exit(1);
    }
  } catch (error) {
    console.error("Error:", error instanceof Error ? error.message : error);
    process.exit(1);
  }
}

/**
 * RETR-006: collect repeatable --attr filters from raw args.
 *
 * Supports both `--attr=<name>=<value>` and bare `--attr <name>=<value>`
 * (the bare form's pair lands in `positional`, hence the raw-args scan).
 * Malformed pairs exit with a usage error — never silently dropped.
 */
function collectAttrFilters(
  args: string[],
  positional: string[],
): Record<string, string> | undefined {
  const attrs: Record<string, string> = {};
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    let pair: string | undefined;
    if (arg.startsWith("--attr=")) {
      pair = arg.slice("--attr=".length);
    } else if (arg === "--attr") {
      pair = args[i + 1];
      // A following --flag is not a pair — the value is missing.
      if (pair === undefined || pair.startsWith("--")) pair = undefined;
    } else {
      continue;
    }
    if (pair === undefined) {
      console.error(
        "Error: --attr requires <name>=<value> (e.g. --attr=domain=config or --attr domain=config)",
      );
      process.exit(1);
    }
    const eq = pair.indexOf("=");
    if (eq <= 0 || eq === pair.length - 1) {
      console.error(
        `Error: --attr must be <name>=<value> — got '${pair}' (e.g. --attr=domain=config)`,
      );
      process.exit(1);
    }
    attrs[pair.slice(0, eq)] = pair.slice(eq + 1);
  }
  // Bare `--attr name=value` also reaches `positional` via parseArgs.
  for (const p of positional) {
    const eq = p.indexOf("=");
    if (eq > 0 && eq < p.length - 1) {
      attrs[p.slice(0, eq)] = p.slice(eq + 1);
    }
  }
  return Object.keys(attrs).length > 0 ? attrs : undefined;
}

/**
 * QA-DUCKBRAIN-022: namespace directory names under the resolved store root.
 * Used to audit every namespace touched by a cross-namespace search.
 */
function listNamespaceDirs(): string[] {
  try {
    return fs
      .readdirSync(resolveNamespacesPath(), { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && !entry.name.startsWith("."))
      .map((entry) => entry.name);
  } catch {
    return [];
  }
}

/**
 * Recall command
 */
async function recallCommand(args: string[]): Promise<void> {
  // Handle --help before running any query
  if (args.includes("--help") || args.includes("-h")) {
    console.log(`Usage: duckbrain recall [options]`);
    console.log("");
    console.log(
      "Query memories. Defaults to a prefix search over the whole store.",
    );
    console.log("");
    console.log("Options:");
    console.log("  --key=<key>        Exact key lookup");
    console.log("  --prefix=<prefix>  Prefix search (default: /)");
    console.log(
      "  --domain=<domain>  Filter by domain (person|event|concept|message|config|raw_note)",
    );
    console.log("  --query=<text>     Semantic search");
    console.log(
      "  --contains=<text>  Keyword filter (offline full-text search; the index refreshes automatically)",
    );
    console.log(
      "  --after=<iso>      Only rows at or after this ISO-8601 date/datetime (e.g. 2026-08-10 or 2026-08-10T12:00:00Z)",
    );
    console.log(
      "  --before=<iso>     Only rows at or before this ISO-8601 date/datetime (date-only = end of that day)",
    );
    console.log(
      "  --between=<a,b>    Only rows between two ISO-8601 values (shorthand for --after + --before)",
    );
    console.log(
      "  --as-of=<ref>      Read the namespace state as of a git ref or ISO-8601 date (date = nearest commit at-or-before it)",
    );
    console.log(
      "  --attr=<name>=<value>  Attribute filter: only rows whose attributes match name=value (repeatable, e.g. --attr=domain=config --attr=tick=403)",
    );
    console.log(
      "  --historical         Historical view: include ALL rows regardless of validity window (expired valid_until / future valid_from facts stay visible). Default: current view only",
    );
    console.log("  --limit=<n>        Max results (default: 10)");
    console.log(
      "  --namespace=<name> Select namespace (default: config defaultNamespace)",
    );
    console.log("  --help, -h         Show this help message");
    return;
  }

  const { flags, positional } = parseArgs(
    // QA-DUCKBRAIN-042: `--prefix` joins the space-form list — parseArgs only
    // splits on "=", so `recall --prefix /team/roster/` otherwise parsed the
    // prefix as the literal "true" (a filter matching nothing) and leaked the
    // real prefix into the positionals, which recall ignores. Both documented
    // spellings must select the same rows.
    //
    // CLI-FLAG-PARITY-001: the remaining value-taking recall flags join the
    // list for the same reason — `recall --after 2026-08-10` used to fail
    // with "Invalid ISO-8601 date/datetime: 'true'" and `recall --limit 20`
    // silently fell back to 10. --attr stays OUT on purpose: collectAttrFilters
    // already binds both forms from the raw args, and normalizing it here
    // would turn a dangling `--attr --flag` (a loud error today) into a
    // silently mis-bound pair. --historical is boolean and must not swallow
    // the following token.
    normalizeSpaceFormFlags(args, [
      "--namespace",
      "--as-of",
      "--prefix",
      "--key",
      "--domain",
      "--query",
      "--contains",
      "--after",
      "--before",
      "--between",
      "--limit",
    ]),
  );

  // RETR-006: attribute filters — repeatable --attr=<name>=<value> (or
  // bare `--attr <name>=<value>`). Malformed pairs exit cleanly above.
  const attrFilters = collectAttrFilters(args, positional);

  // Reject a missing namespace before resolving historical reads or querying.
  assertNamespaceExists(flags.namespace || getDefaultNamespace());

  // RETR-003: time-scoped recall — validate + normalize --after/--before/
  // --between before they reach the tool. Invalid ISO-8601 values exit
  // cleanly with a message (no stack, no partial query).
  let timeRange: { after?: string; before?: string };
  try {
    timeRange = parseTimeRange({
      after: flags.after,
      before: flags.before,
      between: flags.between,
    });
  } catch (error) {
    console.error("✗", error instanceof Error ? error.message : error);
    process.exit(1);
  }

  // RETR-004: memory-as-of — resolve --as-of to a concrete commit up front
  // (date → nearest commit at-or-before; hash/branch/tag used directly).
  // Invalid values exit cleanly, mirroring the time-range validation above.
  let asOfRef: string | undefined;
  if (flags["as-of"] !== undefined) {
    const nsPath = resolveNamespacePath(
      flags.namespace || getDefaultNamespace(),
    );
    try {
      asOfRef = resolveAsOfRef(flags["as-of"], nsPath);
    } catch (error) {
      console.error("✗", error instanceof Error ? error.message : error);
      process.exit(1);
    }
  }

  const input: any = {
    namespace: flags.namespace || getDefaultNamespace(),
    // QA-DUCKBRAIN-036: out-of-range --limit values are rejected loudly
    // (nonzero exit) instead of silently falling back to 10.
    limit: parseLimitValue(flags.limit, 10),
    ...(timeRange.after ? { after: timeRange.after } : {}),
    ...(timeRange.before ? { before: timeRange.before } : {}),
    // RETR-004: pass the RESOLVED commit so the tool never re-resolves
    // against a different HEAD mid-request.
    ...(asOfRef ? { asOf: asOfRef } : {}),
    // RETR-006: repeatable --attr filters (empty = no-op).
    ...(attrFilters ? { attr: attrFilters } : {}),
    // RETR-011: --historical selects the historical view (expired facts
    // included); absent = the default current (validity-filtered) view.
    ...(flags.historical !== undefined ? { historical: true } : {}),
  };

  // QA-DUCKBRAIN-042: the tool's input schema is flat — `key`, `keyPrefix`,
  // `domain`, `query`, `contains` — and knows NOTHING about a `mode`
  // discriminator or a `prefix` field. The constructor below used to set
  // `mode` + `prefix`, which zod silently stripped (`mode` is not in
  // RecallInputSchema and `prefix` is the field name only at the REST layer,
  // which maps `?prefix=` onto `keyPrefix`). Net effect: every CLI recall ran
  // as an unfiltered namespace list — `recall --prefix=/team/roster/`
  // returned 44/44 rows where REST and MCP return 9. Name the field the tool
  // validates (mirror src/http/routes/memories.ts), never a local alias.
  if (flags.key) {
    input.key = flags.key;
  } else if (flags.prefix) {
    input.keyPrefix = flags.prefix;
  } else if (flags.domain) {
    input.domain = flags.domain;
  } else if (flags.query) {
    input.query = flags.query;
  } else if (flags.contains) {
    // RETR-001: keyword filter path (offline).
    input.contains = flags.contains;
  } else {
    input.keyPrefix = "/";
  }

  try {
    const result = await recallTool(input);

    // QA-DUCKBRAIN-022 (AC1): the serving read tolerates a torn line
    // (ignore_errors=true) — so a short page has to announce itself.
    auditNamespace(resolveNamespacePath(input.namespace));

    // Exact lookups expose the record directly; multi-result reads use an array.
    console.log(formatMemory(flags.key ? (result.memories?.[0] ?? null) : (result.memories ?? [])));
  } catch (error) {
    console.error("Error:", error instanceof Error ? error.message : error);
    process.exit(1);
  }
}

/**
 * QA-DUCKBRAIN-036: shared --limit validator for the read verbs that page
 * results (recall, search). The old `parseInt(flags.limit) || 10` binding
 * silently swallowed ANY out-of-range value: `--limit abc` and a dangling
 * `--limit` both fell back to the default page and `--limit -5` passed a
 * negative limit straight into the tool — all with exit 0. Out-of-range
 * values must be rejected loudly with a nonzero exit instead (the same
 * GAP-023 doctrine query.ts and the HTTP ?limit= parser apply).
 */
function parseLimitValue(raw: string | undefined, fallback: number): number {
  if (raw === undefined) return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 0) {
    console.error(`✗ --limit must be a non-negative integer (got '${raw}').`);
    process.exit(1);
  }
  return n;
}

/**
 * RETR-008 / DOGFOOD-027 / CLI-FIX-001: normalize the space-separated flag
 * forms (`--namespace <name>`, `--as-of <ref>`) to their `=` form before
 * parseArgs (which only splits on `=`). Without this,
 * `duckbrain search "GAP-020" --namespace chat-archive` would set
 * namespace="true" and leak the namespace name into the positional query,
 * `duckbrain recall --namespace dogfood-scratch` would run a silent
 * wrong-namespace query, and `recall --as-of 2026-08-10` would fail with
 * "Invalid --as-of value 'true'". Scoped to the commands that opt in via the
 * `flags` list — parseArgs stays globally untouched.
 */
function normalizeSpaceFormFlags(args: string[], flags: string[]): string[] {
  const out = args.slice();
  for (let i = 0; i < out.length - 1; i++) {
    if (flags.includes(out[i])) {
      out.splice(i, 2, `${out[i]}=${out[i + 1]}`);
    }
  }
  return out;
}

/**
 * DF-2026-9: strict space-form consumption for `status`, which has exactly ONE
 * value-taking flag (--namespace) and no body/positional value that could
 * legitimately begin with "-".
 *
 * parseArgs only splits on "=", so a space-form flag parses as the literal
 * "true" and its value leaks into the positionals — recall/search/forget/
 * remember all normalize that away via normalizeSpaceFormFlags, but that
 * helper is deliberately permissive (remember's --content may begin with a
 * dash, and it must not swallow a following flag either). Here the value is
 * consumed only when it is a real token: a dangling `--namespace` (nothing
 * follows, or the next token is another flag, e.g. `--namespace --help`) is
 * left bare so the caller's sentinel guard rejects it loudly instead of ever
 * resolving the namespace to "true" or to "--help".
 */
function normalizeStatusNamespaceFlags(args: string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    const value = args[i + 1];
    if (
      arg === "--namespace" &&
      value !== undefined &&
      !value.startsWith("-")
    ) {
      out.push(`--namespace=${value}`);
      i += 1;
      continue;
    }
    out.push(arg);
  }
  return out;
}

/**
 * Search command (RETR-001)
 *
 * Keyword full-text search over a namespace's rebuilt FTS sidecar:
 * `duckbrain search "GAP-020"`. Offline — no embedding provider needed.
 */
async function searchCommand(args: string[]): Promise<void> {
  // Handle --help before running any query
  if (args.includes("--help") || args.includes("-h")) {
    console.log(`Usage: duckbrain search <query> [options]`);
    console.log("");
    console.log(
      "Full-text keyword search over memories (content, key, attributes).",
    );
    console.log(
      "The keyword index refreshes automatically on a read; 'duckbrain search-index rebuild' forces one.",
    );
    console.log("");
    console.log("Options:");
    console.log(
      "  --namespace=<name> Select namespace (default: config defaultNamespace)",
    );
    console.log(
      "  --all-namespaces   Cross-namespace search (RETR-007): union keyword hits over every",
    );
    console.log(
      "                     namespace with a rebuilt index; each hit shows its source namespace",
    );
    console.log("  --limit=<n>        Max results (default: 10)");
    console.log("  --help, -h         Show this help message");
    console.log("");
    console.log("Examples:");
    console.log('  duckbrain search "GAP-020"');
    console.log('  duckbrain search "GAP-02*" --namespace=default --limit=20');
    console.log('  duckbrain search "S3" --all-namespaces --limit=20');
    return;
  }

  const { positional, flags } = parseArgs(
    // CLI-FLAG-PARITY-001: --limit joins --namespace — `search "q" --limit 20`
    // used to bind limit="true" (silently falling back to 10) and leak the 20
    // into the positional query ("q 20"). --all-namespaces is boolean and
    // stays out so it never swallows the next token.
    normalizeSpaceFormFlags(args, ["--namespace", "--limit"]),
  );

  const query = positional.join(" ").trim();
  if (!query) {
    console.error("Error: search requires a query");
    console.error(
      "Usage: duckbrain search <query> [--namespace=<name>|--all-namespaces] [--limit=<n>]",
    );
    process.exit(1);
  }

  // QA-DUCKBRAIN-036: search --limit is validated by the same shared rule as
  // recall --limit — out-of-range values (negative, non-numeric, dangling)
  // exit nonzero instead of silently paging at the default 10.
  const limit = parseLimitValue(flags.limit, 10);
  // RETR-007: --all-namespaces unions over every manifest namespace.
  // Mutually exclusive with --namespace (the tool rejects the pair, so
  // the flag simply wins the input construction here).
  const allNamespaces = flags["all-namespaces"] === "true";

  try {
    const result = allNamespaces
      ? await searchTool({ query, limit, allNamespaces: true })
      : await searchTool({
          query,
          namespace: flags.namespace || getDefaultNamespace(),
          limit,
        });

    if (result.error) {
      console.error(`✗ ${result.error}`);
      process.exit(1);
    }

    // QA-DUCKBRAIN-022 (AC1): a malformed chunk line must not shrink results
    // silently — warn before the page is printed. Cross-namespace searches
    // audit every namespace they touched.
    if (allNamespaces) {
      for (const ns of listNamespaceDirs()) {
        auditNamespace(resolveNamespacePath(ns));
      }
    } else {
      auditNamespace(
        resolveNamespacePath(flags.namespace || getDefaultNamespace()),
      );
    }

    console.log(safeJsonStringify(result, 2));

    // RETR-007: a union that skipped index-less namespaces is partial —
    // say so on stderr so operators know to rebuild before trusting it.
    if (result.namespacesSkipped && result.namespacesSkipped.length > 0) {
      console.error(
        `Note: skipped ${result.namespacesSkipped.length} namespace(s) with no search index: ${result.namespacesSkipped.join(", ")} — run 'duckbrain search-index rebuild' to include them`,
      );
    }

    // DF-1013-04: per-namespace search failures (corrupt sidecar) degrade
    // to facets — surface them so a silently partial union is not trusted.
    if (result.namespaceErrors && result.namespaceErrors.length > 0) {
      console.error(
        `Note: ${result.namespaceErrors.length} namespace(s) failed keyword search: ` +
          result.namespaceErrors
            .map((e) => `${e.namespace} (${e.error})`)
            .join("; "),
      );
    }
  } catch (error) {
    console.error("Error:", error instanceof Error ? error.message : error);
    process.exit(1);
  }
}

/**
 * List-keys command
 */
async function listKeysCommand(args: string[]): Promise<void> {
  // QA-DUCKBRAIN-043 (AC3): `list-keys --help` used to run the listing —
  // the verb printed its full key dump and exited 0 with no usage block
  // (the DB-GAP-029 / DB-GAP-034 / HTTP-HELP-001 missing-guard class).
  // Handle help BEFORE parsing so no flag and no key is ever printed.
  if (args.includes("--help") || args.includes("-h")) {
    console.log("Usage: duckbrain list-keys [options]");
    console.log("");
    console.log("Browse the key structure of a namespace (leaf keys + prefix summary).");
    console.log("");
    console.log("Options:");
    console.log(
      "  --namespace=<name> Select namespace (default: config defaultNamespace)",
    );
    console.log(
      "  --prefix=<prefix>  Only keys under this prefix (e.g. /team/roster/); the",
    );
    console.log(
      "                     full leaf keys under the prefix are always printed and",
    );
    console.log(
      "                     a '+N keys under <prefix>' summary line names the count",
    );
    console.log(
      "  --depth=<n>        Max hierarchy depth of the prefix summary (default: 3)",
    );
    console.log("  --limit=<n>        Max keys to return (default: 50)");
    console.log("  --offset=<n>       Pagination offset (default: 0)");
    console.log("  --regex=<regex>    Forwarded to the tool's input (informational)");
    console.log("  --help, -h         Show this help message");
    return;
  }

  // CLI-FLAG-PARITY-001: every list-keys flag takes a value, so all six join
  // the space-form list — `list-keys --namespace default --limit 5` used to
  // bind namespace="true" and silently list the wrong namespace.
  const { positional, flags } = parseArgs(
    normalizeSpaceFormFlags(args, [
      "--namespace",
      "--limit",
      "--offset",
      "--prefix",
      "--depth",
      "--regex",
    ]),
  );

  // DOGFOOD-027-R2: list-keys takes no positional value, but an unrecognized
  // positional argument used to be silently dropped — `duckbrain list-keys
  // /pm-nsform/` fell back to the config-default namespace and printed "No
  // keys found" with exit 0 instead of naming the requested namespace.
  // Reject loudly with usage; never silently ignore.
  if (positional.length > 0) {
    console.error(
      `Error: unrecognized argument(s) for list-keys: ${positional.join(" ")}`,
    );
    console.error(
      "Usage: duckbrain list-keys [--namespace=<name>] [--prefix=<prefix>] [--depth=<n>] [--limit=<n>] [--offset=<n>] [--regex=<regex>]",
    );
    process.exit(1);
  }

  // DF-2026-9 sentinel guard (same as `status`): a dangling `--namespace`
  // with no value survives normalizeSpaceFormFlags bare and parseArgs binds
  // the "true" sentinel — refuse it loudly instead of resolving namespace
  // "true".
  if (flags.namespace === "true") {
    console.error(
      "Error: --namespace requires a value. Usage: duckbrain list-keys [--namespace=<name>]",
    );
    process.exit(1);
  }

  assertNamespaceExists(flags.namespace || getDefaultNamespace());

  const input: any = {
    namespace: flags.namespace || getDefaultNamespace(),
    limit: parseInt(flags.limit) || 50,
    offset: parseInt(flags.offset) || 0,
  };

  if (flags.prefix) {
    input.prefix = flags.prefix;
  }

  // QA-DUCKBRAIN-043 (AC2): the depth/leaf control binds in BOTH flag forms
  // (space form is normalized above) and reaches the tool under the field
  // name the list_keys schema actually validates — `maxDepth`. The old
  // `input.depth` binding parsed fine but was silently stripped by zod
  // (unknown key), so every invocation ran at the default maxDepth=3 and the
  // flag changed nothing. Out-of-range values are rejected loudly (exit 1)
  // instead of silently running at the default depth.
  if (flags.depth !== undefined) {
    const depth = Number(flags.depth);
    if (!Number.isInteger(depth) || depth < 1) {
      console.error(`✗ --depth must be a positive integer (got '${flags.depth}').`);
      process.exit(1);
    }
    input.maxDepth = depth;
  }

  if (flags.regex) {
    input.regex = flags.regex;
  }

  try {
    const result = await listKeysTool(input);

    // QA-DUCKBRAIN-043 (AC1): when a prefix scopes the listing, say explicitly
    // how many leaf keys it matched — the renderer once printed a total that
    // implied the leaves were shown while it only rendered directory nodes.
    // The leaf keys themselves are always in the printed `keys` array; this
    // line names the count on stderr (stdout stays machine-readable JSON).
    // When the page is truncated, say so instead of implying completeness.
    if (flags.prefix) {
      const printed = (result.keys ?? []).length;
      const more = result.hasMore
        ? ` (showing first ${printed}; increase --limit to see more)`
        : "";
      console.error(`+${printed} keys under ${flags.prefix}${more}`);
    }

    console.log(safeJsonStringify(result, 2));
  } catch (error) {
    console.error("Error:", error instanceof Error ? error.message : error);
    process.exit(1);
  }
}

/**
 * Forget command
 */
async function forgetCommand(args: string[]): Promise<void> {
  // CLI-FLAG-PARITY-001: --reason joins --namespace — `forget <id> --reason
  // obsolete` used to record the literal "true" as the tombstone reason.
  const { positional, flags } = parseArgs(
    normalizeSpaceFormFlags(args, ["--namespace", "--reason"]),
  );

  if (positional.length < 1) {
    console.error(
      "Usage: duckbrain forget <id> [--namespace=<name>] [--reason=<reason>]",
    );
    process.exit(1);
  }

  const id = positional[0];
  const reason = flags.reason || "User requested";
  // DOGFOOD-0904-01: the namespace was hardcoded to "default", so tombstones
  // for every other namespace failed with "Namespace 'default' not found".
  // Resolve it the same way recall/search/status do.
  const namespace = flags.namespace || getDefaultNamespace();

  try {
    const result = await forgetTool({ id, namespace, reason });

    if (result.success) {
      console.log(`✓ Forgotten ${id}`);
    } else {
      console.error("✗ Failed to forget:", result.error);
      process.exit(1);
    }
  } catch (error) {
    console.error("Error:", error instanceof Error ? error.message : error);
    process.exit(1);
  }
}

/**
 * Update command (MEMORY-UPDATE-PARITY-001)
 * `duckbrain update <id> [--content=<text>] [--attr=<json>] [--namespace=<name>]`
 * Runs the SAME core as PUT /api/memories/:id and the MCP `memory_update`
 * tool: omitted content preserves the body, supplied content replaces it,
 * attributes shallow-merge, the record id is unchanged (id-stable patching),
 * and a key/domain/namespace change attempt is refused with a typed error.
 */
export async function updateCommand(args: string[]): Promise<void> {
  const { positional, flags } = parseArgs(
    normalizeSpaceFormFlags(args, [
      "--namespace",
      "--content",
      "--attr",
      "--key",
      "--domain",
    ]),
  );

  if (positional.length < 1) {
    console.error(
      "Usage: duckbrain update <id> [--content=<text>] [--attr=<json>] [--namespace=<name>]",
    );
    process.exit(1);
  }

  const id = positional[0];
  const namespace = flags.namespace;
  const content = flags.content;
  let attributes: Record<string, unknown> | undefined;
  if (flags.attr !== undefined) {
    try {
      attributes = JSON.parse(flags.attr);
    } catch {
      console.error("✗ --attr must be a JSON object");
      process.exit(1);
    }
    if (typeof attributes !== "object" || attributes === null || Array.isArray(attributes)) {
      console.error("✗ --attr must be a JSON object");
      process.exit(1);
    }
  }

  try {
    const result = await updateMemoryRecord({
      id,
      ...(content !== undefined ? { content } : {}),
      ...(attributes !== undefined ? { attributes } : {}),
      ...(namespace !== undefined ? { namespace } : {}),
      // Negative-control passthroughs: key/domain are immutable and refused
      // with a typed error by the shared core.
      ...(flags.key !== undefined ? { key: flags.key } : {}),
      ...(flags.domain !== undefined ? { domain: flags.domain } : {}),
    });

    if (result.success) {
      console.log(`✓ Updated ${result.id} (id unchanged)`);
      console.log(
        JSON.stringify(
          {
            id: result.id,
            key: result.key,
            domain: result.domain,
            content: result.content,
            attributes: result.attributes,
            author: result.author,
            namespace: result.namespace,
          },
          null,
          2,
        ),
      );
    } else {
      console.error(`✗ Failed to update [${result.code ?? "ERROR"}]:`, result.error);
      process.exit(1);
    }
  } catch (error) {
    console.error("Error:", error instanceof Error ? error.message : error);
    process.exit(1);
  }
}

/**
 * Key mapping for user-friendly flat keys to schema structure
 * Maps: git.batchLines -> gitBatching.maxLines
 */
const KEY_MAP: Record<string, string> = {
  "git.batchLines": "gitBatching.maxLines",
  "git.batchIntervalSeconds": "gitBatching.maxSeconds",
  "git.batchIntervalMs": "gitBatching.maxSeconds",
  "git.batching.enabled": "gitBatching.enabled",
};

/**
 * Resolve user-friendly key to schema key
 */
function resolveKey(userKey: string): string {
  return KEY_MAP[userKey] || userKey;
}

/**
 * Get a config value by dot-notation key
 */
async function getConfigValue(
  key: string,
): Promise<string | number | boolean | undefined> {
  const config = getConfig();
  const resolvedKey = resolveKey(key);
  const keys = resolvedKey.split(".");
  let value: any = config;
  for (const k of keys) {
    value = value?.[k];
  }
  return value;
}

/**
 * Config command
 */
async function configCommand(args: string[]): Promise<void> {
  const { positional } = parseArgs(args);
  const subcommand = positional[0];

  if (!subcommand) {
    console.error("Usage: duckbrain config <show|set|get>");
    process.exit(1);
  }

  if (subcommand === "show") {
    try {
      const config = getConfig();
      console.log("DuckBrain Configuration:");
      console.log(JSON.stringify(config, null, 2));
    } catch (error) {
      console.error(
        "Error reading config:",
        error instanceof Error ? error.message : error,
      );
      process.exit(1);
    }
  } else if (subcommand === "set") {
    const key = positional[1];
    const value = positional[2];

    if (!key || value === undefined) {
      console.error("Usage: duckbrain config set <key> <value>");
      process.exit(1);
    }

    // Handle nested keys like git.batchLines
    // Handle nested keys like git.batchLines
    if (key === "git.batchLines") {
      const config = getConfig();
      config.gitBatching.maxLines = parseInt(value, 10);
      setConfig("gitBatching", config.gitBatching);
      console.log(`✓ Config git.batchLines set to ${value}`);
    } else if (key === "git.batchIntervalMs") {
      const config = getConfig();
      config.gitBatching.maxSeconds = Math.floor(parseInt(value, 10) / 1000);
      setConfig("gitBatching", config.gitBatching);
      console.log(`✓ Config git.batchIntervalMs set to ${value}`);
    } else if (key === "git.batchIntervalSeconds") {
      const config = getConfig();
      config.gitBatching.maxSeconds = parseInt(value, 10);
      setConfig("gitBatching", config.gitBatching);
      console.log(`✓ Config git.batchIntervalSeconds set to ${value}`);
    } else if (key === "git.batching.enabled") {
      const config = getConfig();
      config.gitBatching.enabled = value === "true";
      setConfig("gitBatching", config.gitBatching);
      console.log(`✓ Config git.batching.enabled set to ${value}`);
    } else {
      setConfig(key as any, value);
      console.log(`✓ Config ${key} set to ${value}`);
    }
  } else if (subcommand === "get") {
    const key = positional[1];

    if (!key) {
      console.error("Usage: duckbrain config get <key>");
      process.exit(1);
    }

    try {
      const value = await getConfigValue(key);
      if (value !== undefined) {
        console.log(value);
      } else {
        console.error(`Config key '${key}' not found`);
        process.exit(1);
      }
    } catch (error) {
      console.error(
        "Error reading config:",
        error instanceof Error ? error.message : error,
      );
      process.exit(1);
    }
  } else {
    console.error(`Unknown config subcommand: ${subcommand}`);
    process.exit(1);
  }
}

/**
 * Namespaces command - Full namespace management
 */
async function namespacesCommand(args: string[]): Promise<void> {
  // CLI-FLAG-PARITY-001: the delete-disk/clear-s3 audit flags take values —
  // `--requested-by bane` used to attribute the deletion to the literal
  // "true". The boolean gates (--apply/--yes/--dry-run/--force/--purge/
  // --residue/--default) stay out so they never swallow the next token.
  const { positional, flags } = parseArgs(
    normalizeSpaceFormFlags(args, ["--requested-by", "--reason"]),
  );
  const subcommand = positional[0];

  if (!subcommand) {
    console.error(
      "Usage: duckbrain namespace <create|list|prune|delete-disk|clear-s3|use|set-remote>",
    );
    console.error(
      "  prune:       remove registry rows whose directory is gone (dry-run default; --apply to write)",
    );
    console.error(
      "  delete-disk: remove LOCAL copy + stop pushes (S3 version kept retrievable)",
    );
    console.error(
      "  clear-s3:    DESTROY the remote S3 objects (disk untouched; dry-run default)",
    );
    process.exit(1);
  }

  // Alias 'switch' to 'use'
  const cmd = subcommand === "switch" ? "use" : subcommand;

  if (cmd === "list") {
    try {
      const config = getConfig();
      const namespaces = config.namespaceMappings || {
        default: "./memory/default",
      };
      const currentNs = config.defaultNamespace;

      console.log("Configured namespaces:");
      for (const [name, nsPath] of Object.entries(namespaces)) {
        const marker = name === currentNs ? " (active)" : "";
        const isDefault = name === "default" ? " (default)" : "";
        console.log(`  ${name}${marker}${isDefault}: ${nsPath}`);
      }
    } catch (error) {
      console.error(
        "Error reading namespaces:",
        error instanceof Error ? error.message : error,
      );
      process.exit(1);
    }
  } else if (cmd === "create") {
    const name = positional[1];
    const setDefault = flags.default !== undefined;

    if (!name) {
      console.error("Usage: duckbrain namespace create <name> [--default]");
      process.exit(1);
    }

    try {
      const config = getConfig();
      const nsPath = path.join(config.namespacesPath, name);

      // Create namespace directory
      if (!fs.existsSync(nsPath)) {
        fs.mkdirSync(nsPath, { recursive: true });
      }

      // Initialize git repo
      try {
        execSync("git init", { cwd: nsPath, stdio: "pipe" });
      } catch (gitError) {
        console.warn(
          `Warning: Could not init git: ${(gitError as Error).message}`,
        );
      }

      // Create initial manifest
      const manifestPath = path.join(nsPath, "manifest.json");
      if (!fs.existsSync(manifestPath)) {
        fs.writeFileSync(
          manifestPath,
          JSON.stringify(
            {
              version: "1.0",
              createdAt: new Date().toISOString(),
              partitions: [],
            },
            null,
            2,
          ) + "\n",
        );
      }

      // Update config
      registerNamespace(".", name, nsPath);

      if (setDefault) {
        setConfig("defaultNamespace", name);
      }

      console.log(`✓ Created namespace '${name}' at ${nsPath}`);
    } catch (error) {
      console.error(
        "Error creating namespace:",
        error instanceof Error ? error.message : error,
      );
      process.exit(1);
    }
  } else if (cmd === "prune") {
    // DB-GAP-065: dead-mapping reaper for the namespace registry. SAFE BY
    // DEFAULT — `duckbrain namespaces prune` only reports; `--apply` writes.
    // `--dry-run` wins when both flags are present so an accidental
    // `--apply --dry-run` can never mutate the registry. The core + report
    // live in ./namespaces-prune (loaded lazily: read-only CLI startup paths
    // must not pay for the registry scan module).
    // DF-2026-15: --residue restricts the dead set to test-pattern names
    // (auger-pytest-*, auger-probe-*, etc.) so operators can clean test
    // residue without pruning all dead mappings.
    const { runNamespacesPrune } = await import("./namespaces-prune.js");
    const dryRun = flags["dry-run"] !== undefined || flags.apply === undefined;
    const residueOnly = flags.residue !== undefined;
    const result = runNamespacesPrune({ dryRun, residueOnly });
    if (result.exitCode !== 0) process.exit(result.exitCode);
  } else if (cmd === "delete-disk" || (cmd === "delete" && !flags.purge)) {
    // ITEM 66 (REVIEW-DUCKBRAIN-001/002): 'delete' now means DISK-ONLY —
    // local dir + mapping + S3 sync manifest, S3 objects preserved. The old
    // `delete <name> --force [--purge]` boolean conflation is retired:
    // deleting from disk and destroying the remote copy are DIFFERENT
    // operations with different gates. Remote destruction lives under
    // 'clear-s3' (explicit) and 'duckbrain s3 clear' with its own dry-run.
    const name = positional[1];
    const force = flags.force !== undefined;
    const requestedBy =
      (flags["requested-by"] as string) ||
      `cli:${process.env.USER ?? "unknown"}`;
    const reason = (flags.reason as string) || "";

    if (!name) {
      console.error(
        "Usage: duckbrain namespace delete-disk <name> --force [--requested-by=<who>] [--reason=<why>]",
      );
      console.error(
        "  Deletes the LOCAL namespace (dir + mapping + sync manifest). S3 objects are kept.",
      );
      console.error(
        "  To also destroy the S3 copy, run 'duckbrain namespace clear-s3 <name>' separately.",
      );
      process.exit(1);
    }
    if (!force) {
      console.error(
        "Error: --force flag required to delete namespace from disk",
      );
      console.error(
        "This removes the local directory permanently (S3 backup is kept).",
      );
      process.exit(1);
    }

    const result = deleteNamespaceFromDisk(name, {
      confirm: true,
      requestedBy,
      reason: reason || "namespace delete-disk (human CLI)",
    });
    if (!result.success) {
      console.error(`Error: ${result.error}`);
      process.exit(1);
    }
    console.log(
      `✓ Deleted namespace '${name}' from disk${result.path ? ` (${result.path})` : " (already absent)"}`,
    );
    console.log(
      `  S3 sync manifest pruned: ${result.manifestPruned ? "yes" : "none existed"} — scheduled pushes stopped`,
    );
    if (result.s3Preserved) {
      console.log(
        `  S3 objects PRESERVED: s3://${result.s3Preserved.bucket}/${result.s3Preserved.prefix} (retrievable via pull / git clone)`,
      );
    }
  } else if (cmd === "delete" && flags.purge !== undefined) {
    // Legacy-compatible alias for delete-disk (kept so existing scripts do
    // not silently change meaning; identical code path, identical gates).
    const name = positional[1];
    if (!name || flags.force === undefined) {
      console.error(
        "Usage: duckbrain namespace delete <name> --force --purge  (same as delete-disk; S3 objects are KEPT)",
      );
      process.exit(1);
    }
    const result = deleteNamespaceFromDisk(name, {
      confirm: true,
      requestedBy:
        (flags["requested-by"] as string) ||
        `cli:${process.env.USER ?? "unknown"}`,
      reason: (flags.reason as string) || "namespace delete --force --purge",
    });
    if (!result.success) {
      console.error(`Error: ${result.error}`);
      process.exit(1);
    }
    console.log(
      `✓ Deleted namespace '${name}' from disk (S3 objects preserved)`,
    );
  } else if (cmd === "clear-s3") {
    // The remote-destruction path: dry-run by default, --yes + who/why to
    // execute. Refuses to touch local disk; separate confirmation from delete.
    const name = positional[1];
    const dryRun = flags["dry-run"] !== undefined || flags.yes === undefined;
    const requestedBy = (flags["requested-by"] as string) || "";
    const reason = (flags.reason as string) || "";

    if (!name) {
      console.error(
        "Usage: duckbrain namespace clear-s3 <name> --dry-run | --yes --requested-by=<who> --reason=<why>",
      );
      process.exit(1);
    }

    const config = getConfig();
    if (!config.s3?.enabled) {
      console.error(
        "Error: s3 is not enabled in duckbrain.config.json — nothing to clear.",
      );
      process.exit(1);
    }

    if (dryRun) {
      const { planS3Clear } = await loadLifecycleS3();
      const plan = await planS3Clear(config.s3, name);
      console.log(`DRY-RUN — clearing ${name} from S3 would destroy:`);
      console.log(`  bucket: ${plan.bucket}  prefix: ${plan.prefix}`);
      console.log(
        `  objects: ${plan.objectCount} (${plan.totalBytes} bytes)${plan.truncated ? " (truncated at 5000)" : ""}`,
      );
      console.log(
        `  local dir still exists: ${plan.localStillExists} (clear NEVER touches disk)`,
      );
      for (const o of plan.objects.slice(0, 10)) {
        console.log(`    ${o.key} (${o.size}B)`);
      }
      if (plan.objectCount > 10)
        console.log(`    ... and ${plan.objectCount - 10} more`);
      console.log(
        "Re-run with --yes --requested-by=<who> --reason=<why> to destroy them.",
      );
    } else {
      const { clearNamespaceFromS3 } = await loadLifecycleS3();
      const result = await clearNamespaceFromS3(config.s3, name, {
        confirm: true,
        requestedBy,
        reason: reason || "namespace clear-s3 (human CLI)",
      });
      if (!result.success && result.error) {
        console.error(`Error: ${result.error}`);
        process.exit(1);
      }
      console.log(
        `[S3] cleared namespace '${name}': deleted=${result.deleted} failed=${result.failed}`,
      );
      if (result.failed > 0) process.exit(1);
    }
  } else if (cmd === "use") {
    const name = positional[1];

    if (!name) {
      console.error("Usage: duckbrain namespace use <name>");
      process.exit(1);
    }

    try {
      const config = getConfig();

      if (!config.namespaceMappings?.[name]) {
        console.error(
          `Error: Namespace '${name}' not found. Run 'duckbrain namespace list' to see available namespaces.`,
        );
        process.exit(1);
      }

      setConfig("defaultNamespace", name);
      console.log(`✓ Switched to namespace '${name}'`);
    } catch (error) {
      console.error(
        "Error switching namespace:",
        error instanceof Error ? error.message : error,
      );
      process.exit(1);
    }
  } else if (cmd === "set-remote") {
    const name = positional[1];
    const url = positional[2];

    if (!name || !url) {
      console.error("Usage: duckbrain namespace set-remote <name> <url>");
      process.exit(1);
    }

    try {
      const config = getConfig();
      const nsPath = config.namespaceMappings?.[name];

      if (!nsPath) {
        console.error(`Error: Namespace '${name}' not found`);
        process.exit(1);
      }

      // Configure git remote
      execSync(`git remote add origin ${url}`, { cwd: nsPath, stdio: "pipe" });
      console.log(`✓ Set remote for '${name}' to ${url}`);
    } catch (error) {
      // Remote might already exist - try to update it
      try {
        const config = getConfig();
        const nsPath = config.namespaceMappings?.[name];
        if (nsPath) {
          execSync(`git remote set-url origin ${url}`, {
            cwd: nsPath,
            stdio: "pipe",
          });
          console.log(`✓ Updated remote for '${name}' to ${url}`);
          return;
        }
      } catch {}

      console.error(
        "Error setting remote:",
        error instanceof Error ? error.message : error,
      );
      process.exit(1);
    }
  } else {
    console.error(`Unknown namespace subcommand: ${cmd}`);
    console.error("Valid: create, list, prune, delete, use, set-remote");
    process.exit(1);
  }
}

/**
 * Status command
 */
async function statusCommand(args: string[]): Promise<void> {
  // DF-2026-9: the space form (`status --namespace dogfood1027`) used to parse
  // as namespace="true" — status printed "Namespace: true" with the
  // config-default path while `--namespace=dogfood1027` printed the intended
  // namespace. Consume the value strictly, then refuse the "true" sentinel
  // (a bare flag or an empty `--namespace=`) instead of resolving it as a
  // namespace name.
  const { flags } = parseArgs(normalizeStatusNamespaceFlags(args));

  if (flags.namespace === "true") {
    console.error(
      "Error: --namespace requires a value. Usage: duckbrain status [--namespace=<name>]",
    );
    process.exit(1);
  }

  // Explicitly supplied vs defaulted matters for validation: `status` with no
  // flag must keep reporting the configured default namespace unconditionally
  // (validate ONLY an explicit --namespace), while an explicit
  // `--namespace=<name>` names a namespace the caller believes exists.
  const namespaceExplicit = flags.namespace !== undefined;
  const namespace = flags.namespace || getDefaultNamespace();

  try {
    const config = getConfig();

    // DF-2026-9 follow-up: an UNKNOWN explicitly-named namespace used to
    // silently resolve to the hardcoded "./memory/default" fallback and exit
    // 0. Since DOGFOOD-039 the KNOWN-namespace predicate and the not-found
    // message live in ./namespace-guard and are shared by every CLI read
    // verb (query/recall/list-keys gate explicit --namespace the same way):
    // a namespace is KNOWN when it is either (a) a key of
    // config.namespaceMappings, or (b) an existing directory under the
    // resolved namespaces root (resolveNamespacesPath — the same store the
    // MCP/HTTP layer uses, honors config.namespacesPath and the
    // DUCKBRAIN_NAMESPACES_PATH override). An unknown name fails loudly and
    // never prints "Status: OK" or a default path.
    let nsPath: string | undefined;
    if (namespaceExplicit) {
      if (!isKnownNamespace(namespace)) {
        console.error(namespaceNotFoundError(namespace));
        process.exit(1);
      }
      nsPath =
        config.namespaceMappings?.[namespace] ??
        path.join(resolveNamespacesPath(), namespace);
    } else {
      // No flag: legacy behavior — the mapped default or the fallback path.
      nsPath = config.namespaceMappings?.[namespace] || "./memory/default";
    }

    console.log(`DuckBrain Status`);
    console.log(`================`);
    console.log(`Namespace: ${namespace}`);
    console.log(`Path: ${nsPath}`);

    // QA-DUCKBRAIN-022 (AC2): "Status: OK" over a torn chunk is a lie — the
    // serving reads silently drop that record. Audit the same chunk files the
    // readers use and name the corruption instead.
    const corruption = auditNamespace(nsPath, false);
    if (corruption.skipped > 0) {
      console.log(`Status: DEGRADED`);
      console.log(`Corruption: ${describeCorruption(corruption)}`);
      // describeCorruption names the first corrupt file; list the rest only
      // when there is more than one, so the common single-file case stays terse.
      for (const file of corruption.files.length > 1 ? corruption.files : []) {
        console.log(
          `  ${file.path}:${file.line} (${file.skipped} malformed ${file.skipped === 1 ? "record" : "records"})`,
        );
      }
      process.exit(1);
    }

    console.log(`Status: OK`);
  } catch (error) {
    console.error("Error:", error instanceof Error ? error.message : error);
    process.exit(1);
  }
}

/**
 * SSH test command
 */
async function sshTestCommand(args: string[]): Promise<void> {
  // CLI-FLAG-PARITY-001: `ssh-test --host user@server` used to print
  // "Host: true" — bind the space form like every other value flag.
  const { flags } = parseArgs(normalizeSpaceFormFlags(args, ["--host"]));
  const host = flags.host;

  if (!host) {
    console.error("Usage: duckbrain ssh-test --host=<user@server>");
    process.exit(1);
  }

  console.log(`SSH Tunnel Test`);
  console.log(`===============`);
  console.log(`Host: ${host}`);
  console.log(``);
  console.log(`To connect via SSH tunnel:`);
  console.log(`  ssh ${host} "duckbrain stdio"`);
  console.log(``);
  console.log(`For Claude Desktop config, add to claude_desktop_config.json:`);
  console.log(`  {`);
  console.log(`    "mcpServers": {`);
  console.log(`      "duckbrain": {`);
  console.log(`        "command": "ssh",`);
  console.log(`        "args": ["${host}", "duckbrain", "stdio"]`);
  console.log(`      }`);
  console.log(`    }`);
  console.log(`  }`);
}

/**
 * SSH connect command - Full SSH tunnel with auto-install
 */
async function sshConnectCommand(args: string[]): Promise<void> {
  // CLI-FLAG-PARITY-001: all four ssh-connect flags take values — the space
  // forms used to bind "true" and attempt an SSH connection to host "true".
  const { flags } = parseArgs(
    normalizeSpaceFormFlags(args, [
      "--host",
      "--name",
      "--identity-file",
      "--port",
    ]),
  );
  const host = flags.host;
  const name =
    flags.name || host.split("@").pop()?.replace(/\./g, "-") || "default";
  const identityFile = flags["identity-file"];
  const port = flags.port ? parseInt(flags.port) : undefined;

  if (!host) {
    console.error(
      "Usage: duckbrain ssh-connect --host=<user@server> [--name=<name>] [--identity-file=<path>] [--port=<port>]",
    );
    process.exit(1);
  }

  console.log(`SSH Connect`);
  console.log(`===========`);
  console.log(`Host: ${host}`);
  console.log(`Name: ${name}`);

  // Step 1: Verify SSH connectivity
  console.log(`\nConnecting via SSH...`);
  const connected = await connectToRemote({ host, identityFile, port });
  if (!connected) {
    console.error("✗ Failed to connect via SSH. Check host and credentials.");
    process.exit(1);
  }
  console.log("✓ SSH connection established");

  // Step 2: Check remote DuckBrain installation
  console.log(`\nChecking remote DuckBrain installation...`);
  const status = await checkRemoteInstall(host);

  if (!status.installed) {
    console.log("DuckBrain not found on remote. Installing...");
    const installed = await installRemote(host);
    if (!installed) {
      console.error(
        "✗ Could not auto-install DuckBrain on remote. See instructions above.",
      );
      process.exit(1);
    }
    console.log("✓ DuckBrain installed on remote");
  } else if (status.needsUpdate) {
    console.log(`DuckBrain v${status.version} found (update available)`);
    console.log("Run: duckbrain ssh-connect --host=... to reinstall");
  } else {
    console.log(`✓ DuckBrain v${status.version} found`);
  }

  // Step 3: Create SSH tunnel
  const socketPath = path.join(
    os.homedir(),
    ".duckbrain",
    "sockets",
    `${name}.sock`,
  );
  console.log(`\nCreating SSH tunnel...`);

  try {
    const tunnelPath = await createTunnel({
      remoteHost: host,
      localSocketPath: socketPath,
      remotePort: 3000,
    });
    console.log(`✓ SSH tunnel established`);
    console.log(`\nSocket: ${tunnelPath}`);
    console.log(`\nTo use this connection:`);
    console.log(`  duckbrain --socket=${name} status`);
    console.log(`  duckbrain --socket=${name} recall --prefix=/`);
  } catch (error) {
    console.error(
      "✗ Failed to create tunnel:",
      error instanceof Error ? error.message : error,
    );
    process.exit(1);
  }
}

/**
 * Socket connect command - Run CLI commands via Unix socket
 */
async function socketConnectCommand(args: string[]): Promise<void> {
  const { flags, positional } = parseArgs(args);
  const socketName = flags.socket;

  if (!socketName) {
    console.error("Usage: duckbrain --socket=<name> <command> [options]");
    console.error("\nAvailable sockets:");
    const tunnels = listTunnels();
    if (tunnels.length === 0) {
      console.error(
        "  No active tunnels. Run: duckbrain ssh-connect --host=<server>",
      );
    } else {
      for (const t of tunnels) {
        console.error(`  ${t.name} -> ${t.remoteHost}`);
      }
    }
    process.exit(1);
  }

  const socketPath = path.join(
    os.homedir(),
    ".duckbrain",
    "sockets",
    `${socketName}.sock`,
  );

  if (!fs.existsSync(socketPath)) {
    console.error(`Error: Socket '${socketName}' not found at ${socketPath}`);
    console.error("\nAvailable sockets:");
    const tunnels = listTunnels();
    if (tunnels.length === 0) {
      console.error(
        "  No active tunnels. Run: duckbrain ssh-connect --host=<server>",
      );
    } else {
      for (const t of tunnels) {
        console.error(`  ${t.name} -> ${t.remoteHost}`);
      }
    }
    process.exit(1);
  }

  // Forward command to remote DuckBrain via HTTP over Unix socket
  const command = positional.join(" ");
  if (!command) {
    console.error("Error: No command specified");
    console.error("Usage: duckbrain --socket=<name> <command> [options]");
    process.exit(1);
  }

  // Build request body for remote CLI execution
  const requestBody = JSON.stringify({ command, args: positional.slice(1) });

  // HTTP request over Unix socket
  const options = {
    socketPath,
    path: "/cli",
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Content-Length": Buffer.byteLength(requestBody),
    },
  };

  return new Promise<void>((resolve) => {
    const req = http.request(options, (res) => {
      let data = "";
      res.on("data", (chunk) => {
        data += chunk;
      });
      res.on("end", () => {
        try {
          const response = JSON.parse(data);
          if (response.output) {
            console.log(response.output);
          }
          if (response.error) {
            console.error(response.error);
          }
          resolve();
        } catch {
          console.log(data);
          resolve();
        }
      });
    });

    req.on("error", (err) => {
      console.error(`Error connecting to remote DuckBrain: ${err.message}`);
      console.error("Make sure the remote DuckBrain HTTP server is running.");
      process.exit(1);
    });

    req.write(requestBody);
    req.end();
  });
}

/**
 * Servers command - Manage named server connections
 */
async function serversCommand(args: string[]): Promise<void> {
  // CLI-FLAG-PARITY-001: `servers add --name prod --host user@server` used to
  // persist a server literally named "true" — bind both forms identically.
  const { positional, flags } = parseArgs(
    normalizeSpaceFormFlags(args, ["--name", "--host"]),
  );
  const subcommand = positional[0];

  if (!subcommand) {
    console.error("Usage: duckbrain servers <list|add|remove>");
    process.exit(1);
  }

  const serversPath = path.join(os.homedir(), ".duckbrain", "servers.json");

  // Load or initialize servers config
  function loadServers(): Record<string, { host: string; addedAt: string }> {
    if (fs.existsSync(serversPath)) {
      return JSON.parse(fs.readFileSync(serversPath, "utf-8"));
    }
    return {};
  }

  function saveServers(
    servers: Record<string, { host: string; addedAt: string }>,
  ): void {
    const dir = path.dirname(serversPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(serversPath, JSON.stringify(servers, null, 2) + "\n");
  }

  if (subcommand === "list") {
    const servers = loadServers();
    const entries = Object.entries(servers);

    if (entries.length === 0) {
      console.log("No servers configured.");
      console.log(
        "Add one with: duckbrain servers add --name=<name> --host=<user@server>",
      );
      return;
    }

    console.log("Configured servers:");
    for (const [name, info] of entries) {
      console.log(`  ${name} -> ${info.host} (added: ${info.addedAt})`);
    }
  } else if (subcommand === "add") {
    const name = flags.name;
    const host = flags.host;

    if (!name || !host) {
      console.error(
        "Usage: duckbrain servers add --name=<name> --host=<user@server>",
      );
      process.exit(1);
    }

    const servers = loadServers();
    servers[name] = { host, addedAt: new Date().toISOString() };
    saveServers(servers);

    console.log(`✓ Added server '${name}' -> ${host}`);
  } else if (subcommand === "remove") {
    const name = positional[1] || flags.name;

    if (!name) {
      console.error("Usage: duckbrain servers remove <name>");
      process.exit(1);
    }

    const servers = loadServers();
    if (!(name in servers)) {
      console.error(`Error: Server '${name}' not found`);
      process.exit(1);
    }

    delete servers[name];
    saveServers(servers);
    console.log(`✓ Removed server '${name}'`);
  } else {
    console.error(`Unknown servers subcommand: ${subcommand}`);
    console.error("Valid: list, add, remove");
    process.exit(1);
  }
}

/**
 * Pull command - Pull from remote with auto-merge
 */
async function pullCommand(args: string[]): Promise<void> {
  const { positional } = parseArgs(args);
  const namespace = positional[0] || "default";

  try {
    const config = getConfig();
    const nsPath = config.namespaceMappings?.[namespace];

    if (!nsPath) {
      console.error(`Error: Namespace '${namespace}' not found`);
      process.exit(1);
    }

    console.log(`Pulling ${namespace}...`);

    // Pull without committing (allows us to merge conflicts)
    execSync("git pull --no-commit", { cwd: nsPath, stdio: "inherit" });

    // If we get here, pull succeeded (possibly with conflicts auto-resolved)
    console.log(`✓ Pulled ${namespace}`);
  } catch (error) {
    console.error(
      "Error pulling:",
      error instanceof Error ? error.message : error,
    );
    process.exit(1);
  }
}

/**
 * Push command - Push to remote
 */
async function pushCommand(args: string[]): Promise<void> {
  const { positional } = parseArgs(args);
  const namespace = positional[0] || "default";

  try {
    const config = getConfig();
    const nsPath = config.namespaceMappings?.[namespace];

    if (!nsPath) {
      console.error(`Error: Namespace '${namespace}' not found`);
      process.exit(1);
    }

    console.log(`Pushing ${namespace}...`);
    execSync("git push", { cwd: nsPath, stdio: "inherit" });
    console.log(`✓ Pushed ${namespace}`);
  } catch (error) {
    console.error(
      "Error pushing:",
      error instanceof Error ? error.message : error,
    );
    process.exit(1);
  }
}

/**
 * Remote command - Manage remotes
 */
async function remoteCommand(args: string[]): Promise<void> {
  const { positional } = parseArgs(args);
  const subcommand = positional[0];

  if (!subcommand) {
    console.error("Usage: duckbrain remote <add|remove> <namespace> [url]");
    process.exit(1);
  }

  if (subcommand === "add") {
    const namespace = positional[1];
    const url = positional[2];

    if (!namespace || !url) {
      console.error("Usage: duckbrain remote add <namespace> <url>");
      process.exit(1);
    }

    // Delegate to namespace set-remote
    await namespacesCommand(["set-remote", namespace, url]);
  } else if (subcommand === "remove") {
    const namespace = positional[1];

    if (!namespace) {
      console.error("Usage: duckbrain remote remove <namespace>");
      process.exit(1);
    }

    try {
      const config = getConfig();
      const nsPath = config.namespaceMappings?.[namespace];

      if (!nsPath) {
        console.error(`Error: Namespace '${namespace}' not found`);
        process.exit(1);
      }

      execSync("git remote remove origin", { cwd: nsPath, stdio: "pipe" });
      console.log(`✓ Removed remote from '${namespace}'`);
    } catch (error) {
      console.error(
        "Error removing remote:",
        error instanceof Error ? error.message : error,
      );
      process.exit(1);
    }
  } else {
    console.error(`Unknown remote subcommand: ${subcommand}`);
    console.error("Valid: add, remove");
    process.exit(1);
  }
}

/**
 * `duckbrain squash --segments` — segment-level JSONL repair (DB-GAP-051).
 *
 * Repairs ONE explicit partition in place, keeping it JSONL:
 *   - merges near-empty numeric segments up to the 1000-line / 1MB rotation
 *     bound (the live `scheduler/event/2026-09/` partition holds 16k one-line
 *     segments),
 *   - splits segments past that bound (the same partition's 84MB
 *     `10000.jsonl`).
 *
 * `--partition` is required and never inferred: the default of "all
 * partitions" would make a repair pass over the whole store a keystroke away,
 * and this command deletes and rewrites files.
 *
 * @param flags - Parsed CLI flags (`partition`, `dry-run`, `namespace`)
 */
async function squashSegments(flags: Record<string, string>): Promise<void> {
  const partitionArg = flags.partition;
  if (!partitionArg) {
    console.error(
      "✗ --segments requires an explicit --partition=<domain/YYYY-MM>.",
    );
    console.error(
      "Usage: duckbrain squash --segments --partition=<domain/YYYY-MM> [--dry-run] [--namespace=<name>]",
    );
    console.error(
      "There is no 'all partitions' mode for segment repair: merging/splitting rewrites and deletes files, so the target is always named explicitly.",
    );
    process.exit(1);
  }

  const namespacePath = resolveNamespacePath(flags.namespace);
  const partitionPath = path.isAbsolute(partitionArg)
    ? partitionArg
    : path.join(namespacePath, partitionArg);

  if (
    !fs.existsSync(partitionPath) ||
    !fs.statSync(partitionPath).isDirectory()
  ) {
    console.error(`✗ Partition not found: ${partitionPath}`);
    process.exit(1);
  }

  const dryRun = flags["dry-run"] === "true";

  try {
    const result = executeSegmentConsolidation(partitionPath, { dryRun });
    const { plan, stats } = result;

    console.log(
      `${dryRun ? "Segment repair preview" : "Segment repair"} — ${partitionPath}`,
    );
    console.log(
      `  segments: ${stats.segmentsBefore} → ${stats.segmentsAfter}` +
        ` (${plan.merges.length} merge group(s), ${plan.splits.length} split(s))`,
    );
    console.log(
      `  records:  ${stats.recordsBefore} → ${stats.recordsAfter} (unchanged)`,
    );
    console.log(
      `  bytes:    ${stats.bytesBefore} → ${stats.bytesAfter} (record bytes unchanged)`,
    );

    for (const merge of plan.merges) {
      console.log(
        `  merge  ${merge.inputs.join(" + ")} → ${merge.output}` +
          ` (${merge.lines} lines, ${merge.bytes} bytes)`,
      );
    }
    for (const split of plan.splits) {
      console.log(
        `  split  ${split.input} (${split.inputLines} lines, ${split.inputBytes} bytes) → ` +
          split.chunks.map((c) => `${c.name} (${c.lines} lines)`).join(", "),
      );
    }
    for (const blocked of plan.unplaceable) {
      console.log(`  skip   ${blocked.input}: ${blocked.reason}`);
    }
    if (plan.merges.length === 0 && plan.splits.length === 0) {
      console.log("  nothing to do — partition is already within bounds");
    }

    if (dryRun) {
      console.log("");
      console.log(
        `Dry run: no files written, no files deleted (${plan.writtenFiles.length} file(s) would be written, ${plan.removedFiles.length} deleted).`,
      );
      return;
    }

    console.log("");
    console.log(
      `✓ Wrote ${result.written.length} file(s), removed ${result.removed.length} superseded file(s).`,
    );
    if (result.removed.length > 0) {
      console.log(`  removed: ${result.removed.join(", ")}`);
    }
    console.log(
      "  Re-run to confirm idempotence (a second pass should report nothing to do).",
    );
  } catch (error) {
    console.error(
      "✗ Segment repair failed:",
      error instanceof Error ? error.message : error,
    );
    process.exit(1);
  }
}

/**
 * Squash command
 */
async function squashCommand(args: string[]): Promise<void> {
  // Handle --help before any namespace checks
  if (args.includes("--help") || args.includes("-h")) {
    console.log(`Usage: duckbrain squash [options]`);
    console.log("");
    console.log("Options:");
    console.log("  --stats           Show compaction statistics");
    console.log(
      "  --dry-run         Preview what would be compacted without making changes",
    );
    console.log("  --partition <id>  Compact specific partition only");
    console.log(
      "  --namespace <name> Operate on a named namespace (defaults to the active namespace)",
    );
    console.log(
      "  --aggressive      More aggressive compaction (lower thresholds)",
    );
    console.log(
      "  --segments        Segment repair (DB-GAP-051): merge near-empty",
    );
    console.log(
      "                    JSONL segments and split oversize ones, keeping the",
    );
    console.log(
      "                    partition readable as JSONL. REQUIRES --partition.",
    );
    console.log("  --help, -h        Show this help message");
    console.log("");
    console.log(
      "Squashes/compacts memory partitions by converting old JSONL files to Parquet",
    );
    console.log(
      "and removing tombstoned records. Also squashes git history for compacted partitions.",
    );
    console.log("");
    console.log(
      "With --segments, no Parquet is written: numeric segments of one",
    );
    console.log(
      "partition are merged/split to the 1000-line / 1MB rotation bound, with",
    );
    console.log(
      "record order and record counts preserved. Example: duckbrain squash --segments --partition=person/2026-08 --dry-run",
    );
    return;
  }

  // CLI-FLAG-PARITY-001: --partition takes a value — `squash --partition
  // 2026-09` (the documented space form) used to bind partition="true" and
  // fail with 'Partition not found: <ns>/true'. The boolean flags (--stats,
  // --dry-run, --aggressive, --segments) stay OUT of the list so they never
  // swallow the following token. --namespace is a value flag too — a space
  // form must bind the namespace name, never the "true" sentinel.
  const { flags } = parseArgs(
    normalizeSpaceFormFlags(args, ["--partition", "--namespace"]),
  );

  // A bare/dangling --partition still binds the "true" sentinel (nothing
  // followed it, or the next token was another flag). Refuse it loudly with
  // the flag contract instead of resolving a partition literally named
  // "true" — no accepted invocation ever meant partition "true".
  if (flags.partition === "true") {
    console.error(
      "Error: --partition requires a value: use --partition=<domain/YYYY-MM> or --partition <domain/YYYY-MM>.",
    );
    process.exit(1);
  }

  // Same sentinel rule for --namespace (S3-READ-AMPLIFICATION-001): a bare
  // --namespace must refuse loudly, never resolve a namespace literally
  // named "true" on a destructive verb.
  if (flags.namespace === "true") {
    console.error(
      "Error: --namespace requires a value: use --namespace=<name> or --namespace <name>.",
    );
    process.exit(1);
  }

  // ---- segment repair mode (DB-GAP-051) ---------------------------------
  if (flags.segments) {
    await squashSegments(flags);
    return;
  }

  // parseArgs stores bare --dry-run as the STRING "true" (and
  // --dry-run=false as "false") — squashTool's schema is boolean, so coerce
  // presence into the flag (this verb's --dry-run was broken before
  // MCP-SQUASH-GATE-001: "expected boolean, received string").
  const dryRunFlag =
    flags["dry-run"] !== undefined && flags["dry-run"] !== "false";
  const input: any = {
    dryRun: dryRunFlag,
    // MCP-SQUASH-GATE-001: squashTool requires confirm:true for a real run
    // (the same gate POST /api/compaction/squash applies). On this local
    // operator verb, typing `duckbrain squash` without --dry-run IS the
    // explicit confirmation — the shell invocation cannot be a stale-client
    // accident, so the command supplies it on the operator's behalf.
    confirm: !dryRunFlag,
    aggressive:
      flags.aggressive !== undefined && flags.aggressive !== "false",
  };

  if (flags.partition) {
    input.partition = flags.partition;
  }

  // S3-READ-AMPLIFICATION-001: forward --namespace so the partition resolves
  // under the NAMED namespace — omitting it made squash silently target the
  // config default namespace on a destructive verb.
  if (flags.namespace) {
    input.namespace = flags.namespace;
  }

  // Handle --stats flag separately
  if (flags.stats) {
    try {
      const result = await getCompactionStatsTool({});

      if (result.success && result.stats) {
        const stats = result.stats;
        console.log("DuckBrain Compaction Statistics");
        console.log("================================");
        console.log(
          `Total Size: ${(stats.totalSize / 1024 / 1024).toFixed(2)} MB`,
        );
        console.log(`Total Partitions: ${stats.totalPartitions}`);
        console.log(`  - JSONL: ${stats.jsonlPartitions}`);
        console.log(`  - Parquet: ${stats.parquetPartitions}`);
        console.log(``);
        console.log(`Total Records: ${stats.totalRecords.toLocaleString()}`);
        console.log(
          `Tombstones: ${stats.tombstoneRecords.toLocaleString()} (${stats.tombstonePercent}%)`,
        );
        console.log(`Parquet Ratio: ${stats.parquetRatio}%`);
        console.log(``);

        if (stats.oldPartitions.length > 0) {
          console.log(
            `Old Partitions (>30 days): ${stats.oldPartitions.length}`,
          );
          for (const p of stats.oldPartitions.slice(0, 5)) {
            console.log(`  - ${p}`);
          }
          if (stats.oldPartitions.length > 5) {
            console.log(`  ... and ${stats.oldPartitions.length - 5} more`);
          }
        }

        if (stats.largePartitions.length > 0) {
          console.log(``);
          console.log(
            `Large Partitions (>1000 records): ${stats.largePartitions.length}`,
          );
          for (const p of stats.largePartitions.slice(0, 5)) {
            console.log(
              `  - ${p.path}: ${p.records.toLocaleString()} records, ${(p.size / 1024).toFixed(2)} KB`,
            );
          }
          if (stats.largePartitions.length > 5) {
            console.log(`  ... and ${stats.largePartitions.length - 5} more`);
          }
        }
      } else {
        console.error("Error getting stats:", result.error);
        process.exit(1);
      }
    } catch (error) {
      console.error("Error:", error instanceof Error ? error.message : error);
      process.exit(1);
    }
    return;
  }

  try {
    const result = await squashTool(input);

    if (result.success) {
      console.log(result.message);
      if (result.stats) {
        console.log("");
        console.log("Statistics:");
        if (result.stats.partitionsCompacted !== undefined) {
          console.log(
            `  Partitions compacted: ${result.stats.partitionsCompacted}`,
          );
        }
        if (result.stats.totalRecordsKept !== undefined) {
          console.log(
            `  Records kept: ${result.stats.totalRecordsKept.toLocaleString()}`,
          );
        }
        if (result.stats.totalRecordsRemoved !== undefined) {
          console.log(
            `  Records removed: ${result.stats.totalRecordsRemoved.toLocaleString()}`,
          );
        }
      }
      if (result.errors && result.errors.length > 0) {
        console.log("");
        console.log("Warnings:");
        for (const err of result.errors) {
          console.log(`  - ${err}`);
        }
      }
    } else {
      console.error("✗ Squash failed:", result.message);
      if (result.errors) {
        for (const err of result.errors) {
          console.error(`  - ${err}`);
        }
      }
      process.exit(1);
    }
  } catch (error) {
    console.error("Error:", error instanceof Error ? error.message : error);
    process.exit(1);
  }
}

/**
 * Token command - Generate API token for HTTP authentication
 *
 * DB-GAP-031: --namespace=NS grants — repeatable AND comma-separated
 * (parseArgs keeps only the last --flag=value, so grants are collected by
 * re-scanning the raw args). Absent = unrestricted token (backward compat).
 *
 * TOKEN-ROLES-001: --role=<r> grants — repeatable, `=`-form and space form
 * (same raw-args scan). Valid: admin, writer, analyst, uploader. Absent =
 * ["analyst"] (read-only default). Unknown roles are a fatal error.
 *
 * DF-2026-29 (memory-fabric): --table-grant=<table>=<grant> (repeatable),
 * --expires-at=<ISO> / --expires-in=<dur> (scalar), and the --fabric-writer
 * convenience preset built by src/auth/fabric-token.ts. The preset mints the
 * credential the fabric wire client needs — role `writer`, the given fabric
 * namespace(s), `rw` on the fabric mount + receipt tables, and an expiry —
 * out of the SAME store schema (no new role, no forked auth semantics).
 * Every new flag is validated before minting, so a refused invocation writes
 * nothing (same contract as the unknown-role check).
 */

/**
 * The value following `--flag` on the command line, or undefined when the next
 * token is another flag. `parseArgs` keeps only the last `--flag=value`, which
 * is why repeatable flags are collected from the raw args; a bare flag must
 * not swallow the flag that follows it.
 */
function rawFlagValueAfter(args: string[], index: number): string | undefined {
  const value = args[index + 1];
  if (value === undefined || value.startsWith("--")) return undefined;
  return value;
}

/** Every value given for `flag`, in `--flag=value` and `--flag value` forms. */
function rawFlagValues(args: string[], flag: string): string[] {
  const prefix = `${flag}=`;
  const values: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === flag) {
      const value = rawFlagValueAfter(args, i);
      if (value !== undefined) values.push(value);
    } else if (arg.startsWith(prefix)) {
      values.push(arg.slice(prefix.length));
    }
  }
  return values;
}

/**
 * One value for a flag that takes exactly one. Repeating it with the same
 * value is harmless; different values mean the caller is confused about which
 * credential they are minting, so that is fatal rather than last-wins.
 */
function scalarRawFlag(args: string[], flag: string): string | undefined {
  const values = rawFlagValues(args, flag);
  if (args.includes(flag) && values.length === 0) {
    throw new FabricTokenError(
      `${flag} requires a value: use ${flag}=<value> or ${flag} <value>.`,
    );
  }
  const distinct = [...new Set(values)];
  if (distinct.length > 1) {
    throw new FabricTokenError(
      `${flag} was given ${distinct.length} different values ` +
        `(${distinct.join(", ")}): pass it once.`,
    );
  }
  return distinct[0];
}

/** Mirrors the table-key pattern HashedApiKeyEntrySchema enforces on grants. */
const TABLE_GRANT_NAME_PATTERN = /^[a-z0-9_./-]+$/;
const TABLE_GRANT_VALUES = ["read", "write", "rw"] as const;

function isTableGrant(value: string): value is TableGrant {
  return (TABLE_GRANT_VALUES as readonly string[]).includes(value);
}

/**
 * --table-grant=<table>=<grant>, repeatable. Refused before minting when the
 * pair is malformed, the table name cannot be stored, the grant is not one of
 * the closed three, or the same table is given two different grants.
 */
function resolveTableGrantFlags(
  args: string[],
): Record<string, TableGrant> | undefined {
  const values = rawFlagValues(args, "--table-grant");
  if (args.includes("--table-grant") && values.length === 0) {
    throw new FabricTokenError(
      "--table-grant requires a value: use --table-grant=<table>=<grant>.",
    );
  }
  if (values.length === 0) return undefined;

  const grants: Record<string, TableGrant> = {};
  for (const raw of values) {
    const separator = raw.indexOf("=");
    if (separator <= 0 || separator === raw.length - 1) {
      throw new FabricTokenError(
        `Invalid --table-grant '${raw}': expected <table>=<grant>.`,
      );
    }
    const table = raw.slice(0, separator).trim();
    const grant = raw.slice(separator + 1).trim();
    if (!TABLE_GRANT_NAME_PATTERN.test(table)) {
      throw new FabricTokenError(
        `Invalid --table-grant table '${table}': must match ` +
          `${TABLE_GRANT_NAME_PATTERN}.`,
      );
    }
    if (!isTableGrant(grant)) {
      throw new FabricTokenError(
        `Invalid --table-grant grant '${grant}' for table '${table}'. ` +
          `Valid grants: ${TABLE_GRANT_VALUES.join(", ")}.`,
      );
    }
    const existing = grants[table];
    if (existing !== undefined && existing !== grant) {
      throw new FabricTokenError(
        `Conflicting --table-grant values for table '${table}': ` +
          `'${existing}' and '${grant}'.`,
      );
    }
    grants[table] = grant;
  }
  return grants;
}

/**
 * Resolve the token expiry: absolute (--expires-at) or relative
 * (--expires-in), never both, never in the past. `undefined` = no expiry,
 * which keeps every pre-DF-2026-29 invocation byte-identical.
 */
function resolveExpiryFlag(
  args: string[],
  now: Date = new Date(),
): string | undefined {
  const absolute = scalarRawFlag(args, "--expires-at");
  const relative = scalarRawFlag(args, "--expires-in");
  if (absolute !== undefined && relative !== undefined) {
    throw new FabricTokenError(
      "Pass either --expires-at=<ISO> or --expires-in=<duration>, not both.",
    );
  }
  let expiresAt: string | undefined;
  if (absolute !== undefined) expiresAt = canonicalExpiresAt(absolute);
  else if (relative !== undefined) expiresAt = expiresAtFromDuration(relative, now);
  if (expiresAt !== undefined && Date.parse(expiresAt) <= now.getTime()) {
    throw new FabricTokenError(
      `Refusing to mint an already-expired token (expiry ${expiresAt}).`,
    );
  }
  return expiresAt;
}

async function tokenCommand(args: string[]): Promise<void> {
  // Handle --help before minting anything (DB-GAP-034: --help must not
  // generate + persist a token — side-effect-free help like every other command)
  if (args.includes("--help") || args.includes("-h")) {
    console.log(
      `Usage: duckbrain token [create] [--name=<token-name>] [--namespace=<ns>[,<ns>...]] [--auth-file=<path>]
       duckbrain token list   [--auth-file=<path>] [--json]
       duckbrain token grant <name> --role=<role> [--role=<role>...] [--auth-file=<path>]
       duckbrain token revoke <name> [--auth-file=<path>]

  Generate (or list/revoke) an API token for HTTP authentication (--auth=apikey).

  Verbs:
    create (default)      Mint a token. Bare \`duckbrain token ...\` is the same.
    list                  Print every token with its scope. Never prints secrets.
    grant <name>          Grant roles to an EXISTING token without rotating
                          its secret (FIND-001). Effective on the next
                          auth-store reload.
    revoke <name>         Remove a token by name.

  Options:
    --name=<name>         Human-readable token name (also the author identity)
    --namespace=<ns>      Namespace grants — repeatable and/or comma-separated.
                          Absent = unrestricted (all namespaces).
    --namespace-prefix=<p>
                          Literal namespace PREFIX grants — repeatable and/or
                          comma-separated (e.g. thread-). A namespace is
                          granted when it matches --namespace OR starts with
                          any prefix here. Same alphabet as --namespace.
    --role=<role>         Role grants — repeatable (admin, writer, analyst,
                          uploader). Absent = admin (backward compatible).
    --table-grant=<t>=<g> Per-table grant — repeatable. <g> is read, write or rw
                          (tables outside the map are refused with 403). Every
                          target must be a DECLARED table of the token's
                          namespace(s): a typo is refused at mint.
    --sql-scope=<scope>   SQL policy: read, write, rw or none. The role still
                          has to carry sql.<direction>; this can only narrow it.
    --expires-at=<ISO>    Absolute expiry (ISO-8601, e.g. 2026-12-31T00:00:00Z).
    --expires-in=<dur>    Relative expiry (<number><s|m|h|d>, e.g. 30d, 12h).
    --replace             Rotate an existing token with the same name instead of
                          refusing the duplicate.
    --json                Print the mint result as one JSON line (token + scope).
    --fabric-writer       Memory-fabric preset (DF-2026-29): role writer +
                          fabric_mounts/fabric_receipts/fabric_records/
                          fabric_binding rw.
                          Requires --namespace=<fabric-ns> and an expiry flag.
    --auth-file=<path>    Write the token to PATH instead of the default store
                          (env: DUCKBRAIN_AUTH_FILE). An explicit path that is
                          missing or unparseable is a fatal error — the token
                          is never silently written to the production store.

  The token is printed once and saved to the resolved auth store (default:
  ~/.duckbrain/auth.json; override with --auth-file or DUCKBRAIN_AUTH_FILE).
  The same mint contract is served over HTTP at POST /api/admin/tokens and as
  the MCP tools token_create / token_list / token_revoke.`,
    );
    return;
  }

  // AUTH-TOKEN-MINT-001: `token create|list|revoke`. A leading positional word
  // selects the verb; a bare `duckbrain token ...` keeps minting (every
  // existing caller and script keeps working). The verb is stripped so the
  // rest of this function only ever sees mint flags.
  //
  // This is a `switch` on purpose: `src/surface/capabilities.ts` reads these
  // `case` labels to prove each sub-verb is documented, so an `if`-chain would
  // hide the verbs from the parity gate (SURFACE-PARITY-001).
  const leadingWord = args[0] ?? "";
  switch (leadingWord) {
    case "list": {
      await tokenListCommand(args.slice(1));
      return;
    }
    case "grant": {
      await tokenGrantCommand(args.slice(1));
      return;
    }
    case "revoke": {
      await tokenRevokeCommand(args.slice(1));
      return;
    }
    case "create": {
      args = args.slice(1);
      break;
    }
    default: {
      break;
    }
  }
  const { flags } = parseArgs(args);
  const crypto = await import("crypto");

  const namespaceGrants: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    let value: string | undefined;
    if (arg === "--namespace") {
      value = args[i + 1];
    } else if (arg.startsWith("--namespace=")) {
      value = arg.slice("--namespace=".length);
    }
    if (value === undefined) continue;
    for (const ns of value.split(",")) {
      const trimmed = ns.trim();
      if (trimmed && !namespaceGrants.includes(trimmed)) {
        namespaceGrants.push(trimmed);
      }
    }
  }

  // DUCKBRAIN-001: --namespace-prefix=<prefix> — repeatable AND comma-separated
  // (same raw-args scan as --namespace above). Collected here, validated in the
  // fatal-before-mint block below so a bad prefix never reaches the store.
  const namespacePrefixValues = rawFlagValues(args, "--namespace-prefix");
  const namespacePrefixFlagBare =
    args.includes("--namespace-prefix") && namespacePrefixValues.length === 0;

  // TOKEN-ROLES-001: --role=<r> grants — repeatable, `=`-form and space
  // form (same raw-args scan as --namespace above; parseArgs keeps only the
  // last --flag=value). Unknown roles are FATAL: exit before minting so the
  // auth store is never written with an invalid entry.
  const validRoles = ["admin", "writer", "analyst", "uploader"];
  const roleGrants: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    let value: string | undefined;
    if (arg === "--role") {
      value = args[i + 1];
    } else if (arg.startsWith("--role=")) {
      value = arg.slice("--role=".length);
    }
    if (value === undefined) continue;
    const trimmed = value.trim();
    if (!validRoles.includes(trimmed)) {
      console.error(
        `Unknown role: ${trimmed}. Valid roles: ${validRoles.join(", ")}.`,
      );
      process.exitCode = 1;
      return;
    }
    if (!roleGrants.includes(trimmed)) {
      roleGrants.push(trimmed);
    }
  }
  const grantedRoles = roleGrants.length > 0 ? roleGrants : ["analyst"];

  // DF-2026-29: explicit per-table grants, token expiry, and the
  // --fabric-writer preset. All of it is validated BEFORE the random token is
  // generated and before the auth file is touched, so a refused invocation
  // cannot leave a half-minted entry behind (the same fatal-before-mint
  // contract as the unknown --role check above).
  const fabricWriterRequested = args.includes("--fabric-writer");
  let requestedTableGrants: Record<string, TableGrant> | undefined;
  let requestedExpiresAt: string | undefined;
  let requestedSqlScope: string | undefined;
  let requestedSql: ReturnType<typeof sqlPolicyFromScope> | undefined;
  let namespacePrefixGrants: string[] = [];
  try {
    if (namespacePrefixFlagBare) {
      throw new FabricTokenError(
        "--namespace-prefix requires a value: use --namespace-prefix=<prefix> " +
          "or --namespace-prefix <prefix>.",
      );
    }
    // DUCKBRAIN-001: same fatal-before-mint contract as every other grant
    // flag — an invalid prefix refuses the whole mint, writes nothing.
    namespacePrefixGrants =
      normalizeNamespacePrefixes(
        namespacePrefixValues.flatMap((value) => value.split(",")),
      ) ?? [];
    if (fabricWriterRequested && namespacePrefixGrants.length > 0) {
      throw new FabricTokenError(
        "--fabric-writer is its own scoped credential contract: drop " +
          "--namespace-prefix or mint a separate token.",
      );
    }
    requestedTableGrants = resolveTableGrantFlags(args);
    requestedExpiresAt = resolveExpiryFlag(args);
    requestedSqlScope = scalarRawFlag(args, "--sql-scope");
    if (requestedSqlScope !== undefined) {
      // Name the FLAG here: the core's message is shared with HTTP/MCP, where
      // there is no `--sql-scope`, so the CLI states its own spelling.
      if (!SQL_SCOPE_GRANTS.includes(requestedSqlScope as never)) {
        throw new TokenAdminError(
          `Invalid --sql-scope '${requestedSqlScope}'. Valid scopes: ` +
            `${SQL_SCOPE_GRANTS.join(", ")}.`,
          "INVALID_REQUEST",
        );
      }
      requestedSql = sqlPolicyFromScope(requestedSqlScope);
    }
    // AC1: a per-table grant is a promise about a REAL table. Validate every
    // target against the namespace's declared tables before the secret exists,
    // so a typo fails at mint instead of silently 403ing the demo at runtime.
    if (requestedTableGrants !== undefined) {
      validateGrantTargets(
        requestedTableGrants,
        namespaceGrants.length > 0 ? namespaceGrants : undefined,
      );
    }

    if (fabricWriterRequested) {
      // The preset IS the contract, so a caller who also passes the flags it
      // sets is asking for two different credentials. Refuse instead of
      // guessing which one they meant.
      if (roleGrants.length > 0) {
        throw new FabricTokenError(
          `--fabric-writer already grants the '${FABRIC_WRITER_ROLE}' role: ` +
            "drop --role.",
        );
      }
      if (requestedTableGrants !== undefined) {
        throw new FabricTokenError(
          "--fabric-writer already applies the fabric table grants " +
            `(${FABRIC_WRITER_TABLE_GRANT} on ` +
            `${Object.keys(fabricWriterTableGrants()).join(", ")}): drop ` +
            "--table-grant.",
        );
      }
      if (namespaceGrants.length === 0) {
        throw new FabricTokenError(
          "--fabric-writer requires at least one --namespace=<fabric-ns>: " +
            "the fabric writer contract is namespace-scoped.",
        );
      }
      if (requestedExpiresAt === undefined) {
        throw new FabricTokenError(
          "--fabric-writer requires an expiry: pass --expires-at=<ISO> or " +
            "--expires-in=<duration>.",
        );
      }
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
    return;
  }

  // Generate secure random token
  const token = crypto.randomBytes(32).toString("hex");

  // Determine auth config path — explicit --auth-file > DUCKBRAIN_AUTH_FILE
  // env > prod default (same precedence as the HTTP daemon, DB-GAP-043).
  // An explicit path that is missing or unparseable is FATAL: scratch/judge
  // workflows must never silently fall back to the production store
  // (DOGFOOD-026 — minting with DUCKBRAIN_AUTH_FILE set used to write prod).
  // --auth-file supports both --auth-file=<path> and --auth-file <path>
  // (space form), matching the --namespace convention below. parseArgs alone
  // would turn a bare --auth-file into "true", so the raw args are scanned.
  let authFileFlag: string | undefined;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--auth-file") {
      authFileFlag = args[i + 1];
    } else if (arg.startsWith("--auth-file=")) {
      authFileFlag = arg.slice("--auth-file=".length);
    }
    if (authFileFlag !== undefined) break;
  }
  const { authFilePath, explicit } = resolveAuthStorePath(authFileFlag);
  // DF-0925-06: an explicit --auth-file that does not exist is now CREATED
  // (empty store, {"apiKeys":[]}) so a fresh agent can bootstrap a scratch
  // store on first run — the explicit flag is a write-target, and it is the
  // only path that runs here, so there is no prod-fallback risk. A missing
  // parent directory is created too (mkdirSync recursive below). The parse
  // guard above still fails loudly for an EXISTING but unparseable file.
  // (DB-GAP-043's silent-fallback hazard applied to the DUCKBRAIN_AUTH_FILE
  // env redirect racing prod, not to an explicitly-named absent target.)
  // The HTTP serve path keeps its fatal refusal for a missing --auth-file.

  // Load or create auth config
  let authConfig: any = { apiKeys: [] };
  if (fs.existsSync(authFilePath)) {
    try {
      authConfig = JSON.parse(fs.readFileSync(authFilePath, "utf-8"));
    } catch (e) {
      if (explicit) {
        console.error(
          `Could not parse --auth-file ${authFilePath}: ` +
            `${e instanceof Error ? e.message : String(e)} (DB-GAP-043).`,
        );
        process.exitCode = 1;
        return;
      }
      // Ignore parse errors
    }
  }

  // Add new token — namespaces carries the grants when scoped; roles carries
  // the SUPA-4 role grants (default ["analyst"]).
  // TOKEN-NAME-001: --name accepts BOTH spellings, exactly like --namespace,
  // --role and --auth-file above. This is not cosmetic. parseArgs turns a
  // bare `--name` into the literal string "true", and a token's name IS the
  // author identity stamped on every row that token writes — so `--name
  // gateprobe` (a space, the ordinary CLI convention) silently minted a
  // credential called "true" and attributed all of its writes to
  // "true@duckbrain.local". Five of the six tokens in the live E2E agent's
  // store had been created this way: enough to lose provenance across a
  // whole namespace, and to make the audit trail unable to answer "who
  // wrote this".
  let nameFlag: string | undefined;
  let sawNameWithValue = false;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--name") {
      const value = args[i + 1];
      if (value !== undefined && !value.startsWith("-")) {
        nameFlag = value;
        sawNameWithValue = true;
      }
      break;
    }
    if (arg.startsWith("--name=")) {
      nameFlag = arg.slice("--name=".length);
      sawNameWithValue = true;
      break;
    }
  }

  // A --name/-name given without a value is a caller error, not a request
  // for a token called "true". Fail loudly: silently minting a mislabelled
  // credential is how the defect stayed invisible for so long.
  const bareNameFlag =
    (args.includes("--name") || flags.name !== undefined) && !sawNameWithValue;
  if (bareNameFlag) {
    console.error(
      "--name requires a value: use --name=<name> or --name <name> (TOKEN-NAME-001).",
    );
    process.exitCode = 2;
    return;
  }

  // A token named with a bare reserved literal is indistinguishable in the
  // store from the defect above and destroys row provenance, so refuse it
  // rather than persist an ambiguous identity.
  const RESERVED_TOKEN_NAMES = new Set(["true", "false", "null", "undefined"]);
  if (
    nameFlag !== undefined &&
    RESERVED_TOKEN_NAMES.has(nameFlag.trim().toLowerCase())
  ) {
    console.error(
      `Refusing to name a token ${JSON.stringify(nameFlag)}: a bare reserved ` +
        "literal is not an identity — it is the value a missing --name used " +
        "to fall back to (TOKEN-NAME-001). Pass a real name.",
    );
    process.exitCode = 2;
    return;
  }

  const tokenName = nameFlag || flags.name || `token-${Date.now()}`;
  if (!authConfig.apiKeys) {
    authConfig.apiKeys = [];
  }

  // AUTH-TOKEN-MINT-001: a duplicate name is two credentials answering to one
  // identity — the exact attribution hole TOKEN-NAME-001 was about. Refuse it
  // unless the caller explicitly asks to rotate (`--replace`).
  const replaceRequested = args.includes("--replace");
  const existingIndex = (authConfig.apiKeys as Array<{ name?: string }>).findIndex(
    (entry) => entry?.name === tokenName,
  );
  if (existingIndex >= 0 && !replaceRequested) {
    console.error(
      `A token named ${JSON.stringify(tokenName)} already exists in ` +
        `${authFilePath}. Pass --replace to rotate it, or name this one ` +
        "differently (AUTH-TOKEN-MINT-001).",
    );
    process.exitCode = 1;
    return;
  }
  // DF-2026-29: the preset builds (and validates) the whole fabric-writer
  // contract through src/auth/fabric-token.ts; the explicit-flag path keeps the
  // historical entry shape and only adds the fields the caller actually
  // passed. Either way the entry is plain store JSON — no new role, no extra
  // keys the auth schema would reject.
  let tokenEntry: Record<string, unknown>;
  try {
    if (fabricWriterRequested) {
      tokenEntry = {
        // Spread into a plain store record: the builder returns the validated
        // contract entry, and the store writes plain JSON either way.
        ...buildFabricWriterTokenEntry({
          keyHash: hashApiKey(token),
          name: tokenName,
          namespaces: namespaceGrants,
          expiresAt: requestedExpiresAt as string,
        }),
      };
    } else {
      tokenEntry = {
        keyHash: hashApiKey(token),
        name: tokenName,
        roles: grantedRoles,
      };
      if (namespaceGrants.length > 0) {
        tokenEntry.namespaces = namespaceGrants;
      }
      if (namespacePrefixGrants.length > 0) {
        tokenEntry.namespacePrefixes = namespacePrefixGrants;
      }
      if (requestedTableGrants !== undefined) {
        tokenEntry.tableGrants = requestedTableGrants;
      }
      if (requestedExpiresAt !== undefined) {
        tokenEntry.expiresAt = requestedExpiresAt;
      }
      if (requestedSql !== undefined) {
        tokenEntry.sql = requestedSql;
      }
    }
  } catch (error) {
    // Still before the store is written: a refused entry mints nothing.
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
    return;
  }
  if (existingIndex >= 0) {
    authConfig.apiKeys[existingIndex] = tokenEntry;
  } else {
    authConfig.apiKeys.push(tokenEntry);
  }

  // Ensure directory exists
  const authDir = path.dirname(authFilePath);
  if (!fs.existsSync(authDir)) {
    fs.mkdirSync(authDir, { recursive: true });
  }

  // Write config through the shared validated atomic write, so the CLI, the
  // HTTP route and the MCP tools all produce a store the daemon can parse on
  // reload (same bytes, same fsync, same schema check).
  try {
    writeAuthStoreFile(authFilePath, authConfig);
  } catch (error) {
    console.error(
      `Could not write ${authFilePath}: ` +
        `${error instanceof Error ? error.message : String(error)}. ` +
        "No token was minted.",
    );
    process.exitCode = 1;
    return;
  }

  // --json prints exactly one machine-readable line (the secret included,
  // once) so a script can mint a least-privilege token without scraping the
  // human-readable block below.
  if (args.includes("--json")) {
    console.log(
      JSON.stringify({
        token,
        tokenFile: authFilePath,
        ...summarizeEntry(tokenEntry as never),
      }),
    );
    return;
  }

  const entryRoles = Array.isArray(tokenEntry.roles)
    ? (tokenEntry.roles as string[])
    : [];
  console.log("Generated API token:");
  console.log(token);
  console.log("");
  if (fabricWriterRequested) {
    console.log(`Contract: ${FABRIC_WRITER_TOKEN_KIND}`);
  }
  console.log(`Roles: ${entryRoles.join(", ")}`);
  if (namespaceGrants.length > 0) {
    console.log(`Namespace grants: ${namespaceGrants.join(", ")}`);
    console.log("(requests to other namespaces will be rejected with 403)");
  } else {
    console.log("Namespace grants: all namespaces (unrestricted)");
  }
  if (namespacePrefixGrants.length > 0) {
    console.log(`Namespace prefix grants: ${namespacePrefixGrants.join(", ")}`);
    console.log("(namespaces starting with these prefixes are granted)");
  }
  const printedTableGrants = tokenEntry.tableGrants as
    | Record<string, TableGrant>
    | undefined;
  if (printedTableGrants !== undefined) {
    const rendered = Object.keys(printedTableGrants)
      .sort()
      .map((table) => `${table}=${printedTableGrants[table]}`)
      .join(", ");
    console.log(`Table grants: ${rendered}`);
    console.log("(tables outside this map are rejected with 403 table_grant)");
  }
  if (typeof tokenEntry.expiresAt === "string") {
    console.log(`Expires: ${tokenEntry.expiresAt}`);
  }
  console.log("");
  console.log("Use with HTTP requests:");
  console.log(`  curl -H "X-API-Key: ${token}" http://localhost:3000/health`);
  console.log("");
  console.log(`Token saved to ${authFilePath}`);
}

/**
 * The `--auth-file` value from raw args (both `--auth-file=<path>` and
 * `--auth-file <path>`), or undefined. Same precedence contract as the mint
 * path: explicit flag > DUCKBRAIN_AUTH_FILE > production default.
 */
function rawAuthFileFlag(args: string[]): string | undefined {
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--auth-file") return args[i + 1];
    if (arg.startsWith("--auth-file=")) return arg.slice("--auth-file=".length);
  }
  return undefined;
}

/**
 * `duckbrain token list` — every token in the store with its scope, never a
 * secret or a digest (AUTH-TOKEN-MINT-001).
 */
async function tokenListCommand(args: string[]): Promise<void> {
  if (args.includes("--help") || args.includes("-h")) {
    console.log(
      "Usage: duckbrain token list [--auth-file=<path>] [--json]\n\n" +
        "Prints every token name with its roles, namespaces, table grants, SQL\n" +
        "scope and expiry. Secrets are never printed (only the digest is stored).",
    );
    return;
  }
  const { authFilePath } = resolveAuthStorePath(rawAuthFileFlag(args));
  let tokens: ReturnType<typeof listTokensInFile>;
  try {
    tokens = listTokensInFile(authFilePath);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
    return;
  }
  if (args.includes("--json")) {
    console.log(JSON.stringify({ tokenFile: authFilePath, tokens }));
    return;
  }
  if (tokens.length === 0) {
    console.log(`No tokens in ${authFilePath}.`);
    return;
  }
  console.log(`${tokens.length} token(s) in ${authFilePath}:`);
  for (const token of tokens) {
    const parts = [`roles=${token.roles.join(",") || "-"}`];
    parts.push(
      token.namespaces && token.namespaces.length > 0
        ? `namespaces=${token.namespaces.join(",")}`
        : "namespaces=all",
    );
    if (token.tableGrants) {
      const grants = Object.keys(token.tableGrants)
        .sort()
        .map((table) => `${table}=${token.tableGrants![table]}`)
        .join(",");
      parts.push(`tableGrants=${grants}`);
    }
    if (token.sql) {
      const sql = Object.keys(token.sql)
        .sort()
        .map((key) => `${key}=${token.sql![key as keyof typeof token.sql]}`)
        .join(",");
      parts.push(`sql=${sql}`);
    }
    if (token.expiresAt) {
      const expired = Date.parse(token.expiresAt) <= Date.now();
      parts.push(`expiresAt=${token.expiresAt}${expired ? " (EXPIRED)" : ""}`);
    }
    if (token.legacy) parts.push("legacy=plaintext");
    console.log(`  ${token.name}: ${parts.join(" ")}`);
  }
}

/**
 * `duckbrain token grant <name> --role=<r>` — promote an EXISTING token in
 * place (FIND-001): merge roles into the entry WITHOUT rotating the secret,
 * so a lane token's configured plaintext keeps working while it gains the
 * explicit grants DB-6 requires. Effective on the daemon's next auth-store
 * reload — no restart. Namespace scope, table grants, SQL policy and expiry
 * are deliberately never touched by this verb (see grantTokenRolesInFile).
 */
async function tokenGrantCommand(args: string[]): Promise<void> {
  if (args.includes("--help") || args.includes("-h")) {
    console.log(
      `Usage: duckbrain token grant <name> --role=<role> [--role=<role>...] [--auth-file=<path>] [--json]

  Grant roles to an EXISTING token WITHOUT rotating its secret (FIND-001).

  The entry keeps its keyHash, so the token a lane already has configured
  keeps authenticating — it now carries explicit roles and is enforced like
  any role-aware token. The change is picked up on the daemon's next
  auth-store reload, no restart required.

  Options:
    --role=<role>         Role to grant — repeatable, =-form or space form
                          (admin, writer, analyst, uploader). Required at
                          least once. Granting a role the token already
                          holds is an idempotent no-op.
    --auth-file=<path>    Edit PATH instead of the default store
                          (env: DUCKBRAIN_AUTH_FILE).
    --json                Print the result as one JSON line.

  Least privilege: this verb NEVER changes the token's namespace scope,
  per-table grants, SQL policy or expiry. To re-scope or rotate the
  credential itself, mint a replacement with \`duckbrain token create
  --replace --name=<name> --role=<role> --namespace=<ns>\`.`,
    );
    return;
  }
  // --role parsing mirrors the mint path (TOKEN-ROLES-001): =-form and space
  // form, repeatable, deduped. Positional arguments that are not flag values
  // are the token name (exactly one).
  const roles: string[] = [];
  const positional: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    let value: string | undefined;
    if (arg === "--role") {
      value = args[i + 1];
      i++;
    } else if (arg.startsWith("--role=")) {
      value = arg.slice("--role=".length);
    } else if (!arg.startsWith("-")) {
      positional.push(arg);
      continue;
    } else {
      continue; // other flags (--auth-file, --json) handled below
    }
    if (value === undefined || value.trim() === "" || value.startsWith("-")) {
      console.error(
        "Usage: duckbrain token grant <name> --role=<role> — --role requires a role value.",
      );
      process.exitCode = 2;
      return;
    }
    const trimmed = value.trim();
    if (!roles.includes(trimmed)) {
      roles.push(trimmed);
    }
  }
  if (!positional[0]) {
    console.error(
      "Usage: duckbrain token grant <name> --role=<role> [--auth-file=<path>] — a name is required.",
    );
    process.exitCode = 2;
    return;
  }
  if (positional.length > 1) {
    console.error(
      `Usage: duckbrain token grant <name> --role=<role> — exactly one token name expected (got: ${positional.join(" ")}).`,
    );
    process.exitCode = 2;
    return;
  }
  if (roles.length === 0) {
    console.error(
      "Usage: duckbrain token grant <name> --role=<role> — at least one --role is required.",
    );
    process.exitCode = 2;
    return;
  }
  const name = positional[0];
  const { authFilePath } = resolveAuthStorePath(rawAuthFileFlag(args));
  try {
    const summary = grantTokenRolesInFile(
      authFilePath,
      name,
      roles as Role[],
    );
    if (args.includes("--json")) {
      console.log(
        JSON.stringify({
          granted: roles,
          tokenFile: authFilePath,
          token: summary,
        }),
      );
      return;
    }
    console.log(
      `Granted ${roles.join(", ")} to token ${summary.name} in ${authFilePath}. Roles now: ${summary.roles.join(",") || "-"}. Effective on the daemon's next auth-store reload.`,
    );
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}

/**
 * `duckbrain token revoke <name>` — remove a token by name from the store the
 * daemon reads, which takes effect on its next reload (AUTH-TOKEN-MINT-001).
 */
async function tokenRevokeCommand(args: string[]): Promise<void> {
  if (args.includes("--help") || args.includes("-h")) {
    console.log(
      "Usage: duckbrain token revoke <name> [--auth-file=<path>]\n\n" +
        "Removes the named token. A scoped daemon (or the next `duckbrain serve`)\n" +
        "stops accepting it on its next auth-store reload — no restart required.",
    );
    return;
  }
  const name = args.find((arg) => !arg.startsWith("-") && arg !== "revoke");
  if (!name) {
    console.error(
      "Usage: duckbrain token revoke <name> [--auth-file=<path>] — a name is required.",
    );
    process.exitCode = 2;
    return;
  }
  const { authFilePath } = resolveAuthStorePath(rawAuthFileFlag(args));
  try {
    const revoked = revokeTokenInFile(authFilePath, name);
    if (args.includes("--json")) {
      console.log(JSON.stringify({ revoked, tokenFile: authFilePath }));
      return;
    }
    console.log(`Revoked token ${revoked.name} from ${authFilePath}.`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}

/**
 * Show help message
 */
function showHelp(): void {
  console.log(
    `
  DuckBrain v${readVersion()} - AI Memory System

  Usage: duckbrain <command> [options]

  Commands:
    stdio              Start MCP server for local Claude
    remember <key>     Remember a memory (body via --content=, --text=, or stdin)
    recall             Query memories
    search <query>     Keyword full-text search (offline; index refreshes automatically)
    search-index       Manage the keyword search index (rebuild|status|install-hooks)
    list-keys          Browse memory structure
    forget <id>        Delete a memory (--namespace=<name>, --reason=<reason>)
    config             Show or set configuration
    namespace(s)       Manage namespaces
    pull               Pull from remote (auto-merge conflicts)
    push               Push to remote
    remote             Manage remotes (add|remove)
    status             Show system status
    token              Generate API token for HTTP authentication
                       (--name=NAME, --namespace=NS[,NS...] for scoped grants)
    ssh-test           Test SSH tunnel setup
    ssh-connect        Connect to remote DuckBrain via SSH tunnel
    servers            Manage server connections (list|add|remove)
    squash             Compact old partitions
    consolidate        Cross-namespace daily consolidation digest
    distill-sessions   Nightly state.db session distiller (decisions/findings/open items)
    query              Read-only SQL over a namespace (SELECT ... or --template)
    s3                 Native S3 sync/query (status|sync|query|config)
    git                Git identity tools (repair-identity)
    help               Show this help

  Options:
    --namespace=NAME   Select namespace (default: config defaultNamespace)
    --socket=NAME      Use remote connection via Unix socket
    --wait             Wait for git commit (remember command only)
    SSH Options:
    --host=USER@HOST   Remote host for SSH connection
    --name=NAME        Name for the tunnel/socket (default: derived from host)
    --identity-file=PATH  SSH identity file (key)
    --port=PORT        SSH port (default: 22)

  Squash Options:
    --namespace=NAME   Operate on a named namespace (default: active namespace)
    --partition=PATH   Target specific partition
    --dry-run          Preview without modifying files
    --aggressive       Include git history squashing
    --stats            Show compaction statistics
    --segments         Segment repair only (DB-GAP-051): merge near-empty
                       JSONL segments and split oversize ones in place,
                       keeping the partition readable as JSONL. Requires
                       --partition; writes no Parquet. Combine with --dry-run
                       to preview.

  Examples:
    duckbrain stdio
    duckbrain remember /contacts/alice --domain=person --attr='{"name":"Alice"}' --content='Met at conference'
    duckbrain echo "project notes body" | duckbrain remember /notes/test --domain=raw_note --wait
    duckbrain recall --prefix=/projects/
    duckbrain recall --prefix=/chats/ --after=2026-08-10 --before=2026-08-12
    duckbrain recall --between=2026-08-10,2026-08-12
    duckbrain list-keys --depth=3 --limit=20
    duckbrain forget abc-123 --reason="obsolete"
    duckbrain forget abc-123 --namespace=<ns> --reason="obsolete"
    duckbrain status --namespace=default
    duckbrain config set git.batchLines 100
    duckbrain ssh-connect --host=user@server --name=prod
    duckbrain --socket=prod status
    duckbrain servers list
    duckbrain servers add --name=prod --host=user@server
    duckbrain squash --stats
    duckbrain squash --dry-run
    duckbrain squash --partition=person/2025-01 --aggressive
    duckbrain squash --segments --partition=event/2026-09 --dry-run
  `.trim(),
  );
}

/**
 * Run human CLI command
 * @param command Command name
 * @param args Command arguments
 */
export async function runHumanCLI(
  command: string,
  args: string[],
): Promise<void> {
  // Check for --socket flag to route through remote connection
  const { flags: globalFlags } = parseArgs(args);
  if (
    globalFlags.socket &&
    command !== "ssh-connect" &&
    command !== "ssh-test" &&
    command !== "servers"
  ) {
    await socketConnectCommand(args);
    return;
  }

  const commands: Record<string, (args: string[]) => Promise<void>> = {
    remember: rememberCommand,
    recall: recallCommand,
    search: searchCommand,
    "list-keys": listKeysCommand,
    forget: forgetCommand,
    update: updateCommand,
    config: configCommand,
    namespace: namespacesCommand,
    namespaces: namespacesCommand, // alias
    status: statusCommand,
    token: tokenCommand,
    "ssh-test": sshTestCommand,
    "ssh-connect": sshConnectCommand,
    servers: serversCommand,
    squash: squashCommand,
    pull: pullCommand,
    push: pushCommand,
    remote: remoteCommand,
    query: queryCommand,
    s3: async (args: string[]) => (await loadS3Cli()).s3Command(args),
    git: async (args: string[]) =>
      (await import("./git-identity.js")).runGitIdentityCLI(args),
    consolidate: consolidateCommand,
    "recall-metrics": recallMetricsCommand,
    "distill-sessions": distillSessionsCommand,
    help: async () => showHelp(),
  };

  const handler = commands[command];

  if (!handler) {
    console.error(`Unknown command: ${command}`);
    console.error('Run "duckbrain help" for usage');
    process.exit(1);
  }

  await handler(args);
}
