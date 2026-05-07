import { existsSync, readFileSync } from "node:fs";

import type { ProviderAdapter, ProviderResponse } from "../../types";

const CAPABILITY_MATRIX_PATH = ".sisyphus/artifacts/cli-capability.json";

type CapabilityEntry = {
  tool: string;
  status: string;
  cliVersion: string | null;
};

function loadCapability(tool: string): CapabilityEntry | null {
  if (!existsSync(CAPABILITY_MATRIX_PATH)) return null;
  try {
    const entries = JSON.parse(
      readFileSync(CAPABILITY_MATRIX_PATH, "utf8"),
    ) as CapabilityEntry[];
    return entries.find((e) => e.tool === tool) ?? null;
  } catch {
    return null;
  }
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

export const grokHermesAdapter: ProviderAdapter = async (query, config) => {
  const wallClockStart = Date.now();
  const cap = loadCapability("hermes");

  if (cap && cap.status !== "ok") {
    return {
      raw: null,
      extracted_text: "",
      citations: [],
      tokens_in: 0,
      tokens_out: 0,
      latency_ms: 0,
      status: "error",
      surface: "cli",
      surfaceStatus: cap.status as ProviderResponse["surfaceStatus"],
      cliVersion: cap.cliVersion,
      systemPromptHash: null,
      wallClockMs: Date.now() - wallClockStart,
    };
  }

  const timeout = config.timeout_ms ?? 60000;
  try {
    const proc = Bun.spawn(["hermes", query.text, "--json"], {
      stdout: "pipe",
      stderr: "pipe",
      timeout,
    });

    const [stdout, , exitCode] = await Promise.all([
      readStream(proc.stdout),
      readStream(proc.stderr),
      proc.exited,
    ]);

    const latencyMs = Date.now() - wallClockStart;

    if (exitCode !== 0) {
      return {
        raw: { exitCode, stdout },
        extracted_text: "",
        citations: [],
        tokens_in: 0,
        tokens_out: 0,
        latency_ms: latencyMs,
        status: "error",
        surface: "cli",
        surfaceStatus: "ok",
        cliVersion: cap?.cliVersion ?? null,
        systemPromptHash: null,
        wallClockMs: latencyMs,
      };
    }

    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(stdout) as Record<string, unknown>;
    } catch {
      return {
        raw: { stdout },
        extracted_text: stdout,
        citations: [],
        tokens_in: 0,
        tokens_out: 0,
        latency_ms: latencyMs,
        status: "error",
        surface: "cli",
        surfaceStatus: "json_unsupported",
        cliVersion: cap?.cliVersion ?? null,
        systemPromptHash: null,
        wallClockMs: latencyMs,
      };
    }

    const text =
      typeof parsed.response === "string"
        ? parsed.response
        : typeof parsed.message === "string"
          ? parsed.message
          : typeof parsed.result === "string"
            ? parsed.result
            : "";

    return {
      raw: parsed,
      extracted_text: text,
      citations: [],
      tokens_in: 0,
      tokens_out: 0,
      latency_ms: latencyMs,
      status: text.trim() === "" ? "empty" : "success",
      surface: "cli",
      surfaceStatus: "ok",
      cliVersion: cap?.cliVersion ?? null,
      systemPromptHash: null,
      wallClockMs: latencyMs,
    };
  } catch (err) {
    const latencyMs = Date.now() - wallClockStart;
    return {
      raw: { error: err instanceof Error ? err.message : String(err) },
      extracted_text: "",
      citations: [],
      tokens_in: 0,
      tokens_out: 0,
      latency_ms: latencyMs,
      status: "error",
      surface: "cli",
      surfaceStatus: "missing",
      cliVersion: null,
      systemPromptHash: null,
      wallClockMs: latencyMs,
    };
  }
};
