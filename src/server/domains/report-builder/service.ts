import type { Prisma } from "@/generated/prisma/client";
import { recordAudit } from "@/server/audit/audit";
import { can, requirePermission } from "@/server/authz/authorize";
import type { RequestContext } from "@/server/authz/authorize";
import { getDb, type Db } from "@/server/db";
import { conflict, forbidden, notFound } from "@/server/errors";
import { allocateIdentifier } from "@/server/domains/ids";
import { REPORT_DATASET_KEYS, columnLabels, datasetFor } from "@/server/platform/reporting/datasets/registry";
import { parse } from "@/server/validation";
import { isoDay, toDate } from "@/server/validation";
import {
  createDistributionListSchema,
  createReportScheduleSchema,
  createReportTemplateSchema,
  exportReportSchema,
  reportDefinitionSchema,
  updateReportScheduleSchema,
  updateReportTemplateSchema,
} from "./rules";
import { executeReportForContext, loadTemplateDefinition, validateDefinition } from "./execute";
import { reportHtmlDocument, reportRowsToCsv, reportRowsToXlsx } from "./export";

export async function listReportBuilderCatalog(ctx: RequestContext) {
  requirePermission(ctx, "reporting.template.view");
  const datasets = REPORT_DATASET_KEYS.map((key) => {
    const spec = datasetFor(key);
    const visible = can(ctx, spec.viewPermission) && can(ctx, spec.exportPermission);
    return {
      key,
      label: spec.label,
      visible,
      columns: spec.columns,
      defaultColumns: spec.defaultColumns,
      viewPermission: spec.viewPermission,
      exportPermission: spec.exportPermission,
    };
  }).filter((d) => d.visible);
  return { datasets, canManage: can(ctx, "reporting.template.manage") };
}

export async function listReportTemplates(ctx: RequestContext) {
  requirePermission(ctx, "reporting.template.view");
  const db = getDb();
  const rows = await db.reportTemplate.findMany({
    where: { organizationId: ctx.organizationId },
    select: {
      id: true,
      templateNumber: true,
      name: true,
      description: true,
      datasetKey: true,
      definition: true,
      rowVersion: true,
      updatedAt: true,
      createdBy: { select: { name: true } },
    },
    orderBy: { updatedAt: "desc" },
  });
  return { templates: rows, canManage: can(ctx, "reporting.template.manage") };
}

export async function createReportTemplate(ctx: RequestContext, raw: unknown) {
  requirePermission(ctx, "reporting.template.manage");
  const input = parse(createReportTemplateSchema, raw);
  const dataset = datasetFor(input.datasetKey);
  if (!can(ctx, dataset.exportPermission)) throw forbidden();
  const definition = validateDefinition(dataset.key, input.definition);
  const db = getDb();
  return db.$transaction(async (tx) => {
    const templateNumber = await allocateIdentifier(tx, ctx.organizationId, "REPORT_TEMPLATE");
    const created = await tx.reportTemplate.create({
      data: {
        organizationId: ctx.organizationId,
        templateNumber,
        name: input.name,
        description: input.description,
        datasetKey: dataset.key,
        definition: definition as Prisma.InputJsonValue,
        createdById: ctx.userId,
      },
      select: { id: true, templateNumber: true },
    });
    await recordAudit(tx, ctx, {
      action: "reporting.template.created",
      recordType: "ReportTemplate",
      recordId: created.id,
      recordLabel: created.templateNumber,
      newValues: { datasetKey: dataset.key, name: input.name },
    });
    return created;
  });
}

export async function updateReportTemplate(ctx: RequestContext, templateId: string, raw: unknown) {
  requirePermission(ctx, "reporting.template.manage");
  const input = parse(updateReportTemplateSchema, raw);
  const id = templateId;
  const dataset = datasetFor(input.datasetKey);
  const definition = validateDefinition(dataset.key, input.definition);
  const db = getDb();
  return db.$transaction(async (tx) => {
    const existing = await tx.reportTemplate.findFirst({
      where: { id, organizationId: ctx.organizationId },
      select: { id: true, templateNumber: true, rowVersion: true },
    });
    if (!existing) throw notFound("Report template");
    const updated = await tx.reportTemplate.updateMany({
      where: { id, organizationId: ctx.organizationId, rowVersion: input.rowVersion },
      data: {
        name: input.name,
        description: input.description,
        datasetKey: dataset.key,
        definition: definition as Prisma.InputJsonValue,
        rowVersion: { increment: 1 },
      },
    });
    if (updated.count === 0) throw conflict("Someone else changed this template. Reload and try again.");
    await recordAudit(tx, ctx, {
      action: "reporting.template.updated",
      recordType: "ReportTemplate",
      recordId: id,
      recordLabel: existing.templateNumber,
      newValues: { name: input.name },
    });
    return { id };
  });
}

