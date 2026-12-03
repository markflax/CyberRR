import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { WorkflowRecordType } from "@/generated/prisma/enums";
import { recordAudit } from "@/server/audit/audit";
import { can, requirePermission, type RequestContext } from "@/server/authz/authorize";
import { canonicalJson, contentSha256 } from "@/server/canonical";
import { getDb, type Tx } from "@/server/db";
import { decisionProblem, decisionSchema, nextVersion } from "@/server/domains/methodology/rules";
import { conflict, forbidden, notFound, validation, workflow } from "@/server/errors";
import { parse, text } from "@/server/validation";
import { parseDefinition } from "./definition";
import { WORKFLOW_RECORD_TYPES } from "./registry";

/**
 * Approval definitions are configuration under ADR-015: a change is a proposal, activated only by a
 * different person holding `workflow.approve`. Activation supersedes the version in force in the
 * same transaction. Runs already in progress keep the version and the steps they were routed with.
 */

const proposalSchema = z.object({
  recordType: z.enum(WorkflowRecordType),
  definition: text(2, 50_000),
  changeSummary: text(10, 2000),
});

export function canViewWorkflowDefinitions(ctx: RequestContext): boolean {
  return can(ctx, "workflow.manage") || can(ctx, "workflow.approve");
}

export async function listWorkflowDefinitions(ctx: RequestContext) {
  if (!canViewWorkflowDefinitions(ctx)) throw forbidden();
  const rows = await getDb().workflowDefinitionVersion.findMany({
    where: { organizationId: ctx.organizationId },
    orderBy: [{ recordType: "asc" }, { version: "desc" }],
    select: {
      id: true,
      recordType: true,
      version: true,
      status: true,
      definition: true,
      definitionSha256: true,
      changeSummary: true,
      effectiveFrom: true,
      createdAt: true,
      approvedAt: true,
      rejectedAt: true,
      decisionRationale: true,
      createdById: true,
      createdBy: { select: { name: true } },
      approvedBy: { select: { name: true } },
      rejectedBy: { select: { name: true } },
      _count: { select: { instances: true } },
    },
  });
  return rows.map((r) => ({
    ...r,
    recordTypeLabel: WORKFLOW_RECORD_TYPES[r.recordType].descriptor.label,
    definitionText: JSON.stringify(r.definition, null, 2),
  }));
}

export async function proposeWorkflowDefinition(ctx: RequestContext, raw: unknown) {
  requirePermission(ctx, "workflow.manage");
  const input = parse(proposalSchema, raw);
  let json: unknown;
  try {
    json = JSON.parse(input.definition);
  } catch {
    throw validation("The definition is not valid JSON.", [{ path: "definition", message: "Enter the definition as JSON." }]);
  }
  const { descriptor } = WORKFLOW_RECORD_TYPES[input.recordType];
  const parsed = parseDefinition(json, descriptor);
  if (!parsed.ok) {
    throw validation("The definition needs attention.", parsed.problems.map((message) => ({ path: "definition", message })));
  }
  const sha = contentSha256(parsed.definition);
  const db = getDb();
  return db.$transaction(async (tx: Tx) => {
    const existing = await tx.workflowDefinitionVersion.findMany({
      where: { organizationId: ctx.organizationId, recordType: input.recordType },
      select: { version: true, status: true, definitionSha256: true },
    });
    if (existing.some((e) => e.status === "PENDING_APPROVAL")) {
      throw conflict("A proposal for this workflow is already awaiting approval. Decide it first.");
    }
    if (existing.some((e) => e.status === "ACTIVE" && e.definitionSha256 === sha)) {
      throw validation("This definition is the one already in force.", [{ path: "definition", message: "Change the definition before proposing it." }]);
    }
    const version = nextVersion(existing.map((e) => e.version));
    const created = await tx.workflowDefinitionVersion.create({
      data: {
        organizationId: ctx.organizationId,
        recordType: input.recordType,
        version,
        status: "PENDING_APPROVAL",
        definition: JSON.parse(canonicalJson(parsed.definition)) as Prisma.InputJsonValue,
        definitionSha256: sha,
        changeSummary: input.changeSummary,
        createdById: ctx.userId,
      },
      select: { id: true, version: true },
    });
    await recordAudit(tx, ctx, {
      action: "workflow.definition_proposed",
      recordType: "WorkflowDefinitionVersion",
      recordId: created.id,
      recordLabel: `${descriptor.label} workflow v${version}`,
      newValues: { recordType: input.recordType, version, status: "PENDING_APPROVAL", definitionSha256: sha },
      rationale: input.changeSummary,
    });
    return created;
  });
}

