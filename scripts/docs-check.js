#!/usr/bin/env node
/**
 * docs-check.js — deterministic README/docs validator.
 *
 * ch:trace row=README-18 spec=README.md#Documentation wave=none:worker-wt-README-18
 * test=scripts/docs-check.js --self-test doc=README.md
 * evidence=README.md "Validating the documentation" witness=none:local-validator
 * verdict=none:doc-row-worker commit=none:pending memory=none:lane-local
 *
 * What it checks (no network, no execution of documented commands):
 *   1. Fenced code blocks in README.md, CHANGELOG.md and docs/**.md are
 *      balanced: every opening fence is closed before EOF.
 *   2. Local relative Markdown links resolve to real files on disk.
 *      Absolute URLs, mailto:, and pure #anchors are skipped.
 *   3. Prerequisite/version claims in README.md agree with package.json:
 *      - "Node.js <N>+" claims must match engines.node (>=<N>)
 *      - "pnpm <X.Y.Z>" claims must match the packageManager field
 *   4. Evidence citations resolve against the source tree, by symbol rather
 *      than by line number.
 *
 * CITATION SYNTAX (rule 4). A citation is a backticked inline code span whose
 * content is one of these four forms — no other backticked text is inspected:
 *
 *   `path/to/file.ts#Identifier`        the file exists and contains that
 *                                       identifier on a word boundary
 *   `path/to/file.ts#route:/api/...`    the file exists and contains that
 *                                       route literal verbatim
 *   `path/to/file.test.ts#test:Suite`   the file exists and contains
 *                                       describe("Suite") (named test suite)
 *   `ROOT.md#text:<literal>`            the file exists and contains that
 *                                       literal text (prose/doc evidence)
 *
 * `path` must be repo-relative, non-glob, and end in .ts/.tsx/.js/.mjs/.json/
 * .md under src/, scripts/, docs/, packages/ or skills/, or be a root-level
 * *.md file. Line numbers are deliberately NOT part of the syntax: `file:123`
 * is treated as prose, so citations never silently rot when code moves.
 * An unresolvable citation is a failure, named by file, line, and span.
 *
 * Usage:
 *   node scripts/docs-check.js             self-test fixtures, then the tree
 *   node scripts/docs-check.js --self-test fixtures only (temp dir)
 *
 * Exit 0 = pass, exit 1 = failures (each failure prints an actionable line).
 */
"use strict";

const fs = require("fs");
const path = require("path");
const os = require("os");

const ROOT = path.resolve(__dirname, "..");

/** Recursively collect *.md files under a directory. */
function collectMarkdown(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...collectMarkdown(full));
    } else if (entry.isFile() && entry.name.endsWith(".md")) {
      out.push(full);
    }
  }
  return out;
}

/**
 * Balanced-fence check: lines whose trimmed form starts with ``` toggle
 * in/out of a fence; every opening fence must be closed before EOF.
 * Returns a list of human-readable failure strings (empty = pass).
 */
function checkFences(rel, text) {
  const failures = [];
  let inFence = false;
  let openLine = 0;
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].trim();
    if (!t.startsWith("```")) continue;
    if (!inFence) {
      inFence = true;
      openLine = i + 1;
    } else {
      inFence = false;
    }
  }
  if (inFence) {
    failures.push(
      `${rel}:${openLine}: code fence opened here is never closed — ` +
        "add a closing ``` line",
    );
  }
  return failures;
}

const LINK_RE = /\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;

/**
 * Local-link check: every relative link target must resolve to a file or
 * directory on disk. Skips absolute URLs, protocol-relative URLs, mailto:,
 * data:, and pure #anchors. Returns failure strings (empty = pass).
 */
