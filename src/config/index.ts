/**
 * DuckBrain Configuration Management
 *
 * Manages configuration file with Zod validation.
 * Stores user preferences, namespace mappings, and git settings.
 */

import fs from "fs";
import path from "path";
import { z } from "zod";

/**
 * SUPA-1: per-namespace write durability modes.
 *
 * - `buffered` — `fs.appendFileSync` page-cache write, no barrier before the
 *   ack. Process-kill safe (the page cache survives the process); OS crash /
 *   power loss has an unbounded loss window, and git is debounced
 *   (`gitBatching.maxSeconds`, default 30s).
 * - `fsync` — `fdatasync` on the JSONL file plus `fsync` on the containing
 *   directory (when a file/dir was created) BEFORE the 2xx. RPO = 0 for acked
 *   writes on a single node.
 * - `direct` — `O_SYNC` synchronous I/O (page cache not bypassed) over SUPA-2
 *   block-framed records, with the same fsync-before-ack commit protocol.
 *
 * Defined here (not in `src/storage/durability.ts`) so the storage layer can
 * consult it without a module cycle; durability.ts re-exports the type.
 */
export const WriteModeSchema = z.enum(["buffered", "fsync", "direct"]);

export type WriteMode = z.infer<typeof WriteModeSchema>;

/**
 * SUPA-1 durability config block (`duckbrain.config.json`).
 */
export const DurabilityBlockSchema = z.object({
  /** Mode for namespaces without an explicit override */
  defaultMode: WriteModeSchema.default("buffered"),
  /** Per-namespace mode overrides (namespace name -> mode) */
  overrides: z.record(z.string(), WriteModeSchema).default({}),
});

export type DurabilityBlock = z.infer<typeof DurabilityBlockSchema>;

/**
 * MCP-CUSTOM-RUNTIME-001: integrator-declared custom tools, exposed as
 * first-class MCP tools (tools/list + tools/call, no wrapper).
 *
 * Declarations are versioned contracts (`src/mcp/custom-runtime.ts`
 * validates every field and resolves every module reference at startup).
 * Disabled by default: the surface only exists when an operator opts in,
 * and a tool runs ONLY inside the sandboxed runtime (worker thread +
 * vm/WASM isolation, no host capabilities) — see docs/api/custom-tools.md
 * for the trust boundary.
 */
export const CustomToolsBlockSchema = z.object({
  /** Master switch — no custom tool exists while false. */
  enabled: z.boolean().default(false),
  /** Wall-clock execution budget per call (ms). */
  timeoutMs: z.number().int().positive().default(5_000),
  /** Sandbox thread V8 heap ceiling (MB). */
  maxHeapMb: z.number().int().positive().default(64),
  /** The tool declarations themselves (validated individually by the
   *  manager so one bad entry never disables the others). */
  tools: z.array(z.record(z.string(), z.unknown())).default([]),
});

export type CustomToolsBlock = z.infer<typeof CustomToolsBlockSchema>;

/**
 * DB-5 declared-schema adoption knob (`duckbrain.config.json`).
 *
 * `cutoff` is an ISO-8601 timestamp. UNSET (the default) = zero behavior
 * change. When set, writes to tables that are still NOT declared in the
 * namespace's `schema.json` AFTER the cutoff instant are refused with 403
 * SCHEMA_ADOPTION_CUTOFF — the owner's "declared-schema migration is over"
 * deadline. Declared tables are unaffected. Runtime env override:
 * DUCKBRAIN_SCHEMA_ADOPTION_CUTOFF (same conventions as
 * DUCKBRAIN_NAMESPACES_PATH — runtime-only, never persisted).
 */
export const SchemaAdoptionBlockSchema = z
  .object({
    cutoff: z
      .string()
      .refine(
        (value) => !Number.isNaN(Date.parse(value)),
        "must be an ISO-8601 timestamp (e.g. 2026-12-31T00:00:00.000Z)",
      )
      .optional(),
  })
  .default({});

/**
 * Configuration schema
 */
