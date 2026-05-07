# Interview Script

The structured Q&A the agent runs when authoring a geobench spec. Work through each phase in order. Each question has validation rules and backtrack conditions.

---

## Phase 1 — Identify the product

### Q1.1 — Product name

**Ask:** "What product do you want to benchmark with geobench? Give me the full official name."

**Acceptable answers:**
- Any non-empty string: "삼성 갤럭시 S25", "Notion", "K-skill", "Acme SaaS v2"

**Validation:**
- Reject empty or vague answers ("my app", "our tool", "it"). Re-ask: "I need the actual product name to set up the spec correctly. What's the full official name?"
- If the name contains CJK characters, note internally that `romanizations` will be required in Phase 2.

**Auto-fill suggestions:**
- If the user pastes a GitHub URL like `https://github.com/org/repo`, extract `repo` as a candidate name and ask: "Is the product name '[repo]', or does it have a different official name?"

---

### Q1.2 — One-sentence description

**Ask:** "In one sentence: what does this product do and who uses it?"

**Acceptable answers:**
- Any sentence that describes the product's purpose and audience.

**Validation:**
- If the answer is just a category ("it's a smartphone"), ask for more: "Can you add who uses it and what problem it solves?"

**Store:** This becomes a candidate for the `description` field.

---

### Q1.3 — Known URLs (optional, but ask)

**Ask:** "Do you have a GitHub repo URL, website, or docs URL for this product? Paste any you have."

**Acceptable answers:**
- One or more URLs, or "no" / "not yet"

**Auto-fill suggestions:**
- For each URL, note whether it's a GitHub repo, landing page, or docs site.
- Extract domain from each URL as a candidate for `cited_domains`.

---

## Phase 2 — Collect identifiers

### Q2.1 — Aliases

**Ask:** "What other names does this product go by? Include brand names, short names, and names used in different markets. List them separated by commas."

**Acceptable answers:**
- Comma-separated list: "Samsung, Galaxy, 갤럭시, 삼성"
- "None" or empty (valid — use `aliases: []`)

**Validation:**
- For each alias shorter than 3 characters, warn: "The alias '[X]' is only [N] character(s). Short aliases cause the leakage guard to drop many valid use cases because they match too broadly. I recommend removing it unless it's truly essential. See references/leakage-checklist.md for details."
- Don't include the `name` itself in aliases.

**Backtrack:** If the user insists on keeping a short alias, accept it but add a comment in the yaml: `# WARNING: short alias — may over-block leakage guard`.

---

### Q2.2 — Romanizations (only ask if name has CJK characters)

**Ask:** "What are the romanized (Latin-script) versions of the product name and its Korean/Japanese/Chinese aliases? These are needed for the leakage guard's CJK matcher."

