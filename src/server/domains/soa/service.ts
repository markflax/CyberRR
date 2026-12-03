import type { Prisma } from "@/generated/prisma/client";
import type { RoleKey } from "@/generated/prisma/enums";
import { roleLabel } from "@/lib/roles";
import { recordAudit } from "@/server/audit/audit";
import { can, requirePermission, riskVisibilityWhere, type RequestContext } from "@/server/authz/authorize";
import { getDb, type Db, type Tx } from "@/server/db";
import { conflict, notFound, validation, workflow } from "@/server/errors";
import { stepDecisionSchema } from "@/server/domains/policy/schemas";
import { libraryVisibilityWhere } from "@/server/domains/evidence/service";
import { excludedParties, route, stepAuthority } from "@/server/platform/workflow/definition";
import { authoritiesUsed, delegationsInForce } from "@/server/platform/workflow/delegation";
import { activeDefinition, decideStep, endOpenRun, startRun } from "@/server/platform/workflow/engine";
import { parse } from "@/server/validation";
import {
  buildSoaContent,
  diffSoaContent,
  isIso27001,
  isLicensedFramework,
  licensedTextIncluded,
  parseSoaContent,
  renderSoaEntries,
  soaContentSha256,
  soaCounts,
  soaCsv,
  soaSubmissionIssues,
  type SoaContent,
  type SoaSource,
  type SoaVisibility,
} from "./rules";
import {
  idSchema,
  soaAddControlSchema,
  soaAttestSchema,
  soaCreateSchema,
  soaEntryUpdateSchema,
  soaExportSchema,
  soaLinkEvidenceSchema,
  soaLinkRiskSchema,
  soaRemoveEntrySchema,
  soaSubmitSchema,
  soaUpdateSchema,
  soaWithdrawSchema,
} from "./schemas";
import { SOA_WORKFLOW } from "./workflow";

/**
 * The Statement of Applicability (G13, ADR-034). One statement per ISO/IEC 27001 framework
 * version, with an entry for every requirement of the version that has no sub-requirements, and
 * organization controls added beyond them.
 *
 * - Read with `soa.view`; prepared with `soa.prepare`; decided with `soa.approve` by someone who
 *   did not submit the statement or edit it since it was last published; exported and printed with
 *   `soa.export`. A licence attestation also needs `framework.import`.
 * - Submitted through the workflow engine (record type STATEMENT_OF_APPLICABILITY). The record
 *   version is the statement's content; approval publishes it as the next numbered version, which
 *   is immutable (database privileges and triggers). The statement then returns to draft.
 * - Risks and evidence the reader cannot see are counted, never named.
 * - Every mutation and every export is audited in its transaction under record type
 *   StatementOfApplicability, with the statement's id, so its history is in one place.
 */

export const AUDIT_TYPE = "StatementOfApplicability";
const PERSON = { select: { id: true, name: true } } as const;
const ORG_ENTRY_ORDER = 1_000_000;

/** Audited actions that change what a statement says. Their actors since the last publication are its authors. */
const EDIT_ACTIONS = [
  "soa.created",
  "soa.updated",
  "soa.licence_attested",
  "soa.entry_updated",
  "soa.entry_added",
  "soa.entry_removed",
  "soa.risk_linked",
  "soa.risk_unlinked",
  "soa.evidence_linked",
  "soa.evidence_unlinked",
];

const stale = () => conflict("This Statement of Applicability was changed by someone else while you were working on it. Reload the page and try again.");

function validId(raw: string, what: string): string {
  const r = idSchema.safeParse(raw);
  if (!r.success) throw notFound(what);
  return r.data;
}

const SOA_CORE = {
  id: true,
  organizationId: true,
  title: true,
  scopeStatement: true,
  status: true,
  licenceAttestation: true,
  licenceAttestedAt: true,
  createdById: true,
  createdAt: true,
  updatedAt: true,
  rowVersion: true,
  frameworkVersion: {
    select: {
      id: true,
      label: true,
      status: true,
      licenceType: true,
      contentScope: true,
      licenceAttestation: true,
      framework: { select: { id: true, key: true, name: true, publisher: true } },
    },
  },
} as const satisfies Prisma.StatementOfApplicabilitySelect;

type SoaCore = Prisma.StatementOfApplicabilityGetPayload<{ select: typeof SOA_CORE }>;

const labelOf = (s: Pick<SoaCore, "title">) => s.title;

async function lockSoa(tx: Tx, ctx: RequestContext, soaId: string): Promise<SoaCore> {
  requirePermission(ctx, "soa.view");
  const id = validId(soaId, "Statement of Applicability");
  const found = await tx.statementOfApplicability.findFirst({ where: { id, organizationId: ctx.organizationId }, select: { id: true } });
  if (!found) throw notFound("Statement of Applicability");
  await tx.$queryRaw`SELECT 1 FROM "StatementOfApplicability" WHERE "id" = ${found.id} FOR UPDATE`;
  return tx.statementOfApplicability.findFirstOrThrow({ where: { id: found.id }, select: SOA_CORE });
}

function requireDraft(s: SoaCore) {
  if (s.status !== "DRAFT") throw workflow("This Statement of Applicability is in review. Withdraw it before changing it.");
}

const ENTRY_SELECT = {
  id: true,
  soaId: true,
  reference: true,
  sortOrder: true,
  requirementId: true,
  controlId: true,
  description: true,
  applicability: true,
  inclusionJustification: true,
  exclusionJustification: true,
  implementationStatus: true,
  ownerId: true,
  owner: PERSON,
  reviewDueOn: true,
  removedAt: true,
  rowVersion: true,
  updatedAt: true,
  requirement: { select: { id: true, identifier: true, title: true, description: true } },
  control: { select: { id: true, controlCode: true, name: true } },
  risks: { where: { removedAt: null }, orderBy: { createdAt: "asc" }, select: { id: true, risk: { select: { id: true, riskNumber: true, title: true } } } },
  evidence: { where: { removedAt: null }, orderBy: { createdAt: "asc" }, select: { id: true, evidence: { select: { id: true, evidenceNumber: true, title: true } } } },
} as const satisfies Prisma.SoaEntrySelect;

type EntryRow = Prisma.SoaEntryGetPayload<{ select: typeof ENTRY_SELECT }>;

async function activeEntries(db: Db | Tx, soaId: string): Promise<EntryRow[]> {
  return db.soaEntry.findMany({ where: { soaId, removedAt: null }, orderBy: [{ sortOrder: "asc" }, { reference: "asc" }], select: ENTRY_SELECT });
}

