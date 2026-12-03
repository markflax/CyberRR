import { describe, expect, it } from "vitest";
import {
  canTransitionException,
  effectiveStatus,
  isReviewOverdue,
  isValidAuthorization,
  nextReviewDue,
  periodCovers,
  renewalGapDays,
  renewalPeriodStart,
  statusAfterReturnedClosure,
  type ValidityFields,
} from "@/server/domains/exception/lifecycle";
import { DEFAULT_EXCEPTION_POLICY, exceptionPolicySchema, requirePhase2, type ExceptionPolicy } from "@/server/domains/exception/policy";
import { renewalEscalationRoles, retrospectiveStep, routeApprovals } from "@/server/domains/exception/routing";
import { durationLimitDays, emergencyMaxDays, nonWaivableMatch, reassessmentReason, submissionIssues, type ExceptionFacts } from "@/server/domains/exception/rules";

const d = (s: string) => new Date(`${s}T00:00:00Z`);
const TODAY = d("2026-06-15");
const policy = DEFAULT_EXCEPTION_POLICY;
const v1: ExceptionPolicy = {
  maxDurationDays: policy.maxDurationDays,
  emergencyMaxHours: policy.emergencyMaxHours,
  securityConcurrenceRoles: policy.securityConcurrenceRoles,
  tierApproverRoles: policy.tierApproverRoles,
  riskAcceptanceFallbackRoles: policy.riskAcceptanceFallbackRoles,
  approvalSlaDays: policy.approvalSlaDays,
  expiringWindowDays: policy.expiringWindowDays,
};

function facts(overrides: Partial<ExceptionFacts> = {}): ExceptionFacts {
  return {
    description: "Legacy ticket scanners cannot run the endpoint agent required by the standard.",
    categoryRequirements: [],
    categoryMaxDurationDays: null,
    businessPurpose: "Venue entry depends on these scanners until replacements arrive.",
    alternativesConsidered: "Replace now; rejected because units ship in Q3.",
    impactIfDenied: "Gates would close at three venues.",
    policyReference: "ESP-04 Endpoint Security Standard",
    clauseReference: "4.2",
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
    controls: [{ controlCode: "CTL-0001", status: "IN_PLACE", designEffectiveness: "EFFECTIVE", operatingEffectiveness: "PARTIALLY_EFFECTIVE", evidenceReference: "FR-22" }],
    monitoringApproach: "Weekly review of isolation firewall logs.",
    exitStrategy: "Replace all scanners with supported models by the end of Q3.",
    remediationTargetDate: d("2026-06-16"),
    requestedEffectiveDate: d("2026-06-15"),
    requestedExpirationDate: d("2026-10-01"),
    documentKinds: [],
    emergency: false,
    renewalOf: null,
    ...overrides,
  };
}
const messages = (f: ExceptionFacts, p: ExceptionPolicy = policy) => submissionIssues(f, p, TODAY).map((i) => i.message);

describe("phase 2 lifecycle transitions", () => {
  it("allows renewal after a lapse, revocation before the effective date and a suspension running out", () => {
    expect(canTransitionException("EXPIRED", "ACTIVE")).toBe(true);
    expect(canTransitionException("APPROVED", "REVOKED")).toBe(true);
    expect(canTransitionException("SUSPENDED", "EXPIRED")).toBe(true);
    expect(canTransitionException("SUSPENDED", "RENEWAL_PENDING")).toBe(true);
    expect(canTransitionException("PENDING_CLOSURE_VALIDATION", "SUSPENDED")).toBe(true);
  });

  it("never reopens a closed, revoked or rejected exception", () => {
    for (const from of ["CLOSED", "REVOKED", "REJECTED", "WITHDRAWN"] as const) {
      for (const to of ["ACTIVE", "RENEWAL_PENDING", "SUSPENDED", "PENDING_CLOSURE_VALIDATION"] as const) {
        expect(canTransitionException(from, to)).toBe(false);
      }
    }
    expect(canTransitionException("RENEWAL_PENDING", "PENDING_CLOSURE_VALIDATION")).toBe(false);
  });
});

