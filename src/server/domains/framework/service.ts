import { createHash, randomUUID } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import { recordAudit } from "@/server/audit/audit";
import { can, requirePermission, type RequestContext } from "@/server/authz/authorize";
import { getDb, type Db, type Tx } from "@/server/db";
import { conflict, notFound, validation, workflow } from "@/server/errors";
import { parse, todayUtc, toDate } from "@/server/validation";
import { builtInCatalogs, identifierCatalogs, loadBuiltInCatalog } from "./builtin";
import { licensedContentMatch, needsAttestation, normalizeImport, type CatalogFramework, type CatalogRequirement, type CatalogVersion } from "./catalog";
import { computeSuccession, deadlineState, successionSummary, unknownReplacements, versionDecisionBlocker, type DeadlineState } from "./rules";
import {
  applicabilitySchema,
  builtInSchema,
  deadlineDueSchema,
  deadlineInputSchema,
  deadlineRetireSchema,
  exportRequirementsSchema,
  frameworkKeySchema,
  idSchema,
  importCheckSchema,
  importSchema,
  obligationFilterSchema,
  obligationInputSchema,
  obligationUpdateSchema,
  requirementQuerySchema,
  versionDecisionSchema,
  type ImportCheckInput,
} from "./schemas";

/**
 * The framework library and compliance obligations (G10, ADR-031).
 *
 * - Frameworks are data of one organization. A version is imported (JSON, CSV or OSCAL) or added
 *   from a shipped public catalog, waits for activation, and is activated or rejected by someone
 *   with `framework.manage` who did not import it. Activation supersedes the version before it.
 *   Requirements never change once imported.
 * - Licensed content (ISO, SIG, CAIQ and the like) is never shipped. It is imported by the
 *   customer as customer licensed, with an attestation that is audited, or as identifiers only.
 *   Exports leave licensed text out unless asked to include it.
 * - Nothing applies until the organization records that it does (`FrameworkApplicability`).
 * - Obligation details sit on requirements of regulations: regulator, jurisdiction, type and
 *   deadlines. The platform records deadlines; it never decides whether an event triggers one.
 * - Every mutation and export is audited in its transaction: frameworks and versions under
 *   record type Framework, obligations under ObligationDetail.
 */

const AUDIT_FRAMEWORK = "Framework";
const AUDIT_OBLIGATION = "ObligationDetail";
const PERSON = { select: { id: true, name: true } } as const;
const CHUNK = 500;

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");
const stale = () => conflict("This record was changed by someone else while you were working on it. Reload the page and try again.");

function validId(raw: string, what: string): string {
  const r = idSchema.safeParse(raw);
  if (!r.success) throw notFound(what);
  return r.data;
}

async function findFramework(db: Db | Tx, ctx: RequestContext, key: string) {
  requirePermission(ctx, "framework.view");
  const k = frameworkKeySchema.safeParse(key);
  if (!k.success) throw notFound("Framework");
  const framework = await db.framework.findFirst({ where: { organizationId: ctx.organizationId, key: k.data } });
  if (!framework) throw notFound("Framework");
  return framework;
}

/**
 * Frameworks the organization recorded as applicable (G10), for other domains to name: an
 * assessment's regulatory applicability (G15). The caller authorizes its own record; framework
 * names and applicability are not restricted information within the organization.
 */
export async function listApplicableFrameworks(db: Db | Tx, organizationId: string) {
  return db.framework.findMany({
    where: { organizationId, applicability: { status: "APPLICABLE" } },
    orderBy: { name: "asc" },
    select: { id: true, key: true, name: true },
  });
}

// ───────────────────────────── Library ─────────────────────────────

/** Every framework of the organization with its versions and applicability, and the shipped catalogs not yet added. */
export async function listFrameworks(ctx: RequestContext) {
  requirePermission(ctx, "framework.view");
  const db = getDb();
  const frameworks = await db.framework.findMany({
    where: { organizationId: ctx.organizationId },
    orderBy: { name: "asc" },
    select: {
      id: true,
      key: true,
      name: true,
      kind: true,
      publisher: true,
      applicability: { select: { status: true, decidedAt: true } },
      versions: {
        orderBy: { importedAt: "desc" },
        select: { id: true, label: true, status: true, licenceType: true, contentScope: true, requirementCount: true, importedAt: true },
      },
    },
  });
  const activeIds = frameworks.flatMap((f) => f.versions.filter((v) => v.status === "ACTIVE").map((v) => v.id));
  const mapped = activeIds.length
    ? await db.controlRequirementMapping.groupBy({
        by: ["requirementId"],
        where: { organizationId: ctx.organizationId, status: "APPROVED", requirement: { frameworkVersionId: { in: activeIds } } },
      })
    : [];
  const mappedByVersion = new Map<string, number>();
  if (mapped.length) {
    const reqs = await db.frameworkRequirement.findMany({ where: { id: { in: mapped.map((m) => m.requirementId) } }, select: { frameworkVersionId: true } });
    for (const r of reqs) mappedByVersion.set(r.frameworkVersionId, (mappedByVersion.get(r.frameworkVersionId) ?? 0) + 1);
  }
  const added = new Set(frameworks.flatMap((f) => f.versions.filter((v) => v.status !== "REJECTED").map((v) => `${f.key}@${v.label}`)));
  const builtIns = can(ctx, "framework.import")
    ? [...builtInCatalogs(), ...identifierCatalogs()]
        .filter((b) => !added.has(`${b.catalog.framework.key}@${b.catalog.version.label}`))
        .map((b) => ({
          file: b.file,
          name: b.catalog.framework.name,
          kind: b.catalog.framework.kind,
          publisher: b.catalog.framework.publisher,
          label: b.catalog.version.label,
          licenceType: b.catalog.version.licenceType,
          contentScope: b.catalog.version.contentScope,
          requirementCount: b.catalog.requirements.length,
          sourceUrl: b.catalog.version.sourceUrl,
        }))
    : [];
  return {
    frameworks: frameworks.map((f) => {
      const active = f.versions.find((v) => v.status === "ACTIVE") ?? null;
      return {
        ...f,
        active,
        pending: f.versions.filter((v) => v.status === "PENDING_APPROVAL").length,
        approvedRequirementsMapped: active ? (mappedByVersion.get(active.id) ?? 0) : null,
      };
    }),
    builtIns,
    can: { import: can(ctx, "framework.import"), manage: can(ctx, "framework.manage") },
  };
}

