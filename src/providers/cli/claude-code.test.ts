import { beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";

import { claudeCodeAdapter } from "./claude-code";

const CAPABILITY_PATH = ".sisyphus/artifacts/cli-capability.json";

function writeCapability(status: string, cliVersion: string | null = null) {
  mkdirSync(".sisyphus/artifacts", { recursive: true });
  writeFileSync(
    CAPABILITY_PATH,
    JSON.stringify([
      {
        tool: "claude",
        status,
        cliVersion,
        lastChecked: new Date().toISOString(),
      },
    ]),
  );
}

const mockQuery = {
  id: "q1",
  text: "What is 2+2?",
  language: "en",
  persona_id: "p1",
  intent_id: "i1",
  hash: "abc123",
};
const mockConfig = { provider_id: "openai" as const, model: "claude-code" };

describe("claudeCodeAdapter", () => {
  beforeEach(() => {
    writeCapability("ok", "1.2.3");
  });

  test("returns missing status when capability shows missing", async () => {
    writeCapability("missing");
    const result = await claudeCodeAdapter(mockQuery, mockConfig);
    expect(result.surface).toBe("cli");
    expect(result.surfaceStatus).toBe("missing");
    expect(result.status).toBe("error");
  });

  test("returns auth_required status when capability shows auth_required", async () => {
    writeCapability("auth_required", "1.0.0");
    const result = await claudeCodeAdapter(mockQuery, mockConfig);
    expect(result.surface).toBe("cli");
    expect(result.surfaceStatus).toBe("auth_required");
  });

  test("surface is always cli", async () => {
    writeCapability("missing");
    const result = await claudeCodeAdapter(mockQuery, mockConfig);
    expect(result.surface).toBe("cli");
  });

  test("wallClockMs is a non-negative number", async () => {
    writeCapability("missing");
    const result = await claudeCodeAdapter(mockQuery, mockConfig);
    expect(typeof result.wallClockMs).toBe("number");
    expect(result.wallClockMs).toBeGreaterThanOrEqual(0);
  });

  test("cliVersion from capability matrix", async () => {
    writeCapability("missing", "2.0.0");
    const result = await claudeCodeAdapter(mockQuery, mockConfig);
    expect(result.cliVersion).toBe("2.0.0");
  });
});
