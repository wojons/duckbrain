/**
 * DB-8: MCP stdio client with ONE bounded retry for idempotent reads.
 *
 * The friction
 * ------------
 * A stdio MCP server is a child process owned by the client that spawned it
 * (`src/surface/capabilities.ts`: "local process seam"). DuckBrain's own stdio
 * entry point (`src/cli/stdio.ts`) is long-lived, and when that child dies —
 * a crash, an OOM kill, a daemon restart, a shell that reaps it — every
 * subsequent `tools/call` on the same `Client` fails forever: the MCP SDK's
 * `StdioClientTransport` has no reconnect, and its `Client` keeps the dead
 * transport. The only recovery a caller could write was "notice the failure,
 * tear the session down, spawn a new one, replay the call" — and every
 * integration had to discover that separately. That is what made the sync
 * lanes move wholesale to HTTP, where the transport is somebody else's
 * problem.
 *
 * The contract here
 * -----------------
 * `callRead` retries EXACTLY ONCE, with a FRESH subprocess, and only when all
 * three of these hold:
 *
 *  1. the failure looks like a transport/child death (see `isStdioDropError`)
 *     — an upstream tool error, a schema refusal or a spawn failure
 *     (ENOENT/EACCES) is NOT retried: a new child would fail the same way, and
 *     turning a deterministic failure into two deterministic failures only
 *     makes the report longer;
 *  2. the tool is idempotent — an allowlist of read-only tools. A write
 *     (`remember`, `update`, `forget`, `table_insert`, ...) may have landed
 *     before the connection dropped, and a silent replay would be a duplicate
 *     write. Those surface the failure with `retries: 0` instead;
 *  3. the retry still fits inside the caller's budget (`budgetMs`), which
 *     bounds the WHOLE logical call — connect + call + reconnect + retry. A
 *     retry that cannot finish before the deadline is not attempted; the
 *     budget error says so.
 *
 * The outcome carries what happened (`attempts`, `retries`, the `pid` that
 * actually answered, `transport: "stdio"`), and every retry is announced on
 * stderr as a single line, so a caller (or a test, or an operator reading a
 * lane log) can see the drop and the replay rather than inferring it from a
 * slow response.
 */

import fs from "fs";
import path from "path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import {
  StdioClientTransport,
  getDefaultEnvironment,
} from "@modelcontextprotocol/sdk/client/stdio.js";
import { readVersion } from "../utils/version";

/**
 * Tools that are safe to replay: a second identical call returns the same
 * answer and changes no state. Everything else (remember / update / forget /
 * squash / table mutations / token admin / S3 verbs) is excluded on purpose —
 * for those, a dropped connection is reported, never retried.
 */
export const IDEMPOTENT_READ_TOOLS: ReadonlySet<string> = new Set([
  "recall",
  "list_keys",
  "search",
  "table_select",
  "server_status",
  "compaction_stats",
  "s3_status",
  "list_namespaces",
  "list_profiles",
]);

/** Why a call did not produce a result. */
export type StdioCallFailureCode =
  /** The child/transport died; retried once if the tool was a read. */
  | "MCP_STDIO_DROPPED"
  /** The tool is a write — a replay could duplicate it, so it was not tried. */
  | "MCP_STDIO_NOT_RETRYABLE"
  /** A failure a fresh subprocess cannot fix (bad command, tool error). */
  | "MCP_STDIO_CALL_FAILED"
  /** The caller's budget ran out before a result was available. */
  | "MCP_STDIO_BUDGET_EXCEEDED";

/**
 * A failed stdio call, with the diagnostic a caller needs to decide what to do
 * next: how many attempts were made, whether a fresh subprocess was spawned,
 * and the underlying error as `cause`.
 */
export class StdioCallError extends Error {
  readonly code: StdioCallFailureCode;
  readonly tool: string;
  readonly attempts: number;
  readonly retries: number;
  readonly pid: number | null;

  constructor(
    code: StdioCallFailureCode,
    message: string,
    details: {
      tool: string;
      attempts: number;
      retries: number;
      pid?: number | null;
      cause?: unknown;
    },
  ) {
    super(message, { cause: details.cause });
    this.name = "StdioCallError";
    this.code = code;
    this.tool = details.tool;
    this.attempts = details.attempts;
    this.retries = details.retries;
    this.pid = details.pid ?? null;
  }
}

/**
 * Substrings of the errors a DEAD CHILD produces through the MCP SDK.
 *
 * The SDK surfaces a closed transport as a JSON-RPC error whose message is one
 * of these, or as a stream/pipe error bubbled out of the child's stdio. Spawn
 * failures (`ENOENT`, `EACCES`, "spawn ... ENOENT") are deliberately absent:
 * they are not drops, and a retry cannot fix them.
 */
