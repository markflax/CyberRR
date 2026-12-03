import { describe, expect, it } from "vitest";
import { contentSha256 } from "@/server/canonical";
import { DEFAULT_POLICY_WORKFLOW, POLICY_WORKFLOW } from "@/server/domains/policy/workflow";
import {
  definitionProblems,
  evaluateCondition,
  excludedParties,
  missingRequiredFields,
  parseDefinition,
  route,
  slaDueAt,
  stepBlocker,
  workflowDefinitionSchema,
  type WorkflowDefinition,
} from "@/server/platform/workflow/definition";
import { WORKFLOW_RECORD_TYPES } from "@/server/platform/workflow/registry";

const clone = (d: WorkflowDefinition): WorkflowDefinition => JSON.parse(JSON.stringify(d));
const policyFacts = (overrides: Record<string, string | boolean | null> = {}) => ({
  documentType: "POLICY",
  classification: "INTERNAL",
  approvalAuthority: "RISK_APPROVER",
  firstVersion: true,
  ...overrides,
});
const keys = (r: ReturnType<typeof route>) => (r.ok ? r.stages.map((s) => s.steps.map((x) => x.key)) : r.problems);

describe("workflow definition schema", () => {
  it("accepts the default policy workflow, which the migration installed with this exact hash", () => {
    expect(parseDefinition(DEFAULT_POLICY_WORKFLOW, POLICY_WORKFLOW)).toEqual({ ok: true, definition: DEFAULT_POLICY_WORKFLOW });
    expect(WORKFLOW_RECORD_TYPES.POLICY_VERSION.defaultDefinition).toBe(DEFAULT_POLICY_WORKFLOW);
    // The backfill in 20261209000100_workflow_engine stores this definition for existing organizations.
    expect(contentSha256(DEFAULT_POLICY_WORKFLOW)).toBe("83d432ab9c96bb42dee39cb09d4a739f5d3af5bc5bfaac10887f54bf203648e0");
  });

  it("rejects unknown keys, bad keys, empty stages and too many stages", () => {
    expect(workflowDefinitionSchema.safeParse({ ...DEFAULT_POLICY_WORKFLOW, extra: true }).success).toBe(false);
    const badKey = clone(DEFAULT_POLICY_WORKFLOW);
    badKey.stages[0]!.key = "Review Stage";
    expect(workflowDefinitionSchema.safeParse(badKey).success).toBe(false);
    expect(workflowDefinitionSchema.safeParse({ ...DEFAULT_POLICY_WORKFLOW, stages: [] }).success).toBe(false);
    const many = clone(DEFAULT_POLICY_WORKFLOW);
    many.stages = Array.from({ length: 7 }, (_, i) => ({ ...DEFAULT_POLICY_WORKFLOW.stages[0]!, key: `stage_${i}` }));
    expect(workflowDefinitionSchema.safeParse(many).success).toBe(false);
    const sla = clone(DEFAULT_POLICY_WORKFLOW);
    sla.stages[0]!.slaDays = 0;
    expect(workflowDefinitionSchema.safeParse(sla).success).toBe(false);
  });

  it("reports references the record type does not have", () => {
    const def = clone(DEFAULT_POLICY_WORKFLOW);
    def.stages[0]!.steps[0]!.approvers = { roles: ["SECURITY_ANALYST"] };
    def.stages[1]!.escalateTo = ["READ_ONLY_USER"];
    def.stages[1]!.steps[0]!.approvers = { roleFromFact: "documentType" };
    def.stages[1]!.steps[1]!.when = { all: [{ fact: "colour", in: ["RED"] }, { fact: "documentType", in: ["MEMO"] }, { fact: "firstVersion", in: ["yes"] }, { fact: "documentType", equals: true }] };
    def.requiredFields = { SUBMIT: ["body", "signature"], PUBLISH: ["body"] };
    const problems = definitionProblems(def, POLICY_WORKFLOW).join("\n");
    expect(problems).toMatch(/SECURITY_ANALYST may not approve/);
    expect(problems).toMatch(/READ_ONLY_USER cannot be an escalation target/);
    expect(problems).toMatch(/"documentType" is not a fact that names a role/);
    expect(problems).toMatch(/"colour" is not a fact/);
    expect(problems).toMatch(/"MEMO" is not a value of "documentType"/);
    expect(problems).toMatch(/"firstVersion" is a yes\/no fact/);
    expect(problems).toMatch(/"documentType" is not a yes\/no fact/);
    expect(problems).toMatch(/"signature" is not a field that can be required/);
    expect(problems).toMatch(/"PUBLISH" is not a state/);
  });

  it("requires a step without a condition, unique keys, bounded nesting and the submitter excluded", () => {
    const def = clone(DEFAULT_POLICY_WORKFLOW);
    for (const stage of def.stages) for (const step of stage.steps) step.when = { fact: "firstVersion", equals: true };
    def.stages[1]!.key = "review";
    def.segregation = { exclude: ["OWNER"] };
    const problems = definitionProblems(def, POLICY_WORKFLOW).join("\n");
    expect(problems).toMatch(/At least one step must apply to every submission/);
    expect(problems).toMatch(/stage key is used twice/);
    expect(problems).toMatch(/submitter must always be excluded/);

    const deep = clone(DEFAULT_POLICY_WORKFLOW);
    deep.stages[1]!.steps[1]!.when = { not: { not: { not: { not: { fact: "firstVersion", equals: true } } } } };
    expect(definitionProblems(deep, POLICY_WORKFLOW).join("\n")).toMatch(/nested at most 4 deep/);
  });
});

