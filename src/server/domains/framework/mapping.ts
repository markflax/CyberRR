import type { Prisma } from "@/generated/prisma/client";
import type { RoleKey } from "@/generated/prisma/enums";
import { MAPPING_DISCLAIMER, type Coverage } from "@/lib/frameworks";
import { roleLabel } from "@/lib/roles";
import { recordAudit } from "@/server/audit/audit";
import { can, requirePermission, type RequestContext } from "@/server/authz/authorize";
import { getDb, type Db, type Tx } from "@/server/db";
import { conflict, notFound, validation, workflow } from "@/server/errors";
import { stepDecisionSchema } from "@/server/domains/policy/schemas";
import { excludedParties, route, stepAuthority } from "@/server/platform/workflow/definition";
import { authoritiesUsed, delegationsInForce } from "@/server/platform/workflow/delegation";
import { activeDefinition, decideStep, endOpenRun, startRun } from "@/server/platform/workflow/engine";
import { parse } from "@/server/validation";
import { mappingSubmissionProblems, strongestCoverage } from "./rules";
import { idSchema, mappingActionSchema, mappingCreateSchema, mappingFilterSchema, mappingReasonSchema, mappingUpdateSchema, type MappingFilters } from "./schemas";
import { MAPPING_WORKFLOW } from "./workflow";

/**
 * Control-to-requirement mappings (G10, ADR-031). A mapping is a judgment that a control covers a
 * requirement to a stated degree, with a rationale. It is not evidence of compliance, and every
 * display says so.
 *
 * - Drafted and edited with `framework.map`, only against a requirement of an active version, one
 *   open mapping per control and requirement.
 * - Submitted through the workflow engine (record type CONTROL_MAPPING). Decided with
 *   `framework.approveMapping` by someone who did not write or submit it and does not own the
 *   control; enforced here, in the engine and in the database.
 * - Revising an approved mapping takes it back to draft; a mapping in review can be withdrawn the
 *   same way. Retiring ends it, with a reason. Mappings on superseded versions stay readable.
 * - Every mutation is audited in its transaction under record type ControlRequirementMapping.
 */

const AUDIT_TYPE = "ControlRequirementMapping";
const PERSON = { select: { id: true, name: true } } as const;
const stale = () => conflict("This mapping was changed by someone else while you were working on it. Reload the page and try again.");

function requireMappingView(ctx: RequestContext) {
  requirePermission(ctx, "framework.view");
  requirePermission(ctx, "control.view");
}

const MAPPING_CORE = {
  id: true,
  organizationId: true,
  coverage: true,
  rationale: true,
  status: true,
  rowVersion: true,
  createdById: true,
  lastEditedById: true,
  createdAt: true,
  updatedAt: true,
  approvedAt: true,
  retiredAt: true,
  retirementReason: true,
  control: { select: { id: true, controlCode: true, name: true, ownerId: true } },
  requirement: {
    select: {
      id: true,
      identifier: true,
      title: true,
      frameworkVersion: { select: { id: true, label: true, status: true, framework: { select: { id: true, key: true, name: true, kind: true } } } },
    },
  },
} as const satisfies Prisma.ControlRequirementMappingSelect;

type MappingCore = Prisma.ControlRequirementMappingGetPayload<{ select: typeof MAPPING_CORE }>;

const labelOf = (m: Pick<MappingCore, "control" | "requirement">) =>
  `${m.control.controlCode} → ${m.requirement.frameworkVersion.framework.name} ${m.requirement.identifier}`;

async function lockMapping(tx: Tx, ctx: RequestContext, mappingId: string): Promise<MappingCore> {
  requireMappingView(ctx);
  const id = idSchema.safeParse(mappingId);
  if (!id.success) throw notFound("Mapping");
  const found = await tx.controlRequirementMapping.findFirst({ where: { id: id.data, organizationId: ctx.organizationId }, select: { id: true } });
  if (!found) throw notFound("Mapping");
  await tx.$queryRaw`SELECT 1 FROM "ControlRequirementMapping" WHERE "id" = ${found.id} FOR UPDATE`;
  return tx.controlRequirementMapping.findFirstOrThrow({ where: { id: found.id }, select: MAPPING_CORE });
}

