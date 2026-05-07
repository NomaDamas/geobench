import { describe, expect, test } from "bun:test";

import {
  aggregateFidelityScores,
  computeAnswerCosine,
  computeCiteJaccard,
  computeFidelity,
} from "./fidelity";

describe("computeCiteJaccard", () => {
  test("identical citation sets return 1.0", () => {
    const result = computeCiteJaccard(
      ["https://samsung.com", "https://apple.com"],
      ["https://samsung.com", "https://apple.com"],
    );
    expect(result).toBeCloseTo(1.0, 5);
  });

  test("disjoint citation sets return 0.0", () => {
    const result = computeCiteJaccard(
      ["https://samsung.com"],
      ["https://apple.com"],
    );
    expect(result).toBeCloseTo(0.0, 5);
  });

  test("partial overlap returns correct Jaccard", () => {
    const result = computeCiteJaccard(
      ["https://samsung.com", "https://apple.com"],
      ["https://samsung.com", "https://lg.com"],
    );
    expect(result).toBeCloseTo(1 / 3, 5);
  });

  test("www. prefix is normalized", () => {
    const result = computeCiteJaccard(
      ["https://www.samsung.com"],
      ["https://samsung.com"],
    );
    expect(result).toBeCloseTo(1.0, 5);
  });

  test("both empty returns 1.0", () => {
    const result = computeCiteJaccard([], []);
    expect(result).toBeCloseTo(1.0, 5);
  });

  test("one empty returns 0.0", () => {
    const result = computeCiteJaccard(["https://samsung.com"], []);
    expect(result).toBeCloseTo(0.0, 5);
  });
});

describe("computeAnswerCosine", () => {
  test("identical vectors return 1.0", () => {
    const v = [1, 0, 0];
    expect(computeAnswerCosine(v, v)).toBeCloseTo(1.0, 5);
  });

  test("orthogonal vectors return 0.0", () => {
    expect(computeAnswerCosine([1, 0], [0, 1])).toBeCloseTo(0.0, 5);
  });

  test("empty vectors return 0", () => {
    expect(computeAnswerCosine([], [])).toBe(0);
  });

  test("mismatched lengths return 0", () => {
    expect(computeAnswerCosine([1, 2], [1, 2, 3])).toBe(0);
  });
});

describe("computeFidelity", () => {
  test("score = 0.6 * jaccard + 0.4 * cosine", () => {
    const result = computeFidelity(
      ["https://samsung.com"],
      ["https://samsung.com"],
      [1, 0],
      [1, 0],
    );
    expect(result.citeJaccard).toBeCloseTo(1.0, 5);
    expect(result.answerCosine).toBeCloseTo(1.0, 5);
    expect(result.score).toBeCloseTo(1.0, 5);
  });

  test("zero fidelity when nothing matches", () => {
    const result = computeFidelity(
      ["https://samsung.com"],
      ["https://apple.com"],
      [1, 0],
      [0, 1],
    );
    expect(result.citeJaccard).toBeCloseTo(0.0, 5);
    expect(result.answerCosine).toBeCloseTo(0.0, 5);
    expect(result.score).toBeCloseTo(0.0, 5);
  });
});

describe("aggregateFidelityScores", () => {
  test("empty array returns zeros", () => {
    const result = aggregateFidelityScores([]);
    expect(result.mean.score).toBe(0);
    expect(result.sampleCount).toBe(0);
  });

  test("single score returns that score as mean", () => {
    const result = aggregateFidelityScores([
      { citeJaccard: 0.8, answerCosine: 0.9, score: 0.84 },
    ]);
    expect(result.mean.citeJaccard).toBeCloseTo(0.8, 5);
    expect(result.mean.answerCosine).toBeCloseTo(0.9, 5);
    expect(result.sampleCount).toBe(1);
  });
});
