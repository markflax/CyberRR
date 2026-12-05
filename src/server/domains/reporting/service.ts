import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import type { Classification, ReportSnapshotPeriod } from "@/generated/prisma/enums";
import { recordAudit } from "@/server/audit/audit";
import { requireOrganizationWide, requirePermission, type RequestContext } from "@/server/authz/authorize";
import { visibleClassifications } from "@/server/authz/permissions";
import { getDb, type Db, type Tx } from "@/server/db";
import { conflict, forbidden, notFound, validation } from "@/server/errors";
import { parse } from "@/server/validation";
import { readReportSnapshotContent, type CaptureInput } from "./capture";
import { captureReportSnapshotSchema, combinedMetricsVersion, compareSections, periodLabel, type SectionComparison } from "./rules";

function requireReportView(ctx: RequestContext): void {
  requirePermission(ctx, "reporting.snapshot.view");
}

function classificationFilter(ctx: RequestContext): Classification[] {
  return [...visibleClassifications(ctx.roles)];
}

export async function captureReportSnapshot(ctx: RequestContext, raw: unknown, now: Date = new Date()) {
  requirePermission(ctx, "reporting.snapshot.capture");
  requireOrganizationWide(ctx);
  const body = parse(captureReportSnapshotSchema, raw);
  const periodEnd = todayPeriodEnd(body.period, now);
  const label = body.label;
  const db = getDb();
  try {
    return await db.$transaction(
      async (tx) => {
        const taken = await tx.reportSnapshot.findUnique({
          where: { organizationId_label: { organizationId: ctx.organizationId, label } },
          select: { id: true },
        });
        if (taken) throw conflict(`A reporting snapshot labelled "${label}" already exists.`);

        const input: CaptureInput = {
          label,
          period: body.period,
          periodEnd,
          captureKind: "ON_DEMAND",
          capturedById: ctx.userId,
        };
        const content = await readReportSnapshotContent(ctx, tx, now, input);
        const snapshot = await tx.reportSnapshot.create({
          data: {
            organizationId: ctx.organizationId,
            label,
            capturedAt: now,
            capturedById: ctx.userId,
            captureKind: "ON_DEMAND",
            period: body.period,
            periodEnd,
            metricsVersion: content.metricsVersion,
            riskCount: content.risks.length,
            exceptionCount: content.exceptions.length,
          },
          select: { id: true, label: true, capturedAt: true, metricsVersion: true, period: true, periodEnd: true, riskCount: true, exceptionCount: true },
        });
        if (content.sections.length > 0) {
          await tx.reportSnapshotSection.createMany({
            data: content.sections.map((s) => ({
              organizationId: ctx.organizationId,
              snapshotId: snapshot.id,
              domainKey: s.domainKey,
              metricsVersion: s.metricsVersion,
              definitions: s.definitions as Prisma.InputJsonValue,
              metrics: s.metrics as Prisma.InputJsonValue,
              unavailable: s.unavailable as Prisma.InputJsonValue,
            })),
          });
        }
        if (content.risks.length > 0) {
          await tx.reportSnapshotRiskRow.createMany({
            data: content.risks.map((r) => ({ ...r, organizationId: ctx.organizationId, snapshotId: snapshot.id })),
          });
        }
        if (content.exceptions.length > 0) {
          await tx.reportSnapshotExceptionRow.createMany({
            data: content.exceptions.map((e) => ({ ...e, organizationId: ctx.organizationId, snapshotId: snapshot.id })),
          });
        }
        await recordAudit(tx, ctx, {
          action: "reporting.snapshot.captured",
          recordType: "ReportSnapshot",
          recordId: snapshot.id,
          recordLabel: snapshot.label,
          newValues: { label: snapshot.label, period: snapshot.period, metricsVersion: snapshot.metricsVersion },
        });
        return snapshot;
      },
      { isolationLevel: "RepeatableRead", maxWait: 10_000, timeout: 120_000 },
    );
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002") {
      throw conflict(`A reporting snapshot labelled "${label}" already exists.`);
    }
    throw error;
  }
}