function requireRowVersion(m: { rowVersion: number }, expected: number) {
  if (m.rowVersion !== expected) throw stale();
}

// ───────────────────────────── Draft ─────────────────────────────

/** Drafts a mapping of a control to a requirement of an active version. */
export async function createMapping(ctx: RequestContext, raw: unknown) {
  requireMappingView(ctx);
  requirePermission(ctx, "framework.map");
  const input = parse(mappingCreateSchema, raw);
  const db = getDb();
  const [control, requirement] = await Promise.all([
    db.control.findFirst({ where: { id: input.controlId, organizationId: ctx.organizationId }, select: { id: true, controlCode: true } }),
    db.frameworkRequirement.findFirst({
      where: { id: input.requirementId, organizationId: ctx.organizationId },
      select: { id: true, identifier: true, frameworkVersion: { select: { status: true, label: true, framework: { select: { name: true } } } } },
    }),
  ]);
  if (!control) throw validation("Some fields need attention.", [{ path: "controlId", message: "Choose a control of this organization." }]);
  if (!requirement) throw notFound("Requirement");
  if (requirement.frameworkVersion.status !== "ACTIVE") throw workflow("Map requirements of the active version. This version is not active.");
  return db.$transaction(async (tx) => {
    const open = await tx.controlRequirementMapping.findFirst({ where: { controlId: control.id, requirementId: requirement.id, status: { not: "RETIRED" } }, select: { id: true } });
    if (open) throw conflict("This control is already mapped to this requirement. Open that mapping instead.");
    const m = await tx.controlRequirementMapping.create({
      data: {
        organizationId: ctx.organizationId,
        controlId: control.id,
        requirementId: requirement.id,
        coverage: input.coverage,
        rationale: input.rationale,
        createdById: ctx.userId,
        lastEditedById: ctx.userId,
      },
      select: { id: true },
    });
    await recordAudit(tx, ctx, {
      action: "mapping.created",
      recordType: AUDIT_TYPE,
      recordId: m.id,
      recordLabel: `${control.controlCode} → ${requirement.frameworkVersion.framework.name} ${requirement.identifier}`,
      newValues: { control: control.controlCode, requirement: requirement.identifier, version: requirement.frameworkVersion.label, coverage: input.coverage, rationale: input.rationale, status: "DRAFT" },
    });
    return m;
  });
}

/** Changes a draft's coverage and rationale. */
export async function updateMapping(ctx: RequestContext, mappingId: string, raw: unknown) {
  const input = parse(mappingUpdateSchema, raw);
  return getDb().$transaction(async (tx) => {
    const m = await lockMapping(tx, ctx, mappingId);
    requirePermission(ctx, "framework.map");
    requireRowVersion(m, input.rowVersion);
    if (m.status !== "DRAFT") throw workflow("Only a draft mapping can be edited. Revise it first.");
    if (m.coverage === input.coverage && (m.rationale ?? null) === input.rationale) return { id: m.id };
    await tx.controlRequirementMapping.update({
      where: { id: m.id },
      data: { coverage: input.coverage, rationale: input.rationale, lastEditedById: ctx.userId, rowVersion: { increment: 1 } },
    });
    await recordAudit(tx, ctx, {
      action: "mapping.updated",
      recordType: AUDIT_TYPE,
      recordId: m.id,
      recordLabel: labelOf(m),
      previousValues: { coverage: m.coverage, rationale: m.rationale },
      newValues: { coverage: input.coverage, rationale: input.rationale },
    });
    return { id: m.id };
  });
}

// ───────────────────────────── Approval ─────────────────────────────

