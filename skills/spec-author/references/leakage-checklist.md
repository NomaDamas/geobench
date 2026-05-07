# Brand Leakage Checklist

The leakage guard is the mechanism that prevents the synthesizer LLM from seeing the product's identity. If the guard is misconfigured — because the spec has wrong aliases, too-short aliases, or missing romanizations — you'll get either over-blocking (too many use cases dropped) or under-blocking (product identity leaks into queries, biasing benchmark results).

This checklist covers what the spec must NOT do, and why each rule exists.

---

## The leakage mechanic (why this matters)

The synthesizer generates benchmark queries from use-case scenarios. For the benchmark to be meaningful, those queries must be brand-agnostic — they should reflect what a real user would type when they have a problem, not when they already know the product name.

To enforce this, the profiler runs a four-stage sanitization pipeline on every use case before it reaches the synthesizer:

**Stage 1 — Build the forbidden term set** from:
- `name`
- all entries in `aliases`
- all entries in `romanizations`
- all entries in `cited_domains` (both the full domain and the label portion, e.g. `"github.com"` and `"github"`)

**Stage 2 — Normalize** both the forbidden terms and the candidate text: NFC then NFKC Unicode normalization, lowercase, compact whitespace.

**Stage 3 — Detect** using five matching strategies per forbidden term:
1. Literal substring match
2. Word-boundary match
3. CJK character match (for Korean/Japanese/Chinese terms)
4. Compact match (remove all whitespace from both term and text)
5. Spaced-form match (insert a space between every character of the term)

**Stage 4 — Reject** any use case whose `problem_statement` or `evidence_quotes` contain a forbidden term. No substitution — the item is dropped entirely.

If fewer than 5 use cases survive, the profiler fails loudly.

---

## Checklist: what the spec must NOT do

### 1. Don't put the product name verbatim in `description` if it's the only content

The `description` field is not sanitized by the leakage guard — it's used by the profiler as context for extraction, not passed to the synthesizer. But if `description` is just the product name repeated ("Samsung Galaxy S25 is Samsung's flagship phone"), it adds no useful context. Write a description that explains what the product does and who uses it, without just repeating the name.

**Bad:**
```yaml
description: "Samsung Galaxy S25 is Samsung's latest Galaxy phone"
```

**Good:**
```yaml
description: "Samsung's flagship Android smartphone for 2025, targeting consumers and tech enthusiasts who want premium camera and AI features"
```

---

### 2. Don't add aliases shorter than 3 characters

Short aliases become forbidden terms. A 1-2 character alias like `"S"` or `"AI"` will match almost any use case containing that letter or word, causing the guard to drop most use cases.

**Bad:**
```yaml
aliases: ["S", "Samsung", "Galaxy"]
```

The alias `"S"` will match any use case containing the word "solution", "system", "search", "software", etc. — basically everything.

**Borderline (3 chars):**
```yaml
aliases: ["S25", "Samsung", "Galaxy"]
```

`"S25"` is 3 characters and specific enough to be safe. But `"S"` alone is not.

**Rule of thumb:** If the alias could plausibly appear in a sentence that has nothing to do with the product, it's too short or too generic.

**What to do instead:** If the product is commonly called by a short name, include it in `romanizations` rather than `aliases`. Romanizations are used by the CJK matcher specifically for Korean/Japanese/Chinese text, not for general substring matching.

---

### 3. Don't list aliases that are common English words

Aliases like `"AI"`, `"Pro"`, `"One"`, `"Go"`, `"Max"` are too generic. They'll match legitimate use cases and cause over-blocking.

**Bad:**
```yaml
aliases: ["AI", "Pro", "Samsung"]
```

**Good:**
```yaml
aliases: ["Samsung", "Galaxy"]
```

If the product is genuinely known by a generic word (e.g., a product literally called "Pro"), include it but expect some use cases to be dropped. There's no way around this — the guard is conservative by design.

---

### 4. `cited_domains` must be domains the product owns