export const DuckBrainConfigSchema = z.object({
  /** Default namespace for operations */
  defaultNamespace: z.string().default("default"),

  /** Author email for attributing memories (GIT-IDENTITY-001: no synthetic
   *  default — a config file that omits it falls back to the git identity
   *  chain resolved in src/git/identity.ts, never a fabricated author) */
  authorEmail: z.string().email().optional(),

  /** Path to namespaces directory */
  namespacesPath: z.string().default("./namespaces"),

  /** Git commit batching settings */
  gitBatching: z
    .object({
      /** Max lines before forcing commit */
      maxLines: z.number().default(100),
      /** Max seconds before forcing commit */
      maxSeconds: z.number().default(30),
      /** Enable/disable background worker */
      enabled: z.boolean().default(true),
    })
    .default({ maxLines: 100, maxSeconds: 30, enabled: true }),

  /** Storage settings */
  storage: z
    .object({
      /** Chunk size in lines */
      maxLinesPerChunk: z.number().default(1000),
      /** Max chunk size in bytes */
      maxBytesPerChunk: z.number().default(1024 * 1024),
    })
    .default({ maxLinesPerChunk: 1000, maxBytesPerChunk: 1024 * 1024 }),

  /** SUPA-1 write durability modes (per-namespace, default buffered) */
  durability: DurabilityBlockSchema.default({
    defaultMode: "buffered",
    overrides: {},
  }),

  /** MCP-CUSTOM-RUNTIME-001 sandboxed custom JS/WASM tools (disabled by
   *  default; see docs/api/custom-tools.md) */
  customTools: CustomToolsBlockSchema.default({
    enabled: false,
    timeoutMs: 5_000,
    maxHeapMb: 64,
    tools: [],
  }),

  /** DB-5 declared-schema adoption (unset cutoff = zero behavior change) */
  schemaAdoption: SchemaAdoptionBlockSchema.default({}),

  /**
   * NAMESPACE-AUTOCREATE-001: namespace-creation policy for WRITES.
   * `autoCreate: true` (default) preserves the legacy behavior — a write to
   * a non-existent namespace creates its directory (mkdir -p + git init) and
   * succeeds. `autoCreate: false` (strict mode) makes such a write fail with
   * NAMESPACE_NOT_FOUND instead, so a typo'd ?namespace= can never silently
   * scatter memories into a directory nobody meant to create. Reads (recall,
   * search, list_keys) are unaffected — they never created namespaces.
   */
  namespaces: z
    .object({
      autoCreate: z.boolean().default(true),
    })
    .default({ autoCreate: true }),

  /** SUPA-2 per-namespace fan-in queue bounds */
  serialization: z
    .object({
      maxPendingRows: z.number().int().positive().default(10_000),
      maxPendingBytes: z
        .number()
        .int()
        .positive()
        .default(32 * 1024 * 1024),
    })
    .default({
      maxPendingRows: 10_000,
      maxPendingBytes: 32 * 1024 * 1024,
    }),

  /**
   * DB-SUPA-5 committed append-log change feed (SSE).
   *
   * Every bound here is a specified behaviour, not a tuning knob: exceeding a
   * queue bound is `duckbrain.overflow.v1` on that one subscriber, exceeding
   * the replay/retention bound is `410 CHANGE_CURSOR_GONE` with a full-resync
   * instruction — never unbounded memory growth.
   */
  realtime: z
    .object({
      /** Master switch for the /api/ns/:ns/changes route */
      enabled: z.boolean().default(true),
      /** HEAD observation interval per subscribed namespace (ms) */
      pollIntervalMs: z.number().int().positive().default(1000),
      /** Comment heartbeat interval (ms) */
      heartbeatMs: z.number().int().positive().default(15_000),
      /** Maximum concurrent subscribers per process */
      maxSubscribers: z.number().int().positive().default(100),
      /** Per-subscriber queued event bound */
      maxQueueEvents: z.number().int().positive().default(256),
      /** Per-subscriber queued payload byte bound */
      maxQueueBytes: z
        .number()
        .int()
        .positive()
        .default(1024 * 1024),
      /** Maximum committed events replayed for one resuming cursor */
      maxReplayEvents: z.number().int().positive().default(10_000),
      /** Maximum first-parent commits retained for cursor resolution */
      maxReplayCommits: z.number().int().positive().default(10_000),
      /** Maximum age (days) of a commit a cursor may still reference */
      retentionDays: z.number().positive().default(7),
    })
    .default({
      enabled: true,
      pollIntervalMs: 1000,
      heartbeatMs: 15_000,
      maxSubscribers: 100,
      maxQueueEvents: 256,
      maxQueueBytes: 1024 * 1024,
      maxReplayEvents: 10_000,
      maxReplayCommits: 10_000,
      retentionDays: 7,
    }),

  /**
   * DB-SUPA-6 declared DDL.
   *
   * `inferenceCompat` bounds the `read_json_auto` compatibility window: the
   * window is open until BOTH `minMinorReleases` minor releases have shipped
   * since `shippedAt` AND `graceDays` have passed (spec: "two minor releases
   * or 90 days after DB-SUPA-6 ships, whichever is later"). Generic declared
   * reads never infer; inference exists only inside create-table with
   * `inferFrom`, and only while this window is open.
   */
  ddl: z
    .object({
      inferenceCompat: z
        .object({
          /** The release date DB-SUPA-6 shipped (window clock start). */
          shippedAt: z.string().default("2026-09-17T00:00:00.000Z"),
          /** Days after `shippedAt` the window stays open. */
          graceDays: z.number().positive().default(90),
          /** Minor releases required before the window may close. */
          minMinorReleases: z.number().int().positive().default(2),
          /** Minor releases actually shipped since `shippedAt`. */
          minorReleasesShipped: z.number().int().min(0).default(0),
        })
        .default({
          shippedAt: "2026-09-17T00:00:00.000Z",
          graceDays: 90,
          minMinorReleases: 2,
          minorReleasesShipped: 0,
        }),
    })
    .default({
      inferenceCompat: {
        shippedAt: "2026-09-17T00:00:00.000Z",
        graceDays: 90,
        minMinorReleases: 2,
        minorReleasesShipped: 0,
      },
    }),

  /** Squash/compaction settings */
  squash: z
    .object({
      /** Compact partitions older than N days */
      maxAgeDays: z.number().default(30),
      /** Only compact if partition has > N records */
      thresholdRecords: z.number().default(1000),
      /** Enable background compaction */
      autoCompact: z.boolean().default(false),
      /** Rewrite git history during compaction */
      squashGitHistory: z.boolean().default(true),
      /** Parquet compression level (1-9) */
      compressionLevel: z.number().min(1).max(9).default(6),
    })
    .default({
      maxAgeDays: 30,
      thresholdRecords: 1000,
      autoCompact: false,
      squashGitHistory: true,
      compressionLevel: 6,
    }),

  /** Namespace mappings (alias -> path) */
  namespaceMappings: z.record(z.string(), z.string()).default({}),

  /** Embedding store settings (vectors are NEVER stored in git) */
  embedding: z
    .object({
      /** Provider id: lmstudio | ollama | openai | auto | none (default: auto; none disables embeddings and keeps /health green for keyword-only deployments) */
      provider: z.string().default("auto"),
      /** Model name passed to the provider */
      model: z.string().default("text-embedding-qwen3-embedding-0.6b"),
      /** Provider base URL override (e.g. http://localhost:1234/v1) */
      baseUrl: z.string().optional(),
      /** API key for remote providers (env DUCKBRAIN_EMBEDDING_API_KEY preferred) */
      apiKey: z.string().optional(),
      /** Vector dimensions (default 384) */
      dimensions: z.number().default(384),
      /** Cache directory inside the namespace (default .embeddings, gitignored) */
      cacheDir: z.string().default(".embeddings"),
      /** Concurrent embedding requests during rebuild (default 4) */
      concurrency: z.number().default(4),
    })
    .default({
      provider: "auto",
      model: "text-embedding-qwen3-embedding-0.6b",
      dimensions: 384,
      cacheDir: ".embeddings",
      concurrency: 4,
    }),

  /** Native S3 sync/query settings (DISABLED by default — see docs/s3-native.md) */
  s3: z
    .object({
      /** Master switch — all S3 features inert while false */
      enabled: z.boolean().default(false),
      /** S3-compatible endpoint URL; omit for real AWS S3 */
      endpoint: z.string().url().optional(),
      /** AWS region (ignored by most S3-compatible providers) */
      region: z.string().default("us-east-1"),
      /** Bucket name (required when enabled) */
      bucket: z.string().default("duckbrain"),
      /** Top-level key prefix under the bucket */
      prefix: z.string().default("duckbrain"),
      /** ~/.aws/credentials profile name (optional; env AWS_PROFILE also honored) */
      profile: z.string().optional(),
      /** Path-style addressing — required by Hetzner/MinIO-style endpoints */
      forcePathStyle: z.boolean().default(true),
      /** Push namespace deltas after each autocommit batch flush */
      pushOnCommit: z.boolean().default(false),
      /** Reserved: periodic sync interval for a future daemon loop */
      intervalSec: z.number().default(300),
      /**
       * S3-DR-HISTORY-001: bucket-root prefix of the git-history bundle layer
       * (`<gitHistoryPrefix>/<ns>/refs/heads/<branch>/<sha>.bundle`), read by
       * `s3 sync <ns> pull --with-history`. Mirrors src/s3/config.ts.
       */
      gitHistoryPrefix: z.string().default("current/git"),
    })
    .default({
      enabled: false,
      region: "us-east-1",
      bucket: "duckbrain",
      prefix: "duckbrain",
      forcePathStyle: true,
      pushOnCommit: false,
      intervalSec: 300,
      gitHistoryPrefix: "current/git",
    }),
});

