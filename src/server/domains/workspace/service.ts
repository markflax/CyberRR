import { isModuleEnabled } from "@/lib/modules";
import { can, requirePermission, type RequestContext } from "@/server/authz/authorize";
import { listMyApprovals, listMyAssessments } from "@/server/domains/assessment/service";
import { listMyDelegations } from "@/server/domains/delegation/service";
import { listMyEvidenceDeadlines } from "@/server/domains/evidence/service";
import { listMyExceptionApprovalSteps, listMyExceptionDeadlines } from "@/server/domains/exception/service";
import { listMyNotifications } from "@/server/domains/notification/service";
import { listMyControlTests } from "@/server/domains/controltest/service";
import { listMyEngagementAssessments } from "@/server/domains/engagement/service";
import { listMyFindings } from "@/server/domains/finding/service";
import { listMyMappingApprovals } from "@/server/domains/framework/mapping";
import { listMySoaApprovals } from "@/server/domains/soa/service";
import { listMyAcknowledgements, listMyPolicyApprovals, listMyPolicyReviews } from "@/server/domains/policy/service";
import { listMyRemediation } from "@/server/domains/remediation/service";
import { listMyRisks } from "@/server/domains/risk/service";
import { listMyTreatments } from "@/server/domains/treatment/service";
import { todayUtc } from "@/server/validation";
import { assessmentGroup, dueState, partyRolesOn } from "./rules";

/**
 * My Work (backlog item 8, widened in G6): what the signed-in person has to do: risks they are
 * named on, assessments they are working on, approvals from every source they can decide or are
 * waiting for, treatments, exception and evidence deadlines, policy reviews and acknowledgements,
 * delegations and unread notifications.
 *
 * The workspace reads only through the domain services, each of which applies the caller's
 * organization, record visibility and permissions, so the workspace shows nothing the register,
 * the approvals page or a risk page would not. It records and changes nothing and is not audited,
 * consistent with reading the register. Each list shows at most WORKSPACE_LIST_LIMIT rows and
 * always reports the full count.
 */

export const WORKSPACE_LIST_LIMIT = 25;

export async function getWorkspace(ctx: RequestContext, now: Date = new Date()) {
  requirePermission(ctx, "risk.view");
  const today = todayUtc(now);
  const limit = WORKSPACE_LIST_LIMIT;

  const [risks, assessments, approvals, treatments] = await Promise.all([
    listMyRisks(ctx, limit),
    listMyAssessments(ctx, limit),
    listMyApprovals(ctx, limit),
    listMyTreatments(ctx, limit, now),
  ]);

  return {
    generatedAt: now,
    limit,
    risks: {
      total: risks.total,
      unassessed: risks.unassessed,
      outsideAppetite: risks.outsideAppetite,
      rows: risks.rows.map((r) => ({
        riskNumber: r.riskNumber,
        title: r.title,
        lifecycleStatus: r.lifecycleStatus,
        assessmentState: r.assessmentState,
        residualScore: r.residualScore,
        residualRating: r.residualRating,
        appetiteStatus: r.appetiteStatus,
        nextReviewDate: r.nextReviewDate,
        reviewOverdue: r.nextReviewDate ? r.nextReviewDate < today : false,
        yourRoles: partyRolesOn(ctx.userId, r),
      })),
    },
    assessments: {
      total: assessments.total,
      rows: assessments.rows.flatMap((a) => {
        const group = assessmentGroup(a.status);
        return group ? [{ id: a.id, group, version: a.version, wizardStep: a.wizardStep, updatedAt: a.updatedAt, submittedAt: a.submittedAt, riskNumber: a.risk.riskNumber, title: a.risk.title }] : [];
      }),
    },
    approvals: {
      truncated: approvals.truncated,
      toDecide: {
        total: approvals.toDecide.total,
        rows: approvals.toDecide.rows.map(toApprovalRow),
      },
      submitted: {
        total: approvals.submitted.total,
        rows: approvals.submitted.rows.map(toApprovalRow),
      },
    },
    treatments: {
      owned: {
        total: treatments.owned.total,
        overdue: treatments.owned.overdue,
        rows: treatments.owned.rows.map((t) => ({
          id: t.id,
          treatmentNumber: t.treatmentNumber,
          riskNumber: t.risk.riskNumber,
          riskTitle: t.risk.title,
          strategy: t.strategy,
          action: t.action,
          status: t.status,
          originalDueDate: t.originalDueDate,
          currentDueDate: t.currentDueDate,
          due: t.status === "COMPLETED_SELF_REPORTED" ? null : dueState(t.currentDueDate, today),
        })),
      },
      awaitingValidation: {
        total: treatments.awaitingValidation.total,
        rows: treatments.awaitingValidation.rows.map((t) => ({
          id: t.id,
          treatmentNumber: t.treatmentNumber,
          riskNumber: t.risk.riskNumber,
          riskTitle: t.risk.title,
          action: t.action,
          ownerName: t.owner.name,
          completedAt: t.completedAt,
        })),
      },
    },
  };
}

export type Workspace = Awaited<ReturnType<typeof getWorkspace>>;

/** Approvals waiting across modules (same total as My Work's "to decide" headline). */
export async function countMyWorkApprovalsToDecide(ctx: RequestContext, now: Date = new Date()) {
  const [risk, exceptionApprovals, policyApprovals, mappingApprovals, soaApprovals] = await Promise.all([
    isModuleEnabled("risk") && can(ctx, "risk.view") ? listMyApprovals(ctx, 1) : Promise.resolve(null),
    isModuleEnabled("exception") ? listMyExceptionApprovalSteps(ctx) : Promise.resolve([]),
    isModuleEnabled("policy") ? listMyPolicyApprovals(ctx, now) : Promise.resolve([]),
    isModuleEnabled("framework") ? listMyMappingApprovals(ctx, now) : Promise.resolve([]),
    isModuleEnabled("soa") ? listMySoaApprovals(ctx, now) : Promise.resolve([]),
  ]);
  return (
    (risk?.toDecide.total ?? 0) +
    exceptionApprovals.length +
    policyApprovals.filter((p) => !p.escalated).length +
    mappingApprovals.filter((m) => !m.escalated).length +
    soaApprovals.filter((m) => !m.escalated).length
  );
}

