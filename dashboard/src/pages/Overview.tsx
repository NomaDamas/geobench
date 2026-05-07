import { useMemo } from "react";
import { useQueries, useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { api } from "../lib/api";
import {
  PROVIDER_COLORS,
  PROVIDER_LABELS,
  type ProviderId,
  type RunDetailResponse,
} from "../lib/types";
import { formatDate, formatPercent, shortRunId } from "../lib/format";
import { LoadingShimmer, StateMessage } from "../components/StateMessage";

const TREND_LIMIT = 12;

export function Overview() {
  const runsQuery = useQuery({
    queryKey: ["runs"],
    queryFn: api.listRuns,
  });

  const runs = runsQuery.data?.runs ?? [];
  const recentRuns = useMemo(() => runs.slice(0, TREND_LIMIT).slice().reverse(), [runs]);

  const detailQueries = useQueries({
    queries: recentRuns.map((run) => ({
      queryKey: ["run", run.run_id],
      queryFn: () => api.getRun(run.run_id),
      enabled: recentRuns.length > 0,
    })),
  });

  if (runsQuery.isLoading) return <LoadingShimmer rows={4} />;
  if (runsQuery.isError) {
    return (
      <StateMessage
        tone="danger"
        title="Failed to load runs"
        detail={String((runsQuery.error as Error).message)}
      />
    );
  }
  if (runs.length === 0) {
    return (
      <StateMessage
        title="No runs yet"
        detail="Execute a benchmark with `geobench run` to populate the dashboard."
      />
    );
  }

  const latestDetail = detailQueries[detailQueries.length - 1]?.data;
  const providers = collectProviders(detailQueries.map((q) => q.data));
  const trendData = buildTrendData(detailQueries.map((q) => q.data), providers);
  const headlineRun = runs[0];

  return (
    <div className="space-y-10">
      <section className="grid grid-cols-12 gap-8 items-end">
        <div className="col-span-12 lg:col-span-7">
          <div className="text-[10px] uppercase tracking-[0.4em] text-[var(--color-text-muted)] mb-3">
            latest run
          </div>
          <h1 className="font-display text-5xl leading-none">
            {headlineRun.product_name ?? "Untitled benchmark"}
          </h1>
          <div className="mt-3 text-sm text-[var(--color-text-muted)]">
            <span className="text-[var(--color-text)] tabular">{shortRunId(headlineRun.run_id)}</span>
            <span className="mx-2">·</span>
            <span>{formatDate(headlineRun.started_at)}</span>
            <span className="mx-2">·</span>
            <span className="uppercase tracking-widest text-[10px]">{headlineRun.status}</span>
          </div>
        </div>
        <div className="col-span-12 lg:col-span-5 flex justify-end">
          <Link
            to={`/run/${encodeURIComponent(headlineRun.run_id)}`}
            className="dash-card px-5 py-4 hover:border-[var(--color-accent)] transition-colors"
          >
            <div className="text-[10px] uppercase tracking-[0.3em] text-[var(--color-text-muted)]">
              drill down
            </div>
            <div className="font-display text-xl mt-1">View run detail →</div>
          </Link>
        </div>
      </section>

      <section>
        <SectionHeader title="Provider hit-rate" subtitle={`Latest run · ${shortRunId(headlineRun.run_id)}`} />
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-4 mt-5">
          {providers.length === 0 ? (
            <div className="col-span-full text-sm text-[var(--color-text-muted)]">
              Aggregating metrics…
            </div>
          ) : (
            providers.map((provider) => (
              <ProviderCard
                key={provider}
                provider={provider}
                metrics={latestDetail?.metrics?.[provider]}
              />
            ))
          )}
        </div>
      </section>

      <section>
        <SectionHeader
          title="Hit rate over time"
          subtitle={`${recentRuns.length} most recent runs`}
        />
        <div className="dash-card mt-5 p-6">
          <div className="h-[360px]">
            {trendData.length === 0 ? (
              <div className="flex h-full items-center justify-center text-sm text-[var(--color-text-muted)]">
                Not enough runs to plot a trend.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={trendData} margin={{ top: 10, right: 24, bottom: 0, left: -10 }}>
                  <CartesianGrid strokeDasharray="2 4" className="dash-grid-line" />
                  <XAxis
                    dataKey="label"
                    tick={{ fill: "#8a93a6", fontSize: 11 }}
                    tickLine={false}
                    axisLine={{ stroke: "#1f2638" }}
                  />
                  <YAxis
                    tickFormatter={(v) => `${Math.round(v * 100)}%`}
                    domain={[0, 1]}
                    tick={{ fill: "#8a93a6", fontSize: 11 }}
                    tickLine={false}
                    axisLine={{ stroke: "#1f2638" }}
                  />
                  <Tooltip
                    contentStyle={{
                      background: "#0d111a",
                      border: "1px solid #1f2638",
                      borderRadius: 10,
                      fontSize: 12,
                    }}
                    formatter={(value: number) => formatPercent(value)}
                  />
                  <Legend wrapperStyle={{ fontSize: 11, color: "#8a93a6" }} />
                  {providers.map((provider) => (
                    <Line
                      key={provider}
                      type="monotone"
                      dataKey={provider}
                      name={PROVIDER_LABELS[provider]}
                      stroke={PROVIDER_COLORS[provider]}
                      strokeWidth={2}
                      dot={{ r: 3 }}
                      activeDot={{ r: 5 }}
                      connectNulls
                    />
                  ))}
                </LineChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>
      </section>

      <section>
        <SectionHeader title="Recent runs" subtitle={`${runs.length} total`} />
        <div className="mt-5 dash-card overflow-hidden">
          <table className="w-full text-sm tabular">
            <thead>
              <tr className="text-[10px] uppercase tracking-[0.3em] text-[var(--color-text-muted)]">
                <th className="text-left px-5 py-3">Run</th>
                <th className="text-left px-5 py-3">Started</th>
                <th className="text-left px-5 py-3">Mode</th>
                <th className="text-left px-5 py-3">Status</th>
                <th className="text-right px-5 py-3">Cost</th>
                <th className="px-5 py-3" />
              </tr>
            </thead>
            <tbody>
              {runs.slice(0, 10).map((run) => (
                <tr
                  key={run.run_id}
                  className="border-t border-[var(--color-border)] hover:bg-white/2"
                >
                  <td className="px-5 py-3 font-medium">
                    {run.product_name ?? "—"}
                    <div className="text-[var(--color-text-muted)] text-xs">
                      {shortRunId(run.run_id)}
                    </div>
                  </td>
                  <td className="px-5 py-3 text-[var(--color-text-muted)]">
                    {formatDate(run.started_at)}
                  </td>
                  <td className="px-5 py-3 uppercase text-xs tracking-widest">{run.mode}</td>
                  <td className="px-5 py-3">
                    <StatusPill status={run.status} />
                  </td>
                  <td className="px-5 py-3 text-right">
                    ${run.total_cost_usd.toFixed(4)}
                  </td>
                  <td className="px-5 py-3 text-right">
                    <Link
                      to={`/run/${encodeURIComponent(run.run_id)}`}
                      className="text-[var(--color-accent)] hover:underline text-xs uppercase tracking-widest"
                    >
                      open →
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

function SectionHeader({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <div className="flex items-baseline justify-between border-b border-[var(--color-border)] pb-3">
      <h2 className="font-display text-2xl">{title}</h2>
      <div className="text-[10px] uppercase tracking-[0.3em] text-[var(--color-text-muted)]">
        {subtitle}
      </div>
    </div>
  );
}

function StatusPill({ status }: { status: string }) {
  const tone =
    status === "completed"
      ? "bg-[var(--color-accent)]/15 text-[var(--color-accent)]"
      : status === "failed"
        ? "bg-[var(--color-danger)]/15 text-[var(--color-danger)]"
        : "bg-white/5 text-[var(--color-text-muted)]";
  return (
    <span className={`px-2 py-0.5 rounded text-[10px] uppercase tracking-widest ${tone}`}>
      {status}
    </span>
  );
}

function ProviderCard({
  provider,
  metrics,
}: {
  provider: ProviderId;
  metrics: RunDetailResponse["metrics"][ProviderId];
}) {
  const color = PROVIDER_COLORS[provider];
  const label = PROVIDER_LABELS[provider];
  return (
    <div className="dash-card p-5 flex flex-col gap-3 relative overflow-hidden">
      <span
        aria-hidden
        className="absolute -top-12 -right-12 h-32 w-32 rounded-full opacity-20 blur-2xl"
        style={{ background: color }}
      />
      <div className="flex items-center justify-between">
        <span className="text-xs uppercase tracking-[0.25em] text-[var(--color-text-muted)]">
          {label}
        </span>
        <span className="h-2 w-2 rounded-full" style={{ background: color }} />
      </div>
      <div className="font-display text-4xl tabular leading-none">
        {formatPercent(metrics?.hitRate)}
      </div>
      <div className="text-[11px] uppercase tracking-widest text-[var(--color-text-muted)]">
        {metrics ? `${metrics.hitCount} / ${metrics.totalQueries} hits` : "no data"}
      </div>
    </div>
  );
}

function collectProviders(details: Array<RunDetailResponse | undefined>): ProviderId[] {
  const seen = new Set<ProviderId>();
  for (const detail of details) {
    if (!detail) continue;
    for (const key of Object.keys(detail.metrics)) {
      seen.add(key as ProviderId);
    }
  }
  return Array.from(seen);
}

type TrendPoint = { label: string; runId: string } & Partial<Record<ProviderId, number>>;

function buildTrendData(
  details: Array<RunDetailResponse | undefined>,
  providers: ProviderId[],
): TrendPoint[] {
  const points: TrendPoint[] = [];
  for (const detail of details) {
    if (!detail) continue;
    const point: TrendPoint = {
      label: shortDate(detail.run.started_at),
      runId: detail.run.run_id,
    };
    for (const provider of providers) {
      const m = detail.metrics[provider];
      if (m) point[provider] = m.hitRate;
    }
    points.push(point);
  }
  return points;
}

function shortDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return d.toLocaleDateString(undefined, { month: "short", day: "2-digit" });
}
