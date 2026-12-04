import type { Prisma } from "@/generated/prisma/client";
import { recordAudit } from "@/server/audit/audit";
import { can, requirePermission, type RequestContext } from "@/server/authz/authorize";
import { getDb, type Tx } from "@/server/db";
import { conflict, notFound, validation } from "@/server/errors";
import { allocateIdentifier } from "@/server/domains/ids";
import { parse, todayUtc, toDate } from "@/server/validation";
import { materializeAssessmentsForTargets } from "./materialize";
import {
  campaignCloseSchema,
  campaignCreateSchema,
  campaignLaunchSchema,
  campaignTargetsSchema,
  scheduleCreateSchema,
  scheduleUpdateSchema,
} from "./schemas";
import { campaignDueProblem, scheduleFirstRunProblem } from "./rules";

const stale = () => conflict("This record changed while you were working on it. Reload the page and try again.");
const PERSON = { select: { id: true, name: true } } as const;

async function validateTargets(tx: Tx, organizationId: string, targets: { targetKind: string; targetId: string }[]) {
  for (const t of targets) {
    if (t.targetKind === "BUSINESS_UNIT") {
      const ok = await tx.businessUnit.count({ where: { id: t.targetId, organizationId } });
      if (!ok) throw validation("Some fields need attention.", [{ path: "targets", message: "One business unit is not part of this organization." }]);
    } else if (t.targetKind === "ASSET") {
      const ok = await tx.asset.count({ where: { id: t.targetId, organizationId } });
      if (!ok) throw validation("Some fields need attention.", [{ path: "targets", message: "One asset is not part of this organization." }]);
    } else {
      const ok = await tx.businessProcess.count({ where: { id: t.targetId, organizationId } });
      if (!ok) throw validation("Some fields need attention.", [{ path: "targets", message: "One process is not part of this organization." }]);
    }
  }
}

export async function listCampaigns(ctx: RequestContext) {
  requirePermission(ctx, "engagement.view");
  const rows = await getDb().assessmentCampaign.findMany({
    where: { organizationId: ctx.organizationId },
    orderBy: { createdAt: "desc" },
    take: 100,
    select: {
      id: true,
      campaignNumber: true,
      title: true,
      templateId: true,
      template: { select: { templateNumber: true, name: true } },
      launchedAt: true,
      closedAt: true,
      assessmentDueOn: true,
      rowVersion: true,
      _count: { select: { targets: true, issuances: true } },
      launchedBy: PERSON,
    },
  });
  return { rows, can: { manage: can(ctx, "engagement.manage") } };
}

export async function createCampaignDraft(ctx: RequestContext, raw: unknown) {
  requirePermission(ctx, "engagement.manage");
  const input = parse(campaignCreateSchema, raw);
  const db = getDb();
  const template = await db.assessmentTemplate.findFirst({
    where: { id: input.templateId, organizationId: ctx.organizationId },
    select: { id: true },
  });
  if (!template) throw validation("Some fields need attention.", [{ path: "templateId", message: "Choose a template of this organization." }]);
  if (input.assessmentDueOn) {
    const problem = campaignDueProblem(toDate(input.assessmentDueOn), todayUtc());
    if (problem) throw validation("Some fields need attention.", [{ path: "assessmentDueOn", message: problem }]);
  }
  return db.$transaction(async (tx) => {
    const campaignNumber = await allocateIdentifier(tx, ctx.organizationId, "ASSESSMENT_CAMPAIGN");
    const created = await tx.assessmentCampaign.create({
      data: {
        organizationId: ctx.organizationId,
        campaignNumber,
        title: input.title,
        templateId: input.templateId,
        message: input.message ?? null,
        assessmentDueOn: input.assessmentDueOn ? toDate(input.assessmentDueOn) : null,
        reassessmentMonths: input.reassessmentMonths ?? null,
      },
      select: { id: true, campaignNumber: true, rowVersion: true },
    });
    await recordAudit(tx, ctx, {
      action: "campaign.created",
      recordType: "AssessmentCampaign",
      recordId: created.id,
      recordLabel: `${campaignNumber}: ${input.title}`,
      newValues: { templateId: input.templateId },
    });
    return created;
  });
}

