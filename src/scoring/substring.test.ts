import { describe, expect, test } from "bun:test";

import type { ProductSpec } from "../types/product";
import type { ProviderResponse } from "../types/result";
import { scoreSubstring } from "./substring";

describe("scoreSubstring", () => {
  // first_position is internal-only; these assertions verify the substring contract.
  test("matches Korean aliases at CJK character level", () => {
    const score = scoreSubstring(
      makeResponse("삼성전자가 발표한 갤럭시 S25는..."),
      makeSpec({
        name: "Galaxy S25",
        aliases: ["삼성", "Samsung", "Galaxy", "갤럭시"],
      }),
    );

    expect(score.matched).toBe(true);
    expect(score.matched_terms).toContain("삼성");
    expect(score.matched_terms).toContain("갤럭시");
    expect(score.first_position).toBe(0);
    expect(score.total_occurrences).toBe(2);
  });

  test("does not infer cross-script romanization", () => {
    const score = scoreSubstring(
      makeResponse("Samsung Electronics announced a phone."),
      makeSpec({ aliases: ["삼성"] }),
    );

    expect(score.matched).toBe(false);
    expect(score.matched_terms).toEqual([]);
    expect(score.first_position).toBe(-1);
    expect(score.total_occurrences).toBe(0);
  });

  test("matches cross-script text only when romanization is declared", () => {
    const score = scoreSubstring(
      makeResponse("Samsung Electronics announced a phone."),
      makeSpec({ aliases: ["삼성", "Samsung"] }),
    );

    expect(score.matched).toBe(true);
    expect(score.matched_terms).toEqual(["Samsung"]);
  });
});

function makeSpec(overrides: Partial<ProductSpec> = {}): ProductSpec {
  return {
    name: "갤럭시 S25",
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
