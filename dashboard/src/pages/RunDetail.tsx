import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, ChevronDown, ChevronRight } from "lucide-react";
import { Fragment, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  Card,
  EmptyState,
  LoadingPage,
  MeterBar,
  ModeBadge,
  ProviderDot,
  SectionHeader,
  SeverityIcon,
  StackedBar,
  StatusBadge,
} from "../components/ui";
import { combineVoice, providerEntries } from "../lib/aggregate";
import { api } from "../lib/api";
import {
  formatCI,
  formatDate,
  formatMs,
  formatPercent,
  formatUsd,
  shortRunId,
} from "../lib/format";
import {
  type AggregatedMetrics,
  INTENT_COLORS,
  INTENT_LABELS,
  PROVIDER_COLORS,
  PROVIDER_LABELS,
  type ProviderId,
  type QueryResultRow,
  SENTIMENT_COLORS,
} from "../lib/types";

export function RunDetail() {
  const { runId = "" } = useParams();
  const detailQuery = useQuery({
    queryKey: ["run", runId],
    queryFn: () => api.getRun(runId),
    enabled: runId.length > 0,
  });
  const queriesQuery = useQuery({
    queryKey: ["run-queries", runId],
    queryFn: () => api.getRunQueries(runId),
    enabled: runId.length > 0,
  });
  const citationsQuery = useQuery({
    queryKey: ["run-citations", runId],
    queryFn: () => api.getRunCitations(runId),
    enabled: runId.length > 0,
  });

  if (detailQuery.isLoading) return <LoadingPage />;
  if (detailQuery.isError || !detailQuery.data) {
    return (
      <EmptyState
        tone="danger"
        title="Failed to load run"
        detail={String((detailQuery.error as Error | undefined)?.message ?? "")}
      />
    );
  }

  const { run, metrics, advisories } = detailQuery.data;
  const entries = providerEntries(metrics).sort(
    ([, a], [, b]) => b.hitRate - a.hitRate,
  );
  const voice = combineVoice(metrics);
  const totalResponses = entries.reduce(
    (sum, [, m]) => sum + m.totalQueries,
    0,
  );

  return (
    <div className="fade-up space-y-9">
      <section>
        <Link
          to="/"
          className="inline-flex items-center gap-1.5 text-[12.5px] text-[var(--color-text-muted)] transition-colors hover:text-[var(--color-text)]"
        >
          <ArrowLeft size={13} /> Overview
        </Link>
        <div className="mt-3 flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="flex items-center gap-2.5">
              <h1 className="text-gradient text-[24px] font-semibold tracking-tight">
                {run.product_name ?? "Untitled benchmark"}
              </h1>
              <StatusBadge status={run.status} />
              <ModeBadge mode={run.mode} />
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[12.5px] text-[var(--color-text-muted)]">
              <span className="font-mono text-[11.5px]">
                {shortRunId(run.run_id)}
              </span>
              <span>·</span>
              <span>{formatDate(run.started_at)}</span>
              <span>·</span>
              <span>{totalResponses} responses</span>
              <span>·</span>
              <span>{formatUsd(run.total_cost_usd)}</span>
            </div>
          </div>
        </div>
      </section>

      {advisories.length > 0 ? (
        <section className="space-y-4">
          <SectionHeader
            title="Quality advisories"
            subtitle="Methodology caveats for this run — read metrics with these in mind"
          />
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            {advisories.map((advisory) => (
              <Card key={advisory.code} className="flex gap-3 p-4">
                <div className="mt-0.5 shrink-0">
                  <SeverityIcon severity={advisory.severity} />
                </div>
                <div className="min-w-0">
                  <span className="font-mono text-[11px] text-[var(--color-text-muted)]">
                    {advisory.code}
                  </span>
                  <p className="mt-1 text-[13px] leading-snug">
                    {advisory.message}
                  </p>
                  <p className="mt-1 text-[12px] leading-snug text-[var(--color-text-muted)]">
                    {advisory.recommendation}
                  </p>
                </div>
              </Card>
            ))}
          </div>
        </section>
      ) : null}

      <section className="space-y-4">
        <SectionHeader
          title="Provider breakdown"
          subtitle="Per-engine visibility, intent, and sentiment"
        />
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 2xl:grid-cols-3">
          {entries.map(([provider, m]) => (
            <ProviderCard key={provider} provider={provider} metrics={m} />
          ))}
        </div>
      </section>

      <div className="grid grid-cols-1 gap-9 xl:grid-cols-2">
        <section className="space-y-4">
          <SectionHeader
            title="Share of voice"
            subtitle="Brand mentions vs. declared competitors, all providers combined"
          />
          {voice ? (
            <Card className="space-y-3.5 p-5">
              {voice.map((entry) => (
                <div key={entry.name}>
                  <div className="mb-1.5 flex items-baseline justify-between text-[13px]">
                    <span className={entry.isTarget ? "font-semibold" : ""}>
                      {entry.name}
                      {entry.isTarget ? (
                        <span className="ml-2 rounded-full border border-[#1d3a2a] bg-[#102318] px-1.5 py-px text-[10.5px] font-medium text-[var(--color-success)]">
                          target
                        </span>
                      ) : null}
                    </span>
                    <span className="tabular text-[var(--color-text-secondary)]">
                      {entry.mentions} · {formatPercent(entry.share)}
                    </span>
                  </div>
                  <MeterBar
                    value={entry.share}
                    color={entry.isTarget ? "#45c486" : "#3a3a3a"}
                  />
                </div>
              ))}
            </Card>
          ) : (
            <EmptyState
              title="No competitor data"
              detail="This run predates competitor tracking or the product spec has no competitors list. Add competitors: [...] to the spec and re-run."
            />
          )}
        </section>

        <section className="space-y-4">
          <SectionHeader
            title="Top cited domains"
            subtitle="Where providers sourced their answers"
          />
          {citationsQuery.data && citationsQuery.data.domains.length > 0 ? (
            <Card className="space-y-3 p-5">
              {citationsQuery.data.domains.slice(0, 10).map((domain) => {
                const max = citationsQuery.data.domains[0]?.count ?? 1;
                return (
                  <div key={domain.domain}>
                    <div className="mb-1.5 flex items-baseline justify-between text-[13px]">
                      <span className="truncate font-mono text-[12px]">
                        {domain.domain}
                      </span>
                      <span className="tabular text-[var(--color-text-secondary)]">
                        {domain.count}
                      </span>
                    </div>
                    <MeterBar value={domain.count / max} color="#3291ff" />
                  </div>
                );
              })}
            </Card>
          ) : (
            <EmptyState
              title="No citations recorded"
              detail="No provider emitted source citations for this run."
            />
          )}
        </section>
      </div>

      <section className="space-y-4">
        <SectionHeader
          title="Query results"
          subtitle="Every scored response — click a row to inspect the answer"
        />
        {queriesQuery.data ? (
          <QueryTable rows={queriesQuery.data.queries} />
        ) : null}
      </section>
    </div>
  );
}

