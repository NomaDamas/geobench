import { defineCommand } from "citty";

import { getDb } from "../db/connection";
import { ValidationError } from "../errors";
import { compareRuns, type AggregatedMetrics } from "../pipeline/aggregator";
import type { ProviderId } from "../types";
import { createLogger } from "../utils/logger";

const log = createLogger("cli/diff");

const SIGNIFICANT_DELTA = 0.05;

function formatNumber(value: number, digits = 4): string {
  if (Number.isNaN(value)) {
    return "—";
  }
  return value.toFixed(digits);
}

function formatMrr(value: number): string {
  return value.toFixed(3);
}

function formatMrrDelta(value: number): string {
  if (value > 0) {
    return `↑ +${value.toFixed(3)}`;
  }
  if (value < 0) {
    return `↓ ${value.toFixed(3)}`;
  }
  return value.toFixed(3);
}

function formatRateDelta(value: number): string {
  const sign = value > 0 ? "+" : "";
  const flag = Math.abs(value) > SIGNIFICANT_DELTA ? " *" : "";
  return `${sign}${value.toFixed(4)}${flag}`;
}

function buildDiffTable(
  comparison: Record<
    ProviderId,
    {
      delta: AggregatedMetrics;
      runId1: AggregatedMetrics;
      runId2: AggregatedMetrics;
    }
  >,
  runId1: string,
  runId2: string,
): string {
  const lines: string[] = [];
  lines.push(`# diff ${runId1} vs ${runId2}`);
  lines.push("");
  lines.push("| provider | metric | runId1 | runId2 | Δ |");
  lines.push("| --- | --- | --- | --- | --- |");

  for (const [provider, entry] of Object.entries(comparison)) {
    lines.push(
      `| ${provider} | hit_rate | ${formatNumber(entry.runId1.hitRate)} | ${formatNumber(entry.runId2.hitRate)} | ${formatRateDelta(entry.delta.hitRate)} |`,
    );
    lines.push(
      `| ${provider} | MRR | ${formatMrr(entry.runId1.mrr)} | ${formatMrr(entry.runId2.mrr)} | ${formatMrrDelta(entry.delta.mrr)} |`,
    );
    lines.push(
      `| ${provider} | ranked_hit_rate | ${formatNumber(entry.runId1.rankedHitRate)} | ${formatNumber(entry.runId2.rankedHitRate)} | ${formatRateDelta(entry.delta.rankedHitRate)} |`,
    );
    lines.push(
      `| ${provider} | judged_hit_rate | ${formatNumber(entry.runId1.judgedHitRate)} | ${formatNumber(entry.runId2.judgedHitRate)} | ${formatRateDelta(entry.delta.judgedHitRate)} |`,
    );
    lines.push(
      `| ${provider} | judge_invalid_rate | ${formatNumber(entry.runId1.judgeInvalidRate)} | ${formatNumber(entry.runId2.judgeInvalidRate)} | ${formatRateDelta(entry.delta.judgeInvalidRate)} |`,
    );
    lines.push(
      `| ${provider} | unknown_intent_rate | ${formatNumber(entry.runId1.unknownIntentRate)} | ${formatNumber(entry.runId2.unknownIntentRate)} | ${formatRateDelta(entry.delta.unknownIntentRate)} |`,
    );
    lines.push(
      `| ${provider} | det_agreement_rate | ${formatNumber(entry.runId1.deterministicAgreementRate)} | ${formatNumber(entry.runId2.deterministicAgreementRate)} | ${formatRateDelta(entry.delta.deterministicAgreementRate)} |`,
    );
    lines.push(
      `| ${provider} | citation_rate | ${formatNumber(entry.runId1.citationRate)} | ${formatNumber(entry.runId2.citationRate)} | ${formatRateDelta(entry.delta.citationRate)} |`,
    );
    lines.push(
      `| ${provider} | share_of_voice | ${formatNumber(entry.runId1.shareOfVoice)} | ${formatNumber(entry.runId2.shareOfVoice)} | ${formatRateDelta(entry.delta.shareOfVoice)} |`,
    );
  }

  lines.push("");
  lines.push(`* Δ marked when |Δ| > ${SIGNIFICANT_DELTA}`);
  return lines.join("\n");
}

export const diffCommand = defineCommand({
  meta: {
    name: "diff",
    description: "Compare two benchmark runs by their aggregate metrics",
  },
  args: {
    "run-id-1": {
      type: "string",
      required: true,
      description: "Baseline run id",
    },
    "run-id-2": {
      type: "string",
      required: true,
      description: "Comparison run id",
    },
    "runs-dir": {
      type: "string",
      required: false,
      description:
        "Directory where run artifacts and SQLite index live (default: ./runs)",
    },
  },
  async run({ args }) {
    try {
      const runId1 = args["run-id-1"];
      const runId2 = args["run-id-2"];
      if (runId1 === runId2) {
        throw new ValidationError("run ids must differ", {
          path: ["run-id-2"],
          received: runId2,
        });
      }

      const runsDir = args["runs-dir"] ?? "./runs";
      const dbPath = `${runsDir.replace(/\/$/, "")}/index.db`;
      const db = getDb(dbPath);
      const comparison = await compareRuns(runId1, runId2, db);
      const table = buildDiffTable(comparison, runId1, runId2);
      process.stdout.write(`${table}\n`);
      process.exit(0);
    } catch (error) {
      if (error instanceof ValidationError) {
        log.error({ err: error.toJSON() }, error.message);
        process.exit(1);
      }
      if (error instanceof Error) {
        log.error(
          { err: { name: error.name, message: error.message } },
          "diff failed",
        );
        process.exit(1);
      }
      log.error({ err: error }, "diff failed with unknown error");
      process.exit(1);
    }
  },
});