/** Approved mappings of the entries' requirements, by requirement: the controls a framework entry is met by. */
async function mappedControls(db: Db | Tx, organizationId: string, entries: readonly EntryRow[]) {
  const requirementIds = entries.flatMap((e) => (e.requirementId ? [e.requirementId] : []));
  const rows = requirementIds.length
    ? await db.controlRequirementMapping.findMany({
        where: { organizationId, status: "APPROVED", requirementId: { in: requirementIds } },
        select: { requirementId: true, control: { select: { id: true, controlCode: true, name: true } } },
      })
    : [];
  const byRequirement = new Map<string, { id: string; code: string; name: string }[]>();
  for (const r of rows) byRequirement.set(r.requirementId, [...(byRequirement.get(r.requirementId) ?? []), { id: r.control.id, code: r.control.controlCode, name: r.control.name }]);
  return byRequirement;
}

function sourceOf(s: SoaCore, entries: readonly EntryRow[], mapped: Map<string, { id: string; code: string; name: string }[]>): SoaSource {
  return {
    soa: { id: s.id, title: s.title, scopeStatement: s.scopeStatement, licenceAttestation: s.licenceAttestation },
    framework: s.frameworkVersion.framework,
    version: { label: s.frameworkVersion.label, licenceType: s.frameworkVersion.licenceType, licenceAttestation: s.frameworkVersion.licenceAttestation },
    entries: entries.map((e) => ({
      reference: e.reference,
      sortOrder: e.sortOrder,
      source: e.controlId ? ("ORGANIZATION" as const) : ("FRAMEWORK" as const),
      sourceTitle: e.control ? e.control.name : (e.requirement?.title ?? null),
      sourceText: e.requirement?.description ?? null,
      description: e.description,
      applicability: e.applicability,
      inclusionJustification: e.inclusionJustification,
      exclusionJustification: e.exclusionJustification,
      implementationStatus: e.implementationStatus,
      owner: e.owner,
      reviewDueOn: e.reviewDueOn,
      controls: e.control ? [{ id: e.control.id, code: e.control.controlCode, name: e.control.name }] : (e.requirementId ? (mapped.get(e.requirementId) ?? []) : []),
      risks: e.risks.map((l) => ({ id: l.risk.id, number: l.risk.riskNumber, title: l.risk.title })),
      evidence: e.evidence.map((l) => ({ id: l.evidence.id, number: l.evidence.evidenceNumber, title: l.evidence.title })),
    })),
  };
}

/** The working copy's content, as approval would bind to it now. */
async function workingContent(db: Db | Tx, s: SoaCore): Promise<{ content: SoaContent; entries: EntryRow[] }> {
  const entries = await activeEntries(db, s.id);
  const content = buildSoaContent(sourceOf(s, entries, await mappedControls(db, s.organizationId, entries)));
  return { content, entries };
}

/** Which of the risks and evidence named in the contents the caller may see. */
async function visibilityFor(db: Db | Tx, ctx: RequestContext, contents: readonly SoaContent[]): Promise<SoaVisibility> {
  const riskIds = [...new Set(contents.flatMap((c) => c.entries.flatMap((e) => e.risks.map((r) => r.id))))];
  const evidenceIds = [...new Set(contents.flatMap((c) => c.entries.flatMap((e) => e.evidence.map((d) => d.id))))];
  const [risks, docs] = await Promise.all([
    riskIds.length ? db.risk.findMany({ where: { AND: [riskVisibilityWhere(ctx), { id: { in: riskIds } }] }, select: { id: true } }) : [],
    evidenceIds.length ? db.evidence.findMany({ where: { AND: [libraryVisibilityWhere(ctx), { id: { in: evidenceIds } }] }, select: { id: true } }) : [],
  ]);
  const r = new Set(risks.map((x) => x.id));
  const d = new Set(docs.map((x) => x.id));
  return { risk: (id) => r.has(id), evidence: (id) => d.has(id) };
}

async function latestPublication(db: Db | Tx, soaId: string) {
  return db.soaPublication.findFirst({ where: { soaId }, orderBy: { version: "desc" }, select: { version: true, contentSha256: true, publishedAt: true } });
}

/** People who changed the statement since its last publication, or ever when it was never published. Read from its audit history. */
async function soaAuthors(db: Db | Tx, ctx: RequestContext, soaId: string, since: Date | null): Promise<string[]> {
  const rows = await db.auditEvent.findMany({
    where: { organizationId: ctx.organizationId, recordType: AUDIT_TYPE, recordId: soaId, action: { in: EDIT_ACTIONS }, actorId: { not: null }, ...(since ? { occurredAt: { gt: since } } : {}) },
    distinct: ["actorId"],
    select: { actorId: true },
  });
  return rows.flatMap((r) => (r.actorId ? [r.actorId] : []));
}

// ───────────────────────────── Statements ─────────────────────────────

/** Creates a statement for an active ISO/IEC 27001 version, with an undecided entry for every requirement that has no sub-requirements. */
export async function createSoa(ctx: RequestContext, raw: unknown) {
  requirePermission(ctx, "soa.view");
  requirePermission(ctx, "soa.prepare");
  const input = parse(soaCreateSchema, raw);
  const db = getDb();
  const version = await db.frameworkVersion.findFirst({
    where: { id: input.frameworkVersionId, organizationId: ctx.organizationId },
    select: { id: true, label: true, status: true, framework: { select: { key: true, name: true } } },
  });
  if (!version) throw validation("Some fields need attention.", [{ path: "frameworkVersionId", message: "Choose a framework version of this organization." }]);
  if (!isIso27001(version.framework)) throw validation("Some fields need attention.", [{ path: "frameworkVersionId", message: "A Statement of Applicability is built from an ISO/IEC 27001 version." }]);
  if (version.status !== "ACTIVE") throw workflow("Only an active framework version can be used. Activate it in the Framework Library first.");
  return db.$transaction(
    async (tx) => {
      const existing = await tx.statementOfApplicability.findFirst({ where: { organizationId: ctx.organizationId, frameworkVersionId: version.id }, select: { id: true } });
      if (existing) throw conflict("This framework version already has a Statement of Applicability. Open it instead.");
      const requirements = await tx.frameworkRequirement.findMany({
        where: { frameworkVersionId: version.id },
        orderBy: { sortOrder: "asc" },
        select: { id: true, identifier: true, parentId: true, sortOrder: true },
      });
      const parents = new Set(requirements.flatMap((r) => (r.parentId ? [r.parentId] : [])));
      const leaves = requirements.filter((r) => !parents.has(r.id));
      const soa = await tx.statementOfApplicability.create({
        data: { organizationId: ctx.organizationId, frameworkVersionId: version.id, title: input.title, scopeStatement: input.scopeStatement, createdById: ctx.userId },
        select: { id: true },
      });
      await tx.soaEntry.createMany({
        data: leaves.map((r) => ({ organizationId: ctx.organizationId, soaId: soa.id, requirementId: r.id, reference: r.identifier, sortOrder: r.sortOrder, createdById: ctx.userId })),
      });
      await recordAudit(tx, ctx, {
        action: "soa.created",
        recordType: AUDIT_TYPE,
        recordId: soa.id,
        recordLabel: input.title,
        newValues: { title: input.title, scopeStatement: input.scopeStatement, framework: version.framework.key, version: version.label, entries: leaves.length, status: "DRAFT" },
      });
      return { id: soa.id, entries: leaves.length };
    },
    { timeout: 60_000 },
  );
}

