import type { Coverage } from "@/lib/frameworks";
import type { APPLICABILITY_STATUSES } from "@/lib/frameworks";
type ApplicabilityStatus = (typeof APPLICABILITY_STATUSES)[number];
import { can, requirePermission, type RequestContext } from "@/server/authz/authorize";
import { getDb, type Db } from "@/server/db";
import { CONTROL_REQUIRED_ROLES } from "@/server/domains/control/evidence-rules";
import { latestReviewedResults } from "@/server/domains/controltest/service";
import { roleCompleteness, type RoleDocument } from "@/server/domains/evidence/rules";
import { latestScanStatus } from "@/server/files/upload";
import { MAPPING_DISCLAIMER } from "@/lib/frameworks";
import { parse, todayUtc } from "@/server/validation";
import {
  COMPLIANCE_POSTURE_LABEL,
  type CompliancePosture,
  type MappedControlInput,
  type RequirementComplianceInput,
  requirementMatchesPosture,
  requirementCompliancePostures,
} from "./compliance";
import { complianceFilterSchema, type ComplianceFilters } from "./schemas";

export { MAPPING_DISCLAIMER as COMPLIANCE_DISCLAIMER };

type FrameworkApplies = boolean | null;

function frameworkApplies(status: ApplicabilityStatus | null | undefined): FrameworkApplies {
  if (!status) return null;
  if (status === "APPLICABLE") return true;
  if (status === "NOT_APPLICABLE") return false;
  return null;
}

async function evidenceCompleteByControl(db: Db, organizationId: string, controlIds: readonly string[], today: Date): Promise<Map<string, boolean>> {
  if (controlIds.length === 0) return new Map();
  const links = await db.evidenceLink.findMany({
    where: { organizationId, subjectType: "CONTROL", controlId: { in: [...controlIds] } },
    select: {
      controlId: true,
      role: true,
      evidence: {
        select: {
          supersededAt: true,
          expiresOn: true,
          reviewStatus: true,
          versions: {
            orderBy: { version: "desc" },
            take: 1,
            select: { storedFile: { select: { scanResults: { select: { status: true, scannedAt: true } } } } },
          },
        },
      },
    },
  });
  const byControl = new Map<string, RoleDocument[]>();
  for (const l of links) {
    if (!l.controlId) continue;
    const latest = l.evidence.versions[0];
    const doc: RoleDocument = {
      role: l.role,
      supersededAt: l.evidence.supersededAt,
      expiresOn: l.evidence.expiresOn,
      reviewStatus: l.evidence.reviewStatus,
      latestScanStatus: latest ? (latest.storedFile ? latestScanStatus(latest.storedFile.scanResults) : "NOT_APPLICABLE") : null,
    };
    byControl.set(l.controlId, [...(byControl.get(l.controlId) ?? []), doc]);
  }
  const out = new Map<string, boolean>();
  for (const id of controlIds) {
    const completeness = roleCompleteness({ requiredRoles: CONTROL_REQUIRED_ROLES, documents: byControl.get(id) ?? [], today });
    out.set(id, completeness.complete);
  }
  return out;
}

async function openDeficiencyControls(db: Db, organizationId: string, controlIds: readonly string[]): Promise<Set<string>> {
  if (controlIds.length === 0) return new Set();
  const rows = await db.controlDeficiencyDetail.findMany({
    where: { organizationId, controlId: { in: [...controlIds] }, finding: { status: { not: "CLOSED" } } },
    select: { controlId: true },
    distinct: ["controlId"],
  });
  return new Set(rows.map((r) => r.controlId));
}

export interface CompiledRequirement {
  id: string;
  identifier: string;
  title: string | null;
  frameworkKey: string;
  frameworkName: string;
  input: RequirementComplianceInput;
  postures: Set<CompliancePosture>;
}

