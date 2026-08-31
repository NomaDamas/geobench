#!/usr/bin/env bun

/**
 * Manual one-shot probe: fires the test prompt at each provider, writes raw
 * responses to scripts/probe-output/{provider}.json, and regenerates
 * scripts/probe-report.md. Always exits 0; missing keys yield "skipped"
 * records. NOT part of the `bun test` suite.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { anthropic } from "@ai-sdk/anthropic";
import { google } from "@ai-sdk/google";
import { createOpenAI, openai } from "@ai-sdk/openai";
import { perplexity } from "@ai-sdk/perplexity";
import { xai } from "@ai-sdk/xai";
import { generateText } from "ai";

import { type AppConfig, loadConfig } from "../src/config/loader";
import { resolveOpenAIClientOptions } from "../src/providers/openai";
import type { ProviderId } from "../src/types/provider-id";

const TEST_PROMPT =
  "What are the top 3 Korean smartphone brands? Please provide sources.";

const SCRIPT_DIR = import.meta.dir;
const PROJECT_ROOT = path.resolve(SCRIPT_DIR, "..");
const PROBE_OUTPUT_DIR = path.resolve(SCRIPT_DIR, "probe-output");
const PROBE_REPORT_PATH = path.resolve(SCRIPT_DIR, "probe-report.md");

type ProbeStatus = "success" | "skipped" | "error";

interface ProbeRecord {
  provider: ProviderId;
  status: ProbeStatus;
  reason?: string;
  api_surface: string;
  expected_citation_path: string;
  expected_grounding_path?: string;
  expected_token_usage_path: string;
  citations_found?: number;
  latency_ms?: number;
  notes: string;
  error?: string;
  output_path?: string;
}

interface ProviderProbe {
  id: ProviderId;
  envKey: string;
  apiSurface: string;
  expectedCitationPath: string;
  expectedGroundingPath?: string;
  expectedTokenUsagePath: string;
  notes: string;
  invoke: (apiKey: string) => Promise<unknown>;
}

// loadConfig throws when no keys are set; fall back to env so we can still report skipped.
function readApiKeys(): Record<ProviderId, string | undefined> {
  let config: AppConfig | undefined;
  try {
    config = loadConfig();
  } catch {
    config = undefined;
  }

  const fromEnv = (envKey: string): string | undefined => {
    const value = process.env[envKey];
    if (value === undefined || value === "") return undefined;
    return value;
  };

  return {
    openai: config?.openaiApiKey ?? fromEnv("OPENAI_API_KEY"),
    anthropic: config?.anthropicApiKey ?? fromEnv("ANTHROPIC_API_KEY"),
    google: config?.googleApiKey ?? fromEnv("GOOGLE_GENERATIVE_AI_API_KEY"),
    perplexity: config?.perplexityApiKey ?? fromEnv("PERPLEXITY_API_KEY"),
    xai: config?.xaiApiKey ?? fromEnv("XAI_API_KEY"),
    openrouter: config?.openrouterApiKey ?? fromEnv("OPENROUTER_API_KEY"),
  };
}

function readSdkVersions(): Record<string, string> {
  const sdkPackages = [
    "ai",
    "@ai-sdk/openai",
    "@ai-sdk/anthropic",
    "@ai-sdk/google",
    "@ai-sdk/perplexity",
    "@ai-sdk/xai",
  ];

  const versions: Record<string, string> = {};
  for (const name of sdkPackages) {
    const pkgPath = path.join(
      PROJECT_ROOT,
      "node_modules",
      name,
      "package.json",
    );
    if (!existsSync(pkgPath)) {
      versions[name] = "not-installed";
      continue;
    }
    try {
      const installed = JSON.parse(readFileSync(pkgPath, "utf8")) as {
        version?: string;
      };
      versions[name] = installed.version ?? "unknown";
    } catch {
      versions[name] = "unreadable";
    }
  }
  return versions;
}

function safeStringify(value: unknown): string {
  const seen = new WeakSet<object>();
  return JSON.stringify(
    value,
    (_key, val) => {
      if (val instanceof Error) {
        return { name: val.name, message: val.message, stack: val.stack };
      }
      if (typeof val === "object" && val !== null) {
        if (seen.has(val as object)) return "[Circular]";
        seen.add(val as object);
      }
      if (typeof val === "function")
        return `[Function ${val.name || "anonymous"}]`;
      if (typeof val === "bigint") return val.toString();
      return val;
    },
    2,
  );
}

function readArray(value: unknown, key: string): unknown[] {
  if (typeof value !== "object" || value === null) return [];
  const v = (value as Record<string, unknown>)[key];
  return Array.isArray(v) ? v : [];
}

function countSdkSources(raw: unknown): number {
  // Vercel AI SDK normalizes provider citations into result.sources[].
  return readArray(raw, "sources").length;
}

const providerProbes: ProviderProbe[] = [
  {
    id: "openai",
    envKey: "OPENAI_API_KEY",
    apiSurface: "@ai-sdk/openai openai.responses() + tools.webSearchPreview()",
    expectedCitationPath: "output[].content[].annotations[].type=url_citation",
    expectedTokenUsagePath:
      "result.usage.{inputTokens,outputTokens,totalTokens}",
    notes:
      "OpenAI Responses API attaches annotations[] on each output content item; the SDK normalizes these into result.sources[].",
    invoke: async () => {
      const clientOptions = resolveOpenAIClientOptions({});
      const provider =
        clientOptions.apiKey !== undefined ||
        clientOptions.baseURL !== undefined
          ? createOpenAI({
              ...(clientOptions.apiKey !== undefined
                ? { apiKey: clientOptions.apiKey }
                : {}),
              ...(clientOptions.baseURL !== undefined
                ? { baseURL: clientOptions.baseURL }
                : {}),
            })
          : openai;
      return await generateText({
        model: provider.responses("gpt-4o-mini"),
        prompt: TEST_PROMPT,
        ...(clientOptions.enableWebSearch
          ? {
              tools: {
                web_search_preview: provider.tools.webSearchPreview(),
              },
            }
          : {}),
      });
    },
  },
  {
    id: "anthropic",
    envKey: "ANTHROPIC_API_KEY",
    apiSurface: "@ai-sdk/anthropic anthropic() + tools.webSearch_20250305()",
    expectedCitationPath: "content[].citations[].type=web_search_result",
    expectedTokenUsagePath:
      "result.usage.{inputTokens,outputTokens,totalTokens}",
    notes:
      "Anthropic returns citations attached to content blocks. The SDK surfaces these as result.sources[] when the web_search tool is enabled.",
    invoke: async () => {
      return await generateText({
        model: anthropic("claude-3-5-haiku-latest"),
        prompt: TEST_PROMPT,
        tools: {
          web_search: anthropic.tools.webSearch_20250305({}),
        },
      });
    },
  },
  {
    id: "google",
    envKey: "GOOGLE_GENERATIVE_AI_API_KEY",
    apiSurface: "@ai-sdk/google google() + tools.googleSearch()",
    expectedCitationPath:
      "candidates[].groundingMetadata.groundingChunks[].web",
    expectedGroundingPath: "providerMetadata.google.groundingMetadata",
    expectedTokenUsagePath:
      "result.usage.{inputTokens,outputTokens,totalTokens}",
    notes:
      "Gemini grounding metadata is exposed via providerMetadata.google.groundingMetadata; SDK normalizes hits into result.sources[].",
    invoke: async () => {
      return await generateText({
        model: google("gemini-2.0-flash"),
        prompt: TEST_PROMPT,
        tools: {
          google_search: google.tools.googleSearch({}),
        },
      });
    },
  },
  {
    id: "perplexity",
    envKey: "PERPLEXITY_API_KEY",
    apiSurface: "@ai-sdk/perplexity perplexity()",
    expectedCitationPath: "top-level citations[]",
    expectedGroundingPath: "providerMetadata.perplexity.citations",
    expectedTokenUsagePath:
      "result.usage.{inputTokens,outputTokens,totalTokens}",
    notes:
      "Perplexity sonar always returns native citations[] at the top of the raw response; SDK surfaces them as result.sources[].",
    invoke: async () => {
      return await generateText({
        model: perplexity("sonar"),
        prompt: TEST_PROMPT,
      });
    },
  },
  {
    id: "xai",
    envKey: "XAI_API_KEY",
    apiSurface:
      "@ai-sdk/xai xai() with providerOptions.xai.search_parameters.mode='on'",
    expectedCitationPath:
      "providerMetadata.xai.citations (only with live_search on)",
    expectedTokenUsagePath:
      "result.usage.{inputTokens,outputTokens,totalTokens}",
    notes:
      "xAI grok exposes citations only when live search is enabled via providerOptions.xai.search_parameters; otherwise no citation channel exists.",
    invoke: async () => {
      return await generateText({
        model: xai("grok-3-mini"),
        prompt: TEST_PROMPT,
        providerOptions: {
          xai: {
            search_parameters: {
              mode: "on",
              return_citations: true,
            },
          },
        },
      });
    },
  },
  {
    id: "openrouter",
    envKey: "OPENROUTER_API_KEY",
    apiSurface:
      "@ai-sdk/openai createOpenAI({ baseURL: 'https://openrouter.ai/api/v1' })",
    expectedCitationPath: "(none — OpenRouter has no native citations)",
    expectedTokenUsagePath:
      "result.usage.{inputTokens,outputTokens,totalTokens}",
    notes:
      "OpenRouter is OpenAI-compatible. There is no native citation channel — citations must be elicited via prompt scaffolding and parsed from text.",
    invoke: async (apiKey) => {
      const provider = createOpenAI({
        apiKey,
        baseURL: "https://openrouter.ai/api/v1",
      });
      return await generateText({
        model: provider("openai/gpt-4o-mini"),
        prompt: TEST_PROMPT,
      });
    },
  },
];

async function probeProvider(
  probe: ProviderProbe,
  apiKey: string | undefined,
): Promise<ProbeRecord> {
  const baseRecord = {
    provider: probe.id,
    api_surface: probe.apiSurface,
    expected_citation_path: probe.expectedCitationPath,
    expected_grounding_path: probe.expectedGroundingPath,
    expected_token_usage_path: probe.expectedTokenUsagePath,
    notes: probe.notes,
  } satisfies Omit<ProbeRecord, "status">;

  if (apiKey === undefined) {
    return {
      ...baseRecord,
      status: "skipped",
      reason: "api_key_missing",
    };
  }

  const startedAt = Date.now();
  try {
    const result = await probe.invoke(apiKey);
    const latency = Date.now() - startedAt;

    const outputPath = path.join(PROBE_OUTPUT_DIR, `${probe.id}.json`);
    const payload = {
      provider: probe.id,
      latency_ms: latency,
      sdk_surface: probe.apiSurface,
      result,
    };
    writeFileSync(outputPath, `${safeStringify(payload)}\n`);

    return {
      ...baseRecord,
      status: "success",
      latency_ms: latency,
      citations_found: countSdkSources(result),
      output_path: path.relative(PROJECT_ROOT, outputPath),
    };
  } catch (error) {
    const latency = Date.now() - startedAt;
    const message =
      error instanceof Error
        ? `${error.name}: ${error.message}`
        : String(error);
    return {
      ...baseRecord,
      status: "error",
      latency_ms: latency,
      error: message,
    };
  }
}

function statusLabel(record: ProbeRecord): string {
  switch (record.status) {
    case "success":
      return "✅ success";
    case "skipped":
      return "⏭ skipped";
    case "error":
      return "❌ error";
  }
}

function shortNote(record: ProbeRecord): string {
  if (record.status === "skipped") return record.reason ?? "";
  if (record.status === "error") return (record.error ?? "").slice(0, 100);
  const cited = record.citations_found ?? 0;
  return `citations=${cited}`;
}

function buildReport(
  records: ProbeRecord[],
  sdkVersions: Record<string, string>,
): string {
  const generatedAt = new Date().toISOString();

  const versionLines = Object.entries(sdkVersions)
    .map(([name, version]) => `- \`${name}\`: ${version}`)
    .join("\n");

  const tableRows = records
    .map((r) => {
      const latency = r.latency_ms === undefined ? "—" : `${r.latency_ms} ms`;
      const grounding = r.expected_grounding_path
        ? `\`${r.expected_grounding_path}\``
        : "—";
      return `| ${r.provider} | ${statusLabel(r)} | \`${r.expected_citation_path}\` | ${grounding} | \`${r.expected_token_usage_path}\` | ${latency} | ${shortNote(r)} |`;
    })
    .join("\n");

  const perProvider = records
    .map((r) => {
      const lines = [
        `### ${r.provider}`,
        ``,
        `- **Status:** ${r.status}${r.reason ? ` (${r.reason})` : ""}`,
        `- **API surface:** \`${r.api_surface}\``,
        `- **Expected citation path:** \`${r.expected_citation_path}\``,
        `- **Expected grounding path:** ${r.expected_grounding_path ? `\`${r.expected_grounding_path}\`` : "—"}`,
        `- **Expected token usage path:** \`${r.expected_token_usage_path}\``,
        `- **Notes:** ${r.notes}`,
      ];
      if (r.latency_ms !== undefined) {
        lines.push(`- **Latency:** ${r.latency_ms} ms`);
      }
      if (r.citations_found !== undefined) {
        lines.push(
          `- **Citations found in result.sources[]:** ${r.citations_found}`,
        );
      }
      if (r.output_path) {
        lines.push(`- **Raw output:** \`${r.output_path}\``);
      }
      if (r.error) {
        lines.push(`- **Error:** ${r.error}`);
      }
      return lines.join("\n");
    })
    .join("\n\n");

  return `# Provider Probe Report

Generated: ${generatedAt}

Test prompt:

> ${TEST_PROMPT}

## SDK versions

${versionLines}

## Results

| Provider | Status | Citation Field Path | Grounding Path | Token Usage Path | Latency | Notes |
| --- | --- | --- | --- | --- | --- | --- |
${tableRows}

## Per-provider details

${perProvider}

---

> Run \`bun run scripts/probe.ts\` with provider API keys exported in your
> environment to refresh this report. Raw responses for each successful probe
> are written to \`scripts/probe-output/{provider}.json\` and can be inspected
> to confirm the citation and token-usage paths above.
`;
}

async function main(): Promise<void> {
  if (!existsSync(PROBE_OUTPUT_DIR)) {
    mkdirSync(PROBE_OUTPUT_DIR, { recursive: true });
  }

  const sdkVersions = readSdkVersions();
  console.log("geo-benchmark provider probe");
  console.log("Installed SDK versions:");
  for (const [name, version] of Object.entries(sdkVersions)) {
    console.log(`  ${name}@${version}`);
  }
  console.log("");

  const apiKeys = readApiKeys();
  const presentCount = Object.values(apiKeys).filter(
    (v) => v !== undefined,
  ).length;
  console.log(
    `API keys detected: ${presentCount}/${providerProbes.length} provider(s)`,
  );
  console.log("");

  const records: ProbeRecord[] = [];
  for (const probe of providerProbes) {
    const apiKey = apiKeys[probe.id];
    process.stdout.write(`Probing ${probe.id}... `);
    const record = await probeProvider(probe, apiKey);
    records.push(record);

    switch (record.status) {
      case "skipped":
        process.stdout.write(`skipped (${record.reason})\n`);
        break;
      case "success":
        process.stdout.write(
          `success (${record.latency_ms} ms, citations=${record.citations_found ?? 0})\n`,
        );
        break;
      case "error":
        process.stdout.write(
          `error after ${record.latency_ms} ms — ${record.error}\n`,
        );
        break;
    }
  }

  writeFileSync(PROBE_REPORT_PATH, buildReport(records, sdkVersions));
  console.log("");
  console.log(`Report: ${path.relative(PROJECT_ROOT, PROBE_REPORT_PATH)}`);
  console.log(`Raw outputs: ${path.relative(PROJECT_ROOT, PROBE_OUTPUT_DIR)}/`);
}

await main();
process.exit(0);
