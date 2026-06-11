export type ProviderId =
  | "openai"
  | "anthropic"
  | "google"
  | "perplexity"
  | "xai"
  | "openrouter";

export type RunRow = {
  run_id: string;
  started_at: string;
  ended_at: string | null;
  mode: string;
  status: string;
  schema_version: number;
  config_hash: string | null;
  total_cost_usd: number;
  product_name: string | null;
};

export type ConfidenceInterval = { lo: number; hi: number };

export type VoiceShare = {
  name: string;
  mentions: number;
  share: number;
  isTarget: boolean;
};

export type SentimentDistribution = {
  positive: number;
  neutral: number;
  negative: number;
  unscored: number;
};

export type AggregatedMetrics = {
  hitRate: number;
  hitRateCI: ConfidenceInterval | null;
  mrr: number;
  mrrCI: ConfidenceInterval | null;
  rankedHitRate: number;
  judgedHitRate: number;
  unknownIntentRate: number;
  judgeInvalidRate: number;
  intentDistribution: {
    recommendation: number;
    comparison: number;
    neutral_info: number;
    unknown: number;
  };
  deterministicAgreementRate: number;
  shareOfVoice: number;
  mentionShareOfVoice: number | null;
  shareOfVoiceBreakdown: VoiceShare[] | null;
  citationRate: number;
  citationRateCI: ConfidenceInterval | null;
  citationShare: number | null;
  sentimentDistribution: SentimentDistribution;
  avgLatencyMs: number | null;
  errorRate: number;
  totalQueries: number;
  hitCount: number;
};

export type ProviderMetrics = Partial<Record<ProviderId, AggregatedMetrics>>;

export type QualityAdvisory = {
  code: string;
  severity: "info" | "warning" | "critical";
  message: string;
  recommendation: string;
};

export type RunDetailResponse = {
  run: RunRow;
  metrics: ProviderMetrics;
  advisories: QualityAdvisory[];
};

export type RunListResponse = {
  runs: RunRow[];
};

export type AnswerIntent =
  | "recommendation"
  | "comparison"
  | "neutral_info"
  | "unknown";

export type QueryResultRow = {
  run_id: string;
  query_id: string;
  provider: ProviderId;
  query_text: string | null;
  response_text: string | null;
  hit_status: string | null;
  recommendation_rank: number | null;
  rank_source: "judge" | "judge_invalid" | "none" | null;
  rank_evidence: string | null;
  rank_evidence_spans: string[] | null;
  answer_intent: AnswerIntent | null;
  deterministic_rank: number | null;
  deterministic_agrees_with_judge: boolean | null;
  mention_score: number | null;
  fuzzy_score: number | null;
  embedding_score: number | null;
  judge_score: number | null;
  citation_count: number;
  sentiment: "positive" | "neutral" | "negative" | null;
  competitors_mentioned: string[] | null;
  latency_ms: number | null;
  tokens_in: number | null;
  tokens_out: number | null;
  cost_usd: number | null;
  response_status: string | null;
  error: string | null;
  timestamp: string | null;
};

export type RunQueriesResponse = {
  runId: string;
  queries: QueryResultRow[];
};

export type DomainCount = { domain: string; count: number };

export type RunCitationsResponse = {
  runId: string;
  domains: DomainCount[];
  byProvider: Partial<Record<ProviderId, DomainCount[]>>;
};

export type CompareResponse = {
  run1: RunRow;
  run2: RunRow;
  comparison: Record<
    ProviderId,
    {
      delta: AggregatedMetrics;
      runId1: AggregatedMetrics;
      runId2: AggregatedMetrics;
    }
  >;
};

export const PROVIDER_COLORS: Record<ProviderId, string> = {
  openai: "#10a37f",
  anthropic: "#d97757",
  google: "#4c8df6",
  perplexity: "#22b8cf",
  xai: "#e8e8e8",
  openrouter: "#9e7aff",
};

export const PROVIDER_LABELS: Record<ProviderId, string> = {
  openai: "OpenAI",
  anthropic: "Anthropic",
  google: "Google",
  perplexity: "Perplexity",
  xai: "xAI",
  openrouter: "OpenRouter",
};

export const PROVIDER_ORDER: ProviderId[] = [
  "openai",
  "anthropic",
  "google",
  "perplexity",
  "xai",
  "openrouter",
];

export const INTENT_LABELS: Record<AnswerIntent, string> = {
  recommendation: "Recommendation",
  comparison: "Comparison",
  neutral_info: "Neutral info",
  unknown: "Unknown",
};

export const INTENT_COLORS: Record<AnswerIntent, string> = {
  recommendation: "#45c486",
  comparison: "#3291ff",
  neutral_info: "#6e6e6e",
  unknown: "#3a3a3a",
};

export const SENTIMENT_COLORS: Record<string, string> = {
  positive: "#45c486",
  neutral: "#6e6e6e",
  negative: "#f2555a",
  unscored: "#2b2b2b",
};
