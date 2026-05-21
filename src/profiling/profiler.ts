import { z } from "zod";

import { openaiAdapter } from "../providers/openai";
import {
  AudienceSegment,
  type EnrichedProfile,
  type ProductSpec,
  UseCase,
} from "../types/product";
import { buildForbiddenTerms, sanitizeProfile } from "./sanitize";
import { type FetchResult, fetchSourceContent } from "./url-fetch";

export type ProfileOptions = {
  mockLlm?: (prompt: string) => Promise<string>;
  mockFetcher?: typeof fetch;
  profilerModel?: string;
};

export type ProfileResult =
  | {
      ok: true;
      profile: EnrichedProfile;
      cost_usd: number;
      sanitization_removed_count: number;
      partial_failures: Array<{ url: string; error: string }>;
    }
  | {
      ok: false;
      reason: string;
      partial_failures: Array<{ url: string; error: string }>;
    };

const DEFAULT_PROFILER_MODEL = "gpt-5.5";
const INPUT_COST_PER_TOKEN = 5 / 1_000_000;
const OUTPUT_COST_PER_TOKEN = 30 / 1_000_000;
const TOKEN_CHARS = 4;
const MIN_USE_CASES = 5;

const ProfilerOutput = z.object({
  value_proposition: z.string().min(1),
  use_cases: z.array(UseCase),
  target_audience: z.array(AudienceSegment),
});

type ProfilerOutput = z.infer<typeof ProfilerOutput>;
type SuccessfulFetch = Extract<FetchResult, { ok: true }>;

export async function profile(
  spec: ProductSpec,
  options: ProfileOptions = {},
): Promise<ProfileResult> {
  const partialFailures: Array<{ url: string; error: string }> = [];
  const discoverySources = spec.discovery_sources ?? [];

  if (discoverySources.length === 0) {
    return {
      ok: false,
      reason: "spec has no discovery_sources to profile",
      partial_failures: partialFailures,
    };
  }

  const successfulFetches: SuccessfulFetch[] = [];
  for (const url of discoverySources) {
    const result = await fetchSourceContent(url, {
      fetcher: options.mockFetcher,
    });
    if (result.ok) {
      successfulFetches.push(result);
    } else {
      partialFailures.push({ url: result.url, error: result.error });
    }
  }

  if (successfulFetches.length === 0) {
    return {
      ok: false,
      reason: "all source fetches failed",
      partial_failures: partialFailures,
    };
  }

  const forbiddenTerms = buildForbiddenTerms(spec);
  const combinedSources = buildCombinedSources(spec, successfulFetches);
  const prompt = buildProfilerPrompt(spec, forbiddenTerms.raw, combinedSources);
  const profilerModel = options.profilerModel ?? DEFAULT_PROFILER_MODEL;
  const llmTextResult = await getProfilerText(prompt, profilerModel, options);

  if (!llmTextResult.ok) {
    return {
      ok: false,
      reason: llmTextResult.reason,
      partial_failures: partialFailures,
    };
  }

  const parsed = parseProfilerJson(llmTextResult.text);
  if (!parsed.ok) {
    return {
      ok: false,
      reason: parsed.reason,
      partial_failures: partialFailures,
    };
  }

  const sourceTexts = successfulFetches.map((fetch) =>
    fetch.text.normalize("NFC"),
  );
  const useCases = deduplicateUseCases(
    parsed.output.use_cases
      .map((useCase) => ({
        ...useCase,
        evidence_quotes: useCase.evidence_quotes.filter((quote) =>
          sourceTexts.some((sourceText) =>
            sourceText.includes(quote.normalize("NFC")),
          ),
        ),
      }))
      .filter((useCase) => useCase.evidence_quotes.length > 0),
  );

  if (useCases.length < MIN_USE_CASES) {
    return {
      ok: false,
      reason: tooFewUseCasesReason(useCases.length),
      partial_failures: partialFailures,
    };
  }

  const enrichedProfile: EnrichedProfile = {
    generated_at: new Date().toISOString(),
    profiler_model: profilerModel,
    source_content_hashes: successfulFetches.map((fetch) => fetch.contentHash),
    value_proposition: parsed.output.value_proposition,
    use_cases: useCases,
    target_audience: parsed.output.target_audience,
  };

  const sanitized = sanitizeProfile(enrichedProfile, forbiddenTerms);
  if (!sanitized.ok) {
    return {
      ok: false,
      reason: sanitized.reason,
      partial_failures: partialFailures,
    };
  }

  if (sanitized.profile.use_cases.length < MIN_USE_CASES) {
    return {
      ok: false,
      reason: tooFewUseCasesReason(sanitized.profile.use_cases.length),
      partial_failures: partialFailures,
    };
  }

  return {
    ok: true,
    profile: sanitized.profile,
    cost_usd:
      options.mockLlm !== undefined
        ? 0
        : estimateProfilerCost(prompt, llmTextResult.text),
    sanitization_removed_count: sanitized.removed_count,
    partial_failures: partialFailures,
  };
}