const DROP_SIGNATURES: readonly RegExp[] = [
  /connection closed/i,
  /transport (?:closed|is not connected)/i,
  /not connected/i,
  /client is (?:closed|not connected)/i,
  /server process (?:exited|died)/i,
  /socket hang up/i,
  /\bEPIPE\b/,
  /\bECONNRESET\b/,
  /process exited with code/i,
  /write after end/i,
];

/** Signature of "we could not even start the child" — never retried. */
const SPAWN_SIGNATURES: readonly RegExp[] = [
  /\bENOENT\b/,
  /\bEACCES\b/,
  /spawn .* ENOENT/i,
  /failed to spawn/i,
];

function messageOf(error: unknown): string {
  if (error instanceof Error) {
    return `${error.name}: ${error.message}`;
  }
  return String(error);
}

/**
 * Does this failure mean the stdio SUBPROCESS is gone (as opposed to the tool
 * rejecting the call)? Exported so integrators and tests classify with the same
 * rule the retry uses.
 */
export function isStdioDropError(error: unknown): boolean {
  const message = messageOf(error);
  if (SPAWN_SIGNATURES.some((re) => re.test(message))) {
    return false;
  }
  if (DROP_SIGNATURES.some((re) => re.test(message))) {
    return true;
  }
  // The SDK wraps transport death in `code: -32000` ("Connection closed").
  const code = (error as { code?: unknown } | null)?.code;
  return code === -32000 || code === "ECONNRESET" || code === "EPIPE";
}

export interface RetryInfo {
  /** 1-based attempt number that is being started (always 2: one retry). */
  attempt: number;
  /** pid of the FRESH subprocess about to serve the retried call. */
  pid: number | null;
  /** Why the previous attempt gave up (one line). */
  reason: string;
  tool: string;
}

export interface StdioSessionOptions {
  /** Executable to run. Defaults to the current Node binary. */
  command?: string;
  /** Arguments for `command`. Defaults to `<repo>/bin/duckbrain.js stdio`. */
  args?: string[];
  /**
   * Extra environment for the child. Merged ON TOP of the SDK's safe default
   * environment — passing an env here never drops PATH/HOME, which is the
   * classic way a stdio spawn "works everywhere except from a wrapper".
   * (Values of `undefined` are skipped; the SDK requires strings.)
   */
  env?: Record<string, string | undefined>;
  cwd?: string;
  /** Per-attempt timeout for one `tools/call` round trip (default 30s). */
  callTimeoutMs?: number;
  /** Timeout for the MCP handshake on each connection (default 20s). */
  connectTimeoutMs?: number;
  /**
   * Budget for the WHOLE logical call, including the single retry
   * (default 45s). A retry that cannot fit is not attempted.
   */
  budgetMs?: number;
  /**
   * Called immediately before a retried attempt, with the fresh subprocess's
   * pid. Observability seam: a supervisor (or a test) can act on the new
   * child — including killing it to prove the bounded-failure path.
   */
  onRetry?: (info: RetryInfo) => void;
  /** Where the one-line retry notice goes (default: `process.stderr`). */
  log?: (line: string) => void;
}

export interface StdioCallOutcome<T> {
  /** Parsed payload of the tool's text content (JSON when it parses). */
  result: T;
  /** 0 when the first attempt worked; 1 when a fresh subprocess answered. */
  retries: number;
  attempts: number;
  /** pid that produced the result (fresh pid when `retries === 1`). */
  pid: number | null;
  transport: "stdio";
  /** True when the MCP server flagged the tool result as an error. */
  isError: boolean;
}

const DEFAULT_CALL_TIMEOUT_MS = 30_000;
const DEFAULT_CONNECT_TIMEOUT_MS = 20_000;
const DEFAULT_BUDGET_MS = 45_000;

/**
 * Repo-relative default server entry. `bin/duckbrain.js` is committed and
 * resolves the TypeScript sources itself, so this works from `src/` (vitest)
 * and from `dist/` (built package) without a build step.
 */
function defaultArgs(): string[] {
  const binJs = path.resolve(__dirname, "..", "..", "bin", "duckbrain.js");
  if (!fs.existsSync(binJs)) {
    throw new StdioCallError(
      "MCP_STDIO_CALL_FAILED",
      `cannot locate the DuckBrain stdio entry point (looked for ${binJs}) — pass { command, args } explicitly`,
      { tool: "connect", attempts: 0, retries: 0 },
    );
  }
  return [binJs, "stdio"];
}

function childEnv(extra?: Record<string, string | undefined>): Record<string, string> {
  const env: Record<string, string> = { ...getDefaultEnvironment() };
  for (const [name, value] of Object.entries(extra ?? {})) {
    if (value !== undefined) env[name] = value;
  }
  return env;
}

