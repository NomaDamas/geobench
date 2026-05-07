import { createHash, randomUUID } from "node:crypto";

import { openaiAdapter } from "../providers/openai";
import type { ProductSpec } from "../types/product";
import type { Query, QuerySet } from "../types/query";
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
};

export async function synthesizeQueries(
  spec: ProductSpec,
  options: SynthesisOptions = {},
): Promise<QuerySet> {
  const cells = selectCells(spec, options);
  const queries: Query[] = [];
  const hashes = new Set<string>();

  for (const cell of cells) {
    const prompt = buildPrompt(spec, cell);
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
    if (hashes.has(hash)) {
      continue;
    }
    hashes.add(hash);

    queries.push({
      id: `q-${sha256(text).slice(0, 8)}`,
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
  };
}

function selectCells(
  spec: ProductSpec,
  options: SynthesisOptions,
): SynthesisCell[] {
  const personas = selectById(PERSONAS, options.personas, "persona");
  const intents = selectById(INTENT_TEMPLATES, options.intents, "intent");
  const languages = options.languages ?? spec.target_languages;
  const limit = options.queryCount ?? Number.POSITIVE_INFINITY;
  const cells: SynthesisCell[] = [];

  for (const persona of personas) {
    for (const intent of intents) {
      for (const language of languages) {
        if (cells.length >= limit) {
          return cells;
        }
        cells.push({ persona, intent, language });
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

function buildPrompt(spec: ProductSpec, cell: SynthesisCell): string {
  const template = templateForLanguage(cell.intent, cell.language)
    .replaceAll("{category}", spec.category)
    .replaceAll("{persona_context}", cell.persona.description);

  return [
    `Language: ${cell.language}`,
    `Persona: ${cell.persona.description}`,
    `Intent: ${cell.intent.name}`,
    `Draft: ${template}`,
    "Rewrite the draft as one natural user search query.",
    "Do not mention any product brand, product name, or alias.",
    "Return only the query text.",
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
      model: "gpt-4o-mini",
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
