import { afterEach, describe, expect, test } from "bun:test";

describe("logger redaction", () => {
  const originalWrite = process.stdout.write.bind(process.stdout);

  afterEach(() => {
    process.stdout.write = originalWrite;
  });

  test("redacts API keys from log output", () => {
    let output = "";

    process.stdout.write = ((chunk: string | Uint8Array) => {
      output +=
        typeof chunk === "string" ? chunk : new TextDecoder().decode(chunk);
      return true;
    }) as typeof process.stdout.write;

    const { createLogger } = require("./logger") as typeof import("./logger");
    const testLogger = createLogger("logger-test");

    testLogger.info({ apiKey: "sk-test-12345" }, "redaction check");

    expect(output).toContain("[Redacted]");
    expect(output).not.toContain("sk-test-12345");
  });
});
