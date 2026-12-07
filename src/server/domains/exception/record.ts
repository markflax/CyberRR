import { ExceptionDocumentKind } from "@/generated/prisma/enums";
import { label as words } from "@/lib/format";
import {
  ASSET_ACCESS_SELECT,
  can,
  canOnException,
  canViewAsset,
  canViewRisk,
  exceptionVisibilityWhere,
  requireOnException,
  RISK_ACCESS_SELECT,
  type RequestContext,
} from "@/server/authz/authorize";
import { getDb } from "@/server/db";
import { AppError } from "@/server/errors";
import type { EvidenceSubject, EvidenceSubjectAdapter } from "@/server/domains/evidence/subjects";
import type { RecordAdapter, RecordHandle } from "@/server/platform/records/types";
import { searchVisible } from "@/server/platform/search/match";
import { EVIDENCE_FROZEN_STATUSES, evidenceFrozen, FROZEN_MESSAGE, MAX_EVIDENCE_PER_EXCEPTION } from "./evidence-rules";
import { describePolicyVersion } from "@/server/domains/policy/service";
import { findExceptionForEvidence, listExceptionActivity, lockExceptionForEvidence, type EvidenceExceptionRecord } from "./service";

/** The exception module's adapter in the record registry. Every answer comes from the exception module's own visibility rules. */

const href = (exceptionNumber: string) => `/exceptions/${exceptionNumber}`;
const AUDIT = { prefix: "exception", recordType: "Exception" } as const;

function evidenceSubject(ex: EvidenceExceptionRecord): EvidenceSubject {
  return {
    type: "EXCEPTION",
    id: ex.id,
    label: ex.exceptionNumber,
    title: ex.title,
    href: href(ex.exceptionNumber),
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
  linkVisibilityWhere: (ctx) => ({ subjectType: "EXCEPTION", exception: exceptionVisibilityWhere(ctx) }),
  frozenLinkWhere: () => ({ subjectType: "EXCEPTION", exception: { status: { in: [...EVIDENCE_FROZEN_STATUSES] } } }),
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
  async search(ctx, query, limit) {
    if (!can(ctx, "exception.view")) return [];
    const rows = await searchVisible("Exception", ctx.organizationId, query, limit, (ids) =>
      getDb().exception.findMany({
        where: { AND: [exceptionVisibilityWhere(ctx), { id: { in: ids } }] },
        select: { id: true, exceptionNumber: true, title: true, classification: true },
      }),
    );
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
    const items = await db.exceptionScopeItem.findMany({
      where: { exceptionId: ex.id, assetId: { not: null } },
      select: { excluded: true, asset: { select: { ...ASSET_ACCESS_SELECT, id: true, assetNumber: true, name: true } } },
      orderBy: { identifier: "asc" },
    });
    const assets = new Map<string, { asset: NonNullable<(typeof items)[number]["asset"]>; excluded: boolean }>();
    for (const item of items) {
      if (!item.asset) continue;
      const seen = assets.get(item.asset.id);
      assets.set(item.asset.id, { asset: item.asset, excluded: (seen?.excluded ?? true) && item.excluded });
    }
    const visibleAssets = [...assets.values()].filter((a) => canViewAsset(ctx, a.asset));
    const deviated = await db.exception.findFirst({ where: { id: ex.id, organizationId: ctx.organizationId }, select: { deviatedPolicyVersionId: true } });
    const policy = await describePolicyVersion(ctx, deviated?.deviatedPolicyVersionId ?? null);
    const policyHidden = deviated?.deviatedPolicyVersionId && !policy ? 1 : 0;
    return {
      rows: [
        ...visible.map((l) => ({
          type: "RISK" as const,
          id: l.risk.id,
          label: l.risk.riskNumber,
          title: l.risk.title,
          href: `/risks/${l.risk.riskNumber}`,
          classification: l.risk.classification,
          relationship: words(l.relationship),
        })),
        ...visibleAssets.map(({ asset, excluded }) => ({
          type: "ASSET" as const,
          id: asset.id,
          label: asset.assetNumber,
          title: asset.name,
          href: `/inventory/assets/${asset.assetNumber}`,
          classification: asset.classification,
          relationship: excluded ? "Excluded from scope" : "In scope",
        })),
        ...(policy?.record ? [{ ...policy.record, relationship: "Deviates from this policy" }] : []),
      ],
      hidden: links.length - visible.length + assets.size - visibleAssets.length + policyHidden,
    };
  },
  activity: listExceptionActivity,
  commentArc: (id) => ({ exceptionId: id }),
  evidence,
};
