import type {
  AudienceSegment,
  EnrichedProfile,
  ProductSpec,
  UseCase,
} from "../types/product";
import { containsCharLevel, decomposeHangul, detectScript } from "../utils/cjk";

export type ForbiddenSet = {
  raw: string[];
  normalized: string[];
  compact: string[];
  spaced: string[];
  decomposed: string[];
};

export type LeakageResult =
  | { ok: true }
  | { ok: false; reason: string; matched_term?: string };

export type SanitizedProfile =
  | {
      ok: true;
      profile: EnrichedProfile;
      removed_count: number;
    }
  | {
      ok: false;
      reason: string;
    };

const SEPARATOR_PATTERN = /[-_. ]+/gu;
const INLINE_SEPARATOR_PATTERN = /[-_.]+/gu;

const PLACEHOLDER_TERMS = [
  "this product",
  "this company",
  "this service",
  "this tool",
  "[PRODUCT]",
  "[COMPANY]",
  "[BRAND]",
  "[NAME]",
  "the product",
  "the brand",
  "our product",
  "our service",
  "the company's offering",
] as const;

export function buildForbiddenTerms(spec: ProductSpec): ForbiddenSet {
  const terms = new Set<string>();

  addTerm(terms, spec.name);
  for (const alias of spec.aliases) {
    addTerm(terms, alias);
  }
  for (const romanization of spec.romanizations) {
    addTerm(terms, romanization);
  }
  for (const domain of spec.cited_domains) {
    addDomainTerms(terms, domain);
  }

  const raw = [...terms];

  return {
    raw,
    normalized: unique(raw.map(normalizeText).filter(hasContent)),
    compact: unique(raw.map(toCompactForm).filter(hasContent)),
    spaced: unique(raw.map(toSpacedForm).filter(hasContent)),
    decomposed: unique(raw.map(toDecomposedForm).filter(hasContent)),
  };
}

export function containsLeakage(
  text: string,
  forbidden: ForbiddenSet,
): LeakageResult {
  const normalizedText = normalizeText(text);
  const compactText = toCompactForm(text);
  const spacedText = toSpacedForm(text);
  const decomposedText = toDecomposedForm(text);

  for (const placeholder of PLACEHOLDER_TERMS) {
    const normalizedPlaceholder = normalizeText(placeholder);
    if (normalizedText.includes(normalizedPlaceholder)) {
      return {
        ok: false,
        reason: `placeholder text detected: ${placeholder}`,
        matched_term: placeholder,
      };
    }
  }

  for (const term of forbidden.normalized) {
    if (term.length === 0) {
      continue;
    }

    if (normalizedText.includes(term)) {
      return leakage(term, "literal substring match");
    }

    if (isLatinWordBoundaryTerm(term) && wordBoundaryMatches(normalizedText, term)) {
      return leakage(term, "word-boundary match");
    }

    if (isCjkTerm(term) && containsCharLevel(normalizedText, term)) {
      return leakage(term, "CJK character-level match");
    }
  }

  for (const term of forbidden.compact) {
    if (term.length > 0 && compactText.includes(term)) {
      return leakage(term, "compact form match");
    }
  }

  for (const term of forbidden.spaced) {
    if (term.length > 0 && spacedText.includes(term)) {
      return leakage(term, "spaced form match");
    }
  }

  for (const term of forbidden.decomposed) {
    if (term.length > 0 && decomposedText.includes(term)) {
      return leakage(term, "decomposed Hangul match");
    }
  }

  return { ok: true };
}

export function sanitizeUseCase(
  uc: UseCase,
  forbidden: ForbiddenSet,
): LeakageResult {
  const problemResult = containsLeakage(uc.problem_statement, forbidden);
  if (!problemResult.ok) {
    return prefixReason(problemResult, "use_case.problem_statement");
  }

  const audienceResult = containsLeakage(uc.audience, forbidden);
  if (!audienceResult.ok) {
    return prefixReason(audienceResult, "use_case.audience");
  }

  for (const quote of uc.evidence_quotes) {
    const quoteResult = containsLeakage(quote, forbidden);
    if (!quoteResult.ok) {
      return prefixReason(quoteResult, "use_case.evidence_quotes");
    }
  }

  return { ok: true };
}

