import { describe, expect, test } from "bun:test";
import { ZodError } from "zod";

import { ProductSpec } from "./product";

const baseRequiredFields = {
  name: "서울 맛집 GEO 벤치마크",
  aliases: ["GEO 벤치마크", "맛집 GEO"],
  romanizations: ["seoul matjip geo benchmak"],
  cited_domains: ["naver.com", "mangoplate.com"],
  target_languages: ["ko"],
  target_audience: ["product teams", "evaluation engineers"],
};

const validEnrichedProfile = {
  generated_at: "2025-01-15T10:00:00Z",
  profiler_model: "gpt-4o",
  source_content_hashes: ["sha256:abc123"],
  value_proposition: "Helps Korean teams measure GEO performance",
  use_cases: [
    {
      problem_statement: "Need to evaluate GEO across LLMs",
      audience: "product teams",
      evidence_quotes: ["GEO 평가가 어렵다"],
      confidence: 0.9,
      language: "ko" as const,
    },
  ],
  target_audience: [
    {
      segment: "product teams",
      pains: ["GEO 평가 도구 부족"],
    },
  ],
};

describe("ProductSpec", () => {
  test("parses a valid Korean spec with category + description", () => {
    const spec = ProductSpec.parse({
      ...baseRequiredFields,
      category: "food-discovery",
      description: "한국어 질의에 대한 GEO 품질을 평가하는 벤치마크",
    });

    expect(spec.name).toBe("서울 맛집 GEO 벤치마크");
    expect(spec.aliases).toContain("GEO 벤치마크");
    expect(spec.category).toBe("food-discovery");
  });

  test("parses spec with description-only (no category)", () => {
    const spec = ProductSpec.parse({
      ...baseRequiredFields,
      description: "한국어 질의에 대한 GEO 품질을 평가하는 벤치마크",
    });

    expect(spec.category).toBeUndefined();
    expect(spec.description).toBe(
      "한국어 질의에 대한 GEO 품질을 평가하는 벤치마크",
    );
  });

  test("parses spec with discovery_sources-only", () => {
    const spec = ProductSpec.parse({
      ...baseRequiredFields,
      discovery_sources: [
        "https://example.com/about",
        "https://example.com/docs",
      ],
    });

    expect(spec.description).toBeUndefined();
    expect(spec.discovery_sources).toEqual([
      "https://example.com/about",
      "https://example.com/docs",
    ]);
  });

  test("parses spec with enriched_profile-only", () => {
    const spec = ProductSpec.parse({
      ...baseRequiredFields,
      enriched_profile: validEnrichedProfile,
    });

    expect(spec.description).toBeUndefined();
    expect(spec.discovery_sources).toBeUndefined();
    expect(spec.enriched_profile?.value_proposition).toBe(
      "Helps Korean teams measure GEO performance",
    );
    expect(spec.enriched_profile?.use_cases).toHaveLength(1);
  });

  test("parses spec with all three (description + discovery_sources + enriched_profile)", () => {
    const spec = ProductSpec.parse({
      ...baseRequiredFields,
      category: "food-discovery",
      description: "한국어 질의에 대한 GEO 품질을 평가하는 벤치마크",
      discovery_sources: ["https://example.com"],
      enriched_profile: validEnrichedProfile,
    });

    expect(spec.description).toBeDefined();
    expect(spec.discovery_sources).toHaveLength(1);
    expect(spec.enriched_profile).toBeDefined();
  });

  test("rejects spec with NEITHER description NOR discovery_sources NOR enriched_profile", () => {
    let caught: unknown;
    try {
      ProductSpec.parse(baseRequiredFields);
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(ZodError);
    const zodError = caught as ZodError;
    const messages = zodError.issues.map((i) => i.message).join(" | ");
    expect(messages).toContain(
      "ProductSpec must have at least one of: description, discovery_sources, or enriched_profile",
    );
  });

  test("rejects discovery_sources with non-URL string", () => {
    expect(() =>
      ProductSpec.parse({
        ...baseRequiredFields,
        discovery_sources: ["not-a-valid-url", "https://example.com"],
      }),
    ).toThrow(ZodError);
  });

  test("rejects enriched_profile with malformed UseCase (missing fields)", () => {
    expect(() =>
      ProductSpec.parse({
        ...baseRequiredFields,
        enriched_profile: {
          ...validEnrichedProfile,
          use_cases: [
            {
              problem_statement: "missing audience and other fields",
            },
          ],
        },
      }),
    ).toThrow(ZodError);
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
