import { Database } from "bun:sqlite";
import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { indexRun } from "../src/pipeline/indexer";
import type { RawRunRecord } from "../src/pipeline/orchestrator";
import { createDashboardServer } from "./server";

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function tempRunsDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "geobench-dash-"));
  tempDirs.push(dir);
  return dir;
}

function record(
  queryId: string,
  overrides: Partial<RawRunRecord> = {},
): RawRunRecord {
  return {
    run_id: "run-1",
    query_id: queryId,
    provider_id: "openai",
    query_text: `query ${queryId}`,
    response_text: "갤럭시 S25 추천드립니다. 아이폰 16도 좋습니다.",
    response_status: "success",
    citations: [
      {
        url: "https://samsung.com/galaxy-s25",
        title: "Galaxy S25",
        cited_text: null,
        domain: "samsung.com",
      },
      {
        url: "https://blog.example/review",
        title: "Review",
        cited_text: null,
        domain: "blog.example",
      },
    ],
    mention_score: 1,
    fuzzy_score: 0,
    embedding_score: 0,
    judge_score: 0.95,
    citation_count: 1,
    hit: true,
    recommendation_rank: 1,
    rank_source: "judge",
    rank_evidence: "갤럭시 S25 추천드립니다.",
    rank_evidence_spans: ["갤럭시 S25 추천드립니다."],
    answer_intent: "recommendation",
    deterministic_rank: 1,
    deterministic_agrees_with_judge: true,
    sentiment: "positive",
    competitors_mentioned: ["아이폰 16"],
    latency_ms: 1200,
    tokens_in: 100,
    tokens_out: 400,
    cost_usd: 0.01,
    variance: null,
    timestamp: "2026-06-01T00:00:00.000Z",
    ...overrides,
  };
}

async function seedRunsDir(): Promise<string> {
  const runsDir = tempRunsDir();
  const runDir = join(runsDir, "run-1");
  mkdirSync(runDir, { recursive: true });
  writeFileSync(
    join(runDir, "raw.jsonl"),
    [
      record("q1"),
      record("q2", {
        hit: false,
        recommendation_rank: null,
        rank_source: "none",
        answer_intent: "neutral_info",
        sentiment: null,
        competitors_mentioned: ["아이폰 16", "Pixel 10"],
        citation_count: 0,
        citations: [],
      }),
    ]
      .map((item) => JSON.stringify(item))
      .join("\n"),
  );
  writeFileSync(
    join(runDir, "summary.json"),
    JSON.stringify({
      runId: "run-1",
      status: "success",
      mode: "benchmark",
      totalCostUsd: 0.02,
      endedAt: "2026-06-01T00:10:00.000Z",
      qualityAdvisories: [
        {
          code: "low_query_count",
          severity: "warning",
          message: "Only 2 queries were benchmarked.",
          recommendation: "Use at least 30 queries.",
        },
      ],
    }),
  );
  const db = new Database(join(runsDir, "index.db"));
  await indexRun("run-1", runsDir, db, { productName: "갤럭시 S25" });
  db.close();
  return runsDir;
}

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

  test("GET /api/runs lists indexed runs with product metadata", async () => {
    const runsDir = await seedRunsDir();
    server = createDashboardServer({
      port: 0,
      dbPath: join(runsDir, "index.db"),
    });

    const response = await fetch(`http://localhost:${server.port}/api/runs`);
    const body = (await response.json()) as { runs: Array<Record<string, unknown>> };

    expect(response.status).toBe(200);
    expect(body.runs).toHaveLength(1);
    expect(body.runs[0]?.run_id).toBe("run-1");
    expect(body.runs[0]?.product_name).toBe("갤럭시 S25");
    expect(body.runs[0]?.mode).toBe("benchmark");
  });

  test("GET /api/runs/:id returns extended metrics and advisories", async () => {
    const runsDir = await seedRunsDir();
    server = createDashboardServer({
      port: 0,
      dbPath: join(runsDir, "index.db"),
    });

    const response = await fetch(
      `http://localhost:${server.port}/api/runs/run-1`,
    );
    const body = (await response.json()) as {
      metrics: Record<string, Record<string, unknown>>;
      advisories: Array<{ code: string }>;
    };

    expect(response.status).toBe(200);
    const openai = body.metrics.openai;
    expect(openai.hitRate).toBeCloseTo(0.5, 10);
    expect(openai.hitRateCI).toHaveProperty("lo");
    expect(openai.hitRateCI).toHaveProperty("hi");
    // voice: target 1, 아이폰 16 → 2, Pixel 10 → 1 → SoV = 0.25
    expect(openai.mentionShareOfVoice).toBeCloseTo(0.25, 10);
    const breakdown = openai.shareOfVoiceBreakdown as Array<{
      name: string;
      isTarget: boolean;
    }>;
    expect(breakdown.find((e) => e.isTarget)?.name).toBe("갤럭시 S25");
    // citations: 1 target citation_count / 2 total citation rows
    expect(openai.citationShare).toBeCloseTo(0.5, 10);
    expect(body.advisories).toHaveLength(1);
    expect(body.advisories[0]?.code).toBe("low_query_count");
  });

  test("GET /api/runs/:id/citations returns domain frequencies", async () => {
    const runsDir = await seedRunsDir();
    server = createDashboardServer({
      port: 0,
      dbPath: join(runsDir, "index.db"),
    });

    const response = await fetch(
      `http://localhost:${server.port}/api/runs/run-1/citations`,
    );
    const body = (await response.json()) as {
      domains: Array<{ domain: string; count: number }>;
      byProvider: Record<string, Array<{ domain: string; count: number }>>;
    };

    expect(response.status).toBe(200);
    expect(body.domains).toEqual([
      { domain: "blog.example", count: 1 },
      { domain: "samsung.com", count: 1 },
    ]);
    expect(body.byProvider.openai).toHaveLength(2);
  });

  test("GET /api/runs/:id/queries includes sentiment and competitors", async () => {
    const runsDir = await seedRunsDir();
    server = createDashboardServer({
      port: 0,
      dbPath: join(runsDir, "index.db"),
    });

    const response = await fetch(
      `http://localhost:${server.port}/api/runs/run-1/queries`,
    );
    const body = (await response.json()) as {
      queries: Array<Record<string, unknown>>;
    };

    expect(response.status).toBe(200);
    expect(body.queries).toHaveLength(2);
    const q1 = body.queries.find((q) => q.query_id === "q1");
    expect(q1?.sentiment).toBe("positive");
    expect(q1?.competitors_mentioned).toEqual(["아이폰 16"]);
  });

  test("GET /api/runs/:id 404s for unknown run", async () => {
    const runsDir = await seedRunsDir();
    server = createDashboardServer({
      port: 0,
      dbPath: join(runsDir, "index.db"),
    });

    const response = await fetch(
      `http://localhost:${server.port}/api/runs/nope`,
    );
    expect(response.status).toBe(404);
  });
});
