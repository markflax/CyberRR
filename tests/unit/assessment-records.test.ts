import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { AssessmentRecordStatus, RoleKey } from "@/generated/prisma/enums";
import {
  ANSWERABLE_STATUSES,
  APPROVED_STATUSES,
  EDITABLE_STATUSES,
  IN_REVIEW_STATUSES,
  LIFECYCLE,
  answererOf,
  displayStatus,
  nextStatus,
  submissionIssues,
  transitionsFrom,
  type SubmissionSource,
} from "@/lib/assessment-records";
import type { AnswerValue } from "@/lib/template-logic";
import { can, type RequestContext } from "@/server/authz/authorize";
import { PERMISSIONS, grantScope } from "@/server/authz/permissions";
import { contentSha256 } from "@/server/canonical";
import { answersOf, assessmentContent, questionByKey, questionsOf, readContent, type ContentSource } from "@/server/domains/assessmentrecord/rules";
import { ASSESSMENT_APPROVER_ROLES, ASSESSMENT_SUBMIT_FIELDS, ASSESSMENT_WORKFLOW, DEFAULT_ASSESSMENT_WORKFLOW } from "@/server/domains/assessmentrecord/workflow";
import { starterByKey, starterDraft } from "@/server/domains/assessmenttemplate/starters";
import { templateContent } from "@/server/domains/assessmenttemplate/rules";
import { definitionProblems } from "@/server/platform/workflow/definition";
import { WORKFLOW_RECORD_TYPES } from "@/server/platform/workflow/registry";

const ALL_ROLES = Object.values(RoleKey);
const STATUSES = Object.values(AssessmentRecordStatus);
const ctx = (roles: RoleKey[]): RequestContext => ({ userId: "me", organizationId: "org-a", roles, scope: null, name: "Test", email: "t@example.test", correlationId: "c" });
const holders = (p: (typeof PERMISSIONS)[number]) => ALL_ROLES.filter((r) => can(ctx([r]), p)).sort();

const starter = starterByKey("enterprise-cybersecurity");
if (!starter) throw new Error("enterprise starter missing");
const CONTENT = templateContent({ templateNumber: "TPL-2026-0001", name: starter.name, assessmentType: starter.assessmentType }, 1, starterDraft(starter));
const QUESTIONS = questionsOf(CONTENT);

describe("assessment lifecycle", () => {
  /** The moves the database trigger allows, as written in the migration. */
  const TRIGGER: Record<AssessmentRecordStatus, AssessmentRecordStatus[]> = {
    DRAFT: ["ASSIGNED", "CANCELLED"],
    ASSIGNED: ["IN_PROGRESS", "CANCELLED"],
    IN_PROGRESS: ["SUBMITTED", "CANCELLED"],
    SUBMITTED: ["UNDER_REVIEW", "IN_PROGRESS"],
    UNDER_REVIEW: ["APPROVED", "IN_PROGRESS"],
    APPROVED: ["REMEDIATION_REQUIRED", "CLOSED"],
    REMEDIATION_REQUIRED: ["CLOSED"],
    CLOSED: [],
    CANCELLED: [],
  };

  it("allows exactly the moves of the lifecycle table, from every status", () => {
    for (const s of STATUSES) expect(transitionsFrom(s).sort(), s).toEqual([...TRIGGER[s]].sort());
  });

  it("matches the transition check in the assessments migration", () => {
    const sql = readFileSync(join(process.cwd(), "prisma/migrations/20261218000100_assessments/migration.sql"), "utf8");
    const found: Record<string, string[]> = {};
    for (const m of sql.matchAll(/OLD\."status" = '([A-Z_]+)' AND NEW\."status" (?:IN \(([^)]*)\)|= '([A-Z_]+)')/g)) {
      const [, from, list, single] = m;
      if (!from) continue;
      found[from] = list ? [...list.matchAll(/'([A-Z_]+)'/g)].map((x) => x[1] ?? "") : [single ?? ""];
    }
    for (const s of STATUSES) expect((found[s] ?? []).sort(), s).toEqual([...TRIGGER[s]].sort());
  });

  it("refuses moves from the wrong status", () => {
    expect(nextStatus("DRAFT", "launch")).toBe("ASSIGNED");
    expect(nextStatus("ASSIGNED", "launch")).toBeNull();
    expect(nextStatus("IN_PROGRESS", "approve")).toBeNull();
    expect(nextStatus("SUBMITTED", "approve")).toBeNull();
    expect(nextStatus("UNDER_REVIEW", "approve")).toBe("APPROVED");
    expect(nextStatus("SUBMITTED", "return")).toBe("IN_PROGRESS");
    expect(nextStatus("APPROVED", "cancel")).toBeNull();
    expect(nextStatus("CLOSED", "close")).toBeNull();
    for (const move of Object.keys(LIFECYCLE) as (keyof typeof LIFECYCLE)[]) expect(nextStatus("CANCELLED", move), move).toBeNull();
  });

  it("keeps the status groups apart: answers only while open, approval only after review", () => {
    expect([...ANSWERABLE_STATUSES].every((s) => EDITABLE_STATUSES.includes(s))).toBe(true);
    expect(IN_REVIEW_STATUSES.some((s) => EDITABLE_STATUSES.includes(s))).toBe(false);
    expect(APPROVED_STATUSES.some((s) => EDITABLE_STATUSES.includes(s) || IN_REVIEW_STATUSES.includes(s))).toBe(false);
  });

  it("shows a closed assessment as reassessment due from its reassessment date, without storing it", () => {
    const today = new Date("2026-12-03T10:00:00Z");
    expect(displayStatus({ status: "CLOSED", reassessmentDueOn: new Date("2026-12-03T00:00:00Z") }, today)).toBe("REASSESSMENT_DUE");
    expect(displayStatus({ status: "CLOSED", reassessmentDueOn: new Date("2026-12-04T00:00:00Z") }, today)).toBe("CLOSED");
    expect(displayStatus({ status: "CLOSED", reassessmentDueOn: null }, today)).toBe("CLOSED");
    expect(displayStatus({ status: "APPROVED", reassessmentDueOn: new Date("2026-01-01T00:00:00Z") }, today)).toBe("APPROVED");
  });
});

