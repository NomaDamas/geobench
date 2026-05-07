import { describe, expect, test } from "bun:test";
import { ZodError } from "zod";

import { ProductSpec } from "./product";

describe("ProductSpec", () => {
  test("parses a valid Korean spec", () => {
    const spec = ProductSpec.parse({
      name: "서울 맛집 GEO 벤치마크",
      aliases: ["GEO 벤치마크", "맛집 GEO"],
      romanizations: ["seoul matjip geo benchmak"],
      category: "food-discovery",
      description: "한국어 질의에 대한 GEO 품질을 평가하는 벤치마크",
      cited_domains: ["naver.com", "mangoplate.com"],
      target_languages: ["ko"],
      target_audience: ["product teams", "evaluation engineers"],
    });

    expect(spec.name).toBe("서울 맛집 GEO 벤치마크");
    expect(spec.aliases).toContain("GEO 벤치마크");
  });

  test("rejects missing aliases with ZodError", () => {
    expect(() =>
      ProductSpec.parse({
        name: "서울 맛집 GEO 벤치마크",
        romanizations: ["seoul matjip geo benchmak"],
        category: "food-discovery",
        description: "한국어 질의에 대한 GEO 품질을 평가하는 벤치마크",
        cited_domains: ["naver.com", "mangoplate.com"],
        target_languages: ["ko"],
        target_audience: ["product teams", "evaluation engineers"],
      }),
    ).toThrow(ZodError);
  });
});
