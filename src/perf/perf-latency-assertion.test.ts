import { describe, expect, it } from "vitest";
import fs from "node:fs";
import { evaluateLatency, percentile, bestAttempt } from "../../scripts/perf/latency-assertion.mjs";

const baseline = JSON.parse(fs.readFileSync("scripts/perf/baseline.json", "utf8"));
const SIZE_CLASSES = Object.keys(baseline.size_classes);
// Explicit comparator tolerance: a measured p95 within 10% of the recorded
// baseline p95 must pass; anything beyond the documented margin must fail.
const TOLERANCE_FRACTION = 0.1;

describe("PERF-BASELINE-001 latency comparator", () => {
  it("compares a measured latency against the committed baseline within an explicit tolerance, per size class", () => {
    for (const sizeClass of SIZE_CLASSES) {
      for (const limit of ["10", "100"]) {
        const baselineP95 = baseline.size_classes[sizeClass].read[limit].p95_ms;
        // Measured at exactly the recorded baseline → must pass.
        expect(evaluateLatency({ fixture: [baselineP95] }, {}, Number(limit), baseline, sizeClass).pass).toBe(true);
        // Measured 10% above baseline → still inside the explicit tolerance window.
        const toleranceMs = baselineP95 * (1 + TOLERANCE_FRACTION);
        expect(toleranceMs).toBeLessThanOrEqual(baselineP95 * (1 + baseline.margin_fraction));
        expect(evaluateLatency({ fixture: [toleranceMs] }, {}, Number(limit), baseline, sizeClass).pass).toBe(true);
        // Measured beyond the documented margin (baseline * 1.5) → must fail.
        expect(evaluateLatency({ fixture: [baselineP95 * (1 + baseline.margin_fraction) * 1.01] }, {}, Number(limit), baseline, sizeClass).pass).toBe(false);
      }
    }
  });

  it("rejects an impossible injected baseline, per size class (comparator is not permanently green)", () => {
    for (const sizeClass of SIZE_CLASSES) {
      const p95 = baseline.size_classes[sizeClass].read["10"].p95_ms;
      const bad = structuredClone(baseline);
      // 1ms p95 is physically impossible for an HTTP round trip — the
      // comparator must reject real measurements against it.
      bad.size_classes[sizeClass].read["10"].p95_ms = 0.001;
      expect(evaluateLatency({ fixture: [p95] }, {}, 10, bad, sizeClass).pass).toBe(false);
    }
  });

  it("rejects an unknown size class instead of silently gating against small", () => {
    expect(() => evaluateLatency({ fixture: [5] }, {}, 10, baseline, "nonexistent")).toThrow(/unknown size class/);
  });

  it("passes a sample below the ceiling", () => {
    expect(evaluateLatency({ "coding-hermes": [499] }, { PERF_ASSERT_MS: "500" }).pass).toBe(true);
  });

  it("fails above the ceiling and names the sample", () => {
    expect(evaluateLatency({ "fleet-quality": [501] }, { PERF_ASSERT_MS: "500" })).toEqual({
      pass: false,
      ceilingMs: 500,
      namespace: "fleet-quality",
      sampleMs: 501,
    });
  });

  it("passes a sample exactly equal to the ceiling", () => {
    expect(evaluateLatency({ "coding-hermes": [500] }, { PERF_ASSERT_MS: "500" }).pass).toBe(true);
  });

  it("honours the environment override", () => {
    expect(evaluateLatency({ "coding-hermes": [600] }, { PERF_ASSERT_MS: "700" }).pass).toBe(true);
  });
});

describe("PERF-BASELINE-001 sample statistics (INT-CI-098 runner robustness)", () => {
  it("takes nearest-rank p95, so the sample count decides how many outliers survive", () => {
    // Sorted 1..30: index ceil(30*.95)-1 = 28 → the 2nd-highest sample.
    const thirty = Array.from({ length: 30 }, (_, i) => i + 1);
    expect(percentile(thirty, 0.95)).toBe(29);
    // Sorted 1..60: index ceil(60*.95)-1 = 56 → the 4th-highest sample.
    const sixty = Array.from({ length: 60 }, (_, i) => i + 1);
    expect(percentile(sixty, 0.95)).toBe(57);
    // The gate's noise tolerance is exactly this difference: a 30-sample cell
    // absorbs ONE spike above the ceiling, a 60-sample cell absorbs THREE.
    const spike = () => 500;
    const tens = (n: number) => Array.from({ length: n }, () => 10);
    expect(percentile([...tens(29), spike()], 0.95)).toBe(10);
    expect(percentile([...tens(28), spike(), spike()], 0.95)).toBe(500);
    expect(percentile([...tens(57), spike(), spike(), spike()], 0.95)).toBe(10);
    expect(percentile([...tens(56), spike(), spike(), spike(), spike()], 0.95)).toBe(500);
  });

  it("does not require pre-sorted input and rejects an empty set", () => {
    expect(percentile([9, 1, 10, 5, 2], 0.95)).toBe(10);
    expect(percentile([7], 0.95)).toBe(7);
    expect(() => percentile([], 0.95)).toThrow(/no samples/);
    expect(() => percentile([1, 2], 0)).toThrow(/invalid fraction/);
  });

  it("gates on the best attempt but cannot hide a regression that hits every attempt", () => {
    // Contention noise: one inflated attempt, one clean → the clean one gates.
    expect(bestAttempt([{ p95_ms: 40, pass: false }, { p95_ms: 9, pass: true }]).p95_ms).toBe(9);
    // A genuine regression degrades EVERY attempt → the minimum is still over the
    // ceiling, so best-of-N cannot turn it green.
    const baselineP95 = 10;
    const ceiling = baselineP95 * 1.5;
    const regressed = [22, 24, 21].map((p95) => ({ p95_ms: p95, pass: p95 <= ceiling }));
    const chosen = bestAttempt(regressed);
    expect(chosen.p95_ms).toBe(21);
    expect(chosen.pass).toBe(false);
    expect(() => bestAttempt([])).toThrow(/no attempts/);
  });
});
