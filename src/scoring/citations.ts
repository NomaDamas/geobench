import type { ProductSpec } from "../types/product";
import type { ProviderResponse } from "../types/result";

export type CitationScore = {
  cited: boolean;
  cited_domains_matched: string[];
  total_citations: number;
  target_citations: number;
  target_share: number;
};

type CitationPattern = {
  hostname: string;
  pathSegments: string[];
};

export function scoreCitations(
  response: ProviderResponse,
  spec: ProductSpec,
): CitationScore {
  const targetPatterns = spec.cited_domains.map(parseCitationPattern);
  const matchedDomains: string[] = [];

  for (const citation of response.citations) {
    const parsedUrl = parseUrl(citation.url);

    if (parsedUrl === null) {
      continue;
    }

    for (const pattern of targetPatterns) {
      if (matchesPattern(parsedUrl, pattern)) {
        matchedDomains.push(parsedUrl.hostname);
        break;
      }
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

function parseCitationPattern(raw: string): CitationPattern {
  const trimmed = raw.trim();
  const [host, ...rest] = trimmed.split("/");
  const pathSegments = rest.filter((segment) => segment.length > 0);
  return {
    hostname: normalizeDomain(host),
    pathSegments,
  };
}

function parseUrl(
  url: string,
): { hostname: string; pathSegments: string[] } | null {
  try {
    const parsed = new URL(url);
    return {
      hostname: normalizeDomain(parsed.hostname),
      pathSegments: parsed.pathname.split("/").filter(
        (segment) => segment.length > 0,
      ),
    };
  } catch {
    return null;
  }
}

function matchesPattern(
  citation: { hostname: string; pathSegments: string[] },
  pattern: CitationPattern,
): boolean {
  if (citation.hostname !== pattern.hostname) {
    return false;
  }

  if (pattern.pathSegments.length === 0) {
    return true;
  }

  if (citation.pathSegments.length < pattern.pathSegments.length) {
    return false;
  }

  for (let i = 0; i < pattern.pathSegments.length; i += 1) {
    if (citation.pathSegments[i] !== pattern.pathSegments[i]) {
      return false;
    }
  }

  return true;
}

function normalizeDomain(domain: string): string {
  return domain
    .normalize("NFC")
    .toLocaleLowerCase("en-US")
    .replace(/^www\./u, "");
}
