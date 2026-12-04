import type { AssessmentCampaignTargetKind, Prisma } from "@/generated/prisma/client";
import { recordAudit, recordSystemAudit, type SystemContext } from "@/server/audit/audit";
import type { RequestContext } from "@/server/authz/authorize";
import type { Tx } from "@/server/db";
import { allocateIdentifier } from "@/server/domains/ids";
import { getActiveScoringDefinition } from "@/server/domains/scoring/repository";
import { scheduleDueOn } from "./rules";

export interface TargetRef {
  targetKind: AssessmentCampaignTargetKind;
  targetId: string;
}

export interface MaterializeInput {
  organizationId: string;
  templateId: string;
  templatePublicationId: string;
  templatePublicationVersion: number;
  assessmentType: string;
  titlePrefix: string;
  dueOn: Date | null;
  reassessmentMonths: number | null;
  campaignId?: string;
  scheduleId?: string;
  scheduleRunOn?: Date;
  targets: readonly TargetRef[];
}

interface ScopedTarget {
  titleSuffix: string;
  businessUnitId: string | null;
  legalEntityId: string | null;
  regionId: string | null;
  crownJewel?: boolean;
  dataClassification?: Prisma.EngagementAssessmentUncheckedCreateInput["dataClassification"];
}

async function scopeForTarget(tx: Tx, organizationId: string, target: TargetRef): Promise<ScopedTarget> {
  if (target.targetKind === "BUSINESS_UNIT") {
    const bu = await tx.businessUnit.findFirst({
      where: { id: target.targetId, organizationId },
      select: { id: true, name: true, legalEntityId: true, regionId: true },
    });
    if (!bu) throw new Error("Target business unit not found.");
    return { titleSuffix: bu.name, businessUnitId: bu.id, legalEntityId: bu.legalEntityId, regionId: bu.regionId };
  }
  if (target.targetKind === "ASSET") {
    const asset = await tx.asset.findFirst({
      where: { id: target.targetId, organizationId },
      select: { id: true, name: true, businessUnitId: true, regionId: true, crownJewel: true, dataClassification: true },
    });
    if (!asset) throw new Error("Target asset not found.");
    return {
      titleSuffix: asset.name,
      businessUnitId: asset.businessUnitId,
      legalEntityId: null,
      regionId: asset.regionId,
      crownJewel: asset.crownJewel,
      dataClassification: asset.dataClassification,
    };
  }
  const proc = await tx.businessProcess.findFirst({
    where: { id: target.targetId, organizationId },
    select: { id: true, name: true, businessUnitId: true, regionId: true },
  });
  if (!proc) throw new Error("Target process not found.");
  return { titleSuffix: proc.name, businessUnitId: proc.businessUnitId, legalEntityId: null, regionId: proc.regionId };
}

/** Creates one draft engagement per target, idempotently when issuance rows already exist. */
export async function materializeAssessmentsForTargets(
  tx: Tx,
  actor: { kind: "person"; ctx: RequestContext } | { kind: "system"; sys: SystemContext; createdById: string },
  input: MaterializeInput,
): Promise<{ created: number; skipped: number; assessmentIds: string[] }> {
  const scoring = await getActiveScoringDefinition(tx, input.organizationId);
  let created = 0;
  let skipped = 0;
  const assessmentIds: string[] = [];

  for (const target of input.targets) {
    if (input.campaignId) {
      const exists = await tx.assessmentCampaignIssuance.findFirst({
        where: { campaignId: input.campaignId, targetKind: target.targetKind, targetId: target.targetId },
        select: { engagementAssessmentId: true },
      });
      if (exists) {
        skipped += 1;
        assessmentIds.push(exists.engagementAssessmentId);
        continue;
      }
    } else if (input.scheduleId && input.scheduleRunOn) {
      const exists = await tx.assessmentScheduleIssuance.findFirst({
        where: { scheduleId: input.scheduleId, runOn: input.scheduleRunOn, targetKind: target.targetKind, targetId: target.targetId },
        select: { engagementAssessmentId: true },
      });
      if (exists) {
        skipped += 1;
        assessmentIds.push(exists.engagementAssessmentId);
        continue;
      }
    }

    const scope = await scopeForTarget(tx, input.organizationId, target);
    const assessmentNumber = await allocateIdentifier(tx, input.organizationId, "ENGAGEMENT_ASSESSMENT");
    const title = `${input.titlePrefix}: ${scope.titleSuffix}`.slice(0, 200);
    const createdById = actor.kind === "person" ? actor.ctx.userId : actor.createdById;
    const row = await tx.engagementAssessment.create({
      data: {
        organizationId: input.organizationId,
        assessmentNumber,
        title,
        description: "",
        assessmentType: input.assessmentType as Prisma.EngagementAssessmentUncheckedCreateInput["assessmentType"],
        templateId: input.templateId,
        templatePublicationId: input.templatePublicationId,
        templatePublicationVersion: input.templatePublicationVersion,
        scoringModelVersionId: scoring.versionId,
        scopeStatement: "Scope to be refined before submission.",
        executiveSummary: "Executive summary to be refined before submission.",
        dueOn: input.dueOn,
        reassessmentMonths: input.reassessmentMonths,
        campaignId: input.campaignId ?? null,
        scheduleId: input.scheduleId ?? null,
        scheduleRunOn: input.scheduleRunOn ?? null,
        createdById,
        assessorId: createdById,
        status: "DRAFT",
        businessUnitId: scope.businessUnitId,
        legalEntityId: scope.legalEntityId,
        regionId: scope.regionId,
        crownJewel: scope.crownJewel ?? false,
        dataClassification: scope.dataClassification ?? null,
      },
      select: { id: true },
    });

    if (target.targetKind === "ASSET") {
      await tx.engagementAssessmentAsset.create({
        data: {
          organizationId: input.organizationId,
          assessmentId: row.id,
          assetId: target.targetId,
          createdById,
        },
      });
    }
    if (target.targetKind === "BUSINESS_PROCESS") {
      await tx.engagementAssessmentProcess.create({
        data: {
          organizationId: input.organizationId,
          assessmentId: row.id,
          processId: target.targetId,
          createdById,
        },
      });
    }

    if (input.campaignId) {
      await tx.assessmentCampaignIssuance.create({
        data: {
          organizationId: input.organizationId,
          campaignId: input.campaignId,
          targetKind: target.targetKind,
          targetId: target.targetId,
          engagementAssessmentId: row.id,
        },
      });
    } else if (input.scheduleId && input.scheduleRunOn) {
      await tx.assessmentScheduleIssuance.create({
        data: {
          organizationId: input.organizationId,
          scheduleId: input.scheduleId,
          runOn: input.scheduleRunOn,
          targetKind: target.targetKind,
          targetId: target.targetId,
          engagementAssessmentId: row.id,
        },
      });
    }

    const audit = {
      action: input.campaignId ? "campaign.assessment_issued" : "schedule.assessment_issued",
      recordType: "EngagementAssessment",
      recordId: row.id,
      recordLabel: assessmentNumber,
      newValues: { targetKind: target.targetKind, targetId: target.targetId, campaignId: input.campaignId ?? null, scheduleId: input.scheduleId ?? null },
    };
    if (actor.kind === "person") await recordAudit(tx, actor.ctx, audit);
    else await recordSystemAudit(tx, actor.sys, audit);

    created += 1;
    assessmentIds.push(row.id);
  }

  return { created, skipped, assessmentIds };
}

export function dueOnForScheduleRun(runOn: Date, assessmentDueDays: number): Date {
  return scheduleDueOn(runOn, assessmentDueDays);
}