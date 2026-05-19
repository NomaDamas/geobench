export type Tier = "cheap" | "consumer" | "premium";

export const MODELS = {
  openai: {
    cheap: "gpt-5.4-nano",
    consumer: "gpt-5.4",
    premium: "gpt-5.5",
  },
  anthropic: {
    cheap: "claude-haiku-4-5",
    consumer: "claude-sonnet-4-6",
    premium: "claude-opus-4-7",
  },
  google: {
    cheap: "gemini-3-flash",
    consumer: "gemini-3.1-pro",
    premium: "gemini-3.1-pro",
  },
  perplexity: {
    cheap: "sonar",
    consumer: "sonar-pro",
    premium: "sonar-reasoning-pro",
  },
  xai: {
    cheap: "grok-4.3",
    consumer: "grok-4.3",
    premium: "grok-4.3",
  },
  openrouter: {
    cheap: "qwen/qwen3-coder-next",
    consumer: "qwen/qwen3.5-plus",
    premium: "qwen/qwen3.6-plus",
  },
} as const;

export function envOverrideKey(
  provider: keyof typeof MODELS,
  tier: Tier,
): string {
  return `GEOBENCH_MODEL_${provider.toUpperCase()}_${tier.toUpperCase()}`;
}

export function getModel(provider: keyof typeof MODELS, tier: Tier): string {
  const override = process.env[envOverrideKey(provider, tier)];
  if (override !== undefined && override.trim().length > 0) {
    return override.trim();
  }
  return MODELS[provider][tier];
}
