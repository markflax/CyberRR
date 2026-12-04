import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { RoleKey } from "@/generated/prisma/enums";
import { NAVIGATION, type NavItem } from "@/lib/navigation";
import {
  conditionProblems,
  dependencyCycles,
  dependencyOrder,
  describeCondition,
  evaluateTemplate,
  matchingFindingRules,
  scoringProblems,
  type Condition,
  type LogicQuestion,
} from "@/lib/template-logic";
import { can, type RequestContext } from "@/server/authz/authorize";
import type { PERMISSIONS } from "@/server/authz/permissions";
import { contentSha256 } from "@/server/canonical";
import {
  archiveRefusal,
  canTransition,
  editRefusal,
  followUpCondition,
  logicQuestions,
  moved,
  newVersionRefusal,
  nextKey,
  publicationIssues,
  showsStarterLabel,
  templateContent,
  VERSION_TRANSITIONS,
  type DraftQuestion,
  type DraftVersion,
} from "@/server/domains/assessmenttemplate/rules";
import { conditionSchema, questionKeySchema } from "@/server/domains/assessmenttemplate/schemas";
import { STARTER_KEYS, STARTER_TEMPLATES, starterDraft, starterText } from "@/server/domains/assessmenttemplate/starters";
import { DEFAULT_TEMPLATE_WORKFLOW, TEMPLATE_APPROVER_ROLES, TEMPLATE_WORKFLOW } from "@/server/domains/assessmenttemplate/workflow";
import { definitionProblems } from "@/server/platform/workflow/definition";
import { WORKFLOW_RECORD_TYPES } from "@/server/platform/workflow/registry";

const ALL_ROLES = Object.values(RoleKey);
const EXTERNAL: RoleKey[] = ["EXTERNAL_AUDITOR", "VENDOR_RESPONDENT"];
const ctx = (roles: RoleKey[]): RequestContext => ({ userId: "me", organizationId: "org-a", roles, scope: null, name: "Test", email: "t@example.test", correlationId: "c" });
const holders = (p: (typeof PERMISSIONS)[number]) => ALL_ROLES.filter((r) => can(ctx([r]), p)).sort();

const lq = (key: string, over: Partial<LogicQuestion> = {}): LogicQuestion => ({
  key,
  type: "YES_NO",
  prompt: `Question ${key}`,
  mandatory: false,
  weight: 1,
  options: [],
  min: null,
  max: null,
  showWhen: null,
  requireWhen: null,
  scoring: null,
  followUpOf: null,
  ...over,
});

const dq = (key: string, over: Partial<DraftQuestion> = {}): DraftQuestion => ({
  key,
  sectionKey: "S1",
  position: Number(key.slice(1)),
  type: "YES_NO",
  prompt: `Is control ${key} in place?`,
  helpText: null,
  mandatory: true,
  weight: 1,
  options: [],
  minValue: null,
  maxValue: null,
  evidenceDescription: null,
  followUpOf: null,
  showWhen: null,
  requireWhen: null,
  scoring: { kind: "yesNo", yes: 100, no: 0 },
  controls: [],
  findingRules: [],
  ...over,
});

const draft = (questions: DraftQuestion[]): DraftVersion => ({
  introduction: "Answer for the whole organization.",
  sections: [{ key: "S1", title: "Governance", description: null, position: 1 }],
  questions,
});
const source = (d: DraftVersion, changeSummary: string | null = "First version for the annual cycle.") => ({ draft: d, changeSummary, unchangedSinceVersion: null });

const MATURITY = [
  { value: "none", label: "None" },
  { value: "partial", label: "Partial" },
  { value: "full", label: "Full" },
];

