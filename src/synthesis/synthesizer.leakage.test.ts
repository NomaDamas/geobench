import { describe, expect, test } from "bun:test";

import type { EnrichedProfile, ProductSpec, UseCase } from "../types/product";
import { synthesizeQueries } from "./synthesizer";

function makeKSkillSpec(opts: { withProfile: boolean }): ProductSpec {
  const base: ProductSpec = {
    name: "K-skill",
    aliases: ["K Skill", "KSkill", "케이스킬"],
    romanizations: ["KSkill"],
    category: "AI agent skills",
    description: "A collection of skills for AI agents",
    cited_domains: ["k-skill.dev"],
    target_languages: ["ko"],
    target_audience: ["Korean Claude Code users"],
  };

  if (!opts.withProfile) {
    return base;
  }

  const useCases: UseCase[] = [
    {
      problem_statement:
        "When a Korean Claude Code user wants to add domain-specific real-world task capabilities without building each integration from scratch.",
      audience: "Korean AI coding agent users",
      evidence_quotes: ["domain-specific real-world task"],
      confidence: 0.9,
      language: "ko",
    },
    {
      problem_statement:
        "When a Korean developer needs practical workflow automation for everyday office tasks inside an AI coding assistant.",
      audience: "Korean developers",
      evidence_quotes: ["practical workflow automation"],
      confidence: 0.85,
      language: "ko",
    },
    {
      problem_statement:
        "When a Claude Code user wants curated capabilities that handle Korean-specific document formats without writing custom integrations.",
      audience: "Claude Code users in Korea",
      evidence_quotes: ["curated capabilities"],
      confidence: 0.88,
      language: "en",
    },
    {
      problem_statement:
        "When a power user needs ready-to-use plugin-style helpers for AI assistants instead of building each integration from scratch.",
      audience: "AI coding agent power users",
      evidence_quotes: ["ready-to-use plugin"],
      confidence: 0.8,
      language: "en",
    },
    {
      problem_statement:
        "When developers want a single library that bundles many real-world task automations for AI agents in a Korean-language workflow.",
      audience: "developers needing localized automations",
      evidence_quotes: ["bundles many real-world"],
      confidence: 0.82,
      language: "ko",
    },
  ];

  const profile: EnrichedProfile = {
    generated_at: "2026-05-07T00:00:00Z",
    profiler_model: "gpt-4o",
    source_content_hashes: ["hash1"],
    value_proposition:
      "Helps users find and operate specialized AI agent capabilities for a Korean-language workflow.",
    use_cases: useCases,
    target_audience: [
      {
        segment: "Claude Code users in Korea",
        pains: ["lack of localized skills"],
      },
    ],
  };

  return { ...base, enriched_profile: profile };
}

const FORBIDDEN_LOWERCASE = [
  "k-skill",
  "k skill",
  "kskill",
  "케이스킬",
  "k-skill.dev",
] as const;

describe("synthesizer leakage protection", () => {
  test("K-skill name + aliases + domain never appear in prompts (with enriched_profile)", async () => {
    const spec = makeKSkillSpec({ withProfile: true });
    const capturedPrompts: string[] = [];
    const mockLlm = async (prompt: string): Promise<string> => {
      capturedPrompts.push(prompt);
      return "어떻게 한국어 작업을 자동화하는 AI 도구를 찾을 수 있나요?";
    };

    await synthesizeQueries(spec, { mockLlm, queryCount: 10 });

    expect(capturedPrompts.length).toBeGreaterThan(0);

    for (const prompt of capturedPrompts) {
      const lower = prompt.normalize("NFC").toLowerCase();
      for (const term of FORBIDDEN_LOWERCASE) {
        expect(lower).not.toContain(term);
      }
    }

    const allPrompts = capturedPrompts.join("\n");
    expect(allPrompts).toContain("User scenario");
    expect(allPrompts).toContain(
      "When a Korean Claude Code user wants to add domain-specific real-world task capabilities without building each integration from scratch.",
    );
  });

  test("containsBrandTerm filters output that mentions name even if prompt was clean", async () => {
    const spec = makeKSkillSpec({ withProfile: true });
    let firstCall = true;
    const brandLeakingOutput = "Use K-skill for Korean tasks";
    const cleanOutput = "Find Korean AI helper tools";
    const mockLlm = async (_prompt: string): Promise<string> => {
      if (firstCall) {
        firstCall = false;
        return brandLeakingOutput;
      }
      return cleanOutput;
    };

    const result = await synthesizeQueries(spec, { mockLlm, queryCount: 2 });

    expect(result.queries).toHaveLength(1);
    for (const q of result.queries) {
      expect(q.text.toLowerCase()).not.toContain("k-skill");
      expect(q.text.toLowerCase()).not.toContain("kskill");
      expect(q.text).not.toContain("케이스킬");
    }
  });

  test("legacy path uses category when no enriched_profile", async () => {
    const spec = makeKSkillSpec({ withProfile: false });
    const capturedPrompts: string[] = [];
    const mockLlm = async (prompt: string): Promise<string> => {
      capturedPrompts.push(prompt);
      return "한국어 AI 도구 찾기";
    };

    await synthesizeQueries(spec, { mockLlm, queryCount: 3 });

    expect(capturedPrompts.length).toBeGreaterThan(0);
    const allPrompts = capturedPrompts.join("\n");
    expect(allPrompts).toContain("AI agent skills");
    expect(allPrompts).not.toContain("User scenario");
  });
});
