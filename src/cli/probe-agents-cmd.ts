import { defineCommand } from "citty";

import { probeAgents } from "./probe-agents";

export const probeAgentsCommand = defineCommand({
  meta: {
    name: "probe-agents",
    description: "Probe CLI agent availability (claude, codex, gemini, hermes)",
  },
  args: {},
  async run() {
    const matrix = await probeAgents();
    const rows = matrix.map((entry) => {
      const smoke = entry.smokeTest
        ? `smoke=${entry.smokeTest.ok ? "ok" : "fail"}(${entry.smokeTest.durationMs}ms)`
        : "";
      return `${entry.tool.padEnd(12)} ${entry.status.padEnd(18)} v=${entry.cliVersion ?? "?"} ${smoke}`;
    });
    process.stdout.write(`${rows.join("\n")}\n`);
  },
});