function mappingContent(m: MappingCore) {
  return {
    control: { id: m.control.id, code: m.control.controlCode, name: m.control.name },
    requirement: { id: m.requirement.id, identifier: m.requirement.identifier, framework: m.requirement.frameworkVersion.framework.key, version: m.requirement.frameworkVersion.label },
    coverage: m.coverage,
    rationale: m.rationale,
  };
}

async function eligibleApproverCount(tx: Tx, ctx: RequestContext, roles: readonly RoleKey[], excluded: readonly string[]) {
  return tx.user.count({
    where: { organizationId: ctx.organizationId, isActive: true, id: { notIn: [...excluded] }, roles: { some: { organizationId: ctx.organizationId, role: { in: [...roles] } } } },
  });
}

/** Sends a draft for approval through the active mapping workflow. */
export async function submitMapping(ctx: RequestContext, mappingId: string, raw: unknown, now: Date = new Date()) {
  const input = parse(mappingActionSchema, raw);
  return getDb().$transaction(async (tx) => {
    const m = await lockMapping(tx, ctx, mappingId);
    requirePermission(ctx, "framework.map");
    requireRowVersion(m, input.rowVersion);
    if (m.status !== "DRAFT") throw workflow("Only a draft mapping can be submitted for approval.");
    const definition = await activeDefinition(tx, ctx.organizationId, "CONTROL_MAPPING");
    const issues = mappingSubmissionProblems(definition.definition, { coverage: m.coverage, rationale: m.rationale, versionStatus: m.requirement.frameworkVersion.status });
    if (issues.length) throw validation("This mapping is not ready to submit.", issues);
    const facts = { coverage: m.coverage, frameworkKind: m.requirement.frameworkVersion.framework.kind };
    const parties = { SUBMITTER: ctx.userId, AUTHOR: [m.createdById, m.lastEditedById], OWNER: m.control.ownerId };
    const routed = route(definition.definition, MAPPING_WORKFLOW, facts);
    if (!routed.ok) throw workflow(routed.problems.join(" "));
    const excluded = excludedParties(definition.definition, parties);
    for (const step of routed.stages.flatMap((s) => s.steps)) {
      if ((await eligibleApproverCount(tx, ctx, step.eligibleRoles, excluded)) === 0) {
        throw workflow(`No one can decide "${step.label}": it needs an active ${step.eligibleRoles.map(roleLabel).join(" or ")} who did not write or submit this mapping and does not own the control.`);
      }
    }
    const run = await startRun(tx, ctx, { subject: { type: "CONTROL_MAPPING", mappingId: m.id }, content: mappingContent(m), facts, parties, definition, now });
    await tx.controlRequirementMapping.update({ where: { id: m.id }, data: { status: "IN_REVIEW", rowVersion: { increment: 1 } } });
    await recordAudit(tx, ctx, {
      action: "mapping.submitted",
      recordType: AUDIT_TYPE,
      recordId: m.id,
      recordLabel: labelOf(m),
      previousValues: { status: "DRAFT" },
      newValues: {
        status: "IN_REVIEW",
        coverage: m.coverage,
        recordVersion: run.recordVersion.version,
        contentSha256: run.recordVersion.contentSha256,
        workflowDefinitionVersion: run.definitionVersion,
        steps: run.steps.map((s) => s.key),
      },
    });
    return { id: m.id, instanceId: run.instanceId };
  });
}

