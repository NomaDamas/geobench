import { describe, expect, test } from "bun:test";

import { parseSynthesisOptionsFromArgs } from "./bench";

describe("parseSynthesisOptionsFromArgs", () => {
  test("returns empty options when no synthesis flags are set", () => {
    const opts = parseSynthesisOptionsFromArgs({});
    expect(opts).toEqual({});
  });

  test("parses --queries as integer queryCount", () => {
    const opts = parseSynthesisOptionsFromArgs({ queries: "12" });
    expect(opts.queryCount).toBe(12);
  });

  test("parses --personas as a list, trimming whitespace and dropping empty entries", () => {
    const opts = parseSynthesisOptionsFromArgs({
      personas: "beginner, power-user ,, comparison-shopper",
    });
    expect(opts.personas).toEqual([
      "beginner",
      "power-user",
      "comparison-shopper",
    ]);
  });

  test("parses --intents as a list", () => {
    const opts = parseSynthesisOptionsFromArgs({
      intents: "definition,comparison",
    });
    expect(opts.intents).toEqual(["definition", "comparison"]);
  });

  test("parses --languages as a list", () => {
    const opts = parseSynthesisOptionsFromArgs({ languages: "ko,en" });
    expect(opts.languages).toEqual(["ko", "en"]);
  });

  test("ignores unrelated args", () => {
    const opts = parseSynthesisOptionsFromArgs({
      product: "spec.yaml",
      providers: "openai",
    });
    expect(opts).toEqual({});
  });

  test("throws on invalid --queries integer", () => {
    expect(() => parseSynthesisOptionsFromArgs({ queries: "not-a-number" }))
      .toThrow();
  });

  test("treats blank lists as undefined (not as [\"\"])", () => {
    const opts = parseSynthesisOptionsFromArgs({
      personas: "",
      intents: "  ",
      languages: ",",
    });
    expect(opts.personas).toBeUndefined();
    expect(opts.intents).toBeUndefined();
    expect(opts.languages).toBeUndefined();
  });
});
