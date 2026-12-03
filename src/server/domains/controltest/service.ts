import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import type { EffectivenessState } from "@/generated/prisma/enums";
import { diff, recordAudit } from "@/server/audit/audit";
import { can, canViewFinding, FINDING_ACCESS_SELECT, requirePermission, type RequestContext } from "@/server/authz/authorize";
import { getDb, type Db, type Tx } from "@/server/db";
import { conflict, forbidden, notFound, validation, workflow, type FieldIssue } from "@/server/errors";
import { findControlForTesting, lockControlForTesting, type TestingControlRecord } from "@/server/domains/control/service";
import { flagFailedCompensatingControl } from "@/server/domains/exception/service";
import { createDeficiencyFinding, satisfyDeficiencyRetests } from "@/server/domains/finding/deficiency";
import { approvedRequirementRefs } from "@/server/domains/framework/mapping";
import { allocateIdentifier } from "@/server/domains/ids";
import { addDeficiencyRemediation } from "@/server/domains/remediation/service";
import { isoDay, parse, toDate, todayUtc } from "@/server/validation";
import {
  dueState,
  EFFECTIVENESS_RULE_VERSION,
  newestPerControl,
  nextTestDue,
  overallEffectiveness,
  reviewerBlocker,
  submissionIssues,
  testerBlocker,
  testFails,
  testPasses,
  type DueState,
} from "./rules";
import {
  planInputSchema,
  planRetireSchema,
  planUpdateSchema,
  testCancelSchema,
  testCreateSchema,
  testFilterSchema,
  testListQuerySchema,
  testNumberSchema,
  testReturnSchema,
  testReviewSchema,
  testSubmitSchema,
  testUpdateSchema,
  type PlanInput,
  type TestFilters,
  type TestInput,
} from "./schemas";

/**
 * Control testing (G12, plan section G12, ADR-033).
 *
 * - Controls carry no classification, so anyone holding `control.view` sees every test plan, test
 *   and result of the organization. `control.planTests` keeps plans; `control.test` records and
 *   submits tests; `control.reviewTest` returns or concludes them.
 * - Nobody tests a control they operate. The reviewer is neither the tester nor the control's
 *   operator. Both rules are enforced here and by the database (check constraint and trigger).
 * - Concluding a failing test, in one transaction: the result is recorded (append-only), a control
 *   deficiency finding is created with the requirements affected through approved mappings and the
 *   compensating controls, its remediation action is added, and every open exception relying on the
 *   control as a required compensating control is flagged with its linked risks for reassessment.
 *   A passing reviewed test satisfies pending retests of earlier deficiencies of the control.
 * - Every change is audited in its transaction and carries `rowVersion`; a stale one is refused.
 */

const ID_FORMAT = z.string().min(1).max(64);
const PERSON = { select: { id: true, name: true, title: true } } as const;
const staleTest = () => conflict("This test was changed by someone else while you were working on it. Reload the page and reapply your changes.");
const stalePlan = () => conflict("This test plan was changed by someone else while you were working on it. Reload the page and reapply your changes.");

// ───────────────────────────── Plans ─────────────────────────────

async function assertTester(db: Db | Tx, ctx: RequestContext, testerId: string | undefined, control: TestingControlRecord) {
  if (!testerId) return;
  if ((await db.user.count({ where: { organizationId: ctx.organizationId, id: testerId, isActive: true } })) !== 1) {
    throw validation("Some fields need attention.", [{ path: "testerId", message: "Choose an active person in this organization." }]);
  }
  const blocker = testerBlocker(testerId, control.operatorId);
  if (blocker) throw validation("Some fields need attention.", [{ path: "testerId", message: blocker }]);
}

const planFields = (input: PlanInput) => ({
  frequency: input.frequency,
  procedure: input.procedure,
  population: input.population ?? null,
  samplingMethod: input.samplingMethod ?? null,
  sampleSize: input.sampleSize ?? null,
  testsDesign: input.testsDesign,
  testsOperating: input.testsOperating,
  firstDueOn: toDate(input.firstDueOn),
  testerId: input.testerId ?? null,
});

const planAudit = (f: ReturnType<typeof planFields>) => ({ ...f, firstDueOn: isoDay(f.firstDueOn) });

export async function createTestPlan(ctx: RequestContext, controlId: string, raw: unknown) {
  const db = getDb();
  const control = await findControlForTesting(db, ctx, { id: controlId });
  requirePermission(ctx, "control.planTests");
  const input = parse(planInputSchema, raw);
  await assertTester(db, ctx, input.testerId, control);
  const fields = planFields(input);
  return db.$transaction(async (tx) => {
    await lockControlForTesting(tx, ctx, control.id);
    if ((await tx.controlTestPlan.count({ where: { controlId: control.id, isActive: true } })) > 0) throw workflow("This control already has an active test plan. Edit it, or retire it first.");
    const plan = await tx.controlTestPlan.create({ data: { organizationId: ctx.organizationId, controlId: control.id, createdById: ctx.userId, ...fields } });
    await recordAudit(tx, ctx, { action: "control.test_plan_created", recordType: "Control", recordId: control.id, recordLabel: control.controlCode, newValues: { planId: plan.id, ...planAudit(fields) } });
    return plan;
  });
}

