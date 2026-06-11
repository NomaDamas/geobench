/**
 * Seeds clearly-labeled DEMO runs into the runs directory + SQLite index so
 * the dashboard can be exercised with full-featured data (competitor SoV,
 * sentiment, ranks, citations, advisories) without spending API money.
 *
 * Every run id is prefixed "demo-" and the product is "갤럭시 S25 (demo)".
 * Remove them with:  sqlite3 runs/index.db "DELETE FROM runs WHERE run_id LIKE 'demo-%'; ..."
 * or just delete the demo-* directories and run `geobench db reindex`.
 *
 * Usage: bun scripts/seed-demo-runs.ts [--runs-dir ./runs]
 */

import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

import { getDb } from "../src/db/connection";
import { indexRun } from "../src/pipeline/indexer";
import type { RawRunRecord } from "../src/pipeline/orchestrator";

const PRODUCT_NAME = "갤럭시 S25 (demo)";
const PROVIDERS = ["openai", "anthropic", "google", "perplexity"] as const;
const COMPETITORS = ["아이폰 16", "Pixel 10", "샤오미 15"];
const TARGET_DOMAINS = ["samsung.com", "samsung.co.kr"];
const OTHER_DOMAINS = [
  "apple.com",
  "gsmarena.com",
  "theverge.com",
  "clien.net",
  "ruliweb.com",
  "youtube.com",
  "blog.naver.com",
  "coupang.com",
  "danawa.com",
];

const QUERIES_KO = [
  "2026년 카메라 좋은 플래그십 스마트폰 추천",
  "갤럭시랑 아이폰 중에 뭐 살까",
  "배터리 오래가는 안드로이드폰 추천해줘",
  "100만원대 프리미엄 스마트폰 비교",
  "AI 기능 잘 되는 스마트폰 뭐가 있어?",
  "사진 잘 나오는 폰 추천",
  "통화 녹음 되는 스마트폰",
  "방수 잘 되는 플래그십 폰",
  "삼성페이 같은 결제 기능 있는 폰",
  "디스플레이 좋은 스마트폰 순위",
  "게이밍용 스마트폰 추천",
  "부모님 선물용 스마트폰",
  "대학생 가성비 플래그십",
  "폴더블 말고 일반 바형 최고 사양 폰",
  "야간 사진 잘 찍히는 폰",
];
const QUERIES_EN = [
  "best flagship smartphone 2026",
  "which phone has the best AI assistant features",
  "top camera phone this year",
  "best android phone for battery life",
  "premium smartphone comparison 2026",
  "best phone for mobile photography",
  "most durable waterproof flagship",
  "best phone display ranking",
  "smartphone with best voice translation",
  "what phone should I upgrade to in 2026",
];
const QUERIES = [...QUERIES_KO, ...QUERIES_EN];

// deterministic PRNG so the demo data is stable across reseeds
function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type ProviderProfile = {
  hitP: number;
  rank1P: number;
  citeP: number;
  citeBreadth: number;
  negativeP: number;
  latencyBase: number;
  errorP: number;
};

// distinct per-provider personalities so charts are interesting
const PROFILES: Record<(typeof PROVIDERS)[number], ProviderProfile> = {
  openai: { hitP: 0.62, rank1P: 0.35, citeP: 0.3, citeBreadth: 3, negativeP: 0.05, latencyBase: 7000, errorP: 0.02 },
  anthropic: { hitP: 0.54, rank1P: 0.3, citeP: 0.22, citeBreadth: 4, negativeP: 0.04, latencyBase: 11000, errorP: 0.03 },
  google: { hitP: 0.7, rank1P: 0.42, citeP: 0.42, citeBreadth: 5, negativeP: 0.07, latencyBase: 5000, errorP: 0.01 },
  perplexity: { hitP: 0.58, rank1P: 0.28, citeP: 0.55, citeBreadth: 9, negativeP: 0.06, latencyBase: 6000, errorP: 0.04 },
};

