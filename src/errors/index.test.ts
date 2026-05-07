import { describe, expect, test } from "bun:test";

import { ProviderError } from "./index";

describe("error serialization", () => {
  test("serializes the cause chain", () => {
    const error = new ProviderError("upstream failed", {
      provider: "openai",
      cause: new Error("ECONNRESET"),
    });

    const json = error.toJSON();

    expect(json.message).toBe("upstream failed");
    expect(JSON.stringify(json)).toContain("ECONNRESET");
    expect(JSON.stringify(json)).toContain("upstream failed");
  });
});
