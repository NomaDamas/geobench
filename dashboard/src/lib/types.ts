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

export type AggregatedMetrics = {
  hitRate: number;
  mrr: number;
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
  citationRate: number;
  totalQueries: number;
  hitCount: number;
};

export type ProviderMetrics = Partial<Record<ProviderId, AggregatedMetrics>>;

export type RunDetailResponse = {
  run: RunRow;
  metrics: ProviderMetrics;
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
  openai: "#7af5c4",
  anthropic: "#ffb86b",
  google: "#6aa9ff",
  perplexity: "#c39bff",
  xai: "#ff5d6c",
  openrouter: "#f5e87a",
};

export const PROVIDER_LABELS: Record<ProviderId, string> = {
  openai: "OpenAI",
  anthropic: "Anthropic",
  google: "Google",
  perplexity: "Perplexity",
  xai: "xAI",
  openrouter: "OpenRouter",
};

export const INTENT_COLORS: Record<
  AnswerIntent,
  { bg: string; text: string; border: string; label: string }
> = {
  recommendation: {
    bg: "bg-emerald-500/15",
    text: "text-emerald-400",
    border: "border-emerald-500/30",
    label: "rec",
  },
  comparison: {
    bg: "bg-sky-500/15",
    text: "text-sky-400",
    border: "border-sky-500/30",
    label: "comp",
  },
  neutral_info: {
    bg: "bg-slate-500/15",
    text: "text-slate-400",
    border: "border-slate-500/30",
    label: "info",
  },
  unknown: {
    bg: "bg-rose-500/15",
    text: "text-rose-400",
    border: "border-rose-500/30",
    label: "?",
  },
};