export async function setCampaignTargets(ctx: RequestContext, campaignId: string, raw: unknown) {
  requirePermission(ctx, "engagement.manage");
  const input = parse(campaignTargetsSchema, raw);
  return getDb().$transaction(async (tx) => {
    const campaign = await tx.assessmentCampaign.findFirst({
      where: { id: campaignId, organizationId: ctx.organizationId },
      select: { id: true, launchedAt: true, rowVersion: true, campaignNumber: true, title: true },
    });
    if (!campaign) throw notFound("Campaign");
    if (campaign.launchedAt) throw conflict("This campaign is already launched.");
    if (campaign.rowVersion !== input.rowVersion) throw stale();
    await validateTargets(tx, ctx.organizationId, input.targets);
    await tx.assessmentCampaignTarget.deleteMany({ where: { campaignId: campaign.id } });
    await tx.assessmentCampaignTarget.createMany({
      data: input.targets.map((t) => ({
        organizationId: ctx.organizationId,
        campaignId: campaign.id,
        targetKind: t.targetKind,
        targetId: t.targetId,
      })),
    });
    const updated = await tx.assessmentCampaign.update({
      where: { id: campaign.id },
      data: { rowVersion: { increment: 1 } },
      select: { rowVersion: true },
    });
    await recordAudit(tx, ctx, {
      action: "campaign.targets_set",
      recordType: "AssessmentCampaign",
      recordId: campaign.id,
      recordLabel: `${campaign.campaignNumber}: ${campaign.title}`,
      newValues: { targets: input.targets.length },
    });
    return { rowVersion: updated.rowVersion };
  });
}

export async function launchCampaign(ctx: RequestContext, campaignId: string, raw: unknown, now: Date = new Date()) {
  requirePermission(ctx, "engagement.manage");
  const input = parse(campaignLaunchSchema, raw);
  const dueOn = toDate(input.assessmentDueOn);
  const dueProblem = campaignDueProblem(dueOn, todayUtc(now));
  if (dueProblem) throw validation("Some fields need attention.", [{ path: "assessmentDueOn", message: dueProblem }]);

  return getDb().$transaction(
    async (tx) => {
      const campaign = await tx.assessmentCampaign.findFirst({
        where: { id: campaignId, organizationId: ctx.organizationId },
        select: {
          id: true,
          campaignNumber: true,
          title: true,
          templateId: true,
          rowVersion: true,
          launchedAt: true,
          template: { select: { assessmentType: true } },
          targets: { select: { targetKind: true, targetId: true } },
        },
      });
      if (!campaign) throw notFound("Campaign");
      if (campaign.launchedAt) throw conflict("This campaign is already launched.");
      if (campaign.rowVersion !== input.rowVersion) throw stale();
      if (campaign.targets.length === 0) throw validation("Some fields need attention.", [{ path: "targets", message: "Add targets before launching." }]);

      const pub = await tx.templatePublication.findFirst({
        where: { id: input.templatePublicationId, templateId: campaign.templateId, organizationId: ctx.organizationId },
        select: { id: true, version: true },
      });
      if (!pub) throw validation("Some fields need attention.", [{ path: "templatePublicationId", message: "Choose a published version of this template." }]);

      await tx.assessmentCampaign.update({
        where: { id: campaign.id },
        data: {
          launchedAt: now,
          launchedById: ctx.userId,
          templatePublicationId: pub.id,
          assessmentDueOn: dueOn,
          reassessmentMonths: input.reassessmentMonths ?? null,
          rowVersion: { increment: 1 },
        },
      });

      const result = await materializeAssessmentsForTargets(tx, { kind: "person", ctx }, {
        organizationId: ctx.organizationId,
        templateId: campaign.templateId,
        templatePublicationId: pub.id,
        templatePublicationVersion: pub.version,
        assessmentType: campaign.template.assessmentType,
        titlePrefix: campaign.title,
        dueOn,
        reassessmentMonths: input.reassessmentMonths ?? null,
        campaignId: campaign.id,
        targets: campaign.targets,
      });

      await recordAudit(tx, ctx, {
        action: "campaign.launched",
        recordType: "AssessmentCampaign",
        recordId: campaign.id,
        recordLabel: `${campaign.campaignNumber}: ${campaign.title}`,
        newValues: { assessmentsCreated: result.created, assessmentsSkipped: result.skipped, templatePublicationVersion: pub.version },
      });
      return { ...result, campaignId: campaign.id };
    },
    { timeout: 60_000 },
  );
}

