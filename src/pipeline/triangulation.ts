import type { ProviderAdapter } from "../types";
import type { FidelityScore } from "./fidelity";
import { computeFidelity } from "./fidelity";

export type TriangulationQuery = {
  id: string;
  text: string;
  language: string;
};

export type SurfaceResult = {
  providerKey: string;
  surface: string;
  answer: string;
  citations: string[];
  embedding: number[];
  surfaceStatus: string;
  fidelity: FidelityScore | null;
};

export type TriangulationQueryResult = {
  query: TriangulationQuery;
  results: SurfaceResult[];
  baselineProviderKey: string | null;
};

export type TriangulationReport = {
  runId: string;
  queries: TriangulationQueryResult[];
  providers: {
    providerKey: string;
    meanFidelity: FidelityScore | null;
    sampleCount: number;
  }[];
  baselineProvider: string | null;
};

export type TriangulationConfig = {
  runId: string;
  queries: TriangulationQuery[];
  providers: {
    key: string;
    adapter: ProviderAdapter;
    surface: string;
    providerConfig: Parameters<ProviderAdapter>[1];
  }[];
  baselineProviderKey?: string;
};

async function getEmbedding(_text: string): Promise<number[]> {
  return [];
}

export async function triangulate(
  config: TriangulationConfig,
): Promise<TriangulationReport> {
  const queryResults: TriangulationQueryResult[] = [];

  for (const query of config.queries) {
    const adaptedQuery = {
      id: query.id,
      text: query.text,
      language: query.language,
      persona_id: "triangulation",
      intent_id: "triangulation",
      hash: query.id,
    };

    const results: SurfaceResult[] = await Promise.all(
      config.providers.map(async (provider) => {
        try {
          const response = await provider.adapter(
            adaptedQuery,
            provider.providerConfig,
          );
          const embedding = await getEmbedding(response.extracted_text);
          return {
            providerKey: provider.key,
            surface: provider.surface,
            answer: response.extracted_text,
            citations: response.citations.map((c) => c.url),
            embedding,
            surfaceStatus: response.surfaceStatus ?? "ok",
            fidelity: null,
          };
        } catch {
          return {
            providerKey: provider.key,
            surface: provider.surface,
            answer: "",
            citations: [],
            embedding: [],
            surfaceStatus: "error",
            fidelity: null,
          };
        }
      }),
    );

    const baselineKey =
      config.baselineProviderKey ??
      results.find((r) => r.surface === "browser")?.providerKey ??
      results.find((r) => r.surface === "api")?.providerKey ??
      null;

    const baseline = results.find((r) => r.providerKey === baselineKey);

    if (baseline) {
      for (const result of results) {
        if (result.providerKey === baselineKey) continue;
        result.fidelity = computeFidelity(
          result.citations,
          baseline.citations,
          result.embedding,
          baseline.embedding,
        );
      }
    }

    queryResults.push({
      query,
      results,
      baselineProviderKey: baselineKey,
    });
  }

  const providerKeys = config.providers.map((p) => p.key);
  const providerSummaries = providerKeys.map((key) => {
    const scores = queryResults
      .flatMap((qr) => qr.results)
      .filter((r) => r.providerKey === key && r.fidelity !== null)
      .map((r) => r.fidelity as FidelityScore);

    if (scores.length === 0) {
      return { providerKey: key, meanFidelity: null, sampleCount: 0 };
    }

    const meanJaccard =
      scores.reduce((a, b) => a + b.citeJaccard, 0) / scores.length;
    const meanCosine =
      scores.reduce((a, b) => a + b.answerCosine, 0) / scores.length;
    const meanScore = scores.reduce((a, b) => a + b.score, 0) / scores.length;

    return {
      providerKey: key,
      meanFidelity: {
        citeJaccard: meanJaccard,
        answerCosine: meanCosine,
        score: meanScore,
      },
      sampleCount: scores.length,
    };
  });

  return {
    runId: config.runId,
    queries: queryResults,
    providers: providerSummaries,
    baselineProvider: config.baselineProviderKey ?? null,
  };
}
