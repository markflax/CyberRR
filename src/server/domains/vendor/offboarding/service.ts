import type { VendorLifecycleStatus } from "@/generated/prisma/enums";
import { recordAudit } from "@/server/audit/audit";
import {
  canOnVendor,
  canViewVendor,
  requireOnVendor,
  requirePermission,
  VENDOR_ACCESS_SELECT,
  vendorVisibilityWhere,
  type RequestContext,
} from "@/server/authz/authorize";
import { getDb, type Tx } from "@/server/db";
import { conflict, forbidden, notFound, workflow } from "@/server/errors";
import { parse } from "@/server/validation";
import { canTransitionVendor } from "../lifecycle";
import { VENDOR_OFFBOARDING_ITEM_KINDS } from "./checklist";
import { offboardingFullyValidated, offboardingItemBlocker } from "./rules";
import {
  assignOffboardingOwnerSchema,
  completeOffboardingItemSchema,
  startOffboardingSchema,
  validateOffboardingItemSchema,
} from "./schemas";

const stale = () => conflict("This offboarding was changed by someone else. Reload the page and try again.");

const OFFBOARDING_FROM: VendorLifecycleStatus[] = ["ACTIVE", "CONTINUOUS_MONITORING", "REASSESSMENT", "RENEWAL", "SUSPENDED"];

function defaultOwnerId(
  kind: (typeof VENDOR_OFFBOARDING_ITEM_KINDS)[number],
  vendor: {
    securityOwnerId: string | null;
    procurementOwnerId: string | null;
    relationshipManagerId: string | null;
    businessOwnerId: string | null;
    legalOwnerId: string | null;
  },
): string | null {
  switch (kind) {
    case "ACCESS_REVOCATION":
    case "ACCOUNT_TERMINATION":
    case "API_CREDENTIAL_REVOCATION":
    case "INTEGRATION_REMOVAL":
    case "FINAL_SECURITY_REVIEW":
      return vendor.securityOwnerId ?? vendor.relationshipManagerId;
    case "DATA_RETURN":
    case "DATA_DELETION_CERTIFICATION":
      return vendor.securityOwnerId ?? vendor.businessOwnerId;
    case "ASSET_RETURN":
    case "CONTRACT_TERMINATION":
      return vendor.procurementOwnerId ?? vendor.relationshipManagerId;
    case "REMAINING_OBLIGATIONS":
      return vendor.legalOwnerId ?? vendor.relationshipManagerId;
    default:
      return vendor.relationshipManagerId;
  }
}

export async function startVendorOffboarding(ctx: RequestContext, raw: unknown, now = new Date()) {
  requirePermission(ctx, "vendor.manage");
  const input = parse(startOffboardingSchema, raw);
  const db = getDb();
  return db.$transaction(async (tx) => {
    const vendor = await tx.vendor.findFirst({
      where: { organizationId: ctx.organizationId, vendorNumber: input.vendorNumber },
      select: {
        ...VENDOR_ACCESS_SELECT,
        id: true,
        vendorNumber: true,
        lifecycleStatus: true,
        rowVersion: true,
        securityOwnerId: true,
        procurementOwnerId: true,
        relationshipManagerId: true,
        businessOwnerId: true,
        legalOwnerId: true,
        offboarding: { select: { id: true } },
      },
    });
    if (!vendor || !canViewVendor(ctx, vendor)) throw notFound("Vendor");
    requireOnVendor(ctx, "vendor.manage", vendor);
    if (vendor.rowVersion !== input.rowVersion) throw stale();
    if (vendor.offboarding) throw workflow("This vendor already has an offboarding checklist.");
    if (!OFFBOARDING_FROM.includes(vendor.lifecycleStatus)) {
      throw workflow("Only active or monitoring vendors can be offboarded from this action.");
    }
    if (!canTransitionVendor(vendor.lifecycleStatus, "OFFBOARDING")) throw workflow("This vendor cannot move to offboarding from its current status.");
    await tx.vendor.update({
      where: { id: vendor.id },
      data: { lifecycleStatus: "OFFBOARDING", rowVersion: { increment: 1 } },
    });
    const offboarding = await tx.vendorOffboarding.create({
      data: {
        organizationId: ctx.organizationId,
        vendorId: vendor.id,
        startedAt: now,
        startedById: ctx.userId,
        items: {
          create: VENDOR_OFFBOARDING_ITEM_KINDS.map((kind) => ({
            organizationId: ctx.organizationId,
            kind,
            assignedOwnerId: defaultOwnerId(kind, vendor),
          })),
        },
      },
      include: { items: true },
    });
    await recordAudit(tx, ctx, {
      action: "vendor.offboarding_started",
      recordType: "Vendor",
      recordId: vendor.id,
      recordLabel: vendor.vendorNumber,
      newValues: { offboardingId: offboarding.id },
    });
    return { vendorNumber: vendor.vendorNumber };
  });
}

