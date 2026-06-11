/**
 * Dashboard backend (Bun HTTP).
 *
 * Read-only by design: ANY non-GET request returns 405.
 * Default port: 5174.
 *
 * Routes:
 *   GET  /api/health
 *   GET  /api/runs
 *   GET  /api/runs/:runId
 *   GET  /api/runs/:runId/queries
 *   GET  /api/runs/:runId/citations
 *   GET  /api/compare?run1=X&run2=Y
 */

import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

import { getDb } from "../src/db/connection";
import { aggregateRun, compareRuns } from "../src/pipeline/aggregator";
import type { QualityAdvisory } from "../src/pipeline/quality";

const PORT = Number(process.env.GEOBENCH_DASH_API_PORT ?? 5174);
const DEFAULT_DB_PATH = process.env.GEOBENCH_DB_PATH ?? "./runs/index.db";

type RunRow = {
  run_id: string;
  started_at: string;
  ended_at: string | null;
  mode: string;
  status: string;
  schema_version: number;
  config_hash: string | null;
  total_cost_usd: number;
  product_name: string | null;
};

type AnswerIntent =
  | "recommendation"
  | "comparison"
  | "neutral_info"
  | "unknown";

type QueryResultRowRaw = {
  run_id: string;
  query_id: string;
  provider: string;
  query_text: string | null;
  response_text: string | null;
  hit_status: string | null;
  recommendation_rank: number | null;
  rank_source: "judge" | "judge_invalid" | "none" | null;
  rank_evidence: string | null;
  rank_evidence_spans: string | null;
  answer_intent: AnswerIntent | null;
  deterministic_rank: number | null;
  deterministic_agrees_with_judge: number | null;
  mention_score: number | null;
  fuzzy_score: number | null;
  embedding_score: number | null;
  judge_score: number | null;
  citation_count: number;
  sentiment: string | null;
  competitors_mentioned: string | null;
  latency_ms: number | null;
  tokens_in: number | null;
  tokens_out: number | null;
  cost_usd: number | null;
  response_status: string | null;
  error: string | null;
  timestamp: string | null;
};

type QueryResultRow = Omit<
  QueryResultRowRaw,
  | "rank_evidence_spans"
  | "deterministic_agrees_with_judge"
  | "competitors_mentioned"
> & {
  rank_evidence_spans: string[] | null;
  deterministic_agrees_with_judge: boolean | null;
  competitors_mentioned: string[] | null;
};

function parseJsonStringArray(raw: string | null): string[] | null {
  if (raw === null || raw === "") return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed === null) return null;
    if (!Array.isArray(parsed)) return null;
    return parsed.filter((s): s is string => typeof s === "string");
  } catch {
    return null;
  }
}

function mapQueryResultRow(row: QueryResultRowRaw): QueryResultRow {
  const {
    rank_evidence_spans,
    deterministic_agrees_with_judge,
    competitors_mentioned,
    ...rest
  } = row;
  return {
    ...rest,
    rank_evidence_spans: parseJsonStringArray(rank_evidence_spans),
    deterministic_agrees_with_judge:
      deterministic_agrees_with_judge === null
        ? null
        : Boolean(deterministic_agrees_with_judge),
    competitors_mentioned: parseJsonStringArray(competitors_mentioned),
  };
}

function jsonResponse(body: unknown, init?: ResponseInit): Response {
  return new Response(JSON.stringify(body), {
    ...init,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      ...(init?.headers ?? {}),
    },
  });
}

function methodNotAllowed(): Response {
  return jsonResponse(
    {
      error: "method_not_allowed",
      message: "Dashboard API is read-only. Use GET.",
    },
    { status: 405, headers: { allow: "GET" } },
  );
}

function notFound(message = "not_found"): Response {
  return jsonResponse({ error: message }, { status: 404 });
}

function badRequest(message: string): Response {
  return jsonResponse({ error: "bad_request", message }, { status: 400 });
}

function ensureDbAvailable(
  dbPath: string,
): { ok: true } | { ok: false; response: Response } {
  const absolute = resolve(dbPath);
  if (!existsSync(absolute)) {
    return {
      ok: false,
      response: jsonResponse(
        {
          error: "db_not_found",
          message: `SQLite database not found at ${absolute}. Run the pipeline first or set GEOBENCH_DB_PATH.`,
          dbPath: absolute,
        },
        { status: 503 },
      ),
    };
  }
  return { ok: true };
}

function listRuns(dbPath: string): RunRow[] {
  const db = getDb(dbPath);
  return db
    .query<RunRow, []>(
      "SELECT run_id, started_at, ended_at, mode, status, schema_version, config_hash, total_cost_usd, product_name FROM runs ORDER BY started_at DESC",
    )
    .all();
}

function getRun(dbPath: string, runId: string): RunRow | null {
  const db = getDb(dbPath);
  const row = db
    .query<RunRow, [string]>(
      "SELECT run_id, started_at, ended_at, mode, status, schema_version, config_hash, total_cost_usd, product_name FROM runs WHERE run_id = ?",
    )
    .get(runId);
  return row ?? null;
}

function listQueriesForRun(dbPath: string, runId: string): QueryResultRow[] {
  const db = getDb(dbPath);
  const rows = db
    .query<QueryResultRowRaw, [string]>(
      `SELECT run_id, query_id, provider, query_text, response_text, hit_status,
              recommendation_rank, rank_source, rank_evidence, rank_evidence_spans,
              answer_intent, deterministic_rank, deterministic_agrees_with_judge,
              mention_score, fuzzy_score, embedding_score, judge_score, citation_count,
              sentiment, competitors_mentioned,
              latency_ms, tokens_in, tokens_out, cost_usd, response_status, error, timestamp
         FROM query_results
        WHERE run_id = ?
        ORDER BY query_id, provider`,
    )
    .all(runId);
  return rows.map(mapQueryResultRow);
}

