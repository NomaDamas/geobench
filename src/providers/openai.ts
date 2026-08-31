import { createHash } from "node:crypto";

import { createOpenAI, openai as defaultOpenai } from "@ai-sdk/openai";
import { APICallError, generateText } from "ai";

import { ProviderError, RateLimitError } from "../errors";
import type {
  Citation,
  ProviderAdapter,
  ProviderConfig,
  ProviderResponse,
} from "../types";

const REFUSAL_PATTERNS: ReadonlyArray<RegExp> = [
  /I can't/i,
  /I'm unable/i,
  /I cannot/i,
];

interface OpenAIAnnotation {
  type?: string;
  url?: string;
  title?: string | null;
  start_index?: number;
  end_index?: number;
}

interface OpenAIContent {
  type?: string;
  text?: string;
  refusal?: string;
  annotations?: OpenAIAnnotation[];
}

interface OpenAIOutputItem {
  type?: string;
  content?: OpenAIContent[];
}

interface OpenAIUsage {
  input_tokens?: number;
  output_tokens?: number;
}

interface OpenAIResponseShape {
  output_text?: string;
  output?: OpenAIOutputItem[];
  usage?: OpenAIUsage;
}

function asResponseShape(raw: unknown): OpenAIResponseShape | null {
  if (typeof raw !== "object" || raw === null) {
    return null;
  }
  return raw as OpenAIResponseShape;
}

function safeHostname(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return "";
  }
}

export function extractOpenAICitations(raw: unknown): Citation[] {
  const shape = asResponseShape(raw);
  if (!shape?.output) {
    return [];
  }

  const citations: Citation[] = [];
  for (const output of shape.output) {
    const contentList = output?.content;
    if (!Array.isArray(contentList)) continue;

    for (const content of contentList) {
      const annotations = content?.annotations;
      if (!Array.isArray(annotations)) continue;

      for (const annotation of annotations) {
        if (
          annotation?.type !== "url_citation" ||
          typeof annotation.url !== "string"
        ) {
          continue;
        }
        citations.push({
          url: annotation.url,
          title: typeof annotation.title === "string" ? annotation.title : null,
          cited_text: null,
          domain: safeHostname(annotation.url),
        });
      }
    }
  }
  return citations;
}

export function extractOpenAIText(raw: unknown): string {
  const shape = asResponseShape(raw);
  if (!shape) {
    return "";
  }

  if (typeof shape.output_text === "string" && shape.output_text.length > 0) {
    return shape.output_text;
  }

  if (!Array.isArray(shape.output)) {
    return "";
  }

  const parts: string[] = [];
  for (const output of shape.output) {
    const contentList = output?.content;
    if (!Array.isArray(contentList)) continue;
    for (const content of contentList) {
      if (typeof content?.text === "string") {
        parts.push(content.text);
      }
    }
  }
  return parts.join("");
}

function hasRefusalContent(raw: unknown): boolean {
  const shape = asResponseShape(raw);
  if (!shape?.output) return false;

  for (const output of shape.output) {
    const contentList = output?.content;
    if (!Array.isArray(contentList)) continue;
    for (const content of contentList) {
      if (content?.type === "refusal" && typeof content.refusal === "string") {
        return true;
      }
    }
  }
  return false;
}

function refusedByText(text: string): boolean {
  for (const pattern of REFUSAL_PATTERNS) {
    if (pattern.test(text)) return true;
  }
  return false;
}

export function classifyOpenAIStatus(
  raw: unknown,
  text: string,
): ProviderResponse["status"] {
  if (hasRefusalContent(raw) || refusedByText(text)) {
    return "refused";
  }
  if (text.length === 0) {
    return "empty";
  }
  return "success";
}

function pickHeader(
  headers: Record<string, string> | undefined,
  name: string,
): string | undefined {
  if (!headers) return undefined;
  const lower = name.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === lower) return value;
  }
  return undefined;
}

function parseRetryAfterMs(
  headers: Record<string, string> | undefined,
): number | null {
  const value = pickHeader(headers, "retry-after");
  if (!value) return null;
  const seconds = Number.parseFloat(value);
  if (!Number.isFinite(seconds) || seconds < 0) return null;
  return Math.round(seconds * 1000);
}