function buildCombinedSources(
  spec: ProductSpec,
  successfulFetches: SuccessfulFetch[],
): string {
  const sections: string[] = [];
  if (spec.description !== undefined && spec.description.trim().length > 0) {
    sections.push(`Manual description:\n${spec.description.trim()}`);
  }

  sections.push(
    ...successfulFetches.map(
      (fetch, index) =>
        `=== Source ${index + 1}: ${fetch.url} (kind: ${fetch.kind}) ===\n${fetch.text}`,
    ),
  );

  return sections.join("\n\n");
}

function buildProfilerPrompt(
  spec: ProductSpec,
  forbiddenRawTerms: string[],
  combinedSources: string,
): string {
  const forbiddenTerms = [
    spec.name,
    spec.aliases.join(", "),
    spec.romanizations.join(", "),
    spec.cited_domains.join(", "),
    ...forbiddenRawTerms,
  ].filter((term) => term.trim().length > 0);
  const forbiddenBlock = forbiddenTerms.map((term) => `- ${term}`).join("\n");

  return `You are a source-grounded product profiler.
Extract only facts supported by the input.

Forbidden terms (NEVER include these in any output field):
${forbiddenBlock}

Rules:
- Do NOT mention or paraphrase the product name, brand, company name, website/domain, or aliases.
- Do NOT use placeholders like "this product", "this company", "[PRODUCT]", "the brand".
- Ground every use_case in the supplied source material with at least one evidence_quote (verbatim from source).
- Prefer concrete user problems over category labels.
- Output English only.
- Return valid JSON only, no markdown fences, no prose.

Quality bar: 5–10 use_cases, each describing a person seeking a solution, not the product itself.
Bad: "Users looking for K-skill integrations"
Good: "When an AI coding agent user wants to add domain-specific real-world task skills without building each integration from scratch"

JSON schema:
{
  "value_proposition": "1 sentence anonymized value proposition (no brand)",
  "use_cases": [
    {
      "problem_statement": "1-2 sentence user problem (anonymized, product-agnostic)",
      "audience": "1 phrase audience descriptor",
      "evidence_quotes": ["verbatim substring from source 1+", "verbatim substring 2"],
      "confidence": 0.0-1.0,
      "language": "en"|"ko"|"ja"|"mixed"
    }
  ],
  "target_audience": [
    { "segment": "audience description", "pains": ["pain 1", "pain 2"] }
  ]
}

---

${combinedSources}`;
}

async function getProfilerText(
  prompt: string,
  profilerModel: string,
  options: ProfileOptions,
): Promise<{ ok: true; text: string } | { ok: false; reason: string }> {
  if (options.mockLlm !== undefined) {
    return { ok: true, text: await options.mockLlm(prompt) };
  }

  const result = await openaiAdapter(
    {
      id: "profiler",
      text: prompt,
      language: "en",
      persona_id: "profiler",
      intent_id: "profile",
      hash: "profiler",
    },
    { provider_id: "openai", model: profilerModel },
  );

  if (result.status !== "success") {
    return { ok: false, reason: `profiler LLM call failed: ${result.status}` };
  }

  return { ok: true, text: result.extracted_text };
}

function parseProfilerJson(
  text: string,
): { ok: true; output: ProfilerOutput } | { ok: false; reason: string } {
  try {
    const parsed = JSON.parse(extractJsonObject(text)) as unknown;
    const result = ProfilerOutput.safeParse(parsed);
    if (!result.success) {
      const field = result.error.issues[0]?.path.join(".") || "root";
      return { ok: false, reason: `profiler output schema mismatch: ${field}` };
    }
    return { ok: true, output: result.data };
  } catch {
    return { ok: false, reason: "profiler returned invalid JSON" };
  }
}

function extractJsonObject(text: string): string {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end === -1 || end < start) return text;
  return text.slice(start, end + 1);
}

function deduplicateUseCases(useCases: UseCase[]): UseCase[] {
  const seen = new Set<string>();
  const deduped: UseCase[] = [];
  for (const useCase of useCases) {
    const key = useCase.problem_statement
      .normalize("NFC")
      .toLocaleLowerCase("en-US")
      .replace(/\s+/gu, " ")
      .trim();
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(useCase);
  }
  return deduped;
}

function tooFewUseCasesReason(count: number): string {
  return `too few valid use_cases (got ${count}, need ≥5)`;
}

function estimateProfilerCost(prompt: string, output: string): number {
  return (
    estimateTokens(prompt) * INPUT_COST_PER_TOKEN +
    estimateTokens(output) * OUTPUT_COST_PER_TOKEN
  );
}

function estimateTokens(text: string): number {
  return text.length / TOKEN_CHARS;
}