describe("who answers a question", () => {
  const q = { key: "Q5", sectionKey: "S2" };
  it("is the question's assignee, else the section's, else the lead assessor", () => {
    expect(answererOf(q, [], "lead")).toEqual({ userId: "lead", via: "lead" });
    expect(answererOf(q, [{ sectionKey: "S2", questionKey: null, assigneeId: "priya" }], "lead")).toEqual({ userId: "priya", via: "section" });
    expect(
      answererOf(q, [{ sectionKey: "S2", questionKey: null, assigneeId: "priya" }, { sectionKey: null, questionKey: "Q5", assigneeId: "sam" }], "lead"),
    ).toEqual({ userId: "sam", via: "question" });
    expect(answererOf(q, [{ sectionKey: "S1", questionKey: null, assigneeId: "priya" }], "lead")).toEqual({ userId: "lead", via: "lead" });
  });
  it("is no one when there is no lead assessor and no assignment", () => {
    expect(answererOf(q, [], null)).toEqual({ userId: null, via: "lead" });
  });
});

describe("submission rules", () => {
  const complete: Record<string, AnswerValue> = { Q1: true, Q3: "partial", Q5: 86, Q6: true, Q8: "annual" };
  const source = (over: Partial<SubmissionSource> = {}): SubmissionSource => ({
    questions: QUESTIONS,
    answers: complete,
    linkedEvidenceIds: new Set(["ev-1"]),
    openEvidenceRequests: 0,
    fields: { executiveSummary: "A summary long enough to pass the rule.", assumptions: null, startDate: null },
    requiredFields: ["executiveSummary"],
    ...over,
  });
  const paths = (s: SubmissionSource) => submissionIssues(s).map((i) => i.path);

  it("accepts a complete assessment", () => {
    expect(submissionIssues(source())).toEqual([]);
  });

  it("requires every visible mandatory question, and ignores questions not asked", () => {
    const { Q5: _q5, ...rest } = complete;
    expect(paths(source({ answers: rest }))).toEqual(["questions.Q5"]);
    // Q2 is asked only when Q1 is "No"; it is then mandatory.
    expect(paths(source({ answers: { ...complete, Q1: false } }))).toEqual(["questions.Q2"]);
    expect(paths(source({ answers: { ...complete, Q1: false, Q2: "The COO reports twice a year." } }))).toEqual([]);
  });

  it("refuses an answer the template does not accept", () => {
    expect(paths(source({ answers: { ...complete, Q3: "not-an-option" } }))).toEqual(["questions.Q3"]);
    expect(paths(source({ answers: { ...complete, Q5: 140 } }))).toEqual(["questions.Q5"]);
  });

  it("refuses an attachment to a document no longer linked to the assessment", () => {
    expect(paths(source({ answers: { ...complete, Q4: ["ev-1"] } }))).toEqual([]);
    expect(paths(source({ answers: { ...complete, Q4: ["ev-gone"] } }))).toEqual(["questions.Q4"]);
  });

  it("refuses while evidence requests are open", () => {
    expect(submissionIssues(source({ openEvidenceRequests: 2 }))).toEqual([{ path: "evidenceRequests", message: "Answer or cancel the 2 open evidence requests." }]);
  });

  it("requires the fields the workflow definition names", () => {
    expect(paths(source({ fields: { executiveSummary: "too short", assumptions: null, startDate: null } }))).toEqual(["executiveSummary"]);
    expect(paths(source({ requiredFields: [], fields: { executiveSummary: null, assumptions: null, startDate: null } }))).toEqual([]);
    expect(paths(source({ requiredFields: ["assumptions", "startDate"], fields: { executiveSummary: null, assumptions: "short", startDate: null } }))).toEqual(["assumptions", "startDate"]);
  });

  it("names only fields the assessment descriptor allows a definition to require", () => {
    expect(ASSESSMENT_WORKFLOW.states.SUBMIT?.fields).toEqual(ASSESSMENT_SUBMIT_FIELDS);
    expect(DEFAULT_ASSESSMENT_WORKFLOW.requiredFields.SUBMIT?.every((f) => (ASSESSMENT_SUBMIT_FIELDS as readonly string[]).includes(f))).toBe(true);
  });
});