function pick<T>(rng: () => number, items: readonly T[]): T {
  return items[Math.floor(rng() * items.length)];
}

function buildRecord(
  rng: () => number,
  runId: string,
  queryIndex: number,
  provider: (typeof PROVIDERS)[number],
  trendBoost: number,
  timestamp: string,
): RawRunRecord {
  const profile = PROFILES[provider];
  const query = QUERIES[queryIndex % QUERIES.length];
  const error = rng() < profile.errorP;
  const hit = !error && rng() < Math.min(0.95, profile.hitP + trendBoost);
  const ranked = hit && rng() < 0.75;
  const rank = ranked ? (rng() < profile.rank1P + trendBoost ? 1 : rng() < 0.6 ? 2 : 3) : null;

  const competitorsMentioned = error
    ? []
    : COMPETITORS.filter(() => rng() < 0.38);

  const cited = !error && rng() < profile.citeP + trendBoost / 2;
  const citationCount = cited ? 1 + Math.floor(rng() * 2) : 0;
  const totalCitations = error
    ? 0
    : citationCount + Math.floor(rng() * profile.citeBreadth);
  const citations: RawRunRecord["citations"] = [];
  for (let i = 0; i < citationCount; i += 1) {
    const domain = pick(rng, TARGET_DOMAINS);
    citations.push({
      url: `https://${domain}/galaxy-s25`,
      title: "Samsung Galaxy S25",
      cited_text: null,
      domain,
    });
  }
  for (let i = citationCount; i < totalCitations; i += 1) {
    const domain = pick(rng, OTHER_DOMAINS);
    citations.push({
      url: `https://${domain}/review-${i}`,
      title: "Review",
      cited_text: null,
      domain,
    });
  }

  const sentiment = !hit
    ? null
    : rng() < profile.negativeP
      ? "negative"
      : rng() < 0.55
        ? "positive"
        : "neutral";
  const intent: RawRunRecord["answer_intent"] = error
    ? "unknown"
    : rank !== null
      ? rng() < 0.7
        ? "recommendation"
        : "comparison"
      : hit
        ? rng() < 0.5
          ? "comparison"
          : "neutral_info"
        : rng() < 0.6
          ? "neutral_info"
          : "unknown";

  const responseText = error
    ? "provider error"
    : hit
      ? `${rank === 1 ? "최고의 선택은 갤럭시 S25입니다. " : ""}갤럭시 S25는 ${query} 측면에서 강력한 후보입니다.${competitorsMentioned.length > 0 ? ` 다만 ${competitorsMentioned.join(", ")}도 함께 고려해 보세요.` : ""}`
      : `${competitorsMentioned.length > 0 ? `${competitorsMentioned.join(", ")} 등이 주로 추천됩니다.` : "여러 모델이 거론됩니다."}`;

  return {
    run_id: runId,
    query_id: `q-${String(queryIndex).padStart(3, "0")}`,
    provider_id: provider,
    query_text: query,
    response_text: responseText,
    response_status: error ? "error" : "success",
    surface: "api",
    citations,
    mention_score: hit ? 1 : 0,
    fuzzy_score: hit ? 1 : rng() * 0.4,
    embedding_score: hit ? 0.9 : 0.4 + rng() * 0.3,
    judge_score: hit ? 0.9 + rng() * 0.1 : null,
    citation_count: citationCount,
    hit,
    recommendation_rank: rank,
    rank_source: ranked ? "judge" : hit ? "judge" : "none",
    rank_evidence: rank !== null ? "최고의 선택은 갤럭시 S25입니다." : null,
    rank_evidence_spans: rank !== null ? ["최고의 선택은 갤럭시 S25입니다."] : null,
    answer_intent: intent,
    deterministic_rank: rank !== null && rng() < 0.8 ? rank : null,
    deterministic_agrees_with_judge: rank !== null ? rng() < 0.8 : null,
    sentiment,
    competitors_mentioned: competitorsMentioned,
    latency_ms: Math.round(PROFILES[provider].latencyBase * (0.7 + rng() * 0.8)),
    tokens_in: 1500 + Math.floor(rng() * 800),
    tokens_out: 700 + Math.floor(rng() * 900),
    cost_usd: 0,
    variance: null,
    timestamp,
  };
}