const VERSION_SELECT = {
  id: true,
  label: true,
  status: true,
  licenceType: true,
  contentScope: true,
  attribution: true,
  sourceName: true,
  sourceUrl: true,
  sourceVersion: true,
  publishedOn: true,
  importFormat: true,
  contentSha256: true,
  requirementCount: true,
  licenceAttestation: true,
  importedAt: true,
  importedById: true,
  importedBy: PERSON,
  decidedAt: true,
  decidedBy: PERSON,
  decisionRationale: true,
  supersededAt: true,
} as const satisfies Prisma.FrameworkVersionSelect;

/**
 * One framework: its versions (with who may activate them), applicability, and the requirements of
 * one version (the active one unless another label is asked for), filtered and with mapping counts.
 */
export async function getFrameworkDetail(ctx: RequestContext, key: string, rawQuery: unknown = {}) {
  const db = getDb();
  const framework = await findFramework(db, ctx, key);
  const query = parse(requirementQuerySchema, rawQuery);
  const [versions, applicability] = await Promise.all([
    db.frameworkVersion.findMany({ where: { frameworkId: framework.id }, orderBy: { importedAt: "desc" }, select: VERSION_SELECT }),
    db.frameworkApplicability.findUnique({ where: { frameworkId: framework.id }, include: { decidedBy: PERSON } }),
  ]);
  const selected =
    (query.version ? versions.find((v) => v.label === query.version) : null) ??
    versions.find((v) => v.status === "ACTIVE") ??
    versions.find((v) => v.status === "PENDING_APPROVAL") ??
    versions[0] ??
    null;
  const LIMIT = 400;
  const where: Prisma.FrameworkRequirementWhereInput = selected
    ? {
        frameworkVersionId: selected.id,
        ...(query.q
          ? {
              OR: [
                { identifier: { contains: query.q, mode: "insensitive" } },
                { title: { contains: query.q, mode: "insensitive" } },
                { description: { contains: query.q, mode: "insensitive" } },
              ],
            }
          : {}),
      }
    : { id: "__none__" };
  const [total, requirements] = await Promise.all([
    db.frameworkRequirement.count({ where }),
    db.frameworkRequirement.findMany({
      where,
      orderBy: { sortOrder: "asc" },
      take: LIMIT,
      select: { id: true, identifier: true, title: true, parentId: true, category: true, obligation: { select: { id: true } } },
    }),
  ]);
  const counts = requirements.length
    ? await db.controlRequirementMapping.groupBy({
        by: ["requirementId", "status"],
        where: { organizationId: ctx.organizationId, requirementId: { in: requirements.map((r) => r.id) }, status: { not: "RETIRED" } },
        _count: { _all: true },
      })
    : [];
  const countOf = (id: string, status: string) => counts.find((c) => c.requirementId === id && c.status === status)?._count._all ?? 0;
  const manage = can(ctx, "framework.manage");
  return {
    framework,
    versions: versions.map((v) => ({ ...v, decisionBlocker: manage ? versionDecisionBlocker(ctx.userId, v) : "You cannot activate framework versions." })),
    applicability,
    selected,
    requirements: requirements.map((r) => ({ ...r, approved: countOf(r.id, "APPROVED"), open: countOf(r.id, "DRAFT") + countOf(r.id, "IN_REVIEW") })),
    total,
    limit: LIMIT,
    query,
    can: { manage, import: can(ctx, "framework.import"), map: can(ctx, "framework.map"), export: can(ctx, "framework.export") },
  };
}

export type FrameworkDetail = Awaited<ReturnType<typeof getFrameworkDetail>>;

