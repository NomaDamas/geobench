---
name: run-comparator
description: >-
  Compare two geobench benchmark runs and summarize what changed. Use when the
  user says "compare my last two benchmark runs", "어제랑 오늘 결과 비교해줘", "diff
  runs", "what changed between runs", "benchmark regression", "geobench diff",
  "show me the delta", "did my score improve", "run comparison", or wants to
  know whether a spec change or provider update moved the numbers. Picks two
  runs from the runs/ directory or by run ID, executes geobench diff, parses
  the markdown table output, and delivers a natural-language summary of what
  changed and why it might have happened.
  Triggers on the keywords: geobench diff, compare runs, benchmark regression,
  run delta, MRR change, hit rate change, 비교, 결과 비교.
---

# Geobench Run Comparator

This skill picks two benchmark runs, runs `geobench diff`, and turns the raw metric table into a plain-language summary: what moved, by how much, and what probably caused it.

## When to use

Use this skill after at least two benchmark runs exist in `runs/`. If only one run is present, tell the user this skill doesn't apply yet and suggest running `geobench bench` again first.

Do not use this skill to explain what the metrics mean in general — that's a methodology question. Use it when the user wants to know what changed between two specific runs.

---

## Step 1 — Select the two runs

### "Last two" (most common)

```bash
ls runs/ | grep -v '\.db' | sort | tail -2
```

This lists run directories sorted lexicographically. Because run IDs are ISO timestamps (`bench-2026-05-06T12-27-59-391Z-48a35c2b`), lexicographic sort equals chronological sort. The last two lines are the two most recent runs.

### User specifies dates or partial IDs

Match by substring. If the user says "the May 6th run", look for a directory containing `2026-05-06`. If they give a short hash like `48a35c2b`, match it against the full run ID.

### Only one run exists

Tell the user: "Only one run exists so far. Run `geobench bench` again to get a second data point, then come back."

### Confirm before running

Always show the user the two run IDs you've selected and ask for confirmation before executing the diff:

> "I'll compare these two runs:
> - Baseline: `bench-2026-05-06T12-27-59-391Z-48a35c2b`
> - Comparison: `bench-2026-05-07T09-14-22-001Z-f3c91a44`
>
> Proceed?"

---

## Step 2 — Execute the diff

```bash
bun run src/cli/index.ts diff \
  --run-id-1 <baseline-run-id> \
  --run-id-2 <comparison-run-id>
```

The command reads from `runs/index.db` by default. If the user has a non-default runs directory, pass `--runs-dir <path>`.

The output is a markdown table with columns: `provider`, `metric`, `runId1`, `runId2`, `Δ`. Deltas marked with `*` exceed the built-in significance threshold of `|Δ| > 0.05`.

---

## Step 3 — Parse the table

The table has one row per provider per metric. Metrics in order:

| Column name | Field | What it measures |
|---|---|---|
| `hit_rate` | `hitRate` | Fraction of queries where the product appeared in the response |
| `MRR` | `mrr` | Mean Reciprocal Rank — how high up the product ranked when it appeared |
| `ranked_hit_rate` | `rankedHitRate` | Of hits, fraction that had an explicit rank (vs. unranked mention) |
| `judged_hit_rate` | `judgedHitRate` | Fraction of queries where the LLM judge confirmed a hit |
| `judge_invalid_rate` | `judgeInvalidRate` | Fraction of queries where the judge returned an invalid/unparseable response |
| `unknown_intent_rate` | `unknownIntentRate` | Fraction of queries where the answer intent couldn't be classified |
| `det_agreement_rate` | `deterministicAgreementRate` | How often the deterministic ranker and the judge agreed |
| `citation_rate` | `citationRate` | Fraction of queries where a cited domain appeared in the response |
| `share_of_voice` | `shareOfVoice` | This provider's hits as a fraction of all hits across all providers |

For each provider, collect the delta column values. Positive delta = improvement in run 2. Negative delta = regression.

---

## Step 4 — Highlight significant changes

Work through each provider. For each metric, apply these thresholds:

### Hit rate (`hit_rate`)

- `|Δ| > 0.10` → significant. Say: "Hit rate [improved/dropped] by [X] points on [provider] — the product is [more/less] visible in responses."
- `|Δ| 0.05–0.10` → moderate. Note it but don't lead with it.
- `|Δ| < 0.05` → noise. Skip unless the user asks.

### MRR

- `|Δ| > 0.05` → significant. Say: "MRR [improved/regressed] meaningfully on [provider] — when the product appears, it's ranking [higher/lower]."
- `|Δ| 0.02–0.05` → moderate. Worth mentioning.
- `|Δ| < 0.02` → likely noise at typical shot counts.

### Ranked hit rate (`ranked_hit_rate`)

- `|Δ| > 0.10` → the model is [more/less] often giving explicit rankings vs. unranked mentions. Could indicate a prompt or model change.

### Judged hit rate (`judged_hit_rate`)

- Large positive delta with flat `hit_rate` → the judge is now confirming more hits that the deterministic ranker missed. Check if the judge model changed.
- Large negative delta with flat `hit_rate` → the judge is now rejecting hits the deterministic ranker found. Same check.

### Judge invalid rate (`judge_invalid_rate`)

