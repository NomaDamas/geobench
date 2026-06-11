import { describe, expect, test } from "bun:test";

import type { ProductSpec, ProviderId, Query } from "../types";
import { assessRunQuality, type QualityAdvisoryCode } from "./quality";

const productWithoutProfile: ProductSpec = {
  name: "Target",
  aliases: [],
  romanizations: [],
  description: "A product for testing",
  cited_domains: ["target.example"],
  target_languages: ["en", "ko"],
  target_audience: ["buyers"],
};

const productWithProfile: ProductSpec = {
  ...productWithoutProfile,
  competitors: ["Rival One", "Rival Two"],
  discovery_sources: ["https://target.example/docs"],
  enriched_profile: {
    generated_at: "2026-05-21T00:00:00.000Z",
    profiler_model: "test-model",
    source_content_hashes: ["hash"],
    value_proposition: "Test value proposition",
    use_cases: [
      {
        problem_statement: "Need a reliable target product",
        audience: "buyers",
        evidence_quotes: ["reliable target product"],
        confidence: 0.9,
        language: "en",
      },
    ],
    target_audience: [{ segment: "buyers", pains: ["uncertainty"] }],
  },
};

function query(
  id: string,
  language: string,
  personaId: string,
  intentId: string,
): Query {
  return {
    id,
    text: `query ${id}`,
    language,
    persona_id: personaId,
    intent_id: intentId,
    hash: id,
  };
}

function codes(
  input: Parameters<typeof assessRunQuality>[0],
): Set<QualityAdvisoryCode> {
  return new Set(assessRunQuality(input).map((advisory) => advisory.code));
}

describe("assessRunQuality", () => {
  test("flags all 11 GEO measurement quality gaps on a thin run", () => {
    const result = codes({
      product: productWithoutProfile,
      providers: ["openai"],
      queries: [query("q1", "en", "beginner", "definition")],
      records: [
        { response_status: "error", citation_count: 0, surface: "api" },
      ],
      judgeRate: 0.1,
      shots: 1,
      mode: "benchmark",
    });

    expect(result).toEqual(
      new Set<QualityAdvisoryCode>([
        "low_query_count",
        "single_provider",
        "missing_browser_surface",
        "thin_judge_sample",
        "low_repetition",
        "missing_enriched_profile",
        "low_language_diversity",
        "low_persona_or_intent_diversity",
        "no_target_citations",
        "high_failure_rate",
        "missing_competitor_set",
      ]),
    );
  });

  test("flags missing_competitor_set when the spec has an empty competitor list", () => {
    const result = codes({
      product: { ...productWithProfile, competitors: [] },
      providers: ["openai", "anthropic"],
      queries: [query("q1", "en", "beginner", "definition")],
      records: [
        { response_status: "success", citation_count: 1, surface: "browser" },
      ],
      judgeRate: 1,
      shots: 3,
      mode: "benchmark",
    });

    expect(result.has("missing_competitor_set")).toBe(true);
  });

  test("returns no advisories for a broad, repeated, multi-surface run", () => {
    const queries = Array.from({ length: 30 }, (_, index) =>
      query(
        `q${index}`,
        index % 2 === 0 ? "en" : "ko",
        index % 2 === 0 ? "beginner" : "expert",
        index % 2 === 0 ? "comparison" : "recommendation",
      ),
    );
    const providers: ProviderId[] = ["openai", "anthropic"];
    const records = queries.flatMap((_, index) =>
      providers.map((provider, providerIndex) => ({
        response_status: "success",
        citation_count: provider === "openai" && index === 0 ? 1 : 0,
        surface: providerIndex === 0 ? ("browser" as const) : ("api" as const),
      })),
    );

    expect(
      assessRunQuality({
        product: productWithProfile,
        providers,
        queries,
        records,
        judgeRate: 1,
        shots: 3,
        mode: "benchmark",
      }),
    ).toEqual([]);
  });

  test("monitoring runs require more repetition than benchmark runs", () => {
    const queries = Array.from({ length: 30 }, (_, index) =>
      query(
        `q${index}`,
        index % 2 === 0 ? "en" : "ko",
        index % 2 === 0 ? "beginner" : "expert",
        index % 2 === 0 ? "comparison" : "recommendation",
      ),
    );

    expect(
      codes({
        product: productWithProfile,
        providers: ["openai", "anthropic"],
        queries,
        records: [
          { response_status: "success", citation_count: 1, surface: "browser" },
        ],
        judgeRate: 1,
        shots: 3,
        mode: "monitoring",
      }).has("low_repetition"),
    ).toBe(true);
  });
});
