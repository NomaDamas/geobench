# Worked Examples

Three complete spec authoring sessions, each showing the interview, the resulting yaml, and the next steps. All three specs are in the "before profile" state — no `enriched_profile` block, because the skill's job ends at "yaml ready for `geobench profile`".

---

## Example 1 — Consumer hardware: 삼성 갤럭시 S25

This matches the shape of `fixtures/sample.yaml`.

### Interview

**User:** "I want to benchmark 삼성 갤럭시 S25 with geobench"

**Agent:** "What's the full official name of the product?"

**User:** "삼성 갤럭시 S25"

**Agent:** "Got it. What other names does it go by? Include brand names, short names, and names used in different markets."

**User:** "Samsung, Galaxy, 갤럭시, 삼성, S25"

**Agent:** "I see 'S25' is 3 characters — that's fine. I'll include it. The name contains Korean characters, so I need romanizations. You've given me 'Samsung' and 'Galaxy' — should I use those as romanizations?"

**User:** "Yes"

**Agent:** "What domains should be treated as authoritative sources? Give me bare domains."

**User:** "samsung.com and samsung.co.kr"

**Agent:** "Does Samsung Galaxy S25 have a GitHub repo?"

**User:** "No"

**Agent:** "What's the product's main website URL?"

**User:** "https://www.samsung.com/sec/smartphones/galaxy-s25/"

**Agent:** "I'll run a HEAD probe... [200 OK]. Note: Samsung's product pages are often JavaScript-heavy. If the profiler gets little content, try adding the Wikipedia page as a fallback. Any other sources?"

**User:** "https://en.wikipedia.org/wiki/Samsung_Galaxy_S25"

**Agent:** "Good. Target languages?"

**User:** "ko and en"

**Agent:** "Target audience?"

**User:** "consumer, tech-enthusiast"

**Agent:** "Category?"

**User:** "smartphone"

**Agent:** "Description?"

**User:** "Samsung's flagship Android smartphone for 2025, targeting consumers and tech enthusiasts who want premium camera and AI features"

**Agent:** "Here's the summary:

```
name:              삼성 갤럭시 S25
aliases:           Samsung, Galaxy, 갤럭시, 삼성, S25
romanizations:     Samsung, Galaxy
category:          smartphone
description:       Samsung's flagship Android smartphone for 2025...
cited_domains:     samsung.com, samsung.co.kr
target_languages:  ko, en
target_audience:   consumer, tech-enthusiast
discovery_sources: https://www.samsung.com/sec/smartphones/galaxy-s25/
                   https://en.wikipedia.org/wiki/Samsung_Galaxy_S25
```

Does this look right?"

**User:** "Yes"

**Agent:** "Where should I save the spec? Default: `fixtures/samsung-galaxy-s25.yaml`"

**User:** "That's fine"

### Resulting yaml

```yaml
name: "삼성 갤럭시 S25"
aliases: ["삼성", "Samsung", "Galaxy", "갤럭시", "S25"]
romanizations: ["Samsung", "Galaxy"]
category: "smartphone"
description: "Samsung's flagship Android smartphone for 2025, targeting consumers and tech enthusiasts who want premium camera and AI features"
cited_domains: ["samsung.com", "samsung.co.kr"]
target_languages: ["ko", "en"]
target_audience:
  - "consumer"
  - "tech-enthusiast"

discovery_sources:
  - "https://www.samsung.com/sec/smartphones/galaxy-s25/"
  - "https://en.wikipedia.org/wiki/Samsung_Galaxy_S25"
```

### Validation

```bash
bun -e '
  import { loadProductSpec } from "./src/loaders/yaml";
  const s = await loadProductSpec("fixtures/samsung-galaxy-s25.yaml");
  console.log("OK:", s.name);
'
# Output: OK: 삼성 갤럭시 S25
```

Passes because:
- All required fields present (`name`, `aliases`, `romanizations`, `cited_domains`, `target_languages`, `target_audience`)
- Zod refinement satisfied: `discovery_sources` is non-empty
- `discovery_sources` entries are valid `https://` URLs

