import type { ProductSpec } from "../types/product";
import type { ProviderResponse } from "../types/result";
import { containsCharLevel, normalizeForMatch } from "../utils/cjk";

export type CompetitorScore = {
  /** Competitor names (as written in the spec) found in the response text. */
  mentioned: string[];
  count: number;
};

/**
 * Detects competitor brand mentions in a response.
 *
 * Deliberately conservative: substring-level matching only (no fuzzy, no
 * embedding) so competitor counts never inflate the denominator of
 * share-of-voice with speculative matches.
 */
export function scoreCompetitors(
  response: ProviderResponse,
  spec: ProductSpec,
): CompetitorScore {
  const haystack = normalizeForMatch(response.extracted_text);
  const mentioned: string[] = [];

  for (const competitor of spec.competitors ?? []) {
    const needle = normalizeForMatch(competitor);
    if (needle.length === 0) {
      continue;
    }
    if (containsCharLevel(haystack, needle)) {
      mentioned.push(competitor);
    }
  }

  return { mentioned, count: mentioned.length };
}
