import { describe, expect, it } from "vitest";
import {
  EXCEPTION_TRANSITIONS,
  canTransitionException,
  daysRemaining,
  effectiveStatus,
  isValidAuthorization,
  type ValidityFields,
} from "@/server/domains/exception/lifecycle";
import { DEFAULT_EXCEPTION_POLICY, exceptionPolicySchema, readPolicy } from "@/server/domains/exception/policy";
import { routeApprovals, tierRoles } from "@/server/domains/exception/routing";
import { canonicalJson, hasRiskReducingControl, maxDurationDays, submissionIssues, type ExceptionFacts } from "@/server/domains/exception/rules";
import { DEFAULT_EXCEPTION_CATEGORIES } from "@/server/domains/exception/taxonomy";
import { ExceptionStatus } from "@/generated/prisma/enums";

const d = (s: string) => new Date(`${s}T00:00:00Z`);
const TODAY = d("2026-06-15");
const policy = DEFAULT_EXCEPTION_POLICY;

function complete(overrides: Partial<ExceptionFacts> = {}): ExceptionFacts {
  return {
    description: "Legacy ticket scanners cannot run the endpoint agent required by the standard.",
    categoryRequirements: [],
    categoryMaxDurationDays: null,
    businessPurpose: "Venue entry depends on these scanners until replacements arrive.",
    alternativesConsidered: "Replace now; rejected because units ship in Q3.",
    impactIfDenied: "Gates would close at three venues.",
    policyReference: "ESP-04 Endpoint Security Standard",
    clauseReference: null,
    requirement: "All endpoints run the managed EDR agent.",
    expectedState: "EDR agent installed and reporting.",
    actualState: "Firmware cannot host the agent.",
    deviationReason: "Vendor firmware limitation.",
    obligations: null,
    exceptionOwnerId: "owner",
    riskOwnerId: "risk-owner",
    riskOwnerCanAccept: true,
    scopeItems: [{ kind: "ASSET", excluded: false }],
    dataClassifications: [],
    privacyImpact: false,
    soxRelevant: false,
    canAssess: true,
    threatScenario: "Malware on an unmanaged scanner spreads to the venue network.",
    inherentLikelihood: 4,
    impactDimensions: ["OPERATIONAL"],
    inherentRationale: "Unmanaged devices on a flat network.",
    inherentScore: 16,
    residualLikelihood: 2,
    residualImpact: 4,
    residualScore: 8,
    residualRating: "MODERATE",
    residualRationale: "Network isolation in place.",
    overrideRationale: null,
    projectedLikelihood: 2,
    projectedImpact: 3,
    projectedScore: 6,
    projectedRationale: "Allow-listing will reduce impact.",
    targetLikelihood: 1,
    targetImpact: 2,
    targetScore: 2,
    targetRationale: "Replacement scanners run the agent.",
    confidence: "MEDIUM",
    controls: [{ controlCode: "CTL-0001", status: "IN_PLACE", designEffectiveness: "EFFECTIVE", operatingEffectiveness: "PARTIALLY_EFFECTIVE", evidenceReference: "Firewall review FR-22" }],
    monitoringApproach: "Weekly review of isolation firewall logs.",
    exitStrategy: "Replace all scanners with supported models by the end of Q3.",
    remediationTargetDate: d("2026-09-01"),
    requestedEffectiveDate: d("2026-06-20"),
    requestedExpirationDate: d("2026-10-01"),
    documentKinds: [],
    emergency: false,
    renewalOf: null,
    ...overrides,
  };
}

const steps = (f: ExceptionFacts) => submissionIssues(f, policy, TODAY).map((i) => i.path);
const messages = (f: ExceptionFacts) => submissionIssues(f, policy, TODAY).map((i) => i.message);

describe("exception lifecycle", () => {
  it("defines transitions for every status and leaves terminal states with none", () => {
    expect(Object.keys(EXCEPTION_TRANSITIONS).sort()).toEqual(Object.values(ExceptionStatus).sort());
    for (const s of ["REVOKED", "REJECTED", "WITHDRAWN", "CLOSED"] as const) expect(EXCEPTION_TRANSITIONS[s]).toEqual([]);
  });

  it("allows the phase 1 path and refuses shortcuts", () => {
    expect(canTransitionException("DRAFT", "SUBMITTED")).toBe(true);
    expect(canTransitionException("SUBMITTED", "UNDER_REVIEW")).toBe(true);
    expect(canTransitionException("UNDER_REVIEW", "PENDING_APPROVAL")).toBe(true);
    expect(canTransitionException("PENDING_APPROVAL", "ACTIVE")).toBe(true);
    expect(canTransitionException("UNDER_REVIEW", "INFORMATION_REQUIRED")).toBe(true);
    expect(canTransitionException("INFORMATION_REQUIRED", "SUBMITTED")).toBe(true);
    expect(canTransitionException("DRAFT", "APPROVED")).toBe(false);
    expect(canTransitionException("UNDER_REVIEW", "ACTIVE")).toBe(false);
    expect(canTransitionException("REJECTED", "DRAFT")).toBe(false);
    expect(canTransitionException("EXPIRED", "SUSPENDED")).toBe(false);
  });
});

