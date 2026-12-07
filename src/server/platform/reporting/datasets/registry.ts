import { z } from "zod";
import type { RequestContext } from "@/server/authz/authorize";
import type { Permission } from "@/server/authz/permissions";
import type { Db } from "@/server/db";
import { controlScopeWhere } from "@/server/domains/control/service";
import { exceptionScopeWhere } from "@/server/domains/exception/service";
import { findingScopeWhere } from "@/server/domains/finding/service";
import { riskScopeWhere } from "@/server/domains/risk/service";
import { vendorScopeWhere } from "@/server/domains/vendor/service";
import { riskFilterSchema } from "@/server/domains/risk/schemas";
import { exceptionFilterSchema } from "@/server/domains/exception/schemas";
import { findingFilterSchema } from "@/server/domains/finding/schemas";
import { vendorFilterSchema } from "@/server/domains/vendor/schemas";
import { controlFilterSchema } from "@/server/domains/control/schemas";
import { effectiveStatus } from "@/server/domains/exception/lifecycle";
import { todayUtc, isoDay } from "@/server/validation";

export type ReportColumnType = "string" | "number" | "date";

export interface ReportColumnDef {
  key: string;
  label: string;
  type: ReportColumnType;
}

export interface ReportDatasetSpec {
  key: string;
  label: string;
  viewPermission: Permission;
  exportPermission: Permission;
  filterSchema: z.ZodType;
  columns: readonly ReportColumnDef[];
  defaultColumns: readonly string[];
  queryRows: (db: Db, ctx: RequestContext, filters: unknown, now: Date, limit: number) => Promise<Record<string, string | number | null>[]>;
}

const day = (d: Date | null | undefined) => (d ? isoDay(d) : null);

async function queryRisks(db: Db, ctx: RequestContext, filters: unknown, now: Date, limit: number) {
  const parsed = riskFilterSchema.parse(filters ?? {});
  const rows = await db.risk.findMany({
    where: riskScopeWhere(ctx, parsed, now),
    select: {
      riskNumber: true,
      title: true,
      classification: true,
      lifecycleStatus: true,
      appetiteStatus: true,
      residualScore: true,
      residualRating: true,
      inherentScore: true,
      inherentRating: true,
      dateIdentified: true,
      nextReviewDate: true,
      category: { select: { name: true } },
      owner: { select: { name: true } },
      businessUnit: { select: { name: true } },
    },
    orderBy: { riskNumber: "asc" },
    take: limit,
  });
  return rows.map((r) => ({
    riskNumber: r.riskNumber,
    title: r.title,
    classification: r.classification,
    lifecycleStatus: r.lifecycleStatus,
    appetiteStatus: r.appetiteStatus,
    residualScore: r.residualScore,
    residualRating: r.residualRating ?? null,
    inherentScore: r.inherentScore,
    inherentRating: r.inherentRating ?? null,
    category: r.category.name,
    owner: r.owner?.name ?? null,
    businessUnit: r.businessUnit?.name ?? null,
    dateIdentified: day(r.dateIdentified),
    nextReviewDate: day(r.nextReviewDate),
  }));
}

async function queryExceptions(db: Db, ctx: RequestContext, filters: unknown, now: Date, limit: number) {
  const today = todayUtc(now);
  const parsed = exceptionFilterSchema.parse(filters ?? {});
  const rows = await db.exception.findMany({
    where: exceptionScopeWhere(ctx, parsed, today),
    select: {
      exceptionNumber: true,
      title: true,
      classification: true,
      status: true,
      approvedEffectiveDate: true,
      currentExpirationDate: true,
      category: { select: { name: true } },
      riskOwner: { select: { name: true } },
    },
    orderBy: { exceptionNumber: "asc" },
    take: limit,
  });
  return rows.map((r) => ({
    exceptionNumber: r.exceptionNumber,
    title: r.title,
    classification: r.classification,
    status: r.status,
    effectiveStatus: effectiveStatus(r, today),
    category: r.category.name,
    riskOwner: r.riskOwner?.name ?? null,
    approvedEffectiveDate: day(r.approvedEffectiveDate),
    currentExpirationDate: day(r.currentExpirationDate),
  }));
}