function checkLinks(rel, absFile, text) {
  const failures = [];
  let m;
  LINK_RE.lastIndex = 0;
  while ((m = LINK_RE.exec(text)) !== null) {
    const raw = m[1];
    if (/^[a-z][a-z0-9+.-]*:/i.test(raw)) continue; // http:, mailto:, data: ...
    if (raw.startsWith("//") || raw.startsWith("#")) continue;
    const target = decodeURIComponent(raw.split("#")[0]);
    if (target === "") continue;
    const resolved = path.resolve(path.dirname(absFile), target);
    // Extensionless links are a supported docs convention here:
    // [guide](deployment) resolves to deployment.md (as GitHub/Docusaurus do).
    const exists = fs.existsSync(resolved) || fs.existsSync(`${resolved}.md`);
    if (!exists) {
      const line = text.slice(0, m.index).split("\n").length;
      failures.push(
        `${rel}:${line}: broken local link "${raw}" — ` +
          `no file at ${path.relative(ROOT, resolved)}; fix the link or add the target`,
      );
    }
  }
  return failures;
}

/**
 * Prerequisite/version claims in README.md must agree with package.json.
 * Only runs against the real repo README (not docs/**).
 */
function checkPrereqs(rel, text, pkg) {
  const failures = [];
  const enginesNode = (pkg.engines && pkg.engines.node) || "";
  const engineMajor = (enginesNode.match(/>=\s*(\d+)/) || [])[1];
  const claims = text.matchAll(/Node\.js\s+(\d+)\+/g);
  for (const c of claims) {
    if (engineMajor && c[1] !== engineMajor) {
      failures.push(
        `${rel}: claims "Node.js ${c[1]}+" but package.json engines.node is ` +
          `"${enginesNode}" — update one so the prerequisite claim is true`,
      );
    }
  }
  const manager = pkg.packageManager || ""; // e.g. pnpm@12.4.2
  const mgrVersion = manager.startsWith("pnpm@") ? manager.slice(5) : "";
  const pnpmClaims = text.matchAll(/pnpm\s+(\d+\.\d+\.\d+)/g);
  for (const c of pnpmClaims) {
    if (mgrVersion && c[1] !== mgrVersion) {
      failures.push(
        `${rel}: claims "pnpm ${c[1]}" but package.json packageManager is ` +
          `"${manager}" — update one so the install instructions stay true`,
      );
    }
  }
  return failures;
}

/** Require the README version badge to match the package version. */
function checkVersionBadge(text, pkg) {
  const badges = [...text.matchAll(/!\[Version\]\(https:\/\/img\.shields\.io\/badge\/version-([^/)]*)-blue\.svg\)/g)];
  if (badges.length !== 1 || badges[0][1] !== pkg.version) {
    return [`README.md: version badge must equal package.json version "${pkg.version}"`];
  }
  return [];
}

/**
 * Citation rule (see the syntax block at the top of this file).
 *
 * `path#target` where target is one of:
 *   Identifier     — identifier must appear on a word boundary in the file
 *   route:<lit>    — the route literal must appear verbatim in the file
 *   test:<suite>   — describe("<suite>") must appear in a *.test.ts file
 *   text:<lit>     — the literal must appear verbatim in the file
 *
 * Only backticked spans that look exactly like a citation are inspected, so
 * ordinary prose (including stale `file:line` mentions) is never a failure —
 * it is simply not evidence. Globs (`src/http/routes/realtime-*.test.ts`) are
 * not citations either; name the file.
 */

// Repo-relative path allowed in a citation: no globs, no placeholders, no
// absolute paths, and a source/doc extension we can read.
const CITATION_PATH_RE =
  /^(?:[A-Za-z0-9_-]+\.md|(?:src|scripts|docs|packages|skills)\/[A-Za-z0-9_./-]+\.(?:ts|tsx|js|mjs|json|md))$/;

