import { z } from "zod";
import type { AppetiteStatus, LifecycleStatus, RiskRating, TreatmentStrategy } from "@/generated/prisma/enums";
import { text } from "@/server/validation";

/**
 * Point-in-time position snapshots: pure rules, no database access.
 *
 * A snapshot records what the register and the dashboard showed when it was captured. It is
 * never recalculated. Comparisons read two recorded positions (or one recorded position and the
 * current register) and report differences; they do not infer anything the records do not hold.
 */

export const captureSchema = z.object({
  label: text(3, 120),
});

export interface SnapshotRiskRow {
  riskNumber: string;
  title: string;
  categoryName: string;
  lifecycleStatus: LifecycleStatus;
  residualScore: number | null;
  residualRating: RiskRating | null;
  appetiteStatus: AppetiteStatus;
  treatmentStrategy: TreatmentStrategy | null;
}

/** Metric key to value. A key that is absent was not captured; it is never read as zero. */
export type MetricValues = Record<string, number>;

export interface Position {
  metricsVersion: string;
  metrics: MetricValues;
  risks: SnapshotRiskRow[];
}

export interface MetricChange {
  key: string;
  label: string;
  from: number | null;
  to: number | null;
  /** Null unless both positions hold the metric and were computed with the same definitions. */
  delta: number | null;
}

export type TrackedField = "lifecycleStatus" | "residualScore" | "residualRating" | "appetiteStatus" | "treatmentStrategy" | "categoryName" | "title";

export interface FieldChange {
  field: TrackedField;
  from: string | number | null;
  to: string | number | null;
}

export interface RiskChange {
  riskNumber: string;
  title: string;
  changes: FieldChange[];
}

export interface RatingMovement {
  /** Rated in both positions, and the rating went up. */
  worsened: number;
  /** Rated in both positions, and the rating went down. */
  improved: number;
  /** Rated in both positions, and the rating is the same. */
  unchanged: number;
  /** Not assessed at the first position, rated at the second. Not an improvement or a deterioration. */
  newlyAssessed: number;
  /** Rated at the first position, not assessed at the second. Not treated as low. */
  noLongerAssessed: number;
}

export interface Comparison {
  /** False when the two positions were computed with different metric definitions. */
  metricsComparable: boolean;
  metricsNote: string | null;
  metrics: MetricChange[];
  added: SnapshotRiskRow[];
  removed: SnapshotRiskRow[];
  changed: RiskChange[];
  unchangedCount: number;
  ratingMovement: RatingMovement;
}

const RATING_ORDER: Record<RiskRating, number> = { LOW: 0, MODERATE: 1, HIGH: 2, CRITICAL: 3 };

const TRACKED: TrackedField[] = ["title", "categoryName", "lifecycleStatus", "residualScore", "residualRating", "appetiteStatus", "treatmentStrategy"];

export function compareRows(from: SnapshotRiskRow, to: SnapshotRiskRow): FieldChange[] {
  const changes: FieldChange[] = [];
  for (const field of TRACKED) {
    if (from[field] !== to[field]) changes.push({ field, from: from[field], to: to[field] });
  }
  return changes;
}

export function compareMetrics(
  from: Pick<Position, "metricsVersion" | "metrics">,
  to: Pick<Position, "metricsVersion" | "metrics">,
  labels: Record<string, string>,
): { comparable: boolean; note: string | null; changes: MetricChange[] } {
  const comparable = from.metricsVersion === to.metricsVersion;
  const keys = [...Object.keys(labels)];
  for (const k of [...Object.keys(from.metrics), ...Object.keys(to.metrics)]) if (!keys.includes(k)) keys.push(k);
  const changes = keys.map((key): MetricChange => {
    const a = key in from.metrics ? from.metrics[key]! : null;
    const b = key in to.metrics ? to.metrics[key]! : null;
    return { key, label: labels[key] ?? key, from: a, to: b, delta: comparable && a !== null && b !== null ? b - a : null };
  });
  return {
    comparable,
    note: comparable
      ? null
      : "These positions were computed with different metric definitions, so metric values are shown side by side but not subtracted.",
    changes,
  };
}

/** Differences between two positions. Rows are matched by risk number, which is permanent and never reused. */
export function comparePositions(from: Position, to: Position, labels: Record<string, string>): Comparison {
  const before = new Map(from.risks.map((r) => [r.riskNumber, r]));
  const after = new Map(to.risks.map((r) => [r.riskNumber, r]));

  const added = to.risks.filter((r) => !before.has(r.riskNumber)).sort(byNumber);
  const removed = from.risks.filter((r) => !after.has(r.riskNumber)).sort(byNumber);

  const changed: RiskChange[] = [];
  const movement: RatingMovement = { worsened: 0, improved: 0, unchanged: 0, newlyAssessed: 0, noLongerAssessed: 0 };
  let unchangedCount = 0;

  for (const [riskNumber, a] of before) {
    const b = after.get(riskNumber);
    if (!b) continue;
    const changes = compareRows(a, b);
    if (changes.length === 0) unchangedCount += 1;
    else changed.push({ riskNumber, title: b.title, changes });

    if (a.residualRating === null && b.residualRating !== null) movement.newlyAssessed += 1;
    else if (a.residualRating !== null && b.residualRating === null) movement.noLongerAssessed += 1;
    else if (a.residualRating !== null && b.residualRating !== null) {
      const d = RATING_ORDER[b.residualRating] - RATING_ORDER[a.residualRating];
      if (d > 0) movement.worsened += 1;
      else if (d < 0) movement.improved += 1;
      else movement.unchanged += 1;
    }
  }
  changed.sort((x, y) => x.riskNumber.localeCompare(y.riskNumber));

  const metrics = compareMetrics(from, to, labels);
  return {
    metricsComparable: metrics.comparable,
    metricsNote: metrics.note,
    metrics: metrics.changes,
    added,
    removed,
    changed,
    unchangedCount,
    ratingMovement: movement,
  };
}

function byNumber(a: SnapshotRiskRow, b: SnapshotRiskRow): number {
  return a.riskNumber.localeCompare(b.riskNumber);
}

/** Only values that are numbers are kept; anything else is dropped rather than coerced to zero. */
export function readMetricValues(raw: unknown): MetricValues {
  const out: MetricValues = {};
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    for (const [k, v] of Object.entries(raw)) if (typeof v === "number" && Number.isFinite(v)) out[k] = v;
  }
  return out;
}
