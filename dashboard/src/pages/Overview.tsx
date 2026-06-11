import { useQueries, useQuery } from "@tanstack/react-query";
import { ArrowRight, ArrowUpRight } from "lucide-react";
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  Card,
  DeltaChip,
  EmptyState,
  LoadingPage,
  MeterBar,
  ModeBadge,
  ProviderDot,
  SectionHeader,
  Sparkline,
  StatusBadge,
} from "../components/ui";
import { overallMetrics, providerEntries } from "../lib/aggregate";
import { api } from "../lib/api";
import {
  formatCI,
  formatDate,
  formatDelta,
  formatMs,
  formatPercent,
  formatShortDate,
  formatUsd,
  shortRunId,
} from "../lib/format";
import {
  type AggregatedMetrics,
  PROVIDER_COLORS,
  PROVIDER_LABELS,
  type ProviderId,
  type RunDetailResponse,
} from "../lib/types";

const TREND_LIMIT = 12;

type MetricKey = "hitRate" | "mrr" | "mentionShareOfVoice" | "citationRate";

const METRIC_TABS: Array<{ key: MetricKey; label: string }> = [
  { key: "hitRate", label: "Hit rate" },
  { key: "mrr", label: "MRR" },
  { key: "mentionShareOfVoice", label: "Share of voice" },
  { key: "citationRate", label: "Citation rate" },
];

