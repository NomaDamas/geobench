import { describe, expect, test } from "bun:test";

import { bootstrap95CI } from "./ci";

describe("bootstrap95CI", () => {
  test("returns zeros for empty array", () => {
    const result = bootstrap95CI([]);
    expect(result.mean).toBe(0);
    expect(result.lower).toBe(0);
    expect(result.upper).toBe(0);
  });

  test("returns exact value for single element", () => {
    const result = bootstrap95CI([0.5]);
    expect(result.mean).toBe(0.5);
  });

  test("mean is correct for known values", () => {
    const result = bootstrap95CI([0, 1, 0, 1, 0, 1]);
    expect(result.mean).toBeCloseTo(0.5, 5);
  });

  test("CI brackets true mean for uniform distribution", () => {
    const samples = Array.from({ length: 100 }, () => Math.random());
    const result = bootstrap95CI(samples, 2000);
    expect(result.lower).toBeLessThanOrEqual(result.mean);
    expect(result.upper).toBeGreaterThanOrEqual(result.mean);
  });

  test("lower <= mean <= upper", () => {
    const samples = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9];
    const result = bootstrap95CI(samples);
    expect(result.lower).toBeLessThanOrEqual(result.mean);
    expect(result.upper).toBeGreaterThanOrEqual(result.mean);
  });

  test("all-same values produce tight CI", () => {
    const samples = Array(50).fill(0.75);
    const result = bootstrap95CI(samples);
    expect(result.mean).toBeCloseTo(0.75, 5);
    expect(result.lower).toBeCloseTo(0.75, 5);
    expect(result.upper).toBeCloseTo(0.75, 5);
  });
});