/** Changes a draft statement's title and scope. */
export async function updateSoa(ctx: RequestContext, soaId: string, raw: unknown) {
  const input = parse(soaUpdateSchema, raw);
  return getDb().$transaction(async (tx) => {
    const s = await lockSoa(tx, ctx, soaId);
    requirePermission(ctx, "soa.prepare");
    if (s.rowVersion !== input.rowVersion) throw stale();
    requireDraft(s);
    if (s.title === input.title && s.scopeStatement === input.scopeStatement) return { id: s.id };
    await tx.statementOfApplicability.update({ where: { id: s.id }, data: { title: input.title, scopeStatement: input.scopeStatement, rowVersion: { increment: 1 } } });
    await recordAudit(tx, ctx, {
      action: "soa.updated",
      recordType: AUDIT_TYPE,
      recordId: s.id,
      recordLabel: input.title,
      previousValues: { title: s.title, scopeStatement: s.scopeStatement },
      newValues: { title: input.title, scopeStatement: input.scopeStatement },
    });
    return { id: s.id };
  });
}

/**
 * Records that the organization holds a licence for the framework's text, so that titles and text
 * are included in what is published and exported from then on. Once only; it cannot be changed or
 * withdrawn (the database enforces both).
 */
export async function attestSoaLicence(ctx: RequestContext, soaId: string, raw: unknown, now: Date = new Date()) {
  const input = parse(soaAttestSchema, raw);
  return getDb().$transaction(async (tx) => {
    const s = await lockSoa(tx, ctx, soaId);
    requirePermission(ctx, "soa.prepare");
    requirePermission(ctx, "framework.import");
    if (s.rowVersion !== input.rowVersion) throw stale();
    requireDraft(s);
    if (s.licenceAttestation) throw conflict("A licence attestation is already recorded for this statement.");
    if (!isLicensedFramework(s.frameworkVersion.framework, s.frameworkVersion.licenceType)) throw workflow("This framework's text is not licensed, so no attestation is needed.");
    await tx.statementOfApplicability.update({
      where: { id: s.id },
      data: { licenceAttestation: input.attestation, licenceAttestedById: ctx.userId, licenceAttestedAt: now, rowVersion: { increment: 1 } },
    });
    await recordAudit(tx, ctx, {
      action: "soa.licence_attested",
      recordType: AUDIT_TYPE,
      recordId: s.id,
      recordLabel: labelOf(s),
      newValues: { framework: s.frameworkVersion.framework.key, version: s.frameworkVersion.label, licenceType: s.frameworkVersion.licenceType },
      rationale: input.attestation,
    });
    return { id: s.id };
  });
}

// ───────────────────────────── Entries ─────────────────────────────

async function lockEntry(tx: Tx, ctx: RequestContext, entryId: string) {
  requirePermission(ctx, "soa.view");
  const id = validId(entryId, "Entry");
  const found = await tx.soaEntry.findFirst({ where: { id, organizationId: ctx.organizationId }, select: { id: true, soaId: true } });
  if (!found) throw notFound("Entry");
  const soa = await lockSoa(tx, ctx, found.soaId);
  await tx.$queryRaw`SELECT 1 FROM "SoaEntry" WHERE "id" = ${found.id} FOR UPDATE`;
  const entry = await tx.soaEntry.findFirstOrThrow({ where: { id: found.id }, select: ENTRY_SELECT });
  return { soa, entry };
}

const ENTRY_FIELDS = ["applicability", "inclusionJustification", "exclusionJustification", "implementationStatus", "ownerId", "reviewDueOn", "description"] as const;

/** Records an entry's decision, justification, implementation, owner, review date and description. */
export async function updateSoaEntry(ctx: RequestContext, entryId: string, raw: unknown) {
  const input = parse(soaEntryUpdateSchema, raw);
  return getDb().$transaction(async (tx) => {
    const { soa, entry } = await lockEntry(tx, ctx, entryId);
    requirePermission(ctx, "soa.prepare");
    if (entry.rowVersion !== input.rowVersion) throw stale();
    requireDraft(soa);
    if (entry.removedAt) throw workflow("This entry was removed from the statement.");
    if (input.ownerId) {
      const owner = await tx.user.findFirst({ where: { id: input.ownerId, organizationId: ctx.organizationId, isActive: true }, select: { id: true } });
      if (!owner) throw validation("Some fields need attention.", [{ path: "ownerId", message: "Choose an active person of this organization." }]);
    }
    const next = { ...input, reviewDueOn: input.reviewDueOn ? new Date(`${input.reviewDueOn}T00:00:00Z`) : null };
    const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
    const before: Record<string, unknown> = { ...entry, reviewDueOn: day(entry.reviewDueOn) };
    const after: Record<string, unknown> = { ...next, reviewDueOn: day(next.reviewDueOn) };
    const changed = ENTRY_FIELDS.filter((f) => (before[f] ?? null) !== (after[f] ?? null));
    if (changed.length === 0) return { id: entry.id };
    await tx.soaEntry.update({
      where: { id: entry.id },
      data: {
        applicability: next.applicability,
        inclusionJustification: next.inclusionJustification,
        exclusionJustification: next.exclusionJustification,
        implementationStatus: next.implementationStatus,
        ownerId: next.ownerId,
        reviewDueOn: next.reviewDueOn,
        description: next.description,
        updatedById: ctx.userId,
        rowVersion: { increment: 1 },
      },
    });
    await recordAudit(tx, ctx, {
      action: "soa.entry_updated",
      recordType: AUDIT_TYPE,
      recordId: soa.id,
      recordLabel: `${labelOf(soa)}: ${entry.reference}`,
      previousValues: { reference: entry.reference, ...Object.fromEntries(changed.map((f) => [f, before[f] ?? null])) },
      newValues: { reference: entry.reference, ...Object.fromEntries(changed.map((f) => [f, after[f] ?? null])) },
    });
    return { id: entry.id };
  });
}

