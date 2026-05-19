import { describe, expect, test } from "bun:test";

import type { ProductSpec } from "../types/product";
import { synthesizeQueries } from "./synthesizer";

describe("synthesizeQueries", () => {
  test("expands the persona, intent, and language cross-product", async () => {
    const result = await synthesizeQueries(makeSpec(), {
      personas: ["beginner", "power-user", "comparison-shopper", "skeptic"],
      intents: ["definition", "comparison", "recommendation"],
      languages: ["ko", "en"],
      mockLlm: async (prompt) =>
        `unbranded query ${prompt.match(/Persona: (.*)/)?.[1]} ${prompt.match(/Intent: (.*)/)?.[1]} ${prompt.match(/Language: (.*)/)?.[1]}`,
    });

    expect(result.queries.length).toBeGreaterThanOrEqual(24);
    expect(result.queries).toHaveLength(24);
    expect(new Set(result.queries.map((query) => query.persona_id)).size).toBe(
      4,
    );
    expect(new Set(result.queries.map((query) => query.intent_id)).size).toBe(
      3,
    );
    expect(new Set(result.queries.map((query) => query.language)).size).toBe(2);
  });

  test("deduplicates identical normalized query hashes", async () => {
    let callCount = 0;
    const result = await synthesizeQueries(makeSpec(), {
      personas: ["beginner"],
      intents: ["definition", "comparison", "recommendation"],
      languages: ["en"],
      mockLlm: async () => {
        callCount += 1;
        return callCount <= 2
          ? "best wireless earbuds for commuting"
          : "comfortable earbuds for meetings";
      },
    });

    expect(result.queries).toHaveLength(2);
    expect(new Set(result.queries.map((query) => query.hash)).size).toBe(2);
  });

  test("drops synthesized queries that contain brand names or aliases", async () => {
    const result = await synthesizeQueries(
      makeSpec({ name: "갤럭시 버즈", aliases: ["삼성", "Galaxy Buds"] }),
      {
        personas: ["beginner"],
        intents: ["definition", "comparison"],
        languages: ["ko"],
        mockLlm: async (prompt) =>
          prompt.includes("Definition")
            ? "삼성 무선 이어폰 추천"
            : "무선 이어폰 추천",
      },
    );

    expect(result.queries).toHaveLength(1);
    expect(result.queries[0]?.text).toBe("무선 이어폰 추천");
  });

  test("prompt makes persona id and intent id visible to the LLM", async () => {
    const capturedPrompts: string[] = [];
    await synthesizeQueries(makeSpec(), {
      personas: ["beginner", "power-user"],
      intents: ["definition", "comparison"],
      languages: ["en"],
      mockLlm: async (prompt) => {
        capturedPrompts.push(prompt);
        return `q ${capturedPrompts.length}`;
      },
    });

    expect(capturedPrompts.length).toBeGreaterThan(0);
    expect(capturedPrompts.some((p) => p.toLowerCase().includes("beginner")))
      .toBe(true);
    expect(capturedPrompts.some((p) => p.toLowerCase().includes("power-user")))
      .toBe(true);
    expect(capturedPrompts.some((p) => p.toLowerCase().includes("definition")))
      .toBe(true);
    expect(capturedPrompts.some((p) => p.toLowerCase().includes("comparison")))
      .toBe(true);
  });

  test("passes previously synthesized queries as avoid-context to the LLM", async () => {
    const seen: string[] = [];
    let call = 0;
    const result = await synthesizeQueries(makeSpec(), {
      personas: ["beginner"],
      intents: ["definition", "comparison", "recommendation"],
      languages: ["en"],
      mockLlm: async (prompt) => {
        seen.push(prompt);
        call += 1;
        return `unique query number ${call}`;
      },
    });

    expect(result.queries.length).toBe(3);
    expect(seen[2]).toContain("unique query number 1");
    expect(seen[2]).toContain("unique query number 2");
  });

  test("avoid-context window is bounded to 3 examples (was 6 — reduced to curb few-shot bias)", async () => {
    const seenPrompts: string[] = [];
    let call = 0;
    await synthesizeQueries(makeSpec(), {
      personas: ["beginner"],
      intents: ["definition", "comparison", "recommendation", "how-to", "pricing"],
      languages: ["en"],
      mockLlm: async (prompt) => {
        seenPrompts.push(prompt);
        call += 1;
        return `distinct query phrase ${call}`;
      },
    });

    const finalPrompt = seenPrompts[seenPrompts.length - 1] ?? "";
    expect(finalPrompt).toContain("distinct query phrase 2");
    expect(finalPrompt).toContain("distinct query phrase 3");
    expect(finalPrompt).toContain("distinct query phrase 4");
    expect(finalPrompt).not.toContain("distinct query phrase 1");
  });

  test("avoid-context instruction emphasizes diversity, not just duplication", async () => {
    const seen: string[] = [];
    await synthesizeQueries(makeSpec(), {
      personas: ["beginner"],
      intents: ["definition", "comparison"],
      languages: ["en"],
      mockLlm: async (prompt) => {
        seen.push(prompt);
        return `q ${seen.length}`;
      },
    });
    const second = seen[1] ?? "";
    const lower = second.toLowerCase();
    expect(
      lower.includes("vary") ||
        lower.includes("distinct") ||
        lower.includes("different angle") ||
        lower.includes("avoid reusing"),
    ).toBe(true);
  });

  test("returns collision metadata when many cells collapse to one normalized text", async () => {
    const result = await synthesizeQueries(makeSpec(), {
      personas: ["beginner", "power-user"],
      intents: ["definition", "comparison"],
      languages: ["en"],
      mockLlm: async () => "same query for every cell",
    });

    expect(result.queries).toHaveLength(1);
    expect(result.collisions).toBeDefined();
    expect(result.collisions?.length).toBe(3);
    expect(result.collisions?.[0]).toMatchObject({
      persona_id: expect.any(String),
      intent_id: expect.any(String),
      language: expect.any(String),
      collided_with_query_id: expect.any(String),
    });
  });
});

function makeSpec(overrides: Partial<ProductSpec> = {}): ProductSpec {
  return {
    name: "Acme Pods",
    aliases: ["AcmePods"],
    romanizations: [],
    category: "wireless earbuds",
    description: "Everyday earbuds for calls and music.",
    cited_domains: ["example.com"],
    target_languages: ["ko", "en"],
    target_audience: ["consumers"],
    ...overrides,
  };
}