function ProviderCard({
  provider,
  metrics: m,
}: {
  provider: ProviderId;
  metrics: AggregatedMetrics;
}) {
  const color = PROVIDER_COLORS[provider];
  return (
    <Card hover className="p-5">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 text-[13.5px] font-semibold">
          <ProviderDot color={color} />
          {PROVIDER_LABELS[provider]}
        </div>
        <span className="text-[11.5px] text-[var(--color-text-muted)]">
          {m.hitCount}/{m.totalQueries} hits
        </span>
      </div>

      <div className="mt-4 flex items-baseline gap-2">
        <span className="tabular text-[28px] font-semibold leading-none tracking-tight">
          {formatPercent(m.hitRate)}
        </span>
        <span className="text-[11.5px] text-[var(--color-text-muted)]">
          hit rate · CI {formatCI(m.hitRateCI) || "—"}
        </span>
      </div>
      <MeterBar value={m.hitRate} color={color} className="mt-2" />

      <dl className="mt-4 grid grid-cols-3 gap-x-3 gap-y-2.5 text-[12px]">
        <MiniStat label="MRR" value={formatPercent(m.mrr)} />
        <MiniStat label="SoV" value={formatPercent(m.mentionShareOfVoice)} />
        <MiniStat label="Cite rate" value={formatPercent(m.citationRate)} />
        <MiniStat label="Cite share" value={formatPercent(m.citationShare)} />
        <MiniStat label="Latency" value={formatMs(m.avgLatencyMs)} />
        <MiniStat
          label="Errors"
          value={formatPercent(m.errorRate, 0)}
          danger={m.errorRate > 0.05}
        />
      </dl>

      <div className="mt-4 space-y-2.5">
        <div>
          <div className="mb-1 flex justify-between text-[11px] text-[var(--color-text-muted)]">
            <span>Answer intent</span>
            <span className="tabular">
              {formatPercent(m.intentDistribution.recommendation, 0)} rec
            </span>
          </div>
          <StackedBar
            segments={(
              [
                "recommendation",
                "comparison",
                "neutral_info",
                "unknown",
              ] as const
            ).map((intent) => ({
              value: m.intentDistribution[intent],
              color: INTENT_COLORS[intent],
              label: INTENT_LABELS[intent],
            }))}
          />
        </div>
        <div>
          <div className="mb-1 flex justify-between text-[11px] text-[var(--color-text-muted)]">
            <span>Sentiment</span>
            <span className="tabular">
              {formatPercent(m.sentimentDistribution.positive, 0)} positive
            </span>
          </div>
          <StackedBar
            segments={(
              ["positive", "neutral", "negative", "unscored"] as const
            ).map((key) => ({
              value: m.sentimentDistribution[key],
              color: SENTIMENT_COLORS[key],
              label: key,
            }))}
          />
        </div>
      </div>
    </Card>
  );
}