function todayPeriodEnd(period: ReportSnapshotPeriod, now: Date): Date {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  if (period === "AD_HOC") return d;
  if (period === "MONTHLY") return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0));
  if (period === "QUARTERLY") {
    const qEndMonth = Math.floor(d.getUTCMonth() / 3) * 3 + 2;
    return new Date(Date.UTC(d.getUTCFullYear(), qEndMonth + 1, 0));
  }
  return new Date(Date.UTC(d.getUTCFullYear(), 11, 31));
}

export async function captureScheduledReportSnapshot(
  tx: Tx,
  ctx: RequestContext,
  input: { period: "MONTHLY" | "QUARTERLY"; periodEnd: Date; now: Date },
): Promise<{ created: boolean; snapshotId?: string }> {
  const existing = await tx.reportSnapshot.findFirst({
    where: { organizationId: ctx.organizationId, captureKind: "SCHEDULED", period: input.period, periodEnd: input.periodEnd },
    select: { id: true },
  });
  if (existing) return { created: false };

  const label = periodLabel(input.period, input.periodEnd);
  const capture: CaptureInput = {
    label,
    period: input.period,
    periodEnd: input.periodEnd,
    captureKind: "SCHEDULED",
    capturedById: null,
  };
  const content = await readReportSnapshotContent(ctx, tx, input.now, capture);
  const snapshot = await tx.reportSnapshot.create({
    data: {
      organizationId: ctx.organizationId,
      label,
      capturedAt: input.now,
      capturedById: null,
      captureKind: "SCHEDULED",
      period: input.period,
      periodEnd: input.periodEnd,
      metricsVersion: content.metricsVersion,
      riskCount: content.risks.length,
      exceptionCount: content.exceptions.length,
    },
    select: { id: true },
  });
  await tx.reportSnapshotSection.createMany({
    data: content.sections.map((s) => ({
      organizationId: ctx.organizationId,
      snapshotId: snapshot.id,
      domainKey: s.domainKey,
      metricsVersion: s.metricsVersion,
      definitions: s.definitions as Prisma.InputJsonValue,
      metrics: s.metrics as Prisma.InputJsonValue,
      unavailable: s.unavailable as Prisma.InputJsonValue,
    })),
  });
  if (content.risks.length > 0) {
    await tx.reportSnapshotRiskRow.createMany({
      data: content.risks.map((r) => ({ ...r, organizationId: ctx.organizationId, snapshotId: snapshot.id })),
    });
  }
  if (content.exceptions.length > 0) {
    await tx.reportSnapshotExceptionRow.createMany({
      data: content.exceptions.map((e) => ({ ...e, organizationId: ctx.organizationId, snapshotId: snapshot.id })),
    });
  }
  return { created: true, snapshotId: snapshot.id };
}

export async function listReportSnapshots(ctx: RequestContext) {
  requireReportView(ctx);
  const rows = await getDb().reportSnapshot.findMany({
    where: { organizationId: ctx.organizationId },
    orderBy: [{ capturedAt: "desc" }, { label: "asc" }],
    select: {
      id: true,
      label: true,
      capturedAt: true,
      captureKind: true,
      period: true,
      periodEnd: true,
      metricsVersion: true,
      riskCount: true,
      exceptionCount: true,
      capturedBy: { select: { name: true } },
    },
  });
  return { snapshots: rows, currentMetricsVersion: combinedMetricsVersion() };
}

export async function getReportSnapshot(ctx: RequestContext, id: string) {
  requireReportView(ctx);
  const cleared = classificationFilter(ctx);
  const db = getDb();
  const snapshot = await db.reportSnapshot.findFirst({
    where: { id, organizationId: ctx.organizationId },
    include: {
      sections: { orderBy: { domainKey: "asc" } },
      capturedBy: { select: { name: true } },
    },
  });
  if (!snapshot) throw notFound("Reporting snapshot");

  const [risks, exceptions, riskHidden, exceptionHidden] = await Promise.all([
    db.reportSnapshotRiskRow.findMany({
      where: { snapshotId: snapshot.id, classification: { in: cleared } },
      orderBy: { riskNumber: "asc" },
      take: 500,
    }),
    db.reportSnapshotExceptionRow.findMany({
      where: { snapshotId: snapshot.id, classification: { in: cleared } },
      orderBy: { exceptionNumber: "asc" },
      take: 500,
    }),
    db.reportSnapshotRiskRow.count({ where: { snapshotId: snapshot.id, classification: { notIn: cleared } } }),
    db.reportSnapshotExceptionRow.count({ where: { snapshotId: snapshot.id, classification: { notIn: cleared } } }),
  ]);

  return {
    snapshot,
    risks,
    exceptions,
    risksHidden: riskHidden,
    exceptionsHidden: exceptionHidden,
    currentMetricsVersion: combinedMetricsVersion(),
  };
}

