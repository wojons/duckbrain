/**
 * DB-3: shared configuration for the Claude Code memory hooks.
 *
 * The hooks are shipped twice: as a Claude Code plugin (`.claude-plugin` +
 * `hooks/hooks.json`) and as a settings installer for users who do not use the
 * plugin marketplace. Both forms resolve configuration through this ONE module
 * so precedence can never drift between them.
 *
 * Credentials are deliberately NOT a configuration field. The only accepted
 * source is the process environment (`DUCKBRAIN_API_KEY`, with the older
 * example-client spelling `DUCKBRAIN_TOKEN` as a fallback), so a copied plugin
 * directory or a checked-in settings file can never carry a live key.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));

/** Root of the plugin (the `claude/` directory in the repo, or the install dir). */
export const PLUGIN_ROOT = path.resolve(MODULE_DIR, "..");

/** Default per-hook config file written by `claude/install.mjs`. */
export const DEFAULT_CONFIG_PATH = path.join(PLUGIN_ROOT, "config.json");

export const DEFAULT_BASE_URL = "http://127.0.0.1:3000";
export const DEFAULT_NAMESPACE = "default";
export const DEFAULT_TIMEOUT_MS = 1500;
export const MIN_TIMEOUT_MS = 100;
export const MAX_TIMEOUT_MS = 5000;
export const DEFAULT_MAX_CHARS = 6000;
/** Claude Code caps hook stdout at 10,000 chars; leave room for the trailing newline. */
export const MAX_OUTPUT_CHARS = 9500;
export const MAX_RECENT = 8;
export const MAX_HITS = 5;
export const MAX_KEYWORDS = 3;

function firstNonEmpty(...values) {
  for (const value of values) {
    if (value === undefined || value === null) continue;
    const text = String(value).trim();
    if (text !== "") return text;
  }
  return "";
}

function clampInt(value, min, max, fallback) {
  const parsed = Number.parseInt(String(value ?? ""), 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

/** Parse the boolean spellings used by env vars, plugin options, and JSON config. */
export function parseBoolean(value, fallback = false) {
  if (value === undefined || value === null) return fallback;
  if (typeof value === "boolean") return value;
  const text = String(value).trim().toLowerCase();
  if (text === "") return fallback;
  if (["1", "true", "yes", "on"].includes(text)) return true;
  if (["0", "false", "no", "off"].includes(text)) return false;
  return fallback;
}

function readConfigFile(env) {
  const file = firstNonEmpty(env.DUCKBRAIN_HOOK_CONFIG, DEFAULT_CONFIG_PATH);
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed;
    }
  } catch {
    // A missing, unreadable, or malformed config is not an agent-start
    // failure: the hook falls back to env + defaults and stays silent.
  }
  return {};
}

function splitKeywords(value) {
  if (value === undefined || value === null) return [];
  const source = Array.isArray(value) ? value.join(",") : String(value);
  const out = [];
  const seen = new Set();
  for (const raw of source.split(",")) {
    const keyword = raw.trim();
    if (!keyword) continue;
    const fingerprint = keyword.toLowerCase();
    if (seen.has(fingerprint)) continue;
    seen.add(fingerprint);
    out.push(keyword);
    if (out.length >= MAX_KEYWORDS) break;
  }
  return out;
}

function stripTrailingSlashes(url) {
  return String(url).replace(/\/+$/, "");
}

/**
 * Resolve one hook configuration.
 *
 * Precedence for each field: hook-specific env (DUCKBRAIN_HOOK_*) →
 * Claude plugin userConfig env (CLAUDE_PLUGIN_OPTION_*) → the conventional
 * daemon env (DUCKBRAIN_URL / DUCKBRAIN_NAMESPACE) → config.json → default.
 *
 * `config.apiKey` and friends are intentionally ignored; see the module
 * docblock. The install script writes only url/namespace/keywords/journal.
 */
export function resolveConfig({ env = process.env, cwd = process.cwd() } = {}) {
  const config = readConfigFile(env);

  const baseUrl = stripTrailingSlashes(
    firstNonEmpty(
      env.DUCKBRAIN_HOOK_URL,
      env.CLAUDE_PLUGIN_OPTION_URL,
      env.DUCKBRAIN_URL,
      config.url,
      DEFAULT_BASE_URL,
    ),
  );

  const namespace = firstNonEmpty(
    env.DUCKBRAIN_HOOK_NAMESPACE,
    env.CLAUDE_PLUGIN_OPTION_NAMESPACE,
    env.DUCKBRAIN_NAMESPACE,
    config.namespace,
    DEFAULT_NAMESPACE,
  );

  const configuredKeywords = splitKeywords(
    firstNonEmpty(
      env.DUCKBRAIN_HOOK_KEYWORDS,
      env.CLAUDE_PLUGIN_OPTION_KEYWORDS,
      config.keywords,
    ),
  );
  const derivedProject =
    cwd && path.basename(path.resolve(cwd)) !== path.sep
      ? path.basename(path.resolve(cwd))
      : "";
  const keywords =
    configuredKeywords.length > 0
      ? configuredKeywords
      : splitKeywords([derivedProject, namespace].filter(Boolean).join(","));

  // DB-GAP-031: writes are stamped by the authenticated principal. Reads still
  // need the bearer-equivalent X-API-Key when the daemon was started with
  // --auth=apikey, and the plugin never persists it.
  const apiKey = firstNonEmpty(env.DUCKBRAIN_API_KEY, env.DUCKBRAIN_TOKEN);

  const timeoutRaw = firstNonEmpty(
    env.DUCKBRAIN_HOOK_TIMEOUT_MS,
    env.CLAUDE_PLUGIN_OPTION_TIMEOUT_MS,
    config.timeoutMs,
  );
  const timeoutMs = clampInt(
    timeoutRaw,
    MIN_TIMEOUT_MS,
    MAX_TIMEOUT_MS,
    DEFAULT_TIMEOUT_MS,
  );

  const maxChars = clampInt(
    firstNonEmpty(
      env.DUCKBRAIN_HOOK_MAX_CHARS,
      env.CLAUDE_PLUGIN_OPTION_MAX_CHARS,
      config.maxChars,
    ),
    500,
    MAX_OUTPUT_CHARS,
    DEFAULT_MAX_CHARS,
  );

  const journalExplicit = firstNonEmpty(
    env.DUCKBRAIN_HOOK_JOURNAL,
    env.CLAUDE_PLUGIN_OPTION_JOURNAL,
  );
  const journal =
    journalExplicit !== ""
      ? parseBoolean(journalExplicit, false)
      : parseBoolean(config.journal, false);

  return {
    baseUrl,
    namespace,
    keywords,
    apiKey,
    timeoutMs,
    maxChars,
    journal,
    debug: parseBoolean(
      firstNonEmpty(env.DUCKBRAIN_HOOK_DEBUG, config.debug),
      false,
    ),
    configPath: firstNonEmpty(env.DUCKBRAIN_HOOK_CONFIG, DEFAULT_CONFIG_PATH),
  };
}
