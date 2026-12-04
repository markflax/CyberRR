import { recordAudit } from "@/server/audit/audit";
import { requireOnVendor, requirePermission, vendorVisibilityWhere, type RequestContext } from "@/server/authz/authorize";
import { getDb, type Tx } from "@/server/db";
import { conflict, forbidden, notFound, validation } from "@/server/errors";
import { evidenceNumberSchema } from "@/server/domains/evidence/schemas";
import { expiryState } from "@/server/domains/evidence/rules";
import { listEvidence } from "@/server/domains/evidence/service";
import { findSubject } from "@/server/domains/evidence/subjects";
import { parse, toDateOrNull, todayUtc } from "@/server/validation";
import { findVendorForEvidence, type VendorEvidenceRecord } from "../service";
import { attestationExpectedForRole } from "./evidence-rules";
import { attestationDetailSchema, attestationReviewSchema, attestationUpdateSchema } from "./schemas";

const stale = () => conflict("This attestation was changed by someone else. Reload the page and try again.");

async function lockEvidenceForVendor(tx: Tx, ctx: RequestContext, evidenceId: string) {
  const link = await tx.evidenceLink.findFirst({
    where: { evidenceId, organizationId: ctx.organizationId, subjectType: "VENDOR" },
    select: { vendorId: true },
  });
  if (!link?.vendorId) throw notFound("Evidence");
  const vendor = await findVendorForEvidence(tx, ctx, { id: link.vendorId });
  requireOnVendor(ctx, "vendor.manage", vendor);
  return { vendor, evidenceId };
}

export async function saveAttestationDetail(ctx: RequestContext, evidenceNumber: string, raw: unknown) {
  requirePermission(ctx, "vendor.manage");
  if (!evidenceNumberSchema.safeParse(evidenceNumber).success) throw notFound("Evidence");
  const input = parse(attestationDetailSchema, raw);
  const db = getDb();
  const evidence = await db.evidence.findFirst({
    where: { organizationId: ctx.organizationId, evidenceNumber },
    select: { id: true, evidenceNumber: true, expiresOn: true },
  });
  if (!evidence) throw notFound("Evidence");
  return db.$transaction(async (tx) => {
    await lockEvidenceForVendor(tx, ctx, evidence.id);
    const link = await tx.evidenceLink.findFirstOrThrow({
      where: { evidenceId: evidence.id, subjectType: "VENDOR" },
      select: { role: true },
    });
    if (!attestationExpectedForRole(link.role) && input.documentKind !== link.role) {
      throw validation("The document type must match the due-diligence role on the link.", [{ path: "documentKind", message: "Choose the linked document type." }]);
    }
    const expiresOn = toDateOrNull(input.expiresOn);
    const issuedOn = toDateOrNull(input.issuedOn);
    if (issuedOn && expiresOn && expiresOn.getTime() < issuedOn.getTime()) {
      throw validation("The expiry date cannot be before the issue date.", [{ path: "expiresOn", message: "Choose a date on or after the issue date." }]);
    }
    const data = {
      documentKind: input.documentKind,
      issuedOn,
      expiresOn,
      scope: input.scope?.trim() || null,
      limitations: input.limitations?.trim() || null,
    };
    const existing = await tx.evidenceAttestationDetail.findUnique({ where: { evidenceId: evidence.id } });
    if (existing) {
      const updated = await tx.evidenceAttestationDetail.update({
        where: { id: existing.id },
        data: { ...data, rowVersion: { increment: 1 } },
      });
      await tx.evidence.update({ where: { id: evidence.id }, data: { expiresOn, rowVersion: { increment: 1 } } });
      await recordAudit(tx, ctx, {
        action: "vendor.attestation_updated",
        recordType: "Evidence",
        recordId: evidence.id,
        recordLabel: evidence.evidenceNumber,
        newValues: data,
      });
      return { rowVersion: updated.rowVersion };
    }
    const created = await tx.evidenceAttestationDetail.create({
      data: {
        organizationId: ctx.organizationId,
        evidenceId: evidence.id,
        ...data,
      },
    });
    await tx.evidence.update({ where: { id: evidence.id }, data: { expiresOn, rowVersion: { increment: 1 } } });
    await recordAudit(tx, ctx, {
      action: "vendor.attestation_recorded",
      recordType: "Evidence",
      recordId: evidence.id,
      recordLabel: evidence.evidenceNumber,
      newValues: data,
    });
    return { rowVersion: created.rowVersion };
  });
}

export async function updateAttestationDetail(ctx: RequestContext, evidenceNumber: string, raw: unknown) {
  const input = parse(attestationUpdateSchema, raw);
  return saveAttestationDetail(ctx, evidenceNumber, input);
}

