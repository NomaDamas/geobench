import { afterEach, describe, expect, mock, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type {
  ProductSpec,
  ProviderAdapter,
  ProviderId,
  ProviderResponse,
  Query,
} from "../types";
import { orchestrateRun, type RunConfig, resumeRun } from "./orchestrator";

// Stub openaiAdapter — both scoring/judge.ts and scoring/rank.ts import it
// and the orchestrator does not surface mockLlm via RunConfig, so module
// mocking is the only way to keep these integration tests offline.
// The extracted_text JSON satisfies BOTH consumers:
//   - scoreJudge reads: mention_quality, sentiment, confidence
//   - scoreRank reads:  answer_intent, rank, evidence, reasoning
// Both use extractJsonObject so they tolerate extra keys.
mock.module("../providers/openai", () => ({
  openaiAdapter: async (
    _query: Query,
    _config: { provider_id: ProviderId; model: string },
  ): Promise<ProviderResponse> => ({
    raw: {},
    extracted_text: JSON.stringify({
      mention_quality: "none",
      sentiment: "neutral",
      confidence: 0,
      answer_intent: "neutral_info",
      rank: null,
      evidence: [],
      reasoning: "",
    }),
    citations: [],
    tokens_in: 0,
    tokens_out: 0,
    latency_ms: 0,
    status: "success",
  }),
}));

const tempDirs: string[] = [];

function tempRunsDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "jax-orchestrator-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

const product: ProductSpec = {
  name: "AcmePhone",
  aliases: ["Acme Phone"],
  romanizations: [],
  category: "phone",
  description: "A test phone",
  cited_domains: ["acme.example"],
  target_languages: ["en"],
  target_audience: ["buyers"],
};

function queries(count: number): Query[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `q${index + 1}`,
    text: `best phone ${index + 1}`,
    language: "en",
    persona_id: "persona",
    intent_id: "intent",
    hash: `hash-${index + 1}`,
  }));
}

function response(
  provider: ProviderId,
  queryId: string,
  tokens = 10_000,
): ProviderResponse {
  return {
    raw: { provider, queryId },
    extracted_text: `A neutral answer for ${queryId} by ${provider}.`,
    citations: [
      {
        url: "https://acme.example/product",
        title: "Acme",
        cited_text: "AcmePhone",
        domain: "acme.example",
      },
    ],
    tokens_in: tokens,
    tokens_out: tokens,
    latency_ms: 1,
    status: "success",
  };
}

function adapters(tokens?: number): Record<ProviderId, ProviderAdapter> {
  const adapter: ProviderAdapter = async (query, config) =>
    response(config.provider_id, query.id, tokens);
  return {
    openai: adapter,
    anthropic: adapter,
    google: adapter,
    perplexity: adapter,
    xai: adapter,
    openrouter: adapter,
  };
}

function config(
  runsDir: string,
  overrides: Partial<RunConfig> = {},
): RunConfig {
  return {
    runId: "run-1",
    mode: "benchmark",
    product,
    providers: ["openai", "anthropic"],
    runsDir,
    noEmbedding: true,
    judgeRate: 0,
    synthesize: async () => ({ queries: queries(3) }),
    ...overrides,
  };
}

