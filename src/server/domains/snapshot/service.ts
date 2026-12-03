import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { recordAudit } from "@/server/audit/audit";
import { requireOrganizationWide, requirePermission, riskVisibilityWhere, type RequestContext } from "@/server/authz/authorize";
import { getDb, type Tx } from "@/server/db";
import { METRICS, METRICS_VERSION, computeDashboard } from "@/server/domains/dashboard/metrics";
import { visibleClassifications } from "@/server/authz/permissions";
import { conflict, forbidden, notFound, validation, workflow } from "@/server/errors";
import { parse } from "@/server/validation";
import {
  captureSchema,
  comparePositions,
  readMetricValues,
  type Comparison,
  type MetricValues,
  type Position,
  type SnapshotRiskRow,
} from "./rules";

/**
 * Point-in-time position snapshots (backlog item 7).
 *
 * - Capture is on demand. It reads the dashboard metrics and every non-archived risk through
 *   one transaction at repeatable-read isolation, so the stored metrics and the stored risk rows
 *   describe the same moment, and writes the snapshot and its audit event in that transaction.
 * - A snapshot is append-only: the runtime database role cannot update or delete it. Nothing
 *   here recalculates one.
 * - A snapshot covers the whole register. A caller whose clearance hides any risk is refused
 *   rather than given a partial snapshot that would later be compared as if it were complete.
 * - Reading snapshots and comparing them is not audited, consistent with reading the dashboard.
 */

/**
 * Snapshot rows carry the title of every non-archived risk, whatever its classification, and
 * hold no classification of their own. They are shown only to callers cleared for Restricted.
 */
function requireSnapshotView(ctx: RequestContext): void {
  requirePermission(ctx, "snapshot.view");
  requireOrganizationWide(ctx);
  if (!visibleClassifications(ctx.roles).includes("RESTRICTED")) throw forbidden();
}

const METRIC_LABELS: Record<string, string> = Object.fromEntries(METRICS.map((m) => [m.key, m.label]));

/** Risk rows listed on a snapshot's detail view. The total is always reported. */
export const SNAPSHOT_DETAIL_ROW_LIMIT = 500;

const RISK_ROW_SELECT = {
  riskNumber: true,
  title: true,
  category: { select: { name: true } },
  lifecycleStatus: true,
  residualScore: true,
  residualRating: true,
  appetiteStatus: true,
  treatmentStrategy: true,
} satisfies Prisma.RiskSelect;

async function readCurrentPosition(ctx: RequestContext, tx: Tx, now: Date): Promise<Position> {
  const dashboard = await computeDashboard(ctx, tx, now, { sequential: true });
  const rows = await tx.risk.findMany({
    where: { organizationId: ctx.organizationId, isArchived: false },
    select: RISK_ROW_SELECT,
    orderBy: { riskNumber: "asc" },
  });
  const visible = await tx.risk.count({ where: { AND: [riskVisibilityWhere(ctx), { isArchived: false }] } });
  if (visible !== rows.length) {
    throw workflow(
      `Your access hides ${rows.length - visible} ${rows.length - visible === 1 ? "risk" : "risks"} from the register, so a position that covers the whole register cannot be produced for you.`,
    );
  }
  const metrics: MetricValues = {};
  for (const m of dashboard.metrics) metrics[m.key] = m.value;
  return {
    metricsVersion: METRICS_VERSION,
    metrics,
    risks: rows.map(({ category, ...r }) => ({ ...r, categoryName: category.name })),
  };
}

export async function captureSnapshot(ctx: RequestContext, raw: unknown) {
  requirePermission(ctx, "snapshot.capture");
  requireOrganizationWide(ctx);
  const { label } = parse(captureSchema, raw);
  const db = getDb();
  const now = new Date();

  try {
    return await db.$transaction(
      async (tx) => {
        const taken = await tx.positionSnapshot.findUnique({
          where: { organizationId_label: { organizationId: ctx.organizationId, label } },
          select: { id: true },
        });
        if (taken) throw conflict(`A snapshot labelled "${label}" already exists. Use a different label.`);

        const position = await readCurrentPosition(ctx, tx, now);
        const snapshot = await tx.positionSnapshot.create({
          data: {
            organizationId: ctx.organizationId,
            label,
            capturedAt: now,
            capturedById: ctx.userId,
            metricsVersion: position.metricsVersion,
            metrics: position.metrics,
            riskCount: position.risks.length,
          },
          select: { id: true, label: true, capturedAt: true, riskCount: true, metricsVersion: true },
        });
        if (position.risks.length > 0) {
          await tx.positionSnapshotRisk.createMany({
            data: position.risks.map((r) => ({ ...r, organizationId: ctx.organizationId, snapshotId: snapshot.id })),
          });
        }
        await recordAudit(tx, ctx, {
          action: "snapshot.captured",
          recordType: "PositionSnapshot",
          recordId: snapshot.id,
          recordLabel: snapshot.label,
          newValues: {
            label: snapshot.label,
            capturedAt: snapshot.capturedAt,
            riskCount: snapshot.riskCount,
            metricsVersion: snapshot.metricsVersion,
          },
        });
        return snapshot;
      },
      { isolationLevel: "RepeatableRead", maxWait: 10_000, timeout: 60_000 },
    );
  } catch (error) {
    // Two captures with the same label can race past the check above; the unique index decides.
    if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002") {
      throw conflict(`A snapshot labelled "${label}" already exists. Use a different label.`);
    }
    throw error;
  }
}

