import type { Prisma } from "@/generated/prisma/client";
import { recordAudit } from "@/server/audit/audit";
import type { RequestContext } from "@/server/authz/authorize";
import type { Tx } from "@/server/db";
import { allocateIdentifier } from "@/server/domains/ids";
import {
  evaluateFindingRules,
  visibleQuestionKeys,
  type TemplateCondition,
  type TemplateContent,
  type VisibilityRule,
} from "@/server/domains/template/rules";
import { todayUtc } from "@/server/validation";

const AUDIT_FINDING = "Finding";
const AUTO_DISMISS =
  "The assessment responses no longer satisfy the finding rule. The finding was dismissed automatically.";

export interface EngagementFindingContext {
  assessment: {
    id: string;
    assessmentNumber: string;
    title: string;
    businessUnitId: string | null;
    legalEntityId: string | null;
    regionId: string | null;
    classification: string | null;
  };
  template: TemplateContent;
  visibilityRules: readonly VisibilityRule[];
  followUpRules: readonly { followUpQuestionKey: string; condition: TemplateCondition }[];
  responses: Readonly<Record<string, unknown>>;
  recordVersionId: string | null;
  evaluationLabel: "submission" | "approval";
}

/** Evaluate finding rules and upsert PROPOSED findings idempotently per assessment and rule name. */
export async function syncEngagementGeneratedFindings(tx: Tx, ctx: RequestContext, input: EngagementFindingContext, now: Date = new Date()) {
  const questionKeys = input.template.sections.flatMap((s) => s.questions.map((q) => q.questionKey));
  const visible = visibleQuestionKeys({
    questionKeys,
    visibilityRules: input.visibilityRules,
    followUpRules: input.followUpRules,
    answers: input.responses,
  });
  const matched = evaluateFindingRules(input.template.findingRules, { answers: input.responses, visibleQuestionKeys: visible });
  const matchedNames = new Set(matched.map((m) => m.name));
  const existing = await tx.engagementAssessmentFinding.findMany({
    where: { engagementAssessmentId: input.assessment.id, organizationId: ctx.organizationId },
    include: { finding: { select: { id: true, findingNumber: true, status: true, rowVersion: true } } },
  });
  const today = todayUtc(now);
  const sourceReference = `${input.assessment.assessmentNumber} (${input.evaluationLabel})`;

  for (const match of matched) {
    const row = existing.find((e) => e.ruleName === match.name);
    const description = `${match.findingText}\n\nRule: ${match.name}\nAssessment: ${input.assessment.assessmentNumber}${
      match.questionKey ? `\nQuestion: ${match.questionKey}\nAnswer: ${formatAnswer(match.citedAnswer)}` : ""
    }`;
    if (row) {
      if (row.finding.status === "DISMISSED") continue;
      await tx.finding.update({
        where: { id: row.finding.id },
        data: {
          title: match.findingTitle,
          description,
          sourceReference,
          rowVersion: { increment: 1 },
        },
      });
      await tx.engagementAssessmentFinding.update({
        where: { id: row.id },
        data: {
          questionKey: match.questionKey,
          citedAnswer: match.citedAnswer as Prisma.InputJsonValue,
          evaluatedRecordVersionId: input.recordVersionId,
        },
      });
      await recordAudit(tx, ctx, {
        action: "finding.assessment_rule_reevaluated",
        recordType: AUDIT_FINDING,
        recordId: row.finding.id,
        recordLabel: row.finding.findingNumber,
        newValues: { ruleName: match.name, assessmentNumber: input.assessment.assessmentNumber, evaluation: input.evaluationLabel },
      });
      continue;
    }
    const findingNumber = await allocateIdentifier(tx, ctx.organizationId, "FINDING", now);
    const finding = await tx.finding.create({
      data: {
        organizationId: ctx.organizationId,
        findingNumber,
        title: match.findingTitle,
        description,
        source: "ASSESSMENT",
        sourceReference,
        kind: "FINDING",
        severity: "MODERATE",
        status: "PROPOSED",
        classification: (input.assessment.classification as "PUBLIC" | "INTERNAL" | "CONFIDENTIAL" | "RESTRICTED" | undefined) ?? "INTERNAL",
        businessUnitId: input.assessment.businessUnitId,
        legalEntityId: input.assessment.legalEntityId,
        regionId: input.assessment.regionId,
        identifiedOn: today,
        createdById: ctx.userId,
      },
    });
    await tx.engagementAssessmentFinding.create({
      data: {
        organizationId: ctx.organizationId,
        engagementAssessmentId: input.assessment.id,
        findingId: finding.id,
        ruleName: match.name,
        questionKey: match.questionKey,
        citedAnswer: match.citedAnswer as Prisma.InputJsonValue,
        evaluatedRecordVersionId: input.recordVersionId,
      },
    });
    await recordAudit(tx, ctx, {
      action: "finding.assessment_rule_matched",
      recordType: AUDIT_FINDING,
      recordId: finding.id,
      recordLabel: findingNumber,
      newValues: { ruleName: match.name, assessmentNumber: input.assessment.assessmentNumber, evaluation: input.evaluationLabel },
    });
  }

  for (const row of existing) {
    if (matchedNames.has(row.ruleName) || row.finding.status !== "PROPOSED") continue;
    await tx.finding.update({
      where: { id: row.finding.id },
      data: {
        status: "DISMISSED",
        closedAt: now,
        closedById: ctx.userId,
        closureReason: AUTO_DISMISS,
        rowVersion: { increment: 1 },
      },
    });
    await recordAudit(tx, ctx, {
      action: "finding.assessment_rule_dismissed",
      recordType: AUDIT_FINDING,
      recordId: row.finding.id,
      recordLabel: row.finding.findingNumber,
      newValues: { ruleName: row.ruleName, assessmentNumber: input.assessment.assessmentNumber },
      rationale: AUTO_DISMISS,
    });
  }
}

function formatAnswer(value: unknown): string {
  if (value === true) return "Yes";
  if (value === false) return "No";
  if (value === null || value === undefined) return "Not answered";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}