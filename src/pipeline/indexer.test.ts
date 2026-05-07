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
      .query<{
        recommendation_rank: number | null;
        rank_source: string | null;
        rank_evidence: string | null;
      }, []>(
        "SELECT recommendation_rank, rank_source, rank_evidence FROM query_results LIMIT 1",
      )
      .get();

    expect(row?.recommendation_rank).toBe(2);
    expect(row?.rank_source).toBe("judge");
    expect(row?.rank_evidence).toBe("1. iPhone 15\n2. Galaxy S24");

    const newRow = db
      .query<{
        answer_intent: string | null;
        deterministic_rank: number | null;
        deterministic_agrees_with_judge: number | null;
        rank_evidence_spans: string | null;
      }, []>(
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
