import { describe, expect, test } from "bun:test";

import { getModel, MODELS } from "./models";

describe("MODELS", () => {
  test("all providers have all 3 tiers", () => {
    const providers = [
      "openai",
      "anthropic",
      "google",
      "perplexity",
      "xai",
      "openrouter",
    ] as const;
    for (const provider of providers) {
      expect(MODELS[provider].cheap).toBeTruthy();
      expect(MODELS[provider].consumer).toBeTruthy();
      expect(MODELS[provider].premium).toBeTruthy();
    }
  });

  test("cheap tier matches v1 defaults", () => {
    expect(MODELS.openai.cheap).toBe("gpt-4o-mini");
    expect(MODELS.anthropic.cheap).toBe("claude-3-5-haiku-20241022");
    expect(MODELS.google.cheap).toBe("gemini-2.5-flash");
    expect(MODELS.perplexity.cheap).toBe("sonar");
    expect(MODELS.xai.cheap).toBe("grok-3-mini");
    expect(MODELS.openrouter.cheap).toBe("groq/llama-3.3-70b");
  });

  test("consumer tier has flagship models", () => {
    expect(MODELS.openai.consumer).toBe("gpt-4o");
    expect(MODELS.anthropic.consumer).toBe("claude-sonnet-4-5-20250929");
    expect(MODELS.google.consumer).toBe("gemini-2.5-pro");
    expect(MODELS.perplexity.consumer).toBe("sonar-pro");
    expect(MODELS.xai.consumer).toBe("grok-3");
  });
});

describe("getModel", () => {
  test("returns correct model for provider and tier", () => {
    expect(getModel("openai", "cheap")).toBe("gpt-4o-mini");
    expect(getModel("openai", "consumer")).toBe("gpt-4o");
    expect(getModel("openai", "premium")).toBe("o3");
    expect(getModel("anthropic", "cheap")).toBe("claude-3-5-haiku-20241022");
    expect(getModel("anthropic", "consumer")).toBe(
      "claude-sonnet-4-5-20250929",
    );
  });
});
