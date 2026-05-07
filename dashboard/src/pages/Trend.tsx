import { useMemo, useState } from "react";
import { useQueries, useQuery } from "@tanstack/react-query";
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

type Metric = "hitRate" | "shareOfVoice" | "citationRate";

const METRIC_OPTIONS: Array<{ id: Metric; label: string }> = [
  { id: "hitRate", label: "Hit rate" },
  { id: "shareOfVoice", label: "Share of voice" },
  { id: "citationRate", label: "Citation rate" },
];

export function Trend() {
  const [metric, setMetric] = useState<Metric>("hitRate");
  const [limit, setLimit] = useState(20);

  const runsQuery = useQuery({ queryKey: ["runs"], queryFn: api.listRuns });
  const runs = runsQuery.data?.runs ?? [];
  const slice = useMemo(() => runs.slice(0, limit).slice().reverse(), [runs, limit]);

  const detailQueries = useQueries({
    queries: slice.map((run) => ({
      queryKey: ["run", run.run_id],
      queryFn: () => api.getRun(run.run_id),
    })),
  });

  if (runsQuery.isLoading) return <LoadingShimmer rows={3} />;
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
    return <StateMessage title="No runs yet" detail="Trend chart will appear after the first run." />;
  }

  const details = detailQueries.map((q) => q.data);
  const providers = collectProviders(details);
  const data = buildSeries(details, providers, metric);

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-end justify-between gap-6">
        <div>
          <div className="text-[10px] uppercase tracking-[0.4em] text-[var(--color-text-muted)] mb-2">
            time-series
          </div>
          <h1 className="font-display text-4xl">Trend</h1>
          <p className="text-sm text-[var(--color-text-muted)] mt-2">
            How each provider tracks your product across runs.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <fieldset className="flex bg-[var(--color-surface)] border border-[var(--color-border)] rounded-lg overflow-hidden">
            {METRIC_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setMetric(opt.id)}
                className={[
                  "px-4 py-2 text-xs uppercase tracking-[0.2em] transition-colors",
                  metric === opt.id
                    ? "bg-[var(--color-accent)]/10 text-[var(--color-accent)]"
                    : "text-[var(--color-text-muted)] hover:text-[var(--color-text)]",
                ].join(" ")}
              >
                {opt.label}
              </button>
            ))}
          </fieldset>
          <label className="flex items-center gap-2 text-xs uppercase tracking-[0.2em] text-[var(--color-text-muted)]">
            window
            <select
              value={limit}
              onChange={(e) => setLimit(Number(e.target.value))}
              className="bg-[var(--color-surface)] border border-[var(--color-border)] rounded px-2 py-1 text-[var(--color-text)]"
            >
              {[5, 10, 20, 50].map((n) => (
                <option key={n} value={n}>
                  last {n}
                </option>
              ))}
            </select>
          </label>
        </div>
      </header>

      <div className="dash-card p-6">
        <div className="h-[480px]">
          {data.length === 0 ? (
            <div className="flex h-full items-center justify-center text-sm text-[var(--color-text-muted)]">
              Aggregating…
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={data} margin={{ top: 10, right: 24, bottom: 0, left: 0 }}>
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

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
        {slice.map((run) => (
          <div key={run.run_id} className="dash-card px-4 py-3 tabular">
            <div className="flex items-center justify-between">
              <span className="text-[var(--color-text)]">{shortRunId(run.run_id)}</span>
              <span className="text-[var(--color-text-muted)]">{formatDate(run.started_at)}</span>
            </div>
            <div className="text-[10px] uppercase tracking-widest text-[var(--color-text-muted)] mt-1">
              {run.product_name ?? "—"} · {run.mode}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function collectProviders(details: Array<RunDetailResponse | undefined>): ProviderId[] {
  const seen = new Set<ProviderId>();
  for (const detail of details) {
    if (!detail) continue;
    for (const key of Object.keys(detail.metrics)) seen.add(key as ProviderId);
  }
  return Array.from(seen);
}

type Point = { label: string; runId: string } & Partial<Record<ProviderId, number>>;

function buildSeries(
  details: Array<RunDetailResponse | undefined>,
  providers: ProviderId[],
  metric: Metric,
): Point[] {
  const points: Point[] = [];
  for (const detail of details) {
    if (!detail) continue;
    const point: Point = {
      label: shortDate(detail.run.started_at),
      runId: detail.run.run_id,
    };
    for (const provider of providers) {
      const m = detail.metrics[provider];
      if (m) point[provider] = m[metric];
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