export async function closeCampaign(ctx: RequestContext, raw: unknown, now: Date = new Date()) {
  requirePermission(ctx, "engagement.manage");
  const input = parse(campaignCloseSchema, raw);
  return getDb().$transaction(async (tx) => {
    const campaign = await tx.assessmentCampaign.findFirst({
      where: { id: input.campaignId, organizationId: ctx.organizationId },
      select: { id: true, campaignNumber: true, title: true, launchedAt: true, closedAt: true, rowVersion: true },
    });
    if (!campaign) throw notFound("Campaign");
    if (!campaign.launchedAt) throw conflict("Launch the campaign before closing it.");
    if (campaign.closedAt) throw conflict("This campaign is already closed.");
    if (campaign.rowVersion !== input.rowVersion) throw stale();
    await tx.assessmentCampaign.update({
      where: { id: campaign.id },
      data: { closedAt: now, closedById: ctx.userId, closeReason: input.reason, rowVersion: { increment: 1 } },
    });
    await recordAudit(tx, ctx, {
      action: "campaign.closed",
      recordType: "AssessmentCampaign",
      recordId: campaign.id,
      recordLabel: `${campaign.campaignNumber}: ${campaign.title}`,
      rationale: input.reason,
    });
    return { id: campaign.id };
  });
}

export async function listSchedules(ctx: RequestContext) {
  requirePermission(ctx, "engagement.view");
  const rows = await getDb().assessmentSchedule.findMany({
    where: { organizationId: ctx.organizationId },
    orderBy: { nextRunOn: "asc" },
    take: 100,
    select: {
      id: true,
      scheduleNumber: true,
      title: true,
      frequency: true,
      firstRunOn: true,
      nextRunOn: true,
      enabled: true,
      assessmentDueDays: true,
      rowVersion: true,
      templateId: true,
      template: { select: { templateNumber: true, name: true } },
      _count: { select: { targets: true, issuances: true } },
      createdBy: PERSON,
    },
  });
  return { rows, can: { manage: can(ctx, "engagement.manage") } };
}

export async function createSchedule(ctx: RequestContext, raw: unknown, now: Date = new Date()) {
  requirePermission(ctx, "engagement.manage");
  const input = parse(scheduleCreateSchema, raw);
  const firstRun = toDate(input.firstRunOn);
  const firstProblem = scheduleFirstRunProblem(firstRun, todayUtc(now));
  if (firstProblem) throw validation("Some fields need attention.", [{ path: "firstRunOn", message: firstProblem }]);

  const db = getDb();
  const template = await db.assessmentTemplate.findFirst({
    where: { id: input.templateId, organizationId: ctx.organizationId },
    select: { id: true, publications: { orderBy: { version: "desc" }, take: 1, select: { id: true } } },
  });
  if (!template) throw validation("Some fields need attention.", [{ path: "templateId", message: "Choose a template of this organization." }]);
  if (!template.publications[0]) throw conflict("Publish the template before creating a schedule.");

  return db.$transaction(async (tx) => {
    await validateTargets(tx, ctx.organizationId, input.targets);
    const scheduleNumber = await allocateIdentifier(tx, ctx.organizationId, "ASSESSMENT_SCHEDULE");
    const created = await tx.assessmentSchedule.create({
      data: {
        organizationId: ctx.organizationId,
        scheduleNumber,
        title: input.title,
        templateId: input.templateId,
        frequency: input.frequency,
        firstRunOn: firstRun,
        nextRunOn: firstRun,
        assessmentDueDays: input.assessmentDueDays,
        reassessmentMonths: input.reassessmentMonths ?? null,
        createdById: ctx.userId,
      },
      select: { id: true, scheduleNumber: true, rowVersion: true },
    });
    await tx.assessmentScheduleTarget.createMany({
      data: input.targets.map((t) => ({
        organizationId: ctx.organizationId,
        scheduleId: created.id,
        targetKind: t.targetKind,
        targetId: t.targetId,
      })),
    });
    await recordAudit(tx, ctx, {
      action: "schedule.created",
      recordType: "AssessmentSchedule",
      recordId: created.id,
      recordLabel: `${scheduleNumber}: ${input.title}`,
      newValues: { frequency: input.frequency, targets: input.targets.length },
    });
    return created;
  });
}

