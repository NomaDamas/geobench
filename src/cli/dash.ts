import { type ChildProcess, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve } from "node:path";

import { defineCommand } from "citty";

import { createLogger } from "../utils/logger";

const log = createLogger("cli/dash");

function parseIntArg(
  raw: string | undefined,
  name: string,
  fallback: number,
): number {
  if (raw === undefined || raw === "") return fallback;
  const value = Number.parseInt(raw, 10);
  if (Number.isNaN(value) || value <= 0) {
    throw new Error(`Invalid --${name}: must be a positive integer`);
  }
  return value;
}

function spawnApi(opts: { apiPort: number; runsDir: string }): ChildProcess {
  const dashServerPath = resolve("dashboard/server.ts");
  if (!existsSync(dashServerPath)) {
    throw new Error(`dashboard/server.ts not found at ${dashServerPath}`);
  }
  const child = spawn("bun", ["run", dashServerPath], {
    stdio: "inherit",
    env: {
      ...process.env,
      GEOBENCH_DASH_API_PORT: String(opts.apiPort),
      GEOBENCH_DB_PATH: resolve(opts.runsDir, "index.db"),
    },
  });
  return child;
}

function spawnVite(opts: { port: number; apiPort: number }): ChildProcess {
  const child = spawn(
    "bunx",
    ["vite", "--port", String(opts.port), "--strictPort", "dashboard"],
    {
      stdio: "inherit",
      env: {
        ...process.env,
        VITE_API_PORT: String(opts.apiPort),
      },
    },
  );
  return child;
}

export const dashCommand = defineCommand({
  meta: {
    name: "dash",
    description:
      "Launch the local dashboard (Vite frontend + Bun read-only API)",
  },
  args: {
    port: {
      type: "string",
      required: false,
      description: "Frontend port (default: 5173)",
    },
    "api-port": {
      type: "string",
      required: false,
      description: "Backend API port (default: 5174)",
    },
    "runs-dir": {
      type: "string",
      required: false,
      description: "Runs directory containing index.db (default: ./runs)",
    },
  },
  async run({ args }) {
    const port = parseIntArg(args.port, "port", 5173);
    const apiPort = parseIntArg(args["api-port"], "api-port", 5174);
    const runsDir = resolve(args["runs-dir"] ?? "./runs");

    const dbPath = resolve(runsDir, "index.db");
    if (!existsSync(dbPath)) {
      log.warn(
        { dbPath },
        "SQLite index.db not found — dashboard will report db_not_found until a run exists",
      );
    }

    let api: ChildProcess | null = null;
    let vite: ChildProcess | null = null;
    let shuttingDown = false;

    const shutdown = (signal: NodeJS.Signals | string, code = 0): void => {
      if (shuttingDown) return;
      shuttingDown = true;
      log.info({ signal }, "shutting down dashboard");
      for (const child of [api, vite]) {
        if (child && !child.killed) {
          try {
            child.kill("SIGTERM");
          } catch (err) {
            log.warn({ err }, "Failed to kill child process");
          }
        }
      }
      setTimeout(() => process.exit(code), 200).unref();
    };

    process.on("SIGINT", () => shutdown("SIGINT"));
    process.on("SIGTERM", () => shutdown("SIGTERM"));

    try {
      api = spawnApi({ apiPort, runsDir });
      vite = spawnVite({ port, apiPort });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      log.error({ err: message }, "failed to launch dashboard");
      shutdown("startup-error", 1);
      return;
    }

    api.once("exit", (code, signal) => {
      if (!shuttingDown) {
        log.error({ code, signal }, "dashboard API exited");
        shutdown("api-exit", code ?? 1);
      }
    });
    vite.once("exit", (code, signal) => {
      if (!shuttingDown) {
        log.error({ code, signal }, "Vite dev server exited");
        shutdown("vite-exit", code ?? 1);
      }
    });

    process.stdout.write(`\nDashboard: http://localhost:${port}\n`);
    process.stdout.write(`API:       http://localhost:${apiPort}\n`);
    process.stdout.write(`DB:        ${dbPath}\n\n`);
    process.stdout.write("Press Ctrl+C to stop.\n\n");
  },
});
