import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import {
  extractGoogleCitations,
  extractGoogleText,
  extractGoogleWebSearchQueries,
} from "./google";

function loadFixture(name: string): unknown {
  const path = resolve(
    import.meta.dir,
    "..",
    "..",
    "fixtures",
    "responses",
    "google",
    name,
  );
  return JSON.parse(readFileSync(path, "utf-8"));
}

describe("extractGoogleCitations", () => {
  test("extracts citations from grounded fixture", () => {
    const fixture = loadFixture("grounded.json");
    const citations = extractGoogleCitations(fixture);

    expect(citations).toHaveLength(1);
    const citation = citations[0];
    if (!citation) throw new Error("expected citation");
    expect(citation.url).toBe(
      "https://www.samsung.com/kr/smartphones/galaxy-s25/",
    );
    expect(citation.title).toBe("Samsung Galaxy S25");
    expect(citation.cited_text).toBeNull();
    expect(citation.domain).toBe("www.samsung.com");
  });

  test("returns empty array when no grounding metadata is present", () => {
    expect(extractGoogleCitations({})).toEqual([]);
    expect(extractGoogleCitations(null)).toEqual([]);
    expect(extractGoogleCitations(undefined)).toEqual([]);
    expect(extractGoogleCitations({ candidates: [] })).toEqual([]);
  });

  test("extracts citations from AI SDK providerMetadata.google shape", () => {
    const wrapped = {
      providerMetadata: {
        google: {
          groundingMetadata: {
            groundingChunks: [
              {
                web: {
                  uri: "https://example.com/article",
                  title: "Example Article",
                },
              },
            ],
          },
        },
      },
    };
    const citations = extractGoogleCitations(wrapped);
    expect(citations).toHaveLength(1);
    expect(citations[0]?.domain).toBe("example.com");
  });

  test("skips chunks without a usable web.uri", () => {
    const malformed = {
      candidates: [
        {
          groundingMetadata: {
            groundingChunks: [
              { web: { uri: "" } },
              { web: { uri: null, title: "no uri" } },
              {},
              { web: { uri: "https://valid.example.com/x" } },
            ],
          },
        },
      ],
    };
    const citations = extractGoogleCitations(malformed);
    expect(citations).toHaveLength(1);
    expect(citations[0]?.url).toBe("https://valid.example.com/x");
  });
});

describe("extractGoogleText", () => {
  test("concatenates text parts from grounded fixture", () => {
    const fixture = loadFixture("grounded.json");
    const text = extractGoogleText(fixture);
    expect(text).toBe("Galaxy S25는 삼성의 최신 플래그십 스마트폰입니다.");
  });

  test("returns empty string when no candidates exist", () => {
    expect(extractGoogleText({})).toBe("");
    expect(extractGoogleText(null)).toBe("");
  });

  test("joins multiple text parts", () => {
    const multi = {
      candidates: [
        {
          content: {
            parts: [{ text: "Hello " }, { text: "world" }],
          },
        },
      ],
    };
    expect(extractGoogleText(multi)).toBe("Hello world");
  });
});

describe("extractGoogleWebSearchQueries", () => {
  test("captures webSearchQueries from grounded fixture", () => {
    const fixture = loadFixture("grounded.json");
    const queries = extractGoogleWebSearchQueries(fixture);

    expect(queries).toContain("Galaxy S25 specs");
    expect(queries).toContain("갤럭시 S25 출시일");
    expect(queries).toHaveLength(2);
  });

  test("returns empty array when webSearchQueries is missing", () => {
    expect(extractGoogleWebSearchQueries({})).toEqual([]);
    expect(extractGoogleWebSearchQueries({ candidates: [{}] })).toEqual([]);
  });

  test("captures webSearchQueries from AI SDK providerMetadata shape", () => {
    const wrapped = {
      providerMetadata: {
        google: {
          groundingMetadata: {
            webSearchQueries: ["query a", "query b"],
          },
        },
      },
    };
    expect(extractGoogleWebSearchQueries(wrapped)).toEqual([
      "query a",
      "query b",
    ]);
  });
});