async function loadPlan(db: Db | Tx, ctx: RequestContext, planId: string) {
  if (!ID_FORMAT.safeParse(planId).success) throw notFound("Test plan");
  const plan = await db.controlTestPlan.findFirst({ where: { id: planId, organizationId: ctx.organizationId } });
  if (!plan || !can(ctx, "control.view")) throw notFound("Test plan");
  return plan;
}

export async function updateTestPlan(ctx: RequestContext, planId: string, raw: unknown) {
  const db = getDb();
  const current = await loadPlan(db, ctx, planId);
  requirePermission(ctx, "control.planTests");
  if (!current.isActive) throw workflow("A retired test plan cannot be edited.");
  const input = parse(planUpdateSchema, raw);
  const control = await findControlForTesting(db, ctx, { id: current.controlId });
  if (input.testerId && input.testerId !== current.testerId) await assertTester(db, ctx, input.testerId, control);
  const next = planFields(input);
  const change = diff(current as unknown as Record<string, unknown>, next);
  if (!change.changed) return current;
  return db.$transaction(async (tx) => {
    const updated = await tx.controlTestPlan.updateMany({ where: { id: current.id, organizationId: ctx.organizationId, rowVersion: input.rowVersion, isActive: true }, data: { ...next, rowVersion: { increment: 1 } } });
    if (updated.count !== 1) throw stalePlan();
    await recordAudit(tx, ctx, { action: "control.test_plan_updated", recordType: "Control", recordId: control.id, recordLabel: control.controlCode, previousValues: { planId: current.id, ...change.previous }, newValues: change.next });
    return tx.controlTestPlan.findUniqueOrThrow({ where: { id: current.id } });
  });
}

export async function retireTestPlan(ctx: RequestContext, planId: string, raw: unknown, now: Date = new Date()) {
  const db = getDb();
  const current = await loadPlan(db, ctx, planId);
  requirePermission(ctx, "control.planTests");
  const input = parse(planRetireSchema, raw);
  if (!current.isActive) throw workflow("This test plan is already retired.");
  const control = await findControlForTesting(db, ctx, { id: current.controlId });
  return db.$transaction(async (tx) => {
    const updated = await tx.controlTestPlan.updateMany({
      where: { id: current.id, organizationId: ctx.organizationId, rowVersion: input.rowVersion, isActive: true },
      data: { isActive: false, retiredAt: now, retiredById: ctx.userId, retirementReason: input.reason, rowVersion: { increment: 1 } },
    });
    if (updated.count !== 1) throw stalePlan();
    await recordAudit(tx, ctx, { action: "control.test_plan_retired", recordType: "Control", recordId: control.id, recordLabel: control.controlCode, previousValues: { planId: current.id, isActive: true }, newValues: { isActive: false }, rationale: input.reason });
  });
}

// ───────────────────────────── Tests ─────────────────────────────

function testFields(input: TestInput) {
  const periodStart = toDate(input.periodStart);
  const periodEnd = toDate(input.periodEnd);
  return {
    periodStart,
    periodEnd,
    procedurePerformed: input.procedurePerformed,
    populationDescription: input.populationDescription ?? null,
    sampleSize: input.sampleSize ?? null,
    sampleSelection: input.sampleSelection ?? null,
    exceptionsFound: input.exceptionsFound ?? null,
    expectedResult: input.expectedResult,
    actualResult: input.actualResult ?? null,
    designConclusion: input.designConclusion,
    operatingConclusion: input.operatingConclusion,
    evidenceReference: input.evidenceReference ?? null,
    deficiencySeverity: input.deficiencySeverity ?? null,
    deficiencyRootCause: input.deficiencyRootCause ?? null,
    deficiencyImpact: input.deficiencyImpact ?? null,
    proposedClassification: input.proposedClassification ?? null,
  };
}

function assertTestDates(f: ReturnType<typeof testFields>, now: Date) {
  const issues: FieldIssue[] = [];
  if (f.periodEnd < f.periodStart) issues.push({ path: "periodEnd", message: "The period cannot end before it starts." });
  if (f.periodStart > todayUtc(now)) issues.push({ path: "periodStart", message: "The period tested cannot start in the future." });
  if (f.exceptionsFound != null && f.sampleSize != null && f.exceptionsFound > f.sampleSize) issues.push({ path: "exceptionsFound", message: "Exceptions found cannot exceed the sample size." });
  if (issues.length > 0) throw validation("Some fields need attention.", issues);
}

