import { describe, expect, test } from "bun:test";

import type { ProductSpec } from "../types/product";
import type { ProviderResponse } from "../types/result";
import {
  cosineSimilarity,
  type EmbeddingPipeline,
  type EmbeddingPipelineFactory,
  scoreEmbedding,
} from "./embedding";

describe("scoreEmbedding", () => {
  test("co-occurrence guard rejects high-similarity chunks without alias", async () => {
    const stub = makeFactory(() => new Float32Array([1, 0, 0]));

    const score = await scoreEmbedding(
      makeResponse("The Milky Way galaxy is fascinating"),
      makeSpec({ name: "Samsung Galaxy", aliases: ["Samsung"] }),
      { pipelineFactory: stub.factory },
    );

    expect(score.matched).toBe(false);
    expect(score.matched_chunks).toEqual([]);
    expect(score.max_similarity).toBeCloseTo(1, 5);
    expect(score.skipped).toBe(false);
  });

  test("matches when chunk is similar AND alias co-occurs", async () => {
    const stub = makeFactory(() => new Float32Array([1, 0, 0]));

    const score = await scoreEmbedding(
      makeResponse("Samsung Galaxy S25 is the best phone"),
      makeSpec({ name: "Samsung Galaxy", aliases: ["Samsung"] }),
      { pipelineFactory: stub.factory },
    );

    expect(score.matched).toBe(true);
    expect(score.matched_chunks).toEqual([
      "Samsung Galaxy S25 is the best phone",
    ]);
    expect(score.max_similarity).toBeCloseTo(1, 5);
    expect(score.skipped).toBe(false);
  });

  test("noEmbedding option short-circuits without invoking pipeline", async () => {
    const stub = makeFactory(() => new Float32Array([1, 0, 0]));

    const score = await scoreEmbedding(
      makeResponse("Samsung Galaxy S25 review"),
      makeSpec({ name: "Samsung Galaxy", aliases: ["Samsung"] }),
      { noEmbedding: true, pipelineFactory: stub.factory },
    );

    expect(score.skipped).toBe(true);
    expect(score.matched).toBe(false);
    expect(score.max_similarity).toBe(0);
    expect(score.matched_chunks).toEqual([]);
    expect(stub.calls).toEqual([]);
  });

  test("returns no match when similarity is below threshold even when alias is present", async () => {
    let callIndex = 0;
    const stub = makeFactory(() => {
      callIndex += 1;
      return callIndex === 1
        ? new Float32Array([1, 0, 0])
        : new Float32Array([0, 1, 0]);
    });

    const score = await scoreEmbedding(
      makeResponse("Samsung is a company"),
      makeSpec({ name: "Samsung Galaxy", aliases: ["Samsung"] }),
      { pipelineFactory: stub.factory },
    );

    expect(score.matched).toBe(false);
    expect(score.max_similarity).toBeCloseTo(0, 5);
    expect(score.matched_chunks).toEqual([]);
  });

  test("returns no match when spec has no aliases", async () => {
    const stub = makeFactory(() => new Float32Array([1, 0, 0]));

    const score = await scoreEmbedding(
      makeResponse("Samsung Galaxy S25 is the best phone"),
      makeSpec({ name: "Samsung Galaxy", aliases: [] }),
      { pipelineFactory: stub.factory },
    );

    expect(score.matched).toBe(false);
    expect(score.skipped).toBe(false);
    expect(stub.calls).toEqual([]);
  });

  test("splits multi-sentence text into chunks and matches the right one", async () => {
    const stub = makeFactory((text) =>
      text.includes("Galaxy")
        ? new Float32Array([1, 0, 0])
        : new Float32Array([0, 1, 0]),
    );

    const score = await scoreEmbedding(
      makeResponse(
        "The weather is nice today. Samsung Galaxy S25 is the best phone.",
      ),
      makeSpec({ name: "Samsung Galaxy", aliases: ["Samsung"] }),
      { pipelineFactory: stub.factory },
    );

    expect(score.matched).toBe(true);
    expect(score.matched_chunks).toEqual([
      "Samsung Galaxy S25 is the best phone",
    ]);
  });
});

describe("cosineSimilarity", () => {
  test("returns 1 for identical vectors", () => {
    expect(cosineSimilarity([1, 0, 0], [1, 0, 0])).toBeCloseTo(1, 5);
  });

  test("returns 0 for orthogonal vectors", () => {
    expect(cosineSimilarity([1, 0, 0], [0, 1, 0])).toBeCloseTo(0, 5);
  });

  test("returns -1 for opposite vectors", () => {
    expect(cosineSimilarity([1, 0, 0], [-1, 0, 0])).toBeCloseTo(-1, 5);
  });

  test("returns 0 for empty vectors", () => {
    expect(cosineSimilarity([], [])).toBe(0);
  });

  test("returns 0 for length mismatch", () => {
    expect(cosineSimilarity([1, 0, 0], [1, 0])).toBe(0);
  });

  test("returns 0 when one vector has zero magnitude", () => {
    expect(cosineSimilarity([0, 0, 0], [1, 1, 1])).toBe(0);
  });
});

function makeFactory(makeEmbedding: (text: string) => Float32Array): {
  factory: EmbeddingPipelineFactory;
  calls: string[];
} {
  const calls: string[] = [];
  const extractor: EmbeddingPipeline = async (texts) => {
    const text = Array.isArray(texts) ? texts.join(" ") : texts;
    calls.push(text);
    return { data: makeEmbedding(text) };
  };
  const factory: EmbeddingPipelineFactory = async () => extractor;
  return { factory, calls };
}

function makeSpec(overrides: Partial<ProductSpec> = {}): ProductSpec {
  return {
    name: "Samsung Galaxy",
    aliases: [],
    romanizations: [],
    category: "smartphone",
    description: "phone",
    cited_domains: [],
    target_languages: ["en"],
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
