#!/usr/bin/env node
/**
 * DB-3: Claude Code SessionStart hook.
 *
 * Emits a bounded DuckBrain snapshot (today's recent keys + top keyword hits)
 * as plain stdout, which Claude Code adds to session context. Every failure
 * path is silent and exits 0: a memory daemon outage must never block an agent
 * start.
 *
 * Configuration comes from the environment / plugin userConfig / config.json;
 * the API key is read only from DUCKBRAIN_API_KEY (or DUCKBRAIN_TOKEN fallback).
 */
import { resolveConfig } from "../lib/config.mjs";
import { fetchSessionSnapshot } from "../lib/http.mjs";
import { readStdinJson, writeStdout } from "../lib/io.mjs";

async function main() {
  const input = await readStdinJson();
  const config = resolveConfig({
    env: process.env,
    cwd: input?.cwd || process.cwd(),
  });
  const snapshot = await fetchSessionSnapshot(config);
  if (snapshot) {
    await writeStdout(snapshot.endsWith("\n") ? snapshot : `${snapshot}\n`);
  }
}

main()
  .catch((error) => {
    if (process.env.DUCKBRAIN_HOOK_DEBUG === "1") {
      const message = error instanceof Error ? error.message : String(error);
      process.stderr.write(`duckbrain session-start: ${message}\n`);
    }
  })
  .finally(() => {
    // Explicit zero: Claude Code must treat every degraded path as success.
    process.exit(0);
  });
