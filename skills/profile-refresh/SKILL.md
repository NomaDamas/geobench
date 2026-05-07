---
name: profile-refresh
description: >-
  Check whether a geobench product spec's enriched_profile is stale by
  comparing stored source_content_hashes against freshly fetched content.
  Use when the user says "check if geobench profile is stale", "refresh
  enriched_profile", "프로필 새로고침", "discovery sources changed",
  "profile drift", "is my profile out of date", "프로필 업데이트해줘",
  or "refresh my product profile". Fetches each discovery_sources URL,
  computes a content hash, compares to enriched_profile.source_content_hashes,
  reports per-URL drift, and runs geobench profile if the user confirms.
  Triggers on the keywords: profile stale, profile drift, source_content_hashes,
  discovery_sources changed, enriched_profile refresh, geobench profile refresh.
---

# Geobench Profile Refresh

This skill checks whether a spec's `enriched_profile` is still accurate by
re-fetching each `discovery_sources` URL and comparing content hashes to the
stored `source_content_hashes`. If any source has changed, it recommends
re-running `geobench profile`.

## When to use

Use this skill when:

- The user has a spec that already has `enriched_profile` **and** `discovery_sources`.
- They want to know whether the README, landing page, or docs they profiled from
  have changed since the last profile run.
- They're about to run `geobench bench` and want to confirm the profile is still
  representative of the current product.

Don't use this skill if the spec has no `enriched_profile` yet — run
`geobench profile` directly instead (see the `spec-author` skill).

---

## Phase 1 — Load the spec and read stored hashes

Ask the user for the path to their spec yaml if they haven't provided it.

Then load it and extract:

```
enriched_profile.generated_at       → when the profile was last generated
enriched_profile.source_content_hashes  → list of SHA-256 hex strings, one per source
discovery_sources                   → list of URLs that were fetched
```

If `enriched_profile` is missing, tell the user: "This spec hasn't been profiled
yet. Run `bun run src/cli/index.ts profile <spec>` first."

If `source_content_hashes` is empty or absent, tell the user: "The stored profile
has no content hashes (it may have been hand-authored). Re-run `geobench profile`
to generate a verifiable profile."

---

## Phase 2 — Drift detection procedure

Run the hash-check script from `references/hash-check.md`. It fetches each URL
in `discovery_sources`, computes a fresh SHA-256 hash of the extracted text, and
compares to the stored list.

```bash
bun -e '
  import { loadProductSpec } from "./src/loaders/yaml";
  import { fetchSourceContent } from "./src/profiling/url-fetch";
  const spec = await loadProductSpec(process.argv[1]);
  const stored = spec.enriched_profile?.source_content_hashes ?? [];
  const fresh = await Promise.all((spec.discovery_sources ?? []).map(u => fetchSourceContent(u)));
  for (const r of fresh) {
    if (!r.ok) { console.log("FAIL", r.url, r.error); continue; }
    const known = stored.includes(r.contentHash);
    console.log(known ? "UNCHANGED" : "CHANGED", r.url, r.contentHash.slice(0,8));
  }
' path/to/spec.yaml
```

Note: with `bun -e`, the spec path lands at `process.argv[1]` (not `[2]`).

See `references/hash-check.md` for the full annotated version and interpretation guide.

### Per-URL status labels

| Label | Meaning |
|---|---|
| `UNCHANGED` | Hash matches a stored hash. Source content is the same. |
| `CHANGED` | Hash is not in the stored list. Content has drifted. |
| `FAIL` | Fetch failed (network error, 4xx/5xx, empty content). Cannot verify. |

Note: the comparison is **set-based** — a stored hash matches if it appears
anywhere in `source_content_hashes`, regardless of position. This handles cases
where sources were reordered between profile runs.

---

## Phase 3 — Inspect what changed

For any `CHANGED` source, show the user:

1. The URL that changed.
2. The first 80 characters of the newly fetched text (to give a sense of what
   the page looks like now).
