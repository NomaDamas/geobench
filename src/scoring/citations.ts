import type { ProductSpec } from "../types/product";
import type { ProviderResponse } from "../types/result";

export type CitationScore = {
  cited: boolean;
  cited_domains_matched: string[];
  total_citations: number;
  target_citations: number;
  target_share: number;
};

export function scoreCitations(
  response: ProviderResponse,
  spec: ProductSpec,
): CitationScore {
  const targetDomains = new Set(spec.cited_domains.map(normalizeDomain));
  const matchedDomains: string[] = [];

  for (const citation of response.citations) {
    const domain = extractDomain(citation.url);

    if (domain !== null && targetDomains.has(domain)) {
      matchedDomains.push(domain);
    }
  }

  const totalCitations = response.citations.length;
  const targetCitations = matchedDomains.length;

  return {
    cited: targetCitations > 0,
    cited_domains_matched: [...new Set(matchedDomains)],
    total_citations: totalCitations,
    target_citations: targetCitations,
    target_share: totalCitations === 0 ? 0 : targetCitations / totalCitations,
  };
}

function extractDomain(url: string): string | null {
  try {
    return normalizeDomain(new URL(url).hostname);
  } catch {
    return null;
  }
}

function normalizeDomain(domain: string): string {
  return domain
    .normalize("NFC")
    .toLocaleLowerCase("en-US")
    .replace(/^www\./u, "");
}
