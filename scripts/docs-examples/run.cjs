#!/usr/bin/env node
/**
 * DOCS-EXAMPLES-001 — documented example harness.
 *
 * Every fenced ```bash block in docs/api/http-api.md and
 * docs/guide/cli-reference.md is looked up in
 * scripts/docs-examples/classifications.json, which decides whether the block
 * is EXECUTED verbatim against a scratch fixture or SKIPPED with a
 * machine-readable reason code. The table is keyed "<doc>:<opening-fence-line>"
 * and each entry carries {mode: "execute"|"skip", reason?: SKIP_CODE,
 * claim: what the block states, checks?: the assertions that claim implies}.
 * There is no line list in this file: the table
 * is the only source of truth, so a block with no entry is UNCLASSIFIED and
 * fails the suite, and any executed block that does not do what it documents
 * fails too.
 *
 * Output contract (one line per block + one summary line):
 *   PASS|SKIP|FAIL <doc>:<line> <detail>
 *   blocks=N executed=X skipped=Y failed=Z unclassified=0
 * Exit 1 when any block is unclassified or FAILs.
 *
 * The daemon and the `duckbrain` CLI run from SOURCE (tsx), never the stale
 * gitignored dist/ tree, so a defect injected into src/ is actually observed —
 * that is what makes the RED arm of the ?select= projection catchable.
 *
 * Isolation: daemon, CLI, fixtures and HOME all live under one scratch
 * directory. Two host facilities are shared read-only because an offline run
 * cannot build them: the DuckDB extension cache (~/.duckdb — the keyword index
 * is the `fts` extension) and the git/curl binaries.
 */
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawn, spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '../..');
const docs = ['docs/api/http-api.md', 'docs/guide/cli-reference.md'];
const TSX = path.join(root, 'node_modules', 'tsx', 'dist', 'cli.mjs');
const DUCK_TARGET = path.join(root, 'bin', 'duckbrain.ts');
const FIXED_ID = 'a1b2c3d4-e5f6-7890-abcd-ef1234567890';
const BLOCK_TIMEOUT_MS = 60_000;

/** The only skip codes a classification may use. */
const SKIP_CODES = new Set([
  'SYSTEMD_HOST_SERVICE',
  'REMOTE_SSH',
  'REMOTE_GIT',
  'EXTERNAL_S3',
  'PLACEHOLDER_CREDENTIAL',
  'NEEDS_EXTERNAL_NETWORK',
  'NON_EXECUTABLE_PSEUDOCODE',
  'INTERACTIVE_TTY',
]);

const table = JSON.parse(
  fs.readFileSync(path.join(__dirname, 'classifications.json'), 'utf8'),
);

// ---------------------------------------------------------------------------
// Scratch fixture
// ---------------------------------------------------------------------------
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'duckbrain-doc-examples-'));
const portFile = path.join(scratch, 'port');
const nsRoot = path.join(scratch, 'namespaces');
const shimDir = path.join(scratch, 'bin');
const headerFile = path.join(scratch, 'headers.http');
const mkd = (...p) => { const d = path.join(nsRoot, ...p); fs.mkdirSync(d, { recursive: true }); return d; };

