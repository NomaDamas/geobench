import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import type { ProviderAdapter } from "../types";

import {
  buildPerplexityResponseFromRaw,
  extractPerplexityCitations,
  extractPerplexityText,
  perplexityAdapter,
} from "./perplexity";

const FIXTURE_DIR = join(
  import.meta.dir,
  "..",
  "..",
  "fixtures",
  "responses",
  "perplexity",
);

function loadFixture(name: string): unknown {
  const path = join(FIXTURE_DIR, name);
  return JSON.parse(readFileSync(path, "utf8"));
}

describe("extractPerplexityCitations", () => {
  test("merges search_results and top-level citations[] with dedup by URL", () => {
    const raw = loadFixture("with-citations.json");
    const citations = extractPerplexityCitations(raw);

    expect(citations).toHaveLength(1);
    expect(citations[0]).toEqual({
      url: "https://www.samsung.com/kr/smartphones/galaxy-s25/",
      title: "Galaxy S25 | Samsung Korea",
      cited_text: "삼성 Galaxy S25는 2025년 플래그십 스마트폰입니다.",
      domain: "www.samsung.com",
    });
  });

  test("prefers search_results.snippet for cited_text when available", () => {
    const raw = {
      citations: ["https://example.com/a"],
      search_results: [
        {
          url: "https://example.com/a",
          title: "Example A",
          snippet: "rich excerpt for A",
        },
      ],
    };
    const citations = extractPerplexityCitations(raw);
    expect(citations).toHaveLength(1);
    expect(citations[0]?.cited_text).toBe("rich excerpt for A");
    expect(citations[0]?.title).toBe("Example A");
  });

  test("falls back to search_results.excerpt when snippet is absent", () => {
    const raw = {
      search_results: [
        {
          url: "https://example.com/b",
          title: "Example B",
          excerpt: "fallback excerpt for B",
        },
      ],
    };
    const citations = extractPerplexityCitations(raw);
    expect(citations).toHaveLength(1);
    expect(citations[0]?.cited_text).toBe("fallback excerpt for B");
  });

  test("emits citations from URL-only top-level citations[] when search_results is empty", () => {
    const raw = {
      citations: ["https://example.com/x", "https://example.com/y"],
    };
    const citations = extractPerplexityCitations(raw);
    expect(citations).toHaveLength(2);
    expect(citations[0]).toEqual({
      url: "https://example.com/x",
      title: null,
      cited_text: null,
      domain: "example.com",
    });
    expect(citations[1]?.url).toBe("https://example.com/y");
  });

  test("dedupes when a URL appears in both citations[] and search_results[] (different URLs)", () => {
    const raw = {
      citations: [
        "https://example.com/shared",
        "https://example.com/only-citations",
      ],
      search_results: [
        {
          url: "https://example.com/shared",
          title: "Shared",
          snippet: "shared excerpt",
        },
        {
          url: "https://example.com/only-search",
          title: "Search Only",
          snippet: "search-only excerpt",
        },
      ],
    };
    const citations = extractPerplexityCitations(raw);
    expect(citations).toHaveLength(3);

    const byUrl = new Map(citations.map((c) => [c.url, c]));
    expect(byUrl.get("https://example.com/shared")?.cited_text).toBe(
      "shared excerpt",
    );
    expect(byUrl.get("https://example.com/shared")?.title).toBe("Shared");
    expect(byUrl.get("https://example.com/only-search")?.cited_text).toBe(
      "search-only excerpt",
    );
    expect(
      byUrl.get("https://example.com/only-citations")?.cited_text,
    ).toBeNull();
    expect(byUrl.get("https://example.com/only-citations")?.title).toBeNull();
  });

  test("tolerates malformed inputs without throwing", () => {
    expect(extractPerplexityCitations(null)).toEqual([]);
    expect(extractPerplexityCitations(undefined)).toEqual([]);
    expect(extractPerplexityCitations({})).toEqual([]);
    expect(extractPerplexityCitations({ citations: "not-an-array" })).toEqual(
      [],
    );
    expect(extractPerplexityCitations({ search_results: [{}] })).toEqual([]);
    expect(
      extractPerplexityCitations({ search_results: [{ url: 123 }] }),
    ).toEqual([]);
  });
});

describe("extractPerplexityText", () => {
  test("returns assistant message content from choices[0]", () => {
    const raw = loadFixture("with-citations.json");
    expect(extractPerplexityText(raw)).toBe(
      "삼성은 Galaxy S25를 최신 플래그십으로 소개합니다.",
    );
  });

  test("returns empty string when choices is missing or malformed", () => {
    expect(extractPerplexityText({})).toBe("");
    expect(extractPerplexityText({ choices: [] })).toBe("");
    expect(extractPerplexityText({ choices: [{}] })).toBe("");
    expect(extractPerplexityText({ choices: [{ message: null }] })).toBe("");
    expect(extractPerplexityText(null)).toBe("");
  });
});

describe("buildPerplexityResponseFromRaw", () => {
  test("produces a success ProviderResponse from the fixture", () => {
    const raw = loadFixture("with-citations.json");
    const response = buildPerplexityResponseFromRaw(raw, 123);

    expect(response.status).toBe("success");
    expect(response.extracted_text).toBe(
      "삼성은 Galaxy S25를 최신 플래그십으로 소개합니다.",
    );
    expect(response.citations).toHaveLength(1);
    expect(response.tokens_in).toBe(28);
    expect(response.tokens_out).toBe(14);
    expect(response.latency_ms).toBe(123);
    expect(response.raw).toBe(raw);
  });

  test("classifies empty text as 'empty'", () => {
    const raw = {
      choices: [{ message: { role: "assistant", content: "" } }],
      usage: { prompt_tokens: 5, completion_tokens: 0 },
    };
    const response = buildPerplexityResponseFromRaw(raw);
    expect(response.status).toBe("empty");
    expect(response.extracted_text).toBe("");
    expect(response.tokens_in).toBe(5);
    expect(response.tokens_out).toBe(0);
  });
});

describe("perplexityAdapter type contract", () => {
  test("matches the ProviderAdapter signature", () => {
    const adapter: ProviderAdapter = perplexityAdapter;
    expect(typeof adapter).toBe("function");
    expect(adapter.length).toBe(2);
  });
});
