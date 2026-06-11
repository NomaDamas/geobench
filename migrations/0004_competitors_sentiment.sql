-- Migration 0004_competitors_sentiment.sql
-- Adds 2 columns to query_results:
--   competitors_mentioned (TEXT) — JSON-stringified array of competitor names
--     (from spec.competitors) detected in the response. NULL = the record was
--     written before competitor tracking existed; '[]' = tracked, none found.
--     Feeds mentionShareOfVoice (industry-standard share of voice).
--   sentiment (TEXT) — 'positive' | 'neutral' | 'negative' from the LLM judge;
--     NULL when the row was not judged.

PRAGMA foreign_keys=off;
ALTER TABLE query_results ADD COLUMN competitors_mentioned TEXT;
ALTER TABLE query_results ADD COLUMN sentiment TEXT;
PRAGMA foreign_keys=on;
