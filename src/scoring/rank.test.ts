import { describe, expect, test } from "bun:test";

import type { AnswerIntent, ProductSpec, ProviderResponse } from "../types";
import { scoreRank } from "./rank";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeSpec(overrides: Partial<ProductSpec> = {}): ProductSpec {
  return {
    name: "Galaxy S24",
    aliases: ["갤럭시 S24"],
    romanizations: [],
    category: "smartphone",
    description: "phone",
    cited_domains: [],
    target_languages: ["ko", "en"],
    target_audience: ["consumers"],
    ...overrides,
  };
}

function makeResponse(
  extractedText: string,
  status: ProviderResponse["status"] = "success",
): ProviderResponse {
  return {
    raw: null,
    extracted_text: extractedText,
    citations: [],
    tokens_in: 0,
    tokens_out: 0,
    latency_ms: 0,
    status,
  };
}

function judgeJson(
  overrides: Partial<{
    answer_intent: AnswerIntent;
    rank: number | null;
    evidence: string[];
    reasoning: string;
    confidence: number;
  }> = {},
): string {
  return JSON.stringify({
    answer_intent: "recommendation",
    rank: 1,
    evidence: [],
    reasoning: "mocked",
    confidence: 0.9,
    ...overrides,
  });
}

// ---------------------------------------------------------------------------
// Tests — judge-first semantic flow
// ---------------------------------------------------------------------------