const testAudit = (f: ReturnType<typeof testFields>) =>
  Object.fromEntries(Object.entries({ ...f, periodStart: isoDay(f.periodStart), periodEnd: isoDay(f.periodEnd) }).filter(([, v]) => v !== null));

export async function createControlTest(ctx: RequestContext, raw: unknown, now: Date = new Date()) {
  const input = parse(testCreateSchema, raw);
  const db = getDb();
  const control = await findControlForTesting(db, ctx, { controlCode: input.controlCode });
  requirePermission(ctx, "control.test");
  const blocker = testerBlocker(ctx.userId, control.operatorId);
  if (blocker) throw forbidden(blocker);
  if (control.implementationStatus === "RETIRED") throw workflow("A retired control is not tested.");
  const fields = testFields(input);
  assertTestDates(fields, now);
  return db.$transaction(async (tx) => {
    const plan = await tx.controlTestPlan.findFirst({ where: { controlId: control.id, isActive: true }, select: { id: true } });
    const testNumber = await allocateIdentifier(tx, ctx.organizationId, "CONTROL_TEST", now);
    const test = await tx.controlTest.create({
      data: { organizationId: ctx.organizationId, testNumber, controlId: control.id, planId: plan?.id ?? null, testerId: ctx.userId, ...fields },
    });
    await recordAudit(tx, ctx, { action: "control_test.created", recordType: "ControlTest", recordId: test.id, recordLabel: testNumber, newValues: { controlCode: control.controlCode, ...testAudit(fields) } });
    return test;
  });
}

async function loadTest(db: Db | Tx, ctx: RequestContext, where: { id: string } | { testNumber: string }) {
  if ("id" in where && !ID_FORMAT.safeParse(where.id).success) throw notFound("Control test");
  if ("testNumber" in where && !testNumberSchema.safeParse(where.testNumber).success) throw notFound("Control test");
  const test = await db.controlTest.findFirst({ where: { organizationId: ctx.organizationId, ...where } });
  if (!test || !can(ctx, "control.view")) throw notFound("Control test");
  return test;
}

async function lockTest(tx: Tx, ctx: RequestContext, testId: string) {
  if (!ID_FORMAT.safeParse(testId).success) throw notFound("Control test");
  await tx.$queryRaw`SELECT "id" FROM "ControlTest" WHERE "id" = ${testId} AND "organizationId" = ${ctx.organizationId} FOR UPDATE`;
  return loadTest(tx, ctx, { id: testId });
}

function requireTester(ctx: RequestContext, test: { testerId: string }) {
  requirePermission(ctx, "control.test");
  if (test.testerId !== ctx.userId) throw forbidden("Only the tester who recorded this test can change or submit it.");
}

export async function updateControlTest(ctx: RequestContext, testId: string, raw: unknown, now: Date = new Date()) {
  const db = getDb();
  const current = await loadTest(db, ctx, { id: testId });
  requireTester(ctx, current);
  if (current.status !== "DRAFT") throw workflow("Only a draft test can be edited. A submitted test is returned by the reviewer first.");
  const input = parse(testUpdateSchema, raw);
  const next = testFields(input);
  assertTestDates(next, now);
  const change = diff(current as unknown as Record<string, unknown>, next);
  if (!change.changed) return current;
  return db.$transaction(async (tx) => {
    const updated = await tx.controlTest.updateMany({ where: { id: current.id, organizationId: ctx.organizationId, rowVersion: input.rowVersion, status: "DRAFT" }, data: { ...next, rowVersion: { increment: 1 } } });
    if (updated.count !== 1) throw staleTest();
    await recordAudit(tx, ctx, { action: "control_test.updated", recordType: "ControlTest", recordId: current.id, recordLabel: current.testNumber, previousValues: change.previous, newValues: change.next });
    return tx.controlTest.findUniqueOrThrow({ where: { id: current.id } });
  });
}

export async function submitControlTest(ctx: RequestContext, testId: string, raw: unknown, now: Date = new Date()) {
  const input = parse(testSubmitSchema, raw);
  return getDb().$transaction(async (tx) => {
    const test = await lockTest(tx, ctx, testId);
    requireTester(ctx, test);
    if (test.rowVersion !== input.rowVersion) throw staleTest();
    if (test.status !== "DRAFT") throw workflow("Only a draft test can be submitted.");
    const control = await lockControlForTesting(tx, ctx, test.controlId);
    const blocker = testerBlocker(test.testerId, control.operatorId);
    if (blocker) throw forbidden(blocker);
    const issues = submissionIssues(test);
    if (issues.length > 0) throw validation("Complete the test before submitting it for review.", issues);
    await tx.controlTest.update({ where: { id: test.id }, data: { status: "PENDING_REVIEW", submittedAt: now, rowVersion: { increment: 1 } } });
    await recordAudit(tx, ctx, {
      action: "control_test.submitted",
      recordType: "ControlTest",
      recordId: test.id,
      recordLabel: test.testNumber,
      previousValues: { status: "DRAFT" },
      newValues: { status: "PENDING_REVIEW", designConclusion: test.designConclusion, operatingConclusion: test.operatingConclusion },
    });
    return { testNumber: test.testNumber };
  });
}

