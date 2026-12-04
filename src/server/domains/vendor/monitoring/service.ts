import type { Prisma } from "@/generated/prisma/client";
import { recordAudit } from "@/server/audit/audit";
import {
  can,
  requireOnVendor,
  requirePermission,
  VENDOR_ACCESS_SELECT,
  vendorVisibilityWhere,
  type RequestContext,
} from "@/server/authz/authorize";
import { getDb, type Db, type Tx } from "@/server/db";
import { conflict, notFound, workflow } from "@/server/errors";
import { allocateIdentifier } from "@/server/domains/ids";
import { parse } from "@/server/validation";
import { analyzeConcentration, type ConcentrationFlag, type DependencyRow } from "./concentration";
import { matchKevToVendors } from "./kev-match";
import { createMonitoringSignalSchema, verifyMonitoringSignalSchema, vendorDependencyInputSchema, vendorProductMappingSchema } from "./schemas";
import { upsertMonitoringReviewTask } from "./review-tasks";
import { reviewRuleKeyForConcentration, reviewRuleKeyForSignal, signalRequiresReviewTask } from "./thresholds";

const AUDIT_SIGNAL = "MonitoringSignal";
const AUDIT_DEPENDENCY = "VendorDependency";

async function resolveSubject(tx: Tx, ctx: RequestContext, input: { vendorNumber?: string; assetNumber?: string; controlCode?: string }) {
  if (input.vendorNumber) {
    const vendor = await tx.vendor.findFirst({
      where: { organizationId: ctx.organizationId, vendorNumber: input.vendorNumber },
      select: { ...VENDOR_ACCESS_SELECT, id: true, vendorNumber: true, legalName: true, securityOwnerId: true, lifecycleStatus: true },
    });
    if (!vendor) throw notFound("Vendor");
    requireOnVendor(ctx, "vendor.view", vendor);
    return {
      subjectType: "VENDOR" as const,
      subjectId: vendor.id,
      vendor,
    };
  }
  if (input.assetNumber) {
    const asset = await tx.asset.findFirst({ where: { organizationId: ctx.organizationId, assetNumber: input.assetNumber }, select: { id: true, assetNumber: true, name: true } });
    if (!asset) throw notFound("Asset");
    return { subjectType: "ASSET" as const, subjectId: asset.id, asset };
  }
  const control = await tx.control.findFirst({
    where: { organizationId: ctx.organizationId, controlCode: input.controlCode },
    select: { id: true, controlCode: true, name: true, ownerId: true },
  });
  if (!control) throw notFound("Control");
  return { subjectType: "CONTROL" as const, subjectId: control.id, control };
}

export async function createMonitoringSignal(ctx: RequestContext, raw: unknown) {
  requirePermission(ctx, "vendor.manage");
  const input = parse(createMonitoringSignalSchema, raw);
  const db = getDb();
  const now = new Date();
  return db.$transaction(async (tx) => {
    const subject = await resolveSubject(tx, ctx, input);
    const signalNumber = await allocateIdentifier(tx, ctx.organizationId, "MONITORING_SIGNAL", now);
    const observedAt = new Date(`${input.observedAt}T12:00:00.000Z`);
    const signal = await tx.monitoringSignal.create({
      data: {
        organizationId: ctx.organizationId,
        signalNumber,
        source: "MANUAL",
        signalType: input.signalType,
        title: input.title,
        description: input.description ?? null,
        vendorId: subject.subjectType === "VENDOR" ? subject.subjectId : null,
        assetId: subject.subjectType === "ASSET" ? subject.subjectId : null,
        controlId: subject.subjectType === "CONTROL" ? subject.subjectId : null,
        observedAt,
        severity: input.severity,
        confidence: input.confidence,
        verificationStatus: "UNVERIFIED",
        createdById: ctx.userId,
      },
    });
    await recordAudit(tx, ctx, {
      action: "monitoring.signal_created",
      recordType: AUDIT_SIGNAL,
      recordId: signal.id,
      recordLabel: signal.signalNumber,
      newValues: { signalType: input.signalType, source: "MANUAL", verificationStatus: "UNVERIFIED" },
    });
    return { signalNumber: signal.signalNumber };
  });
}

