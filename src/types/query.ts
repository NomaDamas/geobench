import { z } from "zod";

export const Query = z.object({
  id: z.string(),
  text: z.string(),
  language: z.string(),
  persona_id: z.string(),
  intent_id: z.string(),
  hash: z.string(),
});

export type Query = z.infer<typeof Query>;

export const SynthesisCollision = z.object({
  persona_id: z.string(),
  intent_id: z.string(),
  language: z.string(),
  use_case_index: z.number().int().nullable(),
  collided_with_query_id: z.string(),
  dropped_text: z.string(),
});

export type SynthesisCollision = z.infer<typeof SynthesisCollision>;

export const QuerySet = z.object({
  queries: z.array(Query),
  run_id: z.string(),
  collisions: z.array(SynthesisCollision).optional(),
});

export type QuerySet = z.infer<typeof QuerySet>;
