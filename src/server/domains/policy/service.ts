import type { Prisma } from "@/generated/prisma/client";
import type { PolicyVersionStatus, RoleKey } from "@/generated/prisma/enums";
import { roleLabel } from "@/lib/roles";
import { diff, recordAudit } from "@/server/audit/audit";
import {
  can,
  canOnPolicy,
  canViewException,
  canViewPolicy,
  EXCEPTION_ACCESS_SELECT,
  policyVisibilityWhere,
  requireOnPolicy,
  requirePermission,
  rolesCleared,
  type RequestContext,
} from "@/server/authz/authorize";
import type { Permission } from "@/server/authz/permissions";
import { contentSha256 } from "@/server/canonical";
import { getDb, type Db, type Tx } from "@/server/db";
import { allocateIdentifier } from "@/server/domains/ids";
import { conflict, notFound, validation, workflow } from "@/server/errors";
import { excludedParties, route, stepAuthority } from "@/server/platform/workflow/definition";
import { authoritiesUsed, delegationsInForce } from "@/server/platform/workflow/delegation";
import { activeDefinition, decideStep, endOpenRun, startRun } from "@/server/platform/workflow/engine";
import { parse, toDate, toDateOrNull, todayUtc } from "@/server/validation";
import {
  campaignDueProblem,
  contentEditable,
  inAudience,
  POLICY_REVIEW_SOON_DAYS,
  policyFacts,
  policyMaterialContent,
  reviewOverdue,
  submissionProblems,
  type PolicyContentSource,
} from "./rules";
import {
  acknowledgeSchema,
  closeCampaignSchema,
  launchCampaignSchema,
  controlLinkSchema,
  createPolicySchema,
  documentPatchSchema,
  draftSchema,
  policyFilterSchema,
  policyListQuerySchema,
  policyNumberSchema,
  stepDecisionSchema,
  versionActionSchema,
  withdrawSchema,
  type PolicyFilters,
} from "./schemas";
import { POLICY_APPROVER_ROLES, POLICY_WORKFLOW } from "./workflow";

/**
 * The Policy Library (G5, ADR-026): governed documents and their versions, approved through the
 * workflow engine and published into force.
 *
 * - A document's content lives in versions. One version at a time is open (draft, in review or
 *   approved); one at a time is published. Publishing supersedes the previous one.
 * - Submitting snapshots the material content into a record version and routes it with the active
 *   approval definition. Decisions bind to that record version and its hash. Editing a version in
 *   review is a material change: it ends the run, invalidates its open steps and returns the
 *   version to draft.
 * - The approver is never the submitter, an author or the owner. Enforced here, in the engine and
 *   in the database.
 * - Every mutation is audited in its transaction under the document (record type PolicyDocument).
 */

const AUDIT_TYPE = "PolicyDocument";

const DOCUMENT_SELECT = {
  id: true,
  organizationId: true,
  policyNumber: true,
  title: true,
  documentType: true,
  ownerId: true,
  classification: true,
  createdById: true,
  rowVersion: true,
  createdAt: true,
  updatedAt: true,
  owner: { select: { id: true, name: true, title: true } },
} as const satisfies Prisma.PolicyDocumentSelect;

const VERSION_SELECT = {
  id: true,
  versionNumber: true,
  status: true,
  body: true,
  changeSummary: true,
  effectiveDate: true,
  reviewDate: true,
  approvalAuthority: true,
  audience: true,
  approvedRecordVersionId: true,
  approvedAt: true,
  publishedAt: true,
  supersededAt: true,
  createdById: true,
  lastEditedById: true,
  rowVersion: true,
  createdAt: true,
  updatedAt: true,
  businessUnits: { select: { businessUnitId: true, businessUnit: { select: { name: true } } } },
  regions: { select: { regionId: true, region: { select: { name: true } } } },
  createdBy: { select: { name: true } },
  lastEditedBy: { select: { name: true } },
  publishedBy: { select: { name: true } },
} as const satisfies Prisma.PolicyVersionSelect;

type DocumentRow = Prisma.PolicyDocumentGetPayload<{ select: typeof DOCUMENT_SELECT }>;
type VersionRow = Prisma.PolicyVersionGetPayload<{ select: typeof VERSION_SELECT }>;

const OPEN_STATUSES: PolicyVersionStatus[] = ["DRAFT", "IN_REVIEW", "APPROVED"];

function source(doc: DocumentRow, v: VersionRow): PolicyContentSource {
  return {
    document: doc,
    version: {
      versionNumber: v.versionNumber,
      body: v.body,
      changeSummary: v.changeSummary,
      effectiveDate: v.effectiveDate,
      reviewDate: v.reviewDate,
      approvalAuthority: v.approvalAuthority,
      audience: v.audience,
      businessUnitIds: v.businessUnits.map((b) => b.businessUnitId).sort(),
      regionIds: v.regions.map((r) => r.regionId).sort(),
    },
  };
}

const label = (doc: { policyNumber: string }, v?: { versionNumber: number }) => (v ? `${doc.policyNumber} v${v.versionNumber}` : doc.policyNumber);

async function loadDocument(db: Db | Tx, ctx: RequestContext, where: { id: string } | { policyNumber: string }): Promise<DocumentRow | null> {
  if ("policyNumber" in where && !policyNumberSchema.safeParse(where.policyNumber).success) return null;
  if ("id" in where && (typeof where.id !== "string" || where.id.length === 0 || where.id.length > 64)) return null;
  return db.policyDocument.findFirst({ where: { organizationId: ctx.organizationId, ...where }, select: DOCUMENT_SELECT });
}

/** The document, if the caller may see it and hold `permission` on it. Not found when they may not see it. */
async function requirePolicy(db: Db | Tx, ctx: RequestContext, where: { id: string } | { policyNumber: string }, permission: Permission = "policy.view") {
  const doc = await loadDocument(db, ctx, where);
  requireOnPolicy(ctx, permission, doc);
  return doc;
}

/** Locks the document row for the rest of the transaction and re-reads it, so concurrent changes to its versions are serialized. */
async function lockDocument(tx: Tx, ctx: RequestContext, documentId: string, permission: Permission) {
  await tx.$queryRaw`SELECT "id" FROM "PolicyDocument" WHERE "id" = ${documentId} AND "organizationId" = ${ctx.organizationId} FOR UPDATE`;
  return requirePolicy(tx, ctx, { id: documentId }, permission);
}

async function openVersion(db: Db | Tx, documentId: string): Promise<VersionRow | null> {
  return db.policyVersion.findFirst({ where: { policyDocumentId: documentId, status: { in: OPEN_STATUSES } }, select: VERSION_SELECT });
}

function requireRowVersion(v: { rowVersion: number }, expected: number) {
  if (v.rowVersion !== expected) throw conflict("This version was changed by someone else. Reload the page and try again.");
}

async function requireOwner(db: Db | Tx, ctx: RequestContext, ownerId: string) {
  const owner = await db.user.findFirst({ where: { id: ownerId, organizationId: ctx.organizationId, isActive: true }, select: { id: true } });
  if (!owner) throw validation("Choose an active person in your organization as owner.", [{ path: "ownerId", message: "Choose an active person." }]);
}

