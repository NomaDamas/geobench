export type ConfidenceInterval = {
  lo: number;
  hi: number;
};

export type BootstrapOptions = {
  iterations?: number;
  seed?: number;
  /** Two-sided alpha. Default 0.05 → 95% interval. */
  alpha?: number;
};

const DEFAULT_ITERATIONS = 1000;
const DEFAULT_ALPHA = 0.05;

/**
 * Percentile-method bootstrap CI for the mean of a sample.
 *
 * Seeded (mulberry32) so identical inputs always produce identical
 * intervals — required for reproducible benchmark reports.
 */
export function bootstrapMeanCI(
  values: number[],
  options: BootstrapOptions = {},
): ConfidenceInterval | null {
  if (values.length === 0) {
    return null;
  }
  if (values.length === 1) {
    return { lo: values[0], hi: values[0] };
  }

  const iterations = options.iterations ?? DEFAULT_ITERATIONS;
  const alpha = options.alpha ?? DEFAULT_ALPHA;
  const rng = mulberry32(options.seed ?? 0);
  const means = new Float64Array(iterations);

  for (let i = 0; i < iterations; i += 1) {
    let sum = 0;
    for (let j = 0; j < values.length; j += 1) {
      sum += values[Math.floor(rng() * values.length)];
    }
    means[i] = sum / values.length;
  }

  means.sort();
  const loIndex = Math.floor((alpha / 2) * iterations);
  const hiIndex = Math.min(
    iterations - 1,
    Math.ceil((1 - alpha / 2) * iterations) - 1,
  );
  return { lo: means[loIndex], hi: means[hiIndex] };
}

/** FNV-1a 32-bit hash, used to derive a stable bootstrap seed per run+provider. */
export function stableSeed(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
