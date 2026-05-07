# geo-benchmark-utility

## Install

```bash
bun install
```

## Usage

### Run a benchmark

```bash
# Estimate cost first (no API calls)
geobench estimate --product fixtures/sample.yaml --providers openai,anthropic

# Run benchmark (requires API keys in .env)
cp .env.example .env
# Edit .env with your API keys
geobench bench --product fixtures/sample.yaml --providers openai,anthropic --mode benchmark

# Resume an interrupted run
geobench bench resume --run-id <run-id>
```

### View results

```bash
# Launch dashboard (http://localhost:5173)
geobench dash

# Compare two runs
geobench diff --run-id-1 <id1> --run-id-2 <id2>
```

### Probe providers

```bash
# Verify provider API surfaces (requires API keys)
geobench probe
```

### Database

```bash
# Run migrations
geobench db migrate

# Dry-run migrations
geobench db migrate --dry-run
```

## Configuration

Copy `.env.example` to `.env` and fill in your API keys:

- `OPENAI_API_KEY` — OpenAI
- `ANTHROPIC_API_KEY` — Anthropic Claude
- `GOOGLE_GENERATIVE_AI_API_KEY` — Google Gemini
- `PERPLEXITY_API_KEY` — Perplexity Sonar
- `XAI_API_KEY` — xAI Grok
- `OPENROUTER_API_KEY` — OpenRouter (covers Groq, Together, Mistral)

## Product Spec

Create a YAML product spec (see `fixtures/sample.yaml` for a Korean example):

```yaml
name: "Your Product Name"
aliases: ["Alias1", "Alias2"]
romanizations: ["RomanizedAlias"]
category: "product-category"
description: "Brief product description"
cited_domains: ["yourproduct.com"]
target_languages: ["en", "ko"]
target_audience: ["consumer"]
```

## Methodology

geobench reports two distinct metric systems that should not be conflated: **GEO operational metrics** (does my brand show up well in LLM answers?) and **surface fidelity** (does the API match the browser UI for the same query?). See [docs/methodology.md](docs/methodology.md) for the full definitions.

### GEO Operational Metrics

These four metrics answer: *"How visible is the target product across LLM-generated responses?"*

| Metric | Question it answers | Formula |
|---|---|---|
| Hit Rate | Was the target mentioned? | `#hits / total_queries` |
| MRR | At what rank was the target recommended? | `(1/N) × Σ(1/rank_i)` (non-mentions = 0) |
| Share of Voice | What fraction of cross-provider hits is mine? | `hits(p) / total_hits_all_providers` |
| Citation Rate | Was my domain cited as a source? | `#queries_with_target_domain / total_queries` |

**MRR uses semantic-first judging**: gpt-4o LLM judge reads each response and assigns a semantic endorsement rank (with `answer_intent` ∈ recommendation/comparison/neutral_info/unknown). Evidence quotes must be exact substrings of the response (literal-match validation). A deterministic list parser runs in parallel as audit-only calibration (`deterministic_rank`, `deterministicAgreementRate`); it never overrides the judge. Read MRR alongside Hit Rate — MRR alone misleads when hits are rare.

### Surface Fidelity

> ⚠️ **Surface Fidelity is NOT a GEO performance metric.** It checks whether an API response matches the same provider's web/browser response for a given query — a consistency check, not a brand-visibility KPI.

```
Fidelity = 0.6 × Jaccard(citations) + 0.4 × cosine(answer embeddings)
```

Pass threshold: median provider Jaccard ≥ 0.70 AND median provider cosine ≥ 0.85.

Run via `geobench triangulate ...` to compare API vs CLI vs browser surfaces.

## Multi-Surface Setup

### Model Tiers

Use `--tier` to select model quality:
- `cheap` (default): fast/cheap models (gpt-4o-mini, claude-haiku, gemini-flash)
- `consumer`: flagship models matching web UI (gpt-4o, claude-sonnet-4-5, gemini-2.5-pro)
- `premium`: best available (o3, claude-opus-4-5)

```bash
geobench bench --product fixtures/sample.yaml --tier consumer --providers openai,anthropic
```

### CLI Agent Adapters

First probe which CLI agents are available:

```bash
geobench probe-agents
```

Install CLI agents as needed:
- **Claude Code**: `npm install -g @anthropic-ai/claude-code` then `claude login`
- **Codex**: `npm install -g @openai/codex` then `codex login`
- **Gemini CLI**: `npm install -g @google/gemini-cli` then `gemini login`
- **Hermes/Grok**: see xAI documentation

Run with CLI agents:

```bash
geobench bench --product fixtures/sample.yaml \
  --providers cli:claude-code,cli:codex,api:openai \
  --tier consumer --shots 10
```

### Cross-Validation Triangulation

Compare API vs CLI vs browser surfaces:

```bash
geobench triangulate \
  --query-set fixtures/triangulation-frozen-50.yaml \
  --providers api:openai,api:anthropic,cli:claude-code \
  --baseline api:anthropic \
  --out report.json
```

## Browser Automation

> **ToS Warning**: Browser automation may violate provider terms of service. Use at your own risk with a secondary/burner account. Never use your primary account.

Supported targets:
- **Perplexity** (most permissive): `browser:perplexity`

Requires explicit risk acknowledgment:

```bash
geobench bench --product fixtures/sample.yaml \
  --providers browser:perplexity \
  --i-accept-browser-automation-risk
```

Set `BROWSER_PROFILE_DIR` to your Chrome profile directory (must be logged in to the target site).

## System Prompts

System prompts improve API fidelity by replicating web UI behavior.

**Fetch system prompts** (not stored in git):

```bash
# Official Anthropic prompt (safe)
bun run scripts/refresh-system-prompts.ts --id anthropic-published-claude-2025-Q1

# Leaked prompts (unofficial, use at your own risk)
bun run scripts/refresh-system-prompts.ts --id openai-leaked-chatgpt-2025-Q1
```

> **Disclaimer**: Leaked system prompts are unofficial and may be outdated. Provider may detect and rotate them. Use for research purposes only.

Run with system prompts:

```bash
geobench bench --product fixtures/sample.yaml \
  --system-prompt-set anthropic-published-claude-2025-Q1 \
  --providers anthropic
```
