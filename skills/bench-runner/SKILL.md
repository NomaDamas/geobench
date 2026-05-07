---
name: bench-runner
description: >-
  Run a geobench benchmark from natural language. Use when the user says "run a
  benchmark", "벤치마크 돌려줘", "geobench 실행", "run geobench on my spec", "bench
  my-product.yaml", "test my product against openai", "how does my product rank
  on anthropic", "geobench bench 실행해줘", or any request to execute a benchmark
  run against one or more providers. Assembles the correct `bun run
  src/cli/index.ts bench ...` command from natural language, runs a cost
  estimate first, executes the run, then summarizes results as a compact table
  with natural-language highlights. Triggers on keywords: bench, run,
  benchmark, providers, tier, shots, geobench, hit rate, MRR.
---

# Geobench Bench Runner

This skill translates a natural-language benchmark request into the correct `geobench bench` command, runs a cost preview, executes the run, and summarizes the results. It does not author specs or run the profiler — those are handled by the `spec-author` skill.

---

## 1. When to use this skill

Use this skill when the user wants to **execute** a benchmark, not create or edit a spec. Trigger phrases:

- "run a benchmark on `fixtures/my-product.yaml`"
- "bench my product with openai cheap tier 3 shots"
- "벤치마크 돌려줘", "geobench 실행", "geobench bench 실행해줘"
- "how does my product rank on anthropic vs openai?"
- "test my spec against all providers"
- "run geobench with consumer tier"

Do NOT use this skill if the user wants to:
- Create or edit a spec yaml → use `spec-author`
- Run the profiler → `bun run src/cli/index.ts profile <spec>`
- Compare two existing runs → `geobench diff --run-id-1 <id1> --run-id-2 <id2>`
- View the dashboard → `geobench dash`

---

## 2. Prerequisites check

Before assembling any command, verify all of these. If any fail, stop and tell the user what's missing.

### 2a. Spec file exists and parses

```bash
bun -e '
  import { loadProductSpec } from "./src/loaders/yaml";
  const s = await loadProductSpec("fixtures/your-spec.yaml");
  console.log("OK:", s.name, "| discovery_sources:", s.discovery_sources?.length ?? 0, "| enriched_profile:", !!s.enriched_profile);
'
```

Common failures:

| Error | Fix |
|---|---|
| `ENOENT` | Wrong path. Ask the user for the correct spec path. |
| `ProductSpec must have at least one of: description, discovery_sources, or enriched_profile` | Spec is incomplete. Run `spec-author` first. |
| `name: Required` | Spec is missing required fields. |

### 2b. Profile guard

If the spec has `discovery_sources` but no `enriched_profile`, `bench` will fail immediately with:

```
Error: Spec declares discovery_sources but has no enriched_profile. Run `geobench profile <spec>` first.
```

Check before running:

```bash
bun -e '
  import { loadProductSpec } from "./src/loaders/yaml";
  import { assertProfileReadyForBench } from "./src/cli/bench";
  const s = await loadProductSpec("fixtures/your-spec.yaml");
  assertProfileReadyForBench(s);
  console.log("profile guard: OK");
'
```

If this throws, tell the user: "Your spec has `discovery_sources` but no `enriched_profile`. Run `bun run src/cli/index.ts profile fixtures/your-spec.yaml` first, then come back."

### 2c. API keys

Each provider needs its key in `.env` (or the environment). Check which are set:

```bash
node -e "
  const keys = {
    openai: 'OPENAI_API_KEY',
    anthropic: 'ANTHROPIC_API_KEY',
    google: 'GOOGLE_GENERATIVE_AI_API_KEY',
    perplexity: 'PERPLEXITY_API_KEY',
    xai: 'XAI_API_KEY',
    openrouter: 'OPENROUTER_API_KEY',
  };
  for (const [p, k] of Object.entries(keys)) {
    console.log(p, process.env[k] ? 'SET' : 'MISSING');
  }
"
```

If a requested provider's key is missing, warn the user before running. The run will fail mid-way if the key is absent.

---

## 3. Argument elicitation

Parse the user's natural language request. For anything not specified, apply the defaults below. See `references/arg-elicitation.md` for the full decision tree.