export async function cancelControlTest(ctx: RequestContext, testId: string, raw: unknown) {
  const input = parse(testCancelSchema, raw);
  return getDb().$transaction(async (tx) => {
    const test = await lockTest(tx, ctx, testId);
    if (!(test.testerId === ctx.userId && can(ctx, "control.test")) && !can(ctx, "control.planTests")) {
      throw forbidden("Only the tester, or someone who keeps test plans, can cancel a draft test.");
    }
    if (test.rowVersion !== input.rowVersion) throw staleTest();
    if (test.status !== "DRAFT") throw workflow("Only a draft test can be cancelled.");
    await tx.controlTest.update({ where: { id: test.id }, data: { status: "CANCELLED", cancellationReason: input.reason, rowVersion: { increment: 1 } } });
    await recordAudit(tx, ctx, { action: "control_test.cancelled", recordType: "ControlTest", recordId: test.id, recordLabel: test.testNumber, previousValues: { status: "DRAFT" }, newValues: { status: "CANCELLED" }, rationale: input.reason });
    return { testNumber: test.testNumber };
  });
}

/** Why the caller cannot review this test, or null. Permission, status and independence. */
export function reviewBlockerFor(ctx: RequestContext, test: { status: string; testerId: string }, operatorId: string | null): string | null {
  if (!can(ctx, "control.reviewTest")) return "Your role does not include reviewing control tests.";
  if (test.status !== "PENDING_REVIEW") return "Only a test awaiting review can be reviewed.";
  return reviewerBlocker(ctx.userId, test, operatorId);
}

export async function returnControlTest(ctx: RequestContext, testId: string, raw: unknown) {
  const input = parse(testReturnSchema, raw);
  return getDb().$transaction(async (tx) => {
    const test = await lockTest(tx, ctx, testId);
    requirePermission(ctx, "control.reviewTest");
    if (test.rowVersion !== input.rowVersion) throw staleTest();
    const control = await lockControlForTesting(tx, ctx, test.controlId);
    const blocker = reviewBlockerFor(ctx, test, control.operatorId);
    if (blocker) throw test.status !== "PENDING_REVIEW" ? workflow(blocker) : forbidden(blocker);
    await tx.controlTest.update({ where: { id: test.id }, data: { status: "DRAFT", returnReason: input.reason, rowVersion: { increment: 1 } } });
    await recordAudit(tx, ctx, { action: "control_test.returned", recordType: "ControlTest", recordId: test.id, recordLabel: test.testNumber, previousValues: { status: "PENDING_REVIEW" }, newValues: { status: "DRAFT" }, rationale: input.reason });
    return { testNumber: test.testNumber };
  });
}

/**
 * Concludes a submitted test. For a failing test, also records the deficiency, its remediation
 * action and the exception flags, all in this transaction (see the module comment).
 */