const compareSchema = z.object({
  from: z.string().min(1),
  to: z.string().min(1),
});

export async function compareReportSnapshots(ctx: RequestContext, raw: unknown) {
  requireReportView(ctx);
  const input = parse(compareSchema, raw);
  if (input.from === input.to) throw validation("Choose two different reporting snapshots.", [{ path: "to", message: "Choose a different snapshot." }]);

  const db = getDb();
  const [fromSnap, toSnap] = await Promise.all([
    db.reportSnapshot.findFirst({ where: { id: input.from, organizationId: ctx.organizationId }, include: { sections: true } }),
    db.reportSnapshot.findFirst({ where: { id: input.to, organizationId: ctx.organizationId }, include: { sections: true } }),
  ]);
  if (!fromSnap || !toSnap) throw notFound("Reporting snapshot");
  if (fromSnap.capturedAt > toSnap.capturedAt) {
    throw validation("The earlier snapshot must have been captured before the later one.", [{ path: "from", message: "Swap the two snapshots." }]);
  }

  const comparableVersions = fromSnap.metricsVersion === toSnap.metricsVersion;
  const metricsNote = comparableVersions
    ? null
    : "These snapshots were computed with different metric definitions, so values are shown side by side but not subtracted.";
  const sections: SectionComparison[] = [];
  for (const fromSection of fromSnap.sections) {
    const toSection = toSnap.sections.find((s) => s.domainKey === fromSection.domainKey);
    if (!toSection) continue;
    const labels: Record<string, string> = {};
    const defs = fromSection.definitions as { metrics?: { key: string; label: string }[] };
    for (const m of defs.metrics ?? []) labels[m.key] = m.label;
    const compared = compareSections(fromSection, toSection, labels);
    const sectionComparable = comparableVersions && compared.metricsComparable;
    sections.push({
      domainKey: fromSection.domainKey,
      metricsComparable: sectionComparable,
      metricsNote: sectionComparable ? compared.metricsNote : metricsNote,
      metrics: sectionComparable ? compared.metrics : compared.metrics.map((m) => ({ ...m, delta: null })),
    });
  }

  return {
    from: { id: fromSnap.id, label: fromSnap.label, capturedAt: fromSnap.capturedAt, period: fromSnap.period, metricsVersion: fromSnap.metricsVersion },
    to: { id: toSnap.id, label: toSnap.label, capturedAt: toSnap.capturedAt, period: toSnap.period, metricsVersion: toSnap.metricsVersion },
    metricsComparable: comparableVersions,
    metricsNote,
    sections,
  };
}

/** System capture context: first active CISO or cyber risk manager in the organization. */
export async function captureContextForOrganization(db: Db, organizationId: string, correlationId: string): Promise<RequestContext | null> {
  const roleOrder = ["CISO", "CYBER_RISK_MANAGER"] as const;
  for (const role of roleOrder) {
    const user = await db.user.findFirst({
      where: { organizationId, isActive: true, roles: { some: { organizationId, role } } },
      select: { id: true, name: true, email: true, roles: { where: { organizationId }, select: { role: true } } },
    });
    if (!user) continue;
    const { loadUserScope } = await import("@/server/domains/user/service");
    return {
      userId: user.id,
      organizationId,
      roles: user.roles.map((r) => r.role),
      scope: await loadUserScope(db as Tx, organizationId, user.id),
      name: user.name,
      email: user.email,
      correlationId,
      readOnly: true,
    };
  }
  return null;
}

export async function requireReportCapture(ctx: RequestContext) {
  requirePermission(ctx, "reporting.snapshot.capture");
  requireOrganizationWide(ctx);
  if (ctx.readOnly) throw forbidden();
}