/**
 * My Work (G6): the risk workspace above, for people with risk access, plus everything else waiting
 * for the person: approvals from every approval source (risk assessments, exception steps, policy
 * steps, control mapping steps and Statement of Applicability steps), their exceptions' deadlines, evidence they are responsible for that is expiring, policy
 * reviews and acknowledgements, findings they own, remediation actions they own or may validate
 * (G11), control tests they are drafting or may review (G12), their approval delegations and their unread notifications. Each
 * list is read from the service that owns it, under the same access rules as that module's pages.
 * Like the workspace it changes nothing.
 */
export async function getMyWork(ctx: RequestContext, now: Date = new Date()) {
  const [risk, exceptionApprovals, policyApprovals, mappingApprovals, soaApprovals, exceptions, evidence, policyReviews, acknowledgements, findings, remediation, controlTests, engagementAssessments, delegations, notifications] = await Promise.all([
    isModuleEnabled("risk") && can(ctx, "risk.view") ? getWorkspace(ctx, now) : Promise.resolve(null),
    isModuleEnabled("exception") ? listMyExceptionApprovalSteps(ctx) : Promise.resolve([]),
    isModuleEnabled("policy") ? listMyPolicyApprovals(ctx, now) : Promise.resolve([]),
    isModuleEnabled("framework") ? listMyMappingApprovals(ctx, now) : Promise.resolve([]),
    isModuleEnabled("soa") ? listMySoaApprovals(ctx, now) : Promise.resolve([]),
    isModuleEnabled("exception") ? listMyExceptionDeadlines(ctx, now, WORKSPACE_LIST_LIMIT) : Promise.resolve(null),
    isModuleEnabled("evidence") ? listMyEvidenceDeadlines(ctx, now, WORKSPACE_LIST_LIMIT) : Promise.resolve(null),
    isModuleEnabled("policy") ? listMyPolicyReviews(ctx, now, WORKSPACE_LIST_LIMIT) : Promise.resolve(null),
    isModuleEnabled("policy") ? listMyAcknowledgements(ctx, now, WORKSPACE_LIST_LIMIT) : Promise.resolve([]),
    isModuleEnabled("finding") ? listMyFindings(ctx, WORKSPACE_LIST_LIMIT) : Promise.resolve(null),
    isModuleEnabled("remediation") || isModuleEnabled("finding") ? listMyRemediation(ctx, WORKSPACE_LIST_LIMIT, now) : Promise.resolve(null),
    isModuleEnabled("control") ? listMyControlTests(ctx, WORKSPACE_LIST_LIMIT) : Promise.resolve(null),
    isModuleEnabled("engagement") && can(ctx, "engagement.view") ? listMyEngagementAssessments(ctx, WORKSPACE_LIST_LIMIT) : Promise.resolve(null),
    isModuleEnabled("policy") ? listMyDelegations(ctx, now) : Promise.resolve(null),
    listMyNotifications(ctx, { show: "unread" }),
  ]);
  return {
    generatedAt: now,
    limit: WORKSPACE_LIST_LIMIT,
    risk,
    approvals: {
      exceptions: exceptionApprovals.map(({ exception, step }) => ({
        stepId: step.id,
        exceptionNumber: exception.exceptionNumber,
        title: exception.title,
        kind: step.kind,
        submittedAt: exception.submittedAt,
        requester: exception.requester.name,
        slaDueAt: step.slaDueAt,
        overdue: step.slaDueAt !== null && step.slaDueAt < now,
      })),
      policies: policyApprovals,
      mappings: mappingApprovals,
      soas: soaApprovals,
    },
    exceptions: isModuleEnabled("exception") && can(ctx, "exception.view") ? exceptions : null,
    evidence: isModuleEnabled("evidence") && can(ctx, "evidence.view") ? evidence : null,
    policyReviews: isModuleEnabled("policy") && can(ctx, "policy.view") ? policyReviews : null,
    acknowledgements: isModuleEnabled("policy") ? acknowledgements : null,
    findings: isModuleEnabled("finding") && can(ctx, "finding.view") ? findings : null,
    remediation: isModuleEnabled("finding") && can(ctx, "finding.view") ? remediation : null,
    controlTests: isModuleEnabled("control") && (can(ctx, "control.test") || can(ctx, "control.reviewTest")) ? controlTests : null,
    engagementAssessments: isModuleEnabled("engagement") && can(ctx, "engagement.view") ? engagementAssessments : null,
    delegations: isModuleEnabled("policy") ? delegations : null,
    notifications: { unread: notifications.unread, rows: notifications.rows.slice(0, 5) },
  };
}

type ApprovalListRow = Awaited<ReturnType<typeof listMyApprovals>>["toDecide"]["rows"][number];

function toApprovalRow(row: ApprovalListRow) {
  return {
    id: row.id,
    riskNumber: row.risk.riskNumber,
    title: row.risk.title,
    version: row.assessment.version,
    residualRating: row.assessment.residualRating,
    residualScore: row.assessment.residualScore,
    appetiteStatus: row.assessment.appetiteStatus,
    requestedByName: row.requestedBy.name,
    requestedAt: row.requestedAt,
  };
}