- `|Δ| > 0.05` → flag this first, before discussing other metrics. Say: "Judge reliability changed significantly — [X]% of judge calls returned invalid responses in run 2 vs. [Y]% in run 1. This likely reflects an API issue or judge model change, not a real performance shift. Other metrics may be unreliable."
- High `judgeInvalidRate` (> 0.15 in either run) → caveat all judged metrics.

### Unknown intent rate (`unknown_intent_rate`)

- `|Δ| > 0.10` → the intent classifier is struggling more (or less) with this run's queries. Could mean the query distribution shifted (different use cases sampled) or the provider's response style changed.

### Deterministic agreement rate (`det_agreement_rate`)

- `Δ < -0.10` → the deterministic ranker and judge are disagreeing more. Two possible causes: (1) responses got more semantically nuanced so the judge catches things the keyword ranker misses, or (2) the judge got worse. Check `judgeInvalidRate` first — if it's also up, lean toward judge degradation.
- `Δ > 0.10` → the two rankers are agreeing more. Usually a good sign.

### Citation rate (`citation_rate`)

- `|Δ| > 0.10` → the provider is [more/less] often citing the product's domains. Could reflect a model update or a change in `cited_domains` in the spec.

### Share of voice (`share_of_voice`)

- Only meaningful when multiple providers are in both runs. A shift here means one provider gained or lost ground relative to others, not necessarily that absolute performance changed.

---

## Step 5 — Suggest likely causes

After summarizing the numbers, offer 3-4 hypotheses. Pick the ones that fit the pattern:

**Provider model version change**
If hit rate and MRR both moved in the same direction across all metrics, the provider likely updated its underlying model. Ask: "Did you change the provider tier or model between runs?"

**Spec was re-profiled**
If `enriched_profile` changed between runs (new use cases, different problem statements), the synthesizer generates different queries. Different queries = different results even with the same provider. Ask: "Did you run `geobench profile` between these two runs?"

**Different providers or tiers**
If run 1 had `--providers openai --tier cheap` and run 2 had `--tier standard`, the underlying model changed. Check the run metadata.

**Sample size too small**
If `totalQueries` is under 20 per provider, deltas under 0.10 are likely noise. Say: "With only [N] queries, a [X]-point delta is within normal sampling variance. Re-run with `--shots 10` or more before drawing conclusions." See `references/delta-interpretation.md` for the bootstrap CI approach.

**Judge API issue**
If `judgeInvalidRate` spiked, the judge's API was flaky during that run. The hit rate numbers from that run are unreliable.

---

## Step 6 — Suggested next steps

Close with 2-3 concrete actions based on what you found:

- **If a regression is real**: "Re-run with `--shots 10` to confirm the delta holds at higher sample size. If it does, check whether the provider updated its model."
- **If judge reliability dropped**: "Re-run the affected run with a fresh judge call: `bun run src/cli/index.ts bench ... --re-judge`. Then diff again."
- **If the delta is ambiguous**: "Run bootstrap CI on the hit rate samples: `src/pipeline/ci.ts` exports `bootstrap95CI`. If the 95% CIs overlap, the delta isn't statistically distinguishable from noise."
- **If citation rate changed**: "Check whether `cited_domains` in the spec changed between runs, or whether the provider started citing different URL formats."
- **If intent distribution shifted**: "Look at the raw query log for run 2 to see which use cases generated `unknown` intents. The synthesizer may have sampled a different mix of use cases."

---

## When NOT to use this skill

- The user wants to understand what a metric means in general — answer directly, no diff needed.
- Only one run exists — tell them to run bench again first.
- The user wants to compare runs across different product specs — the diff command compares runs for the same product. Cross-product comparison isn't supported.
- The user wants to re-run a benchmark — that's `geobench bench`, not this skill.

---

## Critical rules

1. **Always confirm run IDs before executing diff.** A wrong baseline makes the whole summary misleading.

2. **Check `judgeInvalidRate` first.** If it's high (> 0.15) or spiked significantly, caveat everything else before discussing other metrics. Invalid judge responses corrupt hit rate, MRR, and judged hit rate.

3. **Don't over-interpret small deltas at low shot counts.** Under 20 queries per provider, only deltas > 0.10 are worth calling out. Mention the sample size.

4. **Delta direction: positive = run 2 is better.** The diff command computes `runId2 - runId1`. Positive delta means the second (newer) run improved. Make this explicit in your summary.

5. **`share_of_voice` is relative, not absolute.** A provider's share of voice can drop even if its absolute hit rate improved, if another provider improved more. Don't conflate the two.

6. **`intentDistribution` is not in the diff table output** — the CLI doesn't print it. If the user wants intent distribution details, they need to query the DB directly or look at the raw run artifacts.

---

## References

- `references/delta-interpretation.md` — significance thresholds, noise floor rules, bootstrap CI guidance
- `src/pipeline/ci.ts` — `bootstrap95CI(samples, iterations)` for computing 95% confidence intervals
- `src/pipeline/aggregator.ts` — `compareRuns()` returns `{delta, runId1, runId2}` per provider
- `src/cli/diff.ts` — CLI entry point; `SIGNIFICANT_DELTA = 0.05` is the built-in threshold