export async function decideWorkflowDefinition(ctx: RequestContext, versionId: string, raw: unknown) {
  requirePermission(ctx, "workflow.approve");
  const input = parse(decisionSchema, raw);
  const id = parse(z.string().min(1).max(64), versionId);
  const db = getDb();
  const row = await db.workflowDefinitionVersion.findFirst({
    where: { id, organizationId: ctx.organizationId },
    select: { id: true, recordType: true, version: true, status: true, createdById: true, definition: true },
  });
  if (!row) throw notFound("Workflow definition");
  const problem = decisionProblem(row, ctx.userId);
  if (problem === "NOT_PENDING") throw conflict("This proposal has already been decided. Reload the page.");
  if (problem === "SELF") throw forbidden("You proposed this change, so someone else must decide it.");
  const { descriptor } = WORKFLOW_RECORD_TYPES[row.recordType];
  const label = `${descriptor.label} workflow v${row.version}`;
  const now = new Date();

  if (input.decision === "REJECT") {
    return db.$transaction(async (tx: Tx) => {
      const rejected = await tx.workflowDefinitionVersion.updateMany({
        where: { id: row.id, status: "PENDING_APPROVAL" },
        data: { status: "REJECTED", rejectedById: ctx.userId, rejectedAt: now, decisionRationale: input.rationale },
      });
      if (rejected.count !== 1) throw conflict("This proposal has already been decided. Reload the page.");
      await recordAudit(tx, ctx, {
        action: "workflow.definition_rejected",
        recordType: "WorkflowDefinitionVersion",
        recordId: row.id,
        recordLabel: label,
        previousValues: { status: "PENDING_APPROVAL" },
        newValues: { status: "REJECTED" },
        rationale: input.rationale,
      });
      return { id: row.id, version: row.version, decision: "REJECTED" as const };
    });
  }

  // Approving re-checks the stored definition against the record type as it is now.
  const checked = parseDefinition(row.definition, descriptor);
  if (!checked.ok) throw workflow(`This proposal cannot be activated: ${checked.problems.join(" ")}`);

  return db.$transaction(async (tx: Tx) => {
    const previous = await tx.workflowDefinitionVersion.findFirst({
      where: { organizationId: ctx.organizationId, recordType: row.recordType, isActive: true },
      select: { id: true, version: true },
    });
    // Supersede first: the partial unique index allows one active version per record type.
    await tx.workflowDefinitionVersion.updateMany({
      where: { organizationId: ctx.organizationId, recordType: row.recordType, isActive: true },
      data: { isActive: false, status: "SUPERSEDED" },
    });
    const activated = await tx.workflowDefinitionVersion.updateMany({
      where: { id: row.id, status: "PENDING_APPROVAL" },
      data: { status: "ACTIVE", isActive: true, effectiveFrom: now, approvedById: ctx.userId, approvedAt: now, decisionRationale: input.rationale },
    });
    if (activated.count !== 1) throw conflict("This proposal has already been decided. Reload the page.");
    await recordAudit(tx, ctx, {
      action: "workflow.definition_approved",
      recordType: "WorkflowDefinitionVersion",
      recordId: row.id,
      recordLabel: label,
      previousValues: { status: "PENDING_APPROVAL", activeVersion: previous?.version ?? null },
      newValues: { status: "ACTIVE", activeVersion: row.version },
      rationale: input.rationale,
    });
    return { id: row.id, version: row.version, decision: "APPROVED" as const };
  });
}

/** The definitions an organization starts with, as stored: canonical JSON and its hash. Used by bootstrap. */
export async function createDefaultWorkflowDefinitions(tx: Tx, organizationId: string, now: Date = new Date()) {
  for (const [recordType, entry] of Object.entries(WORKFLOW_RECORD_TYPES) as [WorkflowRecordType, (typeof WORKFLOW_RECORD_TYPES)[WorkflowRecordType]][]) {
    await tx.workflowDefinitionVersion.create({
      data: {
        organizationId,
        recordType,
        version: 1,
        status: "ACTIVE",
        isActive: true,
        definition: JSON.parse(canonicalJson(entry.defaultDefinition)) as Prisma.InputJsonValue,
        definitionSha256: contentSha256(entry.defaultDefinition),
        changeSummary: entry.changeSummary,
        effectiveFrom: now,
      },
    });
  }
}
