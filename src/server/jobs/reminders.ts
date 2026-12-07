import { isModuleEnabled } from "@/lib/modules";
import { can, type RequestContext } from "@/server/authz/authorize";
import { listMyApprovals } from "@/server/domains/assessment/service";
import { listMyEvidenceDeadlines } from "@/server/domains/evidence/service";
import { listMyExceptionApprovalSteps, listMyExceptionDeadlines } from "@/server/domains/exception/service";
import { dueWindow, uniqueItems, type WorkItem } from "@/server/domains/notification/rules";
import { listMyMappingApprovals } from "@/server/domains/framework/mapping";
import { listMyEngagementDeadlines } from "@/server/domains/engagement/service";
import { listContractDeadlinesForOwners } from "@/server/domains/vendor/contracts/service";
import { listMyAcknowledgements, listMyPolicyApprovals, listMyPolicyReviews } from "@/server/domains/policy/service";
import { listMySoaApprovals } from "@/server/domains/soa/service";
import { todayUtc } from "@/server/validation";

/** How many pending risk approvals the reminder scan reads per person; the oldest come first. */
const RISK_APPROVAL_SCAN = 100;

const day = (d: Date) => todayUtc(d);

/**
 * The work items one person should be reminded of, read through the services that own each kind
 * of record under that person's own access rules. Nothing here decides or changes anything; it only
 * reports what the services already show the person in My Work.
 */
