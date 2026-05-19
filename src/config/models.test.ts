import { afterEach, describe, expect, test } from "bun:test";

import { envOverrideKey, getModel, MODELS } from "./models";

const ENV_KEYS_TO_RESET = [
  "GEOBENCH_MODEL_OPENAI_PREMIUM",
  "GEOBENCH_MODEL_OPENAI_CHEAP",
  "GEOBENCH_MODEL_ANTHROPIC_PREMIUM",
] as const;
const SAVED: Record<string, string | undefined> = {};
for (const key of ENV_KEYS_TO_RESET) SAVED[key] = process.env[key];

afterEach(() => {
  for (const key of ENV_KEYS_TO_RESET) {
    if (SAVED[key] === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = SAVED[key];
    }
  }
});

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

  test("cheap tier defaults to latest 2026-05 fast-and-cheap models", () => {
    expect(MODELS.openai.cheap).toBe("gpt-5.4-nano");
    expect(MODELS.anthropic.cheap).toBe("claude-haiku-4-5");
    expect(MODELS.google.cheap).toBe("gemini-3-flash");
    expect(MODELS.perplexity.cheap).toBe("sonar");
    expect(MODELS.xai.cheap).toBe("grok-4.3");
    expect(MODELS.openrouter.cheap).toBe("qwen/qwen3-coder-next");
  });

  test("consumer tier defaults to latest 2026-05 flagship-class models", () => {
    expect(MODELS.openai.consumer).toBe("gpt-5.4");
    expect(MODELS.anthropic.consumer).toBe("claude-sonnet-4-6");
    expect(MODELS.google.consumer).toBe("gemini-3.1-pro");
    expect(MODELS.perplexity.consumer).toBe("sonar-pro");
    expect(MODELS.xai.consumer).toBe("grok-4.3");
  });

  test("premium tier defaults to latest 2026-05 top-end models", () => {
    expect(MODELS.openai.premium).toBe("gpt-5.5");
    expect(MODELS.anthropic.premium).toBe("claude-opus-4-7");
    expect(MODELS.google.premium).toBe("gemini-3.1-pro");
    expect(MODELS.perplexity.premium).toBe("sonar-reasoning-pro");
    expect(MODELS.xai.premium).toBe("grok-4.3");
    expect(MODELS.openrouter.premium).toBe("qwen/qwen3.6-plus");
  });
});

describe("getModel", () => {
  test("returns correct model for provider and tier", () => {
    expect(getModel("openai", "cheap")).toBe("gpt-5.4-nano");
    expect(getModel("openai", "consumer")).toBe("gpt-5.4");
    expect(getModel("openai", "premium")).toBe("gpt-5.5");
    expect(getModel("anthropic", "cheap")).toBe("claude-haiku-4-5");
    expect(getModel("anthropic", "consumer")).toBe("claude-sonnet-4-6");
  });

  test("GEOBENCH_MODEL_<P>_<T> env var overrides the table default", () => {
    process.env.GEOBENCH_MODEL_OPENAI_PREMIUM = "gpt-5.5-pro";
    expect(getModel("openai", "premium")).toBe("gpt-5.5-pro");
  });

  test("env override does not affect untouched (provider, tier) pairs", () => {
    process.env.GEOBENCH_MODEL_OPENAI_PREMIUM = "gpt-5.5-pro";
    expect(getModel("openai", "cheap")).toBe("gpt-5.4-nano");
    expect(getModel("anthropic", "premium")).toBe("claude-opus-4-7");
  });

  test("blank env override falls back to the table default", () => {
    process.env.GEOBENCH_MODEL_OPENAI_PREMIUM = "   ";
    expect(getModel("openai", "premium")).toBe("gpt-5.5");
  });

  test("envOverrideKey produces the documented format", () => {
    expect(envOverrideKey("openai", "premium")).toBe(
      "GEOBENCH_MODEL_OPENAI_PREMIUM",
    );
    expect(envOverrideKey("anthropic", "cheap")).toBe(
      "GEOBENCH_MODEL_ANTHROPIC_CHEAP",
    );
  });
});
