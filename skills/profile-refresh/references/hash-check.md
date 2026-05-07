# Hash Check — Drift Detection Script

Run this script to compare freshly fetched content hashes against the hashes
stored in `enriched_profile.source_content_hashes`. Copy the block below and
paste it directly into your terminal from the repo root.

## The script

```bash
bun -e '
  import { loadProductSpec } from "./src/loaders/yaml";
  import { fetchSourceContent } from "./src/profiling/url-fetch";

  // With `bun -e`, the trailing argument lands at process.argv[1] (not [2]).
  const specPath = process.argv[1];
  if (!specPath) {
    console.error("Usage: bun -e \"...\" path/to/spec.yaml");
    process.exit(1);
  }

  const spec = await loadProductSpec(specPath);
  const stored = spec.enriched_profile?.source_content_hashes ?? [];
  const sources = spec.discovery_sources ?? [];

  if (sources.length === 0) {
    console.log("No discovery_sources in spec. Nothing to check.");
    process.exit(0);
  }

  if (stored.length === 0) {
    console.log("No source_content_hashes stored. Profile may be hand-authored.");
    console.log("Re-run: bun run src/cli/index.ts profile", specPath);
    process.exit(0);
  }

  console.log("Stored hashes:", stored.length);
  console.log("Sources to check:", sources.length);
  console.log("---");

  const results = await Promise.all(sources.map(u => fetchSourceContent(u)));

  let changed = 0;
  let failed = 0;

  for (const r of results) {
    if (!r.ok) {
      console.log("FAIL    ", r.url);
      console.log("         error:", r.error);
      failed++;
      continue;
    }
    const known = stored.includes(r.contentHash);
    const tag = known ? "UNCHANGED" : "CHANGED  ";
    console.log(tag, r.url, r.contentHash.slice(0, 8));
    if (!known) {
      console.log("         preview:", r.text.slice(0, 80).replace(/\n/g, " "));
      changed++;
    }
  }

  console.log("---");
  console.log(`Result: ${changed} changed, ${failed} failed, ${results.length - changed - failed} unchanged`);
  if (changed > 0) {
    console.log("Recommend: bun run src/cli/index.ts profile --dry-run", specPath);
  }
' path/to/spec.yaml
```

Replace `path/to/spec.yaml` with your actual spec path, for example:

```bash
# Against the sample fixture (stored hashes are placeholders, so all show CHANGED)
bun -e '...' fixtures/sample-profiled.yaml
```

---

## Quick one-liner (minimal output)

If you just want the UNCHANGED / CHANGED / FAIL lines without the summary:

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

---

## Interpreting the output

| Output line | What it means | Action |
|---|---|---|
| `UNCHANGED url hash8` | Fresh hash matches a stored hash. Source content is the same as when the profile was generated. | No action needed. |
| `CHANGED url hash8` | Fresh hash is not in `source_content_hashes`. The page content has drifted. | Consider re-running `geobench profile`. |
| `FAIL url error` | Fetch failed (network error, HTTP 4xx/5xx, or empty content extracted). Cannot verify. | Check the URL manually. Don't assume it changed. |

### Notes on hash semantics

- Hashes are SHA-256 of the **extracted text**, not the raw HTML. The profiler
  strips scripts, styles, nav, footer, and header before hashing. Minor HTML
  changes that don't affect visible text won't change the hash.
- GitHub URLs are hashed from the raw README content (not the rendered HTML page).
- Comparison is **set-based**: a source is `UNCHANGED` if its hash appears
  anywhere in `source_content_hashes`, regardless of order.
- The fixture `fixtures/sample-profiled.yaml` uses placeholder hashes
  (`abc123def456hashplaceholder1`, etc.), so all sources will show `CHANGED`
  when you run this script against it. That's expected — the script itself
  runs without errors.

### When to re-profile

Re-run `geobench profile` when:

- One or more sources show `CHANGED`.
- The profile is more than ~30 days old and the product is actively developed.
- You've added new `discovery_sources` to the spec.

Don't re-profile just because of `FAIL` lines — the source may be temporarily
down. Verify the URL is accessible first.
