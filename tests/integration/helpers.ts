import { randomUUID } from "node:crypto";
import type { RoleKey } from "@/generated/prisma/enums";
import type { RequestContext } from "@/server/authz/authorize";
import { bootstrapOrganization } from "@/server/bootstrap/organization";
import { getDb } from "@/server/db";

export async function createTestOrg(name = "Test Org") {
  const db = getDb();
  const slug = `test-${randomUUID()}`;
  const boot = await bootstrapOrganization(db, { name, slug });
  const organizationId = boot.organization.id;

  async function user(label: string, roles: RoleKey[]): Promise<RequestContext> {
    const u = await db.user.create({
      data: {
        organizationId,
        email: `${label}-${randomUUID()}@example.test`,
        name: label,
        roles: { create: roles.map((role) => ({ organizationId, role })) },
      },
    });
    return { userId: u.id, organizationId, roles, name: u.name, email: u.email, correlationId: randomUUID() };
  }

  const category = (name: string) => boot.categories.find((c) => c.name === name)!;
  return { ...boot, organizationId, user, category };
}

export function riskInput(categoryId: string, overrides: Record<string, unknown> = {}) {
  return {
    title: "Ransomware outage of the event operations platform",
    threatOrCondition: "unpatched remote access services exposed to the internet",
    riskEvent: "ransomware encrypts event operations systems",
    affectedAssetOrProcess: "event scheduling and crew dispatch",
    businessConsequence: "cancelled events, contractual penalties and lost revenue",
    categoryId,
    dateIdentified: "2026-11-01",
    classification: "INTERNAL",
    ...overrides,
  };
}

const FUTURE = "2099-06-30";

/** A complete draft patch that satisfies every submission rule for a Mitigate strategy. */
export function completeDraft(rowVersion: number, controlId: string, treatmentOwnerId: string, overrides: Record<string, unknown> = {}) {
  return {
    rowVersion,
    scenario: "Ransomware operators exploit exposed remote access and encrypt the event operations platform.",
    inherentLikelihood: 4,
    inherentLikelihoodRationale: "Sector peers were affected in the last 12 months and the exposure is internet facing.",
    inherentImpactRatings: [
      { dimension: "OPERATIONAL", level: 5 },
      { dimension: "FINANCIAL", level: 4 },
    ],
    inherentImpactRationale: "Loss of the platform halts event delivery across all regions.",
    controls: [
      {
        controlId,
        designEffectiveness: "EFFECTIVE",
        operatingEffectiveness: "PARTIALLY_EFFECTIVE",
        evidenceReference: "Backup restore test report 2026-Q3",
      },
    ],
    residualLikelihood: 3,
    residualImpact: 4,
    residualRationale: "Immutable backups reduce impact; remote access hardening is only partly deployed.",
    treatmentStrategy: "MITIGATE",
    treatmentRationale: "Residual exposure is above appetite and can be reduced at reasonable cost.",
    treatmentAction: "Retire legacy remote access gateways and enforce phishing-resistant MFA.",
    treatmentOwnerId,
    treatmentTargetDate: FUTURE,
    targetLikelihood: 2,
    targetImpact: 4,
    targetRationale: "Removing exposed gateways eliminates the primary entry path.",
    confidence: "MEDIUM",
    assumptions: "Backup restore times hold at production scale.",
    rationale: "Assessment based on current exposure data, backup test evidence and sector incident history.",
    nextAssessmentDate: FUTURE,
    ...overrides,
  };
}