describe("template evaluator: conditions", () => {
  const questions = [
    lq("Q1", { mandatory: true }),
    lq("Q2", { type: "FREE_TEXT", mandatory: true, followUpOf: "Q1", showWhen: { question: "Q1", op: "is", value: false } }),
    lq("Q3", { type: "FREE_TEXT", showWhen: { question: "Q2", op: "answered" } }),
  ];

  it("hides a follow-up until its condition holds, and requires a mandatory question only when it is asked", () => {
    const none = evaluateTemplate(questions, {});
    expect(none.questions.map((q) => [q.key, q.visible])).toEqual([["Q1", true], ["Q2", false], ["Q3", false]]);
    expect(none.missing).toEqual(["Q1"]);
    const no = evaluateTemplate(questions, { Q1: false });
    expect(no.questions[1]).toMatchObject({ visible: true, required: true, missing: true });
    expect(no.missing).toEqual(["Q2"]);
  });

  it("drops the answer to a question that is no longer asked, so nothing depending on it is asked either", () => {
    const yes = evaluateTemplate(questions, { Q1: true, Q2: "An earlier answer", Q3: "Also earlier" });
    expect(yes.questions.map((q) => [q.key, q.visible, q.answered])).toEqual([["Q1", true, true], ["Q2", false, false], ["Q3", false, false]]);
    expect(yes.missing).toEqual([]);
  });

  it("treats a comparison on an unanswered question as false; only 'not answered' holds", () => {
    const qs = [lq("Q1", { type: "NUMERIC" }), lq("Q2", { showWhen: { question: "Q1", op: "lt", value: 5 } }), lq("Q3", { showWhen: { question: "Q1", op: "notAnswered" } }), lq("Q4", { showWhen: { not: { question: "Q1", op: "gte", value: 5 } } })];
    const ev = evaluateTemplate(qs, {});
    expect(ev.questions.map((q) => q.visible)).toEqual([true, false, true, true]);
  });

  it("applies every comparison for its question type", () => {
    const qs = [
      lq("Q1", { type: "MULTIPLE_CHOICE", options: MATURITY }),
      lq("Q2", { type: "PERCENTAGE" }),
      lq("Q3", { type: "DATE" }),
      lq("Q4", { type: "SINGLE_CHOICE", options: MATURITY }),
      lq("Q10", { showWhen: { question: "Q1", op: "includes", value: "partial" } }),
      lq("Q11", { showWhen: { question: "Q1", op: "excludes", value: "full" } }),
      lq("Q12", { showWhen: { question: "Q2", op: "gt", value: 50 } }),
      lq("Q13", { showWhen: { question: "Q2", op: "lte", value: 50 } }),
      lq("Q14", { showWhen: { question: "Q3", op: "before", value: "2026-01-01" } }),
      lq("Q15", { showWhen: { question: "Q3", op: "after", value: "2026-01-01" } }),
      lq("Q16", { showWhen: { question: "Q4", op: "isNot", value: "none" } }),
      lq("Q17", { showWhen: { all: [{ question: "Q2", op: "gte", value: 80 }, { any: [{ question: "Q4", op: "is", value: "full" }, { question: "Q1", op: "includes", value: "full" }] }] } }),
    ];
    const visible = (answers: Parameters<typeof evaluateTemplate>[1]) => evaluateTemplate(qs, answers).questions.filter((q) => q.visible && Number(q.key.slice(1)) >= 10).map((q) => q.key);
    expect(visible({ Q1: ["partial"], Q2: 80, Q3: "2025-06-30", Q4: "full" })).toEqual(["Q10", "Q11", "Q12", "Q14", "Q16", "Q17"]);
    expect(visible({ Q1: ["full"], Q2: 50, Q3: "2026-02-01", Q4: "none" })).toEqual(["Q13", "Q15"]);
  });

  it("requires a question when its 'required when' condition holds", () => {
    const qs = [lq("Q1", { type: "NUMERIC" }), lq("Q2", { type: "FREE_TEXT", requireWhen: { question: "Q1", op: "gt", value: 10 } })];
    expect(evaluateTemplate(qs, { Q1: 5 }).missing).toEqual([]);
    expect(evaluateTemplate(qs, { Q1: 20 }).missing).toEqual(["Q2"]);
    expect(evaluateTemplate(qs, { Q1: 20, Q2: "Explained" }).missing).toEqual([]);
  });

  it("treats an answer that breaks the question's own rules as unanswered", () => {
    const qs = [lq("Q1", { type: "PERCENTAGE", mandatory: true }), lq("Q2", { type: "SINGLE_CHOICE", options: MATURITY, mandatory: true })];
    const ev = evaluateTemplate(qs, { Q1: 140, Q2: "unknown" });
    expect(ev.missing).toEqual(["Q1", "Q2"]);
  });

  it("finds problems in conditions: unknown questions, wrong comparisons, unknown options and wrong value types", () => {
    const shapes = new Map([
      ["Q1", { key: "Q1", type: "YES_NO" as const, options: [] }],
      ["Q2", { key: "Q2", type: "SINGLE_CHOICE" as const, options: MATURITY }],
    ]);
    expect(conditionProblems({ question: "Q9", op: "answered" }, shapes)).toHaveLength(1);
    expect(conditionProblems({ question: "Q1", op: "gt", value: 1 }, shapes)).toHaveLength(1);
    expect(conditionProblems({ question: "Q2", op: "is", value: "other" }, shapes)).toHaveLength(1);
    expect(conditionProblems({ question: "Q1", op: "is", value: "yes" }, shapes)).toHaveLength(1);
    expect(conditionProblems({ all: [{ question: "Q1", op: "is", value: true }, { question: "Q2", op: "is", value: "full" }] }, shapes)).toEqual([]);
  });

  it("describes a condition in words, with question and option labels", () => {
    const c: Condition = { any: [{ question: "Q1", op: "is", value: false }, { question: "Q2", op: "is", value: "none" }] };
    const text = describeCondition(c, (k) => `[${k}]`, (_, v) => v.toUpperCase());
    expect(text).toContain("[Q1]");
    expect(text).toContain("NONE");
  });

  it("limits how deep a condition can nest, and accepts only known shapes and keys", () => {
    const shapes = new Map([["Q1", { key: "Q1", type: "YES_NO" as const, options: [] }]]);
    let deep: Condition = { question: "Q1", op: "answered" };
    for (let i = 0; i < 6; i++) deep = { not: deep };
    expect(conditionProblems(deep, shapes)).toContain("is nested more than 4 levels deep");
    expect(conditionProblems({ not: { question: "Q1", op: "answered" } }, shapes)).toEqual([]);
    expect(conditionSchema.safeParse({ not: { question: "Q1", op: "answered" } }).success).toBe(true);
    expect(conditionSchema.safeParse({ question: "Q1", op: "answered", extra: 1 }).success).toBe(false);
    expect(conditionSchema.safeParse({ all: [] }).success).toBe(false);
    expect(questionKeySchema.safeParse("Q12").success).toBe(true);
    expect(questionKeySchema.safeParse("q1; drop").success).toBe(false);
  });
});

