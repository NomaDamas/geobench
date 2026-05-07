import { z } from "zod";

export const CliCapability = z.object({
  tool: z.string(),
  status: z.enum(["ok", "missing", "auth_required", "json_unsupported"]),
  cliVersion: z.string().nullable(),
  lastChecked: z.string(),
  smokeTest: z
    .object({
      ok: z.boolean(),
      durationMs: z.number(),
      error: z.string().optional(),
    })
    .optional(),
});

export type CliCapability = z.infer<typeof CliCapability>;

export const CapabilityMatrix = z.array(CliCapability);
export type CapabilityMatrix = z.infer<typeof CapabilityMatrix>;