async function requireOrgUnits(db: Db | Tx, ctx: RequestContext, businessUnitIds: readonly string[] | undefined, regionIds: readonly string[] | undefined) {
  if (businessUnitIds?.length) {
    const n = await db.businessUnit.count({ where: { organizationId: ctx.organizationId, id: { in: [...businessUnitIds] } } });
    if (n !== new Set(businessUnitIds).size) throw validation("Choose business units of your organization.", [{ path: "businessUnitIds", message: "Choose from the list." }]);
  }
  if (regionIds?.length) {
    const n = await db.region.count({ where: { organizationId: ctx.organizationId, id: { in: [...regionIds] } } });
    if (n !== new Set(regionIds).size) throw validation("Choose regions of your organization.", [{ path: "regionIds", message: "Choose from the list." }]);
  }
}

// ───────────────────────────── Documents ─────────────────────────────

export async function createPolicy(ctx: RequestContext, raw: unknown) {
  requirePermission(ctx, "policy.manage");
  const input = parse(createPolicySchema, raw);
  const db = getDb();
  await requireOwner(db, ctx, input.ownerId);
  return db.$transaction(async (tx) => {
    const policyNumber = await allocateIdentifier(tx, ctx.organizationId, "POLICY");
    const doc = await tx.policyDocument.create({
      data: {
        organizationId: ctx.organizationId,
        policyNumber,
        title: input.title,
        documentType: input.documentType,
        ownerId: input.ownerId,
        classification: input.classification,
        createdById: ctx.userId,
      },
      select: { id: true, policyNumber: true },
    });
    await tx.policyVersion.create({
      data: {
        organizationId: ctx.organizationId,
        policyDocumentId: doc.id,
        versionNumber: 1,
        body: input.body ?? null,
        audience: input.audience ?? null,
        createdById: ctx.userId,
        lastEditedById: ctx.userId,
      },
    });
    await recordAudit(tx, ctx, {
      action: "policy.created",
      recordType: AUDIT_TYPE,
      recordId: doc.id,
      recordLabel: policyNumber,
      newValues: { title: input.title, documentType: input.documentType, ownerId: input.ownerId, classification: input.classification, version: 1 },
    });
    return doc;
  });
}

export async function updatePolicyDocument(ctx: RequestContext, policyNumber: string, raw: unknown) {
  const db = getDb();
  const found = await requirePolicy(db, ctx, { policyNumber }, "policy.manage");
  const input = parse(documentPatchSchema, raw);
  if (input.ownerId) await requireOwner(db, ctx, input.ownerId);
  return db.$transaction(async (tx) => {
    const doc = await lockDocument(tx, ctx, found.id, "policy.manage");
    requireRowVersion(doc, input.rowVersion);
    const { rowVersion: _rv, ...fields } = input;
    const change = diff(doc, fields);
    if (!change.changed) return { policyNumber: doc.policyNumber, changed: false };
    const open = await openVersion(tx, doc.id);
    if (open && (open.status === "IN_REVIEW" || open.status === "APPROVED")) {
      throw workflow(`Version ${open.versionNumber} is ${open.status === "IN_REVIEW" ? "in review" : "approved and not yet published"}. Withdraw it before changing the document, because approval covers the title, type, owner and classification.`);
    }
    await tx.policyDocument.update({ where: { id: doc.id }, data: { ...fields, rowVersion: { increment: 1 } } });
    await recordAudit(tx, ctx, {
      action: "policy.updated",
      recordType: AUDIT_TYPE,
      recordId: doc.id,
      recordLabel: doc.policyNumber,
      previousValues: change.previous,
      newValues: change.next,
    });
    return { policyNumber: doc.policyNumber, changed: true };
  });
}

// ───────────────────────────── Drafts ─────────────────────────────

/**
 * Saves changes to the open draft. On a version in review this is a material change: the approval
 * run ends, its open steps are invalidated and the version returns to draft for resubmission.
 */
export async function savePolicyDraft(ctx: RequestContext, policyNumber: string, raw: unknown, now: Date = new Date()) {
  const db = getDb();
  const found = await requirePolicy(db, ctx, { policyNumber }, "policy.manage");
  const input = parse(draftSchema, raw);
  await requireOrgUnits(db, ctx, input.businessUnitIds, input.regionIds);
  return db.$transaction(async (tx) => {
    const doc = await lockDocument(tx, ctx, found.id, "policy.manage");
    const v = await openVersion(tx, doc.id);
    if (!v || !contentEditable(v.status)) {
      throw workflow(v ? "This version is approved. Withdraw it to make changes, or publish it." : "There is no open draft. Start a new version to make changes.");
    }
    requireRowVersion(v, input.rowVersion);
    const next = {
      body: input.body === undefined ? v.body : input.body,
      changeSummary: input.changeSummary === undefined ? v.changeSummary : input.changeSummary,
      effectiveDate: input.effectiveDate === undefined ? v.effectiveDate : (toDateOrNull(input.effectiveDate) ?? null),
      reviewDate: input.reviewDate === undefined ? v.reviewDate : (toDateOrNull(input.reviewDate) ?? null),
      approvalAuthority: input.approvalAuthority === undefined ? v.approvalAuthority : input.approvalAuthority,
      audience: input.audience === undefined ? v.audience : input.audience,
    };
    const before = source(doc, v);
    const businessUnitIds = input.businessUnitIds ? [...new Set(input.businessUnitIds)].sort() : before.version.businessUnitIds;
    const regionIds = input.regionIds ? [...new Set(input.regionIds)].sort() : before.version.regionIds;
    const after: PolicyContentSource = { document: doc, version: { ...before.version, ...next, businessUnitIds, regionIds } };
    const beforeSha = contentSha256(policyMaterialContent(before));
    const afterSha = contentSha256(policyMaterialContent(after));
    if (beforeSha === afterSha) return { policyNumber: doc.policyNumber, changed: false, invalidated: 0 };

    let invalidated = 0;
    if (v.status === "IN_REVIEW") {
      const ended = await endOpenRun(tx, ctx.organizationId, { type: "POLICY_VERSION", policyVersionId: v.id }, now);
      invalidated = ended?.invalidated ?? 0;
    }
    await tx.policyVersion.update({
      where: { id: v.id },
      data: { ...next, status: "DRAFT", lastEditedById: ctx.userId, rowVersion: { increment: 1 } },
    });
    if (input.businessUnitIds) {
      await tx.policyVersionBusinessUnit.deleteMany({ where: { policyVersionId: v.id } });
      if (businessUnitIds.length) {
        await tx.policyVersionBusinessUnit.createMany({ data: businessUnitIds.map((businessUnitId) => ({ organizationId: ctx.organizationId, policyVersionId: v.id, businessUnitId })) });
      }
    }
    if (input.regionIds) {
      await tx.policyVersionRegion.deleteMany({ where: { policyVersionId: v.id } });
      if (regionIds.length) {
        await tx.policyVersionRegion.createMany({ data: regionIds.map((regionId) => ({ organizationId: ctx.organizationId, policyVersionId: v.id, regionId })) });
      }
    }
    const { body: beforeBody, ...beforeFields } = before.version;
    const { body: afterBody, ...afterFields } = after.version;
    const change = diff(beforeFields as Record<string, unknown>, afterFields as Record<string, unknown>);
    const bodyChanged = (beforeBody ?? "") !== (afterBody ?? "");
    if (v.status === "IN_REVIEW") {
      await recordAudit(tx, ctx, {
        action: "policy.material_change",
        recordType: AUDIT_TYPE,
        recordId: doc.id,
        recordLabel: label(doc, v),
        previousValues: { status: "IN_REVIEW", contentSha256: beforeSha },
        newValues: { status: "DRAFT", contentSha256: afterSha, invalidatedSteps: invalidated },
      });
    }
    await recordAudit(tx, ctx, {
      action: "policy.draft_saved",
      recordType: AUDIT_TYPE,
      recordId: doc.id,
      recordLabel: label(doc, v),
      previousValues: { ...change.previous, ...(bodyChanged ? { bodyLength: (beforeBody ?? "").length } : {}) },
      newValues: { ...change.next, ...(bodyChanged ? { bodyLength: (afterBody ?? "").length } : {}), version: v.versionNumber },
    });
    return { policyNumber: doc.policyNumber, changed: true, invalidated };
  });
}

