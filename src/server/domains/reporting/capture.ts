import type { Prisma } from "@/generated/prisma/client";
import type { ReportSnapshotCaptureKind, ReportSnapshotPeriod } from "@/generated/prisma/enums";
import { requireOrganizationWide, requirePermission, riskVisibilityWhere, type RequestContext } from "@/server/authz/authorize";
import type { Tx } from "@/server/db";
import { METRIC_DOMAINS, type MetricDomainKey } from "@/server/platform/metrics/registry";
import { globalFilterSchema } from "@/server/platform/metrics/global-filters";
import { workflow } from "@/server/errors";
import { parse, todayUtc } from "@/server/validation";
import { effectiveStatus, isValidAuthorization } from "@/server/domains/exception/lifecycle";
import { exceptionVisibilityWhere } from "@/server/authz/authorize";
import {
  combinedMetricsVersion,
  definitionsFromEvaluation,
  metricValuesFromEvaluation,
  type ReportExceptionRow,
  type ReportRiskRow,
} from "./rules";

const RISK_SELECT = {
  riskNumber: true,
  title: true,
  classification: true,
  category: { select: { name: true } },
  lifecycleStatus: true,
  residualScore: true,
  residualRating: true,
  appetiteStatus: true,
  treatmentStrategy: true,
} satisfies Prisma.RiskSelect;

const EXCEPTION_SELECT = {
  exceptionNumber: true,
  title: true,
  classification: true,
  status: true,
  approvedEffectiveDate: true,
  currentExpirationDate: true,
  statusBeforeClosure: true,
} satisfies Prisma.ExceptionSelect;

export interface CaptureInput {
  label: string;
  period: ReportSnapshotPeriod;
  periodEnd: Date;
  captureKind: ReportSnapshotCaptureKind;
  capturedById: string | null;
}

export interface CapturedReportSnapshot {
  metricsVersion: string;
  sections: {
    domainKey: MetricDomainKey;
    metricsVersion: string;
    definitions: unknown;
    metrics: Record<string, number | null>;
    unavailable: unknown;
  }[];
  risks: ReportRiskRow[];
  exceptions: ReportExceptionRow[];
}

/** Reads every domain's metrics and register rows at one instant inside a transaction. */
export async function readReportSnapshotContent(ctx: RequestContext, tx: Tx, now: Date, input: CaptureInput): Promise<CapturedReportSnapshot> {
  requirePermission(ctx, "reporting.snapshot.capture");
  requireOrganizationWide(ctx);
  const global = parse(globalFilterSchema, {});
  const today = todayUtc(now);
  void today;
  void input;

  const sections: CapturedReportSnapshot["sections"] = [];
  for (const domainKey of Object.keys(METRIC_DOMAINS) as MetricDomainKey[]) {
    const domain = METRIC_DOMAINS[domainKey];
    const evaluated = await domain.evaluate(ctx, global, now, { db: tx, sequential: true });
    sections.push({
      domainKey,
      metricsVersion: domain.version,
      definitions: definitionsFromEvaluation(evaluated, domain.unavailable.map((u) => ({ key: u.key, label: u.label, reason: u.reason }))),
      metrics: metricValuesFromEvaluation(evaluated),
      unavailable: domain.unavailable,
    });
  }

  const riskRows = await tx.risk.findMany({
    where: { organizationId: ctx.organizationId, isArchived: false },
    select: RISK_SELECT,
    orderBy: { riskNumber: "asc" },
  });
  const visibleRisks = await tx.risk.count({ where: { AND: [riskVisibilityWhere(ctx), { isArchived: false }] } });
  if (visibleRisks !== riskRows.length) {
    throw workflow("Your access hides risks from the register, so an organization-wide reporting snapshot cannot be produced for you.");
  }

  const exceptionRows = await tx.exception.findMany({
    where: { organizationId: ctx.organizationId, ...exceptionVisibilityWhere(ctx) },
    select: EXCEPTION_SELECT,
    orderBy: { exceptionNumber: "asc" },
  });
  const visibleExceptions = await tx.exception.count({ where: exceptionVisibilityWhere(ctx) });
  if (visibleExceptions !== exceptionRows.length) {
    throw workflow("Your access hides exceptions, so an organization-wide reporting snapshot cannot be produced for you.");
  }

  const risks: ReportRiskRow[] = riskRows.map(({ category, ...r }) => ({
    ...r,
    categoryName: category.name,
    residualScore: r.residualScore,
  }));
  const exceptions: ReportExceptionRow[] = exceptionRows.map((e) => {
    const effective = effectiveStatus(e, todayUtc(now));
    return {
      exceptionNumber: e.exceptionNumber,
      title: e.title,
      classification: e.classification,
      effectiveStatusAtCapture: effective,
      authorizedAtCapture: isValidAuthorization(e, todayUtc(now)),
    };
  });

  return { metricsVersion: combinedMetricsVersion(), sections, risks, exceptions };
}