export async function reviewControlTest(ctx: RequestContext, testId: string, raw: unknown, now: Date = new Date()) {
  const input = parse(testReviewSchema, raw);
  return getDb().$transaction(async (tx) => {
    const test = await lockTest(tx, ctx, testId);
    requirePermission(ctx, "control.reviewTest");
    if (test.rowVersion !== input.rowVersion) throw staleTest();
    const control = await lockControlForTesting(tx, ctx, test.controlId);
    const blocker = reviewBlockerFor(ctx, test, control.operatorId);
    if (blocker) throw test.status !== "PENDING_REVIEW" ? workflow(blocker) : forbidden(blocker);

    const fails = testFails(test.designConclusion, test.operatingConclusion);
    if (fails) {
      const issues: FieldIssue[] = [];
      if (!input.remediationOwnerId) issues.push({ path: "remediationOwnerId", message: "Name who remediates the deficiency." });
      if (!input.remediationDueDate) issues.push({ path: "remediationDueDate", message: "Set when the remediation is due." });
      if (issues.length > 0) throw validation("A failing test creates a control deficiency and its remediation action. Some fields need attention.", issues);
    }

    await tx.controlTest.update({ where: { id: test.id }, data: { status: "REVIEWED", reviewerId: ctx.userId, reviewedAt: now, reviewNotes: input.reviewNotes, rowVersion: { increment: 1 } } });

    let deficiency: { findingId: string; findingNumber: string; actionNumber: string; exceptions: string[] } | null = null;
    if (fails && input.remediationOwnerId && input.remediationDueDate) {
      if (!test.deficiencySeverity || !test.deficiencyRootCause || !test.deficiencyImpact || !test.actualResult || !test.evidenceReference) {
        throw workflow("This test does not document the deficiency. Return it to the tester to complete.");
      }
      const dueDate = toDate(input.remediationDueDate);
      const finding = await createDeficiencyFinding(
        tx,
        ctx,
        {
          control: { id: control.id, controlCode: control.controlCode, name: control.name },
          test: {
            id: test.id,
            testNumber: test.testNumber,
            severity: test.deficiencySeverity,
            rootCause: test.deficiencyRootCause,
            impact: test.deficiencyImpact,
            actualResult: test.actualResult,
            evidenceReference: test.evidenceReference,
            design: test.designConclusion,
            operating: test.operatingConclusion,
            proposedClassification: test.proposedClassification,
            testerId: test.testerId,
            submittedAt: test.submittedAt ?? now,
          },
          ownerId: control.ownerId ?? input.remediationOwnerId,
          targetDate: dueDate,
          retestRequired: input.retestRequired,
          affectedRequirements: await approvedRequirementRefs(tx, ctx.organizationId, control.id),
          compensatingControls: control.compensatedBy.map((c) => ({ controlCode: c.compensatingControl.controlCode, name: c.compensatingControl.name })),
        },
        now,
      );
      const action = await addDeficiencyRemediation(
        tx,
        ctx,
        finding,
        {
          title: input.remediationTitle ?? `Remediate ${control.controlCode} deficiency found by ${test.testNumber}`.slice(0, 200),
          description: test.deficiencyRootCause.slice(0, 4000),
          ownerId: input.remediationOwnerId,
          dueDate,
        },
        now,
      );
      const exceptions = await flagFailedCompensatingControl(tx, ctx, { controlId: control.id, controlCode: control.controlCode, testId: test.id, testNumber: test.testNumber }, now);
      deficiency = { findingId: finding.id, findingNumber: finding.findingNumber, actionNumber: action.actionNumber, exceptions };
    }

    const overall = overallEffectiveness(test.designConclusion, test.operatingConclusion);
    await tx.controlTestResult.create({
      data: {
        organizationId: ctx.organizationId,
        testId: test.id,
        controlId: control.id,
        designResult: test.designConclusion,
        operatingResult: test.operatingConclusion,
        overallResult: overall,
        ruleVersion: EFFECTIVENESS_RULE_VERSION,
        periodEnd: test.periodEnd,
        testerId: test.testerId,
        reviewerId: ctx.userId,
        reviewedAt: now,
        deficiencyFindingId: deficiency?.findingId ?? null,
      },
    });
    const retests = testPasses(test.designConclusion, test.operatingConclusion) ? await satisfyDeficiencyRetests(tx, ctx, { controlId: control.id, testId: test.id, testNumber: test.testNumber }, now) : [];

    const outcome = {
      status: "REVIEWED",
      designResult: test.designConclusion,
      operatingResult: test.operatingConclusion,
      overallResult: overall,
      ruleVersion: EFFECTIVENESS_RULE_VERSION,
      ...(deficiency ? { deficiency: deficiency.findingNumber, remediationAction: deficiency.actionNumber, exceptionsFlagged: deficiency.exceptions } : {}),
      ...(retests.length > 0 ? { retestsSatisfied: retests } : {}),
    };
    await recordAudit(tx, ctx, { action: "control_test.reviewed", recordType: "ControlTest", recordId: test.id, recordLabel: test.testNumber, previousValues: { status: "PENDING_REVIEW" }, newValues: outcome, rationale: input.reviewNotes });
    await recordAudit(tx, ctx, { action: "control.tested", recordType: "Control", recordId: control.id, recordLabel: control.controlCode, newValues: { testNumber: test.testNumber, ...outcome } });
    return { testNumber: test.testNumber, deficiency: deficiency ? { findingNumber: deficiency.findingNumber, actionNumber: deficiency.actionNumber, exceptions: deficiency.exceptions.length } : null, retests: retests.length };
  });
}

// ───────────────────────────── Register ─────────────────────────────

const TEST_LIST_SELECT = {
  id: true,
  testNumber: true,
  status: true,
  periodStart: true,
  periodEnd: true,
  designConclusion: true,
  operatingConclusion: true,
  reviewedAt: true,
  submittedAt: true,
  returnReason: true,
  rowVersion: true,
  control: { select: { id: true, controlCode: true, name: true, operatorId: true } },
  tester: { select: { id: true, name: true } },
  reviewer: { select: { id: true, name: true } },
  result: { select: { overallResult: true, deficiencyFinding: { select: { ...FINDING_ACCESS_SELECT, findingNumber: true } } } },
} satisfies Prisma.ControlTestSelect;
export type TestListRow = Prisma.ControlTestGetPayload<{ select: typeof TEST_LIST_SELECT }>;

const FAILING_WHERE: Prisma.ControlTestWhereInput = {
  status: "REVIEWED",
  OR: [{ designConclusion: { in: ["INEFFECTIVE", "PARTIALLY_EFFECTIVE"] } }, { operatingConclusion: { in: ["INEFFECTIVE", "PARTIALLY_EFFECTIVE"] } }],
};

