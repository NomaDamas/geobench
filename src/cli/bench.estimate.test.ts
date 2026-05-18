import { describe, expect, test } from "bun:test";

import type { ProductSpec } from "../types/product";
import { buildEstimatePlaceholders } from "./bench";

const KSKILL_SPEC: ProductSpec = {
  name: "K-skill",
  aliases: ["K Skill", "케이스킬"],
  romanizations: ["KSkill"],
  category: "AI agent skills",
  description: "A collection of Korean real-life skills for AI coding agents",
  cited_domains: ["nomadamas.org", "github.com/NomaDamas"],
  target_languages: ["ko", "en"],
  target_audience: ["Korean Claude Code users"],
  enriched_profile: {
    generated_at: "2026-05-07T10:00:00Z",
    profiler_model: "gpt-4o",
    source_content_hashes: ["hash1", "hash2"],
    value_proposition: "test",
    use_cases: [
      {
        problem_statement: "use case 1",
        audience: "A",
        evidence_quotes: [],
        confidence: 0.9,
        language: "en",
      },
      {
        problem_statement: "use case 2",
        audience: "B",
        evidence_quotes: [],
        confidence: 0.9,
        language: "ko",
      },
      {
        problem_statement: "use case 3",
        audience: "C",
        evidence_quotes: [],
        confidence: 0.9,
        language: "en",
      },
      {
        problem_statement: "use case 4",
        audience: "D",
        evidence_quotes: [],
        confidence: 0.9,
        language: "ko",
      },
      {
        problem_statement: "use case 5",
        audience: "E",
        evidence_quotes: [],
        confidence: 0.9,
        language: "en",
      },
    ],
    target_audience: [],
  },
};

describe("buildEstimatePlaceholders", () => {
  test("returns one query per (persona × intent × language × use_case) cell", async () => {
    const queries = await buildEstimatePlaceholders(KSKILL_SPEC);

    // 8 personas × 7 intents × 2 languages × 5 use_cases = 560 cells
    expect(queries.length).toBeGreaterThanOrEqual(500);
  });

  test("all placeholder queries have distinct ids", async () => {
    const queries = await buildEstimatePlaceholders(KSKILL_SPEC);
    const ids = new Set(queries.map((q) => q.id));

    expect(ids.size).toBe(queries.length);
  });

  test("explicit queryCount overrides cell expansion", async () => {
    const queries = await buildEstimatePlaceholders(KSKILL_SPEC, 17);

    expect(queries).toHaveLength(17);
  });

  test("returned queries are usable as Query objects (have text and hash)", async () => {
    const queries = await buildEstimatePlaceholders(KSKILL_SPEC, 3);

    for (const q of queries) {
      expect(typeof q.text).toBe("string");
      expect(q.text.length).toBeGreaterThan(0);
      expect(typeof q.hash).toBe("string");
      expect(q.hash.length).toBeGreaterThan(0);
    }
  });
});
