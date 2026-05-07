import { createHash } from "node:crypto";

import { createAnthropic } from "@ai-sdk/anthropic";
import { generateText } from "ai";

import { ProviderError, RateLimitError } from "../errors";
import type { ProviderAdapter, ProviderConfig } from "../types/provider";
import type { Citation, ProviderResponse } from "../types/result";

const WEB_SEARCH_CITATION_TYPES = new Set([
  "web_search_result_location",
  "web_search_result",
]);

interface AnthropicCitationLike {
  type?: unknown;
  url?: unknown;
  title?: unknown;
  cited_text?: unknown;
}

interface AnthropicContentBlockLike {
  type?: unknown;
  text?: unknown;
  citations?: unknown;
}

interface AnthropicResponseLike {
  content?: unknown;
  stop_reason?: unknown;
  usage?: {
    input_tokens?: unknown;
    output_tokens?: unknown;
  };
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

function getContentBlocks(raw: unknown): AnthropicContentBlockLike[] {
  if (!isObject(raw)) return [];
  const content = (raw as AnthropicResponseLike).content;
  if (!Array.isArray(content)) return [];
  return content.filter(isObject) as AnthropicContentBlockLike[];
}

export function extractAnthropicCitations(raw: unknown): Citation[] {
  const blocks = getContentBlocks(raw);
  const citations: Citation[] = [];

  for (const block of blocks) {
    const blockCitations = block.citations;
    if (!Array.isArray(blockCitations)) continue;

    for (const candidate of blockCitations) {
      if (!isObject(candidate)) continue;
      const cite = candidate as AnthropicCitationLike;
      const type = asString(cite.type);
      if (type === null || !WEB_SEARCH_CITATION_TYPES.has(type)) continue;

      const url = asString(cite.url);
      if (!url) continue;

      citations.push({
        url,
        title: asString(cite.title),
        cited_text: asString(cite.cited_text),
        domain: safeDomain(url),
      });
    }
  }

  return citations;
}

export function extractAnthropicText(raw: unknown): string {
  const blocks = getContentBlocks(raw);
  const parts: string[] = [];

  for (const block of blocks) {
    if (asString(block.type) !== "text") continue;
    const text = asString(block.text);
    if (text !== null) {
      parts.push(text);
    }
  }

  return parts.join("");
}

function hasWebSearchToolError(raw: unknown): boolean {
  const blocks = getContentBlocks(raw);
  for (const block of blocks) {
    const blockType = asString(block.type);
    if (blockType === "web_search_tool_result_error") return true;

    if (blockType === "web_search_tool_result") {
      const inner = (block as { content?: unknown }).content;
      if (
        isObject(inner) &&
        asString(inner.type) === "web_search_tool_result_error"
      ) {
        return true;
      }
    }
  }
  return false;
}

function isRefusal(raw: unknown): boolean {
  if (!isObject(raw)) return false;
  if ((raw as AnthropicResponseLike).stop_reason === "refusal") return true;

  const blocks = getContentBlocks(raw);
  return blocks.some((block) => asString(block.type) === "refusal");
}

function readUsage(raw: unknown): { tokensIn: number; tokensOut: number } {
  if (!isObject(raw)) return { tokensIn: 0, tokensOut: 0 };
  const usage = (raw as AnthropicResponseLike).usage;
  if (!isObject(usage)) return { tokensIn: 0, tokensOut: 0 };
  const tokensIn =
    typeof usage.input_tokens === "number" ? usage.input_tokens : 0;
  const tokensOut =
    typeof usage.output_tokens === "number" ? usage.output_tokens : 0;
  return { tokensIn, tokensOut };
}

export function buildAnthropicResponseFromRaw(
  raw: unknown,
  latency_ms = 0,
): ProviderResponse {
  if (hasWebSearchToolError(raw)) {
    const text = extractAnthropicText(raw);
    const citations = extractAnthropicCitations(raw);
    const { tokensIn, tokensOut } = readUsage(raw);
    return {
      raw,
      extracted_text: text,
      citations,
      tokens_in: tokensIn,
      tokens_out: tokensOut,
      latency_ms,
      status: "search_error",
    };
  }

  if (isRefusal(raw)) {
    const { tokensIn, tokensOut } = readUsage(raw);
    return {
      raw,
      extracted_text: "",
      citations: [],
      tokens_in: tokensIn,
      tokens_out: tokensOut,
      latency_ms,
      status: "refused",
    };
  }

  const text = extractAnthropicText(raw);
  const citations = extractAnthropicCitations(raw);
  const { tokensIn, tokensOut } = readUsage(raw);

  return {
    raw,
    extracted_text: text,
    citations,
    tokens_in: tokensIn,
    tokens_out: tokensOut,
    latency_ms,
    status: text.trim() === "" ? "empty" : "success",
  };
}

function mapAnthropicError(
  error: unknown,
  config: ProviderConfig,
): ProviderError {
  if (!isObject(error)) {
    return new ProviderError("Anthropic request failed", {
      provider: "anthropic",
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
    `Anthropic request failed (model=${config.model})`;

  if (status === 429 || status === 529) {
    return new RateLimitError(message, {
      provider: "anthropic",
      status,
      retryable: true,
      retryAfterMs: null,
      cause: error,
    });
  }

  return new ProviderError(message, {
    provider: "anthropic",
    status,
    retryable: status !== null && status >= 500,
    cause: error,
  });
}

export const anthropicAdapter: ProviderAdapter = async (query, config) => {
  if (config.provider_id !== "anthropic") {
    throw new ProviderError(
      `anthropicAdapter received provider_id=${config.provider_id}; expected anthropic`,
      { provider: "anthropic", status: null, retryable: false },
    );
  }

  const provider = createAnthropic({
    apiKey: config.api_key,
    baseURL: config.base_url,
  });

  const wallClockStart = Date.now();
  const startedAt = Date.now();
  try {
    const result = await generateText({
      model: provider.languageModel(config.model),
      prompt: query.text,
      ...(config.systemPrompt !== undefined
        ? { system: config.systemPrompt }
        : {}),
      tools: {
        web_search: provider.tools.webSearch_20250305({ maxUses: 5 }),
      },
      ...(config.timeout_ms !== undefined
        ? { abortSignal: AbortSignal.timeout(config.timeout_ms) }
        : {}),
    });
    const latency_ms = Date.now() - startedAt;

    const raw =
      (result.response as { body?: unknown } | undefined)?.body ?? result;
    const response = buildAnthropicResponseFromRaw(raw, latency_ms);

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

    if (
      response.extracted_text === "" &&
      response.status !== "search_error" &&
      typeof result.text === "string"
    ) {
      response.extracted_text = result.text;
      if (response.status === "empty" && result.text.trim() !== "") {
        response.status = "success";
      }
    }

    const systemPromptHash =
      config.systemPrompt !== undefined
        ? createHash("sha256").update(config.systemPrompt).digest("hex")
        : null;

    return {
      ...response,
      surface: "api" as const,
      surfaceStatus: "ok" as const,
      cliVersion: null,
      systemPromptHash,
      wallClockMs: Date.now() - wallClockStart,
    };
  } catch (error) {
    throw mapAnthropicError(error, config);
  }
};
