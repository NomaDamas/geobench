import { z } from "zod";

export const ProductSpec = z.object({
  name: z.string(),
  aliases: z.array(z.string()),
  romanizations: z.array(z.string()),
  category: z.string(),
  description: z.string(),
  competitors: z.array(z.string()).optional(),
  cited_domains: z.array(z.string()),
  target_languages: z.array(z.string()),
  target_audience: z.array(z.string()),
});

export type ProductSpec = z.infer<typeof ProductSpec>;