describe("assessment content", () => {
  const source = (answers: Record<string, AnswerValue | null>): ContentSource => ({
    assessment: {
      assessmentNumber: "ASM-2026-0001",
      title: "Annual assessment",
      assessmentType: "ENTERPRISE_CYBERSECURITY",
      scope: "The whole organization.",
      assumptions: null,
      executiveSummary: "A summary long enough to pass the rule.",
      classification: "INTERNAL",
      crownJewel: false,
      businessUnit: null,
      legalEntity: null,
      region: null,
      owner: { id: "owner", name: "Owner" },
      assessor: { id: "lead", name: "Lead" },
      reviewers: [],
      assets: [],
      processes: [],
      frameworks: [],
      startDate: null,
      dueDate: null,
      reassessmentDueOn: null,
    },
    template: { templateNumber: "TPL-2026-0001", name: starter.name, version: 1, contentSha256: "a".repeat(64), content: CONTENT },
    scoringModelVersion: 1,
    responses: Object.entries(answers).map(([questionKey, value]) => ({ questionKey, value, note: null, answeredBy: { id: "lead", name: "Lead" } })),
    evidence: [{ id: "ev-1", evidenceNumber: "EVD-2026-0007", title: "Board paper", role: "RESPONSE_EVIDENCE" }],
    evidenceRequests: [],
  });

  it("records every question in template order, with what was asked, the answer and its score", () => {
    const c = assessmentContent(source({ Q1: true, Q3: "partial", Q5: 86, Q6: false, Q7: "Weekdays only.", Q8: "never", Q4: ["ev-1"] }));
    expect(c.sections.flatMap((s) => s.questions.map((q) => q.key))).toEqual(QUESTIONS.map((q) => q.key));
    const byKey = new Map(c.sections.flatMap((s) => s.questions).map((q) => [q.key, q]));
    expect(byKey.get("Q2")?.visible).toBe(false);
    expect(byKey.get("Q7")?.visible).toBe(true);
    expect(byKey.get("Q9")?.visible).toBe(false);
    expect(byKey.get("Q4")?.answer).toEqual(["EVD-2026-0007"]);
    expect(byKey.get("Q1")?.score).toBe(100);
    expect([byKey.get("Q3")?.answerLabel, byKey.get("Q8")?.answerLabel, byKey.get("Q1")?.answerLabel, byKey.get("Q9")?.answerLabel]).toEqual(["Partly in place", "Never or not known", null, null]);
    expect(c.methodology).toMatchObject({ scoringModelVersion: 1, template: { templateNumber: "TPL-2026-0001", version: 1 } });
    expect(c.potentialFindings.map((f) => f.key)).toEqual(["F1"]);
  });

  it("explains the score with its inputs and rule, and leaves an unscored assessment unscored", () => {
    const scored = assessmentContent(source({ Q1: true, Q3: "partial", Q5: 86, Q6: true, Q8: "annual" }));
    expect(scored.evaluation.score.value).not.toBeNull();
    expect(scored.evaluation.score.contributions.length).toBeGreaterThan(0);
    expect(scored.methodology.scoringRule).toBe(scored.evaluation.score.rule);
    expect(assessmentContent(source({})).evaluation.score.value).toBeNull();
  });

  it("hashes equal content equally, so an unchanged resubmission keeps its hash", () => {
    const a = assessmentContent(source({ Q1: true, Q3: "partial" }));
    const b = assessmentContent(source({ Q3: "partial", Q1: true }));
    expect(contentSha256(a)).toBe(contentSha256(b));
    expect(contentSha256(assessmentContent(source({ Q1: false })))).not.toBe(contentSha256(a));
    expect(JSON.stringify(a)).not.toMatch(/\d{4}-\d{2}-\d{2}T/);
  });

  it("reads back what it wrote, and nothing else", () => {
    const c = assessmentContent(source({ Q1: true }));
    expect(readContent(JSON.parse(JSON.stringify(c)))).toEqual(c);
    expect(readContent({ format: "something-else" })).toBeNull();
    expect(readContent(null)).toBeNull();
  });

  it("finds questions with their section", () => {
    expect(questionByKey(CONTENT, "Q5")?.sectionKey).toBe("S2");
    expect(questionByKey(CONTENT, "Q99")).toBeNull();
    expect(answersOf([{ questionKey: "Q1", value: true }])).toEqual({ Q1: true });
  });
});

