import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";

import { aggregateRun, compareRuns } from "./aggregator";

function setupDb(options: { citationsTable?: boolean } = {}): Database {
  const db = new Database(":memory:");
  db.run(`CREATE TABLE query_results (
    run_id TEXT NOT NULL,
    query_id TEXT NOT NULL,
    provider TEXT NOT NULL,
    hit_status TEXT,
    recommendation_rank INTEGER,
    rank_source TEXT,
    citation_count INTEGER NOT NULL DEFAULT 0,
    answer_intent TEXT,
    deterministic_agrees_with_judge INTEGER,
    sentiment TEXT,
    competitors_mentioned TEXT,
    latency_ms INTEGER,
    response_status TEXT,
    PRIMARY KEY (run_id, query_id, provider)
  )`);
  if (options.citationsTable !== false) {
    db.run(`CREATE TABLE citations (
      run_id TEXT NOT NULL,
      query_id TEXT NOT NULL,
      provider TEXT NOT NULL,
      url TEXT,
      domain TEXT,
      title TEXT,
      cited_text TEXT
    )`);
  }
  return db;
}

type QueryResultSeed = {
  hitStatus: string | null;
  recommendationRank: number | null;
  rankSource: string | null;
  citationCount: number;
  answer_intent: string | null;
  deterministic_agrees_with_judge: number | null;
  sentiment?: string | null;
  competitorsMentioned?: string[] | null;
  latencyMs?: number | null;
  responseStatus?: string | null;
};

function insertRows(
  db: Database,
  runId: string,
  provider: string,
  rows: QueryResultSeed[],
): void {
  for (const [index, row] of rows.entries()) {
    db.run(
      "INSERT INTO query_results (run_id, query_id, provider, hit_status, recommendation_rank, rank_source, citation_count, answer_intent, deterministic_agrees_with_judge, sentiment, competitors_mentioned, latency_ms, response_status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      [
        runId,
        `q${index}`,
        provider,
        row.hitStatus,
        row.recommendationRank,
        row.rankSource,
        row.citationCount,
        row.answer_intent,
        row.deterministic_agrees_with_judge,
        row.sentiment ?? null,
        row.competitorsMentioned === undefined ||
        row.competitorsMentioned === null
          ? null
          : JSON.stringify(row.competitorsMentioned),
        row.latencyMs ?? null,
        row.responseStatus ?? "success",
      ],
    );
  }
}

function hitSeed(overrides: Partial<QueryResultSeed> = {}): QueryResultSeed {
  return {
    hitStatus: "hit",
    recommendationRank: 1,
    rankSource: "judge",
    citationCount: 1,
    answer_intent: "recommendation",
    deterministic_agrees_with_judge: 1,
    ...overrides,
  };
}

function missSeed(overrides: Partial<QueryResultSeed> = {}): QueryResultSeed {
  return {
    hitStatus: "miss",
    recommendationRank: null,
    rankSource: null,
    citationCount: 0,
    answer_intent: "unknown",
    deterministic_agrees_with_judge: null,
    ...overrides,
  };
}

