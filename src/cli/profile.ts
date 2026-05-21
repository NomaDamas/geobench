import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { defineCommand } from "citty";
import { dump as yamlDump, load as yamlLoad } from "js-yaml";

import { loadProductSpec } from "../loaders/yaml";
import { profile } from "../profiling/profiler";
import type { EnrichedProfile } from "../types/product";
import { createLogger } from "../utils/logger";

const log = createLogger("cli/profile");

export function writeEnrichedProfileToYaml(
  specPath: string,
  enrichedProfile: EnrichedProfile,
): void {
  const rawText = readFileSync(specPath, "utf8");
  const parsed: unknown = yamlLoad(rawText);
  if (
    parsed === null ||
    parsed === undefined ||
    typeof parsed !== "object" ||
    Array.isArray(parsed)
  ) {
    throw new Error(`Spec file ${specPath} is not a YAML mapping`);
  }
  const obj = parsed as Record<string, unknown>;
  obj.enriched_profile = enrichedProfile;
  const newText = yamlDump(obj, { lineWidth: 120, noRefs: true });
  writeFileSync(specPath, newText, "utf8");
}

export const profileCommand = defineCommand({
  meta: {
    name: "profile",
    description:
      "Generate enriched_profile from a spec's discovery_sources via the configured profiler model (gpt-5.5 default)",
  },
  args: {
    spec: {
      type: "positional",
      required: true,
      description: "Path to product spec yaml",
    },
    "dry-run": {
      type: "boolean",
      default: false,
      description: "Print proposed profile without writing yaml",
    },
    model: {
      type: "string",
      default: "gpt-5.5",
      description: "Profiler model id (default: gpt-5.5)",
    },
  },
  async run({ args }) {
    const specPath = resolve(args.spec);
    const spec = await loadProductSpec(specPath);

    if (
      spec.discovery_sources === undefined ||
      spec.discovery_sources.length === 0
    ) {
      log.error(
        { spec: specPath },
        "spec has no discovery_sources; nothing to profile",
      );
      process.exit(1);
    }

    log.info(
      { sources: spec.discovery_sources.length, model: args.model },
      "fetching sources and extracting profile",
    );

    const result = await profile(spec, { profilerModel: args.model });

    if (!result.ok) {
      log.error(
        { reason: result.reason, partial_failures: result.partial_failures },
        "profile generation failed",
      );
      process.exit(1);
    }

    log.info(
      {
        use_cases: result.profile.use_cases.length,
        target_audience: result.profile.target_audience.length,
        cost_usd: result.cost_usd,
        sanitization_removed: result.sanitization_removed_count,
      },
      "profile generated",
    );

    if (args["dry-run"]) {
      process.stdout.write(
        yamlDump(
          { enriched_profile: result.profile },
          { lineWidth: 120, noRefs: true },
        ),
      );
      return;
    }

    writeEnrichedProfileToYaml(specPath, result.profile);
    log.info({ spec: specPath }, "spec yaml updated with enriched_profile");
  },
});
