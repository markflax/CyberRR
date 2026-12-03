import { ExceptionDocumentKind } from "@/generated/prisma/enums";
import { label as words } from "@/lib/format";
import { can, canOnException, canViewRisk, exceptionVisibilityWhere, requireOnException, RISK_ACCESS_SELECT, type RequestContext } from "@/server/authz/authorize";
import { getDb } from "@/server/db";
import { AppError } from "@/server/errors";
import type { EvidenceSubject, EvidenceSubjectAdapter } from "@/server/domains/evidence/subjects";
import type { RecordAdapter, RecordHandle } from "@/server/platform/records/types";
import { evidenceFrozen, FROZEN_MESSAGE, MAX_EVIDENCE_PER_EXCEPTION } from "./evidence-rules";
import { findExceptionForEvidence, listExceptionActivity, listExceptions, lockExceptionForEvidence, type EvidenceExceptionRecord } from "./service";

/** The exception module's adapter in the record registry. Every answer comes from the exception module's own visibility rules. */

const href = (exceptionNumber: string) => `/exceptions/${exceptionNumber}`;
const AUDIT = { prefix: "exception", recordType: "Exception" } as const;

function evidenceSubject(ex: EvidenceExceptionRecord): EvidenceSubject {
  return {
    type: "EXCEPTION",
    id: ex.id,
    label: ex.exceptionNumber,
    classification: ex.classification,
    frozen: evidenceFrozen(ex.status),
    frozenMessage: FROZEN_MESSAGE,
    version: ex.currentVersion?.version ?? null,
    audit: AUDIT,
    can: (ctx, action) => canOnException(ctx, action === "attach" ? "exception.edit" : "exception.evidenceManage", ex),
    require: (ctx, action) => requireOnException(ctx, action === "attach" ? "exception.edit" : "exception.evidenceManage", ex),
    maxDocuments: MAX_EVIDENCE_PER_EXCEPTION,
    record: ex,
  };
}

const EXCEPTION_ROLES: readonly string[] = Object.values(ExceptionDocumentKind);

const evidence: EvidenceSubjectAdapter = {
  async find(db, ctx, where) {
    return evidenceSubject(await findExceptionForEvidence(db, ctx, "label" in where ? { exceptionNumber: where.label } : where));
  },
  async lock(tx, ctx, id) {
    return evidenceSubject(await lockExceptionForEvidence(tx, ctx, id));
  },
  link: (id) => ({ subjectType: "EXCEPTION", exceptionId: id }),
  idOfLink: (link) => link.exceptionId,
  validRole: (role) => EXCEPTION_ROLES.includes(role),
  roles: EXCEPTION_ROLES,
};

function handle(ctx: RequestContext, ex: EvidenceExceptionRecord): RecordHandle {
  return {
    type: "EXCEPTION",
    id: ex.id,
    label: ex.exceptionNumber,
    title: ex.title,
    href: href(ex.exceptionNumber),
    classification: ex.classification,
    audit: AUDIT,
    can: () => canOnException(ctx, "exception.comment", ex),
    require: () => requireOnException(ctx, "exception.comment", ex),
  };
}

export const exceptionRecords: RecordAdapter<"EXCEPTION"> & { evidence: EvidenceSubjectAdapter } = {
  type: "EXCEPTION",
  noun: "Exception",
  href,
  async find(db, ctx, id) {
    return handle(ctx, await findExceptionForEvidence(db, ctx, { id }));
  },
  async canView(ctx, id) {
    try {
      await findExceptionForEvidence(getDb(), ctx, { id });
      return true;
    } catch (e) {
      if (e instanceof AppError && e.code === "NOT_FOUND") return false;
      throw e;
    }
  },
  visibilityWhere: exceptionVisibilityWhere,
  async search(ctx, q, limit) {
    if (!can(ctx, "exception.view")) return [];
    const { rows } = await listExceptions(ctx, { q, pageSize: limit });
    return rows.map((r) => ({ type: "EXCEPTION", id: r.id, label: r.exceptionNumber, title: r.title, href: href(r.exceptionNumber), classification: r.classification }));
  },
  async listRelated(ctx, id) {
    const db = getDb();
    const ex = await findExceptionForEvidence(db, ctx, { id });
    const links = await db.exceptionRiskLink.findMany({
      where: { organizationId: ctx.organizationId, exceptionId: ex.id },
      include: { risk: { select: { ...RISK_ACCESS_SELECT, id: true, riskNumber: true, title: true } } },
      orderBy: { createdAt: "asc" },
    });
    const visible = links.filter((l) => canViewRisk(ctx, l.risk));
    return {
      rows: visible.map((l) => ({
        type: "RISK",
        id: l.risk.id,
        label: l.risk.riskNumber,
        title: l.risk.title,
        href: `/risks/${l.risk.riskNumber}`,
        classification: l.risk.classification,
        relationship: words(l.relationship),
      })),
      hidden: links.length - visible.length,
    };
  },
  activity: listExceptionActivity,
  commentArc: (id) => ({ exceptionId: id }),
  evidence,
};
