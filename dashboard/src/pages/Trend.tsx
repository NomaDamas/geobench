import { useQueries, useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  Card,
  EmptyState,
  LoadingPage,
  ModeBadge,
  SectionHeader,
  StatusBadge,
} from "../components/ui";
import { overallMetrics } from "../lib/aggregate";
import { api } from "../lib/api";
import {
  formatDate,
  formatPercent,
  formatUsd,
  shortRunId,
} from "../lib/format";
import type { ProviderId, RunDetailResponse } from "../lib/types";
import { TrendChart } from "./Overview";

const TREND_LIMIT = 24;

type MetricKey = "hitRate" | "mrr" | "mentionShareOfVoice" | "citationRate";

const METRIC_TABS: Array<{
  key: MetricKey;
  label: string;
  description: string;
}> = [
  {
    key: "hitRate",
    label: "Hit rate",
    description: "Fraction of queries where the target brand was mentioned.",
  },
  {
    key: "mrr",
    label: "MRR",
    description:
      "Mean reciprocal rank of semantic endorsement — higher means recommended earlier and more decisively.",
  },
  {
    key: "mentionShareOfVoice",
    label: "Share of voice",
    description:
      "Target mentions / (target + competitor mentions). Requires a competitors list in the product spec.",
  },
  {
    key: "citationRate",
    label: "Citation rate",
    description:
      "Fraction of queries where a target domain was cited as a source.",
  },
];

export function Trend() {
  const runsQuery = useQuery({ queryKey: ["runs"], queryFn: api.listRuns });
  const runs = runsQuery.data?.runs ?? [];
  const products = useMemo(
    () => [
      ...new Set(runs.map((run) => run.product_name ?? "(untitled)")),
    ],
    [runs],
  );
  const [product, setProduct] = useState<string>("");
  // mixing products in one trend is methodologically invalid — pin to one
  const effectiveProduct = product || products[0] || "(untitled)";
  const recentRuns = useMemo(
    () =>
      runs
        .filter((run) => (run.product_name ?? "(untitled)") === effectiveProduct)
        .slice(0, TREND_LIMIT)
        .slice()
        .reverse(),
    [runs, effectiveProduct],
  );
  const detailQueries = useQueries({
    queries: recentRuns.map((run) => ({
      queryKey: ["run", run.run_id],
      queryFn: () => api.getRun(run.run_id),
      enabled: recentRuns.length > 0,
    })),
  });
  const [metric, setMetric] = useState<MetricKey>("hitRate");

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
  if (runs.length < 2) {
    return (
      <EmptyState
        title="Not enough runs"
        detail="Trends need at least two indexed runs. Run more benchmarks over time to see movement."
      />
    );
  }

  const details = detailQueries.map((q) => q.data);
  const providers = collectProviders(details);
  const activeTab = METRIC_TABS.find((t) => t.key === metric);

  return (
    <div className="fade-up space-y-9">
      <section>
        <h1 className="text-gradient text-[24px] font-semibold tracking-tight">
          Trends
        </h1>
        <p className="mt-1 text-[13px] text-[var(--color-text-muted)]">
          Visibility movement across the last {recentRuns.length} runs of one
          product, per provider.
        </p>
      </section>

      <section className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={effectiveProduct}
            onChange={(e) => setProduct(e.target.value)}
            className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-2.5 py-1.5 text-[12.5px] outline-none transition-colors focus:border-[var(--color-border-strong)]"
          >
            {products.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
          <span className="mx-1 h-4 w-px bg-[var(--color-border)]" />
          {METRIC_TABS.map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setMetric(tab.key)}
              className={`rounded-lg border px-3 py-1.5 text-[12.5px] font-medium transition-colors ${
                metric === tab.key
                  ? "border-[var(--color-border-strong)] bg-[var(--color-surface-2)] text-[var(--color-text)]"
                  : "border-[var(--color-border)] text-[var(--color-text-muted)] hover:text-[var(--color-text)]"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
        <Card className="p-5">
          <p className="mb-4 text-[12.5px] text-[var(--color-text-muted)]">
            {activeTab?.description}
          </p>
          <TrendChart
            details={details}
            providers={providers}
            metric={metric}
            height={380}
          />
        </Card>
      </section>

      <section className="space-y-4">
        <SectionHeader title="Runs in this window" subtitle="Newest first" />
        <Card className="overflow-x-auto">
          <table className="w-full min-w-[820px] text-[13px]">
            <thead>
              <tr className="border-b border-[var(--color-border)] text-left text-[11.5px] font-medium text-[var(--color-text-muted)]">
                <th className="px-4 py-2.5 font-medium">Run</th>
                <th className="px-4 py-2.5 font-medium">Started</th>
                <th className="px-4 py-2.5 font-medium">Mode · Status</th>
                <th className="px-4 py-2.5 text-right font-medium">Hit rate</th>
                <th className="px-4 py-2.5 text-right font-medium">MRR</th>
                <th className="px-4 py-2.5 text-right font-medium">SoV</th>
                <th className="px-4 py-2.5 text-right font-medium">Cost</th>
              </tr>
            </thead>
            <tbody>
              {recentRuns
                .slice()
                .reverse()
                .map((run) => {
                  const detail = details.find(
                    (d) => d?.run.run_id === run.run_id,
                  );
                  const overall = detail
                    ? overallMetrics(detail.metrics)
                    : null;
                  return (
                    <tr
                      key={run.run_id}
                      className="border-b border-[var(--color-border)] transition-colors last:border-b-0 hover:bg-[var(--color-surface-2)]"
                    >
                      <td className="px-4 py-3">
                        <Link
                          to={`/run/${encodeURIComponent(run.run_id)}`}
                          className="font-medium hover:underline"
                        >
                          {run.product_name ?? "Untitled"}
                        </Link>
                        <div className="font-mono text-[11px] text-[var(--color-text-muted)]">
                          {shortRunId(run.run_id)}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-[var(--color-text-secondary)]">
                        {formatDate(run.started_at)}
                      </td>
                      <td className="px-4 py-3">
                        <span className="flex items-center gap-1.5">
                          <ModeBadge mode={run.mode} />
                          <StatusBadge status={run.status} />
                        </span>
                      </td>
                      <td className="tabular px-4 py-3 text-right">
                        {formatPercent(overall?.hitRate)}
                      </td>
                      <td className="tabular px-4 py-3 text-right">
                        {formatPercent(overall?.mrr)}
                      </td>
                      <td className="tabular px-4 py-3 text-right">
                        {formatPercent(overall?.mentionShareOfVoice)}
                      </td>
                      <td className="tabular px-4 py-3 text-right text-[var(--color-text-secondary)]">
                        {formatUsd(run.total_cost_usd)}
                      </td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </Card>
      </section>
    </div>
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
