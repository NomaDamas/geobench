import type { ProductSpec } from "../types/product";
import type { ProviderResponse } from "../types/result";
import { containsCharLevel } from "../utils/cjk";

// Note: `first_position` is an internal diagnostic field; recommendation
// rank is now produced by `src/scoring/rank.ts` and persisted as
// `recommendation_rank`. Do NOT use `first_position` for ranking semantics.

export type SubstringScore = {
  matched: boolean;
  matched_terms: string[];
  /**
   * Character offset of the first match within the response text.
   * INTERNAL ONLY: not persisted to DB, not used for ranking.
   * Recommendation rank is computed by `src/scoring/rank.ts` and
   * stored in `recommendation_rank` (DB column) instead.
   */
  first_position: number;
  total_occurrences: number;
};

export function scoreSubstring(
  response: ProviderResponse,
  spec: ProductSpec,
): SubstringScore {
  const text = response.extracted_text.normalize("NFC");
  const matchedTerms: string[] = [];
  let firstPosition = -1;
  let totalOccurrences = 0;

  for (const term of getTerms(spec)) {
    if (!containsCharLevel(text, term)) {
      continue;
    }

    const normalizedTerm = term.normalize("NFC");
    matchedTerms.push(term);
    totalOccurrences += countOccurrences(text, normalizedTerm);

    const termPosition = text.indexOf(normalizedTerm);
    if (
      termPosition !== -1 &&
      (firstPosition === -1 || termPosition < firstPosition)
    ) {
      firstPosition = termPosition;
    }
  }

  return {
    matched: matchedTerms.length > 0,
    matched_terms: matchedTerms,
    first_position: firstPosition,
    total_occurrences: totalOccurrences,
  };
}

function getTerms(spec: ProductSpec): string[] {
  return [spec.name, ...spec.aliases].filter((term) => term.length > 0);
}

function countOccurrences(text: string, term: string): number {
  if (term.length === 0) {
    return 0;
  }

  let count = 0;
  let position = text.indexOf(term);

  while (position !== -1) {
    count += 1;
    position = text.indexOf(term, position + term.length);
  }

  return count;
}