type DomainCount = { domain: string; count: number };

function listCitationsForRun(
  dbPath: string,
  runId: string,
): { domains: DomainCount[]; byProvider: Record<string, DomainCount[]> } {
  const db = getDb(dbPath);
  let rows: Array<{ provider: string; domain: string | null }>;
  try {
    rows = db
      .query<{ provider: string; domain: string | null }, [string]>(
        "SELECT provider, domain FROM citations WHERE run_id = ?",
      )
      .all(runId);
  } catch {
    return { domains: [], byProvider: {} };
  }

  const overall = new Map<string, number>();
  const perProvider = new Map<string, Map<string, number>>();
  for (const row of rows) {
    if (!row.domain) continue;
    overall.set(row.domain, (overall.get(row.domain) ?? 0) + 1);
    const providerMap =
      perProvider.get(row.provider) ?? new Map<string, number>();
    providerMap.set(row.domain, (providerMap.get(row.domain) ?? 0) + 1);
    perProvider.set(row.provider, providerMap);
  }

  const sortCounts = (map: Map<string, number>): DomainCount[] =>
    [...map.entries()]
      .map(([domain, count]) => ({ domain, count }))
      .sort((a, b) => b.count - a.count || a.domain.localeCompare(b.domain));

  const byProvider: Record<string, DomainCount[]> = {};
  for (const [provider, counts] of perProvider) {
    byProvider[provider] = sortCounts(counts);
  }

  return { domains: sortCounts(overall), byProvider };
}

function readAdvisories(dbPath: string, runId: string): QualityAdvisory[] {
  const summaryPath = join(dirname(resolve(dbPath)), runId, "summary.json");
  if (!existsSync(summaryPath)) {
    return [];
  }
  try {
    const parsed: unknown = JSON.parse(readFileSync(summaryPath, "utf8"));
    if (typeof parsed !== "object" || parsed === null) {
      return [];
    }
    const advisories = (parsed as { qualityAdvisories?: unknown })
      .qualityAdvisories;
    if (!Array.isArray(advisories)) {
      return [];
    }
    return advisories as QualityAdvisory[];
  } catch {
    return [];
  }
}

async function handleGet(url: URL, dbPath: string): Promise<Response> {
  const path = url.pathname;

  if (path === "/api/health") {
    return jsonResponse({ ok: true, dbPath: resolve(dbPath) });
  }

  const dbCheck = ensureDbAvailable(dbPath);
  if (!dbCheck.ok) return dbCheck.response;

  if (path === "/api/runs") {
    const runs = listRuns(dbPath);
    return jsonResponse({ runs });
  }

  const queriesMatch = path.match(/^\/api\/runs\/([^/]+)\/queries$/);
  if (queriesMatch) {
    const runId = decodeURIComponent(queriesMatch[1]);
    const run = getRun(dbPath, runId);
    if (!run) return notFound("run_not_found");
    const queries = listQueriesForRun(dbPath, runId);
    return jsonResponse({ runId, queries });
  }

  const citationsMatch = path.match(/^\/api\/runs\/([^/]+)\/citations$/);
  if (citationsMatch) {
    const runId = decodeURIComponent(citationsMatch[1]);
    const run = getRun(dbPath, runId);
    if (!run) return notFound("run_not_found");
    const citations = listCitationsForRun(dbPath, runId);
    return jsonResponse({ runId, ...citations });
  }

  const runMatch = path.match(/^\/api\/runs\/([^/]+)$/);
  if (runMatch) {
    const runId = decodeURIComponent(runMatch[1]);
    const run = getRun(dbPath, runId);
    if (!run) return notFound("run_not_found");
    const db = getDb(dbPath);
    const metrics = await aggregateRun(runId, db, {
      targetName: run.product_name,
    });
    const advisories = readAdvisories(dbPath, runId);
    return jsonResponse({ run, metrics, advisories });
  }

  if (path === "/api/compare") {
    const run1 = url.searchParams.get("run1");
    const run2 = url.searchParams.get("run2");
    if (!run1 || !run2) {
      return badRequest("Both run1 and run2 query params are required.");
    }
    const left = getRun(dbPath, run1);
    const right = getRun(dbPath, run2);
    if (!left) return notFound("run1_not_found");
    if (!right) return notFound("run2_not_found");
    const db = getDb(dbPath);
    const comparison = await compareRuns(run1, run2, db);
    return jsonResponse({ run1: left, run2: right, comparison });
  }

  return notFound();
}

export function createDashboardServer(
  options: { port?: number; dbPath?: string } = {},
): Server {
  const dbPath = options.dbPath ?? DEFAULT_DB_PATH;
  return Bun.serve({
    port: options.port ?? PORT,
    async fetch(request) {
      const url = new URL(request.url);

      if (request.method !== "GET") {
        return methodNotAllowed();
      }

      if (!url.pathname.startsWith("/api/")) {
        return notFound();
      }

      try {
        return await handleGet(url, dbPath);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return jsonResponse(
          { error: "internal_error", message },
          { status: 500 },
        );
      }
    },
  });
}

if (import.meta.main) {
  const server = createDashboardServer();
  console.log(
    `[geobench-dash-api] listening on http://localhost:${server.port} (db=${resolve(DEFAULT_DB_PATH)})`,
  );
}
