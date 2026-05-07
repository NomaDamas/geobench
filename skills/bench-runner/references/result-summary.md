# Result Summary Format

How to fetch, format, and interpret bench output.

---

## Fetching metrics from the DB

After a run completes, pull per-provider metrics:

```bash
bun -e '
  import { Database } from "bun:sqlite";
  import { aggregateRun } from "./src/pipeline/aggregator";
  const db = new Database("runs/<run-id>/bench.db", { readonly: true });
  const metrics = await aggregateRun("<run-id>", db);
  console.log(JSON.stringify(metrics, null, 2));
'
```

The `AggregatedMetrics` shape per provider:

```typescript
{
  hitRate: number,           // fraction of queries where product was mentioned
  mrr: number,               // mean reciprocal rank (0 if never ranked)
  rankedHitRate: number,     // fraction of hits that also got a rank
  judgedHitRate: number,     // fraction of queries scored by LLM judge
  unknownIntentRate: number, // fraction where judge couldn't classify intent
  judgeInvalidRate: number,  // fraction where judge returned invalid output
  intentDistribution: {
    recommendation: number,  // fraction of queries with recommendation intent
    comparison: number,      // fraction with comparison intent
    neutral_info: number,    // fraction with neutral info intent
    unknown: number,         // fraction with unknown intent
  },
  deterministicAgreementRate: number, // how often list parser agrees with judge
  shareOfVoice: number,      // this provider's hits / total hits across all providers
  citationRate: number,      // fraction of queries where cited_domains appeared
  totalQueries: number,
  hitCount: number,
}
```

---

## Primary metrics table

Show this table first. Format percentages to 1 decimal place, MRR to 2 decimal places.

```
Provider    | Hit Rate | MRR  | Ranked Hit | Citation | Queries
------------|----------|------|------------|----------|--------
openai      |   38.1%  | 0.29 |     72.5%  |    4.8%  |   42
anthropic   |   23.8%  | 0.11 |     40.0%  |    0.0%  |   42
google      |    0.0%  | 0.00 |      n/a   |    0.0%  |   42
```

Column definitions:
- **Hit Rate**: `hitRate * 100` — was the product mentioned at all?
- **MRR**: `mrr` — average reciprocal rank across all queries (0 for non-hits)
- **Ranked Hit**: `rankedHitRate * 100` — of the hits, what fraction got a rank? (n/a if hitCount=0)
- **Citation**: `citationRate * 100` — cited_domains appeared in response
- **Queries**: `totalQueries`

---

## Intent distribution table (secondary)

Show this if any provider has notable intent skew (comparison > 40% or unknown > 20%).

```
Provider    | Recommend | Compare | Neutral | Unknown
------------|-----------|---------|---------|--------
openai      |    45.2%  |  33.3%  |  16.7%  |   4.8%
anthropic   |    28.6%  |  47.6%  |  19.0%  |   4.8%
```

---

## Interpretation rules

Apply these in order when writing the natural-language summary:

### Hit rate

| Hit rate | Interpretation |
|---|---|
| > 50% | Strong visibility — product is well-known to this provider |
| 20-50% | Moderate visibility — appears in relevant queries but not dominant |
| 5-20% | Weak visibility — only surfaces for very specific queries |
| < 5% | Near-invisible — product likely not in training data for this use case |

### MRR vs hit rate patterns

| Pattern | What it means |
|---|---|
| High hit rate + high MRR (> 0.25) | Product is mentioned AND recommended — ideal |
| High hit rate + low MRR (< 0.15) | Mentioned in lists but not as top pick — "also-ran" position |
| Low hit rate + any MRR | When it does appear, it ranks well — niche but respected |
| 0% hit rate | Product is invisible to this provider for these use cases |

### Judge quality signals

| Signal | Threshold | Note to include |
|---|---|---|
| `judgeInvalidRate` | > 0.20 | "X% of responses couldn't be scored — product may be too niche" |
| `unknownIntentRate` | > 0.30 | "Many responses had unclear intent — queries may be too broad" |
| `deterministicAgreementRate` | < 0.50 | "List parser and LLM judge disagreed often — responses may be unstructured" |

### Intent distribution signals

| Signal | Threshold | Note to include |
|---|---|---|
| `comparison` | > 0.40 | "Mostly comparison queries — MRR will be lower since product competes with alternatives" |
| `neutral_info` | > 0.50 | "Mostly informational queries — hit rate measures mentions, not recommendations" |
| `recommendation` | > 0.60 | "Mostly recommendation queries — MRR is the most meaningful metric here" |

### Citation rate

- Citation rate > 0% means the provider cited one of your `cited_domains` as a source URL.
- This is separate from hit rate — a provider can mention the product without citing its domain.
- Citation rate > 10% is notable; > 30% is strong.

---

## Run summary line

Always include the run metadata at the top:

```
Run: bench-2026-05-08T12-34-56-abc12345
Spec: fixtures/my-product.yaml
Providers: openai, anthropic, google
Tier: cheap
Total cost: $0.17
Queries: 42 per provider (126 total)
```

---

## Suggested next steps (pick 2-3 relevant ones)

- Compare with a prior run: `bun run src/cli/index.ts diff --run-id-1 <old> --run-id-2 <new>`
- Explore query-level results: `bun run src/cli/index.ts dash`
- Upgrade tier for higher-quality models: re-run with `--tier consumer`
- Add more providers: re-run with `--providers openai,anthropic,google,perplexity`
- Refresh the profile if hit rate is very low: `bun run src/cli/index.ts profile fixtures/your-spec.yaml`
- Check if specific use cases are underperforming: filter by `intent_id` in the dashboard
