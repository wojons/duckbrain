#!/usr/bin/env node
// Fixed deterministic fixtures for all size classes; warm OS cache, 30 measured
// requests per limit. Size classes (record counts) match scripts/perf/baseline.json:
//   small = 200 records, medium = 2,000 records, large = 20,000 records.
// Timed with node:perf_hooks monotonic timers (no wall-clock dependence).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { performance } from 'node:perf_hooks';
import http from 'node:http';
import { evaluateLatency } from './latency-assertion.mjs';

const SIZE_CLASSES = [
  { name: 'small', records: 200 },
  { name: 'medium', records: 2000 },
  { name: 'large', records: 20000 },
];
const SAMPLES_PER_LIMIT = 30;

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'duckbrain-perf-'));
for (const { name, records } of SIZE_CLASSES) {
  const ns = path.join(root, 'namespaces', `perf-${name}`, 'concept', '2026-01');
  fs.mkdirSync(ns, { recursive: true });
  fs.writeFileSync(path.join(ns, 'current.jsonl'), Array.from({ length: records }, (_, i) => JSON.stringify({ id: `id-${i}`, key: `/fixture/${i}`, domain: 'concept', timestamp: '2026-01-01T00:00:00.000Z', author: 'benchmark', action: 'add', embedding_text: `fixture ${i}`, attributes: {} })).join('\n') + '\n');
  fs.writeFileSync(path.join(root, 'namespaces', `perf-${name}`, 'manifest.json'), JSON.stringify({ partitions: ['concept/2026-01'], lastUpdated: '2026-01-01T00:00:00.000Z' }));
}
const port = Number(process.env.PERF_PORT || 28731);
const daemon = spawn(process.execPath, ['bin/duckbrain.js', 'http', `--port=${port}`, '--auth=none', '--rate-limit=1000000'], { env: { ...process.env, DUCKBRAIN_NAMESPACES_PATH: path.join(root, 'namespaces'), DUCKBRAIN_CONFIG_PATH: path.join(root, 'duckbrain.config.json') }, stdio: 'ignore' });
let proxy;
let base = `http://127.0.0.1:${port}`;
if (process.env.PERF_DOUBLE_RESPONSE === '1') {
  // Red-arm wrapper: holds every response for as long as the upstream took,
  // i.e. doubles the response time end to end. Used to prove the scheduled
  // gate fails against the committed baseline with the measured delta.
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
  const baseline = JSON.parse(fs.readFileSync(new URL('./baseline.json', import.meta.url), 'utf8'));
  const allResults = {};
  let anyFail = false;
  for (const { name } of SIZE_CLASSES) {
    const results = {};
    for (const limit of [10, 100]) {
      const samples = [];
      for (let i = 0; i < SAMPLES_PER_LIMIT; i++) {
        const start = performance.now();
        const response = await fetch(`${target}/api/memories?namespace=perf-${name}&limit=${limit}`);
        const body = await response.json();
        const elapsed = performance.now() - start;
        if (!response.ok || !Array.isArray(body.items) || body.items.length !== limit) throw new Error(`invalid response for ${name} limit ${limit}: ${response.status}, items=${body.items?.length}`);
        samples.push(elapsed);
      }
      samples.sort((a, b) => a - b);
      results[limit] = { p50_ms: samples[Math.ceil(samples.length * .5) - 1], p95_ms: samples[Math.ceil(samples.length * .95) - 1] };
    }
    const classBaseline = baseline.size_classes[name];
    const verdict = classBaseline?.read ? Object.fromEntries(Object.entries(results).map(([limit, result]) => {
      const v = evaluateLatency({ [`perf-${name}`]: [result.p95_ms] }, process.env, Number(limit), baseline, name);
      return [limit, { ...v, baseline_ms: classBaseline.read[limit].p95_ms, delta_ms: result.p95_ms - classBaseline.read[limit].p95_ms }];
    })) : Object.fromEntries(Object.keys(results).map(limit => [limit, { pass: false, reason: `no committed baseline class for ${name}` }]));
    allResults[name] = { results, verdict };
    if (Object.values(verdict).some(v => !v.pass)) anyFail = true;
  }
  console.log(JSON.stringify({ fixture: 'small+medium+large', results: allResults }));
  if (process.env.PERF_MEASURE_ONLY !== '1' && anyFail) process.exitCode = 1;
} finally {
  if (proxy) proxy.close();
  daemon.kill('SIGTERM');
  await new Promise(resolve => { if (daemon.exitCode !== null) resolve(); else { daemon.once('exit', resolve); setTimeout(resolve, 2000).unref(); } });
  fs.rmSync(root, { recursive: true, force: true });
}