export type DuckBrainConfig = z.infer<typeof DuckBrainConfigSchema>;

/**
 * Default configuration file name
 */
export const CONFIG_FILENAME = "duckbrain.config.json";

/**
 * Get config file path
 *
 * DUCKBRAIN_CONFIG_PATH (GAP-022) redirects the config FILE location for
 * BOTH reads and writes — the same env-only pattern as
 * DUCKBRAIN_NAMESPACES_PATH (BUG-037): set only at runtime, never persisted
 * into the file, unset in production = the file in configDir is
 * authoritative. The test suite uses it to keep vitest's updateConfig()
 * writes out of the tracked duckbrain.config.json at the repo root
 * (DOGFOOD-004 parallel-write race observed tick #370).
 *
 * @param configDir - Directory containing config file
 * @returns Full path to config file
 */
function getConfigPath(configDir: string): string {
  const override = process.env.DUCKBRAIN_CONFIG_PATH;
  if (override) {
    return override;
  }
  return path.join(configDir, CONFIG_FILENAME);
}

/**
 * DB-GAP-065: identity stamp of the on-disk config FILE.
 *
 * A read-side operation (e.g. `namespaces prune`) captures this before it
 * computes a new mapping set, then hands it to `updateConfig` as
 * `expectedStamp`. If the file's mtime/size no longer match, another writer
 * landed between our read and our write and the update aborts instead of
 * silently clobbering their change. `null` means "no config file existed".
 */
export interface ConfigFileStamp {
  mtimeMs: number;
  size: number;
}

/**
 * Stat the effective config file (honors DUCKBRAIN_CONFIG_PATH). Returns
 * `null` when the file does not exist yet — a valid stamp, distinct from
 * "no guard requested" (which is `expectedStamp: undefined`).
 */
export function statConfigFile(configDir: string = "."): ConfigFileStamp | null {
  const configPath = getConfigPath(configDir);
  if (!fs.existsSync(configPath)) {
    return null;
  }
  const stat = fs.statSync(configPath);
  return { mtimeMs: stat.mtimeMs, size: stat.size };
}

/**
 * QA-DUCKBRAIN-021: failure classes for the config FILE itself.
 *
 * - `unreadable` — the file exists but cannot be read (permissions, I/O).
 * - `malformed-json` — the file's bytes are not valid JSON (truncated write,
 *   hand-edit typo, merge marker, empty file).
 * - `schema-invalid` — valid JSON that violates `DuckBrainConfigSchema`.
 */
export type ConfigFileErrorReason =
  | "unreadable"
  | "malformed-json"
  | "schema-invalid";

/** Collapse whitespace so the message is always a single stderr line. */
function singleLine(text: string): string {
  return text.replace(/\s*\r?\n\s*/g, " ").trim();
}

