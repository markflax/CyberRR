import type { Classification } from "@/generated/prisma/enums";
import type { Prisma } from "@/generated/prisma/client";
import { recordAudit } from "@/server/audit/audit";
import type { RequestContext } from "@/server/authz/authorize";
import type { Tx } from "@/server/db";
import { controlsMappedByCode } from "@/server/domains/control/service";
import { allocateIdentifier } from "@/server/domains/ids";
import { todayUtc } from "@/server/validation";
import type { EvaluationTrigger, FindingProposal } from "./evaluate";

/**
 * Writes what an assessment's finding rules proposed (G16, ADR-037), inside the transaction that
 * submits or approves the assessment. The assessment row is locked by the caller.
 *
 * - One finding per assessment and rule, ever (partial unique index): a rule that matches again on
 *   a resubmission or at approval updates the existing finding's evaluation, never adds one.
 * - A new finding starts Proposed, with the citation, the assessment's classification and scope,
 *   no owner, and a related link to each control the template maps to the rule's question.
 * - A finding whose rule no longer matches is kept and marked; only a person withdraws it, by
 *   dismissing it. Dismissed and merged findings are final and are not touched.
 * - Who may not triage it (the submitter, the answerers and the owner) is widened, never narrowed,
 *   while it is proposed.
 */

export interface AssessmentEvaluation {
  assessment: { id: string; assessmentNumber: string; classification: Classification; businessUnitId: string | null; legalEntityId: string | null; regionId: string | null };
  recordVersion: number;
  trigger: EvaluationTrigger;
  proposals: FindingProposal[];
  excludedIds: readonly string[];
}

export interface EvaluationOutcome {
  created: string[];
  stillMatching: string[];
  noLongerMatching: string[];
  final: string[];
}

const clip = (v: string, max: number) => (v.length > max ? `${v.slice(0, max - 1)}…` : v);

export async function applyAssessmentFindingRules(tx: Tx, ctx: RequestContext, e: AssessmentEvaluation, now: Date = new Date()): Promise<EvaluationOutcome> {
  const { assessment: a } = e;
  const existing = await tx.finding.findMany({
    where: { organizationId: ctx.organizationId, assessmentId: a.id },
    select: { id: true, findingNumber: true, assessmentRuleKey: true, status: true, triageExcludedIds: true, ruleStillMatches: true, lastEvaluatedVersion: true },
  });
  const byRule = new Map(existing.map((f) => [f.assessmentRuleKey, f]));
  const matched = new Set(e.proposals.map((p) => p.ruleKey));
  const outcome: EvaluationOutcome = { created: [], stillMatching: [], noLongerMatching: [], final: [] };
  const excluded = [...new Set(e.excludedIds)];

  for (const p of e.proposals) {
    if (byRule.has(p.ruleKey)) continue;
    const findingNumber = await allocateIdentifier(tx, ctx.organizationId, "FINDING", now);
    const finding = await tx.finding.create({
      data: {
        organizationId: ctx.organizationId,
        findingNumber,
        title: clip(p.title, 200),
        description: clip(p.description, 4000),
        source: "ASSESSMENT",
        sourceReference: `${a.assessmentNumber} rule ${p.ruleKey}`,
        kind: "FINDING",
        severity: p.severity,
        status: "PROPOSED",
        recommendation: p.recommendation,
        classification: a.classification,
        businessUnitId: a.businessUnitId,
        legalEntityId: a.legalEntityId,
        regionId: a.regionId,
        identifiedOn: todayUtc(now),
        createdById: ctx.userId,
        assessmentId: a.id,
        assessmentRuleKey: p.ruleKey,
        assessmentQuestionKey: p.questionKey,
        generation: p.citation as unknown as Prisma.InputJsonValue,
        generatedFromVersion: e.recordVersion,
        lastEvaluatedVersion: e.recordVersion,
        ruleStillMatches: true,
        triageExcludedIds: excluded,
      },
    });
    const controls = await controlsMappedByCode(tx, ctx, p.controlCodes);
    if (controls.length > 0) {
      await tx.findingLink.createMany({
        data: controls.map((c) => ({
          organizationId: ctx.organizationId,
          findingId: finding.id,
          targetType: "CONTROL" as const,
          controlId: c.id,
          rationale: `The template maps this control to question ${p.questionKey}.`,
          createdById: ctx.userId,
        })),
      });
    }
    await recordAudit(tx, ctx, {
      action: "finding.generated",
      recordType: "Finding",
      recordId: finding.id,
      recordLabel: findingNumber,
      newValues: {
        status: "PROPOSED",
        assessmentNumber: a.assessmentNumber,
        recordVersion: e.recordVersion,
        trigger: e.trigger,
        rule: p.ruleKey,
        question: p.questionKey,
        answer: p.citation.question.shown,
        condition: p.citation.rule.condition,
        severity: p.severity,
        template: `${p.citation.template.templateNumber} v${p.citation.template.version}`,
        controls: controls.map((c) => c.controlCode),
      },
    });
    outcome.created.push(findingNumber);
  }

  for (const f of existing) {
    if (f.status === "DISMISSED" || f.status === "MERGED") {
      outcome.final.push(f.findingNumber);
      continue;
    }
    const matches = matched.has(f.assessmentRuleKey ?? "");
    (matches ? outcome.stillMatching : outcome.noLongerMatching).push(f.findingNumber);
    const widened = f.status === "PROPOSED" ? [...new Set([...f.triageExcludedIds, ...excluded])] : f.triageExcludedIds;
    const unchanged = f.ruleStillMatches === matches && f.lastEvaluatedVersion === e.recordVersion && widened.length === f.triageExcludedIds.length;
    if (unchanged) continue;
    await tx.finding.update({
      where: { id: f.id },
      data: { ruleStillMatches: matches, lastEvaluatedVersion: e.recordVersion, triageExcludedIds: widened, rowVersion: { increment: 1 } },
    });
    if (f.ruleStillMatches !== matches) {
      await recordAudit(tx, ctx, {
        action: matches ? "finding.rule_matches_again" : "finding.rule_no_longer_matches",
        recordType: "Finding",
        recordId: f.id,
        recordLabel: f.findingNumber,
        previousValues: { ruleStillMatches: f.ruleStillMatches, lastEvaluatedVersion: f.lastEvaluatedVersion },
        newValues: { ruleStillMatches: matches, lastEvaluatedVersion: e.recordVersion, assessmentNumber: a.assessmentNumber, trigger: e.trigger },
      });
    }
  }

  await recordAudit(tx, ctx, {
    action: "assessment.findings_evaluated",
    recordType: "Assessment",
    recordId: a.id,
    recordLabel: a.assessmentNumber,
    newValues: { trigger: e.trigger, recordVersion: e.recordVersion, matchedRules: [...matched], ...outcome },
  });
  return outcome;
}
