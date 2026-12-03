import { canonicalJson, contentSha256 } from "@/server/canonical";
import { toCsv } from "@/server/csv";
import type { FieldIssue } from "@/server/errors";
import { missingRequiredFields, type WorkflowDefinition } from "@/server/platform/workflow/definition";
import { licensedContentMatch } from "@/server/domains/framework/catalog";
import {
  SOA_APPLICABILITY_LABEL,
  SOA_IMPLEMENTATION_LABEL,
  type SoaApplicabilityValue,
  type SoaImplementationValue,
} from "@/lib/soa";

/**
 * Pure rules of the Statement of Applicability (G13, ADR-034): what a statement needs before it is
 * submitted, whether licensed text may appear in what is published and exported, the content a
 * published version is, the difference between two versions, and the CSV of a version. No database
 * access. The page shows the submission issues and the service refuses on the same list.
 */

export const SOA_CONTENT_FORMAT = "cyberrr-soa";
export const SOA_CONTENT_FORMAT_VERSION = 1;
export const MIN_JUSTIFICATION = 10;
export const ATTESTATION_MIN = 20;

type LicenceType = "PUBLIC_DOMAIN" | "OPEN_WITH_ATTRIBUTION" | "CUSTOMER_LICENSED" | "IDENTIFIERS_ONLY";

/** Whether a framework is ISO/IEC 27001, by its key or name. A Statement of Applicability is built from a version of it. */
export function isIso27001(framework: { key: string; name: string }): boolean {
  return /\biso(?:[\s_/-]*iec)?[\s_/:-]*27001(?![0-9])/i.test(`${framework.key} ${framework.name}`);
}

/**
 * Whether the framework's titles and text are licensed by their publisher: a customer-licensed or
 * identifiers-only version, or a framework the licensed-content patterns name (ISO, SIG and others).
 */
export function isLicensedFramework(framework: { key: string; name: string; publisher: string | null }, licenceType: LicenceType): boolean {
  return licenceType === "CUSTOMER_LICENSED" || licenceType === "IDENTIFIERS_ONLY" || licensedContentMatch(framework) !== null;
}

/**
 * Licensed text is included in published versions and exports only when the organization has
 * attested that it holds a licence: on the framework version when it was imported, or on the
 * statement. Open and public frameworks need no attestation.
 */
export function licensedTextIncluded(input: {
  framework: { key: string; name: string; publisher: string | null };
  licenceType: LicenceType;
  versionAttestation: string | null;
  soaAttestation: string | null;
}): boolean {
  if (!isLicensedFramework(input.framework, input.licenceType)) return true;
  return Boolean(input.versionAttestation?.trim() || input.soaAttestation?.trim());
}

// ───────────────────────────── Submission ─────────────────────────────

export interface SoaSubmissionEntry {
  reference: string;
  applicability: SoaApplicabilityValue | null;
  inclusionJustification: string | null;
  exclusionJustification: string | null;
  implementationStatus: SoaImplementationValue | null;
  ownerId: string | null;
  evidenceCount: number;
}

export interface SoaSubmissionSource {
  scopeStatement: string;
  licenceAttestation: string | null;
  entries: readonly SoaSubmissionEntry[];
  /** The published version whose content is the same as the working copy's, if any. */
  unchangedSinceVersion: number | null;
}

const filled = (v: string | null | undefined, min = 1) => (v ?? "").trim().length >= min;

/** Problems with one entry, in the order the entry form shows its fields. */
export function soaEntryIssues(e: SoaSubmissionEntry): FieldIssue[] {
  const path = `entries.${e.reference}`;
  const issues: FieldIssue[] = [];
  if (!e.applicability) {
    issues.push({ path, message: `${e.reference}: decide whether it applies.` });
    return issues;
  }
  if (e.applicability === "APPLICABLE") {
    if (!filled(e.inclusionJustification, MIN_JUSTIFICATION)) issues.push({ path, message: `${e.reference}: give the justification for including it (at least ${MIN_JUSTIFICATION} characters).` });
    if (!e.implementationStatus) issues.push({ path, message: `${e.reference}: record its implementation status.` });
    if (!e.ownerId) issues.push({ path, message: `${e.reference}: name its responsible owner.` });
    if (e.implementationStatus === "IMPLEMENTED" && e.evidenceCount === 0) issues.push({ path, message: `${e.reference}: link evidence of its implementation, or record it as partially implemented.` });
  } else if (!filled(e.exclusionJustification, MIN_JUSTIFICATION)) {
    issues.push({ path, message: `${e.reference}: give the justification for excluding it (at least ${MIN_JUSTIFICATION} characters).` });
  }
  return issues;
}

