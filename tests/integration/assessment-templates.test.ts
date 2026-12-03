import { Client } from "pg";
import { beforeAll, describe, expect, it } from "vitest";
import type { RequestContext } from "@/server/authz/authorize";
import { getDb } from "@/server/db";
import { createControl } from "@/server/domains/control/service";
import {
  addFromLibrary,
  addQuestion,
  addSection,
  addStarterTemplate,
  addFindingRule,
  archiveTemplate,
  cloneTemplate,
  createLibraryItem,
  createTemplate,
  decideTemplateStep,
  getBuilderVersion,
  getTemplateDetail,
  getTemplateVersion,
  listLibrary,
  listMyTemplateApprovals,
  listTemplates,
  mapControl,
  moveQuestion,
  removeQuestion,
  retireLibraryItem,
  setCondition,
  setScoring,
  startNewVersion,
  submitVersion,
  updateQuestion,
  updateVersion,
  withdrawVersion,
} from "@/server/domains/assessmenttemplate/service";
import { asMigrator, reapplyFrom, rollBackTo } from "./migrations";
import { createTestOrg } from "./helpers";

type Org = Awaited<ReturnType<typeof createTestOrg>>;

let org: Org;
let other: Org;
let ciso: RequestContext;
let ciso2: RequestContext;
let crm: RequestContext;
let compliance: RequestContext;
let reader: RequestContext;
let assessor: RequestContext;
let outsider: RequestContext;
let controlId: string;
let foreignControlId: string;

const DECIDE = "Reviewed the questions, conditions and scoring.";
const QUESTION_FIELDS = { type: "YES_NO", helpText: "", mandatory: true, weight: 1, options: [], minValue: "", maxValue: "", evidenceDescription: "" };

async function expectError(promise: Promise<unknown>, code: string, message?: RegExp) {
  await expect(promise).rejects.toMatchObject({ code, ...(message ? { message: expect.stringMatching(message) } : {}) });
}

const asApp = async <T>(run: (client: Client) => Promise<T>): Promise<T> => {
  const client = new Client({ connectionString: process.env.TEST_DATABASE_URL });
  await client.connect();
  try {
    return await run(client);
  } finally {
    await client.end();
  }
};

const rv = async (versionId: string) => (await getDb().templateVersion.findUniqueOrThrow({ where: { id: versionId } })).rowVersion;
const questionOf = async (versionId: string, key: string) => getDb().question.findFirstOrThrow({ where: { versionId, key } });
const actions = async (templateId: string) =>
  (await getDb().auditEvent.findMany({ where: { recordType: "AssessmentTemplate", recordId: templateId }, orderBy: [{ occurredAt: "asc" }, { id: "asc" }] })).map((e) => e.action);
const pendingStep = async (versionId: string) =>
  getDb().approvalStep.findFirstOrThrow({ where: { status: "PENDING", instance: { templateVersionId: versionId, status: "IN_PROGRESS" } }, select: { id: true, recordVersionId: true, contentSha256: true } });
const decide = async (by: RequestContext, versionId: string, decision: "APPROVE" | "RETURN" = "APPROVE") => {
  const s = await pendingStep(versionId);
  return decideTemplateStep(by, { stepId: s.id, recordVersionId: s.recordVersionId, contentSha256: s.contentSha256, decision, rationale: DECIDE });
};
const submit = async (by: RequestContext, versionId: string) => {
  const b = await getBuilderVersion(by, versionId);
  return submitVersion(by, versionId, { rowVersion: b.version.rowVersion, contentSha256: b.contentSha256 });
};

