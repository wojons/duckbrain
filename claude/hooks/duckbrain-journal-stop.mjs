#!/usr/bin/env node
/**
 * DB-3: opt-in Claude Code Stop hook that journals session decisions.
 *
 * Disabled unless config.journal is true or DUCKBRAIN_HOOK_JOURNAL parses as
 * true. When enabled it records up to five deterministic, redacted
 * decision/finding/open-item rows through POST /api/memories, skipping keys
 * that already exist. It never prints to stdout and always exits 0.
 */
import path from "node:path";
import { resolveConfig } from "../lib/config.mjs";
import { readStdinJson } from "../lib/io.mjs";
import { journalTranscript, readTranscriptTail } from "../lib/journal.mjs";

function sessionIdFrom(input) {
  if (input && typeof input.session_id === "string" && input.session_id.trim()) {
    return input.session_id.trim();
  }
  if (input && typeof input.transcript_path === "string") {
    return path.basename(input.transcript_path, path.extname(input.transcript_path));
  }
  return "unknown";
}

async function main() {
  const input = await readStdinJson();
  // Claude sets stop_hook_active when a Stop hook already continues the
  // conversation. Journal only once per real stop, never in a feedback loop.
  if (!input || input.stop_hook_active === true) return;

  const config = resolveConfig({
    env: process.env,
    cwd: input.cwd || process.cwd(),
  });
  if (!config.journal) return;
  if (typeof input.transcript_path !== "string" || !input.transcript_path) {
    return;
  }

  const transcriptText = await readTranscriptTail(input.transcript_path);
  const result = await journalTranscript({
    transcriptText,
    sessionId: sessionIdFrom(input),
    namespace: config.namespace,
    baseUrl: config.baseUrl,
    apiKey: config.apiKey,
    timeoutMs: config.timeoutMs,
  });

  if (config.debug) {
    process.stderr.write(`duckbrain journal: ${JSON.stringify(result)}\n`);
  }
}

main()
  .catch((error) => {
    if (process.env.DUCKBRAIN_HOOK_DEBUG === "1") {
      const message = error instanceof Error ? error.message : String(error);
      process.stderr.write(`duckbrain journal: ${message}\n`);
    }
  })
  .finally(() => {
    // Hook output is context; a failed memory write must not alter the turn.
    process.exit(0);
  });
