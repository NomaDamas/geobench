import { afterEach, describe, expect, test } from "bun:test";

import { CostCapError } from "../errors";
import type { Query } from "../types";

import {
  CostTracker,
  __resetUnknownPricingWarnings,
  getUnknownPricingModels,
} from "./cost";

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

  test("estimates query by provider token costs (2026-05 cheap-tier defaults)", () => {
    const tracker = new CostTracker();
    const estimate = tracker.estimate(
      queries(10),
      ["openai", "anthropic"],
      500,
      500,
    );

    expect(estimate.queryCount).toBe(10);
    expect(estimate.providerCount).toBe(2);
    expect(estimate.perProvider.openai).toBeCloseTo(0.02625, 10);
    expect(estimate.perProvider.anthropic).toBeCloseTo(0.024, 10);
    expect(estimate.totalUsd).toBeCloseTo(0.05025, 10);
  });
});

describe("unknown model pricing", () => {
  afterEach(() => {
    __resetUnknownPricingWarnings();
    delete process.env.GEOBENCH_PRICING_JSON;
  });

  test("records unknown (provider, model) pair when no pricing is found", () => {
    const tracker = new CostTracker();
    tracker.addUsage("openai", "gpt-5.5-mystery", 100, 100);

    expect(getUnknownPricingModels()).toContain("openai/gpt-5.5-mystery");
  });

  test("returns 0 cost for unknown models but still tracks them", () => {
    const tracker = new CostTracker();
    tracker.addUsage("openai", "gpt-5.5-mystery", 1000, 1000);
    tracker.addUsage("anthropic", "unreleased-claude-x", 1000, 1000);

    expect(tracker.getTotalCostUsd()).toBe(0);
    expect(getUnknownPricingModels()).toEqual(
      expect.arrayContaining([
        "openai/gpt-5.5-mystery",
        "anthropic/unreleased-claude-x",
      ]),
    );
  });

  test("only records each unknown model once", () => {
    const tracker = new CostTracker();
    tracker.addUsage("openai", "gpt-5.5-mystery", 100, 100);
    tracker.addUsage("openai", "gpt-5.5-mystery", 100, 100);
    tracker.addUsage("openai", "gpt-5.5-mystery", 100, 100);

    const occurrences = getUnknownPricingModels().filter(
      (key) => key === "openai/gpt-5.5-mystery",
    );
    expect(occurrences).toHaveLength(1);
  });

  test("GEOBENCH_PRICING_JSON merges with defaults and is read at call time", () => {
    process.env.GEOBENCH_PRICING_JSON = JSON.stringify({
      "openai/gpt-5.5-mystery": { inputPer1M: 10, outputPer1M: 40 },
    });

    const tracker = new CostTracker();
    tracker.addUsage("openai", "gpt-5.5-mystery", 1_000_000, 1_000_000);

    expect(tracker.getTotalCostUsd()).toBeCloseTo(50, 10);
    expect(getUnknownPricingModels()).not.toContain(
      "openai/gpt-5.5-mystery",
    );
  });

  test("GEOBENCH_PRICING_JSON does not override existing known-model pricing", () => {
    process.env.GEOBENCH_PRICING_JSON = JSON.stringify({
      "openai/gpt-4o-mini": { inputPer1M: 999, outputPer1M: 999 },
    });

    const tracker = new CostTracker();
    tracker.addUsage("openai", "gpt-4o-mini", 1_000_000, 1_000_000);

    expect(tracker.getTotalCostUsd()).toBeCloseTo(0.15 + 0.6, 10);
  });

  test("malformed GEOBENCH_PRICING_JSON does not crash, falls back silently", () => {
    process.env.GEOBENCH_PRICING_JSON = "not-valid-json{";

    const tracker = new CostTracker();
    expect(() => tracker.addUsage("openai", "gpt-4o-mini", 1000, 1000)).not
      .toThrow();
    expect(tracker.getTotalCostUsd()).toBeGreaterThan(0);
  });
});