describe("effective status and validity", () => {
  const approved = (overrides: Partial<ValidityFields> = {}): ValidityFields => ({
    status: "APPROVED",
    approvedEffectiveDate: d("2026-06-15"),
    currentExpirationDate: d("2026-06-30"),
    ...overrides,
  });

  it("treats the day of expiry as valid and the next day as expired, whatever is stored", () => {
    const x = approved({ status: "ACTIVE" });
    expect(isValidAuthorization(x, d("2026-06-30"))).toBe(true);
    expect(effectiveStatus(x, d("2026-06-30"))).toBe("ACTIVE");
    expect(isValidAuthorization(x, d("2026-07-01"))).toBe(false);
    expect(effectiveStatus(x, d("2026-07-01"))).toBe("EXPIRED");
    expect(daysRemaining(x.currentExpirationDate, d("2026-06-30"))).toBe(0);
    expect(daysRemaining(x.currentExpirationDate, d("2026-07-01"))).toBe(-1);
  });

  it("makes an approved exception active on its effective date and not before", () => {
    const x = approved({ approvedEffectiveDate: d("2026-06-20") });
    expect(effectiveStatus(x, d("2026-06-19"))).toBe("APPROVED");
    expect(isValidAuthorization(x, d("2026-06-19"))).toBe(false);
    expect(effectiveStatus(x, d("2026-06-20"))).toBe("ACTIVE");
    expect(isValidAuthorization(x, d("2026-06-20"))).toBe(true);
  });

  it("never treats unauthorized statuses as valid, even with dates", () => {
    for (const status of ["DRAFT", "UNDER_REVIEW", "PENDING_APPROVAL", "REJECTED", "WITHDRAWN", "SUSPENDED", "REVOKED"] as const) {
      expect(isValidAuthorization(approved({ status }), TODAY)).toBe(false);
      expect(effectiveStatus(approved({ status }), TODAY)).toBe(status);
    }
  });

  it("is not valid when the authorization dates are missing", () => {
    expect(isValidAuthorization({ status: "ACTIVE", approvedEffectiveDate: null, currentExpirationDate: null }, TODAY)).toBe(false);
  });
});

describe("approval routing", () => {
  const base = { appetiteStatus: "WITHIN_APPETITE" as const, riskOwnerId: "owner", requesterId: "req", submittedById: "req", renewalNumber: 0, emergency: false };

  it("always starts with security concurrence by the cyber risk manager or CISO", () => {
    const r = routeApprovals(policy, { ...base, residualRating: "LOW" });
    expect(r[0]).toEqual({ kind: "SECURITY_CONCURRENCE", sequence: 1, eligibleRoles: ["CYBER_RISK_MANAGER", "CISO"], namedApproverId: null });
  });

  it("asks only the named risk owner to accept low and moderate exceptions", () => {
    for (const rating of ["LOW", "MODERATE"] as const) {
      const r = routeApprovals(policy, { ...base, residualRating: rating });
      expect(r.map((s) => s.kind)).toEqual(["SECURITY_CONCURRENCE", "RISK_ACCEPTANCE"]);
      expect(r[1]).toMatchObject({ sequence: 2, namedApproverId: "owner", eligibleRoles: [] });
    }
  });

  it("adds a risk approver or CISO for high, in parallel with the owner", () => {
    const r = routeApprovals(policy, { ...base, residualRating: "HIGH" });
    expect(r.map((s) => [s.kind, s.sequence])).toEqual([["SECURITY_CONCURRENCE", 1], ["RISK_ACCEPTANCE", 2], ["TIER_APPROVAL", 2]]);
    expect(r[2]?.eligibleRoles).toEqual(["RISK_APPROVER", "CISO"]);
  });

  it("requires the CISO for critical or outside tolerance", () => {
    expect(routeApprovals(policy, { ...base, residualRating: "CRITICAL" })[2]?.eligibleRoles).toEqual(["CISO"]);
    expect(routeApprovals(policy, { ...base, residualRating: "MODERATE", appetiteStatus: "OUTSIDE_TOLERANCE" })[2]?.eligibleRoles).toEqual(["CISO"]);
    expect(tierRoles(policy, "HIGH", "OUTSIDE_TOLERANCE")).toEqual(["CISO"]);
    expect(tierRoles(policy, "MODERATE", "OUTSIDE_APPETITE")).toBeNull();
  });

  it("routes acceptance away from an owner who requested or submitted the exception", () => {
    const own = routeApprovals(policy, { ...base, residualRating: "LOW", requesterId: "owner", submittedById: "owner" });
    expect(own.map((s) => s.kind)).toEqual(["SECURITY_CONCURRENCE", "RISK_ACCEPTANCE"]);
    expect(own[1]).toMatchObject({ namedApproverId: null, eligibleRoles: ["RISK_APPROVER", "CISO"] });

    const submitted = routeApprovals(policy, { ...base, residualRating: "CRITICAL", submittedById: "owner" });
    expect(submitted.map((s) => s.kind)).toEqual(["SECURITY_CONCURRENCE", "RISK_ACCEPTANCE"]);
    expect(submitted[1]).toMatchObject({ namedApproverId: null, eligibleRoles: ["CISO"] });
  });
});