/** Opens the next version as a draft, copied from the latest version. Only when no version is open. */
export async function startNewPolicyVersion(ctx: RequestContext, policyNumber: string) {
  const db = getDb();
  const found = await requirePolicy(db, ctx, { policyNumber }, "policy.manage");
  return db.$transaction(async (tx) => {
    const doc = await lockDocument(tx, ctx, found.id, "policy.manage");
    if (await openVersion(tx, doc.id)) throw conflict("A version is already open. Finish or withdraw it first.");
    const latest = await tx.policyVersion.findFirst({ where: { policyDocumentId: doc.id }, orderBy: { versionNumber: "desc" }, select: VERSION_SELECT });
    const versionNumber = (latest?.versionNumber ?? 0) + 1;
    const created = await tx.policyVersion.create({
      data: {
        organizationId: ctx.organizationId,
        policyDocumentId: doc.id,
        versionNumber,
        body: latest?.body ?? null,
        approvalAuthority: latest?.approvalAuthority ?? null,
        audience: latest?.audience ?? null,
        createdById: ctx.userId,
        lastEditedById: ctx.userId,
      },
      select: { id: true },
    });
    if (latest?.businessUnits.length) {
      await tx.policyVersionBusinessUnit.createMany({ data: latest.businessUnits.map((b) => ({ organizationId: ctx.organizationId, policyVersionId: created.id, businessUnitId: b.businessUnitId })) });
    }
    if (latest?.regions.length) {
      await tx.policyVersionRegion.createMany({ data: latest.regions.map((r) => ({ organizationId: ctx.organizationId, policyVersionId: created.id, regionId: r.regionId })) });
    }
    await recordAudit(tx, ctx, {
      action: "policy.version_started",
      recordType: AUDIT_TYPE,
      recordId: doc.id,
      recordLabel: `${doc.policyNumber} v${versionNumber}`,
      newValues: { version: versionNumber, copiedFrom: latest?.versionNumber ?? null },
    });
    return { policyNumber: doc.policyNumber, versionNumber };
  });
}

// ───────────────────────────── Approval ─────────────────────────────

/** People who could decide a step: active, holding an eligible role, not excluded, and cleared for the document. */
async function eligibleApproverCount(tx: Tx, ctx: RequestContext, roles: readonly RoleKey[], excluded: readonly string[], classification: DocumentRow["classification"]) {
  const users = await tx.user.findMany({
    where: { organizationId: ctx.organizationId, isActive: true, id: { notIn: [...excluded] }, roles: { some: { organizationId: ctx.organizationId, role: { in: [...roles] } } } },
    select: { roles: { where: { organizationId: ctx.organizationId }, select: { role: true } } },
  });
  return users.filter((u) => rolesCleared(u.roles.map((r) => r.role), classification)).length;
}

export async function submitPolicyVersion(ctx: RequestContext, policyNumber: string, raw: unknown, now: Date = new Date()) {
  const db = getDb();
  const found = await requirePolicy(db, ctx, { policyNumber }, "policy.manage");
  const input = parse(versionActionSchema, raw);
  return db.$transaction(async (tx) => {
    const doc = await lockDocument(tx, ctx, found.id, "policy.manage");
    const v = await openVersion(tx, doc.id);
    if (!v || v.status !== "DRAFT") throw workflow("Only a draft can be submitted for approval.");
    requireRowVersion(v, input.rowVersion);
    const definition = await activeDefinition(tx, ctx.organizationId, "POLICY_VERSION");
    const src = source(doc, v);
    const issues = submissionProblems(definition.definition, src, todayUtc(now));
    if (issues.length) throw validation("This version is not ready to submit.", issues);

    const facts = policyFacts(src);
    const parties = { SUBMITTER: ctx.userId, AUTHOR: [v.createdById, v.lastEditedById], OWNER: doc.ownerId };
    const routed = route(definition.definition, POLICY_WORKFLOW, facts);
    if (!routed.ok) throw workflow(routed.problems.join(" "));
    const excluded = excludedParties(definition.definition, parties);
    for (const step of routed.stages.flatMap((s) => s.steps)) {
      if ((await eligibleApproverCount(tx, ctx, step.eligibleRoles, excluded, doc.classification)) === 0) {
        throw workflow(
          `No one can decide "${step.label}": it needs an active ${step.eligibleRoles.map(roleLabel).join(" or ")} who is cleared for ${doc.classification.toLowerCase()} documents and did not write, own or submit this policy.`,
        );
      }
    }

    const run = await startRun(tx, ctx, {
      subject: { type: "POLICY_VERSION", policyVersionId: v.id },
      content: policyMaterialContent(src),
      facts,
      parties,
      definition,
      now,
    });
    await tx.policyVersion.update({ where: { id: v.id }, data: { status: "IN_REVIEW", rowVersion: { increment: 1 } } });
    await recordAudit(tx, ctx, {
      action: "policy.submitted",
      recordType: AUDIT_TYPE,
      recordId: doc.id,
      recordLabel: label(doc, v),
      previousValues: { status: "DRAFT" },
      newValues: {
        status: "IN_REVIEW",
        version: v.versionNumber,
        recordVersion: run.recordVersion.version,
        contentSha256: run.recordVersion.contentSha256,
        workflowDefinitionVersion: run.definitionVersion,
        steps: run.steps.map((s) => s.key),
      },
    });
    return { policyNumber: doc.policyNumber, instanceId: run.instanceId, steps: run.steps };
  });
}

