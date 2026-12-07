import type { RequestContext } from "@/server/authz/authorize";
import { can, requirePermission } from "@/server/authz/authorize";
import type { Db } from "@/server/db";
import { AppError, forbidden, notFound } from "@/server/errors";
import { columnLabels, datasetFor, shapeReportRows } from "@/server/platform/reporting/datasets/registry";
import { reportDefinitionSchema, type ReportDefinition } from "./rules";

const ROW_LIMIT = 10_000;

export interface ReportInputSnapshot {
  datasetKey: string;
  definition: ReportDefinition;
  generatedForUserId: string;
  capturedAt: string;
}

export function validateDefinition(datasetKey: string, definition: ReportDefinition): ReportDefinition {
  const dataset = datasetFor(datasetKey);
  const def = reportDefinitionSchema.parse(definition);
  const allowed = new Set(dataset.columns.map((c) => c.key));
  for (const col of def.columns) {
    if (!allowed.has(col)) throw new AppError("FORBIDDEN", `Column ${col} is not available on ${dataset.label}.`);
  }
  if (def.groupBy && !allowed.has(def.groupBy)) throw new AppError("FORBIDDEN", "That grouping column is not available.");
  for (const rule of def.sort ?? []) {
    if (!allowed.has(rule.column)) throw new AppError("FORBIDDEN", "That sort column is not available.");
  }
  const filters = dataset.filterSchema.parse(def.filters ?? {});
  return { ...def, filters: filters as Record<string, unknown> };
}

export async function executeReportForContext(
  db: Db,
  ctx: RequestContext,
  input: { datasetKey: string; definition: ReportDefinition; now?: Date },
): Promise<{ rows: Record<string, string | number | null>[]; header: string[]; inputSnapshot: ReportInputSnapshot }> {
  const dataset = datasetFor(input.datasetKey);
  if (!can(ctx, dataset.viewPermission)) throw forbidden();
  requirePermission(ctx, dataset.exportPermission);
  const definition = validateDefinition(dataset.key, input.definition);
  const raw = await dataset.queryRows(db, ctx, definition.filters, input.now ?? new Date(), ROW_LIMIT);
  const rows = shapeReportRows(raw, definition);
  const header = columnLabels(dataset, definition.columns);
  return {
    rows,
    header,
    inputSnapshot: {
      datasetKey: dataset.key,
      definition,
      generatedForUserId: ctx.userId,
      capturedAt: (input.now ?? new Date()).toISOString(),
    },
  };
}

export async function loadTemplateDefinition(db: Db, organizationId: string, templateId: string) {
  const template = await db.reportTemplate.findFirst({
    where: { id: templateId, organizationId },
    select: { id: true, datasetKey: true, definition: true, name: true, templateNumber: true },
  });
  if (!template) throw notFound("Report template");
  return template;
}