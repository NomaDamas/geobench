import { randomUUID } from "node:crypto";
import { defineCommand } from "citty";
import type { Tier } from "../config/models";
import { getDb } from "../db/connection";
import {
  ConfigError,
  CostCapError,
  IdempotencyError,
  ValidationError,
} from "../errors";
import { loadProductSpec } from "../loaders/yaml";
import { CostTracker } from "../pipeline/cost";
import { indexRun } from "../pipeline/indexer";
import {
  orchestrateRun,
  type RunConfig,
  type RunResult,
  resumeRun,
} from "../pipeline/orchestrator";
import { anthropicAdapter } from "../providers/anthropic";
import { googleAdapter } from "../providers/google";
import { openaiAdapter } from "../providers/openai";
import { openrouterAdapter } from "../providers/openrouter";
import { perplexityAdapter } from "../providers/perplexity";
import { xaiAdapter } from "../providers/xai";
import { synthesizeQueries } from "../synthesis/synthesizer";
import { type ProviderAdapter, ProviderId } from "../types";
import type { ProductSpec } from "../types/product";
import type { Query } from "../types/query";
import { createLogger } from "../utils/logger";

const log = createLogger("cli/bench");

const ALL_PROVIDER_IDS: ProviderId[] = [
  "openai",
  "anthropic",
  "google",
  "perplexity",
  "xai",
  "openrouter",
];

const ADAPTERS: Record<ProviderId, ProviderAdapter> = {
  openai: openaiAdapter,
  anthropic: anthropicAdapter,
  google: googleAdapter,
  perplexity: perplexityAdapter,
  xai: xaiAdapter,
  openrouter: openrouterAdapter,
};

export function assertProfileReadyForBench(spec: {
  discovery_sources?: string[];
  enriched_profile?: unknown;
}): void {
  if (
    spec.discovery_sources !== undefined &&
    spec.discovery_sources.length > 0 &&
    spec.enriched_profile === undefined
  ) {
    throw new ValidationError(
      "Spec declares discovery_sources but has no enriched_profile. Run `geobench profile <spec>` first to generate the profile.",
      { path: ["enriched_profile"], received: undefined },
    );
  }
}

function parseProviderList(raw: string | undefined): ProviderId[] {
  if (raw === undefined || raw.trim().length === 0) {
    return [...ALL_PROVIDER_IDS];
  }

  const tokens = raw
    .split(",")
    .map((token) => token.trim())
    .filter((token) => token.length > 0);

  const result: ProviderId[] = [];
  for (const token of tokens) {
    const parsed = ProviderId.safeParse(token);
    if (!parsed.success) {
      throw new ValidationError(`Unknown provider id: ${token}`, {
        path: ["providers"],
        received: token,
      });
    }
    if (!result.includes(parsed.data)) {
      result.push(parsed.data);
    }
  }
  return result;
}

function parseMode(raw: string | undefined): "benchmark" | "monitoring" {
  if (raw === undefined || raw === "benchmark") {
    return "benchmark";
  }
  if (raw === "monitoring") {
    return "monitoring";
  }
  throw new ValidationError(
    `Unknown mode: ${raw} (expected "benchmark" or "monitoring")`,
    {
      path: ["mode"],
      received: raw,
    },
  );
}

function parseFloatOrUndefined(
  raw: string | undefined,
  label: string,
): number | undefined {
  if (raw === undefined || raw === "") {
    return undefined;
  }
  const value = Number.parseFloat(raw);
  if (Number.isNaN(value)) {
    throw new ValidationError(`Invalid ${label}: ${raw}`, {
      path: [label],
      received: raw,
    });
  }
  return value;
}

function parseIntOrUndefined(
  raw: string | undefined,
  label: string,
): number | undefined {
  if (raw === undefined || raw === "") {
    return undefined;
  }
  const value = Number.parseInt(raw, 10);
  if (Number.isNaN(value) || value < 0) {
    throw new ValidationError(`Invalid ${label}: ${raw}`, {
      path: [label],
      received: raw,
    });
  }
  return value;
}

