import { useQuery } from "@tanstack/react-query";
import { ArrowLeftRight } from "lucide-react";
import { useMemo, useState } from "react";
import {
  Card,
  DeltaChip,
  EmptyState,
  LoadingPage,
  ProviderDot,
  SectionHeader,
} from "../components/ui";
import { api } from "../lib/api";
import {
  formatDelta,
  formatPercent,
  formatShortDate,
  shortRunId,
} from "../lib/format";
import {
  type AggregatedMetrics,
  PROVIDER_COLORS,
  PROVIDER_LABELS,
  type ProviderId,
} from "../lib/types";

type MetricRow = {
  label: string;
  pick: (m: AggregatedMetrics) => number | null;
  goodWhenUp?: boolean;
};

const METRIC_ROWS: MetricRow[] = [
  { label: "Hit rate", pick: (m) => m.hitRate },
  { label: "MRR", pick: (m) => m.mrr },
  { label: "Share of voice", pick: (m) => m.mentionShareOfVoice },
  { label: "Citation rate", pick: (m) => m.citationRate },
  { label: "Citation share", pick: (m) => m.citationShare },
  {
    label: "Positive sentiment",
    pick: (m) => m.sentimentDistribution.positive,
  },
  { label: "Error rate", pick: (m) => m.errorRate, goodWhenUp: false },
];

export function Compare() {
  const runsQuery = useQuery({ queryKey: ["runs"], queryFn: api.listRuns });
  const runs = runsQuery.data?.runs ?? [];

  const [run1, setRun1] = useState<string>("");
  const [run2, setRun2] = useState<string>("");

  const effectiveRun1 = run1 || runs[1]?.run_id || "";
  const effectiveRun2 = run2 || runs[0]?.run_id || "";

  const compareQuery = useQuery({
    queryKey: ["compare", effectiveRun1, effectiveRun2],
    queryFn: () => api.compare(effectiveRun1, effectiveRun2),
    enabled:
      effectiveRun1.length > 0 &&
      effectiveRun2.length > 0 &&
      effectiveRun1 !== effectiveRun2,
  });

  const providers = useMemo(() => {
    if (!compareQuery.data) return [] as ProviderId[];
    return Object.keys(compareQuery.data.comparison) as ProviderId[];
  }, [compareQuery.data]);

  if (runsQuery.isLoading) return <LoadingPage />;
  if (runs.length < 2) {
    return (
      <EmptyState
        title="Need two runs to compare"
        detail="Run at least two benchmarks, then come back to diff them."
      />
    );
  }

  const runOption = (runId: string): string => {
    const run = runs.find((r) => r.run_id === runId);
    if (!run) return runId;
    return `${formatShortDate(run.started_at)} · ${run.product_name ?? shortRunId(runId)}`;
  };

  return (
    <div className="fade-up space-y-9">
      <section>
        <h1 className="text-gradient text-[24px] font-semibold tracking-tight">
          Compare runs
        </h1>
        <p className="mt-1 text-[13px] text-[var(--color-text-muted)]">
          Per-provider metric deltas between two runs. Deltas are only
          meaningful when both runs used the same query set.
        </p>
      </section>

      <section className="flex flex-wrap items-center gap-2.5">
        <RunSelect
          label="Baseline"
          value={effectiveRun1}
          onChange={setRun1}
          runs={runs.map((r) => r.run_id)}
          format={runOption}
        />
        <button
          type="button"
          onClick={() => {
            setRun1(effectiveRun2);
            setRun2(effectiveRun1);
          }}
          className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-2 text-[var(--color-text-secondary)] transition-colors hover:text-[var(--color-text)]"
          title="Swap runs"
        >
          <ArrowLeftRight size={14} />
        </button>
        <RunSelect
          label="Candidate"
          value={effectiveRun2}
          onChange={setRun2}
          runs={runs.map((r) => r.run_id)}
          format={runOption}
        />
      </section>

      {effectiveRun1 === effectiveRun2 ? (
        <EmptyState title="Pick two different runs" />
      ) : compareQuery.isLoading ? (
        <LoadingPage />
      ) : compareQuery.isError ? (
        <EmptyState
          tone="danger"
          title="Comparison failed"
          detail={String((compareQuery.error as Error).message)}
        />
      ) : compareQuery.data ? (
        <section className="space-y-4">
          <SectionHeader
            title="Metric deltas"
            subtitle={`${shortRunId(effectiveRun1)} → ${shortRunId(effectiveRun2)}`}
          />
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            {providers.map((provider) => {
              const entry = compareQuery.data.comparison[provider];
              return (
                <Card key={provider} className="p-5">
                  <div className="mb-4 flex items-center gap-2 text-[13.5px] font-semibold">
                    <ProviderDot color={PROVIDER_COLORS[provider]} />
                    {PROVIDER_LABELS[provider]}
                  </div>
                  <table className="w-full text-[13px]">
                    <thead>
                      <tr className="text-left text-[11px] font-medium text-[var(--color-text-muted)]">
                        <th className="pb-2 font-medium">Metric</th>
                        <th className="pb-2 text-right font-medium">
                          Baseline
                        </th>
                        <th className="pb-2 text-right font-medium">
                          Candidate
                        </th>
                        <th className="pb-2 text-right font-medium">Δ</th>
                      </tr>
                    </thead>
                    <tbody>
                      {METRIC_ROWS.map((row) => {
                        const left = row.pick(entry.runId1);
                        const right = row.pick(entry.runId2);
                        const delta =
                          left === null || right === null ? null : right - left;
                        return (
                          <tr
                            key={row.label}
                            className="border-t border-[var(--color-border)]"
                          >
                            <td className="py-2 text-[var(--color-text-secondary)]">
                              {row.label}
                            </td>
                            <td className="tabular py-2 text-right">
                              {formatPercent(left)}
                            </td>
                            <td className="tabular py-2 text-right">
                              {formatPercent(right)}
                            </td>
                            <td className="py-2 text-right">
                              <DeltaChip
                                value={delta}
                                format={formatDelta}
                                goodWhenUp={row.goodWhenUp ?? true}
                              />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </Card>
              );
            })}
          </div>
        </section>
      ) : null}
    </div>
  );
}

function RunSelect({
  label,
  value,
  onChange,
  runs,
  format,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  runs: string[];
  format: (runId: string) => string;
}) {
  return (
    <label className="flex items-center gap-2 text-[12.5px] text-[var(--color-text-muted)]">
      {label}
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="max-w-[320px] rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-2.5 py-1.5 text-[12.5px] text-[var(--color-text)] outline-none transition-colors focus:border-[var(--color-border-strong)]"
      >
        {runs.map((runId) => (
          <option key={runId} value={runId}>
            {format(runId)}
          </option>
        ))}
      </select>
    </label>
  );
}
