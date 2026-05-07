import { describe, expect, test } from "bun:test";

import type { ProductSpec, UseCase } from "../types/product";
import { profile } from "./profiler";

type MockResponse = {
  ok: boolean;
  status: number;
  body: string;
};

const SOURCE_URL = "https://example.com/readme";
const SECOND_URL = "https://example.com/second";
const SOURCE_TEXT = [
  "Developers need reusable real-world task skills for coding agents.",
  "Teams want official-data lookups without writing every integration from scratch.",
  "Product managers compare vertical agent workflows before prioritizing automation.",
  "Support teams answer Korean public-service questions with safer source-grounded checks.",
  "Solo builders need packaged workflows that run locally and protect sensitive context.",
  "Operators monitor reservations, deliveries, weather, and transit from one agent interface.",
  "Researchers audit domain-specific prompts and cite exact public sources.",
].join("\n");

describe("profile", () => {
  test("happy path builds an enriched profile from fetched source content", async () => {
    const result = await profile(makeSpec(), {
      mockFetcher: makeFetcher({
        [SOURCE_URL]: { ok: true, status: 200, body: html(SOURCE_TEXT) },
      }),
      mockLlm: async () => profileJson(makeUseCases()),
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.profile.use_cases).toHaveLength(7);
      expect(result.profile.source_content_hashes).toHaveLength(1);
      expect(result.cost_usd).toBe(0);
      expect(result.sanitization_removed_count).toBe(0);
    }
  });

  test("K-skill leakage is rejected when sanitizer leaves too few valid use cases", async () => {
    const useCases = makeUseCases();
    useCases[0] = withProblem(useCases[0]!, "K-skill helps coding agents find task skills.");
    useCases[1] = withProblem(useCases[1]!, "K Skill users need official integrations.");
    useCases[2] = withProblem(useCases[2]!, "KSkill users compare automation workflows.");

    const result = await profile(
      makeSpec({
        name: "K-skill",
        aliases: ["K Skill", "KSkill", "케이스킬"],
        cited_domains: ["k-skill.dev"],
      }),
      {
        mockFetcher: makeFetcher({
          [SOURCE_URL]: { ok: true, status: 200, body: html(SOURCE_TEXT) },
        }),
        mockLlm: async () => profileJson(useCases),
      },
    );

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toBe("too few valid use_cases after sanitization (got 4, need ≥5)");
    }
  });

  test("placeholder leakage is rejected when sanitizer leaves too few valid use cases", async () => {
    const useCases = makeUseCases().slice(0, 6);
    useCases[0] = withProblem(useCases[0]!, "A user wants this product for agent skills.");
    useCases[1] = withProblem(useCases[1]!, "A team wants this product for data lookups.");
    useCases[2] = withProblem(useCases[2]!, "A builder wants [PRODUCT] to package workflows.");

    const result = await profile(makeSpec(), {
      mockFetcher: makeFetcher({
        [SOURCE_URL]: { ok: true, status: 200, body: html(SOURCE_TEXT) },
      }),
      mockLlm: async () => profileJson(useCases),
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toBe("too few valid use_cases after sanitization (got 3, need ≥5)");
    }
  });

  test("fewer than five use cases on initial output fails before sanitizer", async () => {
    const result = await profile(makeSpec(), {
      mockFetcher: makeFetcher({
        [SOURCE_URL]: { ok: true, status: 200, body: html(SOURCE_TEXT) },
      }),
      mockLlm: async () => profileJson(makeUseCases().slice(0, 4)),
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toBe("too few valid use_cases (got 4, need ≥5)");
    }
  });

  test("evidence quotes not found in source filter only those use cases", async () => {
    const useCases = makeUseCases().slice(0, 6);
    useCases[0] = { ...useCases[0]!, evidence_quotes: ["not present in source"] };
    useCases[1] = { ...useCases[1]!, evidence_quotes: ["also missing from fetched text"] };

    const result = await profile(makeSpec(), {
      mockFetcher: makeFetcher({
        [SOURCE_URL]: { ok: true, status: 200, body: html(SOURCE_TEXT) },
      }),
      mockLlm: async () => profileJson(useCases),
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toBe("too few valid use_cases (got 4, need ≥5)");
    }
  });

  test("all source fetches failed returns immediately", async () => {
    const result = await profile(makeSpec(), {
      mockFetcher: makeFetcher({
        [SOURCE_URL]: { ok: false, status: 500, body: "" },
      }),
      mockLlm: async () => profileJson(makeUseCases()),
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toBe("all source fetches failed");
      expect(result.partial_failures).toEqual([
        { url: SOURCE_URL, error: "HTTP 500" },
      ]);
    }
  });

  test("partial source failure continues when enough source content remains", async () => {
    const result = await profile(
      makeSpec({ discovery_sources: [SOURCE_URL, SECOND_URL] }),
      {
        mockFetcher: makeFetcher({
          [SOURCE_URL]: { ok: false, status: 404, body: "" },
          [SECOND_URL]: { ok: true, status: 200, body: html(SOURCE_TEXT) },
        }),
        mockLlm: async () => profileJson(makeUseCases()),
      },
    );

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.partial_failures).toEqual([
        { url: SOURCE_URL, error: "HTTP 404" },
      ]);
      expect(result.profile.source_content_hashes).toHaveLength(1);
    }
  });

  test("malformed LLM JSON fails with invalid JSON reason", async () => {
    const result = await profile(makeSpec(), {
      mockFetcher: makeFetcher({
        [SOURCE_URL]: { ok: true, status: 200, body: html(SOURCE_TEXT) },
      }),
      mockLlm: async () => "not json",
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toBe("profiler returned invalid JSON");
    }
  });

  test("no discovery sources fails immediately", async () => {
    const result = await profile(makeSpec({ discovery_sources: undefined }), {
      mockFetcher: makeFetcher({}),
      mockLlm: async () => profileJson(makeUseCases()),
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toBe("spec has no discovery_sources to profile");
    }
  });

  test("multilingual Korean fixture preserves language metadata", async () => {
    const koreanSource = [
      "개발자는 코딩 에이전트에 실제 업무 스킬을 빠르게 추가해야 합니다.",
      "팀은 공공 데이터 조회를 직접 통합하지 않고 자동화하고 싶어 합니다.",
      "운영자는 예약, 배송, 날씨, 교통 정보를 한 인터페이스에서 확인합니다.",
      "연구자는 도메인별 프롬프트를 감사하고 정확한 출처를 남깁니다.",
      "개인 개발자는 로컬에서 실행되는 패키지형 워크플로가 필요합니다.",
    ].join("\n");
    const useCases = makeUseCases([
      "개발자는 코딩 에이전트에 실제 업무 스킬을 빠르게 추가해야 합니다.",
      "팀은 공공 데이터 조회를 직접 통합하지 않고 자동화하고 싶어 합니다.",
      "운영자는 예약, 배송, 날씨, 교통 정보를 한 인터페이스에서 확인합니다.",
      "연구자는 도메인별 프롬프트를 감사하고 정확한 출처를 남깁니다.",
      "개인 개발자는 로컬에서 실행되는 패키지형 워크플로가 필요합니다.",
    ]).map((useCase, index) => ({
      ...useCase,
      problem_statement: `한국어 사용자 문제 ${index + 1}`,
      language: "ko" as const,
    }));

    const result = await profile(makeSpec(), {
      mockFetcher: makeFetcher({
        [SOURCE_URL]: { ok: true, status: 200, body: html(koreanSource) },
      }),
      mockLlm: async () => profileJson(useCases),
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.profile.use_cases.every((useCase) => useCase.language === "ko")).toBe(true);
    }
  });

  test("deduplicates use cases by normalized problem statement", async () => {
    const useCases = makeUseCases().slice(0, 6);
    useCases[1] = {
      ...useCases[1]!,
      problem_statement: useCases[0]!.problem_statement.toUpperCase(),
    };

    const result = await profile(makeSpec(), {
      mockFetcher: makeFetcher({
        [SOURCE_URL]: { ok: true, status: 200, body: html(SOURCE_TEXT) },
      }),
      mockLlm: async () => profileJson(useCases),
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.profile.use_cases).toHaveLength(5);
    }
  });
});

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

function withProblem(useCase: UseCase, problemStatement: string): UseCase {
  return { ...useCase, problem_statement: problemStatement };
}
