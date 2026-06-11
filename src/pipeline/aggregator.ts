import type { Database } from "bun:sqlite";

import type { ProviderId } from "../types";
import { bootstrapMeanCI, type ConfidenceInterval, stableSeed } from "./stats";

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
  /** 95% bootstrap CI for hitRate (query-level resampling). Null when n=0. */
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
  /**
   * Cross-provider hit distribution: hits(provider) / total hits across all
   * providers in the run. NOT industry-standard share of voice — see
   * mentionShareOfVoice for the competitor-relative metric.
   */
  shareOfVoice: number;
  /**
   * Industry-standard share of voice: target mentions / (target mentions +
   * competitor mentions) within this provider's responses. Null when the run
   * predates competitor tracking (no competitors_mentioned data).
   */
  mentionShareOfVoice: number | null;
  shareOfVoiceBreakdown: VoiceShare[] | null;
  citationRate: number;
  citationRateCI: ConfidenceInterval | null;
  /**
   * Target-domain citations / all citations emitted by this provider.
   * Normalizes citation breadth across providers (Perplexity cites ~10 urls
   * per answer, ChatGPT ~3, so raw citationRate is not cross-comparable).
   * Null when no citations were recorded at all.
   */
  citationShare: number | null;
  sentimentDistribution: SentimentDistribution;
  avgLatencyMs: number | null;
  errorRate: number;
  totalQueries: number;
  hitCount: number;
};

export type AggregateOptions = {
  targetName?: string | null;
};

type QueryResultRow = {
  provider: ProviderId;
  hit_status: string | null;
  recommendation_rank: number | null;
  rank_source: string | null;
  answer_intent: string | null;
  deterministic_agrees_with_judge: number | null;
  citation_count: number | null;
  sentiment: string | null;
  competitors_mentioned: string | null;
  latency_ms: number | null;
  response_status: string | null;
};

export async function aggregateRun(
  runId: string,
  db: Database,
  options: AggregateOptions = {},
): Promise<Record<ProviderId, AggregatedMetrics>> {
  const rows = db
    .query<QueryResultRow, [string]>(
      "SELECT provider, hit_status, recommendation_rank, rank_source, answer_intent, deterministic_agrees_with_judge, citation_count, sentiment, competitors_mentioned, latency_ms, response_status FROM query_results WHERE run_id = ? ORDER BY provider, query_id",
    )
    .all(runId);
  const groups = groupByProvider(rows);
  const totalHitsAcrossAllProviders = rows.filter((row) => isHit(row)).length;
  const result: Partial<Record<ProviderId, AggregatedMetrics>> = {};

  for (const [provider, providerRows] of groups) {
    const totalQueries = providerRows.length;
    const hits = providerRows.filter((row) => isHit(row));
    const ciSeed = (metric: string): number =>
      stableSeed(`${runId}:${provider}:${metric}`);

    const reciprocalRanks = providerRows.map((row) => {
      const rank = row.recommendation_rank;
      return rank !== null && rank > 0 ? 1 / rank : 0;
    });
    const sumReciprocalRank = reciprocalRanks.reduce((sum, rr) => sum + rr, 0);
    const mrr = totalQueries === 0 ? 0 : sumReciprocalRank / totalQueries;

    const hitsWithRank = hits.filter(
      (row) => row.recommendation_rank !== null && row.recommendation_rank > 0,
    ).length;
    const rankedHitRate = hits.length === 0 ? 0 : hitsWithRank / hits.length;

    const judgeRows = providerRows.filter(
      (row) => row.rank_source === "judge",
    ).length;
    const judgedHitRate = totalQueries === 0 ? 0 : judgeRows / totalQueries;

    const unknownIntentRows = providerRows.filter(
      (row) => row.answer_intent === "unknown",
    ).length;
    const unknownIntentRate =
      totalQueries === 0 ? 0 : unknownIntentRows / totalQueries;

    const judgeInvalidRows = providerRows.filter(
      (row) => row.rank_source === "judge_invalid",
    ).length;
    const judgeInvalidRate =
      totalQueries === 0 ? 0 : judgeInvalidRows / totalQueries;

    const intents = [
      "recommendation",
      "comparison",
      "neutral_info",
      "unknown",
    ] as const;
    const intentDistribution = {
      recommendation: 0,
      comparison: 0,
      neutral_info: 0,
      unknown: 0,
    };
    if (totalQueries > 0) {
      for (const intent of intents) {
        const count = providerRows.filter(
          (row) => row.answer_intent === intent,
        ).length;
        intentDistribution[intent] = count / totalQueries;
      }
    }

    const judgedRankRows = providerRows.filter(
      (row) => row.recommendation_rank !== null && row.recommendation_rank > 0,
    );
    const agreesRows = judgedRankRows.filter(
      (row) => row.deterministic_agrees_with_judge === 1,
    ).length;
    const deterministicAgreementRate =
      judgedRankRows.length === 0 ? 0 : agreesRows / judgedRankRows.length;

    const citationIndicators = providerRows.map((row) =>
      (row.citation_count ?? 0) > 0 ? 1 : 0,
    );
    const citationRows = citationIndicators.filter((c) => c === 1).length;

    const voice = computeVoice(providerRows, options.targetName ?? null);
    const citationShare = computeCitationShare(
      db,
      runId,
      provider,
      providerRows,
    );
    const sentimentDistribution = computeSentimentDistribution(providerRows);
    const latencies = providerRows
      .map((row) => row.latency_ms)
      .filter((value): value is number => value !== null);
    const errorRows = providerRows.filter(
      (row) =>
        row.response_status !== null && row.response_status !== "success",
    ).length;

    result[provider] = {
      hitRate: totalQueries === 0 ? 0 : hits.length / totalQueries,
      hitRateCI: bootstrapMeanCI(
        providerRows.map((row) => (isHit(row) ? 1 : 0)),
        { seed: ciSeed("hit") },
      ),
      mrr,
      mrrCI: bootstrapMeanCI(reciprocalRanks, { seed: ciSeed("mrr") }),
      rankedHitRate,
      judgedHitRate,
      unknownIntentRate,
      judgeInvalidRate,
      intentDistribution,
      deterministicAgreementRate,
      shareOfVoice:
        totalHitsAcrossAllProviders === 0
          ? 0
          : hits.length / totalHitsAcrossAllProviders,
      mentionShareOfVoice: voice.share,
      shareOfVoiceBreakdown: voice.breakdown,
      citationRate: totalQueries === 0 ? 0 : citationRows / totalQueries,
      citationRateCI: bootstrapMeanCI(citationIndicators, {
        seed: ciSeed("citation"),
      }),
      citationShare,
      sentimentDistribution,
      avgLatencyMs:
        latencies.length === 0
          ? null
          : latencies.reduce((sum, v) => sum + v, 0) / latencies.length,
      errorRate: totalQueries === 0 ? 0 : errorRows / totalQueries,
      totalQueries,
      hitCount: hits.length,
    };
  }

  return result as Record<ProviderId, AggregatedMetrics>;
}

