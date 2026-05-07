export type Surface = "api" | "cli" | "browser";

export const CONCURRENCY_CAPS: Record<Surface, number> = {
  api: 20,
  cli: 3,
  browser: 2,
} as const;

const ENV_KEYS: Record<Surface, string> = {
  api: "GEO_CONCURRENCY_API",
  cli: "GEO_CONCURRENCY_CLI",
  browser: "GEO_CONCURRENCY_BROWSER",
};

export function getConcurrencyCap(surface: Surface): number {
  const envKey = ENV_KEYS[surface];
  const envVal = process.env[envKey];
  if (envVal !== undefined) {
    const parsed = Number(envVal);
    if (Number.isFinite(parsed) && parsed > 0) {
      return parsed;
    }
  }
  return CONCURRENCY_CAPS[surface];
}
