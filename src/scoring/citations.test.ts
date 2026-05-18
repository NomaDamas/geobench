import { describe, expect, test } from "bun:test";

import type { ProductSpec } from "../types/product";
import type { Citation, ProviderResponse } from "../types/result";
import { scoreCitations } from "./citations";

describe("scoreCitations", () => {
  test("tracks citation without requiring a mention", () => {
    const score = scoreCitations(
      makeResponse("Smartphones are popular.", [
        makeCitation("https://samsung.com/news/galaxy"),
      ]),
      makeSpec({ cited_domains: ["samsung.com"] }),
    );

    expect(score.cited).toBe(true);
    expect(score.cited_domains_matched).toEqual(["samsung.com"]);
    expect(score.total_citations).toBe(1);
    expect(score.target_citations).toBe(1);
    expect(score.target_share).toBe(1);
  });

  test("does not auto-match subdomains", () => {
    const score = scoreCitations(
      makeResponse("Smartphones are popular.", [
        makeCitation("https://help.samsung.com/support"),
      ]),
      makeSpec({ cited_domains: ["samsung.com"] }),
    );

    expect(score.cited).toBe(false);
    expect(score.cited_domains_matched).toEqual([]);
    expect(score.target_citations).toBe(0);
  });

  test("normalizes www hostnames", () => {
    const score = scoreCitations(
      makeResponse("Smartphones are popular.", [
        makeCitation("https://www.samsung.com/news/galaxy"),
      ]),
      makeSpec({ cited_domains: ["samsung.com"] }),
    );

    expect(score.cited).toBe(true);
    expect(score.cited_domains_matched).toEqual(["samsung.com"]);
  });

  test("path-prefix pattern matches paths under that prefix", () => {
    const score = scoreCitations(
      makeResponse("Check the repo.", [
        makeCitation("https://github.com/NomaDamas/k-skill/blob/main/README.md"),
      ]),
      makeSpec({ cited_domains: ["github.com/NomaDamas"] }),
    );

    expect(score.cited).toBe(true);
    expect(score.cited_domains_matched).toEqual(["github.com"]);
  });

  test("path-prefix pattern does not match a different org path", () => {
    const score = scoreCitations(
      makeResponse("Check the repo.", [
        makeCitation("https://github.com/OtherOrg/other-repo"),
      ]),
      makeSpec({ cited_domains: ["github.com/NomaDamas"] }),
    );

    expect(score.cited).toBe(false);
    expect(score.target_citations).toBe(0);
  });

  test("path-prefix pattern does not match a similar-but-different segment", () => {
    const score = scoreCitations(
      makeResponse("Check the repo.", [
        makeCitation("https://github.com/NomaDamasOther/other-repo"),
      ]),
      makeSpec({ cited_domains: ["github.com/NomaDamas"] }),
    );

    expect(score.cited).toBe(false);
  });

  test("path-prefix pattern does not match a subdomain even with same path", () => {
    const score = scoreCitations(
      makeResponse("Check the gist.", [
        makeCitation("https://gist.github.com/NomaDamas/abc123"),
      ]),
      makeSpec({ cited_domains: ["github.com/NomaDamas"] }),
    );

    expect(score.cited).toBe(false);
  });

  test("bare hostname pattern still matches any path on that hostname", () => {
    const score = scoreCitations(
      makeResponse("Check the repo.", [
        makeCitation("https://github.com/Anyone/anything"),
      ]),
      makeSpec({ cited_domains: ["github.com"] }),
    );

    expect(score.cited).toBe(true);
  });
});

function makeSpec(overrides: Partial<ProductSpec> = {}): ProductSpec {
  return {
    name: "Galaxy S25",
    aliases: [],
    romanizations: [],
    category: "smartphone",
    description: "phone",
    cited_domains: [],
    target_languages: ["en"],
    target_audience: ["consumers"],
    ...overrides,
  };
}

function makeResponse(
  extractedText: string,
  citations: Citation[],
): ProviderResponse {
  return {
    raw: null,
    extracted_text: extractedText,
    citations,
    tokens_in: 0,
    tokens_out: 0,
    latency_ms: 0,
    status: "success",
  };
}

function makeCitation(url: string): Citation {
  return {
    url,
    title: null,
    cited_text: null,
    domain: new URL(url).hostname,
  };
}
