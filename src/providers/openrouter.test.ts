import { afterEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { ProviderAdapter } from "../types";
import type { ProviderConfig } from "../types/provider";
import type { Query } from "../types/query";

import {
  buildOpenRouterHeaders,
  buildOpenRouterResponseFromRaw,
  extractOpenRouterCitations,
  extractOpenRouterText,
  openrouterAdapter,
} from "./openrouter";

const FIXTURE_DIR = join(
  import.meta.dir,
  "..",
  "..",
  "fixtures",
  "responses",
  "openrouter",
);

function loadFixture(name: string): unknown {
  const path = join(FIXTURE_DIR, name);
  return JSON.parse(readFileSync(path, "utf8"));
}

describe("buildOpenRouterHeaders", () => {
  test("returns the required HTTP-Referer and X-Title headers", () => {
    const headers = buildOpenRouterHeaders();
    expect(headers["HTTP-Referer"]).toBe("https://github.com/geobench");
    expect(headers["X-Title"]).toBe("geobench");
  });
});

describe("extractOpenRouterCitations", () => {
  test("always returns an empty array (no native citation surface)", () => {
    expect(extractOpenRouterCitations(loadFixture("basic.json"))).toEqual([]);
    expect(
      extractOpenRouterCitations({ choices: [], citations: ["x"] }),
    ).toEqual([]);
    expect(extractOpenRouterCitations({})).toEqual([]);
    expect(extractOpenRouterCitations(null)).toEqual([]);
  });
});

describe("extractOpenRouterText", () => {
  test("extracts text from choices[0].message.content (OpenAI-compatible)", () => {
    const raw = loadFixture("basic.json");
    expect(extractOpenRouterText(raw)).toBe(
      "This response describes a premium smartphone without naming the target product.",
    );
  });

  test("returns empty string on missing/malformed payload", () => {
    expect(extractOpenRouterText({})).toBe("");
    expect(extractOpenRouterText({ choices: [] })).toBe("");
    expect(extractOpenRouterText({ choices: [{ message: null }] })).toBe("");
    expect(extractOpenRouterText(null)).toBe("");
  });
});

describe("buildOpenRouterResponseFromRaw", () => {
  test("produces a success ProviderResponse with empty citations", () => {
    const raw = loadFixture("basic.json");
    const response = buildOpenRouterResponseFromRaw(raw, 75);

    expect(response.status).toBe("success");
    expect(response.extracted_text).toBe(
      "This response describes a premium smartphone without naming the target product.",
    );
    expect(response.citations).toEqual([]);
    expect(response.tokens_in).toBe(18);
    expect(response.tokens_out).toBe(12);
    expect(response.latency_ms).toBe(75);
  });

  test("classifies empty content as 'empty'", () => {
    const raw = {
      choices: [{ message: { role: "assistant", content: "" } }],
      usage: { prompt_tokens: 3, completion_tokens: 0 },
    };
    expect(buildOpenRouterResponseFromRaw(raw).status).toBe("empty");
  });
});

describe("openrouterAdapter type contract", () => {
  test("matches the ProviderAdapter signature", () => {
    const adapter: ProviderAdapter = openrouterAdapter;
    expect(typeof adapter).toBe("function");
    expect(adapter.length).toBe(2);
  });

  test("rejects non-openrouter provider_id", async () => {
    const query: Query = {
      id: "q1",
      text: "hi",
      language: "en",
      persona_id: "p1",
      intent_id: "i1",
      hash: "h1",
    };
    const config: ProviderConfig = {
      provider_id: "openai",
      model: "gpt-4",
    };
    await expect(openrouterAdapter(query, config)).rejects.toThrow(
      /openrouterAdapter received provider_id=openai/,
    );
  });
});

interface FetchCall {
  url: string;
  headers: Record<string, string>;
  body: string | null;
  method: string;
}

function recordFetchCalls(responseBody: unknown): {
  calls: FetchCall[];
  restore: () => void;
} {
  const calls: FetchCall[] = [];
  const original = globalThis.fetch;
  const mock = async (
    input: Parameters<typeof globalThis.fetch>[0],
    init?: Parameters<typeof globalThis.fetch>[1],
  ) => {
    let url: string;
    if (typeof input === "string") {
      url = input;
    } else if (input instanceof URL) {
      url = input.toString();
    } else if (input instanceof Request) {
      url = input.url;
    } else {
      url = String(input);
    }

    const headerEntries: Record<string, string> = {};
    if (init?.headers) {
      const h = new Headers(init.headers);
      h.forEach((value, key) => {
        headerEntries[key.toLowerCase()] = value;
      });
    }

    let body: string | null = null;
    if (typeof init?.body === "string") {
      body = init.body;
    } else if (init?.body instanceof Uint8Array) {
      body = new TextDecoder().decode(init.body);
    }

    calls.push({
      url,
      headers: headerEntries,
      body,
      method: init?.method ?? "GET",
    });

    return new Response(JSON.stringify(responseBody), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };

  globalThis.fetch = mock as unknown as typeof globalThis.fetch;
  return {
    calls,
    restore: () => {
      globalThis.fetch = original;
    },
  };
}

describe("openrouterAdapter request shape", () => {
  let cleanup: (() => void) | null = null;
  afterEach(() => {
    cleanup?.();
    cleanup = null;
  });

  test("posts to https://openrouter.ai with HTTP-Referer and X-Title headers", async () => {
    const fixture = loadFixture("basic.json");
    const recorder = recordFetchCalls(fixture);
    cleanup = recorder.restore;

    const query: Query = {
      id: "q1",
      text: "Tell me about a flagship smartphone.",
      language: "en",
      persona_id: "p1",
      intent_id: "i1",
      hash: "h1",
    };
    const config: ProviderConfig = {
      provider_id: "openrouter",
      model: "groq/llama-3.3-70b",
      api_key: "test-or-key",
    };

    const response = await openrouterAdapter(query, config);

    expect(recorder.calls.length).toBeGreaterThanOrEqual(1);
    const firstCall = recorder.calls[0];
    if (!firstCall) throw new Error("expected at least one fetch call");

    expect(firstCall.url).toContain("openrouter.ai");
    expect(firstCall.url).toContain("/api/v1/chat/completions");
    expect(firstCall.method.toUpperCase()).toBe("POST");
    expect(firstCall.headers["http-referer"]).toBe(
      "https://github.com/geobench",
    );
    expect(firstCall.headers["x-title"]).toBe("geobench");
    expect(firstCall.headers.authorization).toBe("Bearer test-or-key");

    const sentBody = firstCall.body ? JSON.parse(firstCall.body) : null;
    expect(sentBody?.model).toBe("groq/llama-3.3-70b");

    expect(response.status).toBe("success");
    expect(response.extracted_text).toContain("premium smartphone");
    expect(response.citations).toEqual([]);
  });

  test("respects a custom base_url override", async () => {
    const fixture = loadFixture("basic.json");
    const recorder = recordFetchCalls(fixture);
    cleanup = recorder.restore;

    const query: Query = {
      id: "q2",
      text: "ping",
      language: "en",
      persona_id: "p1",
      intent_id: "i1",
      hash: "h2",
    };
    const config: ProviderConfig = {
      provider_id: "openrouter",
      model: "together/qwen-3-32b",
      api_key: "k",
      base_url: "https://custom.openrouter.example/v1",
    };

    await openrouterAdapter(query, config);

    const firstCall = recorder.calls[0];
    if (!firstCall) throw new Error("expected at least one fetch call");
    expect(firstCall.url).toContain("custom.openrouter.example");
    expect(firstCall.headers["http-referer"]).toBe(
      "https://github.com/geobench",
    );
    expect(firstCall.headers["x-title"]).toBe("geobench");
  });
});
