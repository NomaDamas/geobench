import { loadProductSpec } from "../src/loaders/yaml";
import { synthesizeQueries } from "../src/synthesis/synthesizer";

const SPEC_PATH = process.argv[2] ?? "fixtures/sample-profiled.yaml";

const spec = await loadProductSpec(SPEC_PATH);
const startedAt = Date.now();
const result = await synthesizeQueries(spec, {
  personas: ["beginner", "power-user", "comparison-shopper", "skeptic"],
  intents: ["definition", "comparison", "recommendation"],
  languages: ["ko", "en"],
});
const elapsedMs = Date.now() - startedAt;

console.log(
  JSON.stringify(
    {
      spec_path: SPEC_PATH,
      synthesizer_model:
        process.env.GEOBENCH_SYNTHESIZER_MODEL ?? "gpt-4o-mini",
      unique_queries: result.queries.length,
      collisions: result.collisions?.length ?? 0,
      elapsed_ms: elapsedMs,
      sample_queries: result.queries.slice(0, 6).map((q) => ({
        id: q.id,
        persona: q.persona_id,
        intent: q.intent_id,
        language: q.language,
        text: q.text,
      })),
      collision_breakdown: (result.collisions ?? [])
        .slice(0, 6)
        .map((c) => ({
          persona: c.persona_id,
          intent: c.intent_id,
          language: c.language,
          collided_with: c.collided_with_query_id,
          dropped: c.dropped_text.slice(0, 80),
        })),
    },
    null,
    2,
  ),
);