describe("aggregateRun", () => {
  test("computes hit rate, MRR, share of voice, citation rate, ranked hit rate, and judged hit rate", async () => {
    const db = setupDb();
    insertRows(db, "run-1", "openai", [
      {
        hitStatus: "hit",
        recommendationRank: 1,
        rankSource: "judge",
        citationCount: 1,
        answer_intent: "recommendation",
        deterministic_agrees_with_judge: 1,
      },
      {
        hitStatus: "hit",
        recommendationRank: 1,
        rankSource: "judge",
        citationCount: 2,
        answer_intent: "recommendation",
        deterministic_agrees_with_judge: 1,
      },
      {
        hitStatus: "hit",
        recommendationRank: 1,
        rankSource: "judge",
        citationCount: 1,
        answer_intent: "recommendation",
        deterministic_agrees_with_judge: 1,
      },
      {
        hitStatus: "hit",
        recommendationRank: 1,
        rankSource: "judge",
        citationCount: 3,
        answer_intent: "recommendation",
        deterministic_agrees_with_judge: 1,
      },
      {
        hitStatus: "hit",
        recommendationRank: 1,
        rankSource: "judge",
        citationCount: 1,
        answer_intent: "recommendation",
        deterministic_agrees_with_judge: 1,
      },
    ]);

    const metrics = await aggregateRun("run-1", db);

    expect(metrics.openai.hitRate).toBe(1);
    expect(metrics.openai.hitCount).toBe(5);
    expect(metrics.openai.totalQueries).toBe(5);
    expect(metrics.openai.mrr).toBeCloseTo(1, 10);
    expect(metrics.openai.rankedHitRate).toBe(1);
    expect(metrics.openai.judgedHitRate).toBe(1);
    expect(metrics.openai.shareOfVoice).toBe(1);
    expect(metrics.openai.citationRate).toBe(1);
    db.close();
  });

  test("computes MRR for mixed list, judge, and prose ranks", async () => {
    const db = setupDb();
    insertRows(db, "run-1", "openai", [
      {
        hitStatus: "hit",
        recommendationRank: 1,
        rankSource: "list",
        citationCount: 1,
        answer_intent: "recommendation",
        deterministic_agrees_with_judge: 1,
      },
      {
        hitStatus: "hit",
        recommendationRank: 3,
        rankSource: "judge",
        citationCount: 0,
        answer_intent: "comparison",
        deterministic_agrees_with_judge: 0,
      },
      {
        hitStatus: "miss",
        recommendationRank: null,
        rankSource: null,
        citationCount: 0,
        answer_intent: "unknown",
        deterministic_agrees_with_judge: null,
      },
      {
        hitStatus: "hit",
        recommendationRank: 2,
        rankSource: "prose",
        citationCount: 2,
        answer_intent: "neutral_info",
        deterministic_agrees_with_judge: 1,
      },
      {
        hitStatus: "miss",
        recommendationRank: null,
        rankSource: null,
        citationCount: 0,
        answer_intent: "recommendation",
        deterministic_agrees_with_judge: null,
      },
    ]);

    const metrics = await aggregateRun("run-1", db);

    expect(metrics.openai.hitRate).toBeCloseTo(0.6, 10);
    expect(metrics.openai.hitCount).toBe(3);
    expect(metrics.openai.totalQueries).toBe(5);
    expect(metrics.openai.mrr).toBeCloseTo(0.3667, 4);
    expect(metrics.openai.rankedHitRate).toBe(1);
    expect(metrics.openai.judgedHitRate).toBeCloseTo(0.2, 10);
    expect(metrics.openai.citationRate).toBeCloseTo(0.4, 10);
    db.close();
  });

  test("oracle verdict #4: MRR includes non-mentions in denominator (canonical [1,3,null,2,null] fixture)", async () => {
    const db = setupDb();
    insertRows(db, "run-1", "openai", [
      {
        hitStatus: "hit",
        recommendationRank: 1,
        rankSource: "list",
        citationCount: 1,
        answer_intent: "recommendation",
        deterministic_agrees_with_judge: 1,
      },
      {
        hitStatus: "hit",
        recommendationRank: 3,
        rankSource: "judge",
        citationCount: 0,
        answer_intent: "comparison",
        deterministic_agrees_with_judge: 0,
      },
      {
        hitStatus: "miss",
        recommendationRank: null,
        rankSource: null,
        citationCount: 0,
        answer_intent: "unknown",
        deterministic_agrees_with_judge: null,
      },
      {
        hitStatus: "hit",
        recommendationRank: 2,
        rankSource: "prose",
        citationCount: 2,
        answer_intent: "neutral_info",
        deterministic_agrees_with_judge: 1,
      },
      {
        hitStatus: "miss",
        recommendationRank: null,
        rankSource: null,
        citationCount: 0,
        answer_intent: "recommendation",
        deterministic_agrees_with_judge: null,
      },
    ]);

    const metrics = await aggregateRun("run-1", db);

    expect(metrics.openai.mrr).toBeCloseTo(0.36666666666666664, 10);
    expect(metrics.openai.judgedHitRate).toBeCloseTo(0.2, 6);
    expect(metrics.openai.unknownIntentRate).toBeCloseTo(0.2, 6);
    expect(metrics.openai.judgeInvalidRate).toBeCloseTo(0.0, 6);
    expect(metrics.openai.intentDistribution).toEqual({
      recommendation: 2 / 5,
      comparison: 1 / 5,
      neutral_info: 1 / 5,
      unknown: 1 / 5,
    });
    expect(metrics.openai.deterministicAgreementRate).toBeCloseTo(2 / 3, 6);
    db.close();
  });

  test("returns zero metrics when there are no hits", async () => {
    const db = setupDb();
    insertRows(db, "run-1", "openai", [
      {
        hitStatus: "miss",
        recommendationRank: null,
        rankSource: null,
        citationCount: 0,
        answer_intent: "unknown",
        deterministic_agrees_with_judge: null,
      },
      {
        hitStatus: "miss",
        recommendationRank: null,
        rankSource: null,
        citationCount: 0,
        answer_intent: "neutral_info",
        deterministic_agrees_with_judge: null,
      },
      {
        hitStatus: "miss",
        recommendationRank: null,
        rankSource: null,
        citationCount: 0,
        answer_intent: "comparison",
        deterministic_agrees_with_judge: null,
      },
    ]);

    const metrics = await aggregateRun("run-1", db);

    expect(metrics.openai.hitRate).toBe(0);
    expect(metrics.openai.mrr).toBe(0);
    expect(metrics.openai.rankedHitRate).toBe(0);
    expect(metrics.openai.judgedHitRate).toBe(0);
    expect(metrics.openai.citationRate).toBe(0);
    expect(metrics.openai.hitCount).toBe(0);
    expect(metrics.openai.totalQueries).toBe(3);
    db.close();
  });

  test("computes share of voice and MRR across providers", async () => {
    const db = setupDb();
    insertRows(db, "run-1", "openai", [
      {
        hitStatus: "hit",
        recommendationRank: 1,
        rankSource: "list",
        citationCount: 1,
        answer_intent: "recommendation",
        deterministic_agrees_with_judge: 1,
      },
      {
        hitStatus: "hit",
        recommendationRank: 2,
        rankSource: "list",
        citationCount: 1,
        answer_intent: "recommendation",
        deterministic_agrees_with_judge: 1,
      },
      {
        hitStatus: "hit",
        recommendationRank: 3,
        rankSource: "list",
        citationCount: 1,
        answer_intent: "recommendation",
        deterministic_agrees_with_judge: 0,
      },
    ]);
    insertRows(db, "run-1", "anthropic", [
      {
        hitStatus: "hit",
        recommendationRank: 1,
        rankSource: "judge",
        citationCount: 1,
        answer_intent: "recommendation",
        deterministic_agrees_with_judge: 1,
      },
      {
        hitStatus: "miss",
        recommendationRank: null,
        rankSource: null,
        citationCount: 0,
        answer_intent: "unknown",
        deterministic_agrees_with_judge: null,
      },
    ]);

    const metrics = await aggregateRun("run-1", db);

    expect(metrics.openai.shareOfVoice).toBeCloseTo(0.75, 10);
    expect(metrics.anthropic.shareOfVoice).toBeCloseTo(0.25, 10);
    expect(metrics.openai.mrr).toBeCloseTo(0.6111, 4);
    expect(metrics.anthropic.mrr).toBeCloseTo(0.5, 10);
    db.close();
  });

  test("judgeInvalidRate counts both invalid JSON and API failures", async () => {
    const db = setupDb();
    insertRows(db, "run-1", "openai", [
      {
        hitStatus: "miss",
        recommendationRank: null,
        rankSource: "judge_invalid",
        citationCount: 0,
        answer_intent: "recommendation",
        deterministic_agrees_with_judge: null,
      },
      {
        hitStatus: "miss",
        recommendationRank: null,
        rankSource: "judge_invalid",
        citationCount: 0,
        answer_intent: "comparison",
        deterministic_agrees_with_judge: null,
      },
      {
        hitStatus: "miss",
        recommendationRank: null,
        rankSource: "judge_invalid",
        citationCount: 0,
        answer_intent: "unknown",
        deterministic_agrees_with_judge: null,
      },
    ]);

    const metrics = await aggregateRun("run-1", db);

    expect(metrics.openai.judgeInvalidRate).toBe(1.0);
    db.close();
  });

  test("intentDistribution sums to 1.0 across answer_intent values", async () => {
    const db = setupDb();
    insertRows(db, "run-1", "openai", [
      {
        hitStatus: "hit",
        recommendationRank: 1,
        rankSource: "judge",
        citationCount: 1,
        answer_intent: "recommendation",
        deterministic_agrees_with_judge: 1,
      },
      {
        hitStatus: "hit",
        recommendationRank: 2,
        rankSource: "judge",
        citationCount: 0,
        answer_intent: "comparison",
        deterministic_agrees_with_judge: 0,
      },
      {
        hitStatus: "miss",
        recommendationRank: null,
        rankSource: null,
        citationCount: 0,
        answer_intent: "neutral_info",
        deterministic_agrees_with_judge: null,
      },
      {
        hitStatus: "miss",
        recommendationRank: null,
        rankSource: null,
        citationCount: 0,
        answer_intent: "unknown",
        deterministic_agrees_with_judge: null,
      },
    ]);

    const metrics = await aggregateRun("run-1", db);

    expect(metrics.openai.intentDistribution.recommendation).toBeCloseTo(
      0.25,
      6,
    );
    expect(metrics.openai.intentDistribution.comparison).toBeCloseTo(0.25, 6);
    expect(metrics.openai.intentDistribution.neutral_info).toBeCloseTo(0.25, 6);
    expect(metrics.openai.intentDistribution.unknown).toBeCloseTo(0.25, 6);

    const sum =
      metrics.openai.intentDistribution.recommendation +
      metrics.openai.intentDistribution.comparison +
      metrics.openai.intentDistribution.neutral_info +
      metrics.openai.intentDistribution.unknown;
    expect(sum).toBeCloseTo(1.0, 10);
    db.close();
  });

  test("deterministicAgreementRate measures judge-vs-deterministic match on judged rows only", async () => {
    const db = setupDb();
    insertRows(db, "run-1", "openai", [
      {
        hitStatus: "hit",
        recommendationRank: 1,
        rankSource: "judge",
        citationCount: 1,
        answer_intent: "recommendation",
        deterministic_agrees_with_judge: 1,
      },
      {
        hitStatus: "hit",
        recommendationRank: 2,
        rankSource: "judge",
        citationCount: 0,
        answer_intent: "recommendation",
        deterministic_agrees_with_judge: 0,
      },
      {
        hitStatus: "miss",
        recommendationRank: null,
        rankSource: null,
        citationCount: 0,
        answer_intent: "unknown",
        deterministic_agrees_with_judge: null,
      },
      {
        hitStatus: "hit",
        recommendationRank: 3,
        rankSource: "judge",
        citationCount: 0,
        answer_intent: "comparison",
        deterministic_agrees_with_judge: 1,
      },
      {
        hitStatus: "miss",
        recommendationRank: null,
        rankSource: null,
        citationCount: 0,
        answer_intent: "neutral_info",
        deterministic_agrees_with_judge: 0,
      },
    ]);

    const metrics = await aggregateRun("run-1", db);

    expect(metrics.openai.deterministicAgreementRate).toBeCloseTo(
      0.6666666666666666,
      10,
    );
    db.close();
  });
});