export async function verifyMonitoringSignal(ctx: RequestContext, raw: unknown) {
  requirePermission(ctx, "vendor.manage");
  const input = parse(verifyMonitoringSignalSchema, raw);
  const db = getDb();
  const now = new Date();
  return db.$transaction(async (tx) => {
    const signal = await tx.monitoringSignal.findFirst({ where: { organizationId: ctx.organizationId, signalNumber: input.signalNumber } });
    if (!signal) throw notFound("Monitoring signal");
    if (signal.rowVersion !== input.rowVersion) throw conflict("This signal was changed by someone else. Reload and try again.");
    if (signal.verificationStatus !== "UNVERIFIED") throw workflow("This signal was already reviewed.");
    const vendorId = signal.vendorId;
    if (vendorId) {
      const vendor = await tx.vendor.findUnique({ where: { id: vendorId }, select: { ...VENDOR_ACCESS_SELECT, id: true, lifecycleStatus: true } });
      if (vendor) requireOnVendor(ctx, "vendor.manage", vendor);
    }
    await tx.monitoringSignal.update({
      where: { id: signal.id },
      data: {
        verificationStatus: input.verificationStatus,
        verifiedAt: now,
        verifiedById: ctx.userId,
        rowVersion: { increment: 1 },
      },
    });
    await recordAudit(tx, ctx, {
      action: "monitoring.signal_verified",
      recordType: AUDIT_SIGNAL,
      recordId: signal.id,
      recordLabel: signal.signalNumber,
      newValues: { verificationStatus: input.verificationStatus },
      rationale: input.notes ?? null,
    });

    let reviewFinding: string | null = null;
    if (
      input.verificationStatus === "VERIFIED" &&
      signalRequiresReviewTask({ signalType: signal.signalType, severity: signal.severity, verificationStatus: "VERIFIED" })
    ) {
      const subjectType = signal.vendorId ? "VENDOR" : signal.assetId ? "ASSET" : "CONTROL";
      const subjectId = signal.vendorId ?? signal.assetId ?? signal.controlId;
      if (subjectId) {
        let ownerId: string | null = null;
        const classification = signal.vendorId
          ? ((await tx.vendor.findUnique({ where: { id: signal.vendorId }, select: { classification: true } }))?.classification ?? "INTERNAL")
          : "INTERNAL";
        if (signal.vendorId) {
          const v = await tx.vendor.findUnique({ where: { id: signal.vendorId }, select: { securityOwnerId: true } });
          ownerId = v?.securityOwnerId ?? null;
        }
        const task = await upsertMonitoringReviewTask(
          tx,
          ctx,
          {
            ruleKey: reviewRuleKeyForSignal(signal.id),
            subject: { subjectType, subjectId, classification, ownerId },
            title: `Monitoring review: ${signal.title}`,
            description: signal.description ?? signal.title,
            severity: signal.severity,
            sourceReference: signal.signalNumber,
            monitoringSignalId: signal.id,
          },
          now,
        );
        reviewFinding = task.findingNumber;
      }
    }
    return { signalNumber: signal.signalNumber, reviewFinding };
  });
}

export async function listMonitoringSignals(ctx: RequestContext) {
  requirePermission(ctx, "vendor.view");
  const db = getDb();
  const where: Prisma.MonitoringSignalWhereInput = {
    organizationId: ctx.organizationId,
    OR: [{ vendorId: null }, { assetId: { not: null } }, { controlId: { not: null } }, { vendor: vendorVisibilityWhere(ctx) }],
  };
  const rows = await db.monitoringSignal.findMany({
    where,
    orderBy: [{ verificationStatus: "asc" }, { observedAt: "desc" }],
    take: 200,
    select: {
      signalNumber: true,
      title: true,
      signalType: true,
      severity: true,
      confidence: true,
      verificationStatus: true,
      observedAt: true,
      source: true,
      vendor: { select: { vendorNumber: true, legalName: true } },
    },
  });
  return rows;
}