export function testScopeWhere(ctx: RequestContext, f: TestFilters): Prisma.ControlTestWhereInput {
  if (!can(ctx, "control.view")) return { id: "__none__" };
  const and: Prisma.ControlTestWhereInput[] = [{ organizationId: ctx.organizationId }];
  if (f.q) {
    and.push({
      OR: [
        { testNumber: { contains: f.q, mode: "insensitive" } },
        { procedurePerformed: { contains: f.q, mode: "insensitive" } },
        { control: { controlCode: { contains: f.q, mode: "insensitive" } } },
        { control: { name: { contains: f.q, mode: "insensitive" } } },
      ],
    });
  }
  if (f.status) and.push({ status: f.status });
  if (f.controlCode) and.push({ control: { controlCode: f.controlCode } });
  if (f.testerId) and.push({ testerId: f.testerId });
  if (f.mine) and.push({ testerId: ctx.userId });
  if (f.awaitingMyReview) {
    and.push({ status: "PENDING_REVIEW", testerId: { not: ctx.userId }, control: { OR: [{ operatorId: null }, { operatorId: { not: ctx.userId } }] } });
    if (!can(ctx, "control.reviewTest")) and.push({ id: "__none__" });
  }
  if (f.failed) and.push(FAILING_WHERE);
  return { AND: and };
}

function testOrderBy(sort: string, dir: "asc" | "desc"): Prisma.ControlTestOrderByWithRelationInput[] {
  const primary = sort === "reviewedAt" ? { reviewedAt: { sort: dir, nulls: "last" as const } } : ({ [sort]: dir } as Prisma.ControlTestOrderByWithRelationInput);
  return sort === "testNumber" ? [primary] : [primary, { testNumber: "desc" }];
}

export async function listControlTests(ctx: RequestContext, rawQuery: unknown = {}) {
  requirePermission(ctx, "control.view");
  const query = parse(testListQuerySchema, rawQuery);
  const where = testScopeWhere(ctx, query);
  const db = getDb();
  const [total, rows] = await Promise.all([
    db.controlTest.count({ where }),
    db.controlTest.findMany({ where, select: TEST_LIST_SELECT, orderBy: testOrderBy(query.sort, query.dir), skip: (query.page - 1) * query.pageSize, take: query.pageSize }),
  ]);
  return { rows, total, page: query.page, pageSize: query.pageSize, sort: query.sort, dir: query.dir };
}

/** All matching tests for export, capped, through the same filter as the register. Audited. */
export async function exportControlTests(ctx: RequestContext, rawFilters: unknown, limit = 10_000) {
  requirePermission(ctx, "control.view");
  requirePermission(ctx, "control.export");
  const filters = parse(testFilterSchema, rawFilters);
  const db = getDb();
  const rows = await db.controlTest.findMany({
    where: testScopeWhere(ctx, filters),
    select: { ...TEST_LIST_SELECT, sampleSize: true, exceptionsFound: true, evidenceReference: true },
    orderBy: { testNumber: "asc" },
    take: limit,
  });
  await db.$transaction((tx) =>
    recordAudit(tx, ctx, { action: "control_test.exported", recordType: "ControlTestRegister", recordId: ctx.organizationId, newValues: { format: "csv", rowCount: rows.length, filters } }),
  );
  return rows;
}

/** The deficiency finding number of a result, when the caller can see the finding. */
export function visibleDeficiency(ctx: RequestContext, result: { deficiencyFinding: ({ findingNumber: string } & Parameters<typeof canViewFinding>[1]) | null } | null): string | null {
  const f = result?.deficiencyFinding;
  return f && canViewFinding(ctx, f) ? f.findingNumber : null;
}

// ───────────────────────────── Detail ─────────────────────────────

export async function getControlTestDetail(ctx: RequestContext, testNumber: string) {
  const db = getDb();
  const base = await loadTest(db, ctx, { testNumber });
  const test = await db.controlTest.findUniqueOrThrow({
    where: { id: base.id },
    include: {
      control: { select: { id: true, controlCode: true, name: true, operatorId: true, ownerId: true, operator: PERSON, owner: PERSON } },
      plan: { select: { id: true, frequency: true, procedure: true, isActive: true } },
      tester: PERSON,
      reviewer: PERSON,
      result: { include: { deficiencyFinding: { select: { ...FINDING_ACCESS_SELECT, id: true, findingNumber: true, status: true, remediation: { select: { actionNumber: true, status: true, ownerId: true } } } } } },
      failedExceptionControls: { select: { exception: { select: { exceptionNumber: true } } } },
    },
  });
  const isTester = test.testerId === ctx.userId && can(ctx, "control.test");
  const draft = test.status === "DRAFT";
  const reviewBlocker = test.status === "PENDING_REVIEW" ? reviewBlockerFor(ctx, test, test.control.operatorId) : null;
  const { result, failedExceptionControls, ...rest } = test;
  return {
    test: rest,
    result: result ? { ...result, deficiencyFinding: result.deficiencyFinding && canViewFinding(ctx, result.deficiencyFinding) ? result.deficiencyFinding : null, deficiencyHidden: !!result.deficiencyFinding && !canViewFinding(ctx, result.deficiencyFinding) } : null,
    exceptionsFlagged: failedExceptionControls.length,
    issues: draft ? submissionIssues(test) : [],
    fails: testFails(test.designConclusion, test.operatingConclusion),
    overall: overallEffectiveness(test.designConclusion, test.operatingConclusion),
    can: {
      edit: isTester && draft,
      submit: isTester && draft,
      cancel: draft && (isTester || can(ctx, "control.planTests")),
      review: test.status === "PENDING_REVIEW" && reviewBlocker === null,
    },
    reviewBlocker,
  };
}
export type ControlTestDetail = Awaited<ReturnType<typeof getControlTestDetail>>;