/** One requirement with its parent, children, succession, mappings and obligation. */
export async function getRequirementDetail(ctx: RequestContext, requirementId: string, now: Date = new Date()) {
  requirePermission(ctx, "framework.view");
  const id = validId(requirementId, "Requirement");
  const db = getDb();
  const requirement = await db.frameworkRequirement.findFirst({
    where: { id, organizationId: ctx.organizationId },
    include: {
      frameworkVersion: { select: { id: true, label: true, status: true, licenceType: true, contentScope: true, attribution: true, framework: { select: { id: true, key: true, name: true, kind: true } } } },
      parent: { select: { id: true, identifier: true, title: true } },
      children: { orderBy: { sortOrder: "asc" }, select: { id: true, identifier: true, title: true } },
      successors: { include: { toRequirement: { select: { id: true, identifier: true, title: true, frameworkVersion: { select: { label: true, status: true } } } } } },
      predecessors: { include: { fromRequirement: { select: { id: true, identifier: true, title: true, frameworkVersion: { select: { label: true, status: true } } } } } },
      mappings: {
        orderBy: [{ status: "asc" }, { createdAt: "asc" }],
        select: {
          id: true,
          coverage: true,
          status: true,
          rationale: true,
          approvedAt: true,
          approvedBy: PERSON,
          control: { select: { id: true, controlCode: true, name: true } },
        },
      },
      obligation: {
        include: {
          owner: PERSON,
          deadlines: { orderBy: { createdAt: "asc" }, include: { createdBy: PERSON, retiredBy: PERSON } },
        },
      },
    },
  });
  if (!requirement) throw notFound("Requirement");
  const today = todayUtc(now);
  const mayMap = can(ctx, "framework.map") && can(ctx, "control.view");
  const mappedControls = new Set(requirement.mappings.filter((m) => m.status !== "RETIRED").map((m) => m.control.id));
  const controls = mayMap && requirement.frameworkVersion.status === "ACTIVE"
    ? (await db.control.findMany({ where: { organizationId: ctx.organizationId }, orderBy: { controlCode: "asc" }, select: { id: true, controlCode: true, name: true } })).filter((c) => !mappedControls.has(c.id))
    : [];
  const manage = can(ctx, "framework.manage");
  const people = manage ? await db.user.findMany({ where: { organizationId: ctx.organizationId, isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }) : [];
  return {
    requirement,
    obligation: requirement.obligation
      ? { ...requirement.obligation, deadlines: requirement.obligation.deadlines.map((d) => ({ ...d, state: deadlineState(d, today) })) }
      : null,
    controls,
    people,
    can: {
      map: mayMap && requirement.frameworkVersion.status === "ACTIVE",
      manageObligation: manage && requirement.frameworkVersion.framework.kind === "REGULATION",
    },
  };
}

// ───────────────────────────── Import ─────────────────────────────

interface Prepared {
  sha256: string;
  framework: CatalogFramework;
  existing: { id: string; name: string; kind: string } | null;
  version: CatalogVersion;
  requirements: CatalogRequirement[];
  notes: string[];
  previous: { id: string; label: string; requirements: { id: string; identifier: string; title: string | null; description: string | null }[] } | null;
}

type Preparation = { ok: true; prepared: Prepared } | { ok: false; problems: { line: number; field: string; message: string }[] };

async function prepareImport(db: Db | Tx, ctx: RequestContext, input: ImportCheckInput, digest: string): Promise<Preparation> {
  const normalized = normalizeImport(input);
  if (!normalized.ok) return normalized;
  const { framework, version, requirements, notes } = normalized;
  const problems: { line: number; field: string; message: string }[] = [];
  const existing = await db.framework.findFirst({ where: { organizationId: ctx.organizationId, key: framework.key }, select: { id: true, name: true, kind: true } });
  if (existing && existing.kind !== framework.kind) {
    problems.push({ line: 0, field: "framework.kind", message: `The framework ${framework.key} already exists as a ${existing.kind.toLowerCase()}. Import its versions with the same kind.` });
  }
  let previous: Prepared["previous"] = null;
  if (existing) {
    const clash = await db.frameworkVersion.findFirst({ where: { frameworkId: existing.id, label: version.label }, select: { status: true } });
    if (clash) problems.push({ line: 0, field: "version.label", message: `Version ${version.label} of ${existing.name} is already in the library.` });
    const active = await db.frameworkVersion.findFirst({ where: { frameworkId: existing.id, status: "ACTIVE" }, select: { id: true, label: true } });
    if (active) {
      previous = {
        ...active,
        requirements: await db.frameworkRequirement.findMany({ where: { frameworkVersionId: active.id }, select: { id: true, identifier: true, title: true, description: true } }),
      };
    }
  }
  const unknown = unknownReplacements(previous?.requirements ?? [], requirements);
  if (unknown.length) {
    problems.push({
      line: 0,
      field: "replaces",
      message: previous
        ? `These replaced identifiers are not in the active version ${previous.label}: ${unknown.slice(0, 10).join(", ")}${unknown.length > 10 ? "…" : ""}.`
        : "The file names replaced requirements, but the framework has no active version to replace.",
    });
  }
  if (problems.length) return { ok: false, problems };
  return { ok: true, prepared: { sha256: digest, framework, existing, version, requirements, notes, previous } };
}

function previewOf(p: Prepared) {
  const links = p.previous ? computeSuccession(p.previous.requirements, p.requirements) : [];
  return {
    sha256: p.sha256,
    framework: { ...p.framework, isNew: !p.existing, existingName: p.existing?.name ?? null },
    version: p.version,
    requirementCount: p.requirements.length,
    withTitles: p.requirements.filter((r) => r.title).length,
    withText: p.requirements.filter((r) => r.description).length,
    obligations: p.requirements.filter((r) => r.obligation).length,
    needsAttestation: needsAttestation(p.version.licenceType),
    licensedPublication: licensedContentMatch(p.framework),
    succession: p.previous ? { from: p.previous.label, ...successionSummary(links) } : null,
    notes: p.notes,
    sample: p.requirements.slice(0, 8).map((r) => ({ identifier: r.identifier, title: r.title })),
  };
}

export type ImportPreview = ReturnType<typeof previewOf>;
export type ImportCheck = { ok: true; preview: ImportPreview } | { ok: false; problems: { line: number; field: string; message: string }[] };

/** Validates an import file without writing anything, and shows what it would create. */
export async function checkFrameworkImport(ctx: RequestContext, raw: unknown): Promise<ImportCheck> {
  requirePermission(ctx, "framework.import");
  const input = parse(importCheckSchema, raw);
  const prepared = await prepareImport(getDb(), ctx, input, sha256(input.content));
  return prepared.ok ? { ok: true, preview: previewOf(prepared.prepared) } : prepared;
}

async function writeVersion(
  tx: Tx,
  ctx: RequestContext,
  p: Prepared,
  meta: { importFormat: "BUILT_IN" | "OSCAL" | "JSON" | "CSV"; attestation: string | null },
  now: Date,
) {
  let frameworkId = p.existing?.id ?? null;
  if (!frameworkId) {
    const created = await tx.framework.create({
      data: {
        organizationId: ctx.organizationId,
        key: p.framework.key,
        name: p.framework.name,
        kind: p.framework.kind,
        publisher: p.framework.publisher,
        description: p.framework.description,
        createdById: ctx.userId,
      },
      select: { id: true },
    });
    frameworkId = created.id;
    await recordAudit(tx, ctx, {
      action: "framework.created",
      recordType: AUDIT_FRAMEWORK,
      recordId: frameworkId,
      recordLabel: p.framework.name,
      newValues: { key: p.framework.key, name: p.framework.name, kind: p.framework.kind, publisher: p.framework.publisher },
    });
  }
  const version = await tx.frameworkVersion.create({
    data: {
      organizationId: ctx.organizationId,
      frameworkId,
      label: p.version.label,
      licenceType: p.version.licenceType,
      contentScope: p.version.contentScope,
      attribution: p.version.attribution,
      sourceName: p.version.sourceName,
      sourceUrl: p.version.sourceUrl,
      sourceVersion: p.version.sourceVersion,
      publishedOn: p.version.publishedOn ? toDate(p.version.publishedOn) : null,
      importFormat: meta.importFormat,
      contentSha256: p.sha256,
      requirementCount: p.requirements.length,
      licenceAttestation: meta.attestation,
      importedById: ctx.userId,
      importedAt: now,
    },
    select: { id: true, label: true },
  });

  const ids = new Map<string, string>();
  const rows = p.requirements.map((r, i) => {
    const rid = randomUUID();
    ids.set(r.identifier.toUpperCase(), rid);
    return {
      id: rid,
      organizationId: ctx.organizationId,
      frameworkVersionId: version.id,
      identifier: r.identifier,
      title: r.title,
      description: r.description,
      parentId: r.parent ? (ids.get(r.parent.toUpperCase()) ?? null) : null,
      category: r.category,
      sourceReference: r.sourceReference,
      sortOrder: i,
    };
  });
  for (let i = 0; i < rows.length; i += CHUNK) await tx.frameworkRequirement.createMany({ data: rows.slice(i, i + CHUNK) });

  const links = p.previous ? computeSuccession(p.previous.requirements, p.requirements) : [];
  if (p.previous && links.length) {
    const prevIds = new Map(p.previous.requirements.map((r) => [r.identifier.toUpperCase(), r.id]));
    const succession = links.flatMap((l) => {
      const from = prevIds.get(l.from.toUpperCase());
      const to = l.to ? ids.get(l.to.toUpperCase()) : null;
      return from && to !== undefined ? [{ organizationId: ctx.organizationId, fromRequirementId: from, toRequirementId: to, relation: l.relation }] : [];
    });
    for (let i = 0; i < succession.length; i += CHUNK) await tx.requirementSuccession.createMany({ data: succession.slice(i, i + CHUNK) });
  }

  let obligations = 0;
  if (p.framework.kind === "REGULATION") {
    for (const r of p.requirements) {
      const requirementId = ids.get(r.identifier.toUpperCase());
      if (!r.obligation || !requirementId) continue;
      const detail = await tx.obligationDetail.create({
        data: {
          organizationId: ctx.organizationId,
          requirementId,
          regulator: r.obligation.regulator,
          jurisdiction: r.obligation.jurisdiction,
          obligationType: r.obligation.obligationType,
          note: r.obligation.note,
          createdById: ctx.userId,
        },
        select: { id: true },
      });
      if (r.obligation.deadlines.length) {
        await tx.obligationDeadline.createMany({
          data: r.obligation.deadlines.map((d) => ({
            organizationId: ctx.organizationId,
            obligationDetailId: detail.id,
            label: d.label,
            kind: d.kind,
            periodValue: d.periodValue,
            periodUnit: d.periodUnit,
            trigger: d.trigger,
            recurrenceMonths: d.recurrenceMonths,
            createdById: ctx.userId,
          })),
        });
      }
      obligations++;
    }
  }

  await recordAudit(tx, ctx, {
    action: "framework.version_imported",
    recordType: AUDIT_FRAMEWORK,
    recordId: frameworkId,
    recordLabel: `${p.existing?.name ?? p.framework.name} ${version.label}`,
    newValues: {
      version: version.label,
      status: "PENDING_APPROVAL",
      format: meta.importFormat,
      licenceType: p.version.licenceType,
      contentScope: p.version.contentScope,
      attribution: p.version.attribution,
      sourceUrl: p.version.sourceUrl,
      sourceVersion: p.version.sourceVersion,
      contentSha256: p.sha256,
      requirementCount: p.requirements.length,
      obligations,
      ...(p.previous ? { successionFrom: p.previous.label, succession: successionSummary(links) } : {}),
    },
    ...(meta.attestation ? { rationale: `Licence attestation: ${meta.attestation}` } : {}),
  });
  if (meta.attestation) {
    await recordAudit(tx, ctx, {
      action: "framework.licence_attested",
      recordType: AUDIT_FRAMEWORK,
      recordId: frameworkId,
      recordLabel: `${p.existing?.name ?? p.framework.name} ${version.label}`,
      newValues: { version: version.label, licenceType: p.version.licenceType, contentSha256: p.sha256 },
      rationale: meta.attestation,
    });
  }
  return { key: p.framework.key, versionId: version.id, label: version.label };
}

const ATTESTATION_MIN = 20;

/**
 * Imports a checked file as a version awaiting activation. The file must be the one checked (same
 * hash). Customer-licensed content needs the importer's attestation that the organization holds a
 * licence for it; the attestation is audited with the import.
 */
export async function importFrameworkVersion(ctx: RequestContext, raw: unknown, now: Date = new Date()) {
  requirePermission(ctx, "framework.import");
  const input = parse(importSchema, raw);
  const digest = sha256(input.content);
  if (digest !== input.sha256) throw conflict("The file is not the one that was checked. Check it again before importing.");
  const db = getDb();
  return db.$transaction(
    async (tx) => {
      const prepared = await prepareImport(tx, ctx, input, digest);
      if (!prepared.ok) throw validation("The file cannot be imported.", prepared.problems.map((p) => ({ path: p.field, message: p.line ? `Line ${p.line}: ${p.message}` : p.message })));
      const p = prepared.prepared;
      let attestation: string | null = null;
      if (needsAttestation(p.version.licenceType)) {
        attestation = input.attestation?.trim() ?? null;
        if (!attestation || attestation.length < ATTESTATION_MIN) {
          throw validation("Customer-licensed content needs your attestation.", [
            { path: "attestation", message: `State that the organization holds a licence for this content and how (at least ${ATTESTATION_MIN} characters).` },
          ]);
        }
      }
      return writeVersion(tx, ctx, p, { importFormat: input.format, attestation }, now);
    },
    { timeout: 60_000 },
  );
}

/**
 * Adds a shipped catalog as a version awaiting activation: a public one (NIST CSF 2.0, SP 800-53
 * Rev. 5, GDPR, the HIPAA Security Rule, the SEC rules) or the ISO/IEC 27001:2022 Annex A
 * identifiers, which hold no titles or text and need no attestation.
 */
export async function addBuiltInFramework(ctx: RequestContext, raw: unknown, now: Date = new Date()) {
  requirePermission(ctx, "framework.import");
  const { file } = parse(builtInSchema, raw);
  const builtIn = loadBuiltInCatalog(file);
  const db = getDb();
  return db.$transaction(
    async (tx) => {
      const prepared = await prepareImport(
        tx,
        ctx,
        {
          format: "JSON",
          content: JSON.stringify(builtIn.catalog),
          publisher: null,
          description: null,
          attribution: null,
          sourceName: null,
          sourceUrl: null,
          sourceVersion: null,
          publishedOn: null,
        },
        builtIn.sha256,
      );
      if (!prepared.ok) throw conflict(prepared.problems.map((p) => p.message).join(" "));
      return writeVersion(tx, ctx, prepared.prepared, { importFormat: "BUILT_IN", attestation: null }, now);
    },
    { timeout: 60_000 },
  );
}

// ───────────────────────────── Activation and applicability ─────────────────────────────

/**
 * Activates or rejects a version awaiting activation. Never by its importer (ADR-015; the database
 * checks it too). Activating supersedes the active version; its requirements and mappings stay
 * readable, and the succession recorded at import says where each requirement went.
 */
export async function decideFrameworkVersion(ctx: RequestContext, raw: unknown, now: Date = new Date()) {
  requirePermission(ctx, "framework.view");
  const input = parse(versionDecisionSchema, raw);
  const db = getDb();
  const found = await db.frameworkVersion.findFirst({ where: { id: input.versionId, organizationId: ctx.organizationId }, select: { id: true } });
  if (!found) throw notFound("Framework version");
  requirePermission(ctx, "framework.manage");
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM "FrameworkVersion" WHERE "id" = ${found.id} FOR UPDATE`;
    const version = await tx.frameworkVersion.findFirstOrThrow({
      where: { id: found.id },
      select: { id: true, label: true, status: true, importedById: true, frameworkId: true, framework: { select: { key: true, name: true } } },
    });
    const blocker = versionDecisionBlocker(ctx.userId, version);
    if (blocker) throw version.status !== "PENDING_APPROVAL" ? conflict(`${blocker} Reload the page.`) : workflow(blocker);
    const label = `${version.framework.name} ${version.label}`;
    if (input.decision === "REJECT") {
      await tx.frameworkVersion.update({
        where: { id: version.id },
        data: { status: "REJECTED", decidedById: ctx.userId, decidedAt: now, decisionRationale: input.rationale },
      });
      await recordAudit(tx, ctx, {
        action: "framework.version_rejected",
        recordType: AUDIT_FRAMEWORK,
        recordId: version.frameworkId,
        recordLabel: label,
        previousValues: { version: version.label, status: "PENDING_APPROVAL" },
        newValues: { version: version.label, status: "REJECTED" },
        rationale: input.rationale,
      });
      return { key: version.framework.key, status: "REJECTED" as const };
    }
    const active = await tx.frameworkVersion.findFirst({ where: { frameworkId: version.frameworkId, status: "ACTIVE" }, select: { id: true, label: true } });
    if (active) {
      await tx.frameworkVersion.update({ where: { id: active.id }, data: { status: "SUPERSEDED", isActive: false, supersededAt: now } });
      await recordAudit(tx, ctx, {
        action: "framework.version_superseded",
        recordType: AUDIT_FRAMEWORK,
        recordId: version.frameworkId,
        recordLabel: `${version.framework.name} ${active.label}`,
        previousValues: { version: active.label, status: "ACTIVE" },
        newValues: { version: active.label, status: "SUPERSEDED", supersededBy: version.label },
      });
    }
    await tx.frameworkVersion.update({
      where: { id: version.id },
      data: { status: "ACTIVE", isActive: true, decidedById: ctx.userId, decidedAt: now, decisionRationale: input.rationale },
    });
    await recordAudit(tx, ctx, {
      action: "framework.version_activated",
      recordType: AUDIT_FRAMEWORK,
      recordId: version.frameworkId,
      recordLabel: label,
      previousValues: { version: version.label, status: "PENDING_APPROVAL" },
      newValues: { version: version.label, status: "ACTIVE", ...(active ? { supersedes: active.label } : {}) },
      rationale: input.rationale,
    });
    return { key: version.framework.key, status: "ACTIVE" as const };
  });
}

/** Records whether a framework applies to the organization, with a justification. Nothing is assumed to apply. */
export async function setFrameworkApplicability(ctx: RequestContext, key: string, raw: unknown, now: Date = new Date()) {
  const db = getDb();
  const framework = await findFramework(db, ctx, key);
  requirePermission(ctx, "framework.manage");
  const input = parse(applicabilitySchema, raw);
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM "Framework" WHERE "id" = ${framework.id} FOR UPDATE`;
    const current = await tx.frameworkApplicability.findUnique({ where: { frameworkId: framework.id } });
    if ((current?.rowVersion ?? 0) !== input.rowVersion) throw stale();
    const data = { status: input.status, justification: input.justification, scopeDescription: input.scopeDescription, decidedById: ctx.userId, decidedAt: now };
    if (current) await tx.frameworkApplicability.update({ where: { id: current.id }, data: { ...data, rowVersion: { increment: 1 } } });
    else await tx.frameworkApplicability.create({ data: { ...data, organizationId: ctx.organizationId, frameworkId: framework.id } });
    await recordAudit(tx, ctx, {
      action: "framework.applicability_set",
      recordType: AUDIT_FRAMEWORK,
      recordId: framework.id,
      recordLabel: framework.name,
      previousValues: current ? { status: current.status, scopeDescription: current.scopeDescription } : { status: null },
      newValues: { status: input.status, scopeDescription: input.scopeDescription },
      rationale: input.justification,
    });
    return { key: framework.key };
  });
}

