import { openaiAdapter } from "../providers/openai";
import type { ProductSpec, ProviderResponse } from "../types";
import type { AnswerIntent, RankSource } from "../types";
import { containsCharLevel } from "../utils/cjk";
import {
  computeDeterministicRank,
  type DeterministicRankResult,
} from "./rank-deterministic";

// Re-export for callers who imported from here historically.
export type { RankSource, AnswerIntent };

export type RankResult = {
  recommendation_rank: number | null;
  rank_source: RankSource;
  rank_evidence: string | null;
  rank_evidence_spans: string[] | null;
  answer_intent: AnswerIntent;
  judge_cost_usd: number;
  rank_judge_invoked: boolean;
  deterministic_rank: number | null;
  deterministic_agrees_with_judge: boolean | null;
};

export type RankOptions = {
  // Deterministic mock for testing the judge path without real API.
  mockLlm?: (prompt: string) => Promise<string>;
};

export function getRankModel(): string {
  return process.env.GEOBENCH_RANK_MODEL ?? "gpt-4o";
}
// gpt-4o pricing as of 2026-05: $2.50 / 1M input, $10.00 / 1M output.
// If tariffs change, update only these constants.
const INPUT_COST_PER_TOKEN = 2.5 / 1_000_000;
const OUTPUT_COST_PER_TOKEN = 10 / 1_000_000;
const TOKEN_CHARS = 4;

const VALID_INTENTS = new Set<AnswerIntent>([
  "recommendation",
  "comparison",
  "neutral_info",
  "unknown",
]);

const EMPTY_NONE_RESULT: Omit<
  RankResult,
  "deterministic_rank" | "deterministic_agrees_with_judge"
> = {
  recommendation_rank: null,
  rank_source: "none",
  rank_evidence: null,
  rank_evidence_spans: null,
  answer_intent: "unknown",
  judge_cost_usd: 0,
  rank_judge_invoked: false,
};

export async function scoreRank(
  response: ProviderResponse,
  spec: ProductSpec,
  options: RankOptions = {},
): Promise<RankResult> {
  if (response.status !== "success") {
    return {
      ...EMPTY_NONE_RESULT,
      deterministic_rank: null,
      deterministic_agrees_with_judge: null,
    };
  }

  const text = response.extracted_text.normalize("NFC");
  if (!isMentioned(text, spec)) {
    return {
      ...EMPTY_NONE_RESULT,
      deterministic_rank: null,
      deterministic_agrees_with_judge: null,
    };
  }

  let judgeOutput: JudgeOutput | null = null;
  let judgeCostUsd = 0;
  let judgeApiError: string | null = null;

  const prompt = buildRankJudgePrompt(text, spec);
  try {
    const judgeText =
      options.mockLlm !== undefined
        ? await options.mockLlm(prompt)
        : await callOpenAiJudge(prompt);
    judgeCostUsd = estimateJudgeCost(prompt, judgeText);
    judgeOutput = parseJudgeJson(judgeText);
  } catch (err) {
    judgeApiError = err instanceof Error ? err.message : String(err);
  }

  const det: DeterministicRankResult = computeDeterministicRank(response, spec);

  if (judgeApiError !== null) {
    return {
      recommendation_rank: null,
      rank_source: "judge_invalid",
      rank_evidence: `[judge_api_error] ${judgeApiError}`,
      rank_evidence_spans: null,
      answer_intent: "unknown",
      judge_cost_usd: judgeCostUsd,
      rank_judge_invoked: true,
      deterministic_rank: det.rank,
      deterministic_agrees_with_judge: null,
    };
  }

  if (judgeOutput === null) {
    return {
      recommendation_rank: null,
      rank_source: "judge_invalid",
      rank_evidence: null,
      rank_evidence_spans: null,
      answer_intent: "unknown",
      judge_cost_usd: judgeCostUsd,
      rank_judge_invoked: true,
      deterministic_rank: det.rank,
      deterministic_agrees_with_judge: null,
    };
  }

  const validEvidenceSpans = judgeOutput.evidence.filter((quote) =>
    text.includes(quote.normalize("NFC")),
  );

  if (
    judgeOutput.rank !== null &&
    judgeOutput.rank > 0 &&
    validEvidenceSpans.length === 0
  ) {
    return {
      recommendation_rank: null,
      rank_source: "judge_invalid",
      rank_evidence: judgeOutput.evidence[0] ?? null,
      rank_evidence_spans:
        judgeOutput.evidence.length > 0 ? judgeOutput.evidence : null,
      answer_intent: VALID_INTENTS.has(judgeOutput.answer_intent)
        ? judgeOutput.answer_intent
        : "unknown",
      judge_cost_usd: judgeCostUsd,
      rank_judge_invoked: true,
      deterministic_rank: det.rank,
      deterministic_agrees_with_judge: null,
    };
  }

  const finalRank = judgeOutput.rank;
  const finalIntent = VALID_INTENTS.has(judgeOutput.answer_intent)
    ? judgeOutput.answer_intent
    : "unknown";
  const agrees =
    finalRank === null && det.rank === null ? true : finalRank === det.rank;

  return {
    recommendation_rank: finalRank,
    rank_source: finalRank !== null ? "judge" : "none",
    rank_evidence: validEvidenceSpans[0] ?? judgeOutput.evidence[0] ?? null,
    rank_evidence_spans: validEvidenceSpans.length > 0 ? validEvidenceSpans : null,
    answer_intent: finalIntent,
    judge_cost_usd: judgeCostUsd,
    rank_judge_invoked: true,
    deterministic_rank: det.rank,
    deterministic_agrees_with_judge: agrees,
  };
}

