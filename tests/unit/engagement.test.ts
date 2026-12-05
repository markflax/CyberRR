import { describe, expect, it } from "vitest";
import { RoleKey } from "@/generated/prisma/enums";
import { NAVIGATION } from "@/lib/navigation";
import { can, type RequestContext } from "@/server/authz/authorize";
import type { PERMISSIONS } from "@/server/authz/permissions";
import { contentSha256 } from "@/server/canonical";
import {
  assigneeCanEditQuestion,
  ENGAGEMENT_TRANSITIONS,
  engagementSubmissionIssues,
  reviewerBlocker,
  transitionAllowed,
} from "@/server/domains/engagement/rules";
import { buildTemplateContent } from "@/server/domains/template/rules";
import { DEFAULT_ENGAGEMENT_WORKFLOW, ENGAGEMENT_APPROVER_ROLES } from "@/server/domains/engagement/workflow";
import { definitionProblems } from "@/server/platform/workflow/definition";
import { WORKFLOW_RECORD_TYPES } from "@/server/platform/workflow/registry";
import { WORKFLOW_PARTIES } from "@/server/platform/workflow/definition";

const ALL_ROLES = Object.values(RoleKey);
const ctx = (roles: RoleKey[]): RequestContext => ({ userId: "me", organizationId: "org-a", roles, scope: null, name: "Test", email: "t@example.test", correlationId: "c" });
const holders = (p: (typeof PERMISSIONS)[number]) => ALL_ROLES.filter((r) => can(ctx([r]), p)).sort();

describe("engagement permissions", () => {
  it("grants assessors manage and respond", () => {
    expect(holders("engagement.view")).not.toContain(RoleKey.EXTERNAL_AUDITOR);
    expect(holders("engagement.manage")).toEqual(expect.arrayContaining([RoleKey.RISK_ASSESSOR, RoleKey.CYBER_RISK_MANAGER]));
    expect(holders("engagement.approve")).toEqual(ENGAGEMENT_APPROVER_ROLES);
  });
});

describe("lifecycle", () => {
  it("allows draft to in progress and review", () => {
    expect(transitionAllowed("DRAFT", "IN_PROGRESS")).toBe(true);
    expect(transitionAllowed("IN_PROGRESS", "SUBMITTED")).toBe(true);
    expect(transitionAllowed("SUBMITTED", "UNDER_REVIEW")).toBe(true);
    expect(transitionAllowed("UNDER_REVIEW", "APPROVED")).toBe(true);
    expect(ENGAGEMENT_TRANSITIONS.APPROVED).toContain("CLOSED");
  });

  it("blocks assessor as reviewer", () => {
    expect(reviewerBlocker("a1", ["a1"])).toContain("assessor");
    expect(reviewerBlocker("a1", ["b2"])).toBeNull();
  });

  it("scopes assignee edit rights", () => {
    const map = new Map([["sec", ["q1", "q2"]]]);
    expect(assigneeCanEditQuestion("u1", "q1", map, [{ assigneeId: "u1", sectionKey: "sec", questionKey: null }])).toBe(true);
    expect(assigneeCanEditQuestion("u2", "q1", map, [{ assigneeId: "u2", sectionKey: null, questionKey: null }])).toBe(true);
    expect(assigneeCanEditQuestion("u3", "q1", map, [])).toBe(false);
  });
});

describe("workflow definition", () => {
  it("includes ASSESSOR as a workflow party", () => {
    expect(WORKFLOW_PARTIES).toContain("ASSESSOR");
  });

  it("matches the seeded default definition hash", () => {
    const sha = "c3267a710e01097d99f655d401a9d42f4bf435d133dfc9db377b81cbef38a617";
    expect(contentSha256(DEFAULT_ENGAGEMENT_WORKFLOW)).toBe(sha);
    expect(definitionProblems(DEFAULT_ENGAGEMENT_WORKFLOW, WORKFLOW_RECORD_TYPES.ENGAGEMENT_ASSESSMENT.descriptor)).toHaveLength(0);
    expect(
      engagementSubmissionIssues(DEFAULT_ENGAGEMENT_WORKFLOW, {
        scopeStatement: "Ten chars.",
        executiveSummary: "Ten chars.",
        template: buildTemplateContent({
          templateNumber: "TPL-2026-0001",
          name: "n",
          description: "description",
          assessmentType: "IAM",
          isStarter: false,
          sections: [{ title: "S", description: "", sortOrder: 1, questions: [{ questionKey: "q", prompt: "Q?", questionType: "YES_NO", isMandatory: true, weight: null, config: {} }] }],
          scoringRules: [],
          findingRules: [],
          controlMappings: [],
        }),
        visibilityRules: [],
        followUpRules: [],
        responses: { q: true },
      }),
    ).toHaveLength(0);
  });
});

describe("navigation", () => {
  it("enables assessment registers", () => {
    const assessments = NAVIGATION.find((g) => g.label === "Assessments");
    const children = assessments?.items.find((i) => i.label === "Assessments")?.children ?? [];
    expect(children.find((c) => c.href === "/assessments/all")?.enabled).toBe(true);
    expect(children.find((c) => c.href === "/assessments/history")?.enabled).toBe(true);
    const compliance = NAVIGATION.find((g) => g.label === "Compliance");
    expect(compliance?.items.find((i) => i.label === "Controls")?.children?.find((c) => c.href === "/controls/assessments")?.enabled).toBe(true);
  });
});