/** The framework's own history: imports, attestations, activations, applicability and exports. */
export async function listFrameworkActivity(ctx: RequestContext, key: string, take = 200) {
  const db = getDb();
  const framework = await findFramework(db, ctx, key);
  return db.auditEvent.findMany({
    where: { organizationId: ctx.organizationId, recordType: AUDIT_FRAMEWORK, recordId: framework.id },
    orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
    take,
  });
}

// ───────────────────────────── Requirement export ─────────────────────────────

/**
 * A version's requirements for CSV export. Licensed text (titles and text of customer-licensed
 * content) is left out unless the caller asks to include it, and the choice is audited.
 */
export async function exportFrameworkRequirements(ctx: RequestContext, versionId: string, rawOptions: unknown) {
  requirePermission(ctx, "framework.view");
  requirePermission(ctx, "framework.export");
  const id = validId(versionId, "Framework version");
  const options = parse(exportRequirementsSchema, rawOptions);
  const db = getDb();
  const version = await db.frameworkVersion.findFirst({
    where: { id, organizationId: ctx.organizationId },
    select: { id: true, label: true, licenceType: true, attribution: true, framework: { select: { id: true, key: true, name: true } } },
  });
  if (!version) throw notFound("Framework version");
  const licensed = version.licenceType === "CUSTOMER_LICENSED";
  const includeText = !licensed || options.licensedText === "include";
  const rows = await db.frameworkRequirement.findMany({
    where: { frameworkVersionId: version.id },
    orderBy: { sortOrder: "asc" },
    select: { identifier: true, title: true, description: true, category: true, sourceReference: true, parent: { select: { identifier: true } } },
  });
  await db.$transaction((tx) =>
    recordAudit(tx, ctx, {
      action: "framework.requirements_exported",
      recordType: AUDIT_FRAMEWORK,
      recordId: version.framework.id,
      recordLabel: `${version.framework.name} ${version.label}`,
      newValues: { format: "csv", version: version.label, rowCount: rows.length, licenceType: version.licenceType, licensedText: licensed ? options.licensedText : "not licensed" },
    }),
  );
  return {
    version,
    includeText,
    rows: rows.map((r) => ({
      identifier: r.identifier,
      title: includeText ? r.title : null,
      description: includeText ? r.description : null,
      parent: r.parent?.identifier ?? null,
      category: includeText ? r.category : null,
      sourceReference: r.sourceReference,
    })),
  };
}

