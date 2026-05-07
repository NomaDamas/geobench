---
name: spec-author
description: >-
  Author a complete geobench product spec yaml interactively. Use when the user
  says "create a geobench spec", "write a product spec for benchmarking", "set
  up GEO benchmark for my product", "make a spec for geobench profile", "I want
  to benchmark X with geobench", "geobench 스펙 만들어줘", "GEO 벤치마크 스펙 작성", or
  wants help filling in name/aliases/discovery_sources/cited_domains for a
  geobench yaml. Walks through a structured interview, validates every field,
  runs geobench profile when ready, and prepares the spec for geobench bench.
  Triggers on the keywords: geobench, product spec, GEO benchmark,
  discovery_sources, enriched_profile, ProductSpec yaml.
---

# Geobench Spec Author

This skill walks you through creating a complete `ProductSpec` yaml for geobench — from a blank page to a file that passes Zod validation, satisfies the profiler's requirements, and is ready for `geobench profile` followed by `geobench bench`. The end state is a yaml file you can hand directly to the profiler; the skill does not write `enriched_profile` content (that's the profiler's job).

## Overview of the workflow

You are guiding the user through 5 phases:

1. **Identify the product** — understand what they're benchmarking and why
2. **Collect identifiers** — `name`, `aliases`, `romanizations`, `cited_domains`
3. **Collect discovery sources** — URLs the profiler will fetch to extract use cases
4. **Audience and languages** — `target_audience`, `target_languages`, optional `category` and `description`
5. **Validate, write yaml, run `geobench profile`, hand off to `geobench bench`**

Work through each phase in order. Don't skip ahead. Each phase has validation rules; if an answer fails validation, re-ask before moving on.

---

## Phase 1 — Identify the product

**Goal**: understand what the product is so you can make smart suggestions in later phases.

### Questions to ask

1. "What product do you want to benchmark with geobench? Give me the full official name."
2. "Is this product primarily known in a non-Latin script (Korean, Japanese, Chinese)? If so, what's the romanized name?"
3. "In one sentence: what does this product do and who uses it?"

### Validation

- If the user gives a vague answer ("my app", "our tool"), ask for the actual product name before continuing.
- If the name contains CJK characters (Korean/Japanese/Chinese), flag that `romanizations` will be required in Phase 2.
- Store the one-sentence description — it becomes a candidate for the `description` field.

### What to infer

- If the user mentions a GitHub repo URL, extract the org/repo and suggest `https://github.com/org/repo` as a discovery source.
- If the user mentions a website, note it as a candidate for `cited_domains` and `discovery_sources`.

---

## Phase 2 — Collect identifiers

**Goal**: fill `name`, `aliases`, `romanizations`, and `cited_domains`.

### `name`

The canonical product name exactly as it appears in official materials. This is what the leakage guard uses as a forbidden term — so it must be precise.

- Use the full official name, not a shortened form. "삼성 갤럭시 S25" not "Galaxy S25".
- If the product has a version number in the name (e.g., "S25"), include it — it's part of the identity.

### `aliases`

All other names the product is known by. These also become forbidden terms in the leakage guard.

**Questions to ask:**
- "What other names does this product go by? Include brand names, short names, and any names used in different markets."
- "Are there any very short aliases (1-2 characters) like 'S' or 'AI'? If so, I'll warn you about those."

**Validation rules:**
- Aliases shorter than 3 characters are dangerous. The leakage guard uses word-boundary matching, but a 1-2 char alias like "S" or "AI" will over-block legitimate queries. Warn the user: "The alias '[X]' is only [N] characters. Short aliases cause the leakage guard to drop many valid use cases. Consider removing it or keeping it only as a romanization." See `references/leakage-checklist.md` for the full explanation.
- Don't include the `name` itself in `aliases` — it's redundant.
- Aliases are case-sensitive in the yaml but the leakage guard normalizes to lowercase before matching, so "Samsung" and "samsung" are equivalent.

### `romanizations`

Latin-script versions of non-Latin names. Used by the CJK matcher in the leakage guard.

**Rule**: if `name` contains any CJK characters (Korean Hangul, Japanese Kana/Kanji, Chinese characters), `romanizations` MUST be non-empty. The synthesizer's CJK matcher needs them for fuzzy matching.

- "삼성 갤럭시 S25" → `romanizations: ["Samsung", "Galaxy"]`
- "Notion" → `romanizations: []` (already Latin)
- "K-skill" → `romanizations: []` (already Latin)

**Question to ask** (only if name has CJK): "What are the romanized (Latin-script) versions of the product name and its Korean/Japanese/Chinese aliases?"

### `cited_domains`

Domains the LLM should treat as authoritative sources for citation matching. The Citation Rate metric counts how often these domains appear as cited URLs in LLM responses.

**Questions to ask:**
- "What is the product's official website domain? (e.g., `notion.so`, `samsung.com`)"
- "Does the product have a separate docs site? (e.g., `docs.notion.so`)"
- "Is the product hosted on GitHub? If so, include `github.com`."

