/**
 * DEMONSTRATION STATEMENT OF APPLICABILITY (G13).
 *
 * The ISO/IEC 27001:2022 Annex A identifiers ship with the platform without titles or text; no
 * licence is attested, so no ISO text is seeded or shown. The platform administrator adds the
 * identifiers and the compliance manager activates them. Two controls are mapped to Annex A
 * identifiers through the mapping workflow. The compliance manager prepares the statement, decides
 * every entry, adds one organization control beyond Annex A and submits it; the CISO, who did not
 * edit it, approves it, which publishes version 1. One entry is then changed, so the working copy
 * differs from the published version. Every decision is fictional and labelled as demo.
 */
import type { RequestContext } from "@/server/authz/authorize";
import { riskVisibilityWhere } from "@/server/authz/authorize";
import type { Db } from "@/server/db";
import { libraryVisibilityWhere } from "@/server/domains/evidence/service";
import { createMapping, decideMappingStep, submitMapping } from "@/server/domains/framework/mapping";
import { addBuiltInFramework, decideFrameworkVersion, setFrameworkApplicability } from "@/server/domains/framework/service";
import { addSoaControl, createSoa, decideSoaStep, getSoaDetail, linkSoaEvidence, linkSoaRisk, submitSoa, updateSoaEntry } from "@/server/domains/soa/service";
import { isoDay } from "@/server/validation";

const day = (offsetDays: number) => isoDay(new Date(Date.now() + offsetDays * 86_400_000));

/** Annex A identifier → [control key, rationale] mappings, approved through the mapping workflow. */
const MAPPINGS: [string, string, string][] = [
  ["C1", "A.8.5", "Conditional access requires multi-factor authentication for workforce sign-in (demo)."],
  ["C3", "A.8.13", "Immutable daily backups with quarterly restore tests (demo)."],
];

const EXCLUDED: Record<string, string> = {
  "A.8.30": "Software is developed only by employees; no development is outsourced (demo decision).",
};
const PLANNED = new Set(["A.5.7"]);
/** Entries recorded as implemented, with evidence of the control mapped to them. */
const IMPLEMENTED: Record<string, string> = { "A.8.5": "C1", "A.8.13": "C3" };

function ownerFor(reference: string): string {
  if (["A.8.2", "A.8.3", "A.8.5"].includes(reference)) return "sam";
  if (reference.startsWith("A.5.")) return "andre";
  if (reference.startsWith("A.6.")) return "aisha";
  if (reference.startsWith("A.7.")) return "nicole";
  return "lucia";
}

