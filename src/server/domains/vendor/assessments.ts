import { requireOnVendor, requirePermission, type RequestContext } from "@/server/authz/authorize";
import { getDb } from "@/server/db";
import { notFound, validation } from "@/server/errors";
import { createEngagementAssessment, updateEngagementMetadata } from "@/server/domains/engagement/service";
import { parse } from "@/server/validation";
import { z } from "zod";
import { findVendorForEvidence } from "./service";

const createVendorAssessmentSchema = z.object({
  vendorNumber: z.string().min(3).max(32),
  templateId: z.string().min(1).max(64),
  title: z.string().trim().min(3).max(200),
  description: z.string().trim().max(4000).optional(),
});

/** Starts a vendor-linked engagement assessment from a published template (staff-recorded until G26). */
export async function createVendorAssessment(ctx: RequestContext, raw: unknown) {
  requirePermission(ctx, "engagement.manage");
  requirePermission(ctx, "vendor.manage");
  const input = parse(createVendorAssessmentSchema, raw);
  const vendor = await findVendorForEvidence(getDb(), ctx, { vendorNumber: input.vendorNumber });
  requireOnVendor(ctx, "vendor.manage", vendor);
  const template = await getDb().assessmentTemplate.findFirst({
    where: { id: input.templateId, organizationId: ctx.organizationId, assessmentType: { not: "VENDOR_INTAKE" } },
    select: { id: true, assessmentType: true, publications: { take: 1, orderBy: { version: "desc" }, select: { id: true } } },
  });
  if (!template?.publications[0]) {
    throw validation("Some fields need attention.", [{ path: "templateId", message: "Choose a published template." }]);
  }
  const created = await createEngagementAssessment(ctx, {
    title: input.title,
    description: input.description,
    templateId: template.id,
    assessmentType: template.assessmentType,
    vendorId: vendor.id,
  });
  await updateEngagementMetadata(ctx, created.assessmentNumber, {
    rowVersion: created.rowVersion,
    scopeStatement: `Vendor ${vendor.vendorNumber}: ${vendor.legalName}`,
  });
  return { assessmentNumber: created.assessmentNumber, vendorNumber: vendor.vendorNumber };
}

export async function findVendorForAssessmentNumber(ctx: RequestContext, assessmentNumber: string) {
  const row = await getDb().engagementAssessment.findFirst({
    where: { organizationId: ctx.organizationId, assessmentNumber, vendorId: { not: null } },
    select: { vendor: { select: { vendorNumber: true, legalName: true } } },
  });
  if (!row?.vendor) throw notFound("Assessment");
  return row.vendor;
}