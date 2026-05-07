import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import type { ProductSpec, ProviderResponse } from "../types";
import { scoreRank } from "./rank";

const FIXTURE_PATH = join(
  import.meta.dir,
  "__fixtures__",
  "smartphone-comparison.kr.txt",
);
const RESPONSE_TEXT = readFileSync(FIXTURE_PATH, "utf8");

function spec(): ProductSpec {
  return {
    name: "삼성 갤럭시 S25",
    aliases: ["삼성", "Samsung", "Galaxy", "갤럭시"],
    romanizations: ["Samsung", "Galaxy"],
    category: "smartphone",
    description: "Samsung's flagship Android smartphone for 2025",
    cited_domains: ["samsung.com", "samsung.co.kr"],
    target_languages: ["ko", "en"],
    target_audience: ["consumer", "tech-enthusiast"],
  };
}

function response(): ProviderResponse {
  return {
    raw: {},
    extracted_text: RESPONSE_TEXT,
    citations: [],
    tokens_in: 316,
    tokens_out: 502,
    latency_ms: 6164,
    status: "success",
  };
}

describe("rank regression: smartphone comparison case (the bug that triggered semantic-first)", () => {
  test("judge correctly returns null for comparison-without-overall-preference; deterministic disagrees (the calibration signal)", async () => {
    const result = await scoreRank(response(), spec(), {
      mockLlm: async () =>
        JSON.stringify({
          answer_intent: "comparison",
          rank: null,
          evidence: [
            "삼성 갤럭시 S23/S23 Ultra",
            "삼성 갤럭시 S23 Ultra",
          ],
          reasoning:
            "The response is a feature-by-feature comparison covering OS, price tier, camera, battery, design, and software. The target appears in multiple feature sections but the response does not express an overall preference for it; the closing paragraph asks the user for use-case context to make a recommendation.",
          confidence: 0.85,
        }),
    });

    expect(result.recommendation_rank).toBeNull();
    expect(result.rank_source).toBe("none");
    expect(result.answer_intent).toBe("comparison");
    expect(result.rank_judge_invoked).toBe(true);

    expect(result.deterministic_rank).not.toBeNull();
    expect(result.deterministic_rank!).toBeGreaterThan(0);

    // Calibration signal: judge=null (correct) vs deterministic>0 (historical wrong answer).
    // Disagreement here is expected and proves the redesign works; flipping to true means
    // deterministic-first regressed.
    expect(result.deterministic_agrees_with_judge).toBe(false);

    expect(result.rank_evidence_spans).not.toBeNull();
    expect(result.rank_evidence_spans!.length).toBeGreaterThan(0);
    for (const quote of result.rank_evidence_spans!) {
      expect(RESPONSE_TEXT).toContain(quote);
    }
  });

  test("OLD deterministic-first behavior (now audit-only) would have given rank > 0 — confirmed by deterministic_rank field", async () => {
    const result = await scoreRank(response(), spec(), {
      mockLlm: async () =>
        JSON.stringify({
          answer_intent: "comparison",
          rank: null,
          evidence: ["삼성"],
          reasoning: "no preference",
          confidence: 0.7,
        }),
    });
    expect(result.deterministic_rank).not.toBeNull();
    expect(result.deterministic_rank!).toBeGreaterThan(0);
  });
});