/** A conditional draft: a yes/no question with a follow-up asked on "No", both scored or mandatory. */
async function buildConditional(by: RequestContext, name: string) {
  const t = await createTemplate(by, { name, description: "", assessmentType: "PROJECT_SECURITY" });
  const v = t.versionId;
  await updateVersion(by, v, { introduction: "Answer for the project as planned today.", changeSummary: "", rowVersion: await rv(v) });
  await addSection(by, v, { title: "Design", description: "", rowVersion: await rv(v) });
  const section = await getDb().templateSection.findFirstOrThrow({ where: { versionId: v } });
  await addQuestion(by, v, { sectionId: section.id, type: "YES_NO", prompt: "Has the design had a security review?", mandatory: true, rowVersion: await rv(v) });
  const q1 = await questionOf(v, "Q1");
  await addQuestion(by, v, { sectionId: section.id, type: "FREE_TEXT", prompt: "Why not, and when will it happen?", mandatory: true, followUpOfId: q1.id, rowVersion: await rv(v) });
  await setScoring(by, v, { questionId: q1.id, scoring: { kind: "yesNo", yes: 100, no: 0 }, rowVersion: await rv(v) });
  return { ...t, sectionId: section.id, q1: q1.id };
}

beforeAll(async () => {
  org = await createTestOrg("Assessment Template Org");
  other = await createTestOrg("Other Template Org");
  ciso = await org.user("ciso", ["CISO"]);
  ciso2 = await org.user("ciso-2", ["CISO"]);
  crm = await org.user("crm", ["CYBER_RISK_MANAGER"]);
  compliance = await org.user("compliance", ["COMPLIANCE_MANAGER"]);
  reader = await org.user("reader", ["READ_ONLY_USER"]);
  assessor = await org.user("assessor", ["RISK_ASSESSOR"]);
  outsider = await other.user("outsider", ["CISO", "CYBER_RISK_MANAGER"]);
  controlId = (await createControl(crm, { name: "Design security review", nature: "PREVENTIVE" })).id;
  foreignControlId = (await createControl(outsider, { name: "Other organization control", nature: "PREVENTIVE" })).id;
}, 120_000);