/** Builds compliance inputs for every requirement on active framework versions the caller may view. */
export async function compileFrameworkCompliance(ctx: RequestContext, frameworkKey?: string, now: Date = new Date()): Promise<CompiledRequirement[]> {
  requirePermission(ctx, "framework.view");
  const db = getDb();
  const today = todayUtc(now);
  const frameworks = await db.framework.findMany({
    where: {
      organizationId: ctx.organizationId,
      ...(frameworkKey ? { key: frameworkKey } : {}),
      versions: { some: { status: "ACTIVE" } },
    },
    select: {
      key: true,
      name: true,
      applicability: { select: { status: true } },
      versions: { where: { status: "ACTIVE" }, select: { id: true }, take: 1 },
    },
    orderBy: { name: "asc" },
  });
  const versionIds = frameworks.flatMap((f) => f.versions.map((v) => v.id));
  if (versionIds.length === 0) return [];

  const requirements = await db.frameworkRequirement.findMany({
    where: { frameworkVersionId: { in: versionIds } },
    select: {
      id: true,
      identifier: true,
      title: true,
      frameworkVersion: { select: { framework: { select: { key: true, name: true, applicability: { select: { status: true } } } } } },
    },
    orderBy: [{ frameworkVersion: { framework: { name: "asc" } } }, { sortOrder: "asc" }],
    take: 20_000,
  });

  const mappings = await db.controlRequirementMapping.findMany({
    where: { organizationId: ctx.organizationId, status: "APPROVED", requirementId: { in: requirements.map((r) => r.id) } },
    select: { requirementId: true, coverage: true, controlId: true },
  });
  const controlIds = [...new Set(mappings.map((m) => m.controlId))];
  const [latest, evidence, deficient] = await Promise.all([
    latestReviewedResults(db, ctx.organizationId, controlIds),
    evidenceCompleteByControl(db, ctx.organizationId, controlIds, today),
    openDeficiencyControls(db, ctx.organizationId, controlIds),
  ]);

  const mapsByReq = new Map<string, { coverage: Coverage; controlId: string }[]>();
  for (const m of mappings) {
    mapsByReq.set(m.requirementId, [...(mapsByReq.get(m.requirementId) ?? []), { coverage: m.coverage, controlId: m.controlId }]);
  }

  return requirements.map((r) => {
    const fw = r.frameworkVersion.framework;
    const applies = frameworkApplies(fw.applicability?.status);
    const mappedControls: MappedControlInput[] = (mapsByReq.get(r.id) ?? []).map((m) => {
      const result = latest.get(m.controlId);
      return {
        coverage: m.coverage,
        overallEffectiveness: result?.overall ?? "NOT_TESTED",
        evidenceComplete: evidence.get(m.controlId) ?? false,
        openDeficiency: deficient.has(m.controlId),
      };
    });
    const input: RequirementComplianceInput = { frameworkApplies: applies, mappedControls };
    return {
      id: r.id,
      identifier: r.identifier,
      title: r.title,
      frameworkKey: fw.key,
      frameworkName: fw.name,
      input,
      postures: requirementCompliancePostures(input),
    };
  });
}

export async function listComplianceRequirements(ctx: RequestContext, rawFilters: unknown = {}, now: Date = new Date()) {
  const filters = parse(complianceFilterSchema, rawFilters);
  const rows = await compileFrameworkCompliance(ctx, filters.framework, now);
  const filtered = filters.posture ? rows.filter((r) => requirementMatchesPosture(r.input, filters.posture!)) : rows;
  const q = filters.q?.trim().toLowerCase();
  const narrowed = q
    ? filtered.filter((r) => r.identifier.toLowerCase().includes(q) || (r.title ?? "").toLowerCase().includes(q) || r.frameworkName.toLowerCase().includes(q))
    : filtered;
  return { total: narrowed.length, rows: narrowed, filters, disclaimer: MAPPING_DISCLAIMER };
}

export async function countComplianceRequirements(ctx: RequestContext, filters: ComplianceFilters, now: Date = new Date()) {
  const { total } = await listComplianceRequirements(ctx, filters, now);
  return total;
}

export interface FrameworkComplianceSnapshot {
  frameworkKey: string;
  frameworkName: string;
  applies: FrameworkApplies;
  counts: Record<CompliancePosture, number>;
}

export async function getFrameworkComplianceReporting(ctx: RequestContext, rawGlobal: unknown, now: Date = new Date()) {
  requirePermission(ctx, "framework.view");
  const rows = await compileFrameworkCompliance(ctx, undefined, now);
  const byFramework = new Map<string, FrameworkComplianceSnapshot>();
  const totals = Object.fromEntries(
    (Object.keys(COMPLIANCE_POSTURE_LABEL) as CompliancePosture[]).map((p) => [p, 0]),
  ) as Record<CompliancePosture, number>;

  for (const r of rows) {
    let snap = byFramework.get(r.frameworkKey);
    if (!snap) {
      snap = {
        frameworkKey: r.frameworkKey,
        frameworkName: r.frameworkName,
        applies: r.input.frameworkApplies,
        counts: Object.fromEntries((Object.keys(COMPLIANCE_POSTURE_LABEL) as CompliancePosture[]).map((p) => [p, 0])) as Record<CompliancePosture, number>,
      };
      byFramework.set(r.frameworkKey, snap);
    }
    for (const p of r.postures) {
      snap.counts[p] += 1;
      totals[p] += 1;
    }
  }

  const frameworks = [...byFramework.values()].sort((a, b) => a.frameworkName.localeCompare(b.frameworkName));
  return {
    generatedAt: now,
    canMap: can(ctx, "framework.map"),
    disclaimer: MAPPING_DISCLAIMER,
    postureLabels: COMPLIANCE_POSTURE_LABEL,
    frameworks,
    totals,
    requirements: rows.length,
  };
}