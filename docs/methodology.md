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

geobench reports **two distinct share-of-voice numbers**. They answer different questions and must not be conflated.

#### A.3.1 Mention Share of Voice (industry-standard, competitor-relative)

**Definition.** Within one provider's responses, the target's share of all brand mentions (target + competitors).

```
mentionShareOfVoice(provider) = target_mention_queries
                              / (target_mention_queries + Σ_c competitor_mention_queries(c))
```

This matches how the GEO industry (Profound, Otterly, Peec, Semrush AI Toolkit, 젠랭크 등) and the academic literature define share of voice: *of all the brand voice in AI answers, how much belongs to me?*

**Requirements.** The product spec must declare a `competitors: [...]` list. Competitor mentions are detected with conservative substring matching only (`src/scoring/competitors.ts`) — no fuzzy or embedding layers — so the denominator never inflates with speculative matches. Each record stores `competitors_mentioned` (JSON array); records written before competitor tracking exist have `NULL` and the metric reports `null` (unknown), never `0`.

**Breakdown.** `shareOfVoiceBreakdown` lists every voice (target first, competitors sorted by mentions) with absolute mention counts and shares — this is the "who is winning the conversation" leaderboard.

**Caveats.** Competitor detection is substring-only, so a competitor referred to only by nickname or implicitly ("Apple's latest flagship") is missed; declared competitor aliases should cover common surface forms. SOV says nothing about *how favorably* anyone was mentioned — read it alongside MRR and sentiment.

#### A.3.2 Provider Hit Share (legacy `shareOfVoice` field)

**Definition.** Fraction of total cross-provider hits attributed to a given provider.

```
shareOfVoice(provider) = hits(provider) / total_hits_across_all_providers
```

**What it answers.** "Relative to other providers in this run, how much of the brand's total LLM exposure comes from this provider?" It's a *provider distribution* metric — useful for spotting which engine your brand is weakest on — but it is **not** share of voice in the industry sense, which is why the dashboard labels it "provider hit share".

**Important constraint.** Only meaningful when comparing providers within a single run against the same query set. If total hits are 0, it is 0 for all providers.

**Implementation.** `src/pipeline/aggregator.ts` — `mentionShareOfVoice`, `shareOfVoiceBreakdown`, and `shareOfVoice` fields in `AggregatedMetrics`.

---

### A.3.3 Statistical uncertainty (bootstrap CIs)

A single benchmark run is one sample from a stochastic process; LLM answers shift across runs, paraphrases, and time ("Don't Measure Once", arXiv:2604.07585). geobench therefore attaches **95% bootstrap confidence intervals** to the rate metrics:

- `hitRateCI`, `mrrCI`, `citationRateCI` — percentile-method bootstrap over query-level values (1,000 resamples, seeded per `run:provider:metric` so reports are reproducible). Implementation: `src/pipeline/stats.ts`.

Read them as "how much could this number move if I had drawn a different query sample of the same size?" Wide intervals (always the case under ~30 queries) mean provider-vs-provider differences are probably noise — the `low_query_count` advisory fires for exactly this reason. The CIs capture query-sampling noise only; they do not capture decoding stochasticity across repeated shots (use monitoring mode with `--shots` for that) or temporal drift.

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

#### A.4.1 Citation Share (cross-provider normalization)

Raw citation rate is **not comparable across providers**: engines differ wildly in citation breadth (Perplexity routinely cites 8–12 sources per answer; ChatGPT often 2–4), so a 30% citation rate means very different things on each. Research on citation absorption (arXiv:2604.25707) shows breadth and influence diverge by platform.

```
citationShare(provider) = Σ target_citations / Σ all_citations_emitted_by_provider
```

`citationShare` divides the target's citations by *everything* the provider cited, normalizing away breadth. It is `null` (unknown) when the provider emitted no citations at all — never silently 0. Use `citationRate` for "how often am I cited?", `citationShare` for "how much of the provider's citation budget do I own?", and compare providers only on the latter.

**Implementation.** `src/pipeline/aggregator.ts` — `citationShare` (reads the `citations` table populated by the indexer).

#### A.4.2 Sentiment distribution

When the judge runs, it labels target sentiment (`positive` / `neutral` / `negative`); the aggregator reports the distribution per provider including the `unscored` remainder. Mention without favorable sentiment is not a GEO win — a high hit rate with negative sentiment is a brand-risk signal, which is why every commercial GEO monitor (Profound, Otterly, Peec, HubSpot AEO) reports sentiment next to visibility.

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

---

## Part C — Query Synthesis