describe("assessment templates: building a draft", () => {
  it("creates a template with a numbered version 1 draft, audited, for those who manage templates only", async () => {
    const t = await createTemplate(crm, { name: "Project security review", description: "For new projects.", assessmentType: "PROJECT_SECURITY" });
    expect(t.templateNumber).toMatch(/^TPL-\d{4}-\d{4}$/);
    const v = await getDb().templateVersion.findUniqueOrThrow({ where: { id: t.versionId } });
    expect(v).toMatchObject({ version: 1, status: "DRAFT", createdById: crm.userId });
    expect(await actions(t.id)).toEqual(["template.created"]);
    await expectError(createTemplate(reader, { name: "Not allowed", description: "", assessmentType: "PROJECT_SECURITY" }), "FORBIDDEN");
    await expectError(createTemplate(assessor, { name: "Not allowed", description: "", assessmentType: "PROJECT_SECURITY" }), "FORBIDDEN");
    expect((await getTemplateDetail(reader, t.templateNumber)).can.manage).toBe(false);
  });

  it("hides another organization's templates and versions as not found", async () => {
    const t = await createTemplate(crm, { name: "Private template", description: "", assessmentType: "INFRASTRUCTURE" });
    await expectError(getTemplateDetail(outsider, t.templateNumber), "NOT_FOUND");
    await expectError(getBuilderVersion(outsider, t.versionId), "NOT_FOUND");
    await expectError(addSection(outsider, t.versionId, { title: "Injected", description: "", rowVersion: 0 }), "NOT_FOUND");
    expect((await listTemplates(outsider)).templates.map((x) => x.templateNumber)).not.toContain(t.templateNumber);
    await expectError(getTemplateDetail(crm, "TPL-0000-0000; drop"), "NOT_FOUND");
  });

  it("adds a follow-up after its question, asked on 'No', and evaluates it the same way the preview does", async () => {
    const t = await buildConditional(crm, "Conditional template");
    const b = await getBuilderVersion(crm, t.versionId);
    const qs = b.sections[0]?.questions ?? [];
    expect(qs.map((q) => [q.key, q.followUpOf, q.showWhen])).toEqual([
      ["Q1", null, null],
      ["Q2", "Q1", { question: "Q1", op: "is", value: false }],
    ]);
    expect(b.initial?.questions.map((q) => q.visible)).toEqual([true, false]);
    expect(b.issues.map((i) => i.path)).toEqual(["changeSummary"]);
  });

  it("refuses a stale row version, a cycle, a self-reference and removing a question others depend on", async () => {
    const t = await buildConditional(crm, "Guarded template");
    const v = t.versionId;
    const q2 = await questionOf(v, "Q2");
    await expectError(addSection(crm, v, { title: "Late", description: "", rowVersion: (await rv(v)) - 1 }), "CONFLICT");
    await expect(setCondition(crm, v, { questionId: t.q1, kind: "SHOW_WHEN", condition: { question: "Q2", op: "answered" }, rowVersion: await rv(v) })).rejects.toMatchObject({
      code: "VALIDATION",
      issues: [{ path: "condition", message: "This would make conditions depend on each other in a cycle: Q1 → Q2 → Q1." }],
    });
    await expectError(setCondition(crm, v, { questionId: t.q1, kind: "REQUIRE_WHEN", condition: { question: "Q1", op: "is", value: true }, rowVersion: await rv(v) }), "VALIDATION");
    await expectError(setCondition(crm, v, { questionId: q2.id, kind: "SHOW_WHEN", condition: { question: "Q9", op: "answered" }, rowVersion: await rv(v) }), "VALIDATION");
    await expectError(removeQuestion(crm, v, { questionId: t.q1, rowVersion: await rv(v) }), "WORKFLOW", /Q2 refers to Q1/);
    await expectError(setScoring(crm, v, { questionId: q2.id, scoring: { kind: "yesNo", yes: 1, no: 0 }, rowVersion: await rv(v) }), "VALIDATION");
    await expectError(addFindingRule(crm, v, { questionId: t.q1, condition: { question: "Q1", op: "is", value: "maybe" }, severity: "HIGH", title: "Design not reviewed", recommendation: "", rowVersion: await rv(v) }), "VALIDATION");
    await addFindingRule(crm, v, { questionId: t.q1, condition: { question: "Q1", op: "is", value: false }, severity: "HIGH", title: "Design not reviewed", recommendation: "Review it before build.", rowVersion: await rv(v) });
    await moveQuestion(crm, v, { targetId: q2.id, direction: "up", rowVersion: await rv(v) });
    expect((await questionOf(v, "Q2")).position).toBeLessThan((await questionOf(v, "Q1")).position);
    await removeQuestion(crm, v, { questionId: q2.id, rowVersion: await rv(v) });
    await removeQuestion(crm, v, { questionId: t.q1, rowVersion: await rv(v) });
    expect(await getDb().question.count({ where: { versionId: v } })).toBe(0);
  });

  it("maps controls of the caller's organization only", async () => {
    const t = await buildConditional(crm, "Mapped template");
    await expectError(mapControl(crm, t.versionId, { questionId: t.q1, controlId: foreignControlId, rowVersion: await rv(t.versionId) }), "NOT_FOUND");
    await mapControl(crm, t.versionId, { questionId: t.q1, controlId, rowVersion: await rv(t.versionId) });
    const b = await getBuilderVersion(crm, t.versionId);
    expect(b.sections[0]?.questions[0]?.controls.map((c) => c.id)).toEqual([controlId]);
    await expect(getDb().questionControlMapping.create({ data: { organizationId: org.organizationId, versionId: t.versionId, questionId: t.q1, controlId: foreignControlId } })).rejects.toThrow(/control of its organization/);
  });
});

