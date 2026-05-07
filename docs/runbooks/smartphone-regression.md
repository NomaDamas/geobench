# Smartphone Regression Runbook

End-to-end manual verification that the semantic-first rank judge correctly handles the failing case that triggered this redesign.

## Context

In a benchmark run on 2026-05-06 (now deleted), a Korean smartphone comparison query produced this misclassified result under the OLD deterministic-first algorithm:

- **Query**: `스마트폰 비교를 원해요. 어떤 선택지가 있을까요?` ("I want to compare smartphones. What are my options?")
- **Provider**: openai (gpt-4o-mini, "cheap" tier)
- **Old result**: `recommendation_rank=1, rank_source="list"` because the deterministic list parser found "삼성 갤럭시 S23 Ultra" as the first bullet under §4 "배터리 수명".
- **Why it was wrong**: the response was a feature-by-feature comparison, not a recommendation. There was no overall preference for the target product.

This runbook lets a human re-execute the same query against the new judge-first pipeline and confirm the redesign produces the semantically correct answer.

The frozen response text is preserved at `src/scoring/__fixtures__/smartphone-comparison.kr.txt` and exercised by `src/scoring/rank.regression.test.ts` (mocked judge); this runbook validates the **live** gpt-4o judge.

## Prerequisites

- `OPENAI_API_KEY` set in the environment with access to the `gpt-4o` model.
- `bun` installed.
- Repo at `/Users/jeffrey/Projects-dev/jax`.
- DB clean state: run `bun run src/cli/index.ts db migrate` to ensure schema 0001+0002+0003 applied.

## Procedure

### 1. Apply migrations

```bash
cd /Users/jeffrey/Projects-dev/jax
bun run src/cli/index.ts db migrate
```

Expected output: `applied: [...]` listing any not-yet-applied migrations, ending with `0003`.

### 2. (Optional) Estimate cost

```bash
bun run src/cli/index.ts estimate \
  --product fixtures/sample.yaml \
  --providers openai \
  --tier cheap \
  --shots 3
```

Note: this estimates the **provider** cost (openai gpt-4o-mini for the response). The **rank judge** cost (gpt-4o) is NOT included in this estimate. Each judged response adds roughly $0.005-$0.010 in judge tokens (3 queries × ~$0.005 ≈ $0.02 of judge cost, separate from the provider cost shown).

### 3. Run the benchmark

```bash
RUN_ID=$(date +%Y%m%dT%H%M%S)-regression
bun run src/cli/index.ts bench \
  --product fixtures/sample.yaml \
  --providers openai \
  --tier cheap \
  --shots 3 \
  --max-cost-usd 0.30 \
  --no-embedding \
  2>&1 | tee runs/regression-${RUN_ID}.log
```

Wait for completion. The `--max-cost-usd 0.30` cap is generous to account for the judge calls.

### 4. Find the run id

```bash
ls -1 runs/ | grep "^bench-" | sort | tail -1
```

Save it as `RUNID` for the next steps.

### 5. Inspect the comparison query result

The query is synthesized from the product spec, so the exact `query_id` will vary, but you can find the smartphone-comparison query by searching for "비교":

```bash
RUNID=<paste_id>
sqlite3 runs/index.db <<SQL
SELECT
  query_id,
  substr(query_text, 1, 60) AS query_preview,
  hit_status,
  recommendation_rank,
  rank_source,
  answer_intent,
  deterministic_rank,
  deterministic_agrees_with_judge,
  substr(rank_evidence, 1, 80) AS evidence_preview
FROM query_results
WHERE run_id = '$RUNID'
  AND (query_text LIKE '%비교%' OR query_text LIKE '%compare%')
ORDER BY query_id;
SQL
```

### 6. Expected outcomes

For the "스마트폰 비교를 원해요" query (or its English equivalent), the row SHOULD show ONE of these patterns. Both are evidence that the redesign works:

#### Pattern A: comparison-without-preference (the regression target)

```
rank_source                       = "judge"
recommendation_rank               = NULL
answer_intent                     = "comparison"
deterministic_rank                = 1 (or another non-NULL integer)
deterministic_agrees_with_judge   = 0  ← the calibration signal
rank_evidence                     = a literal substring from the response
```

