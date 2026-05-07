import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { CapabilityMatrix, type CliCapability } from "../types/capability";

const TOOLS = ["claude", "codex", "gemini", "hermes"] as const;
type ToolName = (typeof TOOLS)[number];

const SMOKE_ARGS: Record<ToolName, string[]> = {
  claude: ["claude", "-p", "hi", "--output-format", "json"],
  codex: ["codex", "exec", "hi", "--json"],
  gemini: ["gemini", "-p", "hi", "--json"],
  hermes: ["hermes", "hi", "--json"],
};

const AUTH_PATTERNS = [
  /not logged in/i,
  /authentication/i,
  /please login/i,
  /sign in/i,
  /unauthorized/i,
  /api key/i,
];

function isAuthError(stderr: string): boolean {
  return AUTH_PATTERNS.some((p) => p.test(stderr));
}

async function readStream(stream: ReadableStream<Uint8Array>): Promise<string> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

async function probeOne(tool: ToolName): Promise<CliCapability> {
  const lastChecked = new Date().toISOString();

  const which = Bun.which(tool);
  if (!which) {
    return { tool, status: "missing", cliVersion: null, lastChecked };
  }

  let cliVersion: string | null = null;
  try {
    const versionProc = Bun.spawn([tool, "--version"], {
      stdout: "pipe",
      stderr: "pipe",
      timeout: 5000,
    });
    const versionOut = await readStream(versionProc.stdout);
    await versionProc.exited;
    const match = versionOut.match(/[\d]+\.[\d]+\.[\d]+/);
    if (match) cliVersion = match[0];
  } catch {
    cliVersion = null;
  }

  const smokeArgs = SMOKE_ARGS[tool];
  const smokeStart = Date.now();
  try {
    const proc = Bun.spawn(smokeArgs, {
      stdout: "pipe",
      stderr: "pipe",
      timeout: 5000,
    });
    const [stdout, stderr, exitCode] = await Promise.all([
      readStream(proc.stdout),
      readStream(proc.stderr),
      proc.exited,
    ]);
    const durationMs = Date.now() - smokeStart;

    if (exitCode !== 0 && isAuthError(stderr)) {
      return {
        tool,
        status: "auth_required",
        cliVersion,
        lastChecked,
        smokeTest: { ok: false, durationMs, error: "auth_required" },
      };
    }

    try {
      JSON.parse(stdout);
      return {
        tool,
        status: "ok",
        cliVersion,
        lastChecked,
        smokeTest: { ok: true, durationMs },
      };
    } catch {
      return {
        tool,
        status: "json_unsupported",
        cliVersion,
        lastChecked,
        smokeTest: {
          ok: false,
          durationMs,
          error: "json_parse_failed",
        },
      };
    }
  } catch (err) {
    const durationMs = Date.now() - smokeStart;
    const errMsg = err instanceof Error ? err.message : String(err);
    if (isAuthError(errMsg)) {
      return {
        tool,
        status: "auth_required",
        cliVersion,
        lastChecked,
        smokeTest: { ok: false, durationMs, error: errMsg },
      };
    }
    return {
      tool,
      status: "json_unsupported",
      cliVersion,
      lastChecked,
      smokeTest: { ok: false, durationMs, error: errMsg },
    };
  }
}

export async function probeAgents(): Promise<CliCapability[]> {
  const results = await Promise.all(TOOLS.map(probeOne));
  CapabilityMatrix.parse(results);
  return results;
}

if (import.meta.main) {
  const matrix = await probeAgents();
  const outDir = ".sisyphus/artifacts";
  mkdirSync(outDir, { recursive: true });
  const outPath = join(outDir, "cli-capability.json");
  const json = JSON.stringify(matrix, null, 2);
  writeFileSync(outPath, json);
  process.stdout.write(`${json}\n`);
}