function generateRunId(prefix: string): string {
  const ts = new Date().toISOString().replace(/[:.]/g, "-");
  return `${prefix}-${ts}-${randomUUID().slice(0, 8)}`;
}

async function indexRunIntoDb(
  runId: string,
  runsDir: string,
  productName: string,
): Promise<void> {
  try {
    const db = getDb(`${runsDir}/index.db`);
    await indexRun(runId, runsDir, db, { productName });
    log.info({ runId }, "indexed run into dashboard database");
  } catch (error) {
    // indexing failure must not mask a completed run; raw.jsonl stays the source of truth
    log.warn(
      { runId, err: error instanceof Error ? error.message : String(error) },
      "failed to index run into dashboard database (run `geobench db reindex`)",
    );
  }
}

function reportRunResult(result: RunResult): void {
  log.info(
    {
      runId: result.runId,
      status: result.status,
      queryCount: result.queryCount,
      completedCount: result.completedCount,
      failedCount: result.failedCount,
      totalCostUsd: result.totalCostUsd,
    },
    "run finished",
  );
}

export type SynthesisOptionsFromArgs = {
  queryCount?: number;
  personas?: string[];
  intents?: string[];
  languages?: string[];
};

function parseCommaList(raw: string | undefined): string[] | undefined {
  if (raw === undefined) return undefined;
  const parts = raw
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
  return parts.length === 0 ? undefined : parts;
}

export function parseSynthesisOptionsFromArgs(
  args: Record<string, unknown>,
): SynthesisOptionsFromArgs {
  const out: SynthesisOptionsFromArgs = {};

  const queryCount = parseIntOrUndefined(
    args.queries as string | undefined,
    "queries",
  );
  if (queryCount !== undefined) out.queryCount = queryCount;

  const personas = parseCommaList(args.personas as string | undefined);
  if (personas !== undefined) out.personas = personas;

  const intents = parseCommaList(args.intents as string | undefined);
  if (intents !== undefined) out.intents = intents;

  const languages = parseCommaList(args.languages as string | undefined);
  if (languages !== undefined) out.languages = languages;

  return out;
}

export async function buildEstimatePlaceholders(
  spec: ProductSpec,
  explicitCount?: number,
): Promise<Query[]> {
  if (explicitCount !== undefined) {
    return Array.from({ length: explicitCount }, (_, idx) => ({
      id: `estimate-${idx}`,
      text: `estimate placeholder ${idx}`,
      language: "en",
      persona_id: "estimate",
      intent_id: "estimate",
      hash: `estimate-${idx}`,
    }));
  }

  let counter = 0;
  const result = await synthesizeQueries(spec, {
    mockLlm: async () => {
      counter += 1;
      return `estimate placeholder query ${counter}`;
    },
  });
  return result.queries;
}

