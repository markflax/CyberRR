import { describe, expect, it } from "vitest";
import {
  TREATMENT_ACTIONS,
  allowedTreatmentActions,
  lifecycleForTreatments,
  nextStatus,
  treatmentActionBlocker,
  type TreatmentActionFacts,
} from "@/server/domains/treatment/rules";
import { canTransition } from "@/server/domains/workflow/lifecycle";

const facts = (over: Partial<TreatmentActionFacts> = {}): TreatmentActionFacts => ({
  status: "PLANNED",
  riskLocked: false,
  isTreatmentOwner: false,
  isCompleter: false,
  canEditRisk: false,
  canReviewRisk: false,
  ...over,
});

describe("treatment progress rules", () => {
  it("lets the treatment owner start and report completion, and nothing else", () => {
    expect(allowedTreatmentActions(facts({ isTreatmentOwner: true }))).toEqual(["START", "COMPLETE"]);
    expect(allowedTreatmentActions(facts({ isTreatmentOwner: true, status: "IN_PROGRESS" }))).toEqual(["COMPLETE"]);
    expect(allowedTreatmentActions(facts({ isTreatmentOwner: true, status: "COMPLETED_SELF_REPORTED" }))).toEqual([]);
  });

  it("never lets the treatment owner move the deadline, cancel or validate, whatever else they hold", () => {
    const owner = { isTreatmentOwner: true, canEditRisk: true, canReviewRisk: true };
    expect(treatmentActionBlocker("CHANGE_DUE_DATE", facts(owner))).toMatch(/Segregation of duties/);
    expect(treatmentActionBlocker("CANCEL", facts(owner))).toMatch(/Segregation of duties/);
    expect(treatmentActionBlocker("VALIDATE", facts({ ...owner, status: "COMPLETED_SELF_REPORTED" }))).toMatch(/Segregation of duties/);
    expect(treatmentActionBlocker("REJECT_COMPLETION", facts({ ...owner, status: "COMPLETED_SELF_REPORTED" }))).toMatch(/Segregation of duties/);
  });

  it("does not let whoever reported completion validate it", () => {
    const f = facts({ status: "COMPLETED_SELF_REPORTED", canReviewRisk: true, canEditRisk: true, isCompleter: true });
    expect(treatmentActionBlocker("VALIDATE", f)).toMatch(/you reported/);
    expect(allowedTreatmentActions({ ...f, isCompleter: false })).toEqual(["VALIDATE", "REJECT_COMPLETION"]);
  });

  it("requires edit authority for deadline changes and cancellation, and review authority for validation", () => {
    expect(allowedTreatmentActions(facts({ canEditRisk: true }))).toEqual(["START", "COMPLETE", "CANCEL", "CHANGE_DUE_DATE"]);
    expect(allowedTreatmentActions(facts({ canReviewRisk: true }))).toEqual([]);
    expect(allowedTreatmentActions(facts({ canEditRisk: true, status: "COMPLETED_SELF_REPORTED" }))).toEqual([]);
    expect(allowedTreatmentActions(facts())).toEqual([]);
  });

  it("allows nothing on finished treatments or on a closed or archived risk", () => {
    const all = { isTreatmentOwner: false, canEditRisk: true, canReviewRisk: true };
    expect(allowedTreatmentActions(facts({ ...all, status: "VALIDATED" }))).toEqual([]);
    expect(allowedTreatmentActions(facts({ ...all, status: "CANCELLED" }))).toEqual([]);
    for (const status of ["PLANNED", "IN_PROGRESS", "COMPLETED_SELF_REPORTED"] as const) {
      expect(allowedTreatmentActions(facts({ ...all, status, riskLocked: true }))).toEqual([]);
    }
  });

  it("maps each action to its resulting status", () => {
    expect(TREATMENT_ACTIONS.map((a) => nextStatus(a, "IN_PROGRESS"))).toEqual([
      "IN_PROGRESS",
      "COMPLETED_SELF_REPORTED",
      "VALIDATED",
      "IN_PROGRESS",
      "CANCELLED",
      "IN_PROGRESS",
    ]);
  });
});

describe("risk lifecycle follows its treatments", () => {
  it("stays in treatment while any work is open", () => {
    expect(lifecycleForTreatments("TREATMENT_IN_PROGRESS", ["PLANNED", "VALIDATED"])).toBeNull();
    expect(lifecycleForTreatments("VALIDATION", ["IN_PROGRESS", "COMPLETED_SELF_REPORTED"])).toBe("TREATMENT_IN_PROGRESS");
  });

  it("moves to Validation when all remaining work is reported complete, and to Monitoring once nothing awaits validation", () => {
    expect(lifecycleForTreatments("TREATMENT_IN_PROGRESS", ["COMPLETED_SELF_REPORTED", "CANCELLED"])).toBe("VALIDATION");
    expect(lifecycleForTreatments("VALIDATION", ["VALIDATED", "CANCELLED"])).toBe("MONITORING");
    expect(lifecycleForTreatments("TREATMENT_IN_PROGRESS", ["CANCELLED"])).toBe("MONITORING");
    expect(lifecycleForTreatments("VALIDATION", ["COMPLETED_SELF_REPORTED"])).toBeNull();
  });

  it("leaves risks in other lifecycle states alone", () => {
    for (const state of ["DRAFT", "ASSESSMENT", "APPROVAL", "MONITORING", "CLOSED"] as const) {
      expect(lifecycleForTreatments(state, ["VALIDATED"])).toBeNull();
      expect(lifecycleForTreatments(state, ["PLANNED"])).toBeNull();
    }
  });

  it("only ever proposes transitions the workflow permits", () => {
    const sets = [["PLANNED"], ["COMPLETED_SELF_REPORTED"], ["VALIDATED"], ["CANCELLED"], []] as const;
    for (const from of ["TREATMENT_IN_PROGRESS", "VALIDATION"] as const) {
      for (const set of sets) {
        const to = lifecycleForTreatments(from, [...set]);
        if (to) expect(canTransition(from, to)).toBe(true);
      }
    }
  });
});