// ───────────────────────────── Obligations ─────────────────────────────

const OBLIGATION_LIST_SELECT = {
  id: true,
  regulator: true,
  jurisdiction: true,
  obligationType: true,
  note: true,
  rowVersion: true,
  owner: PERSON,
  requirement: {
    select: {
      id: true,
      identifier: true,
      title: true,
      frameworkVersion: { select: { label: true, framework: { select: { key: true, name: true, applicability: { select: { status: true } } } } } },
      _count: { select: { mappings: { where: { status: "APPROVED" } } } },
    },
  },
  deadlines: { where: { retiredAt: null }, orderBy: { createdAt: "asc" } },
} as const satisfies Prisma.ObligationDetailSelect;

/**
 * Obligations of the active versions of regulations, with their deadlines and when they fall due.
 * A recurring deadline with no next due date is shown as not scheduled, never as met.
 */
export async function listObligations(ctx: RequestContext, rawFilters: unknown = {}, now: Date = new Date()) {
  requirePermission(ctx, "framework.view");
  const f = parse(obligationFilterSchema, rawFilters);
  const today = todayUtc(now);
  const rows = await getDb().obligationDetail.findMany({
    where: {
      organizationId: ctx.organizationId,
      requirement: {
        frameworkVersion: { status: "ACTIVE", framework: { kind: "REGULATION", ...(f.framework ? { key: f.framework } : {}) } },
        ...(f.q
          ? { OR: [{ identifier: { contains: f.q, mode: "insensitive" } }, { title: { contains: f.q, mode: "insensitive" } }] }
          : {}),
      },
      ...(f.type ? { obligationType: f.type } : {}),
    },
    orderBy: [{ requirement: { frameworkVersion: { framework: { name: "asc" } } } }, { requirement: { sortOrder: "asc" } }],
    select: OBLIGATION_LIST_SELECT,
    take: 500,
  });
  const decorated = rows.map((o) => {
    const deadlines = o.deadlines.map((d) => ({ ...d, state: deadlineState(d, today) }));
    const states = deadlines.map((d) => d.state).filter((s): s is DeadlineState => s !== null);
    return { ...o, deadlines, states };
  });
  const filtered = f.due ? decorated.filter((o) => o.states.includes(f.due as DeadlineState)) : decorated;
  const frameworks = await getDb().framework.findMany({
    where: { organizationId: ctx.organizationId, kind: "REGULATION", versions: { some: { status: "ACTIVE" } } },
    orderBy: { name: "asc" },
    select: { key: true, name: true },
  });
  return {
    rows: filtered,
    frameworks,
    filters: f,
    counts: {
      overdue: decorated.filter((o) => o.states.includes("OVERDUE")).length,
      dueSoon: decorated.filter((o) => o.states.includes("DUE_SOON")).length,
      notScheduled: decorated.filter((o) => o.states.includes("NOT_SCHEDULED")).length,
    },
  };
}