async function queryFindings(db: Db, ctx: RequestContext, filters: unknown, _now: Date, limit: number) {
  const parsed = findingFilterSchema.parse(filters ?? {});
  const rows = await db.finding.findMany({
    where: findingScopeWhere(ctx, parsed),
    select: {
      findingNumber: true,
      title: true,
      severity: true,
      kind: true,
      status: true,
      targetDate: true,
      owner: { select: { name: true } },
    },
    orderBy: { findingNumber: "asc" },
    take: limit,
  });
  return rows.map((r) => ({
    findingNumber: r.findingNumber,
    title: r.title,
    severity: r.severity,
    kind: r.kind,
    status: r.status,
    owner: r.owner?.name ?? null,
    targetDate: day(r.targetDate),
  }));
}

async function queryVendors(db: Db, ctx: RequestContext, filters: unknown, _now: Date, limit: number) {
  const parsed = vendorFilterSchema.parse(filters ?? {});
  const where = await vendorScopeWhere(ctx, parsed);
  const rows = await db.vendor.findMany({
    where,
    select: {
      vendorNumber: true,
      legalName: true,
      tier: true,
      lifecycleStatus: true,
      inherentRiskRating: true,
      relationshipManager: { select: { name: true } },
      vendorCriticality: true,
    },
    orderBy: { vendorNumber: "asc" },
    take: limit,
  });
  return rows.map((r) => ({
    vendorNumber: r.vendorNumber,
    legalName: r.legalName,
    vendorCriticality: r.vendorCriticality ?? null,
    lifecycleStatus: r.lifecycleStatus,
    inherentRiskRating: r.inherentRiskRating ?? null,
    relationshipManager: r.relationshipManager?.name ?? null,
  }));
}

async function queryControls(db: Db, ctx: RequestContext, filters: unknown, _now: Date, limit: number) {
  const parsed = controlFilterSchema.parse(filters ?? {});
  const rows = await db.control.findMany({
    where: controlScopeWhere(ctx, parsed),
    select: {
      controlCode: true,
      name: true,
      domain: true,
      implementationStatus: true,
      nature: true,
      automation: true,
      owner: { select: { name: true } },
    },
    orderBy: { controlCode: "asc" },
    take: limit,
  });
  return rows.map((r) => ({
    controlCode: r.controlCode,
    name: r.name,
    domain: r.domain ?? null,
    implementationStatus: r.implementationStatus,
    nature: r.nature,
    automation: r.automation,
    owner: r.owner?.name ?? null,
  }));
}

