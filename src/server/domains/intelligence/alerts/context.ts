import type { Prisma } from "@/generated/prisma/client";
import type { Db, Tx } from "@/server/db";
import { computeRiskTrend } from "@/server/domains/prioritization/trend";
import { analyzeConcentration, type DependencyRow } from "@/server/domains/vendor/monitoring/concentration";
import { deadlineState } from "@/server/domains/framework/rules";
import { addDays } from "@/server/domains/exception/lifecycle";
import { todayUtc } from "@/server/validation";
import { DEFAULT_EXCEPTION_POLICY, readPolicy } from "@/server/domains/exception/policy";
import { isRemediationOverdue } from "@/server/domains/remediation/rules";

export interface AlertOrgContext {
  today: Date;
  expiringWindowDays: number;
  risksWorsening: {
    id: string;
    riskNumber: string;
    title: string;
    priorResidual: number;
    latestResidual: number;
    trend: string;
  }[];
  deterioratingControls: {
    controlId: string;
    controlCode: string;
    name: string;
    priorOverall: string;
    latestOverall: string;
  }[];
  repeatedFailureControls: {
    controlId: string;
    controlCode: string;
    name: string;
    failureCount: number;
  }[];
  expiringExceptions: {
    id: string;
    exceptionNumber: string;
    title: string;
    currentExpirationDate: Date;
  }[];
  overdueRemediations: {
    id: string;
    actionNumber: string;
    title: string;
    currentDueDate: Date;
  }[];
  vendorDeteriorationSignals: {
    id: string;
    signalNumber: string;
    vendorId: string;
    vendorNumber: string;
    title: string;
    severity: string;
  }[];
  kevExposureSignals: {
    id: string;
    signalNumber: string;
    vendorId: string | null;
    vendorNumber: string | null;
    title: string;
  }[];
  concentrationFlags: ReturnType<typeof analyzeConcentration>;
  evidenceGaps: {
    exceptionId: string;
    exceptionNumber: string;
    title: string;
    missingRoles: string[];
  }[];
  repeatedFindingGroups: {
    kind: "CONTROL" | "VENDOR";
    targetId: string;
    label: string;
    findingIds: string[];
  }[];
  upcomingObligations: {
    obligationId: string;
    title: string;
    state: string;
    nextDueOn: Date | null;
  }[];
}

const FAILING_RESULT_WHERE: Prisma.ControlTestResultWhereInput = {
  OR: [{ designResult: { in: ["INEFFECTIVE", "PARTIALLY_EFFECTIVE"] } }, { operatingResult: { in: ["INEFFECTIVE", "PARTIALLY_EFFECTIVE"] } }],
};