export const benchCommand = defineCommand({
  meta: {
    name: "bench",
    description:
      "Run a benchmark across configured providers for the given product spec",
  },
  args: {
    product: {
      type: "string",
      required: true,
      description: "Path to the product YAML spec",
    },
    providers: {
      type: "string",
      required: false,
      description: "Comma-separated provider ids (default: all)",
    },
    mode: {
      type: "string",
      required: false,
      description: "Run mode: benchmark | monitoring (default: benchmark)",
    },
    "max-cost": {
      type: "string",
      required: false,
      description: "Hard cost cap in USD",
    },
    "no-embedding": {
      type: "boolean",
      required: false,
      description: "Disable the embedding scorer",
    },
    "redact-pii": {
      type: "boolean",
      default: false,
      required: false,
      description:
        "Redact emails, phone numbers, and Korean resident numbers in stored responses",
    },
    "judge-rate": {
      type: "string",
      required: false,
      description: "LLM judge sample rate between 0 and 1",
    },
    "runs-dir": {
      type: "string",
      required: false,
      description:
        "Directory where run artifacts are written (default: ./runs)",
    },
    "run-id": {
      type: "string",
      required: false,
      description: "Run id (auto-generated if not set)",
    },
    tier: {
      type: "string",
      required: false,
      description: "Model tier: cheap | consumer | premium (default: cheap)",
    },
    shots: {
      type: "string",
      required: false,
      description: "Number of shots per query in monitoring mode (default: 10)",
    },
    "system-prompt-set": {
      type: "string",
      required: false,
      description: "System prompt set id from system-prompts/manifest.json",
    },
    "i-accept-browser-automation-risk": {
      type: "boolean",
      default: false,
      required: false,
      description:
        "Required to use browser: providers (ToS risk acknowledgment)",
    },
    "cost-cap-usd": {
      type: "string",
      required: false,
      description: "Hard cost cap in USD (default: 50)",
    },
    "time-budget-ms": {
      type: "string",
      required: false,
      description: "Wall clock time budget in ms (default: 600000)",
    },
    queries: {
      type: "string",
      required: false,
      description:
        "Total number of queries to synthesize (default: full persona×intent×language×use_case fan-out)",
    },
    personas: {
      type: "string",
      required: false,
      description:
        "Comma-separated persona ids (default: all in src/synthesis/personas.ts)",
    },
    intents: {
      type: "string",
      required: false,
      description:
        "Comma-separated intent ids (default: all in src/synthesis/intents.ts)",
    },
    languages: {
      type: "string",
      required: false,
      description:
        "Comma-separated language codes (default: spec.target_languages)",
    },
  },
  async run({ args }) {
    try {
      const rawProviders = args.providers ?? "";
      const hasBrowserProvider = rawProviders
        .split(",")
        .some((p) => p.trim().startsWith("browser:"));
      if (hasBrowserProvider && !args["i-accept-browser-automation-risk"]) {
        process.stderr.write(
          "ERROR: Browser automation providers require explicit risk acknowledgment.\n" +
            "Pass --i-accept-browser-automation-risk to proceed.\n" +
            "ToS warnings: https://www.perplexity.ai/hub/legal/terms-of-service\n",
        );
        process.exit(1);
      }

      const product = await loadProductSpec(args.product);
      assertProfileReadyForBench(product);
      const providers = parseProviderList(args.providers);
      const mode = parseMode(args.mode);
      const maxCostUsd = parseFloatOrUndefined(
        args["cost-cap-usd"] ?? args["max-cost"],
        "cost-cap-usd",
      );
      const judgeRate = parseFloatOrUndefined(args["judge-rate"], "judge-rate");
      const shots = parseIntOrUndefined(args.shots, "shots");
      const runsDir = args["runs-dir"] ?? "./runs";
      const runId = args["run-id"] ?? generateRunId("bench");
      const tier = (args.tier as Tier | undefined) ?? "cheap";

      const synthesisOptions = parseSynthesisOptionsFromArgs(args);

      const config: RunConfig = {
        runId,
        mode,
        product,
        providers,
        maxCostUsd,
        noEmbedding: args["no-embedding"] === true,
        redactPii: args["redact-pii"] === true,
        judgeRate,
        runsDir,
        tier,
        shots,
        synthesisOptions,
      };

      log.info({ runId, providers, mode, runsDir }, "starting benchmark");
      const result = await orchestrateRun(config, ADAPTERS);
      await indexRunIntoDb(runId, runsDir, product.name);
      reportRunResult(result);
      process.exit(0);
    } catch (error) {
      handleCliError(error);
    }
  },
});

