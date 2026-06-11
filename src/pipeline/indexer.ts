import type { Database } from "bun:sqlite";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import type { RawRunRecord } from "./orchestrator";

export type IndexRunOptions = {
  productName?: string | null;
};

type RunSummary = {
  status?: string;
  mode?: string;
  totalCostUsd?: number;
  endedAt?: string;
};

export async function indexRun(
  runId: string,
  runsDir: string,
  db: Database,
  options: IndexRunOptions = {},
): Promise<void> {
  ensureTables(db);
  ensureColumns(db);
  const existing = db
    .query<{ run_id: string }, [string]>(
      "SELECT run_id FROM runs WHERE run_id = ?",
    )
    .get(runId);
  if (existing !== null) {
    return;
  }

  const rawPath = join(runsDir, runId, "raw.jsonl");
  const records = readRecords(rawPath);
  const summary = readSummary(join(runsDir, runId, "summary.json"));
  const timestamps = records
    .map((record) => record.timestamp)
    .filter((value): value is string => typeof value === "string")
    .sort();
  const fallbackNow = new Date().toISOString();
  const startedAt = timestamps[0] ?? fallbackNow;
  const endedAt =
    summary?.endedAt ?? timestamps[timestamps.length - 1] ?? fallbackNow;

  const insert = db.transaction(() => {
    db.run(
      "INSERT INTO runs (run_id, started_at, ended_at, mode, status, schema_version, config_hash, total_cost_usd, product_name) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
      [
        runId,
        startedAt,
        endedAt,
        summary?.mode ?? "benchmark",
        summary?.status ?? "success",
        1,
        null,
        summary?.totalCostUsd ?? maxCost(records),
        options.productName ?? null,
      ],
    );

    for (const record of records) {
      db.run(
        `INSERT OR IGNORE INTO query_results (
          run_id, query_id, provider, query_text, response_text, hit_status,
          mention_score, fuzzy_score, embedding_score, judge_score, citation_count,
          latency_ms, tokens_in, tokens_out, cost_usd, response_status, error, timestamp,
          recommendation_rank, rank_source, rank_evidence,
          answer_intent, deterministic_rank, deterministic_agrees_with_judge, rank_evidence_spans,
          competitors_mentioned, sentiment
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          runId,
          record.query_id,
          record.provider_id,
          record.query_text,
          record.response_text,
          record.hit ? "hit" : "miss",
          record.mention_score,
          record.fuzzy_score,
          record.embedding_score,
          record.judge_score,
          record.citation_count,
          record.latency_ms,
          record.tokens_in,
          record.tokens_out,
          record.cost_usd,
          record.response_status,
          record.response_status === "error" ? record.response_text : null,
          record.timestamp,
          record.recommendation_rank,
          record.rank_source,
          record.rank_evidence,
          record.answer_intent,
          record.deterministic_rank,
          record.deterministic_agrees_with_judge === null
            ? null
            : record.deterministic_agrees_with_judge
              ? 1
              : 0,
          record.rank_evidence_spans === null
            ? null
            : JSON.stringify(record.rank_evidence_spans),
          record.competitors_mentioned === undefined
            ? null
            : JSON.stringify(record.competitors_mentioned),
          record.sentiment ?? null,
        ],
      );

      for (const citation of record.citations ?? []) {
        db.run(
          "INSERT INTO citations (run_id, query_id, provider, url, domain, title, cited_text) VALUES (?, ?, ?, ?, ?, ?, ?)",
          [
            runId,
            record.query_id,
            record.provider_id,
            citation.url,
            citation.domain,
            citation.title,
            citation.cited_text,
          ],
        );
      }
    }
  });
  insert();
}

export async function reindexAll(runsDir: string, db: Database): Promise<void> {
  ensureTables(db);
  ensureColumns(db);
  const clear = db.transaction(() => {
    db.run("DELETE FROM citations");
    db.run("DELETE FROM query_results");
    db.run("DELETE FROM runs");
  });
  clear();

  if (!existsSync(runsDir)) {
    return;
  }

  for (const entry of readdirSync(runsDir, { withFileTypes: true })) {
    if (
      entry.isDirectory() &&
      existsSync(join(runsDir, entry.name, "raw.jsonl"))
    ) {
      await indexRun(entry.name, runsDir, db);
    }
  }
}

function readRecords(rawPath: string): RawRunRecord[] {
  if (!existsSync(rawPath)) {
    return [];
  }
  return readFileSync(rawPath, "utf8")
    .split("\n")
    .filter((line: string) => line.trim().length > 0)
    .map((line: string) => JSON.parse(line) as RawRunRecord);
}

function readSummary(summaryPath: string): RunSummary | null {
  if (!existsSync(summaryPath)) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(readFileSync(summaryPath, "utf8"));
    if (typeof parsed !== "object" || parsed === null) {
      return null;
    }
    return parsed as RunSummary;
  } catch {
    return null;
  }
}

function maxCost(records: RawRunRecord[]): number {
  return Math.max(0, ...records.map((record) => record.cost_usd ?? 0));
}

function ensureTables(db: Database): void {
  db.run(`CREATE TABLE IF NOT EXISTS runs (
    run_id TEXT PRIMARY KEY,
    started_at TEXT NOT NULL,
    ended_at TEXT,
    mode TEXT NOT NULL,
    status TEXT NOT NULL,
    schema_version INTEGER NOT NULL DEFAULT 1,
    config_hash TEXT,
    total_cost_usd REAL NOT NULL DEFAULT 0,
    product_name TEXT
  )`);
  db.run(`CREATE TABLE IF NOT EXISTS query_results (
    run_id TEXT NOT NULL,
    query_id TEXT NOT NULL,
    provider TEXT NOT NULL,
    query_text TEXT,
    response_text TEXT,
    hit_status TEXT,
    mention_score REAL,
    fuzzy_score REAL,
    embedding_score REAL,
    judge_score REAL,
    citation_count INTEGER NOT NULL DEFAULT 0,
    latency_ms INTEGER,
    tokens_in INTEGER,
    tokens_out INTEGER,
    cost_usd REAL,
    response_status TEXT,
    error TEXT,
    timestamp TEXT,
    recommendation_rank INTEGER,
    rank_source     TEXT,
    rank_evidence   TEXT,
    answer_intent TEXT,
    deterministic_rank INTEGER,
    deterministic_agrees_with_judge INTEGER,
    rank_evidence_spans TEXT,
    competitors_mentioned TEXT,
    sentiment TEXT,
    PRIMARY KEY (run_id, query_id, provider)
  )`);
  db.run(`CREATE TABLE IF NOT EXISTS citations (
    run_id TEXT NOT NULL,
    query_id TEXT NOT NULL,
    provider TEXT NOT NULL,
    url TEXT,
    domain TEXT,
    title TEXT,
    cited_text TEXT
  )`);
}

/** Adds columns introduced after a database was created (mirrors migration 0004). */
function ensureColumns(db: Database): void {
  const columns = new Set(
    db
      .query<{ name: string }, []>("PRAGMA table_info(query_results)")
      .all()
      .map((column) => column.name),
  );
  if (!columns.has("competitors_mentioned")) {
    db.run("ALTER TABLE query_results ADD COLUMN competitors_mentioned TEXT");
  }
  if (!columns.has("sentiment")) {
    db.run("ALTER TABLE query_results ADD COLUMN sentiment TEXT");
  }
}
