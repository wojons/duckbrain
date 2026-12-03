import fs from "fs";
import path from "path";

/** Resolve the installed DuckBrain package version in source and build layouts. */
export function readVersion(): string {
  let dir = __dirname;
  for (let level = 0; level <= 5; level++) {
    try {
      const pkg = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8")) as {
        name?: unknown;
        version?: unknown;
      };
      if (pkg.name === "duckbrain") {
        return typeof pkg.version === "string" && pkg.version.length > 0 ? pkg.version : "unknown";
      }
    } catch {
      // Try the next ancestor.
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return "unknown";
}
