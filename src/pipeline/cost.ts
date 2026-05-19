import { getModel } from "../config/models";
import { CostCapError } from "../errors";
import type { ProviderId, Query } from "../types";

import { PRICING } from "./pricing";

export type EstimatedCost = {
  totalUsd: number;
  perProvider: Record<string, number>;
  queryCount: number;
  providerCount: number;
};

type PriceEntry = { inputPer1M: number; outputPer1M: number };

const DEFAULT_AVG_TOKENS_IN = 500;
const DEFAULT_AVG_TOKENS_OUT = 500;
const KNOWN_PROVIDERS: ProviderId[] = [
  "openai",
  "anthropic",
  "google",
  "perplexity",
  "xai",
  "openrouter",
];

function defaultProviderModel(provider: ProviderId): string {
  if (KNOWN_PROVIDERS.includes(provider)) {
    return getModel(provider as Parameters<typeof getModel>[0], "cheap");
  }
  return "";
}

const unknownPricingModels = new Set<string>();

function priceKey(provider: string, model: string): string {
  return `${provider}/${model}`;
}

function loadOverridePricing(): Record<string, PriceEntry> {
  const raw = process.env.GEOBENCH_PRICING_JSON;
  if (raw === undefined || raw.trim().length === 0) {
    return {};
  }
  try {
    const parsed = JSON.parse(raw);
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }
    const result: Record<string, PriceEntry> = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (
        value !== null &&
        typeof value === "object" &&
        "inputPer1M" in value &&
        "outputPer1M" in value &&
        typeof (value as PriceEntry).inputPer1M === "number" &&
        typeof (value as PriceEntry).outputPer1M === "number"
      ) {
        result[key] = {
          inputPer1M: (value as PriceEntry).inputPer1M,
          outputPer1M: (value as PriceEntry).outputPer1M,
        };
      }
    }
    return result;
  } catch {
    return {};
  }
}

function lookupPricing(provider: string, model: string): PriceEntry | undefined {
  const key = priceKey(provider, model);
  if (PRICING[key]) {
    return PRICING[key];
  }
  const overrides = loadOverridePricing();
  return overrides[key];
}

function calculateCostUsd(
  provider: string,
  model: string,
  tokensIn: number,
  tokensOut: number,
): number {
  const pricing = lookupPricing(provider, model);
  if (!pricing) {
    const key = priceKey(provider, model);
    if (!unknownPricingModels.has(key)) {
      unknownPricingModels.add(key);
      console.warn(
        `[geobench:cost] No pricing entry for ${key}. Reporting $0 for this model. Set GEOBENCH_PRICING_JSON to override.`,
      );
    }
    return 0;
  }
  return (
    (tokensIn * pricing.inputPer1M + tokensOut * pricing.outputPer1M) /
    1_000_000
  );
}

export function getUnknownPricingModels(): string[] {
  return [...unknownPricingModels];
}

export function __resetUnknownPricingWarnings(): void {
  unknownPricingModels.clear();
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
      const model = defaultProviderModel(provider);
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