### Next step

```bash
# Dry-run first
bun run src/cli/index.ts profile fixtures/samsung-galaxy-s25.yaml --dry-run

# If output looks good (5-10 use cases, no product name in problem_statements)
bun run src/cli/index.ts profile fixtures/samsung-galaxy-s25.yaml
```

---

## Example 2 — SaaS product: Notion

This matches the shape of `fixtures/sample-en.yaml`.

### Interview

**User:** "geobench 스펙 만들어줘 — Notion이라는 제품이야"

**Agent:** "Notion의 공식 이름이 맞나요? 다른 이름이나 별칭이 있나요?"

**User:** "그냥 Notion이야. 별칭 없어."

**Agent:** "알겠습니다. `aliases: ['Notion']`으로 설정할게요. 이름이 이미 라틴 문자라서 `romanizations`는 빈 리스트로 둘게요. cited_domains는 어떻게 할까요?"

**User:** "notion.so"

**Agent:** "docs.notion.so 같은 별도 도메인도 있나요?"

**User:** "아니, notion.so만"

**Agent:** "discovery sources는요? GitHub 레포나 공식 사이트 URL 있나요?"

**User:** "https://www.notion.so/product"

**Agent:** "HEAD probe 확인 중... [200 OK]. 다른 소스 있나요?"

**User:** "https://en.wikipedia.org/wiki/Notion_(productivity_software)"

**Agent:** "좋아요. target_languages는요?"

**User:** "en만"

**Agent:** "target_audience는요?"

**User:** "knowledge-worker"

**Agent:** "category는요?"

**User:** "productivity-tool"

**Agent:** "description은요?"

**User:** "All-in-one workspace for notes, docs, and project management"

**Agent:** "요약:

```
name:              Notion
aliases:           Notion
romanizations:     (empty)
category:          productivity-tool
description:       All-in-one workspace for notes, docs, and project management
cited_domains:     notion.so
target_languages:  en
target_audience:   knowledge-worker
discovery_sources: https://www.notion.so/product
                   https://en.wikipedia.org/wiki/Notion_(productivity_software)
```

맞나요?"

**User:** "네"

### Resulting yaml

```yaml
name: "Notion"
aliases: ["Notion"]
romanizations: []
category: "productivity-tool"
description: "All-in-one workspace for notes, docs, and project management"
cited_domains: ["notion.so"]
target_languages: ["en"]
target_audience:
  - "knowledge-worker"

discovery_sources:
  - "https://www.notion.so/product"
  - "https://en.wikipedia.org/wiki/Notion_(productivity_software)"
```

### Validation

```bash
bun -e '
  import { loadProductSpec } from "./src/loaders/yaml";
  const s = await loadProductSpec("fixtures/notion.yaml");
  console.log("OK:", s.name);
'
# Output: OK: Notion
```

Passes because:
- All required fields present
- Zod refinement satisfied: `discovery_sources` is non-empty
- `romanizations: []` is valid (name is already Latin)

### Notes on this spec

- `aliases: ["Notion"]` is redundant (same as `name`) but harmless. The leakage guard deduplicates.
- Single language (`en`) keeps query count low and cost down for a first run.
- The Wikipedia URL is a reasonable fallback for a well-known product like Notion.

### Next step

```bash
bun run src/cli/index.ts profile fixtures/notion.yaml --dry-run
```

---

## Example 3 — OSS library: K-skill

This matches the shape of `fixtures/sample-profiled.yaml` — but shown in the **before-profile state** (no `enriched_profile`). This is what the skill produces; the profiler adds `enriched_profile` afterward.

### Interview

**User:** "I want to set up GEO benchmark for K-skill"

**Agent:** "What's the full official name of K-skill?"

**User:** "K-skill — it's a collection of Korean real-life skills for AI coding agents"

**Agent:** "Got it. I'll use 'K-skill' as the name. What other names does it go by?"

**User:** "K Skill, 케이스킬"