export async function createVendorDependency(ctx: RequestContext, raw: unknown) {
  requirePermission(ctx, "vendor.manage");
  const input = parse(vendorDependencyInputSchema, raw);
  const db = getDb();
  return db.$transaction(async (tx) => {
    const vendor = await tx.vendor.findFirst({
      where: { organizationId: ctx.organizationId, vendorNumber: input.vendorNumber },
      select: { ...VENDOR_ACCESS_SELECT, id: true, vendorNumber: true, lifecycleStatus: true },
    });
    if (!vendor) throw notFound("Vendor");
    requireOnVendor(ctx, "vendor.manage", vendor);
    let providerVendorId: string | null = null;
    if (input.providerVendorNumber) {
      const provider = await tx.vendor.findFirst({
        where: { organizationId: ctx.organizationId, vendorNumber: input.providerVendorNumber },
        select: { ...VENDOR_ACCESS_SELECT, id: true, lifecycleStatus: true },
      });
      if (!provider) throw notFound("Provider vendor");
      requireOnVendor(ctx, "vendor.view", provider);
      providerVendorId = provider.id;
    }
    const dep = await tx.vendorDependency.create({
      data: {
        organizationId: ctx.organizationId,
        vendorId: vendor.id,
        kind: input.kind,
        providerVendorId,
        providerName: input.providerName,
        description: input.description ?? null,
        geography: input.geography ?? null,
        criticality: input.criticality ?? null,
        hasViableAlternative: input.hasViableAlternative,
        notes: input.notes ?? null,
        createdById: ctx.userId,
      },
    });
    await recordAudit(tx, ctx, {
      action: "vendor.dependency_created",
      recordType: AUDIT_DEPENDENCY,
      recordId: dep.id,
      recordLabel: vendor.vendorNumber,
      newValues: { kind: input.kind, providerName: input.providerName },
    });
    return { vendorNumber: vendor.vendorNumber };
  });
}

export async function listDependencyRows(ctx: RequestContext): Promise<DependencyRow[]> {
  requirePermission(ctx, "vendor.view");
  const db = getDb();
  const deps = await db.vendorDependency.findMany({
    where: { organizationId: ctx.organizationId, vendor: vendorVisibilityWhere(ctx) },
    select: {
      providerName: true,
      providerVendorId: true,
      geography: true,
      criticality: true,
      hasViableAlternative: true,
      kind: true,
      providerVendor: { select: { vendorNumber: true, legalName: true } },
      vendor: { select: { vendorNumber: true, legalName: true, vendorCriticality: true } },
    },
  });
  return deps.map((d) => ({
    vendorNumber: d.vendor.vendorNumber,
    vendorName: d.vendor.legalName,
    vendorCriticality: d.criticality ?? d.vendor.vendorCriticality,
    providerKey: d.providerVendorId ?? `name:${d.providerName.trim().toLowerCase()}`,
    providerLabel: d.providerVendor ? `${d.providerVendor.legalName} (${d.providerVendor.vendorNumber})` : d.providerName,
    geography: d.geography,
    hasViableAlternative: d.hasViableAlternative,
    kind: d.kind,
  }));
}

export async function getConcentrationFlags(ctx: RequestContext): Promise<ConcentrationFlag[]> {
  const rows = await listDependencyRows(ctx);
  return analyzeConcentration(rows);
}

export async function syncConcentrationReviewTasks(ctx: RequestContext, now: Date = new Date()) {
  if (!can(ctx, "vendor.manage")) return { created: 0 };
  const flags = await getConcentrationFlags(ctx);
  const db = getDb();
  let created = 0;
  await db.$transaction(async (tx) => {
    for (const flag of flags) {
      if (flag.kind !== "SHARED_CRITICAL_PROVIDER" && flag.kind !== "SINGLE_POINT_OF_FAILURE") continue;
      const vendor = await tx.vendor.findFirst({
        where: { organizationId: ctx.organizationId, vendorNumber: flag.vendorNumbers[0] },
        select: { ...VENDOR_ACCESS_SELECT, id: true, vendorNumber: true, securityOwnerId: true, lifecycleStatus: true },
      });
      if (!vendor) continue;
      const result = await upsertMonitoringReviewTask(
        tx,
        ctx,
        {
          ruleKey: reviewRuleKeyForConcentration(flag.providerKey),
          subject: { subjectType: "VENDOR", subjectId: vendor.id, classification: vendor.classification, ownerId: vendor.securityOwnerId },
          title: `Concentration risk: ${flag.providerLabel}`,
          description: flag.message,
          severity: "HIGH",
          sourceReference: flag.providerKey,
        },
        now,
      );
      if (result.created) created += 1;
    }
  });
  return { created };
}

