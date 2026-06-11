import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { getModel, MODELS, type Tier } from "../config/models";
import { CostCapError, IdempotencyError, ProviderError } from "../errors";
import { scoreCitations } from "../scoring/citations";
import { scoreCompetitors } from "../scoring/competitors";
import { scoreEmbedding } from "../scoring/embedding";
import { scoreFuzzy } from "../scoring/fuzzy";
import { scoreJudge } from "../scoring/judge";
import { scoreRank } from "../scoring/rank";
import { scoreSubstring } from "../scoring/substring";
import { synthesizeQueries } from "../synthesis/synthesizer";
import type {
  ProductSpec,
  ProviderAdapter,
  ProviderId,
  ProviderResponse,
  Query,
  RunStatus,
} from "../types";
import { CostTracker } from "./cost";
import type { DispatchResult } from "./dispatcher";
import { JsonlWriter } from "./jsonl";
import { assessRunQuality } from "./quality";

export type RunConfig = {
  runId: string;
  mode: "benchmark" | "monitoring";
  product: ProductSpec;
  providers: ProviderId[];
  maxCostUsd?: number;
  noEmbedding?: boolean;
  judgeRate?: number;
  redactPii?: boolean;
  runsDir?: string;
  synthesize?: (product: ProductSpec) => Promise<{ queries: Query[] }>;
  maxResults?: number;
  tier?: Tier;
  shots?: number;
  synthesisOptions?: {
    queryCount?: number;
    personas?: string[];
    intents?: string[];
    languages?: string[];
  };
};

export type RunResult = {
  runId: string;
  status: RunStatus;
  totalCostUsd: number;
  queryCount: number;
  completedCount: number;
  failedCount: number;
};

export type RawRunRecord = {
  run_id: string;
  query_id: string;
  provider_id: ProviderId;
  query_text: string;
  response_text: string;
  response_status: ProviderResponse["status"];
  surface?: ProviderResponse["surface"];
  surface_status?: ProviderResponse["surfaceStatus"];
  cli_version?: string | null;
  system_prompt_hash?: string | null;
  citations: ProviderResponse["citations"];
  mention_score: number;
  fuzzy_score: number;
  embedding_score: number;
  judge_score: number | null;
  citation_count: number;
  hit: boolean;
  // rank fields populated by scoreRank() in src/scoring/rank.ts (semantic-first judge with deterministic audit)
  recommendation_rank: number | null;
  rank_source: "judge" | "judge_invalid" | "none";
  rank_evidence: string | null;
  rank_evidence_spans: string[] | null;
  answer_intent: "recommendation" | "comparison" | "neutral_info" | "unknown";
  deterministic_rank: number | null;
  deterministic_agrees_with_judge: boolean | null;
  sentiment: "positive" | "neutral" | "negative" | null;
  /**
   * Competitor names (from spec.competitors) detected in the response text.
   * Empty array = competitor tracking ran and found none; records written
   * before competitor tracking existed lack the field entirely.
   */
  competitors_mentioned?: string[];
  latency_ms: number;
  tokens_in: number;
  tokens_out: number;
  cost_usd: number;
  variance: number | null;
  timestamp: string;
};

type ResumeOptions = {
  resume: boolean;
};

const DEFAULT_RUNS_DIR = "./runs";
const DEFAULT_SYNTHESIS_QUERY_COUNT = 3;
const MONITORING_SHOTS = 10;

function getDefaultModel(provider: ProviderId, tier: Tier = "cheap"): string {
  if (provider in MODELS) {
    return getModel(provider as keyof typeof MODELS, tier);
  }
  return "";
}

export async function orchestrateRun(
  config: RunConfig,
  adapters: Record<ProviderId, ProviderAdapter>,
): Promise<RunResult> {
  return runPipeline(config, adapters, { resume: false });
}

export async function resumeRun(
  runId: string,
  config: RunConfig,
  adapters: Record<ProviderId, ProviderAdapter>,
): Promise<RunResult> {
  return runPipeline({ ...config, runId }, adapters, { resume: true });
}