/**
 * What a statement needs before it is submitted: the fields the workflow definition requires, a
 * decision on every active entry, a justification for each decision, an implementation status and
 * owner for each applicable entry, evidence for each one recorded as implemented, and a change since
 * the last published version.
 */
export function soaSubmissionIssues(definition: WorkflowDefinition, s: SoaSubmissionSource): FieldIssue[] {
  const issues: FieldIssue[] = missingRequiredFields(definition, "SUBMIT", {
    scopeStatement: filled(s.scopeStatement, 10),
    licenceAttestation: filled(s.licenceAttestation, ATTESTATION_MIN),
  }).map((f) => ({
    path: f,
    message: f === "licenceAttestation" ? "This organization's approval workflow requires a licence attestation before submitting." : "Describe the scope of the statement before submitting.",
  }));
  if (s.entries.length === 0) issues.push({ path: "entries", message: "The statement has no entries." });
  for (const e of s.entries) issues.push(...soaEntryIssues(e));
  if (s.unchangedSinceVersion !== null) issues.push({ path: "content", message: `Nothing has changed since version ${s.unchangedSinceVersion} was published.` });
  return issues;
}

// ───────────────────────────── Content ─────────────────────────────

export interface SoaContentEntry {
  reference: string;
  source: "FRAMEWORK" | "ORGANIZATION";
  title: string | null;
  description: string | null;
  applicability: SoaApplicabilityValue | null;
  inclusionJustification: string | null;
  exclusionJustification: string | null;
  implementationStatus: SoaImplementationValue | null;
  owner: { id: string; name: string } | null;
  reviewDueOn: string | null;
  controls: { id: string; code: string; name: string }[];
  risks: { id: string; number: string; title: string }[];
  evidence: { id: string; number: string; title: string }[];
}

export interface SoaContent {
  format: typeof SOA_CONTENT_FORMAT;
  formatVersion: typeof SOA_CONTENT_FORMAT_VERSION;
  soa: { id: string; title: string; scopeStatement: string };
  framework: { key: string; name: string; version: string; licenceType: LicenceType };
  licensedText: "included" | "excluded";
  licenceAttestation: string | null;
  entries: SoaContentEntry[];
}

export interface SoaSourceEntry {
  reference: string;
  sortOrder: number;
  source: "FRAMEWORK" | "ORGANIZATION";
  /** The requirement's title and text, for framework entries; the control's name, for organization entries. */
  sourceTitle: string | null;
  sourceText: string | null;
  description: string | null;
  applicability: SoaApplicabilityValue | null;
  inclusionJustification: string | null;
  exclusionJustification: string | null;
  implementationStatus: SoaImplementationValue | null;
  owner: { id: string; name: string } | null;
  reviewDueOn: Date | null;
  controls: readonly { id: string; code: string; name: string }[];
  risks: readonly { id: string; number: string; title: string }[];
  evidence: readonly { id: string; number: string; title: string }[];
}

export interface SoaSource {
  soa: { id: string; title: string; scopeStatement: string; licenceAttestation: string | null };
  framework: { key: string; name: string; publisher: string | null };
  version: { label: string; licenceType: LicenceType; licenceAttestation: string | null };
  entries: readonly SoaSourceEntry[];
}

const byNumber = <T extends { number: string }>(a: T, b: T) => a.number.localeCompare(b.number, "en", { numeric: true });

/**
 * The content of a statement as approval binds to it and a published version keeps it. Entries in
 * statement order; controls, risks and evidence sorted; dates as calendar days. Licensed titles and
 * text, and the descriptions entered for framework entries, are left out unless a licence is
 * attested. Organization entries are the organization's own text and always kept.
 */
export function buildSoaContent(src: SoaSource): SoaContent {
  const included = licensedTextIncluded({
    framework: src.framework,
    licenceType: src.version.licenceType,
    versionAttestation: src.version.licenceAttestation,
    soaAttestation: src.soa.licenceAttestation,
  });
  const entries = [...src.entries]
    .sort((a, b) => a.sortOrder - b.sortOrder || a.reference.localeCompare(b.reference, "en", { numeric: true }))
    .map((e): SoaContentEntry => {
      const keepText = e.source === "ORGANIZATION" || included;
      return {
        reference: e.reference,
        source: e.source,
        title: keepText ? e.sourceTitle : null,
        description: keepText ? (e.description?.trim() || (e.source === "FRAMEWORK" ? e.sourceText : null) || null) : null,
        applicability: e.applicability,
        inclusionJustification: e.inclusionJustification,
        exclusionJustification: e.exclusionJustification,
        implementationStatus: e.implementationStatus,
        owner: e.owner ? { id: e.owner.id, name: e.owner.name } : null,
        reviewDueOn: e.reviewDueOn ? e.reviewDueOn.toISOString().slice(0, 10) : null,
        controls: [...e.controls].map((c) => ({ id: c.id, code: c.code, name: c.name })).sort((a, b) => a.code.localeCompare(b.code, "en", { numeric: true })),
        risks: [...e.risks].map((r) => ({ id: r.id, number: r.number, title: r.title })).sort(byNumber),
        evidence: [...e.evidence].map((d) => ({ id: d.id, number: d.number, title: d.title })).sort(byNumber),
      };
    });
  return {
    format: SOA_CONTENT_FORMAT,
    formatVersion: SOA_CONTENT_FORMAT_VERSION,
    soa: { id: src.soa.id, title: src.soa.title, scopeStatement: src.soa.scopeStatement },
    framework: { key: src.framework.key, name: src.framework.name, version: src.version.label, licenceType: src.version.licenceType },
    licensedText: included ? "included" : "excluded",
    licenceAttestation: src.soa.licenceAttestation ?? src.version.licenceAttestation ?? null,
    entries,
  };
}

