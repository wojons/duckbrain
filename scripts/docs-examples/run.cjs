#!/usr/bin/env node
// Partial offline example runner. Uncovered examples are explicitly reported, not passed.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawn, spawnSync } = require('node:child_process');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '../..');
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'duckbrain-doc-examples-'));
const portFile = path.join(scratch, 'port');
const ns = path.join(scratch, 'namespaces');
const fixtureTables = path.join(ns, 'my-ns', 'tables');
fs.mkdirSync(fixtureTables, {recursive:true});
fs.writeFileSync(path.join(fixtureTables, 'items.table.json'), JSON.stringify({
  name: 'items', format: 'jsonl-objects',
  columns: [{name: 'id', type: 'integer'}, {name: 'name', type: 'varchar'}],
  primary: 'id', glob: 'tables/items.jsonl',
}));
fs.writeFileSync(path.join(fixtureTables, 'items.jsonl'), '{"id":1,"name":"fixture"}\n');
const env = { PATH: process.env.PATH, HOME: scratch, TMPDIR: scratch, NODE_OPTIONS: `--require=${path.join(__dirname,'port-preload.cjs')}`,
  DOCS_EXAMPLES_PORT_FILE: portFile, DUCKBRAIN_HOME_ROOT: scratch, DUCKBRAIN_DATA_DIR: scratch,
  DUCKBRAIN_NAMESPACES_PATH: ns, DUCKBRAIN_CONFIG_PATH: path.join(scratch,'config.json'),
  DUCKBRAIN_EMBEDDING_PROVIDER: 'openai', DUCKBRAIN_EMBEDDING_API_KEY: '', NO_COLOR: '1' };
const docs = ['docs/api/http-api.md', 'docs/guide/cli-reference.md'];
const blocks = [];
for (const doc of docs) {
  const original = fs.readFileSync(path.join(root, doc), 'utf8');
  // Preserve newline count while unwrapping quoted Markdown fences.
  const text = original.replace(/^> ?/gm, '');
  for (const match of text.matchAll(/^```bash[^\S\n]*\n([\s\S]*?)^```[^\S\n]*$/gm)) {
    blocks.push({doc, line: text.slice(0,match.index).split('\n').length, code: match[1]});
  }
}
const daemon = spawn(process.execPath, [path.join(root,'bin/duckbrain.js'), 'http', '--port=0', '--auth=none'], {cwd:scratch, env, stdio:['ignore','pipe','pipe']});
let log = ''; daemon.stderr.on('data', d => { log += d; }); daemon.stdout.on('data', d => { log += d; });
const delay = ms => new Promise(r => setTimeout(r,ms));
async function main() {
  let port;
  for (let i=0;i<300;i++) {
    if (daemon.exitCode !== null) throw Error(`daemon exited ${daemon.exitCode}: ${log}`);
    if (fs.existsSync(portFile)) { port = Number(fs.readFileSync(portFile,'utf8')); try { if ((await fetch(`http://127.0.0.1:${port}/health`)).ok) break; } catch {} }
    await delay(100);
  }
  if (!port) throw Error(`daemon failed to start: ${log}`);
  const base = `http://127.0.0.1:${port}`;
  let passed = 0;
  let skipped = 0;
  let unclassified = 0;
  for (const b of blocks) {
    const skipReason = /duckbrain service (?:install|start|stop|restart|status)/.test(b.code) ? 'SYSTEMD_HOST_SERVICE'
      : /duckbrain (?:ssh-test|ssh-connect|servers add)/.test(b.code) ? 'REMOTE_SSH'
      : /duckbrain (?:remote add|pull |push )/.test(b.code) ? 'REMOTE_GIT'
      : /(?:duckbrain s3 |\/s3(?:\/|"|\?))/.test(b.code) ? 'EXTERNAL_S3'
      : /X-API-Key: \*\*\*|x-api-key: \*\*\*/.test(b.code) ? 'PLACEHOLDER_CREDENTIAL'
      : null;
    if (skipReason) {
      console.log(`SKIP ${b.doc}:${b.line} ${skipReason}`);
      skipped++;
      continue;
    }
    const isProjection = b.doc === docs[0] && b.code.includes('/tables/items?select=id');
    if (b.doc !== docs[0] || (!isProjection && ![121,147].includes(b.line))) {
      console.error(`UNCLASSIFIED ${b.doc}:${b.line}: no execution assertion or justified skip`);
      unclassified++;
      continue;
    }
    const command = b.code.replaceAll('http://localhost:3000',base);
    const result = spawnSync('bash',['-e','-o','pipefail','-c',command],{cwd:scratch,env,encoding:'utf8',timeout:10000});
    assert.equal(result.status, 0, `${b.doc}:${b.line}: ${result.stderr}`);
    if (!isProjection) {
      const json = JSON.parse(result.stdout);
      if (b.line === 121) assert.ok(json.status, `${b.doc}:${b.line}: missing status`);
      if (b.line === 147) for (const key of ['memory','uptime','nodeVersion']) assert.ok(key in json, `${b.doc}:${b.line}: missing ${key}`);
    }
    console.log(`PASS ${b.doc}:${b.line}`); passed++;
  }
  console.log(`blocks=${blocks.length} executed=${passed} skipped=${skipped} unclassified=${unclassified}`);
  // Deliberately non-green until all remaining contracts are implemented.
  if (unclassified) process.exitCode = 1;
}
main().catch(e => { console.error(e.stack); process.exitCode=1; }).finally(async () => {
  daemon.kill('SIGTERM');
  await Promise.race([new Promise(r => daemon.once('close',r)),delay(3000)]);
  if (daemon.exitCode === null) daemon.kill('SIGKILL');
  fs.rmSync(scratch,{recursive:true,force:true});
});