export async function listControlTestActivity(ctx: RequestContext, testId: string, take = 200) {
  const db = getDb();
  await loadTest(db, ctx, { id: testId });
  return db.auditEvent.findMany({ where: { organizationId: ctx.organizationId, recordType: "ControlTest", recordId: testId }, orderBy: [{ occurredAt: "desc" }, { id: "desc" }], take });
}

/** The people and controls the test forms offer. */
export async function getTestFormOptions(ctx: RequestContext) {
  requirePermission(ctx, "control.view");
  const db = getDb();
  const [people, controls] = await Promise.all([
    db.user.findMany({ where: { organizationId: ctx.organizationId, isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true, title: true } }),
    db.control.findMany({ where: { organizationId: ctx.organizationId, implementationStatus: { not: "RETIRED" } }, orderBy: { controlCode: "asc" }, select: { id: true, controlCode: true, name: true, operatorId: true } }),
  ]);
  return { people, controls };
}

// ───────────────────────────── Schedule and results ─────────────────────────────

type Latest = { testNumber: string; design: EffectivenessState; operating: EffectivenessState; overall: EffectivenessState; reviewedAt: Date; periodEnd: Date; ruleVersion: string };

/** The newest reviewed result of each control, for other domains (the assessment wizard). */
export async function latestReviewedResults(db: Db | Tx, organizationId: string, controlIds: readonly string[]): Promise<Map<string, Latest>> {
  if (controlIds.length === 0) return new Map();
  const rows = await db.controlTestResult.findMany({
    where: { organizationId, controlId: { in: [...controlIds] } },
    orderBy: [{ reviewedAt: "desc" }, { id: "desc" }],
    select: { controlId: true, designResult: true, operatingResult: true, overallResult: true, reviewedAt: true, periodEnd: true, ruleVersion: true, test: { select: { testNumber: true } } },
  });
  const newest = newestPerControl(rows);
  return new Map(
    [...newest].map(([id, r]) => [id, { testNumber: r.test.testNumber, design: r.designResult, operating: r.operatingResult, overall: r.overallResult, reviewedAt: r.reviewedAt, periodEnd: r.periodEnd, ruleVersion: r.ruleVersion }]),
  );
}

/** The newest reviewed result of each listed control, for pages such as the assessment wizard. Empty without `control.view`. */
export async function latestResultsForControls(ctx: RequestContext, controlIds: readonly string[]) {
  if (!can(ctx, "control.view")) return new Map<string, Latest>();
  return latestReviewedResults(getDb(), ctx.organizationId, controlIds.filter((id) => ID_FORMAT.safeParse(id).success));
}

async function schedules(db: Db, organizationId: string, controlIds: readonly string[], today: Date) {
  const plans = await db.controlTestPlan.findMany({ where: { organizationId, controlId: { in: [...controlIds] }, isActive: true }, include: { tester: { select: { id: true, name: true } } } });
  const newest = await db.controlTest.groupBy({ by: ["planId"], where: { organizationId, planId: { in: plans.map((p) => p.id) }, status: "REVIEWED" }, _max: { periodEnd: true } });
  const lastEnd = new Map(newest.map((n) => [n.planId, n._max.periodEnd]));
  return new Map(
    plans.map((p) => {
      const due = nextTestDue(p, lastEnd.get(p.id) ?? null);
      return [p.controlId, { plan: p, due, state: dueState(due, today) as DueState }];
    }),
  );
}

