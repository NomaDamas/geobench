import { z } from "zod";

export const UseCase = z.object({
  problem_statement: z.string(),
  audience: z.string(),
  evidence_quotes: z.array(z.string()),
  confidence: z.number(),
  language: z.enum(["en", "ko", "ja", "mixed"]),
});
export type UseCase = z.infer<typeof UseCase>;

export const AudienceSegment = z.object({
  segment: z.string(),
  pains: z.array(z.string()),
});
export type AudienceSegment = z.infer<typeof AudienceSegment>;

export const EnrichedProfile = z.object({
  generated_at: z.string(),
  profiler_model: z.string(),
  source_content_hashes: z.array(z.string()),
  value_proposition: z.string(),
  use_cases: z.array(UseCase),
  target_audience: z.array(AudienceSegment),
});
export type EnrichedProfile = z.infer<typeof EnrichedProfile>;

export const ProductSpec = z
  .object({
    name: z.string(),
    aliases: z.array(z.string()),
    romanizations: z.array(z.string()),
    category: z.string().optional(),
    description: z.string().optional(),
    competitors: z.array(z.string()).optional(),
    cited_domains: z.array(z.string()),
    target_languages: z.array(z.string()),
    target_audience: z.array(z.string()),
    discovery_sources: z.array(z.string().url()).optional(),
    enriched_profile: EnrichedProfile.optional(),
  })
  .refine(
    (spec) =>
      (spec.description !== undefined && spec.description.length > 0) ||
      (spec.discovery_sources !== undefined &&
        spec.discovery_sources.length > 0) ||
      spec.enriched_profile !== undefined,
    {
      message:
        "ProductSpec must have at least one of: description, discovery_sources, or enriched_profile",
    },
  );

export type ProductSpec = z.infer<typeof ProductSpec>;