/** Adds an organization control beyond the framework as an entry of the statement. */
export async function addSoaControl(ctx: RequestContext, soaId: string, raw: unknown) {
  const input = parse(soaAddControlSchema, raw);
  return getDb().$transaction(async (tx) => {
    const s = await lockSoa(tx, ctx, soaId);
    requirePermission(ctx, "soa.prepare");
    requirePermission(ctx, "control.view");
    if (s.rowVersion !== input.rowVersion) throw stale();
    requireDraft(s);
    const control = await tx.control.findFirst({ where: { id: input.controlId, organizationId: ctx.organizationId }, select: { id: true, controlCode: true, name: true } });
    if (!control) throw validation("Some fields need attention.", [{ path: "controlId", message: "Choose a control of this organization." }]);
    const open = await tx.soaEntry.findFirst({ where: { soaId: s.id, controlId: control.id, removedAt: null }, select: { id: true } });
    if (open) throw conflict("This control is already in the statement.");
    const added = await tx.soaEntry.count({ where: { soaId: s.id, controlId: { not: null } } });
    const entry = await tx.soaEntry.create({
      data: { organizationId: ctx.organizationId, soaId: s.id, controlId: control.id, reference: control.controlCode, sortOrder: ORG_ENTRY_ORDER + added, createdById: ctx.userId },
      select: { id: true },
    });
    await tx.statementOfApplicability.update({ where: { id: s.id }, data: { rowVersion: { increment: 1 } } });
    await recordAudit(tx, ctx, {
      action: "soa.entry_added",
      recordType: AUDIT_TYPE,
      recordId: s.id,
      recordLabel: `${labelOf(s)}: ${control.controlCode}`,
      newValues: { reference: control.controlCode, control: control.name, source: "ORGANIZATION" },
    });
    return { id: entry.id };
  });
}

/** Removes an organization control from the statement, with a reason. Framework entries stay and are marked not applicable instead. */
export async function removeSoaControl(ctx: RequestContext, entryId: string, raw: unknown, now: Date = new Date()) {
  const input = parse(soaRemoveEntrySchema, raw);
  return getDb().$transaction(async (tx) => {
    const { soa, entry } = await lockEntry(tx, ctx, entryId);
    requirePermission(ctx, "soa.prepare");
    if (entry.rowVersion !== input.rowVersion) throw stale();
    requireDraft(soa);
    if (entry.removedAt) throw conflict("This entry was already removed. Reload the page.");
    if (!entry.controlId) throw workflow("A framework requirement stays in the statement. Mark it not applicable, with a justification, instead.");
    await tx.soaEntry.update({ where: { id: entry.id }, data: { removedAt: now, removedById: ctx.userId, removalReason: input.reason, rowVersion: { increment: 1 } } });
    await tx.statementOfApplicability.update({ where: { id: soa.id }, data: { rowVersion: { increment: 1 } } });
    await recordAudit(tx, ctx, {
      action: "soa.entry_removed",
      recordType: AUDIT_TYPE,
      recordId: soa.id,
      recordLabel: `${labelOf(soa)}: ${entry.reference}`,
      previousValues: { reference: entry.reference, source: "ORGANIZATION" },
      rationale: input.reason,
    });
    return { id: entry.id, soaId: soa.id };
  });
}

/** Links a risk the caller can see to an entry. */
export async function linkSoaRisk(ctx: RequestContext, entryId: string, raw: unknown) {
  const input = parse(soaLinkRiskSchema, raw);
  return getDb().$transaction(async (tx) => {
    const { soa, entry } = await lockEntry(tx, ctx, entryId);
    requirePermission(ctx, "soa.prepare");
    requireDraft(soa);
    if (entry.removedAt) throw workflow("This entry was removed from the statement.");
    const risk = await tx.risk.findFirst({ where: { AND: [riskVisibilityWhere(ctx), { id: input.riskId }] }, select: { id: true, riskNumber: true } });
    if (!risk) throw validation("Some fields need attention.", [{ path: "riskId", message: "Choose a risk you can see." }]);
    const open = await tx.soaEntryRisk.findFirst({ where: { entryId: entry.id, riskId: risk.id, removedAt: null }, select: { id: true } });
    if (open) throw conflict("This risk is already linked to the entry.");
    await tx.soaEntryRisk.create({ data: { organizationId: ctx.organizationId, entryId: entry.id, riskId: risk.id, createdById: ctx.userId } });
    await recordAudit(tx, ctx, {
      action: "soa.risk_linked",
      recordType: AUDIT_TYPE,
      recordId: soa.id,
      recordLabel: `${labelOf(soa)}: ${entry.reference}`,
      newValues: { reference: entry.reference, risk: risk.riskNumber },
    });
    return { id: entry.id };
  });
}

/** Removes a risk link. The caller must be able to see the risk. */
export async function unlinkSoaRisk(ctx: RequestContext, linkId: string, now: Date = new Date()) {
  requirePermission(ctx, "soa.view");
  const id = validId(linkId, "Link");
  const db = getDb();
  const link = await db.soaEntryRisk.findFirst({ where: { id, organizationId: ctx.organizationId, removedAt: null, risk: riskVisibilityWhere(ctx) }, select: { id: true, entryId: true } });
  if (!link) throw notFound("Link");
  return db.$transaction(async (tx) => {
    const { soa, entry } = await lockEntry(tx, ctx, link.entryId);
    requirePermission(ctx, "soa.prepare");
    requireDraft(soa);
    const current = await tx.soaEntryRisk.findFirst({ where: { id: link.id, removedAt: null }, select: { risk: { select: { riskNumber: true } } } });
    if (!current) throw conflict("This link was already removed. Reload the page.");
    await tx.soaEntryRisk.update({ where: { id: link.id }, data: { removedAt: now, removedById: ctx.userId } });
    await recordAudit(tx, ctx, {
      action: "soa.risk_unlinked",
      recordType: AUDIT_TYPE,
      recordId: soa.id,
      recordLabel: `${labelOf(soa)}: ${entry.reference}`,
      previousValues: { reference: entry.reference, risk: current.risk.riskNumber },
    });
    return { id: entry.id };
  });
}

/** Links evidence the caller can see to an entry, as evidence of its implementation. */
export async function linkSoaEvidence(ctx: RequestContext, entryId: string, raw: unknown) {
  const input = parse(soaLinkEvidenceSchema, raw);
  return getDb().$transaction(async (tx) => {
    const { soa, entry } = await lockEntry(tx, ctx, entryId);
    requirePermission(ctx, "soa.prepare");
    requireDraft(soa);
    if (entry.removedAt) throw workflow("This entry was removed from the statement.");
    const doc = await tx.evidence.findFirst({ where: { AND: [libraryVisibilityWhere(ctx), { id: input.evidenceId }] }, select: { id: true, evidenceNumber: true } });
    if (!doc) throw validation("Some fields need attention.", [{ path: "evidenceId", message: "Choose evidence you can see." }]);
    const open = await tx.soaEntryEvidence.findFirst({ where: { entryId: entry.id, evidenceId: doc.id, removedAt: null }, select: { id: true } });
    if (open) throw conflict("This evidence is already linked to the entry.");
    await tx.soaEntryEvidence.create({ data: { organizationId: ctx.organizationId, entryId: entry.id, evidenceId: doc.id, createdById: ctx.userId } });
    await recordAudit(tx, ctx, {
      action: "soa.evidence_linked",
      recordType: AUDIT_TYPE,
      recordId: soa.id,
      recordLabel: `${labelOf(soa)}: ${entry.reference}`,
      newValues: { reference: entry.reference, evidence: doc.evidenceNumber },
    });
    return { id: entry.id };
  });
}

