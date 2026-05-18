export type Tier = "cheap" | "consumer" | "premium";

export const MODELS = {
  openai: {
    cheap: "gpt-4o-mini",
    consumer: "gpt-4o",
    premium: "o3",
  },
  anthropic: {
    cheap: "claude-3-5-haiku-20241022",
    consumer: "claude-sonnet-4-5-20250929",
    premium: "claude-opus-4-5-20250929",
  },
  google: {
    cheap: "gemini-2.5-flash",
    consumer: "gemini-2.5-pro",
    premium: "gemini-2.5-pro",
  },
  perplexity: {
    cheap: "sonar",
    consumer: "sonar-pro",
    premium: "sonar-pro",
  },
  xai: {
    cheap: "grok-3-mini",
    consumer: "grok-3",
    premium: "grok-3",
  },
  openrouter: {
    cheap: "groq/llama-3.3-70b",
    consumer: "groq/llama-3.3-70b",
    premium: "groq/llama-3.3-70b",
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