/** Turn an unknown thrown value into a short, single-line detail string. */
function detailOf(error: unknown): string {
  if (error instanceof Error) return singleLine(error.message);
  return singleLine(String(error));
}

/**
 * QA-DUCKBRAIN-021: a corrupt or schema-invalid `duckbrain.config.json` is a
 * FATAL configuration failure, not a warning.
 *
 * Before this type existed, `readFileConfig` swallowed parse/validation errors
 * and returned `DuckBrainConfigSchema.parse({})` — schema DEFAULTS. Because
 * `namespacesPath` has a default, that silently retargeted every read at the
 * default store root: `duckbrain recall <key>` printed "No memories found"
 * with exit 0 while the record sat in the configured store, and an HTTP daemon
 * booted on a malformed config answered /health ok while serving a different
 * root. Absence of the file is NOT corruption and still yields defaults.
 *
 * Carries the offending `configPath` and, for schema errors, the offending
 * `fields` (dotted paths) so callers can print one actionable line.
 */
export class ConfigFileError extends Error {
  /** Absolute-or-as-given path of the offending config file. */
  readonly configPath: string;
  /** Which class of failure occurred. */
  readonly reason: ConfigFileErrorReason;
  /** Offending fields (dotted paths); empty for unreadable/malformed JSON. */
  readonly fields: string[];

  constructor(
    configPath: string,
    reason: ConfigFileErrorReason,
    detail: string,
    fields: string[] = [],
  ) {
    const fieldPart = fields.length > 0 ? ` (field: ${fields.join(", ")})` : "";
    super(
      singleLine(
        `Invalid DuckBrain config at ${configPath}: ${detail}${fieldPart}. ` +
          `Refusing to fall back to defaults — fix or remove the file.`,
      ),
    );
    this.name = "ConfigFileError";
    this.configPath = configPath;
    this.reason = reason;
    this.fields = fields;
  }
}

/** Dotted field paths + messages from a zod failure, e.g. `namespacesPath`. */
function zodIssues(error: z.ZodError): { fields: string[]; detail: string } {
  const issues = error.issues ?? [];
  const fields = issues.map((issue) =>
    issue.path.length > 0 ? issue.path.join(".") : "<root>",
  );
  const detail = issues
    .map((issue) => {
      const where = issue.path.length > 0 ? `${issue.path.join(".")}: ` : "";
      return `${where}${issue.message}`;
    })
    .join("; ");
  return {
    fields: Array.from(new Set(fields)),
    detail: detail || "schema validation failed",
  };
}

/**
 * Read and validate the config FILE without applying env overrides.
 *
 * Returns the schema-parsed config exactly as it lives on disk. A MISSING file
 * legitimately means "defaults" (a fresh clone carries no instance config).
 * A file that exists but cannot be read, cannot be parsed, or fails schema
 * validation throws `ConfigFileError` — never a silent fallback to defaults
 * (QA-DUCKBRAIN-021): a defaulted `namespacesPath` selects a DIFFERENT store
 * root, which turns corruption into wrong answers with a zero exit code.
 *
 * This is the authoritative on-disk state — updateConfig() merges against
 * THIS, not the env-overridden getConfig(), so env-only fields
 * (DUCKBRAIN_NAMESPACES_PATH) never leak into the file. (GAP-007)
 *
 * @param configDir - Directory containing config file
 * @returns Validated config from file (no env overrides applied)
 * @throws {ConfigFileError} when the file exists but is unreadable/malformed/invalid
 */
function readFileConfig(configDir: string): DuckBrainConfig {
  const configPath = getConfigPath(configDir);

  if (!fs.existsSync(configPath)) {
    return DuckBrainConfigSchema.parse({});
  }

  let text: string;
  try {
    text = fs.readFileSync(configPath, "utf-8");
  } catch (error) {
    // A file that vanished between the existsSync and the read is legitimate
    // absence, not corruption — keep the documented defaults path.
    if ((error as NodeJS.ErrnoException)?.code === "ENOENT") {
      return DuckBrainConfigSchema.parse({});
    }
    throw new ConfigFileError(
      configPath,
      "unreadable",
      `cannot read file (${detailOf(error)})`,
    );
  }

  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    throw new ConfigFileError(
      configPath,
      "malformed-json",
      `malformed JSON (${detailOf(error)})`,
    );
  }

  // SUPA-1: an invalid durability block is a durability-contract violation, not
  // a cosmetic config typo — a namespace silently falling back to buffered
  // would mean acked writes are not durable while the operator believes they
  // are. Fail loudly (zod error) instead of taking the generic
  // warn-and-use-defaults path below. Every other field keeps its historical
  // lenient behavior.
  assertDurabilityBlockValid(raw);

  try {
    return DuckBrainConfigSchema.parse(raw);
  } catch (error) {
    if (error instanceof z.ZodError) {
      const { fields, detail } = zodIssues(error);
      throw new ConfigFileError(
        configPath,
        "schema-invalid",
        `schema validation failed — ${detail}`,
        fields,
      );
    }
    throw new ConfigFileError(
      configPath,
      "malformed-json",
      `could not interpret file contents (${detailOf(error)})`,
    );
  }
}

/**
 * SUPA-1: validate a raw config object's `durability` block, throwing the zod
 * error when it is present and invalid (unknown mode string, wrong types).
 *
 * Missing block = schema defaults (buffered). Present-but-invalid = load
 * failure. This is the ONLY block that fails load loudly; see readFileConfig.
 */