function MiniStat({
  label,
  value,
  danger = false,
}: {
  label: string;
  value: string;
  danger?: boolean;
}) {
  return (
    <div>
      <dt className="text-[10.5px] uppercase tracking-wide text-[var(--color-text-muted)]">
        {label}
      </dt>
      <dd
        className={`tabular mt-0.5 font-medium ${danger ? "text-[var(--color-danger)]" : ""}`}
      >
        {value}
      </dd>
    </div>
  );
}

type HitFilter = "all" | "hit" | "miss";

function QueryTable({ rows }: { rows: QueryResultRow[] }) {
  const [providerFilter, setProviderFilter] = useState<"all" | ProviderId>(
    "all",
  );
  const [hitFilter, setHitFilter] = useState<HitFilter>("all");
  const [expanded, setExpanded] = useState<string | null>(null);

  const providers = useMemo(
    () => [...new Set(rows.map((row) => row.provider))],
    [rows],
  );
  const filtered = rows.filter((row) => {
    if (providerFilter !== "all" && row.provider !== providerFilter)
      return false;
    if (hitFilter === "hit" && row.hit_status !== "hit") return false;
    if (hitFilter === "miss" && row.hit_status === "hit") return false;
    return true;
  });

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <select
          value={providerFilter}
          onChange={(e) =>
            setProviderFilter(e.target.value as "all" | ProviderId)
          }
          className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-2.5 py-1.5 text-[12.5px] outline-none transition-colors focus:border-[var(--color-border-strong)]"
        >
          <option value="all">All providers</option>
          {providers.map((p) => (
            <option key={p} value={p}>
              {PROVIDER_LABELS[p]}
            </option>
          ))}
        </select>
        <div className="flex rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-0.5">
          {(["all", "hit", "miss"] as const).map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => setHitFilter(f)}
              className={`rounded-md px-2.5 py-1 text-[12px] font-medium capitalize transition-colors ${
                hitFilter === f
                  ? "bg-[var(--color-surface-3)] text-[var(--color-text)]"
                  : "text-[var(--color-text-muted)] hover:text-[var(--color-text)]"
              }`}
            >
              {f}
            </button>
          ))}
        </div>
        <span className="ml-auto text-[12px] text-[var(--color-text-muted)]">
          {filtered.length} of {rows.length} responses
        </span>
      </div>

      <Card className="overflow-x-auto">
        <table className="w-full min-w-[900px] text-[13px]">
          <thead>
            <tr className="border-b border-[var(--color-border)] text-left text-[11.5px] font-medium text-[var(--color-text-muted)]">
              <th className="w-8 px-3 py-2.5" />
              <th className="px-3 py-2.5 font-medium">Query</th>
              <th className="px-3 py-2.5 font-medium">Provider</th>
              <th className="px-3 py-2.5 font-medium">Result</th>
              <th className="px-3 py-2.5 font-medium">Rank</th>
              <th className="px-3 py-2.5 font-medium">Intent</th>
              <th className="px-3 py-2.5 font-medium">Sentiment</th>
              <th className="px-3 py-2.5 text-right font-medium">Cites</th>
              <th className="px-3 py-2.5 text-right font-medium">Latency</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((row) => {
              const key = `${row.query_id}:${row.provider}`;
              const isOpen = expanded === key;
              return (
                <Fragment key={key}>
                  <tr
                    onClick={() => setExpanded(isOpen ? null : key)}
                    className="cursor-pointer border-b border-[var(--color-border)] transition-colors last:border-b-0 hover:bg-[var(--color-surface-2)]"
                  >
                    <td className="px-3 py-2.5 text-[var(--color-text-muted)]">
                      {isOpen ? (
                        <ChevronDown size={14} />
                      ) : (
                        <ChevronRight size={14} />
                      )}
                    </td>
                    <td
                      className="max-w-[340px] truncate px-3 py-2.5"
                      title={row.query_text ?? ""}
                    >
                      {row.query_text ?? "—"}
                    </td>
                    <td className="px-3 py-2.5">
                      <span className="flex items-center gap-1.5 text-[12.5px]">
                        <ProviderDot color={PROVIDER_COLORS[row.provider]} />
                        {PROVIDER_LABELS[row.provider]}
                      </span>
                    </td>
                    <td className="px-3 py-2.5">
                      <HitBadge row={row} />
                    </td>
                    <td className="tabular px-3 py-2.5">
                      {row.recommendation_rank !== null
                        ? `#${row.recommendation_rank}`
                        : "—"}
                    </td>
                    <td className="px-3 py-2.5">
                      <IntentBadge intent={row.answer_intent} />
                    </td>
                    <td className="px-3 py-2.5">
                      <SentimentBadge sentiment={row.sentiment} />
                    </td>
                    <td className="tabular px-3 py-2.5 text-right">
                      {row.citation_count}
                    </td>
                    <td className="tabular px-3 py-2.5 text-right text-[var(--color-text-secondary)]">
                      {formatMs(row.latency_ms)}
                    </td>
                  </tr>
                  {isOpen ? (
                    <tr className="border-b border-[var(--color-border)] bg-[var(--color-surface-2)] last:border-b-0">
                      <td colSpan={9} className="px-5 py-4">
                        <ExpandedRow row={row} />
                      </td>
                    </tr>
                  ) : null}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </Card>
    </div>
  );
}

function ExpandedRow({ row }: { row: QueryResultRow }) {
  return (
    <div className="grid grid-cols-1 gap-4 text-[12.5px] lg:grid-cols-3">
      <div className="lg:col-span-2">
        <div className="mb-1.5 text-[11px] font-medium uppercase tracking-wide text-[var(--color-text-muted)]">
          Response
        </div>
        <p className="max-h-44 overflow-y-auto whitespace-pre-wrap leading-relaxed text-[var(--color-text-secondary)]">
          {row.response_text?.slice(0, 1600) ?? "—"}
          {row.response_text && row.response_text.length > 1600 ? "…" : ""}
        </p>
      </div>
      <div className="space-y-3">
        {row.rank_evidence ? (
          <div>
            <div className="mb-1.5 text-[11px] font-medium uppercase tracking-wide text-[var(--color-text-muted)]">
              Judge evidence
            </div>
            <blockquote className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 italic leading-relaxed text-[var(--color-text-secondary)]">
              “{row.rank_evidence}”
            </blockquote>
          </div>
        ) : null}
        {row.competitors_mentioned && row.competitors_mentioned.length > 0 ? (
          <div>
            <div className="mb-1.5 text-[11px] font-medium uppercase tracking-wide text-[var(--color-text-muted)]">
              Competitors mentioned
            </div>
            <div className="flex flex-wrap gap-1.5">
              {row.competitors_mentioned.map((name) => (
                <span
                  key={name}
                  className="rounded-full border border-[var(--color-border)] bg-[var(--color-surface)] px-2 py-0.5 text-[11.5px]"
                >
                  {name}
                </span>
              ))}
            </div>
          </div>
        ) : null}
        <div className="grid grid-cols-2 gap-2 text-[11.5px] text-[var(--color-text-muted)]">
          <span>substring {row.mention_score ?? "—"}</span>
          <span>fuzzy {row.fuzzy_score?.toFixed(2) ?? "—"}</span>
          <span>embedding {row.embedding_score?.toFixed(2) ?? "—"}</span>
          <span>judge {row.judge_score?.toFixed(2) ?? "—"}</span>
        </div>
      </div>
    </div>
  );
}

function HitBadge({ row }: { row: QueryResultRow }) {
  if (row.response_status !== "success" && row.response_status !== null) {
    return (
      <span className="rounded-full border border-[#46191b] bg-[#270e0f] px-2 py-px text-[11px] font-medium text-[var(--color-danger)]">
        {row.response_status}
      </span>
    );
  }
  return row.hit_status === "hit" ? (
    <span className="rounded-full border border-[#1d3a2a] bg-[#102318] px-2 py-px text-[11px] font-medium text-[var(--color-success)]">
      hit
    </span>
  ) : (
    <span className="rounded-full border border-[var(--color-border)] bg-[var(--color-surface-2)] px-2 py-px text-[11px] font-medium text-[var(--color-text-muted)]">
      miss
    </span>
  );
}

function IntentBadge({ intent }: { intent: QueryResultRow["answer_intent"] }) {
  if (!intent) return <span className="text-[var(--color-text-muted)]">—</span>;
  return (
    <span className="inline-flex items-center gap-1.5 text-[12px]">
      <span
        className="h-1.5 w-1.5 rounded-full"
        style={{ background: INTENT_COLORS[intent] }}
      />
      {INTENT_LABELS[intent]}
    </span>
  );
}

function SentimentBadge({
  sentiment,
}: {
  sentiment: QueryResultRow["sentiment"];
}) {
  if (!sentiment)
    return <span className="text-[var(--color-text-muted)]">—</span>;
  const color = SENTIMENT_COLORS[sentiment];
  return (
    <span
      className="inline-flex items-center gap-1.5 text-[12px]"
      style={{ color }}
    >
      <span
        className="h-1.5 w-1.5 rounded-full"
        style={{ background: color }}
      />
      {sentiment}
    </span>
  );
}
