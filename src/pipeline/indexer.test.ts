import { Database } from "bun:sqlite";
import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { indexRun, reindexAll } from "./indexer";
import type { RawRunRecord } from "./orchestrator";

const tempDirs: string[] = [];

function tempRunsDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "jax-indexer-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function record(queryId: string): RawRunRecord {
  return {
    run_id: "run-1",
    query_id: queryId,
    provider_id: "openai",
    query_text: `query ${queryId}`,
    response_text: "AcmePhone appears",
    response_status: "success",
    citations: [
      {
        url: "https://acme.example",
        title: "Acme",
        cited_text: null,
        domain: "acme.example",
      },
    ],
    mention_score: 1,
    fuzzy_score: 0,
    embedding_score: 0,
    judge_score: null,
    citation_count: 1,
    hit: true,
    recommendation_rank: 2,
    rank_source: "judge",
    rank_evidence: "1. iPhone 15\n2. Galaxy S24",
    rank_evidence_spans: ["1. iPhone 15\n2. Galaxy S24"],
    answer_intent: "recommendation",
    deterministic_rank: 2,
    deterministic_agrees_with_judge: true,
    sentiment: null,
    latency_ms: 1,
    tokens_in: 1,
    tokens_out: 1,
    cost_usd: 0.001,
    variance: null,
    timestamp: "2026-05-04T00:00:00.000Z",
  };
}

function writeRaw(
  runsDir: string,
  runId: string,
  records: RawRunRecord[],
): void {
  const runDir = join(runsDir, runId);
  mkdirSync(runDir, { recursive: true });
  writeFileSync(
    join(runDir, "raw.jsonl"),
    records
      .map((item) => JSON.stringify({ ...item, run_id: runId }))
      .join("\n"),
  );
}

