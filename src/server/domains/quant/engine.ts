import type { QuantDistributionKind, QuantInputKind } from "@/generated/prisma/enums";

/**
 * FAIR-aligned Monte Carlo engine (G19). Pure: same seed, inputs, iteration count and engine
 * version always yield the same outputs. Never changes qualitative risk ratings.
 */

export const QUANT_ENGINE_VERSION = "1";

export const QUANT_DEFAULT_ITERATIONS = 10_000;
export const QUANT_MAX_ITERATIONS = 50_000;

export interface QuantInputSample {
  kind: QuantInputKind;
  minimum: number;
  mostLikely: number;
  maximum: number;
  distribution: QuantDistributionKind;
}

export interface QuantSimulationOptions {
  seed: number;
  iterations: number;
}

export interface QuantLossExceedancePoint {
  threshold: number;
  exceedanceProbability: number;
}

export interface QuantTornadoBar {
  kind: QuantInputKind;
  label: string;
  lowAle: number;
  highAle: number;
  swing: number;
}

export interface QuantSimulationOutput {
  meanAnnualLoss: number;
  medianAnnualLoss: number;
  sle: number;
  aro: number;
  ale: number;
  p90AnnualLoss: number;
  p95AnnualLoss: number;
  ciLower: number;
  ciUpper: number;
  lossExceedanceCurve: QuantLossExceedancePoint[];
  sensitivityTornado: QuantTornadoBar[];
}

const INPUT_LABELS: Record<QuantInputKind, string> = {
  THREAT_EVENT_FREQUENCY: "Threat event frequency",
  VULNERABILITY: "Vulnerability",
  PRIMARY_LOSS: "Primary loss magnitude",
  SECONDARY_LOSS: "Secondary loss magnitude",
};

