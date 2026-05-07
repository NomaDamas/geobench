import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { APICallError } from "ai";

import { ProviderError, RateLimitError } from "../errors";
import type { ProviderAdapter } from "../types";

import {
  classifyOpenAIStatus,
  extractOpenAICitations,
  extractOpenAIText,
  mapOpenAIError,
  openaiAdapter,
} from "./openai";

const FIXTURE_DIR = join(
  import.meta.dir,
  "..",
  "..",
  "fixtures",
  "responses",
  "openai",
);

function loadFixture(name: string): unknown {
  const path = join(FIXTURE_DIR, name);
  return JSON.parse(readFileSync(path, "utf8"));
}

describe("extractOpenAICitations", () => {
  test("pulls url_citation annotations and derives the domain", () => {
    const raw = loadFixture("mention-with-citation.json");
    const citations = extractOpenAICitations(raw);

    expect(citations).toHaveLength(1);
    expect(citations[0]).toEqual({
      url: "https://www.samsung.com/kr/smartphones/galaxy-s25/",
      title: "Samsung Galaxy S25",
      cited_text: null,
      domain: "www.samsung.com",
    });
    expect(citations[0]?.domain.endsWith("samsung.com")).toBe(true);
  });

  test("returns empty array when no citations are present", () => {
    const raw = loadFixture("no-mention.json");
    expect(extractOpenAICitations(raw)).toEqual([]);
  });

  test("returns empty array on a refusal payload", () => {
    const raw = loadFixture("refused.json");
    expect(extractOpenAICitations(raw)).toEqual([]);
  });

  test("tolerates malformed inputs without throwing", () => {
    expect(extractOpenAICitations(null)).toEqual([]);
    expect(extractOpenAICitations({})).toEqual([]);
    expect(extractOpenAICitations({ output: [{}] })).toEqual([]);
    expect(extractOpenAICitations({ output: [{ content: [{}] }] })).toEqual([]);
  });
});

describe("extractOpenAIText", () => {
  test("returns concatenated content text when output_text is missing", () => {
    const raw = loadFixture("mention-with-citation.json");
    const text = extractOpenAIText(raw);
    expect(text).toBe(
      "삼성 갤럭시 S25는 최신 플래그십 스마트폰으로 소개됩니다.",
    );
  });

  test("returns the no-mention text body", () => {
    const raw = loadFixture("no-mention.json");
    const text = extractOpenAIText(raw);
    expect(text.length).toBeGreaterThan(0);
    expect(text.toLowerCase()).toContain("samsung services");
  });

  test("prefers top-level output_text when provided", () => {
    const text = extractOpenAIText({
      output_text: "shortcut text",
      output: [],
    });
    expect(text).toBe("shortcut text");
  });

  test("returns empty string for refusal payload (no output_text)", () => {
    const raw = loadFixture("refused.json");
    const text = extractOpenAIText(raw);
    expect(text).toBe("");
  });
});

describe("classifyOpenAIStatus", () => {
  test("flags refusal content as refused", () => {
    const raw = loadFixture("refused.json");
    expect(classifyOpenAIStatus(raw, "")).toBe("refused");
  });

  test("flags 'I can't' text as refused even without refusal content", () => {
    expect(classifyOpenAIStatus({}, "I can't help with that")).toBe("refused");
    expect(classifyOpenAIStatus({}, "I'm unable to comply")).toBe("refused");
    expect(classifyOpenAIStatus({}, "I cannot answer")).toBe("refused");
  });

  test("flags empty text as empty", () => {
    expect(classifyOpenAIStatus({}, "")).toBe("empty");
  });

  test("flags non-empty answer as success", () => {
    const raw = loadFixture("mention-with-citation.json");
    const text = extractOpenAIText(raw);
    expect(classifyOpenAIStatus(raw, text)).toBe("success");
  });
});

describe("mapOpenAIError", () => {
  test("maps 429 to RateLimitError with retryAfterMs", () => {
    const error = new APICallError({
      message: "rate limited",
      url: "https://api.openai.com/v1/responses",
      requestBodyValues: {},
      statusCode: 429,
      responseHeaders: { "retry-after": "2" },
    });
    const mapped = mapOpenAIError(error);
    expect(mapped).toBeInstanceOf(RateLimitError);
    if (mapped instanceof RateLimitError) {
      expect(mapped.retryAfterMs).toBe(2000);
      expect(mapped.retryable).toBe(true);
      expect(mapped.status).toBe(429);
      expect(mapped.provider).toBe("openai");
    }
  });

  test("maps 5xx to retryable ProviderError", () => {
    const error = new APICallError({
      message: "server boom",
      url: "https://api.openai.com/v1/responses",
      requestBodyValues: {},
      statusCode: 503,
    });
    const mapped = mapOpenAIError(error);
    expect(mapped).toBeInstanceOf(ProviderError);
    expect(mapped).not.toBeInstanceOf(RateLimitError);
    expect(mapped.retryable).toBe(true);
    expect(mapped.status).toBe(503);
  });

  test("maps non-429 4xx to non-retryable ProviderError", () => {
    const error = new APICallError({
      message: "bad request",
      url: "https://api.openai.com/v1/responses",
      requestBodyValues: {},
      statusCode: 400,
    });
    const mapped = mapOpenAIError(error);
    expect(mapped).toBeInstanceOf(ProviderError);
    expect(mapped).not.toBeInstanceOf(RateLimitError);
    expect(mapped.retryable).toBe(false);
    expect(mapped.status).toBe(400);
  });

  test("retry-after with non-numeric header yields null retryAfterMs", () => {
    const error = new APICallError({
      message: "rate limited",
      url: "https://api.openai.com/v1/responses",
      requestBodyValues: {},
      statusCode: 429,
      responseHeaders: { "Retry-After": "later" },
    });
    const mapped = mapOpenAIError(error);
    expect(mapped).toBeInstanceOf(RateLimitError);
    if (mapped instanceof RateLimitError) {
      expect(mapped.retryAfterMs).toBeNull();
    }
  });
});

describe("openaiAdapter type contract", () => {
  test("matches the ProviderAdapter signature", () => {
    const adapter: ProviderAdapter = openaiAdapter;
    expect(typeof adapter).toBe("function");
    expect(adapter.length).toBe(2);
  });
});
