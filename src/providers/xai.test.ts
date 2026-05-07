import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import type { ProviderAdapter } from "../types";

import {
  buildXaiResponseFromRaw,
  extractXaiCitations,
  extractXaiText,
  xaiAdapter,
} from "./xai";

const FIXTURE_DIR = join(
  import.meta.dir,
  "..",
  "..",
  "fixtures",
  "responses",
  "xai",
);

function loadFixture(name: string): unknown {
  const path = join(FIXTURE_DIR, name);
  return JSON.parse(readFileSync(path, "utf8"));
}

describe("extractXaiCitations", () => {
  test("returns [] for the basic chat-completion shape (no live_search)", () => {
    const raw = loadFixture("basic.json");
    expect(extractXaiCitations(raw)).toEqual([]);
  });

  test("returns [] when citations field is absent", () => {
    expect(extractXaiCitations({})).toEqual([]);
    expect(extractXaiCitations({ choices: [] })).toEqual([]);
  });

  test("returns [] when citations is not an array", () => {
    expect(extractXaiCitations({ citations: "not-an-array" })).toEqual([]);
    expect(extractXaiCitations({ citations: null })).toEqual([]);
  });

  test("extracts URL-string citations from live_search payload", () => {
    const raw = {
      citations: [
        "https://x.ai/news/grok-4",
        "https://example.com/grok-research",
      ],
    };
    const citations = extractXaiCitations(raw);
    expect(citations).toHaveLength(2);
    expect(citations[0]).toEqual({
      url: "https://x.ai/news/grok-4",
      title: null,
      cited_text: null,
      domain: "x.ai",
    });
  });

  test("extracts object citations with title and snippet", () => {
    const raw = {
      citations: [
        {
          url: "https://x.ai/news/grok-4",
          title: "Grok 4 announcement",
          snippet: "Grok 4 ships with improved reasoning.",
        },
      ],
    };
    const citations = extractXaiCitations(raw);
    expect(citations).toHaveLength(1);
    expect(citations[0]).toEqual({
      url: "https://x.ai/news/grok-4",
      title: "Grok 4 announcement",
      cited_text: "Grok 4 ships with improved reasoning.",
      domain: "x.ai",
    });
  });

  test("dedupes by URL across mixed string/object entries", () => {
    const raw = {
      citations: [
        "https://x.ai/news/grok-4",
        {
          url: "https://x.ai/news/grok-4",
          title: "duplicate",
          snippet: "should be ignored",
        },
        "https://other.example/post",
      ],
    };
    const citations = extractXaiCitations(raw);
    expect(citations).toHaveLength(2);
    expect(citations[0]?.url).toBe("https://x.ai/news/grok-4");
    expect(citations[0]?.title).toBeNull();
    expect(citations[1]?.url).toBe("https://other.example/post");
  });

  test("tolerates malformed inputs without throwing", () => {
    expect(extractXaiCitations(null)).toEqual([]);
    expect(extractXaiCitations(undefined)).toEqual([]);
    expect(extractXaiCitations({ citations: [{}] })).toEqual([]);
    expect(extractXaiCitations({ citations: [{ url: 123 }] })).toEqual([]);
    expect(extractXaiCitations({ citations: [42, true, null] })).toEqual([]);
  });
});

describe("extractXaiText", () => {
  test("extracts assistant content from choices[0].message.content", () => {
    const raw = loadFixture("basic.json");
    expect(extractXaiText(raw)).toBe(
      "Galaxy S25 is Samsung's flagship phone for 2025.",
    );
  });

  test("returns empty string when choices is absent or malformed", () => {
    expect(extractXaiText({})).toBe("");
    expect(extractXaiText({ choices: [] })).toBe("");
    expect(extractXaiText({ choices: [{}] })).toBe("");
    expect(extractXaiText({ choices: [{ message: null }] })).toBe("");
    expect(extractXaiText(null)).toBe("");
  });
});

describe("buildXaiResponseFromRaw", () => {
  test("produces a success ProviderResponse with empty citations from the basic fixture", () => {
    const raw = loadFixture("basic.json");
    const response = buildXaiResponseFromRaw(raw, 50);

    expect(response.status).toBe("success");
    expect(response.extracted_text).toBe(
      "Galaxy S25 is Samsung's flagship phone for 2025.",
    );
    expect(response.citations).toEqual([]);
    expect(response.tokens_in).toBe(20);
    expect(response.tokens_out).toBe(11);
    expect(response.latency_ms).toBe(50);
    expect(response.raw).toBe(raw);
  });

  test("classifies empty text as 'empty' status", () => {
    const raw = {
      choices: [{ message: { role: "assistant", content: "" } }],
      usage: { prompt_tokens: 4, completion_tokens: 0 },
    };
    const response = buildXaiResponseFromRaw(raw);
    expect(response.status).toBe("empty");
    expect(response.extracted_text).toBe("");
  });
});

describe("xaiAdapter type contract", () => {
  test("matches the ProviderAdapter signature", () => {
    const adapter: ProviderAdapter = xaiAdapter;
    expect(typeof adapter).toBe("function");
    expect(adapter.length).toBe(2);
  });
});
