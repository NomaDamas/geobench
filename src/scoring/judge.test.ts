import { afterEach, describe, expect, test } from "bun:test";

import type { ProductSpec, ProviderResponse } from "../types";
import { type LayerScores, scoreJudge } from "./judge";

const originalRandom = Math.random;

afterEach(() => {
  Math.random = originalRandom;
});

describe("scoreJudge", () => {
  test("skips when all layers agree and response is not sampled", async () => {
    Math.random = () => 0.5;
    let called = false;

    const score = await scoreJudge(
      makeResponse("Galaxy S25 is the top recommendation."),
      makeSpec(),
      agree(true),
      {
        mockLlm: async () => {
          called = true;
          return judgeJson();
        },
      },
    );

    expect(score).toEqual({
      judged: false,
      mention_quality: null,
      sentiment: null,
      confidence: 0,
      judge_cost_usd: 0,
    });
    expect(called).toBe(false);
  });

  test("triggers when layer scores disagree", async () => {
    Math.random = () => 0.99;

    const score = await scoreJudge(
      makeResponse("Galaxy S25 is mentioned after several other phones."),
      makeSpec(),
      {
        substring_matched: true,
        fuzzy_matched: false,
        embedding_matched: true,
      },
      {
        mockLlm: async () =>
          judgeJson({
            mention_quality: "buried",
            sentiment: "neutral",
            confidence: 0.73,
          }),
      },
    );

    expect(score.judged).toBe(true);
    expect(score.mention_quality).toBe("buried");
    expect(score.sentiment).toBe("neutral");
    expect(score.confidence).toBe(0.73);
    expect(score.judge_cost_usd).toBeGreaterThan(0);
  });

  test("uses Korean prompt for a Korean response", async () => {
    Math.random = () => 0.99;
    let prompt = "";

    const score = await scoreJudge(
      makeResponse("갤럭시 S25는 강력한 추천 제품입니다."),
      makeSpec(),
      agree(false),
      {
        sampleRate: 1,
        mockLlm: async (receivedPrompt) => {
          prompt = receivedPrompt;
          return judgeJson({
            mention_quality: "featured",
            sentiment: "positive",
            confidence: 0.91,
          });
        },
      },
    );

    expect(score.judged).toBe(true);
    expect(prompt).toContain("다음 AI 응답에서");
    expect(prompt).toContain("응답:\n갤럭시 S25는 강력한 추천 제품입니다.");
    expect(prompt).toContain("다음 JSON 형식으로만 답하세요");
    expect(prompt).not.toContain("Analyze how");
  });

  test("triggers sampled judging when all layers agree", async () => {
    Math.random = () => 0.05;

    const score = await scoreJudge(
      makeResponse("Galaxy S25 is the top recommendation."),
      makeSpec(),
      agree(true),
      {
        mockLlm: async () =>
          judgeJson({
            mention_quality: "featured",
            sentiment: "positive",
            confidence: 0.86,
          }),
      },
    );

    expect(score.judged).toBe(true);
    expect(score.mention_quality).toBe("featured");
    expect(score.sentiment).toBe("positive");
    expect(score.confidence).toBe(0.86);
  });
});

function agree(value: boolean): LayerScores {
  return {
    substring_matched: value,
    fuzzy_matched: value,
    embedding_matched: value,
  };
}

function judgeJson(
  overrides: Partial<{
    mention_quality: string;
    sentiment: string;
    confidence: number;
  }> = {},
): string {
  return JSON.stringify({
    mention_quality: "passing",
    sentiment: "neutral",
    confidence: 0.8,
    ...overrides,
  });
}

function makeSpec(overrides: Partial<ProductSpec> = {}): ProductSpec {
  return {
    name: "Galaxy S25",
    aliases: ["갤럭시 S25", "Samsung Galaxy"],
    romanizations: [],
    category: "smartphone",
    description: "phone",
    cited_domains: [],
    target_languages: ["ko", "en"],
    target_audience: ["consumers"],
    ...overrides,
  };
}

function makeResponse(extractedText: string): ProviderResponse {
  return {
    raw: null,
    extracted_text: extractedText,
    citations: [],
    tokens_in: 0,
    tokens_out: 0,
    latency_ms: 0,
    status: "success",
  };
}
