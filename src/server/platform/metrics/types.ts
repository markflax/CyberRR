import { createHash } from "node:crypto";

/**
 * Metric registry types (GRC platform plan, section 5.9; ADR-029). A metric belongs to one domain
 * and is defined by a filter in that domain's own register filter schema, so its value and the
 * register rows behind it come from one query definition.
 */

export type MetricKind = "actual" | "estimate" | "target" | "unavailable";
export type MetricTone = "neutral" | "critical" | "high" | "warning" | "good";

/** A register filter value as it appears in the register's address. */
export type FilterValue = string | number | true;

/** The register filter fields a global date range is applied to, for metrics about events in a period. */
export interface DateRangeKeys<F> {
  from: keyof F & string;
  to: keyof F & string;
  /** What the dates are, in a sentence: "closed", "approved". */
  event: string;
}

/** The value is the share of the population (`filters`) that also matches `numerator`. */
export interface RatioMeasure<F> {
  type: "ratio";
  numerator: Partial<F>;
  numeratorLabel: string;
  denominatorLabel: string;
}

/** The value is the mean of a per-record quantity, in days, over the population (`filters`). */
export interface AverageMeasure {
  type: "average";
  unit: "days";
  /** A quantity the domain knows how to compute per record. */
  quantity: string;
  populationLabel: string;
}

export interface MetricDefinition<F> {
  key: string;
  label: string;
  kind: MetricKind;
  tone: MetricTone;
  definition: string;
  calculation: string;
  source: string;
  period: string;
  /** The register filter. For a count it selects the rows counted; for a ratio or average, the population. */
  filters: Partial<F>;
  measure?: RatioMeasure<F> | AverageMeasure;
  dateRange?: DateRangeKeys<F>;
}

/** A metric the specification calls for that has no data source yet. Shown as unavailable, never as zero. */
export interface UnavailableMetric {
  key: string;
  label: string;
  reason: string;
}

/**
 * Fingerprint of a domain's metric definitions. A count metric contributes its key, calculation
 * and filter, exactly as the risk dashboard's `METRICS_VERSION` always has, so the fingerprint of
 * unchanged definitions never changes; ratios and averages also contribute their measure and
 * date range.
 */
export function metricsVersion<F>(metrics: readonly MetricDefinition<F>[]): string {
  const parts = metrics.map((m) =>
    m.measure || m.dateRange ? [m.key, m.calculation, m.filters, m.measure ?? null, m.dateRange ?? null] : [m.key, m.calculation, m.filters],
  );
  return createHash("sha256").update(JSON.stringify(parts)).digest("hex").slice(0, 12);
}