/** Mulberry32 PRNG for reproducible streams. */
export function createRng(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

function sampleTriangular(rng: () => number, min: number, mode: number, max: number): number {
  if (max <= min) return min;
  mode = clamp(mode, min, max);
  const u = rng();
  const fc = (mode - min) / (max - min);
  if (u < fc) return min + Math.sqrt(u * (max - min) * (mode - min));
  return max - Math.sqrt((1 - u) * (max - min) * (max - mode));
}

/** Standard PERT via Beta parameters on [min, max]. */
function samplePert(rng: () => number, min: number, mode: number, max: number): number {
  if (max <= min) return min;
  mode = clamp(mode, min, max);
  const range = max - min;
  const alpha = 1 + (4 * (mode - min)) / range;
  const beta = 1 + (4 * (max - mode)) / range;
  const y = sampleBeta(rng, alpha, beta);
  return min + y * range;
}

function sampleBeta(rng: () => number, alpha: number, beta: number): number {
  const x = sampleGamma(rng, alpha);
  const y = sampleGamma(rng, beta);
  return x / (x + y);
}

function sampleGamma(rng: () => number, shape: number): number {
  if (shape < 1) return sampleGamma(rng, shape + 1) * rng() ** (1 / shape);
  const d = shape - 1 / 3;
  const c = 1 / Math.sqrt(9 * d);
  for (;;) {
    let x: number;
    let v: number;
    do {
      x = normalSample(rng);
      v = 1 + c * x;
    } while (v <= 0);
    v = v * v * v;
    const u = rng();
    if (u < 1 - 0.0331 * (x * x) * (x * x)) return d * v;
    if (Math.log(u) < 0.5 * x * x + d * (1 - v + Math.log(v))) return d * v;
  }
}

function normalSample(rng: () => number): number {
  const u1 = rng();
  const u2 = rng();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

/** Lognormal from min/mode/max via log-space moments (mode > 0). */
function sampleLognormal(rng: () => number, min: number, mode: number, max: number): number {
  const floor = Math.max(min, 1e-9);
  const m = Math.max(mode, floor);
  const cap = Math.max(max, m);
  const mu = Math.log(m);
  const sigma = Math.max(0.05, (Math.log(cap) - Math.log(floor)) / 6);
  return clamp(Math.exp(mu + sigma * normalSample(rng)), floor, cap);
}

export function sampleInput(rng: () => number, input: QuantInputSample): number {
  const { minimum, mostLikely, maximum, distribution, kind } = input;
  let v: number;
  switch (distribution) {
    case "TRIANGULAR":
      v = sampleTriangular(rng, minimum, mostLikely, maximum);
      break;
    case "PERT":
      v = samplePert(rng, minimum, mostLikely, maximum);
      break;
    case "LOGNORMAL":
      v = sampleLognormal(rng, minimum, mostLikely, maximum);
      break;
    default:
      v = mostLikely;
  }
  if (kind === "VULNERABILITY") return clamp(v, 0, 1);
  return Math.max(0, v);
}

export function expectedTriangularMean(min: number, mode: number, max: number): number {
  return (min + mode + max) / 3;
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = clamp(Math.floor(p * (sorted.length - 1)), 0, sorted.length - 1);
  return sorted[idx]!;
}

function annualLossFromSamples(tef: number, vuln: number, primary: number, secondary: number): number {
  const lef = tef * vuln;
  const sle = primary + secondary;
  return lef * sle;
}

function deterministicAle(inputs: QuantInputSample[]): number {
  const by = Object.fromEntries(inputs.map((i) => [i.kind, i.mostLikely])) as Record<QuantInputKind, number>;
  return annualLossFromSamples(by.THREAT_EVENT_FREQUENCY, by.VULNERABILITY, by.PRIMARY_LOSS, by.SECONDARY_LOSS);
}

export function runQuantSimulation(inputs: QuantInputSample[], options: QuantSimulationOptions): QuantSimulationOutput {
  const iterations = Math.min(Math.max(1, Math.floor(options.iterations)), QUANT_MAX_ITERATIONS);
  const rng = createRng(options.seed);
  const annualLosses: number[] = [];
  let sleSum = 0;
  let lefSum = 0;

  const required: QuantInputKind[] = ["THREAT_EVENT_FREQUENCY", "VULNERABILITY", "PRIMARY_LOSS", "SECONDARY_LOSS"];
  const byKind = new Map(inputs.map((i) => [i.kind, i]));
  for (const kind of required) {
    if (!byKind.has(kind)) throw new Error(`Missing input: ${kind}`);
  }

  for (let i = 0; i < iterations; i += 1) {
    const tef = sampleInput(rng, byKind.get("THREAT_EVENT_FREQUENCY")!);
    const vuln = sampleInput(rng, byKind.get("VULNERABILITY")!);
    const plm = sampleInput(rng, byKind.get("PRIMARY_LOSS")!);
    const slm = sampleInput(rng, byKind.get("SECONDARY_LOSS")!);
    const lef = tef * vuln;
    const sle = plm + slm;
    lefSum += lef;
    sleSum += sle;
    annualLosses.push(lef * sle);
  }

  annualLosses.sort((a, b) => a - b);
  const mean = annualLosses.reduce((s, v) => s + v, 0) / iterations;
  const median = percentile(annualLosses, 0.5);
  const p90 = percentile(annualLosses, 0.9);
  const p95 = percentile(annualLosses, 0.95);
  const ciLower = percentile(annualLosses, 0.05);
  const ciUpper = percentile(annualLosses, 0.95);

  const thresholds = buildLecThresholds(annualLosses);
  const sensitivityTornado = buildTornado(inputs);

  return {
    meanAnnualLoss: mean,
    medianAnnualLoss: median,
    sle: sleSum / iterations,
    aro: lefSum / iterations,
    ale: mean,
    p90AnnualLoss: p90,
    p95AnnualLoss: p95,
    ciLower,
    ciUpper,
    lossExceedanceCurve: thresholds,
    sensitivityTornado,
  };
}

function buildLecThresholds(sortedLosses: number[]): QuantLossExceedancePoint[] {
  if (sortedLosses.length === 0) return [];
  const max = sortedLosses[sortedLosses.length - 1]!;
  const min = sortedLosses[0]!;
  const steps = 12;
  const points: QuantLossExceedancePoint[] = [];
  for (let s = 0; s <= steps; s += 1) {
    const threshold = min + ((max - min) * s) / steps;
    const exceed = sortedLosses.filter((v) => v > threshold).length / sortedLosses.length;
    points.push({ threshold, exceedanceProbability: exceed });
  }
  return points;
}

function buildTornado(inputs: QuantInputSample[]): QuantTornadoBar[] {
  const baseline = deterministicAle(inputs);
  return inputs.map((input) => {
    const lowInputs = inputs.map((i) => (i.kind === input.kind ? { ...i, mostLikely: i.minimum } : i));
    const highInputs = inputs.map((i) => (i.kind === input.kind ? { ...i, mostLikely: i.maximum } : i));
    const lowAle = deterministicAle(lowInputs);
    const highAle = deterministicAle(highInputs);
    return {
      kind: input.kind,
      label: INPUT_LABELS[input.kind],
      lowAle,
      highAle,
      swing: Math.max(Math.abs(baseline - lowAle), Math.abs(highAle - baseline)),
    };
  });
}

/** Round to `sigFigs` significant figures for display and stored summaries. */
export function roundSignificant(value: number, sigFigs = 3): number {
  if (!Number.isFinite(value) || value === 0) return 0;
  const digits = Math.floor(Math.log10(Math.abs(value))) + 1;
  const factor = 10 ** (sigFigs - digits);
  return Math.round(value * factor) / factor;
}

/**
 * Return on security investment: (baseline ALE − scenario ALE − mitigation cost) / mitigation cost × 100.
 * When cost is zero or negative, returns null.
 */
export function computeRosiPercent(baselineAle: number, scenarioAle: number, mitigationCost: number): number | null {
  if (mitigationCost <= 0) return null;
  return ((baselineAle - scenarioAle - mitigationCost) / mitigationCost) * 100;
}