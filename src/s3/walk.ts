/**
 * The syncable-file population of a namespace.
 *
 * Extracted from sync.ts (S3-SYNC-STOPPED-001) so the freshness surface can
 * measure "the files a push would consider" WITHOUT importing the transfer
 * engine — freshness.ts is loaded by the metrics endpoint and the status verb,
 * and neither should pull in the SDK path or create an import cycle.
 *
 * One definition, two readers: sync's delta computation and the freshness
 * measurement can never disagree about which files count.
 */

import fs from "fs";
import path from "path";

export interface LocalFile {
  relPath: string;
  size: number;
  mtimeMs: number;
}

/** Directories never synced (per-namespace repo internals). */
const EXCLUDED_DIRS = new Set([
  ".git",
  ".s3state",
  ".embeddings",
  "node_modules",
]);
/** Extensions never synced (rebuildable caches / temp files). */
const EXCLUDED_EXTENSIONS = new Set([".db", ".parquet", ".tmp", ".bak"]);
const EXCLUDED_FILES = new Set([".DS_Store"]);

/** Recursively walk a namespace dir, returning syncable files (relPath → meta). */
export function walkLocal(nsPath: string, check?: () => void): Map<string, LocalFile> {
  const out = new Map<string, LocalFile>();
  const visit = (dir: string, prefix: string): void => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch (err) {
      if (check) throw err;
      return;
    }
    for (const e of entries) {
      check?.();
      const rel = prefix ? `${prefix}/${e.name}` : e.name;
      if (e.isDirectory()) {
        if (EXCLUDED_DIRS.has(e.name)) continue;
        visit(path.join(dir, e.name), rel);
      } else if (e.isFile()) {
        const ext = path.extname(e.name).toLowerCase();
        if (EXCLUDED_EXTENSIONS.has(ext)) continue;
        if (EXCLUDED_FILES.has(e.name)) continue;
        try {
          const st = fs.statSync(path.join(dir, e.name));
          out.set(rel, { relPath: rel, size: st.size, mtimeMs: st.mtimeMs });
        } catch (err) {
          if (check) throw err;
          // file vanished mid-walk — skip
        }
      }
    }
  };
  visit(nsPath, "");
  return out;
}
