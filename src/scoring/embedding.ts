import os from "node:os";
import path from "node:path";

import type { ProductSpec } from "../types/product";
import type { ProviderResponse } from "../types/result";
import { containsCharLevel } from "../utils/cjk";

export type EmbeddingScore = {
  matched: boolean;
  max_similarity: number;
  matched_chunks: string[];
  skipped: boolean;
};

export type EmbeddingPipeline = (
  texts: string | string[],
  options?: { pooling?: "mean" | "cls" | "none"; normalize?: boolean },
) => Promise<{ data: Float32Array | number[] }>;

export type EmbeddingPipelineFactory = () => Promise<EmbeddingPipeline>;

export type ScoreEmbeddingOptions = {
  noEmbedding?: boolean;
  pipelineFactory?: EmbeddingPipelineFactory;
  threshold?: number;
};

const DEFAULT_THRESHOLD = 0.65;
const COOCCURRENCE_WINDOW_CHARS = 200;
const SENTENCE_SEPARATOR_REGEX = /[.。！？\n]+/gu;
const MODEL_ID = "Xenova/multilingual-e5-small";

let cachedDefaultPipeline: EmbeddingPipeline | null = null;

async function defaultPipelineFactory(): Promise<EmbeddingPipeline> {
  if (cachedDefaultPipeline !== null) {
    return cachedDefaultPipeline;
  }

  const transformers = await import("@xenova/transformers");
  const cacheDir = path.join(os.homedir(), ".cache", "geobench", "models");
  Object.assign(transformers.env, { cacheDir });

  const extractor = await transformers.pipeline("feature-extraction", MODEL_ID);
  cachedDefaultPipeline = extractor as unknown as EmbeddingPipeline;
  return cachedDefaultPipeline;
}

export async function scoreEmbedding(
  response: ProviderResponse,
  spec: ProductSpec,
  options: ScoreEmbeddingOptions = {},
): Promise<EmbeddingScore> {
  if (options.noEmbedding === true) {
    return {
      matched: false,
      max_similarity: 0,
      matched_chunks: [],
      skipped: true,
    };
  }

  const threshold = options.threshold ?? DEFAULT_THRESHOLD;
  const factory = options.pipelineFactory ?? defaultPipelineFactory;
  const text = response.extracted_text.normalize("NFC");
  const chunks = splitIntoChunks(text);
  const aliases = spec.aliases.filter((alias) => alias.length > 0);

  if (chunks.length === 0 || aliases.length === 0) {
    return {
      matched: false,
      max_similarity: 0,
      matched_chunks: [],
      skipped: false,
    };
  }

  const extractor = await factory();
  const brandText = formatEmbedInput(
    `${spec.name} ${spec.aliases.join(" ")}`.trim(),
  );
  const brandResult = await extractor(brandText, {
    pooling: "mean",
    normalize: true,
  });
  const brandEmbedding = toNumberArray(brandResult.data);

  const matchedChunks: string[] = [];
  let maxSimilarity = 0;

  for (const chunk of chunks) {
    const chunkResult = await extractor(formatEmbedInput(chunk.text), {
      pooling: "mean",
      normalize: true,
    });
    const chunkEmbedding = toNumberArray(chunkResult.data);
    const similarity = cosineSimilarity(brandEmbedding, chunkEmbedding);

    if (similarity > maxSimilarity) {
      maxSimilarity = similarity;
    }

    if (similarity <= threshold) {
      continue;
    }

    if (!hasCoOccurringAlias(text, chunk, aliases)) {
      continue;
    }

    matchedChunks.push(chunk.text);
  }

  return {
    matched: matchedChunks.length > 0,
    max_similarity: maxSimilarity,
    matched_chunks: matchedChunks,
    skipped: false,
  };
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length === 0 || a.length !== b.length) {
    return 0;
  }

  let dot = 0;
  let normA = 0;
  let normB = 0;

  for (let index = 0; index < a.length; index += 1) {
    dot += a[index] * b[index];
    normA += a[index] * a[index];
    normB += b[index] * b[index];
  }

  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

type Chunk = {
  text: string;
  start: number;
  end: number;
};

function splitIntoChunks(text: string): Chunk[] {
  const chunks: Chunk[] = [];
  let cursor = 0;

  for (const match of text.matchAll(SENTENCE_SEPARATOR_REGEX)) {
    const matchIndex = match.index ?? 0;
    pushChunk(chunks, text, cursor, matchIndex);
    cursor = matchIndex + match[0].length;
  }

  pushChunk(chunks, text, cursor, text.length);
  return chunks;
}

function pushChunk(
  chunks: Chunk[],
  fullText: string,
  start: number,
  end: number,
): void {
  if (end <= start) {
    return;
  }

  const segment = fullText.slice(start, end);
  const leadingWhitespace = segment.length - segment.trimStart().length;
  const trimmed = segment.trim();

  if (trimmed.length === 0) {
    return;
  }

  const trimmedStart = start + leadingWhitespace;
  chunks.push({
    text: trimmed,
    start: trimmedStart,
    end: trimmedStart + trimmed.length,
  });
}

function hasCoOccurringAlias(
  fullText: string,
  chunk: Chunk,
  aliases: string[],
): boolean {
  const windowStart = Math.max(0, chunk.start - COOCCURRENCE_WINDOW_CHARS);
  const windowEnd = Math.min(
    fullText.length,
    chunk.end + COOCCURRENCE_WINDOW_CHARS,
  );
  const window = fullText.slice(windowStart, windowEnd);

  for (const alias of aliases) {
    if (containsCharLevel(window, alias)) {
      return true;
    }
  }

  return false;
}

function toNumberArray(data: Float32Array | number[]): number[] {
  if (data instanceof Float32Array) {
    return Array.from(data);
  }
  return data;
}

function formatEmbedInput(text: string): string {
  return `query: ${text}`;
}