/** One decision on one approval step of a policy version. The caller must be able to see the policy. */
export async function decidePolicyStep(ctx: RequestContext, raw: unknown, now: Date = new Date()) {
  const input = parse(stepDecisionSchema, raw);
  const db = getDb();
  const step = await db.approvalStep.findFirst({
    where: { id: input.stepId, organizationId: ctx.organizationId },
    select: { instance: { select: { policyVersion: { select: { policyDocumentId: true } } } } },
  });
  const documentId = step?.instance.policyVersion?.policyDocumentId;
  if (!documentId) throw notFound("Approval step");
  await requirePolicy(db, ctx, { id: documentId }, "policy.approve");
  return db.$transaction(async (tx) => {
    const doc = await lockDocument(tx, ctx, documentId, "policy.approve");
    const decided = await decideStep(tx, ctx, { ...input, now });
    const version = await tx.policyVersion.findFirstOrThrow({ where: { id: decided.subject.policyVersionId }, select: { id: true, versionNumber: true, status: true } });
    if (version.status !== "IN_REVIEW") throw conflict("This version is no longer in review. Reload the page.");
    const common = {
      recordType: AUDIT_TYPE,
      recordId: doc.id,
      recordLabel: label(doc, version),
      rationale: input.rationale,
    };
    await recordAudit(tx, ctx, {
      ...common,
      action: input.decision === "APPROVE" ? "policy.step_approved" : "policy.step_returned",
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
      await tx.policyVersion.update({
        where: { id: version.id },
        data: { status: "APPROVED", approvedRecordVersionId: decided.recordVersion.id, approvedAt: now, rowVersion: { increment: 1 } },
      });
      await recordAudit(tx, ctx, {
        ...common,
        action: "policy.approved",
        previousValues: { status: "IN_REVIEW" },
        newValues: { status: "APPROVED", recordVersion: decided.recordVersion.version, contentSha256: decided.recordVersion.contentSha256 },
      });
    } else if (decided.outcome === "RETURNED") {
      await tx.policyVersion.update({ where: { id: version.id }, data: { status: "DRAFT", rowVersion: { increment: 1 } } });
    }
    return { policyNumber: doc.policyNumber, outcome: decided.outcome };
  });
}

/** Takes a version in review or approved back to draft. The run ends and its open steps are invalidated. */
export async function withdrawPolicyVersion(ctx: RequestContext, policyNumber: string, raw: unknown, now: Date = new Date()) {
  const db = getDb();
  const found = await requirePolicy(db, ctx, { policyNumber }, "policy.manage");
  const input = parse(withdrawSchema, raw);
  return db.$transaction(async (tx) => {
    const doc = await lockDocument(tx, ctx, found.id, "policy.manage");
    const v = await openVersion(tx, doc.id);
    if (!v || (v.status !== "IN_REVIEW" && v.status !== "APPROVED")) throw workflow("Only a version in review or approved can be withdrawn.");
    requireRowVersion(v, input.rowVersion);
    const ended = v.status === "IN_REVIEW" ? await endOpenRun(tx, ctx.organizationId, { type: "POLICY_VERSION", policyVersionId: v.id }, now) : null;
    await tx.policyVersion.update({
      where: { id: v.id },
      data: { status: "DRAFT", approvedRecordVersionId: null, approvedAt: null, rowVersion: { increment: 1 } },
    });
    await recordAudit(tx, ctx, {
      action: "policy.withdrawn",
      recordType: AUDIT_TYPE,
      recordId: doc.id,
      recordLabel: label(doc, v),
      previousValues: { status: v.status },
      newValues: { status: "DRAFT", invalidatedSteps: ended?.invalidated ?? 0 },
      rationale: input.reason,
    });
    return { policyNumber: doc.policyNumber };
  });
}

/** Puts an approved version in force. The version published before it is superseded in the same transaction. */
export async function publishPolicyVersion(ctx: RequestContext, policyNumber: string, raw: unknown, now: Date = new Date()) {
  const db = getDb();
  const found = await requirePolicy(db, ctx, { policyNumber }, "policy.manage");
  const input = parse(versionActionSchema, raw);
  return db.$transaction(async (tx) => {
    const doc = await lockDocument(tx, ctx, found.id, "policy.manage");
    const v = await openVersion(tx, doc.id);
    if (!v || v.status !== "APPROVED") throw workflow("Only an approved version can be published.");
    requireRowVersion(v, input.rowVersion);
    const previous = await tx.policyVersion.findFirst({ where: { policyDocumentId: doc.id, status: "PUBLISHED" }, select: { id: true, versionNumber: true } });
    if (previous) {
      const reason = `Superseded by version ${v.versionNumber}.`;
      const open = await tx.policyAcknowledgementCampaign.findMany({ where: { policyVersionId: previous.id, closedAt: null }, select: { id: true } });
      for (const c of open) {
        await tx.policyAcknowledgementCampaign.update({ where: { id: c.id }, data: { closedAt: now, closedById: ctx.userId, closeReason: reason, rowVersion: { increment: 1 } } });
        await recordAudit(tx, ctx, {
          action: "policy.acknowledgement_campaign_closed",
          recordType: AUDIT_TYPE,
          recordId: doc.id,
          recordLabel: `${doc.policyNumber} v${previous.versionNumber}`,
          newValues: { campaignId: c.id, version: previous.versionNumber },
          rationale: reason,
        });
      }
      await tx.policyVersion.update({ where: { id: previous.id }, data: { status: "SUPERSEDED", supersededAt: now, rowVersion: { increment: 1 } } });
    }
    await tx.policyVersion.update({ where: { id: v.id }, data: { status: "PUBLISHED", publishedAt: now, publishedById: ctx.userId, rowVersion: { increment: 1 } } });
    await recordAudit(tx, ctx, {
      action: "policy.published",
      recordType: AUDIT_TYPE,
      recordId: doc.id,
      recordLabel: label(doc, v),
      previousValues: { status: "APPROVED", publishedVersion: previous?.versionNumber ?? null },
      newValues: { status: "PUBLISHED", publishedVersion: v.versionNumber },
    });
    return { policyNumber: doc.policyNumber, versionNumber: v.versionNumber };
  });
}

// ───────────────────────────── Controls ─────────────────────────────

async function requireControl(db: Db | Tx, ctx: RequestContext, controlId: string) {
  const control = await db.control.findFirst({ where: { id: controlId, organizationId: ctx.organizationId }, select: { id: true, controlCode: true } });
  if (!control) throw validation("Choose a control from the library.", [{ path: "controlId", message: "Choose a control." }]);
  return control;
}

export async function linkPolicyControl(ctx: RequestContext, policyNumber: string, raw: unknown) {
  const db = getDb();
  const found = await requirePolicy(db, ctx, { policyNumber }, "policy.manage");
  const input = parse(controlLinkSchema, raw);
  const control = await requireControl(db, ctx, input.controlId);
  return db.$transaction(async (tx) => {
    const doc = await lockDocument(tx, ctx, found.id, "policy.manage");
    const exists = await tx.policyControl.findUnique({ where: { policyDocumentId_controlId: { policyDocumentId: doc.id, controlId: control.id } }, select: { controlId: true } });
    if (exists) throw conflict("This control is already linked.");
    await tx.policyControl.create({ data: { organizationId: ctx.organizationId, policyDocumentId: doc.id, controlId: control.id, createdById: ctx.userId } });
    await recordAudit(tx, ctx, { action: "policy.control_linked", recordType: AUDIT_TYPE, recordId: doc.id, recordLabel: doc.policyNumber, newValues: { control: control.controlCode } });
    return { policyNumber: doc.policyNumber };
  });
}

export async function unlinkPolicyControl(ctx: RequestContext, policyNumber: string, raw: unknown) {
  const db = getDb();
  const found = await requirePolicy(db, ctx, { policyNumber }, "policy.manage");
  const input = parse(controlLinkSchema, raw);
  const control = await requireControl(db, ctx, input.controlId);
  return db.$transaction(async (tx) => {
    const doc = await lockDocument(tx, ctx, found.id, "policy.manage");
    const removed = await tx.policyControl.deleteMany({ where: { policyDocumentId: doc.id, controlId: control.id } });
    if (removed.count !== 1) throw conflict("This control is not linked. Reload the page.");
    await recordAudit(tx, ctx, { action: "policy.control_unlinked", recordType: AUDIT_TYPE, recordId: doc.id, recordLabel: doc.policyNumber, previousValues: { control: control.controlCode } });
    return { policyNumber: doc.policyNumber };
  });
}

// ───────────────────────────── Register ─────────────────────────────

function registerWhere(ctx: RequestContext, f: PolicyFilters, now: Date): Prisma.PolicyDocumentWhereInput {
  const and: Prisma.PolicyDocumentWhereInput[] = [policyVisibilityWhere(ctx)];
  if (f.q) and.push({ OR: [{ policyNumber: { contains: f.q, mode: "insensitive" } }, { title: { contains: f.q, mode: "insensitive" } }] });
  if (f.documentType) and.push({ documentType: f.documentType });
  if (f.classification) and.push({ classification: f.classification });
  if (f.ownerId) and.push({ ownerId: f.ownerId });
  if (f.state === "PUBLISHED") and.push({ versions: { some: { status: "PUBLISHED" } } });
  if (f.state === "NOT_PUBLISHED") and.push({ versions: { none: { status: "PUBLISHED" } } });
  if (f.state === "IN_REVIEW") and.push({ versions: { some: { status: "IN_REVIEW" } } });
  if (f.state === "REVIEW_OVERDUE") and.push({ versions: { some: { status: "PUBLISHED", reviewDate: { lt: todayUtc(now) } } } });
  return { AND: and };
}

const REGISTER_SELECT = {
  id: true,
  policyNumber: true,
  title: true,
  documentType: true,
  classification: true,
  updatedAt: true,
  owner: { select: { id: true, name: true } },
  versions: {
    where: { status: { in: ["DRAFT", "IN_REVIEW", "APPROVED", "PUBLISHED"] } },
    select: { versionNumber: true, status: true, effectiveDate: true, reviewDate: true },
  },
} as const satisfies Prisma.PolicyDocumentSelect;

function flattenRow(r: Prisma.PolicyDocumentGetPayload<{ select: typeof REGISTER_SELECT }>, now: Date) {
  const published = r.versions.find((v) => v.status === "PUBLISHED") ?? null;
  const open = r.versions.find((v) => v.status !== "PUBLISHED") ?? null;
  const { versions: _v, ...rest } = r;
  return {
    ...rest,
    published,
    open: open ? { versionNumber: open.versionNumber, status: open.status } : null,
    reviewOverdue: published ? reviewOverdue(published.reviewDate, todayUtc(now)) : false,
  };
}

export async function listPolicies(ctx: RequestContext, rawQuery: unknown, now: Date = new Date()) {
  requirePermission(ctx, "policy.view");
  const query = parse(policyListQuerySchema, rawQuery);
  const where = registerWhere(ctx, query, now);
  const db = getDb();
  const [total, rows] = await Promise.all([
    db.policyDocument.count({ where }),
    db.policyDocument.findMany({ where, select: REGISTER_SELECT, orderBy: [{ [query.sort]: query.dir }, { id: "asc" }], skip: (query.page - 1) * query.pageSize, take: query.pageSize }),
  ]);
  return { rows: rows.map((r) => flattenRow(r, now)), total, page: query.page, pageSize: query.pageSize, sort: query.sort, dir: query.dir };
}

export type PolicyRegisterRow = Awaited<ReturnType<typeof listPolicies>>["rows"][number];

/** All matching rows for export, capped, through the same filter as the register. Audited. */
export async function exportPolicies(ctx: RequestContext, rawFilters: unknown, limit = 10_000, now: Date = new Date()) {
  requirePermission(ctx, "policy.view");
  requirePermission(ctx, "policy.export");
  const filters = parse(policyFilterSchema, rawFilters);
  const db = getDb();
  const rows = await db.policyDocument.findMany({ where: registerWhere(ctx, filters, now), select: REGISTER_SELECT, orderBy: { policyNumber: "asc" }, take: limit });
  await db.$transaction((tx) =>
    recordAudit(tx, ctx, { action: "policy.exported", recordType: "PolicyLibrary", recordId: ctx.organizationId, newValues: { format: "csv", rowCount: rows.length, filters } }),
  );
  return rows.map((r) => flattenRow(r, now));
}

export async function searchPolicies(ctx: RequestContext, q: string, limit: number) {
  if (!can(ctx, "policy.view")) return [];
  return getDb().policyDocument.findMany({
    where: { AND: [policyVisibilityWhere(ctx), { OR: [{ policyNumber: { contains: q, mode: "insensitive" } }, { title: { contains: q, mode: "insensitive" } }] }] },
    select: { id: true, policyNumber: true, title: true, classification: true },
    orderBy: { policyNumber: "asc" },
    take: limit,
  });
}

// ───────────────────────────── Detail ─────────────────────────────

const RUN_SELECT = {
  id: true,
  status: true,
  currentStage: true,
  submittedAt: true,
  completedAt: true,
  excludedPartyIds: true,
  policyVersionId: true,
  submittedBy: { select: { id: true, name: true } },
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
 * One policy document as its page shows it: versions, approval runs with their steps and
 * decisions, linked controls, exceptions that deviate from it (only those the caller may see; the
 * rest are counted), and what the caller may do. A document the caller may not see is not found.
 */
export async function getPolicyDetail(ctx: RequestContext, policyNumber: string, now: Date = new Date()) {
  const db = getDb();
  const doc = await requirePolicy(db, ctx, { policyNumber });
  const [versions, runs, controls, exceptions, definition] = await Promise.all([
    db.policyVersion.findMany({ where: { policyDocumentId: doc.id }, orderBy: { versionNumber: "desc" }, select: VERSION_SELECT }),
    db.workflowInstance.findMany({ where: { organizationId: ctx.organizationId, policyVersion: { policyDocumentId: doc.id } }, orderBy: { submittedAt: "desc" }, select: RUN_SELECT }),
    db.policyControl.findMany({
      where: { policyDocumentId: doc.id },
      orderBy: { control: { controlCode: "asc" } },
      select: { createdAt: true, control: { select: { id: true, controlCode: true, name: true } }, createdBy: { select: { name: true } } },
    }),
    db.exception.findMany({
      where: { organizationId: ctx.organizationId, deviatedPolicyVersion: { policyDocumentId: doc.id } },
      select: { ...EXCEPTION_ACCESS_SELECT, id: true, exceptionNumber: true, title: true, status: true, deviatedPolicyVersion: { select: { versionNumber: true } } },
      orderBy: { exceptionNumber: "asc" },
    }),
    activeDefinition(db, ctx.organizationId, "POLICY_VERSION").catch(() => null),
  ]);
  const open = versions.find((v) => OPEN_STATUSES.includes(v.status)) ?? null;
  const published = versions.find((v) => v.status === "PUBLISHED") ?? null;
  const today = todayUtc(now);
  const manage = canOnPolicy(ctx, "policy.manage", doc);
  const visibleExceptions = exceptions.filter((x) => canViewException(ctx, x));

  const mayApprove = canOnPolicy(ctx, "policy.approve", doc);
  const delegations = mayApprove && runs.some((r) => r.status === "IN_PROGRESS") ? await delegationsInForce(db, ctx, "POLICY_VERSION", now) : [];
  const decorated = runs.map((run) => {
    const deciderIds = authoritiesUsed(run.steps.flatMap((s) => (s.decision ? [s.decision] : [])));
    return {
      ...run,
      steps: run.steps.map((s) => {
        const authority = mayApprove
          ? stepAuthority(ctx, s, { status: run.status, excludedPartyIds: run.excludedPartyIds, deciderIds }, delegations)
          : { blocker: "You cannot approve policies.", onBehalfOf: null };
        return {
          ...s,
          overdue: s.status === "PENDING" && s.slaDueAt !== null && s.slaDueAt < now,
          blocker: authority.blocker,
          onBehalfOfName: authority.onBehalfOf?.delegatorName ?? null,
        };
      }),
      excludedYou: run.excludedPartyIds.includes(ctx.userId),
    };
  });

  return {
    document: doc,
    versions,
    open,
    published,
    runs: decorated,
    controls,
    exceptions: { rows: visibleExceptions, hidden: exceptions.length - visibleExceptions.length },
    reviewOverdue: published ? reviewOverdue(published.reviewDate, today) : false,
    submissionIssues: open && open.status === "DRAFT" && definition ? submissionProblems(definition.definition, source(doc, open), today) : [],
    definition: definition ? { version: definition.version } : null,
    can: {
      manage,
      editDocument: manage && !(open && (open.status === "IN_REVIEW" || open.status === "APPROVED")),
      editDraft: manage && !!open && contentEditable(open.status),
      submit: manage && open?.status === "DRAFT",
      withdraw: manage && (open?.status === "IN_REVIEW" || open?.status === "APPROVED"),
      publish: manage && open?.status === "APPROVED",
      startVersion: manage && !open,
    },
  };
}

export type PolicyDetail = Awaited<ReturnType<typeof getPolicyDetail>>;

/** The document's history: its own events and those filed under any of its versions (evidence). */
export async function listPolicyActivity(ctx: RequestContext, documentId: string, take = 200) {
  const db = getDb();
  const doc = await requirePolicy(db, ctx, { id: documentId });
  const versions = await db.policyVersion.findMany({ where: { policyDocumentId: doc.id }, select: { id: true } });
  return db.auditEvent.findMany({
    where: {
      organizationId: ctx.organizationId,
      OR: [{ recordType: AUDIT_TYPE, recordId: doc.id }, { recordType: "PolicyVersion", recordId: { in: versions.map((v) => v.id) } }],
    },
    orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
    take,
  });
}

/** Choices for the policy forms: people, business units, regions, approval authorities and library controls. */
export async function getPolicyFormOptions(ctx: RequestContext) {
  requirePermission(ctx, "policy.view");
  const db = getDb();
  const [people, businessUnits, regions, controls] = await Promise.all([
    db.user.findMany({ where: { organizationId: ctx.organizationId, isActive: true }, select: { id: true, name: true, title: true }, orderBy: { name: "asc" } }),
    db.businessUnit.findMany({ where: { organizationId: ctx.organizationId }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    db.region.findMany({ where: { organizationId: ctx.organizationId }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    db.control.findMany({ where: { organizationId: ctx.organizationId }, select: { id: true, controlCode: true, name: true }, orderBy: { controlCode: "asc" } }),
  ]);
  return { people, businessUnits, regions, controls, approvalAuthorities: POLICY_APPROVER_ROLES };
}

// ───────────────────────────── Approvals inbox ─────────────────────────────

/**
 * Policy approval steps waiting on the caller: pending steps routed to one of their roles on
 * policies they can see and may decide, and overdue steps whose stage escalates to one of their
 * roles (shown for follow-up; deciding still needs an eligible role). One step at a time; there is
 * no bulk approval.
 */
export async function listMyPolicyApprovals(ctx: RequestContext, now: Date = new Date()) {
  if (!can(ctx, "policy.view")) return [];
  const delegations = can(ctx, "policy.approve") ? await delegationsInForce(getDb(), ctx, "POLICY_VERSION", now) : [];
  const lentRoles = [...new Set(delegations.flatMap((d) => d.delegatorRoles))];
  const steps = await getDb().approvalStep.findMany({
    where: {
      organizationId: ctx.organizationId,
      status: "PENDING",
      instance: { status: "IN_PROGRESS", policyVersion: { policyDocument: policyVisibilityWhere(ctx) } },
      OR: [
        { eligibleRoles: { hasSome: [...ctx.roles, ...lentRoles] } },
        { escalationRoles: { hasSome: [...ctx.roles] }, slaDueAt: { lt: now } },
      ],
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
          policyVersion: { select: { versionNumber: true, policyDocument: { select: { ...DOCUMENT_SELECT } } } },
        },
      },
    },
    take: 200,
  });
  return steps.flatMap((s) => {
    const pv = s.instance.policyVersion;
    if (!pv) return [];
    const authority = canOnPolicy(ctx, "policy.approve", pv.policyDocument)
      ? stepAuthority(ctx, s, { status: s.instance.status, excludedPartyIds: s.instance.excludedPartyIds, deciderIds: authoritiesUsed(s.instance.decisions) }, delegations)
      : { blocker: "You cannot approve policies.", onBehalfOf: null };
    const blocker = authority.blocker;
    const eligible = s.eligibleRoles.some((r) => ctx.roles.includes(r) || lentRoles.includes(r));
    if (eligible && blocker && !s.escalationRoles.some((r) => ctx.roles.includes(r))) return [];
    return [
      {
        stepId: s.id,
        policyNumber: pv.policyDocument.policyNumber,
        title: pv.policyDocument.title,
        versionNumber: pv.versionNumber,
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

// ───────────────────────────── Acknowledgement (G6) ─────────────────────────────

/**
 * Asks the people in an audience to acknowledge the version in force by a due date. The audience is
 * every active person holding one of the chosen roles (or everyone, with none chosen) who can see
 * the document; people who cannot see it are never asked. One open campaign per version.
 */
export async function launchAcknowledgementCampaign(ctx: RequestContext, policyNumber: string, raw: unknown, now: Date = new Date()) {
  const db = getDb();
  const found = await requirePolicy(db, ctx, { policyNumber }, "policy.manage");
  const input = parse(launchCampaignSchema, raw);
  const dueOn = toDate(input.dueOn);
  const dueProblem = campaignDueProblem(dueOn, todayUtc(now));
  if (dueProblem) throw validation(dueProblem, [{ path: "dueOn", message: dueProblem }]);
  return db.$transaction(async (tx) => {
    const doc = await lockDocument(tx, ctx, found.id, "policy.manage");
    const published = await tx.policyVersion.findFirst({ where: { policyDocumentId: doc.id, status: "PUBLISHED" }, select: { id: true, versionNumber: true } });
    if (!published) throw workflow("Only a published version can be acknowledged. Publish a version first.");
    const open = await tx.policyAcknowledgementCampaign.findFirst({ where: { policyVersionId: published.id, closedAt: null }, select: { id: true } });
    if (open) throw conflict("This version already has an open acknowledgement campaign. Close it before launching another.");
    const people = await tx.user.findMany({
      where: { organizationId: ctx.organizationId, isActive: true },
      select: { id: true, roles: { where: { organizationId: ctx.organizationId }, select: { role: true } } },
    });
    const recipients = people.filter((p) => {
      const roles = p.roles.map((r) => r.role);
      return inAudience(roles, input.audienceRoles) && canViewPolicy({ userId: p.id, organizationId: ctx.organizationId, roles }, doc);
    });
    if (recipients.length === 0) throw validation("Nobody in this audience can see this policy.", [{ path: "audienceRoles", message: "Nobody in this audience can see this policy." }]);
    const campaign = await tx.policyAcknowledgementCampaign.create({
      data: {
        organizationId: ctx.organizationId,
        policyVersionId: published.id,
        audienceRoles: input.audienceRoles,
        message: input.message ?? null,
        dueOn,
        launchedById: ctx.userId,
        launchedAt: now,
      },
      select: { id: true },
    });
    await tx.policyAcknowledgement.createMany({
      data: recipients.map((r) => ({ organizationId: ctx.organizationId, campaignId: campaign.id, userId: r.id, assignedAt: now })),
    });
    await recordAudit(tx, ctx, {
      action: "policy.acknowledgement_campaign_launched",
      recordType: AUDIT_TYPE,
      recordId: doc.id,
      recordLabel: label(doc, published),
      newValues: { campaignId: campaign.id, version: published.versionNumber, audienceRoles: input.audienceRoles, dueOn: input.dueOn, recipients: recipients.length },
    });
    return { campaignId: campaign.id, recipients: recipients.length };
  });
}

export async function closeAcknowledgementCampaign(ctx: RequestContext, policyNumber: string, raw: unknown, now: Date = new Date()) {
  const db = getDb();
  const found = await requirePolicy(db, ctx, { policyNumber }, "policy.manage");
  const input = parse(closeCampaignSchema, raw);
  return db.$transaction(async (tx) => {
    const doc = await lockDocument(tx, ctx, found.id, "policy.manage");
    const campaign = await tx.policyAcknowledgementCampaign.findFirst({
      where: { id: input.campaignId, organizationId: ctx.organizationId, policyVersion: { policyDocumentId: doc.id } },
      select: { id: true, closedAt: true, rowVersion: true, policyVersion: { select: { versionNumber: true } }, _count: { select: { acknowledgements: { where: { acknowledgedAt: null } } } } },
    });
    if (!campaign) throw notFound("Campaign");
    if (campaign.closedAt) throw conflict("This campaign is already closed. Reload the page.");
    if (campaign.rowVersion !== input.rowVersion) throw conflict("This campaign has changed since you opened it. Reload the page.");
    await tx.policyAcknowledgementCampaign.update({
      where: { id: campaign.id },
      data: { closedAt: now, closedById: ctx.userId, closeReason: input.reason, rowVersion: { increment: 1 } },
    });
    await recordAudit(tx, ctx, {
      action: "policy.acknowledgement_campaign_closed",
      recordType: AUDIT_TYPE,
      recordId: doc.id,
      recordLabel: `${doc.policyNumber} v${campaign.policyVersion.versionNumber}`,
      newValues: { campaignId: campaign.id, version: campaign.policyVersion.versionNumber, outstanding: campaign._count.acknowledgements },
      rationale: input.reason,
    });
    return { policyNumber: doc.policyNumber };
  });
}

/** Records that the caller has read and acknowledges the version they were asked about. Once. */
export async function acknowledgePolicy(ctx: RequestContext, raw: unknown, now: Date = new Date()) {
  requirePermission(ctx, "policy.view");
  const input = parse(acknowledgeSchema, raw);
  const db = getDb();
  return db.$transaction(async (tx) => {
    const ack = await tx.policyAcknowledgement.findFirst({
      where: { id: input.acknowledgementId, organizationId: ctx.organizationId, userId: ctx.userId },
      select: {
        id: true,
        acknowledgedAt: true,
        campaign: { select: { id: true, closedAt: true, policyVersion: { select: { versionNumber: true, status: true, policyDocument: { select: DOCUMENT_SELECT } } } } },
      },
    });
    const doc = ack?.campaign.policyVersion.policyDocument ?? null;
    if (!ack || !doc || !canViewPolicy(ctx, doc)) throw notFound("Acknowledgement");
    if (ack.acknowledgedAt) throw conflict("You have already acknowledged this version.");
    if (ack.campaign.closedAt || ack.campaign.policyVersion.status !== "PUBLISHED") throw workflow("This acknowledgement request has closed.");
    const updated = await tx.policyAcknowledgement.updateMany({ where: { id: ack.id, acknowledgedAt: null }, data: { acknowledgedAt: now } });
    if (updated.count !== 1) throw conflict("You have already acknowledged this version.");
    await recordAudit(tx, ctx, {
      action: "policy.acknowledged",
      recordType: AUDIT_TYPE,
      recordId: doc.id,
      recordLabel: `${doc.policyNumber} v${ack.campaign.policyVersion.versionNumber}`,
      newValues: { campaignId: ack.campaign.id, version: ack.campaign.policyVersion.versionNumber },
    });
    return { policyNumber: doc.policyNumber };
  });
}

/** Acknowledgements the caller has been asked for and not yet given, on open campaigns of versions in force. */
export async function listMyAcknowledgements(ctx: RequestContext, now: Date = new Date(), take = 100) {
  if (!can(ctx, "policy.view")) return [];
  const rows = await getDb().policyAcknowledgement.findMany({
    where: {
      organizationId: ctx.organizationId,
      userId: ctx.userId,
      acknowledgedAt: null,
      campaign: { closedAt: null, policyVersion: { status: "PUBLISHED", policyDocument: policyVisibilityWhere(ctx) } },
    },
    orderBy: [{ campaign: { dueOn: "asc" } }, { assignedAt: "asc" }],
    select: {
      id: true,
      assignedAt: true,
      campaign: { select: { id: true, dueOn: true, message: true, policyVersion: { select: { versionNumber: true, policyDocument: { select: DOCUMENT_SELECT } } } } },
    },
    take,
  });
  const today = todayUtc(now);
  return rows
    .filter((r) => canViewPolicy(ctx, r.campaign.policyVersion.policyDocument))
    .map((r) => ({
      acknowledgementId: r.id,
      campaignId: r.campaign.id,
      policyNumber: r.campaign.policyVersion.policyDocument.policyNumber,
      title: r.campaign.policyVersion.policyDocument.title,
      versionNumber: r.campaign.policyVersion.versionNumber,
      dueOn: r.campaign.dueOn,
      overdue: r.campaign.dueOn < today,
      message: r.campaign.message,
      assignedAt: r.assignedAt,
    }));
}

/** Documents the caller owns whose version in force is due for review within 30 days or overdue. */
export async function listMyPolicyReviews(ctx: RequestContext, now: Date = new Date(), take = 100) {
  if (!can(ctx, "policy.view")) return [];
  const today = todayUtc(now);
  const soon = new Date(today.getTime() + POLICY_REVIEW_SOON_DAYS * 86_400_000);
  const rows = await getDb().policyVersion.findMany({
    where: { organizationId: ctx.organizationId, status: "PUBLISHED", reviewDate: { lte: soon }, policyDocument: { AND: [policyVisibilityWhere(ctx), { ownerId: ctx.userId }] } },
    orderBy: [{ reviewDate: "asc" }],
    select: { id: true, versionNumber: true, reviewDate: true, policyDocument: { select: DOCUMENT_SELECT } },
    take,
  });
  return rows.flatMap((r) =>
    r.reviewDate && canViewPolicy(ctx, r.policyDocument)
      ? [{ versionId: r.id, policyNumber: r.policyDocument.policyNumber, title: r.policyDocument.title, versionNumber: r.versionNumber, reviewDate: r.reviewDate, overdue: reviewOverdue(r.reviewDate, today) }]
      : [],
  );
}

/** Campaigns on a document's versions with their progress. Outstanding names only for people who manage the document. */
export async function listPolicyCampaigns(ctx: RequestContext, policyNumber: string) {
  const db = getDb();
  const doc = await requirePolicy(db, ctx, { policyNumber }, "policy.view");
  const manage = canOnPolicy(ctx, "policy.manage", doc);
  const campaigns = await db.policyAcknowledgementCampaign.findMany({
    where: { organizationId: ctx.organizationId, policyVersion: { policyDocumentId: doc.id } },
    orderBy: { launchedAt: "desc" },
    select: {
      id: true,
      audienceRoles: true,
      message: true,
      dueOn: true,
      launchedAt: true,
      closedAt: true,
      closeReason: true,
      rowVersion: true,
      launchedBy: { select: { name: true } },
      closedBy: { select: { name: true } },
      policyVersion: { select: { versionNumber: true } },
      acknowledgements: { select: { id: true, userId: true, acknowledgedAt: true, user: { select: { name: true } } }, orderBy: { user: { name: "asc" } } },
    },
    take: 20,
  });
  return {
    manage,
    campaigns: campaigns.map(({ acknowledgements, ...c }) => ({
      ...c,
      asked: acknowledgements.length,
      acknowledged: acknowledgements.filter((a) => a.acknowledgedAt).length,
      yours: acknowledgements.find((a) => a.userId === ctx.userId) ?? null,
      outstanding: manage ? acknowledgements.filter((a) => !a.acknowledgedAt).map((a) => a.user.name) : null,
    })),
  };
}

// ───────────────────────────── For other modules ─────────────────────────────

export type EvidencePolicyVersionRecord = {
  id: string;
  versionNumber: number;
  status: PolicyVersionStatus;
  document: DocumentRow;
};

/** The policy version an evidence operation applies to, if the caller may see its document. */
export async function findPolicyVersionForEvidence(db: Db | Tx, ctx: RequestContext, versionId: string): Promise<EvidencePolicyVersionRecord> {
  if (typeof versionId !== "string" || versionId.length === 0 || versionId.length > 64) throw notFound("Policy version");
  const v = await db.policyVersion.findFirst({
    where: { id: versionId, organizationId: ctx.organizationId },
    select: { id: true, versionNumber: true, status: true, policyDocument: { select: DOCUMENT_SELECT } },
  });
  if (!v) throw notFound("Policy version");
  requireOnPolicy(ctx, "policy.view", v.policyDocument);
  return { id: v.id, versionNumber: v.versionNumber, status: v.status, document: v.policyDocument };
}

export async function lockPolicyVersionForEvidence(tx: Tx, ctx: RequestContext, versionId: string): Promise<EvidencePolicyVersionRecord> {
  await tx.$queryRaw`SELECT "id" FROM "PolicyVersion" WHERE "id" = ${versionId} AND "organizationId" = ${ctx.organizationId} FOR UPDATE`;
  return findPolicyVersionForEvidence(tx, ctx, versionId);
}

export async function findPolicyDocumentRecord(db: Db | Tx, ctx: RequestContext, documentId: string) {
  return requirePolicy(db, ctx, { id: documentId });
}

/** Published policy versions the caller can see, for an exception to name as the policy it deviates from. */
export async function listPublishedPolicyVersions(ctx: RequestContext) {
  if (!can(ctx, "policy.view")) return [];
  const rows = await getDb().policyVersion.findMany({
    where: { organizationId: ctx.organizationId, status: "PUBLISHED", policyDocument: policyVisibilityWhere(ctx) },
    select: { id: true, versionNumber: true, policyDocument: { select: { policyNumber: true, title: true } } },
    orderBy: { policyDocument: { policyNumber: "asc" } },
  });
  return rows.map((r) => ({ id: r.id, label: `${r.policyDocument.policyNumber} v${r.versionNumber} · ${r.policyDocument.title}` }));
}

/**
 * Checks that an exception may name this policy version: published, in the organization and
 * visible to the caller. Returns its label for audit, or throws a validation error.
 */
/** The library version an exception deviates from, as the caller may see it; null when unset or not visible to them. */
export async function describePolicyVersion(ctx: RequestContext, versionId: string | null) {
  if (!versionId || !can(ctx, "policy.view")) return null;
  const v = await getDb().policyVersion.findFirst({
    where: { id: versionId, organizationId: ctx.organizationId, policyDocument: policyVisibilityWhere(ctx) },
    select: { versionNumber: true, status: true, policyDocument: { select: { id: true, policyNumber: true, title: true, classification: true } } },
  });
  if (!v) return null;
  const { policyNumber, title } = v.policyDocument;
  const href = `/policies/${policyNumber}`;
  return {
    id: versionId,
    label: `${policyNumber} v${v.versionNumber} · ${title}`,
    status: v.status,
    href,
    record: { type: "POLICY_DOCUMENT" as const, id: v.policyDocument.id, label: policyNumber, title, href, classification: v.policyDocument.classification },
  };
}

export async function requireDeviablePolicyVersion(db: Db | Tx, ctx: RequestContext, versionId: string) {
  const v = await db.policyVersion.findFirst({
    where: { id: versionId, organizationId: ctx.organizationId, status: "PUBLISHED", policyDocument: policyVisibilityWhere(ctx) },
    select: { versionNumber: true, policyDocument: { select: { policyNumber: true } } },
  });
  if (!v) {
    throw validation("Choose a published policy from the library.", [{ path: "deviatedPolicyVersionId", message: "Choose a published policy you can see." }]);
  }
  return `${v.policyDocument.policyNumber} v${v.versionNumber}`;
}