describe("assessment templates: publication", () => {
  let t: Awaited<ReturnType<typeof buildConditional>>;

  beforeAll(async () => {
    t = await buildConditional(crm, "Published template");
  });

  it("needs a change summary and the content the builder showed before it submits", async () => {
    await expectError(submit(crm, t.versionId), "VALIDATION", /not ready/);
    await updateVersion(crm, t.versionId, { introduction: "Answer for the project as planned today.", changeSummary: "First version for project reviews.", rowVersion: await rv(t.versionId) });
    await expectError(submitVersion(crm, t.versionId, { rowVersion: await rv(t.versionId), contentSha256: "0".repeat(64) }), "CONFLICT");
    await expectError(submit(reader, t.versionId), "FORBIDDEN");
    await submit(crm, t.versionId);
    expect((await getDb().templateVersion.findUniqueOrThrow({ where: { id: t.versionId } })).status).toBe("IN_REVIEW");
    await expectError(addSection(crm, t.versionId, { title: "During review", description: "", rowVersion: await rv(t.versionId) }), "WORKFLOW", /in review/);
  });

  it("routes the step to the CISO and cyber risk managers who did not edit it, and refuses the author and roles without approval", async () => {
    expect((await listMyTemplateApprovals(ciso)).map((a) => a.versionId)).toContain(t.versionId);
    expect((await listMyTemplateApprovals(crm)).map((a) => a.versionId)).not.toContain(t.versionId);
    await expect(decide(crm, t.versionId)).rejects.toMatchObject({ code: expect.stringMatching(/FORBIDDEN|WORKFLOW/) });
    await expectError(decide(compliance, t.versionId), "FORBIDDEN");
    await expectError(decide(outsider, t.versionId), "NOT_FOUND");
  });

  it("publishes on approval, binding the version to the approved content", async () => {
    const outcome = await decide(ciso, t.versionId);
    expect(outcome.outcome).toBe("APPROVED");
    const v = await getDb().templateVersion.findUniqueOrThrow({ where: { id: t.versionId } });
    expect(v).toMatchObject({ status: "PUBLISHED", publishedById: ciso.userId });
    const rec = await getDb().recordVersion.findUniqueOrThrow({ where: { id: v.publishedRecordVersionId ?? "" } });
    expect(rec.contentSha256).toBe(v.contentSha256);
    const view = await getTemplateVersion(reader, t.templateNumber, "1");
    expect(view.integrity).toBe("intact");
    expect(view.contentSha256).toBe(v.contentSha256);
    expect(await actions(t.id)).toEqual(expect.arrayContaining(["template.submitted", "template.step_approved", "template.published"]));
  });

  it("refuses editing a published version, in the service and in the database", async () => {
    await expectError(addSection(crm, t.versionId, { title: "Later", description: "", rowVersion: await rv(t.versionId) }), "WORKFLOW", /published and cannot be changed/);
    await expectError(updateQuestion(crm, t.versionId, { ...QUESTION_FIELDS, questionId: t.q1, sectionId: t.sectionId, prompt: "Changed?", rowVersion: await rv(t.versionId) }), "WORKFLOW");
    await expect(getDb().question.update({ where: { id: t.q1 }, data: { prompt: "Changed behind the service" } })).rejects.toThrow(/Only a draft template version can be edited/);
    await expect(getDb().scoringRule.deleteMany({ where: { questionId: t.q1 } })).rejects.toThrow(/Only a draft template version can be edited/);
    await expect(getDb().templateVersion.update({ where: { id: t.versionId }, data: { introduction: "Rewritten" } })).rejects.toThrow();
    await expect(getDb().templateVersion.update({ where: { id: t.versionId }, data: { status: "DRAFT" } })).rejects.toThrow();
    await asApp(async (client) => {
      await expect(client.query(`DELETE FROM "TemplateVersion" WHERE "id" = $1`, [t.versionId])).rejects.toThrow(/permission denied/);
      await expect(client.query(`DELETE FROM "AssessmentTemplate" WHERE "id" = $1`, [t.id])).rejects.toThrow(/permission denied/);
      await expect(client.query(`TRUNCATE "Question"`)).rejects.toThrow(/permission denied/);
    });
    expect((await getTemplateVersion(reader, t.templateNumber, "1")).integrity).toBe("intact");
  });

  it("starts version 2 as a copy, refuses submitting it unchanged, and supersedes version 1 when it is published", async () => {
    const v2 = await startNewVersion(compliance, t.id, { rowVersion: (await getDb().assessmentTemplate.findUniqueOrThrow({ where: { id: t.id } })).rowVersion });
    expect(v2).toBeTruthy();
    const v2Id = v2.versionId;
    expect(await getDb().question.count({ where: { versionId: v2Id } })).toBe(2);
    await expectError(startNewVersion(compliance, t.id, { rowVersion: (await getDb().assessmentTemplate.findUniqueOrThrow({ where: { id: t.id } })).rowVersion }), "WORKFLOW", /still a draft/);
    await updateVersion(compliance, v2Id, { introduction: "Answer for the project as planned today.", changeSummary: "Adds guidance to the first question.", rowVersion: await rv(v2Id) });
    await expectError(submit(compliance, v2Id), "VALIDATION");
    expect((await getBuilderVersion(compliance, v2Id)).issues.map((i) => i.message)).toContain("Nothing has changed since version 1 was published.");
    const q1 = await questionOf(v2Id, "Q1");
    await updateQuestion(compliance, v2Id, { ...QUESTION_FIELDS, questionId: q1.id, sectionId: q1.sectionId, prompt: q1.prompt, helpText: "A review by the security architecture team counts.", weight: 2, rowVersion: await rv(v2Id) });
    await submit(compliance, v2Id);
    await decide(crm, v2Id);
    const versions = await getDb().templateVersion.findMany({ where: { templateId: t.id }, orderBy: { version: "asc" } });
    expect(versions.map((v) => [v.version, v.status])).toEqual([[1, "SUPERSEDED"], [2, "PUBLISHED"]]);
    expect(versions[1]?.basedOnVersionId).toBe(versions[0]?.id);
    expect((await getTemplateVersion(reader, t.templateNumber, "1")).integrity).toBe("intact");
  });

  it("returns a version to draft on a return decision, and back to draft on withdrawal", async () => {
    const r = await buildConditional(crm, "Returned template");
    await updateVersion(crm, r.versionId, { introduction: "Answer for the project as planned today.", changeSummary: "First version for project reviews.", rowVersion: await rv(r.versionId) });
    await submit(crm, r.versionId);
    await decide(ciso2, r.versionId, "RETURN");
    expect((await getDb().templateVersion.findUniqueOrThrow({ where: { id: r.versionId } })).status).toBe("DRAFT");
    await submit(crm, r.versionId);
    await expectError(withdrawVersion(reader, r.versionId, { reason: "Needs another look first.", rowVersion: await rv(r.versionId) }), "FORBIDDEN");
    await withdrawVersion(crm, r.versionId, { reason: "Needs another look first.", rowVersion: await rv(r.versionId) });
    expect((await getDb().templateVersion.findUniqueOrThrow({ where: { id: r.versionId } })).status).toBe("DRAFT");
    expect(await getDb().approvalStep.count({ where: { instance: { templateVersionId: r.versionId }, status: "PENDING" } })).toBe(0);
    expect(await actions(r.id)).toEqual(expect.arrayContaining(["template.step_returned", "template.withdrawn"]));
  });

  it("clones a published or superseded version into a new template and keeps the history on both", async () => {
    const v1 = await getDb().templateVersion.findFirstOrThrow({ where: { templateId: t.id, version: 1 } });
    const clone = await cloneTemplate(compliance, { versionId: v1.id, name: "Project review for suppliers" });
    const row = await getDb().assessmentTemplate.findUniqueOrThrow({ where: { id: clone.id } });
    expect(row.clonedFromVersionId).toBe(v1.id);
    const cv = await getDb().templateVersion.findUniqueOrThrow({ where: { id: clone.versionId } });
    expect(cv).toMatchObject({ version: 1, status: "DRAFT", basedOnVersionId: v1.id });
    expect(await getDb().question.count({ where: { versionId: clone.versionId } })).toBe(2);
    expect((await getTemplateDetail(reader, t.templateNumber)).clones.map((c) => c.id)).toContain(clone.id);
    expect((await getTemplateDetail(reader, row.templateNumber)).clonedFrom?.version).toBe(1);
    await expectError(cloneTemplate(compliance, { versionId: clone.versionId, name: "Clone of a draft" }), "WORKFLOW");
    await expectError(cloneTemplate(outsider, { versionId: v1.id, name: "Stolen copy" }), "NOT_FOUND");
    expect(await actions(clone.id)).toEqual(["template.cloned"]);
  });

  it("archives permanently, not while a version is in review, and freezes its drafts", async () => {
    const a = await buildConditional(crm, "Archived template");
    await updateVersion(crm, a.versionId, { introduction: "Answer for the project as planned today.", changeSummary: "First version for project reviews.", rowVersion: await rv(a.versionId) });
    await submit(crm, a.versionId);
    const tplRv = async () => (await getDb().assessmentTemplate.findUniqueOrThrow({ where: { id: a.id } })).rowVersion;
    await expectError(archiveTemplate(crm, a.id, { reason: "No longer used by projects.", rowVersion: await tplRv() }), "WORKFLOW", /in review/);
    await withdrawVersion(crm, a.versionId, { reason: "Archiving instead of publishing.", rowVersion: await rv(a.versionId) });
    await expectError(archiveTemplate(crm, a.id, { reason: "short", rowVersion: await tplRv() }), "VALIDATION");
    await archiveTemplate(crm, a.id, { reason: "No longer used by projects.", rowVersion: await tplRv() });
    await expectError(addSection(crm, a.versionId, { title: "After archive", description: "", rowVersion: await rv(a.versionId) }), "WORKFLOW", /archived/);
    await expect(getDb().question.update({ where: { id: a.q1 }, data: { prompt: "Changed after archive" } })).rejects.toThrow(/Only a draft template version can be edited/);
    await expect(getDb().assessmentTemplate.update({ where: { id: a.id }, data: { status: "ACTIVE", archivedAt: null, archivedById: null, archiveReason: null } })).rejects.toThrow();
    await expectError(archiveTemplate(crm, a.id, { reason: "No longer used by projects.", rowVersion: await tplRv() }), "WORKFLOW");
  });
});

