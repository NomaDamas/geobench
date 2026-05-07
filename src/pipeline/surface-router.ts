import type { ProviderId } from "../types";

export type Surface = "api" | "cli" | "browser";

export type SurfaceProvider = {
  surface: Surface;
  providerId: string;
  raw: string;
};

const CLI_PROVIDERS = new Set([
  "claude-code",
  "codex",
  "gemini-cli",
  "grok-hermes",
]);
const BROWSER_PROVIDERS = new Set(["perplexity"]);
const API_PROVIDERS = new Set<string>([
  "openai",
  "anthropic",
  "google",
  "perplexity",
  "xai",
  "openrouter",
]);

export function parseSurfaceProvider(raw: string): SurfaceProvider {
  if (raw.startsWith("api:")) {
    return { surface: "api", providerId: raw.slice(4), raw };
  }
  if (raw.startsWith("cli:")) {
    return { surface: "cli", providerId: raw.slice(4), raw };
  }
  if (raw.startsWith("browser:")) {
    return { surface: "browser", providerId: raw.slice(8), raw };
  }
  if (CLI_PROVIDERS.has(raw)) {
    return { surface: "cli", providerId: raw, raw };
  }
  if (BROWSER_PROVIDERS.has(raw) && !API_PROVIDERS.has(raw)) {
    return { surface: "browser", providerId: raw, raw };
  }
  return { surface: "api", providerId: raw, raw };
}

export function isApiProviderId(id: string): id is ProviderId {
  return API_PROVIDERS.has(id);
}