export async function compareRuns(
  runId1: string,
  runId2: string,
  db: Database,
): Promise<
  Record<
    ProviderId,
    {
      delta: AggregatedMetrics;
      runId1: AggregatedMetrics;
      runId2: AggregatedMetrics;
    }
  >
> {
  const left = await aggregateRun(runId1, db);
  const right = await aggregateRun(runId2, db);
  const providers = new Set<ProviderId>([
    ...Object.keys(left),
    ...Object.keys(right),
  ] as ProviderId[]);
  const result: Partial<
    Record<
      ProviderId,
      {
        delta: AggregatedMetrics;
        runId1: AggregatedMetrics;
        runId2: AggregatedMetrics;
      }
    >
  > = {};

  for (const provider of providers) {
    const runId1Metrics = left[provider] ?? emptyMetrics();
    const runId2Metrics = right[provider] ?? emptyMetrics();
    result[provider] = {
      delta: deltaMetrics(runId1Metrics, runId2Metrics),
      runId1: runId1Metrics,
      runId2: runId2Metrics,
    };
  }

  return result as Record<
    ProviderId,
    {
      delta: AggregatedMetrics;
      runId1: AggregatedMetrics;
      runId2: AggregatedMetrics;
    }
  >;
}

function computeVoice(
  rows: QueryResultRow[],
  targetName: string | null,
): { share: number | null; breakdown: VoiceShare[] | null } {
  let hasCompetitorData = false;
  const competitorMentions = new Map<string, number>();

  for (const row of rows) {
    if (row.competitors_mentioned === null) {
      continue;
    }
    hasCompetitorData = true;
    for (const name of parseCompetitors(row.competitors_mentioned)) {
      competitorMentions.set(name, (competitorMentions.get(name) ?? 0) + 1);
    }
  }

  if (!hasCompetitorData) {
    return { share: null, breakdown: null };
  }

  const targetMentions = rows.filter((row) => isHit(row)).length;
  const totalVoice =
    targetMentions +
    [...competitorMentions.values()].reduce((sum, count) => sum + count, 0);

  if (totalVoice === 0) {
    return { share: null, breakdown: null };
  }

  const breakdown: VoiceShare[] = [
    {
      name: targetName ?? "target",
      mentions: targetMentions,
      share: targetMentions / totalVoice,
      isTarget: true,
    },
    ...[...competitorMentions.entries()]
      .map(([name, mentions]) => ({
        name,
        mentions,
        share: mentions / totalVoice,
        isTarget: false,
      }))
      .sort((a, b) => b.mentions - a.mentions || a.name.localeCompare(b.name)),
  ];

  return { share: targetMentions / totalVoice, breakdown };
}

function parseCompetitors(raw: string): string[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed.filter((item): item is string => typeof item === "string");
  } catch {
    return [];
  }
}

