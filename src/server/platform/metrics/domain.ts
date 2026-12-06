import type { z } from "zod";
import { qs } from "@/lib/format";
import { requirePermission, type RequestContext } from "@/server/authz/authorize";
import type { Permission } from "@/server/authz/permissions";
import type { Tx } from "@/server/db";
import { parse, todayUtc } from "@/server/validation";
import { applyGlobalFilters, asQuery, type DimensionMap, type GlobalDimension, type GlobalFilters, type NotApplied, type RecordDimension } from "./global-filters";
import { metricsVersion, type FilterValue, type MetricDefinition, type UnavailableMetric } from "./types";

/** The part of a database client metrics read through. A pooled client and a transaction client both satisfy it. */
export type MetricReader = Pick<
  Tx,
  | "risk"
  | "riskCategory"
  | "exception"
  | "engagementAssessment"
  | "finding"
  | "businessUnit"
  | "region"
  | "remediationAction"
  | "vendor"
  | "controlTest"
  | "obligationDetail"
  | "quantAnalysis"
  | "auditRequest"
  | "auditFindingDetail"
>;

export interface MetricDomainSpec<F> {
  key: string;
  /** Plural noun for the records counted, as in "12 exceptions". */
  noun: string;
  /** The register every figure drills down to. */
  registerPath: string;
  /** Needed to read any figure of the domain; each count also applies the register's own visibility. */
  permission: Permission;
  schema: z.ZodType<F>;
  dimensions: DimensionMap<F>;
  metrics: readonly MetricDefinition<F>[];
  unavailable: readonly UnavailableMetric[];
  count(db: MetricReader, ctx: RequestContext, filters: F, now: Date): Promise<number>;
  /** Sum and number of records of a per-record quantity, for average metrics. */
  average?(db: MetricReader, ctx: RequestContext, quantity: string, filters: F, now: Date): Promise<{ sum: number; count: number }>;
}

interface Population {
  label: string;
  value: number;
  href: string;
  filters: Record<string, FilterValue>;
}

interface EvaluatedBase {
  key: string;
  label: string;
  kind: MetricDefinition<unknown>["kind"];
  tone: MetricDefinition<unknown>["tone"];
  definition: string;
  calculation: string;
  source: string;
  period: string;
  /** The register drill-down: the rows counted, or the population of a ratio or average. */
  href: string;
  filters: Record<string, FilterValue>;
  applied: GlobalDimension[];
  notApplied: NotApplied[];
}

export type EvaluatedMetric =
  | (EvaluatedBase & { measure: "count"; value: number })
  /** Null when the population is empty: a rate of nothing is not 0%. */
  | (EvaluatedBase & { measure: "ratio"; value: number | null; numerator: Population; denominator: Population })
  | (EvaluatedBase & { measure: "average"; value: number | null; unit: "days"; sum: number; population: Population });

export interface EvaluateOptions {
  db: MetricReader;
  /** Run the queries one at a time, as a transaction connection requires. */
  sequential?: boolean;
}

export interface RegisteredMetricDomain {
  key: string;
  noun: string;
  registerPath: string;
  permission: Permission;
  version: string;
  metricKeys: readonly string[];
  unavailable: readonly UnavailableMetric[];
  /** The record dimensions this domain maps to a register filter. */
  appliesTo: readonly RecordDimension[];
  /** True when at least one figure is about events in a period. */
  usesDateRange: boolean;
  /** The filter bar controls worth offering for this domain's figures. */
  barDimensions: readonly GlobalDimension[];
  evaluate(ctx: RequestContext, global: GlobalFilters, now: Date, options: EvaluateOptions): Promise<EvaluatedMetric[]>;
  /**
   * The global filters as this domain's register filter, for figures that are not registered
   * metrics (charts, breakdowns). Parsed with the register's schema.
   */
  baseFilters(global: GlobalFilters, now: Date): { filters: Record<string, FilterValue>; notApplied: NotApplied[] };
  /** A register link for the given register filter. */
  href(filters: Record<string, FilterValue>): string;
  /** Counts records matching a register filter through the register's own query and visibility. */
  countWhere(ctx: RequestContext, filters: Record<string, FilterValue>, now: Date, db: MetricReader): Promise<number>;
}

