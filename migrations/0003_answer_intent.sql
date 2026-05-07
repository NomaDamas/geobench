-- Migration 0003_answer_intent.sql
-- Adds 4 columns to query_results for the semantic-first rank judge:
--   answer_intent (TEXT) — 'recommendation' | 'comparison' | 'neutral_info' | 'unknown'
--   deterministic_rank (INTEGER) — audit-only rank from deterministic list parser
--   deterministic_agrees_with_judge (INTEGER 0/1) — audit-only calibration signal
--   rank_evidence_spans (TEXT) — JSON-stringified array of judge evidence quotes

PRAGMA foreign_keys=off;
ALTER TABLE query_results ADD COLUMN answer_intent TEXT;
ALTER TABLE query_results ADD COLUMN deterministic_rank INTEGER;
ALTER TABLE query_results ADD COLUMN deterministic_agrees_with_judge INTEGER;
ALTER TABLE query_results ADD COLUMN rank_evidence_spans TEXT;
PRAGMA foreign_keys=on;
