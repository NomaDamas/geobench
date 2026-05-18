import type { ProductSpec } from "../types/product";
import type { ProviderResponse } from "../types/result";
import {
  containsCharLevel,
  detectScript,
  extractKoreanMorphemes,
} from "../utils/cjk";

export type FuzzyScore = {
  fuzzy_matched: boolean;
  matched_via: "levenshtein" | "morpheme" | null;
  similarity: number;
};

export function scoreFuzzy(
  response: ProviderResponse,
  spec: ProductSpec,
): FuzzyScore {
  const latinScore = scoreLatinLevenshtein(response.extracted_text, spec);
  if (latinScore.fuzzy_matched) {
    return latinScore;
  }

  const morphemeScore = scoreCjkMorphemes(response.extracted_text, spec);
  if (morphemeScore.fuzzy_matched) {
    return morphemeScore;
  }

  return {
    fuzzy_matched: false,
    matched_via: null,
    similarity: latinScore.similarity,
  };
}

function scoreLatinLevenshtein(text: string, spec: ProductSpec): FuzzyScore {
  let bestSimilarity = 0;
  const words = extractLatinWords(text);

  for (const alias of getTerms(spec)) {
    if (detectScript(alias) !== "latin") {
      continue;
    }

    const normalizedAlias = alias.normalize("NFC").toLocaleLowerCase("en-US");
    const threshold = Math.floor(normalizedAlias.length / 4);

    for (const word of words) {
      const distance = levenshtein(normalizedAlias, word);
      const maxLength = Math.max(normalizedAlias.length, word.length);
      const similarity = maxLength === 0 ? 1 : 1 - distance / maxLength;
      bestSimilarity = Math.max(bestSimilarity, similarity);

      if (distance <= threshold) {
        return { fuzzy_matched: true, matched_via: "levenshtein", similarity };
      }
    }
  }

  return {
    fuzzy_matched: false,
    matched_via: null,
    similarity: bestSimilarity,
  };
}

const MIN_CJK_ALIAS_CHARS = 2;

function scoreCjkMorphemes(text: string, spec: ProductSpec): FuzzyScore {
  const koreanMorphemes = extractKoreanMorphemes(text);

  for (const alias of getTerms(spec)) {
    const script = detectScript(alias);

    if (Array.from(alias).length < MIN_CJK_ALIAS_CHARS) {
      continue;
    }

    if (
      script === "hangul" &&
      koreanMorphemes.some((morpheme) => containsCharLevel(morpheme, alias))
    ) {
      return { fuzzy_matched: true, matched_via: "morpheme", similarity: 1 };
    }

    if (
      (script === "hiragana" || script === "katakana" || script === "han") &&
      containsCharLevel(text, alias)
    ) {
      return { fuzzy_matched: true, matched_via: "morpheme", similarity: 1 };
    }
  }

  return { fuzzy_matched: false, matched_via: null, similarity: 0 };
}

function getTerms(spec: ProductSpec): string[] {
  return [spec.name, ...spec.aliases, ...spec.romanizations].filter(
    (term) => term.length > 0,
  );
}

function extractLatinWords(text: string): string[] {
  return (
    text
      .normalize("NFC")
      .toLocaleLowerCase("en-US")
      .match(/[\p{Script=Latin}]+/gu) ?? []
  );
}

function levenshtein(left: string, right: string): number {
  if (left === right) {
    return 0;
  }

  if (left.length === 0) {
    return right.length;
  }

  if (right.length === 0) {
    return left.length;
  }

  let previous = Array.from({ length: right.length + 1 }, (_, index) => index);

  for (let leftIndex = 0; leftIndex < left.length; leftIndex += 1) {
    const current = [leftIndex + 1];

    for (let rightIndex = 0; rightIndex < right.length; rightIndex += 1) {
      const substitutionCost = left[leftIndex] === right[rightIndex] ? 0 : 1;
      current[rightIndex + 1] = Math.min(
        current[rightIndex] + 1,
        previous[rightIndex + 1] + 1,
        previous[rightIndex] + substitutionCost,
      );
    }

    previous = current;
  }

  return previous[right.length];
}