describe("routing", () => {
  it("routes a policy whose authority is not the CISO through compliance, the authority and the CISO", () => {
    const r = route(DEFAULT_POLICY_WORKFLOW, POLICY_WORKFLOW, policyFacts());
    expect(keys(r)).toEqual([["compliance_review"], ["authority_approval", "ciso_approval"]]);
    if (!r.ok) throw new Error("unrouted");
    expect(r.stages[1]!.steps[0]!.eligibleRoles).toEqual(["RISK_APPROVER"]);
    expect(r.stages.map((s) => s.index)).toEqual([0, 1]);
  });

  it("skips the CISO step for a standard, and for a policy whose authority is the CISO", () => {
    expect(keys(route(DEFAULT_POLICY_WORKFLOW, POLICY_WORKFLOW, policyFacts({ documentType: "STANDARD" })))).toEqual([["compliance_review"], ["authority_approval"]]);
    const ciso = route(DEFAULT_POLICY_WORKFLOW, POLICY_WORKFLOW, policyFacts({ approvalAuthority: "CISO" }));
    expect(keys(ciso)).toEqual([["compliance_review"], ["authority_approval"]]);
    if (ciso.ok) expect(ciso.stages[1]!.steps[0]!.eligibleRoles).toEqual(["CISO"]);
  });

  it("refuses a route whose role fact names no approving role", () => {
    expect(route(DEFAULT_POLICY_WORKFLOW, POLICY_WORKFLOW, policyFacts({ approvalAuthority: null }))).toEqual({
      ok: false,
      problems: ["Approval by the approval authority: Approval authority does not name a role that may approve."],
    });
    expect(route(DEFAULT_POLICY_WORKFLOW, POLICY_WORKFLOW, policyFacts({ approvalAuthority: "READ_ONLY_USER" })).ok).toBe(false);
  });

  it("drops stages whose every step is conditional and false, and refuses a route with no step", () => {
    const def = clone(DEFAULT_POLICY_WORKFLOW);
    def.stages[0]!.steps[0]!.when = { fact: "firstVersion", equals: true };
    expect(keys(route(def, POLICY_WORKFLOW, policyFacts({ firstVersion: false, documentType: "STANDARD" })))).toEqual([["authority_approval"]]);
    const none = clone(def);
    none.stages[1]!.steps = [{ ...none.stages[1]!.steps[1]! }];
    expect(route(none, POLICY_WORKFLOW, policyFacts({ firstVersion: false, documentType: "STANDARD" }))).toEqual({
      ok: false,
      problems: ["The workflow definition routes this submission to no approver."],
    });
  });

  it("evaluates every kind of condition", () => {
    const facts = policyFacts({ classification: "CONFIDENTIAL" });
    expect(evaluateCondition({ fact: "documentType", in: ["POLICY", "STANDARD"] }, facts)).toBe(true);
    expect(evaluateCondition({ fact: "documentType", in: ["STANDARD"] }, facts)).toBe(false);
    expect(evaluateCondition({ fact: "classification", notIn: ["PUBLIC"] }, facts)).toBe(true);
    expect(evaluateCondition({ fact: "firstVersion", equals: true }, facts)).toBe(true);
    expect(evaluateCondition({ fact: "firstVersion", equals: false }, facts)).toBe(false);
    expect(evaluateCondition({ all: [{ fact: "firstVersion", equals: true }, { fact: "documentType", in: ["STANDARD"] }] }, facts)).toBe(false);
    expect(evaluateCondition({ any: [{ fact: "firstVersion", equals: false }, { fact: "documentType", in: ["POLICY"] }] }, facts)).toBe(true);
    expect(evaluateCondition({ not: { fact: "documentType", in: ["POLICY"] } }, facts)).toBe(false);
    // A missing value is in no list, so "in" is false and "notIn" is true.
    expect(evaluateCondition({ fact: "approvalAuthority", in: ["CISO"] }, policyFacts({ approvalAuthority: null }))).toBe(false);
    expect(evaluateCondition({ fact: "approvalAuthority", notIn: ["CISO"] }, policyFacts({ approvalAuthority: null }))).toBe(true);
  });
});

