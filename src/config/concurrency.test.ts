import { afterEach, beforeEach, describe, expect, test } from "bun:test";

import { CONCURRENCY_CAPS, getConcurrencyCap } from "./concurrency";

describe("CONCURRENCY_CAPS", () => {
  test("has correct defaults", () => {
    expect(CONCURRENCY_CAPS.api).toBe(20);
    expect(CONCURRENCY_CAPS.cli).toBe(3);
    expect(CONCURRENCY_CAPS.browser).toBe(2);
  });
});

describe("getConcurrencyCap", () => {
  const savedEnv: Record<string, string | undefined> = {};

  beforeEach(() => {
    savedEnv.GEO_CONCURRENCY_API = process.env.GEO_CONCURRENCY_API;
    savedEnv.GEO_CONCURRENCY_CLI = process.env.GEO_CONCURRENCY_CLI;
    savedEnv.GEO_CONCURRENCY_BROWSER = process.env.GEO_CONCURRENCY_BROWSER;
    delete process.env.GEO_CONCURRENCY_API;
    delete process.env.GEO_CONCURRENCY_CLI;
    delete process.env.GEO_CONCURRENCY_BROWSER;
  });

  afterEach(() => {
    for (const [key, val] of Object.entries(savedEnv)) {
      if (val === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = val;
      }
    }
  });

  test("returns defaults when no env vars set", () => {
    expect(getConcurrencyCap("api")).toBe(20);
    expect(getConcurrencyCap("cli")).toBe(3);
    expect(getConcurrencyCap("browser")).toBe(2);
  });

  test("env override applies for cli", () => {
    process.env.GEO_CONCURRENCY_CLI = "1";
    expect(getConcurrencyCap("cli")).toBe(1);
  });

  test("env override applies for api", () => {
    process.env.GEO_CONCURRENCY_API = "5";
    expect(getConcurrencyCap("api")).toBe(5);
  });

  test("invalid env (non-number) falls back to default", () => {
    process.env.GEO_CONCURRENCY_CLI = "not-a-number";
    expect(getConcurrencyCap("cli")).toBe(3);
  });

  test("invalid env (zero) falls back to default", () => {
    process.env.GEO_CONCURRENCY_CLI = "0";
    expect(getConcurrencyCap("cli")).toBe(3);
  });

  test("invalid env (negative) falls back to default", () => {
    process.env.GEO_CONCURRENCY_CLI = "-1";
    expect(getConcurrencyCap("cli")).toBe(3);
  });
});