export function soaContentSha256(content: SoaContent): string {
  return contentSha256(content);
}

/** Reads stored content back. Anything that is not a version of this format is refused, not guessed at. */
export function parseSoaContent(value: unknown): SoaContent {
  const v = value as Partial<SoaContent> | null;
  if (!v || v.format !== SOA_CONTENT_FORMAT || v.formatVersion !== SOA_CONTENT_FORMAT_VERSION || !Array.isArray(v.entries) || !v.soa || !v.framework) {
    throw new Error("Stored Statement of Applicability content is not in a known format.");
  }
  return v as SoaContent;
}

// ───────────────────────────── Difference ─────────────────────────────

export const SOA_DIFF_FIELDS = [
  "title",
  "description",
  "applicability",
  "inclusionJustification",
  "exclusionJustification",
  "implementationStatus",
  "owner",
  "reviewDueOn",
  "controls",
  "risks",
  "evidence",
] as const;
export type SoaDiffField = (typeof SOA_DIFF_FIELDS)[number];

export const SOA_DIFF_FIELD_LABEL: Record<SoaDiffField | "scopeStatement" | "statementTitle" | "licensedText", string> = {
  statementTitle: "Statement title",
  scopeStatement: "Scope",
  licensedText: "Licensed text",
  title: "Title",
  description: "Description",
  applicability: "Applicability",
  inclusionJustification: "Justification for inclusion",
  exclusionJustification: "Justification for exclusion",
  implementationStatus: "Implementation status",
  owner: "Responsible owner",
  reviewDueOn: "Review date",
  controls: "Controls",
  risks: "Associated risks",
  evidence: "Implementation evidence",
};

/** A field as the difference shows it: risks and evidence by number only, so titles never decide a change. */
function fieldValue(e: SoaContentEntry, f: SoaDiffField): string | null {
  switch (f) {
    case "owner":
      return e.owner?.name ?? null;
    case "controls":
      return e.controls.map((c) => c.code).join(", ") || null;
    case "risks":
      return e.risks.map((r) => r.number).join(", ") || null;
    case "evidence":
      return e.evidence.map((d) => d.number).join(", ") || null;
    case "applicability":
      return e.applicability ? SOA_APPLICABILITY_LABEL[e.applicability] : null;
    case "implementationStatus":
      return e.implementationStatus ? SOA_IMPLEMENTATION_LABEL[e.implementationStatus] : null;
    default:
      return e[f];
  }
}

export interface SoaDiff {
  statement: { field: "statementTitle" | "scopeStatement" | "licensedText"; from: string | null; to: string | null }[];
  added: string[];
  removed: string[];
  changed: { reference: string; fields: { field: SoaDiffField; from: string | null; to: string | null }[] }[];
  unchanged: number;
}

/** What changed from one version to the next: statement fields, entries added and removed, and changed fields of the rest. */
export function diffSoaContent(from: SoaContent, to: SoaContent): SoaDiff {
  const key = (e: SoaContentEntry) => `${e.source}:${e.reference}`;
  const before = new Map(from.entries.map((e) => [key(e), e]));
  const after = new Map(to.entries.map((e) => [key(e), e]));
  const statement: SoaDiff["statement"] = [];
  if (from.soa.title !== to.soa.title) statement.push({ field: "statementTitle", from: from.soa.title, to: to.soa.title });
  if (from.soa.scopeStatement !== to.soa.scopeStatement) statement.push({ field: "scopeStatement", from: from.soa.scopeStatement, to: to.soa.scopeStatement });
  if (from.licensedText !== to.licensedText) statement.push({ field: "licensedText", from: from.licensedText, to: to.licensedText });
  const changed: SoaDiff["changed"] = [];
  let unchanged = 0;
  for (const e of to.entries) {
    const old = before.get(key(e));
    if (!old) continue;
    const fields = SOA_DIFF_FIELDS.flatMap((f) => {
      const a = fieldValue(old, f);
      const b = fieldValue(e, f);
      return a === b ? [] : [{ field: f, from: a, to: b }];
    });
    if (fields.length) changed.push({ reference: e.reference, fields });
    else unchanged++;
  }
  return {
    statement,
    added: to.entries.filter((e) => !before.has(key(e))).map((e) => e.reference),
    removed: from.entries.filter((e) => !after.has(key(e))).map((e) => e.reference),
    changed,
    unchanged,
  };
}