describe("assessment templates: starters and the question library", () => {
  it("adds a starter as a labelled draft that is ready to publish once its change is summarised", async () => {
    const s = await addStarterTemplate(compliance, { key: "ai-ml" });
    const b = await getBuilderVersion(compliance, s.versionId);
    expect(b.starterLabel).toBe(true);
    expect(b.sections.length).toBeGreaterThanOrEqual(2);
    expect(b.issues.map((i) => i.path)).toEqual(["changeSummary"]);
    const list = await listTemplates(reader);
    expect(list.starters.find((x) => x.key === "ai-ml")?.added).toBe(1);
    expect(list.templates.find((x) => x.id === s.id)?.starterLabel).toBe(true);
    await expectError(addStarterTemplate(compliance, { key: "third-party" }), "VALIDATION");
    await expectError(addStarterTemplate(reader, { key: "ai-ml" }), "FORBIDDEN");
  });

  it("copies a library question into a draft, keeps the copy when the item is retired, and stops offering it", async () => {
    const item = await createLibraryItem(crm, { category: "Governance", type: "YES_NO", prompt: "Has the risk owner confirmed the scope in writing?", helpText: "", options: [], minValue: "", maxValue: "", evidenceDescription: "", scoring: { kind: "yesNo", yes: 100, no: 0 } });
    await expectError(createLibraryItem(reader, { category: "Governance", type: "YES_NO", prompt: "Not allowed?", helpText: "", options: [], minValue: "", maxValue: "", evidenceDescription: "", scoring: null }), "FORBIDDEN");
    const t = await buildConditional(crm, "Library template");
    await addFromLibrary(crm, t.versionId, { sectionId: t.sectionId, libraryItemId: item.id, rowVersion: await rv(t.versionId) });
    const copy = await questionOf(t.versionId, "Q3");
    expect(copy).toMatchObject({ libraryItemId: item.id, prompt: "Has the risk owner confirmed the scope in writing?" });
    expect(await getDb().scoringRule.count({ where: { questionId: copy.id } })).toBe(1);
    const lib = await getDb().questionLibraryItem.findUniqueOrThrow({ where: { id: item.id } });
    await retireLibraryItem(crm, item.id, { reason: "Replaced by a broader scoping question.", rowVersion: lib.rowVersion });
    expect((await questionOf(t.versionId, "Q3")).prompt).toBe("Has the risk owner confirmed the scope in writing?");
    await expectError(addFromLibrary(crm, t.versionId, { sectionId: t.sectionId, libraryItemId: item.id, rowVersion: await rv(t.versionId) }), "WORKFLOW");
    expect((await getBuilderVersion(crm, t.versionId)).library.map((i) => i.id)).not.toContain(item.id);
    expect((await listLibrary(reader)).items.find((i) => i.id === item.id)?.uses).toBe(1);
    expect((await listLibrary(outsider)).items.map((i) => i.id)).not.toContain(item.id);
    const audit = await getDb().auditEvent.findMany({ where: { recordType: "QuestionLibraryItem", recordId: item.id } });
    expect(audit.map((e) => e.action).sort()).toEqual(["template.library_item_created", "template.library_item_retired"]);
  });
});