export async function listReportSchedules(ctx: RequestContext) {
  requirePermission(ctx, "reporting.template.view");
  const db = getDb();
  const schedules = await db.reportSchedule.findMany({
    where: { organizationId: ctx.organizationId },
    include: {
      template: { select: { templateNumber: true, name: true, datasetKey: true } },
      recipients: { include: { recipient: { select: { id: true, name: true, email: true } } } },
    },
    orderBy: { nextRunOn: "asc" },
  });
  return { schedules, canManage: can(ctx, "reporting.template.manage") };
}

export async function createReportSchedule(ctx: RequestContext, raw: unknown) {
  requirePermission(ctx, "reporting.template.manage");
  const input = parse(createReportScheduleSchema, raw);
  const firstRunOn = toDate(input.firstRunOn);
  const db = getDb();
  await ensureRecipients(db, ctx.organizationId, input.recipientIds);
  const template = await loadTemplateDefinition(db, ctx.organizationId, input.templateId);

  return db.$transaction(async (tx) => {
    const scheduleNumber = await allocateIdentifier(tx, ctx.organizationId, "REPORT_SCHEDULE");
    const schedule = await tx.reportSchedule.create({
      data: {
        organizationId: ctx.organizationId,
        scheduleNumber,
        title: input.title,
        templateId: template.id,
        frequency: input.frequency,
        firstRunOn,
        nextRunOn: firstRunOn,
        enabled: input.enabled,
        createdById: ctx.userId,
        recipients: {
          create: input.recipientIds.map((recipientId) => ({
            organizationId: ctx.organizationId,
            recipientId,
          })),
        },
      },
      select: { id: true, scheduleNumber: true },
    });
    await recordAudit(tx, ctx, {
      action: "reporting.schedule.created",
      recordType: "ReportSchedule",
      recordId: schedule.id,
      recordLabel: schedule.scheduleNumber,
      newValues: { templateId: template.id, recipientCount: input.recipientIds.length },
    });
    return schedule;
  });
}

export async function updateReportSchedule(ctx: RequestContext, scheduleId: string, raw: unknown) {
  requirePermission(ctx, "reporting.template.manage");
  const input = parse(updateReportScheduleSchema, raw);
  const firstRunOn = toDate(input.firstRunOn);
  const db = getDb();
  await ensureRecipients(db, ctx.organizationId, input.recipientIds);
  await loadTemplateDefinition(db, ctx.organizationId, input.templateId);

  return db.$transaction(async (tx) => {
    const existing = await tx.reportSchedule.findFirst({
      where: { id: scheduleId, organizationId: ctx.organizationId },
      select: { scheduleNumber: true, rowVersion: true },
    });
    if (!existing) throw notFound("Report schedule");
    const updated = await tx.reportSchedule.updateMany({
      where: { id: scheduleId, organizationId: ctx.organizationId, rowVersion: input.rowVersion },
      data: {
        title: input.title,
        templateId: input.templateId,
        frequency: input.frequency,
        firstRunOn,
        nextRunOn: firstRunOn,
        enabled: input.enabled,
        rowVersion: { increment: 1 },
      },
    });
    if (updated.count === 0) throw conflict("Someone else changed this schedule. Reload and try again.");
    await tx.reportScheduleRecipient.deleteMany({ where: { scheduleId, organizationId: ctx.organizationId } });
    await tx.reportScheduleRecipient.createMany({
      data: input.recipientIds.map((recipientId) => ({ organizationId: ctx.organizationId, scheduleId, recipientId })),
    });
    await recordAudit(tx, ctx, {
      action: "reporting.schedule.updated",
      recordType: "ReportSchedule",
      recordId: scheduleId,
      recordLabel: existing.scheduleNumber,
    });
    return { id: scheduleId };
  });
}

export async function listReportRunsForUser(ctx: RequestContext) {
  requirePermission(ctx, "reporting.template.view");
  const db = getDb();
  const runs = await db.reportRun.findMany({
    where: { organizationId: ctx.organizationId, recipientId: ctx.userId, status: "SUCCEEDED" },
    include: { template: { select: { templateNumber: true, name: true } }, schedule: { select: { scheduleNumber: true, title: true } } },
    orderBy: { generatedAt: "desc" },
    take: 100,
  });
  return { runs };
}

