import { describe, expect, test } from "bun:test";

import { parseSurfaceProvider } from "./surface-router";

describe("parseSurfaceProvider", () => {
  test("api: prefix routes to api surface", () => {
    const result = parseSurfaceProvider("api:openai");
    expect(result.surface).toBe("api");
    expect(result.providerId).toBe("openai");
  });

  test("cli: prefix routes to cli surface", () => {
    const result = parseSurfaceProvider("cli:claude-code");
    expect(result.surface).toBe("cli");
    expect(result.providerId).toBe("claude-code");
  });

  test("browser: prefix routes to browser surface", () => {
    const result = parseSurfaceProvider("browser:perplexity");
    expect(result.surface).toBe("browser");
    expect(result.providerId).toBe("perplexity");
  });

  test("bare api provider name defaults to api surface", () => {
    const result = parseSurfaceProvider("openai");
    expect(result.surface).toBe("api");
    expect(result.providerId).toBe("openai");
  });

  test("bare anthropic defaults to api surface", () => {
    const result = parseSurfaceProvider("anthropic");
    expect(result.surface).toBe("api");
    expect(result.providerId).toBe("anthropic");
  });

  test("bare cli tool name routes to cli surface", () => {
    const result = parseSurfaceProvider("claude-code");
    expect(result.surface).toBe("cli");
    expect(result.providerId).toBe("claude-code");
  });

  test("codex routes to cli surface", () => {
    const result = parseSurfaceProvider("codex");
    expect(result.surface).toBe("cli");
    expect(result.providerId).toBe("codex");
  });

  test("raw field preserved", () => {
    const result = parseSurfaceProvider("api:openai");
    expect(result.raw).toBe("api:openai");
  });
});