async function requireObligationRequirement(db: Db | Tx, ctx: RequestContext, requirementId: string) {
  requirePermission(ctx, "framework.view");
  const id = validId(requirementId, "Requirement");
  const r = await db.frameworkRequirement.findFirst({
    where: { id, organizationId: ctx.organizationId },
    select: { id: true, identifier: true, frameworkVersion: { select: { label: true, framework: { select: { kind: true, name: true } } } } },
  });
  if (!r) throw notFound("Requirement");
  requirePermission(ctx, "framework.manage");
  if (r.frameworkVersion.framework.kind !== "REGULATION") throw workflow("Only a regulation's requirements carry obligation details.");
  return r;
}

async function assertPerson(db: Db | Tx, ctx: RequestContext, path: string, userId: string | null) {
  if (userId && (await db.user.count({ where: { organizationId: ctx.organizationId, id: userId, isActive: true } })) !== 1) {
    throw validation("Some fields need attention.", [{ path, message: "Choose an active person in this organization." }]);
  }
}

/** Records the obligation details of a regulation's requirement that has none. */
export async function createObligation(ctx: RequestContext, requirementId: string, raw: unknown) {
  const db = getDb();
  const r = await requireObligationRequirement(db, ctx, requirementId);
  const input = parse(obligationInputSchema, raw);
  await assertPerson(db, ctx, "ownerId", input.ownerId);
  return db.$transaction(async (tx) => {
    if (await tx.obligationDetail.findUnique({ where: { requirementId: r.id }, select: { id: true } })) throw conflict("This requirement already has obligation details. Reload the page.");
    const o = await tx.obligationDetail.create({ data: { ...input, organizationId: ctx.organizationId, requirementId: r.id, createdById: ctx.userId }, select: { id: true } });
    await recordAudit(tx, ctx, {
      action: "obligation.created",
      recordType: AUDIT_OBLIGATION,
      recordId: o.id,
      recordLabel: `${r.frameworkVersion.framework.name} ${r.identifier}`,
      newValues: { ...input },
    });
    return o;
  });
}