/** Parse a backticked span into {file, kind, target}, or null if not a citation. */
function parseCitation(span) {
  const hash = span.indexOf("#");
  if (hash <= 0 || hash === span.length - 1) return null;
  const file = span.slice(0, hash);
  if (!CITATION_PATH_RE.test(file) || file.includes("*")) return null;
  const target = span.slice(hash + 1);
  if (target.startsWith("route:")) {
    const literal = target.slice("route:".length);
    return literal.startsWith("/") ? { file, kind: "route", target: literal } : null;
  }
  if (target.startsWith("test:")) {
    const suite = target.slice("test:".length);
    return suite.trim() !== "" ? { file, kind: "test", target: suite } : null;
  }
  if (target.startsWith("text:")) {
    const literal = target.slice("text:".length);
    return literal.trim() !== "" ? { file, kind: "text", target: literal } : null;
  }
  if (/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(target)) {
    return { file, kind: "symbol", target };
  }
  return null;
}

const INLINE_CODE_RE = /`([^`\n]+)`/g;

/**
 * Resolve every citation in a Markdown file. Returns failure strings that name
 * the file, the line, the span, and why it did not resolve.
 */
function checkCitations(rel, root, text) {
  const failures = [];
  const fileCache = new Map();
  const readTarget = (file) => {
    if (fileCache.has(file)) return fileCache.get(file);
    const abs = path.resolve(root, file);
    let body = null;
    try {
      if (fs.statSync(abs).isFile()) body = fs.readFileSync(abs, "utf8");
    } catch {
      body = null;
    }
    fileCache.set(file, body);
    return body;
  };

  let inFence = false;
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.trim().startsWith("```")) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    INLINE_CODE_RE.lastIndex = 0;
    let m;
    while ((m = INLINE_CODE_RE.exec(line)) !== null) {
      const span = m[1].trim();
      const citation = parseCitation(span);
      if (!citation) continue;
      const { file, kind, target } = citation;
      const body = readTarget(file);
      const fail = (why) => {
        failures.push(
          `${rel}:${i + 1}: citation \`${span}\` does not resolve — ${why}; ` +
            `fix the ${kind === "route" ? "route literal" : "symbol"} or the citation`,
        );
      };
      if (body === null) {
        fail(`no file at ${file} in this repository`);
        continue;
      }
      if (kind === "route" || kind === "text") {
        if (!body.includes(target)) {
          fail(
            kind === "route"
              ? `route literal "${target}" is not present in ${file}`
              : `text "${target}" is not present in ${file}`,
          );
        }
        continue;
      }
      if (kind === "test") {
        if (!file.endsWith(".test.ts")) {
          fail(`test: citations must name a *.test.ts file, not ${file}`);
        } else if (!body.includes(`describe("${target}"`) && !body.includes(`describe('${target}'`)) {
          fail(`no describe("${target}") suite in ${file}`);
        }
        continue;
      }
      // symbol: identifier on a word boundary (no substring false positives)
      const symRe = new RegExp(
        `(^|[^A-Za-z0-9_$])${target.replace(/[$]/g, "\\$&")}([^A-Za-z0-9_$]|$)`,
        "m",
      );
      if (!symRe.test(body)) {
        fail(`symbol "${target}" is not defined or referenced in ${file}`);
      }
    }
  }
  return failures;
}

/** Run all checks against a root directory; returns failure strings. */
function validate(root) {
  const failures = [];
  const pkg = JSON.parse(
    fs.readFileSync(path.join(root, "package.json"), "utf8"),
  );
  const files = [
    path.join(root, "README.md"),
    // CHANGELOG.md is graded like the rest: an unbalanced fence or a dead
    // local link there is a documentation defect, not release-note prose.
    path.join(root, "CHANGELOG.md"),
    ...collectMarkdown(path.join(root, "docs")),
  ].filter((file) => fs.existsSync(file));
  for (const abs of files) {
    const rel = path.relative(root, abs);
    const text = fs.readFileSync(abs, "utf8");
    failures.push(...checkFences(rel, text));
    failures.push(...checkLinks(rel, abs, text));
    failures.push(...checkCitations(rel, root, text));
    if (rel === "README.md") {
      failures.push(...checkPrereqs(rel, text, pkg));
      failures.push(...checkVersionBadge(text, pkg));
    }
  }
  return failures;
}