describe("aggregateRun extended metrics", () => {
  test("bootstrap CIs bracket their point estimates and are deterministic", async () => {
    const db = setupDb();
    insertRows(db, "run-1", "openai", [
      hitSeed(),
      hitSeed({ recommendationRank: 2 }),
      missSeed(),
      hitSeed({ recommendationRank: 3, citationCount: 0 }),
      missSeed(),
      missSeed(),
    ]);

    const first = await aggregateRun("run-1", db);
    const second = await aggregateRun("run-1", db);
    const m = first.openai;

    expect(m.hitRateCI).not.toBeNull();
    expect(m.mrrCI).not.toBeNull();
    expect(m.citationRateCI).not.toBeNull();
    if (!m.hitRateCI || !m.mrrCI || !m.citationRateCI) {
      throw new Error("unreachable");
    }
    expect(m.hitRateCI.lo).toBeLessThanOrEqual(m.hitRate);
    expect(m.hitRateCI.hi).toBeGreaterThanOrEqual(m.hitRate);
    expect(m.mrrCI.lo).toBeLessThanOrEqual(m.mrr);
    expect(m.mrrCI.hi).toBeGreaterThanOrEqual(m.mrr);
    expect(m.citationRateCI.lo).toBeLessThanOrEqual(m.citationRate);
    expect(m.citationRateCI.hi).toBeGreaterThanOrEqual(m.citationRate);
    expect(second.openai.hitRateCI).toEqual(m.hitRateCI);
    db.close();
  });

  test("computes competitor share of voice from competitors_mentioned", async () => {
    const db = setupDb();
    insertRows(db, "run-1", "openai", [
      hitSeed({ competitorsMentioned: ["아이폰 16"] }),
      hitSeed({ competitorsMentioned: [] }),
      missSeed({ competitorsMentioned: ["아이폰 16", "Pixel 10"] }),
    ]);

    const metrics = await aggregateRun("run-1", db, { targetName: "갤럭시" });
    const m = metrics.openai;

    // voice: target 2, 아이폰 16 → 2, Pixel 10 → 1, total 5
    expect(m.mentionShareOfVoice).toBeCloseTo(0.4, 10);
    expect(m.shareOfVoiceBreakdown).not.toBeNull();
    if (!m.shareOfVoiceBreakdown) throw new Error("unreachable");
    const target = m.shareOfVoiceBreakdown.find((e) => e.isTarget);
    const iphone = m.shareOfVoiceBreakdown.find((e) => e.name === "아이폰 16");
    const pixel = m.shareOfVoiceBreakdown.find((e) => e.name === "Pixel 10");
    expect(target).toEqual({
      name: "갤럭시",
      mentions: 2,
      share: 0.4,
      isTarget: true,
    });
    expect(iphone?.mentions).toBe(2);
    expect(iphone?.share).toBeCloseTo(0.4, 10);
    expect(pixel?.mentions).toBe(1);
    expect(pixel?.share).toBeCloseTo(0.2, 10);
    db.close();
  });

  test("mentionShareOfVoice is null when competitor data was never recorded", async () => {
    const db = setupDb();
    insertRows(db, "run-1", "openai", [hitSeed(), missSeed()]);

    const metrics = await aggregateRun("run-1", db);

    expect(metrics.openai.mentionShareOfVoice).toBeNull();
    expect(metrics.openai.shareOfVoiceBreakdown).toBeNull();
    db.close();
  });

  test("computes citationShare from the citations table", async () => {
    const db = setupDb();
    // 2 target citations (citation_count) out of 4 total citations
    insertRows(db, "run-1", "openai", [
      hitSeed({ citationCount: 2 }),
      missSeed(),
    ]);
    for (const domain of [
      "samsung.com",
      "samsung.com",
      "apple.com",
      "blog.example",
    ]) {
      db.run(
        "INSERT INTO citations (run_id, query_id, provider, url, domain, title, cited_text) VALUES (?, ?, ?, ?, ?, ?, ?)",
        ["run-1", "q0", "openai", `https://${domain}/x`, domain, null, null],
      );
    }

    const metrics = await aggregateRun("run-1", db);

    expect(metrics.openai.citationShare).toBeCloseTo(0.5, 10);
    db.close();
  });

  test("citationShare is null when the citations table is absent or empty", async () => {
    const noTable = setupDb({ citationsTable: false });
    insertRows(noTable, "run-1", "openai", [hitSeed()]);
    const withoutTable = await aggregateRun("run-1", noTable);
    expect(withoutTable.openai.citationShare).toBeNull();
    noTable.close();

    const emptyTable = setupDb();
    insertRows(emptyTable, "run-1", "openai", [hitSeed()]);
    const withEmptyTable = await aggregateRun("run-1", emptyTable);
    expect(withEmptyTable.openai.citationShare).toBeNull();
    emptyTable.close();
  });

  test("computes sentiment distribution, error rate, and average latency", async () => {
    const db = setupDb();
    insertRows(db, "run-1", "openai", [
      hitSeed({ sentiment: "positive", latencyMs: 100 }),
      hitSeed({ sentiment: "negative", latencyMs: 300 }),
      missSeed({ responseStatus: "error", latencyMs: null }),
      missSeed({ sentiment: "neutral", latencyMs: 200 }),
    ]);

    const metrics = await aggregateRun("run-1", db);
    const m = metrics.openai;

    expect(m.sentimentDistribution).toEqual({
      positive: 0.25,
      neutral: 0.25,
      negative: 0.25,
      unscored: 0.25,
    });
    expect(m.errorRate).toBeCloseTo(0.25, 10);
    expect(m.avgLatencyMs).toBeCloseTo(200, 10);
    db.close();
  });
});