describe("required fields, segregation of duties and step decisions", () => {
  it("lists required fields missing on entering a state", () => {
    expect(missingRequiredFields(DEFAULT_POLICY_WORKFLOW, "SUBMIT", { body: true, effectiveDate: true })).toEqual(["reviewDate", "approvalAuthority", "audience"]);
    expect(missingRequiredFields(DEFAULT_POLICY_WORKFLOW, "UNKNOWN", {})).toEqual([]);
  });

  it("always excludes the submitter, plus the parties the definition names, de-duplicated", () => {
    expect(excludedParties(DEFAULT_POLICY_WORKFLOW, { SUBMITTER: "s", AUTHOR: ["a", "s", "b"], OWNER: "o" })).toEqual(["a", "b", "o", "s"]);
    const ownerOnly = { ...DEFAULT_POLICY_WORKFLOW, segregation: { exclude: ["OWNER" as const] } };
    expect(excludedParties(ownerOnly, { SUBMITTER: "s", AUTHOR: "a", OWNER: "o" })).toEqual(["o", "s"]);
  });

  it("explains why a person may not decide a step", () => {
    const step = { status: "PENDING", eligibleRoles: ["RISK_APPROVER", "CISO"] as const };
    const run = { status: "IN_PROGRESS", excludedPartyIds: ["owner", "submitter"], deciderIds: ["reviewer"] };
    expect(stepBlocker({ userId: "helen", roles: ["RISK_APPROVER"] }, step, run)).toBeNull();
    expect(stepBlocker({ userId: "owner", roles: ["CISO"] }, step, run)).toMatch(/submitted, wrote or own/);
    expect(stepBlocker({ userId: "submitter", roles: ["RISK_APPROVER"] }, step, run)).toMatch(/submitted, wrote or own/);
    expect(stepBlocker({ userId: "reviewer", roles: ["CISO"] }, step, run)).toMatch(/already decided another step/);
    expect(stepBlocker({ userId: "x", roles: ["EXECUTIVE"] }, step, run)).toBe("This step needs Risk Approver or CISO.");
    expect(stepBlocker({ userId: "helen", roles: ["RISK_APPROVER"] }, { ...step, status: "WAITING" }, run)).toMatch(/not awaiting a decision/);
    expect(stepBlocker({ userId: "helen", roles: ["RISK_APPROVER"] }, step, { ...run, status: "WITHDRAWN" })).toMatch(/no longer in progress/);
  });

  it("computes the SLA due time in whole days, or none", () => {
    const at = new Date("2026-12-01T10:00:00Z");
    expect(slaDueAt(at, 10)?.toISOString()).toBe("2026-12-11T10:00:00.000Z");
    expect(slaDueAt(at, null)).toBeNull();
  });
});
