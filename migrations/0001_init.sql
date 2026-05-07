CREATE TABLE IF NOT EXISTS runs (
  run_id          TEXT PRIMARY KEY,
  started_at      TEXT NOT NULL,
  ended_at        TEXT,
  mode            TEXT NOT NULL,
  status          TEXT NOT NULL,
  schema_version  INTEGER NOT NULL DEFAULT 1,
  config_hash     TEXT,
  total_cost_usd  REAL NOT NULL DEFAULT 0,
  product_name    TEXT
);

CREATE TABLE IF NOT EXISTS query_results (
  run_id          TEXT NOT NULL,
  query_id        TEXT NOT NULL,
  provider        TEXT NOT NULL,
  query_text      TEXT,
  response_text   TEXT,
  hit_status      TEXT,
  position        INTEGER,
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
  PRIMARY KEY (run_id, query_id, provider)
);

CREATE TABLE IF NOT EXISTS citations (
  run_id      TEXT NOT NULL,
  query_id    TEXT NOT NULL,
  provider    TEXT NOT NULL,
  url         TEXT,
  domain      TEXT,
  title       TEXT,
  cited_text  TEXT
);

CREATE TABLE IF NOT EXISTS run_metadata (
  run_id  TEXT NOT NULL,
  key     TEXT NOT NULL,
  value   TEXT,
  PRIMARY KEY (run_id, key)
);

CREATE TABLE IF NOT EXISTS _schema_migrations (
  version     TEXT PRIMARY KEY,
  applied_at  TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_runs_started_at
  ON runs (started_at);

CREATE INDEX IF NOT EXISTS idx_query_results_run_id
  ON query_results (run_id);

CREATE INDEX IF NOT EXISTS idx_citations_domain
  ON citations (domain);