export const REPORT_DATASETS = {
  risks: {
    key: "risks",
    label: "Risk register",
    viewPermission: "risk.view",
    exportPermission: "risk.export",
    filterSchema: riskFilterSchema,
    defaultColumns: ["riskNumber", "title", "classification", "residualRating", "residualScore", "appetiteStatus", "owner", "category"],
    columns: [
      { key: "riskNumber", label: "Risk ID", type: "string" },
      { key: "title", label: "Title", type: "string" },
      { key: "classification", label: "Classification", type: "string" },
      { key: "lifecycleStatus", label: "Lifecycle", type: "string" },
      { key: "appetiteStatus", label: "Appetite", type: "string" },
      { key: "residualScore", label: "Residual score", type: "number" },
      { key: "residualRating", label: "Residual rating", type: "string" },
      { key: "inherentScore", label: "Inherent score", type: "number" },
      { key: "inherentRating", label: "Inherent rating", type: "string" },
      { key: "category", label: "Category", type: "string" },
      { key: "owner", label: "Owner", type: "string" },
      { key: "businessUnit", label: "Business unit", type: "string" },
      { key: "dateIdentified", label: "Date identified", type: "date" },
      { key: "nextReviewDate", label: "Next review", type: "date" },
    ],
    queryRows: queryRisks,
  },
  exceptions: {
    key: "exceptions",
    label: "Exceptions",
    viewPermission: "exception.view",
    exportPermission: "exception.export",
    filterSchema: exceptionFilterSchema,
    defaultColumns: ["exceptionNumber", "title", "effectiveStatus", "classification", "category", "riskOwner"],
    columns: [
      { key: "exceptionNumber", label: "Exception ID", type: "string" },
      { key: "title", label: "Title", type: "string" },
      { key: "classification", label: "Classification", type: "string" },
      { key: "status", label: "Status", type: "string" },
      { key: "effectiveStatus", label: "Effective status", type: "string" },
      { key: "category", label: "Category", type: "string" },
      { key: "riskOwner", label: "Risk owner", type: "string" },
      { key: "approvedEffectiveDate", label: "Effective from", type: "date" },
      { key: "currentExpirationDate", label: "Expires", type: "date" },
    ],
    queryRows: queryExceptions,
  },
  findings: {
    key: "findings",
    label: "Findings",
    viewPermission: "finding.view",
    exportPermission: "finding.export",
    filterSchema: findingFilterSchema,
    defaultColumns: ["findingNumber", "title", "severity", "kind", "status", "owner", "targetDate"],
    columns: [
      { key: "findingNumber", label: "Finding ID", type: "string" },
      { key: "title", label: "Title", type: "string" },
      { key: "severity", label: "Severity", type: "string" },
      { key: "kind", label: "Kind", type: "string" },
      { key: "status", label: "Status", type: "string" },
      { key: "owner", label: "Owner", type: "string" },
      { key: "targetDate", label: "Target date", type: "date" },
    ],
    queryRows: queryFindings,
  },
  vendors: {
    key: "vendors",
    label: "Vendors",
    viewPermission: "vendor.view",
    exportPermission: "vendor.export",
    filterSchema: vendorFilterSchema,
    defaultColumns: ["vendorNumber", "legalName", "vendorCriticality", "lifecycleStatus", "inherentRiskRating", "relationshipManager"],
    columns: [
      { key: "vendorNumber", label: "Vendor ID", type: "string" },
      { key: "legalName", label: "Legal name", type: "string" },
      { key: "vendorCriticality", label: "Criticality", type: "string" },
      { key: "lifecycleStatus", label: "Lifecycle", type: "string" },
      { key: "inherentRiskRating", label: "Inherent risk", type: "string" },
      { key: "relationshipManager", label: "Relationship manager", type: "string" },
    ],
    queryRows: queryVendors,
  },
  controls: {
    key: "controls",
    label: "Controls",
    viewPermission: "control.view",
    exportPermission: "control.export",
    filterSchema: controlFilterSchema,
    defaultColumns: ["controlCode", "name", "domain", "implementationStatus", "owner"],
    columns: [
      { key: "controlCode", label: "Control ID", type: "string" },
      { key: "name", label: "Name", type: "string" },
      { key: "domain", label: "Domain", type: "string" },
      { key: "implementationStatus", label: "Implementation", type: "string" },
      { key: "nature", label: "Nature", type: "string" },
      { key: "automation", label: "Automation", type: "string" },
      { key: "owner", label: "Owner", type: "string" },
    ],
    queryRows: queryControls,
  },
} as const satisfies Record<string, ReportDatasetSpec>;

export type ReportDatasetKey = keyof typeof REPORT_DATASETS;

export const REPORT_DATASET_KEYS = Object.keys(REPORT_DATASETS) as ReportDatasetKey[];

export function datasetFor(key: string): ReportDatasetSpec {
  const spec = REPORT_DATASETS[key as ReportDatasetKey];
  if (!spec) throw new Error(`Unknown report dataset: ${key}`);
  return spec;
}

export function columnLabels(dataset: ReportDatasetSpec, keys: readonly string[]): string[] {
  const byKey = Object.fromEntries(dataset.columns.map((c) => [c.key, c.label]));
  return keys.map((k) => byKey[k] ?? k);
}

/** Sort and optionally group rows in memory using template definition. */
export function shapeReportRows(
  rows: Record<string, string | number | null>[],
  definition: { columns: string[]; sort?: { column: string; direction: "asc" | "desc" }[]; groupBy?: string },
): Record<string, string | number | null>[] {
  const out = [...rows];
  const sorts = definition.sort ?? [];
  if (sorts.length > 0) {
    out.sort((a, b) => {
      for (const { column, direction } of sorts) {
        const av = a[column];
        const bv = b[column];
        if (av === bv) continue;
        const cmp = av == null ? -1 : bv == null ? 1 : av < bv ? -1 : av > bv ? 1 : 0;
        if (cmp !== 0) return direction === "desc" ? -cmp : cmp;
      }
      return 0;
    });
  }
  if (definition.groupBy) {
    const key = definition.groupBy;
    out.sort((a, b) => {
      const av = a[key];
      const bv = b[key];
      const cmp = String(av ?? "").localeCompare(String(bv ?? ""));
      if (cmp !== 0) return cmp;
      return 0;
    });
  }
  const allowed = new Set(definition.columns);
  return out.map((row) => {
    const shaped: Record<string, string | number | null> = {};
    for (const col of definition.columns) {
      if (allowed.has(col)) shaped[col] = row[col] ?? null;
    }
    return shaped;
  });
}