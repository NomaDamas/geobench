import type { ProductSpec, ProviderId, Query } from "../types";

export type QualityAdvisoryCode =
  | "low_query_count"
  | "single_provider"
  | "missing_browser_surface"
  | "thin_judge_sample"
  | "low_repetition"
  | "missing_enriched_profile"
  | "low_language_diversity"
  | "low_persona_or_intent_diversity"
  | "no_target_citations"
  | "high_failure_rate"
  | "missing_competitor_set";

export type QualityAdvisory = {
  code: QualityAdvisoryCode;
  severity: "info" | "warning" | "critical";
  message: string;
  recommendation: string;
};

export type QualityRecord = {
  response_status: string;
  citation_count: number;
  surface?: "api" | "cli" | "browser";
};

export type QualityInput = {
  product: ProductSpec;
  providers: ProviderId[];
  queries: Query[];
  records: QualityRecord[];
  judgeRate?: number;
  shots?: number;
  mode: "benchmark" | "monitoring";
};

const MIN_BENCHMARK_QUERIES = 30;
const MIN_EXPECTED_JUDGE_SAMPLES = 5;
const MIN_BENCHMARK_SHOTS = 3;
const MIN_MONITORING_SHOTS = 10;

export function assessRunQuality(input: QualityInput): QualityAdvisory[] {
  const advisories: QualityAdvisory[] = [];
  const expectedJudgeSamples = input.queries.length * (input.judgeRate ?? 0.1);
  const surfaces = new Set(
    input.records.map((record) => record.surface ?? "api"),
  );
  const languages = new Set(input.queries.map((query) => query.language));
  const personas = new Set(input.queries.map((query) => query.persona_id));
  const intents = new Set(input.queries.map((query) => query.intent_id));
  const failures = input.records.filter(
    (record) => record.response_status !== "success",
  ).length;
  const failureRate =
    input.records.length === 0 ? 0 : failures / input.records.length;
  const citationHits = input.records.reduce(
    (sum, record) => sum + Math.max(0, record.citation_count),
    0,
  );
  const minShots =
    input.mode === "monitoring" ? MIN_MONITORING_SHOTS : MIN_BENCHMARK_SHOTS;

  if (input.queries.length < MIN_BENCHMARK_QUERIES) {
    advisories.push({
      code: "low_query_count",
      severity: "warning",
      message: `Only ${input.queries.length} queries were benchmarked; this is thin for GEO visibility claims.`,
      recommendation: `Use at least ${MIN_BENCHMARK_QUERIES} queries or a frozen benchmark set before drawing strong conclusions.`,
    });
  }

  if (input.providers.length < 2) {
    advisories.push({
      code: "single_provider",
      severity: "warning",
      message:
        "Only one provider was benchmarked, so cross-engine share of voice is not meaningful.",
      recommendation:
        "Run at least two independent providers for comparative GEO reporting.",
    });
  }

  if (!surfaces.has("browser")) {
    advisories.push({
      code: "missing_browser_surface",
      severity: "info",
      message:
        "No browser-surface result was recorded, so API/CLI results may not represent the consumer UI.",
      recommendation:
        "Add a browser provider or run triangulation before claiming consumer-search fidelity.",
    });
  }

  if (expectedJudgeSamples < MIN_EXPECTED_JUDGE_SAMPLES) {
    advisories.push({
      code: "thin_judge_sample",
      severity: "warning",
      message: `Expected judge sample is ~${expectedJudgeSamples.toFixed(
        1,
      )}, which is too small to audit semantic mention quality reliably.`,
      recommendation:
        "Increase --judge-rate or query count so at least five responses are judged.",
    });
  }

  if ((input.shots ?? 1) < minShots) {
    advisories.push({
      code: "low_repetition",
      severity: "info",
      message: `Only ${input.shots ?? 1} shot(s) per query were requested; stochastic answer variance may be hidden.`,
      recommendation: `Use at least ${minShots} shot(s) for ${input.mode} runs when estimating stability.`,
    });
  }

  if (input.product.enriched_profile === undefined) {
    advisories.push({
      code: "missing_enriched_profile",
      severity: "warning",
      message:
        "The product spec has no enriched_profile, so synthesized queries may be less demand-grounded.",
      recommendation:
        "Run geobench profile from discovery_sources before synthesis-heavy benchmarks.",
    });
  }

  if (languages.size < 2) {
    advisories.push({
      code: "low_language_diversity",
      severity: "info",
      message:
        "Queries cover fewer than two languages, so multilingual GEO visibility is not assessed.",
      recommendation:
        "Include every target language in the query set or state that the run is language-specific.",
    });
  }

  if (personas.size < 2 || intents.size < 2) {
    advisories.push({
      code: "low_persona_or_intent_diversity",
      severity: "warning",
      message:
        "Queries do not span at least two personas and two intents, limiting demand-shape coverage.",
      recommendation:
        "Use multiple persona and intent cells, especially comparison and recommendation intents.",
    });
  }

  if (input.records.length > 0 && citationHits === 0) {
    advisories.push({
      code: "no_target_citations",
      severity: "info",
      message: "No target citation was observed in completed records.",
      recommendation:
        "Treat citation authority as unproven and inspect whether cited_domains are too broad or too narrow.",
    });
  }

  if (
    input.product.competitors === undefined ||
    input.product.competitors.length === 0
  ) {
    advisories.push({
      code: "missing_competitor_set",
      severity: "warning",
      message:
        "The product spec declares no competitors, so industry-standard share of voice (target vs. competitor mentions) cannot be computed.",
      recommendation:
        "Add a competitors: [...] list to the product spec; without it shareOfVoice only describes cross-provider hit distribution.",
    });
  }

  if (failureRate > 0.05) {
    advisories.push({
      code: "high_failure_rate",
      severity: failureRate > 0.2 ? "critical" : "warning",
      message: `${Math.round(
        failureRate * 100,
      )}% of provider responses failed or were non-success statuses.`,
      recommendation:
        "Stabilize provider credentials/rate limits before comparing GEO metrics.",
    });
  }

  return advisories;
}