export async function collectWorkItems(ctx: RequestContext, now: Date): Promise<WorkItem[]> {
  const today = todayUtc(now);
  const [riskApprovals, exceptionSteps, policySteps, mappingSteps, soaSteps, deadlines, evidence, reviews, acknowledgements, engagementDeadlines, contractDeadlines] = await Promise.all([
    isModuleEnabled("risk") && can(ctx, "risk.view") ? listMyApprovals(ctx, RISK_APPROVAL_SCAN) : Promise.resolve(null),
    isModuleEnabled("exception") ? listMyExceptionApprovalSteps(ctx) : Promise.resolve([]),
    isModuleEnabled("policy") ? listMyPolicyApprovals(ctx, now) : Promise.resolve([]),
    isModuleEnabled("framework") ? listMyMappingApprovals(ctx, now) : Promise.resolve([]),
    isModuleEnabled("soa") ? listMySoaApprovals(ctx, now) : Promise.resolve([]),
    isModuleEnabled("exception") ? listMyExceptionDeadlines(ctx, now) : Promise.resolve({ expiring: [], expired: [], reviewDue: [] }),
    isModuleEnabled("evidence") ? listMyEvidenceDeadlines(ctx, now) : Promise.resolve([]),
    isModuleEnabled("policy") ? listMyPolicyReviews(ctx, now) : Promise.resolve([]),
    isModuleEnabled("policy") ? listMyAcknowledgements(ctx, now) : Promise.resolve([]),
    isModuleEnabled("engagement") ? listMyEngagementDeadlines(ctx, now) : Promise.resolve({ overdue: [], reassessmentDue: [] }),
    isModuleEnabled("vendor") && can(ctx, "vendor.view") ? listContractDeadlinesForOwners(ctx, now) : Promise.resolve([]),
  ]);
  const items: WorkItem[] = [];

  for (const r of riskApprovals?.toDecide.rows ?? []) {
    items.push({ rule: "approval.waiting", subjectType: "ApprovalRequest", subjectId: r.id, reference: `${r.risk.riskNumber} assessment v${r.assessment.version}`, href: `/risks/${r.risk.riskNumber}?tab=approvals`, dueOn: null, phase: "WAITING" });
  }
  for (const { exception, step } of exceptionSteps) {
    const base = { subjectType: "ExceptionApprovalStep", subjectId: step.id, reference: exception.exceptionNumber, href: `/exceptions/${exception.exceptionNumber}`, detail: stepKindLabel(step.kind) };
    items.push({ ...base, rule: "approval.waiting", dueOn: null, phase: "WAITING" });
    if (step.slaDueAt && step.slaDueAt < now) items.push({ ...base, rule: "approval.overdue", dueOn: day(step.slaDueAt), phase: "OVERDUE" });
  }
  for (const s of policySteps) {
    const base = { subjectType: "ApprovalStep", subjectId: s.stepId, reference: `${s.policyNumber} v${s.versionNumber}`, href: `/policies/${s.policyNumber}?tab=versions`, detail: `${s.step}.` };
    if (!s.escalated) items.push({ ...base, rule: "approval.waiting", dueOn: null, phase: "WAITING" });
    if (s.overdue && s.slaDueAt) items.push({ ...base, rule: "approval.overdue", dueOn: day(s.slaDueAt), phase: "OVERDUE" });
  }
  for (const s of mappingSteps) {
    const base = { subjectType: "ApprovalStep", subjectId: s.stepId, reference: s.title, href: `/frameworks/mapping/${s.mappingId}`, detail: `${s.step}.` };
    if (!s.escalated) items.push({ ...base, rule: "approval.waiting", dueOn: null, phase: "WAITING" });
    if (s.overdue && s.slaDueAt) items.push({ ...base, rule: "approval.overdue", dueOn: day(s.slaDueAt), phase: "OVERDUE" });
  }
  for (const s of soaSteps) {
    const base = { subjectType: "ApprovalStep", subjectId: s.stepId, reference: s.title, href: `/soa/${s.soaId}?tab=approval`, detail: `${s.step}.` };
    if (!s.escalated) items.push({ ...base, rule: "approval.waiting", dueOn: null, phase: "WAITING" });
    if (s.overdue && s.slaDueAt) items.push({ ...base, rule: "approval.overdue", dueOn: day(s.slaDueAt), phase: "OVERDUE" });
  }

  for (const x of deadlines.expiring) {
    if (x.currentExpirationDate) {
      items.push({ rule: "exception.expiring", subjectType: "Exception", subjectId: x.id, reference: x.exceptionNumber, href: `/exceptions/${x.exceptionNumber}`, dueOn: x.currentExpirationDate, phase: "DUE_SOON" });
    }
  }
  for (const x of deadlines.expired) {
    if (x.currentExpirationDate) {
      items.push({ rule: "exception.expired", subjectType: "Exception", subjectId: x.id, reference: x.exceptionNumber, href: `/exceptions/${x.exceptionNumber}`, dueOn: x.currentExpirationDate, phase: "EXPIRED" });
    }
  }
  for (const x of deadlines.reviewDue) {
    const phase = x.nextReviewDate ? dueWindow(x.nextReviewDate, today, 14) : null;
    if (x.nextReviewDate && phase) {
      items.push({ rule: "exception.review_due", subjectType: "Exception", subjectId: x.id, reference: x.exceptionNumber, href: `/exceptions/${x.exceptionNumber}`, dueOn: x.nextReviewDate, phase });
    }
  }
  for (const e of evidence) {
    if (e.expiresOn && (e.expiry === "EXPIRED" || e.expiry === "EXPIRING_SOON")) {
      items.push({ rule: "evidence.expiring", subjectType: "Evidence", subjectId: e.id, reference: e.evidenceNumber, href: `/evidence/${e.evidenceNumber}`, dueOn: e.expiresOn, phase: e.expiry === "EXPIRED" ? "EXPIRED" : "DUE_SOON" });
    }
  }
  for (const p of reviews) {
    items.push({ rule: "policy.review_due", subjectType: "PolicyVersion", subjectId: p.versionId, reference: `${p.policyNumber} v${p.versionNumber}`, href: `/policies/${p.policyNumber}`, dueOn: p.reviewDate, phase: p.overdue ? "OVERDUE" : "DUE_SOON" });
  }
  for (const a of acknowledgements) {
    const base = { rule: "policy.acknowledgement_due" as const, subjectType: "PolicyAcknowledgement", subjectId: a.acknowledgementId, reference: `${a.policyNumber} v${a.versionNumber}`, href: "/workspace#acknowledgements", dueOn: a.dueOn };
    items.push({ ...base, phase: "WAITING" });
    const phase = dueWindow(a.dueOn, today, 7);
    if (phase) items.push({ ...base, phase });
  }
  for (const e of engagementDeadlines.overdue) {
    if (e.dueOn) {
      items.push({
        rule: "engagement.overdue",
        subjectType: "EngagementAssessment",
        subjectId: e.id,
        reference: e.assessmentNumber,
        href: `/assessments/${e.assessmentNumber}`,
        dueOn: e.dueOn,
        phase: "OVERDUE",
      });
    }
  }
  for (const e of engagementDeadlines.reassessmentDue) {
    items.push({
      rule: "engagement.reassessment_due",
      subjectType: "EngagementAssessment",
      subjectId: e.id,
      reference: e.assessmentNumber,
      href: `/assessments/${e.assessmentNumber}`,
      dueOn: e.nextReassessmentOn,
      phase: e.nextReassessmentOn && e.nextReassessmentOn < today ? "OVERDUE" : "DUE_SOON",
    });
  }
  for (const c of contractDeadlines) {
    if (c.dueOn) {
      items.push({
        rule: "contract.expiring",
        subjectType: "VendorContract",
        subjectId: c.id,
        reference: `${c.contractNumber} (${c.vendor.vendorNumber})`,
        href: `/vendors/contracts/${c.contractNumber}`,
        dueOn: c.dueOn,
        phase: c.expiry === "EXPIRED" ? "EXPIRED" : "DUE_SOON",
      });
    }
  }
  return uniqueItems(items);
}

const STEP_KIND_LABEL: Record<string, string> = {
  SECURITY_CONCURRENCE: "Security concurrence.",
  RISK_ACCEPTANCE: "Risk acceptance.",
  TIER_APPROVAL: "Tier approval.",
  EMERGENCY_APPROVAL: "Emergency approval.",
  RETROSPECTIVE_REVIEW: "Retrospective review.",
};
const stepKindLabel = (kind: string) => STEP_KIND_LABEL[kind] ?? undefined;