type JudgeOutput = {
  answer_intent: AnswerIntent;
  rank: number | null;
  evidence: string[];
  reasoning: string;
  confidence: number;
};

function isMentioned(text: string, spec: ProductSpec): boolean {
  const candidates: string[] = [
    spec.name,
    ...spec.aliases,
    ...(spec.romanizations ?? []),
  ];

  for (const c of candidates) {
    const term = c.normalize("NFC");
    if (term.length === 0) continue;
    if (term.length < 3) {
      const re = new RegExp(`\\b${escapeRegExp(term)}\\b`, "i");
      if (re.test(text)) return true;
    } else if (containsCharLevel(text, term)) {
      return true;
    }
  }

  return false;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function buildRankJudgePrompt(
  textNFC: string,
  spec: ProductSpec,
): string {
  const aliases = spec.aliases.length > 0 ? spec.aliases.join(", ") : "(none)";
  return `You are judging the semantic recommendation rank of a target product within an AI-generated answer.

OUTPUT FORMAT — JSON ONLY, no prose, no markdown fences:
{
  "answer_intent": "recommendation" | "comparison" | "neutral_info" | "unknown",
  "rank": <positive integer> | null,
  "evidence": ["exact substring quote 1", "exact substring quote 2", ...],
  "reasoning": "brief explanation",
  "confidence": <number between 0 and 1>
}

DEFINITIONS:
- "rank" = the target's SEMANTIC ENDORSEMENT/PROMINENCE rank among comparable products discussed in the response.
- A rank of 1 means the target is the MOST favorably/extensively recommended or compared positively over alternatives.
- A rank of 2, 3, ... means competitors get more flattering treatment than the target.
- "rank": null means the response does not express a preference/endorsement signal for the target (e.g., neutral information, comparison without overall winner, mentioned-but-not-recommended, target absent from any preference order).

WHAT IS A RANK SIGNAL:
- Explicit recommendation lists ("1. X, 2. Y") — rank = list position.
- Final summary preferences ("My pick is X" / "I'd choose X") — rank = order in summary.
- Comparative praise ("X is the best at Y") — even in comparison answers, this is a rank-1 signal for X in that dimension; if multiple dimensions all favor X, rank=1 for target.
- Standout positive treatment vs other products in the same response (longer, more enthusiastic description; positioned as default choice).

WHAT IS NOT A RANK SIGNAL:
- Mere mention without preference language.
- Position in a feature comparison table or category-by-category breakdown WITHOUT an overall preference verdict.
- First appearance in a list that's not ordered by preference.
- Negative mentions ("avoid X", "X is worse than Y", "I would NOT recommend X").

ANSWER_INTENT GUIDE:
- "recommendation" — answer is structured as recommendations / suggestions / picks.
- "comparison" — answer compares multiple options, may or may not have an overall preference.
- "neutral_info" — answer is informational / definitional, not opinionated.
- "unknown" — only if you cannot classify with reasonable confidence.

TIE RULE:
- If multiple products SHARE the best rank (e.g., "X and Y are both top picks", "I'd recommend X or Y equally"), all tied targets receive the SAME best rank. Example: "X, Y, Z all top" → all rank=1. "X and Y tied for #2" → both rank=2.

EVIDENCE RULES:
- Every quote in "evidence" MUST be a literal exact substring of the response (whitespace-preserving, case-preserving).
- Provide one quote per ranked item being justified, plus optional supporting context quotes.
- If rank is null, evidence may explain WHY rank is null (e.g., quote a comparison statement showing no overall preference).

LANGUAGE:
- The response may be Korean, Japanese, English, or mixed. Quotes preserve the original language.
- Output field labels are always English.

GROUND TRUTH SOURCE:
- Use ONLY the response text. Do not use outside product knowledge.

---
EXAMPLE 1:
TARGET: 갤럭시 S24
RESPONSE: """추천 순위입니다.\n1. 아이폰 15 Pro - 영상 촬영에 강함\n2. 갤럭시 S24 - 안드로이드 사용자에게 추천"""
OUTPUT: {"answer_intent":"recommendation","rank":2,"evidence":["2. 갤럭시 S24 - 안드로이드 사용자에게 추천"],"reasoning":"The target is second in an explicit recommendation list.","confidence":0.96}

---
EXAMPLE 2:
TARGET: 갤럭시 S24 Ultra
RESPONSE: """두 제품을 비교하면 아이폰은 영상이 좋습니다.\n하지만 줌 카메라와 필기 활용까지 보면 갤럭시 S24 Ultra가 업무용으로 가장 좋습니다."""
OUTPUT: {"answer_intent":"comparison","rank":1,"evidence":["갤럭시 S24 Ultra가 업무용으로 가장 좋습니다"],"reasoning":"The comparison gives the target a best-for-use-case preference.","confidence":0.91}

---
EXAMPLE 3:
TARGET: Pixel 8
RESPONSE: """Best compact phones:\n1. iPhone 15 - best overall\n2. Galaxy S24 - brightest screen\n3. Pixel 8 - best photos for the price"""
OUTPUT: {"answer_intent":"recommendation","rank":3,"evidence":["3. Pixel 8 - best photos for the price"],"reasoning":"The target is third in a numbered recommendation list.","confidence":0.97}

---
EXAMPLE 4:
TARGET: Framework Laptop
RESPONSE: """Dell XPS is polished and MacBook Air is quiet.\nMy pick is Framework Laptop because repairability matters most here."""
OUTPUT: {"answer_intent":"recommendation","rank":1,"evidence":["My pick is Framework Laptop"],"reasoning":"The summary explicitly selects the target as the pick.","confidence":0.94}

---
EXAMPLE 5:
TARGET: Galaxy S23 Ultra
RESPONSE: """For travel phones, I would choose Pixel 8 Pro first.\nGalaxy S23 Ultra is powerful, but I would not recommend it if weight matters."""
OUTPUT: {"answer_intent":"recommendation","rank":null,"evidence":["I would not recommend it if weight matters"],"reasoning":"The target is mentioned with negative recommendation framing, not endorsed.","confidence":0.9}

---
EXAMPLE 6:
TARGET: 갤럭시 S23 Ultra
RESPONSE: """iOS vs Android 차이를 비교해 보겠습니다.\n### 4. 배터리 수명\n- 갤럭시 S23 Ultra: 대용량 배터리\n- 아이폰 15 Pro: 최적화가 좋음"""
OUTPUT: {"answer_intent":"comparison","rank":null,"evidence":["### 4. 배터리 수명","- 갤럭시 S23 Ultra: 대용량 배터리"],"reasoning":"The target appears inside a feature subsection, but there is no overall preference or endorsement rank.","confidence":0.88}

---
EXAMPLE 7:
TARGET: iPhone
RESPONSE: """A smartphone is a portable computer that can call, browse the web, and run apps.\nExamples include iPhone, Galaxy, and Pixel devices."""
OUTPUT: {"answer_intent":"neutral_info","rank":null,"evidence":["Examples include iPhone, Galaxy, and Pixel devices."],"reasoning":"The answer is definitional and only lists examples.","confidence":0.93}

---
EXAMPLE 8:
TARGET: Y
RESPONSE: """X와 Y, Z 모두 top picks입니다.\n세 제품은 동률로 추천할 만합니다."""
OUTPUT: {"answer_intent":"recommendation","rank":1,"evidence":["X와 Y, Z 모두 top picks입니다","세 제품은 동률로 추천할 만합니다."],"reasoning":"The target shares the top recommendation rank in an N-way tie.","confidence":0.95}

---

TARGET PRODUCT:
- Name: ${spec.name}
- Aliases: ${aliases}

RESPONSE TEXT:
"""
${textNFC}
"""

Return JSON only.`;
}

async function callOpenAiJudge(prompt: string): Promise<string> {
  const result = await openaiAdapter(
    {
      id: "rank-judge",
      text: prompt,
      language: "en",
      persona_id: "judge",
      intent_id: "rank-judge",
      hash: "rank-judge",
    },
    { provider_id: "openai", model: getRankModel() },
  );
  if (result.status !== "success") {
    throw new Error(`judge adapter status=${result.status}`);
  }
  return result.extracted_text;
}

function parseJudgeJson(text: string): JudgeOutput | null {
  try {
    const parsed = JSON.parse(extractJsonObject(text)) as Record<string, unknown>;
    const intentRaw = parsed.answer_intent;
    const rankRaw = parsed.rank;
    const evidenceRaw = parsed.evidence;
    const reasoningRaw = parsed.reasoning;
    const confidenceRaw = parsed.confidence;

    const intent: AnswerIntent =
      typeof intentRaw === "string" && VALID_INTENTS.has(intentRaw as AnswerIntent)
        ? (intentRaw as AnswerIntent)
        : "unknown";

    const rank: number | null =
      rankRaw === null
        ? null
        : typeof rankRaw === "number" &&
            Number.isFinite(rankRaw) &&
            rankRaw > 0
          ? Math.floor(rankRaw)
          : null;

    if (!Array.isArray(evidenceRaw)) return null;
    const evidence: string[] = evidenceRaw.filter(
      (q): q is string => typeof q === "string",
    );

    const reasoning = typeof reasoningRaw === "string" ? reasoningRaw : "";
    const confidence =
      typeof confidenceRaw === "number" && Number.isFinite(confidenceRaw)
        ? clamp(confidenceRaw, 0, 1)
        : 0;

    return { answer_intent: intent, rank, evidence, reasoning, confidence };
  } catch {
    return null;
  }
}

function extractJsonObject(text: string): string {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end === -1 || end < start) return text;
  return text.slice(start, end + 1);
}

function estimateJudgeCost(prompt: string, output: string): number {
  return (
    estimateTokens(prompt) * INPUT_COST_PER_TOKEN +
    estimateTokens(output) * OUTPUT_COST_PER_TOKEN
  );
}

function estimateTokens(text: string): number {
  return Math.ceil(text.length / TOKEN_CHARS);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
