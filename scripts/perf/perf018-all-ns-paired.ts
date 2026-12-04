#!/usr/bin/env node
/**
 * PERF-018 paired harness — all-namespaces keyword search fan-out.
 *
 * Measures the PRODUCTION keywordSearchAllNamespaces against the live (or
 * overridden) namespace root in ONE process and ONE invocation:
 *
 *   control   = concurrency 1 (pre-change sequential loop)
 *   candidate = the new bounded default (DEFAULT_ALL_NAMESPACES_CONCURRENCY)
 *
 * Run order is control,candidate,candidate,control,control,candidate so both
 * arms are sampled around the same host conditions. Every run records its
 * elapsed seconds and /proc/loadavg, plus manifest / searchable / skipped /
 * error / total counts and the returned IDs. Normalized result JSON (all
 * fields, including IDs and namespace facets) must be identical across every
 * run; any drift exits non-zero.
 *
 * Usage:
 *   DUCKBRAIN_NAMESPACES_PATH=/path/to/namespaces \
 *     ./node_modules/.bin/tsx scripts/perf/perf018-all-ns-paired.ts PERF
 *
 * No corpus counts or result IDs are hard-coded here: both counts and
 * results are derived from the root and query supplied at run time.
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { performance } from "node:perf_hooks";
import {
  DEFAULT_ALL_NAMESPACES_CONCURRENCY,
  keywordSearchAllNamespaces,
  type KeywordSearchResult,
} from "../../src/search/query";
import { indexDbPath, listNamespaces } from "../../src/search/index";

type Arm = "control" | "candidate";

const ORDER: Arm[] = [
  "control",
  "candidate",
  "candidate",
  "control",
  "control",
  "candidate",
];

const namespacesRoot =
  process.env.DUCKBRAIN_NAMESPACES_PATH ??
  path.join(os.homedir(), "duckbrain", "namespaces");
const query = process.argv[2] ?? "PERF";
const limit = Number(process.env.PERF018_LIMIT ?? "10");
if (!Number.isFinite(limit) || limit < 0) {
  console.error(`[perf018] invalid PERF018_LIMIT: ${process.env.PERF018_LIMIT}`);
  process.exit(2);
}

function readLoadAvg(): string {
  try {
    return fs.readFileSync("/proc/loadavg", "utf8").trim();
  } catch (error) {
    return `unavailable (${error instanceof Error ? error.message : String(error)})`;
  }
}

/** Recursively key-sort objects so equal results serialize identically. */
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((item) => canonical(item));
  if (value !== null && typeof value === "object") {
    const record = value as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(record).sort()) {
      out[key] = canonical(record[key]);
    }
    return out;
  }
  return value;
}

function normalized(result: KeywordSearchResult): string {
  return JSON.stringify(canonical(result));
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[mid]
    : (sorted[mid - 1] + sorted[mid]) / 2;
}

interface RunRecord {
  index: number;
  arm: Arm;
  elapsedSeconds: number;
  loadAvg: string;
  result: KeywordSearchResult;
  serialized: string;
  manifestCount: number;
  searchableCount: number;
}

async function main(): Promise<void> {
  const manifestNamespaces = listNamespaces(namespacesRoot);
  if (!fs.existsSync(namespacesRoot)) {
    console.error(`[perf018] namespaces root does not exist: ${namespacesRoot}`);
    process.exit(2);
  }
  if (manifestNamespaces.length === 0) {
    console.error(`[perf018] no manifest namespaces under: ${namespacesRoot}`);
    process.exit(2);
  }
  const searchableCount = manifestNamespaces.filter((ns) =>
    fs.existsSync(indexDbPath(path.join(namespacesRoot, ns))),
  ).length;

  console.log(
    `[perf018] root=${namespacesRoot} query=${JSON.stringify(query)} limit=${limit} ` +
      `manifest=${manifestNamespaces.length} searchable=${searchableCount} ` +
      `candidate_default_concurrency=${DEFAULT_ALL_NAMESPACES_CONCURRENCY}`,
  );

  const runs: RunRecord[] = [];
  for (let index = 0; index < ORDER.length; index++) {
    const arm = ORDER[index];
    const started = performance.now();
    const result = await keywordSearchAllNamespaces(namespacesRoot, query, {
      limit,
      ...(arm === "control" ? { concurrency: 1 } : {}),
    });
    const elapsedSeconds = (performance.now() - started) / 1000;
    const serialized = normalized(result);
    const record: RunRecord = {
      index: index + 1,
      arm,
      elapsedSeconds,
      loadAvg: readLoadAvg(),
      result,
      serialized,
      manifestCount: manifestNamespaces.length,
      searchableCount,
    };
    runs.push(record);
    console.log(
      `run=${record.index} arm=${arm} elapsed_s=${elapsedSeconds.toFixed(3)} ` +
        `loadavg=${record.loadAvg} manifest=${record.manifestCount} ` +
        `searchable=${record.searchableCount} ` +
        `skipped=${result.namespacesSkipped?.length ?? 0} ` +
        `errors=${result.namespaceErrors?.length ?? 0} total=${result.total}`,
    );
    console.log(
      `run=${record.index} ids=${JSON.stringify(
        result.memories.map((hit) => hit.id),
      )} facets=${JSON.stringify(
        result.memories.map((hit) => `${hit.namespace}:${hit.id}`),
      )}`,
    );
  }

  const controlRuns = runs.filter((run) => run.arm === "control");
  const candidateRuns = runs.filter((run) => run.arm === "candidate");
  const controlMedian = median(controlRuns.map((run) => run.elapsedSeconds));
  const candidateMedian = median(
    candidateRuns.map((run) => run.elapsedSeconds),
  );
  console.log(
    `paired_median_s control=${controlMedian.toFixed(3)} ` +
      `candidate=${candidateMedian.toFixed(3)} ` +
      `speedup=${(controlMedian / candidateMedian).toFixed(3)}x`,
  );

  const baseline = runs[0];
  const drift = runs.filter((run) => run.serialized !== baseline.serialized);
  if (drift.length > 0) {
    console.error(
      `[perf018] RESULT DRIFT: ${drift.length}/${runs.length} run(s) differ from run 1 ` +
        `(${baseline.arm}) after key-normalization.`,
    );
    for (const run of drift) {
      console.error(
        `  run=${run.index} arm=${run.arm} ids=${JSON.stringify(
          run.result.memories.map((hit) => hit.id),
        )} searched=${run.result.namespacesSearched?.length ?? 0} ` +
          `skipped=${run.result.namespacesSkipped?.length ?? 0} ` +
          `errors=${run.result.namespaceErrors?.length ?? 0} total=${run.result.total}`,
      );
    }
    process.exitCode = 1;
  } else {
    console.log(
      `equality=PASS runs=${runs.length} normalized_result_json_incl_ids_and_namespace_facets`,
    );
  }
}

void main().catch((error) => {
  console.error(
    `[perf018] harness failed: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`,
  );
  process.exitCode = 1;
});