describe("phase 2 validity", () => {
  const x = (overrides: Partial<ValidityFields>): ValidityFields => ({
    status: "ACTIVE",
    approvedEffectiveDate: d("2026-06-01"),
    currentExpirationDate: d("2026-06-30"),
    ...overrides,
  });

  it("does not treat a suspended exception as valid, and expires it by date", () => {
    expect(isValidAuthorization(x({ status: "SUSPENDED" }), TODAY)).toBe(false);
    expect(effectiveStatus(x({ status: "SUSPENDED" }), TODAY)).toBe("SUSPENDED");
    expect(effectiveStatus(x({ status: "SUSPENDED" }), d("2026-07-01"))).toBe("EXPIRED");
  });

  it("keeps a pending renewal inside the current authorization only", () => {
    expect(isValidAuthorization(x({ status: "RENEWAL_PENDING" }), d("2026-06-30"))).toBe(true);
    expect(effectiveStatus(x({ status: "RENEWAL_PENDING" }), d("2026-07-01"))).toBe("EXPIRED");
    expect(isValidAuthorization(x({ status: "RENEWAL_PENDING" }), d("2026-07-01"))).toBe(false);
  });

  it("keeps validity during closure validation only when the exception was active", () => {
    expect(isValidAuthorization(x({ status: "PENDING_CLOSURE_VALIDATION", statusBeforeClosure: "ACTIVE" }), TODAY)).toBe(true);
    expect(isValidAuthorization(x({ status: "PENDING_CLOSURE_VALIDATION", statusBeforeClosure: "SUSPENDED" }), TODAY)).toBe(false);
    expect(isValidAuthorization(x({ status: "PENDING_CLOSURE_VALIDATION", statusBeforeClosure: "ACTIVE" }), d("2026-07-01"))).toBe(false);
  });

  it("returns a closure request to where it came from, or to expired once past expiry", () => {
    expect(statusAfterReturnedClosure("ACTIVE", d("2026-06-30"), TODAY)).toBe("ACTIVE");
    expect(statusAfterReturnedClosure("SUSPENDED", d("2026-06-30"), TODAY)).toBe("SUSPENDED");
    expect(statusAfterReturnedClosure("ACTIVE", d("2026-06-14"), TODAY)).toBe("EXPIRED");
    expect(statusAfterReturnedClosure("EXPIRED", d("2026-06-30"), TODAY)).toBe("EXPIRED");
  });

  it("answers validity on a date from periods, stopping a terminated period on the day it ended", () => {
    const p = { effectiveFrom: d("2026-06-01"), expiresOn: d("2026-06-30"), termination: null };
    expect(periodCovers(p, d("2026-06-01"))).toBe(true);
    expect(periodCovers(p, d("2026-06-30"))).toBe(true);
    expect(periodCovers(p, d("2026-07-01"))).toBe(false);
    const ended = { ...p, termination: { terminatedOn: d("2026-06-15") } };
    expect(periodCovers(ended, d("2026-06-14"))).toBe(true);
    expect(periodCovers(ended, d("2026-06-15"))).toBe(false);
  });
});

describe("renewal dates", () => {
  it("starts the renewed period the day after the old expiry, never backdated over a lapse", () => {
    expect(renewalPeriodStart(d("2026-06-30"), TODAY)).toEqual(d("2026-07-01"));
    expect(renewalGapDays(d("2026-06-30"), d("2026-07-01"))).toBe(0);
    expect(renewalPeriodStart(d("2026-06-10"), TODAY)).toEqual(TODAY);
    expect(renewalGapDays(d("2026-06-10"), TODAY)).toBe(4);
  });

  it("requires a renewal to ask for a later expiry than the current one", () => {
    const renewal = { renewalOf: { previousExpirationDate: d("2026-10-01") }, requestedEffectiveDate: d("2026-10-02") };
    expect(messages(facts({ ...renewal, requestedExpirationDate: d("2026-10-01") }))).toContain("A renewal must request an expiration date after the current one.");
    expect(messages(facts({ ...renewal, requestedExpirationDate: d("2027-01-15"), remediationTargetDate: d("2027-01-01") }))).toEqual([]);
  });

  it("limits the renewed period from its own start date", () => {
    const renewal = { renewalOf: { previousExpirationDate: d("2026-10-01") }, requestedEffectiveDate: d("2026-10-02") };
    expect(messages(facts({ ...renewal, requestedExpirationDate: d("2027-04-01"), remediationTargetDate: d("2027-01-01") }))).toContain(
      "The requested period is 181 days; the maximum for this exception is 180 days.",
    );
    expect(messages(facts({ ...renewal, requestedExpirationDate: d("2027-03-31"), remediationTargetDate: d("2027-01-01") }))).toEqual([]);
  });

  it("refuses to renew an emergency exception", () => {
    expect(messages(facts({ emergency: true, renewalOf: { previousExpirationDate: d("2026-06-16") } }))).toContain(
      "Emergency exceptions cannot be renewed. Request a new exception through the normal process.",
    );
  });
});

