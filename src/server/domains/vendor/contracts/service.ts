import type { RoleKey } from "@/generated/prisma/enums";
import { recordAudit } from "@/server/audit/audit";
import {
  canViewVendor,
  requireOnVendor,
  requirePermission,
  VENDOR_ACCESS_SELECT,
  vendorVisibilityWhere,
  type RequestContext,
} from "@/server/authz/authorize";
import { getDb, type Tx } from "@/server/db";
import { allocateIdentifier } from "@/server/domains/ids";
import { conflict, forbidden, notFound, workflow } from "@/server/errors";
import { parse, toDate, todayUtc } from "@/server/validation";
import { contractExpiryState, contractReminderDate, contractReviewGateMet, securityChecklistComplete } from "./rules";
import { VENDOR_CONTRACT_REQUIREMENTS } from "./requirements";
import {
  clauseReviewSchema,
  createVendorContractSchema,
  legalSignOffSchema,
  updateVendorContractDatesSchema,
} from "./schemas";

const stale = () => conflict("This contract was changed by someone else. Reload the page and try again.");

function isLegalReviewer(roles: readonly RoleKey[]): boolean {
  return roles.includes("LEGAL_REVIEWER");
}

async function loadContract(tx: Tx, ctx: RequestContext, contractNumber: string) {
  const contract = await tx.vendorContract.findFirst({
    where: { organizationId: ctx.organizationId, contractNumber },
    include: {
      vendor: { select: { ...VENDOR_ACCESS_SELECT, vendorNumber: true, legalName: true } },
      clauseReviews: { orderBy: { requirement: "asc" } },
      legalSignOffBy: { select: { id: true, name: true } },
    },
  });
  if (!contract || !canViewVendor(ctx, contract.vendor)) throw notFound("Contract");
  return contract;
}

export async function createVendorContract(ctx: RequestContext, raw: unknown) {
  requirePermission(ctx, "vendor.manage");
  const input = parse(createVendorContractSchema, raw);
  const db = getDb();
  return db.$transaction(async (tx) => {
    const vendor = await tx.vendor.findFirst({
      where: { organizationId: ctx.organizationId, vendorNumber: input.vendorNumber },
      select: { ...VENDOR_ACCESS_SELECT, id: true, vendorNumber: true },
    });
    if (!vendor || !canViewVendor(ctx, vendor)) throw notFound("Vendor");
    requireOnVendor(ctx, "vendor.manage", vendor);
    const contractNumber = await allocateIdentifier(tx, ctx.organizationId, "CONTRACT");
    const contract = await tx.vendorContract.create({
      data: {
        organizationId: ctx.organizationId,
        vendorId: vendor.id,
        contractNumber,
        title: input.title ?? null,
        contractEndDate: input.contractEndDate ? toDate(input.contractEndDate) : null,
        renewalDate: input.renewalDate ? toDate(input.renewalDate) : null,
        createdById: ctx.userId,
        clauseReviews: {
          create: VENDOR_CONTRACT_REQUIREMENTS.map((requirement) => ({
            organizationId: ctx.organizationId,
            requirement,
          })),
        },
      },
    });
    await recordAudit(tx, ctx, {
      action: "vendor.contract_created",
      recordType: "VendorContract",
      recordId: contract.id,
      recordLabel: contractNumber,
      newValues: { vendorNumber: vendor.vendorNumber },
    });
    return { contractNumber, vendorNumber: vendor.vendorNumber };
  });
}

export async function updateVendorContractDates(ctx: RequestContext, contractNumber: string, raw: unknown) {
  requirePermission(ctx, "vendor.manage");
  const input = parse(updateVendorContractDatesSchema, raw);
  const db = getDb();
  return db.$transaction(async (tx) => {
    const contract = await loadContract(tx, ctx, contractNumber);
    requireOnVendor(ctx, "vendor.manage", contract.vendor);
    const updated = await tx.vendorContract.updateMany({
      where: { id: contract.id, organizationId: ctx.organizationId, rowVersion: input.rowVersion },
      data: {
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.contractEndDate !== undefined ? { contractEndDate: input.contractEndDate ? toDate(input.contractEndDate) : null } : {}),
        ...(input.renewalDate !== undefined ? { renewalDate: input.renewalDate ? toDate(input.renewalDate) : null } : {}),
        rowVersion: { increment: 1 },
      },
    });
    if (updated.count !== 1) throw stale();
    await recordAudit(tx, ctx, {
      action: "vendor.contract_updated",
      recordType: "VendorContract",
      recordId: contract.id,
      recordLabel: contractNumber,
      newValues: { contractEndDate: input.contractEndDate, renewalDate: input.renewalDate },
    });
    return { contractNumber };
  });
}

export async function reviewContractClause(ctx: RequestContext, contractNumber: string, raw: unknown, now = new Date()) {
  const input = parse(clauseReviewSchema, raw);
  const db = getDb();
  return db.$transaction(async (tx) => {
    const contract = await loadContract(tx, ctx, contractNumber);
  if (isLegalReviewer(ctx.roles)) {
      requirePermission(ctx, "vendor.view");
    } else {
      requirePermission(ctx, "vendor.manage");
      requireOnVendor(ctx, "vendor.manage", contract.vendor);
    }
    const clause = contract.clauseReviews.find((c) => c.requirement === input.requirement);
    if (!clause) throw notFound("Clause");
    if (clause.rowVersion !== input.rowVersion) throw stale();
    await tx.vendorContractClauseReview.update({
      where: { id: clause.id },
      data: {
        status: input.status,
        reviewerId: ctx.userId,
        reviewedAt: now,
        notes: input.notes ?? null,
        rowVersion: { increment: 1 },
      },
    });
    await tx.vendorContract.update({ where: { id: contract.id }, data: { rowVersion: { increment: 1 } } });
    await recordAudit(tx, ctx, {
      action: "vendor.contract_clause_reviewed",
      recordType: "VendorContract",
      recordId: contract.id,
      recordLabel: contractNumber,
      newValues: { requirement: input.requirement, status: input.status },
    });
    return { requirement: input.requirement, status: input.status };
  });
}