function seedFixture() {
  // default namespace: one concept memory at a FIXED id + key so the
  // GET-by-key / GET-by-id / DELETE examples answer what the docs show, and a
  // September partition so `squash --partition=<domain>/<YYYY-MM>` has a target.
  const concept = mkd('default', 'concept', '2026-08');
  fs.writeFileSync(path.join(concept, 'current.jsonl'), JSON.stringify({
    id: FIXED_ID, key: '/projects/myapp/database', domain: 'concept',
    timestamp: '2026-08-01T00:00:00.000Z', author: 'alice@example.com', action: 'add',
    embedding_text: 'Using PostgreSQL', content: 'Using PostgreSQL',
    attributes: { author: 'alice', confidence: 'high' },
  }) + '\n');
  fs.writeFileSync(path.join(nsRoot, 'default', 'manifest.json'),
    JSON.stringify({ partitions: ['concept/2026-08'], lastUpdated: new Date().toISOString() }));

  // my-ns: declared `items` table (id/name/qty/meta) with 120 rows, ids 10..129
  // so the insert examples (ids 1,2,3) and the patch/delete example (pk=2) run
  // clean. Twelve rows are `widget-*` with qty >= 10, which is what the
  // documented `X-Total-Count: 12` and `Content-Range: 10-19/120` report.
  const itemsDir = mkd('my-ns', 'tables');
  fs.writeFileSync(path.join(itemsDir, 'items.table.json'), JSON.stringify({
    name: 'items', format: 'jsonl-objects',
    columns: [
      { name: 'id', type: 'integer' }, { name: 'name', type: 'varchar' },
      { name: 'qty', type: 'integer' }, { name: 'meta', type: 'json' },
    ],
    primary: 'id', glob: 'tables/items.jsonl',
  }));
  const rows = [];
  for (let id = 10; id <= 129; id++) {
    const widget = id <= 21;
    rows.push(JSON.stringify({
      id,
      name: widget ? `widget-${id}` : `gadget-${id}`,
      qty: widget ? id : 5,
      meta: { color: widget ? 'red' : 'green' },
    }));
  }
  fs.writeFileSync(path.join(itemsDir, 'items.jsonl'), rows.join('\n') + '\n');
  spawnSync('git', ['init', '-q'], { cwd: path.join(nsRoot, 'my-ns') });

  // my-project: git-inited namespace for the realtime change-feed examples.
  const mp = mkd('my-project');
  spawnSync('git', ['init', '-q'], { cwd: mp });
  spawnSync('git', ['-c', 'user.email=d@l', '-c', 'user.name=d', 'commit', '--allow-empty', '-q', '-m', 'init'], { cwd: mp });
  fs.writeFileSync(path.join(mp, 'manifest.json'),
    JSON.stringify({ partitions: [], lastUpdated: new Date().toISOString() }));

  // orphaned-ns: a registered mapping whose directory exists, so the DELETE
  // namespace example runs the documented 200 path (a bare on-disk dir has no
  // mapping and the route answers 404 NOT_FOUND).
  mkd('orphaned-ns');
  fs.writeFileSync(path.join(scratch, 'config.json'),
    JSON.stringify({ namespaceMappings: { 'orphaned-ns': 'namespaces/orphaned-ns' } }));

  // taskboard: declared `cards` table so `token create --table-grant=cards=read` validates.
  const tb = mkd('taskboard', 'tables');
  fs.writeFileSync(path.join(tb, 'cards.table.json'), JSON.stringify({
    name: 'cards', format: 'jsonl-objects',
    columns: [{ name: 'id', type: 'integer' }], primary: 'id', glob: 'tables/cards.jsonl',
  }));
  fs.writeFileSync(path.join(tb, 'cards.jsonl'), '');

  // INT-CI-104 — the two cli-reference.md fences that name host-only
  // namespaces execute against seeded stand-ins instead of failing with
  // "Namespace ... does not exist". `coding-hermes` carries one /project/ key
  // for the `list-keys --namespace=coding-hermes --prefix=/project/` example;
  // `hermes-telemetry` carries one /usage/ row so `SELECT count(*)` answers 1
  // and the `cost-series` template projects its day + estimated cost
  // (attributes.$.date + embedding_text.$.totals.estimated_cost_usd).
  const ch = mkd('coding-hermes', 'event', '2026-08');
  fs.writeFileSync(path.join(ch, 'current.jsonl'), JSON.stringify({
    id: 'b2c3d4e5-f6a7-8901-bcde-f12345678901', key: '/project/duckbrain/ci', domain: 'event',
    timestamp: '2026-08-01T00:00:00.000Z', author: 'foreman@duckbrain.local', action: 'add',
    embedding_text: 'Tick evidence for the coding-hermes fleet', content: 'Tick evidence for the coding-hermes fleet',
    attributes: { author: 'foreman' },
  }) + '\n');
  fs.writeFileSync(path.join(nsRoot, 'coding-hermes', 'manifest.json'),
    JSON.stringify({ partitions: ['event/2026-08'], lastUpdated: new Date().toISOString() }));
  const ht = mkd('hermes-telemetry', 'event', '2026-08');
  fs.writeFileSync(path.join(ht, 'current.jsonl'), JSON.stringify({
    id: 'c3d4e5f6-a7b8-9012-cdef-123456789012', key: '/usage/2026-01-02', domain: 'event',
    timestamp: '2026-08-01T00:00:00.000Z', author: 'telemetry@duckbrain.local', action: 'add',
    embedding_text: '{"totals":{"estimated_cost_usd":1.25}}', content: '{"totals":{"estimated_cost_usd":1.25}}',
    attributes: { date: '2026-01-02', kind: 'usage' },
  }) + '\n');
  fs.writeFileSync(path.join(nsRoot, 'hermes-telemetry', 'manifest.json'),
    JSON.stringify({ partitions: ['event/2026-08'], lastUpdated: new Date().toISOString() }));

  // git identity so `git bare` (health check) and namespace git-init succeed.
  fs.writeFileSync(path.join(scratch, '.gitconfig'),
    '[user]\n\tname = Docs Examples\n\temail = docs@duckbrain.local\n');

  // The keyword index is DuckDB's `fts` extension. INSTALL needs the network,
  // so reuse the host's extension cache read-only instead of fetching.
  const hostDuckdb = path.join(os.homedir(), '.duckdb');
  if (fs.existsSync(path.join(hostDuckdb, 'extensions'))) {
    fs.symlinkSync(hostDuckdb, path.join(scratch, '.duckdb'), 'dir');
  } else {
    console.log('WARN no ~/.duckdb extension cache: keyword-search examples may fail to load fts');
  }

  // Shims: `duckbrain` runs the CLI from source; `curl` records response
  // headers (status codes) without changing what the block itself prints.
  fs.mkdirSync(shimDir, { recursive: true });
  fs.writeFileSync(path.join(shimDir, 'duckbrain'),
    `#!/bin/sh\nexec node ${TSX} ${DUCK_TARGET} "$@"\n`, { mode: 0o755 });
  // --dump-header truncates its target, so dump to a temp file and append it:
  // the runner then sees every curl in the block, in order.
  fs.writeFileSync(path.join(shimDir, 'curl'), [
    '#!/bin/sh',
    'tmp="${DOCS_EXAMPLES_HEADERS:?}.part"',
    '/usr/bin/curl -D "$tmp" "$@"',
    'rc=$?',
    'cat "$tmp" >> "$DOCS_EXAMPLES_HEADERS" 2>/dev/null',
    'rm -f "$tmp"',
    'exit $rc',
    '',
  ].join('\n'), { mode: 0o755 });
}

