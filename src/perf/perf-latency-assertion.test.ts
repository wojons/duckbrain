import { describe, expect, it } from "vitest";
import { evaluateLatency } from "../../scripts/perf/latency-assertion.mjs";

describe("PERF-DUCKBRAIN-002 latency assertion", () => {
  it("uses the committed baseline and rejects an impossible injected baseline", async () => {
    const baseline = JSON.parse((await import("node:fs")).readFileSync("scripts/perf/baseline.json", "utf8"));
    const p95 = baseline.size_classes.small.read["10"].p95_ms;
    expect(evaluateLatency({ fixture: [p95 * (1 + baseline.margin_fraction)] }, {}, 10, baseline).pass).toBe(true);
    const bad = structuredClone(baseline);
    bad.size_classes.small.read["10"].p95_ms = 0.001;
    expect(evaluateLatency({ fixture: [p95] }, {}, 10, bad).pass).toBe(false);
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
