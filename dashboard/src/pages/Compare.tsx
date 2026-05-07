import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";

import { api } from "../lib/api";
import {
  PROVIDER_COLORS,
  PROVIDER_LABELS,
  type AggregatedMetrics,
  type ProviderId,
  type RunRow,
} from "../lib/types";
import { formatDate, formatDelta, formatPercent, shortRunId } from "../lib/format";
import { LoadingShimmer, StateMessage } from "../components/StateMessage";

export function Compare() {
  const runsQuery = useQuery({ queryKey: ["runs"], queryFn: api.listRuns });
  const runs = runsQuery.data?.runs ?? [];
  const [searchParams, setSearchParams] = useSearchParams();
  const [run1, setRun1] = useState<string>(searchParams.get("run1") ?? "");
  const [run2, setRun2] = useState<string>(searchParams.get("run2") ?? "");

  useEffect(() => {
    if (!run1 && runs[1]) setRun1(runs[1].run_id);
    if (!run2 && runs[0]) setRun2(runs[0].run_id);
  }, [runs, run1, run2]);

  useEffect(() => {
    const next = new URLSearchParams();
    if (run1) next.set("run1", run1);
    if (run2) next.set("run2", run2);
    setSearchParams(next, { replace: true });
  }, [run1, run2, setSearchParams]);

  const compareQuery = useQuery({
    queryKey: ["compare", run1, run2],
    queryFn: () => api.compare(run1, run2),
    enabled: Boolean(run1 && run2),
  });

  if (runsQuery.isLoading) return <LoadingShimmer rows={3} />;
  if (runs.length < 2) {
    return (
      <StateMessage
        title="Need at least two runs"
        detail="Comparison requires two saved runs in the database."
      />
    );
  }

  return (
    <div className="space-y-8">
      <header>
        <div className="text-[10px] uppercase tracking-[0.4em] text-[var(--color-text-muted)] mb-2">
          comparison
        </div>
        <h1 className="font-display text-4xl">Run vs run</h1>
        <p className="text-sm text-[var(--color-text-muted)] mt-2">
          Side-by-side metrics with deltas. Pick a baseline and a target run.
        </p>
      </header>

      <section className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <RunPicker
          label="baseline"
          tone="cool"
          runs={runs}
          value={run1}
          onChange={setRun1}
          summary={compareQuery.data?.run1}
        />
        <RunPicker
          label="target"
          tone="accent"
          runs={runs}
          value={run2}
          onChange={setRun2}
          summary={compareQuery.data?.run2}
        />
      </section>

      {!run1 || !run2 ? (
        <StateMessage title="Select two runs to compare" />
      ) : compareQuery.isLoading ? (
        <LoadingShimmer rows={3} />
      ) : compareQuery.isError ? (
        <StateMessage
          tone="danger"
          title="Comparison failed"
          detail={String((compareQuery.error as Error).message)}
        />
      ) : compareQuery.data ? (
        <CompareTable comparison={compareQuery.data.comparison} />
      ) : null}
    </div>
  );
}

function RunPicker({
  label,
  tone,
  runs,
  value,
  onChange,
  summary,
}: {
  label: string;
  tone: "accent" | "cool";
  runs: RunRow[];
  value: string;
  onChange: (next: string) => void;
  summary?: RunRow;
}) {
  const accent = tone === "accent" ? "var(--color-accent)" : "var(--color-accent-cool)";
  return (
    <div className="dash-card p-5" style={{ borderColor: accent }}>
      <div
        className="text-[10px] uppercase tracking-[0.4em] mb-3"
        style={{ color: accent }}
      >
        {label}
      </div>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full bg-[var(--color-surface)] border border-[var(--color-border)] rounded px-3 py-2 text-sm"
      >
        <option value="">— select a run —</option>
        {runs.map((run) => (
          <option key={run.run_id} value={run.run_id}>
            {(run.product_name ?? "untitled") + " · " + shortRunId(run.run_id) + " · " + formatDate(run.started_at)}
          </option>
        ))}
      </select>
      {summary && (
        <div className="mt-4 text-xs text-[var(--color-text-muted)] tabular space-y-1">
          <div className="flex justify-between">
            <span>started</span>
            <span>{formatDate(summary.started_at)}</span>
          </div>
          <div className="flex justify-between">
            <span>mode</span>
            <span className="uppercase tracking-widest">{summary.mode}</span>
          </div>
          <div className="flex justify-between">
            <span>cost</span>
            <span>${summary.total_cost_usd.toFixed(4)}</span>
          </div>
        </div>
      )}
    </div>
  );
}

