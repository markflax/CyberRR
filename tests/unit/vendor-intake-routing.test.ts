import { describe, expect, it } from "vitest";
import { routeVendorIntake } from "@/server/domains/vendor/intake/routing";
import { nextOnboardingStatus } from "@/server/domains/vendor/lifecycle";

describe("vendor intake routing", () => {
  it("requires security, privacy and legal reviews for a high-exposure intake", () => {
    const r = routeVendorIntake({
      processesPersonalOrSensitiveInfo: true,
      productionEnvironmentAccess: true,
      supportsCriticalBusinessProcess: true,
      outageImpact: "HIGH",
      usesAi: true,
      subcontractorsProcessInfo: true,
      regulatoryOrContractualObligations: true,
      materialSpendOrDataVolume: true,
    });
    expect(r.requiresSecurityAssessment).toBe(true);
    expect(r.requiresPrivacyImpactAssessment).toBe(true);
    expect(r.requiresLegalReview).toBe(true);
    expect(r.explanation.length).toBeGreaterThanOrEqual(3);
  });

  it("skips optional security assessment when answers are low impact", () => {
    const r = routeVendorIntake({
      processesPersonalOrSensitiveInfo: false,
      productionEnvironmentAccess: false,
      supportsCriticalBusinessProcess: false,
      outageImpact: "LOW",
      usesAi: false,
      subcontractorsProcessInfo: false,
      regulatoryOrContractualObligations: false,
      materialSpendOrDataVolume: false,
    });
    expect(r.requiresSecurityAssessment).toBe(false);
    expect(r.requiresPrivacyImpactAssessment).toBe(false);
    expect(r.requiresLegalReview).toBe(false);
  });

  it("skips security assessment stage when routing does not require it", () => {
    const next = nextOnboardingStatus("DUE_DILIGENCE", {
      requiresSecurityAssessment: false,
      requiresPrivacyImpactAssessment: false,
      requiresLegalReview: false,
    });
    expect(next).toBe("CONTRACT_REVIEW");
  });
});