export const resumeCommand = defineCommand({
  meta: {
    name: "resume",
    description:
      "Resume a previously interrupted benchmark run from its existing JSONL state",
  },
  args: {
    "run-id": {
      type: "string",
      required: true,
      description: "Existing run id to resume",
    },
    "runs-dir": {
      type: "string",
      required: false,
      description: "Directory where run artifacts are stored (default: ./runs)",
    },
    product: {
      type: "string",
      required: true,
      description: "Path to the product YAML spec used for the original run",
    },
    providers: {
      type: "string",
      required: false,
      description: "Comma-separated provider ids (default: all)",
    },
    mode: {
      type: "string",
      required: false,
      description: "Run mode: benchmark | monitoring (default: benchmark)",
    },
    "max-cost": {
      type: "string",
      required: false,
      description: "Hard cost cap in USD",
    },
    "no-embedding": {
      type: "boolean",
      required: false,
      description: "Disable the embedding scorer",
    },
    "redact-pii": {
      type: "boolean",
      default: false,
      required: false,
      description:
        "Redact emails, phone numbers, and Korean resident numbers in stored responses",
    },
    "judge-rate": {
      type: "string",
      required: false,
      description: "LLM judge sample rate between 0 and 1",
    },
  },
  async run({ args }) {
    try {
      const product = await loadProductSpec(args.product);
      assertProfileReadyForBench(product);
      const providers = parseProviderList(args.providers);
      const mode = parseMode(args.mode);
      const maxCostUsd = parseFloatOrUndefined(args["max-cost"], "max-cost");
      const judgeRate = parseFloatOrUndefined(args["judge-rate"], "judge-rate");
      const runsDir = args["runs-dir"] ?? "./runs";
      const runId = args["run-id"];

      const config: RunConfig = {
        runId,
        mode,
        product,
        providers,
        maxCostUsd,
        noEmbedding: args["no-embedding"] === true,
        redactPii: args["redact-pii"] === true,
        judgeRate,
        runsDir,
      };

      log.info({ runId, providers, runsDir }, "resuming benchmark");
      const result = await resumeRun(runId, config, ADAPTERS);
      await indexRunIntoDb(runId, runsDir, product.name);
      reportRunResult(result);
      process.exit(0);
    } catch (error) {
      handleCliError(error);
    }
  },
});

export const estimateCommand = defineCommand({
  meta: {
    name: "estimate",
    description:
      "Estimate the cost of a benchmark run without dispatching any providers",
  },
  args: {
    product: {
      type: "string",
      required: true,
      description: "Path to the product YAML spec",
    },
    providers: {
      type: "string",
      required: false,
      description: "Comma-separated provider ids (default: all)",
    },
    queries: {
      type: "string",
      required: false,
      description:
        "Number of queries to assume (default: synthesize from spec)",
    },
  },
  async run({ args }) {
    try {
      const product = await loadProductSpec(args.product);
      assertProfileReadyForBench(product);
      const providers = parseProviderList(args.providers);
      const queryCount = parseIntOrUndefined(args.queries, "queries");

      const queries = await buildEstimatePlaceholders(product, queryCount);

      const tracker = new CostTracker();
      const estimate = tracker.estimate(queries, providers);

      log.info(
        {
          totalUsd: estimate.totalUsd,
          providerCount: estimate.providerCount,
          queryCount: estimate.queryCount,
          perProvider: estimate.perProvider,
        },
        "cost estimate",
      );
      process.exit(0);
    } catch (error) {
      handleCliError(error);
    }
  },
});

function handleCliError(error: unknown): never {
  if (error instanceof CostCapError) {
    log.error({ err: error.toJSON() }, "cost cap reached");
    process.exit(2);
  }
  if (error instanceof IdempotencyError) {
    log.error(
      { err: error.toJSON() },
      "run already exists; pass --run-id to resume or use a fresh id",
    );
    process.exit(3);
  }
  if (error instanceof ValidationError || error instanceof ConfigError) {
    log.error(
      {
        err:
          error instanceof ValidationError
            ? error.toJSON()
            : { name: error.name, message: error.message },
      },
      error.message,
    );
    process.exit(1);
  }
  if (error instanceof Error) {
    log.error(
      { err: { name: error.name, message: error.message } },
      "command failed",
    );
    process.exit(1);
  }
  log.error({ err: error }, "command failed with unknown error");
  process.exit(1);
}