describe("template evaluator: cycles", () => {
  it("finds a cycle among conditions and refuses to order or evaluate it", () => {
    const qs = [lq("Q1", { showWhen: { question: "Q3", op: "answered" } }), lq("Q2"), lq("Q3", { requireWhen: { question: "Q1", op: "is", value: true } })];
    expect(dependencyCycles(qs)).toEqual([["Q1", "Q3", "Q1"]]);
    expect(dependencyOrder(qs)).toBeNull();
    expect(() => evaluateTemplate(qs, {})).toThrow(/cycle/);
  });

  it("finds a question that depends on itself", () => {
    expect(dependencyCycles([lq("Q1", { showWhen: { question: "Q1", op: "answered" } })])).toEqual([["Q1", "Q1"]]);
  });

  it("orders questions so every condition is evaluated after the questions it reads", () => {
    const qs = [lq("Q1", { showWhen: { question: "Q2", op: "is", value: true } }), lq("Q2"), lq("Q3", { showWhen: { question: "Q1", op: "answered" } })];
    expect(dependencyCycles(qs)).toEqual([]);
    const order = dependencyOrder(qs)?.map((q) => q.key) ?? [];
    expect(order.indexOf("Q2")).toBeLessThan(order.indexOf("Q1"));
    expect(order.indexOf("Q1")).toBeLessThan(order.indexOf("Q3"));
  });

  it("blocks publication of a version whose conditions form a cycle", () => {
    const d = draft([dq("Q1", { showWhen: { question: "Q2", op: "is", value: true } }), dq("Q2", { showWhen: { question: "Q1", op: "is", value: true } })]);
    const issues = publicationIssues(DEFAULT_TEMPLATE_WORKFLOW, source(d));
    expect(issues.map((i) => i.message)).toContain("Conditions depend on each other in a cycle: Q1 → Q2 → Q1.");
  });
});

