import { describe, expect, test } from "bun:test";

import type { ProductSpec } from "../types/product";
import type { ProviderResponse } from "../types/result";
import { scoreFuzzy } from "./fuzzy";

describe("scoreFuzzy", () => {
  test("matches Korean aliases through morpheme splitting", () => {
    const score = scoreFuzzy(
      makeResponse("갤럭시폰을 사고 싶다"),
      makeSpec({ aliases: ["갤럭시"] }),
    );

    expect(score.fuzzy_matched).toBe(true);
    expect(score.matched_via).toBe("morpheme");
    expect(score.similarity).toBe(1);
  });

  test("matches Latin aliases with a bounded Levenshtein typo", () => {
    const score = scoreFuzzy(
      makeResponse("Samsng announced a new device."),
      makeSpec({ aliases: ["Samsung"] }),
    );

    expect(score.fuzzy_matched).toBe(true);
    expect(score.matched_via).toBe("levenshtein");
    expect(score.similarity).toBeGreaterThan(0.8);
  });

  test("does not apply Levenshtein to CJK aliases", () => {
    const score = scoreFuzzy(
      makeResponse("삼승이 좋다"),
      makeSpec({ aliases: ["삼성"] }),
    );

    expect(score.fuzzy_matched).toBe(false);
    expect(score.matched_via).toBeNull();
  });

  test("does not match single-character Korean alias inside an unrelated morpheme", () => {
    const score = scoreFuzzy(
      makeResponse("갤럭시폰을 사고 싶다"),
      makeSpec({ aliases: ["폰"] }),
    );

    expect(score.fuzzy_matched).toBe(false);
    expect(score.matched_via).toBeNull();
  });

  test("does not match a 1-char fragment of a longer Korean compound", () => {
    const score = scoreFuzzy(
      makeResponse("갤럭시폰을 사고 싶다"),
      makeSpec({ aliases: ["시"] }),
    );

    expect(score.fuzzy_matched).toBe(false);
    expect(score.matched_via).toBeNull();
  });

  test("still matches multi-character Korean aliases via morpheme path", () => {
    const score = scoreFuzzy(
      makeResponse("갤럭시폰을 사고 싶다"),
      makeSpec({ aliases: ["갤럭시"] }),
    );

    expect(score.fuzzy_matched).toBe(true);
    expect(score.matched_via).toBe("morpheme");
  });

  test("does not Levenshtein-match very short Latin aliases (under 3 chars)", () => {
    const score = scoreFuzzy(
      makeResponse("X is a great brand"),
      makeSpec({ aliases: ["AI"] }),
    );

    expect(score.fuzzy_matched).toBe(false);
  });
});

function makeSpec(overrides: Partial<ProductSpec> = {}): ProductSpec {
  return {
    name: "",
    aliases: [],
    romanizations: [],
    category: "smartphone",
    description: "phone",
    cited_domains: [],
    target_languages: ["ko"],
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
