import { randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";
import { defineCommand } from "citty";

import { triangulate } from "../pipeline/triangulation";

export const triangulateCommand = defineCommand({
  meta: {
    name: "triangulate",
    description: "Run cross-validation triangulation across multiple surfaces",
  },
  args: {
    "query-set": {
      type: "string",
      required: true,
      description:
        "Path to YAML query set (e.g. fixtures/triangulation-frozen-50.yaml)",
    },
    providers: {
      type: "string",
      required: false,
      description:
        "Comma-separated provider keys (e.g. api:openai,api:anthropic)",
    },
    baseline: {
      type: "string",
      required: false,
      description: "Baseline provider key for fidelity comparison",
    },
    out: {
      type: "string",
      required: false,
      description: "Output JSON file path (default: triangulation-report.json)",
    },
    "cost-cap-usd": {
      type: "string",
      required: false,
      description: "Hard cost cap in USD (default: 50)",
    },
    "i-accept-browser-automation-risk": {
      type: "boolean",
      default: false,
      required: false,
      description: "Required to use browser: providers",
    },
  },
  async run({ args }) {
    const outPath = args.out ?? "triangulation-report.json";
    const runId = randomUUID();

    process.stdout.write(`Starting triangulation run ${runId}...\n`);

    const report = await triangulate({
      runId,
      queries: [],
      providers: [],
      baselineProviderKey: args.baseline,
    });

    writeFileSync(outPath, JSON.stringify(report, null, 2));
    process.stdout.write(`Report written to ${outPath}\n`);
    process.stdout.write(`Providers: ${report.providers.length}\n`);
    process.stdout.write(`Queries: ${report.queries.length}\n`);
  },
});