The label portion of each domain (e.g., `"github"` from `"github.com"`) becomes a forbidden term. If you list `"github.com"` as a cited domain, the word "github" will be blocked in all use cases.

This is intentional for the product's own domains — you don't want use cases mentioning the product's own site. But if you list a third-party domain like `"techcrunch.com"`, the word "techcrunch" becomes forbidden, which is harmless but wasteful.

More importantly: don't list domains that are so generic that their label portion would over-block. `"google.com"` → label `"google"` → blocks any use case mentioning Google. That's probably fine if Google is your product, but not if you're benchmarking something else and just listed Google as a reference.

**Rule:** Only list domains the product team controls or primarily publishes on.

---

### 5. `discovery_sources` must be about the product

Discovery sources are fetched by the profiler to extract use cases. If you list a URL that's about something else (a competitor's blog, a generic tutorial), the profiler will extract use cases about that other thing, not your product.

**Bad:**
```yaml
discovery_sources:
  - "https://techcrunch.com/2024/01/01/best-smartphones-2024/"
```

This is an article that mentions many products. The profiler will extract use cases about smartphones in general, not specifically about your product.

**Good:**
```yaml
discovery_sources:
  - "https://github.com/your-org/your-product"
  - "https://yourproduct.com"
```

Wikipedia is acceptable as a last resort for well-known products, but it tends to produce generic use cases.

---

### 6. Don't include romanizations that are common English words

Romanizations are used by the CJK matcher. If you romanize a Korean product name as a common English word, that word becomes a forbidden term.

**Example:** If a product is called "빛" (light in Korean) and you romanize it as `"Light"`, the word "light" becomes forbidden. Any use case mentioning "lightweight", "light theme", "light mode", etc. will be dropped.

**Rule:** Use the actual romanized pronunciation, not a translation. "빛" → `"Bit"` (pronunciation), not `"Light"` (translation).

---

## Red flags to check before running the profiler

Run through this list after assembling the spec:

- [ ] No alias is shorter than 3 characters
- [ ] No alias is a common English word (AI, Pro, One, Go, Max, etc.)
- [ ] `cited_domains` contains only domains the product owns
- [ ] `discovery_sources` are all pages specifically about this product
- [ ] `romanizations` use pronunciation, not translation
- [ ] `description` adds context beyond just repeating the product name
- [ ] If `name` contains CJK characters, `romanizations` is non-empty

---

## What happens when leakage is detected

The profiler drops the contaminated use case entirely. It does not substitute `[PRODUCT]` or similar — it just removes the item.

If too many use cases are dropped (fewer than 5 survive), the profiler fails:

```
Error: only N valid use_cases after sanitization (minimum 5).
Strengthen description, add more discovery_sources, or check URL fetch results.
```

This usually means one of:
- The discovery sources have too much product-name repetition (common on landing pages that repeat the brand name constantly)
- The aliases are too broad and are matching legitimate use cases
- The source pages have little useful content (JS-rendered, image-heavy)

**Fix options:**
1. Remove overly broad aliases
2. Add more discovery sources with richer content (GitHub README, docs)
3. Add a more detailed `description` to give the profiler more context
4. Check that the discovery source URLs are actually fetching content (see `references/url-validation.md`)

---

## The five matching strategies in detail

Understanding these helps you predict what will be blocked.

| Strategy | What it does | Example |
|---|---|---|
| Literal substring | Exact match after normalization | `"samsung"` matches `"samsung galaxy"` |
| Word-boundary | Term surrounded by non-word chars or string edges | `"galaxy"` matches `"galaxy s25"` but not `"galaxyphone"` |
| CJK character | Any contiguous CJK substring containing the term | `"갤럭시"` matches `"갤럭시 S25"` |
| Compact | Remove all whitespace from both, then substring | `"galaxy s"` matches `"galaxys"` |
| Spaced-form | Insert space between every char of term, then substring | `"galaxy"` matches `"g a l a x y"` |

The compact and spaced-form strategies catch obfuscation attempts. They're conservative — they may occasionally block legitimate use cases that happen to contain the same character sequence with different spacing.