async function loadOffboarding(tx: Tx, ctx: RequestContext, vendorNumber: string) {
  const vendor = await tx.vendor.findFirst({
    where: { organizationId: ctx.organizationId, vendorNumber },
    select: {
      ...VENDOR_ACCESS_SELECT,
      id: true,
      vendorNumber: true,
      lifecycleStatus: true,
      offboarding: {
        include: {
          items: { orderBy: { kind: "asc" }, include: { assignedOwner: { select: { id: true, name: true } } } },
          startedBy: { select: { id: true, name: true } },
        },
      },
    },
  });
  if (!vendor || !vendor.offboarding || !canViewVendor(ctx, vendor)) throw notFound("Vendor offboarding");
  return vendor;
}

export async function assignOffboardingItemOwner(ctx: RequestContext, vendorNumber: string, raw: unknown) {
  requirePermission(ctx, "vendor.manage");
  const input = parse(assignOffboardingOwnerSchema, raw);
  const db = getDb();
  return db.$transaction(async (tx) => {
    const vendor = await loadOffboarding(tx, ctx, vendorNumber);
    requireOnVendor(ctx, "vendor.manage", vendor);
    const item = vendor.offboarding!.items.find((i) => i.kind === input.kind);
    if (!item) throw notFound("Offboarding item");
    if (item.rowVersion !== input.rowVersion) throw stale();
    const owner = await tx.user.findFirst({ where: { id: input.assignedOwnerId, organizationId: ctx.organizationId, isActive: true } });
    if (!owner) throw notFound("User");
    await tx.vendorOffboardingItem.update({
      where: { id: item.id },
      data: { assignedOwnerId: input.assignedOwnerId, rowVersion: { increment: 1 } },
    });
    await tx.vendorOffboarding.update({ where: { id: vendor.offboarding!.id }, data: { rowVersion: { increment: 1 } } });
    await recordAudit(tx, ctx, {
      action: "vendor.offboarding_owner_assigned",
      recordType: "Vendor",
      recordId: vendor.id,
      recordLabel: vendor.vendorNumber,
      newValues: { kind: input.kind, assignedOwnerId: input.assignedOwnerId },
    });
    return { kind: input.kind };
  });
}

export async function completeOffboardingItem(ctx: RequestContext, vendorNumber: string, raw: unknown, now = new Date()) {
  const input = parse(completeOffboardingItemSchema, raw);
  const db = getDb();
  return db.$transaction(async (tx) => {
    const vendor = await loadOffboarding(tx, ctx, vendorNumber);
    const item = vendor.offboarding!.items.find((i) => i.kind === input.kind);
    if (!item) throw notFound("Offboarding item");
    if (item.rowVersion !== input.rowVersion) throw stale();
    const canManage = canOnVendor(ctx, "vendor.manage", vendor);
    const blocker = offboardingItemBlocker("COMPLETE", {
      status: item.status,
      isAssignee: item.assignedOwnerId === ctx.userId,
      isCompleter: false,
      canManage,
      canValidate: canManage,
    });
    if (blocker) throw forbidden(blocker);
    let evidenceId: string | null = null;
    if (input.evidenceNumber) {
      const evidence = await tx.evidence.findFirst({
        where: { organizationId: ctx.organizationId, evidenceNumber: input.evidenceNumber },
        select: { id: true },
      });
      if (!evidence) throw notFound("Evidence");
      evidenceId = evidence.id;
    }
    await tx.vendorOffboardingItem.update({
      where: { id: item.id },
      data: {
        status: "COMPLETED_SELF_REPORTED",
        completedAt: now,
        completedById: ctx.userId,
        completionNotes: input.completionNotes,
        evidenceId,
        rowVersion: { increment: 1 },
      },
    });
    await recordAudit(tx, ctx, {
      action: "vendor.offboarding_item_completed",
      recordType: "Vendor",
      recordId: vendor.id,
      recordLabel: vendor.vendorNumber,
      newValues: { kind: input.kind },
    });
    return { kind: input.kind };
  });
}

