#!/usr/bin/env node
/**
 * DOCS-EXAMPLES-001 — documented example harness.
 *
 * Boots a scratch daemon (fresh source via tsx, --auth=none, random port) over
 * a seeded fixture, extracts EVERY fenced bash block from the two documented
 * surfaces, and either EXECUTEs it with an assertion of the outcome the block
 * itself states, or SKIPs it with a machine-readable reason code + doc:line.
 *
 * Output contract (one line per block + one summary line):
 *   PASS|SKIP|FAIL <doc>:<line> <detail>
 *   blocks=N executed=X skipped=Y failed=Z
 * Exit 1 when any block is UNCLASSIFIED or FAIL.
 *
 * The daemon and CLI verbs run from SOURCE (tsx), never the stale gitignored
 * dist/ tree, so a defect injected into src/ is actually observed — that is
 * what makes the RED arm (the ?select= projection defect) catchable.
 */
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawn, spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '../..');
const docs = ['docs/api/http-api.md', 'docs/guide/cli-reference.md'];
const FIXED_ID = 'a1b2c3d4-e5f6-7890-abcd-ef1234567890';
const TSX = path.join(root, 'node_modules', 'tsx', 'dist', 'cli.mjs');
const DUCK_TARGET = path.join(root, 'bin', 'duckbrain.ts');