/** Loads organization-wide facts for the versioned alert rule set. */
export async function loadAlertOrgContext(db: Db | Tx, organizationId: string, now: Date): Promise<AlertOrgContext> {
  const today = todayUtc(now);
  const policyRow = await db.exceptionPolicyVersion.findFirst({ where: { organizationId, isActive: true } });
  const policy = policyRow ? readPolicy(policyRow.policy) : DEFAULT_EXCEPTION_POLICY;
  const expiringThrough = addDays(today, policy.expiringWindowDays);

  const risks = await db.risk.findMany({
    where: { organizationId, lifecycleStatus: { not: "CLOSED" } },
    select: {
      id: true,
      riskNumber: true,
      title: true,
      riskTrend: true,
      residualScore: true,
      assessments: {
        where: { status: { in: ["APPROVED", "SUPERSEDED"] }, residualScore: { not: null } },
        orderBy: { version: "asc" },
        select: { residualScore: true },
      },
    },
  });
  const risksWorsening = risks
    .map((risk) => {
      const scores = risk.assessments.map((a) => a.residualScore!).filter((s) => s != null);
      const trend = computeRiskTrend(scores);
      if (trend !== "WORSENING" && risk.riskTrend !== "WORSENING") return null;
      if (scores.length < 2) return null;
      const priorResidual = scores[scores.length - 2]!;
      const latestResidual = scores[scores.length - 1]!;
      return { id: risk.id, riskNumber: risk.riskNumber, title: risk.title, priorResidual, latestResidual, trend: trend === "WORSENING" ? trend : risk.riskTrend! };
    })
    .filter((r): r is NonNullable<typeof r> => r != null);

  const reviewedTests = await db.controlTestResult.findMany({
    where: { organizationId },
    select: {
      controlId: true,
      overallResult: true,
      reviewedAt: true,
      control: { select: { controlCode: true, name: true } },
    },
    orderBy: { reviewedAt: "asc" },
  });
  const byControl = new Map<string, { code: string; name: string; results: { overall: string; reviewedAt: Date }[] }>();
  for (const test of reviewedTests) {
    const bucket = byControl.get(test.controlId) ?? { code: test.control.controlCode, name: test.control.name, results: [] };
    bucket.results.push({ overall: test.overallResult, reviewedAt: test.reviewedAt });
    byControl.set(test.controlId, bucket);
  }
  const deterioratingControls: AlertOrgContext["deterioratingControls"] = [];
  const repeatedFailureControls: AlertOrgContext["repeatedFailureControls"] = [];
  const lookbackStart = addDays(today, -365);
  for (const [controlId, row] of byControl) {
    if (row.results.length >= 2) {
      const prev = row.results[row.results.length - 2]!;
      const latest = row.results[row.results.length - 1]!;
      const rank = (v: string) => (v === "EFFECTIVE" ? 0 : v === "PARTIALLY_EFFECTIVE" ? 1 : 2);
      if (rank(latest.overall) > rank(prev.overall)) {
        deterioratingControls.push({
          controlId,
          controlCode: row.code,
          name: row.name,
          priorOverall: prev.overall,
          latestOverall: latest.overall,
        });
      }
    }
  }
  const failureCounts = await db.controlTestResult.groupBy({
    by: ["controlId"],
    where: { organizationId, reviewedAt: { gte: lookbackStart }, ...FAILING_RESULT_WHERE },
    _count: { _all: true },
  });
  for (const row of failureCounts) {
    if (row._count._all < 2) continue;
    const meta = byControl.get(row.controlId);
    if (!meta) continue;
    repeatedFailureControls.push({
      controlId: row.controlId,
      controlCode: meta.code,
      name: meta.name,
      failureCount: row._count._all,
    });
  }

  const expiringExceptionsRaw = await db.exception.findMany({
    where: {
      organizationId,
      status: { in: ["APPROVED", "SUSPENDED", "RENEWAL_PENDING"] },
      currentExpirationDate: { gte: today, lte: expiringThrough },
    },
    select: { id: true, exceptionNumber: true, title: true, currentExpirationDate: true },
  });
  const expiringExceptions = expiringExceptionsRaw.filter(
    (e): e is typeof e & { currentExpirationDate: Date } => e.currentExpirationDate != null,
  );

  const remediationCandidates = await db.remediationAction.findMany({
    where: { organizationId, status: { in: ["PLANNED", "IN_PROGRESS"] } },
    select: { id: true, actionNumber: true, title: true, currentDueDate: true, status: true },
  });
  const overdueRemediations = remediationCandidates
    .filter((r) => isRemediationOverdue(r.status, r.currentDueDate, today))
    .map(({ status: _s, ...r }) => r);

  const deteriorationSignals = await db.monitoringSignal.findMany({
    where: {
      organizationId,
      signalType: "RATING_DETERIORATION",
      OR: [{ severity: { in: ["HIGH", "CRITICAL"] } }, { verificationStatus: { not: "UNVERIFIED" } }],
    },
    select: {
      id: true,
      signalNumber: true,
      title: true,
      severity: true,
      vendorId: true,
      vendor: { select: { vendorNumber: true } },
    },
  });
  const vendorDeteriorationSignals = deteriorationSignals
    .filter((s) => s.vendorId)
    .map((s) => ({
      id: s.id,
      signalNumber: s.signalNumber,
      vendorId: s.vendorId!,
      vendorNumber: s.vendor!.vendorNumber,
      title: s.title,
      severity: s.severity,
    }));

  const kevSignals = await db.monitoringSignal.findMany({
    where: { organizationId, signalType: "KEV_EXPOSURE" },
    select: {
      id: true,
      signalNumber: true,
      title: true,
      vendorId: true,
      vendor: { select: { vendorNumber: true } },
    },
  });
  const kevExposureSignals = kevSignals.map((s) => ({
    id: s.id,
    signalNumber: s.signalNumber,
    vendorId: s.vendorId,
    vendorNumber: s.vendor?.vendorNumber ?? null,
    title: s.title,
  }));

  const dependencies = await db.vendorDependency.findMany({
    where: { organizationId },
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
  const depRows: DependencyRow[] = dependencies.map((d) => ({
    vendorNumber: d.vendor.vendorNumber,
    vendorName: d.vendor.legalName,
    vendorCriticality: d.criticality ?? d.vendor.vendorCriticality,
    providerKey: d.providerVendorId ?? `name:${d.providerName.trim().toLowerCase()}`,
    providerLabel: d.providerVendor ? `${d.providerVendor.legalName} (${d.providerVendor.vendorNumber})` : d.providerName,
    geography: d.geography,
    hasViableAlternative: d.hasViableAlternative,
    kind: d.kind,
  }));
  const concentrationFlags = analyzeConcentration(depRows);

  const authorizedExceptions = await db.exception.findMany({
    where: { organizationId, status: { in: ["APPROVED", "SUSPENDED", "RENEWAL_PENDING"] } },
    select: { id: true, exceptionNumber: true, title: true },
  });
  const evidenceLinkCounts = await db.evidenceLink.groupBy({
    by: ["exceptionId"],
    where: { organizationId, subjectType: "EXCEPTION", exceptionId: { in: authorizedExceptions.map((e) => e.id) } },
    _count: { _all: true },
  });
  const linked = new Set(
    evidenceLinkCounts.filter((g) => g.exceptionId && g._count._all > 0).map((g) => g.exceptionId as string),
  );
  const evidenceGaps = authorizedExceptions
    .filter((e) => !linked.has(e.id))
    .map((e) => ({ exceptionId: e.id, exceptionNumber: e.exceptionNumber, title: e.title, missingRoles: ["SUPPORTING"] }));

  const openFindings = await db.finding.findMany({
    where: { organizationId, status: { notIn: ["CLOSED", "DISMISSED"] } },
    select: {
      id: true,
      findingNumber: true,
      links: { where: { relation: "RELATED" }, select: { controlId: true, vendorId: true } },
    },
  });
  const byTarget = new Map<string, { kind: "CONTROL" | "VENDOR"; targetId: string; label: string; findingIds: string[] }>();
  for (const finding of openFindings) {
    for (const link of finding.links) {
      if (link.controlId) {
        const key = `CONTROL:${link.controlId}`;
        const bucket = byTarget.get(key) ?? { kind: "CONTROL", targetId: link.controlId, label: link.controlId, findingIds: [] };
        bucket.findingIds.push(finding.id);
        byTarget.set(key, bucket);
      }
      if (link.vendorId) {
        const key = `VENDOR:${link.vendorId}`;
        const bucket = byTarget.get(key) ?? { kind: "VENDOR", targetId: link.vendorId, label: link.vendorId, findingIds: [] };
        bucket.findingIds.push(finding.id);
        byTarget.set(key, bucket);
      }
    }
  }
  const controlIds = [...byTarget.values()].filter((g) => g.kind === "CONTROL").map((g) => g.targetId);
  const vendorIds = [...byTarget.values()].filter((g) => g.kind === "VENDOR").map((g) => g.targetId);
  const controls = controlIds.length
    ? await db.control.findMany({ where: { organizationId, id: { in: controlIds } }, select: { id: true, controlCode: true } })
    : [];
  const vendors = vendorIds.length
    ? await db.vendor.findMany({ where: { organizationId, id: { in: vendorIds } }, select: { id: true, vendorNumber: true } })
    : [];
  const controlLabels = new Map(controls.map((c) => [c.id, c.controlCode]));
  const vendorLabels = new Map(vendors.map((v) => [v.id, v.vendorNumber]));
  const repeatedFindingGroups = [...byTarget.values()]
    .filter((g) => g.findingIds.length >= 2)
    .map((g) => ({
      kind: g.kind,
      targetId: g.targetId,
      label: g.kind === "CONTROL" ? (controlLabels.get(g.targetId) ?? g.targetId) : (vendorLabels.get(g.targetId) ?? g.targetId),
      findingIds: g.findingIds,
    }));

  const obligations = await db.obligationDetail.findMany({
    where: { organizationId },
    select: {
      id: true,
      regulator: true,
      requirement: { select: { identifier: true, title: true } },
      deadlines: { where: { retiredAt: null }, select: { id: true, kind: true, nextDueOn: true } },
    },
  });
  const upcomingObligations: AlertOrgContext["upcomingObligations"] = [];
  for (const ob of obligations) {
    const title = ob.requirement.title?.trim() || ob.requirement.identifier || ob.regulator;
    for (const d of ob.deadlines) {
      const due = d.nextDueOn;
      const state = deadlineState({ kind: d.kind, nextDueOn: due, retiredAt: null }, today);
      if (state === "DUE_SOON" || state === "OVERDUE") {
        upcomingObligations.push({
          obligationId: ob.id,
          title,
          state,
          nextDueOn: due,
        });
      }
    }
  }

  return {
    today,
    expiringWindowDays: policy.expiringWindowDays,
    risksWorsening,
    deterioratingControls,
    repeatedFailureControls,
    expiringExceptions,
    overdueRemediations,
    vendorDeteriorationSignals,
    kevExposureSignals,
    concentrationFlags,
    evidenceGaps,
    repeatedFindingGroups,
    upcomingObligations,
  };
}