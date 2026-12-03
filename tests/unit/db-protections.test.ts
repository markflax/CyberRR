import { describe, expect, it } from "vitest";
import {
  APPEND_ONLY_TABLES,
  REQUIRED_CHECK_CONSTRAINTS,
  REQUIRED_TRIGGERS,
  REQUIRED_UNIQUE_INDEXES,
  protectionProblems,
  type ProtectionState,
} from "@/server/db-protections";

const complete = (): ProtectionState => ({
  enabledTriggers: [...REQUIRED_TRIGGERS],
  checkConstraints: [...REQUIRED_CHECK_CONSTRAINTS, "Some_other_constraint"],
  uniqueIndexes: [...REQUIRED_UNIQUE_INDEXES, "Risk_pkey"],
  auditPrivileges: [],
  appendOnlyPrivileges: [],
});

describe("database protection check", () => {
  it("reports nothing when every protection is present", () => {
    expect(protectionProblems(complete())).toEqual([]);
  });

  it("reports every protection when the database has none of them", () => {
    const problems = protectionProblems({
      enabledTriggers: [],
      checkConstraints: [],
      uniqueIndexes: [],
      auditPrivileges: ["UPDATE", "DELETE", "TRUNCATE"],
      appendOnlyPrivileges: APPEND_ONLY_TABLES.flatMap((t) => [`${t}:UPDATE`, `${t}:DELETE`, `${t}:TRUNCATE`]),
    });
    expect(problems).toHaveLength(
      REQUIRED_TRIGGERS.length + REQUIRED_CHECK_CONSTRAINTS.length + REQUIRED_UNIQUE_INDEXES.length + 3 + APPEND_ONLY_TABLES.length * 3,
    );
  });

  it.each([...REQUIRED_TRIGGERS])("reports the missing trigger %s", (name) => {
    const state = complete();
    state.enabledTriggers = state.enabledTriggers.filter((t) => t !== name);
    expect(protectionProblems(state)).toEqual([`Trigger ${name} is missing or disabled.`]);
  });

  it.each([...REQUIRED_CHECK_CONSTRAINTS])("reports the missing constraint %s", (name) => {
    const state = complete();
    state.checkConstraints = state.checkConstraints.filter((c) => c !== name);
    expect(protectionProblems(state)).toEqual([`Check constraint ${name} is missing or not validated.`]);
  });

  it.each([...REQUIRED_UNIQUE_INDEXES])("reports the missing index %s", (name) => {
    const state = complete();
    state.uniqueIndexes = state.uniqueIndexes.filter((i) => i !== name);
    expect(protectionProblems(state)).toEqual([`Unique index ${name} is missing.`]);
  });

  it("reports a runtime role that can modify audit history", () => {
    expect(protectionProblems({ ...complete(), auditPrivileges: ["DELETE"] })).toEqual([
      "The connected database role holds DELETE on the audit table.",
    ]);
  });

  it("reports a runtime role that can modify an append-only exception table", () => {
    expect(protectionProblems({ ...complete(), appendOnlyPrivileges: ["ExceptionApprovalDecision:UPDATE"] })).toEqual([
      "The connected database role holds UPDATE on ExceptionApprovalDecision, which must be append-only.",
    ]);
  });

  it("covers the exception tables that hold approvals, acceptances and authorization history", () => {
    expect(APPEND_ONLY_TABLES).toEqual(
      expect.arrayContaining(["ExceptionVersion", "ExceptionApprovalDecision", "RiskAcceptanceRecord", "ExceptionAuthorizationPeriod"]),
    );
  });

  it("covers period terminations and periodic reviews, and the phase 2 lifecycle rules", () => {
    expect(APPEND_ONLY_TABLES).toEqual(expect.arrayContaining(["ExceptionPeriodTermination", "ExceptionReview"]));
    expect(REQUIRED_CHECK_CONSTRAINTS).toEqual(
      expect.arrayContaining(["Exception_closure_validation_segregation_of_duties", "Exception_emergency_not_renewed", "ExceptionRenewal_decision_recorded"]),
    );
    expect(REQUIRED_UNIQUE_INDEXES).toEqual(expect.arrayContaining(["ExceptionRenewal_one_open_per_exception"]));
  });
});
