import { requirePermission, type RequestContext } from "@/server/authz/authorize";
import { listMyApprovals, listMyAssessments } from "@/server/domains/assessment/service";
import { listMyRisks } from "@/server/domains/risk/service";
import { listMyTreatments } from "@/server/domains/treatment/service";
import { todayUtc } from "@/server/validation";
import { assessmentGroup, dueState, partyRolesOn } from "./rules";

/**
 * My Workspace (backlog item 8): what the signed-in person has to do, in four lists: risks they
 * are named on, assessments they are working on, approvals they can decide or are waiting for,
 * and treatments they own or can validate.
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
