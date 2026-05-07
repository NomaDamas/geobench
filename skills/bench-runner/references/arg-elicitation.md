# Argument Elicitation Decision Tree

Use this reference when parsing a natural-language bench request into CLI flags.

---

## Step 1: Spec path (`--product`)

**Ask if missing.** The spec path is always required.

- If the user says "my-product.yaml" or just a product name, check `fixtures/` for a matching file:
  ```bash
  ls fixtures/*.yaml
  ```
- If multiple matches exist, list them and ask which one.
- If none match, ask: "I don't see a spec for that product. What's the path to the yaml file?"

---

## Step 2: Providers (`--providers`)

**Default: `openai`** (single provider, cheapest to test with).

| User phrase | Resolved providers |
|---|---|
| "openai", "gpt", "chatgpt" | `openai` |
| "anthropic", "claude" | `anthropic` |
| "google", "gemini" | `google` |
| "perplexity", "sonar" | `perplexity` |
| "xai", "grok" | `xai` |
| "openrouter", "groq", "together", "mistral" | `openrouter` |
| "all", "every", "everyone", "all providers" | `openai,anthropic,google,perplexity,xai,openrouter` |
| "openai and anthropic", "openai,anthropic" | `openai,anthropic` |
| "the big three", "top three" | `openai,anthropic,google` |

**When to ask**: if the user says "a few providers" or "some providers" without naming them, ask once: "Which providers? (openai / anthropic / google / perplexity / xai / openrouter — or 'all')"

**CLI agent providers** (advanced, rarely needed):
- `cli:claude-code` — requires Claude Code installed and logged in
- `cli:codex` — requires Codex CLI installed and logged in
- `cli:gemini` — requires Gemini CLI installed and logged in

**Browser providers** (ToS risk, requires explicit flag):
- `browser:perplexity` — requires `--i-accept-browser-automation-risk`

---

## Step 3: Tier (`--tier`)

**Default: `cheap`**

| User phrase | Tier | Models used |
|---|---|---|
| "cheap", "fast", "mini", "quick", "small", "budget" | `cheap` | gpt-4o-mini, claude-haiku, gemini-flash |
| "consumer", "standard", "flagship", "web UI", "normal", "regular" | `consumer` | gpt-4o, claude-sonnet-4-5, gemini-2.5-pro |
| "premium", "best", "o3", "opus", "top", "most capable" | `premium` | o3, claude-opus-4-5 |

**When to ask**: only if the user explicitly asks about quality or cost tradeoffs. Otherwise apply the default silently.

---

## Step 4: Shots (`--shots`)

**Default: omit** (CLI uses 10 in monitoring mode; ignored in benchmark mode).

- Only pass `--shots` if the user specifies a number AND is using `--mode monitoring`.
- In `benchmark` mode (the default), shots is irrelevant — don't pass it.
- Valid values: any positive integer. Typical range: 3-20. More shots = more cost.

| User phrase | Shots |
|---|---|
| "3 shots", "three shots" | `3` |
| "5 shots" | `5` |
| "10 shots" (default) | omit |
| "20 shots" | `20` |

---

## Step 5: Cost cap (`--cost-cap-usd`)

**Default: `0.30`** for single-provider runs. Scale up for multi-provider:

| Providers | Suggested default cap |
|---|---|
| 1 provider | $0.30 |
| 2-3 providers | $1.00 |
| 4-6 providers (all) | $3.00 |

Always override with whatever the user specifies. If the user says "keep it under $2", use `--cost-cap-usd 2`.

**Rules of thumb to share with users:**
- A single-provider cheap-tier run on a spec with 5-10 use cases typically costs $0.05-$0.15.
- Consumer tier costs roughly 5-10x more than cheap tier.
- Premium tier costs roughly 20-50x more than cheap tier.
- Running all 6 providers at cheap tier typically costs $0.30-$0.90.

---

## Step 6: Mode (`--mode`)

**Default: `benchmark`**

| User phrase | Mode |
|---|---|
| "benchmark", "standard", "normal" (or nothing) | `benchmark` |
| "monitoring", "repeated", "multiple shots" | `monitoring` |

Monitoring mode runs each query multiple times (controlled by `--shots`) to measure consistency. It's more expensive and slower. Only use it if the user explicitly asks for it.

---

## Step 7: Optional flags (only if user mentions them)

| User phrase | Flag |
|---|---|
| "no embeddings", "skip embeddings", "faster" | `--no-embedding` |
| "redact PII", "hide personal info" | `--redact-pii` |
| "with system prompt X" | `--system-prompt-set X` |
| "save to custom dir" | `--runs-dir <path>` |
| "use run id X" | `--run-id X` |
| "judge rate 50%", "sample 50% for judging" | `--judge-rate 0.5` |

---

## Assembled command template

```bash
bun run src/cli/index.ts bench \
  --product <spec-path> \
  --providers <csv> \
  --tier <tier> \
  [--shots <n>] \
  [--cost-cap-usd <n>] \
  [--mode <mode>] \
  [--no-embedding] \
  [--redact-pii] \
  [--judge-rate <0-1>] \
  [--system-prompt-set <id>]
```

Always run `estimate` with the same `--product` and `--providers` before the real bench.