describe("template evaluator: scoring", () => {
  const scored = [
    lq("Q1", { weight: 2, scoring: { kind: "yesNo", yes: 100, no: 0 } }),
    lq("Q2", { type: "SINGLE_CHOICE", options: MATURITY, scoring: { kind: "choice", scores: { none: 0, partial: 50, full: 100 } } }),
    lq("Q3", { type: "NUMERIC", scoring: { kind: "bands", bands: [{ min: 0, max: 24, score: 100 }, { min: 25, max: 72, score: 40 }] } }),
    lq("Q4", { type: "MULTIPLE_CHOICE", options: MATURITY, scoring: { kind: "choice", scores: { partial: 60, full: 70 } } }),
    lq("Q5", { weight: 0, scoring: { kind: "yesNo", yes: 0, no: 100 } }),
  ];

  it("is null, not zero, when nothing scored has been answered", () => {
    const ev = evaluateTemplate(scored, {});
    expect(ev.score.value).toBeNull();
    expect(ev.score.rule).toBe("weighted-average-v1");
    expect(ev.score.notScored).toEqual(["Q1", "Q2", "Q3", "Q4"]);
  });

  it("is the weighted average of answered scored questions, with its inputs", () => {
    const ev = evaluateTemplate(scored, { Q1: true, Q2: "partial" });
    expect(ev.score.value).toBe(83.3);
    expect(ev.score.contributions).toEqual([
      { key: "Q1", prompt: "Question Q1", weight: 2, score: 100 },
      { key: "Q2", prompt: "Question Q2", weight: 1, score: 50 },
    ]);
  });

  it("scores numbers by band, adds multiple choices up to 100, and leaves out weight 0 and hidden questions", () => {
    expect(evaluateTemplate(scored, { Q3: 30 }).score.value).toBe(40);
    expect(evaluateTemplate(scored, { Q3: 100 }).score.value).toBeNull();
    expect(evaluateTemplate(scored, { Q4: ["partial", "full"] }).score.value).toBe(100);
    expect(evaluateTemplate(scored, { Q4: ["none"] }).score.value).toBeNull();
    expect(evaluateTemplate(scored, { Q5: false }).score.value).toBeNull();
    const hidden = [lq("Q1"), lq("Q2", { scoring: { kind: "yesNo", yes: 100, no: 0 }, showWhen: { question: "Q1", op: "is", value: true } })];
    expect(evaluateTemplate(hidden, { Q1: false, Q2: true }).score.value).toBeNull();
  });

  it("refuses scoring that does not fit the question", () => {
    const choiceQ = { key: "Q2", type: "SINGLE_CHOICE" as const, options: MATURITY };
    expect(scoringProblems(choiceQ, { kind: "choice", scores: { other: 10 } }).length).toBeGreaterThan(0);
    expect(scoringProblems(choiceQ, { kind: "yesNo", yes: 1, no: 0 }).length).toBeGreaterThan(0);
    expect(scoringProblems({ key: "Q3", type: "NUMERIC", options: [] }, { kind: "bands", bands: [{ min: 0, max: 10, score: 1 }, { min: 5, max: 20, score: 2 }] }).length).toBeGreaterThan(0);
    expect(scoringProblems({ key: "Q3", type: "FREE_TEXT", options: [] }, { kind: "yesNo", yes: 1, no: 0 }).length).toBeGreaterThan(0);
    expect(scoringProblems(choiceQ, { kind: "choice", scores: { none: 0, full: 100 } })).toEqual([]);
  });

  it("matches finding rules with the same visibility as the questions", () => {
    const qs = [lq("Q1"), lq("Q2", { type: "SINGLE_CHOICE", options: MATURITY, showWhen: { question: "Q1", op: "is", value: true } })];
    const rules = [
      { key: "F1", condition: { question: "Q1", op: "is", value: false } as Condition },
      { key: "F2", condition: { question: "Q2", op: "is", value: "none" } as Condition },
    ];
    expect(matchingFindingRules(qs, rules, { Q1: false, Q2: "none" }).map((r) => r.key)).toEqual(["F1"]);
    expect(matchingFindingRules(qs, rules, { Q1: true, Q2: "none" }).map((r) => r.key)).toEqual(["F2"]);
  });
});

