import { describe, expect, test } from "bun:test";

import { ProviderError, RateLimitError } from "../errors";
import type {
  ProviderAdapter,
  ProviderId,
  ProviderResponse,
  Query,
} from "../types";

import { dispatch } from "./dispatcher";

function query(id: string): Query {
  return {
    id,
    text: `query ${id}`,
    language: "en",
    persona_id: "persona",
    intent_id: "intent",
    hash: `hash-${id}`,
  };
}

function response(text = "ok"): ProviderResponse {
  return {
    raw: { text },
    extracted_text: text,
    citations: [],
    tokens_in: 1,
    tokens_out: 1,
    latency_ms: 1,
    status: "success",
  };
}

const unusedAdapter: ProviderAdapter = async () => response("unused");

function adapters(
  overrides: Partial<Record<ProviderId, ProviderAdapter>>,
): Record<ProviderId, ProviderAdapter> {
  return {
    openai: unusedAdapter,
    anthropic: unusedAdapter,
    google: unusedAdapter,
    perplexity: unusedAdapter,
    xai: unusedAdapter,
    openrouter: unusedAdapter,
    ...overrides,
  };
}

async function collect(iterable: AsyncIterable<unknown>): Promise<unknown[]> {
  const results: unknown[] = [];
  for await (const result of iterable) {
    results.push(result);
  }
  return results;
}

describe("dispatch", () => {
  test("isolates provider failures so healthy providers still return results", async () => {
    const openai: ProviderAdapter = async () => {
      throw new ProviderError("openai boom", {
        provider: "openai",
        status: 500,
        retryable: true,
      });
    };
    const anthropic: ProviderAdapter = async () => response("anthropic ok");

    const results = (await collect(
      dispatch(
        [query("q1")],
        ["openai", "anthropic"],
        adapters({ openai, anthropic }),
        {
          maxAttempts: 2,
          maxBackoffMs: 1,
        },
      ),
    )) as Awaited<ReturnType<typeof collect>>;

    expect(results).toHaveLength(2);
    const anthropicResult = results.find(
      (result) =>
        (result as { provider_id: ProviderId }).provider_id === "anthropic",
    ) as {
      response: ProviderResponse;
    };
    const openaiResult = results.find(
      (result) =>
        (result as { provider_id: ProviderId }).provider_id === "openai",
    ) as {
      response: ProviderResponse;
      attempt: number;
    };

    expect(anthropicResult.response.status).toBe("success");
    expect(anthropicResult.response.extracted_text).toBe("anthropic ok");
    expect(openaiResult.response.status).toBe("error");
    expect(openaiResult.attempt).toBe(2);
  });

  test("honors retry-after delay on rate limits", async () => {
    let calls = 0;
    const openai: ProviderAdapter = async () => {
      calls += 1;
      if (calls === 1) {
        throw new RateLimitError("slow down", {
          provider: "openai",
          status: 429,
          retryable: true,
          retryAfterMs: 100,
        });
      }
      return response("retried");
    };

    const startedAt = performance.now();
    const results = await collect(
      dispatch([query("q1")], ["openai"], adapters({ openai }), {
        maxAttempts: 2,
      }),
    );
    const elapsedMs = performance.now() - startedAt;

    expect(results).toHaveLength(1);
    expect(calls).toBe(2);
    expect(elapsedMs).toBeGreaterThanOrEqual(100);
  });

  test("does not retry non-429 400 errors", async () => {
    let calls = 0;
    const openai: ProviderAdapter = async () => {
      calls += 1;
      throw new ProviderError("bad request", {
        provider: "openai",
        status: 400,
        retryable: false,
      });
    };

    const results = (await collect(
      dispatch([query("q1")], ["openai"], adapters({ openai }), {
        maxAttempts: 5,
      }),
    )) as Array<{
      response: ProviderResponse;
      attempt: number;
    }>;

    expect(results).toHaveLength(1);
    expect(calls).toBe(1);
    expect(results[0]?.attempt).toBe(1);
    expect(results[0]?.response.status).toBe("error");
  });
});
