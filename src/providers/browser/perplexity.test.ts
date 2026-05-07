import { describe, expect, test } from "bun:test";

import { perplexityBrowserAdapter } from "./perplexity";

const mockQuery = {
  id: "q1",
  text: "What is the capital of Korea?",
  language: "en",
  persona_id: "p1",
  intent_id: "i1",
  hash: "abc123",
};

describe("perplexityBrowserAdapter", () => {
  test("throws when acceptBrowserAutomationRisk is not set", async () => {
    const config = { provider_id: "perplexity" as const, model: "browser" };
    await expect(perplexityBrowserAdapter(mockQuery, config)).rejects.toThrow(
      "acceptBrowserAutomationRisk",
    );
  });

  test("throws error containing ToS URL", async () => {
    const config = { provider_id: "perplexity" as const, model: "browser" };
    await expect(perplexityBrowserAdapter(mockQuery, config)).rejects.toThrow(
      "ToS",
    );
  });

  test("surface is browser when risk accepted", async () => {
    const config = {
      provider_id: "perplexity" as const,
      model: "browser",
      acceptBrowserAutomationRisk: true,
    };
    const result = await perplexityBrowserAdapter(
      mockQuery,
      config as Parameters<typeof perplexityBrowserAdapter>[1],
    );
    expect(result.surface).toBe("browser");
  });
});