export async function listSnapshots(ctx: RequestContext) {
  requireSnapshotView(ctx);
  const rows = await getDb().positionSnapshot.findMany({
    where: { organizationId: ctx.organizationId },
    orderBy: [{ capturedAt: "desc" }, { label: "asc" }],
    select: {
      id: true,
      label: true,
      capturedAt: true,
      metricsVersion: true,
      riskCount: true,
      capturedBy: { select: { name: true } },
    },
  });
  return { snapshots: rows, currentMetricsVersion: METRICS_VERSION };
}

export async function getSnapshot(ctx: RequestContext, id: string) {
  requireSnapshotView(ctx);
  const db = getDb();
  const snapshot = await db.positionSnapshot.findFirst({
    where: { id, organizationId: ctx.organizationId },
    select: {
      id: true,
      label: true,
      capturedAt: true,
      metricsVersion: true,
      metrics: true,
      riskCount: true,
      capturedBy: { select: { name: true } },
    },
  });
  if (!snapshot) throw notFound("Snapshot");
  const risks = await db.positionSnapshotRisk.findMany({
    where: { snapshotId: snapshot.id, organizationId: ctx.organizationId },
    orderBy: { riskNumber: "asc" },
    take: SNAPSHOT_DETAIL_ROW_LIMIT,
  });
  return {
    snapshot: { ...snapshot, metrics: readMetricValues(snapshot.metrics) },
    metricLabels: METRIC_LABELS,
    currentMetricsVersion: METRICS_VERSION,
    risks,
    risksShown: risks.length,
  };
}

async function loadStoredPosition(tx: Tx, organizationId: string, id: string) {
  const snapshot = await tx.positionSnapshot.findFirst({
    where: { id, organizationId },
    select: { id: true, label: true, capturedAt: true, metricsVersion: true, metrics: true },
  });
  if (!snapshot) throw notFound("Snapshot");
  const risks = await tx.positionSnapshotRisk.findMany({
    where: { snapshotId: snapshot.id, organizationId },
    select: {
      riskNumber: true,
      title: true,
      categoryName: true,
      lifecycleStatus: true,
      residualScore: true,
      residualRating: true,
      appetiteStatus: true,
      treatmentStrategy: true,
    },
  });
  const position: Position = {
    metricsVersion: snapshot.metricsVersion,
    metrics: readMetricValues(snapshot.metrics),
    risks: risks satisfies SnapshotRiskRow[],
  };
  return { meta: { id: snapshot.id, label: snapshot.label, capturedAt: snapshot.capturedAt }, position };
}

export const CURRENT = "current";

const compareSchema = z.object({
  from: z.string().min(1, "Choose the earlier position."),
  to: z.string().min(1, "Choose the later position."),
});

export interface ComparedPosition {
  /** Null for the current register, which has no snapshot record. */
  id: string | null;
  label: string;
  capturedAt: Date;
}

/**
 * Differences between two recorded positions, or between a recorded position and the register
 * as it stands now (`to` = "current"). Nothing is written.
 */
export async function comparePositionsOf(
  ctx: RequestContext,
  raw: unknown,
  now: Date = new Date(),
): Promise<{ from: ComparedPosition; to: ComparedPosition; comparison: Comparison }> {
  requireSnapshotView(ctx);
  const input = parse(compareSchema, raw);
  if (input.from === CURRENT) throw validation("The earlier position must be a captured snapshot.", [{ path: "from", message: "Choose a captured snapshot." }]);
  if (input.from === input.to) throw validation("Choose two different positions.", [{ path: "to", message: "Choose a different position." }]);

  return getDb().$transaction(
    async (tx) => {
      const from = await loadStoredPosition(tx, ctx.organizationId, input.from);
      let to: { meta: ComparedPosition; position: Position };
      if (input.to === CURRENT) {
        to = {
          meta: { id: null, label: "Current register", capturedAt: now },
          position: await readCurrentPosition(ctx, tx, now),
        };
      } else {
        const stored = await loadStoredPosition(tx, ctx.organizationId, input.to);
        to = { meta: stored.meta, position: stored.position };
        if (from.meta.capturedAt > to.meta.capturedAt) {
          throw validation("The earlier position must have been captured before the later one.", [{ path: "from", message: "Swap the two positions." }]);
        }
      }
      return {
        from: from.meta,
        to: to.meta,
        comparison: comparePositions(from.position, to.position, METRIC_LABELS),
      };
    },
    { isolationLevel: "RepeatableRead", maxWait: 10_000, timeout: 60_000 },
  );
}
