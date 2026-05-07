import pino from "pino";

const REDACT_PATHS = [
  "apiKey",
  "api_key",
  "authorization",
  "x-api-key",
  "*.apiKey",
  "*.api_key",
];

function createBaseLogger(name: string) {
  const isProduction = process.env.NODE_ENV === "production";
  const baseOptions = {
    name,
    redact: {
      paths: REDACT_PATHS,
      censor: "[Redacted]",
    },
    level: process.env.LOG_LEVEL ?? (isProduction ? "info" : "debug"),
  } as const;

  if (!isProduction) {
    try {
      return pino({
        ...baseOptions,
        transport: {
          target: "pino-pretty",
          options: {
            colorize: true,
            singleLine: false,
            translateTime: "SYS:standard",
          },
        },
      });
    } catch {
      // pino-pretty is optional in dev/test environments.
    }
  }

  return pino(baseOptions);
}

export function createLogger(name: string) {
  return logger.child({ module: name });
}

export const logger = createBaseLogger("geo-benchmark-utility");

export default logger;
