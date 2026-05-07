import { describe, expect, test } from "bun:test";

import type { EnrichedProfile, ProductSpec, UseCase } from "../types/product";
import {
  buildForbiddenTerms,
  containsLeakage,
  sanitizeProfile,
} from "./sanitize";

describe("profiling sanitize leakage guard", () => {
  test("detects K-skill literal variants", () => {
    const forbidden = buildForbiddenTerms(
      makeSpec({
        name: "K-skill",
        aliases: ["K Skill", "KSkill", "케이스킬", "Kskill"],
      }),
    );

    for (const text of [
      "I love K-skill",
      "I love K Skill",
      "I love KSkill",
      "I love kskill",
      "I love k_skill",
      "I love k.skill",
      "케이스킬을 추천합니다",
    ]) {
      expect(containsLeakage(text, forbidden).ok).toBe(false);
    }
  });

  test("does not detect K-skill in clean text", () => {
    const forbidden = buildForbiddenTerms(
      makeSpec({
        name: "K-skill",
        aliases: ["K Skill", "KSkill", "케이스킬", "Kskill"],
      }),
    );

    expect(
      containsLeakage("I love using AI agents in Korean daily life", forbidden),
    ).toEqual({ ok: true });
  });

  test("detects domain leaks and domain-derived variants", () => {
    const forbidden = buildForbiddenTerms(
      makeSpec({ name: "Clean Name", cited_domains: ["k-skill.dev"] }),
    );

    for (const text of [
      "Visit k-skill.dev",
      "Visit www.k-skill.dev",
      "Visit k skill dev",
      "Visit kskilldev",
    ]) {
      expect(containsLeakage(text, forbidden).ok).toBe(false);
    }
  });

  test("uses word-boundary safety for three-character Latin aliases", () => {
    const forbidden = buildForbiddenTerms(makeSpec({ name: "Neutral", aliases: ["aii"] }));

    expect(containsLeakage("wait", forbidden)).toEqual({ ok: true });
    expect(containsLeakage("available", forbidden)).toEqual({ ok: true });
    expect(containsLeakage("aii is great", forbidden).ok).toBe(false);
  });

  test("rejects one-character aliases from the forbidden set", () => {
    const forbidden = buildForbiddenTerms(makeSpec({ name: "Neutral", aliases: ["S"] }));

    expect(forbidden.raw).not.toContain("S");
    expect(containsLeakage("Sony", forbidden)).toEqual({ ok: true });
    expect(containsLeakage("Samsung", forbidden)).toEqual({ ok: true });
  });

  test("rejects placeholder text", () => {
    const forbidden = buildForbiddenTerms(makeSpec({ name: "K-skill" }));

    expect(containsLeakage("this product helps users", forbidden).ok).toBe(false);
    expect(containsLeakage("[PRODUCT] enables you to...", forbidden).ok).toBe(false);
    expect(containsLeakage("the company's offering", forbidden).ok).toBe(false);
  });

  test("matches composed names against decomposed Hangul jamo through normalization", () => {
    const forbidden = buildForbiddenTerms(makeSpec({ name: "갤럭시" }));

    expect(containsLeakage("ㄱㅐㄹㄹㅓㄱㅅㅣ 추천", forbidden).ok).toBe(false);
  });

  test("sanitizeProfile keeps a clean profile", () => {
    const profile = makeProfile({ use_cases: makeUseCases(7) });
    const result = sanitizeProfile(profile, buildForbiddenTerms(makeSpec({ name: "K-skill" })));

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.profile).toEqual(profile);
      expect(result.removed_count).toBe(0);
    }
  });

  test("sanitizeProfile rejects contaminated use_cases and keeps five valid cases", () => {
    const useCases = makeUseCases(8);
    useCases[1] = makeUseCase(1, { problem_statement: "K-skill appears here" });
    useCases[3] = makeUseCase(3, { audience: "K Skill buyers" });
    useCases[5] = makeUseCase(5, { evidence_quotes: ["people mention kskill"] });
    const result = sanitizeProfile(
      makeProfile({ use_cases: useCases }),
      buildForbiddenTerms(makeSpec({ name: "K-skill", aliases: ["K Skill", "KSkill"] })),
    );

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.profile.use_cases).toHaveLength(5);
      expect(result.removed_count).toBe(3);
    }
  });

  test("sanitizeProfile rejects when fewer than five use_cases remain", () => {
    const useCases = makeUseCases(6);
    useCases[0] = makeUseCase(0, { problem_statement: "K-skill appears here" });
    useCases[2] = makeUseCase(2, { audience: "K Skill buyers" });
    useCases[4] = makeUseCase(4, { evidence_quotes: ["people mention kskill"] });
    const result = sanitizeProfile(
      makeProfile({ use_cases: useCases }),
      buildForbiddenTerms(makeSpec({ name: "K-skill", aliases: ["K Skill", "KSkill"] })),
    );

    expect(result).toEqual({
      ok: false,
      reason: "too few valid use_cases after sanitization (got 3, need ≥5)",
    });
  });

  test("sanitizeProfile rejects contaminated value_proposition", () => {
    const result = sanitizeProfile(
      makeProfile({
        value_proposition: "K-skill helps teams automate Korean workflows",
        use_cases: makeUseCases(5),
      }),
      buildForbiddenTerms(makeSpec({ name: "K-skill" })),
    );

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toContain("value_proposition contaminated");
    }
  });

  test("sanitizeProfile filters contaminated target_audience segments", () => {
    const result = sanitizeProfile(
      makeProfile({
        use_cases: makeUseCases(5),
        target_audience: [
          { segment: "operations teams", pains: ["manual workflows"] },
          { segment: "K-skill fans", pains: ["brand-specific wording"] },
          { segment: "support teams", pains: ["repetitive tasks"] },
        ],
      }),
      buildForbiddenTerms(makeSpec({ name: "K-skill" })),
    );

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.profile.target_audience).toEqual([
        { segment: "operations teams", pains: ["manual workflows"] },
        { segment: "support teams", pains: ["repetitive tasks"] },
      ]);
      expect(result.removed_count).toBe(1);
    }
  });
});

function makeSpec(overrides: Partial<ProductSpec> = {}): ProductSpec {
  return {
    name: "Acme Workflow",
    aliases: [],
    romanizations: [],
    category: "automation",
    description: "Workflow automation",
    cited_domains: [],
    target_languages: ["en"],
    target_audience: ["operators"],
    ...overrides,
  };
}

function makeProfile(overrides: Partial<EnrichedProfile> = {}): EnrichedProfile {
  return {
    generated_at: "2026-05-07T00:00:00.000Z",
    profiler_model: "test-model",
    source_content_hashes: ["hash-1"],
    value_proposition: "Automates repetitive workflows for busy teams",
    use_cases: makeUseCases(5),
    target_audience: [
      { segment: "operations teams", pains: ["manual workflows"] },
      { segment: "support teams", pains: ["repetitive tasks"] },
    ],
    ...overrides,
  };
}

function makeUseCases(count: number): UseCase[] {
  return Array.from({ length: count }, (_, index) => makeUseCase(index));
}

function makeUseCase(index: number, overrides: Partial<UseCase> = {}): UseCase {
  return {
    problem_statement: `Manual process ${index} wastes time for teams`,
    audience: `team segment ${index}`,
    evidence_quotes: [`users need automation for process ${index}`],
    confidence: 0.9,
    language: "en",
    ...overrides,
  };
}
