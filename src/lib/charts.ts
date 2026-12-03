/**
 * Scales and layout for the SVG chart kit (`src/components/charts`; ADR-029). Pure, so axis and
 * bar geometry can be unit tested.
 */

/** The smallest step of 1, 2 or 5 × 10ⁿ that is at least `raw`. Counts never step by less than 1. */
export function niceStep(raw: number): number {
  if (!(raw > 0)) return 1;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const f = raw / magnitude;
  const nice = f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10;
  return Math.max(1, nice * magnitude);
}

export interface Axis {
  max: number;
  step: number;
  ticks: number[];
}

/** A value axis from 0 that covers `max` in about `target` steps. An empty chart still gets an axis of 0 to 1. */
export function valueAxis(max: number, target = 4): Axis {
  const step = niceStep(Math.max(0, max) / target);
  const top = Math.max(step, Math.ceil(Math.max(0, max) / step) * step);
  const ticks: number[] = [];
  for (let t = 0; t <= top; t += step) ticks.push(t);
  return { max: top, step, ticks };
}

/** Position of `value` along an axis of `length`, clamped to the axis. */
export function scale(value: number, axisMax: number, length: number): number {
  if (axisMax <= 0) return 0;
  return Math.min(length, Math.max(0, (value / axisMax) * length));
}

export interface Bands {
  /** Thickness of each bar. */
  size: number;
  /** Start of each bar. */
  offsets: number[];
}

/** Splits `length` into `count` bars separated by gaps of `padding` (a fraction of each slot). */
export function bands(count: number, length: number, padding = 0.25): Bands {
  if (count <= 0) return { size: 0, offsets: [] };
  const slot = length / count;
  const size = slot * (1 - padding);
  return { size, offsets: Array.from({ length: count }, (_, i) => i * slot + (slot - size) / 2) };
}

/** Segment starts and lengths for a stacked bar, in order. */
export function stack(values: number[], axisMax: number, length: number): { start: number; length: number }[] {
  let at = 0;
  return values.map((v) => {
    const start = scale(at, axisMax, length);
    at += v;
    return { start, length: scale(at, axisMax, length) - start };
  });
}

/** Shows every label when they fit, otherwise every nth, always keeping the last. */
export function labelEvery(count: number, length: number, minSpacing: number): number {
  if (count <= 1) return 1;
  return Math.max(1, Math.ceil((minSpacing * count) / length));
}

/** Truncates a label to fit a fixed column; the full text stays in the tooltip and the table. */
export function shorten(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, Math.max(1, max - 1))}…`;
}