function computeCitationShare(
  db: Database,
  runId: string,
  provider: ProviderId,
  rows: QueryResultRow[],
): number | null {
  let totalCitations: number;
  try {
    const row = db
      .query<{ total: number }, [string, string]>(
        "SELECT COUNT(*) AS total FROM citations WHERE run_id = ? AND provider = ?",
      )
      .get(runId, provider);
    totalCitations = row?.total ?? 0;
  } catch {
    // citations table absent (older index) — share is unknown, not zero
    return null;
  }

  if (totalCitations === 0) {
    return null;
  }
  const targetCitations = rows.reduce(
    (sum, row) => sum + Math.max(0, row.citation_count ?? 0),
    0,
  );
  return targetCitations / totalCitations;
}

function computeSentimentDistribution(
  rows: QueryResultRow[],
): SentimentDistribution {
  const distribution = { positive: 0, neutral: 0, negative: 0, unscored: 0 };
  if (rows.length === 0) {
    return distribution;
  }
  for (const row of rows) {
    if (
      row.sentiment === "positive" ||
      row.sentiment === "neutral" ||
      row.sentiment === "negative"
    ) {
      distribution[row.sentiment] += 1 / rows.length;
    } else {
      distribution.unscored += 1 / rows.length;
    }
  }
  return distribution;
}

function groupByProvider(
  rows: QueryResultRow[],
): Map<ProviderId, QueryResultRow[]> {
  const groups = new Map<ProviderId, QueryResultRow[]>();
  for (const row of rows) {
    const existing = groups.get(row.provider) ?? [];
    existing.push(row);
    groups.set(row.provider, existing);
  }
  return groups;
}

function isHit(row: QueryResultRow): boolean {
  return (
    row.hit_status === "hit" ||
    row.hit_status === "true" ||
    row.hit_status === "1"
  );
}

function emptyMetrics(): AggregatedMetrics {
  return {
    hitRate: 0,
    hitRateCI: null,
    mrr: 0,
    mrrCI: null,
    rankedHitRate: 0,
    judgedHitRate: 0,
    unknownIntentRate: 0,
    judgeInvalidRate: 0,
    intentDistribution: {
      recommendation: 0,
      comparison: 0,
      neutral_info: 0,
      unknown: 0,
    },
    deterministicAgreementRate: 0,
    shareOfVoice: 0,
    mentionShareOfVoice: null,
    shareOfVoiceBreakdown: null,
    citationRate: 0,
    citationRateCI: null,
    citationShare: null,
    sentimentDistribution: {
      positive: 0,
      neutral: 0,
      negative: 0,
      unscored: 0,
    },
    avgLatencyMs: null,
    errorRate: 0,
    totalQueries: 0,
    hitCount: 0,
  };
}

function deltaNullable(
  left: number | null,
  right: number | null,
): number | null {
  if (left === null || right === null) {
    return null;
  }
  return right - left;
}

function deltaMetrics(
  left: AggregatedMetrics,
  right: AggregatedMetrics,
): AggregatedMetrics {
  return {
    hitRate: right.hitRate - left.hitRate,
    hitRateCI: null,
    mrr: right.mrr - left.mrr,
    mrrCI: null,
    rankedHitRate: right.rankedHitRate - left.rankedHitRate,
    judgedHitRate: right.judgedHitRate - left.judgedHitRate,
    unknownIntentRate: right.unknownIntentRate - left.unknownIntentRate,
    judgeInvalidRate: right.judgeInvalidRate - left.judgeInvalidRate,
    intentDistribution: {
      recommendation:
        right.intentDistribution.recommendation -
        left.intentDistribution.recommendation,
      comparison:
        right.intentDistribution.comparison -
        left.intentDistribution.comparison,
      neutral_info:
        right.intentDistribution.neutral_info -
        left.intentDistribution.neutral_info,
      unknown:
        right.intentDistribution.unknown - left.intentDistribution.unknown,
    },
    deterministicAgreementRate:
      right.deterministicAgreementRate - left.deterministicAgreementRate,
    shareOfVoice: right.shareOfVoice - left.shareOfVoice,
    mentionShareOfVoice: deltaNullable(
      left.mentionShareOfVoice,
      right.mentionShareOfVoice,
    ),
    shareOfVoiceBreakdown: null,
    citationRate: right.citationRate - left.citationRate,
    citationRateCI: null,
    citationShare: deltaNullable(left.citationShare, right.citationShare),
    sentimentDistribution: {
      positive:
        right.sentimentDistribution.positive -
        left.sentimentDistribution.positive,
      neutral:
        right.sentimentDistribution.neutral -
        left.sentimentDistribution.neutral,
      negative:
        right.sentimentDistribution.negative -
        left.sentimentDistribution.negative,
      unscored:
        right.sentimentDistribution.unscored -
        left.sentimentDistribution.unscored,
    },
    avgLatencyMs: deltaNullable(left.avgLatencyMs, right.avgLatencyMs),
    errorRate: right.errorRate - left.errorRate,
    totalQueries: right.totalQueries - left.totalQueries,
    hitCount: right.hitCount - left.hitCount,
  };
}
