import { describe, expect, it } from "vitest";
import fs from "node:fs";
import { evaluateLatency } from "../../scripts/perf/latency-assertion.mjs";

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