async function runPipeline(
  config: RunConfig,
  adapters: Record<ProviderId, ProviderAdapter>,
  options: ResumeOptions,
): Promise<RunResult> {
  const runsDir = config.runsDir ?? DEFAULT_RUNS_DIR;
  const runDir = join(runsDir, config.runId);
  const rawPath = join(runDir, "raw.jsonl");
  const existingRecords = readRawRecords(rawPath);

  if (!options.resume && existingRecords.length > 0) {
    const first = existingRecords[0];
    throw new IdempotencyError(`Run ${config.runId} already has raw records`, {
      runId: config.runId,
      queryId: first?.query_id ?? "*",
      provider: first?.provider_id ?? "*",
    });
  }

  await mkdir(runDir, { recursive: true });
  const querySet = await synthesize(config);
  const advisory = judgeRateAdvisory({
    queryCount: querySet.queries.length,
    judgeRate: config.judgeRate,
  });
  if (advisory !== null) {
    console.warn(`[geobench] ${advisory}`);
  }
  const completedPairs = new Set(existingRecords.map(recordKey));
  const remainingQueries = queriesWithRemainingProviders(
    querySet.queries,
    config.providers,
    completedPairs,
  );
  const writer = new JsonlWriter(runsDir, config.runId);
  const existingCostUsd = maxRecordedCost(existingRecords);
  const tracker = new CostTracker();
  const allRecords = [...existingRecords];
  let completedCount = existingRecords.length;
  let failedCount = existingRecords.filter(
    (record) => record.response_status === "error",
  ).length;
  let status: RunStatus = "success";

  try {
    for (const query of remainingQueries) {
      for (const provider of config.providers) {
        if (completedPairs.has(`${query.id}:${provider}`)) {
          continue;
        }
        if (
          config.maxResults !== undefined &&
          completedCount - existingRecords.length >= config.maxResults
        ) {
          break;
        }

        const records = await runProviderShots(
          config,
          query,
          provider,
          adapters[provider],
          existingCostUsd + tracker.getTotalCostUsd(),
        );
        for (const record of records) {
          tracker.addUsage(
            provider,
            getDefaultModel(provider),
            record.tokens_in,
            record.tokens_out,
          );
          record.cost_usd = existingCostUsd + tracker.getTotalCostUsd();
          await writer.appendIfNew(record, recordKey(record));
          allRecords.push(record);
        }
        const record = records[0];
        if (!record) {
          continue;
        }
        completedPairs.add(recordKey(record));
        completedCount += 1;
        if (records.some((item) => item.response_status === "error")) {
          failedCount += 1;
        }

        if (
          config.maxCostUsd !== undefined &&
          existingCostUsd + tracker.getTotalCostUsd() >= config.maxCostUsd
        ) {
          throw new CostCapError(
            `Cost cap reached: $${(existingCostUsd + tracker.getTotalCostUsd()).toFixed(6)} >= $${config.maxCostUsd.toFixed(6)}`,
            {
              currentCostUsd: existingCostUsd + tracker.getTotalCostUsd(),
              maxCostUsd: config.maxCostUsd,
            },
          );
        }
      }
      if (
        config.maxResults !== undefined &&
        completedCount - existingRecords.length >= config.maxResults
      ) {
        break;
      }
    }
  } catch (error) {
    await writer.flush();
    if (error instanceof CostCapError) {
      status = "cost_capped";
      const result = buildRunResult(
        config.runId,
        status,
        existingCostUsd + tracker.getTotalCostUsd(),
        querySet.queries.length,
        completedCount,
        failedCount,
      );
      await writeSummary(runDir, result, config, querySet.queries, allRecords);
      return result;
    }
    throw error;
  }

  await writer.flush();
  if (failedCount > 0) {
    status = failedCount === completedCount ? "failed" : "partial_success";
  }
  const result = buildRunResult(
    config.runId,
    status,
    existingCostUsd + tracker.getTotalCostUsd(),
    querySet.queries.length,
    completedCount,
    failedCount,
  );
  await writeSummary(runDir, result, config, querySet.queries, allRecords);
  return result;
}

async function synthesize(config: RunConfig): Promise<{ queries: Query[] }> {
  if (config.synthesize !== undefined) {
    return config.synthesize(config.product);
  }
  const opts = config.synthesisOptions ?? {};
  return synthesizeQueries(config.product, {
    queryCount: opts.queryCount ?? DEFAULT_SYNTHESIS_QUERY_COUNT,
    personas: opts.personas,
    intents: opts.intents,
    languages: opts.languages,
  });
}