type ScalarMetricKey = {
  [K in keyof AggregatedMetrics]: AggregatedMetrics[K] extends number ? K : never;
}[keyof AggregatedMetrics];

const METRIC_ROWS: Array<{ key: ScalarMetricKey; label: string; format: "percent" | "number" }> = [
  { key: "hitRate", label: "Hit rate", format: "percent" },
  { key: "mrr", label: "MRR", format: "number" },
  { key: "shareOfVoice", label: "Share of voice", format: "percent" },
  { key: "citationRate", label: "Citation rate", format: "percent" },
  { key: "rankedHitRate", label: "Ranked hit rate", format: "percent" },
  { key: "judgedHitRate", label: "Judged hit rate", format: "percent" },
  { key: "judgeInvalidRate", label: "Judge invalid rate", format: "percent" },
  { key: "unknownIntentRate", label: "Unknown intent rate", format: "percent" },
  { key: "deterministicAgreementRate", label: "Deterministic agreement", format: "percent" },
  { key: "totalQueries", label: "Total queries", format: "number" },
  { key: "hitCount", label: "Hits", format: "number" },
];

function CompareTable({
  comparison,
}: {
  comparison: Record<
    ProviderId,
    {
      delta: AggregatedMetrics;
      runId1: AggregatedMetrics;
      runId2: AggregatedMetrics;
    }
  >;
}) {
  const providers = Object.keys(comparison) as ProviderId[];
  if (providers.length === 0) {
    return <StateMessage title="No overlapping providers between these runs" />;
  }
  return (
    <div className="space-y-6">
      {providers.map((provider) => {
        const entry = comparison[provider];
        return (
          <div key={provider} className="dash-card overflow-hidden">
            <header
              className="flex items-center justify-between px-5 py-4 border-b border-[var(--color-border)]"
              style={{ borderLeftColor: PROVIDER_COLORS[provider], borderLeftWidth: 3 }}
            >
              <div className="flex items-center gap-3">
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ background: PROVIDER_COLORS[provider] }}
                />
                <span className="font-display text-xl">{PROVIDER_LABELS[provider]}</span>
              </div>
              <DeltaPill value={entry.delta.hitRate} kind="percent" />
            </header>
            <table className="w-full text-sm tabular">
              <thead>
                <tr className="text-[10px] uppercase tracking-[0.3em] text-[var(--color-text-muted)]">
                  <th className="text-left px-5 py-3">Metric</th>
                  <th className="text-right px-5 py-3">Baseline</th>
                  <th className="text-right px-5 py-3">Target</th>
                  <th className="text-right px-5 py-3">Δ</th>
                </tr>
              </thead>
              <tbody>
                {METRIC_ROWS.map((m) => (
                  <tr key={m.key} className="border-t border-[var(--color-border)]">
                    <td className="px-5 py-3 text-[var(--color-text-muted)]">{m.label}</td>
                    <td className="px-5 py-3 text-right">
                      {fmt(entry.runId1[m.key], m.format)}
                    </td>
                    <td className="px-5 py-3 text-right">
                      {fmt(entry.runId2[m.key], m.format)}
                    </td>
                    <td className="px-5 py-3 text-right">
                      <DeltaPill value={entry.delta[m.key]} kind={m.format} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      })}
    </div>
  );
}

function fmt(value: number | null | undefined, kind: "percent" | "number"): string {
  if (value === null || value === undefined) return "—";
  if (kind === "percent") return formatPercent(value);
  if (Number.isInteger(value)) return value.toString();
  return value.toFixed(2);
}

function DeltaPill({
  value,
  kind,
}: {
  value: number | null | undefined;
  kind: "percent" | "number";
}) {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return <span className="text-[var(--color-text-muted)]">—</span>;
  }
  const positive = value > 0;
  const negative = value < 0;
  const color = positive
    ? "var(--color-accent)"
    : negative
      ? "var(--color-danger)"
      : "var(--color-text-muted)";
  const arrow = positive ? "↑" : negative ? "↓" : "·";
  const label =
    kind === "percent"
      ? formatDelta(value)
      : `${positive ? "+" : ""}${value.toFixed(2)}`;
  return (
    <span
      className="inline-flex items-center gap-1 text-xs uppercase tracking-widest tabular"
      style={{ color }}
    >
      <span aria-hidden>{arrow}</span>
      {label}
    </span>
  );
}
