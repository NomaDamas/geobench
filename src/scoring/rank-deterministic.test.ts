import { describe, expect, test } from "bun:test";

import type { ProductSpec, ProviderResponse } from "../types";
import {
  computeDeterministicRank,
  type DeterministicRankResult,
} from "./rank-deterministic";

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

function expectResult(
  actual: DeterministicRankResult,
  expected: DeterministicRankResult,
): void {
  expect(actual.rank).toBe(expected.rank);
  expect(actual.source).toBe(expected.source);
  if (expected.evidence !== null) {
    expect(actual.evidence).toContain(expected.evidence);
  } else {
    expect(actual.evidence).toBeNull();
  }
}

describe("computeDeterministicRank", () => {
  test("markdown numbered list: target at rank 2", () => {
    const result = computeDeterministicRank(
      makeResponse("1. iPhone 15\n2. Target Phone\n3. Pixel 8"),
      makeSpec({ name: "Target Phone", aliases: [] }),
    );

    expectResult(result, { rank: 2, source: "list", evidence: "2. Target Phone" });
  });

  test("Korean 1순위: target at rank 1", () => {
    const result = computeDeterministicRank(
      makeResponse("1순위 갤럭시 S24\n2순위 아이폰 15"),
      makeSpec({ name: "갤럭시 S24", aliases: ["Galaxy S24"] }),
    );

    expectResult(result, { rank: 1, source: "list", evidence: "갤럭시 S24" });
  });

  test("Korean 첫째/둘째/셋째: target at rank 3", () => {
    const result = computeDeterministicRank(
      makeResponse("첫째 아이폰\n둘째 픽셀\n셋째 갤럭시 S24"),
      makeSpec({ name: "갤럭시 S24", aliases: ["Galaxy S24"] }),
    );

    expectResult(result, { rank: 3, source: "list", evidence: "셋째" });
  });

  test("circled numerals ①②③: target at rank 2", () => {
    const result = computeDeterministicRank(
      makeResponse("① iPhone 15\n② Galaxy S24\n③ Pixel 8"),
      makeSpec({ name: "Galaxy S24", aliases: [] }),
    );

    expectResult(result, { rank: 2, source: "list", evidence: "② Galaxy S24" });
  });

  test("bullet list: target at second bullet", () => {
    const result = computeDeterministicRank(
      makeResponse("- iPhone 15\n• Galaxy S24\n* Pixel 8"),
      makeSpec({ name: "Galaxy S24", aliases: [] }),
    );

    expectResult(result, { rank: 2, source: "list", evidence: "Galaxy S24" });
  });

  test("Korean prose markers 먼저/다음으로: target at rank 2", () => {
    const result = computeDeterministicRank(
      makeResponse("먼저 아이폰 15를 추천합니다.\n다음으로 갤럭시 S24가 좋습니다."),
      makeSpec({ name: "갤럭시 S24", aliases: ["Galaxy S24"] }),
    );

    expectResult(result, { rank: 2, source: "prose", evidence: "다음으로" });
  });

  test("English prose markers First/Second/Third: target at rank 2", () => {
    const result = computeDeterministicRank(
      makeResponse(
        "First, choose iPhone 15.\nSecond, pick Galaxy S24.\nThird, try Pixel 8.",
      ),
      makeSpec({ name: "Galaxy S24", aliases: [] }),
    );

    expectResult(result, { rank: 2, source: "prose", evidence: "Second" });
  });

  test("negative heading 비추천: suppresses rank", () => {
    const result = computeDeterministicRank(
      makeResponse("비추천:\n1. iPhone 15\n2. Galaxy S24\n3. Pixel 8"),
      makeSpec({ name: "Galaxy S24", aliases: [] }),
    );

    expectResult(result, { rank: null, source: null, evidence: null });
  });

  test("contrast term 보다: returns null", () => {
    const result = computeDeterministicRank(
      makeResponse("1. 아이폰이 갤럭시 S24보다 좋습니다."),
      makeSpec({ name: "갤럭시 S24", aliases: ["Galaxy S24"] }),
    );

    expectResult(result, { rank: null, source: null, evidence: null });
  });

  test("contrast term 'better than': returns null", () => {
    const result = computeDeterministicRank(
      makeResponse("1. iPhone is better than Galaxy S24 for most people."),
      makeSpec({ name: "Galaxy S24", aliases: [] }),
    );

    expectResult(result, { rank: null, source: null, evidence: null });
  });

  test("target not mentioned: returns null", () => {
    const result = computeDeterministicRank(
      makeResponse("1. iPhone 15\n2. Pixel 8"),
      makeSpec({ name: "Galaxy S24", aliases: [] }),
    );

    expectResult(result, { rank: null, source: null, evidence: null });
  });

  test("multiple aliases: earliest rank wins", () => {
    const result = computeDeterministicRank(
      makeResponse("1. iPhone 15\n2. Galaxy S24\n3. S24 Ultra"),
      makeSpec({
        name: "갤럭시 S24",
        aliases: ["Galaxy S24", "S24 Ultra"],
      }),
    );

    expectResult(result, { rank: 2, source: "list", evidence: "Galaxy S24" });
  });

  test("short alias 'S': does not match inside longer words", () => {
    const result = computeDeterministicRank(
      makeResponse("1. Sony Xperia\n2. Samsung Galaxy"),
      makeSpec({ name: "Target", aliases: ["S"], romanizations: [] }),
    );

    expectResult(result, { rank: null, source: null, evidence: null });
  });

  test("smartphone regression fixture: 갤럭시 S24 under section header → rank 1 (audit signal)", () => {
    const text = [
      "### 4. 배터리 수명",
      "- **갤럭시 S24**: 대용량 배터리",
      "- 아이폰 15: 중간 배터리",
    ].join("\n");

    const result = computeDeterministicRank(
      makeResponse(text),
      makeSpec({ name: "갤럭시 S24", aliases: ["Galaxy S24"] }),
    );

    expect(result.rank).toBe(1);
    expect(result.source).toBe("list");
    expect(result.evidence).not.toBeNull();
  });

  test("status=error: returns null without parsing", () => {
    const result = computeDeterministicRank(
      makeResponse("1. Galaxy S24\n2. iPhone 15", "error"),
      makeSpec({ name: "Galaxy S24", aliases: [] }),
    );

    expectResult(result, { rank: null, source: null, evidence: null });
  });

  test("status=refused: returns null", () => {
    const result = computeDeterministicRank(
      makeResponse("Galaxy S24 is the best.", "refused"),
      makeSpec({ name: "Galaxy S24", aliases: [] }),
    );

    expectResult(result, { rank: null, source: null, evidence: null });
  });

  test("pure function: identical inputs produce identical outputs", () => {
    const response = makeResponse("1. iPhone 15\n2. Galaxy S24\n3. Pixel 8");
    const spec = makeSpec({ name: "Galaxy S24", aliases: [] });

    const first = computeDeterministicRank(response, spec);
    const second = computeDeterministicRank(response, spec);

    expect(first.rank).toBe(second.rank);
    expect(first.source).toBe(second.source);
    expect(first.evidence).toBe(second.evidence);
  });

  test("Japanese ordinals 第一/第二: target at rank 2", () => {
    const result = computeDeterministicRank(
      makeResponse("第一 iPhone 15\n第二 Galaxy S24"),
      makeSpec({ name: "Galaxy S24", aliases: [] }),
    );

    expectResult(result, { rank: 2, source: "prose", evidence: "第二" });
  });

  test("Korean numeric ordinals 첫 번째/두 번째/세 번째: target at rank 3", () => {
    const result = computeDeterministicRank(
      makeResponse("첫 번째 아이폰\n두 번째 픽셀\n세 번째 갤럭시 S24"),
      makeSpec({ name: "갤럭시 S24", aliases: ["Galaxy S24"] }),
    );

    expectResult(result, { rank: 3, source: "list", evidence: "세 번째" });
  });
});