/** The Testing tab of a control: its plan and schedule, its newest result and its tests. */
export async function getControlTesting(ctx: RequestContext, controlId: string, now: Date = new Date()) {
  const db = getDb();
  const control = await findControlForTesting(db, ctx, { id: controlId });
  const today = todayUtc(now);
  const [schedule, latest, tests, deficiencies] = await Promise.all([
    schedules(db, ctx.organizationId, [control.id], today),
    latestReviewedResults(db, ctx.organizationId, [control.id]),
    db.controlTest.findMany({ where: { controlId: control.id, organizationId: ctx.organizationId }, select: TEST_LIST_SELECT, orderBy: { testNumber: "desc" }, take: 50 }),
    db.controlDeficiencyDetail.count({ where: { controlId: control.id, finding: { status: { not: "CLOSED" } } } }),
  ]);
  const retired = await db.controlTestPlan.count({ where: { controlId: control.id, isActive: false } });
  return {
    control,
    schedule: schedule.get(control.id) ?? null,
    retiredPlans: retired,
    latest: latest.get(control.id) ?? null,
    tests,
    openDeficiencies: deficiencies,
    can: {
      plan: can(ctx, "control.planTests"),
      test: can(ctx, "control.test") && testerBlocker(ctx.userId, control.operatorId) === null && control.implementationStatus !== "RETIRED",
      operatesControl: control.operatorId === ctx.userId,
    },
  };
}
export type ControlTesting = Awaited<ReturnType<typeof getControlTesting>>;

/**
 * The control testing overview (plan section 5.6): per control, its plan and due state and its
 * newest design, operating and overall results, in separate columns. A control never tested is
 * counted as not tested, never as effective or as zero.
 */
export async function getTestingOverview(ctx: RequestContext, now: Date = new Date()) {
  requirePermission(ctx, "control.view");
  const db = getDb();
  const today = todayUtc(now);
  const controls = await db.control.findMany({
    where: { organizationId: ctx.organizationId, implementationStatus: { not: "RETIRED" } },
    orderBy: { controlCode: "asc" },
    select: { id: true, controlCode: true, name: true, keyControl: true, soxRelevant: true, owner: { select: { name: true } } },
  });
  const ids = controls.map((c) => c.id);
  const [schedule, latest, openDeficiencies, pendingReview] = await Promise.all([
    schedules(db, ctx.organizationId, ids, today),
    latestReviewedResults(db, ctx.organizationId, ids),
    db.controlDeficiencyDetail.groupBy({ by: ["controlId"], where: { organizationId: ctx.organizationId, finding: { status: { not: "CLOSED" } } }, _count: { _all: true } }),
    db.controlTest.count({ where: { organizationId: ctx.organizationId, status: "PENDING_REVIEW" } }),
  ]);
  const deficiencyCount = new Map(openDeficiencies.map((d) => [d.controlId, d._count._all]));
  const rows = controls.map((c) => ({ ...c, schedule: schedule.get(c.id) ?? null, latest: latest.get(c.id) ?? null, openDeficiencies: deficiencyCount.get(c.id) ?? 0 }));
  const count = (pred: (r: (typeof rows)[number]) => boolean) => rows.filter(pred).length;
  const tally = (pick: (l: Latest) => EffectivenessState) =>
    Object.fromEntries((["EFFECTIVE", "PARTIALLY_EFFECTIVE", "INEFFECTIVE"] as const).map((s) => [s, count((r) => !!r.latest && pick(r.latest) === s)])) as Record<"EFFECTIVE" | "PARTIALLY_EFFECTIVE" | "INEFFECTIVE", number>;
  return {
    rows,
    counts: {
      controls: rows.length,
      withPlan: count((r) => !!r.schedule),
      withoutPlan: count((r) => !r.schedule),
      overdue: count((r) => r.schedule?.state === "OVERDUE"),
      dueSoon: count((r) => r.schedule?.state === "DUE_SOON"),
      neverTested: count((r) => !r.latest),
      pendingReview,
      design: tally((l) => l.design),
      operating: tally((l) => l.operating),
      designNotTested: count((r) => !r.latest || r.latest.design === "NOT_TESTED"),
      operatingNotTested: count((r) => !r.latest || r.latest.operating === "NOT_TESTED"),
    },
    ruleVersion: EFFECTIVENESS_RULE_VERSION,
  };
}

/** For My Work: tests the caller has to finish (drafts, including returned ones) and tests waiting for the caller's review. */
export async function listMyControlTests(ctx: RequestContext, limit: number) {
  if (!can(ctx, "control.view")) return { drafts: 0, awaitingReview: 0, rows: [] };
  const db = getDb();
  const mine = testScopeWhere(ctx, { mine: true, status: "DRAFT" });
  const review = testScopeWhere(ctx, { awaitingMyReview: true });
  const [drafts, awaitingReview, rows] = await Promise.all([
    can(ctx, "control.test") ? db.controlTest.count({ where: mine }) : 0,
    can(ctx, "control.reviewTest") ? db.controlTest.count({ where: review }) : 0,
    db.controlTest.findMany({
      where: { OR: [...(can(ctx, "control.test") ? [mine] : []), ...(can(ctx, "control.reviewTest") ? [review] : []), { id: "__none__" }] },
      select: TEST_LIST_SELECT,
      orderBy: [{ submittedAt: { sort: "asc", nulls: "last" } }, { testNumber: "asc" }],
      take: limit,
    }),
  ]);
  return { drafts, awaitingReview, rows };
}
