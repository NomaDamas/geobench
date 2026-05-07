import { expect, test } from "bun:test";
import { INTENT_TEMPLATES } from "./intents";
import { PERSONAS } from "./personas";

const BRAND_TERMS = [
  "Samsung",
  "Apple",
  "iPhone",
  "Galaxy",
  "Pixel",
  "Sony",
  "LG",
  "Xiaomi",
  "Huawei",
  "Google",
];

test("persona and intent coverage checks", () => {
  expect(PERSONAS.length).toBe(8);
  expect(INTENT_TEMPLATES.length).toBe(7);

  for (const intent of INTENT_TEMPLATES) {
    expect(Object.keys(intent.templates).sort()).toEqual([
      "en",
      "ja",
      "ko",
      "zh",
    ]);

    for (const template of Object.values(intent.templates)) {
      expect(template.includes("{category}")).toBe(true);
      expect(template.includes("{persona_context}")).toBe(true);

      for (const term of BRAND_TERMS) {
        expect(template.includes(term)).toBe(false);
      }
    }
  }
});
