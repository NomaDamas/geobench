import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import { CrawlerError } from "../errors";
import { crawlProductPage, generateCandidateYaml } from "./url-crawler";

const FIXTURE_PATH = "fixtures/html/sample-product-page.html";

function fakeFetchOk(html: string): typeof fetch {
  return (async () =>
    new Response(html, {
      status: 200,
      headers: { "content-type": "text/html; charset=utf-8" },
    })) as unknown as typeof fetch;
}

function fakeFetchStatus(status: number): typeof fetch {
  return (async () =>
    new Response("blocked", {
      status,
      headers: { "content-type": "text/plain" },
    })) as unknown as typeof fetch;
}

describe("crawlProductPage", () => {
  test("extracts spec candidates and review markers from sample HTML", async () => {
    const html = readFileSync(FIXTURE_PATH, "utf8");
    const result = await crawlProductPage(
      "https://www.samsung.com/global/galaxy/galaxy-s25/",
      fakeFetchOk(html),
    );

    expect(result.spec.name).toBe("Samsung Galaxy S25");
    expect(result.spec.description).toContain("flagship Android smartphone");
    expect(result.spec.category).toBe("smartphone");
    expect(result.spec.aliases).toContain("Samsung");
    expect(result.spec.aliases).toContain("삼성 갤럭시 S25");
    expect(result.spec.romanizations).toEqual([]);
    expect(result.spec.cited_domains).toEqual(["samsung.com"]);
    expect(result.spec.target_languages).toEqual([]);
    expect(result.spec.target_audience).toEqual([]);

    expect(result.reviewMarkers.some((m) => m.startsWith("aliases"))).toBe(
      true,
    );
    expect(
      result.reviewMarkers.some((m) => m.startsWith("romanizations")),
    ).toBe(true);
    expect(
      result.reviewMarkers.some((m) => m.startsWith("target_languages")),
    ).toBe(true);
    expect(result.rawHtml).toBe(html);
  });

  test("throws CrawlerError on 403 with the expected message", async () => {
    let caught: unknown;
    try {
      await crawlProductPage("https://blocked.example/", fakeFetchStatus(403));
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(CrawlerError);
    const err = caught as CrawlerError;
    expect(err.message).toContain(
      "Crawler blocked. Use --product spec.yaml directly.",
    );
    expect(err.status).toBe(403);
    expect(err.url).toBe("https://blocked.example/");
  });

  test("throws CrawlerError on 500 with non-200 message", async () => {
    let caught: unknown;
    try {
      await crawlProductPage("https://bad.example/", fakeFetchStatus(500));
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(CrawlerError);
    expect((caught as CrawlerError).status).toBe(500);
  });

  test("throws CrawlerError when fetch network fails", async () => {
    const failingFetch = (async () => {
      throw new Error("ENOTFOUND");
    }) as unknown as typeof fetch;

    let caught: unknown;
    try {
      await crawlProductPage("https://offline.example/", failingFetch);
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(CrawlerError);
    expect((caught as CrawlerError).message).toContain("Crawler blocked");
  });
});

describe("generateCandidateYaml", () => {
  test("renders YAML with REVIEW header and per-field markers", async () => {
    const html = readFileSync(FIXTURE_PATH, "utf8");
    const result = await crawlProductPage(
      "https://www.samsung.com/global/galaxy/galaxy-s25/",
      fakeFetchOk(html),
    );

    const yaml = generateCandidateYaml(result);
    expect(
      yaml.startsWith("# REVIEW: candidate spec generated from crawler"),
    ).toBe(true);
    expect(yaml).toContain("# REVIEW: aliases");
    expect(yaml).toContain("# REVIEW: romanizations");
    expect(yaml).toContain("# REVIEW: target_languages");
    expect(yaml).toContain("name: Samsung Galaxy S25");
    expect(yaml).toContain("category: smartphone");
    expect(yaml).toContain("- samsung.com");
  });

  test("preserves field ordering matching ProductSpec schema", async () => {
    const html = readFileSync(FIXTURE_PATH, "utf8");
    const result = await crawlProductPage(
      "https://www.samsung.com/global/galaxy/galaxy-s25/",
      fakeFetchOk(html),
    );

    const yaml = generateCandidateYaml(result);
    const nameIdx = yaml.indexOf("\nname:");
    const aliasesIdx = yaml.indexOf("\naliases:");
    const categoryIdx = yaml.indexOf("\ncategory:");
    const targetLangsIdx = yaml.indexOf("\ntarget_languages:");

    expect(nameIdx).toBeGreaterThan(-1);
    expect(nameIdx).toBeLessThan(aliasesIdx);
    expect(aliasesIdx).toBeLessThan(categoryIdx);
    expect(categoryIdx).toBeLessThan(targetLangsIdx);
  });
});