/** Removes an evidence link. The caller must be able to see the evidence. */
export async function unlinkSoaEvidence(ctx: RequestContext, linkId: string, now: Date = new Date()) {
  requirePermission(ctx, "soa.view");
  const id = validId(linkId, "Link");
  const db = getDb();
  const link = await db.soaEntryEvidence.findFirst({ where: { id, organizationId: ctx.organizationId, removedAt: null, evidence: libraryVisibilityWhere(ctx) }, select: { id: true, entryId: true } });
  if (!link) throw notFound("Link");
  return db.$transaction(async (tx) => {
    const { soa, entry } = await lockEntry(tx, ctx, link.entryId);
    requirePermission(ctx, "soa.prepare");
    requireDraft(soa);
    const current = await tx.soaEntryEvidence.findFirst({ where: { id: link.id, removedAt: null }, select: { evidence: { select: { evidenceNumber: true } } } });
    if (!current) throw conflict("This link was already removed. Reload the page.");
    await tx.soaEntryEvidence.update({ where: { id: link.id }, data: { removedAt: now, removedById: ctx.userId } });
    await recordAudit(tx, ctx, {
      action: "soa.evidence_unlinked",
      recordType: AUDIT_TYPE,
      recordId: soa.id,
      recordLabel: `${labelOf(soa)}: ${entry.reference}`,
      previousValues: { reference: entry.reference, evidence: current.evidence.evidenceNumber },
    });
    return { id: entry.id };
  });
}

// ───────────────────────────── Approval ─────────────────────────────

async function eligibleApproverCount(tx: Tx, ctx: RequestContext, roles: readonly RoleKey[], excluded: readonly string[]) {
  return tx.user.count({
    where: { organizationId: ctx.organizationId, isActive: true, id: { notIn: [...excluded] }, roles: { some: { organizationId: ctx.organizationId, role: { in: [...roles] } } } },
  });
}

function submissionSource(s: SoaCore, entries: readonly EntryRow[], unchangedSinceVersion: number | null) {
  return {
    scopeStatement: s.scopeStatement,
    licenceAttestation: s.licenceAttestation,
    unchangedSinceVersion,
    entries: entries.map((e) => ({
      reference: e.reference,
      applicability: e.applicability,
      inclusionJustification: e.inclusionJustification,
      exclusionJustification: e.exclusionJustification,
      implementationStatus: e.implementationStatus,
      ownerId: e.ownerId,
      evidenceCount: e.evidence.length,
    })),
  };
}

/**
 * Sends the statement for approval through the active workflow. The caller names the content hash
 * the page showed; if the statement changed since, the submission is refused as stale.
 */
export async function submitSoa(ctx: RequestContext, soaId: string, raw: unknown, now: Date = new Date()) {
  const input = parse(soaSubmitSchema, raw);
  return getDb().$transaction(
    async (tx) => {
      const s = await lockSoa(tx, ctx, soaId);
      requirePermission(ctx, "soa.prepare");
      if (s.rowVersion !== input.rowVersion) throw stale();
      requireDraft(s);
      const definition = await activeDefinition(tx, ctx.organizationId, "STATEMENT_OF_APPLICABILITY");
      const { content, entries } = await workingContent(tx, s);
      const sha = soaContentSha256(content);
      if (sha !== input.contentSha256) throw stale();
      const last = await latestPublication(tx, s.id);
      const issues = soaSubmissionIssues(definition.definition, submissionSource(s, entries, last && last.contentSha256 === sha ? last.version : null));
      if (issues.length) throw validation("This Statement of Applicability is not ready to submit.", issues);
      const facts = { licensedText: content.licensedText === "included" };
      const authors = await soaAuthors(tx, ctx, s.id, last?.publishedAt ?? null);
      const parties = { SUBMITTER: ctx.userId, AUTHOR: last ? authors : [...authors, s.createdById] };
      const routed = route(definition.definition, SOA_WORKFLOW, facts);
      if (!routed.ok) throw workflow(routed.problems.join(" "));
      const excluded = excludedParties(definition.definition, parties);
      for (const step of routed.stages.flatMap((st) => st.steps)) {
        if ((await eligibleApproverCount(tx, ctx, step.eligibleRoles, excluded)) === 0) {
          throw workflow(`No one can decide "${step.label}": it needs an active ${step.eligibleRoles.map(roleLabel).join(" or ")} who did not submit this statement or change it since it was last published.`);
        }
      }
      const run = await startRun(tx, ctx, { subject: { type: "STATEMENT_OF_APPLICABILITY", soaId: s.id }, content: { ...content }, facts, parties, definition, now });
      await tx.statementOfApplicability.update({ where: { id: s.id }, data: { status: "IN_REVIEW", rowVersion: { increment: 1 } } });
      await recordAudit(tx, ctx, {
        action: "soa.submitted",
        recordType: AUDIT_TYPE,
        recordId: s.id,
        recordLabel: labelOf(s),
        previousValues: { status: "DRAFT" },
        newValues: {
          status: "IN_REVIEW",
          entries: content.entries.length,
          licensedText: content.licensedText,
          recordVersion: run.recordVersion.version,
          contentSha256: run.recordVersion.contentSha256,
          workflowDefinitionVersion: run.definitionVersion,
          steps: run.steps.map((st) => st.key),
        },
      });
      return { id: s.id, instanceId: run.instanceId };
    },
    { timeout: 30_000 },
  );
}

