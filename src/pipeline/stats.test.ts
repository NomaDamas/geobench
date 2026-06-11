import { describe, expect, test } from "bun:test";

import { bootstrapMeanCI, stableSeed } from "./stats";

describe("bootstrapMeanCI", () => {
  test("returns null for an empty sample", () => {
    expect(bootstrapMeanCI([], { seed: 1 })).toBeNull();
  });

  test("returns a degenerate interval for a single observation", () => {
    const ci = bootstrapMeanCI([0.5], { seed: 1 });
    expect(ci).toEqual({ lo: 0.5, hi: 0.5 });
  });

  test("collapses for constant samples", () => {
    const ci = bootstrapMeanCI([1, 1, 1, 1, 1], { seed: 7 });
    expect(ci).toEqual({ lo: 1, hi: 1 });
  });

  test("brackets the sample mean for binary data", () => {
    const values = [1, 0, 1, 1, 0, 1, 0, 1, 1, 0];
    const mean = values.reduce((a, b) => a + b, 0) / values.length;
    const ci = bootstrapMeanCI(values, { seed: 42 });
    expect(ci).not.toBeNull();
    if (ci === null) throw new Error("unreachable");
    expect(ci.lo).toBeLessThanOrEqual(mean);
    expect(ci.hi).toBeGreaterThanOrEqual(mean);
    expect(ci.lo).toBeGreaterThanOrEqual(0);
    expect(ci.hi).toBeLessThanOrEqual(1);
    expect(ci.hi).toBeGreaterThan(ci.lo);
  });

  test("is deterministic for a fixed seed", () => {
    const values = [0.2, 0.9, 0.4, 0.7, 0.1, 0.6];
    expect(bootstrapMeanCI(values, { seed: 99 })).toEqual(
      bootstrapMeanCI(values, { seed: 99 }),
    );
  });

  test("differs across seeds (resampling is actually random)", () => {
    const values = Array.from({ length: 40 }, (_, i) =>
      Math.sin(i * 12.9898) % 1 === 0 ? 0.5 : Math.abs(Math.sin(i * 12.9898)),
    );
    const a = bootstrapMeanCI(values, { seed: 1 });
    const b = bootstrapMeanCI(values, { seed: 2 });
    expect(a).not.toEqual(b);
  });

  test("narrows as the sample grows", () => {
    const small = Array.from({ length: 8 }, (_, i) => (i % 2 === 0 ? 1 : 0));
    const large = Array.from({ length: 200 }, (_, i) => (i % 2 === 0 ? 1 : 0));
    const ciSmall = bootstrapMeanCI(small, { seed: 5 });
    const ciLarge = bootstrapMeanCI(large, { seed: 5 });
    if (ciSmall === null || ciLarge === null) throw new Error("unreachable");
    expect(ciLarge.hi - ciLarge.lo).toBeLessThan(ciSmall.hi - ciSmall.lo);
  });
});

describe("stableSeed", () => {
  test("is deterministic and input-sensitive", () => {
    expect(stableSeed("run-1:openai")).toBe(stableSeed("run-1:openai"));
    expect(stableSeed("run-1:openai")).not.toBe(stableSeed("run-1:anthropic"));
  });
});
