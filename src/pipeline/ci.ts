export type BootstrapCI = {
  mean: number;
  lower: number;
  upper: number;
};

export function bootstrap95CI(
  samples: number[],
  iterations = 1000,
): BootstrapCI {
  if (samples.length === 0) {
    return { mean: 0, lower: 0, upper: 0 };
  }

  const mean = samples.reduce((a, b) => a + b, 0) / samples.length;

  const bootstrapMeans: number[] = [];
  for (let i = 0; i < iterations; i++) {
    let sum = 0;
    for (let j = 0; j < samples.length; j++) {
      sum += samples[Math.floor(Math.random() * samples.length)];
    }
    bootstrapMeans.push(sum / samples.length);
  }

  bootstrapMeans.sort((a, b) => a - b);
  const lower = bootstrapMeans[Math.floor(iterations * 0.025)];
  const upper = bootstrapMeans[Math.floor(iterations * 0.975)];

  return { mean, lower: lower ?? mean, upper: upper ?? mean };
}