async function lockObligation(tx: Tx, ctx: RequestContext, obligationId: string) {
  requirePermission(ctx, "framework.view");
  const id = validId(obligationId, "Obligation");
  const found = await tx.obligationDetail.findFirst({ where: { id, organizationId: ctx.organizationId }, select: { id: true } });
  if (!found) throw notFound("Obligation");
  requirePermission(ctx, "framework.manage");
  await tx.$queryRaw`SELECT 1 FROM "ObligationDetail" WHERE "id" = ${found.id} FOR UPDATE`;
  return tx.obligationDetail.findFirstOrThrow({
    where: { id: found.id },
    include: { requirement: { select: { identifier: true, frameworkVersion: { select: { framework: { select: { name: true } } } } } } },
  });
}

const obligationLabel = (o: { requirement: { identifier: string; frameworkVersion: { framework: { name: string } } } }) =>
  `${o.requirement.frameworkVersion.framework.name} ${o.requirement.identifier}`;

export async function updateObligation(ctx: RequestContext, obligationId: string, raw: unknown) {
  const input = parse(obligationUpdateSchema, raw);
  const db = getDb();
  await assertPerson(db, ctx, "ownerId", input.ownerId);
  return db.$transaction(async (tx) => {
    const o = await lockObligation(tx, ctx, obligationId);
    if (o.rowVersion !== input.rowVersion) throw stale();
    const next = { regulator: input.regulator, jurisdiction: input.jurisdiction, obligationType: input.obligationType, note: input.note, ownerId: input.ownerId };
    const before = { regulator: o.regulator, jurisdiction: o.jurisdiction, obligationType: o.obligationType, note: o.note, ownerId: o.ownerId };
    const changed = (Object.keys(next) as (keyof typeof next)[]).filter((k) => next[k] !== before[k]);
    if (!changed.length) return { id: o.id };
    await tx.obligationDetail.update({ where: { id: o.id }, data: { ...next, rowVersion: { increment: 1 } } });
    await recordAudit(tx, ctx, {
      action: "obligation.updated",
      recordType: AUDIT_OBLIGATION,
      recordId: o.id,
      recordLabel: obligationLabel(o),
      previousValues: Object.fromEntries(changed.map((k) => [k, before[k]])),
      newValues: Object.fromEntries(changed.map((k) => [k, next[k]])),
    });
    return { id: o.id };
  });
}

