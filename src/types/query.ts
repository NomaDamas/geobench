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

export const QuerySet = z.object({
  queries: z.array(Query),
  run_id: z.string(),
});

export type QuerySet = z.infer<typeof QuerySet>;