describe("duration limits", () => {
  it("uses the project default maximum days by current residual rating", () => {
    expect(maxDurationDays(policy, "LOW", null)).toBe(365);
    expect(maxDurationDays(policy, "MODERATE", null)).toBe(180);
    expect(maxDurationDays(policy, "HIGH", null)).toBe(90);
    expect(maxDurationDays(policy, "CRITICAL", null)).toBe(30);
    expect(maxDurationDays(policy, null, null)).toBeNull();
  });

  it("lets a category shorten the maximum, never lengthen it", () => {
    expect(maxDurationDays(policy, "LOW", 90)).toBe(90);
    expect(maxDurationDays(policy, "CRITICAL", 90)).toBe(30);
  });

  it("refuses a requested period longer than the maximum and accepts one exactly at it", () => {
    const high = { residualScore: 12, residualRating: "HIGH" as const, residualLikelihood: 3, residualImpact: 4, inherentScore: 16 };
    expect(messages(complete({ ...high, requestedExpirationDate: d("2026-09-19") }))).toContain(
      "The requested period is 91 days; the maximum for this exception is 90 days.",
    );
    expect(steps(complete({ ...high, requestedExpirationDate: d("2026-09-18"), remediationTargetDate: d("2026-09-01") }))).toEqual([]);
  });

  it("refuses a requested effective date in the past and an expiry before the effective date", () => {
    expect(messages(complete({ requestedEffectiveDate: d("2026-06-14") }))).toContain("The requested effective date cannot be in the past.");
    expect(messages(complete({ requestedExpirationDate: d("2026-06-19") }))).toContain("The requested expiration date must be on or after the effective date.");
  });
});

