import { EDITABLE_STATUSES } from "@/lib/assessment-records";
import { assetVisibilityWhere, assessmentVisibilityWhere, can, canOnAssessment, processVisibilityWhere, type RequestContext } from "@/server/authz/authorize";
import { getDb } from "@/server/db";
import { AppError, forbidden } from "@/server/errors";
import type { EvidenceSubject, EvidenceSubjectAdapter } from "@/server/domains/evidence/subjects";
import type { RecordAdapter, RelatedRecords } from "@/server/platform/records/types";
import { searchVisible } from "@/server/platform/search/match";
import {
  ASSESSMENT_EVIDENCE_ROLES,
  MAX_EVIDENCE_PER_ASSESSMENT,
  canAttachToAssessment,
  canManageAssessmentEvidence,
  findAssessmentForEvidence,
  findAssessmentRecord,
  listAssessmentActivity,
  lockAssessmentForEvidence,
  type AssessmentRecord,
} from "./service";

/**
 * The assessment module's adapter in the record registry (G15). Assessments take comments (the
 * reviewer comments of the plan) from anyone who may answer, review or manage them, and evidence
 * from a manager, the lead assessor or an assignee while they are open. Visibility is the
 * module's own rule (`assessmentVisibilityWhere`), which global search applies too.
 */

const href = (assessmentNumber: string) => `/assessments/${assessmentNumber}`;
const AUDIT = { prefix: "assessment", recordType: "Assessment" } as const;
const ROLES: readonly string[] = ASSESSMENT_EVIDENCE_ROLES;
export const ASSESSMENT_FROZEN_MESSAGE =
  "Documents are added and removed while the assessment is in Draft, Assigned or In progress. A submitted, approved, closed or cancelled assessment keeps the documents it was submitted with.";

const mayComment = (ctx: RequestContext, a: AssessmentRecord) =>
  canOnAssessment(ctx, "assessment.respond", a) || canOnAssessment(ctx, "assessment.approve", a) || canOnAssessment(ctx, "assessment.manage", a);

function evidenceSubject(a: AssessmentRecord): EvidenceSubject {
  return {
    type: "ASSESSMENT",
    id: a.id,
    label: a.assessmentNumber,
    title: a.title,
    href: `${href(a.assessmentNumber)}?tab=evidence`,
    classification: a.classification,
    frozen: !EDITABLE_STATUSES.includes(a.status),
    frozenMessage: ASSESSMENT_FROZEN_MESSAGE,
    version: null,
    audit: AUDIT,
    can: (ctx, action) => (action === "attach" ? canAttachToAssessment(ctx, a) : canManageAssessmentEvidence(ctx, a)),
    require: (ctx, action) => {
      const ok = action === "attach" ? canAttachToAssessment(ctx, a) : canManageAssessmentEvidence(ctx, a);
      if (!ok) throw forbidden(action === "attach" ? "Only a manager, the lead assessor or someone assigned to this assessment can add documents to it." : "Only an assessment manager can change these document settings.");
    },
    maxDocuments: MAX_EVIDENCE_PER_ASSESSMENT,
    record: a,
  };
}

const evidence: EvidenceSubjectAdapter = {
  async find(db, ctx, where) {
    return evidenceSubject(await findAssessmentForEvidence(db, ctx, where));
  },
  async lock(tx, ctx, id) {
    return evidenceSubject(await lockAssessmentForEvidence(tx, ctx, id));
  },
  link: (id) => ({ subjectType: "ASSESSMENT", assessmentId: id }),
  idOfLink: (link) => link.assessmentId,
  validRole: (role) => ROLES.includes(role),
  roles: ROLES,
  linkVisibilityWhere: (ctx) => ({ subjectType: "ASSESSMENT", assessment: assessmentVisibilityWhere(ctx) }),
  frozenLinkWhere: () => ({ subjectType: "ASSESSMENT", assessment: { status: { notIn: [...EDITABLE_STATUSES] } } }),
};