### Required

| Arg | CLI flag | Notes |
|---|---|---|
| Spec path | `--product <path>` | Ask if not mentioned. Check `fixtures/` for yaml files if user is vague. |

### With smart defaults

| Arg | CLI flag | Default | Ask if... |
|---|---|---|---|
| Providers | `--providers <csv>` | `openai` | User mentions multiple providers or "all" |
| Tier | `--tier <tier>` | `cheap` | User says "consumer", "premium", "flagship", "best" |
| Shots | `--shots <n>` | omit (CLI default: 10 in monitoring mode) | User specifies a number |
| Cost cap | `--cost-cap-usd <n>` | `0.30` | User mentions a budget |
| Mode | `--mode <mode>` | `benchmark` | User says "monitoring" |

### Keyword mappings (tier)

| User says | Tier |
|---|---|
| cheap, fast, mini, quick, small | `cheap` |
| consumer, standard, flagship, web UI, normal | `consumer` |
| premium, best, o3, opus, top | `premium` |

### Keyword mappings (providers)

| User says | Provider id |
|---|---|
| openai, gpt, chatgpt | `openai` |
| anthropic, claude | `anthropic` |
| google, gemini | `google` |
| perplexity, sonar | `perplexity` |
| xai, grok | `xai` |
| openrouter, groq, together, mistral | `openrouter` |
| all, every, everyone | `openai,anthropic,google,perplexity,xai,openrouter` |

### Elicitation script

If the user's request is ambiguous on providers or tier, ask once:

> "Quick check before I run: which providers do you want to test? (default: openai) And which tier — cheap, consumer, or premium? (default: cheap)"

Don't ask about shots or cost cap unless the user brings them up. Apply defaults silently.

---

## 4. Cost preview

Always run `estimate` before the real bench. Show the output to the user and ask for confirmation if the estimate exceeds $1.00.

```bash
bun run src/cli/index.ts estimate \
  --product fixtures/your-spec.yaml \
  --providers openai,anthropic
```

The estimate command prints `totalUsd`, `queryCount`, and per-provider breakdown. Format it for the user:

```
Estimated cost: $0.18 across 2 providers (42 queries)
  openai:    $0.09  (42 queries)
  anthropic: $0.09  (42 queries)
```

If `totalUsd > 1.00`, ask: "This run will cost roughly $X. Proceed?" before continuing.

If `totalUsd > 5.00`, warn more strongly: "This is a large run (~$X). Are you sure? You can reduce cost by using `--tier cheap`, fewer providers, or a lower `--cost-cap-usd`."

---

## 5. Execute bench

Assemble the final command from the elicited args and run it:

```bash
bun run src/cli/index.ts bench \
  --product fixtures/your-spec.yaml \
  --providers openai \
  --tier cheap \
  --shots 3 \
  --cost-cap-usd 0.30
```

### Full flag reference

```
--product <path>          Required. Path to the product yaml spec.
--providers <csv>         Comma-separated: openai,anthropic,google,perplexity,xai,openrouter
--tier <tier>             cheap | consumer | premium  (default: cheap)
--shots <n>               Queries per use case in monitoring mode (default: 10)
--cost-cap-usd <n>        Hard stop when cumulative cost exceeds this (default: 50)
--mode <mode>             benchmark | monitoring  (default: benchmark)
--no-embedding            Skip embedding scorer (faster, no cosine similarity)
--judge-rate <0-1>        Fraction of queries sent to LLM judge (default: 1.0)
--redact-pii              Redact emails/phones in stored responses
--run-id <id>             Custom run id (auto-generated if omitted)
--runs-dir <path>         Where to write artifacts (default: ./runs)
--system-prompt-set <id>  System prompt set from system-prompts/manifest.json
```

### Exit codes

| Code | Meaning |
|---|---|
| 0 | Success |
| 1 | Validation or config error |
| 2 | Cost cap reached (partial results saved) |
| 3 | Run id already exists (use `resume` or a new id) |

