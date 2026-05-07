import { useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";

import { api } from "../lib/api";
import {
  INTENT_COLORS,
  PROVIDER_COLORS,
  PROVIDER_LABELS,
  type AnswerIntent,
  type ProviderId,
  type QueryResultRow,
} from "../lib/types";
import { formatDate, formatNumber, formatPercent, shortRunId } from "../lib/format";
import { LoadingShimmer, StateMessage } from "../components/StateMessage";

const ALL = "__all__" as const;

export function RunDetail() {
  const { runId = "" } = useParams<{ runId: string }>();
  const [providerFilter, setProviderFilter] = useState<ProviderId | typeof ALL>(ALL);
  const [hitFilter, setHitFilter] = useState<"all" | "hit" | "miss">("all");
  const [search, setSearch] = useState("");

  const summary = useQuery({
    queryKey: ["run", runId],
    queryFn: () => api.getRun(runId),
    enabled: Boolean(runId),
  });

  const queries = useQuery({
    queryKey: ["run-queries", runId],
    queryFn: () => api.getRunQueries(runId),
    enabled: Boolean(runId),
  });

  const rows = queries.data?.queries ?? [];
  const providers = useMemo(() => {
    const set = new Set<ProviderId>();
    for (const r of rows) set.add(r.provider);
    return Array.from(set);
  }, [rows]);

  const filtered = useMemo(() => {
    return rows.filter((r) => {
      if (providerFilter !== ALL && r.provider !== providerFilter) return false;
      if (hitFilter === "hit" && !isHit(r)) return false;
      if (hitFilter === "miss" && isHit(r)) return false;
      if (search) {
        const needle = search.toLowerCase();
        const haystack = `${r.query_text ?? ""} ${r.query_id}`.toLowerCase();
        if (!haystack.includes(needle)) return false;
      }
      return true;
    });
  }, [rows, providerFilter, hitFilter, search]);

  if (summary.isLoading || queries.isLoading) return <LoadingShimmer rows={4} />;
  if (summary.isError) {
    return (
      <StateMessage
        tone="danger"
        title="Run not found"
        detail={String((summary.error as Error).message)}
      />
    );
  }

  const detail = summary.data;
  if (!detail) return <StateMessage tone="danger" title="Run not found" />;

  return (
    <div className="space-y-8">
      <div>
        <Link
          to="/"
          className="text-[10px] uppercase tracking-[0.4em] text-[var(--color-text-muted)] hover:text-[var(--color-accent)]"
        >
          ← overview
        </Link>
      </div>

      <header className="flex flex-wrap items-end justify-between gap-6 border-b border-[var(--color-border)] pb-6">
        <div>
          <div className="text-[10px] uppercase tracking-[0.4em] text-[var(--color-text-muted)] mb-2">
            run · {detail.run.mode}
          </div>
          <h1 className="font-display text-4xl">
            {detail.run.product_name ?? "Untitled run"}
          </h1>
          <div className="mt-2 text-sm text-[var(--color-text-muted)] tabular">
            {shortRunId(detail.run.run_id)} · {formatDate(detail.run.started_at)} ·{" "}
            <span className="uppercase tracking-widest">{detail.run.status}</span>
          </div>
        </div>
        <div className="text-right">
          <div className="text-[10px] uppercase tracking-[0.3em] text-[var(--color-text-muted)]">
            total cost
          </div>
          <div className="font-display text-3xl tabular">${detail.run.total_cost_usd.toFixed(4)}</div>
        </div>
      </header>

      <section className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-4">
        {Object.entries(detail.metrics).map(([providerId, metrics]) => {
          const provider = providerId as ProviderId;
          const color = PROVIDER_COLORS[provider];
          return (
            <div key={provider} className="dash-card p-5 relative overflow-hidden">
              <span
                aria-hidden
                className="absolute -top-12 -right-12 h-32 w-32 rounded-full opacity-15 blur-2xl"
                style={{ background: color }}
              />
              <div className="text-xs uppercase tracking-[0.25em] text-[var(--color-text-muted)] flex items-center gap-2">
                <span className="h-2 w-2 rounded-full" style={{ background: color }} />
                {PROVIDER_LABELS[provider]}
              </div>
              <div className="font-display text-3xl tabular mt-3 leading-none">
                {formatPercent(metrics.hitRate)}
              </div>
              <dl className="text-xs text-[var(--color-text-muted)] mt-3 space-y-1 tabular">
                <div className="flex justify-between">
                  <dt>MRR</dt>
                  <dd className="text-[var(--color-text)]">{metrics.mrr.toFixed(3)}</dd>
                </div>
                <div className="flex justify-between">
                  <dt>SoV</dt>
                  <dd>{formatPercent(metrics.shareOfVoice)}</dd>
                </div>
                <div className="flex justify-between">
                  <dt>citations</dt>
                  <dd>{formatPercent(metrics.citationRate)}</dd>
                </div>
              </dl>
              <div className="mt-3 pt-3 border-t border-[var(--color-border)] space-y-2">
                <div className="flex flex-wrap gap-1.5">
                  <span
                    className="px-1.5 py-0.5 rounded text-[9px] uppercase tracking-widest bg-white/5 text-[var(--color-text-muted)] tabular"
                    title="Ranked Hit Rate — fraction of queries with a parseable rank"
                  >
                    ranked HR {(metrics.rankedHitRate * 100).toFixed(1)}%
                  </span>
                  <span
                    className="px-1.5 py-0.5 rounded text-[9px] uppercase tracking-widest bg-white/5 text-[var(--color-text-muted)] tabular"
                    title="Judged Hit Rate — fraction of queries with a valid judge-assigned rank"
                  >
                    judged HR {(metrics.judgedHitRate * 100).toFixed(1)}%
                  </span>
                  <span
                    className="px-1.5 py-0.5 rounded text-[9px] uppercase tracking-widest bg-white/5 text-[var(--color-text-muted)] tabular"
                    title="Judge Invalid Rate — fraction of judge calls that failed validation"
                  >
                    judge invalid {(metrics.judgeInvalidRate * 100).toFixed(1)}%
                  </span>
                  <span
                    className="px-1.5 py-0.5 rounded text-[9px] uppercase tracking-widest bg-white/5 text-[var(--color-text-muted)] tabular"
                    title="Unknown Intent Rate — fraction of responses where the judge could not classify intent"
                  >
                    unknown intent {(metrics.unknownIntentRate * 100).toFixed(1)}%
                  </span>
                  {metrics.deterministicAgreementRate > 0 ? (
                    <span
                      className="px-1.5 py-0.5 rounded text-[9px] uppercase tracking-widest bg-white/5 text-[var(--color-text-muted)] tabular"
                      title="Deterministic Agreement Rate — fraction of responses where the audit-only deterministic parser agrees with the judge rank"
                    >
                      det agree {(metrics.deterministicAgreementRate * 100).toFixed(1)}%
                    </span>
                  ) : null}
                </div>
                <IntentDistributionBar distribution={metrics.intentDistribution} />
              </div>
            </div>
          );
        })}
      </section>

      <section className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--color-border)] pb-3">
          <div>
            <h2 className="font-display text-2xl">Queries</h2>
            <div className="text-xs text-[var(--color-text-muted)] tabular">
              {filtered.length} of {rows.length} rows
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="search query…"
              className="bg-[var(--color-surface)] border border-[var(--color-border)] rounded px-3 py-2 text-sm w-56 focus:outline-none focus:border-[var(--color-accent)]"
            />
            <select
              value={providerFilter}
              onChange={(e) => setProviderFilter(e.target.value as ProviderId | typeof ALL)}
              className="bg-[var(--color-surface)] border border-[var(--color-border)] rounded px-3 py-2 text-sm"
            >
              <option value={ALL}>All providers</option>
              {providers.map((p) => (
                <option key={p} value={p}>
                  {PROVIDER_LABELS[p]}
                </option>
              ))}
            </select>
            <fieldset className="flex border border-[var(--color-border)] rounded overflow-hidden">
              {(["all", "hit", "miss"] as const).map((opt) => (
                <button
                  type="button"
                  key={opt}
                  onClick={() => setHitFilter(opt)}
                  className={[
                    "px-3 py-2 text-xs uppercase tracking-[0.2em]",
                    hitFilter === opt
                      ? "bg-[var(--color-accent)]/10 text-[var(--color-accent)]"
                      : "text-[var(--color-text-muted)] hover:text-[var(--color-text)]",
                  ].join(" ")}
                >
                  {opt}
                </button>
              ))}
            </fieldset>
          </div>
        </div>

        <div className="dash-card overflow-x-auto">
          <table className="w-full text-sm tabular min-w-[1100px]">
            <thead>
              <tr className="text-[10px] uppercase tracking-[0.3em] text-[var(--color-text-muted)] border-b border-[var(--color-border)]">
                <th className="text-left px-4 py-3">Query</th>
                <th className="text-left px-4 py-3">Provider</th>
                <th className="text-left px-4 py-3">Hit</th>
                <th className="text-right px-4 py-3">Mention</th>
                <th className="text-right px-4 py-3">Fuzzy</th>
                <th className="text-right px-4 py-3">Embedding</th>
                <th className="text-right px-4 py-3">Judge</th>
                <th className="text-right px-4 py-3">Citations</th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={8} className="text-center py-12 text-[var(--color-text-muted)]">
                    No queries match the current filters.
                  </td>
                </tr>
              ) : (
                filtered.map((row) => (
                  <tr
                    key={`${row.query_id}:${row.provider}`}
                    className="border-t border-[var(--color-border)] hover:bg-white/3"
                  >
                    <td className="px-4 py-3 max-w-[420px]">
                      <div className="line-clamp-2">{row.query_text ?? row.query_id}</div>
                      <div className="text-[10px] uppercase tracking-widest text-[var(--color-text-muted)] mt-1">
                        {row.query_id}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <span className="inline-flex items-center gap-2">
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{ background: PROVIDER_COLORS[row.provider] }}
                        />
                        {PROVIDER_LABELS[row.provider]}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <HitBadge row={row} />
                        <IntentBadge intent={row.answer_intent} />
                        <DeterministicAuditChip row={row} />
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right">{formatNumber(row.mention_score)}</td>
                    <td className="px-4 py-3 text-right">{formatNumber(row.fuzzy_score)}</td>
                    <td className="px-4 py-3 text-right">{formatNumber(row.embedding_score)}</td>
                    <td className="px-4 py-3 text-right">{formatNumber(row.judge_score)}</td>
                    <td className="px-4 py-3 text-right">{row.citation_count}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

function isHit(row: QueryResultRow): boolean {
  return row.hit_status === "hit" || row.hit_status === "true" || row.hit_status === "1";
}

function HitBadge({ row }: { row: QueryResultRow }) {
  if (isHit(row)) {
    const rank = row.recommendation_rank;
    const showRank = rank !== null && rank !== undefined && rank > 0;
    return (
      <span className="px-2 py-0.5 rounded text-[10px] uppercase tracking-widest bg-[var(--color-accent)]/15 text-[var(--color-accent)]">
        hit
        {showRank ? ` · rank ${rank}` : ""}
      </span>
    );
  }
  return (
    <span className="px-2 py-0.5 rounded text-[10px] uppercase tracking-widest bg-white/5 text-[var(--color-text-muted)]">
      miss
    </span>
  );
}

function IntentBadge({ intent }: { intent: AnswerIntent | null }) {
  if (intent === null) return null;
  const c = INTENT_COLORS[intent];
  return (
    <span
      className={`inline-flex items-center px-1.5 py-0.5 text-[10px] rounded border tabular ${c.bg} ${c.text} ${c.border}`}
      title={`Answer intent: ${intent}`}
    >
      {c.label}
    </span>
  );
}

function DeterministicAuditChip({ row }: { row: QueryResultRow }) {
  const { deterministic_rank, deterministic_agrees_with_judge } = row;
  if (deterministic_rank === null && deterministic_agrees_with_judge === null) {
    return null;
  }
  const agreesGlyph =
    deterministic_agrees_with_judge === true
      ? "✓"
      : deterministic_agrees_with_judge === false
        ? "✗"
        : "—";
  const detRankLabel =
    deterministic_rank !== null ? `det ${deterministic_rank}` : "det —";
  return (
    <span
      className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[9px] rounded bg-white/5 text-[var(--color-text-muted)] tabular"
      title={`Deterministic audit — rank: ${
        deterministic_rank ?? "—"
      }, agrees with judge: ${
        deterministic_agrees_with_judge === null
          ? "n/a"
          : deterministic_agrees_with_judge
            ? "yes"
            : "no"
      }`}
    >
      <span>{detRankLabel}</span>
      <span aria-hidden>·</span>
      <span>{agreesGlyph}</span>
    </span>
  );
}

function IntentDistributionBar({
  distribution,
}: {
  distribution: {
    recommendation: number;
    comparison: number;
    neutral_info: number;
    unknown: number;
  };
}) {
  const total =
    distribution.recommendation +
    distribution.comparison +
    distribution.neutral_info +
    distribution.unknown;
  if (total <= 0) return null;
  const segments: Array<{ key: AnswerIntent; value: number }> = [
    { key: "recommendation", value: distribution.recommendation },
    { key: "comparison", value: distribution.comparison },
    { key: "neutral_info", value: distribution.neutral_info },
    { key: "unknown", value: distribution.unknown },
  ];
  return (
    <div className="space-y-1">
      <div
        className="flex h-1 w-full overflow-hidden rounded bg-white/5"
        role="img"
        aria-label="Answer intent distribution"
      >
        {segments.map(({ key, value }) => {
          if (value <= 0) return null;
          const pct = (value / total) * 100;
          const c = INTENT_COLORS[key];
          return (
            <span
              key={key}
              className={c.bg.replace("/15", "/60")}
              style={{ width: `${pct}%` }}
              title={`${key}: ${(value * 100).toFixed(1)}%`}
            />
          );
        })}
      </div>
      <div className="flex flex-wrap gap-x-2 gap-y-0.5 text-[9px] uppercase tracking-widest text-[var(--color-text-muted)] tabular">
        {segments.map(({ key, value }) => (
          <span key={key} className="inline-flex items-center gap-1">
            <span className={`h-1.5 w-1.5 rounded-full ${INTENT_COLORS[key].bg.replace("/15", "/60")}`} />
            {INTENT_COLORS[key].label} {(value * 100).toFixed(0)}%
          </span>
        ))}
      </div>
    </div>
  );
}