/** One decision on one mapping approval step. The caller must be able to see the mapping. */
export async function decideMappingStep(ctx: RequestContext, raw: unknown, now: Date = new Date()) {
  requireMappingView(ctx);
  const input = parse(stepDecisionSchema, raw);
  const db = getDb();
  const step = await db.approvalStep.findFirst({ where: { id: input.stepId, organizationId: ctx.organizationId }, select: { instance: { select: { mappingId: true } } } });
  const mappingId = step?.instance.mappingId;
  if (!mappingId) throw notFound("Approval step");
  requirePermission(ctx, "framework.approveMapping");
  return db.$transaction(async (tx) => {
    const m = await lockMapping(tx, ctx, mappingId);
    const decided = await decideStep(tx, ctx, { ...input, now });
    if (decided.subject.type !== "CONTROL_MAPPING" || decided.subject.mappingId !== m.id) throw notFound("Approval step");
    if (m.status !== "IN_REVIEW") throw conflict("This mapping is no longer in review. Reload the page.");
    if (m.requirement.frameworkVersion.status !== "ACTIVE") throw workflow("This requirement's version is no longer active, so the mapping cannot be approved. Retire it and map the current version instead.");
    const common = { recordType: AUDIT_TYPE, recordId: m.id, recordLabel: labelOf(m), rationale: input.rationale };
    await recordAudit(tx, ctx, {
      ...common,
      action: input.decision === "APPROVE" ? "mapping.step_approved" : "mapping.step_returned",
      newValues: {
        step: decided.step.key,
        stage: decided.step.stage,
        recordVersion: decided.recordVersion.version,
        contentSha256: decided.recordVersion.contentSha256,
        outcome: decided.outcome,
        ...(decided.onBehalfOf ? { onBehalfOf: { userId: decided.onBehalfOf.delegatorId, name: decided.onBehalfOf.delegatorName }, delegationId: decided.onBehalfOf.delegationId } : {}),
      },
    });
    if (decided.outcome === "APPROVED") {
      await tx.controlRequirementMapping.update({
        where: { id: m.id },
        data: { status: "APPROVED", approvedById: ctx.userId, approvedAt: now, approvedRecordVersionId: decided.recordVersion.id, rowVersion: { increment: 1 } },
      });
      await recordAudit(tx, ctx, {
        ...common,
        action: "mapping.approved",
        previousValues: { status: "IN_REVIEW" },
        newValues: { status: "APPROVED", coverage: m.coverage, recordVersion: decided.recordVersion.version, contentSha256: decided.recordVersion.contentSha256 },
      });
    } else if (decided.outcome === "RETURNED") {
      await tx.controlRequirementMapping.update({ where: { id: m.id }, data: { status: "DRAFT", rowVersion: { increment: 1 } } });
    }
    return { id: m.id, outcome: decided.outcome };
  });
}

/**
 * Takes a mapping in review or approved back to draft, with a reason. A run in progress ends and
 * its open steps are invalidated; an approval is cleared (it stays in the history).
 */
export async function reviseMapping(ctx: RequestContext, mappingId: string, raw: unknown, now: Date = new Date()) {
  const input = parse(mappingReasonSchema, raw);
  return getDb().$transaction(async (tx) => {
    const m = await lockMapping(tx, ctx, mappingId);
    requirePermission(ctx, "framework.map");
    requireRowVersion(m, input.rowVersion);
    if (m.status !== "IN_REVIEW" && m.status !== "APPROVED") throw workflow("Only a mapping in review or approved can be revised.");
    if (m.requirement.frameworkVersion.status !== "ACTIVE") throw workflow("This requirement's version is no longer active. Retire this mapping and map the current version instead.");
    const ended = m.status === "IN_REVIEW" ? await endOpenRun(tx, ctx.organizationId, { type: "CONTROL_MAPPING", mappingId: m.id }, now) : null;
    await tx.controlRequirementMapping.update({
      where: { id: m.id },
      data: { status: "DRAFT", approvedById: null, approvedAt: null, approvedRecordVersionId: null, rowVersion: { increment: 1 } },
    });
    await recordAudit(tx, ctx, {
      action: m.status === "IN_REVIEW" ? "mapping.withdrawn" : "mapping.revised",
      recordType: AUDIT_TYPE,
      recordId: m.id,
      recordLabel: labelOf(m),
      previousValues: { status: m.status },
      newValues: { status: "DRAFT", invalidatedSteps: ended?.invalidated ?? 0 },
      rationale: input.reason,
    });
    return { id: m.id };
  });
}

