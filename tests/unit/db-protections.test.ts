import { describe, expect, it } from "vitest";
import {
  REQUIRED_CHECK_CONSTRAINTS,
  REQUIRED_TRIGGERS,
  REQUIRED_UNIQUE_INDEXES,
  protectionProblems,
  type ProtectionState,
} from "@/server/db-protections";

const complete = (): ProtectionState => ({
  enabledAuditTriggers: [...REQUIRED_TRIGGERS],
  checkConstraints: [...REQUIRED_CHECK_CONSTRAINTS, "Some_other_constraint"],
  uniqueIndexes: [...REQUIRED_UNIQUE_INDEXES, "Risk_pkey"],
  auditPrivileges: [],
});

describe("database protection check", () => {
  it("reports nothing when every protection is present", () => {
    expect(protectionProblems(complete())).toEqual([]);
  });

  it("reports every protection when the database has none of them", () => {
    const problems = protectionProblems({ enabledAuditTriggers: [], checkConstraints: [], uniqueIndexes: [], auditPrivileges: ["UPDATE", "DELETE", "TRUNCATE"] });
    expect(problems).toHaveLength(REQUIRED_TRIGGERS.length + REQUIRED_CHECK_CONSTRAINTS.length + REQUIRED_UNIQUE_INDEXES.length + 3);
  });

  it.each([...REQUIRED_TRIGGERS])("reports the missing trigger %s", (name) => {
    const state = complete();
    state.enabledAuditTriggers = state.enabledAuditTriggers.filter((t) => t !== name);
    expect(protectionProblems(state)).toEqual([`Audit trigger ${name} is missing or disabled.`]);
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
});
