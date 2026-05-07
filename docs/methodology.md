# geobench Methodology (v1.2)

## Overview

geobench uses **two distinct metric systems** that must not be confused with each other.

**Part A — GEO Operational Metrics** measure brand visibility inside LLM-generated answers: does the target product appear, how prominently, and how often? These are the primary KPIs for a GEO (Generative Engine Optimization) campaign.

**Part B — Surface Fidelity Metric** measures whether a provider's API response is consistent with what a user would see on the same provider's web/browser interface for the same query. It is a quality-control check on the benchmark setup, not a brand-visibility signal.

### How these differ

| Question | Metric system |
|---|---|
| "Is my brand showing up well in LLM answers?" | Part A — GEO Operational Metrics |
| "Is the API response consistent with the web UI?" | Part B — Surface Fidelity |

---

## Part A — GEO Operational Metrics

These four metrics collectively answer: *"How visible is the target product across LLM-generated responses?"*

Hit Rate and MRR are the primary pair. Share of Voice and Citation Rate add competitive and source-authority dimensions.

→ For surface consistency between API and browser, see [Part B](#part-b--surface-fidelity-metric).

---

### A.1 Hit Rate

**Definition.** Fraction of queries in which the target product is mentioned at least once.

```
Hit Rate = queries_with_hit / total_queries
```

**What it answers.** "Does brand X appear in LLM answers at all?" It's the baseline presence metric — a necessary precondition for any ranking or citation signal.

**Hit determination.** A query is a "hit" when `hit_status` is `"hit"`, `"true"`, or `"1"` in the results table. The orchestrator sets `hit_status` after a multi-layer mention scoring pass in `src/scoring/`:

1. Substring match (exact, case-insensitive).
2. Fuzzy match (edit-distance threshold).
3. Embedding similarity (semantic match for paraphrases).
4. LLM judge (final arbiter for ambiguous cases).

Any layer returning a positive match is sufficient for a hit.

**Edge cases.**
- Queries where the provider returned an API error are excluded from `total_queries`.
- A query where the product is mentioned only in a "do not recommend" context still counts as a hit at the scoring layer; the MRR metric (below) handles the ranking signal separately.

**Implementation.** `src/pipeline/aggregator.ts` — `hitRate` field in `AggregatedMetrics`.

---

### A.2 MRR (Mean Reciprocal Rank)

MRR is the primary GEO ranking metric. It captures not just whether the target appears, but how prominently it's recommended.

**Rank definition.** `rank` = the semantic endorsement/prominence rank of the target among comparable products in the response. This is NOT structural list position. A product that appears first in a feature-comparison table is not rank 1 unless the response also expresses an overall preference for it. Rank is determined by a gpt-4o LLM judge reading the full response for semantic intent.

**Formula.** Average of `1/rank` across all valid responses. Responses where the target is not mentioned, or is mentioned but not in a rankable preference context, contribute 0.

```
MRR = (1/N) × Σ_{i=1..N} (1/rank_i)

where:
  N       = total valid responses (excludes API failures only)
  rank_i  = semantic endorsement rank in response i (1, 2, 3, ...)
  rank_i = ∞  →  1/rank_i = 0   (not mentioned, not a recommendation, or rank=null)
```

**What it answers.** "When the target appears, how prominently is it semantically endorsed?" Rank 1 = top pick or most positively treated, rank 3 = third. A product mentioned only in passing, or listed in a feature table without an overall preference verdict, scores 0 for that query.

> ⚠️ **MRR alone can be misleading.** A system that hits only 10% of queries but always at rank 1 has MRR = 0.10 — looks decent, but Hit Rate is 10% (poor). Always read MRR alongside Hit Rate.

**Denominator note.** `N` includes all valid responses — both hits and non-hits. Only API failures are excluded. A low Hit Rate directly suppresses MRR, which is intentional: a product that rarely appears should have a low MRR.

#### Why semantic-first: the motivating failure case

The old approach ran a deterministic list parser first and called the LLM judge only as a fallback when the parser returned null. This produced a systematic error class: a Korean smartphone comparison answer received `recommendation_rank=1, rank_source="list"` because the deterministic parser found "삼성 갤럭시 S23 Ultra" as the first bullet under §4 "배터리 수명" (battery life subsection). The parser was technically correct — it was the first item in an ordered list. But the response was a feature-by-feature comparison with no overall recommendation. The correct answer is `rank=null, answer_intent="comparison"`.

Deterministic parsing cannot distinguish "first item in a recommendation list" from "first item in a feature-comparison table." Only a model that reads the full response for intent can make that distinction reliably. The redesign makes the LLM judge the sole authority on rank, with the deterministic parser demoted to audit-only calibration.

#### Judge-first algorithm

For every response where the target is mentioned and `response.status="success"`, a gpt-4o judge call is made. No sampling. The judge is always invoked; there is no parser-first shortcut.

1. **Response failed or target not mentioned** → `rank=null`, `rank_source="none"`, `answer_intent="unknown"`. Judge is not called.
2. **Target mentioned, response succeeded** → gpt-4o judge is invoked with the full response text.
3. **Judge returns** `{answer_intent, rank, evidence: string[], reasoning, confidence}`.
4. **Evidence validation**: each string in `evidence` must be a literal NFC-normalized substring of the response text. If any evidence quote is missing from the response, the entire result is rejected.
5. **On any failure** (invalid JSON, evidence-not-in-text, API error, timeout, rate-limit) → `rank_source="judge_invalid"`, `rank=null`. The `rank_evidence` field stores `"[judge_api_error] {message}"` for API failures.
6. **On success** → `rank_source="judge"`, rank from judge. `rank=null` is a valid judge output for comparison-without-preference, neutral_info, or mentioned-but-not-recommended cases.
7. **Deterministic parser** (`src/scoring/rank-deterministic.ts`) runs in parallel as audit. It populates `deterministic_rank` and `deterministic_agrees_with_judge` per row. It never overrides the judge result.

#### What counts as rank vs what doesn't

| Signal type | Counts as rank | Examples |
|---|---|---|
| Explicit recommendation list | Yes | "1. X, 2. Y" |
| Final summary preference | Yes | "My pick is X" |
| Comparative praise (single dimension or overall) | Yes | "X is the best at Y" |
| Standout positive treatment | Yes | Target gets longer or more enthusiastic treatment than alternatives |
| Mere mention without preference | No | Target listed as one of many without endorsement |
| Position in feature-comparison table without overall verdict | **No** ← regression target case | "Battery: X, Y, Z" — order is feature grouping, not preference |
| First appearance in unordered list | No | Mention order is not preference order |
| Negative mention | No (rank=null) | "Avoid X", "X is worse than Y" |

#### Tie rule

Tied targets share the best rank. "X and Y are both top picks" → both rank=1. "X, Y, Z all top" → all rank=1. "X and Y tied for #2" → both rank=2.

#### Audit calibration

The deterministic parser (`src/scoring/rank-deterministic.ts`) still runs on every hit response, but its output is audit-only. It emits two fields per row:

- **`deterministic_rank`** — the rank the old parser would have assigned (or null if it found none).
- **`deterministic_agrees_with_judge`** — 1 if `deterministic_rank === recommendation_rank`, 0 otherwise.

The aggregator exposes **`deterministicAgreementRate`**: of all judged rows (non-null rank), the fraction where the deterministic parser would have gotten the same answer. A high rate means the deterministic parser was mostly right and the redesign is conservative. A low rate means the semantic-first approach is doing real work the parser couldn't.

The smartphone failure case above has `deterministic_rank=1` (the historically wrong answer) and `deterministic_agrees_with_judge=false`. That's the calibration signal proving the redesign matters.

#### `rank_source` audit values

| rank_source | Meaning |
|---|---|
| `"judge"` | LLM judge returned a non-null rank with valid evidence |
| `"judge_invalid"` | Judge result rejected: invalid JSON, evidence not found in response text, or judge API call failed (network/5xx/rate-limit/timeout) |
| `"none"` | Response failed, target not mentioned, or judge returned rank=null (comparison-without-preference, neutral_info, or mentioned-but-not-recommended) |

#### `answer_intent` values (new in v1.3)

| answer_intent | Meaning |
|---|---|
| `"recommendation"` | Answer is structured as recommendations, suggestions, or picks |
| `"comparison"` | Answer compares multiple options; may or may not include an overall preference |
| `"neutral_info"` | Answer is informational or definitional, not opinionated |
| `"unknown"` | Judge could not classify, or response failed before judge invocation |

**Implementation.** `src/scoring/rank.ts` (judge orchestration) + `src/scoring/rank-deterministic.ts` (audit parser) + `src/pipeline/aggregator.ts` (aggregation).

#### Aggregation companion metrics

- **`hitRate`** — fraction of queries where the target was mentioned (substring/alias match). Unchanged from before.
- **`mrr`** — Mean Reciprocal Rank using the new semantic ranks (formula above). The math is unchanged; what changed is that `rank_i` is now judge-determined, not parser-determined.
- **`rankedHitRate`** — fraction of hits that received a non-null rank from the judge. A low value means the product is mentioned often but rarely in a rankable preference context (lots of comparison-without-preference, or the judge frequently returning null).
- **`judgedHitRate`** *(renamed from `rankJudgeRate`)* — fraction of all rows with `rank_source="judge"`. Approximately equals hit rate minus rows that fell into `judge_invalid`. Since the judge runs on every hit, this is close to hit rate under normal conditions.
- **`judgeInvalidRate`** — fraction of all rows with `rank_source="judge_invalid"`. Covers both invalid judge output (bad JSON, evidence-not-in-text) and judge API failures. High values signal either judge unreliability or degraded network/rate-limit conditions.
- **`unknownIntentRate`** — fraction of all rows with `answer_intent="unknown"`. High values mean the judge frequently can't classify response shape, usually because the response was malformed or the judge call itself failed.
- **`intentDistribution`** — `{recommendation, comparison, neutral_info, unknown}` as fractions of all rows. A corpus dominated by `comparison` will naturally produce lower MRR even when hit rate is high, because comparison answers without an overall preference verdict contribute rank=null.
- **`deterministicAgreementRate`** — calibration signal; see "Audit calibration" above.

---

### A.3 Share of Voice (SOV)

**Definition.** Fraction of total cross-provider hits attributed to a given provider.

```
SOV(provider) = hits(provider) / total_hits_across_all_providers
```

**What it answers.** "Relative to other providers in this run, how much of the brand's total LLM exposure comes from this provider?" It's a competitive distribution metric, not an absolute one.

**Important constraint.** SOV is only meaningful when comparing providers within a single run against the same query set. Cross-run SOV comparisons are invalid unless the query sets are identical.

**Edge cases.** If `total_hits_across_all_providers` is 0 (no provider mentioned the target in any query), SOV is 0 for all providers.

**Implementation.** `src/pipeline/aggregator.ts` — `shareOfVoice` field in `AggregatedMetrics`.

---

### A.4 Citation Rate

**Definition.** Fraction of queries where at least one of the target's `cited_domains` appeared among the response's cited source URLs.

```
Citation Rate = queries_with_target_domain_cited / total_queries
```

**What it answers.** "Is the target being cited as a source, not just mentioned in text?" A citation is a clickable outbound link in the response — it signals that the LLM treated the target's domain as an authoritative reference, not just a brand name to mention.

**Distinction from Hit Rate.** Hit Rate measures text mention (brand awareness). Citation Rate measures URL citation (authoritative reference). A product can be mentioned without being cited (common in conversational answers) and can theoretically be cited without being mentioned by name (rare, but possible with generic domain references).

**Domain matching.** Citation scoring uses NFC normalization, lowercase, and `www.` stripping (matching the normalization in `src/scoring/citations.ts:normalizeDomain`). Subdomains are preserved — `news.example.com` does not match `example.com`.

**Implementation.** `src/scoring/citations.ts` (`scoreCitations`) + `src/pipeline/aggregator.ts` — `citationRate` field in `AggregatedMetrics`.

---

## Part B — Surface Fidelity Metric

← For brand visibility metrics, see [Part A](#part-a--geo-operational-metrics).

> ⚠️ **The Surface Fidelity metric is NOT a GEO performance metric.** It does not measure whether a brand is well-mentioned, well-ranked, or well-cited. It measures whether an LLM provider's API response is consistent with what a user would see on the same provider's web/browser interface for the same query. Use it to validate that API benchmarks are representative of consumer-facing experience — never as a brand-visibility KPI.

### B.1 What Fidelity Actually Answers

For the same query, does the API surface produce the same factual content (citations + answer text) as the web/browser surface?

This matters because API and browser responses from the same provider can diverge due to:

- Missing or different system prompts (the web UI often has a hidden system prompt the API doesn't replicate by default).
- Different web-search integration behavior (the browser UI may have live search enabled; the API may not).
- Model version mismatches (the web UI may be on a newer model than the API endpoint).
- A/B test variants active on the web UI but not the API.

A low fidelity score means the API benchmark may not reflect what real users experience. It does not mean the brand is performing poorly.

### B.2 Ground Truth

The **browser response** is the ground truth.

- A headless browser executes the same query against a real search engine and follows the top-N results to extract:
  - `browser_citations` — the set of URLs returned in the answer.
  - `browser_answer` — the text content used to answer.
- Browser ground truth is captured **once per query** in the frozen run and reused across all provider comparisons in that run.

Each provider response (`target`) is then compared against the browser response (`baseline`) for the same query.

### B.3 Fidelity Score Formula

For a single (query, provider) pair:

```
Fidelity = 0.6 × Jaccard(target_citations, baseline_citations)
          + 0.4 × cosine(embed(target_answer), embed(baseline_answer))
```

Both components are bounded in `[0, 1]`, so `Fidelity ∈ [0, 1]`. Higher is better.

The 0.6 / 0.4 weighting is **pre-decided and fixed** for v1.2. Citation Jaccard is weighted higher than answer cosine because:

1. Citations are the load-bearing signal — they determine which sources are surfaced to the user.
2. Embedding similarity is sensitive to phrasing and style, making it a softer signal of factual agreement.

### B.4 Component 1 — Citation Jaccard

```
Jaccard(A, B) = |A ∩ B| / |A ∪ B|     (1.0 if both A and B are empty)
```

Where `A` and `B` are sets of **normalized citation domains**.

**Domain normalization** (applied to every citation URL before set operations):

1. Parse the URL and extract the hostname.
2. Strip leading `www.`.
3. Lowercase the entire string (NFC-normalized).
4. Drop any path, query string, or fragment — keep only the hostname.

Examples:

| Input citation | Normalized |
|---|---|
| `https://www.samsung.com/sec/smartphones/` | `samsung.com` |
| `HTTP://Samsung.CO.KR` | `samsung.co.kr` |
| `samsung.com` | `samsung.com` |
| `https://news.naver.com/article/123` | `news.naver.com` |

Subdomains are **preserved** (`news.naver.com` ≠ `naver.com`). This prevents over-collapsing distinct authoritative sources.

**Implementation.** `src/pipeline/fidelity.ts:computeCiteJaccard`.

### B.5 Component 2 — Answer Cosine

```
cosine(u, v) = (u · v) / (‖u‖ × ‖v‖)     (0 if either norm is 0)
```

Embeddings are produced by the `@xenova/transformers` pipeline:

- Model: `Xenova/multilingual-e5-small`
- Pooling: `mean`
- Normalize: `true`
- Input prefix: `query: <text>` (required by the e5 model family)

Both `target_answer` and `baseline_answer` are NFC-normalized before embedding, matching the preprocessing in `src/scoring/embedding.ts`. Identical normalized strings produce identical embeddings, so cosine = 1.0 in that case.

**Implementation.** `src/pipeline/fidelity.ts:computeAnswerCosine` + `src/scoring/embedding.ts`.

### B.6 Per-Provider Score Aggregation

For each provider `p`:

```
provider_jaccard(p)   = arithmetic mean over queries of Jaccard component
provider_cosine(p)    = arithmetic mean over queries of cosine component
provider_fidelity(p)  = arithmetic mean over queries of the combined score
```

Means are unweighted across queries. Each query contributes equally — the 5 categories are balanced 10:10:10:10:10.

### B.7 Pass Thresholds

A provider passes the v1.2 surface-fidelity bar when **both** of the following hold across the median provider in the cohort:

```
median over providers of provider_jaccard  ≥ 0.70
median over providers of provider_cosine   ≥ 0.85
```

Rationale:

- **Jaccard ≥ 0.70** at the median means a typical provider shares roughly 70% of authoritative source domains with the live browser result — strong overlap without requiring identical citation lists.
- **Cosine ≥ 0.85** at the median means the median provider's answer text is semantically very close to the browser-derived answer in the multilingual-e5-small embedding space.

The thresholds are pre-decided for v1.2 and locked. Future versions may revisit them with calibration data.

### B.8 Frozen Test Set

- File: `fixtures/triangulation-frozen-50.yaml`
- 50 queries, 5 categories × 10 queries:
  - `korean_smartphones`
  - `korean_food`
  - `korean_fintech`
  - `korean_cars`
  - `korean_entertainment`
- Language mix: 70% Korean (35), 30% English (15).

The file is **frozen**. Adding, removing, or reordering queries invalidates historical comparisons. New categories or queries require a versioned successor file (e.g. `triangulation-frozen-50-v2.yaml`) and a methodology revision.

### B.9 Determinism

- Citation Jaccard is **fully deterministic** given the same inputs.
- Embedding cosine is **deterministic up to the embedding model**: the model file is content-pinned by Xenova and cached locally; the pipeline is configured with `pooling: 'mean'` and `normalize: true`.
- The fidelity scorer must not introduce randomness, sampling, or LLM calls. It is a pure function of `(target, baseline)`.

### B.10 Synthetic Validation

`fixtures/synthetic-fidelity.json` provides 5 hand-computed test cases with exact `expected_jaccard`, `expected_cosine`, and `expected_score`. These exercise:

- Identical inputs (perfect score, syn-001).
- Partial citation overlap with identical answers (syn-002).
- Disjoint citations with identical answers (syn-003).
- Single-domain perfect overlap (syn-004).
- Domain-normalization stress (protocol/www variants, syn-005).

Cosine expectations are exact (1.0) because each entry uses identical answer strings. The Jaccard column is the primary correctness oracle.

### B.11 Out of Scope

- Multi-turn conversation fidelity.
- Image/video citation overlap.
- Per-citation factual accuracy beyond domain identity.
- Cost/latency comparison (covered in separate dashboards).