async function run<T>(tasks: (() => Promise<T>)[], sequential: boolean): Promise<T[]> {
  if (!sequential) return Promise.all(tasks.map((t) => t()));
  const out: T[] = [];
  for (const t of tasks) out.push(await t());
  return out;
}

/** Wraps a domain's typed metric definitions as a registry entry. Everything typed by the domain's filters stays inside. */
export function defineMetricDomain<F>(spec: MetricDomainSpec<F>): RegisteredMetricDomain {
  const keys = spec.metrics.map((m) => m.key);
  if (new Set(keys).size !== keys.length) throw new Error(`Duplicate metric key in the ${spec.key} metric domain.`);
  const href = (filters: Record<string, FilterValue>) => `${spec.registerPath}${qs(filters)}`;
  const parsed = (filters: Record<string, FilterValue>) => parse(spec.schema, filters);
  const count = (db: MetricReader, ctx: RequestContext, filters: Record<string, FilterValue>, now: Date) => spec.count(db, ctx, parsed(filters), now);

  const appliesTo = (Object.entries(spec.dimensions) as [RecordDimension, unknown][]).filter(([, t]) => typeof t === "string").map(([d]) => d);
  const usesDateRange = spec.metrics.some((m) => m.dateRange);

  return {
    key: spec.key,
    noun: spec.noun,
    registerPath: spec.registerPath,
    permission: spec.permission,
    version: metricsVersion(spec.metrics),
    metricKeys: keys,
    unavailable: spec.unavailable,
    appliesTo,
    usesDateRange,
    barDimensions: [...(usesDateRange ? (["dateRange"] as const) : []), ...appliesTo],
    href,
    async countWhere(ctx, filters, now, db) {
      requirePermission(ctx, spec.permission);
      return count(db, ctx, filters, now);
    },
    baseFilters(global, now) {
      const { filters, notApplied } = applyGlobalFilters<F>({}, spec.dimensions, undefined, global, todayUtc(now));
      return { filters: asQuery(filters), notApplied: notApplied.filter((n) => n.dimension !== "dateRange") };
    },
    async evaluate(ctx, global, now, { db, sequential = false }) {
      requirePermission(ctx, spec.permission);
      const today = todayUtc(now);
      const tasks = spec.metrics.map((m) => async (): Promise<EvaluatedMetric> => {
        const { filters, applied, notApplied } = applyGlobalFilters(m.filters, spec.dimensions, m.dateRange, global, today);
        const query = asQuery(filters);
        const base: EvaluatedBase = {
          key: m.key,
          label: m.label,
          kind: m.kind,
          tone: m.tone,
          definition: m.definition,
          calculation: m.calculation,
          source: m.source,
          period: m.period,
          href: href(query),
          filters: query,
          applied,
          notApplied,
        };
        const measure = m.measure;
        if (measure?.type === "average") {
          if (!spec.average) throw new Error(`The ${spec.key} metric domain has an average metric but no average function.`);
          // The population is counted by the same read that sums the quantity, so the two always agree.
          const { sum, count: n } = await spec.average(db, ctx, measure.quantity, parsed(query), now);
          const population: Population = { label: measure.populationLabel, value: n, href: base.href, filters: query };
          return { ...base, measure: "average", value: n === 0 ? null : sum / n, unit: measure.unit, sum, population };
        }
        const total = await count(db, ctx, query, now);
        if (!measure) return { ...base, measure: "count", value: total };
        const numeratorQuery = asQuery({ ...filters, ...measure.numerator });
        const part = await count(db, ctx, numeratorQuery, now);
        return {
          ...base,
          measure: "ratio",
          value: total === 0 ? null : part / total,
          numerator: { label: measure.numeratorLabel, value: part, href: href(numeratorQuery), filters: numeratorQuery },
          denominator: { label: measure.denominatorLabel, value: total, href: base.href, filters: query },
        };
      });
      return run(tasks, sequential);
    },
  };
}