export function sanitizeProfile(
  profile: EnrichedProfile,
  forbidden: ForbiddenSet,
): SanitizedProfile {
  const valueResult = containsLeakage(profile.value_proposition, forbidden);
  if (!valueResult.ok) {
    return {
      ok: false,
      reason: `value_proposition contaminated: ${valueResult.reason}`,
    };
  }

  const useCases = profile.use_cases.filter(
    (useCase) => sanitizeUseCase(useCase, forbidden).ok,
  );

  if (useCases.length < 5) {
    return {
      ok: false,
      reason: `too few valid use_cases after sanitization (got ${useCases.length}, need ≥5)`,
    };
  }

  const targetAudience = profile.target_audience.filter((segment) =>
    sanitizeAudienceSegment(segment, forbidden),
  );
  const removedCount =
    profile.use_cases.length -
    useCases.length +
    (profile.target_audience.length - targetAudience.length);

  return {
    ok: true,
    profile: {
      ...profile,
      use_cases: useCases,
      target_audience: targetAudience,
    },
    removed_count: removedCount,
  };
}

function sanitizeAudienceSegment(
  segment: AudienceSegment,
  forbidden: ForbiddenSet,
): boolean {
  if (!containsLeakage(segment.segment, forbidden).ok) {
    return false;
  }

  return segment.pains.every((pain) => containsLeakage(pain, forbidden).ok);
}

function addTerm(terms: Set<string>, term: string): void {
  const normalized = normalizeText(term).trim();
  if (normalized.length <= 2) {
    return;
  }

  terms.add(term.trim());
}

function addDomainTerms(terms: Set<string>, domain: string): void {
  const cleaned = stripDomainPrefix(domain.trim());
  addTerm(terms, cleaned);

  const labels = cleaned.split(".").filter(hasContent);
  const baseLabel = labels[0];
  if (baseLabel === undefined) {
    return;
  }

  addTerm(terms, baseLabel);
  addTerm(terms, toCompactForm(baseLabel));
  addTerm(terms, toSpacedForm(cleaned));
  addTerm(terms, baseLabel.replaceAll("-", " "));
  addTerm(terms, baseLabel.replaceAll("-", "_"));
  addTerm(terms, baseLabel.replaceAll("-", "."));
}

function stripDomainPrefix(domain: string): string {
  return domain
    .replace(/^https?:\/\//iu, "")
    .replace(/^www\./iu, "")
    .split("/")[0]
    .toLocaleLowerCase("en-US");
}

function normalizeText(text: string): string {
  return text.normalize("NFC").normalize("NFKC").toLocaleLowerCase("en-US");
}

function toCompactForm(text: string): string {
  return normalizeText(text).replace(SEPARATOR_PATTERN, "");
}

function toSpacedForm(text: string): string {
  return normalizeText(text).replace(INLINE_SEPARATOR_PATTERN, " ");
}

function toDecomposedForm(text: string): string {
  return decomposeHangul(text.normalize("NFC").toLocaleLowerCase("en-US")).normalize(
    "NFKC",
  );
}

function hasContent(value: string): boolean {
  return value.length > 0;
}

function unique(values: string[]): string[] {
  return [...new Set(values)];
}

function isLatinWordBoundaryTerm(term: string): boolean {
  return term.length >= 3 && /^[a-z0-9]+(?:[\s._-][a-z0-9]+)*$/iu.test(term);
}

function wordBoundaryMatches(text: string, term: string): boolean {
  return new RegExp(`\\b${escapeRegex(term)}\\b`, "iu").test(text);
}

function isCjkTerm(term: string): boolean {
  const script = detectScript(term);
  return (
    script === "hangul" ||
    script === "hiragana" ||
    script === "katakana" ||
    script === "han" ||
    /[\u1100-\u11ff\u3130-\u318f\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7a3\uf900-\ufaff]/u.test(
      term,
    )
  );
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
}

function leakage(matchedTerm: string, reason: string): LeakageResult {
  return { ok: false, reason, matched_term: matchedTerm };
}

function prefixReason(
  result: Extract<LeakageResult, { ok: false }>,
  field: string,
): LeakageResult {
  return {
    ok: false,
    reason: `${field} contaminated: ${result.reason}`,
    matched_term: result.matched_term,
  };
}