3. The `generated_at` timestamp from the stored profile, and how many days ago
   that was (compute from today's date).

Example output:

```
CHANGED  https://github.com/nomadamas/k-skill  (hash: a1b2c3d4)
  Preview: "# K-skill A collection of Korean real-life skills for AI coding ag..."
  Profile was generated 2026-04-01T10:00:00Z (37 days ago)
```

This helps the user judge whether the change is meaningful (a major README
rewrite) or trivial (a badge update or whitespace change).

---

## Phase 4 — Report and decide

After checking all sources, report one of three outcomes:

### All hashes match

```
Profile is current.
Generated: 2026-04-01T10:00:00Z (37 days ago)
All 2 of 2 sources are unchanged. No re-profile needed.
```

### Some hashes differ

```
Drift detected: 1 of 2 sources have changed.
  CHANGED  https://github.com/nomadamas/k-skill

The enriched_profile was generated 37 days ago and may no longer reflect
the current product. Recommend re-running: geobench profile <spec>
```

Ask: "Would you like me to re-run the profiler now?"

### Fetch failed for one or more sources

```
Could not verify: https://nomadamas.org/k-skill
  Error: HTTP 403

The remaining 1 of 2 sources are UNCHANGED.
Cannot confirm whether the full profile is current.
```

If all sources failed to fetch, say: "All source fetches failed. Check your
network connection and whether the URLs are still publicly accessible."

---

## Phase 5 — If the user wants to refresh

### Step 1: Dry-run first

Always show the user what the new profile would look like before writing it:

```bash
bun run src/cli/index.ts profile <spec> --dry-run
```

The dry-run prints the proposed `enriched_profile` block to stdout without
modifying the yaml. Show the user:

- How many `use_cases` were extracted (target: 5-10).
- Whether `value_proposition` changed from the stored version.
- Whether any `problem_statement` fields look substantially different.

Ask: "The dry-run produced N use cases. Does this look right? Confirm to write
the updated profile to the yaml."

### Step 2: Real run

After confirmation:

```bash
bun run src/cli/index.ts profile <spec>
```

This overwrites `enriched_profile` in the yaml in place. The new
`source_content_hashes` will reflect the freshly fetched content.

You can also specify a different model:

```bash
bun run src/cli/index.ts profile <spec> --model gpt-4o-mini
```

Default model is `gpt-4o`. Use `gpt-4o-mini` for a cheaper run when the
sources are short and well-structured.

### Step 3: Verify the new profile

After the real run, confirm:

- `enriched_profile.generated_at` is updated to today.
- `source_content_hashes` now has fresh hashes (run the hash-check script
  again — all sources should show `UNCHANGED`).
- 5-10 use cases are present.
- No `problem_statement` contains the product name, aliases, or domain names.

---

## Phase 6 — Post-refresh warning

After a successful profile refresh, always tell the user:

> **Note**: any `geobench bench` results produced with the old profile used
> different use-case semantics. If you want apples-to-apples comparisons,
> re-run `geobench bench` with the updated spec. Old bench results are still
> valid for their own snapshot in time, but should not be compared directly
> to new bench results.

---

## Critical rules

1. **Never write `enriched_profile` by hand**: always use `geobench profile`.
   The profiler validates evidence quotes against source content and runs the
   sanitization pipeline. Hand-authored profiles skip these checks.

2. **Hash comparison is set-based, not positional**: a source is `UNCHANGED`
   if its hash appears anywhere in `source_content_hashes`. Don't assume
   index alignment between `discovery_sources` and `source_content_hashes`.

3. **`FAIL` is not the same as `CHANGED`**: a fetch failure means you can't
   verify the source, not that it has changed. Don't recommend re-profiling
   solely because of fetch failures — the source may be temporarily down.

4. **Dry-run before real run**: always show the proposed profile first. The
   profiler makes LLM calls (default: gpt-4o) and costs money. Confirm the
   output looks reasonable before writing.

5. **Old bench results are not comparable to new ones**: re-profiling changes
   the use-case semantics that the synthesizer uses. Always warn the user
   before they compare bench runs across a profile boundary.

---

## References

- `references/hash-check.md` — annotated bun script to compute and compare
  content hashes, plus interpretation guide