/** One decision on one approval step. Approval of the last step publishes the next numbered version. */
export async function decideSoaStep(ctx: RequestContext, raw: unknown, now: Date = new Date()) {
  requirePermission(ctx, "soa.view");
  const input = parse(stepDecisionSchema, raw);
  const db = getDb();
  const step = await db.approvalStep.findFirst({ where: { id: input.stepId, organizationId: ctx.organizationId }, select: { instance: { select: { soaId: true } } } });
  const soaId = step?.instance.soaId;
  if (!soaId) throw notFound("Approval step");
  requirePermission(ctx, "soa.approve");
  return db.$transaction(async (tx) => {
    const s = await lockSoa(tx, ctx, soaId);
    const decided = await decideStep(tx, ctx, { ...input, now });
    if (decided.subject.type !== "STATEMENT_OF_APPLICABILITY" || decided.subject.soaId !== s.id) throw notFound("Approval step");
    if (s.status !== "IN_REVIEW") throw conflict("This Statement of Applicability is no longer in review. Reload the page.");
    const common = { recordType: AUDIT_TYPE, recordId: s.id, recordLabel: labelOf(s), rationale: input.rationale };
    await recordAudit(tx, ctx, {
      ...common,
      action: input.decision === "APPROVE" ? "soa.step_approved" : "soa.step_returned",
      newValues: {
        step: decided.step.key,
        stage: decided.step.stage,
        recordVersion: decided.recordVersion.version,
        contentSha256: decided.recordVersion.contentSha256,
        outcome: decided.outcome,
        ...(decided.onBehalfOf ? { onBehalfOf: { userId: decided.onBehalfOf.delegatorId, name: decided.onBehalfOf.delegatorName }, delegationId: decided.onBehalfOf.delegationId } : {}),
      },
    });
    let published: number | null = null;
    if (decided.outcome === "APPROVED") {
      const last = await latestPublication(tx, s.id);
      published = (last?.version ?? 0) + 1;
      await tx.soaPublication.create({
        data: {
          organizationId: ctx.organizationId,
          soaId: s.id,
          version: published,
          recordVersionId: decided.recordVersion.id,
          contentSha256: decided.recordVersion.contentSha256,
          publishedById: ctx.userId,
          publishedAt: now,
        },
      });
      await tx.statementOfApplicability.update({ where: { id: s.id }, data: { status: "DRAFT", rowVersion: { increment: 1 } } });
      await recordAudit(tx, ctx, {
        ...common,
        action: "soa.published",
        previousValues: { status: "IN_REVIEW" },
        newValues: { status: "DRAFT", version: published, recordVersion: decided.recordVersion.version, contentSha256: decided.recordVersion.contentSha256 },
      });
    } else if (decided.outcome === "RETURNED") {
      await tx.statementOfApplicability.update({ where: { id: s.id }, data: { status: "DRAFT", rowVersion: { increment: 1 } } });
    }
    return { id: s.id, outcome: decided.outcome, version: published };
  });
}

