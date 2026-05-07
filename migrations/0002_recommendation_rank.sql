-- Migration 0002_recommendation_rank.sql
-- Replaces the meaningless `position` column, which stored first-mention
-- character offsets, with explicit rank-based metadata for downstream scoring.
-- This is a destructive rebuild migration for pre-production data only.
-- No existing run data needs to be preserved in this environment.
-- Adds nullable rank columns: recommendation_rank, rank_source, rank_evidence.
-- rank_source enum values: 'list' | 'prose' | 'judge' | 'judge_invalid' | 'none'.

PRAGMA foreign_keys=off;

CREATE TABLE query_results_new (
  run_id          TEXT NOT NULL,
  query_id        TEXT NOT NULL,
  provider        TEXT NOT NULL,
  query_text      TEXT,
  response_text   TEXT,
  hit_status      TEXT,
  mention_score   REAL,
  fuzzy_score     REAL,
  embedding_score REAL,
  judge_score     REAL,
  citation_count  INTEGER NOT NULL DEFAULT 0,
  latency_ms      INTEGER,
  tokens_in       INTEGER,
  tokens_out      INTEGER,
  cost_usd        REAL,
  response_status TEXT,
  error           TEXT,
  timestamp       TEXT,
  recommendation_rank INTEGER,
  rank_source     TEXT,
  rank_evidence   TEXT,
  PRIMARY KEY (run_id, query_id, provider)
);

INSERT INTO query_results_new (
  run_id, query_id, provider, query_text, response_text, hit_status,
  mention_score, fuzzy_score, embedding_score, judge_score, citation_count,
  latency_ms, tokens_in, tokens_out, cost_usd, response_status, error, timestamp,
  recommendation_rank, rank_source, rank_evidence
)
SELECT
  run_id, query_id, provider, query_text, response_text, hit_status,
  mention_score, fuzzy_score, embedding_score, judge_score, citation_count,
  latency_ms, tokens_in, tokens_out, cost_usd, response_status, error, timestamp,
  NULL, NULL, NULL
FROM query_results;

DROP TABLE query_results;
ALTER TABLE query_results_new RENAME TO query_results;

CREATE INDEX IF NOT EXISTS idx_query_results_run_id ON query_results (run_id);

PRAGMA foreign_keys=on;