describe("submission rules", () => {
  it("accepts a complete exception", () => {
    expect(submissionIssues(complete(), policy, TODAY)).toEqual([]);
  });

  it("tags every missing field with the wizard step that resolves it", () => {
    const empty = complete({
      description: null,
      policyReference: null,
      exceptionOwnerId: null,
      scopeItems: [{ kind: "ASSET", excluded: true }],
      threatScenario: null,
      controls: [],
      exitStrategy: null,
    });
    expect(new Set(steps(empty))).toEqual(new Set(["step1", "step2", "step3", "step4", "step5"]));
  });

  it("requires an accountable risk owner who can accept risk", () => {
    expect(messages(complete({ riskOwnerId: null }))).toContain("Name the accountable risk owner, who accepts the risk on behalf of the business.");
    expect(steps(complete({ riskOwnerCanAccept: false }))).toEqual(["step2"]);
  });

  it("never lets residual exceed inherent", () => {
    expect(messages(complete({ residualScore: 20, residualLikelihood: 5, residualImpact: 4 }))).toContain("Current residual risk cannot exceed inherent risk.");
  });

  it("does not let planned controls reduce current residual", () => {
    const planned = [{ controlCode: "CTL-0002", status: "PLANNED" as const, designEffectiveness: "NOT_TESTED" as const, operatingEffectiveness: "NOT_TESTED" as const, evidenceReference: null }];
    expect(hasRiskReducingControl(planned)).toBe(false);
    expect(steps(complete({ controls: planned }))).toEqual(["step3"]);
    expect(steps(complete({ controls: planned, overrideRationale: "Isolation verified by network team walkthrough." }))).toEqual([]);
  });

  it("requires evidence for asserted effectiveness and refuses effectiveness on planned controls", () => {
    const noEvidence = complete({ controls: [{ controlCode: "CTL-0001", status: "IN_PLACE", designEffectiveness: "EFFECTIVE", operatingEffectiveness: "EFFECTIVE", evidenceReference: null }] });
    expect(messages(noEvidence)).toContain("Control CTL-0001 is asserted as effective or partially effective; identify the supporting evidence.");
    const plannedEffective = complete({
      overrideRationale: "x",
      controls: [{ controlCode: "CTL-0003", status: "PLANNED", designEffectiveness: "EFFECTIVE", operatingEffectiveness: "NOT_TESTED", evidenceReference: "doc" }],
    });
    expect(messages(plannedEffective)).toContain("Control CTL-0003 is planned, so its effectiveness cannot yet be asserted.");
  });

  it("keeps projected and target at or below current residual", () => {
    expect(messages(complete({ projectedScore: 9 }))).toContain("Projected residual risk cannot exceed current residual risk.");
    expect(messages(complete({ targetScore: 9 }))).toContain("Target risk cannot exceed current residual risk.");
  });

  it("requires the privacy dimension when the exception has privacy implications", () => {
    expect(steps(complete({ privacyImpact: true }))).toEqual(["step3"]);
    expect(steps(complete({ privacyImpact: true, impactDimensions: ["OPERATIONAL", "PRIVACY"] }))).toEqual([]);
  });

  it("requires obligations for SOX-relevant exceptions", () => {
    expect(messages(complete({ soxRelevant: true }))).toContain("SOX-relevant exceptions must state the applicable obligations.");
    expect(steps(complete({ soxRelevant: true, obligations: "SOX ITGC change management." }))).toEqual([]);
  });

  it("applies the category's conditional requirements", () => {
    const regulatory = DEFAULT_EXCEPTION_CATEGORIES.find((c) => c.code === "REGULATORY")!;
    const f = complete({ categoryRequirements: regulatory.requirements });
    expect(steps(f)).toEqual(["step2", "step6"]);
    expect(steps(complete({ categoryRequirements: regulatory.requirements, obligations: "PCI DSS 4.0 req. 5", documentKinds: ["LEGAL_COMPLIANCE_ASSESSMENT"] }))).toEqual([]);
    expect(steps(complete({ categoryRequirements: ["scope:VENDOR"] }))).toEqual(["step2"]);
    expect(steps(complete({ categoryRequirements: ["scope:VENDOR"], scopeItems: [{ kind: "VENDOR", excluded: false }] }))).toEqual([]);
  });

  it("tells a submitter without assessment rights who completes the assessment", () => {
    expect(messages(complete({ canAssess: false, threatScenario: null }))[0]).toMatch(/A risk assessor or the cyber risk team completes this step/);
  });

  it("requires remediation to finish by the requested expiry", () => {
    expect(messages(complete({ remediationTargetDate: d("2026-10-02") }))).toContain(
      "The remediation target date must fall on or before the requested expiration date.",
    );
  });
});

describe("material content fingerprint", () => {
  it("is independent of key order and sensitive to any value change", () => {
    const a = canonicalJson({ b: 1, a: { y: [1, 2], x: d("2026-01-01") } });
    const b = canonicalJson({ a: { x: d("2026-01-01"), y: [1, 2] }, b: 1 });
    expect(a).toBe(b);
    expect(canonicalJson({ a: { x: d("2026-01-02"), y: [1, 2] }, b: 1 })).not.toBe(a);
    expect(canonicalJson({ a: { x: d("2026-01-01"), y: [2, 1] }, b: 1 })).not.toBe(a);
  });

  it("drops undefined values but keeps nulls", () => {
    expect(canonicalJson({ a: undefined, b: null })).toBe('{"b":null}');
  });
});

describe("exception policy", () => {
  it("validates the default policy and rejects unknown keys or roles", () => {
    expect(readPolicy(DEFAULT_EXCEPTION_POLICY)).toEqual(DEFAULT_EXCEPTION_POLICY);
    expect(exceptionPolicySchema.safeParse({ ...DEFAULT_EXCEPTION_POLICY, extra: true }).success).toBe(false);
    expect(exceptionPolicySchema.safeParse({ ...DEFAULT_EXCEPTION_POLICY, securityConcurrenceRoles: ["JANITOR"] }).success).toBe(false);
    expect(() => readPolicy({})).toThrow();
  });

  it("seeds the taxonomy with parents before subcategories and unique codes", () => {
    const codes = DEFAULT_EXCEPTION_CATEGORIES.map((c) => c.code);
    expect(new Set(codes).size).toBe(codes.length);
    expect(DEFAULT_EXCEPTION_CATEGORIES.filter((c) => !c.parent)).toHaveLength(19);
    for (const [i, c] of DEFAULT_EXCEPTION_CATEGORIES.entries()) {
      if (c.parent) expect(codes.indexOf(c.parent)).toBeLessThan(i);
    }
  });
});