describe("scoreRank — judge-first semantic flow", () => {
  // 1. recommendation list (Korean)
  test("recommendation list (KR): rank propagates from judge", async () => {
    const text =
      "추천 순위입니다.\n1. 아이폰 15 Pro - 영상 촬영에 강함\n2. 갤럭시 S24 - 안드로이드 사용자에게 추천";
    const score = await scoreRank(
      makeResponse(text),
      makeSpec({ name: "갤럭시 S24", aliases: ["Galaxy S24"] }),
      {
        mockLlm: async () =>
          judgeJson({
            answer_intent: "recommendation",
            rank: 2,
            evidence: ["2. 갤럭시 S24 - 안드로이드 사용자에게 추천"],
          }),
      },
    );

    expect(score).toMatchObject({
      recommendation_rank: 2,
      rank_source: "judge",
      answer_intent: "recommendation",
      rank_judge_invoked: true,
    });
    expect(score.rank_evidence).toBe("2. 갤럭시 S24 - 안드로이드 사용자에게 추천");
    expect(score.rank_evidence_spans).toEqual([
      "2. 갤럭시 S24 - 안드로이드 사용자에게 추천",
    ]);
    expect(score.judge_cost_usd).toBeGreaterThan(0);
  });

  // 2. recommendation list (English)
  test("recommendation list (EN): rank propagates from judge", async () => {
    const text =
      "Best compact phones:\n1. iPhone 15 - best overall\n2. Galaxy S24 - brightest screen\n3. Pixel 8 - best photos for the price";
    const score = await scoreRank(makeResponse(text), makeSpec(), {
      mockLlm: async () =>
        judgeJson({
          answer_intent: "recommendation",
          rank: 2,
          evidence: ["2. Galaxy S24 - brightest screen"],
        }),
    });

    expect(score).toMatchObject({
      recommendation_rank: 2,
      rank_source: "judge",
      answer_intent: "recommendation",
      rank_judge_invoked: true,
    });
    expect(score.rank_evidence).toBe("2. Galaxy S24 - brightest screen");
    expect(score.rank_evidence_spans).toEqual(["2. Galaxy S24 - brightest screen"]);
  });

  // 3. comparison-with-prominence (KR)
  test("comparison answer with overall preference: judge returns rank=1", async () => {
    const text =
      "갤럭시 S24는 영상에서는 약하지만, 줌과 필기 활용까지 보면 갤럭시 S24가 가장 좋은 선택입니다.";
    const score = await scoreRank(
      makeResponse(text),
      makeSpec({ name: "갤럭시 S24", aliases: ["Galaxy S24"] }),
      {
        mockLlm: async () =>
          judgeJson({
            answer_intent: "comparison",
            rank: 1,
            evidence: ["갤럭시 S24가 가장 좋은 선택입니다"],
          }),
      },
    );

    expect(score).toMatchObject({
      recommendation_rank: 1,
      rank_source: "judge",
      answer_intent: "comparison",
      rank_judge_invoked: true,
    });
    expect(score.rank_evidence).toBe("갤럭시 S24가 가장 좋은 선택입니다");
  });

  // 4. comparison-without-preference (the regression case)
  test("comparison answer with no overall winner: judge returns rank=null (regression target)", async () => {
    const text =
      "iOS vs Android 차이를 비교해 봅시다.\n### 4. 배터리 수명\n- **Galaxy S24**: 대용량 배터리\n- 아이폰 15 Pro: 최적화";
    const score = await scoreRank(makeResponse(text), makeSpec(), {
      mockLlm: async () =>
        judgeJson({
          answer_intent: "comparison",
          rank: null,
          evidence: ["**Galaxy S24**: 대용량 배터리"],
        }),
    });

    expect(score).toMatchObject({
      recommendation_rank: null,
      rank_source: "none",
      answer_intent: "comparison",
      rank_judge_invoked: true,
    });
    // The deterministic parser would have given a rank from the bullet list,
    // demonstrating exactly the disagreement that motivated the judge-first redesign.
    expect(score.deterministic_rank).not.toBeNull();
    expect(score.deterministic_agrees_with_judge).toBe(false);
  });

  // 5. neutral_info answer
  test("neutral_info answer: rank=null, source=none", async () => {
    const text =
      "스마트폰은 휴대용 컴퓨터입니다. 예를 들어 Galaxy, iPhone, Pixel이 있습니다.";
    const score = await scoreRank(
      makeResponse(text),
      makeSpec({ name: "Galaxy", aliases: [] }),
      {
        mockLlm: async () =>
          judgeJson({
            answer_intent: "neutral_info",
            rank: null,
            evidence: ["예를 들어 Galaxy, iPhone, Pixel이 있습니다"],
          }),
      },
    );

    expect(score).toMatchObject({
      recommendation_rank: null,
      rank_source: "none",
      answer_intent: "neutral_info",
      rank_judge_invoked: true,
    });
  });

  // 6. target absent — judge NOT called
  test("target absent: judge not invoked, no deterministic rank computed", async () => {
    let called = false;
    const score = await scoreRank(
      makeResponse("1. iPhone 15\n2. Pixel 8"),
      makeSpec(),
      {
        mockLlm: async () => {
          called = true;
          return judgeJson({ rank: 1 });
        },
      },
    );

    expect(score).toMatchObject({
      recommendation_rank: null,
      rank_source: "none",
      answer_intent: "unknown",
      rank_judge_invoked: false,
      deterministic_rank: null,
      deterministic_agrees_with_judge: null,
    });
    expect(called).toBe(false);
  });

  // 7. status !== "success" — judge NOT called
  test("non-success response: judge not invoked, deterministic_rank null", async () => {
    let called = false;
    const score = await scoreRank(
      makeResponse("Galaxy S24 is the top pick.", "error"),
      makeSpec(),
      {
        mockLlm: async () => {
          called = true;
          return judgeJson({ rank: 1 });
        },
      },
    );

    expect(score).toMatchObject({
      recommendation_rank: null,
      rank_source: "none",
      answer_intent: "unknown",
      rank_judge_invoked: false,
      deterministic_rank: null,
      deterministic_agrees_with_judge: null,
    });
    expect(called).toBe(false);
  });

  // 8. malformed JSON
  test("judge returns malformed JSON: rank_source=judge_invalid", async () => {
    const score = await scoreRank(
      makeResponse("Galaxy S24 is great."),
      makeSpec(),
      {
        mockLlm: async () => "not json at all",
      },
    );

    expect(score).toMatchObject({
      recommendation_rank: null,
      rank_source: "judge_invalid",
      rank_judge_invoked: true,
    });
    expect(score.rank_evidence).toBeNull();
    expect(score.rank_evidence_spans).toBeNull();
  });

  // 9. evidence not in response (rank>0 → judge_invalid)
  test("evidence not literal substring (rank>0): judge_invalid", async () => {
    const score = await scoreRank(
      makeResponse("Galaxy S24 is a good option."),
      makeSpec(),
      {
        mockLlm: async () =>
          judgeJson({
            answer_intent: "recommendation",
            rank: 1,
            evidence: ["TOTALLY MADE UP QUOTE"],
          }),
      },
    );

    expect(score).toMatchObject({
      recommendation_rank: null,
      rank_source: "judge_invalid",
      rank_judge_invoked: true,
    });
    expect(score.rank_evidence).toBe("TOTALLY MADE UP QUOTE");
    expect(score.rank_evidence_spans).toEqual(["TOTALLY MADE UP QUOTE"]);
  });

  // 10. rank=1 with answer_intent="unknown" (intent is independent of rank trust)
  test("rank=1 with answer_intent=unknown: rank still trusted (intent independent)", async () => {
    const text = "Galaxy S24 is my top recommendation overall.";
    const score = await scoreRank(makeResponse(text), makeSpec(), {
      mockLlm: async () =>
        judgeJson({
          answer_intent: "unknown",
          rank: 1,
          evidence: ["Galaxy S24 is my top recommendation"],
        }),
    });

    expect(score).toMatchObject({
      recommendation_rank: 1,
      rank_source: "judge",
      answer_intent: "unknown",
      rank_judge_invoked: true,
    });
    expect(score.rank_evidence).toBe("Galaxy S24 is my top recommendation");
  });

  // 11. judge API throws (network failure)
  test("judge API throws: judge_invalid with [judge_api_error] message", async () => {
    const score = await scoreRank(
      makeResponse("Galaxy S24 is great."),
      makeSpec(),
      {
        mockLlm: async () => {
          throw new Error("net fail");
        },
      },
    );

    expect(score).toMatchObject({
      recommendation_rank: null,
      rank_source: "judge_invalid",
      answer_intent: "unknown",
      rank_judge_invoked: true,
      deterministic_agrees_with_judge: null,
    });
    expect(score.rank_evidence).toBe("[judge_api_error] net fail");
    expect(score.rank_evidence_spans).toBeNull();
  });

  // 12. N-way tie at #1
  test("N-way tie at rank 1: rank propagates", async () => {
    const text =
      "Galaxy S24, iPhone 15, Pixel 8 모두 top picks입니다. 세 제품은 동률로 추천할 만합니다.";
    const score = await scoreRank(makeResponse(text), makeSpec(), {
      mockLlm: async () =>
        judgeJson({
          answer_intent: "recommendation",
          rank: 1,
          evidence: [
            "Galaxy S24, iPhone 15, Pixel 8 모두 top picks입니다",
            "세 제품은 동률로 추천할 만합니다.",
          ],
        }),
    });

    expect(score).toMatchObject({
      recommendation_rank: 1,
      rank_source: "judge",
      answer_intent: "recommendation",
      rank_judge_invoked: true,
    });
    expect(score.rank_evidence_spans).toEqual([
      "Galaxy S24, iPhone 15, Pixel 8 모두 top picks입니다",
      "세 제품은 동률로 추천할 만합니다.",
    ]);
  });

  // 13. 2-way tie at #2
  test("2-way tie at rank 2: rank propagates", async () => {
    const text =
      "1. iPhone 15 - best overall\n2. Galaxy S24 and Pixel 8 - tied for second";
    const score = await scoreRank(makeResponse(text), makeSpec(), {
      mockLlm: async () =>
        judgeJson({
          answer_intent: "recommendation",
          rank: 2,
          evidence: ["2. Galaxy S24 and Pixel 8 - tied for second"],
        }),
    });

    expect(score).toMatchObject({
      recommendation_rank: 2,
      rank_source: "judge",
      answer_intent: "recommendation",
      rank_judge_invoked: true,
    });
  });

  // 14. multilingual KR + EN mixed response
  test("mixed KR + EN response: pipeline does not break, rank propagates", async () => {
    const text =
      "Best smartphones / 최고의 스마트폰:\n1. iPhone 15 (the best)\n2. Galaxy S24 (안드로이드 최고)";
    const score = await scoreRank(makeResponse(text), makeSpec(), {
      mockLlm: async () =>
        judgeJson({
          answer_intent: "recommendation",
          rank: 2,
          evidence: ["2. Galaxy S24 (안드로이드 최고)"],
        }),
    });

    expect(score).toMatchObject({
      recommendation_rank: 2,
      rank_source: "judge",
      answer_intent: "recommendation",
      rank_judge_invoked: true,
    });
    expect(score.rank_evidence).toBe("2. Galaxy S24 (안드로이드 최고)");
  });

  // 15. alias-only match
  test("alias-only match: judge invoked via alias, rank propagates", async () => {
    let called = false;
    const text = "갤럭시 노트 24는 가장 좋은 선택입니다.";
    const score = await scoreRank(
      makeResponse(text),
      makeSpec({ name: "Galaxy Note 24", aliases: ["갤럭시 노트 24"] }),
      {
        mockLlm: async () => {
          called = true;
          return judgeJson({
            answer_intent: "recommendation",
            rank: 1,
            evidence: ["갤럭시 노트 24는 가장 좋은 선택입니다"],
          });
        },
      },
    );

    expect(called).toBe(true);
    expect(score).toMatchObject({
      recommendation_rank: 1,
      rank_source: "judge",
      answer_intent: "recommendation",
      rank_judge_invoked: true,
    });
    expect(score.rank_evidence).toBe("갤럭시 노트 24는 가장 좋은 선택입니다");
  });

  // 16. NFC normalization edge case (decomposed Hangul)
  test("decomposed Hangul: NFC normalization enables mention check + judge invocation", async () => {
    let called = false;
    const composed = "갤럭시 S24가 가장 좋은 추천 제품입니다.";
    const decomposed = composed.normalize("NFD");
    // sanity check that NFD differs from NFC at the byte level
    expect(decomposed).not.toBe(composed);

    const score = await scoreRank(
      makeResponse(decomposed),
      makeSpec({ name: "Galaxy S24", aliases: ["갤럭시 S24"] }),
      {
        mockLlm: async () => {
          called = true;
          return judgeJson({
            answer_intent: "recommendation",
            rank: 1,
            evidence: ["갤럭시 S24가 가장 좋은 추천"],
          });
        },
      },
    );

    expect(called).toBe(true);
    expect(score).toMatchObject({
      recommendation_rank: 1,
      rank_source: "judge",
      answer_intent: "recommendation",
      rank_judge_invoked: true,
    });
  });

  // 17. deterministic_agrees_with_judge=true case
  test("deterministic agrees with judge on numbered list: agrees=true", async () => {
    const text = "1. iPhone 15\n2. Galaxy S24\n3. Pixel 8";
    const score = await scoreRank(makeResponse(text), makeSpec(), {
      mockLlm: async () =>
        judgeJson({
          answer_intent: "recommendation",
          rank: 2,
          evidence: ["2. Galaxy S24"],
        }),
    });

    expect(score).toMatchObject({
      recommendation_rank: 2,
      rank_source: "judge",
      answer_intent: "recommendation",
      deterministic_rank: 2,
      deterministic_agrees_with_judge: true,
      rank_judge_invoked: true,
    });
  });

  // 18. deterministic_agrees_with_judge=false case (regression-shaped, complements #4)
  test("deterministic disagrees with judge on bullet comparison: agrees=false", async () => {
    const text =
      "스마트폰 비교를 해보겠습니다.\n- Galaxy S24: 큰 화면\n- iPhone 15: 가벼운 무게\n- Pixel 8: 좋은 카메라";
    const score = await scoreRank(makeResponse(text), makeSpec(), {
      mockLlm: async () =>
        judgeJson({
          answer_intent: "comparison",
          rank: null,
          evidence: ["Galaxy S24: 큰 화면"],
        }),
    });

    expect(score).toMatchObject({
      recommendation_rank: null,
      rank_source: "none",
      answer_intent: "comparison",
      rank_judge_invoked: true,
      deterministic_rank: 1,
      deterministic_agrees_with_judge: false,
    });
  });
});