const JUDGE_RATE_ADVISORY_MIN_EXPECTED_SAMPLES = 5;

export function judgeRateAdvisory(input: {
  queryCount: number;
  judgeRate: number | undefined;
}): string | null {
  if (input.judgeRate === undefined || input.judgeRate >= 1.0) {
    return null;
  }
  const expected = input.queryCount * input.judgeRate;
  if (expected >= JUDGE_RATE_ADVISORY_MIN_EXPECTED_SAMPLES) {
    return null;
  }
  return `judge sample is too thin: queryCount=${input.queryCount} × judgeRate=${input.judgeRate} ≈ ~${Math.round(expected)} judged record(s). Consider --judge-rate 1.0 for runs under ${Math.ceil(
    JUDGE_RATE_ADVISORY_MIN_EXPECTED_SAMPLES / 0.1,
  )} queries.`;
}

async function runProviderShots(
  config: RunConfig,
  query: Query,
  provider: ProviderId,
  adapter: ProviderAdapter,
  currentCostUsd: number,
): Promise<RawRunRecord[]> {
  const shots =
    config.shots ?? (config.mode === "monitoring" ? MONITORING_SHOTS : 1);
  const tier = config.tier ?? "cheap";
  const records: RawRunRecord[] = [];

  for (let shot = 0; shot < shots; shot += 1) {
    try {
      const response = await adapter(query, {
        provider_id: provider,
        model: getDefaultModel(provider, tier),
        tier,
        ...(config.mode === "benchmark" ? { temperature: 0 } : {}),
      });
      const dispatchResult: DispatchResult = {
        query_id: query.id,
        provider_id: provider,
        response,
        attempt: shot + 1,
        total_latency_ms: response.latency_ms,
      };
      records.push(
        await buildRawRecord(
          config,
          query,
          dispatchResult,
          currentCostUsd,
          shot,
        ),
      );
    } catch (error) {
      if (error instanceof CostCapError) {
        throw error;
      }
      if (error instanceof ProviderError) {
        records.push(
          await buildRawRecord(
            config,
            query,
            buildFailedDispatchResult(query, provider, error, shot + 1),
            currentCostUsd,
            shot,
          ),
        );
        continue;
      }
      throw error;
    }
  }

  const variance =
    config.mode === "monitoring"
      ? varianceOf(records.map((record) => record.mention_score))
      : null;
  return records.map((record) => ({ ...record, variance }));
}

function buildFailedDispatchResult(
  query: Query,
  provider: ProviderId,
  error: ProviderError,
  attempt: number,
): DispatchResult {
  const response: ProviderResponse = {
    raw: error.toJSON(),
    extracted_text: "",
    citations: [],
    tokens_in: 0,
    tokens_out: 0,
    latency_ms: 0,
    status: "error",
  };

  return {
    query_id: query.id,
    provider_id: provider,
    response,
    attempt,
    total_latency_ms: 0,
  };
}

