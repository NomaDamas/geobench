export interface JsonError {
  name: string;
  message: string;
  cause?: JsonError | unknown;
  [key: string]: unknown;
}

function serializeCause(cause: unknown): unknown {
  if (cause instanceof Error) {
    const jsonCause = cause as Error & {
      toJSON?: () => unknown;
      cause?: unknown;
    };
    const serialized =
      typeof jsonCause.toJSON === "function" ? jsonCause.toJSON() : undefined;
    return (
      serialized ?? {
        name: cause.name,
        message: cause.message,
        ...(cause.cause !== undefined
          ? { cause: serializeCause(cause.cause) }
          : {}),
      }
    );
  }

  return cause;
}

function baseErrorJson(
  error: Error,
  extras: Record<string, unknown> = {},
): JsonError {
  return {
    name: error.name,
    message: error.message,
    ...(error.cause !== undefined
      ? { cause: serializeCause(error.cause) }
      : {}),
    ...extras,
  };
}

abstract class AppError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = new.target.name;
    Object.setPrototypeOf(this, new.target.prototype);
  }

  toJSON(): JsonError {
    return baseErrorJson(this);
  }
}

export class ConfigError extends AppError {}

export class ProviderError extends AppError {
  constructor(
    message: string,
    options: {
      provider: string;
      status?: number | null;
      retryable?: boolean;
      cause?: unknown;
    },
  ) {
    super(
      message,
      options.cause instanceof Error ? { cause: options.cause } : undefined,
    );
    if (options.cause !== undefined && !(options.cause instanceof Error)) {
      this.cause = options.cause;
    }
    this.provider = options.provider;
    this.status = options.status ?? null;
    this.retryable = options.retryable ?? false;
  }

  provider: string;
  status: number | null;
  retryable: boolean;

  override toJSON(): JsonError {
    return baseErrorJson(this, {
      provider: this.provider,
      status: this.status,
      retryable: this.retryable,
    });
  }
}

export class RateLimitError extends ProviderError {
  constructor(
    message: string,
    options: {
      provider: string;
      status?: number | null;
      retryable?: boolean;
      retryAfterMs?: number | null;
      cause?: unknown;
    },
  ) {
    super(message, options);
    this.retryAfterMs = options.retryAfterMs ?? null;
  }

  retryAfterMs: number | null;

  override toJSON(): JsonError {
    return {
      ...super.toJSON(),
      retryAfterMs: this.retryAfterMs,
    };
  }
}

export class CostCapError extends AppError {
  constructor(
    message: string,
    options: { currentCostUsd: number; maxCostUsd: number; cause?: unknown },
  ) {
    super(
      message,
      options.cause instanceof Error ? { cause: options.cause } : undefined,
    );
    if (options.cause !== undefined && !(options.cause instanceof Error)) {
      this.cause = options.cause;
    }
    this.currentCostUsd = options.currentCostUsd;
    this.maxCostUsd = options.maxCostUsd;
  }

  currentCostUsd: number;
  maxCostUsd: number;

  override toJSON(): JsonError {
    return baseErrorJson(this, {
      currentCostUsd: this.currentCostUsd,
      maxCostUsd: this.maxCostUsd,
    });
  }
}

export class ValidationError extends AppError {
  constructor(
    message: string,
    options: { path: string[]; received: unknown; cause?: unknown },
  ) {
    super(
      message,
      options.cause instanceof Error ? { cause: options.cause } : undefined,
    );
    if (options.cause !== undefined && !(options.cause instanceof Error)) {
      this.cause = options.cause;
    }
    this.path = options.path;
    this.received = options.received;
  }

  path: string[];
  received: unknown;

  override toJSON(): JsonError {
    return baseErrorJson(this, {
      path: this.path,
      received: this.received,
    });
  }
}

export class CrawlerError extends AppError {
  constructor(
    message: string,
    options: { url: string; status?: number | null; cause?: unknown },
  ) {
    super(
      message,
      options.cause instanceof Error ? { cause: options.cause } : undefined,
    );
    if (options.cause !== undefined && !(options.cause instanceof Error)) {
      this.cause = options.cause;
    }
    this.url = options.url;
    this.status = options.status ?? null;
  }

  url: string;
  status: number | null;

  override toJSON(): JsonError {
    return baseErrorJson(this, {
      url: this.url,
      status: this.status,
    });
  }
}

export class IdempotencyError extends AppError {
  constructor(
    message: string,
    options: {
      runId: string;
      queryId: string;
      provider: string;
      cause?: unknown;
    },
  ) {
    super(
      message,
      options.cause instanceof Error ? { cause: options.cause } : undefined,
    );
    if (options.cause !== undefined && !(options.cause instanceof Error)) {
      this.cause = options.cause;
    }
    this.runId = options.runId;
    this.queryId = options.queryId;
    this.provider = options.provider;
  }

  runId: string;
  queryId: string;
  provider: string;

  override toJSON(): JsonError {
    return baseErrorJson(this, {
      runId: this.runId,
      queryId: this.queryId,
      provider: this.provider,
    });
  }
}
