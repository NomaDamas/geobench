import { describe, expect, test } from "bun:test";

import { judgeRateAdvisory } from "./orchestrator";

describe("judgeRateAdvisory", () => {
  test("returns null when judgeRate is 1.0", () => {
    expect(judgeRateAdvisory({ queryCount: 5, judgeRate: 1.0 })).toBeNull();
  });

  test("returns null when judgeRate is undefined (default 0.1 OK on big runs)", () => {
    expect(
      judgeRateAdvisory({ queryCount: 100, judgeRate: undefined }),
    ).toBeNull();
  });

  test("warns when small run uses low judge rate", () => {
    const advisory = judgeRateAdvisory({ queryCount: 6, judgeRate: 0.1 });
    expect(advisory).not.toBeNull();
    expect(advisory).toContain("judge");
    expect(advisory).toContain("6");
  });

  test("does not warn when run is large enough that default judge rate is fine", () => {
    expect(judgeRateAdvisory({ queryCount: 50, judgeRate: 0.1 })).toBeNull();
  });

  test("expected judge sample size is the queryCount × judgeRate", () => {
    const advisory = judgeRateAdvisory({ queryCount: 10, judgeRate: 0.2 });
    expect(advisory).not.toBeNull();
    expect(advisory).toContain("~2");
  });
});