export async function upsertVendorProductMapping(ctx: RequestContext, raw: unknown) {
  requirePermission(ctx, "vendor.manage");
  const input = parse(vendorProductMappingSchema, raw);
  const db = getDb();
  return db.$transaction(async (tx) => {
    const vendor = await tx.vendor.findFirst({
      where: { organizationId: ctx.organizationId, vendorNumber: input.vendorNumber },
      select: { ...VENDOR_ACCESS_SELECT, id: true, vendorNumber: true, lifecycleStatus: true },
    });
    if (!vendor) throw notFound("Vendor");
    requireOnVendor(ctx, "vendor.manage", vendor);
    const productPattern = input.productPattern?.trim() || null;
    const existing = await tx.vendorProductMapping.findFirst({
      where: {
        organizationId: ctx.organizationId,
        vendorId: vendor.id,
        vendorProjectPattern: input.vendorProjectPattern,
        productPattern,
      },
    });
    if (existing) {
      await tx.vendorProductMapping.update({ where: { id: existing.id }, data: { rowVersion: { increment: 1 } } });
    } else {
      await tx.vendorProductMapping.create({
        data: {
          organizationId: ctx.organizationId,
          vendorId: vendor.id,
          vendorProjectPattern: input.vendorProjectPattern,
          productPattern,
          createdById: ctx.userId,
        },
      });
    }
    return { vendorNumber: vendor.vendorNumber };
  });
}

/** System job: match KEV indicators to vendors and create UNVERIFIED signals. */
export async function syncKevExposureSignals(db: Db, ctx: RequestContext, now: Date) {
  const organizationId = ctx.organizationId;
  const mappings = await db.vendorProductMapping.findMany({ where: { organizationId }, select: { vendorId: true, vendorProjectPattern: true, productPattern: true } });
  if (mappings.length === 0) return { signalsCreated: 0 };
  const indicators = await db.threatIndicatorRef.findMany({
    where: { organizationId, kevListed: true },
    select: { id: true, cveId: true, vendorProject: true, product: true },
    take: 5000,
  });
  const pairs = matchKevToVendors(mappings, indicators);
  let signalsCreated = 0;
  for (const { vendorId, indicator } of pairs) {
    const exists = await db.monitoringSignal.findFirst({
      where: { organizationId, vendorId, threatIndicatorRefId: indicator.id },
    });
    if (exists) continue;
    await db.$transaction(async (tx) => {
      const signalNumber = await allocateIdentifier(tx, organizationId, "MONITORING_SIGNAL", now);
      await tx.monitoringSignal.create({
        data: {
          organizationId,
          signalNumber,
          source: "CONNECTOR",
          sourceConnectorKey: "cisa_kev",
          sourceReference: indicator.cveId,
          signalType: "KEV_EXPOSURE",
          title: `KEV exposure: ${indicator.cveId}`,
          description: indicator.vendorProject && indicator.product ? `${indicator.vendorProject} ${indicator.product}` : indicator.cveId,
          vendorId,
          observedAt: now,
          severity: "HIGH",
          confidence: "HIGH",
          verificationStatus: "UNVERIFIED",
          threatIndicatorRefId: indicator.id,
          createdById: ctx.userId,
        },
      });
      await recordAudit(tx, ctx, {
        action: "monitoring.signal_created",
        recordType: AUDIT_SIGNAL,
        recordId: indicator.id,
        recordLabel: signalNumber,
        newValues: { source: "CONNECTOR", cveId: indicator.cveId, vendorId },
      });
      signalsCreated += 1;
    });
  }
  return { signalsCreated };
}

export async function getVendorOverviewCounts(ctx: RequestContext) {
  requirePermission(ctx, "vendor.view");
  const db = getDb();
  const vendorWhere = vendorVisibilityWhere(ctx);
  const [vendors, unverifiedSignals, proposedReviews, concentration] = await Promise.all([
    db.vendor.count({ where: { organizationId: ctx.organizationId, retiredAt: null, AND: [vendorWhere] } }),
    db.monitoringSignal.count({ where: { organizationId: ctx.organizationId, verificationStatus: "UNVERIFIED", vendor: vendorWhere } }),
    db.finding.count({ where: { organizationId: ctx.organizationId, source: "MONITORING", status: "PROPOSED" } }),
    getConcentrationFlags(ctx),
  ]);
  return {
    vendors,
    unverifiedSignals,
    proposedReviews,
    concentrationFlags: concentration.length,
  };
}