export function Overview() {
  const runsQuery = useQuery({ queryKey: ["runs"], queryFn: api.listRuns });
  const runs = runsQuery.data?.runs ?? [];
  // KPIs, deltas, and the trend only make sense within one product's runs
  const recentRuns = useMemo(() => {
    const headlineProduct = runs[0]?.product_name ?? null;
    return runs
      .filter((run) => (run.product_name ?? null) === headlineProduct)
      .slice(0, TREND_LIMIT)
      .slice()
      .reverse();
  }, [runs]);

  const detailQueries = useQueries({
    queries: recentRuns.map((run) => ({
      queryKey: ["run", run.run_id],
      queryFn: () => api.getRun(run.run_id),
      enabled: recentRuns.length > 0,
    })),
  });

  const [metricTab, setMetricTab] = useState<MetricKey>("hitRate");

  if (runsQuery.isLoading) return <LoadingPage />;
  if (runsQuery.isError) {
    return (
      <EmptyState
        tone="danger"
        title="Failed to load runs"
        detail={String((runsQuery.error as Error).message)}
      />
    );
  }
  if (runs.length === 0) {
    return (
      <EmptyState
        title="No runs yet"
        detail="Execute a benchmark with `geobench bench --product <spec>` and the dashboard will populate automatically."
      />
    );
  }

  const details = detailQueries.map((q) => q.data);
  const latestDetail = details[details.length - 1];
  const previousDetail = details[details.length - 2];
  const latestRun = runs[0];
  const latestOverall = latestDetail
    ? overallMetrics(latestDetail.metrics)
    : null;
  const previousOverall = previousDetail
    ? overallMetrics(previousDetail.metrics)
    : null;
  const history = details.map((d) => (d ? overallMetrics(d.metrics) : null));
  const providers = collectProviders(details);

  return (
    <div className="fade-up space-y-9">
      <section className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5 text-[12px] text-[var(--color-text-muted)]">
            <span>Latest run</span>
            <StatusBadge status={latestRun.status} />
            <ModeBadge mode={latestRun.mode} />
          </div>
          <h1 className="text-gradient mt-1.5 text-[28px] font-semibold tracking-tight">
            {latestRun.product_name ?? "Untitled benchmark"}
          </h1>
          <div className="mt-1 flex items-center gap-2 text-[12.5px] text-[var(--color-text-muted)]">
            <span className="tabular font-mono text-[11.5px]">
              {shortRunId(latestRun.run_id)}
            </span>
            <span>·</span>
            <span>{formatDate(latestRun.started_at)}</span>
            <span>·</span>
            <span>{formatUsd(latestRun.total_cost_usd)}</span>
          </div>
        </div>
        <Link
          to={`/run/${encodeURIComponent(latestRun.run_id)}`}
          className="inline-flex items-center gap-1.5 rounded-lg bg-white px-3.5 py-2 text-[13px] font-medium text-black transition-opacity hover:opacity-85"
        >
          View run detail <ArrowRight size={14} />
        </Link>
      </section>

      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          label="Hit rate"
          hint="Was the target mentioned?"
          value={formatPercent(latestOverall?.hitRate)}
          ci={ciRangeAcrossProviders(latestDetail, "hitRateCI")}
          delta={deltaOf(latestOverall?.hitRate, previousOverall?.hitRate)}
          spark={history.map((h) => h?.hitRate ?? null)}
          color="#3291ff"
        />
        <KpiCard
          label="MRR"
          hint="Semantic endorsement rank"
          value={formatPercent(latestOverall?.mrr)}
          ci={ciRangeAcrossProviders(latestDetail, "mrrCI")}
          delta={deltaOf(latestOverall?.mrr, previousOverall?.mrr)}
          spark={history.map((h) => h?.mrr ?? null)}
          color="#9e7aff"
        />
        <KpiCard
          label="Share of voice"
          hint="vs. declared competitors"
          value={formatPercent(latestOverall?.mentionShareOfVoice)}
          delta={deltaOf(
            latestOverall?.mentionShareOfVoice,
            previousOverall?.mentionShareOfVoice,
          )}
          spark={history.map((h) => h?.mentionShareOfVoice ?? null)}
          color="#45c486"
          missingHint={
            latestOverall?.mentionShareOfVoice === null
              ? "Add competitors: [...] to the product spec"
              : undefined
          }
        />
        <KpiCard
          label="Citation rate"
          hint="Target domain cited as source"
          value={formatPercent(latestOverall?.citationRate)}
          ci={ciRangeAcrossProviders(latestDetail, "citationRateCI")}
          delta={deltaOf(
            latestOverall?.citationRate,
            previousOverall?.citationRate,
          )}
          spark={history.map((h) => h?.citationRate ?? null)}
          color="#f5a623"
        />
      </section>

      <section className="space-y-4">
        <SectionHeader
          title="Provider leaderboard"
          subtitle={`Latest run · ${latestOverall?.totalQueries ?? 0} responses scored`}
        />
        <Card className="overflow-x-auto">
          <table className="w-full min-w-[860px] text-[13px]">
            <thead>
              <tr className="border-b border-[var(--color-border)] text-left text-[11.5px] font-medium text-[var(--color-text-muted)]">
                <th className="px-4 py-2.5 font-medium">Provider</th>
                <th className="px-4 py-2.5 font-medium">Hit rate · 95% CI</th>
                <th className="px-4 py-2.5 font-medium">MRR</th>
                <th className="px-4 py-2.5 font-medium">SoV</th>
                <th className="px-4 py-2.5 font-medium">Citation rate</th>
                <th className="px-4 py-2.5 font-medium">Citation share</th>
                <th className="px-4 py-2.5 text-right font-medium">Latency</th>
                <th className="px-4 py-2.5 text-right font-medium">Errors</th>
              </tr>
            </thead>
            <tbody>
              {latestDetail
                ? providerEntries(latestDetail.metrics)
                    .sort(([, a], [, b]) => b.hitRate - a.hitRate)
                    .map(([provider, m]) => (
                      <LeaderboardRow
                        key={provider}
                        provider={provider}
                        metrics={m}
                      />
                    ))
                : null}
            </tbody>
          </table>
        </Card>
      </section>

      <section className="space-y-4">
        <SectionHeader
          title="Visibility over time"
          subtitle={`${recentRuns.length} most recent runs, per provider`}
          action={
            <div className="flex rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-0.5">
              {METRIC_TABS.map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setMetricTab(tab.key)}
                  className={`rounded-md px-2.5 py-1 text-[12px] font-medium transition-colors ${
                    metricTab === tab.key
                      ? "bg-[var(--color-surface-3)] text-[var(--color-text)]"
                      : "text-[var(--color-text-muted)] hover:text-[var(--color-text)]"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          }
        />
        <Card className="p-5">
          <TrendChart
            details={details}
            providers={providers}
            metric={metricTab}
          />
        </Card>
      </section>

      <section className="space-y-4">
        <SectionHeader title="Recent runs" subtitle={`${runs.length} total`} />
        <Card className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-[13px]">
            <thead>
              <tr className="border-b border-[var(--color-border)] text-left text-[11.5px] font-medium text-[var(--color-text-muted)]">
                <th className="px-4 py-2.5 font-medium">Run</th>
                <th className="px-4 py-2.5 font-medium">Started</th>
                <th className="px-4 py-2.5 font-medium">Mode</th>
                <th className="px-4 py-2.5 font-medium">Status</th>
                <th className="px-4 py-2.5 text-right font-medium">Cost</th>
                <th className="px-4 py-2.5" />
              </tr>
            </thead>
            <tbody>
              {runs.slice(0, 10).map((run) => (
                <tr
                  key={run.run_id}
                  className="border-b border-[var(--color-border)] transition-colors last:border-b-0 hover:bg-[var(--color-surface-2)]"
                >
                  <td className="px-4 py-3">
                    <div className="font-medium">
                      {run.product_name ?? "Untitled"}
                    </div>
                    <div className="font-mono text-[11px] text-[var(--color-text-muted)]">
                      {shortRunId(run.run_id)}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-[var(--color-text-secondary)]">
                    {formatDate(run.started_at)}
                  </td>
                  <td className="px-4 py-3">
                    <ModeBadge mode={run.mode} />
                  </td>
                  <td className="px-4 py-3">
                    <StatusBadge status={run.status} />
                  </td>
                  <td className="tabular px-4 py-3 text-right text-[var(--color-text-secondary)]">
                    {formatUsd(run.total_cost_usd)}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <Link
                      to={`/run/${encodeURIComponent(run.run_id)}`}
                      className="inline-flex items-center gap-1 text-[12px] font-medium text-[var(--color-accent)] hover:underline"
                    >
                      Open <ArrowUpRight size={12} />
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </section>
    </div>
  );
}

function deltaOf(
  current: number | null | undefined,
  previous: number | null | undefined,
): number | null {
  if (
    current === null ||
    current === undefined ||
    previous === null ||
    previous === undefined
  ) {
    return null;
  }
  return current - previous;
}

function ciRangeAcrossProviders(
  detail: RunDetailResponse | undefined,
  key: "hitRateCI" | "mrrCI" | "citationRateCI",
): string | undefined {
  if (!detail) return undefined;
  const cis = providerEntries(detail.metrics)
    .map(([, m]) => m[key])
    .filter((ci): ci is NonNullable<typeof ci> => ci !== null);
  if (cis.length === 0) return undefined;
  const lo = Math.min(...cis.map((ci) => ci.lo));
  const hi = Math.max(...cis.map((ci) => ci.hi));
  return formatCI({ lo, hi });
}

function KpiCard({
  label,
  hint,
  value,
  ci,
  delta,
  spark,
  color,
  missingHint,
}: {
  label: string;
  hint: string;
  value: string;
  ci?: string;
  delta: number | null;
  spark: Array<number | null>;
  color: string;
  missingHint?: string;
}) {
  return (
    <Card hover className="flex flex-col gap-3 p-5">
      <div className="flex items-baseline justify-between">
        <span className="text-[12.5px] font-medium text-[var(--color-text-secondary)]">
          {label}
        </span>
        <DeltaChip value={delta} format={formatDelta} />
      </div>
      <div className="flex items-end justify-between gap-3">
        <div>
          <div className="tabular text-[30px] font-semibold leading-none tracking-tight">
            {value}
          </div>
          <div className="mt-1.5 text-[11.5px] text-[var(--color-text-muted)]">
            {missingHint ?? (ci ? `95% CI ${ci}` : hint)}
          </div>
        </div>
        <Sparkline values={spark} color={color} />
      </div>
    </Card>
  );
}

function LeaderboardRow({
  provider,
  metrics,
}: {
  provider: ProviderId;
  metrics: AggregatedMetrics;
}) {
  const color = PROVIDER_COLORS[provider];
  return (
    <tr className="border-b border-[var(--color-border)] last:border-b-0">
      <td className="px-4 py-3">
        <div className="flex items-center gap-2 font-medium">
          <ProviderDot color={color} />
          {PROVIDER_LABELS[provider]}
        </div>
        <div className="mt-0.5 text-[11px] text-[var(--color-text-muted)]">
          {metrics.hitCount}/{metrics.totalQueries} hits
        </div>
      </td>
      <td className="px-4 py-3">
        <div className="tabular flex items-baseline gap-2 font-medium">
          {formatPercent(metrics.hitRate)}
          <span className="text-[11px] font-normal text-[var(--color-text-muted)]">
            {formatCI(metrics.hitRateCI)}
          </span>
        </div>
        <MeterBar
          value={metrics.hitRate}
          color={color}
          className="mt-1.5 max-w-[120px]"
        />
      </td>
      <td className="tabular px-4 py-3">{formatPercent(metrics.mrr)}</td>
      <td className="tabular px-4 py-3">
        {formatPercent(metrics.mentionShareOfVoice)}
      </td>
      <td className="tabular px-4 py-3">
        {formatPercent(metrics.citationRate)}
      </td>
      <td className="tabular px-4 py-3">
        {formatPercent(metrics.citationShare)}
      </td>
      <td className="tabular px-4 py-3 text-right text-[var(--color-text-secondary)]">
        {formatMs(metrics.avgLatencyMs)}
      </td>
      <td className="tabular px-4 py-3 text-right">
        <span
          className={
            metrics.errorRate > 0.05
              ? "text-[var(--color-danger)]"
              : "text-[var(--color-text-secondary)]"
          }
        >
          {formatPercent(metrics.errorRate, 0)}
        </span>
      </td>
    </tr>
  );
}

function collectProviders(
  details: Array<RunDetailResponse | undefined>,
): ProviderId[] {
  const seen = new Set<ProviderId>();
  for (const detail of details) {
    if (!detail) continue;
    for (const key of Object.keys(detail.metrics)) {
      seen.add(key as ProviderId);
    }
  }
  return Array.from(seen);
}

type TrendPoint = { label: string; runId: string } & Partial<
  Record<ProviderId, number | null>
>;

export function TrendChart({
  details,
  providers,
  metric,
  height = 320,
}: {
  details: Array<RunDetailResponse | undefined>;
  providers: ProviderId[];
  metric: MetricKey;
  height?: number;
}) {
  const data: TrendPoint[] = [];
  for (const detail of details) {
    if (!detail) continue;
    const point: TrendPoint = {
      label: formatShortDate(detail.run.started_at),
      runId: detail.run.run_id,
    };
    for (const provider of providers) {
      const m = detail.metrics[provider];
      point[provider] = m ? (m[metric] ?? null) : null;
    }
    data.push(point);
  }

  if (data.length < 2) {
    return (
      <div
        className="flex items-center justify-center text-[13px] text-[var(--color-text-muted)]"
        style={{ height }}
      >
        Not enough runs to plot a trend yet.
      </div>
    );
  }

  return (
    <div>
      <div style={{ height }}>
        <ResponsiveContainer width="100%" height="100%">
          <LineChart
            data={data}
            margin={{ top: 8, right: 12, bottom: 0, left: -16 }}
          >
            <CartesianGrid
              stroke="#1d1d1d"
              strokeDasharray="3 4"
              vertical={false}
            />
            <XAxis
              dataKey="label"
              tick={{ fill: "#6e6e6e", fontSize: 11 }}
              tickLine={false}
              axisLine={{ stroke: "#232323" }}
              dy={6}
            />
            <YAxis
              tickFormatter={(v: number) => `${Math.round(v * 100)}%`}
              domain={[
                0,
                (max: number) => Math.min(1, Math.max(0.1, max * 1.2)),
              ]}
              tick={{ fill: "#6e6e6e", fontSize: 11 }}
              tickLine={false}
              axisLine={false}
            />
            <Tooltip
              contentStyle={{
                background: "#161616",
                border: "1px solid #2c2c2c",
                borderRadius: 10,
                fontSize: 12,
                boxShadow: "0 8px 24px rgba(0,0,0,0.5)",
              }}
              labelStyle={{ color: "#a1a1a1", marginBottom: 4 }}
              formatter={(value, name) => [
                typeof value === "number" ? formatPercent(value) : "—",
                PROVIDER_LABELS[name as ProviderId] ?? String(name),
              ]}
            />
            {providers.map((provider) => (
              <Line
                key={provider}
                type="linear"
                dataKey={provider}
                name={provider}
                stroke={PROVIDER_COLORS[provider]}
                strokeWidth={1.8}
                dot={{
                  r: 2.5,
                  strokeWidth: 0,
                  fill: PROVIDER_COLORS[provider],
                }}
                activeDot={{ r: 4 }}
                connectNulls
              />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
      <div className="mt-3 flex flex-wrap gap-4">
        {providers.map((provider) => (
          <span
            key={provider}
            className="flex items-center gap-1.5 text-[12px] text-[var(--color-text-secondary)]"
          >
            <ProviderDot color={PROVIDER_COLORS[provider]} />
            {PROVIDER_LABELS[provider]}
          </span>
        ))}
      </div>
    </div>
  );
}