describe("periodic reviews", () => {
  it("schedules the next review by frequency, never after expiry", () => {
    expect(nextReviewDue(TODAY, 30, d("2026-12-31"))).toEqual(d("2026-07-15"));
    expect(nextReviewDue(TODAY, 90, d("2026-07-01"))).toEqual(d("2026-07-01"));
  });

  it("is overdue only for an authorized exception past its review date", () => {
    const base = { approvedEffectiveDate: d("2026-06-01"), currentExpirationDate: d("2026-09-30"), nextReviewDate: d("2026-06-14") };
    expect(isReviewOverdue({ ...base, status: "ACTIVE" }, TODAY)).toBe(true);
    expect(isReviewOverdue({ ...base, status: "SUSPENDED" }, TODAY)).toBe(true);
    expect(isReviewOverdue({ ...base, status: "ACTIVE", nextReviewDate: TODAY }, TODAY)).toBe(false);
    expect(isReviewOverdue({ ...base, status: "CLOSED" }, TODAY)).toBe(false);
    expect(isReviewOverdue({ ...base, status: "ACTIVE", currentExpirationDate: d("2026-06-10") }, TODAY)).toBe(false);
  });
});

describe("emergency path", () => {
  it("counts 72 hours as the effective day and two more", () => {
    expect(emergencyMaxDays(policy)).toBe(2);
    expect(emergencyMaxDays({ ...policy, emergencyMaxHours: 24 })).toBe(0);
    expect(emergencyMaxDays({ ...policy, emergencyMaxHours: 25 })).toBe(1);
  });

  it("applies the emergency limit whatever the rating, shortened by a stricter category", () => {
    expect(durationLimitDays(policy, "LOW", null, true)).toBe(2);
    expect(durationLimitDays(policy, null, null, true)).toBe(2);
    expect(durationLimitDays(policy, "LOW", 1, true)).toBe(1);
    expect(durationLimitDays(policy, "LOW", null, false)).toBe(365);
  });

  it("refuses an emergency period longer than 72 hours and accepts one exactly at it", () => {
    const emergency = { emergency: true, remediationTargetDate: d("2026-06-16") };
    expect(messages(facts({ ...emergency, requestedExpirationDate: d("2026-06-18") }))).toContain(
      "The requested period runs 3 days past the effective day; an emergency exception may run at most 2 (72 hours in total).",
    );
    expect(messages(facts({ ...emergency, requestedExpirationDate: d("2026-06-17") }))).toEqual([]);
  });

  it("routes an emergency exception to the emergency approver alone, then to a retrospective review", () => {
    const r = routeApprovals(policy, {
      residualRating: "CRITICAL",
      appetiteStatus: "OUTSIDE_TOLERANCE",
      riskOwnerId: "owner",
      requesterId: "req",
      submittedById: "req",
      renewalNumber: 0,
      emergency: true,
    });
    expect(r).toEqual([{ kind: "EMERGENCY_APPROVAL", sequence: 1, eligibleRoles: ["CISO"], namedApproverId: null }]);
    expect(retrospectiveStep(policy)).toEqual({ kind: "RETROSPECTIVE_REVIEW", sequence: 2, eligibleRoles: ["CYBER_RISK_MANAGER", "CISO"], namedApproverId: null });
  });
});