describe("assessment permissions and workflow", () => {
  it("adds five permissions, 84 in total then and 85 since G16 added finding triage", () => {
    expect(PERMISSIONS.filter((p) => p.startsWith("assessment.")).sort()).toEqual(["assessment.approve", "assessment.export", "assessment.manage", "assessment.respond", "assessment.view"]);
    expect(PERMISSIONS).toHaveLength(85);
  });

  it("routes approval only to roles holding assessment.approve", () => {
    expect(holders("assessment.approve")).toEqual([...ASSESSMENT_APPROVER_ROLES].sort());
  });

  it("lets assessments be answered only by named people, never by role alone", () => {
    for (const r of ALL_ROLES) {
      const scope = grantScope([r], "assessment.respond");
      expect(scope === null || scope === "party", r).toBe(true);
    }
    expect(grantScope(["RISK_ASSESSOR"], "assessment.manage")).toBe("party");
    expect(holders("assessment.manage")).toEqual(["CISO", "COMPLIANCE_MANAGER", "CYBER_RISK_MANAGER", "RISK_ASSESSOR"]);
    expect(holders("assessment.view")).toEqual(holders("risk.view"));
  });

  it("gives external roles nothing", () => {
    for (const r of ["EXTERNAL_AUDITOR", "VENDOR_RESPONDENT"] as RoleKey[]) for (const p of PERMISSIONS.filter((x) => x.startsWith("assessment."))) expect(can(ctx([r]), p), `${r} ${p}`).toBe(false);
  });

  it("installs a valid default workflow with this exact hash", () => {
    expect(definitionProblems(DEFAULT_ASSESSMENT_WORKFLOW, ASSESSMENT_WORKFLOW)).toEqual([]);
    expect(WORKFLOW_RECORD_TYPES.ASSESSMENT.defaultDefinition).toBe(DEFAULT_ASSESSMENT_WORKFLOW);
    const hash = "8dca551aab04f0bb2a6807346efb088bc81fb4616855bc764004039302cfd2e0";
    expect(contentSha256(DEFAULT_ASSESSMENT_WORKFLOW)).toBe(hash);
    const backfill = readFileSync(join(process.cwd(), "prisma/migrations/20261218000100_assessments/migration.sql"), "utf8");
    expect(backfill).toContain(hash);
  });

  it("excludes the submitter, everyone who answered and the owner, and sends crown jewels to the CISO alone", () => {
    expect(DEFAULT_ASSESSMENT_WORKFLOW.segregation.exclude).toEqual(["SUBMITTER", "AUTHOR", "OWNER"]);
    const approval = DEFAULT_ASSESSMENT_WORKFLOW.stages.find((s) => s.key === "approval");
    expect(approval?.steps.find((s) => s.key === "crown_jewel_approval")?.approvers).toEqual({ roles: ["CISO"] });
  });

  it("refuses a definition routing to a role without assessment.approve", () => {
    const def = structuredClone(DEFAULT_ASSESSMENT_WORKFLOW);
    const step = def.stages[0]?.steps[0];
    if (!step) throw new Error("no step");
    step.approvers = { roles: ["RISK_ASSESSOR"] };
    expect(definitionProblems(def, ASSESSMENT_WORKFLOW).length).toBeGreaterThan(0);
  });
});