export async function validateOffboardingItem(ctx: RequestContext, vendorNumber: string, raw: unknown, now = new Date()) {
  requirePermission(ctx, "vendor.manage");
  const input = parse(validateOffboardingItemSchema, raw);
  const db = getDb();
  return db.$transaction(async (tx) => {
    const vendor = await loadOffboarding(tx, ctx, vendorNumber);
    requireOnVendor(ctx, "vendor.manage", vendor);
    const item = vendor.offboarding!.items.find((i) => i.kind === input.kind);
    if (!item) throw notFound("Offboarding item");
    if (item.rowVersion !== input.rowVersion) throw stale();
    const blocker = offboardingItemBlocker("VALIDATE", {
      status: item.status,
      isAssignee: item.assignedOwnerId === ctx.userId,
      isCompleter: item.completedById === ctx.userId,
      canManage: true,
      canValidate: true,
    });
    if (blocker) throw forbidden(blocker);
    await tx.vendorOffboardingItem.update({
      where: { id: item.id },
      data: {
        status: "VALIDATED",
        validatedAt: now,
        validatedById: ctx.userId,
        validationNotes: input.validationNotes,
        rowVersion: { increment: 1 },
      },
    });
    const items = await tx.vendorOffboardingItem.findMany({ where: { offboardingId: vendor.offboarding!.id }, select: { status: true } });
    if (offboardingFullyValidated(items)) {
      await tx.vendorOffboarding.update({
        where: { id: vendor.offboarding!.id },
        data: { completedAt: now, rowVersion: { increment: 1 } },
      });
      if (canTransitionVendor(vendor.lifecycleStatus, "ARCHIVED")) {
        await tx.vendor.update({
          where: { id: vendor.id },
          data: { lifecycleStatus: "ARCHIVED", rowVersion: { increment: 1 } },
        });
      }
    }
    await recordAudit(tx, ctx, {
      action: "vendor.offboarding_item_validated",
      recordType: "Vendor",
      recordId: vendor.id,
      recordLabel: vendor.vendorNumber,
      newValues: { kind: input.kind },
    });
    return { kind: input.kind };
  });
}

export async function listVendorOffboardingSummary(ctx: RequestContext) {
  requirePermission(ctx, "vendor.view");
  const rows = await getDb().vendorOffboarding.findMany({
    where: { organizationId: ctx.organizationId, vendor: vendorVisibilityWhere(ctx) },
    include: {
      vendor: { select: { vendorNumber: true, legalName: true, lifecycleStatus: true } },
      items: { select: { status: true } },
    },
    orderBy: { startedAt: "desc" },
  });
  return rows.map((r) => ({
    vendorNumber: r.vendor.vendorNumber,
    legalName: r.vendor.legalName,
    lifecycleStatus: r.vendor.lifecycleStatus,
    startedAt: r.startedAt,
    completedAt: r.completedAt,
    validated: r.items.filter((i) => i.status === "VALIDATED").length,
    total: r.items.length,
  }));
}

export async function getVendorOffboardingDetail(ctx: RequestContext, vendorNumber: string) {
  const vendor = await loadOffboarding(getDb(), ctx, vendorNumber);
  return {
    vendor: { vendorNumber: vendor.vendorNumber, lifecycleStatus: vendor.lifecycleStatus },
    offboarding: vendor.offboarding,
  };
}