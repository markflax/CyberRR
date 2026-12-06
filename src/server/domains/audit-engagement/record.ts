import { can, requirePermission } from "@/server/authz/authorize";
import { getDb } from "@/server/db";
import { notFound } from "@/server/errors";
import type { EvidenceSubject, EvidenceSubjectAdapter } from "@/server/domains/evidence/subjects";
import type { RecordAdapter, RelatedRecord } from "@/server/platform/records/types";
import {
  AUDIT_REQUEST_EVIDENCE_FROZEN_MESSAGE,
  AUDIT_REQUEST_EVIDENCE_ROLES,
  MAX_EVIDENCE_PER_AUDIT_REQUEST,
} from "./evidence-rules";
import { auditRequestEvidenceFrozen, findAuditRequestForEvidence, lockAuditRequestForEvidence } from "./service";

const requestHref = (requestNumber: string) => `/reporting/audits/requests/${requestNumber}`;
const AUDIT = { prefix: "audit_engagement", recordType: "AuditRequest" } as const;

function evidenceSubject(request: Awaited<ReturnType<typeof findAuditRequestForEvidence>>): EvidenceSubject {
  const frozen = auditRequestEvidenceFrozen(request);
  return {
    type: "AUDIT_REQUEST",
    id: request.id,
    label: request.requestNumber,
    title: request.title,
    href: requestHref(request.requestNumber),
    classification: "INTERNAL",
    frozen,
    frozenMessage: AUDIT_REQUEST_EVIDENCE_FROZEN_MESSAGE,
    version: null,
    audit: AUDIT,
    can: (ctx) => can(ctx, "audit.engagement.manage"),
    require: (ctx) => requirePermission(ctx, "audit.engagement.manage"),
    maxDocuments: MAX_EVIDENCE_PER_AUDIT_REQUEST,
    record: request,
  };
}

const evidence: EvidenceSubjectAdapter = {
  async find(db, ctx, where) {
    return evidenceSubject(await findAuditRequestForEvidence(db, ctx, "label" in where ? { requestNumber: where.label } : where));
  },
  async lock(tx, ctx, id) {
    return evidenceSubject(await lockAuditRequestForEvidence(tx, ctx, id));
  },
  link: (id) => ({ subjectType: "AUDIT_REQUEST", auditRequestId: id }),
  idOfLink: (link) => link.auditRequestId,
  validRole: (role) => AUDIT_REQUEST_EVIDENCE_ROLES.includes(role as (typeof AUDIT_REQUEST_EVIDENCE_ROLES)[number]),
  roles: AUDIT_REQUEST_EVIDENCE_ROLES,
  linkVisibilityWhere: (ctx) =>
    can(ctx, "audit.engagement.view")
      ? { subjectType: "AUDIT_REQUEST", auditRequest: { organizationId: ctx.organizationId } }
      : { id: "__none__" },
  frozenLinkWhere: () => ({
    subjectType: "AUDIT_REQUEST",
    OR: [
      { auditRequest: { submissionStatus: "WAIVED" } },
      { auditRequest: { reviewStatus: "ACCEPTED" } },
      { auditRequest: { engagement: { status: "CLOSED" } } },
    ],
  }),
};

export const auditRequestRecords: RecordAdapter<"AUDIT_REQUEST"> & { evidence: EvidenceSubjectAdapter } = {
  type: "AUDIT_REQUEST",
  noun: "Audit request",
  href: requestHref,
  evidence,
  async find(db, ctx, id) {
    const request = await db.auditRequest.findFirst({
      where: { id, organizationId: ctx.organizationId },
      select: { id: true, requestNumber: true, title: true },
    });
    if (!request || !can(ctx, "audit.engagement.view")) throw notFound("Audit request");
    return {
      type: "AUDIT_REQUEST",
      id: request.id,
      label: request.requestNumber,
      title: request.title,
      href: requestHref(request.requestNumber),
      classification: "INTERNAL",
      audit: AUDIT,
      can: () => false,
      require: () => {},
    };
  },
  async canView(ctx, id) {
    if (!can(ctx, "audit.engagement.view")) return false;
    const row = await getDb().auditRequest.findFirst({ where: { id, organizationId: ctx.organizationId }, select: { id: true } });
    return !!row;
  },
  visibilityWhere: (ctx) =>
    can(ctx, "audit.engagement.view") ? { organizationId: ctx.organizationId } : { id: "__none__" },
  async search(ctx, query, limit) {
    if (!can(ctx, "audit.engagement.view")) return [];
    const rows = await getDb().auditRequest.findMany({
      where: {
        organizationId: ctx.organizationId,
        AND: query.terms.map((term) => ({
          OR: [
            { requestNumber: { contains: term, mode: "insensitive" } },
            { title: { contains: term, mode: "insensitive" } },
          ],
        })),
      },
      select: { id: true, requestNumber: true, title: true },
      take: limit,
      orderBy: { requestNumber: "desc" },
    });
    return rows.map((r) => ({
      type: "AUDIT_REQUEST",
      id: r.id,
      label: r.requestNumber,
      title: r.title,
      href: requestHref(r.requestNumber),
      classification: "INTERNAL" as const,
    }));
  },
  async listRelated(_ctx, _id): Promise<{ rows: RelatedRecord[]; hidden: number }> {
    return { rows: [], hidden: 0 };
  },
  async activity() {
    return [];
  },
};