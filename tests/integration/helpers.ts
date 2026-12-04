import { randomUUID } from "node:crypto";
import type { RoleKey } from "@/generated/prisma/enums";
import type { RequestContext } from "@/server/authz/authorize";
import type { UserScope } from "@/server/authz/scope";
import { bootstrapOrganization } from "@/server/bootstrap/organization";
import { getDb } from "@/server/db";

export async function createTestOrg(name = "Test Org") {
  const db = getDb();
  const slug = `test-${randomUUID()}`;
  const boot = await bootstrapOrganization(db, { name, slug });
  const organizationId = boot.organization.id;

  async function user(label: string, roles: RoleKey[], scope: UserScope | null = null): Promise<RequestContext> {
    const u = await db.user.create({
      data: {
        organizationId,
        email: `${label}-${randomUUID()}@example.test`,
        name: label,
        roles: { create: roles.map((role) => ({ organizationId, role })) },
      },
    });
    return { userId: u.id, organizationId, roles, scope, name: u.name, email: u.email, correlationId: randomUUID() };
  }

  const category = (name: string) => boot.categories.find((c) => c.name === name)!;
  return { ...boot, organizationId, user, category };
}

/** Satisfies G24 contract review gate when advancing onboarding past CONTRACT_REVIEW. */
export async function completeVendorContractGate(
  manager: RequestContext,
  legal: RequestContext,
  vendorNumber: string,
) {
  const { createVendorContract, recordContractLegalSignOff, reviewContractClause } = await import(
    "@/server/domains/vendor/contracts/service"
  );
  const { VENDOR_CONTRACT_REQUIREMENTS } = await import("@/server/domains/vendor/contracts/requirements");
  const { contractNumber } = await createVendorContract(manager, { vendorNumber });
  for (const requirement of VENDOR_CONTRACT_REQUIREMENTS) {
    const clause = await getDb().vendorContractClauseReview.findFirstOrThrow({
      where: { organizationId: manager.organizationId, contract: { contractNumber }, requirement },
    });
    await reviewContractClause(manager, contractNumber, { requirement, status: "PRESENT", rowVersion: clause.rowVersion });
  }
  const contract = await getDb().vendorContract.findFirstOrThrow({
    where: { organizationId: manager.organizationId, contractNumber },
  });
  await recordContractLegalSignOff(legal, contractNumber, { rowVersion: contract.rowVersion });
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

const isoOffset = (days: number, now: Date = new Date()) => new Date(now.getTime() + days * 86_400_000).toISOString().slice(0, 10);

/**
 * A complete exception draft patch that satisfies every submission rule: Moderate current residual
 * (2 × 4 = 8, within the default appetite), a 60-day period starting on `now`, one control in place.
 */
export function completeExceptionDraft(
  rowVersion: number,
  refs: { controlId: string; exceptionOwnerId: string; riskOwnerId: string },
  overrides: Record<string, unknown> = {},
  now: Date = new Date(),
) {
  return {
    rowVersion,
    description: "Legacy ticket scanners at three venues cannot run the managed endpoint agent.",
    businessPurpose: "Venue entry depends on these scanners until the replacements are delivered.",
    alternativesConsidered: "Immediate replacement; rejected because supply is not available until next quarter.",
    impactIfDenied: "Gates at three venues would close, cancelling scheduled events.",
    policyReference: "ESP-04 Endpoint Security Standard",
    requirement: "Every endpoint runs the managed EDR agent.",
    expectedState: "EDR agent installed and reporting to the console.",
    actualState: "Scanner firmware cannot host the agent.",
    deviationReason: "Vendor firmware limitation.",
    exceptionOwnerId: refs.exceptionOwnerId,
    riskOwnerId: refs.riskOwnerId,
    scopeItems: [{ kind: "ASSET", identifier: "SCN-0001 to SCN-0040", excluded: false }],
    threatScenario: "Malware on an unmanaged scanner spreads laterally into the venue network.",
    inherentLikelihood: 4,
    impactRatings: [{ dimension: "OPERATIONAL", level: 4 }],
    inherentRationale: "Unmanaged devices on a shared network segment.",
    residualLikelihood: 2,
    residualImpact: 4,
    residualRationale: "Scanners are isolated on a dedicated VLAN with deny-by-default rules.",
    projectedLikelihood: 2,
    projectedImpact: 3,
    projectedRationale: "Application allow-listing will limit what can run.",
    targetLikelihood: 1,
    targetImpact: 2,
    targetRationale: "Replacement scanners run the agent.",
    confidence: "MEDIUM",
    controls: [
      {
        controlId: refs.controlId,
        status: "IN_PLACE",
        designEffectiveness: "EFFECTIVE",
        operatingEffectiveness: "PARTIALLY_EFFECTIVE",
        evidenceReference: "Firewall rule review FR-2026-22",
      },
    ],
    monitoringApproach: "Weekly review of VLAN firewall logs by the network team.",
    exitStrategy: "Replace every legacy scanner with a supported model that runs the agent.",
    remediationTargetDate: isoOffset(50, now),
    requestedEffectiveDate: isoOffset(0, now),
    requestedExpirationDate: isoOffset(60, now),
    ...overrides,
  };
}
