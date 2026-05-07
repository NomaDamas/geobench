import { load as loadHtml } from "cheerio";
import { dump as dumpYaml } from "js-yaml";

import { CrawlerError } from "../errors";
import type { ProductSpec } from "../types/product";

export interface CrawledSpec {
  spec: Partial<ProductSpec>;
  reviewMarkers: string[];
  rawHtml: string;
}

interface JsonLdProduct {
  "@type"?: string | string[];
  name?: string;
  description?: string;
  category?: string;
  brand?: string | { name?: string };
}

const CRAWLER_BLOCKED_MESSAGE =
  "Crawler blocked. Use --product spec.yaml directly.";

function isProductLd(node: unknown): node is JsonLdProduct {
  if (node === null || typeof node !== "object") return false;
  const type = (node as { "@type"?: unknown })["@type"];
  if (Array.isArray(type)) return type.some((item) => item === "Product");
  return type === "Product";
}

function tryParseJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}

function flattenLdGraph(parsed: unknown): JsonLdProduct[] {
  const results: JsonLdProduct[] = [];
  const visit = (node: unknown): void => {
    if (Array.isArray(node)) {
      for (const item of node) visit(item);
      return;
    }
    if (node === null || typeof node !== "object") return;
    if (isProductLd(node)) results.push(node);
    const graph = (node as { "@graph"?: unknown })["@graph"];
    if (graph !== undefined) visit(graph);
  };
  visit(parsed);
  return results;
}

function parseHostname(url: string): string | null {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}

function extractBrandName(brand: JsonLdProduct["brand"]): string | undefined {
  if (typeof brand === "string") return brand;
  if (brand && typeof brand === "object" && typeof brand.name === "string")
    return brand.name;
  return undefined;
}

function uniquePush(target: string[], value: string | undefined): void {
  if (!value) return;
  const trimmed = value.trim();
  if (trimmed.length === 0) return;
  if (!target.includes(trimmed)) target.push(trimmed);
}

export async function crawlProductPage(
  url: string,
  fetchImpl: typeof fetch = fetch,
): Promise<CrawledSpec> {
  let response: Response;
  try {
    response = await fetchImpl(url, {
      headers: {
        "user-agent":
          "geo-benchmark-utility/0.1 (+https://github.com/jeffreyc/jax)",
        accept: "text/html,application/xhtml+xml",
      },
    });
  } catch (cause) {
    throw new CrawlerError(`${CRAWLER_BLOCKED_MESSAGE} (network error)`, {
      url,
      cause,
    });
  }

  if (!response.ok) {
    throw new CrawlerError(CRAWLER_BLOCKED_MESSAGE, {
      url,
      status: response.status,
    });
  }

  const rawHtml = await response.text();
  const $ = loadHtml(rawHtml);

  const titleText = $("title").first().text().trim() || undefined;
  const metaDescription =
    $('meta[name="description"]').attr("content")?.trim() || undefined;
  const ogTitle =
    $('meta[property="og:title"]').attr("content")?.trim() || undefined;
  const ogDescription =
    $('meta[property="og:description"]').attr("content")?.trim() || undefined;
  const ogSiteName =
    $('meta[property="og:site_name"]').attr("content")?.trim() || undefined;

  const ldProducts: JsonLdProduct[] = [];
  $('script[type="application/ld+json"]').each((_, element) => {
    const raw = $(element).contents().text();
    if (!raw.trim()) return;
    const parsed = tryParseJson(raw);
    if (parsed === undefined) return;
    ldProducts.push(...flattenLdGraph(parsed));
  });

  const ldProduct = ldProducts[0];
  const ldBrand = ldProduct ? extractBrandName(ldProduct.brand) : undefined;
  const ldName = ldProduct?.name?.trim();
  const ldDescription = ldProduct?.description?.trim();
  const ldCategory = ldProduct?.category?.trim();

  const reviewMarkers: string[] = [];
  const spec: Partial<ProductSpec> = {};

  const name = ldName ?? ogTitle ?? titleText;
  if (name) {
    spec.name = name;
    if (!ldName)
      reviewMarkers.push(
        "name (inferred from <title>/og:title — verify exact product name)",
      );
  } else {
    reviewMarkers.push("name (could not extract — manual entry required)");
  }

  const description = ldDescription ?? metaDescription ?? ogDescription;
  if (description) {
    spec.description = description;
    reviewMarkers.push(
      "description (inferred from page metadata — review wording)",
    );
  } else {
    reviewMarkers.push(
      "description (could not extract — manual entry required)",
    );
  }

  if (ldCategory) {
    spec.category = ldCategory;
    reviewMarkers.push("category (from JSON-LD — confirm taxonomy)");
  } else {
    reviewMarkers.push("category (not detected — fill in manually)");
  }

  const aliases: string[] = [];
  uniquePush(aliases, ldBrand);
  uniquePush(aliases, ogSiteName);
  if (ldName && ldName !== name) uniquePush(aliases, ldName);
  if (ogTitle && ogTitle !== name) uniquePush(aliases, ogTitle);
  if (titleText) {
    const beforeDash = titleText.split(/[-|]/)[0]?.trim();
    uniquePush(aliases, beforeDash);
    const afterDash = titleText.split(/[-|]/)[1]?.trim();
    uniquePush(aliases, afterDash);
  }
  if (aliases.length > 0) {
    spec.aliases = aliases;
    reviewMarkers.push(
      "aliases (suggested from brand/og:site_name/title — prune & add Korean variants)",
    );
  } else {
    reviewMarkers.push(
      "aliases (none detected — add Korean and English variants manually)",
    );
  }

  spec.romanizations = [];
  reviewMarkers.push(
    "romanizations (not auto-generated — add explicit romanizations per Metis policy)",
  );

  const hostname = parseHostname(url);
  spec.cited_domains = hostname ? [hostname] : [];
  reviewMarkers.push(
    hostname
      ? `cited_domains (seeded with ${hostname} — add canonical sources)`
      : "cited_domains (could not parse URL — add canonical sources)",
  );

  spec.target_languages = [];
  reviewMarkers.push("target_languages (specify e.g. ['ko', 'en'])");

  spec.target_audience = [];
  reviewMarkers.push("target_audience (specify intended audience segments)");

  return {
    spec,
    reviewMarkers,
    rawHtml,
  };
}

const ORDERED_FIELDS: Array<keyof ProductSpec> = [
  "name",
  "aliases",
  "romanizations",
  "category",
  "description",
  "competitors",
  "cited_domains",
  "target_languages",
  "target_audience",
];

export function generateCandidateYaml(crawled: CrawledSpec): string {
  const ordered: Record<string, unknown> = {};
  for (const field of ORDERED_FIELDS) {
    if (Object.hasOwn(crawled.spec, field)) {
      ordered[field] = (crawled.spec as Record<string, unknown>)[field];
    }
  }
  const body = dumpYaml(ordered, { lineWidth: 120, noRefs: true });
  const header = [
    "# REVIEW: candidate spec generated from crawler — verify every field before use.",
  ];
  for (const marker of crawled.reviewMarkers) {
    header.push(`# REVIEW: ${marker}`);
  }
  return `${header.join("\n")}\n${body}`;
}