// ───────────────────────────── Rendering ─────────────────────────────

export interface SoaVisibility {
  risk: (id: string) => boolean;
  evidence: (id: string) => boolean;
}

export interface SoaRenderedEntry extends Omit<SoaContentEntry, "risks" | "evidence"> {
  risks: { id: string; number: string; title: string }[];
  hiddenRisks: number;
  evidence: { id: string; number: string; title: string }[];
  hiddenEvidence: number;
}

/** Entries as one reader may see them: risks and evidence they cannot see are counted, not named. */
export function renderSoaEntries(content: SoaContent, visible: SoaVisibility): SoaRenderedEntry[] {
  return content.entries.map((e) => {
    const risks = e.risks.filter((r) => visible.risk(r.id));
    const evidence = e.evidence.filter((d) => visible.evidence(d.id));
    return { ...e, risks, hiddenRisks: e.risks.length - risks.length, evidence, hiddenEvidence: e.evidence.length - evidence.length };
  });
}

const hiddenNote = (n: number) => (n === 0 ? "" : `${n} not visible to you`);
const listWithHidden = (items: string[], hidden: number) => [items.join("; "), hiddenNote(hidden)].filter(Boolean).join("; ");

export const SOA_CSV_HEADER = [
  "Reference",
  "Source",
  "Title",
  "Description",
  "Applicability",
  "Justification for inclusion",
  "Justification for exclusion",
  "Implementation status",
  "Implementation evidence",
  "Controls",
  "Responsible owner",
  "Associated risks",
  "Review date",
  "Approval status",
  "Version",
];

/**
 * The CSV of one version of a statement for one reader. The same content and the same reader give
 * the same bytes. Approval status names the published version and its approval, or says the
 * working copy is a draft that is not approved.
 */
export function soaCsv(content: SoaContent, visible: SoaVisibility, approval: { version: number; approvedBy: string; approvedOn: string } | null): string {
  const status = approval ? `Approved by ${approval.approvedBy} on ${approval.approvedOn}` : "Draft, not approved";
  const version = approval ? String(approval.version) : "Draft";
  const rows = renderSoaEntries(content, visible).map((e) => [
    e.reference,
    e.source === "FRAMEWORK" ? `${content.framework.name} ${content.framework.version}` : "Organization control",
    e.title ?? "",
    e.description ?? "",
    e.applicability ? SOA_APPLICABILITY_LABEL[e.applicability] : "Not decided",
    e.inclusionJustification ?? "",
    e.exclusionJustification ?? "",
    e.implementationStatus ? SOA_IMPLEMENTATION_LABEL[e.implementationStatus] : e.applicability === "NOT_APPLICABLE" ? "" : "Not recorded",
    listWithHidden(e.evidence.map((d) => `${d.number} ${d.title}`), e.hiddenEvidence),
    e.controls.map((c) => `${c.code} ${c.name}`).join("; "),
    e.owner?.name ?? "",
    listWithHidden(e.risks.map((r) => `${r.number} ${r.title}`), e.hiddenRisks),
    e.reviewDueOn ?? "",
    status,
    version,
  ]);
  return toCsv(SOA_CSV_HEADER, rows);
}

/** Canonical text of content, for comparing a stored version with a rebuilt one byte for byte. */
export function soaCanonicalText(content: SoaContent): string {
  return canonicalJson(content);
}

/** Counts shown on the register and the statement's page. Undecided entries are counted as undecided, never as not applicable. */
export function soaCounts(entries: readonly { applicability: SoaApplicabilityValue | null; implementationStatus: SoaImplementationValue | null }[]) {
  return {
    total: entries.length,
    undecided: entries.filter((e) => !e.applicability).length,
    applicable: entries.filter((e) => e.applicability === "APPLICABLE").length,
    notApplicable: entries.filter((e) => e.applicability === "NOT_APPLICABLE").length,
    implemented: entries.filter((e) => e.applicability === "APPLICABLE" && e.implementationStatus === "IMPLEMENTED").length,
    implementationNotRecorded: entries.filter((e) => e.applicability === "APPLICABLE" && !e.implementationStatus).length,
  };
}