/** Flatten an MCP `tools/call` result into its JSON payload. */
function parseToolResult(raw: unknown): { payload: unknown; isError: boolean } {
  const result = raw as
    | { content?: Array<{ type?: string; text?: string }>; isError?: boolean }
    | undefined;
  const parts = Array.isArray(result?.content) ? result.content : [];
  const text = parts
    .filter((part) => part?.type === "text" && typeof part.text === "string")
    .map((part) => part.text as string)
    .join("");
  let payload: unknown = text;
  if (text.length > 0) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = text;
    }
  }
  return { payload, isError: result?.isError === true };
}

/**
 * One MCP session over a stdio child, with the DB-8 retry policy.
 *
 * Ownership: the session spawns the child, so the session closes it. Callers
 * that keep a session alive across many calls get the drop handling per call;
 * one-shot callers can use `recallOverStdio` instead.
 */
export class StdioSession {
  private client: Client | undefined;
  private transport: StdioClientTransport | undefined;
  private readonly options: StdioSessionOptions;
  private readonly log: (line: string) => void;

  constructor(options: StdioSessionOptions = {}) {
    this.options = options;
    this.log = options.log ?? ((line) => process.stderr.write(`${line}\n`));
  }

  /** pid of the current child, or null when no session is open. */
  get pid(): number | null {
    return this.transport?.pid ?? null;
  }

  /**
   * Spawn a subprocess and complete the MCP handshake. Safe to call again
   * after a drop: the previous child is torn down first.
   */
  async connect(): Promise<number | null> {
    await this.close();

    const command = this.options.command ?? process.execPath;
    const args = this.options.args ?? defaultArgs();
    const transport = new StdioClientTransport({
      command,
      args,
      cwd: this.options.cwd,
      env: childEnv(this.options.env),
      // Keep the child's stderr on OUR stderr: it is MCP logging, not data,
      // and swallowing it turns a refused start into silence.
      stderr: "inherit",
    });
    const client = new Client(
      { name: "duckbrain-stdio-client", version: readVersion() },
      { capabilities: {} },
    );

    try {
      await withTimeout(
        client.connect(transport),
        this.options.connectTimeoutMs ?? DEFAULT_CONNECT_TIMEOUT_MS,
        `${command} ${args.join(" ")} did not complete the MCP handshake`,
        () => transport.close(),
      );
    } catch (error) {
      await transport.close().catch(() => undefined);
      throw error;
    }

    this.client = client;
    this.transport = transport;
    return transport.pid;
  }

  /** Close the session and reap the child. Idempotent. */
  async close(): Promise<void> {
    const transport = this.transport;
    const client = this.client;
    this.transport = undefined;
    this.client = undefined;
    if (client) await client.close().catch(() => undefined);
    if (transport) await transport.close().catch(() => undefined);
  }

  /**
   * Call a READ-ONLY tool with at most one retry on a dropped subprocess.
   *
   * Throws `StdioCallError` when the tool is not on the idempotent allowlist
   * (`MCP_STDIO_NOT_RETRYABLE`), when both attempts fail
   * (`MCP_STDIO_DROPPED`), when the failure is not a drop
   * (`MCP_STDIO_CALL_FAILED`), or when the budget runs out
   * (`MCP_STDIO_BUDGET_EXCEEDED`).
   */
  async callRead<T = unknown>(
    tool: string,
    args: Record<string, unknown> = {},
  ): Promise<StdioCallOutcome<T>> {
    if (!IDEMPOTENT_READ_TOOLS.has(tool)) {
      throw new StdioCallError(
        "MCP_STDIO_NOT_RETRYABLE",
        `'${tool}' is not a replay-safe read (allowed: ${[...IDEMPOTENT_READ_TOOLS].join(", ")}) — a dropped stdio subprocess is reported, never retried, because the call may already have been applied`,
        { tool, attempts: 0, retries: 0 },
      );
    }

    const deadline = Date.now() + (this.options.budgetMs ?? DEFAULT_BUDGET_MS);
    let firstFailure: unknown;

    try {
      return await this.attempt<T>(tool, args, deadline, { attempts: 1, retries: 0 });
    } catch (error) {
      if (!isStdioDropError(error)) {
        throw this.wrap("MCP_STDIO_CALL_FAILED", error, tool, 1, 0);
      }
      firstFailure = error;
      // The child is gone; the old transport can never answer again.
      await this.close();
    }

    if (deadline - Date.now() <= 0) {
      throw this.wrap("MCP_STDIO_BUDGET_EXCEEDED", firstFailure, tool, 1, 0);
    }

    // Exactly one retry, on a FRESH subprocess.
    let freshPid: number | null = null;
    try {
      freshPid = await this.connect();
    } catch (error) {
      throw this.wrap("MCP_STDIO_DROPPED", error, tool, 1, 0, firstFailure);
    }

    const reason = messageOf(firstFailure);
    this.log(
      `[mcp-stdio] ${tool}: stdio subprocess dropped (${reason}) — ` +
        `retrying once with a fresh subprocess (pid ${freshPid ?? "?"})`,
    );
    this.options.onRetry?.({ attempt: 2, pid: freshPid, reason, tool });

    try {
      return await this.attempt<T>(tool, args, deadline, { attempts: 2, retries: 1, pid: freshPid });
    } catch (error) {
      const code = isStdioDropError(error)
        ? "MCP_STDIO_DROPPED"
        : "MCP_STDIO_CALL_FAILED";
      throw this.wrap(code, error, tool, 2, 1, firstFailure);
    }
  }