export function assertDurabilityBlockValid(raw: unknown): void {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    return;
  }
  const block = (raw as Record<string, unknown>).durability;
  if (block === undefined || block === null) {
    return;
  }
  // Throws z.ZodError on an unknown mode, a wrong type (non-object block), or
  // an invalid override value — never a silent fallback to buffered.
  DurabilityBlockSchema.parse(block);
}

/**
 * Get or create configuration
 *
 * @param configDir - Directory for config file (defaults to current dir)
 * @returns Configuration object (with env overrides applied)
 */
export function getConfig(configDir: string = "."): DuckBrainConfig {
  return applyEnvOverrides(readFileConfig(configDir));
}

/**
 * GAP-062: maximum number of directory levels walked upward when searching
 * for the duckbrain root. Same bound as `resolveProjectRoot`'s walk in
 * src/mcp/tools/server.ts.
 */
const ROOT_WALK_MAX_LEVELS = 8;

/**
 * Inputs for root resolution. Every signal is injectable so the walk can be
 * tested without touching process global state.
 */
export interface DuckbrainRootInputs {
  /** Environment (defaults to `process.env`) */
  env?: NodeJS.ProcessEnv;
  /** Directory of the running module (defaults to this file's directory) */
  moduleDir?: string;
  /** Entry script the process was started with (defaults to `process.argv[1]`) */
  entryPath?: string | null;
  /** Caller working directory (defaults to `process.cwd()`) */
  cwd?: string;
}

/** First ancestor of `startDir` (inclusive) that holds a duckbrain config file. */
function findConfigRootUpward(startDir: string): string | null {
  let dir = path.resolve(startDir);
  for (let level = 0; level <= ROOT_WALK_MAX_LEVELS; level++) {
    if (fs.existsSync(path.join(dir, CONFIG_FILENAME))) {
      return dir;
    }
    const parent = path.dirname(dir);
    if (parent === dir) break; // reached the filesystem root
    dir = parent;
  }
  return null;
}

