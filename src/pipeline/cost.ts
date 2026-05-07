import { CostCapError } from "../errors";
import type { ProviderId, Query } from "../types";

import { PRICING } from "./pricing";

export type EstimatedCost = {
  totalUsd: number;
  perProvider: Record<string, number>;
  queryCount: number;
  providerCount: number;
};

const DEFAULT_AVG_TOKENS_IN = 500;
const DEFAULT_AVG_TOKENS_OUT = 500;
const DEFAULT_PROVIDER_MODELS: Record<ProviderId, string> = {
  openai: "gpt-4o-mini",
  anthropic: "claude-3-5-haiku-20241022",
  google: "gemini-2.5-flash",
  perplexity: "sonar",
  xai: "grok-3-mini",
  openrouter: "groq/llama-3.3-70b",
};

function priceKey(provider: string, model: string): string {
  return `${provider}/${model}`;
}

function calculateCostUsd(
  provider: string,
  model: string,
  tokensIn: number,
  tokensOut: number,
): number {
  const pricing = PRICING[priceKey(provider, model)];
  if (!pricing) {
    return 0;
  }
  return (
    (tokensIn * pricing.inputPer1M + tokensOut * pricing.outputPer1M) /
    1_000_000
  );
}

export class CostTracker {
  #totalCostUsd = 0;

  addUsage(
    provider: string,
    model: string,
    tokensIn: number,
    tokensOut: number,
  ): void {
    this.#totalCostUsd += calculateCostUsd(
      provider,
      model,
      tokensIn,
      tokensOut,
    );
  }

  getTotalCostUsd(): number {
    return this.#totalCostUsd;
  }

  enforce(maxCostUsd: number): void {
    if (this.#totalCostUsd >= maxCostUsd) {
      throw new CostCapError(
        `Cost cap reached: $${this.#totalCostUsd.toFixed(6)} >= $${maxCostUsd.toFixed(6)}`,
        {
          currentCostUsd: this.#totalCostUsd,
          maxCostUsd,
        },
      );
    }
  }

  estimate(
    queries: Query[],
    providers: ProviderId[],
    avgTokensIn = DEFAULT_AVG_TOKENS_IN,
    avgTokensOut = DEFAULT_AVG_TOKENS_OUT,
  ): EstimatedCost {
    const perProvider: Record<string, number> = {};
    let totalUsd = 0;

    for (const provider of providers) {
      const model = DEFAULT_PROVIDER_MODELS[provider];
      const cost = calculateCostUsd(
        provider,
        model,
        avgTokensIn * queries.length,
        avgTokensOut * queries.length,
      );
      perProvider[provider] = cost;
      totalUsd += cost;
    }

    return {
      totalUsd,
      perProvider,
      queryCount: queries.length,
      providerCount: providers.length,
    };
  }
}
