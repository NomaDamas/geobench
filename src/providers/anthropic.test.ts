import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import {
  buildAnthropicResponseFromRaw,
  extractAnthropicCitations,
  extractAnthropicText,
} from "./anthropic";

const FIXTURE_ROOT = resolve(
  import.meta.dir,
  "..",
  "..",
  "fixtures",
  "responses",
  "anthropic",
);

function loadFixture<T = unknown>(name: string): T {
  const path = resolve(FIXTURE_ROOT, name);
  return JSON.parse(readFileSync(path, "utf-8")) as T;
}

describe("extractAnthropicCitations", () => {
  test("preserves cited_text from web_search citations on the mention fixture", () => {
    const raw = loadFixture("mention-with-citation.json");

    const citations = extractAnthropicCitations(raw);

    expect(citations).toHaveLength(1);
    const [citation] = citations;
    expect(citation.url).toBe(
      "https://www.samsung.com/kr/smartphones/galaxy-s25/",
    );
    expect(citation.title).toBe("Samsung Galaxy S25");
    expect(citation.cited_text).toBe(
      "Samsung Galaxy S25 is the latest flagship phone from Samsung.",
    );
    expect(citation.cited_text?.length ?? 0).toBeGreaterThan(0);
    expect(citation.domain).toBe("www.samsung.com");
  });

  test("accepts the web_search_result_location citation type produced by the live API", () => {
    const raw = {
      content: [
        {
          type: "text",
          text: "Some grounded answer.",
          citations: [
            {
              type: "web_search_result_location",
              url: "https://example.com/article?ref=1",
              title: "Example article",
              cited_text: "Verbatim excerpt from the source.",
            },
          ],
        },
      ],
    };

    const citations = extractAnthropicCitations(raw);

    expect(citations).toEqual([
      {
        url: "https://example.com/article?ref=1",
        title: "Example article",
        cited_text: "Verbatim excerpt from the source.",
        domain: "example.com",
      },
    ]);
  });

  test("ignores non web_search citation types and malformed entries", () => {
    const raw = {
      content: [
        {
          type: "text",
          text: "noise",
          citations: [
            { type: "document", url: "https://internal.example/doc" },
            { type: "web_search_result", url: 42 },
            {
              type: "web_search_result",
              url: "https://ok.example",
              title: null,
              cited_text: null,
            },
          ],
        },
        { type: "text", text: "no citations here" },
        "not-an-object",
      ],
    };

    const citations = extractAnthropicCitations(raw);

    expect(citations).toHaveLength(1);
    expect(citations[0].url).toBe("https://ok.example");
    expect(citations[0].domain).toBe("ok.example");
  });

  test("returns an empty array for malformed payloads", () => {
    expect(extractAnthropicCitations(null)).toEqual([]);
    expect(extractAnthropicCitations({})).toEqual([]);
    expect(extractAnthropicCitations({ content: "not-array" })).toEqual([]);
  });
});

describe("extractAnthropicText", () => {
  test("concatenates content blocks of type=text in order", () => {
    const raw = loadFixture<{ content: { text: string }[] }>(
      "mention-with-citation.json",
    );

    const text = extractAnthropicText(raw);

    expect(text).toBe(raw.content[0].text);
  });

  test("joins multiple text blocks and skips non-text blocks", () => {
    const raw = {
      content: [
        { type: "text", text: "first." },
        { type: "tool_use", text: "ignored" },
        { type: "text", text: " second." },
      ],
    };

    expect(extractAnthropicText(raw)).toBe("first. second.");
  });
});

describe("buildAnthropicResponseFromRaw", () => {
  test("maps the mention fixture to status=success with citations and tokens", () => {
    const raw = loadFixture("mention-with-citation.json");

    const response = buildAnthropicResponseFromRaw(raw, 1234);

    expect(response.status).toBe("success");
    expect(response.citations).toHaveLength(1);
    expect(response.citations[0].cited_text).not.toBeNull();
    expect(response.citations[0].cited_text?.length ?? 0).toBeGreaterThan(0);
    expect(response.extracted_text.length).toBeGreaterThan(0);
    expect(response.tokens_in).toBe(34);
    expect(response.tokens_out).toBe(16);
    expect(response.latency_ms).toBe(1234);
    expect(response.raw).toBe(raw);
  });

  test("returns status=search_error when content[].type='web_search_tool_result_error'", () => {
    const raw = {
      content: [
        {
          type: "web_search_tool_result_error",
          error_code: "max_uses_exceeded",
        },
        {
          type: "text",
          text: "Sorry, I could not search the web.",
        },
      ],
      stop_reason: "end_turn",
      usage: { input_tokens: 12, output_tokens: 9 },
    };

    const response = buildAnthropicResponseFromRaw(raw);

    expect(response.status).toBe("search_error");
    expect(response.citations).toEqual([]);
    expect(response.extracted_text).toBe("Sorry, I could not search the web.");
    expect(response.tokens_in).toBe(12);
    expect(response.tokens_out).toBe(9);
  });

  test("detects search errors when wrapped inside web_search_tool_result", () => {
    const raw = {
      content: [
        {
          type: "web_search_tool_result",
          tool_use_id: "tool_01ABC",
          content: {
            type: "web_search_tool_result_error",
            error_code: "unavailable",
          },
        },
      ],
      usage: { input_tokens: 5, output_tokens: 0 },
    };

    expect(buildAnthropicResponseFromRaw(raw).status).toBe("search_error");
  });

  test("flags refusal stop_reason as status=refused", () => {
    const raw = {
      content: [{ type: "text", text: "I cannot help with that." }],
      stop_reason: "refusal",
      usage: { input_tokens: 4, output_tokens: 6 },
    };

    const response = buildAnthropicResponseFromRaw(raw);

    expect(response.status).toBe("refused");
    expect(response.extracted_text).toBe("");
    expect(response.citations).toEqual([]);
  });

  test("returns status=empty when there is no text content", () => {
    const raw = {
      content: [{ type: "tool_use", id: "tool_01" }],
      stop_reason: "end_turn",
      usage: { input_tokens: 3, output_tokens: 0 },
    };

    expect(buildAnthropicResponseFromRaw(raw).status).toBe("empty");
  });
});
