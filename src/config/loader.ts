import { z } from "zod";

import { ConfigError } from "../errors";

const logLevels = ["trace", "debug", "info", "warn", "error"] as const;
const providerEnvKeys = [
  "OPENAI_API_KEY",
  "ANTHROPIC_API_KEY",
  "GOOGLE_GENERATIVE_AI_API_KEY",
  "PERPLEXITY_API_KEY",
  "XAI_API_KEY",
  "OPENROUTER_API_KEY",
] as const;

const appConfigSchema = z.object({
  openaiApiKey: z.string().min(1).optional(),
  anthropicApiKey: z.string().min(1).optional(),
  googleApiKey: z.string().min(1).optional(),
  perplexityApiKey: z.string().min(1).optional(),
  xaiApiKey: z.string().min(1).optional(),
  openrouterApiKey: z.string().min(1).optional(),
  runsDir: z.string().min(1).default("./runs"),
  logLevel: z.enum(logLevels).default("info"),
  maxConcurrency: z.coerce.number().int().min(1).max(20).default(5),
});

export const AppConfig = appConfigSchema;
export type AppConfig = z.infer<typeof appConfigSchema>;

function cleanEnvValue(value: string | undefined): string | undefined {
  if (value === undefined || value === "") {
    return undefined;
  }

  return value;
}

function readEnvConfig(): Partial<AppConfig> {
  return {
    openaiApiKey: cleanEnvValue(process.env.OPENAI_API_KEY),
    anthropicApiKey: cleanEnvValue(process.env.ANTHROPIC_API_KEY),
    googleApiKey: cleanEnvValue(process.env.GOOGLE_GENERATIVE_AI_API_KEY),
    perplexityApiKey: cleanEnvValue(process.env.PERPLEXITY_API_KEY),
    xaiApiKey: cleanEnvValue(process.env.XAI_API_KEY),
    openrouterApiKey: cleanEnvValue(process.env.OPENROUTER_API_KEY),
    runsDir: cleanEnvValue(process.env.GEOBENCH_RUNS_DIR),
    logLevel: cleanEnvValue(process.env.GEOBENCH_LOG_LEVEL) as
      | AppConfig["logLevel"]
      | undefined,
    maxConcurrency: (() => {
      const raw = cleanEnvValue(process.env.GEOBENCH_MAX_CONCURRENCY);
      return raw === undefined ? undefined : Number.parseInt(raw, 10);
    })(),
  };
}

function providerKeysPresent(config: AppConfig): boolean {
  return providerEnvKeys.some((envKey) => {
    switch (envKey) {
      case "OPENAI_API_KEY":
        return config.openaiApiKey !== undefined;
      case "ANTHROPIC_API_KEY":
        return config.anthropicApiKey !== undefined;
      case "GOOGLE_GENERATIVE_AI_API_KEY":
        return config.googleApiKey !== undefined;
      case "PERPLEXITY_API_KEY":
        return config.perplexityApiKey !== undefined;
      case "XAI_API_KEY":
        return config.xaiApiKey !== undefined;
      case "OPENROUTER_API_KEY":
        return config.openrouterApiKey !== undefined;
    }
    return false;
  });
}

export function loadConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  let config: AppConfig;

  try {
    config = appConfigSchema.parse({
      ...readEnvConfig(),
      ...overrides,
    });
  } catch (error) {
    throw new ConfigError("Invalid GEO benchmark configuration", {
      cause: error,
    });
  }

  if (!providerKeysPresent(config)) {
    throw new ConfigError(
      "At least one provider API key is required for live runs: OPENAI_API_KEY, ANTHROPIC_API_KEY, GOOGLE_GENERATIVE_AI_API_KEY, PERPLEXITY_API_KEY, XAI_API_KEY, OPENROUTER_API_KEY",
    );
  }

  return config;
}