describe("template versions: immutability and lifecycle", () => {
  it("moves a version only draft → in review → draft or published → superseded", () => {
    expect(VERSION_TRANSITIONS).toEqual({ DRAFT: ["IN_REVIEW"], IN_REVIEW: ["DRAFT", "PUBLISHED"], PUBLISHED: ["SUPERSEDED"], SUPERSEDED: [] });
    expect(canTransition("PUBLISHED", "DRAFT")).toBe(false);
    expect(canTransition("SUPERSEDED", "PUBLISHED")).toBe(false);
    expect(canTransition("DRAFT", "PUBLISHED")).toBe(false);
  });

  it("allows editing a draft of an active template only", () => {
    const active = { status: "ACTIVE" as const };
    expect(editRefusal(active, { status: "DRAFT", version: 2 })).toBeNull();
    expect(editRefusal(active, { status: "PUBLISHED", version: 1 })).toBe("Version 1 is published and cannot be changed. Start a new version to make changes.");
    expect(editRefusal(active, { status: "SUPERSEDED", version: 1 })).toMatch(/superseded/);
    expect(editRefusal(active, { status: "IN_REVIEW", version: 2 })).toMatch(/Withdraw it/);
    expect(editRefusal({ status: "ARCHIVED" }, { status: "DRAFT", version: 1 })).toMatch(/archived/);
  });

  it("starts a new version only from a published template with no open version", () => {
    const active = { status: "ACTIVE" as const };
    expect(newVersionRefusal(active, [{ status: "PUBLISHED", version: 1 }])).toBeNull();
    expect(newVersionRefusal(active, [{ status: "DRAFT", version: 1 }])).toMatch(/still a draft/);
    expect(newVersionRefusal(active, [{ status: "IN_REVIEW", version: 2 }, { status: "PUBLISHED", version: 1 }])).toMatch(/in review/);
    expect(newVersionRefusal(active, [])).toMatch(/Publish the first version/);
    expect(newVersionRefusal({ status: "ARCHIVED" }, [{ status: "PUBLISHED", version: 1 }])).toMatch(/archived/);
  });

  it("archives once, and not while a version is in review", () => {
    expect(archiveRefusal({ status: "ACTIVE" }, [{ status: "PUBLISHED", version: 1 }, { status: "DRAFT", version: 2 }])).toBeNull();
    expect(archiveRefusal({ status: "ACTIVE" }, [{ status: "IN_REVIEW", version: 1 }])).toMatch(/in review/);
    expect(archiveRefusal({ status: "ARCHIVED" }, [])).toMatch(/already archived/);
  });

  it("shows the starter label until a version of a starter template is published", () => {
    expect(showsStarterLabel({ starterKey: "ai-ml" }, [{ status: "DRAFT" }])).toBe(true);
    expect(showsStarterLabel({ starterKey: "ai-ml" }, [{ status: "PUBLISHED" }, { status: "DRAFT" }])).toBe(false);
    expect(showsStarterLabel({ starterKey: null }, [{ status: "DRAFT" }])).toBe(false);
  });

  it("binds approval to the content, so equal content has an equal hash and any edit changes it", () => {
    const t = { templateNumber: "TPL-2026-0001", name: "Annual", assessmentType: "ENTERPRISE_CYBERSECURITY" as const };
    const a = draft([dq("Q1"), dq("Q2", { controls: [{ code: "C2", name: "B" }, { code: "C1", name: "A" }] })]);
    const b: DraftVersion = { ...a, questions: [...a.questions].reverse().map((q) => (q.key === "Q2" ? { ...q, controls: [...q.controls].reverse() } : q)) };
    expect(contentSha256(templateContent(t, 1, a))).toBe(contentSha256(templateContent(t, 1, b)));
    const edited: DraftVersion = { ...a, questions: a.questions.map((q) => (q.key === "Q1" ? { ...q, prompt: "Changed?" } : q)) };
    expect(contentSha256(templateContent(t, 1, edited))).not.toBe(contentSha256(templateContent(t, 1, a)));
  });

  it("lists what blocks publication: change summary, empty sections, options, ranges, evidence and unchanged content", () => {
    const d: DraftVersion = {
      introduction: "Answer for the whole organization.",
      sections: [
        { key: "S1", title: "Governance", description: null, position: 1 },
        { key: "S2", title: "Empty", description: null, position: 2 },
      ],
      questions: [
        dq("Q1", { type: "SINGLE_CHOICE", options: [MATURITY[0]!], scoring: null }),
        dq("Q2", { type: "PERCENTAGE", minValue: 10, maxValue: 120, scoring: null }),
        dq("Q3", { type: "EVIDENCE_REQUIREMENT", scoring: null }),
      ],
    };
    const messages = publicationIssues(DEFAULT_TEMPLATE_WORKFLOW, { draft: d, changeSummary: null, unchangedSinceVersion: 3 }).map((i) => i.message);
    expect(messages).toEqual(
      expect.arrayContaining([
        "Summarise what this version changes (at least 10 characters) before submitting.",
        'Section "Empty" has no questions.',
        "Q1: give at least two options.",
        "Q2: a percentage is from 0 to 100.",
        "Q3: describe the evidence expected.",
        "Nothing has changed since version 3 was published.",
      ]),
    );
    expect(publicationIssues(DEFAULT_TEMPLATE_WORKFLOW, source(draft([dq("Q1")])))).toEqual([]);
  });
});

