import {
  VENDOR_ACCESS_SELECT,
  can,
  canOnVendor,
  canViewVendor,
  requireOnVendor,
  vendorVisibilityWhere,
} from "@/server/authz/authorize";
import { getDb } from "@/server/db";
import type { RecordAdapter, RelatedRecord } from "@/server/platform/records/types";
import { searchVisible } from "@/server/platform/search/match";
import { notFound } from "@/server/errors";
import { listRisksForVendor, listVendorActivity } from "./service";

const vendorHref = (vendorNumber: string) => `/vendors/inventory/${vendorNumber}`;

export const vendorRecords: RecordAdapter<"VENDOR"> = {
  type: "VENDOR",
  noun: "Vendor",
  href: vendorHref,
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
      audit: { prefix: "vendor", recordType: "Vendor" },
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