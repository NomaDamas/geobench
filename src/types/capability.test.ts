import { describe, expect, test } from "bun:test";

import { CapabilityMatrix, CliCapability } from "./capability";

describe("CliCapability schema", () => {
  test("parses ok status", () => {
    const result = CliCapability.parse({
      tool: "claude",
      status: "ok",
      cliVersion: "1.2.3",
      lastChecked: "2026-01-01T00:00:00.000Z",
      smokeTest: { ok: true, durationMs: 100 },
    });
    expect(result.status).toBe("ok");
    expect(result.cliVersion).toBe("1.2.3");
  });

  test("parses missing status", () => {
    const result = CliCapability.parse({
      tool: "codex",
      status: "missing",
      cliVersion: null,
      lastChecked: "2026-01-01T00:00:00.000Z",
    });
    expect(result.status).toBe("missing");
    expect(result.cliVersion).toBeNull();
    expect(result.smokeTest).toBeUndefined();
  });

  test("parses auth_required status", () => {
    const result = CliCapability.parse({
      tool: "gemini",
      status: "auth_required",
      cliVersion: "2.0.0",
      lastChecked: "2026-01-01T00:00:00.000Z",
      smokeTest: { ok: false, durationMs: 50, error: "auth_required" },
    });
    expect(result.status).toBe("auth_required");
  });

  test("parses json_unsupported status", () => {
    const result = CliCapability.parse({
      tool: "hermes",
      status: "json_unsupported",
      cliVersion: null,
      lastChecked: "2026-01-01T00:00:00.000Z",
      smokeTest: { ok: false, durationMs: 200, error: "json_parse_failed" },
    });
    expect(result.status).toBe("json_unsupported");
  });

  test("rejects invalid status", () => {
    expect(() =>
      CliCapability.parse({
        tool: "claude",
        status: "unknown_status",
        cliVersion: null,
        lastChecked: "2026-01-01T00:00:00.000Z",
      }),
    ).toThrow();
  });
});

describe("CapabilityMatrix schema", () => {
  test("parses array of capabilities", () => {
    const matrix = CapabilityMatrix.parse([
      {
        tool: "claude",
        status: "ok",
        cliVersion: "1.0.0",
        lastChecked: "2026-01-01T00:00:00.000Z",
      },
      {
        tool: "codex",
        status: "missing",
        cliVersion: null,
        lastChecked: "2026-01-01T00:00:00.000Z",
      },
    ]);
    expect(matrix).toHaveLength(2);
  });

  test("parses empty array", () => {
    const matrix = CapabilityMatrix.parse([]);
    expect(matrix).toHaveLength(0);
  });
});
