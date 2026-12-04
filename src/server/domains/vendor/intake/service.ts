import { createHash } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import type { AppetiteStatus, RiskRating, VendorLifecycleStatus } from "@/generated/prisma/enums";
import { recordAudit } from "@/server/audit/audit";
import {
  canViewVendor,
  requireOnVendor,
  requirePermission,
  VENDOR_ACCESS_SELECT,
  vendorVisibilityWhere,
  type RequestContext,
} from "@/server/authz/authorize";
import { getDb, type Db, type Tx } from "@/server/db";
import { allocateIdentifier } from "@/server/domains/ids";
import { getActiveScoringDefinition } from "@/server/domains/scoring/repository";
import { engagementResponseSchema } from "@/server/domains/engagement/schemas";
import { transitionAllowed } from "@/server/domains/engagement/rules";
import { conflict, forbidden, notFound, validation, workflow } from "@/server/errors";
import { parse, todayUtc } from "@/server/validation";
import { z } from "zod";
import { isOnboardingStatus, nextOnboardingStatus, VENDOR_LIFECYCLE_VERSION } from "../lifecycle";
import { syncVendorBusinessUnits, vendorScalarData } from "../service";
import { vendorInputSchema } from "../schemas";
import { routeVendorIntake, VENDOR_INTAKE_ROUTING_VERSION, type VendorIntakeAnswers } from "./routing";
import { ensureVendorIntakeTemplate } from "./template";
import { assertContractReviewCompleteForVendor } from "../contracts/service";

const startIntakeSchema = vendorInputSchema.extend({
  title: z.string().trim().min(3).max(200).optional(),
});