**Agent:** "I see '케이스킬' contains Korean characters. For romanizations, should I use 'KSkill' or something else?"

**User:** "KSkill is fine"

**Agent:** "What domains should be treated as authoritative sources?"

**User:** "nomadamas.org and github.com"

**Agent:** "Does K-skill have a GitHub repo?"

**User:** "Yes: https://github.com/nomadamas/k-skill"

**Agent:** "HEAD probe... [200 OK]. Any other sources?"

**User:** "https://nomadamas.org/k-skill"

**Agent:** "HEAD probe... [200 OK]. Any more?"

**User:** "No, that's enough"

**Agent:** "Target languages?"

**User:** "ko and en"

**Agent:** "Target audience?"

**User:** "Korean Claude Code users, AI agent power users in Korea"

**Agent:** "Category?"

**User:** "AI agent skills"

**Agent:** "Description?"

**User:** "A collection of Korean real-life skills for AI coding agents"

**Agent:** "Here's the summary:

```
name:              K-skill
aliases:           K Skill, 케이스킬
romanizations:     KSkill
category:          AI agent skills
description:       A collection of Korean real-life skills for AI coding agents
cited_domains:     nomadamas.org, github.com
target_languages:  ko, en
target_audience:   Korean Claude Code users, AI agent power users in Korea
discovery_sources: https://github.com/nomadamas/k-skill
                   https://nomadamas.org/k-skill
```

Does this look right?"

**User:** "Yes"

### Resulting yaml

```yaml
name: "K-skill"
aliases: ["K Skill", "케이스킬"]
romanizations: ["KSkill"]
category: "AI agent skills"
description: "A collection of Korean real-life skills for AI coding agents"
cited_domains: ["nomadamas.org", "github.com"]
target_languages: ["ko", "en"]
target_audience:
  - "Korean Claude Code users"
  - "AI agent power users in Korea"

discovery_sources:
  - "https://github.com/nomadamas/k-skill"
  - "https://nomadamas.org/k-skill"
```

### Validation

```bash
bun -e '
  import { loadProductSpec } from "./src/loaders/yaml";
  const s = await loadProductSpec("fixtures/k-skill.yaml");
  console.log("OK:", s.name);
'
# Output: OK: K-skill
```

Passes because:
- All required fields present
- Zod refinement satisfied: `discovery_sources` is non-empty
- `romanizations: ["KSkill"]` is non-empty (required because `aliases` contains `"케이스킬"` with CJK characters)

### Notes on this spec

- `"K Skill"` (with space) and `"K-skill"` (with hyphen) are both aliases. The leakage guard's compact match strategy handles the spacing variants.
- `"github.com"` in `cited_domains` means the label `"github"` becomes a forbidden term. This is intentional — use cases shouldn't mention GitHub by name (they should describe the problem, not the solution).
- The GitHub README is the best source for this product — it has structured feature descriptions and real usage examples.

### Next step

```bash
# Dry-run first
bun run src/cli/index.ts profile fixtures/k-skill.yaml --dry-run

# Check: 5-10 use cases? No product name in problem_statements?
# If good:
bun run src/cli/index.ts profile fixtures/k-skill.yaml

# Then bench
bun run src/cli/index.ts bench fixtures/k-skill.yaml \
  --providers openai \
  --tier cheap \
  --shots 3 \
  --cost-cap-usd 0.30
```

---

## Common patterns across all three examples

| Pattern | Why |
|---|---|
| `discovery_sources` always present | Required for `geobench profile` to run; also satisfies Zod refinement |
| `romanizations: []` for Latin names | Required field; empty list is valid when name is already Latin |
| `romanizations` non-empty for CJK names | CJK matcher needs them; missing romanizations = leakage guard misses CJK text |
| `description` present | Improves use-case extraction quality; also satisfies Zod refinement as a fallback |
| `cited_domains` are bare domains | Citation scorer normalizes away protocol and `www.`; bare domain is the canonical form |
| No `enriched_profile` block | The skill stops here; the profiler writes this block |
