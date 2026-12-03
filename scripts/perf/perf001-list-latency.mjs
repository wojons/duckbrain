#!/usr/bin/env node
// Fixed 200-record, one-file fixture; warm OS cache, 30 measured requests per limit.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { performance } from 'node:perf_hooks';
import http from 'node:http';
import { evaluateLatency } from './latency-assertion.mjs';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'duckbrain-perf-'));
const ns = path.join(root, 'namespaces', 'perf-small', 'concept', '2026-01');
fs.mkdirSync(ns, { recursive: true });
fs.writeFileSync(path.join(ns, 'current.jsonl'), Array.from({length: 200}, (_, i) => JSON.stringify({id: `id-${i}`, key: `/fixture/${i}`, domain: 'concept', timestamp: '2026-01-01T00:00:00.000Z', author: 'benchmark', action: 'add', embedding_text: `fixture ${i}`, attributes: {}})).join('\n') + '\n');
fs.writeFileSync(path.join(root, 'namespaces', 'perf-small', 'manifest.json'), JSON.stringify({partitions: ['concept/2026-01'], lastUpdated: '2026-01-01T00:00:00.000Z'}));
const port = Number(process.env.PERF_PORT || 28731);
const daemon = spawn(process.execPath, ['bin/duckbrain.js', 'http', `--port=${port}`, '--auth=none'], {env: {...process.env, DUCKBRAIN_NAMESPACES_PATH: path.join(root, 'namespaces'), DUCKBRAIN_CONFIG_PATH: path.join(root, 'duckbrain.config.json')}, stdio: 'ignore'});
let proxy;
let base = `http://127.0.0.1:${port}`;
if (process.env.PERF_DOUBLE_RESPONSE === '1') {
  proxy = http.createServer((req, res) => {
    const start = performance.now();
    http.get(`${base}${req.url}`, upstream => {
      const chunks = [];
      upstream.on('data', chunk => chunks.push(chunk));
      upstream.on('end', () => setTimeout(() => { res.writeHead(upstream.statusCode, upstream.headers); res.end(Buffer.concat(chunks)); }, performance.now() - start));
    }).on('error', () => { res.writeHead(502); res.end(); });
  });
  await new Promise(resolve => proxy.listen(0, '127.0.0.1', resolve));
}
const target = process.argv[2] || (proxy ? `http://127.0.0.1:${proxy.address().port}` : base);
try {
  let ready = false;
  for (let i = 0; i < 100; i++) {
    if (daemon.exitCode !== null) throw new Error(`daemon exited ${daemon.exitCode}`);
    try { const r = await fetch(`${target}/api/memories?namespace=perf-small&limit=10`); if (r.ok) { ready = true; break; } } catch {}
    await new Promise(r => setTimeout(r, 200));
  }
  if (!ready) throw new Error('daemon did not become ready');
  const results = {};
  for (const limit of [10, 100]) {
    const samples = [];
    for (let i = 0; i < 30; i++) {
      const start = performance.now();
      const response = await fetch(`${target}/api/memories?namespace=perf-small&limit=${limit}`);
      const body = await response.json();
      const elapsed = performance.now() - start;
      if (!response.ok || !Array.isArray(body.items) || body.items.length !== limit) throw new Error(`invalid response for limit ${limit}: ${response.status}, items=${body.items?.length}`);
      samples.push(elapsed);
    }
    samples.sort((a,b) => a-b);
    results[limit] = {p50_ms: samples[Math.ceil(samples.length * .5)-1], p95_ms: samples[Math.ceil(samples.length * .95)-1]};
  }
  const baseline = JSON.parse(fs.readFileSync(new URL('./baseline.json', import.meta.url), 'utf8'));
  const verdict = Object.fromEntries(Object.entries(results).map(([limit, result]) => [limit, {...evaluateLatency({'perf-small': [result.p95_ms]}, process.env, Number(limit)), baseline_ms: baseline.size_classes.small.read[limit].p95_ms, delta_ms: result.p95_ms - baseline.size_classes.small.read[limit].p95_ms}]));
  console.log(JSON.stringify({fixture: 'small', results, verdict}));
  if (process.env.PERF_MEASURE_ONLY !== '1' && Object.values(verdict).some(v => !v.pass)) process.exitCode = 1;
} finally {
  if (proxy) proxy.close();
  daemon.kill('SIGTERM');
  await new Promise(resolve => { if (daemon.exitCode !== null) resolve(); else {daemon.once('exit', resolve); setTimeout(resolve, 2000).unref();} });
  fs.rmSync(root, { recursive: true, force: true });
}
