import { z } from "zod";

import { ProviderId } from "./provider-id";

export type RankSource = "judge" | "judge_invalid" | "none";

export type AnswerIntent =
  | "recommendation"
  | "comparison"
  | "neutral_info"
  | "unknown";

export const Citation = z.object({
  url: z.string(),
  title: z.string().nullable(),
  cited_text: z.string().nullable(),
  domain: z.string(),
});

export type Citation = z.infer<typeof Citation>;

export const ProviderResponse = z.object({
  raw: z.unknown(),
  extracted_text: z.string(),
  citations: z.array(Citation),
  tokens_in: z.number(),
  tokens_out: z.number(),
  latency_ms: z.number(),
  status: z.enum(["success", "refused", "empty", "error", "search_error"]),
  surface: z.enum(["api", "cli", "browser"]).optional(),
  surfaceStatus: z
    .enum([
      "ok",
      "missing",
      "auth_required",
      "json_unsupported",
      "session_expired",
      "rate_limited",
    ])
    .optional(),
  cliVersion: z.string().nullable().optional(),
  systemPromptHash: z.string().nullable().optional(),
  wallClockMs: z.number().optional(),
});

export type ProviderResponse = z.infer<typeof ProviderResponse>;

export const ScoredResult = z.object({
  query_id: z.string(),
  provider_id: ProviderId,
  mention_score: z.number(),
  fuzzy_score: z.number(),
  embedding_score: z.number(),
  judge_score: z.number().nullable(),
  citation_count: z.number(),
  hit: z.boolean(),
  recommendation_rank: z.number().nullable(),
  rank_source: z.enum(["judge", "judge_invalid", "none"]).nullable(),
  rank_evidence: z.string().nullable(),
  rank_evidence_spans: z.array(z.string()).nullable(),
  answer_intent: z
    .enum(["recommendation", "comparison", "neutral_info", "unknown"])
    .nullable(),
  deterministic_rank: z.number().nullable(),
  deterministic_agrees_with_judge: z.boolean().nullable(),
  sentiment: z.enum(["positive", "neutral", "negative"]).nullable(),
});

export type ScoredResult = z.infer<typeof ScoredResult>;
