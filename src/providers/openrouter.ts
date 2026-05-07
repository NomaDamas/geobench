import { createOpenAI } from "@ai-sdk/openai";
import { generateText } from "ai";

import { ProviderError, RateLimitError } from "../errors";
import type { ProviderAdapter, ProviderConfig } from "../types/provider";
import type { Citation, ProviderResponse } from "../types/result";

const OPENROUTER_DEFAULT_BASE_URL = "https://openrouter.ai/api/v1";
const OPENROUTER_DEFAULT_REFERER = "https://github.com/geobench";
const OPENROUTER_DEFAULT_TITLE = "geobench";

interface OpenRouterChoiceMessage {
  role?: unknown;
  content?: unknown;
}

interface OpenRouterChoice {
  index?: unknown;
  message?: OpenRouterChoiceMessage | null;
  finish_reason?: unknown;
}

interface OpenRouterUsage {
  prompt_tokens?: unknown;
  completion_tokens?: unknown;
}

interface OpenRouterRawShape {
  choices?: OpenRouterChoice[] | null;
  usage?: OpenRouterUsage | null;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function asString(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function asRaw(raw: unknown): OpenRouterRawShape | null {
  return isObject(raw) ? (raw as OpenRouterRawShape) : null;
}

/**
 * Build the OpenRouter-flavoured headers required by the OpenRouter platform.
 * `HTTP-Referer` and `X-Title` are mandatory — OpenRouter uses them for
 * attribution and abuse handling.
 */
export function buildOpenRouterHeaders(): Record<string, string> {
  return {
    "HTTP-Referer": OPENROUTER_DEFAULT_REFERER,
    "X-Title": OPENROUTER_DEFAULT_TITLE,
  };
}

/**
 * OpenRouter routes calls through provider-prefixed model IDs
 * (e.g. `groq/llama-3.3-70b`, `together/qwen-3-32b`). It does not surface
 * native citations for downstream models, so this extractor is always
 * empty by design — kept exported for symmetry with sibling adapters.
 */
export function extractOpenRouterCitations(_raw: unknown): Citation[] {
  return [];
}

export function extractOpenRouterText(raw: unknown): string {
  const shape = asRaw(raw);
  const choices = shape?.choices;
  if (!Array.isArray(choices) || choices.length === 0) return "";

  const parts: string[] = [];
  for (const choice of choices) {
    if (!isObject(choice)) continue;
    const message = (choice as OpenRouterChoice).message;
    if (!isObject(message)) continue;
    const content = (message as OpenRouterChoiceMessage).content;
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

export function buildOpenRouterResponseFromRaw(
  raw: unknown,
  latency_ms = 0,
): ProviderResponse {
  const shape = asRaw(raw);
  const text = extractOpenRouterText(raw);

  return {
    raw,
    extracted_text: text,
    citations: extractOpenRouterCitations(raw),
    tokens_in: tokenCount(shape?.usage?.prompt_tokens),
    tokens_out: tokenCount(shape?.usage?.completion_tokens),
    latency_ms,
    status: classifyStatus(text),
  };
}

function mapOpenRouterError(
  error: unknown,
  config: ProviderConfig,
): ProviderError {
  if (!isObject(error)) {
    return new ProviderError("OpenRouter request failed", {
      provider: "openrouter",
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
    `OpenRouter request failed (model=${config.model})`;

  if (status === 429) {
    return new RateLimitError(message, {
      provider: "openrouter",
      status,
      retryable: true,
      retryAfterMs: null,
      cause: error,
    });
  }

  return new ProviderError(message, {
    provider: "openrouter",
    status,
    retryable: status !== null && status >= 500,
    cause: error,
  });
}

export const openrouterAdapter: ProviderAdapter = async (query, config) => {
  if (config.provider_id !== "openrouter") {
    throw new ProviderError(
      `openrouterAdapter received provider_id=${config.provider_id}; expected openrouter`,
      { provider: "openrouter", status: null, retryable: false },
    );
  }

  const provider = createOpenAI({
    name: "openrouter",
    baseURL: config.base_url ?? OPENROUTER_DEFAULT_BASE_URL,
    ...(config.api_key !== undefined ? { apiKey: config.api_key } : {}),
    headers: buildOpenRouterHeaders(),
  });

  const wallClockStart = Date.now();
  const startedAt = Date.now();
  try {
    const result = await generateText({
      model: provider.chat(config.model),
      prompt: query.text,
      ...(config.timeout_ms !== undefined
        ? { abortSignal: AbortSignal.timeout(config.timeout_ms) }
        : {}),
    });
    const latency_ms = Date.now() - startedAt;

    const rawBody = (result.response as { body?: unknown } | undefined)?.body;
    const raw: unknown = rawBody !== undefined ? rawBody : result;
    const response = buildOpenRouterResponseFromRaw(raw, latency_ms);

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
    throw mapOpenRouterError(error, config);
  }
};
