import { createHash } from "node:crypto";
import { z } from "zod";
import type { Classification, ExceptionStatus, LifecycleStatus, RiskRating, TreatmentStrategy } from "@/generated/prisma/enums";
import type { AppetiteStatus } from "@/generated/prisma/enums";
import { METRIC_DOMAINS, type MetricDomainKey } from "@/server/platform/metrics/registry";
import type { EvaluatedMetric } from "@/server/platform/metrics/domain";
import { text } from "@/server/validation";
import { readMetricValues, type MetricChange, compareMetrics } from "@/server/domains/snapshot/rules";

export const REPORTING_DOMAIN_KEYS = Object.keys(METRIC_DOMAINS) as MetricDomainKey[];

export interface SectionDefinitions {
  metrics: { key: string; label: string; calculation: string }[];
  unavailable: { key: string; label: string; reason: string }[];
}

export interface CapturedSection {
  domainKey: MetricDomainKey;
  metricsVersion: string;
  definitions: SectionDefinitions;
  metrics: Record<string, number | null>;
  unavailable: SectionDefinitions["unavailable"];
}

export interface ReportRiskRow {
  riskNumber: string;
  title: string;
  classification: Classification;
  categoryName: string;
  lifecycleStatus: LifecycleStatus;
  residualScore: number | null;
  residualRating: RiskRating | null;
  appetiteStatus: AppetiteStatus;
  treatmentStrategy: TreatmentStrategy | null;
}

export interface ReportExceptionRow {
  exceptionNumber: string;
  title: string;
  classification: Classification;
  effectiveStatusAtCapture: ExceptionStatus;
  authorizedAtCapture: boolean;
}

/** Combined fingerprint across every registered metric domain. */
export function combinedMetricsVersion(): string {
  const parts = Object.fromEntries(REPORTING_DOMAIN_KEYS.map((k) => [k, METRIC_DOMAINS[k].version]));
  return createHash("sha256").update(JSON.stringify(parts)).digest("hex").slice(0, 12);
}

export function metricValuesFromEvaluation(metrics: EvaluatedMetric[]): Record<string, number | null> {
  const out: Record<string, number | null> = {};
  for (const m of metrics) {
    if (m.measure === "count") out[m.key] = m.value;
    else out[m.key] = m.value;
  }
  return out;
}

/** Rich definitions from evaluated metrics (labels and calculations shown in the UI). */
export function definitionsFromEvaluation(metrics: EvaluatedMetric[], unavailable: SectionDefinitions["unavailable"]): SectionDefinitions {
  return {
    metrics: metrics.map((m) => ({
      key: m.key,
      label: m.label,
      calculation: m.calculation,
    })),
    unavailable,
  };
}

export const captureReportSnapshotSchema = z.object({
  label: text(3, 120),
  period: z.enum(["AD_HOC", "MONTHLY", "QUARTERLY", "YEARLY"]).default("AD_HOC"),
});

export interface SectionComparison {
  domainKey: string;
  metricsComparable: boolean;
  metricsNote: string | null;
  metrics: MetricChange[];
}

export function compareSections(
  from: { metricsVersion: string; metrics: unknown },
  to: { metricsVersion: string; metrics: unknown },
  labels: Record<string, string>,
): Omit<SectionComparison, "domainKey"> {
  const a = readMetricValues(from.metrics);
  const b = readMetricValues(to.metrics);
  const result = compareMetrics({ metricsVersion: from.metricsVersion, metrics: a }, { metricsVersion: to.metricsVersion, metrics: b }, labels);
  return { metricsComparable: result.comparable, metricsNote: result.note, metrics: result.changes };
}

export function periodLabel(period: "MONTHLY" | "QUARTERLY" | "YEARLY", periodEnd: Date): string {
  const y = periodEnd.getUTCFullYear();
  const m = periodEnd.getUTCMonth();
  if (period === "YEARLY") return `${y} annual`;
  if (period === "QUARTERLY") {
    const q = Math.floor(m / 3) + 1;
    return `${y} Q${q}`;
  }
  return `${y}-${String(m + 1).padStart(2, "0")} monthly`;
}

/** Last day of the previous calendar month (UTC). */
export function previousMonthEnd(today: Date): Date {
  return new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 0));
}

/** Last day of the previous calendar quarter (UTC). */
export function previousQuarterEnd(today: Date): Date {
  const m = today.getUTCMonth();
  const qStartMonth = Math.floor(m / 3) * 3;
  return new Date(Date.UTC(today.getUTCFullYear(), qStartMonth, 0));
}