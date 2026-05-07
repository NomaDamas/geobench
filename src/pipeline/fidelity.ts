import type { BootstrapCI } from "./ci";
import { bootstrap95CI } from "./ci";

export type FidelityScore = {
  citeJaccard: number;
  answerCosine: number;
  score: number;
};

export type FidelityAggregate = {
  mean: FidelityScore;
  ci95: {
    citeJaccard: BootstrapCI;
    answerCosine: BootstrapCI;
    score: BootstrapCI;
  };
  sampleCount: number;
};

function normalizeDomain(url: string): string {
  try {
    const hostname = new URL(url).hostname;
    return hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return url.toLowerCase().replace(/^www\./, "");
  }
}

export function computeCiteJaccard(
  targetCitations: string[],
  baselineCitations: string[],
): number {
  if (targetCitations.length === 0 && baselineCitations.length === 0) {
    return 1.0;
  }

  const targetDomains = new Set(targetCitations.map(normalizeDomain));
  const baselineDomains = new Set(baselineCitations.map(normalizeDomain));

  let intersectionSize = 0;
  for (const domain of targetDomains) {
    if (baselineDomains.has(domain)) {
      intersectionSize += 1;
    }
  }

  const unionSize =
    targetDomains.size + baselineDomains.size - intersectionSize;
  return unionSize === 0 ? 1.0 : intersectionSize / unionSize;
}

export function computeAnswerCosine(
  targetEmbedding: number[],
  baselineEmbedding: number[],
): number {
  if (targetEmbedding.length === 0 || baselineEmbedding.length === 0) {
    return 0;
  }
  if (targetEmbedding.length !== baselineEmbedding.length) {
    return 0;
  }

  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < targetEmbedding.length; i++) {
    dot += targetEmbedding[i] * baselineEmbedding[i];
    normA += targetEmbedding[i] ** 2;
    normB += baselineEmbedding[i] ** 2;
  }

  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

export function computeFidelity(
  targetCitations: string[],
  baselineCitations: string[],
  targetEmbedding: number[],
  baselineEmbedding: number[],
): FidelityScore {
  const citeJaccard = computeCiteJaccard(targetCitations, baselineCitations);
  const answerCosine = computeAnswerCosine(targetEmbedding, baselineEmbedding);
  const score = 0.6 * citeJaccard + 0.4 * answerCosine;
  return { citeJaccard, answerCosine, score };
}

export function aggregateFidelityScores(
  scores: FidelityScore[],
): FidelityAggregate {
  if (scores.length === 0) {
    return {
      mean: { citeJaccard: 0, answerCosine: 0, score: 0 },
      ci95: {
        citeJaccard: { mean: 0, lower: 0, upper: 0 },
        answerCosine: { mean: 0, lower: 0, upper: 0 },
        score: { mean: 0, lower: 0, upper: 0 },
      },
      sampleCount: 0,
    };
  }

  const jaccards = scores.map((s) => s.citeJaccard);
  const cosines = scores.map((s) => s.answerCosine);
  const totals = scores.map((s) => s.score);

  const meanJaccard = jaccards.reduce((a, b) => a + b, 0) / jaccards.length;
  const meanCosine = cosines.reduce((a, b) => a + b, 0) / cosines.length;
  const meanScore = totals.reduce((a, b) => a + b, 0) / totals.length;

  return {
    mean: {
      citeJaccard: meanJaccard,
      answerCosine: meanCosine,
      score: meanScore,
    },
    ci95: {
      citeJaccard: bootstrap95CI(jaccards),
      answerCosine: bootstrap95CI(cosines),
      score: bootstrap95CI(totals),
    },
    sampleCount: scores.length,
  };
}