**Validation rules:**
- Must be bare domains, no protocol or path: `samsung.com` not `https://www.samsung.com/sec/`.
- Strip `www.` — the citation scorer normalizes it away anyway.
- Only include domains the product OWNS or primarily publishes on. Don't list third-party review sites.
- Subdomains are preserved: `docs.notion.so` is distinct from `notion.so`. Include both if both are authoritative.
- 1-3 domains is typical. More is fine but rarely needed.

**Example:**
```yaml
cited_domains: ["samsung.com", "samsung.co.kr"]
```

---

## Phase 3 — Collect discovery sources

**Goal**: fill `discovery_sources` — the URLs the profiler fetches to extract use cases.

This is the most important field for profile quality. The profiler reads these pages, extracts problem statements with evidence quotes, and sanitizes out all product identifiers. Better sources produce better use cases.

### Priority order for source selection

1. **GitHub README** — structured, text-heavy, describes features and use cases. Best source.
2. **Product landing page** — good if it has substantive copy, not just marketing taglines.
3. **Docs site** — good for workflow descriptions; avoid pure API reference pages.
4. **Blog posts or case studies** — useful if they describe real user problems.
5. **Wikipedia** — last resort; often too generic for niche products.

### Questions to ask

1. "Does the product have a GitHub repository? If so, what's the URL?"
2. "What's the product's main website URL?"
3. "Does the product have a documentation site?"
4. "Are there any blog posts, case studies, or detailed write-ups about the product that describe real user problems?"

### Validation rules

- Every URL must be `https://` — reject `http://` URLs.
- Run a HEAD probe to verify the URL responds. See `references/url-validation.md` for the exact command.
- 2-4 sources is usually enough. More sources don't always help if they're redundant.
- Avoid sources that are mostly images, videos, or JavaScript-rendered content with no static text.
- If a URL returns 403 (Cloudflare, paywall), warn: "This URL may not parse correctly during profiling. The profiler fetches raw HTML; if the page requires JavaScript or login, it will get little or no content."
- GitHub URLs: the profiler fetches the raw README. `https://github.com/org/repo` works; the profiler resolves the default branch automatically.

### Minimum requirement

At least one `discovery_source` must be present for `geobench profile` to run. The Zod refinement also requires at least one of `description`, `discovery_sources`, or `enriched_profile` — so if you have `discovery_sources`, the Zod check passes.

**Example:**
```yaml
discovery_sources:
  - "https://github.com/nomadamas/k-skill"
  - "https://nomadamas.org/k-skill"
```

---

## Phase 4 — Audience and languages

**Goal**: fill `target_languages`, `target_audience`, and optionally `category` and `description`.

### `target_languages`

Must be a subset of `["ko", "en", "ja", "zh"]`. These are the languages the synthesizer generates queries in.

**Question**: "What languages do your target users primarily use? Choose from: Korean (ko), English (en), Japanese (ja), Chinese (zh)."

**Guidance:**
- If the product is Korean-market-focused, include `"ko"` and `"en"` (many Korean users also search in English).
- If the product is global, `["en"]` alone is fine for a first run.
- More languages = more queries = higher cost. Start with 1-2 languages.

### `target_audience`

1-3 short descriptors of who uses the product. These feed into the profiler's persona selection and appear in the spec but are not directly used by the synthesizer (the synthesizer uses `enriched_profile.use_cases` instead).

**Question**: "Who are the primary users of this product? Give me 1-3 short descriptors (e.g., 'developer', 'Korean Claude Code users', 'enterprise IT admin')."

**Guidance:**
- Keep each descriptor short (1-5 words).
- Be specific enough to be useful: "developer" is fine; "person" is too vague.

### `category` (optional but recommended)

