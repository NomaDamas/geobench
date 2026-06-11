import { describe, expect, test } from "bun:test";

import type { ProductSpec } from "../types/product";
import type { ProviderResponse } from "../types/result";
import { scoreCompetitors } from "./competitors";

function response(text: string): ProviderResponse {
  return {
    raw: null,
    extracted_text: text,
    citations: [],
    tokens_in: 0,
    tokens_out: 0,
    latency_ms: 0,
    status: "success",
  };
}

function spec(competitors?: string[]): ProductSpec {
  return {
    name: "갤럭시 S25",
    aliases: ["Galaxy S25"],
    romanizations: ["Galaxy S25"],
    description: "flagship phone",
    competitors,
    cited_domains: ["samsung.com"],
    target_languages: ["ko"],
    target_audience: ["consumer"],
  };
}

describe("scoreCompetitors", () => {
  test("detects a Latin competitor case-insensitively", () => {
    const score = scoreCompetitors(
      response("The IPHONE 16 Pro has the best camera this year."),
      spec(["iPhone 16", "Pixel 10"]),
    );
    expect(score.mentioned).toEqual(["iPhone 16"]);
    expect(score.count).toBe(1);
  });

  test("detects a Korean competitor with attached particle", () => {
    const score = scoreCompetitors(
      response("아이폰 16이 카메라 면에서는 더 낫습니다."),
      spec(["아이폰 16"]),
    );
    expect(score.mentioned).toEqual(["아이폰 16"]);
  });

  test("detects multiple competitors and keeps each once", () => {
    const score = scoreCompetitors(
      response("Pixel 10 vs Pixel 10 vs iPhone 16 — Pixel 10 wins."),
      spec(["iPhone 16", "Pixel 10"]),
    );
    expect(score.mentioned.sort()).toEqual(["Pixel 10", "iPhone 16"].sort());
    expect(score.count).toBe(2);
  });

  test("returns empty when the spec has no competitors", () => {
    expect(scoreCompetitors(response("아이폰 16 최고"), spec())).toEqual({
      mentioned: [],
      count: 0,
    });
    expect(scoreCompetitors(response("아이폰 16 최고"), spec([]))).toEqual({
      mentioned: [],
      count: 0,
    });
  });

  test("does not match competitors that are absent", () => {
    const score = scoreCompetitors(
      response("갤럭시 S25는 발열 관리가 뛰어납니다."),
      spec(["아이폰 16", "Pixel 10"]),
    );
    expect(score.mentioned).toEqual([]);
  });

  test("ignores empty competitor strings", () => {
    const score = scoreCompetitors(
      response("anything at all"),
      spec(["", "  "]),
    );
    expect(score.mentioned).toEqual([]);
  });
});
