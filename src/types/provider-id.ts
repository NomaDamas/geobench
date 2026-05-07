import { z } from "zod";

export const ProviderId = z.enum([
  "openai",
  "anthropic",
  "google",
  "perplexity",
  "xai",
  "openrouter",
]);

export type ProviderId = z.infer<typeof ProviderId>;
