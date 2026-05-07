# Delta Interpretation Rules

Rules of thumb for reading geobench diff output. These are heuristics, not guarantees. When in doubt, increase shot count and re-run.

---

## Significance thresholds by metric

| Metric | Noise floor | Moderate | Significant |
|---|---|---|---|
| `hit_rate` | < 0.05 | 0.05–0.10 | > 0.10 |
| `mrr` | < 0.02 | 0.02–0.05 | > 0.05 |
| `ranked_hit_rate` | < 0.05 | 0.05–0.10 | > 0.10 |
| `judged_hit_rate` | < 0.05 | 0.05–0.10 | > 0.10 |
| `judge_invalid_rate` | < 0.03 | 0.03–0.05 | > 0.05 |
| `unknown_intent_rate` | < 0.05 | 0.05–0.10 | > 0.10 |
| `det_agreement_rate` | < 0.05 | 0.05–0.10 | > 0.10 |
| `citation_rate` | < 0.05 | 0.05–0.10 | > 0.10 |
| `share_of_voice` | < 0.05 | 0.05–0.15 | > 0.15 |

The CLI flags `|Δ| > 0.05` with `*` for all metrics. That's a conservative catch-all. Use the per-metric thresholds above for your actual interpretation.

---

## Sample size and noise floor

Shot count drives how much you can trust a delta. Rough guide:

| Queries per provider | Reliable delta threshold |
|---|---|
| < 10 | Only deltas > 0.20 are worth noting |
| 10–20 | Only deltas > 0.10 |
| 20–50 | Deltas > 0.05 are plausible |
| > 50 | Deltas > 0.03 start to be meaningful |

When `totalQueries` is low, say so explicitly before interpreting the numbers.

---

## Bootstrap CI check

When a delta looks meaningful but sample size is borderline, use `bootstrap95CI` from `src/pipeline/ci.ts` to compute a 95% confidence interval on the hit rate for each run separately. If the CIs overlap, the delta isn't statistically distinguishable from noise.

```typescript
import { bootstrap95CI } from "./src/pipeline/ci";

// hits is an array of 0s and 1s, one per query
const ci = bootstrap95CI(hits, 1000);
console.log(`mean=${ci.mean.toFixed(3)} [${ci.lower.toFixed(3)}, ${ci.upper.toFixed(3)}]`);
```

If run 1 CI is `[0.42, 0.58]` and run 2 CI is `[0.50, 0.66]`, the intervals overlap substantially. Don't call that a regression.

---

## Reading intentDistribution shifts

`intentDistribution` has four buckets: `recommendation`, `comparison`, `neutral_info`, `unknown`. The diff CLI doesn't print these, but they matter for interpreting other metrics.

**What shifts mean:**

- `recommendation` dropped, `neutral_info` rose: the provider is giving more informational answers and fewer ranked lists. MRR will likely drop even if the product is still mentioned.
- `unknown` rose: the intent classifier is struggling. Could be a model update that changed response style, or a query distribution shift from re-profiling.
- `comparison` rose: more queries triggered comparison-style answers. Hit rate may look different because comparison answers have different ranking patterns.

To inspect intent distribution directly, query the DB:

```sql
SELECT answer_intent, COUNT(*) as n
FROM query_results
WHERE run_id = '<run-id>'
GROUP BY answer_intent;
```

---

## When to recommend a re-run

Recommend re-running with more shots when:

- `totalQueries` < 20 and any delta is in the "moderate" range
- `judgeInvalidRate` > 0.10 in either run (the hit rate numbers are corrupted)
- The delta direction is inconsistent across providers (one improved, one regressed) — could be sampling noise

Suggested re-run command:

```bash
bun run src/cli/index.ts bench fixtures/your-spec.yaml \
  --providers openai \
  --shots 10 \
  --cost-cap-usd 1.00
```

---

## Common false alarms

**"Hit rate dropped 0.08 but MRR is flat"**
If MRR didn't move, the product is still ranking at the same position when it appears. The hit rate drop may mean fewer queries triggered a recommendation-style answer (check `intentDistribution`), not that the product lost visibility.

**"Citation rate jumped 0.15"**
Check whether `cited_domains` changed in the spec between runs. Adding a new domain to `cited_domains` will mechanically increase citation rate even if provider behavior didn't change.

**"det_agreement_rate dropped 0.12"**
Before concluding the judge got worse, check `judgeInvalidRate`. If invalid rate is flat, the disagreement is real: the judge is finding hits the deterministic ranker missed (or vice versa). That's a signal to inspect the raw responses, not a red flag.

**"share_of_voice shifted but hit_rate didn't"**
Share of voice is relative. If another provider's hit rate improved, your provider's share drops even with identical absolute performance. Always read `share_of_voice` alongside the absolute `hit_rate`.
