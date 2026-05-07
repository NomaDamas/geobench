# Profile Workflow Runbook

End-to-end manual walkthrough for profiling a product spec and running a use-case-driven benchmark.

## Context

`geobench profile` fetches your product's public pages, extracts use cases with evidence quotes, sanitizes out all identifying information, and writes an `enriched_profile` block back to your spec yaml. `geobench bench` then uses those use cases as the synthesizer's primary axis instead of `category`.

For the full methodology behind synthesis modes and the leakage guard, see [docs/methodology.md — Part C](../methodology.md#part-c--query-synthesis). For a shorter overview, see the [README profiling section](../../README.md#profiling-unknown-products).

## Prerequisites

- `OPENAI_API_KEY` set in the environment (the profiler uses `gpt-4o` by default).
- `bun` installed.
- Repo cloned at `/Users/jeffrey/Projects-dev/jax`.
- Optional: `GITHUB_TOKEN` set if any `discovery_sources` point to GitHub (avoids rate limits on unauthenticated requests).

---

## Step 1 — Author a spec yaml with `discovery_sources`

Start from `fixtures/sample-profiled.yaml` as a reference. The minimum required fields for profiling are:

```yaml
name: "Your Product Name"
aliases: ["Alias1", "Alias2"]
romanizations: ["RomanizedAlias"]
category: "your-category"
description: "One or two sentences about what the product does and who it's for. Richer context improves use-case extraction."
cited_domains: ["yourproduct.com", "github.com/your-org"]
target_languages: ["en", "ko"]
target_audience:
  - "primary user segment"

discovery_sources:
  - "https://github.com/your-org/your-repo"
  - "https://yourproduct.com"
  - "https://docs.yourproduct.com"
```

**Tips for good discovery sources:**

- GitHub README pages work well — they tend to have structured feature descriptions and real usage examples.
- Landing pages work if they have substantive copy (not just marketing taglines).
- Docs pages work if they describe user workflows, not just API reference.
- Avoid sources that are mostly images, videos, or JavaScript-rendered content with no static text.
- 2–4 sources is usually enough. More sources don't always help if they're redundant.

Save the file as `fixtures/your-spec.yaml`.

---

## Step 2 — Dry-run to inspect the proposed profile

Before writing anything to disk, run with `--dry-run` to see what the profiler would produce:

```bash
bun run src/cli/index.ts profile fixtures/your-spec.yaml --dry-run
```

This fetches all `discovery_sources`, runs the extraction and sanitization pipeline, and prints the proposed `enriched_profile` to stdout without modifying the yaml file.

Check:
- Are there 5–10 use cases?
- Do the `problem_statement` fields describe real user problems (not product features)?
- Do none of the `problem_statement` fields contain the product name, aliases, or domain names?
- Do the `evidence_quotes` look like real phrases from your source pages?
- Does the `value_proposition` capture the product's core purpose?

If the output looks thin (fewer than 5 use cases, or very generic problem statements), try:
- Adding a more detailed `description` to the spec.
- Adding more `discovery_sources`, especially pages with user-facing workflow descriptions.
- Checking that the URLs are publicly accessible (no login wall, no CAPTCHA).

---

## Step 3 — Run the profiler for real

Once the dry-run output looks good:

```bash
bun run src/cli/index.ts profile fixtures/your-spec.yaml
```

The yaml file is updated in place. The profiler adds the `enriched_profile` block after the existing fields. If an `enriched_profile` block already exists, it's overwritten.

Expected output:

```
Fetching discovery sources...
  ✓ https://github.com/your-org/your-repo (12,340 chars)
  ✓ https://yourproduct.com (4,210 chars)
Extracting use cases...
Sanitizing (leakage guard)...
  dropped 1 use case (contained forbidden term)
Evidence validation...
  7 use cases passed, 0 dropped
Writing enriched_profile to fixtures/your-spec.yaml
Done. 7 use cases written.
```

---

## Step 4 — Inspect the `enriched_profile` block

Open `fixtures/your-spec.yaml` and review the new block:

```yaml
enriched_profile:
  generated_at: "2026-05-07T10:00:00Z"
  profiler_model: "gpt-4o"
  source_content_hashes:
    - "abc123..."
    - "def456..."
  value_proposition: "..."
  use_cases:
    - problem_statement: "..."
      audience: "..."
      evidence_quotes:
        - "..."
      confidence: 0.9
      language: "en"
    ...
  target_audience:
    - segment: "..."
      pains:
        - "..."
```

Verify:

- **5–10 use cases?** Fewer than 5 means the profiler would have failed; if you see fewer, something went wrong.
- **Each `problem_statement` is anonymized?** Read each one. None should contain the product name, aliases, or domain names. If you spot a leak, re-run the profiler — if it persists, file an issue.
- **Evidence quotes look real?** They should be short phrases that plausibly appear in your source pages, not generic filler.
- **`target_audience` captures the right segments?** This feeds into persona selection during synthesis.

---

## Step 5 — Run bench

```bash
bun run src/cli/index.ts bench fixtures/your-spec.yaml --providers openai --tier cheap
```

Or with multiple providers:

```bash
bun run src/cli/index.ts bench fixtures/your-spec.yaml \
  --providers openai,anthropic \
  --tier cheap \
  --shots 10
```

The synthesizer detects `enriched_profile.use_cases` and switches to profile-based synthesis. Queries are generated from use-case scenarios, not from `category`.

---

## Step 6 — Inspect run results

```bash
bun run src/cli/index.ts dash
```

Visit `http://localhost:5173` and open the new run. Check:

- **Query shapes**: the queries should read like real user searches tied to specific problems, not generic category searches. Compare to what you'd expect from `category`-only synthesis.
- **Hit Rate and MRR**: these are your primary GEO metrics. A low hit rate on use-case-driven queries is more meaningful signal than a high hit rate on generic category queries.
- **`answer_intent` distribution**: a healthy run has a mix of `recommendation` and `comparison` intents. A run dominated by `neutral_info` may mean the queries are too broad.

---

## Troubleshooting

| Symptom | Likely cause | Fix |
|---|---|---|
| `Error: only N valid use_cases after sanitization` | Profile too generic, or too many use cases contained the product name | Strengthen `description`, add more `discovery_sources`, or check if URLs were actually fetched |
| `Error: all discovery_sources failed to fetch` | URLs unreachable, login-walled, or rate-limited | Check URL validity in a browser; for GitHub, set `GITHUB_TOKEN` env var |
| `Error: spec has discovery_sources but no enriched_profile` | Ran `bench` before `profile` | Run `geobench profile fixtures/your-spec.yaml` first |
| Profile mentions product name in `problem_statement` | Bug in profiler sanitizer | Re-run; if persistent, file an issue with the offending use case |
| Synthesizer queries still look generic | `enriched_profile.use_cases` is empty or missing | Open the yaml and confirm the `use_cases` array has entries; re-run profiler if not |
| GitHub sources return 403 | Unauthenticated rate limit hit | Set `GITHUB_TOKEN=your_token` in the environment before running |
| Dry-run shows 0 use cases | Source pages have no extractable text (JS-rendered, image-heavy) | Replace with text-heavy pages (README, docs, blog posts) |

---

## Re-profiling when sources change

The profiler does not auto-detect source drift. When your product's documentation changes significantly, re-run manually:

```bash
bun run src/cli/index.ts profile fixtures/your-spec.yaml
```

The `enriched_profile` block is overwritten in place. The `generated_at` timestamp and `source_content_hashes` update. Existing benchmark runs are unaffected — their queries are stored in the run, not re-synthesized on read.

Track the spec yaml in version control to audit profile changes over time.