function rawRecords(runsDir: string, runId = "run-1"): unknown[] {
  return readFileSync(join(runsDir, runId, "raw.jsonl"), "utf8")
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

function summary(
  runsDir: string,
  runId = "run-1",
): {
  qualityAdvisories: Array<{ code: string }>;
} {
  return JSON.parse(readFileSync(join(runsDir, runId, "summary.json"), "utf8"));
}

describe("orchestrateRun", () => {
  test("checkpoints partial results as JSONL", async () => {
    const runsDir = tempRunsDir();

    const result = await orchestrateRun(
      config(runsDir, { maxResults: 2 }),
      adapters(),
    );

    expect(result.completedCount).toBe(2);
    expect(rawRecords(runsDir)).toHaveLength(2);
  });

  test("resumes from checkpoint without duplicating completed provider pairs", async () => {
    const runsDir = tempRunsDir();
    await orchestrateRun(config(runsDir, { maxResults: 2 }), adapters());

    const result = await resumeRun("run-1", config(runsDir), adapters());
    const records = rawRecords(runsDir) as Array<{
      query_id: string;
      provider_id: ProviderId;
    }>;
    const uniquePairs = new Set(
      records.map((record) => `${record.query_id}:${record.provider_id}`),
    );

    expect(result.completedCount).toBe(6);
    expect(records).toHaveLength(6);
    expect(uniquePairs.size).toBe(6);
  });

  test("halts on cost cap and preserves partial JSONL plus summary", async () => {
    const runsDir = tempRunsDir();

    const result = await orchestrateRun(
      config(runsDir, { maxCostUsd: 0.0001 }),
      adapters(20_000),
    );

    expect(result.status).toBe("cost_capped");
    expect(rawRecords(runsDir).length).toBeGreaterThan(0);
    expect(existsSync(join(runsDir, "run-1", "summary.json"))).toBe(true);
  });

  test("writes surface metadata and quality advisories", async () => {
    const runsDir = tempRunsDir();

    await orchestrateRun(
      config(runsDir, {
        providers: ["openai"],
        synthesize: async () => ({ queries: queries(1) }),
      }),
      fixedAdapters(() => ({
        ...buildResponse("AcmePhone is a strong option."),
        surface: "browser",
        surfaceStatus: "ok",
        cliVersion: "browser-test",
        systemPromptHash: "hash-test",
      })),
    );

    const records = rawRecords(runsDir) as Array<{
      surface?: string;
      surface_status?: string;
      cli_version?: string | null;
      system_prompt_hash?: string | null;
    }>;
    const advisoryCodes = summary(runsDir).qualityAdvisories.map(
      (advisory) => advisory.code,
    );

    expect(records[0]?.surface).toBe("browser");
    expect(records[0]?.surface_status).toBe("ok");
    expect(records[0]?.cli_version).toBe("browser-test");
    expect(records[0]?.system_prompt_hash).toBe("hash-test");
    expect(advisoryCodes).toContain("low_query_count");
    expect(advisoryCodes).not.toContain("missing_browser_surface");
  });
});

type RankRecord = {
  recommendation_rank: number | null;
  rank_source: "judge" | "judge_invalid" | "none";
  rank_evidence: string | null;
  rank_evidence_spans: string[] | null;
  answer_intent: "recommendation" | "comparison" | "neutral_info" | "unknown";
  deterministic_rank: number | null;
  deterministic_agrees_with_judge: boolean | null;
  hit: boolean;
  response_status: ProviderResponse["status"];
};

function buildResponse(text: string): ProviderResponse {
  return {
    raw: { provider: "openai" },
    extracted_text: text,
    citations: [
      {
        url: "https://acme.example/product",
        title: "Acme",
        cited_text: "AcmePhone",
        domain: "acme.example",
      },
    ],
    tokens_in: 10,
    tokens_out: 10,
    latency_ms: 1,
    status: "success",
  };
}

function buildErrorResponse(): ProviderResponse {
  return {
    raw: { error: "synthetic" },
    extracted_text: "",
    citations: [],
    tokens_in: 0,
    tokens_out: 0,
    latency_ms: 0,
    status: "error",
  };
}

function fixedAdapters(
  factory: () => ProviderResponse,
): Record<ProviderId, ProviderAdapter> {
  const adapter: ProviderAdapter = async () => factory();
  return {
    openai: adapter,
    anthropic: adapter,
    google: adapter,
    perplexity: adapter,
    xai: adapter,
    openrouter: adapter,
  };
}

describe("rank wiring", () => {
  test("populates rank fields from judge invocation on numbered-list response", async () => {
    const runsDir = tempRunsDir();

    await orchestrateRun(
      config(runsDir, {
        providers: ["openai"],
        synthesize: async () => ({ queries: queries(1) }),
      }),
      fixedAdapters(() =>
        buildResponse(
          "Top phones:\n1. ZebraPhone — great camera.\n2. AcmePhone — long battery.\n3. WidgetPhone — affordable.",
        ),
      ),
    );

    const records = rawRecords(runsDir) as RankRecord[];
    expect(records).toHaveLength(1);
    expect(records[0]?.response_status).toBe("success");
    expect(records[0]?.hit).toBe(true);
    expect(records[0]?.answer_intent).toBe("neutral_info");
    expect(records[0]?.recommendation_rank).toBeNull();
    expect(records[0]?.rank_source).toBe("none");
    expect(records[0]?.deterministic_rank).toBe(2);
    expect(records[0]?.deterministic_agrees_with_judge).toBe(false);
  });

  test("judge invocation on prose-marker response", async () => {
    const runsDir = tempRunsDir();

    await orchestrateRun(
      config(runsDir, {
        providers: ["openai"],
        synthesize: async () => ({ queries: queries(1) }),
      }),
      fixedAdapters(() =>
        buildResponse(
          "First, choose ZebraPhone for its display.\nSecond, pick AcmePhone for battery life.\nThird, try WidgetPhone for value.",
        ),
      ),
    );

    const records = rawRecords(runsDir) as RankRecord[];
    expect(records).toHaveLength(1);
    expect(records[0]?.answer_intent).toBe("neutral_info");
    expect(records[0]?.recommendation_rank).toBeNull();
    expect(records[0]?.rank_source).toBe("none");
    expect(records[0]?.deterministic_rank).toBe(2);
    expect(records[0]?.deterministic_agrees_with_judge).toBe(false);
  });

  test("non-success response: no judge invocation, no rank", async () => {
    const runsDir = tempRunsDir();

    await orchestrateRun(
      config(runsDir, {
        providers: ["openai"],
        synthesize: async () => ({ queries: queries(1) }),
      }),
      fixedAdapters(buildErrorResponse),
    );

    const records = rawRecords(runsDir) as RankRecord[];
    expect(records).toHaveLength(1);
    expect(records[0]?.response_status).toBe("error");
    expect(records[0]?.answer_intent).toBe("unknown");
    expect(records[0]?.rank_source).toBe("none");
    expect(records[0]?.recommendation_rank).toBeNull();
    expect(records[0]?.rank_evidence).toBeNull();
    expect(records[0]?.deterministic_rank).toBeNull();
    expect(records[0]?.deterministic_agrees_with_judge).toBeNull();
  });
});