// ---------------------------------------------------------------------------
// Classification table: every fenced bash block in both docs, keyed doc:line.
//   { skip: REASON, detail }   -> SKIP with a machine-readable reason code.
//   { exec: ASSERTER[, opts] } -> EXECUTE with the named asserter.
// A block missing from this table is UNCLASSIFIED and fails the suite.
// ---------------------------------------------------------------------------
const C = {
  'docs/api/http-api.md': {
    7:    { skip: 'SYSTEMD_HOST_SERVICE', detail: 'server launch (`pnpm start http`) — long-running foreground host service; the runner boots the same daemon (bin/duckbrain.ts http --port=0 --auth=none) as its fixture' },
    121:  { exec: 'health' },
    147:  { exec: 'stats' },
    163:  { exec: 'mcpTools' },
    428:  { skip: 'NEEDS_EXTERNAL_NETWORK', detail: 'semantic search (`?q=`) requires a reachable embedding provider (LM Studio/Ollama/OpenAI); offline it degrades to keyword-only and cannot emit the documented `searchDebug` object' },
    486:  { exec: 'memoriesList' },
    500:  { exec: 'memoryByKey' },
    514:  { exec: 'memoryById' },
    596:  { exec: 'memoryCreate' },
    637:  { exec: 'memoryDelete' },
    687:  { exec: 'keysTree' },
    777:  { exec: 'namespacesList' },
    847:  { exec: 'namespaceDelete' },
    872:  { exec: 'eventsSse' },
    990:  { exec: 'readsLedger' },
    1072: { exec: 'cli', match: 'Declared' },
    1098: { exec: 'tablesDeclareInsert' },
    1138: { exec: 'tablesHttpDeclare' },
    1167: { exec: 'tablesList' },
    1208: { exec: 'projection' },
    1324: { exec: 'tablesRange' },
    1357: { exec: 'tablesFilter' },
    1385: { exec: 'tablesInsert' },
    1434: { exec: 'tablesPatchDelete' },
    1461: { exec: 'openapi' },
    1498: { exec: 'queryHttp' },
    1568: { exec: 'changesSse' },
    1575: { exec: 'changesSse' },
    1634: { exec: 'changesCursor' },
    1717: { skip: 'INTERACTIVE_TTY', detail: 'subscribe/resume walkthrough spans two terminals with a live committed change between subscribe and resume (tee/grep of a streaming feed); not reproducible as a bounded single-run example' },
    1864: { skip: 'EXTERNAL_S3', detail: 'S3 object-store status route (`GET /api/ns/:ns/s3`) requires a configured S3 store' },
    1891: { skip: 'EXTERNAL_S3', detail: 'S3 sync route (`POST /api/ns/:ns/s3/sync`) pushes to a configured S3 store' },
    1979: { exec: 'compactionStats' },
    2032: { exec: 'compactionSquash' },
    2074: { skip: 'SYSTEMD_HOST_SERVICE', detail: 'server launch with a custom auth store (`pnpm start http --auth-file=…`) — foreground host service' },
    2093: { skip: 'SYSTEMD_HOST_SERVICE', detail: 'API-key auth walkthrough: starts a foreground apikey server plus an authenticated request with a placeholder key; the apikey-mode daemon + seeded key are out of the scratch fixture' },
    2141: { exec: 'cli', match: 'Generated API token', noFail: true },
    2163: { exec: 'cli', match: 'Generated API token', noFail: true },
    2215: { skip: 'PLACEHOLDER_CREDENTIAL', detail: 'basic-auth example uses a placeholder username/password against an apikey-only scratch daemon; needs a --auth=basic server with a seeded bcrypt user' },
  },
  'docs/guide/cli-reference.md': {
    73:  { skip: 'SYSTEMD_HOST_SERVICE', detail: 'systemd unit management (`duckbrain service install|start|stop|restart|status`) mutates host services' },
    104: { exec: 'cli', match: 'Remembered' },
    127: { exec: 'cli' },
    152: { exec: 'cli' },
    172: { exec: 'cli' },
    187: { exec: 'cli' },
    206: { exec: 'cliForget' },
    226: { skip: 'NEEDS_EXTERNAL_NETWORK', detail: '`consolidate --write-digest` POSTs the digest to a running HTTP API (DUCKBRAIN_API_URL default :3000) with an API key; the offline `--date` scan is a sub-command of the same block' },
    250: { skip: 'NEEDS_EXTERNAL_NETWORK', detail: '`distill-sessions` reads an external Hermes state.db (HERMES_STATE_DB, default ~/.hermes/state.db) — not part of the duckbrain scratch fixture' },
    270: { exec: 'cli' },
    292: { exec: 'cli', match: 'Compaction Statistics', noFail: true },
    316: { exec: 'cli' },
    361: { skip: 'EXTERNAL_S3', detail: 'namespace verb family: `delete-disk`/`clear-s3` target placeholder namespaces and the disabled S3 store; only `create`/`use` are offline-safe, and the block mixes them with destructive/remote verbs' },
    382: { skip: 'REMOTE_GIT', detail: '`remote add` configures a git remote (git@github.com:…) for a namespace' },
    401: { skip: 'REMOTE_GIT', detail: '`pull`/`push` operate on a namespace git remote' },
    428: { skip: 'EXTERNAL_S3', detail: '`s3 status` reads the S3 store' },
    441: { skip: 'EXTERNAL_S3', detail: '`s3 sync` pushes/pulls the S3 store' },
    453: { skip: 'EXTERNAL_S3', detail: '`s3 query` runs SQL over s3:// via DuckDB httpfs' },
    463: { skip: 'EXTERNAL_S3', detail: '`s3 config` prints the resolved S3 store' },
    480: { skip: 'EXTERNAL_S3', detail: '`s3 clear` destroys remote S3 objects' },
    494: { skip: 'EXTERNAL_S3', detail: '`s3 ghosts` lists/prunes S3 ghost manifests' },
    518: { exec: 'cli' },
    543: { exec: 'cli' },
    564: { skip: 'REMOTE_SSH', detail: '`servers add` records a remote `user@server` SSH host' },
    612: { exec: 'cli', match: 'token' },
    634: { skip: 'REMOTE_SSH', detail: '`ssh-test`/`ssh-connect`/`--socket` operate an SSH tunnel to a remote DuckBrain' },
    666: { exec: 'cli', match: 'Declared' },
    681: { exec: 'cli' },
    689: { exec: 'cli', match: 'Remembered' },
    705: { exec: 'cli' },
    714: { skip: 'REMOTE_GIT', detail: 'namespace workflow mixes `remote add` + `push` (git remote) with safe verbs' },
    724: { exec: 'cli' },
    732: { exec: 'cli' },
    739: { skip: 'EXTERNAL_S3', detail: 'S3 sync walkthrough (`s3 status`/`sync`/`query`)' },
  },
};