/** Ends a mapping, with a reason. It stays readable with its history. */
export async function retireMapping(ctx: RequestContext, mappingId: string, raw: unknown, now: Date = new Date()) {
  const input = parse(mappingReasonSchema, raw);
  return getDb().$transaction(async (tx) => {
    const m = await lockMapping(tx, ctx, mappingId);
    requirePermission(ctx, "framework.map");
    requireRowVersion(m, input.rowVersion);
    if (m.status === "RETIRED") throw conflict("This mapping is already retired. Reload the page.");
    const ended = m.status === "IN_REVIEW" ? await endOpenRun(tx, ctx.organizationId, { type: "CONTROL_MAPPING", mappingId: m.id }, now) : null;
    await tx.controlRequirementMapping.update({
      where: { id: m.id },
      data: { status: "RETIRED", retiredById: ctx.userId, retiredAt: now, retirementReason: input.reason, rowVersion: { increment: 1 } },
    });
    await recordAudit(tx, ctx, {
      action: "mapping.retired",
      recordType: AUDIT_TYPE,
      recordId: m.id,
      recordLabel: labelOf(m),
      previousValues: { status: m.status },
      newValues: { status: "RETIRED", invalidatedSteps: ended?.invalidated ?? 0 },
      rationale: input.reason,
    });
    return { id: m.id };
  });
}

// ───────────────────────────── Reading ─────────────────────────────

const RUN_SELECT = {
  id: true,
  status: true,
  currentStage: true,
  submittedAt: true,
  completedAt: true,
  excludedPartyIds: true,
  submittedBy: PERSON,
  definitionVersion: { select: { version: true } },
  recordVersion: { select: { id: true, version: true, contentSha256: true, createdAt: true } },
  steps: {
    orderBy: [{ stage: "asc" }, { createdAt: "asc" }],
    select: {
      id: true,
      stage: true,
      stageLabel: true,
      key: true,
      label: true,
      eligibleRoles: true,
      escalationRoles: true,
      slaDays: true,
      status: true,
      activatedAt: true,
      slaDueAt: true,
      decidedAt: true,
      recordVersionId: true,
      contentSha256: true,
      decision: {
        select: { decision: true, rationale: true, decidedAt: true, decidedById: true, onBehalfOfId: true, decidedBy: { select: { name: true } }, onBehalfOf: { select: { name: true } } },
      },
    },
  },
} as const satisfies Prisma.WorkflowInstanceSelect;

/**
 * One mapping as its page shows it: the control, the requirement (with where it went if its
 * version was superseded), approval runs with what the caller may decide, and what they may do.
 */
export async function getMappingDetail(ctx: RequestContext, mappingId: string, now: Date = new Date()) {
  requireMappingView(ctx);
  const id = idSchema.safeParse(mappingId);
  if (!id.success) throw notFound("Mapping");
  const db = getDb();
  const mapping = await db.controlRequirementMapping.findFirst({
    where: { id: id.data, organizationId: ctx.organizationId },
    select: {
      ...MAPPING_CORE,
      createdBy: PERSON,
      lastEditedBy: PERSON,
      approvedBy: PERSON,
      retiredBy: PERSON,
      control: { select: { id: true, controlCode: true, name: true, ownerId: true, owner: PERSON } },
      requirement: {
        select: {
          ...MAPPING_CORE.requirement.select,
          description: true,
          successors: { select: { relation: true, toRequirement: { select: { id: true, identifier: true, title: true, frameworkVersion: { select: { label: true, status: true } } } } } },
        },
      },
    },
  });
  if (!mapping) throw notFound("Mapping");
  const [runs, definition] = await Promise.all([
    db.workflowInstance.findMany({ where: { organizationId: ctx.organizationId, mappingId: mapping.id }, orderBy: { submittedAt: "desc" }, select: RUN_SELECT }),
    activeDefinition(db, ctx.organizationId, "CONTROL_MAPPING").catch(() => null),
  ]);
  const mayApprove = can(ctx, "framework.approveMapping");
  const delegations = mayApprove && runs.some((r) => r.status === "IN_PROGRESS") ? await delegationsInForce(db, ctx, "CONTROL_MAPPING", now) : [];
  const decorated = runs.map((run) => {
    const deciderIds = authoritiesUsed(run.steps.flatMap((s) => (s.decision ? [s.decision] : [])));
    return {
      ...run,
      steps: run.steps.map((s) => {
        const authority = mayApprove
          ? stepAuthority(ctx, s, { status: run.status, excludedPartyIds: run.excludedPartyIds, deciderIds }, delegations)
          : { blocker: "You cannot approve mappings.", onBehalfOf: null };
        return { ...s, overdue: s.status === "PENDING" && s.slaDueAt !== null && s.slaDueAt < now, blocker: authority.blocker, onBehalfOfName: authority.onBehalfOf?.delegatorName ?? null };
      }),
      excludedYou: run.excludedPartyIds.includes(ctx.userId),
    };
  });
  const map = can(ctx, "framework.map");
  const current = mapping.requirement.frameworkVersion.status === "ACTIVE";
  return {
    mapping,
    runs: decorated,
    current,
    submissionIssues:
      mapping.status === "DRAFT" && definition
        ? mappingSubmissionProblems(definition.definition, { coverage: mapping.coverage, rationale: mapping.rationale, versionStatus: mapping.requirement.frameworkVersion.status })
        : [],
    definition: definition ? { version: definition.version } : null,
    can: {
      edit: map && mapping.status === "DRAFT" && current,
      submit: map && mapping.status === "DRAFT" && current,
      revise: map && (mapping.status === "IN_REVIEW" || mapping.status === "APPROVED") && current,
      retire: map && mapping.status !== "RETIRED",
    },
  };
}