export async function seedDemoSoa(db: Db, as: (key: string) => RequestContext, refs: { controls: Map<string, string>; riskIds: Map<string, string> }) {
  const organizationId = as("alex").organizationId;
  const preparer = as("andre");
  const control = (key: string) => {
    const id = refs.controls.get(key);
    if (!id) throw new Error(`unknown control "${key}"`);
    return id;
  };

  const added = await addBuiltInFramework(as("alex"), { file: "iso-iec-27001-2022.json" });
  await decideFrameworkVersion(preparer, { versionId: added.versionId, decision: "ACTIVATE", rationale: "Identifiers checked against the published edition (demo)." });
  await setFrameworkApplicability(preparer, added.key, {
    status: "APPLICABLE",
    justification: "The organization maintains an information security management system against ISO/IEC 27001 (demo decision).",
    scopeDescription: "Corporate IT and venue technology (demo)",
    rowVersion: 0,
  });

  for (const [controlKey, identifier, rationale] of MAPPINGS) {
    const requirement = await db.frameworkRequirement.findFirst({ where: { organizationId, frameworkVersionId: added.versionId, identifier }, select: { id: true } });
    if (!requirement) throw new Error(`demo requirement ${identifier} not found`);
    const m = await createMapping(as("marcus"), { controlId: control(controlKey), requirementId: requirement.id, coverage: "FULL", rationale });
    await submitMapping(as("marcus"), m.id, { rowVersion: 1 });
    const step = await db.approvalStep.findFirst({ where: { status: "PENDING", instance: { mappingId: m.id, status: "IN_PROGRESS" } }, select: { id: true, recordVersionId: true, contentSha256: true } });
    if (!step) throw new Error("demo mapping has no pending step");
    await decideMappingStep(preparer, { stepId: step.id, recordVersionId: step.recordVersionId, contentSha256: step.contentSha256, decision: "APPROVE", rationale: "Rationale and coverage are consistent with the control design (demo)." });
  }

  const soa = await createSoa(preparer, {
    frameworkVersionId: added.versionId,
    title: "Information security management system: Statement of Applicability (demo)",
    scopeStatement: "Corporate IT, venue technology and the event platform operated by the organization, at all regions (fictional demo scope).",
  });

  const people = new Map<string, string>();
  const personId = (key: string) => people.get(key) ?? (people.set(key, as(key).userId), as(key).userId);
  const entries = await db.soaEntry.findMany({ where: { soaId: soa.id }, orderBy: { sortOrder: "asc" }, select: { id: true, reference: true, rowVersion: true } });
  const entryId = new Map(entries.map((e) => [e.reference, e.id]));
  for (const e of entries) {
    const excluded = EXCLUDED[e.reference];
    await updateSoaEntry(preparer, e.id, {
      applicability: excluded ? "NOT_APPLICABLE" : "APPLICABLE",
      inclusionJustification: excluded ? null : "Treats risks in the risk register within the scope of the management system (demo decision).",
      exclusionJustification: excluded ?? null,
      implementationStatus: excluded ? null : IMPLEMENTED[e.reference] ? "IMPLEMENTED" : PLANNED.has(e.reference) ? "PLANNED" : "PARTIALLY_IMPLEMENTED",
      ownerId: personId(ownerFor(e.reference)),
      reviewDueOn: day(180),
      description: null,
      rowVersion: e.rowVersion,
    });
  }

  for (const [reference, controlKey] of Object.entries(IMPLEMENTED)) {
    const doc = await db.evidence.findFirst({
      where: { AND: [libraryVisibilityWhere(preparer), { links: { some: { controlId: control(controlKey) } } }] },
      orderBy: { evidenceNumber: "asc" },
      select: { id: true },
    });
    if (!doc) throw new Error(`demo evidence for ${controlKey} not found`);
    await linkSoaEvidence(preparer, entryId.get(reference) ?? "", { evidenceId: doc.id });
  }
  const risks = await db.risk.findMany({
    where: { AND: [riskVisibilityWhere(preparer), { id: { in: [...refs.riskIds.values()] } }] },
    orderBy: { riskNumber: "asc" },
    take: 2,
    select: { id: true },
  });
  const riskTargets = ["A.8.5", "A.8.13"];
  for (const [i, r] of risks.entries()) await linkSoaRisk(preparer, entryId.get(riskTargets[i] ?? "A.8.13") ?? "", { riskId: r.id });

  const current = await db.statementOfApplicability.findUniqueOrThrow({ where: { id: soa.id }, select: { rowVersion: true } });
  const orgEntry = await addSoaControl(preparer, soa.id, { controlId: control("C17"), rowVersion: current.rowVersion });
  const orgRow = await db.soaEntry.findUniqueOrThrow({ where: { id: orgEntry.id }, select: { rowVersion: true } });
  await updateSoaEntry(preparer, orgEntry.id, {
    applicability: "APPLICABLE",
    inclusionJustification: "Organization control beyond Annex A: treats payment fraud through changed supplier bank details (demo decision).",
    exclusionJustification: null,
    implementationStatus: "PARTIALLY_IMPLEMENTED",
    ownerId: personId("jonas"),
    reviewDueOn: day(180),
    description: "Changes to supplier payment details are confirmed by a call to a number already on file (demo).",
    rowVersion: orgRow.rowVersion,
  });

  const detail = await getSoaDetail(preparer, soa.id);
  if (detail.submissionIssues.length) throw new Error(`demo statement cannot be submitted: ${detail.submissionIssues.map((i) => i.message).join(" ")}`);
  await submitSoa(preparer, soa.id, { rowVersion: detail.soa.rowVersion, contentSha256: detail.contentSha256 });
  const step = await db.approvalStep.findFirst({ where: { status: "PENDING", instance: { soaId: soa.id, status: "IN_PROGRESS" } }, select: { id: true, recordVersionId: true, contentSha256: true } });
  if (!step) throw new Error("demo statement has no pending step");
  await decideSoaStep(as("dana"), { stepId: step.id, recordVersionId: step.recordVersionId, contentSha256: step.contentSha256, decision: "APPROVE", rationale: "Decisions and justifications reviewed against the risk register (demo)." });

  const later = await db.soaEntry.findFirstOrThrow({ where: { soaId: soa.id, reference: "A.5.7" }, select: { id: true, rowVersion: true, ownerId: true, reviewDueOn: true } });
  await updateSoaEntry(preparer, later.id, {
    applicability: "APPLICABLE",
    inclusionJustification: "Treats risks in the risk register within the scope of the management system (demo decision).",
    exclusionJustification: null,
    implementationStatus: "PARTIALLY_IMPLEMENTED",
    ownerId: later.ownerId,
    reviewDueOn: later.reviewDueOn ? isoDay(later.reviewDueOn) : null,
    description: null,
    rowVersion: later.rowVersion,
  });

  return { statements: 1, entries: entries.length + 1, published: 1, draftChanges: 1 };
}