const acceptVendorRiskSchema = z.object({
  rowVersion: z.coerce.number().int().min(1),
  rationale: z.string().trim().min(10).max(4000),
  validTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

const approveIntakeSchema = z.object({
  rowVersion: z.coerce.number().int().min(1),
});

const stale = () => conflict("This vendor intake was changed by someone else. Reload the page and try again.");

const FROZEN_INTAKE_ASSESSMENT = new Set(["UNDER_REVIEW", "APPROVED", "CLOSED"]);

async function intakeResponses(tx: Db | Tx, assessmentId: string): Promise<VendorIntakeAnswers> {
  const rows = await tx.engagementAssessmentResponse.findMany({ where: { assessmentId }, select: { questionKey: true, value: true } });
  const map = Object.fromEntries(rows.map((r) => [r.questionKey, r.value]));
  const str = (k: string) => (typeof map[k] === "string" ? map[k] : undefined);
  const bool = (k: string) => map[k] === true || map[k] === "true";
  const outage = str("outage_impact");
  return {
    servicePurchased: str("service_purchased"),
    businessRelationshipOwner: str("business_relationship_owner"),
    systemsAndDataAccess: str("systems_data_access"),
    processesPersonalOrSensitiveInfo: bool("personal_sensitive_info"),
    productionEnvironmentAccess: bool("production_access"),
    usesAi: bool("uses_ai"),
    subcontractorsProcessInfo: bool("subcontractors"),
    informationStorageLocations: str("storage_locations"),
    supportsCriticalBusinessProcess: bool("critical_process"),
    outageImpact:
      outage === "LOW" || outage === "MODERATE" || outage === "HIGH" || outage === "CRITICAL" ? outage : undefined,
    regulatoryOrContractualObligations: bool("regulatory_obligations"),
    materialSpendOrDataVolume: bool("material_exposure"),
  };
}

export type VendorIntakeListRow = Prisma.VendorGetPayload<{
  select: {
    id: true;
    vendorNumber: true;
    legalName: true;
    lifecycleStatus: true;
    updatedAt: true;
    intake: {
      select: {
        requestedAt: true;
        requiresSecurityAssessment: true;
        requiresPrivacyImpactAssessment: true;
        requiresLegalReview: true;
        intakeCompletedAt: true;
        intakeAssessment: { select: { assessmentNumber: true } };
      };
    };
  };
}>;

export async function listVendorIntakes(ctx: RequestContext): Promise<VendorIntakeListRow[]> {
  requirePermission(ctx, "vendor.view");
  return getDb().vendor.findMany({
    where: {
      AND: [vendorVisibilityWhere(ctx), { intake: { isNot: null } }],
    },
    orderBy: { updatedAt: "desc" },
    select: {
      id: true,
      vendorNumber: true,
      legalName: true,
      lifecycleStatus: true,
      updatedAt: true,
      intake: {
        select: {
          requestedAt: true,
          requiresSecurityAssessment: true,
          requiresPrivacyImpactAssessment: true,
          requiresLegalReview: true,
          intakeCompletedAt: true,
          intakeAssessment: { select: { assessmentNumber: true } },
        },
      },
    },
    take: 500,
  });
}

export async function startVendorIntake(ctx: RequestContext, raw: unknown) {
  requirePermission(ctx, "vendor.manage");
  const input = parse(startIntakeSchema, raw);
  const db = getDb();
  return db.$transaction(async (tx) => {
    const { templateId, publicationId } = await ensureVendorIntakeTemplate(tx, ctx);
    const publication = await tx.templatePublication.findFirstOrThrow({
      where: { id: publicationId },
      select: { id: true, version: true, template: { select: { assessmentType: true } } },
    });
    const scoring = await getActiveScoringDefinition(tx, ctx.organizationId);
    const vendorNumber = await allocateIdentifier(tx, ctx.organizationId, "VENDOR");
    const title = input.title ?? input.legalName;
    const assessmentNumber = await allocateIdentifier(tx, ctx.organizationId, "ENGAGEMENT_ASSESSMENT");
    const vendor = await tx.vendor.create({
      data: {
        organizationId: ctx.organizationId,
        vendorNumber,
        lifecycleStatus: "REQUESTED",
        ...vendorScalarData(input),
        createdById: ctx.userId,
      },
    });
    await syncVendorBusinessUnits(tx, ctx, vendor.id, input.businessUnitIds);
    const assessment = await tx.engagementAssessment.create({
      data: {
        organizationId: ctx.organizationId,
        assessmentNumber,
        title: `Intake: ${title}`,
        description: input.contractSummary ?? "",
        assessmentType: "VENDOR_INTAKE",
        templateId,
        templatePublicationId: publication.id,
        templatePublicationVersion: publication.version,
        scoringModelVersionId: scoring.versionId,
        vendorId: vendor.id,
        scopeStatement: input.contractSummary ?? "Vendor intake scope.",
        executiveSummary: "Pending intake completion.",
        createdById: ctx.userId,
        assessorId: ctx.userId,
        status: "DRAFT",
      },
    });
    const now = new Date();
    await tx.vendorIntake.create({
      data: {
        organizationId: ctx.organizationId,
        vendorId: vendor.id,
        intakeAssessmentId: assessment.id,
        requestedById: ctx.userId,
        requestedAt: now,
      },
    });
    await recordAudit(tx, ctx, {
      action: "vendor.intake_started",
      recordType: "Vendor",
      recordId: vendor.id,
      recordLabel: vendor.vendorNumber,
      newValues: { lifecycleStatus: "REQUESTED", assessmentNumber, workflowVersion: VENDOR_LIFECYCLE_VERSION },
    });
    return { vendorId: vendor.id, vendorNumber: vendor.vendorNumber, assessmentNumber: assessment.assessmentNumber };
  });
}

export async function completeVendorIntakeQuestionnaire(ctx: RequestContext, vendorNumber: string, raw: { rowVersion: number }) {
  requirePermission(ctx, "vendor.manage");
  const db = getDb();
  return db.$transaction(async (tx) => {
    const vendor = await loadIntakeVendor(tx, ctx, vendorNumber);
    requireOnVendor(ctx, "vendor.manage", vendor);
    if (vendor.lifecycleStatus !== "REQUESTED") throw workflow("Intake answers can only be finalized while the vendor is in Requested status.");
    const intake = vendor.intake!;
    if (intake.rowVersion !== raw.rowVersion) throw stale();
    const answers = await intakeResponses(tx, intake.intakeAssessmentId);
    const routing = routeVendorIntake(answers);
    if (!answers.servicePurchased?.trim()) {
      throw validation("Complete every mandatory intake question before continuing.", [{ path: "service_purchased", message: "Required." }]);
    }
    const next = nextOnboardingStatus("REQUESTED", routing)!;
    await tx.vendorIntake.update({
      where: { id: intake.id },
      data: {
        rowVersion: { increment: 1 },
        intakeCompletedAt: new Date(),
        requiresSecurityAssessment: routing.requiresSecurityAssessment,
        requiresPrivacyImpactAssessment: routing.requiresPrivacyImpactAssessment,
        requiresLegalReview: routing.requiresLegalReview,
        routingModelVersion: VENDOR_INTAKE_ROUTING_VERSION,
      },
    });
    await tx.vendor.update({ where: { id: vendor.id }, data: { lifecycleStatus: next, rowVersion: { increment: 1 } } });
    await recordAudit(tx, ctx, {
      action: "vendor.intake_completed",
      recordType: "Vendor",
      recordId: vendor.id,
      recordLabel: vendor.vendorNumber,
      newValues: { lifecycleStatus: next, routing },
    });
    return { lifecycleStatus: next, routing };
  });
}

export async function advanceVendorOnboarding(ctx: RequestContext, vendorNumber: string, raw: { rowVersion: number }) {
  requirePermission(ctx, "vendor.manage");
  const db = getDb();
  return db.$transaction(async (tx) => {
    const vendor = await loadIntakeVendor(tx, ctx, vendorNumber);
    requireOnVendor(ctx, "vendor.manage", vendor);
    const intake = vendor.intake!;
    if (intake.rowVersion !== raw.rowVersion) throw stale();
    if (!isOnboardingStatus(vendor.lifecycleStatus)) throw workflow("This vendor is not in an onboarding stage.");
    const routing = {
      requiresSecurityAssessment: intake.requiresSecurityAssessment,
      requiresPrivacyImpactAssessment: intake.requiresPrivacyImpactAssessment,
      requiresLegalReview: intake.requiresLegalReview,
    };
    const next = nextOnboardingStatus(vendor.lifecycleStatus, routing);
    if (!next) throw workflow("There is no next onboarding stage from this status.");
    if (vendor.lifecycleStatus === "CONTRACT_REVIEW" && next === "PENDING_APPROVAL") {
      await assertContractReviewCompleteForVendor(tx, ctx, vendor.id);
    }
    await tx.vendor.update({ where: { id: vendor.id }, data: { lifecycleStatus: next, rowVersion: { increment: 1 } } });
    await tx.vendorIntake.update({ where: { id: intake.id }, data: { rowVersion: { increment: 1 } } });
    await recordAudit(tx, ctx, {
      action: "vendor.lifecycle_advanced",
      recordType: "Vendor",
      recordId: vendor.id,
      recordLabel: vendor.vendorNumber,
      previousValues: { lifecycleStatus: vendor.lifecycleStatus },
      newValues: { lifecycleStatus: next, workflowVersion: VENDOR_LIFECYCLE_VERSION },
    });
    return { lifecycleStatus: next };
  });
}

async function unresolvedVendorRisks(tx: Db | Tx, organizationId: string, vendorId: string) {
  const links = await tx.riskVendor.findMany({
    where: { organizationId, vendorId },
    select: {
      risk: {
        select: {
          id: true,
          riskNumber: true,
          lifecycleStatus: true,
          residualScore: true,
          residualRating: true,
          appetiteStatus: true,
        },
      },
    },
  });
  return links
    .map((l) => l.risk)
    .filter((r) => r.lifecycleStatus !== "CLOSED" && r.residualScore != null && r.residualRating != null);
}

export async function recordVendorRiskAcceptance(ctx: RequestContext, vendorNumber: string, raw: unknown) {
  requirePermission(ctx, "vendor.manage");
  const input = parse(acceptVendorRiskSchema, raw);
  const db = getDb();
  const today = todayUtc();
  return db.$transaction(async (tx) => {
    const vendor = await loadIntakeVendor(tx, ctx, vendorNumber);
    requireOnVendor(ctx, "vendor.manage", vendor);
    const intake = vendor.intake!;
    if (vendor.lifecycleStatus !== "PENDING_APPROVAL") throw workflow("Risk acceptance is recorded during the approval stage only.");
    if (intake.rowVersion !== input.rowVersion) throw stale();
    if (ctx.userId === intake.requestedById) throw forbidden("The intake requester cannot accept risks for this vendor.");
    const open = await unresolvedVendorRisks(tx, ctx.organizationId, vendor.id);
    if (!open.length) throw workflow("There are no unresolved linked risks to accept.");
    const worst = open.reduce((a, b) => ((a.residualScore ?? 0) >= (b.residualScore ?? 0) ? a : b));
    const scoring = await getActiveScoringDefinition(tx, ctx.organizationId);
    const content = {
      vendorNumber: vendor.vendorNumber,
      legalName: vendor.legalName,
      lifecycleStatus: vendor.lifecycleStatus,
      linkedRisks: open.map((r) => r.riskNumber),
      routing: {
        requiresSecurityAssessment: intake.requiresSecurityAssessment,
        requiresPrivacyImpactAssessment: intake.requiresPrivacyImpactAssessment,
        requiresLegalReview: intake.requiresLegalReview,
      },
    };
    const contentSha256 = createHash("sha256").update(JSON.stringify(content)).digest("hex");
    const version = await tx.recordVersion.create({
      data: {
        organizationId: ctx.organizationId,
        subjectType: "VENDOR",
        vendorId: vendor.id,
        version: 1,
        reason: "SUBMISSION",
        content,
        contentSha256,
        createdById: ctx.userId,
      },
    });
    const validTo = parse(z.object({ d: z.coerce.date() }), { d: input.validTo }).d;
    if (validTo.getTime() < today.getTime()) throw validation("validTo must be today or later.", [{ path: "validTo", message: "Choose a future date." }]);
    const record = await tx.riskAcceptanceRecord.create({
      data: {
        organizationId: ctx.organizationId,
        vendorId: vendor.id,
        recordVersionId: version.id,
        scoringModelVersionId: scoring.versionId,
        acceptedById: ctx.userId,
        decisionAuthority: "Vendor onboarding approval",
        acceptedScore: worst.residualScore!,
        acceptedRating: worst.residualRating as RiskRating,
        appetiteStatus: worst.appetiteStatus as AppetiteStatus,
        rationale: input.rationale,
        terms: `Accepted for vendor ${vendor.vendorNumber} pending onboarding approval.`,
        acceptedAt: new Date(),
        validFrom: today,
        validTo,
      },
    });
    await tx.vendorIntake.update({ where: { id: intake.id }, data: { rowVersion: { increment: 1 }, approvedRecordVersionId: version.id } });
    await recordAudit(tx, ctx, {
      action: "vendor.risk_accepted",
      recordType: "Vendor",
      recordId: vendor.id,
      recordLabel: vendor.vendorNumber,
      newValues: { riskAcceptanceRecordId: record.id, recordVersion: version.version },
    });
    return { acceptanceId: record.id };
  });
}

export async function approveVendorOnboarding(ctx: RequestContext, vendorNumber: string, raw: unknown) {
  requirePermission(ctx, "vendor.manage");
  const roles = new Set(ctx.roles);
  if (!roles.has("CISO") && !roles.has("CYBER_RISK_MANAGER")) throw forbidden("Vendor onboarding approval requires the CISO or cyber risk manager.");
  const input = parse(approveIntakeSchema, raw);
  const db = getDb();
  return db.$transaction(async (tx) => {
    const vendor = await loadIntakeVendor(tx, ctx, vendorNumber);
    requireOnVendor(ctx, "vendor.manage", vendor);
    const intake = vendor.intake!;
    if (vendor.lifecycleStatus !== "PENDING_APPROVAL") throw workflow("Only vendors pending approval can be approved.");
    if (intake.rowVersion !== input.rowVersion) throw stale();
    if (ctx.userId === intake.requestedById) throw forbidden("The intake requester cannot approve this vendor.");
    const open = await unresolvedVendorRisks(tx, ctx.organizationId, vendor.id);
    if (open.length) {
      const acceptance = await tx.riskAcceptanceRecord.findFirst({
        where: { organizationId: ctx.organizationId, vendorId: vendor.id, recordVersionId: { not: null } },
        orderBy: { acceptedAt: "desc" },
      });
      if (!acceptance) throw workflow("Linked open risks must have a recorded risk acceptance before approval.");
      if (acceptance.acceptedById === intake.requestedById) throw workflow("The risk acceptor must not be the intake requester.");
    }
    await tx.vendor.update({
      where: { id: vendor.id },
      data: { lifecycleStatus: "ACTIVE", approvalStatus: "APPROVED", rowVersion: { increment: 1 } },
    });
    await tx.vendorIntake.update({ where: { id: intake.id }, data: { rowVersion: { increment: 1 } } });
    await recordAudit(tx, ctx, {
      action: "vendor.onboarding_approved",
      recordType: "Vendor",
      recordId: vendor.id,
      recordLabel: vendor.vendorNumber,
      newValues: { lifecycleStatus: "ACTIVE", workflowVersion: VENDOR_LIFECYCLE_VERSION },
    });
    return { lifecycleStatus: "ACTIVE" as VendorLifecycleStatus };
  });
}

async function loadIntakeVendor(tx: Db | Tx, ctx: RequestContext, vendorNumber: string) {
  const vendor = await tx.vendor.findFirst({
    where: { organizationId: ctx.organizationId, vendorNumber },
    select: {
      ...VENDOR_ACCESS_SELECT,
      id: true,
      vendorNumber: true,
      legalName: true,
      lifecycleStatus: true,
      rowVersion: true,
      intake: {
        select: {
          id: true,
          rowVersion: true,
          requestedById: true,
          requiresSecurityAssessment: true,
          requiresPrivacyImpactAssessment: true,
          requiresLegalReview: true,
          intakeAssessmentId: true,
          intakeAssessment: { select: { id: true, assessmentNumber: true } },
        },
      },
    },
  });
  if (!vendor || !vendor.intake || !canViewVendor(ctx, vendor)) throw notFound("Vendor intake");
  return vendor;
}

/** Autosave one intake answer on the linked vendor-intake engagement (vendor.manage; no engagement.* grant required). */
export async function saveVendorIntakeResponse(ctx: RequestContext, vendorNumber: string, questionKey: string, value: unknown, rowVersion?: number) {
  const input = parse(engagementResponseSchema, {
    questionKey,
    value,
    ...(rowVersion != null ? { rowVersion } : {}),
  });
  return getDb().$transaction(async (tx) => {
    const vendor = await tx.vendor.findFirst({
      where: { organizationId: ctx.organizationId, vendorNumber },
      select: {
        ...VENDOR_ACCESS_SELECT,
        id: true,
        vendorNumber: true,
        intake: { select: { intakeAssessmentId: true } },
      },
    });
    if (!vendor || !canViewVendor(ctx, vendor) || !vendor.intake) throw notFound("Vendor intake");
    requireOnVendor(ctx, "vendor.manage", vendor);
    await tx.$queryRaw`SELECT 1 FROM "EngagementAssessment" WHERE "id" = ${vendor.intake.intakeAssessmentId} FOR UPDATE`;
    const assessment = await tx.engagementAssessment.findFirst({
      where: {
        id: vendor.intake.intakeAssessmentId,
        organizationId: ctx.organizationId,
        vendorId: vendor.id,
        assessmentType: "VENDOR_INTAKE",
      },
      select: { id: true, status: true, assessorId: true },
    });
    if (!assessment) throw notFound("Vendor intake");
    if (FROZEN_INTAKE_ASSESSMENT.has(assessment.status)) {
      throw workflow("This intake assessment is under review or closed and cannot be changed.");
    }
    if (assessment.assessorId !== ctx.userId) {
      throw forbidden("Only the named intake assessor may save answers for this vendor.");
    }
    const existing = await tx.engagementAssessmentResponse.findFirst({
      where: { assessmentId: assessment.id, questionKey: input.questionKey },
      select: { id: true, rowVersion: true },
    });
    if (existing && input.rowVersion !== undefined && existing.rowVersion !== input.rowVersion) throw stale();
    const status = ["DRAFT", "ASSIGNED"].includes(assessment.status) ? "IN_PROGRESS" : assessment.status;
    if (status !== assessment.status && transitionAllowed(assessment.status, status)) {
      await tx.engagementAssessment.update({ where: { id: assessment.id }, data: { status } });
    }
    if (existing) {
      await tx.engagementAssessmentResponse.update({
        where: { id: existing.id },
        data: { value: input.value as Prisma.InputJsonValue, updatedById: ctx.userId, rowVersion: { increment: 1 } },
      });
    } else {
      await tx.engagementAssessmentResponse.create({
        data: {
          organizationId: ctx.organizationId,
          assessmentId: assessment.id,
          questionKey: input.questionKey,
          value: input.value as Prisma.InputJsonValue,
          updatedById: ctx.userId,
        },
      });
    }
    await recordAudit(tx, ctx, {
      action: "vendor.intake_response_saved",
      recordType: "Vendor",
      recordId: vendor.id,
      recordLabel: vendor.vendorNumber,
      newValues: { questionKey: input.questionKey },
    });
    return { questionKey: input.questionKey };
  });
}