  /**
   * Call any tool ONCE, with no retry. Use for writes and for anything whose
   * replay would not be safe; the error is surfaced with `retries: 0`.
   */
  async callOnce<T = unknown>(
    tool: string,
    args: Record<string, unknown> = {},
  ): Promise<StdioCallOutcome<T>> {
    const deadline = Date.now() + (this.options.budgetMs ?? DEFAULT_BUDGET_MS);
    try {
      return await this.attempt<T>(tool, args, deadline, { attempts: 1, retries: 0 });
    } catch (error) {
      const code = isStdioDropError(error)
        ? "MCP_STDIO_NOT_RETRYABLE"
        : "MCP_STDIO_CALL_FAILED";
      throw this.wrap(code, error, tool, 1, 0);
    }
  }

  private async attempt<T>(
    tool: string,
    args: Record<string, unknown>,
    deadline: number,
    progress: { attempts: number; retries: number; pid?: number | null },
  ): Promise<StdioCallOutcome<T>> {
    if (!this.client || !this.transport) {
      await this.connect();
    }
    const client = this.client!;
    const pid = this.transport?.pid ?? null;

    const remaining = deadline - Date.now();
    if (remaining <= 0) {
      throw new StdioCallError(
        "MCP_STDIO_BUDGET_EXCEEDED",
        `${tool}: budget exhausted before the call could be issued (attempt ${progress.attempts})`,
        { tool, attempts: progress.attempts, retries: progress.retries, pid },
      );
    }

    const timeout = Math.min(
      this.options.callTimeoutMs ?? DEFAULT_CALL_TIMEOUT_MS,
      remaining,
    );

    const raw = await client.callTool({ name: tool, arguments: args }, undefined, {
      timeout,
    });
    const { payload, isError } = parseToolResult(raw);

    return {
      result: payload as T,
      retries: progress.retries,
      attempts: progress.attempts,
      pid: progress.pid ?? pid,
      transport: "stdio",
      isError,
    };
  }

  private wrap(
    code: StdioCallFailureCode,
    error: unknown,
    tool: string,
    attempts: number,
    retries: number,
    firstFailure?: unknown,
  ): StdioCallError {
    const retryNote =
      retries === 0
        ? "no retry was made"
        : "one retry on a fresh subprocess also failed";

    let message: string;
    if (code === "MCP_STDIO_BUDGET_EXCEEDED") {
      message = `${tool}: stdio call exceeded the caller's budget (${retryNote}): ${messageOf(error)}`;
    } else if (code === "MCP_STDIO_DROPPED") {
      const first = firstFailure !== undefined ? `first attempt: ${messageOf(firstFailure)}; ` : "";
      message = `${tool}: stdio subprocess dropped — ${retryNote}. ${first}retry: ${messageOf(error)}`;
    } else {
      message = `${tool}: stdio call failed (${retryNote}): ${messageOf(error)}`;
    }

    return new StdioCallError(code, message, {
      tool,
      attempts,
      retries,
      pid: this.transport?.pid ?? null,
      cause: error,
    });
  }
}

/**
 * The product surface DB-8 asks for: run one `recall` over a stdio child,
 * recovering from a dropped subprocess with exactly one retry.
 *
 * Returns the recall payload plus the transport facts (`retries`, `attempts`,
 * `pid`) so a caller can log "this answer cost one reconnect" instead of
 * hiding it.
 */
export async function recallOverStdio(
  input: Record<string, unknown> = {},
  options: StdioSessionOptions = {},
): Promise<StdioCallOutcome<unknown>> {
  const session = new StdioSession(options);
  try {
    await session.connect();
    return await session.callRead("recall", input);
  } finally {
    await session.close();
  }
}

/** Resolve after `ms` or reject with a named timeout; closes `onTimeout`. */
async function withTimeout<T>(
  promise: Promise<T>,
  ms: number,
  label: string,
  onTimeout?: () => void | Promise<void>,
): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      void onTimeout?.();
      reject(new Error(`${label} within ${ms}ms`));
    }, ms);
    // Do not hold the event loop open for a pending connect timeout.
    timer.unref?.();
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
