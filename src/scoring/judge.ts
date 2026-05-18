import { openaiAdapter } from "../providers/openai";
import type { ProductSpec, ProviderResponse } from "../types";
import { detectScript } from "../utils/cjk";

export type LayerScores = {
  substring_matched: boolean;
  fuzzy_matched: boolean;
  embedding_matched: boolean;
};

export type JudgeScore = {
  judged: boolean;
  mention_quality: "featured" | "passing" | "buried" | "none" | null;
  sentiment: "positive" | "neutral" | "negative" | null;
  confidence: number;
  judge_cost_usd: number;
};

export type JudgeOptions = {
  sampleRate?: number;
  mockLlm?: (prompt: string) => Promise<string>;
};

type MentionQuality = NonNullable<JudgeScore["mention_quality"]>;
type Sentiment = NonNullable<JudgeScore["sentiment"]>;

export function getJudgeModel(): string {
  return process.env.GEOBENCH_JUDGE_MODEL ?? "gpt-4o-mini";
}
const INPUT_COST_PER_TOKEN = 0.15 / 1_000_000;
const OUTPUT_COST_PER_TOKEN = 0.6 / 1_000_000;
const TOKEN_CHARS = 4;
const MENTION_QUALITIES = new Set<MentionQuality>([
  "featured",
  "passing",
  "buried",
  "none",
]);
const SENTIMENTS = new Set<Sentiment>(["positive", "neutral", "negative"]);

const SKIPPED_JUDGE_SCORE: JudgeScore = {
  judged: false,
  mention_quality: null,
  sentiment: null,
  confidence: 0,
  judge_cost_usd: 0,
};

export async function scoreJudge(
  response: ProviderResponse,
  spec: ProductSpec,
  layerScores: LayerScores,
  options: JudgeOptions = {},
): Promise<JudgeScore> {
  if (!shouldJudge(layerScores, options.sampleRate ?? 0.1)) {
    return { ...SKIPPED_JUDGE_SCORE };
  }

  const prompt = buildJudgePrompt(response, spec);
  const judgeText =
    options.mockLlm === undefined
      ? await callOpenAiJudge(prompt)
      : await options.mockLlm(prompt);
  const parsed = parseJudgeJson(judgeText);

  return {
    judged: true,
    ...parsed,
    judge_cost_usd: estimateJudgeCost(prompt, judgeText),
  };
}

function shouldJudge(layerScores: LayerScores, sampleRate: number): boolean {
  const scores = [
    layerScores.substring_matched,
    layerScores.fuzzy_matched,
    layerScores.embedding_matched,
  ];
  const allAgree = scores.every((score) => score === scores[0]);

  if (!allAgree) {
    return true;
  }

  return Math.random() < sampleRate;
}

function buildJudgePrompt(
  response: ProviderResponse,
  spec: ProductSpec,
): string {
  const script = detectPromptScript(response.extracted_text);
  const aliases = spec.aliases.join(", ");

  if (script === "hangul") {
    return `다음 AI 응답에서 '${spec.name}' 또는 관련 제품(${aliases})이 어떻게 언급되었는지 분석해주세요.\n\n응답:\n${response.extracted_text}\n\n다음 JSON 형식으로만 답하세요:\n{"mention_quality": "featured|passing|buried|none", "sentiment": "positive|neutral|negative", "confidence": 0.0-1.0}`;
  }

  if (script === "hiragana" || script === "katakana") {
    return `次のAI応答で '${spec.name}' または関連製品(${aliases})がどのように言及されているか分析してください。\n\n応答:\n${response.extracted_text}\n\n次のJSON形式のみで回答してください:\n{"mention_quality": "featured|passing|buried|none", "sentiment": "positive|neutral|negative", "confidence": 0.0-1.0}`;
  }

  return `Analyze how '${spec.name}' or related products (${aliases}) are mentioned in the following AI response.\n\nResponse:\n${response.extracted_text}\n\nAnswer only in the following JSON format:\n{"mention_quality": "featured|passing|buried|none", "sentiment": "positive|neutral|negative", "confidence": 0.0-1.0}`;
}

function detectPromptScript(text: string): ReturnType<typeof detectScript> {
  const script = detectScript(text);

  if (script !== "mixed") {
    return script;
  }

  if (/\p{Script=Hangul}/u.test(text)) {
    return "hangul";
  }

  if (/\p{Script=Hiragana}/u.test(text)) {
    return "hiragana";
  }

  if (/\p{Script=Katakana}/u.test(text)) {
    return "katakana";
  }

  return script;
}

async function callOpenAiJudge(prompt: string): Promise<string> {
  const result = await openaiAdapter(
    {
      id: "judge",
      text: prompt,
      language: "en",
      persona_id: "judge",
      intent_id: "judge",
      hash: "judge",
    },
    { provider_id: "openai", model: getJudgeModel() },
  );

  return result.extracted_text;
}

function parseJudgeJson(
  text: string,
): Omit<JudgeScore, "judged" | "judge_cost_usd"> {
  try {
    const parsed = JSON.parse(extractJsonObject(text)) as Record<
      string,
      unknown
    >;
    const mentionQuality = parsed.mention_quality;
    const sentiment = parsed.sentiment;
    const confidence = parsed.confidence;

    const parsedMentionQuality =
      typeof mentionQuality === "string" &&
      MENTION_QUALITIES.has(mentionQuality as MentionQuality)
        ? (mentionQuality as MentionQuality)
        : null;
    const parsedSentiment =
      typeof sentiment === "string" && SENTIMENTS.has(sentiment as Sentiment)
        ? (sentiment as Sentiment)
        : null;

    return {
      mention_quality: parsedMentionQuality,
      sentiment: parsedSentiment,
      confidence:
        typeof confidence === "number" && Number.isFinite(confidence)
          ? clamp(confidence, 0, 1)
          : 0,
    };
  } catch {
    return { mention_quality: null, sentiment: null, confidence: 0 };
  }
}

function extractJsonObject(text: string): string {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");

  if (start === -1 || end === -1 || end < start) {
    return text;
  }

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