describe("renewal escalation", () => {
  const base = { appetiteStatus: "WITHIN_APPETITE" as const, riskOwnerId: "owner", requesterId: "req", submittedById: "req", emergency: false };

  it("routes the first and second renewal like the original request", () => {
    for (const renewalNumber of [1, 2]) {
      const r = routeApprovals(policy, { ...base, residualRating: "LOW", renewalNumber });
      expect(r.map((s) => s.kind)).toEqual(["SECURITY_CONCURRENCE", "RISK_ACCEPTANCE"]);
    }
    expect(renewalEscalationRoles(policy, 0)).toBeNull();
    expect(renewalEscalationRoles(policy, 2)).toBeNull();
  });

  it("requires the CISO from the third renewal, alongside the named owner", () => {
    const low = routeApprovals(policy, { ...base, residualRating: "LOW", renewalNumber: 3 });
    expect(low.map((s) => [s.kind, s.eligibleRoles])).toEqual([
      ["SECURITY_CONCURRENCE", ["CYBER_RISK_MANAGER", "CISO"]],
      ["RISK_ACCEPTANCE", []],
      ["TIER_APPROVAL", ["CISO"]],
    ]);
    const high = routeApprovals(policy, { ...base, residualRating: "HIGH", renewalNumber: 4 });
    expect(high[2]?.eligibleRoles).toEqual(["CISO"]);
  });

  it("sends acceptance to the escalation roles when the owner requested the renewal", () => {
    const r = routeApprovals(policy, { ...base, residualRating: "LOW", renewalNumber: 3, requesterId: "owner" });
    expect(r[1]).toMatchObject({ kind: "RISK_ACCEPTANCE", namedApproverId: null, eligibleRoles: ["CISO"] });
  });
});

describe("non-waivable requirements", () => {
  const strict: ExceptionPolicy = { ...policy, nonWaivableRequirements: [{ reference: "ESP-04  endpoint security standard", title: "Managed EDR on every endpoint" }] };

  it("matches the policy or clause reference regardless of case and spacing", () => {
    expect(nonWaivableMatch(strict, { policyReference: "ESP-04 Endpoint Security Standard", clauseReference: null })?.title).toBe("Managed EDR on every endpoint");
    expect(nonWaivableMatch(strict, { policyReference: "Other", clauseReference: "esp-04 endpoint security standard" })).not.toBeNull();
    expect(nonWaivableMatch(strict, { policyReference: "ESP-05", clauseReference: null })).toBeNull();
    expect(nonWaivableMatch(policy, { policyReference: "ESP-04 Endpoint Security Standard", clauseReference: null })).toBeNull();
  });

  it("blocks ordinary and emergency submissions alike", () => {
    const text = "ESP-04  endpoint security standard (Managed EDR on every endpoint) is a non-waivable requirement under the exception policy: no exception can be approved against it, including an emergency exception.";
    expect(messages(facts(), strict)).toContain(text);
    expect(messages(facts({ emergency: true, requestedExpirationDate: d("2026-06-16") }), strict)).toContain(text);
  });
});

describe("reassessment flag", () => {
  const risk = { riskNumber: "RISK-0001", residualScore: 8, residualRating: "MODERATE" as const };

  it("flags a linked risk whose approved residual is below the exception's", () => {
    expect(reassessmentReason({ score: 12, rating: "HIGH" }, risk)).toBe(
      "The exception is authorized with a current residual of 12 (High), above the approved residual of RISK-0001 (8, Moderate).",
    );
    expect(reassessmentReason({ score: 8, rating: "MODERATE" }, risk)).toBeNull();
    expect(reassessmentReason({ score: 4, rating: "LOW" }, risk)).toBeNull();
  });

  it("treats an unassessed risk as needing reassessment, not as low", () => {
    expect(reassessmentReason({ score: 4, rating: "LOW" }, { riskNumber: "RISK-0002", residualScore: null, residualRating: null })).toMatch(/RISK-0002 has no approved assessment/);
  });

  it("does nothing while the exception itself is unscored", () => {
    expect(reassessmentReason({ score: null, rating: null }, risk)).toBeNull();
  });
});

describe("policy version 2", () => {
  it("still parses a version 1 document, and refuses to use it for phase 2 actions", () => {
    expect(exceptionPolicySchema.safeParse(v1).success).toBe(true);
    expect(() => requirePhase2(v1)).toThrow(/predates renewals and emergency exceptions/);
    expect(() => routeApprovals(v1, { residualRating: "LOW", appetiteStatus: "WITHIN_APPETITE", riskOwnerId: "o", requesterId: "r", submittedById: "r", renewalNumber: 0, emergency: true })).toThrow();
  });

  it("defines the phase 2 project defaults", () => {
    expect(requirePhase2(policy)).toEqual({
      emergencyApproverRoles: ["CISO"],
      retrospectiveReviewRoles: ["CYBER_RISK_MANAGER", "CISO"],
      renewalEscalation: { fromRenewal: 3, roles: ["CISO"] },
      nonWaivableRequirements: [],
    });
  });
});
