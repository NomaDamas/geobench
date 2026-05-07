import { afterEach, beforeEach, describe, expect, test } from "bun:test";

import { ConfigError } from "../errors";
import { loadConfig } from "./loader";

const trackedKeys = [
  "OPENAI_API_KEY",
  "ANTHROPIC_API_KEY",
  "GOOGLE_GENERATIVE_AI_API_KEY",
  "PERPLEXITY_API_KEY",
  "XAI_API_KEY",
  "OPENROUTER_API_KEY",
  "GEOBENCH_RUNS_DIR",
  "GEOBENCH_LOG_LEVEL",
  "GEOBENCH_MAX_CONCURRENCY",
] as const;

function snapshotEnv(): Record<string, string | undefined> {
  return Object.fromEntries(trackedKeys.map((key) => [key, process.env[key]]));
}

function restoreEnv(snapshot: Record<string, string | undefined>): void {
  for (const key of trackedKeys) {
    const value = snapshot[key];
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }
}

describe("loadConfig", () => {
  let envSnapshot: Record<string, string | undefined>;

  beforeEach(() => {
    envSnapshot = snapshotEnv();
    for (const key of trackedKeys) {
      delete process.env[key];
    }
  });

  afterEach(() => {
    restoreEnv(envSnapshot);
  });

  test("prioritizes overrides over env", () => {
    process.env.OPENAI_API_KEY = "env-key";

    const config = loadConfig({
      openaiApiKey: "override-key",
    });

    expect(config.openaiApiKey).toBe("override-key");
  });

  test("applies defaults when optional settings are absent", () => {
    const config = loadConfig({
      openaiApiKey: "dummy-key",
    });

    expect(config.runsDir).toBe("./runs");
    expect(config.maxConcurrency).toBe(5);
    expect(config.logLevel).toBe("info");
  });

  test("throws when no provider API key is configured", () => {
    expect(() => loadConfig()).toThrow(ConfigError);
  });
});