describe("builder ordering and keys", () => {
  const items = [
    { id: "a", position: 1 },
    { id: "b", position: 2 },
    { id: "c", position: 3 },
  ];

  it("moves one item one place, and refuses moving past either end", () => {
    expect(moved(items, "b", "up")).toEqual(["b", "a", "c"]);
    expect(moved(items, "b", "down")).toEqual(["a", "c", "b"]);
    expect(moved(items, "a", "up")).toBeNull();
    expect(moved(items, "c", "down")).toBeNull();
    expect(moved(items, "zz", "up")).toBeNull();
  });

  it("gives each new item the next free key, never reusing a removed one's number below the highest", () => {
    expect(nextKey("Q", [])).toBe("Q1");
    expect(nextKey("Q", ["Q1", "Q7", "S9"])).toBe("Q8");
    expect(nextKey("S", ["S2"])).toBe("S3");
  });

  it("starts a follow-up of a yes/no question on 'No', and of any other on answered", () => {
    expect(followUpCondition({ key: "Q1", type: "YES_NO" })).toEqual({ question: "Q1", op: "is", value: false });
    expect(followUpCondition({ key: "Q2", type: "NUMERIC" })).toEqual({ question: "Q2", op: "answered" });
  });
});

describe("starter templates", () => {
  it("ships 18 starters, one per assessment type, leaving third-party and threat scenario to later phases", () => {
    expect(STARTER_TEMPLATES).toHaveLength(18);
    expect(STARTER_TEMPLATES.map((s) => s.key)).toEqual([...STARTER_KEYS]);
    const types = STARTER_TEMPLATES.map((s) => s.assessmentType);
    expect(new Set(types).size).toBe(18);
    expect(types).not.toContain("THIRD_PARTY");
    expect(types).not.toContain("THREAT_SCENARIO");
  });

  it.each(STARTER_TEMPLATES.map((s) => [s.key, s] as const))("%s is ready to publish, conditional, scored and evaluable", (_, s) => {
    const d = starterDraft(s);
    expect(publicationIssues(DEFAULT_TEMPLATE_WORKFLOW, source(d))).toEqual([]);
    const qs = logicQuestions(d);
    expect(qs.some((q) => q.showWhen !== null)).toBe(true);
    expect(qs.some((q) => q.scoring !== null && q.weight > 0)).toBe(true);
    const ev = evaluateTemplate(qs, {});
    expect(ev.questions.some((q) => q.visible)).toBe(true);
    expect(ev.questions.some((q) => !q.visible)).toBe(true);
  });

  it("is original writing that names no licensed questionnaire or standard", () => {
    const licensed = /\b(ISO|IEC|NIST|SIG|CAIQ|HECVAT|Shared Assessments|CIS Controls?|COBIT|PCI|SOC ?2|HIPAA|Cloud Security Alliance|Gartner|Forrester)\b/i;
    for (const s of STARTER_TEMPLATES) expect(starterText(s), s.key).not.toMatch(licensed);
  });
});

