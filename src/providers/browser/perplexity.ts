import type { ProviderAdapter } from "../../types";

export const perplexityBrowserAdapter: ProviderAdapter = async (
  _query,
  config,
) => {
  const wallClockStart = Date.now();

  if (
    !(config as { acceptBrowserAutomationRisk?: boolean })
      .acceptBrowserAutomationRisk
  ) {
    throw new Error(
      "Browser automation requires explicit risk acknowledgment. " +
        "Pass acceptBrowserAutomationRisk: true in config. " +
        "See ToS warnings at: https://www.perplexity.ai/hub/legal/terms-of-service",
    );
  }

  return {
    raw: null,
    extracted_text: "",
    citations: [],
    tokens_in: 0,
    tokens_out: 0,
    latency_ms: 0,
    status: "error",
    surface: "browser",
    surfaceStatus: "missing",
    cliVersion: null,
    systemPromptHash: null,
    wallClockMs: Date.now() - wallClockStart,
  };
};
