export const PRICING: Record<
  string,
  { inputPer1M: number; outputPer1M: number }
> = {
  "openai/gpt-4o-mini": { inputPer1M: 0.15, outputPer1M: 0.6 },
  "openai/gpt-4o": { inputPer1M: 2.5, outputPer1M: 10 },
  "openai/o3": { inputPer1M: 10, outputPer1M: 40 },
  "anthropic/claude-3-5-haiku-20241022": { inputPer1M: 0.8, outputPer1M: 4 },
  "anthropic/claude-3-5-sonnet-20241022": { inputPer1M: 3, outputPer1M: 15 },
  "anthropic/claude-sonnet-4-5-20250929": { inputPer1M: 3, outputPer1M: 15 },
  "anthropic/claude-opus-4-5-20250929": { inputPer1M: 15, outputPer1M: 75 },
  "google/gemini-2.5-flash": { inputPer1M: 0.075, outputPer1M: 0.3 },
  "google/gemini-2.5-pro": { inputPer1M: 1.25, outputPer1M: 10 },
  "perplexity/sonar": { inputPer1M: 1, outputPer1M: 1 },
  "perplexity/sonar-pro": { inputPer1M: 3, outputPer1M: 15 },
  "xai/grok-3-mini": { inputPer1M: 0.3, outputPer1M: 0.5 },
  "xai/grok-3": { inputPer1M: 3, outputPer1M: 15 },
  "openrouter/groq/llama-3.3-70b": { inputPer1M: 0.05, outputPer1M: 0.08 },
};