describe("template permissions and workflow", () => {
  it("lets every internal role read templates, and no external role", () => {
    for (const r of ALL_ROLES) expect(can(ctx([r]), "template.view"), r).toBe(!EXTERNAL.includes(r));
  });

  it("lets the CISO, cyber risk managers and compliance managers build templates, and the CISO and cyber risk managers approve them", () => {
    expect(holders("template.manage")).toEqual(["CISO", "COMPLIANCE_MANAGER", "CYBER_RISK_MANAGER"]);
    expect(holders("template.approve")).toEqual([...TEMPLATE_APPROVER_ROLES].sort());
  });

  it("installs a valid default publication workflow with this exact hash", () => {
    expect(definitionProblems(DEFAULT_TEMPLATE_WORKFLOW, TEMPLATE_WORKFLOW)).toEqual([]);
    expect(WORKFLOW_RECORD_TYPES.TEMPLATE_VERSION.defaultDefinition).toBe(DEFAULT_TEMPLATE_WORKFLOW);
    // The backfill in 20261217000100_assessment_templates stores this definition for existing organizations.
    expect(contentSha256(DEFAULT_TEMPLATE_WORKFLOW)).toBe("5459d2f2c961e6998dfb4f0db33877d7ece01ab6b8391f72e4cb05f2510d2f93");
    const backfill = readFileSync(join(process.cwd(), "prisma/migrations/20261217000100_assessment_templates/migration.sql"), "utf8");
    expect(backfill).toContain("5459d2f2c961e6998dfb4f0db33877d7ece01ab6b8391f72e4cb05f2510d2f93");
  });

  it("is approved by someone who neither submitted nor edited the version", () => {
    expect(DEFAULT_TEMPLATE_WORKFLOW.stages.flatMap((s) => s.steps.map((st) => st.approvers))).toEqual([{ roles: ["CISO", "CYBER_RISK_MANAGER"] }]);
    expect(DEFAULT_TEMPLATE_WORKFLOW.segregation.exclude).toEqual(["SUBMITTER", "AUTHOR"]);
  });

  it("refuses a definition routing to a role without template.approve", () => {
    const def = structuredClone(DEFAULT_TEMPLATE_WORKFLOW);
    const step = def.stages[0]?.steps[0];
    if (!step) throw new Error("no step");
    step.approvers = { roles: ["COMPLIANCE_MANAGER"] };
    expect(definitionProblems(def, TEMPLATE_WORKFLOW).length).toBeGreaterThan(0);
  });
});

describe("Automated Risk Assessments navigation (Blade 1)", () => {
  const groups = NAVIGATION.map((g) => g.label);
  const blade = NAVIGATION.find((g) => g.label === "Automated Risk Assessments")?.items[0] as NavItem & { children: NavItem[] };

  it("adds the Blade 1 group before Policy and Control Mapping", () => {
    expect(groups.indexOf("Automated Risk Assessments")).toBeGreaterThanOrEqual(0);
    expect(groups.indexOf("Automated Risk Assessments")).toBeLessThan(groups.indexOf("Policy and Control Mapping"));
    expect(blade).toMatchObject({ href: "/assessments/all", enabled: true, permission: ["assessment.view", "template.view"] });
  });

  it("enables only the tabs that work: All Assessments and History (G15), Templates and Builder (G14), Assessment Findings (G16)", () => {
    expect(blade.children.filter((c) => c.enabled).map((c) => [c.label, c.href, c.permission])).toEqual([
      ["All Assessments", "/assessments/all", "assessment.view"],
      ["Assessment Templates", "/assessments/templates", "template.view"],
      ["Assessment Builder", "/assessments/builder", "template.manage"],
      ["Assessment Findings", "/assessments/findings", "finding.view"],
      ["Assessment History", "/assessments/history", "assessment.view"],
    ]);
    expect(blade.children).toHaveLength(10);
  });
});
