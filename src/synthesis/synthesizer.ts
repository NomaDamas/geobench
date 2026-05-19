import { createHash, randomUUID } from "node:crypto";

import { openaiAdapter } from "../providers/openai";
import type { ProductSpec, UseCase } from "../types/product";
import type {
  Query,
  QuerySet,
  SynthesisCollision,
} from "../types/query";
import { containsCharLevel, normalizeForMatch } from "../utils/cjk";
import { INTENT_TEMPLATES, type IntentTemplate } from "./intents";
import { PERSONAS, type Persona } from "./personas";

export type SynthesisOptions = {
  personas?: string[];
  intents?: string[];
  languages?: string[];
  queryCount?: number;
  mockLlm?: (prompt: string) => Promise<string>;
};

type SynthesisCell = {
  persona: Persona;
  intent: IntentTemplate;
  language: string;
  use_case?: UseCase;
  use_case_index: number | null;
};

const AVOID_CONTEXT_MAX_EXAMPLES = 3;

export async function synthesizeQueries(
  spec: ProductSpec,
  options: SynthesisOptions = {},
): Promise<QuerySet> {
  const cells = selectCells(spec, options);
  const queries: Query[] = [];
  const collisions: SynthesisCollision[] = [];
  const hashes = new Map<string, string>();

  for (const cell of cells) {
    const prompt = buildPrompt(spec, cell, queries);
    const text = normalizeRealizedQuery(await realizeQuery(prompt, options));

    if (text.length === 0 || containsBrandTerm(text, spec)) {
      if (text.length > 0) {
        console.warn(
          `Dropping branded synthesized query for ${cell.persona.id}/${cell.intent.id}/${cell.language}`,
        );
      }
      continue;
    }

    const hash = sha256(normalizeForMatch(text));
    const existingQueryId = hashes.get(hash);
    if (existingQueryId !== undefined) {
      collisions.push({
        persona_id: cell.persona.id,
        intent_id: cell.intent.id,
        language: cell.language,
        use_case_index: cell.use_case_index,
        collided_with_query_id: existingQueryId,
        dropped_text: text,
      });
      continue;
    }

    const queryId = `q-${sha256(text).slice(0, 8)}`;
    hashes.set(hash, queryId);
    queries.push({
      id: queryId,
      text,
      language: cell.language,
      persona_id: cell.persona.id,
      intent_id: cell.intent.id,
      hash,
    });
  }

  return {
    queries,
    run_id: `synthesis-${randomUUID()}`,
    ...(collisions.length > 0 ? { collisions } : {}),
  };
}

function selectCells(
  spec: ProductSpec,
  options: SynthesisOptions,
): SynthesisCell[] {
  const personas = selectById(PERSONAS, options.personas, "persona");
  const intents = selectById(INTENT_TEMPLATES, options.intents, "intent");
  const languages = options.languages ?? spec.target_languages;
  const useCases = spec.enriched_profile?.use_cases ?? [];
  const limit = options.queryCount ?? Number.POSITIVE_INFINITY;
  const cells: SynthesisCell[] = [];

  if (useCases.length > 0) {
    outer: for (let i = 0; i < useCases.length; i += 1) {
      const useCase = useCases[i];
      for (const persona of personas) {
        for (const intent of intents) {
          for (const language of languages) {
            if (cells.length >= limit) {
              break outer;
            }
            cells.push({
              persona,
              intent,
              language,
              use_case: useCase,
              use_case_index: i,
            });
          }
        }
      }
    }
  } else {
    outer: for (const persona of personas) {
      for (const intent of intents) {
        for (const language of languages) {
          if (cells.length >= limit) {
            break outer;
          }
          cells.push({
            persona,
            intent,
            language,
            use_case_index: null,
          });
        }
      }
    }
  }

  return cells;
}

function selectById<T extends { id: string }>(
  items: T[],
  selectedIds: string[] | undefined,
  label: string,
): T[] {
  if (selectedIds === undefined) {
    return items;
  }

  return selectedIds.map((id) => {
    const item = items.find((candidate) => candidate.id === id);
    if (item === undefined) {
      throw new Error(`Unknown ${label} id: ${id}`);
    }
    return item;
  });
}

function buildPrompt(
  spec: ProductSpec,
  cell: SynthesisCell,
  previousQueries: Query[],
): string {
  if (cell.use_case !== undefined) {
    return buildUseCasePrompt(cell, previousQueries);
  }
  return buildLegacyPrompt(spec, cell, previousQueries);
}

