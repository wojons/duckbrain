/**
 * `duckbrain fabric-retention` — CLI entry for the fabric receipt retention
 * operation (Memory Fabric protocol §1.1, DF-2026-33).
 *
 * DRY-RUN BY DEFAULT: prints the retention plan (JSON with --json, else a
 * human summary) and mutates nothing. `--apply` is the explicit confirm
 * flag: it rolls sealed segments older than the window into the per-
 * (session, day) rollup ledger and removes them. Mount/binding GC needs
 * `--gc` plus an explicit namespace list and, since the CLI never owns a
 * writer for declared fabric tables, stays at plan level here (the
 * importable runFabricRetention accepts a writerFactory for operators that
 * wire one).
 *
 * This module is deliberately self-contained: the dispatcher line in
 * bin/duckbrain.ts (case "fabric-retention" → main(process.argv.slice(3)))
 * is the one-line integration step, owned by the route-family integration
 * pass like the /api/fabric/v1 mount in src/cli/http.ts.
 *
 * Examples:
 *   duckbrain fabric-retention                       # dry-run plan
 *   duckbrain fabric-retention --json                # machine-readable plan
 *   duckbrain fabric-retention --window-days 45 --apply
 *   duckbrain fabric-retention --gc --gc-days 60 --gc-namespaces proj-acme
 */

import { resolveNamespacesPath } from "../config/index";
import {
  runFabricRetention,
  FABRIC_RETENTION_MIN_WINDOW_DAYS,
  FABRIC_RETENTION_MAX_WINDOW_DAYS,
  FABRIC_GC_DEFAULT_DAYS,
  type FabricRetentionOptions,
  type FabricRetentionReport,
} from "../ops/fabric-retention";

export interface FabricRetentionCliOptions extends FabricRetentionOptions {
  /** Machine-readable output. */
  json?: boolean;
  /** Store root override (default: resolved namespaces root). */
  root?: string;
}

export function usage(): string {
  return [
    "duckbrain fabric-retention — fabric receipt retention (dry-run by default)",
    "",
    "Options:",
    "  --window-days <30-90>   retention window (default 90, clamped to [30, 90])",
    "  --apply                 confirm: roll up old sealed segments and remove them",
    "  --gc                    also PLAN mount/binding GC for inactive sessions",
    `  --gc-days <N>           inactivity threshold (default ${FABRIC_GC_DEFAULT_DAYS})`,
    "  --gc-namespaces <a,b>   namespaces to inspect for fabric_mounts/fabric_binding",
    "  --root <dir>            store root override (default: configured namespaces root)",
    "  --json                  machine-readable report",
    "  --help                  this text",
  ].join("\n");
}

export function parseFabricRetentionArgs(argv: string[]): FabricRetentionCliOptions {
  const options: FabricRetentionCliOptions = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const next = (): string => {
      const value = argv[i + 1];
      if (value === undefined) {
        throw new Error(`missing value for ${arg}`);
      }
      i += 1;
      return value;
    };
    switch (arg) {
      case "--help":
      case "-h":
        // Handled by main() before parsing; accepted here so an explicit
        // --help mid-argv does not fall through to the unknown-option error.
        break;
      case "--apply":
        options.apply = true;
        break;
      case "--json":
        options.json = true;
        break;
      case "--gc":
        options.gc = { ...options.gc, enabled: true };
        break;
      case "--window-days": {
        const value = Number(next());
        if (!Number.isFinite(value)) {
          throw new Error(
            `--window-days must be a number in [${FABRIC_RETENTION_MIN_WINDOW_DAYS}, ${FABRIC_RETENTION_MAX_WINDOW_DAYS}]`,
          );
        }
        options.windowDays = value;
        break;
      }
      case "--gc-days": {
        const value = Number(next());
        if (!Number.isFinite(value)) {
          throw new Error("--gc-days must be a number");
        }
        options.gc = { ...options.gc, days: value };
        break;
      }
      case "--gc-namespaces": {
        const value = next();
        options.gc = {
          ...options.gc,
          namespaces: value
            .split(",")
            .map((ns) => ns.trim())
            .filter((ns) => ns !== ""),
        };
        break;
      }
      case "--root":
        options.root = next();
        break;
      default:
        throw new Error(`unknown option '${arg}' (see --help)`);
    }
  }
  return options;
}

/** Human summary lines for a report (used when --json is absent). */
export function summarizeReport(report: FabricRetentionReport): string[] {
  const lines: string[] = [];
  lines.push(
    report.dry_run
      ? "DRY RUN — nothing was modified. Re-run with --apply to mutate."
      : "APPLIED — mutations listed below.",
  );
  lines.push(
    `window=${report.window_days}d cutoff=${report.cutoff} rows scanned=${report.rows.scanned} old=${report.rows.old} recent=${report.rows.recent} deferred-in-active=${report.rows.deferred_active_old} malformed-skipped=${report.rows.skipped_malformed}`,
  );
  lines.push(
    `eligible sealed segments: ${report.eligible.map((s) => `${s.file}(${s.rows})`).join(", ") || "none"}`,
  );
  lines.push(
    `rollup ${report.dry_run ? "would" : "will"} hold ${report.rollup.rows_after} row(s) at ${report.rollup.file} (existing ${report.rollup.existing_rows}, new ${report.rollup.new_rows})`,
  );
  lines.push(
    `gc enabled=${report.gc.enabled} days=${report.gc.days} inactive_sessions=${report.gc.inactive_sessions.length} binding_candidates=${report.gc.binding_candidates} mount_candidates=${report.gc.mount_candidates} applied=${report.gc.applied} — ${report.gc.note}`,
  );
  for (const mutation of report.mutations) lines.push(`mutation: ${mutation}`);
  return lines;
}

export async function main(argv: string[]): Promise<number> {
  if (argv.includes("--help") || argv.includes("-h")) {
    console.log(usage());
    return 0;
  }
  let options: FabricRetentionCliOptions;
  try {
    options = parseFabricRetentionArgs(argv);
  } catch (error) {
    console.error(
      `fabric-retention: ${error instanceof Error ? error.message : String(error)}`,
    );
    console.error(usage());
    return 2;
  }
  const root = options.root ?? resolveNamespacesPath();
  const report = await runFabricRetention(root, options);
  if (options.json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    for (const line of summarizeReport(report)) console.log(line);
  }
  return 0;
}
