import pLimit from "p-limit";

import { ProviderError, RateLimitError } from "../errors";
import type {
  ProviderAdapter,
  ProviderId,
  ProviderResponse,
  Query,
} from "../types";

export type DispatchResult = {
  query_id: string;
  provider_id: ProviderId;
  response: ProviderResponse;
  attempt: number;
  total_latency_ms: number;
};

export type DispatchOptions = {
  maxConcurrency?: number;
  maxAttempts?: number;
  maxBackoffMs?: number;
  circuitBreakerThreshold?: number;
  circuitBreakerResetMs?: number;
};

type ProviderConfig = Parameters<ProviderAdapter>[1];

type CircuitState = {
  consecutiveFailures: number;
  openedUntil: number;
};

const DEFAULT_MAX_CONCURRENCY = 5;
const DEFAULT_MAX_ATTEMPTS = 5;
const DEFAULT_MAX_BACKOFF_MS = 60_000;
const DEFAULT_CIRCUIT_BREAKER_THRESHOLD = 5;
const DEFAULT_CIRCUIT_BREAKER_RESET_MS = 60_000;
const BACKOFF_BASE_MS = 1_000;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function providerConfig(provider: ProviderId): ProviderConfig {
  return { provider_id: provider, model: "" };
}

function shouldRetry(error: unknown): boolean {
  if (error instanceof RateLimitError) {
    return true;
  }
  if (error instanceof ProviderError) {
    return error.retryable;
  }
  return error instanceof Error;
}

function retryDelayMs(
  error: unknown,
  attempt: number,
  maxBackoffMs: number,
): number {
  if (error instanceof RateLimitError && error.retryAfterMs !== null) {
    return error.retryAfterMs;
  }
  const capped = Math.min(maxBackoffMs, BACKOFF_BASE_MS * 2 ** attempt);
  return Math.random() * capped;
}

function circuitOpenError(
  provider: ProviderId,
  resetMs: number,
): ProviderError {
  return new ProviderError(`Circuit open for provider ${provider}`, {
    provider,
    status: null,
    retryable: false,
    cause: { resetMs },
  });
}

function errorResponse(error: unknown): ProviderResponse {
  const raw =
    error instanceof Error &&
    typeof (error as Error & { toJSON?: () => unknown }).toJSON === "function"
      ? (error as Error & { toJSON: () => unknown }).toJSON()
      : error instanceof Error
        ? { name: error.name, message: error.message }
        : error;
  return {
    raw,
    extracted_text: "",
    citations: [],
    tokens_in: 0,
    tokens_out: 0,
    latency_ms: 0,
    status: "error",
  };
}

async function runOne(
  query: Query,
  provider: ProviderId,
  adapter: ProviderAdapter,
  circuit: CircuitState,
  options: Required<DispatchOptions>,
): Promise<DispatchResult> {
  const startedAt = performance.now();
  let attempt = 1;
  const now = Date.now();

  if (circuit.openedUntil > now) {
    throw circuitOpenError(provider, circuit.openedUntil - now);
  }
  if (circuit.openedUntil <= now) {
    circuit.openedUntil = 0;
  }

  while (true) {
    try {
      const response = await adapter(query, providerConfig(provider));
      circuit.consecutiveFailures = 0;
      return {
        query_id: query.id,
        provider_id: provider,
        response,
        attempt,
        total_latency_ms: performance.now() - startedAt,
      };
    } catch (error) {
      circuit.consecutiveFailures += 1;
      if (circuit.consecutiveFailures >= options.circuitBreakerThreshold) {
        circuit.openedUntil = Date.now() + options.circuitBreakerResetMs;
      }

      if (!shouldRetry(error) || attempt >= options.maxAttempts) {
        return {
          query_id: query.id,
          provider_id: provider,
          response: errorResponse(error),
          attempt,
          total_latency_ms: performance.now() - startedAt,
        };
      }

      await sleep(retryDelayMs(error, attempt, options.maxBackoffMs));
      attempt += 1;
    }
  }
}

export async function* dispatch(
  queries: Query[],
  providers: ProviderId[],
  adapters: Record<ProviderId, ProviderAdapter>,
  options: DispatchOptions = {},
): AsyncIterable<DispatchResult> {
  const resolvedOptions: Required<DispatchOptions> = {
    maxConcurrency: options.maxConcurrency ?? DEFAULT_MAX_CONCURRENCY,
    maxAttempts: options.maxAttempts ?? DEFAULT_MAX_ATTEMPTS,
    maxBackoffMs: options.maxBackoffMs ?? DEFAULT_MAX_BACKOFF_MS,
    circuitBreakerThreshold:
      options.circuitBreakerThreshold ?? DEFAULT_CIRCUIT_BREAKER_THRESHOLD,
    circuitBreakerResetMs:
      options.circuitBreakerResetMs ?? DEFAULT_CIRCUIT_BREAKER_RESET_MS,
  };
  const limits = Object.fromEntries(
    providers.map((provider) => [
      provider,
      pLimit(resolvedOptions.maxConcurrency),
    ]),
  ) as Record<ProviderId, ReturnType<typeof pLimit>>;
  const circuits = Object.fromEntries(
    providers.map((provider) => [
      provider,
      { consecutiveFailures: 0, openedUntil: 0 },
    ]),
  ) as Record<ProviderId, CircuitState>;

  const pending = new Set<Promise<DispatchResult>>();
  for (const query of queries) {
    for (const provider of providers) {
      const task = limits[provider](() =>
        runOne(
          query,
          provider,
          adapters[provider],
          circuits[provider],
          resolvedOptions,
        ),
      ) as Promise<DispatchResult>;
      pending.add(task);
      task.finally(() => pending.delete(task));
    }
  }

  while (pending.size > 0) {
    yield await Promise.race(pending);
  }
}
