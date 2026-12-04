import type { Classification, MonitoringSubjectType } from "@/generated/prisma/client";
import { recordAudit } from "@/server/audit/audit";
import type { RequestContext } from "@/server/authz/authorize";
import type { Tx } from "@/server/db";
import { allocateIdentifier } from "@/server/domains/ids";
import { todayUtc } from "@/server/validation";

const AUDIT_FINDING = "Finding";

export interface ReviewTaskSubject {
  subjectType: MonitoringSubjectType;
  subjectId: string;
  vendorId?: string;
  classification?: Classification;
  businessUnitId?: string | null;
  legalEntityId?: string | null;
  regionId?: string | null;
  ownerId?: string | null;
}

/** Creates or reuses a PROPOSED monitoring finding for a threshold rule (G25). */
export async function upsertMonitoringReviewTask(
  tx: Tx,
  ctx: RequestContext,
  input: {
    ruleKey: string;
    subject: ReviewTaskSubject;
    title: string;
    description: string;
    severity: "LOW" | "MODERATE" | "HIGH" | "CRITICAL";
    sourceReference: string;
    monitoringSignalId?: string;
  },
  now: Date = new Date(),
): Promise<{ findingId: string; findingNumber: string; created: boolean }> {
  const existing = await tx.monitoringReviewLink.findUnique({
    where: {
      organizationId_ruleKey_subjectType_subjectId: {
        organizationId: ctx.organizationId,
        ruleKey: input.ruleKey,
        subjectType: input.subject.subjectType,
        subjectId: input.subject.subjectId,
      },
    },
    include: { finding: { select: { id: true, findingNumber: true, status: true } } },
  });
  if (existing) {
    if (existing.finding.status !== "DISMISSED") {
      await tx.finding.update({
        where: { id: existing.finding.id },
        data: { title: input.title, description: input.description, sourceReference: input.sourceReference, rowVersion: { increment: 1 } },
      });
    }
    return { findingId: existing.finding.id, findingNumber: existing.finding.findingNumber, created: false };
  }

  const findingNumber = await allocateIdentifier(tx, ctx.organizationId, "FINDING", now);
  const today = todayUtc(now);
  const finding = await tx.finding.create({
    data: {
      organizationId: ctx.organizationId,
      findingNumber,
      title: input.title,
      description: input.description,
      source: "MONITORING",
      sourceReference: input.sourceReference,
      kind: "FINDING",
      severity: input.severity,
      status: "PROPOSED",
      classification: input.subject.classification ?? "INTERNAL",
      businessUnitId: input.subject.businessUnitId ?? null,
      legalEntityId: input.subject.legalEntityId ?? null,
      regionId: input.subject.regionId ?? null,
      ownerId: input.subject.ownerId ?? null,
      identifiedOn: today,
      createdById: ctx.userId,
    },
  });

  await tx.findingLink.create({
    data: {
      organizationId: ctx.organizationId,
      findingId: finding.id,
      targetType: input.subject.subjectType === "VENDOR" ? "VENDOR" : input.subject.subjectType === "ASSET" ? "ASSET" : "CONTROL",
      vendorId: input.subject.subjectType === "VENDOR" ? input.subject.subjectId : null,
      assetId: input.subject.subjectType === "ASSET" ? input.subject.subjectId : null,
      controlId: input.subject.subjectType === "CONTROL" ? input.subject.subjectId : null,
      rationale: "Created from continuous monitoring.",
      createdById: ctx.userId,
    },
  });

  await tx.monitoringReviewLink.create({
    data: {
      organizationId: ctx.organizationId,
      ruleKey: input.ruleKey,
      subjectType: input.subject.subjectType,
      subjectId: input.subject.subjectId,
      findingId: finding.id,
      monitoringSignalId: input.monitoringSignalId ?? null,
    },
  });

  await recordAudit(tx, ctx, {
    action: "finding.monitoring_review_created",
    recordType: AUDIT_FINDING,
    recordId: finding.id,
    recordLabel: finding.findingNumber,
    newValues: { ruleKey: input.ruleKey, subjectType: input.subject.subjectType, subjectId: input.subject.subjectId },
  });

  return { findingId: finding.id, findingNumber, created: true };
}