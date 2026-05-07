import { z } from "zod";

export const RunStatus = z.enum([
  "pending",
  "running",
  "success",
  "partial_success",
  "cost_capped",
  "failed",
  "cancelled",
]);

export type RunStatus = z.infer<typeof RunStatus>;

export const Run = z.object({
  run_id: z.string(),
  started_at: z.string(),
  ended_at: z.string().nullable(),
  mode: z.enum(["benchmark", "monitoring"]),
  status: RunStatus,
  schema_version: z.number(),
  config_hash: z.string(),
  total_cost_usd: z.number(),
});

export type Run = z.infer<typeof Run>;