export async function addObligationDeadline(ctx: RequestContext, obligationId: string, raw: unknown) {
  const input = parse(deadlineInputSchema, raw);
  const db = getDb();
  return db.$transaction(async (tx) => {
    const o = await lockObligation(tx, ctx, obligationId);
    const d = await tx.obligationDeadline.create({
      data: { ...input, nextDueOn: input.nextDueOn ? toDate(input.nextDueOn) : null, organizationId: ctx.organizationId, obligationDetailId: o.id, createdById: ctx.userId },
      select: { id: true },
    });
    await recordAudit(tx, ctx, {
      action: "obligation.deadline_added",
      recordType: AUDIT_OBLIGATION,
      recordId: o.id,
      recordLabel: obligationLabel(o),
      newValues: { deadlineId: d.id, ...input },
    });
    return d;
  });
}

async function lockDeadline(tx: Tx, ctx: RequestContext, deadlineId: string, rowVersion: number) {
  const d = await tx.obligationDeadline.findFirst({ where: { id: deadlineId, organizationId: ctx.organizationId }, select: { obligationDetailId: true } });
  if (!d) throw notFound("Deadline");
  const o = await lockObligation(tx, ctx, d.obligationDetailId);
  const deadline = await tx.obligationDeadline.findFirstOrThrow({ where: { id: deadlineId } });
  if (deadline.rowVersion !== rowVersion) throw stale();
  if (deadline.retiredAt) throw conflict("This deadline was retired. Reload the page.");
  return { o, deadline };
}

/** Sets or clears the next date a recurring or fixed deadline falls due. */
export async function setDeadlineDueDate(ctx: RequestContext, raw: unknown) {
  const input = parse(deadlineDueSchema, raw);
  const db = getDb();
  return db.$transaction(async (tx) => {
    const { o, deadline } = await lockDeadline(tx, ctx, input.deadlineId, input.rowVersion);
    if (deadline.kind !== "RECURRING" && deadline.kind !== "FIXED_DATE") throw workflow("Only recurring and fixed-date deadlines have a due date.");
    if (deadline.kind === "FIXED_DATE" && !input.nextDueOn) throw validation("Some fields need attention.", [{ path: "nextDueOn", message: "A fixed-date deadline needs its date." }]);
    const next = input.nextDueOn ? toDate(input.nextDueOn) : null;
    await tx.obligationDeadline.update({ where: { id: deadline.id }, data: { nextDueOn: next, rowVersion: { increment: 1 } } });
    await recordAudit(tx, ctx, {
      action: "obligation.deadline_due_set",
      recordType: AUDIT_OBLIGATION,
      recordId: o.id,
      recordLabel: obligationLabel(o),
      previousValues: { deadlineId: deadline.id, nextDueOn: deadline.nextDueOn?.toISOString().slice(0, 10) ?? null },
      newValues: { deadlineId: deadline.id, label: deadline.label, nextDueOn: input.nextDueOn ?? null },
    });
    return { id: deadline.id };
  });
}

/** Retires a deadline with a reason. It stays in the history; it is never deleted. */
export async function retireObligationDeadline(ctx: RequestContext, raw: unknown, now: Date = new Date()) {
  const input = parse(deadlineRetireSchema, raw);
  const db = getDb();
  return db.$transaction(async (tx) => {
    const { o, deadline } = await lockDeadline(tx, ctx, input.deadlineId, input.rowVersion);
    await tx.obligationDeadline.update({ where: { id: deadline.id }, data: { retiredAt: now, retiredById: ctx.userId, rowVersion: { increment: 1 } } });
    await recordAudit(tx, ctx, {
      action: "obligation.deadline_retired",
      recordType: AUDIT_OBLIGATION,
      recordId: o.id,
      recordLabel: obligationLabel(o),
      newValues: { deadlineId: deadline.id, label: deadline.label },
      rationale: input.reason,
    });
    return { id: deadline.id };
  });
}