export async function reviewAttestationDetail(ctx: RequestContext, evidenceNumber: string, raw: unknown, now = new Date()) {
  requirePermission(ctx, "vendor.manage");
  if (!evidenceNumberSchema.safeParse(evidenceNumber).success) throw notFound("Evidence");
  const input = parse(attestationReviewSchema, raw);
  if (input.status === "REJECTED" && (!input.note || input.note.trim().length < 10)) {
    throw validation("A rejection needs a reason of at least ten characters.", [{ path: "note", message: "Explain what is wrong with this attestation." }]);
  }
  const db = getDb();
  const evidence = await db.evidence.findFirst({
    where: { organizationId: ctx.organizationId, evidenceNumber },
    select: { id: true, evidenceNumber: true, createdById: true },
  });
  if (!evidence) throw notFound("Evidence");
  if (evidence.createdById === ctx.userId) throw forbidden("Someone other than the person who uploaded the evidence must review the attestation.");
  return db.$transaction(async (tx) => {
    const { vendor } = await lockEvidenceForVendor(tx, ctx, evidence.id);
    const detail = await tx.evidenceAttestationDetail.findUnique({ where: { evidenceId: evidence.id } });
    if (!detail) throw validation("Record attestation details before reviewing them.", [{ path: "documentKind", message: "Attestation not recorded yet." }]);
    if (detail.rowVersion !== input.rowVersion) throw stale();
    await tx.evidenceAttestationDetail.update({
      where: { id: detail.id },
      data: {
        diligenceReviewStatus: input.status,
        diligenceReviewerId: ctx.userId,
        diligenceReviewedAt: now,
        diligenceReviewNote: input.note?.trim() || null,
        rowVersion: { increment: 1 },
      },
    });
    await recordAudit(tx, ctx, {
      action: "vendor.attestation_reviewed",
      recordType: "Vendor",
      recordId: vendor.id,
      recordLabel: vendor.vendorNumber,
      newValues: { evidenceNumber, status: input.status },
      rationale: input.note ?? undefined,
    });
    return { evidenceNumber };
  });
}

export async function getVendorDueDiligenceWorkspace(ctx: RequestContext, vendorNumber: string, now = new Date()) {
  const db = getDb();
  const subject = await findSubject(db, ctx, "VENDOR", { label: vendorNumber });
  const vendor = subject.record as VendorEvidenceRecord;
  const listing = await listEvidence(ctx, subject, now);
  const evidenceIds = listing.documents.map((d) => d.id);
  const attestations = evidenceIds.length
    ? await db.evidenceAttestationDetail.findMany({
        where: { evidenceId: { in: evidenceIds } },
        select: {
          evidenceId: true,
          documentKind: true,
          issuedOn: true,
          expiresOn: true,
          scope: true,
          limitations: true,
          diligenceReviewStatus: true,
          diligenceReviewedAt: true,
          rowVersion: true,
        },
      })
    : [];
  const byEvidence = new Map(attestations.map((a) => [a.evidenceId, a]));
  return {
    vendor: { vendorNumber: vendor.vendorNumber, legalName: vendor.legalName, lifecycleStatus: vendor.lifecycleStatus },
    documents: listing.documents.map((d) => ({
      ...d,
      attestation: byEvidence.get(d.id) ?? null,
      expiry: expiryState(d.expiresOn ?? byEvidence.get(d.id)?.expiresOn ?? null, now),
    })),
    hiddenCount: listing.hiddenCount,
    can: listing.can,
  };
}

/** Vendors with at least one due-diligence document, for the Due Diligence register. */
export async function listVendorDueDiligenceSummary(ctx: RequestContext) {
  requirePermission(ctx, "vendor.view");
  const db = getDb();
  const today = todayUtc();
  const vendors = await db.vendor.findMany({
    where: {
      AND: [
        vendorVisibilityWhere(ctx),
        { organizationId: ctx.organizationId },
        { evidenceLinks: { some: { subjectType: "VENDOR" } } },
      ],
    },
    select: {
      id: true,
      vendorNumber: true,
      legalName: true,
      lifecycleStatus: true,
      classification: true,
      businessOwnerId: true,
      relationshipManagerId: true,
      procurementOwnerId: true,
      securityOwnerId: true,
      legalOwnerId: true,
      createdById: true,
      evidenceLinks: {
        where: { subjectType: "VENDOR" },
        select: {
          evidence: {
            select: {
              expiresOn: true,
              supersededAt: true,
              attestationDetail: { select: { expiresOn: true } },
            },
          },
        },
      },
    },
    orderBy: { vendorNumber: "asc" },
    take: 500,
  });
  return vendors.map((v) => {
      const current = v.evidenceLinks.filter((l) => !l.evidence.supersededAt);
      const expiring = current.filter((l) => {
        const exp = l.evidence.expiresOn ?? l.evidence.attestationDetail?.expiresOn ?? null;
        return expiryState(exp, today) === "EXPIRING_SOON";
      }).length;
      const expired = current.filter((l) => {
        const exp = l.evidence.expiresOn ?? l.evidence.attestationDetail?.expiresOn ?? null;
        return expiryState(exp, today) === "EXPIRED";
      }).length;
      return {
        vendorNumber: v.vendorNumber,
        legalName: v.legalName,
        lifecycleStatus: v.lifecycleStatus,
        documentCount: current.length,
        expiring,
        expired,
      };
    });
}