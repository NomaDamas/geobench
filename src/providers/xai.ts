import { createXai } from "@ai-sdk/xai";
import { generateText } from "ai";

import { ProviderError, RateLimitError } from "../errors";
import type { ProviderAdapter, ProviderConfig } from "../types/provider";
import type { Citation, ProviderResponse } from "../types/result";

const DEFAULT_XAI_MODEL = "grok-3-mini";

interface XaiCitationLike {
  url?: unknown;
  title?: unknown;
  snippet?: unknown;
  excerpt?: unknown;
}

interface XaiChoiceMessage {
  role?: unknown;
  content?: unknown;
}

interface XaiChoice {
  index?: unknown;
  message?: XaiChoiceMessage | null;
  finish_reason?: unknown;
}

interface XaiUsage {
  prompt_tokens?: unknown;
  completion_tokens?: unknown;
}

interface XaiRawShape {
  citations?: unknown;
  choices?: XaiChoice[] | null;
  usage?: XaiUsage | null;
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

function asRaw(raw: unknown): XaiRawShape | null {
  return isObject(raw) ? (raw as XaiRawShape) : null;
}

/**
 * Extract xAI / Grok citations from a raw chat-completion response.
 *
 * Grok responses do not surface citations in the basic chat-completion
 * shape. When the live_search tool is enabled the API attaches a
 * top-level `citations` array which can contain either plain URL strings
 * or `{ url, title, snippet }` objects. We accept both forms and dedupe
 * by URL. If the field is absent we return an empty array — never throw.
 */
export function extractXaiCitations(raw: unknown): Citation[] {
  const shape = asRaw(raw);
  if (!shape || !Array.isArray(shape.citations)) return [];

  const citations: Citation[] = [];
  const seen = new Set<string>();

  for (const candidate of shape.citations) {
    let url: string | null = null;
    let title: string | null = null;
    let cited_text: string | null = null;

    if (typeof candidate === "string") {
      url = candidate;
    } else if (isObject(candidate)) {
      const obj = candidate as XaiCitationLike;
      url = asString(obj.url);
      title = asString(obj.title);
      cited_text = asString(obj.snippet) ?? asString(obj.excerpt);
    }

    if (!url || seen.has(url)) continue;
    seen.add(url);
    citations.push({
      url,
      title,
      cited_text,
      domain: safeDomain(url),
    });
  }

  return citations;
}

export function extractXaiText(raw: unknown): string {
  const shape = asRaw(raw);
  const choices = shape?.choices;
  if (!Array.isArray(choices) || choices.length === 0) return "";

  const parts: string[] = [];
  for (const choice of choices) {
    if (!isObject(choice)) continue;
    const message = (choice as XaiChoice).message;
    if (!isObject(message)) continue;
    const content = (message as XaiChoiceMessage).content;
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
 * Build a ProviderResponse from a raw xAI API payload. Exposed so tests
 * can verify extractor + status mapping behaviour without invoking the
 * AI SDK runtime.
 */
export function buildXaiResponseFromRaw(
  raw: unknown,
  latency_ms = 0,
): ProviderResponse {
  const shape = asRaw(raw);
  const text = extractXaiText(raw);
  const citations = extractXaiCitations(raw);

  return {
    raw,
    extracted_text: text,
    citations,
    tokens_in: tokenCount(shape?.usage?.prompt_tokens),
    tokens_out: tokenCount(shape?.usage?.completion_tokens),
    latency_ms,
    status: classifyStatus(text),
  };
}

function mapXaiError(error: unknown, config: ProviderConfig): ProviderError {
  if (!isObject(error)) {
    return new ProviderError("xAI request failed", {
      provider: "xai",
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
    `xAI request failed (model=${config.model})`;

  if (status === 429) {
    return new RateLimitError(message, {
      provider: "xai",
      status,
      retryable: true,
      retryAfterMs: null,
      cause: error,
    });
  }

  return new ProviderError(message, {
    provider: "xai",
    status,
    retryable: status !== null && status >= 500,
    cause: error,
  });
}

export const xaiAdapter: ProviderAdapter = async (query, config) => {
  if (config.provider_id !== "xai") {
    throw new ProviderError(
      `xaiAdapter received provider_id=${config.provider_id}; expected xai`,
      { provider: "xai", status: null, retryable: false },
    );
  }

  const provider = createXai({
    ...(config.api_key !== undefined ? { apiKey: config.api_key } : {}),
    ...(config.base_url !== undefined ? { baseURL: config.base_url } : {}),
  });
  const modelId = config.model || DEFAULT_XAI_MODEL;

  const wallClockStart = Date.now();
  const startedAt = Date.now();
  try {
    const result = await generateText({
      model: provider.chat(modelId),
      prompt: query.text,
      ...(config.timeout_ms !== undefined
        ? { abortSignal: AbortSignal.timeout(config.timeout_ms) }
        : {}),
    });
    const latency_ms = Date.now() - startedAt;

    const rawBody = (result.response as { body?: unknown } | undefined)?.body;
    const raw: unknown = rawBody !== undefined ? rawBody : result;
    const response = buildXaiResponseFromRaw(raw, latency_ms);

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
    throw mapXaiError(error, config);
  }
};
