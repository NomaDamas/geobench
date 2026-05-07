import { spawn } from "node:child_process";
import { resolve } from "node:path";
import { defineCommand } from "citty";

import { createLogger } from "../utils/logger";

const log = createLogger("cli/probe");

const DEFAULT_PROBE_SCRIPT = "scripts/probe.ts";

function runProbeScript(scriptPath: string): Promise<number> {
  return new Promise((resolveExit) => {
    const child = spawn("bun", ["run", scriptPath], {
      stdio: "inherit",
      env: process.env,
    });

    child.on("error", (error) => {
      log.error(
        { err: { name: error.name, message: error.message } },
        "failed to spawn probe",
      );
      resolveExit(1);
    });

    child.on("close", (code) => {
      resolveExit(code ?? 1);
    });
  });
}

export const probeCommand = defineCommand({
  meta: {
    name: "probe",
    description:
      "Run the provider probe script and refresh scripts/probe-report.md",
  },
  args: {
    script: {
      type: "string",
      required: false,
      description: `Path to the probe script (default: ${DEFAULT_PROBE_SCRIPT})`,
    },
  },
  async run({ args }) {
    const scriptPath = resolve(args.script ?? DEFAULT_PROBE_SCRIPT);
    log.info({ scriptPath }, "running provider probe");
    const exitCode = await runProbeScript(scriptPath);
    if (exitCode !== 0) {
      log.error({ exitCode }, "probe exited with non-zero status");
    }
    process.exit(exitCode);
  },
});