export async function updateSchedule(ctx: RequestContext, scheduleId: string, raw: unknown) {
  requirePermission(ctx, "engagement.manage");
  const input = parse(scheduleUpdateSchema, raw);
  return getDb().$transaction(async (tx) => {
    const schedule = await tx.assessmentSchedule.findFirst({
      where: { id: scheduleId, organizationId: ctx.organizationId },
      select: { id: true, scheduleNumber: true, title: true, rowVersion: true },
    });
    if (!schedule) throw notFound("Schedule");
    if (schedule.rowVersion !== input.rowVersion) throw stale();
    if (input.targets) await validateTargets(tx, ctx.organizationId, input.targets);
    const data: Prisma.AssessmentScheduleUpdateInput = { rowVersion: { increment: 1 } };
    if (input.title !== undefined) data.title = input.title;
    if (input.enabled !== undefined) data.enabled = input.enabled;
    if (input.assessmentDueDays !== undefined) data.assessmentDueDays = input.assessmentDueDays;
    if (input.reassessmentMonths !== undefined) data.reassessmentMonths = input.reassessmentMonths;
    await tx.assessmentSchedule.update({ where: { id: schedule.id }, data });
    if (input.targets) {
      await tx.assessmentScheduleTarget.deleteMany({ where: { scheduleId: schedule.id } });
      await tx.assessmentScheduleTarget.createMany({
        data: input.targets.map((t) => ({
          organizationId: ctx.organizationId,
          scheduleId: schedule.id,
          targetKind: t.targetKind,
          targetId: t.targetId,
        })),
      });
    }
    await recordAudit(tx, ctx, {
      action: "schedule.updated",
      recordType: "AssessmentSchedule",
      recordId: schedule.id,
      recordLabel: `${schedule.scheduleNumber}: ${schedule.title}`,
    });
    return { id: schedule.id };
  });
}

export async function getCampaignFormOptions(ctx: RequestContext) {
  requirePermission(ctx, "engagement.manage");
  const db = getDb();
  const [templates, units, assets, processes] = await Promise.all([
    db.assessmentTemplate.findMany({
      where: { organizationId: ctx.organizationId, publications: { some: {} } },
      select: { id: true, templateNumber: true, name: true, publications: { orderBy: { version: "desc" }, select: { id: true, version: true } } },
      orderBy: { templateNumber: "asc" },
    }),
    db.businessUnit.findMany({ where: { organizationId: ctx.organizationId }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    db.asset.findMany({ where: { organizationId: ctx.organizationId, status: "ACTIVE" }, select: { id: true, assetNumber: true, name: true }, orderBy: { name: "asc" }, take: 500 }),
    db.businessProcess.findMany({ where: { organizationId: ctx.organizationId, status: "ACTIVE" }, select: { id: true, processNumber: true, name: true }, orderBy: { name: "asc" }, take: 500 }),
  ]);
  return { templates, units, assets, processes };
}