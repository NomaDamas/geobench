# Provider Probe Report

Generated: 2026-05-06T12:27:31.498Z

Test prompt:

> What are the top 3 Korean smartphone brands? Please provide sources.

## SDK versions

- `ai`: 6.0.174
- `@ai-sdk/openai`: 3.0.58
- `@ai-sdk/anthropic`: 3.0.74
- `@ai-sdk/google`: 3.0.67
- `@ai-sdk/perplexity`: 3.0.32
- `@ai-sdk/xai`: 3.0.87

## Results

| Provider | Status | Citation Field Path | Grounding Path | Token Usage Path | Latency | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| openai | ❌ error | `output[].content[].annotations[].type=url_citation` | — | `result.usage.{inputTokens,outputTokens,totalTokens}` | 1 ms | TypeError: Right side of assignment cannot be destructured |
| anthropic | ⏭ skipped | `content[].citations[].type=web_search_result` | — | `result.usage.{inputTokens,outputTokens,totalTokens}` | — | api_key_missing |
| google | ⏭ skipped | `candidates[].groundingMetadata.groundingChunks[].web` | `providerMetadata.google.groundingMetadata` | `result.usage.{inputTokens,outputTokens,totalTokens}` | — | api_key_missing |
| perplexity | ⏭ skipped | `top-level citations[]` | `providerMetadata.perplexity.citations` | `result.usage.{inputTokens,outputTokens,totalTokens}` | — | api_key_missing |
| xai | ⏭ skipped | `providerMetadata.xai.citations (only with live_search on)` | — | `result.usage.{inputTokens,outputTokens,totalTokens}` | — | api_key_missing |
| openrouter | ⏭ skipped | `(none — OpenRouter has no native citations)` | — | `result.usage.{inputTokens,outputTokens,totalTokens}` | — | api_key_missing |

## Per-provider details

### openai

- **Status:** error
- **API surface:** `@ai-sdk/openai openai.responses() + tools.webSearchPreview()`
- **Expected citation path:** `output[].content[].annotations[].type=url_citation`
- **Expected grounding path:** —
- **Expected token usage path:** `result.usage.{inputTokens,outputTokens,totalTokens}`
- **Notes:** OpenAI Responses API attaches annotations[] on each output content item; the SDK normalizes these into result.sources[].
- **Latency:** 1 ms
- **Error:** TypeError: Right side of assignment cannot be destructured

### anthropic

- **Status:** skipped (api_key_missing)
- **API surface:** `@ai-sdk/anthropic anthropic() + tools.webSearch_20250305()`
- **Expected citation path:** `content[].citations[].type=web_search_result`
- **Expected grounding path:** —
- **Expected token usage path:** `result.usage.{inputTokens,outputTokens,totalTokens}`
- **Notes:** Anthropic returns citations attached to content blocks. The SDK surfaces these as result.sources[] when the web_search tool is enabled.

### google

- **Status:** skipped (api_key_missing)
- **API surface:** `@ai-sdk/google google() + tools.googleSearch()`
- **Expected citation path:** `candidates[].groundingMetadata.groundingChunks[].web`
- **Expected grounding path:** `providerMetadata.google.groundingMetadata`
- **Expected token usage path:** `result.usage.{inputTokens,outputTokens,totalTokens}`
- **Notes:** Gemini grounding metadata is exposed via providerMetadata.google.groundingMetadata; SDK normalizes hits into result.sources[].

### perplexity

- **Status:** skipped (api_key_missing)
- **API surface:** `@ai-sdk/perplexity perplexity()`
- **Expected citation path:** `top-level citations[]`
- **Expected grounding path:** `providerMetadata.perplexity.citations`
- **Expected token usage path:** `result.usage.{inputTokens,outputTokens,totalTokens}`
- **Notes:** Perplexity sonar always returns native citations[] at the top of the raw response; SDK surfaces them as result.sources[].

### xai

- **Status:** skipped (api_key_missing)
- **API surface:** `@ai-sdk/xai xai() with providerOptions.xai.search_parameters.mode='on'`
- **Expected citation path:** `providerMetadata.xai.citations (only with live_search on)`
- **Expected grounding path:** —
- **Expected token usage path:** `result.usage.{inputTokens,outputTokens,totalTokens}`
- **Notes:** xAI grok exposes citations only when live search is enabled via providerOptions.xai.search_parameters; otherwise no citation channel exists.

### openrouter

- **Status:** skipped (api_key_missing)
- **API surface:** `@ai-sdk/openai createOpenAI({ baseURL: 'https://openrouter.ai/api/v1' })`
- **Expected citation path:** `(none — OpenRouter has no native citations)`
- **Expected grounding path:** —
- **Expected token usage path:** `result.usage.{inputTokens,outputTokens,totalTokens}`
- **Notes:** OpenRouter is OpenAI-compatible. There is no native citation channel — citations must be elicited via prompt scaffolding and parsed from text.

---

> Run `bun run scripts/probe.ts` with provider API keys exported in your
> environment to refresh this report. Raw responses for each successful probe
> are written to `scripts/probe-output/{provider}.json` and can be inspected
> to confirm the citation and token-usage paths above.