**Acceptable answers:**
- Comma-separated list: "Samsung, Galaxy"
- "None" (only valid if name is already Latin — but you shouldn't be asking this question then)

**Validation:**
- If `name` contains CJK characters and the user says "none", explain: "The leakage guard uses romanizations to detect product identity in Korean/Japanese/Chinese text. Without them, the guard may miss leakage in CJK-language use cases. Please provide at least one romanized form."
- Romanizations should be Latin-script only.

**Skip this question** if `name` is already entirely Latin-script.

---

### Q2.3 — Cited domains

**Ask:** "What domains should be treated as authoritative sources for this product? These are used to measure Citation Rate — how often LLMs cite your product's own pages. Give me bare domains like `notion.so`, not full URLs."

**Acceptable answers:**
- Comma-separated domains: "samsung.com, samsung.co.kr"
- Single domain: "notion.so"

**Validation:**
- Reject full URLs: if the user gives `https://www.samsung.com/sec/`, strip to `samsung.com` and confirm: "I'll use `samsung.com` — is that right?"
- Strip `www.` prefix.
- Only include domains the product owns or primarily publishes on. If the user lists a third-party review site, ask: "Is [domain] a site the product team controls? Citation Rate measures whether LLMs cite your own pages, so third-party sites aren't useful here."
- Subdomains are fine: `docs.notion.so` is distinct from `notion.so`.

---

## Phase 3 — Collect discovery sources

### Q3.1 — GitHub repo

**Ask:** "Does this product have a public GitHub repository? If so, what's the URL?"

**Acceptable answers:**
- `https://github.com/org/repo` format
- "No" or "it's private"

**Validation:**
- Run HEAD probe (see `references/url-validation.md`).
- If the repo is private, note: "Private repos can't be fetched by the profiler. Use the public README URL if there is one, or rely on the landing page."

**Auto-fill:** If the user gave a GitHub URL in Q1.3, pre-fill this answer and confirm.

---

### Q3.2 — Landing page

**Ask:** "What's the product's main website URL?"

**Acceptable answers:**
- Any `https://` URL

**Validation:**
- Must be `https://`. Reject `http://` with: "The profiler requires HTTPS URLs. Does this site have an HTTPS version?"
- Run HEAD probe.
- If the page is mostly JavaScript-rendered (SPA), warn: "Landing pages built as single-page apps often have little static text. The profiler fetches raw HTML; if the page requires JavaScript to render content, it may get little useful text. A GitHub README or docs page would be more reliable."

---

### Q3.3 — Docs site (optional)

**Ask:** "Does the product have a documentation site? If so, what's the URL of the most useful page (overview, getting started, or main index)?"

**Acceptable answers:**
- Any `https://` URL, or "no"

**Validation:**
- Same as Q3.2.
- Prefer overview/getting-started pages over pure API reference pages. API reference is dense with function signatures and has few user-problem descriptions.

---

### Q3.4 — Additional sources (optional)

**Ask:** "Are there any blog posts, case studies, or detailed write-ups about this product that describe real user problems? Paste any URLs."

**Acceptable answers:**
- One or more URLs, or "no"

**Guidance:**
- 2-4 total sources is usually enough. More sources don't always help if they're redundant.
- Wikipedia is acceptable as a last resort for well-known products, but it tends to produce generic use cases.

---

## Phase 4 — Audience and languages

### Q4.1 — Target languages

**Ask:** "What languages do your target users primarily search in? Choose from: Korean (ko), English (en), Japanese (ja), Chinese (zh). You can pick multiple."

**Acceptable answers:**
- Any subset of `["ko", "en", "ja", "zh"]`

**Validation:**
- Reject any language code not in the allowed set. If the user says "French" or "fr", explain: "geobench currently supports ko, en, ja, and zh. For other languages, use 'en' as the closest proxy."
- More languages = more queries = higher cost. Suggest starting with 1-2 languages for a first run.

---

### Q4.2 — Target audience

**Ask:** "Who are the primary users of this product? Give me 1-3 short descriptors."

**Acceptable answers:**
- 1-3 short strings: "developer", "Korean Claude Code users", "enterprise IT admin"

**Validation:**
- If the user gives a very generic answer ("everyone", "people"), ask: "Can you be more specific? For example, 'developer', 'small business owner', or 'Korean-speaking productivity user'."
- Keep each descriptor to 1-5 words.

---

### Q4.3 — Category (optional)

**Ask:** "What category does this product fall into? This is used for legacy synthesis (before profiling). Examples: 'smartphone', 'productivity-tool', 'AI agent skills', 'developer-tool'."

**Acceptable answers:**
- Any short string, or "skip"

**Guidance:**
- This field is optional but recommended. After profiling, the synthesizer ignores it in favor of use cases.

---

### Q4.4 — Description (optional but recommended)

**Ask:** "Do you want to add a short description? One or two sentences about what the product does and who it's for. This improves use-case extraction during profiling."

**Pre-fill suggestion:** Offer the answer from Q1.2 as a starting point.

**Acceptable answers:**
- 1-2 sentences, or "skip"

**Guidance:**
- Richer descriptions produce better use cases. Don't just repeat the product name.
- This field also satisfies the Zod refinement on its own if `discovery_sources` is absent.

---

## Phase 5 — Confirm and write

### Q5.1 — Review summary

Before writing the yaml, present a summary table:

```
Here's what I have so far:

  name:              [value]
  aliases:           [value]
  romanizations:     [value]
  category:          [value or "(none)"]
  description:       [value or "(none)"]
  cited_domains:     [value]
  target_languages:  [value]
  target_audience:   [value]
  discovery_sources: [value]

Does this look right? Any corrections before I write the yaml?
```

**Backtrack:** If the user corrects any field, update it and re-present the summary.

---

### Q5.2 — File path

**Ask:** "Where should I save the spec yaml? Default: `fixtures/<product-slug>.yaml`"

**Auto-suggest:** Convert the product name to a slug: lowercase, replace spaces and special chars with hyphens. "삼성 갤럭시 S25" → `samsung-galaxy-s25`.

---

## Example exchanges

### Example A — Korean consumer hardware (EN/KO)

**User:** "I want to benchmark 삼성 갤럭시 S25 with geobench"

**Agent:** "What other names does this product go by? Include brand names, short names, and names used in different markets."

**User:** "Samsung, Galaxy, 갤럭시, 삼성, S25"

**Agent:** "I see 'S25' is only 3 characters — that's borderline but okay. However, I'd recommend removing standalone 'S' if you were going to add it. For romanizations, since the name contains Korean characters, I need the Latin-script versions. You've already given me 'Samsung' and 'Galaxy' — should I use those?"

**User:** "Yes"

**Agent:** "What domains should be treated as authoritative sources? Give me bare domains."

**User:** "samsung.com and samsung.co.kr"

**Agent:** "Got it. Now for discovery sources — does Samsung Galaxy S25 have a GitHub repo?"

**User:** "No, but here's the product page: https://www.samsung.com/sec/smartphones/galaxy-s25/"

**Agent:** "I'll use `https://www.samsung.com/sec/smartphones/galaxy-s25/`. Note: Samsung's product pages are often JavaScript-heavy. If the profiler gets little content, try adding the Wikipedia page as a fallback. Any other sources?"

---

### Example B — SaaS product (EN only)

**User:** "geobench 스펙 만들어줘 — Notion이라는 제품이야"

**Agent:** "Notion의 공식 이름이 맞나요? 다른 이름이나 별칭이 있나요?"

**User:** "그냥 Notion이야. 별칭 없어."

**Agent:** "알겠습니다. `aliases: ['Notion']`으로 설정할게요. `romanizations`는 이름이 이미 라틴 문자라서 빈 리스트로 둘게요. cited_domains는 어떻게 할까요?"

**User:** "notion.so"

**Agent:** "좋아요. discovery sources는요? GitHub 레포나 공식 사이트 URL 있나요?"

**User:** "https://www.notion.so/product"

**Agent:** "확인했습니다. target_languages는 어떻게 설정할까요? ko, en, ja, zh 중에서 선택하세요."

**User:** "en만"

---

### Example C — OSS library (EN/KO)

**User:** "I want to set up GEO benchmark for K-skill"

**Agent:** "What's the full official name of K-skill?"

**User:** "K-skill — it's a collection of Korean real-life skills for AI coding agents"

**Agent:** "Got it. I'll use 'K-skill' as the name. What other names does it go by?"

**User:** "K Skill, 케이스킬"

**Agent:** "I see '케이스킬' contains Korean characters. For romanizations, should I use 'KSkill' or something else?"

**User:** "KSkill is fine"

**Agent:** "What domains should be treated as authoritative? The product's own site or GitHub org?"

**User:** "nomadamas.org and github.com"

**Agent:** "For discovery sources, does K-skill have a GitHub repo?"

**User:** "Yes: https://github.com/nomadamas/k-skill"

**Agent:** "I'll run a HEAD probe on that... looks good (200 OK). Any other sources?"

**User:** "https://nomadamas.org/k-skill"

**Agent:** "Great. Target languages?"

**User:** "ko and en"

**Agent:** "Target audience?"

**User:** "Korean Claude Code users, AI agent power users in Korea"

---

### Example D — Backtrack on short alias

**User:** "aliases: S, Samsung, Galaxy"

**Agent:** "I see 'S' is only 1 character. Short aliases cause the leakage guard to drop many valid use cases because they match too broadly — any use case containing the letter 'S' would be flagged. I strongly recommend removing 'S' from aliases. Should I drop it?"

**User:** "Yeah, drop it"

**Agent:** "Done. Aliases will be: ['Samsung', 'Galaxy']."

---

### Example E — Invalid URL

**User:** "discovery source: http://myproduct.com"

**Agent:** "That URL uses HTTP, not HTTPS. The profiler requires HTTPS URLs. Does `https://myproduct.com` work?"

**User:** "Yes"

**Agent:** "I'll use `https://myproduct.com`. Let me run a quick HEAD probe... [result]. Looks good."

---

### Example F — Missing Zod refinement

**User:** (provides spec with no description, no discovery_sources, no enriched_profile)

**Agent:** "This spec is missing at least one of: `description`, `discovery_sources`, or `enriched_profile`. The Zod schema requires at least one of these. Since you want to run `geobench profile`, I recommend adding `discovery_sources`. Alternatively, add a `description` field. Which would you prefer?"

---

## Validation summary table

| Field | Required | Type | Constraints |
|---|---|---|---|
| `name` | Yes | string | Non-empty |
| `aliases` | Yes | string[] | Can be `[]`; warn on items < 3 chars |
| `romanizations` | Yes | string[] | Must be non-empty if `name` has CJK chars; else `[]` |
| `category` | No | string | Optional |
| `description` | No | string | Optional; satisfies Zod refinement |
| `cited_domains` | Yes | string[] | Bare domains, no protocol/path |
| `target_languages` | Yes | string[] | Subset of `["ko","en","ja","zh"]` |
| `target_audience` | Yes | string[] | 1-3 short descriptors |
| `discovery_sources` | No | string[] | Must be valid `https://` URLs; satisfies Zod refinement |
| Zod refinement | — | — | At least one of `description`, `discovery_sources`, `enriched_profile` |