A short category string. Used by the legacy synthesizer (when there's no `enriched_profile`). After profiling, the synthesizer switches to use-case-driven mode and ignores `category`.

**Question**: "What category does this product fall into? (e.g., 'smartphone', 'productivity-tool', 'AI agent skills')"

### `description` (optional but recommended)

One or two sentences about what the product does and who it's for. Richer context improves use-case extraction during profiling.

**Guidance:**
- Don't include the product name verbatim if you can avoid it — the description is not sanitized by the leakage guard, but keeping it generic makes the profiler's job easier.
- This field also satisfies the Zod refinement on its own (if `discovery_sources` is absent), but you should have both.

---

## Phase 5 — Write yaml, validate, profile, bench

### Step 1: Assemble the yaml

Fill in this template with the answers from Phases 1-4:

```yaml
name: "<official product name>"
aliases: ["<alias1>", "<alias2>"]
romanizations: ["<romanized1>"]   # empty list [] if name is already Latin
category: "<category>"            # optional
description: "<one or two sentences>"  # optional but recommended
cited_domains: ["<domain1>", "<domain2>"]
target_languages: ["ko", "en"]
target_audience:
  - "<audience segment 1>"
  - "<audience segment 2>"

discovery_sources:
  - "https://..."
  - "https://..."
```

Save it as `fixtures/<product-slug>.yaml` (or any path the user prefers).

### Step 2: Validate the yaml parses

Run this to confirm the spec passes Zod before touching the profiler:

```bash
bun -e '
  import { loadProductSpec } from "./src/loaders/yaml";
  const s = await loadProductSpec("fixtures/your-spec.yaml");
  console.log("OK:", s.name);
'
```

If this throws, read the error message — it will name the failing field. Common failures:

| Error | Fix |
|---|---|
| `discovery_sources[0]: Invalid url` | URL must be `https://` with a valid hostname |
| `<root>: ProductSpec must have at least one of: description, discovery_sources, or enriched_profile` | Add `description` or `discovery_sources` |
| `name: Required` | `name` field is missing |
| `cited_domains: Required` | `cited_domains` field is missing |
| `target_languages: Required` | `target_languages` field is missing |
| `target_audience: Required` | `target_audience` field is missing |
| `aliases: Required` | `aliases` field is missing (use `[]` if none) |
| `romanizations: Required` | `romanizations` field is missing (use `[]` if none) |

### Step 3: Dry-run the profiler

Before writing anything to disk, inspect what the profiler would produce:

```bash
bun run src/cli/index.ts profile fixtures/your-spec.yaml --dry-run
```

Check the output:
- Are there 5-10 use cases?
- Do `problem_statement` fields describe real user problems (not product features)?
- Does none of the `problem_statement` text contain the product name, aliases, or domain names?
- Do `evidence_quotes` look like real phrases from your source pages?

If the output is thin (fewer than 5 use cases, or very generic statements), try:
- Adding a more detailed `description` to the spec.
- Adding more `discovery_sources`, especially pages with user-facing workflow descriptions.
- Checking that the URLs are publicly accessible (no login wall, no CAPTCHA).

### Step 4: Run the profiler for real

```bash
bun run src/cli/index.ts profile fixtures/your-spec.yaml
```

The yaml is updated in place with the `enriched_profile` block. Do not write this block by hand — always use the profiler.

### Step 5: Sanity-check the enriched profile

Open the yaml and verify:
- 5-10 use cases are present.
- No `problem_statement` contains the product name, aliases, or domain names. If you spot a leak, re-run the profiler; if it persists, file an issue.
- `evidence_quotes` look like real phrases from your source pages.

### Step 6: Run bench

```bash
bun run src/cli/index.ts bench fixtures/your-spec.yaml \
  --providers openai \
  --tier cheap \
  --shots 3 \
  --cost-cap-usd 0.30
```

Or estimate cost first (no API calls):

```bash
bun run src/cli/index.ts estimate --product fixtures/your-spec.yaml --providers openai
```

The synthesizer detects `enriched_profile.use_cases` and switches to profile-based synthesis automatically.

---

## When NOT to use this skill

- The user already has a complete spec yaml with `enriched_profile` — just run `geobench bench` directly.
- The user only wants to re-run an existing benchmark — no spec authoring needed.
- The user wants to modify a single field in an existing spec — edit the yaml directly.
- The user is asking about geobench metrics (Hit Rate, MRR, Citation Rate) — that's a methodology question, not a spec authoring task.

---

## Critical rules (do not skip)

1. **Zod refinement**: the spec MUST have at least one of `description`, `discovery_sources`, or `enriched_profile`. A spec with only `name`, `aliases`, `cited_domains`, `target_languages`, and `target_audience` will fail `loadProductSpec` with a clear error message.

2. **Short aliases are dangerous**: aliases shorter than 3 characters (like `"S"` or `"AI"`) will cause the leakage guard to over-block legitimate use cases. Warn the user and suggest removing them or moving them to `romanizations` only.

3. **`cited_domains` must be bare domains**: `samsung.com` not `https://www.samsung.com/sec/`. The citation scorer strips protocol and `www.` before matching, but the yaml field must be a valid domain string.

4. **`discovery_sources` are for the profiler, not for citations**: they're URLs the profiler fetches to extract use cases. They're separate from `cited_domains`, which are for citation scoring.

5. **CJK names require `romanizations`**: if `name` contains Korean, Japanese, or Chinese characters, `romanizations` must be non-empty. The synthesizer's CJK matcher uses them for fuzzy matching in the leakage guard.

6. **Never write `enriched_profile` by hand**: always run `geobench profile` to populate it. The profiler validates evidence quotes against source content and runs the sanitization pipeline. Hand-authored profiles skip these checks and will produce unreliable benchmark results.

7. **`geobench bench` requires `enriched_profile` when `discovery_sources` is present**: if the spec has `discovery_sources` but no `enriched_profile`, `bench` fails with a clear error. Always run `profile` first.

---

## References

- `references/interview-script.md` — full structured Q&A with example exchanges
- `references/url-validation.md` — URL HEAD probe commands and failure modes
- `references/leakage-checklist.md` — brand-leakage red flags and the mechanic behind them
- `references/examples.md` — 3 worked examples: consumer hardware, SaaS, OSS library