/** Takes a statement in review back to draft, with a reason. The run ends and its open steps are invalidated. */
export async function withdrawSoa(ctx: RequestContext, soaId: string, raw: unknown, now: Date = new Date()) {
  const input = parse(soaWithdrawSchema, raw);
  return getDb().$transaction(async (tx) => {
    const s = await lockSoa(tx, ctx, soaId);
    requirePermission(ctx, "soa.prepare");
    if (s.rowVersion !== input.rowVersion) throw stale();
    if (s.status !== "IN_REVIEW") throw workflow("Only a statement in review can be withdrawn.");
    const ended = await endOpenRun(tx, ctx.organizationId, { type: "STATEMENT_OF_APPLICABILITY", soaId: s.id }, now);
    await tx.statementOfApplicability.update({ where: { id: s.id }, data: { status: "DRAFT", rowVersion: { increment: 1 } } });
    await recordAudit(tx, ctx, {
      action: "soa.withdrawn",
      recordType: AUDIT_TYPE,
      recordId: s.id,
      recordLabel: labelOf(s),
      previousValues: { status: "IN_REVIEW" },
      newValues: { status: "DRAFT", invalidatedSteps: ended?.invalidated ?? 0 },
      rationale: input.reason,
    });
    return { id: s.id };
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

const PUBLICATION_SELECT = { id: true, version: true, contentSha256: true, publishedAt: true, publishedBy: PERSON, recordVersionId: true } as const satisfies Prisma.SoaPublicationSelect;

async function findSoa(db: Db, ctx: RequestContext, soaId: string) {
  requirePermission(ctx, "soa.view");
  const id = validId(soaId, "Statement of Applicability");
  const s = await db.statementOfApplicability.findFirst({ where: { id, organizationId: ctx.organizationId }, select: SOA_CORE });
  if (!s) throw notFound("Statement of Applicability");
  return s;
}

/** The register: every statement with its framework, status, counts and latest published version, and what the caller may create. */
export async function listSoas(ctx: RequestContext) {
  requirePermission(ctx, "soa.view");
  const db = getDb();
  const soas = await db.statementOfApplicability.findMany({
    where: { organizationId: ctx.organizationId },
    orderBy: { createdAt: "asc" },
    select: {
      ...SOA_CORE,
      entries: { where: { removedAt: null }, select: { applicability: true, implementationStatus: true } },
      publications: { orderBy: { version: "desc" }, take: 1, select: PUBLICATION_SELECT },
    },
  });
  const prepare = can(ctx, "soa.prepare");
  const used = new Set(soas.map((s) => s.frameworkVersion.id));
  const candidates = prepare
    ? (
        await db.frameworkVersion.findMany({
          where: { organizationId: ctx.organizationId, status: "ACTIVE" },
          orderBy: { importedAt: "asc" },
          select: { id: true, label: true, licenceType: true, requirementCount: true, framework: { select: { key: true, name: true } } },
        })
      ).filter((v) => isIso27001(v.framework) && !used.has(v.id))
    : [];
  return {
    soas: soas.map(({ entries, publications, ...s }) => ({ ...s, counts: soaCounts(entries), latest: publications[0] ?? null })),
    candidates,
    can: { prepare, export: can(ctx, "soa.export") },
  };
}

/**
 * One statement as its page shows it: entries with their decisions, the working copy's hash and
 * submission issues, approval runs with what the caller may decide, published versions, and what
 * the caller may do.
 */
export async function getSoaDetail(ctx: RequestContext, soaId: string, now: Date = new Date()) {
  const db = getDb();
  const s = await findSoa(db, ctx, soaId);
  const [{ content, entries }, publications, runs, definition, creator, attestedBy] = await Promise.all([
    workingContent(db, s),
    db.soaPublication.findMany({ where: { soaId: s.id }, orderBy: { version: "desc" }, select: PUBLICATION_SELECT }),
    db.workflowInstance.findMany({ where: { organizationId: ctx.organizationId, soaId: s.id }, orderBy: { submittedAt: "desc" }, select: RUN_SELECT }),
    activeDefinition(db, ctx.organizationId, "STATEMENT_OF_APPLICABILITY").catch(() => null),
    db.user.findFirst({ where: { id: s.createdById }, select: { id: true, name: true } }),
    db.statementOfApplicability.findFirst({ where: { id: s.id }, select: { licenceAttestedBy: PERSON } }),
  ]);
  const sha = soaContentSha256(content);
  const visible = await visibilityFor(db, ctx, [content]);
  const rendered = new Map(renderSoaEntries(content, visible).map((e) => [`${e.source}:${e.reference}`, e]));
  const mayApprove = can(ctx, "soa.approve");
  const delegations = mayApprove && runs.some((r) => r.status === "IN_PROGRESS") ? await delegationsInForce(db, ctx, "STATEMENT_OF_APPLICABILITY", now) : [];
  const decorated = runs.map((run) => {
    const deciderIds = authoritiesUsed(run.steps.flatMap((st) => (st.decision ? [st.decision] : [])));
    return {
      ...run,
      steps: run.steps.map((st) => {
        const authority = mayApprove
          ? stepAuthority(ctx, st, { status: run.status, excludedPartyIds: run.excludedPartyIds, deciderIds }, delegations)
          : { blocker: "Your role does not include approving Statements of Applicability.", onBehalfOf: null };
        return { ...st, overdue: st.status === "PENDING" && st.slaDueAt !== null && st.slaDueAt < now, blocker: authority.blocker, onBehalfOfName: authority.onBehalfOf?.delegatorName ?? null };
      }),
      excludedYou: run.excludedPartyIds.includes(ctx.userId),
    };
  });
  const last = publications[0] ?? null;
  const prepare = can(ctx, "soa.prepare");
  const draft = s.status === "DRAFT";
  const licensed = isLicensedFramework(s.frameworkVersion.framework, s.frameworkVersion.licenceType);
  return {
    soa: { ...s, createdBy: creator, licenceAttestedBy: attestedBy?.licenceAttestedBy ?? null },
    entries: entries.map((e) => {
      const source = e.controlId ? ("ORGANIZATION" as const) : ("FRAMEWORK" as const);
      const r = rendered.get(`${source}:${e.reference}`);
      return {
        id: e.id,
        reference: e.reference,
        source,
        title: e.control?.name ?? e.requirement?.title ?? null,
        applicability: e.applicability,
        implementationStatus: e.implementationStatus,
        owner: e.owner,
        reviewDueOn: e.reviewDueOn,
        controls: r?.controls ?? [],
        risks: r?.risks.length ?? 0,
        hiddenRisks: r?.hiddenRisks ?? 0,
        evidence: r?.evidence.length ?? 0,
        hiddenEvidence: r?.hiddenEvidence ?? 0,
      };
    }),
    counts: soaCounts(entries),
    contentSha256: sha,
    licensedText: content.licensedText,
    licensed,
    unchangedSinceVersion: last && last.contentSha256 === sha ? last.version : null,
    submissionIssues: draft && definition ? soaSubmissionIssues(definition.definition, submissionSource(s, entries, last && last.contentSha256 === sha ? last.version : null)) : [],
    definition: definition ? { version: definition.version } : null,
    runs: decorated,
    publications,
    can: {
      prepare: prepare && draft,
      attest: prepare && draft && can(ctx, "framework.import") && licensed && !s.licenceAttestation && !s.frameworkVersion.licenceAttestation,
      submit: prepare && draft,
      withdraw: prepare && s.status === "IN_REVIEW",
      export: can(ctx, "soa.export"),
    },
  };
}

export type SoaDetail = Awaited<ReturnType<typeof getSoaDetail>>;

/** One entry with its requirement or control, mapped controls, links the caller can see, and the choices for editing it. */
export async function getSoaEntryDetail(ctx: RequestContext, soaId: string, entryId: string) {
  const db = getDb();
  const s = await findSoa(db, ctx, soaId);
  const id = validId(entryId, "Entry");
  const entry = await db.soaEntry.findFirst({
    where: { id, soaId: s.id, organizationId: ctx.organizationId, removedAt: null },
    select: { ...ENTRY_SELECT, removalReason: true, updatedBy: PERSON, createdBy: PERSON },
  });
  if (!entry) throw notFound("Entry");
  const [mapped, visibleRisks, visibleEvidence] = await Promise.all([
    entry.requirementId
      ? db.controlRequirementMapping.findMany({
          where: { organizationId: ctx.organizationId, requirementId: entry.requirementId, status: { not: "RETIRED" } },
          orderBy: { createdAt: "asc" },
          select: { id: true, status: true, coverage: true, control: { select: { id: true, controlCode: true, name: true } } },
        })
      : [],
    db.risk.findMany({ where: { AND: [riskVisibilityWhere(ctx), { id: { in: entry.risks.map((l) => l.risk.id) } }] }, select: { id: true } }),
    db.evidence.findMany({ where: { AND: [libraryVisibilityWhere(ctx), { id: { in: entry.evidence.map((l) => l.evidence.id) } }] }, select: { id: true } }),
  ]);
  const riskSet = new Set(visibleRisks.map((r) => r.id));
  const evidenceSet = new Set(visibleEvidence.map((d) => d.id));
  const edit = can(ctx, "soa.prepare") && s.status === "DRAFT";
  const [people, riskOptions, evidenceOptions] = edit
    ? await Promise.all([
        db.user.findMany({ where: { organizationId: ctx.organizationId, isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
        db.risk.findMany({ where: { AND: [riskVisibilityWhere(ctx), { id: { notIn: entry.risks.map((l) => l.risk.id) } }] }, orderBy: { riskNumber: "asc" }, take: 500, select: { id: true, riskNumber: true, title: true } }),
        db.evidence.findMany({ where: { AND: [libraryVisibilityWhere(ctx), { id: { notIn: entry.evidence.map((l) => l.evidence.id) } }] }, orderBy: { evidenceNumber: "asc" }, take: 500, select: { id: true, evidenceNumber: true, title: true } }),
      ])
    : [[], [], []];
  const { risks, evidence, ...rest } = entry;
  return {
    soa: s,
    entry: rest,
    risks: risks.filter((l) => riskSet.has(l.risk.id)),
    hiddenRisks: risks.filter((l) => !riskSet.has(l.risk.id)).length,
    evidence: evidence.filter((l) => evidenceSet.has(l.evidence.id)),
    hiddenEvidence: evidence.filter((l) => !evidenceSet.has(l.evidence.id)).length,
    mappings: mapped,
    licensedText: licensedTextIncluded({
      framework: s.frameworkVersion.framework,
      licenceType: s.frameworkVersion.licenceType,
      versionAttestation: s.frameworkVersion.licenceAttestation,
      soaAttestation: s.licenceAttestation,
    }),
    people,
    riskOptions: riskOptions.map((r) => ({ id: r.id, name: `${r.riskNumber} ${r.title}` })),
    evidenceOptions: evidenceOptions.map((d) => ({ id: d.id, name: `${d.evidenceNumber} ${d.title}` })),
    can: { edit, remove: edit && entry.controlId !== null },
  };
}

export type SoaEntryDetail = Awaited<ReturnType<typeof getSoaEntryDetail>>;

/** Controls of the organization not yet in the statement, for adding one. */
export async function listSoaControlOptions(ctx: RequestContext, soaId: string) {
  const db = getDb();
  const s = await findSoa(db, ctx, soaId);
  if (!can(ctx, "soa.prepare") || !can(ctx, "control.view") || s.status !== "DRAFT") return { soa: s, controls: [] };
  const inUse = await db.soaEntry.findMany({ where: { soaId: s.id, controlId: { not: null }, removedAt: null }, select: { controlId: true } });
  const controls = await db.control.findMany({
    where: { organizationId: ctx.organizationId, id: { notIn: inUse.flatMap((e) => (e.controlId ? [e.controlId] : [])) } },
    orderBy: { controlCode: "asc" },
    select: { id: true, controlCode: true, name: true },
  });
  return { soa: s, controls: controls.map((c) => ({ id: c.id, name: `${c.controlCode} ${c.name}` })) };
}

async function publicationContent(db: Db, s: SoaCore, version: number) {
  const pub = await db.soaPublication.findFirst({ where: { soaId: s.id, version }, select: { ...PUBLICATION_SELECT, recordVersion: { select: { content: true, contentSha256: true } } } });
  if (!pub) throw notFound("Version");
  const content = parseSoaContent(pub.recordVersion.content);
  if (soaContentSha256(content) !== pub.contentSha256) throw new Error(`Published version ${version} of ${s.id} does not match its recorded hash.`);
  return { pub, content };
}

/** One published version, with what changed from the version before it. */
export async function getSoaVersion(ctx: RequestContext, soaId: string, rawVersion: unknown) {
  const db = getDb();
  const s = await findSoa(db, ctx, soaId);
  const version = parse(soaExportSchema, { version: rawVersion }).version;
  if (!version) throw notFound("Version");
  const { pub, content } = await publicationContent(db, s, version);
  const previous = version > 1 ? await publicationContent(db, s, version - 1) : null;
  const visible = await visibilityFor(db, ctx, previous ? [content, previous.content] : [content]);
  return {
    soa: s,
    publication: { id: pub.id, version: pub.version, contentSha256: pub.contentSha256, publishedAt: pub.publishedAt, publishedBy: pub.publishedBy },
    content,
    entries: renderSoaEntries(content, visible),
    diff: previous ? diffSoaContent(previous.content, content) : null,
    can: { export: can(ctx, "soa.export") },
  };
}

/** The content of a version for export: a published version, or the working copy labelled as a draft. */
async function exportable(db: Db, ctx: RequestContext, soaId: string, raw: unknown) {
  const s = await findSoa(db, ctx, soaId);
  requirePermission(ctx, "soa.export");
  const { version } = parse(soaExportSchema, raw ?? {});
  if (version) {
    const { pub, content } = await publicationContent(db, s, version);
    return { s, content, approval: { version: pub.version, approvedBy: pub.publishedBy.name, approvedOn: pub.publishedAt.toISOString().slice(0, 10) }, sha: pub.contentSha256 };
  }
  const { content } = await workingContent(db, s);
  return { s, content, approval: null, sha: soaContentSha256(content) };
}

/** The CSV of a version for the caller, with risks and evidence they cannot see counted, not named. Audited. */
export async function exportSoaCsv(ctx: RequestContext, soaId: string, raw: unknown) {
  const db = getDb();
  const { s, content, approval, sha } = await exportable(db, ctx, soaId, raw);
  const csv = soaCsv(content, await visibilityFor(db, ctx, [content]), approval);
  await db.$transaction((tx) =>
    recordAudit(tx, ctx, {
      action: "soa.exported",
      recordType: AUDIT_TYPE,
      recordId: s.id,
      recordLabel: labelOf(s),
      newValues: { format: "csv", version: approval?.version ?? "working copy", rowCount: content.entries.length, contentSha256: sha, licensedText: content.licensedText },
    }),
  );
  const slug = s.frameworkVersion.framework.key.replace(/[^a-z0-9-]/g, "");
  return { csv, filename: `statement-of-applicability-${slug}-${approval ? `v${approval.version}` : "draft"}.csv` };
}

/** A version laid out for printing, for the caller. Audited. */
export async function getSoaPrint(ctx: RequestContext, soaId: string, raw: unknown) {
  const db = getDb();
  const { s, content, approval, sha } = await exportable(db, ctx, soaId, raw);
  const entries = renderSoaEntries(content, await visibilityFor(db, ctx, [content]));
  await db.$transaction((tx) =>
    recordAudit(tx, ctx, {
      action: "soa.printed",
      recordType: AUDIT_TYPE,
      recordId: s.id,
      recordLabel: labelOf(s),
      newValues: { format: "print", version: approval?.version ?? "working copy", rowCount: content.entries.length, contentSha256: sha, licensedText: content.licensedText },
    }),
  );
  return { soa: s, content, entries, approval, contentSha256: sha };
}

export async function listSoaActivity(ctx: RequestContext, soaId: string, take = 300) {
  const db = getDb();
  const s = await findSoa(db, ctx, soaId);
  return db.auditEvent.findMany({
    where: { organizationId: ctx.organizationId, recordType: AUDIT_TYPE, recordId: s.id },
    orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
    take,
  });
}

// ───────────────────────────── Approvals inbox ─────────────────────────────

/** Statement approval steps waiting on the caller: routed to one of their roles, or overdue and escalated to it. */
export async function listMySoaApprovals(ctx: RequestContext, now: Date = new Date()) {
  if (!can(ctx, "soa.view")) return [];
  const mayApprove = can(ctx, "soa.approve");
  const delegations = mayApprove ? await delegationsInForce(getDb(), ctx, "STATEMENT_OF_APPLICABILITY", now) : [];
  const lentRoles = [...new Set(delegations.flatMap((d) => d.delegatorRoles))];
  const steps = await getDb().approvalStep.findMany({
    where: {
      organizationId: ctx.organizationId,
      status: "PENDING",
      instance: { status: "IN_PROGRESS", subjectType: "STATEMENT_OF_APPLICABILITY" },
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
          soa: { select: { id: true, title: true, frameworkVersion: { select: { label: true, framework: { select: { name: true } } } } } },
        },
      },
    },
    take: 200,
  });
  return steps.flatMap((st) => {
    const soa = st.instance.soa;
    if (!soa) return [];
    const authority = mayApprove
      ? stepAuthority(ctx, st, { status: st.instance.status, excludedPartyIds: st.instance.excludedPartyIds, deciderIds: authoritiesUsed(st.instance.decisions) }, delegations)
      : { blocker: "Your role does not include approving Statements of Applicability.", onBehalfOf: null };
    const blocker = authority.blocker;
    const eligible = st.eligibleRoles.some((r) => ctx.roles.includes(r) || lentRoles.includes(r));
    if (eligible && blocker && !st.escalationRoles.some((r) => ctx.roles.includes(r))) return [];
    return [
      {
        stepId: st.id,
        soaId: soa.id,
        title: soa.title,
        framework: `${soa.frameworkVersion.framework.name} ${soa.frameworkVersion.label}`,
        step: st.label,
        stage: st.stageLabel,
        submittedBy: st.instance.submittedBy.name,
        submittedAt: st.instance.submittedAt,
        slaDueAt: st.slaDueAt,
        overdue: st.slaDueAt !== null && st.slaDueAt < now,
        escalated: !eligible || blocker !== null,
        blocker,
        onBehalfOfName: authority.onBehalfOf?.delegatorName ?? null,
      },
    ];
  });
}