describe("compareRuns", () => {
  test("computes deltas between two runs", async () => {
    const db = setupDb();
    insertRows(db, "run-1", "openai", [
      {
        hitStatus: "hit",
        recommendationRank: 1,
        rankSource: "judge",
        citationCount: 1,
        answer_intent: "recommendation",
        deterministic_agrees_with_judge: 1,
      },
      {
        hitStatus: "miss",
        recommendationRank: null,
        rankSource: null,
        citationCount: 0,
        answer_intent: "unknown",
        deterministic_agrees_with_judge: null,
      },
    ]);
    insertRows(db, "run-2", "openai", [
      {
        hitStatus: "hit",
        recommendationRank: 1,
        rankSource: "list",
        citationCount: 1,
        answer_intent: "recommendation",
        deterministic_agrees_with_judge: 1,
      },
      {
        hitStatus: "hit",
        recommendationRank: 2,
        rankSource: "judge",
        citationCount: 1,
        answer_intent: "comparison",
        deterministic_agrees_with_judge: 0,
      },
    ]);

    const comparison = await compareRuns("run-1", "run-2", db);

    expect(comparison.openai.runId1.hitRate).toBeCloseTo(0.5, 10);
    expect(comparison.openai.runId2.hitRate).toBe(1);
    expect(comparison.openai.delta.hitRate).toBeCloseTo(0.5, 10);
    expect(comparison.openai.runId1.mrr).toBeCloseTo(0.5, 10);
    expect(comparison.openai.runId2.mrr).toBeCloseTo(0.75, 10);
    expect(comparison.openai.delta.mrr).toBeCloseTo(0.25, 10);
    expect(comparison.openai.runId1.rankedHitRate).toBe(1);
    expect(comparison.openai.runId2.rankedHitRate).toBe(1);
    expect(comparison.openai.delta.rankedHitRate).toBe(0);
    expect(comparison.openai.runId1.judgedHitRate).toBeCloseTo(0.5, 10);
    expect(comparison.openai.runId2.judgedHitRate).toBeCloseTo(0.5, 10);
    expect(comparison.openai.delta.judgedHitRate).toBe(0);
    expect(comparison.openai.delta.hitCount).toBe(1);
    db.close();
  });

  test("delta nulls out non-comparable fields (CIs, breakdown) and subtracts nullables", async () => {
    const db = setupDb();
    insertRows(db, "run-1", "openai", [
      hitSeed({ competitorsMentioned: ["아이폰 16"], latencyMs: 100 }),
      missSeed({ latencyMs: 300 }),
    ]);
    insertRows(db, "run-2", "openai", [
      hitSeed({ competitorsMentioned: [], latencyMs: 400 }),
      hitSeed({ competitorsMentioned: [], latencyMs: 200 }),
    ]);

    const comparison = await compareRuns("run-1", "run-2", db);
    const delta = comparison.openai.delta;

    expect(delta.hitRateCI).toBeNull();
    expect(delta.mrrCI).toBeNull();
    expect(delta.citationRateCI).toBeNull();
    expect(delta.shareOfVoiceBreakdown).toBeNull();
    // run-1: target 1 / (1+1) = 0.5; run-2: target 2 / 2 = 1.0
    expect(delta.mentionShareOfVoice).toBeCloseTo(0.5, 10);
    expect(delta.avgLatencyMs).toBeCloseTo(100, 10);
    db.close();
  });
});
