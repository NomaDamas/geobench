import { afterEach, describe, expect, test } from "bun:test";

import { createDashboardServer } from "./server";

describe("dashboard API read-only methods", () => {
  let server: Server | null = null;

  afterEach(() => {
    server?.stop(true);
    server = null;
  });

  test("POST /api/runs returns 405", async () => {
    server = createDashboardServer({ port: 0 });

    const response = await fetch(`http://localhost:${server.port}/api/runs`, {
      method: "POST",
    });

    expect(response.status).toBe(405);
  });
});
