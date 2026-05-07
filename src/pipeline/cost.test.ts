import { describe, expect, test } from "bun:test";

import { CostCapError } from "../errors";
import type { Query } from "../types";

import { CostTracker } from "./cost";

function queries(count: number): Query[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `q${index}`,
    text: `query ${index}`,
    language: "en",
    persona_id: "persona",
    intent_id: "intent",
    hash: `hash-${index}`,
  }));
}

describe("CostTracker", () => {
  test("throws a CostCapError when total reaches the cap", () => {
    const tracker = new CostTracker();
    tracker.addUsage("openai", "gpt-4o", 20, 20);

    expect(() => tracker.enforce(0.0001)).toThrow(CostCapError);
  });

  test("estimates query by provider token costs", () => {
    const tracker = new CostTracker();
    const estimate = tracker.estimate(
      queries(10),
      ["openai", "anthropic"],
      500,
      500,
    );

    expect(estimate.queryCount).toBe(10);
    expect(estimate.providerCount).toBe(2);
    expect(estimate.perProvider.openai).toBeCloseTo(0.00375, 10);
    expect(estimate.perProvider.anthropic).toBeCloseTo(0.024, 10);
    expect(estimate.totalUsd).toBeCloseTo(0.02775, 10);
  });
});