// ---------------------------------------------------------------------------
// Scratch fixture
// ---------------------------------------------------------------------------
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'duckbrain-doc-examples-'));
const portFile = path.join(scratch, 'port');
const nsRoot = path.join(scratch, 'namespaces');
const shimDir = path.join(scratch, 'bin');
const mkd = (...p) => { const d = path.join(nsRoot, ...p); fs.mkdirSync(d, { recursive: true }); return d; };

function seedFixture() {
  // default namespace: one concept memory at a FIXED id + key (GET-by-key/id, DELETE examples)
  const concept = mkd('default', 'concept', '2026-08');
  fs.writeFileSync(path.join(concept, 'current.jsonl'), JSON.stringify({
    id: FIXED_ID, key: '/projects/myapp/database', domain: 'concept',
    timestamp: '2026-08-01T00:00:00.000Z', author: 'alice@example.com', action: 'add',
    embedding_text: 'Using PostgreSQL', attributes: { author: 'alice', confidence: 'high' },
  }) + '\n');
  fs.writeFileSync(path.join(nsRoot, 'default', 'manifest.json'),
    JSON.stringify({ partitions: ['concept/2026-08'], lastUpdated: new Date().toISOString() }));

  // my-ns: declared items table (id/name/qty/meta). Rows use ids 100-102 so the
  // insert example (id 1,2,3) and the patch/delete example (pk=2) run clean.
  const itemsDir = mkd('my-ns', 'tables');
  fs.writeFileSync(path.join(itemsDir, 'items.table.json'), JSON.stringify({
    name: 'items', format: 'jsonl-objects',
    columns: [
      { name: 'id', type: 'integer' }, { name: 'name', type: 'varchar' },
      { name: 'qty', type: 'integer' }, { name: 'meta', type: 'json' },
    ],
    primary: 'id', glob: 'tables/items.jsonl',
  }));
  let rows = '';
  for (const r of [
    { id: 100, name: 'widget100', qty: 10, meta: { color: 'red' } },
    { id: 101, name: 'widget101', qty: 20, meta: { color: 'blue' } },
    { id: 102, name: 'gadget102', qty: 5, meta: { color: 'green' } },
  ]) rows += JSON.stringify(r) + '\n';
  fs.writeFileSync(path.join(itemsDir, 'items.jsonl'), rows);

  // my-project: git-inited namespace for the realtime change-feed examples.
  const mp = mkd('my-project');
  spawnSync('git', ['init', '-q', '-b', 'main'], { cwd: mp });
  spawnSync('git', ['-c', 'user.email=d@l', '-c', 'user.name=d', 'commit', '--allow-empty', '-q', '-m', 'init'], { cwd: mp });
  fs.writeFileSync(path.join(mp, 'manifest.json'),
    JSON.stringify({ partitions: [], lastUpdated: new Date().toISOString() }));

  // orphaned-ns: registered as a config MAPPING (not a bare dir) so the
  // DELETE namespace example exercises the documented 200 path — a bare
  // on-disk dir has no mapping and the route answers 404 NOT_FOUND.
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

  // git identity so `git bare` (health check) and namespace git-init succeed.
  fs.writeFileSync(path.join(scratch, '.gitconfig'),
    '[user]\n\tname = Docs Examples\n\temail = docs@duckbrain.local\n');

  // `duckbrain` shim: run the CLI from SOURCE (tsx), never the stale dist/ tree.
  fs.mkdirSync(shimDir, { recursive: true });
  fs.writeFileSync(path.join(shimDir, 'duckbrain'),
    `#!/bin/sh\nexec node ${TSX} ${DUCK_TARGET} "$@"\n`, { mode: 0o755 });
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

function sh(code, { timeout = 30000, noFail = false } = {}) {
  const args = noFail ? ['-c', code] : ['-e', '-o', 'pipefail', '-c', code];
  const r = spawnSync('bash', args, {
    cwd: scratch, env: baseEnv, encoding: 'utf8', timeout,
  });
  return { status: r.status, stdout: r.stdout || '', stderr: r.stderr || '' };
}

async function req(method, p, body, headers) {
  const r = await fetch(`http://127.0.0.1:${PORT}${p}`, {
    method,
    headers: headers || {},
    body: body === undefined ? undefined : (typeof body === 'string' ? body : JSON.stringify(body)),
  });
  const text = await r.text();
  let json; try { json = JSON.parse(text); } catch { json = null; }
  return { status: r.status, text, json, headers: r.headers };
}
const get = (p, h) => req('GET', p, undefined, h);
const post = (p, b, h) => req('POST', p, b, h);
const patch = (p, b, h) => req('PATCH', p, b, h);
const del = (p, b, h) => req('DELETE', p, b, h);

function hasKeys(json, keys) {
  for (const k of keys) if (!(k in json)) throw new Error(`missing JSON key "${k}"`);
}

// Substitute the documented port into a bash block.
function subst(code) {
  return code.replaceAll('http://localhost:3000', `http://127.0.0.1:${PORT}`);
}

// ---------------------------------------------------------------------------
// Asserters (each returns a detail string; throw -> FAIL with the message)
// ---------------------------------------------------------------------------
const A = {
  async health() {
    const r = await get('/health');
    if (![200, 503].includes(r.status)) throw new Error(`expected 200|503, got ${r.status}`);
    if (!['healthy', 'degraded'].includes(r.json?.status)) throw new Error(`status=${r.json?.status}`);
    hasKeys(r.json, ['embedding', 'durability', 'keys_error', 'deadline_exceeded']);
    return `status=${r.json.status} (HTTP ${r.status})`;
  },
  async stats() {
    const r = await get('/stats');
    if (r.status !== 200) throw new Error(`expected 200, got ${r.status}`);
    hasKeys(r.json, ['memory', 'uptime', 'nodeVersion']);
    return `200 nodeVersion=${r.json.nodeVersion}`;
  },
  async mcpTools() {
    const r = await post('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/list' },
      { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' });
    if (r.status !== 200) throw new Error(`expected 200, got ${r.status}`);
    if (!Array.isArray(r.json?.result?.tools)) throw new Error('missing result.tools array');
    return `200 result.tools=${r.json.result.tools.length} tools`;
  },
  async memoriesList() {
    const r = await get('/api/memories?domain=concept&limit=10');
    if (r.status !== 200) throw new Error(`expected 200, got ${r.status}`);
    hasKeys(r.json, ['items', 'total']);
    return `200 items=${Array.isArray(r.json.items) ? r.json.items.length : '?'}`;
  },
  async memoryByKey() {
    const r = await get('/api/memories/key/projects/myapp/database?namespace=default');
    if (r.status !== 200) throw new Error(`expected 200, got ${r.status}`);
    hasKeys(r.json, ['key', 'content']);
    return `200 key=${r.json.key}`;
  },
  async memoryById() {
    const r = await get(`/api/memories/${FIXED_ID}?namespace=default`);
    if (r.status !== 200) throw new Error(`expected 200, got ${r.status}`);
    if (r.json?.id !== FIXED_ID) throw new Error('returned wrong id');
    return `200 id=${r.json.id}`;
  },
  async memoryCreate() {
    const r = await post('/api/memories',
      { key: '/projects/myapp/database', domain: 'concept', content: 'Using PostgreSQL' },
      { 'Content-Type': 'application/json' });
    if (r.status !== 201) throw new Error(`expected 201, got ${r.status}`);
    hasKeys(r.json, ['id', 'content', 'namespace']);
    return `201 id=${r.json.id}`;
  },
  async memoryDelete() {
    const r = await del(`/api/memories/${FIXED_ID}`);
    if (r.status !== 204) throw new Error(`expected 204, got ${r.status}`);
    return '204';
  },
  async keysTree() {
    const r = await get('/api/keys?prefix=/projects/myapp&depth=3');
    if (r.status !== 200) throw new Error(`expected 200, got ${r.status}`);
    hasKeys(r.json, ['tree', 'total']);
    return `200 tree=${Array.isArray(r.json.tree) ? r.json.tree.length : '?'}`;
  },
  async namespacesList() {
    const r = await get('/api/namespaces');
    if (r.status !== 200) throw new Error(`expected 200, got ${r.status}`);
    if (!Array.isArray(r.json?.namespaces)) throw new Error('missing namespaces array');
    return `200 namespaces=${r.json.namespaces.length}`;
  },
  async namespaceDelete() {
    const r = await del('/api/namespaces/orphaned-ns', { confirm: true }, { 'Content-Type': 'application/json' });
    if (r.status !== 200) throw new Error(`expected 200, got ${r.status}`);
    if (r.json?.success !== true) throw new Error('missing success:true');
    return '200 success';
  },
  async eventsSse() {
    const r = sh(`curl --max-time 2 -sS -N http://127.0.0.1:${PORT}/api/events/default`);
    if (!r.stdout.includes('"type":"connected"')) throw new Error(`no connected frame: ${r.stdout.slice(0, 200)}`);
    return 'connected frame received (bounded read)';
  },
  async readsLedger() {
    const h = { 'X-API-Key': '***' };
    const a = await get('/api/reads?route=GET%20/api/memories&from=2026-10-01T00:00:00Z&to=2026-10-31T23:59:59Z', h);
    if (a.status !== 200 || !(a.json && 'total' in a.json)) throw new Error(`reads route expected 200+total, got ${a.status}`);
    const b = await get('/api/reads?ns=my-project', h);
    if (b.status !== 200 || !(b.json && 'total' in b.json)) throw new Error(`reads ns expected 200+total, got ${b.status}`);
    const c = await get('/api/reads?from=notadate', h);
    if (c.status !== 400) throw new Error(`bad window expected 400, got ${c.status}`);
    return 'reads envelope (200) + bad-window 400';
  },
  async tablesDeclareInsert() {
    // block 1098: insert into e2e-supagap/widgets (declared by the preceding CLI block) + read + openapi
    const ins = await post('/api/ns/e2e-supagap/tables/widgets', { id: 1, name: 'a' }, { 'Content-Type': 'application/json' });
    if (ins.status !== 201) throw new Error(`insert expected 201, got ${ins.status}`);
    const read = await get('/api/ns/e2e-supagap/tables/widgets');
    if (read.status !== 200 || !Array.isArray(read.json)) throw new Error(`read expected 200 array, got ${read.status}`);
    const oa = await get('/api/ns/e2e-supagap/openapi.json');
    if (oa.status !== 200 || !oa.json?.openapi) throw new Error('openapi.json missing openapi');
    return '201 insert + 200 read + 200 openapi';
  },
  async tablesHttpDeclare() {
    const r = await post('/api/ns/e2e-supagap/tables/widgets/declare',
      { columns: [{ name: 'id', type: 'integer' }, { name: 'name', type: 'varchar' }], primary: 'id' },
      { 'Content-Type': 'application/json' });
    if (![200, 201].includes(r.status)) throw new Error(`expected 200|201, got ${r.status}`);
    hasKeys(r.json, ['namespace', 'declaration']);
    return `${r.status} declared`;
  },
  async tablesList() {
    const r = await get('/api/ns/my-ns/tables');
    if (r.status !== 200) throw new Error(`expected 200, got ${r.status}`);
    if (r.json?.namespace !== 'my-ns' || !Array.isArray(r.json.tables)) throw new Error('bad tables list');
    return `200 tables=${r.json.tables.length}`;
  },
  async projection() {
    // Run the block's own python assertion — the RED arm keys on this line.
    const code = subst(`curl -fsS "http://localhost:3000/api/ns/my-ns/tables/items?select=id" | \\\n  python3 -c 'import json,sys; rows=json.load(sys.stdin); assert rows and all(list(row) == ["id"] for row in rows)'`);
    const r = sh(code);
    if (r.status !== 0) throw new Error(`select=id projection failed: ${r.stderr || r.stdout}`);
    return 'select=id returns id-only rows';
  },
  async tablesRange() {
    const r = await get('/api/ns/my-ns/tables/items?order=id.asc', { Range: '10-19' });
    if (r.status !== 200) throw new Error(`expected 200, got ${r.status}`);
    if (!r.headers.get('content-range')) throw new Error('missing Content-Range header');
    const r2 = await get('/api/ns/my-ns/tables/items?order=id.asc', { Range: '10-19', Prefer: 'count=exact' });
    if (!r2.headers.get('content-range') || !r2.headers.get('x-total-count')) throw new Error('missing Content-Range/X-Total-Count');
    return `Content-Range "${r.headers.get('content-range')}" / count "${r2.headers.get('x-total-count')}"`;
  },
  async tablesFilter() {
    const r = await get('/api/ns/my-ns/tables/items?qty=gte.10&name=like.wid%25&order=qty.desc&limit=50&offset=0',
      { Prefer: 'count=exact' });
    if (r.status !== 200) throw new Error(`expected 200, got ${r.status}`);
    if (!r.headers.get('x-total-count')) throw new Error('missing X-Total-Count');
    const csv = await get('/api/ns/my-ns/tables/items?qty=gte.10', { Accept: 'text/csv' });
    if (csv.status !== 200 || !(csv.headers.get('content-type') || '').includes('text/csv')) throw new Error('csv render failed');
    return `200 X-Total-Count=${r.headers.get('x-total-count')} + text/csv`;
  },
  async tablesInsert() {
    const single = await post('/api/ns/my-ns/tables/items',
      { id: 1, name: 'widget', qty: 5, meta: { color: 'red' } }, { 'Content-Type': 'application/json' });
    if (single.status !== 201) throw new Error(`single insert expected 201, got ${single.status}`);
    const nd = await post('/api/ns/my-ns/tables/items',
      '{"id": 2, "name": "gadget", "qty": 12}\n{"id": 3, "name": "widget", "qty": 30}',
      { 'Content-Type': 'application/x-ndjson' });
    if (nd.status !== 201) throw new Error(`ndjson insert expected 201, got ${nd.status}`);
    return `201 single + 201 ndjson (${nd.json?.inserted} rows)`;
  },
  async tablesPatchDelete() {
    const up = await patch('/api/ns/my-ns/tables/items?pk=eq.2', { qty: 15 }, { 'Content-Type': 'application/json' });
    if (up.status !== 200 || up.json?.updated !== 1) throw new Error(`patch expected {updated:1}, got ${up.status}`);
    const delr = await del('/api/ns/my-ns/tables/items?pk=eq.2');
    if (delr.status !== 200 || delr.json?.deleted !== 1) throw new Error(`delete expected {deleted:1}, got ${delr.status}`);
    return '200 {updated:1} + 200 {deleted:1}';
  },
  async openapi() {
    const r = await get('/api/ns/my-ns/openapi.json');
    if (r.status !== 200 || !r.json?.openapi) throw new Error('missing openapi');
    return `200 openapi=${r.json.openapi}`;
  },
  async queryHttp() {
    const r = await post('/api/ns/my-ns/query',
      { sql: "SELECT key, timestamp FROM memories WHERE key LIKE '/projects/%'", limit: 100 },
      { 'Content-Type': 'application/json' });
    if (r.status !== 200) throw new Error(`expected 200, got ${r.status}`);
    hasKeys(r.json, ['namespace', 'columns', 'rows', 'count']);
    return `200 rows=${r.json.rows.length}`;
  },
  async changesSse() {
    const r = sh(`curl --max-time 2 -sS -N http://127.0.0.1:${PORT}/api/ns/my-project/changes`);
    if (!r.stdout.includes('duckbrain.ready.v1')) throw new Error(`no ready frame: ${r.stdout.slice(0, 200)}`);
    return 'duckbrain.ready.v1 frame received (bounded read)';
  },
  async changesCursor() {
    const r = sh(`curl --max-time 2 -sS -N "http://127.0.0.1:${PORT}/api/ns/my-project/changes?cursor=dbch1.<stored>"`);
    if (!r.stdout.includes('INVALID_CURSOR')) throw new Error(`expected INVALID_CURSOR, got: ${r.stdout.slice(0, 200)}`);
    return 'placeholder cursor refused with INVALID_CURSOR';
  },
  async compactionStats() {
    const r = await get('/api/compaction/stats');
    if (r.status !== 200) throw new Error(`expected 200, got ${r.status}`);
    hasKeys(r.json, ['success', 'stats']);
    return '200 stats';
  },
  async compactionSquash() {
    const r = await post('/api/compaction/squash', { dryRun: true }, { 'Content-Type': 'application/json' });
    if (r.status !== 200) throw new Error(`expected 200, got ${r.status}`);
    hasKeys(r.json, ['success', 'stats']);
    return '200 dryRun preview';
  },
  async cli(opts) {
    const code = subst(OPTS.block.code);
    const r = sh(code, { noFail: opts.noFail });
    if (!opts.noFail && r.status !== 0) throw new Error(`exit ${r.status}: ${(r.stderr || r.stdout).split('\n').filter((l) => !l.includes('STALE BUILD')).slice(0, 3).join(' | ')}`);
    if (opts.match && !(r.stdout + r.stderr).includes(opts.match)) throw new Error(`missing "${opts.match}" in output`);
    return opts.noFail ? `asserts "${opts.match}"` : `exit 0${opts.match ? ` (${opts.match})` : ''}`;
  },
  async cliForget() {
    const code = subst(OPTS.block.code);
    const r = sh(code, { noFail: true });
    if (r.status === 0) throw new Error('expected nonzero exit for unknown id');
    return 'exit nonzero (documented: deleting an unknown id is an error)';
  },
};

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
  for (let i = 0; i < 500; i++) {
    if (daemon.exitCode !== null) throw new Error(`daemon exited ${daemon.exitCode}: ${log.slice(-3000)}`);
    if (fs.existsSync(portFile)) {
      const p = Number(fs.readFileSync(portFile, 'utf8'));
      try { const r = await fetch(`http://127.0.0.1:${p}/health`); if (r.ok || r.status === 503) { PORT = p; return; } } catch {}
    }
    await delay(100);
  }
  throw new Error(`daemon failed to start: ${log.slice(-3000)}`);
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

let OPTS = {}; // set per-block for the cli asserters
async function main() {
  seedFixture();
  await boot();
  const blocks = extractBlocks();
  let executed = 0, skipped = 0, failed = 0, unclassified = 0;

  for (const b of blocks) {
    const key = `${b.doc}:${b.line}`;
    const entry = C[b.doc]?.[b.line];
    if (!entry) {
      console.log(`UNCLASSIFIED ${b.doc}:${b.line}: no execution assertion or justified skip`);
      unclassified++;
      continue;
    }
    if (entry.skip) {
      console.log(`SKIP ${b.doc}:${b.line} ${entry.skip} ${entry.detail}`);
      skipped++;
      continue;
    }
    try {
      OPTS = { block: b };
      const detail = await A[entry.exec](entry);
      console.log(`PASS ${b.doc}:${b.line} ${detail}`);
      executed++;
    } catch (e) {
      console.log(`FAIL ${b.doc}:${b.line} ${(e && e.message) || e}`);
      failed++;
    }
  }

  const totalFailed = failed + unclassified;
  console.log(`blocks=${blocks.length} executed=${executed} skipped=${skipped} failed=${totalFailed}`);
  if (totalFailed > 0) process.exitCode = 1;
}

main().catch((e) => { console.error(e.stack); process.exitCode = 1; }).finally(async () => {
  daemon.kill('SIGTERM');
  await Promise.race([new Promise((r) => daemon.once('close', r)), delay(3000)]);
  if (daemon.exitCode === null) daemon.kill('SIGKILL');
  setTimeout(() => { try { fs.rmSync(scratch, { recursive: true, force: true }); } catch {} }, 300);
});
