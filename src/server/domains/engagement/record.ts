import { listEngagementActivity } from "./activity";
import {
  canOnEngagement,
  canViewEngagement,
  engagementVisibilityWhere,
  ENGAGEMENT_ACCESS_SELECT,
  requireOnEngagement,
  type RequestContext,
} from "@/server/authz/authorize";
import { getDb, type Db, type Tx } from "@/server/db";
import { notFound } from "@/server/errors";
import type { EvidenceSubject, EvidenceSubjectAdapter } from "@/server/domains/evidence/subjects";
import type { RecordAdapter } from "@/server/platform/records/types";
import { lockEngagementForEvidence } from "./evidence";

const href = (assessmentNumber: string) => `/assessments/${assessmentNumber}`;
const AUDIT = { prefix: "engagement", recordType: "EngagementAssessment" } as const;
const EVIDENCE_ROLES = ["SUPPORTING", "QUESTIONNAIRE_EVIDENCE", "OTHER_SUPPORTING"] as const;
const MAX_EVIDENCE = 50;

function evidenceSubject(e: Awaited<ReturnType<typeof lockEngagementForEvidence>>): EvidenceSubject {
  const frozen = ["UNDER_REVIEW", "APPROVED", "CLOSED"].includes(e.status);
  return {
    type: "ENGAGEMENT_ASSESSMENT",
    id: e.id,
    label: e.assessmentNumber,
    title: e.title,
    href: href(e.assessmentNumber),
    classification: e.dataClassification ?? "INTERNAL",
    frozen,
    frozenMessage: "This assessment is under review or closed; its evidence cannot be changed.",
    version: e.templatePublicationVersion,
    audit: AUDIT,
    can: (ctx) => canOnEngagement(ctx, "engagement.manage", e),
    require: (ctx) => requireOnEngagement(ctx, "engagement.manage", e),
    maxDocuments: MAX_EVIDENCE,
    record: e,
  };
}

const evidence: EvidenceSubjectAdapter = {
  async find(db, ctx, where) {
    if (!("id" in where)) throw notFound("Assessment");
    return evidenceSubject(await lockEngagementForEvidence(db, ctx, where.id, false));
  },
  async lock(tx, ctx, id) {
    return evidenceSubject(await lockEngagementForEvidence(tx, ctx, id, true));
  },
  link: (id) => ({ subjectType: "ENGAGEMENT_ASSESSMENT", engagementAssessmentId: id }),
  idOfLink: (link) => link.engagementAssessmentId ?? null,
  validRole: (role) => EVIDENCE_ROLES.includes(role as (typeof EVIDENCE_ROLES)[number]),
  roles: EVIDENCE_ROLES,
  linkVisibilityWhere: (ctx) => ({ subjectType: "ENGAGEMENT_ASSESSMENT", engagementAssessment: engagementVisibilityWhere(ctx) }),
  frozenLinkWhere: () => ({ subjectType: "ENGAGEMENT_ASSESSMENT", engagementAssessment: { status: { in: ["UNDER_REVIEW", "APPROVED", "CLOSED"] } } }),
};

async function findVisible(db: Db | Tx, ctx: RequestContext, id: string) {
  const row = await db.engagementAssessment.findFirst({
    where: { id, organizationId: ctx.organizationId },
    select: { ...ENGAGEMENT_ACCESS_SELECT, id: true, assessmentNumber: true, title: true },
  });
  if (!row || !canViewEngagement(ctx, row)) throw notFound("Assessment");
  return row;
}

export const engagementRecords: RecordAdapter<"ENGAGEMENT_ASSESSMENT"> & { evidence: EvidenceSubjectAdapter } = {
  type: "ENGAGEMENT_ASSESSMENT",
  noun: "Engagement assessment",
  href,
  async find(db, ctx, id) {
    const row = await findVisible(db, ctx, id);
    return {
      type: "ENGAGEMENT_ASSESSMENT",
      id: row.id,
      label: row.assessmentNumber,
      title: row.title,
      href: href(row.assessmentNumber),
      classification: row.dataClassification ?? "INTERNAL",
      audit: AUDIT,
      can: (action) => (action === "comment" ? canOnEngagement(ctx, "engagement.view", row) : false),
      require: (action) => {
        if (action !== "comment") throw notFound("Assessment");
        requireOnEngagement(ctx, "engagement.view", row);
      },
    };
  },
  async canView(ctx, id) {
    const row = await getDb().engagementAssessment.findFirst({ where: { id, organizationId: ctx.organizationId }, select: ENGAGEMENT_ACCESS_SELECT });
    return !!row && canViewEngagement(ctx, row);
  },
  visibilityWhere: engagementVisibilityWhere,
  async search() {
    return [];
  },
  async listRelated() {
    return { rows: [], hidden: 0 };
  },
  activity: listEngagementActivity,
  commentArc: (id) => ({ engagementAssessmentId: id }),
  evidence,
};