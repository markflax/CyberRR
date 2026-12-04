import { describe, expect, it } from "vitest";
import { RoleKey } from "@/generated/prisma/enums";
import { NAVIGATION } from "@/lib/navigation";
import { can, type RequestContext } from "@/server/authz/authorize";
import type { PERMISSIONS } from "@/server/authz/permissions";
import { contentSha256 } from "@/server/canonical";
import {
  evaluateCondition,
  evaluateFindingRules,
  evaluateScoringRules,
  findVisibilityCycle,
  templateContentSha256,
  templateSubmissionIssues,
  visibleQuestionKeys,
  type TemplateCondition,
  type VisibilityRule,
} from "@/server/domains/template/rules";
import { DEFAULT_TEMPLATE_WORKFLOW, TEMPLATE_APPROVER_ROLES } from "@/server/domains/template/workflow";
import { definitionProblems } from "@/server/platform/workflow/definition";
import { WORKFLOW_RECORD_TYPES } from "@/server/platform/workflow/registry";

const ALL_ROLES = Object.values(RoleKey);
const ctx = (roles: RoleKey[]): RequestContext => ({ userId: "me", organizationId: "org-a", roles, scope: null, name: "Test", email: "t@example.test", correlationId: "c" });
const holders = (p: (typeof PERMISSIONS)[number]) => ALL_ROLES.filter((r) => can(ctx([r]), p)).sort();

describe("Assessment template permissions", () => {
  it("keeps external roles out and grants manage to assessors", () => {
    expect(holders("template.view")).not.toContain(RoleKey.EXTERNAL_AUDITOR);
    expect(holders("template.manage")).toEqual(expect.arrayContaining([RoleKey.CYBER_RISK_MANAGER, RoleKey.RISK_ASSESSOR]));
    expect(holders("template.approve")).toEqual(TEMPLATE_APPROVER_ROLES);
  });
});

describe("condition evaluation", () => {
  it("evaluates and and or", () => {
    const c: TemplateCondition = { op: "and", conditions: [{ op: "eq", questionKey: "a", value: true }, { op: "eq", questionKey: "b", value: "yes" }] };
    expect(evaluateCondition(c, { a: true, b: "yes" })).toBe(true);
    expect(evaluateCondition(c, { a: false, b: "yes" })).toBe(false);
  });

  it("detects visibility dependency cycles", () => {
    const rules: VisibilityRule[] = [
      { targetQuestionKey: "b", condition: { op: "answered", questionKey: "a" } },
      { targetQuestionKey: "a", condition: { op: "answered", questionKey: "b" } },
    ];
    expect(findVisibilityCycle(rules, ["a", "b"])).not.toBeNull();
  });

  it("scores matching rules", () => {
    const score = evaluateScoringRules([{ condition: { op: "eq", questionKey: "x", value: true }, scoreDelta: 5 }], { x: true });
    expect(score).toBe(5);
  });

  it("previews visible questions with follow-ups", () => {
    const visible = visibleQuestionKeys({
      questionKeys: ["a", "b"],
      visibilityRules: [],
      followUpRules: [{ followUpQuestionKey: "b", condition: { op: "eq", questionKey: "a", value: false } }],
      answers: { a: false },
    });
    expect(visible.has("a")).toBe(true);
    expect(visible.has("b")).toBe(true);
  });
});

describe("workflow definition", () => {
  it("matches the seeded default definition hash", () => {
    const sha = "6905442ce2e2391189ea2543027f6b8f734f66e71cb3632aa8eedb103956e6fa";
    expect(contentSha256(DEFAULT_TEMPLATE_WORKFLOW)).toBe(sha);
    expect(definitionProblems(DEFAULT_TEMPLATE_WORKFLOW, WORKFLOW_RECORD_TYPES.ASSESSMENT_TEMPLATE.descriptor)).toHaveLength(0);
    expect(templateSubmissionIssues(DEFAULT_TEMPLATE_WORKFLOW, { description: "long enough", sections: [{ title: "Scope", questions: [{ questionKey: "q", prompt: "Prompt?", isMandatory: true }] }], unchangedSinceVersion: null })).toHaveLength(0);
  });
});

describe("navigation", () => {
  it("enables Templates and Builder under Automated Risk Assessments", () => {
    const blade = NAVIGATION.find((g) => g.label === "Automated Risk Assessments");
    expect(blade?.items[0]).toBeDefined();
    const children = blade?.items[0]?.children ?? [];
    expect(children.find((c) => c.href === "/assessments/templates")?.enabled).toBe(true);
    expect(children.find((c) => c.href === "/assessments/builder")?.enabled).toBe(true);
    expect(children.find((c) => c.href === "/assessments/all")?.enabled).toBe(true);
    expect(children.find((c) => c.href === "/assessments/findings")?.enabled).toBe(true);
  });
});

describe("finding rules evaluation", () => {
  it("fires matching rules and skips hidden questions", () => {
    const rules = [{ name: "no-mfa", condition: { op: "eq", questionKey: "mfa", value: false } as TemplateCondition, findingTitle: "MFA gap", findingText: "MFA is not enforced." }];
    const visible = new Set(["mfa"]);
    const matched = evaluateFindingRules(rules, { answers: { mfa: false }, visibleQuestionKeys: visible });
    expect(matched).toHaveLength(1);
    expect(matched[0]?.questionKey).toBe("mfa");
    expect(evaluateFindingRules(rules, { answers: { mfa: true }, visibleQuestionKeys: visible })).toHaveLength(0);
    expect(evaluateFindingRules(rules, { answers: { mfa: false }, visibleQuestionKeys: new Set() })).toHaveLength(0);
  });
});

describe("template content", () => {
  it("hashes canonically", () => {
    const content = {
      format: "cyberrr-assessment-template" as const,
      formatVersion: 1 as const,
      templateNumber: "TPL-2026-0001",
      name: "Test",
      description: "Desc",
      assessmentType: "ENTERPRISE_CYBER",
      isStarter: false,
      sections: [],
      scoringRules: [],
      findingRules: [],
      controlMappings: [],
    };
    expect(templateContentSha256(content)).toMatch(/^[0-9a-f]{64}$/);
  });
});