export async function getReportRunDownload(ctx: RequestContext, runId: string, format: "csv" | "xlsx") {
  requirePermission(ctx, "reporting.template.view");
  const db = getDb();
  const run = await db.reportRun.findFirst({
    where: { id: runId, organizationId: ctx.organizationId, recipientId: ctx.userId, status: "SUCCEEDED" },
    include: { template: { select: { name: true, templateNumber: true } } },
  });
  if (!run || !run.rows) throw notFound("Report run");
  const snapshot = run.inputSnapshot as { definition?: { columns?: string[]; filters?: Record<string, unknown> } };
  const columnKeys = snapshot.definition?.columns ?? [];
  const rows = run.rows as Record<string, string | number | null>[];
  const dataset = datasetFor((snapshot as { datasetKey: string }).datasetKey);
  const labels = columnLabels(dataset, columnKeys);

  await db.$transaction((tx) =>
    recordAudit(tx, ctx, {
      action: "reporting.exported",
      recordType: "ReportRun",
      recordId: run.id,
      recordLabel: run.template.templateNumber,
      newValues: {
        format,
        rowCount: run.rowCount,
        filters: snapshot.definition?.filters ?? {},
        generatedAt: run.generatedAt?.toISOString(),
      },
    }),
  );

  if (format === "csv") {
    return {
      contentType: "text/csv; charset=utf-8",
      filename: `${run.template.templateNumber}-${isoDay(run.generatedAt ?? new Date())}.csv`,
      body: `\uFEFF${reportRowsToCsv(labels, rows, columnKeys)}`,
    };
  }
  const buffer = await reportRowsToXlsx(labels, rows, columnKeys, run.template.name);
  return {
    contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    filename: `${run.template.templateNumber}-${isoDay(run.generatedAt ?? new Date())}.xlsx`,
    body: buffer,
  };
}

export async function exportAdHocReport(ctx: RequestContext, raw: unknown) {
  const input = parse(exportReportSchema, raw);
  const db = getDb();
  let datasetKey: string;
  let definition;
  let title = "Report";
  if (input.templateId) {
    requirePermission(ctx, "reporting.template.view");
    const template = await loadTemplateDefinition(db, ctx.organizationId, input.templateId);
    datasetKey = template.datasetKey;
    definition = reportDefinitionSchema.parse(template.definition);
    title = template.name;
  } else {
    requirePermission(ctx, "reporting.template.manage");
    datasetKey = input.datasetKey!;
    definition = input.definition!;
    title = `Report (${datasetKey})`;
  }
  const result = await executeReportForContext(db, ctx, { datasetKey, definition });
  const columnKeys = result.inputSnapshot.definition.columns;

  await db.$transaction((tx) =>
    recordAudit(tx, ctx, {
      action: "reporting.exported",
      recordType: "ReportTemplate",
      recordId: input.templateId ?? ctx.organizationId,
      recordLabel: title,
      newValues: {
        format: input.format,
        rowCount: result.rows.length,
        filters: result.inputSnapshot.definition.filters,
        generatedAt: result.inputSnapshot.capturedAt,
        datasetKey,
      },
    }),
  );

  if (input.format === "csv") {
    return {
      contentType: "text/csv; charset=utf-8",
      filename: `report-${isoDay(new Date())}.csv`,
      body: `\uFEFF${reportRowsToCsv(result.header, result.rows, columnKeys)}`,
    };
  }
  if (input.format === "xlsx") {
    const buffer = await reportRowsToXlsx(result.header, result.rows, columnKeys, title);
    return {
      contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      filename: `report-${isoDay(new Date())}.xlsx`,
      body: buffer,
    };
  }
  const html = reportHtmlDocument({
    title,
    generatedAt: result.inputSnapshot.capturedAt,
    filters: result.inputSnapshot.definition.filters,
    header: result.header,
    rows: result.rows,
    columnKeys,
  });
  return { contentType: "text/html; charset=utf-8", filename: `report-${isoDay(new Date())}.html`, body: html };
}

export async function listDistributionLists(ctx: RequestContext) {
  requirePermission(ctx, "reporting.template.view");
  const db = getDb();
  const lists = await db.reportDistributionList.findMany({
    where: { organizationId: ctx.organizationId },
    include: { members: { include: { user: { select: { id: true, name: true, email: true } } } } },
    orderBy: { name: "asc" },
  });
  return { lists, canManage: can(ctx, "reporting.template.manage") };
}

export async function createDistributionList(ctx: RequestContext, raw: unknown) {
  requirePermission(ctx, "reporting.template.manage");
  const input = parse(createDistributionListSchema, raw);
  const db = getDb();
  await ensureRecipients(db, ctx.organizationId, input.memberIds);
  return db.$transaction(async (tx) => {
    const listNumber = await allocateIdentifier(tx, ctx.organizationId, "REPORT_DISTRIBUTION_LIST");
    const list = await tx.reportDistributionList.create({
      data: {
        organizationId: ctx.organizationId,
        listNumber,
        name: input.name,
        createdById: ctx.userId,
        members: {
          create: input.memberIds.map((userId) => ({ organizationId: ctx.organizationId, userId })),
        },
      },
      select: { id: true, listNumber: true },
    });
    await recordAudit(tx, ctx, {
      action: "reporting.distribution_list.created",
      recordType: "ReportDistributionList",
      recordId: list.id,
      recordLabel: list.listNumber,
      newValues: { memberCount: input.memberIds.length },
    });
    return list;
  });
}

async function ensureRecipients(db: Db, organizationId: string, userIds: string[]) {
  const count = await db.user.count({ where: { organizationId, isActive: true, id: { in: userIds } } });
  if (count !== userIds.length) throw forbidden("One or more recipients are not active users in this organization.");
}