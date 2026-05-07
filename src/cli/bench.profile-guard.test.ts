import { describe, expect, test } from "bun:test";

import { ValidationError } from "../errors";
import { assertProfileReadyForBench } from "./bench";

describe("assertProfileReadyForBench", () => {
  test("throws when discovery_sources are present without enriched_profile", () => {
    expect(() =>
      assertProfileReadyForBench({
        discovery_sources: ["https://example.com/profile-source"],
      }),
    ).toThrow(
      /run `geobench profile <spec>` first to generate the profile/i,
    );

    expect(() =>
      assertProfileReadyForBench({
        discovery_sources: ["https://example.com/profile-source"],
      }),
    ).toThrow(ValidationError);
  });

  test("does not throw when discovery_sources and enriched_profile are present", () => {
    expect(() =>
      assertProfileReadyForBench({
        discovery_sources: ["https://example.com/profile-source"],
        enriched_profile: {},
      }),
    ).not.toThrow();
  });

  test("does not throw for legacy specs without discovery_sources", () => {
    expect(() =>
      assertProfileReadyForBench({
        enriched_profile: undefined,
      }),
    ).not.toThrow();
  });

  test("does not throw for manually authored enriched_profile without discovery_sources", () => {
    expect(() =>
      assertProfileReadyForBench({
        enriched_profile: {
          generated_at: "2026-05-07T00:00:00.000Z",
          profiler_model: "manual",
          source_content_hashes: [],
          value_proposition: "manual profile",
          use_cases: [],
          target_audience: [],
        },
      }),
    ).not.toThrow();
  });
});