export async function recordContractLegalSignOff(ctx: RequestContext, contractNumber: string, raw: unknown, now = new Date()) {
  if (!isLegalReviewer(ctx.roles)) throw forbidden("Legal sign-off requires the Legal Reviewer role.");
  requirePermission(ctx, "vendor.view");
  const input = parse(legalSignOffSchema, raw);
  const db = getDb();
  return db.$transaction(async (tx) => {
    const contract = await loadContract(tx, ctx, contractNumber);
    if (!securityChecklistComplete(contract.clauseReviews)) {
      throw workflow("Complete the security checklist before legal sign-off. The checklist is not legal approval of the contract.");
    }
    const updated = await tx.vendorContract.updateMany({
      where: { id: contract.id, organizationId: ctx.organizationId, rowVersion: input.rowVersion },
      data: {
        legalSignOffAt: now,
        legalSignOffById: ctx.userId,
        legalSignOffNotes: input.notes ?? null,
        rowVersion: { increment: 1 },
      },
    });
    if (updated.count !== 1) throw stale();
    await recordAudit(tx, ctx, {
      action: "vendor.contract_legal_signoff",
      recordType: "VendorContract",
      recordId: contract.id,
      recordLabel: contractNumber,
      newValues: { legalSignOffById: ctx.userId },
    });
    return { contractNumber };
  });
}

export async function listVendorContracts(ctx: RequestContext) {
  requirePermission(ctx, "vendor.view");
  const rows = await getDb().vendorContract.findMany({
    where: { organizationId: ctx.organizationId, vendor: vendorVisibilityWhere(ctx) },
    orderBy: { contractEndDate: "asc" },
    select: {
      contractNumber: true,
      title: true,
      contractEndDate: true,
      renewalDate: true,
      legalSignOffAt: true,
      vendor: { select: { vendorNumber: true, legalName: true, lifecycleStatus: true } },
    },
  });
  const today = todayUtc();
  return rows.map((r) => ({
    ...r,
    expiry: contractExpiryState(r.contractEndDate, r.renewalDate, today),
    reminderOn: contractReminderDate(r.contractEndDate, r.renewalDate),
  }));
}

export async function getVendorContractDetail(ctx: RequestContext, contractNumber: string) {
  const contract = await loadContract(getDb(), ctx, contractNumber);
  const today = todayUtc();
  const gate = contractReviewGateMet(contract.clauseReviews, contract.legalSignOffAt);
  return {
    contract: {
      id: contract.id,
      contractNumber: contract.contractNumber,
      title: contract.title,
      contractEndDate: contract.contractEndDate,
      renewalDate: contract.renewalDate,
      legalSignOffAt: contract.legalSignOffAt,
      legalSignOffBy: contract.legalSignOffBy,
      legalSignOffNotes: contract.legalSignOffNotes,
      rowVersion: contract.rowVersion,
      vendor: contract.vendor,
      expiry: contractExpiryState(contract.contractEndDate, contract.renewalDate, today),
      checklistComplete: securityChecklistComplete(contract.clauseReviews),
      canAdvanceOnboarding: gate.ok,
      advanceBlockReason: gate.ok ? null : gate.reason,
    },
    clauses: contract.clauseReviews,
  };
}

export async function listContractDeadlinesForOwners(ctx: RequestContext, now = new Date()) {
  requirePermission(ctx, "vendor.view");
  const today = todayUtc(now);
  const contracts = await getDb().vendorContract.findMany({
    where: {
      organizationId: ctx.organizationId,
      vendor: {
        ...vendorVisibilityWhere(ctx),
        OR: [
          { relationshipManagerId: ctx.userId },
          { procurementOwnerId: ctx.userId },
          { legalOwnerId: ctx.userId },
          { securityOwnerId: ctx.userId },
          { businessOwnerId: ctx.userId },
        ],
      },
    },
    select: {
      id: true,
      contractNumber: true,
      contractEndDate: true,
      renewalDate: true,
      vendor: { select: { vendorNumber: true } },
    },
  });
  return contracts
    .map((c) => {
      const expiry = contractExpiryState(c.contractEndDate, c.renewalDate, today);
      const dueOn = contractReminderDate(c.contractEndDate, c.renewalDate);
      return { ...c, expiry, dueOn };
    })
    .filter((c) => c.dueOn && (c.expiry === "EXPIRED" || c.expiry === "EXPIRING_SOON"));
}

/** Used when advancing vendor onboarding past CONTRACT_REVIEW. */
export async function assertContractReviewCompleteForVendor(tx: Tx, ctx: RequestContext, vendorId: string) {
  const contract = await tx.vendorContract.findFirst({
    where: { organizationId: ctx.organizationId, vendorId },
    orderBy: { createdAt: "desc" },
    include: { clauseReviews: true },
  });
  if (!contract) throw workflow("Create and complete a contract security review before advancing from contract review.");
  const gate = contractReviewGateMet(contract.clauseReviews, contract.legalSignOffAt);
  if (!gate.ok) throw workflow(gate.reason);
}