export type MappingDetail = Awaited<ReturnType<typeof getMappingDetail>>;

export async function listMappingActivity(ctx: RequestContext, mappingId: string, take = 200) {
  requireMappingView(ctx);
  const id = idSchema.safeParse(mappingId);
  if (!id.success) throw notFound("Mapping");
  const db = getDb();
  const m = await db.controlRequirementMapping.findFirst({ where: { id: id.data, organizationId: ctx.organizationId }, select: { id: true } });
  if (!m) throw notFound("Mapping");
  return db.auditEvent.findMany({
    where: { organizationId: ctx.organizationId, recordType: AUDIT_TYPE, recordId: m.id },
    orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
    take,
  });
}

const REGISTER_SELECT = {
  id: true,
  coverage: true,
  status: true,
  rationale: true,
  updatedAt: true,
  approvedAt: true,
  approvedBy: PERSON,
  control: { select: { id: true, controlCode: true, name: true } },
  requirement: {
    select: { id: true, identifier: true, title: true, frameworkVersion: { select: { label: true, status: true, licenceType: true, framework: { select: { key: true, name: true } } } } },
  },
} as const satisfies Prisma.ControlRequirementMappingSelect;

function registerWhere(ctx: RequestContext, f: MappingFilters): Prisma.ControlRequirementMappingWhereInput {
  return {
    organizationId: ctx.organizationId,
    ...(f.status ? { status: f.status } : { status: { not: "RETIRED" } }),
    ...(f.coverage ? { coverage: f.coverage } : {}),
    ...(f.controlId ? { controlId: f.controlId } : {}),
    requirement: {
      frameworkVersion: {
        ...(f.current === "yes" ? { status: "ACTIVE" } : {}),
        ...(f.framework ? { framework: { key: f.framework } } : {}),
      },
    },
    ...(f.q
      ? {
          OR: [
            { control: { controlCode: { contains: f.q, mode: "insensitive" } } },
            { control: { name: { contains: f.q, mode: "insensitive" } } },
            { requirement: { identifier: { contains: f.q, mode: "insensitive" } } },
            { requirement: { title: { contains: f.q, mode: "insensitive" } } },
          ],
        }
      : {}),
  };
}

/**
 * The mapping matrix and register. The matrix has a row per control with a mapping to an active
 * version and a column per framework: approved requirements, open (draft or in review) ones and the
 * strongest approved coverage. An empty cell is "not mapped", never "not covered".
 */
