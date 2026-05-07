import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { load as parseYaml } from "js-yaml";
import { z } from "zod";

const FrozenQuery = z.object({
  id: z.string().min(1),
  category: z.enum([
    "korean_smartphones",
    "korean_food",
    "korean_fintech",
    "korean_cars",
    "korean_entertainment",
  ]),
  text: z.string().min(1),
  target_product: z.string().min(1),
  target_domains: z.array(z.string().min(1)).min(1),
});

const FrozenSet = z.object({
  queries: z.array(FrozenQuery),
});

const FIXTURE_PATH = join(
  import.meta.dir,
  "triangulation-frozen-50.yaml",
);
const EXPECTED_TOTAL = 50;
const EXPECTED_PER_CATEGORY = 10;
const EXPECTED_CATEGORIES = [
  "korean_smartphones",
  "korean_food",
  "korean_fintech",
  "korean_cars",
  "korean_entertainment",
] as const;

function loadFixture(): z.infer<typeof FrozenSet> {
  const raw = readFileSync(FIXTURE_PATH, "utf8");
  const parsed = parseYaml(raw);
  return FrozenSet.parse(parsed);
}

describe("triangulation-frozen-50.yaml", () => {
  test("contains exactly 50 queries", () => {
    const data = loadFixture();
    expect(data.queries.length).toBe(EXPECTED_TOTAL);
  });

  test("contains exactly 5 categories with 10 queries each", () => {
    const data = loadFixture();
    const counts = new Map<string, number>();

    for (const query of data.queries) {
      counts.set(query.category, (counts.get(query.category) ?? 0) + 1);
    }

    expect(counts.size).toBe(EXPECTED_CATEGORIES.length);
    for (const category of EXPECTED_CATEGORIES) {
      expect(counts.get(category)).toBe(EXPECTED_PER_CATEGORY);
    }
  });

  test("every query has all required fields", () => {
    const data = loadFixture();

    for (const query of data.queries) {
      expect(typeof query.id).toBe("string");
      expect(query.id.length).toBeGreaterThan(0);
      expect(typeof query.category).toBe("string");
      expect(typeof query.text).toBe("string");
      expect(query.text.length).toBeGreaterThan(0);
      expect(typeof query.target_product).toBe("string");
      expect(query.target_product.length).toBeGreaterThan(0);
      expect(Array.isArray(query.target_domains)).toBe(true);
      expect(query.target_domains.length).toBeGreaterThan(0);
      for (const domain of query.target_domains) {
        expect(typeof domain).toBe("string");
        expect(domain.length).toBeGreaterThan(0);
      }
    }
  });

  test("query ids are unique", () => {
    const data = loadFixture();
    const ids = new Set(data.queries.map((query) => query.id));
    expect(ids.size).toBe(data.queries.length);
  });

  test("only the 5 fixed categories appear", () => {
    const data = loadFixture();
    const fixed = new Set<string>(EXPECTED_CATEGORIES);

    for (const query of data.queries) {
      expect(fixed.has(query.category)).toBe(true);
    }
  });
});