function recentAvoidContext(previousQueries: Query[]): string {
  if (previousQueries.length === 0) return "";
  const examples = previousQueries
    .slice(-AVOID_CONTEXT_MAX_EXAMPLES)
    .map((q) => `- ${q.text}`)
    .join("\n");
  return [
    "",
    "Diversity constraint — the queries listed below already exist. Your new query MUST:",
    "  (a) avoid reusing the same nouns, phrasing, and sentence structure;",
    "  (b) vary the angle — pick a different aspect of the scenario from these examples;",
    "  (c) be DISTINCT from them in vocabulary, not just a near-paraphrase.",
    "Existing queries to diverge from:",
    examples,
  ].join("\n");
}

function buildUseCasePrompt(
  cell: SynthesisCell,
  previousQueries: Query[],
): string {
  if (cell.use_case === undefined) {
    throw new Error("Use-case synthesis path requires a use_case cell.");
  }

  return [
    `Language: ${cell.language}`,
    `Persona id: ${cell.persona.id}`,
    `Intent id: ${cell.intent.id}`,
    `User type: ${cell.persona.description}`,
    `Query intent: ${cell.intent.name}`,
    `User scenario: ${cell.use_case.problem_statement}`,
    "",
    "Generate one natural search query this user would type into an AI assistant or search engine.",
    "The query MUST reflect this specific persona and intent — vary tone, depth, and angle from a different persona/intent on the same scenario.",
    "The query should be about finding a solution to the scenario, not about a named product.",
    "Do not mention any specific product, brand, company, website, domain, or alias.",
    "Avoid generic category-only wording; include the concrete problem from the scenario.",
    "Return only the query text.",
    "",
    "Examples:",
    'Bad: "What is the best developer tool?"',
    'Good: "Claude Code에서 특정 업무 자동화 기능을 직접 만들지 않고 추가하는 방법"',
    "",
    'Bad: "Compare AI agent products"',
    'Good: "AI 에이전트에 한국 실생활 업무 기능을 붙일 때 쓸 수 있는 방법 비교"',
    recentAvoidContext(previousQueries),
  ].join("\n");
}

function buildLegacyPrompt(
  spec: ProductSpec,
  cell: SynthesisCell,
  previousQueries: Query[],
): string {
  if (spec.category === undefined) {
    throw new Error(
      "Legacy synthesis path requires spec.category. Provide enriched_profile.use_cases instead.",
    );
  }

  const template = templateForLanguage(cell.intent, cell.language)
    .replaceAll("{category}", spec.category)
    .replaceAll("{persona_context}", cell.persona.description);

  return [
    `Language: ${cell.language}`,
    `Persona id: ${cell.persona.id}`,
    `Intent id: ${cell.intent.id}`,
    `Persona: ${cell.persona.description}`,
    `Intent: ${cell.intent.name}`,
    `Draft: ${template}`,
    "Rewrite the draft as one natural user search query.",
    "The query MUST reflect this specific persona and intent.",
    "Do not mention any product brand, product name, or alias.",
    "Return only the query text.",
    recentAvoidContext(previousQueries),
  ].join("\n");
}

function templateForLanguage(intent: IntentTemplate, language: string): string {
  const templates = intent.templates as Record<string, string>;
  return templates[language] ?? intent.templates.en;
}

async function realizeQuery(
  prompt: string,
  options: SynthesisOptions,
): Promise<string> {
  if (options.mockLlm !== undefined) {
    return options.mockLlm(prompt);
  }

  const response = await openaiAdapter(
    {
      id: `q-${sha256(prompt).slice(0, 8)}`,
      text: prompt,
      language: "en",
      persona_id: "synthesizer",
      intent_id: "synthesize-query",
      hash: sha256(normalizeForMatch(prompt)),
    },
    {
      provider_id: "openai",
      model: process.env.GEOBENCH_SYNTHESIZER_MODEL ?? "gpt-4o-mini",
      api_key: process.env.OPENAI_API_KEY,
    },
  );

  return response.extracted_text;
}

function normalizeRealizedQuery(text: string): string {
  return text
    .trim()
    .replace(/^['"]|['"]$/g, "")
    .trim();
}

function containsBrandTerm(text: string, spec: ProductSpec): boolean {
  const terms = [spec.name, ...spec.aliases]
    .map((term) => term.trim())
    .filter((term) => term.length > 0);
  return terms.some((term) => containsCharLevel(text, term));
}

function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}