export function mapOpenAIError(error: APICallError): ProviderError {
  const status = error.statusCode ?? null;
  if (status === 429) {
    return new RateLimitError(error.message, {
      provider: "openai",
      status,
      retryable: true,
      retryAfterMs: parseRetryAfterMs(error.responseHeaders),
      cause: error,
    });
  }
  if (status !== null && status >= 500) {
    return new ProviderError(error.message, {
      provider: "openai",
      status,
      retryable: true,
      cause: error,
    });
  }
  return new ProviderError(error.message, {
    provider: "openai",
    status,
    retryable: false,
    cause: error,
  });
}

function tokenCount(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

export type OpenAIClientOptions = {
  apiKey?: string;
  baseURL?: string;
  enableWebSearch: boolean;
};

/**
 * Resolves the effective OpenAI client options for a call.
 *
 * Explicit provider config wins; otherwise OPENAI_API_KEY / OPENAI_BASE_URL
 * from the environment apply, which lets every internal "openai" call
 * (query synthesis, rank judge, mention judge, spec profiler) route
 * through an OpenAI-compatible gateway such as OpenRouter or LiteLLM.
 *
 * The web_search_preview tool is an OpenAI-proprietary Responses API
 * feature that compatible gateways generally reject, so it is only
 * enabled when no base URL override is in effect (i.e. when talking to
 * api.openai.com directly).
 */
export function resolveOpenAIClientOptions(
  config: Pick<ProviderConfig, "api_key" | "base_url">,
  env: Record<string, string | undefined> = process.env,
): OpenAIClientOptions {
  const apiKey = config.api_key ?? env.OPENAI_API_KEY;
  const baseURL = config.base_url ?? env.OPENAI_BASE_URL;
  return {
    ...(apiKey !== undefined ? { apiKey } : {}),
    ...(baseURL !== undefined ? { baseURL } : {}),
    enableWebSearch: baseURL === undefined,
  };
}

export const openaiAdapter: ProviderAdapter = async (query, config) => {
  const clientOptions = resolveOpenAIClientOptions(config);
  const provider =
    clientOptions.apiKey !== undefined || clientOptions.baseURL !== undefined
      ? createOpenAI({
          ...(clientOptions.apiKey !== undefined
            ? { apiKey: clientOptions.apiKey }
            : {}),
          ...(clientOptions.baseURL !== undefined
            ? { baseURL: clientOptions.baseURL }
            : {}),
        })
      : defaultOpenai;

  const wallClockStart = Date.now();
  const startedAt = performance.now();
  try {
    const result = await generateText({
      model: provider.responses(config.model),
      prompt: query.text,
      ...(config.systemPrompt !== undefined
        ? { system: config.systemPrompt }
        : {}),
      ...(clientOptions.enableWebSearch
        ? { tools: { web_search: provider.tools.webSearchPreview({}) } }
        : {}),
      ...(config.timeout_ms !== undefined
        ? { abortSignal: AbortSignal.timeout(config.timeout_ms) }
        : {}),
    });
    const latencyMs = performance.now() - startedAt;

    const rawBody = result.response.body;
    const raw: unknown = rawBody !== undefined ? rawBody : result;

    const fixtureText = extractOpenAIText(raw);
    const extractedText = fixtureText.length > 0 ? fixtureText : result.text;
    const citations = extractOpenAICitations(raw);

    const shape = asResponseShape(raw);
    const tokensIn =
      tokenCount(shape?.usage?.input_tokens) ||
      tokenCount(result.usage.inputTokens);
    const tokensOut =
      tokenCount(shape?.usage?.output_tokens) ||
      tokenCount(result.usage.outputTokens);

    const status = classifyOpenAIStatus(raw, extractedText);

    return {
      raw,
      extracted_text: extractedText,
      citations,
      tokens_in: tokensIn,
      tokens_out: tokensOut,
      latency_ms: latencyMs,
      status,
      surface: "api" as const,
      surfaceStatus: "ok" as const,
      cliVersion: null,
      systemPromptHash:
        config.systemPrompt !== undefined
          ? createHash("sha256").update(config.systemPrompt).digest("hex")
          : null,
      wallClockMs: Date.now() - wallClockStart,
    };
  } catch (error) {
    if (APICallError.isInstance(error)) {
      throw mapOpenAIError(error);
    }
    throw error;
  }
};