const baseEnv = {
  ...process.env,
  HOME: scratch,
  TMPDIR: scratch,
  PATH: `${shimDir}:${process.env.PATH}`,
  GIT_AUTHOR_NAME: 'Docs Examples',
  GIT_AUTHOR_EMAIL: 'docs@duckbrain.local',
  GIT_COMMITTER_NAME: 'Docs Examples',
  GIT_COMMITTER_EMAIL: 'docs@duckbrain.local',
  NODE_OPTIONS: `--require=${path.join(__dirname, 'port-preload.cjs')}`,
  DOCS_EXAMPLES_PORT_FILE: portFile,
  DOCS_EXAMPLES_HEADERS: headerFile,
  DUCKBRAIN_HOME_ROOT: scratch,
  DUCKBRAIN_DATA_DIR: scratch,
  DUCKBRAIN_NAMESPACES_PATH: nsRoot,
  DUCKBRAIN_CONFIG_PATH: path.join(scratch, 'config.json'),
  DUCKBRAIN_EMBEDDING_PROVIDER: 'openai',
  DUCKBRAIN_EMBEDDING_API_KEY: '',
  NO_COLOR: '1',
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
const delay = (ms) => new Promise((r) => setTimeout(r, ms));

function sh(code, { timeout = BLOCK_TIMEOUT_MS } = {}) {
  const r = spawnSync('bash', ['-e', '-o', 'pipefail', '-c', code], {
    cwd: scratch, env: baseEnv, encoding: 'utf8', timeout, maxBuffer: 16 * 1024 * 1024,
  });
  return { status: r.status, signal: r.signal, stdout: r.stdout || '', stderr: r.stderr || '' };
}

/** HTTP statuses of the curl calls in this block, in order. */
function statuses() {
  if (!fs.existsSync(headerFile)) return [];
  return [...fs.readFileSync(headerFile, 'utf8').matchAll(/^HTTP\/[\d.]+ (\d{3})/gm)]
    .map((m) => Number(m[1]));
}

function tail(text, n = 3) {
  return String(text || '').split('\n').map((l) => l.trim()).filter(Boolean).slice(-n).join(' | ');
}

function extractBlocks() {
  const blocks = [];
  for (const doc of docs) {
    const original = fs.readFileSync(path.join(root, doc), 'utf8');
    const text = original.replace(/^> ?/gm, ''); // unwrap blockquoted fences without shifting lines
    for (const m of text.matchAll(/^```bash[^\S\n]*\n([\s\S]*?)^```[^\S\n]*$/gm)) {
      blocks.push({ doc, line: text.slice(0, m.index).split('\n').length, code: m[1] });
    }
  }
  return blocks;
}

/** Everything the block itself claims, checked against what actually happened. */
function checkBlock(entry, result, seen) {
  const c = entry.checks || {};
  const problems = [];
  const exit = result.status === null ? -1 : result.status;
  if (c.expectExit !== undefined) {
    if (exit !== c.expectExit) problems.push(`exit ${exit}, documented ${c.expectExit}: ${tail(result.stderr)}`);
  } else if (!(c.allowExit || [0]).includes(exit)) {
    problems.push(result.signal
      ? `aborted by ${result.signal}: ${tail(result.stderr)}`
      : `exit ${exit}: ${tail(result.stderr)}`);
  }
  if (c.status !== undefined) {
    const last = seen.length ? seen[seen.length - 1] : undefined;
    if (last !== c.status) problems.push(`last HTTP status ${last}, documented ${c.status}`);
  }
  if (c.statusIn) {
    const last = seen.length ? seen[seen.length - 1] : undefined;
    if (!c.statusIn.includes(last)) problems.push(`last HTTP status ${last}, documented ${JSON.stringify(c.statusIn)}`);
  }
  if (c.statuses) {
    if (JSON.stringify(seen) !== JSON.stringify(c.statuses)) {
      problems.push(`HTTP statuses ${JSON.stringify(seen)}, documented ${JSON.stringify(c.statuses)}`);
    }
  }
  const headers = fs.existsSync(headerFile) ? fs.readFileSync(headerFile, 'utf8').toLowerCase() : '';
  for (const needle of c.headers || []) {
    if (!headers.includes(needle.toLowerCase())) problems.push(`response header missing: ${needle}`);
  }
  for (const re of c.stdout || []) {
    if (!new RegExp(re, 'im').test(result.stdout)) problems.push(`stdout !~ /${re}/: ${tail(result.stdout)}`);
  }
  for (const re of c.stderr || []) {
    if (!new RegExp(re, 'im').test(result.stderr)) problems.push(`stderr !~ /${re}/: ${tail(result.stderr)}`);
  }
  for (const file of c.files || []) {
    if (!fs.existsSync(path.join(scratch, file))) problems.push(`file not written: ${file}`);
  }
  return problems;
}

// ---------------------------------------------------------------------------
// Boot the daemon and run the suite
// ---------------------------------------------------------------------------
let PORT = 0;
const daemon = spawn(process.execPath, [TSX, DUCK_TARGET, 'http', '--port=0', '--auth=none'],
  { cwd: scratch, env: baseEnv, stdio: ['ignore', 'pipe', 'pipe'] });
let log = '';
daemon.stderr.on('data', (d) => { log += d; });
daemon.stdout.on('data', (d) => { log += d; });

async function boot() {
  for (let i = 0; i < 600; i++) {
    if (daemon.exitCode !== null) throw new Error(`daemon exited ${daemon.exitCode}: ${log.slice(-3000)}`);
    if (fs.existsSync(portFile)) {
      const p = Number(fs.readFileSync(portFile, 'utf8'));
      try { const r = await fetch(`http://127.0.0.1:${p}/health`); if (r.ok || r.status === 503) { PORT = p; return; } } catch {}
    }
    await delay(100);
  }
  throw new Error(`daemon failed to start: ${log.slice(-3000)}`);
}

async function main() {
  seedFixture();
  await boot();
  // `consolidate --write-digest` posts to the documented API URL.
  baseEnv.DUCKBRAIN_API_URL = `http://127.0.0.1:${PORT}`;
  baseEnv.DUCKBRAIN_API_KEY = 'docs-examples-scratch-key';

  const blocks = extractBlocks();
  const keys = new Set(blocks.map((b) => `${b.doc}:${b.line}`));

  // Every discovered block must be classified before anything runs.
  let unclassified = 0;
  for (const key of keys) {
    const entry = table[key];
    if (!entry) {
      console.log(`FAIL ${key} unclassified: no entry in scripts/docs-examples/classifications.json`);
      unclassified++;
    } else if (entry.mode !== 'execute' && entry.mode !== 'skip') {
      console.log(`FAIL ${key} invalid mode "${entry.mode}" (execute|skip)`);
      unclassified++;
    } else if (entry.mode === 'skip' && !SKIP_CODES.has(entry.reason)) {
      console.log(`FAIL ${key} invalid skip reason "${entry.reason}"`);
      unclassified++;
    }
  }
  for (const key of Object.keys(table)) {
    if (!keys.has(key)) console.log(`STALE ${key} classified but no such block exists`);
  }

  let executed = 0;
  let skipped = 0;
  let failed = 0;

  for (const b of blocks) {
    const key = `${b.doc}:${b.line}`;
    const entry = table[key];
    if (!entry) continue; // already reported as unclassified
    if (entry.mode === 'skip') {
      console.log(`SKIP ${key} ${entry.reason}`);
      skipped++;
      continue;
    }
    fs.writeFileSync(headerFile, '');
    const code = b.code.replaceAll('http://localhost:3000', `http://127.0.0.1:${PORT}`);
    const result = sh(code);
    if (result.signal === 'SIGTERM' || (result.status === null && !result.signal)) {
      console.log(`FAIL ${key} timed out after ${BLOCK_TIMEOUT_MS}ms`);
      failed++;
      continue;
    }
    const seen = statuses();
    const problems = checkBlock(entry, result, seen);
    if (problems.length) {
      console.log(`FAIL ${key} ${problems.join(' ;; ')}`);
      failed++;
    } else {
      console.log(`PASS ${key} ${seen.length ? `${seen.join(',')} ok` : 'exit 0'}`);
      executed++;
    }
  }

  console.log(`blocks=${blocks.length} executed=${executed} skipped=${skipped} failed=${failed} unclassified=${unclassified}`);
  if (failed || unclassified) process.exitCode = 1;

  daemon.kill('SIGTERM');
  await Promise.race([new Promise((r) => daemon.once('close', r)), delay(3000)]);
  if (daemon.exitCode === null) daemon.kill('SIGKILL');
}

main().catch((e) => { console.error(e.stack); process.exitCode = 1; }).finally(() => {
  setTimeout(() => { try { fs.rmSync(scratch, { recursive: true, force: true }); } catch {} }, 300);
});
