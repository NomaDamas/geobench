import type {
  CompareResponse,
  RunCitationsResponse,
  RunDetailResponse,
  RunListResponse,
  RunQueriesResponse,
} from "./types";

async function getJson<T>(path: string): Promise<T> {
  const response = await fetch(path, {
    headers: { accept: "application/json" },
  });
  if (!response.ok) {
    const text = await response.text();
    throw new Error(`API ${response.status}: ${text}`);
  }
  return response.json() as Promise<T>;
}

export const api = {
  listRuns: () => getJson<RunListResponse>("/api/runs"),
  getRun: (runId: string) =>
    getJson<RunDetailResponse>(`/api/runs/${encodeURIComponent(runId)}`),
  getRunQueries: (runId: string) =>
    getJson<RunQueriesResponse>(
      `/api/runs/${encodeURIComponent(runId)}/queries`,
    ),
  getRunCitations: (runId: string) =>
    getJson<RunCitationsResponse>(
      `/api/runs/${encodeURIComponent(runId)}/citations`,
    ),
  compare: (run1: string, run2: string) =>
    getJson<CompareResponse>(
      `/api/compare?run1=${encodeURIComponent(run1)}&run2=${encodeURIComponent(run2)}`,
    ),
};
