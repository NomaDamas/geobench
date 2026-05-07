import { createPerplexity } from "@ai-sdk/perplexity";
import { generateText } from "ai";

import { ProviderError, RateLimitError } from "../errors";
import type { ProviderAdapter, ProviderConfig } from "../types/provider";
import type { Citation, ProviderResponse } from "../types/result";

const DEFAULT_PERPLEXITY_MODEL = "sonar";

interface PerplexitySearchResult {
  url?: unknown;
  title?: unknown;
  snippet?: unknown;
  excerpt?: unknown;
}

interface PerplexityChoiceMessage {
  role?: unknown;
  content?: unknown;
}

interface PerplexityChoice {
  index?: unknown;
  message?: PerplexityChoiceMessage | null;
  finish_reason?: unknown;
}

interface PerplexityUsage {
  prompt_tokens?: unknown;
  completion_tokens?: unknown;
}

interface PerplexityRawShape {
  citations?: unknown;
  search_results?: unknown;
  choices?: PerplexityChoice[] | null;
  usage?: PerplexityUsage | null;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function asString(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function safeDomain(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return "";
  }
}

function asRaw(raw: unknown): PerplexityRawShape | null {
  return isObject(raw) ? (raw as PerplexityRawShape) : null;
}

/**
 * Extract Perplexity citations.
 *
 * Perplexity Sonar responses can carry two parallel citation surfaces:
 * 1. Top-level `citations[]` — array of plain URL strings.
 * 2. Top-level `search_results[]` — array of `{ url, title, snippet }`
 *    objects (newer Sonar Pro shape with rich excerpts).
 *
 * We merge both into Citation[] and dedupe by URL. When a URL appears in
 * `search_results` we prefer that record because it carries title and a
 * snippet we surface as `cited_text`. When a URL only appears in the plain
 * `citations[]` array we emit a Citation with null title and null
 * `cited_text`.
 */
export function extractPerplexityCitations(raw: unknown): Citation[] {
  const shape = asRaw(raw);
  if (!shape) return [];

  const citations: Citation[] = [];
  const seen = new Set<string>();

  // search_results first — they carry richer metadata (title, snippet).
  if (Array.isArray(shape.search_results)) {
    for (const candidate of shape.search_results) {
      if (!isObject(candidate)) continue;
      const sr = candidate as PerplexitySearchResult;
      const url = asString(sr.url);
      if (!url || seen.has(url)) continue;
      seen.add(url);

      const snippet = asString(sr.snippet) ?? asString(sr.excerpt);
      citations.push({
        url,
        title: asString(sr.title),
        cited_text: snippet,
        domain: safeDomain(url),
      });
    }
  }

  // Fall through to top-level citations[] for any URLs not already covered.
  if (Array.isArray(shape.citations)) {
    for (const candidate of shape.citations) {
      if (typeof candidate !== "string" || seen.has(candidate)) continue;
      seen.add(candidate);
      citations.push({
        url: candidate,
        title: null,
        cited_text: null,
        domain: safeDomain(candidate),
      });
    }
  }

  return citations;
}

export function extractPerplexityText(raw: unknown): string {
  const shape = asRaw(raw);
  const choices = shape?.choices;
  if (!Array.isArray(choices) || choices.length === 0) return "";

  const parts: string[] = [];
  for (const choice of choices) {
    if (!isObject(choice)) continue;
    const message = (choice as PerplexityChoice).message;
    if (!isObject(message)) continue;
    const content = (message as PerplexityChoiceMessage).content;
    if (typeof content === "string") {
      parts.push(content);
    }
  }
  return parts.join("");
}

function classifyStatus(text: string): ProviderResponse["status"] {
  if (text.trim().length === 0) return "empty";
  return "success";
}

function tokenCount(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

/**
 * Build a ProviderResponse from a raw Perplexity API payload. Exposed so
 * tests can verify extractor + status mapping behaviour without invoking
 * the AI SDK runtime.
 */
export function buildPerplexityResponseFromRaw(
  raw: unknown,
  latency_ms = 0,
): ProviderResponse {
  const shape = asRaw(raw);
  const text = extractPerplexityText(raw);
  const citations = extractPerplexityCitations(raw);

  const tokens_in = tokenCount(shape?.usage?.prompt_tokens);
  const tokens_out = tokenCount(shape?.usage?.completion_tokens);

  return {
    raw,
    extracted_text: text,
    citations,
    tokens_in,
    tokens_out,
    latency_ms,
    status: classifyStatus(text),
  };
}

function mapPerplexityError(
  error: unknown,
  config: ProviderConfig,
): ProviderError {
  if (!isObject(error)) {
    return new ProviderError("Perplexity request failed", {
      provider: "perplexity",
      status: null,
      retryable: false,
      cause: error,
    });
  }

  const statusRaw =
    (error as { statusCode?: unknown; status?: unknown }).statusCode ??
    (error as { statusCode?: unknown; status?: unknown }).status;
  const status = typeof statusRaw === "number" ? statusRaw : null;
  const message =
    asString((error as { message?: unknown }).message) ??
    `Perplexity request failed (model=${config.model})`;

  if (status === 429) {
    return new RateLimitError(message, {
      provider: "perplexity",
      status,
      retryable: true,
      retryAfterMs: null,
      cause: error,
    });
  }

  return new ProviderError(message, {
    provider: "perplexity",
    status,
    retryable: status !== null && status >= 500,
    cause: error,
  });
}

export const perplexityAdapter: ProviderAdapter = async (query, config) => {
  if (config.provider_id !== "perplexity") {
    throw new ProviderError(
      `perplexityAdapter received provider_id=${config.provider_id}; expected perplexity`,
      { provider: "perplexity", status: null, retryable: false },
    );
  }

  const provider = createPerplexity({
    ...(config.api_key !== undefined ? { apiKey: config.api_key } : {}),
    ...(config.base_url !== undefined ? { baseURL: config.base_url } : {}),
  });
  const modelId = config.model || DEFAULT_PERPLEXITY_MODEL;

  const wallClockStart = Date.now();
  const startedAt = Date.now();
  try {
    const result = await generateText({
      model: provider(modelId),
      prompt: query.text,
      ...(config.timeout_ms !== undefined
        ? { abortSignal: AbortSignal.timeout(config.timeout_ms) }
        : {}),
    });
    const latency_ms = Date.now() - startedAt;

    const rawBody = (result.response as { body?: unknown } | undefined)?.body;
    const raw: unknown = rawBody !== undefined ? rawBody : result;
    const response = buildPerplexityResponseFromRaw(raw, latency_ms);

    if (response.extracted_text === "" && typeof result.text === "string") {
      response.extracted_text = result.text;
      if (response.status === "empty" && result.text.trim() !== "") {
        response.status = "success";
      }
    }
    if (
      response.tokens_in === 0 &&
      typeof result.usage?.inputTokens === "number"
    ) {
      response.tokens_in = result.usage.inputTokens;
    }
    if (
      response.tokens_out === 0 &&
      typeof result.usage?.outputTokens === "number"
    ) {
      response.tokens_out = result.usage.outputTokens;
    }

    return {
      ...response,
      surface: "api" as const,
      surfaceStatus: "ok" as const,
      cliVersion: null,
      systemPromptHash: null,
      wallClockMs: Date.now() - wallClockStart,
    };
  } catch (error) {
    throw mapPerplexityError(error, config);
  }
};
