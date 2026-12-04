import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { FindingStatus, RoleKey } from "@/generated/prisma/enums";
import { matchingFindingRules, type AnswerValue, type Condition } from "@/lib/template-logic";
import { can, type RequestContext } from "@/server/authz/authorize";
import { assessmentContent, type ContentSource } from "@/server/domains/assessmentrecord/rules";
import { templateContent, type TemplateContent, type TemplateContentQuestion } from "@/server/domains/assessmenttemplate/rules";
import { starterByKey, starterDraft } from "@/server/domains/assessmenttemplate/starters";
import { findingProposals, generatedDescription, readCitation, snapshotAnswers, type SubmissionRef } from "@/server/domains/finding/evaluate";
import {
  ACTIVE_FINDING_STATUSES,
  FINDING_TRANSITIONS,
  findingCloseBlocker,
  findingTransitionAllowed,
  mergeTargetBlocker,
  statusAfterActionAdded,
  triageBlocker,
  untriagedBlocker,
} from "@/server/domains/finding/rules";

const ALL_ROLES = Object.values(RoleKey);
const ctx = (roles: RoleKey[]): RequestContext => ({ userId: "me", organizationId: "org-a", roles, scope: null, name: "Test", email: "t@example.test", correlationId: "c" });

const question = (key: string, type: TemplateContentQuestion["type"], prompt: string, extra: Partial<TemplateContentQuestion> = {}): TemplateContentQuestion => ({
  key,
  type,
  prompt,
  helpText: null,
  mandatory: false,
  weight: 0,
  options: [],
  minValue: null,
  maxValue: null,
  evidenceDescription: null,
  followUpOf: null,
  showWhen: null,
  requireWhen: null,
  scoring: null,
  controls: [],
  findingRules: [],
  ...extra,
});
const rule = (key: string, condition: Condition, severity: "LOW" | "MODERATE" | "HIGH" | "CRITICAL", title: string) => ({ key, condition, severity, title, recommendation: `Do something about ${key}.` });

/** A small template: a yes/no with a follow-up, a percentage with two thresholds, and a choice read with the percentage. */
const TEMPLATE: TemplateContent = {
  format: "cyberrr-template",
  formatVersion: 1,
  scoringRule: "weighted-average-0-100",
  template: { templateNumber: "TPL-2026-0009", name: "Rule test", assessmentType: "ENTERPRISE_CYBERSECURITY" },
  version: 2,
  introduction: null,
  sections: [
    {
      key: "S1",
      title: "Response",
      description: null,
      questions: [
        question("Q1", "YES_NO", "Is there an incident response plan?", { findingRules: [rule("F1", { question: "Q1", op: "is", value: false }, "HIGH", "No incident response plan")] }),
        question("Q3", "FREE_TEXT", "Why is there no plan?", { followUpOf: "Q1", showWhen: { question: "Q1", op: "is", value: false }, findingRules: [rule("F4", { question: "Q3", op: "notAnswered" }, "LOW", "No reason given for the missing plan")] }),
      ],
    },
    {
      key: "S2",
      title: "Detection",
      description: null,
      questions: [
        question("Q2", "NUMERIC", "What share of endpoints run monitoring (%)?", {
          minValue: 0,
          maxValue: 100,
          controls: [{ code: "CTL-2026-0001", name: "Endpoint monitoring" }],
          findingRules: [rule("F2", { question: "Q2", op: "lt", value: 80 }, "MODERATE", "Monitoring coverage below 80%"), rule("F3", { question: "Q2", op: "lt", value: 50 }, "CRITICAL", "Monitoring coverage below half")],
        }),
        question("Q4", "SINGLE_CHOICE", "How often is the plan exercised?", {
          options: [
            { value: "never", label: "Never" },
            { value: "annual", label: "Every year" },
          ],
          findingRules: [rule("F5", { all: [{ question: "Q4", op: "is", value: "never" }, { question: "Q2", op: "lt", value: 90 }] }, "HIGH", "Plan never exercised and coverage incomplete")],
        }),
      ],
    },
  ],
} as unknown as TemplateContent;