/** First ancestor of `startDir` (inclusive) that is the duckbrain package. */
function findPackageRootUpward(startDir: string): string | null {
  let dir = path.resolve(startDir);
  for (let level = 0; level <= ROOT_WALK_MAX_LEVELS; level++) {
    try {
      const pkgPath = path.join(dir, "package.json");
      if (fs.existsSync(pkgPath)) {
        const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf-8")) as {
          name?: unknown;
        };
        if (pkg?.name === "duckbrain") return dir;
      }
    } catch {
      // Unreadable or malformed package.json — keep walking.
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return null;
}

/**
 * GAP-062: resolve the duckbrain ROOT — the directory that owns
 * `duckbrain.config.json`.
 *
 * The namespace storage root is defined RELATIVE to that directory, so
 * resolving it against the caller's cwd is wrong: a CLI invoked from an
 * unrelated product checkout (get-h3/sdk-typescript, 2026-09-19/20) created
 * `<checkout>/namespaces/qa` instead of `<duckbrain-root>/namespaces/qa`.
 * Resolution therefore never consults the cwd for path arithmetic — it finds
 * the config file that OWNS this duckbrain, or the install root as a last
 * resort.
 *
 * Precedence:
 *   1. `DUCKBRAIN_CONFIG_PATH` — an explicitly redirected config FILE owns its
 *      own directory (GAP-022; the test suite redirects it per worker).
 *   2. `DUCKBRAIN_HOME_ROOT` — explicit install-root override (the knob
 *      `resolveProjectRoot` in src/mcp/tools/server.ts already honors).
 *   3. Bounded walk up from the module's own directory.
 *   4. Bounded walk up from the invoked entry script (`process.argv[1]`).
 *   5. Bounded walk up from the cwd — a project that carries its own
 *      `duckbrain.config.json` legitimately owns its namespaces.
 *   6. No config file anywhere (fresh clone: the instance config is untracked
 *      by design) — the INSTALL root, never the cwd.
 *
 * Throws when no root can be determined at all: a loud failure beats silently
 * creating `<cwd>/namespaces` somewhere unrelated.
 */
export function resolveDuckbrainRoot(inputs: DuckbrainRootInputs = {}): string {
  const env = inputs.env ?? process.env;
  const moduleDir = inputs.moduleDir ?? __dirname;
  const entryPath =
    inputs.entryPath === undefined ? process.argv[1] : inputs.entryPath;
  const cwd = inputs.cwd ?? process.cwd();

  // 1. An explicitly redirected config file owns its own directory.
  const configPathOverride = env.DUCKBRAIN_CONFIG_PATH;
  if (configPathOverride) {
    return path.dirname(path.resolve(configPathOverride));
  }

  // 2. An explicit install-root override.
  const homeRootOverride = env.DUCKBRAIN_HOME_ROOT;
  if (homeRootOverride) {
    return path.resolve(homeRootOverride);
  }

  // 3-5. Walk up from the module, then the invoked entry, then the cwd.
  const candidates = [moduleDir];
  if (entryPath) {
    candidates.push(path.dirname(path.resolve(entryPath)));
  }
  candidates.push(cwd);

  const searched: string[] = [];
  const seen = new Set<string>();
  for (const candidate of candidates) {
    const start = path.resolve(candidate);
    if (seen.has(start)) continue;
    seen.add(start);
    searched.push(start);
    const found = findConfigRootUpward(start);
    if (found) return found;
  }

  // 6. No config file anywhere: fall back to the install root, never the cwd.
  const packageRoot = findPackageRootUpward(moduleDir);
  if (packageRoot) return packageRoot;

  throw new Error(
    `Cannot determine the duckbrain root: no ${CONFIG_FILENAME} was found ` +
      `walking up from ${searched.join(", ")}, and no duckbrain package root ` +
      `could be derived from ${path.resolve(moduleDir)}. Set DUCKBRAIN_HOME_ROOT ` +
      `to the directory holding ${CONFIG_FILENAME} (or run ` +
      `'duckbrain config init' there) and retry.`,
  );
}

/**
 * GAP-062: absolute path of the namespace storage root.
 *
 * `config.namespacesPath` (default `"./namespaces"`) is relative to the config
 * file that declares it, so it is resolved against the duckbrain root — the
 * same rule src/s3/cli.ts already applies for the S3 commands. Callers must
 * NOT pass a cwd-derived directory ("." resolves to the duckbrain root, not
 * the process cwd); an explicit absolute/other directory is honored verbatim
 * for tests and embedders.
 *
 * DUCKBRAIN_NAMESPACES_PATH (BUG-037) still wins when set: an absolute value
 * resolves to itself, which is how the test suite isolates namespace storage.
 */
export function resolveNamespacesPath(configDir?: string): string {
  const root =
    configDir === undefined || configDir === "."
      ? resolveDuckbrainRoot()
      : configDir;
  return path.resolve(root, getConfig(root).namespacesPath);
}

/**
 * Apply environment-variable overrides on top of file config.
 *
 * BUG-037: DUCKBRAIN_NAMESPACES_PATH lets the test suite redirect ALL
 * namespace storage (JSONL + DuckDB files) to an isolated temp directory,
 * so vitest/E2E never collide with the live MCP server's DuckDB file lock
 * on namespaces/default/duckdb.db (root cause of BUG-027 flakiness).
 * Unset in production — file config is authoritative there.
 */
function applyEnvOverrides(config: DuckBrainConfig): DuckBrainConfig {
  let next = config;

  const nsPathOverride = process.env.DUCKBRAIN_NAMESPACES_PATH;
  if (nsPathOverride) {
    next = { ...next, namespacesPath: nsPathOverride };
  }

  // DF-0926-04: DUCKBRAIN_NAMESPACE selects the ACTIVE namespace at runtime —
  // the documented per-agent isolation knob (docs/guide/ai-configure.md,
  // examples/mcp-client/README.md). Historically the variable had ZERO readers
  // in src/, so every agent configured per those docs silently wrote to the
  // config's defaultNamespace instead of its own namespace.
  //
  // Runtime-only, exactly like DUCKBRAIN_NAMESPACES_PATH / DUCKBRAIN_CONFIG_PATH:
  // it overrides the file's defaultNamespace for THIS process but is never
  // persisted (updateConfig merges against readFileConfig, GAP-007), so an agent
  // started with the env var can never rewrite a shared duckbrain.config.json.
  //
  // Effective precedence: explicit param (MCP arg / CLI --namespace / HTTP
  // ?namespace=) > DUCKBRAIN_NAMESPACE > config defaultNamespace > "default".
  const nsNameOverride = process.env.DUCKBRAIN_NAMESPACE?.trim();
  if (nsNameOverride) {
    next = { ...next, defaultNamespace: nsNameOverride };
  }

  // NAMESPACE-AUTOCREATE-001: DUCKBRAIN_NAMESPACES_AUTOCREATE=false opts the
  // daemon into STRICT mode — a write to a non-existent namespace fails with
  // NAMESPACE_NOT_FOUND instead of silently creating it (a typo'd ?namespace=
  // must not scatter memories). Default (unset/"true") preserves the legacy
  // auto-create behavior so existing fleet writers are never broken.
  //
  // Runtime-only, never persisted — same convention as
  // DUCKBRAIN_NAMESPACES_PATH / DUCKBRAIN_DURABILITY_MODE. Only the exact
  // spellings "true" / "false" are accepted: anything else fails config load
  // rather than silently falling back to either side of a data-integrity
  // knob (same doctrine as DUCKBRAIN_DURABILITY_MODE above).
  const envAutocreate = process.env.DUCKBRAIN_NAMESPACES_AUTOCREATE;
  if (envAutocreate !== undefined && envAutocreate !== "") {
    if (envAutocreate === "true") {
      next = { ...next, namespaces: { autoCreate: true } };
    } else if (envAutocreate === "false") {
      next = { ...next, namespaces: { autoCreate: false } };
    } else {
      throw new Error(
        `DUCKBRAIN_NAMESPACES_AUTOCREATE must be "true" or "false", got: ${envAutocreate}`,
      );
    }
  }

  // SUPA-1: DUCKBRAIN_DURABILITY_MODE overrides the runtime DEFAULT write mode
  // (never persisted — same convention as DUCKBRAIN_NAMESPACES_PATH). A
  // malformed value fails config load through the zod enum: no silent fallback
  // to buffered, because a silently-buffered namespace means acked writes are
  // not durable while the operator believes they are.
  const envMode = process.env.DUCKBRAIN_DURABILITY_MODE;
  if (envMode !== undefined && envMode !== "") {
    const parsedMode = WriteModeSchema.parse(envMode);
    next = {
      ...next,
      durability: { ...next.durability, defaultMode: parsedMode },
    };
  }

  // DB-SUPA-5: runtime-only timing overrides (never persisted — same
  // convention as DUCKBRAIN_NAMESPACES_PATH). The spawned-server tests need a
  // short HEAD-observation and heartbeat interval; production keeps the
  // documented 1s / 15s defaults. A malformed value fails config load rather
  // than silently falling back.
  const envPoll = process.env.DUCKBRAIN_REALTIME_POLL_MS;
  const envHeartbeat = process.env.DUCKBRAIN_REALTIME_HEARTBEAT_MS;
  if (
    (envPoll !== undefined && envPoll !== "") ||
    (envHeartbeat !== undefined && envHeartbeat !== "")
  ) {
    const parseMs = (raw: string, name: string): number => {
      const value = Number(raw);
      if (!Number.isInteger(value) || value <= 0) {
        throw new Error(`${name} must be a positive integer number of ms`);
      }
      return value;
    };
    next = {
      ...next,
      realtime: {
        ...next.realtime,
        ...(envPoll !== undefined && envPoll !== ""
          ? { pollIntervalMs: parseMs(envPoll, "DUCKBRAIN_REALTIME_POLL_MS") }
          : {}),
        ...(envHeartbeat !== undefined && envHeartbeat !== ""
          ? {
              heartbeatMs: parseMs(
                envHeartbeat,
                "DUCKBRAIN_REALTIME_HEARTBEAT_MS",
              ),
            }
          : {}),
      },
    };
  }

  // DB-5: DUCKBRAIN_SCHEMA_ADOPTION_CUTOFF overrides the declared-schema
  // adoption cutoff at runtime (never persisted — same convention as
  // DUCKBRAIN_NAMESPACES_PATH / DUCKBRAIN_DURABILITY_MODE). Unset/empty =
  // the file config's value stands (which is unset by default = no
  // enforcement). A malformed value fails config load rather than silently
  // enforcing a garbage boundary at write time.
  const envAdoptionCutoff = process.env.DUCKBRAIN_SCHEMA_ADOPTION_CUTOFF;
  if (envAdoptionCutoff !== undefined && envAdoptionCutoff !== "") {
    if (Number.isNaN(Date.parse(envAdoptionCutoff))) {
      throw new Error(
        `DUCKBRAIN_SCHEMA_ADOPTION_CUTOFF must be an ISO-8601 timestamp, got: ${envAdoptionCutoff}`,
      );
    }
    next = {
      ...next,
      schemaAdoption: { cutoff: envAdoptionCutoff },
    };
  }

  return next;
}

/**
 * SUPA-1: resolve the effective write mode for a namespace.
 *
 * Precedence: `durability.overrides[ns]` > `DUCKBRAIN_DURABILITY_MODE` (when
 * set and valid) > `durability.defaultMode` > `"buffered"`.
 *
 * A malformed DUCKBRAIN_DURABILITY_MODE throws the zod enum error (never a
 * silent fallback); invalid config-file values already failed load in
 * readFileConfig.
 *
 * @param ns - Namespace name (the namespace actually written)
 * @param config - Config override for tests/embedders (defaults to getConfig())
 */
export function resolveDurabilityMode(
  ns: string,
  config?: DuckBrainConfig,
): WriteMode {
  const cfg = config ?? getConfig(".");
  const override = cfg.durability?.overrides?.[ns];
  if (override !== undefined) {
    return override;
  }
  const envMode = process.env.DUCKBRAIN_DURABILITY_MODE;
  if (envMode !== undefined && envMode !== "") {
    return WriteModeSchema.parse(envMode);
  }
  return cfg.durability?.defaultMode ?? "buffered";
}

/**
 * DB-GAP-065: optional write-path hardening for `updateConfig`.
 */
export interface UpdateConfigOptions {
  /**
   * Concurrent-writer guard: the stamp the caller observed when it READ the
   * config this update is derived from. When supplied and the on-disk file no
   * longer matches (mtime or size moved, file appeared/disappeared), the
   * update aborts with a thrown Error and NOTHING is written. Omit for the
   * historical unguarded behavior.
   */
  expectedStamp?: ConfigFileStamp | null;
  /**
   * Durability: fsync the temp file (and the containing directory after the
   * rename) so a crash cannot leave a zero-length or lost config. Off by
   * default — most `updateConfig` callers are chatty single-field writes and
   * the rename was already atomic w.r.t. readers.
   */
  fsync?: boolean;
}

/**
 * Update configuration
 *
 * Merges `updates` into the RAW on-disk config (NOT the env-overridden
 * getConfig()), so env-only fields like DUCKBRAIN_NAMESPACES_PATH — which are
 * runtime-only by design and unset in production — never persist into the file.
 * (GAP-007: the old code used getConfig() as the merge base, which leaked the
 * test suite's /tmp namespacesPath into duckbrain.config.json.)
 *
 * The returned config HAS env overrides applied (callers that immediately use
 * the result see the effective runtime config), but the written file does not.
 *
 * @param configDir - Directory for config file
 * @param updates - Partial configuration to merge
 * @param opts - DB-GAP-065 write hardening (concurrent-writer guard, fsync)
 * @returns Updated configuration (with env overrides applied)
 * @throws when `opts.expectedStamp` no longer matches the on-disk file
 */
export function updateConfig(
  configDir: string,
  updates: Partial<DuckBrainConfig>,
  opts: UpdateConfigOptions = {},
): DuckBrainConfig {
  // Merge against the raw file config — never the env-overridden getConfig().
  const fileConfig = readFileConfig(configDir);
  const merged = { ...fileConfig, ...updates };

  // Validate merged config
  const validated = DuckBrainConfigSchema.parse(merged);

  // Write atomically — `validated` is derived from the file config so it never
  // carries env-only overrides.
  const configPath = getConfigPath(configDir);

  // DB-GAP-065: concurrent-writer guard. Checked AFTER the read that produced
  // `fileConfig` and immediately BEFORE the rename, so a writer that landed in
  // between turns into a loud failure instead of a silently overwritten row.
  if (opts.expectedStamp !== undefined) {
    const current = statConfigFile(configDir);
    const unchanged =
      current === null && opts.expectedStamp === null
        ? true
        : current !== null &&
          opts.expectedStamp !== null &&
          current.size === opts.expectedStamp.size &&
          current.mtimeMs === opts.expectedStamp.mtimeMs;
    if (!unchanged) {
      throw new Error(
        "Config file changed on disk since it was read " +
          `(${configPath}) — aborting to avoid clobbering a concurrent writer.`,
      );
    }
  }

  // A pid-suffixed temp name when hardening: two concurrent processes must not
  // race on the same `.tmp` (the rename is atomic; the temp path was not).
  const tmpPath = opts.fsync
    ? `${configPath}.${process.pid}.tmp`
    : configPath + ".tmp";
  const payload = JSON.stringify(validated, null, 2) + "\n";

  if (opts.fsync) {
    const fd = fs.openSync(tmpPath, "w");
    try {
      fs.writeFileSync(fd, payload, "utf-8");
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(tmpPath, configPath);
    // Durability of the RENAME itself: fsync the directory entry. Best-effort
    // (some filesystems refuse directory fsync) — the data fsync above already
    // guarantees content, not that the name swap survived power loss.
    try {
      const dirFd = fs.openSync(path.dirname(configPath), "r");
      try {
        fs.fsyncSync(dirFd);
      } finally {
        fs.closeSync(dirFd);
      }
    } catch {
      // directory fsync unsupported — the atomic rename still holds for readers
    }
  } else {
    fs.writeFileSync(tmpPath, payload, "utf-8");
    fs.renameSync(tmpPath, configPath);
  }

  return applyEnvOverrides(validated);
}

/**
 * Initialize default configuration
 *
 * @param configDir - Directory for config file
 * @param authorEmail - Required author email
 * @returns Initialized configuration
 */
export function initializeConfig(
  configDir: string,
  authorEmail: string,
): DuckBrainConfig {
  const config: DuckBrainConfig = {
    defaultNamespace: "default",
    authorEmail,
    namespacesPath: "./namespaces",
    gitBatching: {
      maxLines: 100,
      maxSeconds: 30,
      enabled: true,
    },
    storage: {
      maxLinesPerChunk: 1000,
      maxBytesPerChunk: 1024 * 1024,
    },
    durability: {
      defaultMode: "buffered",
      overrides: {},
    },
    customTools: {
      enabled: false,
      timeoutMs: 5_000,
      maxHeapMb: 64,
      tools: [],
    },
    schemaAdoption: {},
    namespaces: {
      autoCreate: true,
    },
    serialization: {
      maxPendingRows: 10_000,
      maxPendingBytes: 32 * 1024 * 1024,
    },
    realtime: {
      enabled: true,
      pollIntervalMs: 1000,
      heartbeatMs: 15_000,
      maxSubscribers: 100,
      maxQueueEvents: 256,
      maxQueueBytes: 1024 * 1024,
      maxReplayEvents: 10_000,
      maxReplayCommits: 10_000,
      retentionDays: 7,
    },
    ddl: {
      inferenceCompat: {
        shippedAt: "2026-09-17T00:00:00.000Z",
        graceDays: 90,
        minMinorReleases: 2,
        minorReleasesShipped: 0,
      },
    },
    squash: {
      maxAgeDays: 30,
      thresholdRecords: 1000,
      autoCompact: false,
      squashGitHistory: true,
      compressionLevel: 6,
    },
    namespaceMappings: {},
    embedding: {
      provider: "auto",
      model: "text-embedding-qwen3-embedding-0.6b",
      dimensions: 384,
      cacheDir: ".embeddings",
      concurrency: 4,
    },
    s3: {
      enabled: false,
      region: "us-east-1",
      bucket: "duckbrain",
      prefix: "duckbrain",
      forcePathStyle: true,
      pushOnCommit: false,
      intervalSec: 300,
      gitHistoryPrefix: "current/git",
    },
  };

  // Ensure directory exists
  if (!fs.existsSync(configDir)) {
    fs.mkdirSync(configDir, { recursive: true });
  }

  // Write config
  const configPath = getConfigPath(configDir);
  fs.writeFileSync(configPath, JSON.stringify(config, null, 2) + "\n", "utf-8");

  return config;
}

/**
 * Register namespace mapping
 *
 * @param configDir - Directory for config file
 * @param alias - Short alias for namespace
 * @param fullPath - Absolute path to namespace
 * @returns Updated configuration
 */
export function registerNamespace(
  configDir: string,
  alias: string,
  fullPath: string,
): DuckBrainConfig {
  // Merge the single new mapping into the RAW file config's namespaceMappings.
  // We must NOT pass getConfig() (env-overridden) as the `updates` payload —
  // that would leak env-only fields into the file via the spread merge. (GAP-007)
  const fileConfig = readFileConfig(configDir);
  const namespaceMappings = {
    ...fileConfig.namespaceMappings,
    [alias]: fullPath,
  };
  return updateConfig(configDir, { namespaceMappings });
}

/**
 * Set a single config key
 *
 * @param key - Config key to set
 * @param value - Value to set
 * @returns Updated configuration
 */
export function setConfig(
  key: keyof DuckBrainConfig,
  value: any,
): DuckBrainConfig {
  return updateConfig(".", { [key]: value });
}
