import {
  VENDOR_ACCESS_SELECT,
  can,
  canOnVendor,
  canViewVendor,
  requireOnVendor,
  vendorVisibilityWhere,
} from "@/server/authz/authorize";
import { getDb } from "@/server/db";
import { notFound } from "@/server/errors";
import type { EvidenceSubject, EvidenceSubjectAdapter } from "@/server/domains/evidence/subjects";
import type { RecordAdapter, RelatedRecord } from "@/server/platform/records/types";
import { searchVisible } from "@/server/platform/search/match";
import {
  MAX_EVIDENCE_PER_VENDOR,
  VENDOR_DUE_DILIGENCE_ROLES,
  VENDOR_EVIDENCE_FROZEN_MESSAGE,
} from "./due-diligence/evidence-rules";
import { vendorEvidenceFrozen } from "./rules";
import { findVendorForEvidence, listRisksForVendor, listVendorActivity, lockVendorForEvidence, type VendorEvidenceRecord } from "./service";

const vendorHref = (vendorNumber: string) => `/vendors/inventory/${vendorNumber}`;
const AUDIT = { prefix: "vendor", recordType: "Vendor" } as const;

function evidenceSubject(vendor: VendorEvidenceRecord): EvidenceSubject {
  const frozen = vendorEvidenceFrozen(vendor.retiredAt, vendor.lifecycleStatus);
  return {
    type: "VENDOR",
    id: vendor.id,
    label: vendor.vendorNumber,
    title: vendor.legalName,
    href: vendorHref(vendor.vendorNumber),
    classification: vendor.classification,
    frozen,
    frozenMessage: VENDOR_EVIDENCE_FROZEN_MESSAGE,
    version: null,
    audit: AUDIT,
    can: (ctx, action) => canOnVendor(ctx, action === "attach" ? "vendor.manage" : "vendor.manage", vendor),
    require: (ctx, action) => requireOnVendor(ctx, action === "attach" ? "vendor.manage" : "vendor.manage", vendor),
    maxDocuments: MAX_EVIDENCE_PER_VENDOR,
    record: vendor,
  };
}

const evidence: EvidenceSubjectAdapter = {
  async find(db, ctx, where) {
    return evidenceSubject(await findVendorForEvidence(db, ctx, "label" in where ? { vendorNumber: where.label } : where));
  },
  async lock(tx, ctx, id) {
    return evidenceSubject(await lockVendorForEvidence(tx, ctx, id));
  },
  link: (id) => ({ subjectType: "VENDOR", vendorId: id }),
  idOfLink: (link) => link.vendorId,
  validRole: (role) => VENDOR_DUE_DILIGENCE_ROLES.includes(role as (typeof VENDOR_DUE_DILIGENCE_ROLES)[number]),
  roles: VENDOR_DUE_DILIGENCE_ROLES,
  linkVisibilityWhere: (ctx) =>
    can(ctx, "vendor.view") ? { subjectType: "VENDOR", vendor: vendorVisibilityWhere(ctx) } : { id: "__none__" },
  frozenLinkWhere: () => ({
    subjectType: "VENDOR",
    OR: [{ vendor: { retiredAt: { not: null } } }, { vendor: { lifecycleStatus: "ARCHIVED" } }],
  }),
};

export const vendorRecords: RecordAdapter<"VENDOR"> & { evidence: EvidenceSubjectAdapter } = {
  type: "VENDOR",
  noun: "Vendor",
  href: vendorHref,
  evidence,
  async find(db, ctx, id) {
    const vendor = await db.vendor.findFirst({
      where: { id, organizationId: ctx.organizationId },
      select: { ...VENDOR_ACCESS_SELECT, id: true, vendorNumber: true, legalName: true },
    });
    if (!vendor || !canViewVendor(ctx, vendor)) throw notFound("Vendor");
    return {
      type: "VENDOR",
      id: vendor.id,
      label: vendor.vendorNumber,
      title: vendor.legalName,
      href: vendorHref(vendor.vendorNumber),
      classification: vendor.classification,
      audit: AUDIT,
      can: (action) => action === "comment" && canOnVendor(ctx, "vendor.comment", vendor),
      require: (action) => {
        if (action === "comment") requireOnVendor(ctx, "vendor.comment", vendor);
      },
    };
  },
  async canView(ctx, id) {
    const vendor = await getDb().vendor.findFirst({ where: { id, organizationId: ctx.organizationId }, select: VENDOR_ACCESS_SELECT });
    return !!vendor && canViewVendor(ctx, vendor);
  },
  visibilityWhere: vendorVisibilityWhere,
  async search(ctx, query, limit) {
    if (!can(ctx, "vendor.view")) return [];
    const rows = await searchVisible("Vendor", ctx.organizationId, query, limit, (ids) =>
      getDb().vendor.findMany({
        where: { AND: [vendorVisibilityWhere(ctx), { id: { in: ids } }] },
        select: { id: true, vendorNumber: true, legalName: true, classification: true },
      }),
    );
    return rows.map((r) => ({ type: "VENDOR", id: r.id, label: r.vendorNumber, title: r.legalName, href: vendorHref(r.vendorNumber), classification: r.classification }));
  },
  async listRelated(ctx, id) {
    const risks = await listRisksForVendor(ctx, id);
    const rows: RelatedRecord[] = risks.rows.map((r) => ({
      type: "RISK",
      id: r.id,
      label: r.riskNumber,
      title: r.title,
      href: `/risks/${r.riskNumber}`,
      classification: r.classification,
      relationship: "Linked to this vendor",
    }));
    return { rows, hidden: risks.hidden };
  },
  activity: listVendorActivity,
  commentArc: (id) => ({ vendorId: id }),
};