const source = (content: TemplateContent, answers: Record<string, AnswerValue | null>): ContentSource => ({
  assessment: {
    assessmentNumber: "ASM-2026-0042",
    title: "Rule test assessment",
    assessmentType: "ENTERPRISE_CYBERSECURITY",
    scope: "Everything.",
    assumptions: null,
    executiveSummary: null,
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
  template: { templateNumber: content.template.templateNumber, name: content.template.name, version: content.version, contentSha256: "b".repeat(64), content },
  scoringModelVersion: 1,
  responses: Object.entries(answers).map(([questionKey, value]) => ({ questionKey, value, note: null, answeredBy: { id: "lead", name: "Lead" } })),
  evidence: [],
  evidenceRequests: [],
});

const SUBMISSION: SubmissionRef = { recordVersion: 3, contentSha256: "c".repeat(64), trigger: "SUBMISSION" };
const proposals = (answers: Record<string, AnswerValue | null>, submission = SUBMISSION) => findingProposals(TEMPLATE, assessmentContent(source(TEMPLATE, answers)), submission);
const keys = (answers: Record<string, AnswerValue | null>) => proposals(answers).map((p) => p.ruleKey);

describe("finding rule evaluation", () => {
  it("applies numeric thresholds strictly, each rule on its own", () => {
    expect(keys({ Q1: true, Q2: 85 })).toEqual([]);
    expect(keys({ Q1: true, Q2: 80 })).toEqual([]);
    expect(keys({ Q1: true, Q2: 79 })).toEqual(["F2"]);
    expect(keys({ Q1: true, Q2: 40 })).toEqual(["F2", "F3"]);
  });

  it("does not treat an unanswered number as below a threshold", () => {
    expect(keys({ Q1: true })).toEqual([]);
  });

  it("skips a rule on a follow-up the respondent was not asked", () => {
    expect(keys({ Q1: true, Q2: 95 })).toEqual([]);
    expect(keys({ Q1: false, Q2: 95 })).toEqual(["F1", "F4"]);
    expect(keys({ Q1: false, Q3: "We are writing one this quarter.", Q2: 95 })).toEqual(["F1"]);
  });

  it("ignores a stored answer to a question that is no longer asked", () => {
    expect(keys({ Q1: true, Q3: "", Q2: 95 })).toEqual([]);
  });

  it("evaluates conditions on several questions and cites every answer it read", () => {
    const [p] = proposals({ Q1: true, Q2: 85, Q4: "never" });
    expect(p?.ruleKey).toBe("F5");
    expect(p?.citation.question).toMatchObject({ key: "Q4", prompt: "How often is the plan exercised?", asked: true, answer: "never", shown: "Never", section: "Detection" });
    expect(p?.citation.alsoRead).toEqual([{ key: "Q2", prompt: "What share of endpoints run monitoring (%)?", asked: true, answer: 85, shown: "85" }]);
    expect(p?.citation.rule.condition).toBe('all of (Q4 is "Never"; Q2 is less than 90)');
    expect(keys({ Q1: true, Q2: 95, Q4: "never" })).toEqual([]);
  });

  it("cites the template version, the rule, the question, the answer and the submission", () => {
    const [p] = proposals({ Q1: false, Q3: "No owner.", Q2: 95 });
    expect(p?.citation).toMatchObject({
      assessment: { assessmentNumber: "ASM-2026-0042" },
      template: { templateNumber: "TPL-2026-0009", version: 2, contentSha256: "b".repeat(64) },
      rule: { key: "F1", severity: "HIGH", title: "No incident response plan", recommendation: "Do something about F1." },
      question: { key: "Q1", shown: "No" },
      submission: SUBMISSION,
    });
    expect(p).toMatchObject({ severity: "HIGH", title: "No incident response plan", questionKey: "Q1", recommendation: "Do something about F1." });
    expect(p?.description).toContain("finding rule F1 of TPL-2026-0009 Rule test version 2, when ASM-2026-0042 was submitted (record version 3)");
    expect(p?.description).toContain("Question Q1: Is there an incident response plan?");
    expect(p?.description).toContain("Answer: No");
  });

  it("says when the match was found at approval", () => {
    const [p] = proposals({ Q1: false, Q3: "No owner.", Q2: 95 }, { ...SUBMISSION, trigger: "APPROVAL" });
    expect(p && generatedDescription(p.citation)).toContain("was approved (record version 3)");
  });

  it("carries the controls the template maps to the rule's question", () => {
    expect(proposals({ Q1: true, Q2: 60 }).map((p) => [p.ruleKey, p.controlCodes])).toEqual([["F2", ["CTL-2026-0001"]]]);
  });

  it("evaluates the same way every time for the same snapshot", () => {
    const content = assessmentContent(source(TEMPLATE, { Q1: false, Q2: 40, Q4: "never" }));
    expect(findingProposals(TEMPLATE, content, SUBMISSION)).toEqual(findingProposals(TEMPLATE, content, SUBMISSION));
    expect(snapshotAnswers(content)).toMatchObject({ Q1: false, Q2: 40, Q4: "never", Q3: null });
  });

  it("proposes the starter template's incident response finding for an ad hoc answer only", () => {
    const starter = starterByKey("enterprise-cybersecurity");
    if (!starter) throw new Error("enterprise starter missing");
    const content = templateContent({ templateNumber: "TPL-2026-0001", name: starter.name, assessmentType: starter.assessmentType }, 1, starterDraft(starter));
    const run = (q8: string) => findingProposals(content, assessmentContent(source(content, { Q1: true, Q3: "partial", Q5: 86, Q6: true, Q8: q8 })), SUBMISSION);
    expect(run("adhoc").map((p) => [p.ruleKey, p.severity, p.citation.question.shown])).toEqual([["F1", "HIGH", "Occasionally, when prompted"]]);
    expect(run("annual")).toEqual([]);
  });

  it("reads back a stored citation and refuses anything else", () => {
    const [p] = proposals({ Q1: false, Q3: "x", Q2: 95 });
    expect(readCitation(JSON.parse(JSON.stringify(p?.citation)))?.rule.key).toBe("F1");
    expect(readCitation({ format: "other" })).toBeNull();
    expect(readCitation(null)).toBeNull();
  });

  it("skips a rule attached to a hidden question, but still reads a hidden question as unanswered in another rule", () => {
    const questions = [
      { key: "Q1", type: "YES_NO" as const, prompt: "Plan?", mandatory: false, weight: 0, options: [], min: null, max: null, showWhen: null, requireWhen: null, scoring: null, followUpOf: null },
      { key: "Q3", type: "FREE_TEXT" as const, prompt: "Why?", mandatory: false, weight: 0, options: [], min: null, max: null, showWhen: { question: "Q1", op: "is", value: false } as Condition, requireWhen: null, scoring: null, followUpOf: "Q1" },
    ];
    const notAnswered: Condition = { question: "Q3", op: "notAnswered" };
    expect(matchingFindingRules(questions, [{ key: "F1", condition: notAnswered, question: "Q3" }], { Q1: true }).map((r) => r.key)).toEqual([]);
    expect(matchingFindingRules(questions, [{ key: "F2", condition: notAnswered, question: "Q1" }], { Q1: true }).map((r) => r.key)).toEqual(["F2"]);
    expect(matchingFindingRules(questions, [{ key: "F3", condition: notAnswered }], { Q1: true }).map((r) => r.key)).toEqual(["F3"]);
  });
});

describe("finding triage rules", () => {
  it("lets a proposed finding only be accepted, merged or dismissed, and keeps dismissed and merged final", () => {
    expect([...FINDING_TRANSITIONS.PROPOSED].sort()).toEqual(["DISMISSED", "MERGED", "OPEN"]);
    expect(FINDING_TRANSITIONS.DISMISSED).toEqual([]);
    expect(FINDING_TRANSITIONS.MERGED).toEqual([]);
    for (const s of Object.values(FindingStatus)) {
      if (s !== "PROPOSED") expect(findingTransitionAllowed(s, "PROPOSED"), s).toBe(false);
      if (s !== "PROPOSED") expect(findingTransitionAllowed(s, "DISMISSED") || findingTransitionAllowed(s, "MERGED"), s).toBe(false);
    }
  });

  it("matches the status rules in the finding trigger", () => {
    const sql = readFileSync(join(process.cwd(), "prisma/migrations/20261219000100_finding_rules_runtime/migration.sql"), "utf8");
    expect(sql).toContain(`OLD."status" = 'PROPOSED' AND NEW."status" NOT IN (${[...FINDING_TRANSITIONS.PROPOSED].map((s) => `'${s}'`).join(", ")})`);
    expect(sql).toContain(`OLD."status" IN ('DISMISSED', 'MERGED')`);
  });

  it("counts only accepted, unclosed findings as open", () => {
    expect([...ACTIVE_FINDING_STATUSES]).toEqual(["OPEN", "IN_REMEDIATION"]);
  });

  it("blocks editing, remediation and closure until a proposed finding is accepted", () => {
    for (const s of ["PROPOSED", "DISMISSED", "MERGED"] as const) {
      expect(untriagedBlocker(s), s).not.toBeNull();
      expect(statusAfterActionAdded(s), s).toHaveProperty("blocker");
      expect(findingCloseBlocker(s, []), s).toBe(untriagedBlocker(s));
    }
    for (const s of ["OPEN", "IN_REMEDIATION", "CLOSED"] as const) expect(untriagedBlocker(s), s).toBeNull();
    expect(statusAfterActionAdded("OPEN")).toEqual({ status: "IN_REMEDIATION" });
  });

  it("refuses triage by the assessment's submitter, answerers and owner, and of a finding already triaged", () => {
    expect(triageBlocker({ status: "PROPOSED", triageExcludedIds: ["lead", "owner"] }, "manager")).toBeNull();
    expect(triageBlocker({ status: "PROPOSED", triageExcludedIds: ["lead", "owner"] }, "lead")).toMatch(/someone else triages it/);
    expect(triageBlocker({ status: "OPEN", triageExcludedIds: [] }, "manager")).toMatch(/already been triaged/);
  });

  it("merges only into another open or in-remediation finding", () => {
    expect(mergeTargetBlocker({ id: "a" }, { id: "a", status: "OPEN" })).toMatch(/different finding/);
    expect(mergeTargetBlocker({ id: "a" }, { id: "b", status: "OPEN" })).toBeNull();
    expect(mergeTargetBlocker({ id: "a" }, { id: "b", status: "IN_REMEDIATION" })).toBeNull();
    for (const s of ["CLOSED", "PROPOSED", "DISMISSED", "MERGED"] as const) expect(mergeTargetBlocker({ id: "a" }, { id: "b", status: s }), s).not.toBeNull();
  });

  it("grants finding.triage to the CISO, the cyber risk manager and the compliance manager only", () => {
    expect(ALL_ROLES.filter((r) => can(ctx([r]), "finding.triage")).sort()).toEqual(["CISO", "COMPLIANCE_MANAGER", "CYBER_RISK_MANAGER"]);
    for (const r of ALL_ROLES) if (can(ctx([r]), "finding.triage")) expect(can(ctx([r]), "finding.view"), r).toBe(true);
  });
});
