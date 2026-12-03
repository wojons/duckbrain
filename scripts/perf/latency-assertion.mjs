import fs from 'node:fs';

/**
 * Evaluate measured read latencies against the committed baseline.
 *
 * `sizeClass` selects which fixture class of baseline.json to gate against
 * (small | medium | large); it defaults to "small" so existing callers and the
 * pinned comparator test keep their contract. The default ceiling is
 * baseline.p95 * (1 + margin_fraction) from the baseline file itself;
 * PERF_ASSERT_MS remains an explicit operator override.
 */
export function evaluateLatency(samplesByNamespace, env = process.env, limit = 10, baseline = JSON.parse(fs.readFileSync(new URL('./baseline.json', import.meta.url), 'utf8')), sizeClass = 'small') {
  const classBaseline = baseline.size_classes[sizeClass];
  if (!classBaseline || !classBaseline.read) throw new Error(`unknown size class: ${sizeClass}`);
  const baselineMs = classBaseline.read[String(limit)].p95_ms;
  const margin = baseline.margin_fraction;
  if (!Number.isFinite(baselineMs) || baselineMs <= 0 || !Number.isFinite(margin) || margin < 0) throw new Error('invalid performance baseline');
  const rawCeiling = env.PERF_ASSERT_MS;
  const ceilingMs = rawCeiling === undefined ? baselineMs * (1 + margin) : Number(rawCeiling);
  if (!Number.isFinite(ceilingMs) || ceilingMs < 0) throw new Error(`PERF_ASSERT_MS must be a non-negative number; received ${rawCeiling}`);
  for (const [namespace, samples] of Object.entries(samplesByNamespace)) {
    for (const sampleMs of samples) {
      if (!Number.isFinite(sampleMs) || sampleMs < 0) throw new Error('invalid measured latency');
      if (sampleMs > ceilingMs) return { pass: false, ceilingMs, namespace, sampleMs };
    }
  }
  return { pass: true, ceilingMs };
}
