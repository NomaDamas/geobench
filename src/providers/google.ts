import { createHash } from "node:crypto";

import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { generateText } from "ai";

import { ProviderError } from "../errors";
import type { ProviderAdapter, ProviderConfig } from "../types/provider";
import type { Query } from "../types/query";
import type { Citation, ProviderResponse } from "../types/result";

const DEFAULT_GOOGLE_MODEL = "gemini-2.5-flash";

interface GoogleGroundingChunk {
  web?: {
    uri?: string | null;
    title?: string | null;
  } | null;
}

interface GoogleGroundingMetadata {
  webSearchQueries?: string[] | null;
  groundingChunks?: GoogleGroundingChunk[] | null;
}

interface GoogleCandidatePart {
  text?: string | null;
}

interface GoogleCandidateContent {
  parts?: GoogleCandidatePart[] | null;
}

interface GoogleCandidate {
  content?: GoogleCandidateContent | null;
  groundingMetadata?: GoogleGroundingMetadata | null;
  finishReason?: string | null;
}

interface GoogleRawResponse {
  candidates?: GoogleCandidate[] | null;
  providerMetadata?: {
    google?: {
      groundingMetadata?: GoogleGroundingMetadata | null;
    } | null;
  } | null;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function readGroundingMetadata(raw: unknown): GoogleGroundingMetadata | null {
  if (!isObject(raw)) {
    return null;
  }

  const candidates = (raw as GoogleRawResponse).candidates;
  if (Array.isArray(candidates) && candidates.length > 0) {
    const candidateMeta = candidates[0]?.groundingMetadata;
    if (candidateMeta) {
      return candidateMeta;
    }
  }

  const providerMetadata = (raw as GoogleRawResponse).providerMetadata;
  return providerMetadata?.google?.groundingMetadata ?? null;
}

function safeDomain(uri: string): string {
  try {
    return new URL(uri).hostname;
  } catch {
    return "";
  }
}

export function extractGoogleCitations(raw: unknown): Citation[] {
  const meta = readGroundingMetadata(raw);
  if (!meta) {
    return [];
  }

  const chunks = meta.groundingChunks;
  if (!Array.isArray(chunks)) {
    return [];
  }

  const citations: Citation[] = [];
  for (const chunk of chunks) {
    const uri = chunk?.web?.uri;
    if (typeof uri !== "string" || uri.length === 0) {
      continue;
    }
    citations.push({
      url: uri,
      title: typeof chunk.web?.title === "string" ? chunk.web.title : null,
      cited_text: null,
      domain: safeDomain(uri),
    });
  }
  return citations;
}

export function extractGoogleText(raw: unknown): string {
  if (!isObject(raw)) {
    return "";
  }

  const candidates = (raw as GoogleRawResponse).candidates;
  if (!Array.isArray(candidates)) {
    return "";
  }

  const parts: string[] = [];
  for (const candidate of candidates) {
    const candidateParts = candidate?.content?.parts;
    if (!Array.isArray(candidateParts)) {
      continue;
    }
    for (const part of candidateParts) {
      if (typeof part?.text === "string" && part.text.length > 0) {
        parts.push(part.text);
      }
    }
  }
  return parts.join("");
}

export function extractGoogleWebSearchQueries(raw: unknown): string[] {
  const meta = readGroundingMetadata(raw);
  const queries = meta?.webSearchQueries;
  if (!Array.isArray(queries)) {
    return [];
  }
  return queries.filter(
    (q): q is string => typeof q === "string" && q.length > 0,
  );
}

function classifyStatus(
  text: string,
  raw: unknown,
): ProviderResponse["status"] {
  if (text.trim().length === 0) {
    return "empty";
  }
  if (isObject(raw)) {
    const candidates = (raw as GoogleRawResponse).candidates;
    const finishReason = candidates?.[0]?.finishReason;
    if (
      finishReason === "SAFETY" ||
      finishReason === "RECITATION" ||
      finishReason === "BLOCKLIST"
    ) {
      return "refused";
    }
  }
  return "success";
}

export const googleAdapter: ProviderAdapter = async (
  query: Query,
  config: ProviderConfig,
): Promise<ProviderResponse> => {
  if (config.provider_id !== "google") {
    throw new ProviderError(
      "googleAdapter received non-google provider config",
      {
        provider: "google",
        retryable: false,
      },
    );
  }

  const startedAt = Date.now();
  const provider = createGoogleGenerativeAI({
    apiKey: config.api_key,
    baseURL: config.base_url,
  });
  const modelId = config.model || DEFAULT_GOOGLE_MODEL;
  const model = provider(modelId);

  try {
    const result = await generateText({
      model,
      prompt: query.text,
      ...(config.systemPrompt !== undefined
        ? { system: config.systemPrompt }
        : {}),
      tools: {
        google_search: provider.tools.googleSearch({}),
      },
      ...(config.timeout_ms !== undefined
        ? { abortSignal: AbortSignal.timeout(config.timeout_ms) }
        : {}),
    });

    const providerMetadata =
      result.providerMetadata as GoogleRawResponse["providerMetadata"];
    const groundingMetadata =
      providerMetadata?.google?.groundingMetadata ?? null;
    const raw: GoogleRawResponse = {
      candidates: [
        {
          content: {
            parts: [{ text: result.text }],
          },
          ...(groundingMetadata !== null ? { groundingMetadata } : {}),
        },
      ],
      providerMetadata: providerMetadata ?? null,
    };

    const text = result.text;
    const status = classifyStatus(text, raw);
    const citations = extractGoogleCitations(raw);

    return {
      raw,
      extracted_text: text,
      citations,
      tokens_in: result.usage?.inputTokens ?? 0,
      tokens_out: result.usage?.outputTokens ?? 0,
      latency_ms: Date.now() - startedAt,
      status,
      surface: "api" as const,
      surfaceStatus: "ok" as const,
      cliVersion: null,
      systemPromptHash:
        config.systemPrompt !== undefined
          ? createHash("sha256").update(config.systemPrompt).digest("hex")
          : null,
      wallClockMs: Date.now() - startedAt,
    };
  } catch (error) {
    if (error instanceof ProviderError) {
      throw error;
    }
    const status =
      isObject(error) &&
      typeof (error as { statusCode?: number }).statusCode === "number"
        ? (error as { statusCode: number }).statusCode
        : null;
    const retryable =
      status === 429 || (typeof status === "number" && status >= 500);
    throw new ProviderError(
      error instanceof Error ? error.message : "Google adapter failed",
      {
        provider: "google",
        status,
        retryable,
        cause: error,
      },
    );
  }
};
