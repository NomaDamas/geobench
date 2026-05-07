import { z } from "zod";

import { ProviderId } from "./provider-id";
import type { Query } from "./query";
import type { ProviderResponse } from "./result";

export const ProviderConfig = z.object({
  provider_id: ProviderId,
  model: z.string(),
  api_key: z.string().optional(),
  base_url: z.string().url().optional(),
  timeout_ms: z.number().int().positive().optional(),
  temperature: z.number().optional(),
  tier: z.enum(["cheap", "consumer", "premium"]).optional(),
  systemPrompt: z.string().optional(),
  surface: z.enum(["api", "cli", "browser"]).optional(),
});

export type ProviderConfig = z.infer<typeof ProviderConfig>;

export type ProviderAdapter = (
  query: Query,
  config: ProviderConfig,
) => Promise<ProviderResponse>;
