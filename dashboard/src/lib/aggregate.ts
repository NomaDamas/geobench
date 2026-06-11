import type {
  AggregatedMetrics,
  ProviderId,
  ProviderMetrics,
  VoiceShare,
} from "./types";

export type OverallMetrics = {
  hitRate: number | null;
  mrr: number | null;
  mentionShareOfVoice: number | null;
  citationRate: number | null;
  citationShare: number | null;
  totalQueries: number;
  hitCount: number;
};

export function providerEntries(
  metrics: ProviderMetrics,
): Array<[ProviderId, AggregatedMetrics]> {
  return Object.entries(metrics) as Array<[ProviderId, AggregatedMetrics]>;
}

/** Query-weighted aggregation of per-provider metrics into one headline number. */
export function overallMetrics(metrics: ProviderMetrics): OverallMetrics {
  const entries = providerEntries(metrics);
  const totalQueries = entries.reduce((sum, [, m]) => sum + m.totalQueries, 0);
  const hitCount = entries.reduce((sum, [, m]) => sum + m.hitCount, 0);

  if (totalQueries === 0) {
    return {
      hitRate: null,
      mrr: null,
      mentionShareOfVoice: null,
      citationRate: null,
      citationShare: null,
      totalQueries: 0,
      hitCount: 0,
    };
  }

  const weighted = (pick: (m: AggregatedMetrics) => number): number =>
    entries.reduce((sum, [, m]) => sum + pick(m) * m.totalQueries, 0) /
    totalQueries;

  const voice = combineVoice(metrics);
  const target = voice?.find((entry) => entry.isTarget) ?? null;

  // citationShare aggregates only providers that emitted citations
  const shareEntries = entries.filter(([, m]) => m.citationShare !== null);
  const citationShare =
    shareEntries.length === 0
      ? null
      : shareEntries.reduce((sum, [, m]) => sum + (m.citationShare ?? 0), 0) /
        shareEntries.length;

  return {
    hitRate: weighted((m) => m.hitRate),
    mrr: weighted((m) => m.mrr),
    mentionShareOfVoice: target ? target.share : null,
    citationRate: weighted((m) => m.citationRate),
    citationShare,
    totalQueries,
    hitCount,
  };
}

/** Sums shareOfVoiceBreakdown across providers into one leaderboard. */
export function combineVoice(metrics: ProviderMetrics): VoiceShare[] | null {
  const entries = providerEntries(metrics);
  const byName = new Map<string, { mentions: number; isTarget: boolean }>();
  let any = false;

  for (const [, m] of entries) {
    if (!m.shareOfVoiceBreakdown) continue;
    any = true;
    for (const share of m.shareOfVoiceBreakdown) {
      const existing = byName.get(share.name) ?? {
        mentions: 0,
        isTarget: share.isTarget,
      };
      existing.mentions += share.mentions;
      byName.set(share.name, existing);
    }
  }

  if (!any) return null;
  const total = [...byName.values()].reduce((sum, e) => sum + e.mentions, 0);
  if (total === 0) return null;

  return [...byName.entries()]
    .map(([name, entry]) => ({
      name,
      mentions: entry.mentions,
      share: entry.mentions / total,
      isTarget: entry.isTarget,
    }))
    .sort(
      (a, b) =>
        Number(b.isTarget) - Number(a.isTarget) || b.mentions - a.mentions,
    );
}