async function main(): Promise<void> {
  const runsDirArgIndex = process.argv.indexOf("--runs-dir");
  const runsDir = resolve(
    runsDirArgIndex === -1 ? "./runs" : process.argv[runsDirArgIndex + 1],
  );
  const db = getDb(join(runsDir, "index.db"));

  const RUN_COUNT = 8;
  const QUERY_COUNT = 25;
  const baseDate = Date.UTC(2026, 3, 20); // 2026-04-20, weekly cadence

  for (let runIndex = 0; runIndex < RUN_COUNT; runIndex += 1) {
    const rng = mulberry32(1234 + runIndex * 7919);
    const date = new Date(baseDate + runIndex * 7 * 24 * 3600 * 1000);
    const iso = date.toISOString();
    const runId = `demo-${iso.slice(0, 10)}-galaxy-s25`;
    const runDir = join(runsDir, runId);
    rmSync(runDir, { recursive: true, force: true });
    mkdirSync(runDir, { recursive: true });

    // visibility slowly improves over the demo period (the GEO story arc)
    const trendBoost = runIndex * 0.025;
    const records: RawRunRecord[] = [];
    let cumulativeCost = 0;
    for (let q = 0; q < QUERY_COUNT; q += 1) {
      for (const provider of PROVIDERS) {
        const record = buildRecord(rng, runId, q, provider, trendBoost, iso);
        cumulativeCost += 0.004 + rng() * 0.01;
        record.cost_usd = Number(cumulativeCost.toFixed(5));
        records.push(record);
      }
    }

    writeFileSync(
      join(runDir, "raw.jsonl"),
      `${records.map((r) => JSON.stringify(r)).join("\n")}\n`,
    );
    writeFileSync(
      join(runDir, "summary.json"),
      `${JSON.stringify(
        {
          runId,
          status: "success",
          mode: "benchmark",
          totalCostUsd: Number(cumulativeCost.toFixed(4)),
          queryCount: QUERY_COUNT,
          completedCount: records.length,
          failedCount: records.filter((r) => r.response_status === "error").length,
          endedAt: new Date(date.getTime() + 20 * 60 * 1000).toISOString(),
          qualityAdvisories: [
            {
              code: "low_query_count",
              severity: "warning",
              message: `Only ${QUERY_COUNT} queries were benchmarked; this is thin for GEO visibility claims.`,
              recommendation:
                "Use at least 30 queries or a frozen benchmark set before drawing strong conclusions.",
            },
            {
              code: "missing_browser_surface",
              severity: "info",
              message:
                "No browser-surface result was recorded, so API/CLI results may not represent the consumer UI.",
              recommendation:
                "Add a browser provider or run triangulation before claiming consumer-search fidelity.",
            },
            {
              code: "low_repetition",
              severity: "info",
              message:
                "Only 1 shot(s) per query were requested; stochastic answer variance may be hidden.",
              recommendation:
                "Use at least 3 shot(s) for benchmark runs when estimating stability.",
            },
          ],
        },
        null,
        2,
      )}\n`,
    );

    db.run("DELETE FROM runs WHERE run_id = ?", [runId]);
    db.run("DELETE FROM query_results WHERE run_id = ?", [runId]);
    db.run("DELETE FROM citations WHERE run_id = ?", [runId]);
    await indexRun(runId, runsDir, db, { productName: PRODUCT_NAME });
    console.log(`seeded ${runId} (${records.length} records)`);
  }

  console.log("demo seed complete");
}

await main();