async function buildRawRecord(
  config: RunConfig,
  query: Query,
  result: DispatchResult,
  currentCostUsd: number,
  shot: number,
): Promise<RawRunRecord> {
  const substring = scoreSubstring(result.response, config.product);
  const fuzzy = scoreFuzzy(result.response, config.product);
  const embedding = await scoreEmbedding(result.response, config.product, {
    noEmbedding: config.noEmbedding,
  });
  const layerScores = {
    substring_matched: substring.matched,
    fuzzy_matched: fuzzy.fuzzy_matched,
    embedding_matched: embedding.matched,
  };
  const judge = await scoreJudge(result.response, config.product, layerScores, {
    sampleRate: config.judgeRate ?? 0.1,
  });
  const citations = scoreCitations(result.response, config.product);
  const competitors = scoreCompetitors(result.response, config.product);
  const rank = await scoreRank(result.response, config.product);
  const hit = substring.matched || fuzzy.fuzzy_matched || embedding.matched;
  const responseText =
    config.redactPii === true
      ? redactPii(result.response.extracted_text)
      : result.response.extracted_text;

  return {
    run_id: config.runId,
    query_id:
      config.mode === "monitoring"
        ? `${result.query_id}:shot${shot + 1}`
        : result.query_id,
    provider_id: result.provider_id,
    query_text: query.text,
    response_text: responseText,
    response_status: result.response.status,
    surface: result.response.surface,
    surface_status: result.response.surfaceStatus,
    cli_version: result.response.cliVersion ?? null,
    system_prompt_hash: result.response.systemPromptHash ?? null,
    citations: result.response.citations,
    mention_score: substring.matched ? 1 : 0,
    fuzzy_score: fuzzy.fuzzy_matched ? fuzzy.similarity || 1 : fuzzy.similarity,
    embedding_score: embedding.matched
      ? embedding.max_similarity || 1
      : embedding.max_similarity,
    judge_score: judge.judged ? judge.confidence : null,
    citation_count: citations.target_citations,
    hit,
    recommendation_rank: rank.recommendation_rank,
    rank_source: rank.rank_source,
    rank_evidence: rank.rank_evidence,
    rank_evidence_spans: rank.rank_evidence_spans,
    answer_intent: rank.answer_intent,
    deterministic_rank: rank.deterministic_rank,
    deterministic_agrees_with_judge: rank.deterministic_agrees_with_judge,
    sentiment: judge.sentiment,
    competitors_mentioned: competitors.mentioned,
    latency_ms: result.response.latency_ms || result.total_latency_ms,
    tokens_in: result.response.tokens_in,
    tokens_out: result.response.tokens_out,
    cost_usd: currentCostUsd,
    variance: null,
    timestamp: new Date().toISOString(),
  };
}

function redactPii(text: string): string {
  return text
    .replace(
      /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Z|a-z]{2,}\b/g,
      "[REDACTED_EMAIL]",
    )
    .replace(/\b\d{2,3}-\d{3,4}-\d{4}\b/g, "[REDACTED_PHONE]")
    .replace(/\b\d{6}-\d{7}\b/g, "[REDACTED_RRN]");
}

function varianceOf(values: number[]): number {
  if (values.length === 0) {
    return 0;
  }
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  return (
    values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length
  );
}

function queriesWithRemainingProviders(
  queries: Query[],
  providers: ProviderId[],
  completedPairs: Set<string>,
): Query[] {
  return queries.filter((query) =>
    providers.some(
      (provider) => !completedPairs.has(`${query.id}:${provider}`),
    ),
  );
}

function readRawRecords(rawPath: string): RawRunRecord[] {
  if (!existsSync(rawPath)) {
    return [];
  }

  return readFileSync(rawPath, "utf8")
    .split("\n")
    .filter((line) => line.trim().length > 0)
    .map((line) => JSON.parse(line) as RawRunRecord);
}

function maxRecordedCost(records: RawRunRecord[]): number {
  return Math.max(0, ...records.map((record) => record.cost_usd ?? 0));
}

function buildRunResult(
  runId: string,
  status: RunStatus,
  totalCostUsd: number,
  queryCount: number,
  completedCount: number,
  failedCount: number,
): RunResult {
  return {
    runId,
    status,
    totalCostUsd,
    queryCount,
    completedCount,
    failedCount,
  };
}

async function writeSummary(
  runDir: string,
  result: RunResult,
  config: RunConfig,
  queries: Query[],
  records: RawRunRecord[],
): Promise<void> {
  const qualityAdvisories = assessRunQuality({
    product: config.product,
    providers: config.providers,
    queries,
    records,
    judgeRate: config.judgeRate,
    shots: config.shots,
    mode: config.mode,
  });

  await writeFile(
    join(runDir, "summary.json"),
    `${JSON.stringify(
      {
        ...result,
        mode: config.mode,
        configHash: configHash(config),
        endedAt: new Date().toISOString(),
        qualityAdvisories,
      },
      null,
      2,
    )}\n`,
    "utf8",
  );
}

function configHash(config: RunConfig): string {
  return createHash("sha256")
    .update(JSON.stringify({ ...config, runsDir: undefined }))
    .digest("hex");
}

function recordKey(
  record: Pick<RawRunRecord, "query_id" | "provider_id">,
): string {
  return `${record.query_id}:${record.provider_id}`;
}
