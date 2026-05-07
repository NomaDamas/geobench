import type { Database } from "bun:sqlite";

import type { ProviderId } from "../types";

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

type QueryResultRow = {
  provider: ProviderId;
  hit_status: string | null;
  recommendation_rank: number | null;
  rank_source: string | null;
  answer_intent: string | null;
  deterministic_agrees_with_judge: number | null;
  citation_count: number | null;
};

export async function aggregateRun(
  runId: string,
  db: Database,
): Promise<Record<ProviderId, AggregatedMetrics>> {
  const rows = db
    .query<QueryResultRow, [string]>(
      "SELECT provider, hit_status, recommendation_rank, rank_source, answer_intent, deterministic_agrees_with_judge, citation_count FROM query_results WHERE run_id = ? ORDER BY provider, query_id",
    )
    .all(runId);
  const groups = groupByProvider(rows);
  const totalHitsAcrossAllProviders = rows.filter((row) => isHit(row)).length;
  const result: Partial<Record<ProviderId, AggregatedMetrics>> = {};

  for (const [provider, providerRows] of groups) {
    const totalQueries = providerRows.length;
    const hits = providerRows.filter((row) => isHit(row));

    const sumReciprocalRank = providerRows.reduce((sum, row) => {
      const rank = row.recommendation_rank;
      if (rank !== null && rank > 0) {
        return sum + 1 / rank;
      }
      return sum;
    }, 0);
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

    const citationRows = providerRows.filter(
      (row) => (row.citation_count ?? 0) > 0,
    );

    result[provider] = {
      hitRate: totalQueries === 0 ? 0 : hits.length / totalQueries,
      mrr,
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
      citationRate: totalQueries === 0 ? 0 : citationRows.length / totalQueries,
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
    mrr: 0,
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
    citationRate: 0,
    totalQueries: 0,
    hitCount: 0,
  };
}

function deltaMetrics(
  left: AggregatedMetrics,
  right: AggregatedMetrics,
): AggregatedMetrics {
  return {
    hitRate: right.hitRate - left.hitRate,
    mrr: right.mrr - left.mrr,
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
    citationRate: right.citationRate - left.citationRate,
    totalQueries: right.totalQueries - left.totalQueries,
    hitCount: right.hitCount - left.hitCount,
  };
}