export async function getMappingMatrix(ctx: RequestContext, rawFilters: unknown = {}) {
  requireMappingView(ctx);
  const filters = parse(mappingFilterSchema, rawFilters);
  const db = getDb();
  const [frameworks, cells, rows] = await Promise.all([
    db.framework.findMany({
      where: { organizationId: ctx.organizationId, versions: { some: { status: "ACTIVE" } } },
      orderBy: { name: "asc" },
      select: { id: true, key: true, name: true, kind: true, applicability: { select: { status: true } }, versions: { where: { status: "ACTIVE" }, select: { label: true, requirementCount: true } } },
    }),
    db.controlRequirementMapping.findMany({
      where: { organizationId: ctx.organizationId, status: { not: "RETIRED" }, requirement: { frameworkVersion: { status: "ACTIVE" } } },
      select: { coverage: true, status: true, control: { select: { id: true, controlCode: true, name: true } }, requirement: { select: { frameworkVersion: { select: { frameworkId: true } } } } },
      take: 20_000,
    }),
    db.controlRequirementMapping.findMany({ where: registerWhere(ctx, filters), orderBy: [{ control: { controlCode: "asc" } }, { requirement: { sortOrder: "asc" } }], select: REGISTER_SELECT, take: 500 }),
  ]);
  const controls = new Map<string, { id: string; controlCode: string; name: string; cells: Map<string, { coverage: Coverage; status: string }[]> }>();
  for (const c of cells) {
    const row = controls.get(c.control.id) ?? { ...c.control, cells: new Map() };
    const fid = c.requirement.frameworkVersion.frameworkId;
    row.cells.set(fid, [...(row.cells.get(fid) ?? []), { coverage: c.coverage, status: c.status }]);
    controls.set(c.control.id, row);
  }
  const matrix = [...controls.values()]
    .sort((a, b) => a.controlCode.localeCompare(b.controlCode))
    .map((r) => ({
      control: { id: r.id, controlCode: r.controlCode, name: r.name },
      cells: frameworks.map((f) => {
        const list = r.cells.get(f.id) ?? [];
        return {
          frameworkId: f.id,
          approved: list.filter((m) => m.status === "APPROVED").length,
          open: list.filter((m) => m.status === "DRAFT" || m.status === "IN_REVIEW").length,
          strongest: strongestCoverage(list),
        };
      }),
    }));
  return { frameworks, matrix, rows, filters, disclaimer: MAPPING_DISCLAIMER, can: { export: can(ctx, "framework.export"), map: can(ctx, "framework.map") } };
}

/** The mappings of one control, for its page. */
export async function listControlMappings(ctx: RequestContext, controlId: string) {
  if (!can(ctx, "framework.view")) return null;
  return getDb().controlRequirementMapping.findMany({
    where: { organizationId: ctx.organizationId, controlId },
    orderBy: [{ status: "asc" }, { createdAt: "asc" }],
    select: REGISTER_SELECT,
  });
}

/**
 * The requirements a control is mapped to by approved mappings on active framework versions, as
 * identifiers only (never licensed titles), for the control deficiency record (G12). The caller
 * decides who may see the result.
 */
export async function approvedRequirementRefs(db: Db | Tx, organizationId: string, controlId: string) {
  const rows = await db.controlRequirementMapping.findMany({
    where: { organizationId, controlId, status: "APPROVED", requirement: { frameworkVersion: { status: "ACTIVE" } } },
    select: { requirement: { select: { identifier: true, frameworkVersion: { select: { label: true, framework: { select: { key: true, name: true } } } } } } },
  });
  return rows
    .map((r) => ({ framework: r.requirement.frameworkVersion.framework.name, frameworkKey: r.requirement.frameworkVersion.framework.key, version: r.requirement.frameworkVersion.label, identifier: r.requirement.identifier }))
    .sort((a, b) => a.framework.localeCompare(b.framework) || a.identifier.localeCompare(b.identifier, undefined, { numeric: true }));
}