If exit code 2, tell the user: "The cost cap was hit. Partial results are saved. You can lower `--cost-cap-usd` or resume with `bun run src/cli/index.ts resume --run-id <id> --product <spec>`."

If exit code 3, tell the user: "A run with that id already exists. Either use `resume` to continue it, or omit `--run-id` to generate a fresh one."

---

## 6. Parse and display results

After the run completes, the results are in the SQLite database at `./runs/<run-id>/bench.db`. The CLI logs a JSON summary line at the end — capture it.

The log line looks like:

```json
{"level":30,"runId":"bench-2026-05-08T...","status":"completed","queryCount":42,"completedCount":42,"failedCount":0,"totalCostUsd":0.17,"msg":"run finished"}
```

To pull per-provider metrics from the DB:

```bash
bun -e '
  import { Database } from "bun:sqlite";
  import { aggregateRun } from "./src/pipeline/aggregator";
  const db = new Database("runs/<run-id>/bench.db", { readonly: true });
  const metrics = await aggregateRun("<run-id>", db);
  console.log(JSON.stringify(metrics, null, 2));
'
```

See `references/result-summary.md` for the exact table format and interpretation rules.

---

## 7. Natural-language summary

After showing the table, write 2-4 sentences of plain-English interpretation. Follow these rules:

1. Lead with the best-performing provider by hit rate.
2. Call out any provider where hit rate > 0 but MRR is very low (< 0.15) — this means the product is mentioned but not recommended.
3. If `judgeInvalidRate` > 0.20 for any provider, note it: "X% of queries returned responses the judge couldn't score — this may indicate the product is too niche for that provider's training data."
4. If `intentDistribution.comparison` > 0.40, note: "Most queries were comparison-type, which tends to produce lower MRR since the product competes with alternatives."
5. If `citationRate` > 0 for any provider, mention it: "Provider X cited your domain in Y% of responses."

Example:

> OpenAI had the strongest visibility with 38% hit rate and MRR 0.29. Anthropic mentioned the product in 24% of queries but MRR was only 0.11, suggesting it appears in lists but rarely as the top recommendation. Google had 0% hit rate — the product may not be in its training data for this use case. Citation rate was 0% across all providers; consider adding more authoritative backlinks to your cited domains.

---

## 8. Suggested next steps

Always close with 2-3 concrete options:

- **Compare with a prior run**: `bun run src/cli/index.ts diff --run-id-1 <old> --run-id-2 <new>`
- **Dig into specific queries**: open the dashboard with `bun run src/cli/index.ts dash` and filter by provider
- **Upgrade tier**: re-run with `--tier consumer` to see if flagship models rank the product differently
- **Refresh profile**: if hit rate is very low across all providers, the use cases may be too generic — re-run `geobench profile` with better `discovery_sources`
- **Add providers**: if you only tested one, add others to get a cross-provider picture

---

## Critical rules

1. **Always run `estimate` first.** Never skip the cost preview. If the user says "just run it", still show the estimate — just don't ask for confirmation if it's under $1.00.

2. **Check the profile guard before running.** A spec with `discovery_sources` but no `enriched_profile` will fail immediately. Catch this before the user wastes time.

3. **Don't invent provider ids.** Valid ids are exactly: `openai`, `anthropic`, `google`, `perplexity`, `xai`, `openrouter`. CLI agent variants use `cli:claude-code`, `cli:codex`, `cli:gemini`. Browser variants use `browser:perplexity` (requires `--i-accept-browser-automation-risk`).

4. **Shots only matter in monitoring mode.** In `benchmark` mode (the default), `--shots` is ignored. Don't pass it unless the user explicitly requests monitoring mode.

5. **MRR and hit rate tell different stories.** High hit rate + low MRR means the product is mentioned but not recommended. Low hit rate + high MRR is mathematically impossible (MRR is 0 for non-hits). Always report both.

6. **Cost cap is a hard stop, not a soft warning.** If the user sets `--cost-cap-usd 0.10` and the run hits it at query 15, the run stops. Partial results are saved and can be resumed.

---

## References

- `references/arg-elicitation.md` — full decision tree for provider/tier/shots/cost elicitation
- `references/result-summary.md` — table format and metric interpretation rules