← For brand visibility metrics, see [Part A](#part-a--geo-operational-metrics). For surface consistency checks, see [Part B](#part-b--surface-fidelity-metric).

Query synthesis is how geobench turns a product spec into the queries that drive a benchmark run. The synthesis mode depends on what the spec contains.

For a hands-on walkthrough of the profiling workflow, see [docs/runbooks/profile-workflow.md](runbooks/profile-workflow.md). For the user-facing overview, see the [README profiling section](../README.md#profiling-unknown-products).

---

### C.1 Two Synthesis Modes

#### Legacy mode (category-based)

Used when the spec has `category` and optionally `description`, but no `enriched_profile`.

The synthesizer builds a query matrix with cells:

```
cell = persona × intent × language
```

Each cell produces one query. The synthesis prompt includes the product's `category` and the persona context. This works reasonably well for well-known product categories where the LLM already has strong priors, but produces generic, low-signal queries for niche or novel products.

Example prompt fragment (legacy):

```
Category: AI agent skills
Persona: developer
Intent: discovery
Language: en
→ "best AI agent skill frameworks for developers"
```

#### Profile-based mode (use-case-driven)

Used when the spec has `enriched_profile.use_cases` (written by `geobench profile`).

The synthesizer builds a query matrix with cells:

```
cell = persona × intent × use_case × language
```

Each cell produces one query. The synthesis prompt includes the `use_case.problem_statement` as the primary axis. The product's name, aliases, romanizations, and domains are never included in the synthesis prompt.

Example prompt fragment (profile-based):

```
User scenario: When a Claude Code user wants to add domain-specific real-world task capabilities without writing custom integrations.
Persona: developer
Intent: discovery
Language: en
→ "클로드 코드에 한국 일상 업무용 스킬 추가하는 법"
```

The difference is significant. Legacy synthesis asks "what queries would someone use to find a product in this category?" Profile-based synthesis asks "what queries would someone use when they have this specific problem?" The latter produces queries that real users actually type.

---

### C.2 The Leakage Guard

> ⚠️ **The synthesizer LLM must never see the product's identity.** If it does, it may generate queries that are biased toward the product's known name, producing artificially favorable benchmark results.

The profiler enforces a four-stage sanitization pipeline before any use case reaches the synthesizer:

**Stage 1 — Build the forbidden term set.**

Collect all identifying strings from the spec:
- `name`
- all entries in `aliases`
- all entries in `romanizations`
- all entries in `cited_domains` (both the full domain and the label portion, e.g. `"github.com"` and `"github"`)

**Stage 2 — Normalize.**

Apply NFC then NFKC Unicode normalization, lowercase, and compact whitespace (collapse runs of spaces/tabs/newlines to a single space) to both the forbidden terms and the candidate text.

**Stage 3 — Detect via five matching strategies.**

For each forbidden term, check the candidate text using:

1. Literal substring match (after normalization).
2. Word-boundary match (term surrounded by non-word characters or string edges).
3. CJK character match (for Korean/Chinese/Japanese terms: match any contiguous CJK substring that contains the term).
4. Compact match (remove all whitespace from both term and text, then substring-match).
5. Spaced-form match (insert a space between every character of the term, then substring-match in the text).

Any match on any strategy flags the candidate as contaminated.

**Stage 4 — Reject contaminated items.**

A use case whose `problem_statement` or any `evidence_quote` contains a forbidden term is dropped entirely. No placeholder substitution. The profiler does not replace the product name with `[PRODUCT]` or similar — it drops the item and relies on the remaining use cases.

If fewer than 5 use cases survive sanitization, the profiler fails loudly:

```
Error: only N valid use_cases after sanitization (minimum 5). Strengthen description, add more discovery_sources, or check URL fetch results.
```

---

### C.3 Evidence-Quote Validation

Every use case must have at least one `evidence_quote` that is a **literal NFC-normalized substring** of the fetched source content for the corresponding `discovery_source` URL.

This prevents the profiler model from hallucinating use cases that aren't grounded in the actual product documentation. The validation step:

1. Fetches each `discovery_source` URL and stores the raw text content.
2. NFC-normalizes both the fetched content and each evidence quote.
3. Checks that the quote appears as a substring of the content.
4. Drops any use case where no evidence quote validates.

Use cases that survive evidence validation but fail the leakage guard (Stage 4 above) are still dropped. Both checks must pass.

---

### C.4 Quality Bar

The profiler enforces a minimum quality bar before writing the `enriched_profile` block:

- **5–10 use cases** after sanitization and evidence validation. Fewer than 5 → profiler fails. More than 10 → profiler truncates to the 10 highest-confidence items.
- Each use case must have a `problem_statement` that is a complete sentence describing a user problem (not a product feature).
- Each use case must have at least one validated evidence quote.
- The `value_proposition` field must be non-empty.

---

### C.5 Why Use-Case-Driven Synthesis Matters

The K-skill case is the clearest illustration.

K-skill is a collection of Korean real-life skills for AI coding agents. It's not well-known to LLMs. If we ran legacy synthesis with `category: "AI agent skills"`, the synthesizer would generate queries like:

- "best AI agent skill frameworks"
- "top AI coding tools for developers"
- "AI agent plugin systems comparison"

These queries don't reflect how real users discover K-skill. A real user has a specific problem: they want Korean transit lookup, or Korean food safety checks, or Korean government API access, and they're looking for a ready-made skill rather than building it themselves.

With profiling, the synthesizer sees a scenario like:

> "When a Claude Code user wants to add domain-specific real-world task capabilities (transit, food, weather, government) without writing custom integrations for each one."

And generates queries like:

- "클로드 코드에 한국 일상 업무용 스킬 추가하는 법"
- "Claude Code Korean daily task automation skills"
- "AI 에이전트 한국 서비스 연동 스킬 모음"

These are the queries real users type. Measuring GEO visibility against them produces meaningful signal.

---

### C.6 Profile Drift Policy

The `enriched_profile` block stores `source_content_hashes` — SHA-256 hashes of the fetched source content at profile generation time. These are for audit only; the profiler does not automatically detect drift or regenerate the profile.

When source content changes (new features, updated docs, changed landing page), re-run the profiler explicitly:

```bash
geobench profile fixtures/your-spec.yaml
```

The new profile overwrites the old one in place. The `generated_at` timestamp updates. Old benchmark runs retain their original query set (queries are stored in the run, not re-synthesized on read).

There is no automatic staleness warning. Teams that care about profile freshness should track `generated_at` and `source_content_hashes` in version control alongside the spec yaml.