/** Mappings for CSV export, through the register filter, capped. Audited. */
export async function exportMappings(ctx: RequestContext, rawFilters: unknown, limit = 10_000) {
  requireMappingView(ctx);
  requirePermission(ctx, "framework.export");
  const filters = parse(mappingFilterSchema, rawFilters);
  const db = getDb();
  const rows = await db.controlRequirementMapping.findMany({
    where: registerWhere(ctx, filters),
    orderBy: [{ control: { controlCode: "asc" } }, { requirement: { sortOrder: "asc" } }],
    select: REGISTER_SELECT,
    take: limit,
  });
  await db.$transaction((tx) =>
    recordAudit(tx, ctx, { action: "mapping.exported", recordType: "FrameworkMapping", recordId: ctx.organizationId, newValues: { format: "csv", rowCount: rows.length, filters } }),
  );
  return rows;
}

// ───────────────────────────── Approvals inbox ─────────────────────────────

/** Mapping approval steps waiting on the caller, as for policies: routed to one of their roles, or overdue and escalated to it. */
export async function listMyMappingApprovals(ctx: RequestContext, now: Date = new Date()) {
  if (!can(ctx, "framework.view") || !can(ctx, "control.view")) return [];
  const delegations = can(ctx, "framework.approveMapping") ? await delegationsInForce(getDb(), ctx, "CONTROL_MAPPING", now) : [];
  const lentRoles = [...new Set(delegations.flatMap((d) => d.delegatorRoles))];
  const steps = await getDb().approvalStep.findMany({
    where: {
      organizationId: ctx.organizationId,
      status: "PENDING",
      instance: { status: "IN_PROGRESS", subjectType: "CONTROL_MAPPING" },
      OR: [{ eligibleRoles: { hasSome: [...ctx.roles, ...lentRoles] } }, { escalationRoles: { hasSome: [...ctx.roles] }, slaDueAt: { lt: now } }],
    },
    orderBy: [{ slaDueAt: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }],
    select: {
      id: true,
      label: true,
      stageLabel: true,
      status: true,
      eligibleRoles: true,
      escalationRoles: true,
      slaDueAt: true,
      instance: {
        select: {
          status: true,
          excludedPartyIds: true,
          submittedAt: true,
          submittedBy: { select: { name: true } },
          decisions: { select: { decidedById: true, onBehalfOfId: true } },
          mapping: { select: { id: true, control: { select: { controlCode: true, name: true } }, requirement: { select: { identifier: true, frameworkVersion: { select: { framework: { select: { name: true } } } } } } } },
        },
      },
    },
    take: 200,
  });
  return steps.flatMap((s) => {
    const m = s.instance.mapping;
    if (!m) return [];
    const authority = can(ctx, "framework.approveMapping")
      ? stepAuthority(ctx, s, { status: s.instance.status, excludedPartyIds: s.instance.excludedPartyIds, deciderIds: authoritiesUsed(s.instance.decisions) }, delegations)
      : { blocker: "You cannot approve mappings.", onBehalfOf: null };
    const blocker = authority.blocker;
    const eligible = s.eligibleRoles.some((r) => ctx.roles.includes(r) || lentRoles.includes(r));
    if (eligible && blocker && !s.escalationRoles.some((r) => ctx.roles.includes(r))) return [];
    return [
      {
        stepId: s.id,
        mappingId: m.id,
        title: `${m.control.controlCode} → ${m.requirement.frameworkVersion.framework.name} ${m.requirement.identifier}`,
        controlName: m.control.name,
        step: s.label,
        stage: s.stageLabel,
        submittedBy: s.instance.submittedBy.name,
        submittedAt: s.instance.submittedAt,
        slaDueAt: s.slaDueAt,
        overdue: s.slaDueAt !== null && s.slaDueAt < now,
        escalated: !eligible || blocker !== null,
        blocker,
        onBehalfOfName: authority.onBehalfOf?.delegatorName ?? null,
      },
    ];
  });
}