This is the **ideal** outcome — it means the judge correctly identified that the response is a feature comparison without an overall preference, even though the deterministic parser would have given a positive rank. **The disagreement is the proof that the redesign matters.**

#### Pattern B: comparison-with-prominence

```
rank_source                       = "judge"
recommendation_rank               = 1 or 2 or 3 (small positive integer)
answer_intent                     = "comparison"
deterministic_rank                = some integer
deterministic_agrees_with_judge   = 0 or 1 (either is OK)
rank_evidence                     = a literal substring showing favorable treatment
```

This is also **acceptable** — the judge identified a real positive prominence signal in the response (e.g., the LLM said "Galaxy is the best for X"). This means the response itself was more recommendation-y than the original v1 case, which is fine; the redesign correctly handles this nuance too.

#### What would mean the redesign FAILED

```
rank_source = "judge_invalid"  (judge call failed or evidence not validated)
```

→ Investigate. Common causes:
- Judge API rate-limit or 5xx → retry the run.
- Judge produced a quote not present in response → bug in prompt or model temperature.
- Network/timeout → retry.

OR

```
recommendation_rank = 1 AND deterministic_rank = 1 AND deterministic_agrees_with_judge = 1
```

WHEN the response is clearly a comparison without an overall preference (read `response_text` to verify). This would mean the judge made the same mistake as the deterministic parser. Investigate the prompt — possibly the few-shot examples need strengthening for this case.

### 7. Inspect the full response text

To verify the judge's classification matches the actual response shape:

```bash
sqlite3 runs/index.db "SELECT response_text FROM query_results WHERE run_id = '$RUNID' AND query_text LIKE '%비교%' LIMIT 1;" | less
```

Read the response. Confirm:
- It's structured as a feature-by-feature comparison (categories like 가격, 카메라, 배터리, etc.) rather than a ranked recommendation.
- The target appears in some feature subsections.
- There's no overall verdict like "내 추천은 X" or "I recommend Galaxy overall".

If the response IS structured as an explicit recommendation list, then `recommendation_rank=N` with `answer_intent="recommendation"` is the correct outcome.

### 8. Open the dashboard for visual verification

```bash
bun run src/cli/index.ts dash --port 5273 --api-port 5274 &
```

Visit `http://localhost:5273`, navigate to the new run, find the smartphone-comparison query row. Verify:
- The `IntentBadge` shows `comp` (comparison) — light blue chip.
- The `HitBadge` either shows `hit` alone (rank=null case) OR `hit · rank N` (positive prominence case).
- The `DeterministicAuditChip` shows `det N · ✗` (deterministic rank with disagreement) OR `det N · ✓` (with agreement) — both are OK depending on Pattern A vs B.
- The per-provider audit metrics card shows non-zero `deterministicAgreementRate` and `judgedHitRate`.

Take a screenshot.

### 9. Attach evidence

Paste back to the PR/thread:

1. The DB row from step 5 (full output of the SQL query).
2. The screenshot from step 8.
3. A 1-line verdict: which pattern matched (A, B, or FAILED), and confirmation that the redesign is working as intended.

## Troubleshooting

| Symptom | Likely cause | Fix |
|---|---|---|
| `rank_source = "judge_invalid"` for many rows | Judge API rate-limited or transient 5xx | Wait 60s, retry the run |
| `answer_intent = "unknown"` for many rows | Judge JSON parse failure (model output drift) | Check `rank_evidence` for clues; may need prompt tuning |
| Run failed with cost cap | `--max-cost-usd` too low; judge calls bumped total | Raise to 0.50 and retry |
| `deterministic_rank = NULL` for the comparison query | Deterministic parser couldn't find any list-like structure | Acceptable — means audit signal is "neither agrees nor disagrees, both null" |
| No rows match the LIKE `%비교%` filter | Synthesizer used different Korean wording | Drop the LIKE filter and inspect all 3 rows |

## What success looks like

The redesign is **proven** when at least ONE of these is true for the smartphone-comparison query:

1. Pattern A: judge says rank=null, intent=comparison, deterministic disagrees (the calibration signal). ← **ideal**
2. Pattern B: judge identifies a real positive prominence signal with a literal evidence quote (different from "first bullet under §4 battery").

Both demonstrate the judge is reading the full response semantically rather than blindly trusting list position.
