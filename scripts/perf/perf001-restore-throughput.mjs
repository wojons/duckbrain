#!/usr/bin/env node
// Restore-throughput instrument for PERF-BASELINE-001.
//
// Measures the SHIPPED restore path (`duckbrain s3 sync <ns> pull`, i.e.
// src/s3/sync.ts pullNamespace through the real @aws-sdk/client-s3) against a
// local loopback S3-compatible stub — no production bucket, no network.
//
// Fixtures (deterministic, generated in a scratch dir; record counts match the
// read-latency size classes in scripts/perf/baseline.json):
//   small  =  20 files /  200 records, medium = 100 files / 2,000 records,
//   large  = 400 files / 20,000 records (each record ~200 bytes, split evenly).
//
// Output: one JSON line per class {class, files, bytes, elapsed_ms,
// files_per_second, bytes_per_second, downloaded, exit_code}. Exit 0 only if
// every pull exited 0 and restored every seeded object.
// Loopback caveat: these numbers have zero network latency and are labeled as
// such in baseline.json; they measure the software path, not a provider.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { performance } from 'node:perf_hooks';
import http from 'node:http';

const CLASSES = [
  { name: 'small', files: 20, recordsPerFile: 10 },
  { name: 'medium', files: 100, recordsPerFile: 20 },
  { name: 'large', files: 400, recordsPerFile: 50 },
];
const PREFIX = 'perfrestore';
const BUCKET = 'duckbrain';

function record(i) {
  return JSON.stringify({ id: `id-${i}`, key: `/fixture/${i}`, domain: 'concept', timestamp: '2026-01-01T00:00:00.000Z', author: 'benchmark', action: 'add', embedding_text: `fixture ${i}`, attributes: {} });
}

function buildFixture(root, name, files, recordsPerFile) {
  const ns = `perf-restore-${name}`;
  const nsDir = path.join(root, 'namespaces', ns);
  const store = new Map();
  let bytes = 0;
  for (let f = 0; f < files; f++) {
    const rel = path.join('concept', '2026-01', `part-${String(f).padStart(4, '0')}.jsonl`);
    const abs = path.join(nsDir, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    const body = Buffer.from(Array.from({ length: recordsPerFile }, (_, r) => record(f * recordsPerFile + r)).join('\n') + '\n');
    fs.writeFileSync(abs, body);
    store.set(`${PREFIX}/${ns}/${rel.split(path.sep).join('/')}`, body);
    bytes += body.length;
  }
  const manifest = Buffer.from(JSON.stringify({ partitions: ['concept/2026-01'], lastUpdated: '2026-01-01T00:00:00.000Z' }));
  fs.writeFileSync(path.join(nsDir, 'manifest.json'), manifest);
  store.set(`${PREFIX}/${ns}/manifest.json`, manifest);
  bytes += manifest.length;
  return { ns, store, bytes };
}

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'duckbrain-restore-'));
let downloadedFiles = 0;
let downloadedBytes = 0;
const stub = http.createServer((req, res) => {
  const url = new URL(req.url, `http://127.0.0.1`);
  // The SDK lists with a trailing slash: /duckbrain/?list-type=2&prefix=...
  if (req.method === 'GET' && (url.pathname === `/${BUCKET}` || url.pathname === `/${BUCKET}/`) && url.searchParams.get('list-type') === '2') {
    const prefix = url.searchParams.get('prefix') ?? '';
    const contents = [...stubStore.entries()].filter(([k]) => k.startsWith(prefix)).map(([k, v]) =>
      `  <Contents><Key>${k}</Key><LastModified>2026-01-01T00:00:00.000Z</LastModified><ETag>&quot;perf&quot;</ETag><Size>${v.length}</Size><StorageClass>STANDARD</StorageClass></Contents>`).join('\n');
    const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<ListBucketResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><Name>${BUCKET}</Name><Prefix>${prefix}</Prefix><KeyCount>${[...stubStore.keys()].filter(k => k.startsWith(prefix)).length}</KeyCount><MaxKeys>1000</MaxKeys><IsTruncated>false</IsTruncated>\n${contents}\n</ListBucketResult>`;
    res.writeHead(200, { 'content-type': 'application/xml' });
    res.end(xml);
    return;
  }
  const key = decodeURIComponent(url.pathname.replace(`/${BUCKET}/`, ''));
  const obj = stubStore.get(key);
  if (req.method === 'GET' && obj) {
    downloadedFiles++;
    downloadedBytes += obj.length;
    res.writeHead(200, { 'content-length': obj.length, etag: '"perf"' });
    res.end(obj);
  } else {
    res.writeHead(404, { 'content-type': 'application/xml' });
    res.end('<?xml version="1.0" encoding="UTF-8"?><Error><Code>NoSuchKey</Code></Error>');
  }
});
let stubStore = new Map();
await new Promise(resolve => stub.listen(0, '127.0.0.1', resolve));
const endpoint = `http://127.0.0.1:${stub.address().port}`;
const results = {};
try {
  for (const { name, files, recordsPerFile } of CLASSES) {
    const { ns, store, bytes } = buildFixture(path.join(root, 'seed'), name, files, recordsPerFile);
    stubStore = store;
    const targetRoot = path.join(root, 'restore', name);
    fs.mkdirSync(targetRoot, { recursive: true });
    const cfgPath = path.join(root, `config-${name}.json`);
    fs.writeFileSync(cfgPath, JSON.stringify({ s3: { enabled: true, endpoint, region: 'us-east-1', bucket: BUCKET, prefix: PREFIX, forcePathStyle: true } }));
    const start = performance.now();
    const { code, out } = await new Promise(resolve => {
      const child = spawn(process.execPath, [path.resolve('bin/duckbrain.js'), 's3', 'sync', ns, 'pull'], {
        env: { ...process.env, DUCKBRAIN_NAMESPACES_PATH: targetRoot, DUCKBRAIN_CONFIG_PATH: cfgPath, AWS_ACCESS_KEY_ID: 'perf', AWS_SECRET_ACCESS_KEY: 'perf', AWS_EC2_METADATA_DISABLED: '1' },
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      let out = '';
      child.stdout.on('data', c => { out += c; });
      child.stderr.on('data', c => { out += c; });
      child.on('exit', code => resolve({ code, out }));
    });
    const elapsed = performance.now() - start;
    // The shipped CLI summary reports the pull's own duration ("in Xms").
    // Use it as the denominator — the wrapper's wall time includes ~600ms of
    // node + SDK startup that is not the restore operation.
    const reported = /in (\d+(?:\.\d+)?)ms/.exec(out);
    const pullMs = reported ? Number(reported[1]) : elapsed;
    results[name] = {
      files: downloadedFiles, bytes: downloadedBytes, elapsed_ms: Number(pullMs.toFixed(3)),
      files_per_second: Number((downloadedFiles / (pullMs / 1000)).toFixed(3)),
      bytes_per_second: Number((downloadedBytes / (pullMs / 1000)).toFixed(3)),
      seeded_files: files + 1, exit_code: code, cli: out.trim().split('\n').slice(-3).join(' | '),
    };
    downloadedFiles = 0; downloadedBytes = 0;
  }
  console.log(JSON.stringify(results));
  const ok = Object.values(results).every(r => r.exit_code === 0 && r.files === r.seeded_files);
  if (!ok) process.exitCode = 1;
} finally {
  stub.close();
  fs.rmSync(root, { recursive: true, force: true });
}
