import { afterEach, describe, expect, test } from "bun:test";

import { getJudgeModel } from "./judge";
import { getRankModel } from "./rank";

const ORIGINAL_JUDGE = process.env.GEOBENCH_JUDGE_MODEL;
const ORIGINAL_RANK = process.env.GEOBENCH_RANK_MODEL;

afterEach(() => {
  if (ORIGINAL_JUDGE === undefined) {
    delete process.env.GEOBENCH_JUDGE_MODEL;
  } else {
    process.env.GEOBENCH_JUDGE_MODEL = ORIGINAL_JUDGE;
  }
  if (ORIGINAL_RANK === undefined) {
    delete process.env.GEOBENCH_RANK_MODEL;
  } else {
    process.env.GEOBENCH_RANK_MODEL = ORIGINAL_RANK;
  }
});

describe("scoring model env overrides", () => {
  test("getJudgeModel defaults to gpt-5.5 when env is unset (data-quality critical)", () => {
    delete process.env.GEOBENCH_JUDGE_MODEL;
    expect(getJudgeModel()).toBe("gpt-5.5");
  });

  test("getJudgeModel respects GEOBENCH_JUDGE_MODEL at call time", () => {
    process.env.GEOBENCH_JUDGE_MODEL = "gpt-5.5-pro";
    expect(getJudgeModel()).toBe("gpt-5.5-pro");
  });

  test("getRankModel defaults to gpt-5.5 when env is unset (data-quality critical)", () => {
    delete process.env.GEOBENCH_RANK_MODEL;
    expect(getRankModel()).toBe("gpt-5.5");
  });

  test("getRankModel respects GEOBENCH_RANK_MODEL at call time", () => {
    process.env.GEOBENCH_RANK_MODEL = "gpt-5.5-pro";
    expect(getRankModel()).toBe("gpt-5.5-pro");
  });

  test("env changes between calls take effect immediately", () => {
    process.env.GEOBENCH_JUDGE_MODEL = "first";
    expect(getJudgeModel()).toBe("first");
    process.env.GEOBENCH_JUDGE_MODEL = "second";
    expect(getJudgeModel()).toBe("second");
  });
});