/**
 * Red/green self-test: builds a deliberately broken fixture (unbalanced
 * fence, dead link, wrong Node/pnpm claims) and asserts the validator flags
 * it, then a valid fixture and asserts it passes. Exercises the same
 * validate() the real run uses.
 */
function selfTest() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "docs-check-"));
  try {
    fs.mkdirSync(path.join(dir, "docs", "guide"), { recursive: true });
    fs.writeFileSync(
      path.join(dir, "package.json"),
      JSON.stringify({
        version: "1.2.3",
        engines: { node: ">=22" },
        packageManager: "pnpm@12.4.2",
      }),
    );
    fs.writeFileSync(
      path.join(dir, "docs", "guide", "ok.md"),
      "# ok\n\n```bash\npnpm install\n```\n",
    );

    // RED arm: everything broken.
    fs.writeFileSync(
      path.join(dir, "README.md"),
      [
        "# red",
        "",
        "Node.js 20+",
        "pnpm 9.0.0 via corepack",
        "",
        "```bash",
        "pnpm install",
        "", // unbalanced fence
        "[dead link](docs/guide/missing.md)",
        "",
      ].join("\n"),
    );
    const red = validate(dir);
    const redOk =
      red.some((f) => f.includes("never closed")) &&
      red.some((f) => f.includes("broken local link")) &&
      red.some((f) => f.includes('"Node.js 20+"')) &&
      red.some((f) => f.includes('"pnpm 9.0.0"'));
    if (!redOk) {
      console.error("self-test RED arm failed; validator reported:");
      for (const f of red) console.error(`  ${f}`);
      return false;
    }

    // GREEN arm: everything fixed.
    fs.writeFileSync(
      path.join(dir, "README.md"),
      [
        "# green",
        "![Version](https://img.shields.io/badge/version-1.2.3-blue.svg)",
        "",
        "Node.js 22+",
        "pnpm 12.4.2 via corepack",
        "",
        "```bash",
        "pnpm install",
        "```",
        "",
        "[guide](docs/guide/ok.md)",
        "",
      ].join("\n"),
    );
    const green = validate(dir);
    if (green.length > 0) {
      console.error("self-test GREEN arm failed; validator reported:");
      for (const f of green) console.error(`  ${f}`);
      return false;
    }

    // Citation rule arms. GREEN: every citation form resolves against a real
    // file in the fixture tree. RED: a citation naming an absent symbol and one
    // naming a missing file must both fail, and the failure must quote the span.
    fs.mkdirSync(path.join(dir, "src", "lib"), { recursive: true });
    fs.writeFileSync(
      path.join(dir, "src", "lib", "fixture.ts"),
      [
        "export function presentSymbol(): string {",
        '  return "ok";',
        "}",
        "",
        'export const ROUTE_PATH = "/api/fixture";',
        "",
        "export function mount(app) {",
        "  app.use(ROUTE_PATH, handler);",
        "}",
        "",
      ].join("\n"),
    );
    fs.writeFileSync(
      path.join(dir, "src", "lib", "fixture.test.ts"),
      ['describe("fixture suite", () => {', "  it.todo('x');", "});", ""].join("\n"),
    );
    fs.writeFileSync(path.join(dir, "FIXTURE-NOTES.md"), "# notes\n\ncitation fixture text\n");
    const citeDoc = path.join(dir, "docs", "guide", "citations.md");
    const greenCitations = [
      "# citations",
      "",
      "`src/lib/fixture.ts#presentSymbol` symbol form",
      "`src/lib/fixture.ts#route:/api/fixture` route form",
      "`src/lib/fixture.test.ts#test:fixture suite` test form",
      "`FIXTURE-NOTES.md#text:citation fixture text` text form",
      "Prose is untouched: see src/lib/fixture.ts:12 and `presentSymbol`.",
      "",
    ].join("\n");
    fs.writeFileSync(citeDoc, greenCitations);
    const citationGreen = validate(dir);
    if (citationGreen.length > 0) {
      console.error("self-test citation GREEN arm failed; validator reported:");
      for (const f of citationGreen) console.error(`  ${f}`);
      return false;
    }
    fs.writeFileSync(
      citeDoc,
      [
        "# citations",
        "",
        "`src/lib/fixture.ts#absentSymbol` names a symbol the file lacks",
        "`src/lib/missing.ts#presentSymbol` names a file that does not exist",
        "`src/lib/fixture.ts#route:/api/absent` names a route the file lacks",
        "`src/lib/fixture.test.ts#test:absent suite` names a suite the file lacks",
        "",
      ].join("\n"),
    );
    const citationRed = validate(dir);
    const citationRedOk =
      citationRed.length === 4 &&
      citationRed.every((f) => f.includes("does not resolve")) &&
      citationRed.some((f) => f.includes("`src/lib/fixture.ts#absentSymbol`")) &&
      citationRed.some((f) => f.includes("`src/lib/missing.ts#presentSymbol`")) &&
      citationRed.some((f) => f.includes("`src/lib/fixture.ts#route:/api/absent`")) &&
      citationRed.some((f) => f.includes("`src/lib/fixture.test.ts#test:absent suite`"));
    if (!citationRedOk) {
      console.error("self-test citation RED arm failed; validator reported:");
      for (const f of citationRed) console.error(`  ${f}`);
      return false;
    }
    fs.writeFileSync(citeDoc, greenCitations);

    // CHANGELOG.md is in the scan set (not only README + docs/**): an
    // unbalanced fence there must fail, and the closed form must pass.
    const changelogDoc = path.join(dir, "CHANGELOG.md");
    fs.writeFileSync(
      changelogDoc,
      ["# Changelog", "", "```bash", "pnpm install", ""].join("\n"),
    );
    const changelogRed = validate(dir);
    if (
      !changelogRed.some(
        (f) => f.startsWith("CHANGELOG.md:") && f.includes("never closed"),
      )
    ) {
      console.error("self-test CHANGELOG RED arm failed; validator reported:");
      for (const f of changelogRed) console.error(`  ${f}`);
      return false;
    }
    fs.writeFileSync(
      changelogDoc,
      ["# Changelog", "", "```bash", "pnpm install", "```", ""].join("\n"),
    );
    const changelogGreen = validate(dir);
    if (changelogGreen.length > 0) {
      console.error("self-test CHANGELOG GREEN arm failed; validator reported:");
      for (const f of changelogGreen) console.error(`  ${f}`);
      return false;
    }

    // RED arm: bump only package.json; the previously valid badge must fail.
    const fixturePkg = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8"));
    fixturePkg.version = "1.2.4";
    fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify(fixturePkg));
    const versionRed = validate(dir);
    if (versionRed.length !== 1 || !versionRed[0].includes("version badge")) {
      console.error("self-test version RED arm failed:", versionRed);
      return false;
    }
    console.log(
      "self-test: RED arms flagged 4 defect classes + version drift + 4 unresolvable " +
        "citation forms + a CHANGELOG fence, every GREEN arm passed",
    );
    return true;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function main() {
  // `pnpm docs:check` runs the red/green fixtures first, so a rule that can
  // never fire is caught before the real tree is graded.
  if (!process.argv.includes("--no-self-test")) {
    if (!selfTest()) process.exit(1);
    if (process.argv.includes("--self-test")) process.exit(0);
  } else if (process.argv.includes("--self-test")) {
    process.exit(1);
  }
  const failures = validate(ROOT);
  if (failures.length > 0) {
    console.error(`docs-check: ${failures.length} problem(s) found:`);
    for (const f of failures) console.error(`  ${f}`);
    process.exit(1);
  }
  const docsCount = collectMarkdown(path.join(ROOT, "docs")).length;
  console.log(
    `docs-check: OK — README.md + CHANGELOG.md + ${docsCount} docs/*.md files: ` +
      "fences balanced, local links resolve, Node/pnpm claims match package.json, " +
      "evidence citations resolve by symbol",
  );
}

main();
