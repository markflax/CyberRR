import { describe, expect, it } from "vitest";
import { contractExpiryState, contractReminderDate, contractReviewGateMet, securityChecklistComplete } from "@/server/domains/vendor/contracts/rules";
import { VENDOR_CONTRACT_REQUIREMENTS } from "@/server/domains/vendor/contracts/requirements";
import { toDate, todayUtc } from "@/server/validation";

describe("vendor contract rules", () => {
  it("derives expiry from end and renewal dates", () => {
    const today = todayUtc();
    const soon = new Date(today);
    soon.setUTCDate(soon.getUTCDate() + 10);
    expect(contractExpiryState(soon, null, today)).toBe("EXPIRING_SOON");
    const past = new Date(today);
    past.setUTCDate(past.getUTCDate() - 1);
    expect(contractExpiryState(past, null, today)).toBe("EXPIRED");
    expect(contractReminderDate(toDate("2030-01-01"), toDate("2029-06-01"))).toEqual(toDate("2029-06-01"));
  });

  it("requires checklist and legal sign-off for onboarding gate", () => {
    const clauses = VENDOR_CONTRACT_REQUIREMENTS.map((requirement, i) => ({
      requirement,
      status: i === 0 ? null : ("PRESENT" as const),
    }));
    expect(securityChecklistComplete(clauses)).toBe(false);
    const complete = VENDOR_CONTRACT_REQUIREMENTS.map((requirement) => ({ requirement, status: "PRESENT" as const }));
    expect(contractReviewGateMet(complete, null).ok).toBe(false);
    expect(contractReviewGateMet(complete, new Date()).ok).toBe(true);
  });
});