async function related(ctx: RequestContext, id: string): Promise<RelatedRecords> {
  const db = getDb();
  const a = await findAssessmentRecord(db, ctx, id);
  const [assets, processes, linked, assetTotal, processTotal, linkedTotal] = await Promise.all([
    db.asset.findMany({ where: { AND: [assetVisibilityWhere(ctx), { assessmentLinks: { some: { assessmentId: a.id } } }] }, orderBy: { assetNumber: "asc" }, select: { id: true, assetNumber: true, name: true, classification: true } }),
    db.businessProcess.findMany({ where: { AND: [processVisibilityWhere(ctx), { assessmentLinks: { some: { assessmentId: a.id } } }] }, orderBy: { processNumber: "asc" }, select: { id: true, processNumber: true, name: true, classification: true } }),
    db.assessment.findMany({
      where: { AND: [assessmentVisibilityWhere(ctx), { OR: [{ id: a.previousAssessmentId ?? "__none__" }, { previousAssessmentId: a.id }] }] },
      orderBy: { assessmentNumber: "asc" },
      select: { id: true, assessmentNumber: true, title: true, classification: true, previousAssessmentId: true },
    }),
    db.assessmentAsset.count({ where: { assessmentId: a.id } }),
    db.assessmentProcess.count({ where: { assessmentId: a.id } }),
    db.assessment.count({ where: { organizationId: ctx.organizationId, OR: [{ id: a.previousAssessmentId ?? "__none__" }, { previousAssessmentId: a.id }] } }),
  ]);
  return {
    rows: [
      ...assets.map((x) => ({ type: "ASSET" as const, id: x.id, label: x.assetNumber, title: x.name, href: `/inventory/assets/${x.assetNumber}`, classification: x.classification, relationship: "Asset in scope" })),
      ...processes.map((p) => ({ type: "BUSINESS_PROCESS" as const, id: p.id, label: p.processNumber, title: p.name, href: `/inventory/processes/${p.processNumber}`, classification: p.classification, relationship: "Process in scope" })),
      ...linked.map((x) => ({
        type: "ASSESSMENT" as const,
        id: x.id,
        label: x.assessmentNumber,
        title: x.title,
        href: href(x.assessmentNumber),
        classification: x.classification,
        relationship: x.previousAssessmentId === a.id ? "Reassessment of this assessment" : "Earlier assessment this one reassesses",
      })),
    ],
    hidden: assetTotal - assets.length + (processTotal - processes.length) + (linkedTotal - linked.length),
  };
}

export const assessmentRecords: RecordAdapter<"ASSESSMENT"> & { evidence: EvidenceSubjectAdapter } = {
  type: "ASSESSMENT",
  noun: "Assessment",
  href,
  async find(db, ctx, id) {
    const a = await findAssessmentRecord(db, ctx, id);
    return {
      type: "ASSESSMENT",
      id: a.id,
      label: a.assessmentNumber,
      title: a.title,
      href: href(a.assessmentNumber),
      classification: a.classification,
      audit: AUDIT,
      can: () => mayComment(ctx, a),
      require: () => {
        if (!mayComment(ctx, a)) throw forbidden("Only people who answer, review or manage this assessment can comment on it.");
      },
    };
  },
  async canView(ctx, id) {
    try {
      await findAssessmentRecord(getDb(), ctx, id);
      return true;
    } catch (e) {
      if (e instanceof AppError && e.code === "NOT_FOUND") return false;
      throw e;
    }
  },
  visibilityWhere: assessmentVisibilityWhere,
  async search(ctx, query, limit) {
    if (!can(ctx, "assessment.view")) return [];
    const rows = await searchVisible("Assessment", ctx.organizationId, query, limit, (ids) =>
      getDb().assessment.findMany({ where: { AND: [assessmentVisibilityWhere(ctx), { id: { in: ids } }] }, select: { id: true, assessmentNumber: true, title: true, classification: true } }),
    );
    return rows.map((r) => ({ type: "ASSESSMENT", id: r.id, label: r.assessmentNumber, title: r.title, href: href(r.assessmentNumber), classification: r.classification }));
  },
  listRelated: related,
  activity: listAssessmentActivity,
  commentArc: (id) => ({ assessmentId: id }),
  evidence,
};