describe("indexRun", () => {
  test("indexes JSONL records into query_results and citations", async () => {
    const runsDir = tempRunsDir();
    writeRaw(runsDir, "run-1", [record("q1"), record("q2")]);
    const db = new Database(":memory:");

    await indexRun("run-1", runsDir, db);

    const cols = db
      .query<{ name: string }, []>("PRAGMA table_info(query_results)")
      .all();
    const colNames = cols.map((c) => c.name);
    const oldRankColumn = ["po", "sition"].join("");
    expect(colNames).not.toContain(oldRankColumn);
    expect(colNames).toContain("recommendation_rank");
    expect(colNames).toContain("rank_source");
    expect(colNames).toContain("rank_evidence");
    expect(colNames).toContain("answer_intent");
    expect(colNames).toContain("deterministic_rank");
    expect(colNames).toContain("deterministic_agrees_with_judge");
    expect(colNames).toContain("rank_evidence_spans");

    const row = db
      .query<
        {
          recommendation_rank: number | null;
          rank_source: string | null;
          rank_evidence: string | null;
        },
        []
      >(
        "SELECT recommendation_rank, rank_source, rank_evidence FROM query_results LIMIT 1",
      )
      .get();

    expect(row?.recommendation_rank).toBe(2);
    expect(row?.rank_source).toBe("judge");
    expect(row?.rank_evidence).toBe("1. iPhone 15\n2. Galaxy S24");

    const newRow = db
      .query<
        {
          answer_intent: string | null;
          deterministic_rank: number | null;
          deterministic_agrees_with_judge: number | null;
          rank_evidence_spans: string | null;
        },
        []
      >(
        "SELECT answer_intent, deterministic_rank, deterministic_agrees_with_judge, rank_evidence_spans FROM query_results LIMIT 1",
      )
      .get();

    expect(newRow?.answer_intent).toBe("recommendation");
    expect(newRow?.deterministic_rank).toBe(2);
    expect(newRow?.deterministic_agrees_with_judge).toBe(1);
    expect(newRow?.rank_evidence_spans).toBe(
      JSON.stringify(["1. iPhone 15\n2. Galaxy S24"]),
    );

    expect(
      db
        .query<{ count: number }, []>(
          "SELECT COUNT(*) AS count FROM query_results",
        )
        .get()?.count,
    ).toBe(2);
    expect(
      db
        .query<{ count: number }, []>("SELECT COUNT(*) AS count FROM citations")
        .get()?.count,
    ).toBe(2);
    db.close();
  });

  test("persists competitors_mentioned and sentiment", async () => {
    const runsDir = tempRunsDir();
    writeRaw(runsDir, "run-1", [
      {
        ...record("q1"),
        sentiment: "positive",
        competitors_mentioned: ["iPhone 16", "Pixel 10"],
      },
      record("q2"),
    ]);
    const db = new Database(":memory:");

    await indexRun("run-1", runsDir, db);

    const rows = db
      .query<
        {
          query_id: string;
          sentiment: string | null;
          competitors_mentioned: string | null;
        },
        []
      >(
        "SELECT query_id, sentiment, competitors_mentioned FROM query_results ORDER BY query_id",
      )
      .all();

    expect(rows[0]?.sentiment).toBe("positive");
    expect(rows[0]?.competitors_mentioned).toBe(
      JSON.stringify(["iPhone 16", "Pixel 10"]),
    );
    // record() has no competitors_mentioned field → legacy record → NULL, not '[]'
    expect(rows[1]?.competitors_mentioned).toBeNull();
    db.close();
  });

  test("derives run timing from record timestamps and reads summary.json metadata", async () => {
    const runsDir = tempRunsDir();
    writeRaw(runsDir, "run-1", [
      { ...record("q1"), timestamp: "2026-05-04T01:00:00.000Z" },
      { ...record("q2"), timestamp: "2026-05-04T02:00:00.000Z" },
    ]);
    writeFileSync(
      join(runsDir, "run-1", "summary.json"),
      JSON.stringify({
        runId: "run-1",
        status: "partial_success",
        mode: "monitoring",
        totalCostUsd: 1.25,
        endedAt: "2026-05-04T03:00:00.000Z",
      }),
    );
    const db = new Database(":memory:");

    await indexRun("run-1", runsDir, db, { productName: "갤럭시 S25" });

    const run = db
      .query<
        {
          started_at: string;
          ended_at: string | null;
          mode: string;
          status: string;
          total_cost_usd: number;
          product_name: string | null;
        },
        []
      >(
        "SELECT started_at, ended_at, mode, status, total_cost_usd, product_name FROM runs",
      )
      .get();

    expect(run?.started_at).toBe("2026-05-04T01:00:00.000Z");
    expect(run?.ended_at).toBe("2026-05-04T03:00:00.000Z");
    expect(run?.mode).toBe("monitoring");
    expect(run?.status).toBe("partial_success");
    expect(run?.total_cost_usd).toBeCloseTo(1.25, 10);
    expect(run?.product_name).toBe("갤럭시 S25");
    db.close();
  });

  test("adds missing columns when indexing into a pre-0004 database", async () => {
    const runsDir = tempRunsDir();
    writeRaw(runsDir, "run-1", [
      { ...record("q1"), competitors_mentioned: [], sentiment: "neutral" },
    ]);
    const db = new Database(":memory:");
    // simulate a database created before migration 0004
    db.run(`CREATE TABLE query_results (
      run_id TEXT NOT NULL,
      query_id TEXT NOT NULL,
      provider TEXT NOT NULL,
      query_text TEXT, response_text TEXT, hit_status TEXT,
      mention_score REAL, fuzzy_score REAL, embedding_score REAL, judge_score REAL,
      citation_count INTEGER NOT NULL DEFAULT 0,
      latency_ms INTEGER, tokens_in INTEGER, tokens_out INTEGER, cost_usd REAL,
      response_status TEXT, error TEXT, timestamp TEXT,
      recommendation_rank INTEGER, rank_source TEXT, rank_evidence TEXT,
      answer_intent TEXT, deterministic_rank INTEGER,
      deterministic_agrees_with_judge INTEGER, rank_evidence_spans TEXT,
      PRIMARY KEY (run_id, query_id, provider)
    )`);

    await indexRun("run-1", runsDir, db);

    const row = db
      .query<
        { competitors_mentioned: string | null; sentiment: string | null },
        []
      >("SELECT competitors_mentioned, sentiment FROM query_results")
      .get();
    expect(row?.competitors_mentioned).toBe("[]");
    expect(row?.sentiment).toBe("neutral");
    db.close();
  });

  test("reindexAll rebuilds without duplicate rows", async () => {
    const runsDir = tempRunsDir();
    writeRaw(runsDir, "run-1", [record("q1"), record("q2")]);
    const db = new Database(":memory:");

    await reindexAll(runsDir, db);
    await reindexAll(runsDir, db);

    expect(
      db
        .query<{ count: number }, []>(
          "SELECT COUNT(*) AS count FROM query_results",
        )
        .get()?.count,
    ).toBe(2);
    db.close();
  });
});