describe("assessment template migration", () => {
  it("rolls back and re-applies, keeping earlier records and giving every organization the publication workflow again", async () => {
    await asMigrator(async (client) => {
      await client.query("BEGIN");
      try {
        const count = async (table: string, where = "") => (await client.query(`SELECT count(*)::int AS n FROM "${table}" ${where}`)).rows[0].n as number;
        const soaRuns = await count("WorkflowInstance", `WHERE "subjectType" = 'STATEMENT_OF_APPLICABILITY'`);
        const policyRuns = await count("WorkflowInstance", `WHERE "subjectType" = 'POLICY_VERSION'`);
        const audit = await count("AuditEvent");
        const orgs = await count("Organization");
        expect(await count("AssessmentTemplate")).toBeGreaterThan(0);

        await rollBackTo(client, "20261217000100_assessment_templates");
        for (const table of ["AssessmentTemplate", "TemplateVersion", "TemplateSection", "Question", "QuestionRule", "ScoringRule", "FindingRule", "QuestionControlMapping", "QuestionLibraryItem"]) {
          expect((await client.query(`SELECT to_regclass($1) AS t`, [`"${table}"`])).rows[0].t, table).toBeNull();
        }
        expect((await client.query(`SELECT column_name FROM information_schema.columns WHERE table_name IN ('RecordVersion', 'WorkflowInstance') AND column_name = 'templateVersionId'`)).rows).toEqual([]);
        expect(await count("WorkflowDefinitionVersion", `WHERE "recordType" = 'TEMPLATE_VERSION'`)).toBe(0);
        expect(await count("WorkflowInstance", `WHERE "subjectType" = 'STATEMENT_OF_APPLICABILITY'`)).toBe(soaRuns);
        expect(await count("WorkflowInstance", `WHERE "subjectType" = 'POLICY_VERSION'`)).toBe(policyRuns);
        expect(await count("AuditEvent")).toBe(audit);

        await reapplyFrom(client, "20261217000100_assessment_templates");
        expect(await count("AssessmentTemplate")).toBe(0);
        expect(await count("WorkflowDefinitionVersion", `WHERE "recordType" = 'TEMPLATE_VERSION' AND "status" = 'ACTIVE'`)).toBe(orgs);
        expect((await client.query(`SELECT DISTINCT "definitionSha256" FROM "WorkflowDefinitionVersion" WHERE "recordType" = 'TEMPLATE_VERSION'`)).rows).toEqual([
          { definitionSha256: "5459d2f2c961e6998dfb4f0db33877d7ece01ab6b8391f72e4cb05f2510d2f93" },
        ]);
      } finally {
        await client.query("ROLLBACK");
      }
    });
    expect((await listTemplates(reader)).templates.length).toBeGreaterThan(0);
  }, 120_000);
});
