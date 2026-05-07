import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { dump as yamlDump, load as yamlLoad } from "js-yaml";

import { profile } from "../profiling/profiler";
import type { ProductSpec, UseCase } from "../types/product";
import { writeEnrichedProfileToYaml } from "./profile";

type MockResponse = {
  ok: boolean;
  status: number;
  body: string;
};

const SOURCE_URL = "https://example.com/readme";

const SOURCE_TEXT = [
  "Developers need reusable real-world task skills for coding agents.",
  "Teams want official-data lookups without writing every integration from scratch.",
  "Product managers compare vertical agent workflows before prioritizing automation.",
  "Support teams answer Korean public-service questions with safer source-grounded checks.",
  "Solo builders need packaged workflows that run locally and protect sensitive context.",
  "Operators monitor reservations, deliveries, weather, and transit from one agent interface.",
  "Researchers audit domain-specific prompts and cite exact public sources.",
].join("\n");

describe("profile CLI yaml round-trip", () => {
  test("writeEnrichedProfileToYaml preserves other top-level keys and adds enriched_profile", async () => {
    const specPath = writeTempSpecYaml();
    const originalText = readFileSync(specPath, "utf8");

    const result = await profile(makeSpec(), {
      mockFetcher: makeFetcher({
        [SOURCE_URL]: { ok: true, status: 200, body: html(SOURCE_TEXT) },
      }),
      mockLlm: async () => profileJson(makeUseCases()),
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    writeEnrichedProfileToYaml(specPath, result.profile);

    const updatedText = readFileSync(specPath, "utf8");
    expect(updatedText).not.toBe(originalText);

    const reloaded = yamlLoad(updatedText) as Record<string, unknown>;
    expect(reloaded.name).toBe("Example Skill Pack");
    expect(reloaded.aliases).toEqual(["ExamplePack"]);
    expect(reloaded.romanizations).toEqual([]);
    expect(reloaded.description).toBe(
      "Reusable task workflows for AI coding agents.",
    );
    expect(reloaded.cited_domains).toEqual(["example.com"]);
    expect(reloaded.target_languages).toEqual(["en", "ko"]);
    expect(reloaded.target_audience).toEqual(["developers"]);
    expect(reloaded.discovery_sources).toEqual([SOURCE_URL]);

    const enriched = reloaded.enriched_profile as Record<string, unknown>;
    expect(enriched).toBeDefined();
    expect(typeof enriched.value_proposition).toBe("string");
    expect(Array.isArray(enriched.use_cases)).toBe(true);
    expect((enriched.use_cases as unknown[]).length).toBeGreaterThanOrEqual(5);
    expect(Array.isArray(enriched.target_audience)).toBe(true);
    expect(Array.isArray(enriched.source_content_hashes)).toBe(true);
    expect(typeof enriched.generated_at).toBe("string");
    expect(typeof enriched.profiler_model).toBe("string");
  });

  test("dry-run path: profile() runs but file is not mutated when writer is skipped", async () => {
    const specPath = writeTempSpecYaml();
    const originalText = readFileSync(specPath, "utf8");

    const result = await profile(makeSpec(), {
      mockFetcher: makeFetcher({
        [SOURCE_URL]: { ok: true, status: 200, body: html(SOURCE_TEXT) },
      }),
      mockLlm: async () => profileJson(makeUseCases()),
    });

    expect(result.ok).toBe(true);

    const afterText = readFileSync(specPath, "utf8");
    expect(afterText).toBe(originalText);
  });

  test("spec without discovery_sources fails immediately with explanatory reason", async () => {
    const result = await profile(
      makeSpec({ discovery_sources: undefined }),
      {
        mockFetcher: makeFetcher({}),
        mockLlm: async () => profileJson(makeUseCases()),
      },
    );

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toMatch(/no discovery_sources/i);
    }
  });
});

function writeTempSpecYaml(): string {
  const dir = mkdtempSync(join(tmpdir(), "profile-cli-"));
  const filePath = join(dir, "spec.yaml");
  const body = yamlDump(
    {
      name: "Example Skill Pack",
      aliases: ["ExamplePack"],
      romanizations: [],
      category: "agent tooling",
      description: "Reusable task workflows for AI coding agents.",
      cited_domains: ["example.com"],
      target_languages: ["en", "ko"],
      target_audience: ["developers"],
      discovery_sources: [SOURCE_URL],
    },
    { lineWidth: 120, noRefs: true },
  );
  writeFileSync(filePath, body, "utf8");
  return filePath;
}

function makeSpec(overrides: Partial<ProductSpec> = {}): ProductSpec {
  return {
    name: "Example Skill Pack",
    aliases: ["ExamplePack"],
    romanizations: [],
    category: "agent tooling",
    description: "Reusable task workflows for AI coding agents.",
    cited_domains: ["example.com"],
    target_languages: ["en", "ko"],
    target_audience: ["developers"],
    discovery_sources: [SOURCE_URL],
    ...overrides,
  };
}

function makeFetcher(routes: Record<string, MockResponse>): typeof fetch {
  const fn = async (input: Request | URL | string) => {
    const url = typeof input === "string" ? input : input.toString();
    const response = routes[url];
    if (response === undefined) {
      return { ok: false, status: 404, text: async () => "" } as unknown as Response;
    }
    return {
      ok: response.ok,
      status: response.status,
      text: async () => response.body,
    } as unknown as Response;
  };
  return fn as unknown as typeof fetch;
}

function html(text: string): string {
  return `<html><body><main>${text}</main></body></html>`;
}

function profileJson(useCases: UseCase[]): string {
  return JSON.stringify({
    value_proposition:
      "A reusable workflow library helps agent users automate source-grounded real-world tasks.",
    use_cases: useCases,
    target_audience: [
      {
        segment: "AI agent builders",
        pains: ["manual integrations", "source-grounding burden"],
      },
    ],
  });
}

function makeUseCases(quotes: string[] = SOURCE_TEXT.split("\n")): UseCase[] {
  return quotes.map((quote, index) => ({
    problem_statement: `When a user needs workflow support for scenario ${index + 1} without custom integration work.`,
    audience: "AI workflow operator",
    evidence_quotes: [quote],
    confidence: 0.85,
    language: "en",
  }));
}
