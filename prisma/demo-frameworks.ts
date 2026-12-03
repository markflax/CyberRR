/**
 * DEMONSTRATION FRAMEWORK LIBRARY (G10).
 *
 * The catalogs are the real public catalogs shipped with the platform (NIST CSF 2.0, NIST SP 800-53
 * Rev. 5, GDPR, the HIPAA Security Rule and the SEC cybersecurity disclosure rules); only the
 * organization's decisions about them are fictional and labelled as demo. The platform
 * administrator adds the catalogs and the compliance manager activates them, so no version is
 * activated by its importer. Mappings are written and submitted by the cyber risk manager and
 * approved through the default mapping workflow by the compliance manager, who neither wrote nor
 * submitted them and does not own the controls. One mapping is left in review and one in draft.
 * No licensed catalog (SIG, CAIQ) or licensed text is seeded; the ISO/IEC 27001:2022 identifiers,
 * without titles or text, are added for the Statement of Applicability in `demo-soa.ts`.
 */
import type { Db } from "@/server/db";
import type { RequestContext } from "@/server/authz/authorize";
import { createMapping, decideMappingStep, submitMapping } from "@/server/domains/framework/mapping";
import { addBuiltInFramework, decideFrameworkVersion, setDeadlineDueDate, setFrameworkApplicability } from "@/server/domains/framework/service";
import type { BUILT_IN_CATALOG_FILES } from "@/server/domains/framework/builtin";
import { isoDay } from "@/server/validation";

const CATALOGS: { file: (typeof BUILT_IN_CATALOG_FILES)[number]; applicability: "APPLICABLE" | "NOT_APPLICABLE" | "UNDER_REVIEW"; justification: string; scope?: string }[] = [
  { file: "nist-csf-2.0.json", applicability: "APPLICABLE", justification: "Adopted by the board as the organization's cybersecurity framework (demo decision).", scope: "All business units (demo)" },
  { file: "nist-sp-800-53-r5.json", applicability: "APPLICABLE", justification: "Used as the control catalog for the corporate and venue technology estate (demo decision).", scope: "Corporate IT and venue technology (demo)" },
  { file: "gdpr-2016-679.json", applicability: "APPLICABLE", justification: "The EMEA business processes personal data of attendees and staff in the EU (demo decision).", scope: "EMEA operations (demo)" },
  { file: "hipaa-security-rule.json", applicability: "NOT_APPLICABLE", justification: "The organization is neither a covered entity nor a business associate under HIPAA (demo decision)." },
  { file: "sec-cybersecurity-disclosure.json", applicability: "UNDER_REVIEW", justification: "Counsel is confirming whether the planned listing brings the organization under these rules (demo decision)." },
];

/** Control → requirement mappings: [control key, framework key, requirement identifier, coverage, end state, rationale]. */
const MAPPINGS: [string, string, string, "FULL" | "PARTIAL" | "SUPPORTING", "approved" | "in_review" | "draft", string][] = [
  ["C1", "nist-csf", "PR.AA-03", "PARTIAL", "approved", "MFA authenticates workforce users; device and service authentication are covered by other controls (demo)."],
  ["C1", "nist-sp-800-53", "IA-2(1)", "FULL", "approved", "Conditional access requires MFA for every privileged account (demo)."],
  ["C2", "nist-sp-800-53", "AC-2", "PARTIAL", "approved", "Covers privileged account management; standard accounts are reviewed under C10 (demo)."],
  ["C3", "nist-sp-800-53", "CP-9", "FULL", "approved", "Immutable daily backups with quarterly restore tests (demo)."],
  ["C12", "nist-csf", "DE.CM-01", "PARTIAL", "approved", "Network and endpoint logs are monitored; some venue networks are not yet onboarded (demo)."],
  ["C13", "nist-sp-800-53", "IR-4", "SUPPORTING", "in_review", "The plan and exercises support incident handling; the handling capability itself sits with the SOC (demo)."],
  ["C8", "nist-sp-800-53", "AT-2", "FULL", "draft", "Quarterly awareness training and phishing simulation for all staff (demo)."],
];

export async function seedDemoFrameworks(db: Db, as: (key: string) => RequestContext, refs: { controls: Map<string, string> }) {
  const now = new Date();
  const counts = { frameworks: 0, requirements: 0, mappings: 0, approved: 0, inReview: 0, drafts: 0 };
  for (const c of CATALOGS) {
    const added = await addBuiltInFramework(as("alex"), { file: c.file });
    await decideFrameworkVersion(as("andre"), { versionId: added.versionId, decision: "ACTIVATE", rationale: "Source and version checked against the publisher's release (demo)." });
    await setFrameworkApplicability(as("andre"), added.key, { status: c.applicability, justification: c.justification, scopeDescription: c.scope ?? "", rowVersion: 0 });
    counts.frameworks += 1;
  }
  counts.requirements = await db.frameworkRequirement.count({ where: { organizationId: as("alex").organizationId } });

  const requirementId = async (frameworkKey: string, identifier: string) => {
    const r = await db.frameworkRequirement.findFirst({
      where: { organizationId: as("alex").organizationId, identifier, frameworkVersion: { status: "ACTIVE", framework: { key: frameworkKey } } },
      select: { id: true },
    });
    if (!r) throw new Error(`demo requirement ${frameworkKey} ${identifier} not found`);
    return r.id;
  };
  const author = as("marcus");
  for (const [controlKey, frameworkKey, identifier, coverage, state, rationale] of MAPPINGS) {
    const controlId = refs.controls.get(controlKey);
    if (!controlId) throw new Error(`unknown control "${controlKey}"`);
    const m = await createMapping(author, { controlId, requirementId: await requirementId(frameworkKey, identifier), coverage, rationale });
    counts.mappings += 1;
    if (state === "draft") {
      counts.drafts += 1;
      continue;
    }
    await submitMapping(author, m.id, { rowVersion: 1 });
    if (state === "in_review") {
      counts.inReview += 1;
      continue;
    }
    const step = await db.approvalStep.findFirst({ where: { status: "PENDING", instance: { mappingId: m.id, status: "IN_PROGRESS" } }, select: { id: true, recordVersionId: true, contentSha256: true } });
    if (!step) throw new Error("demo mapping has no pending step");
    await decideMappingStep(as("andre"), { stepId: step.id, recordVersionId: step.recordVersionId, contentSha256: step.contentSha256, decision: "APPROVE", rationale: "Rationale and coverage are consistent with the control design (demo)." });
    counts.approved += 1;
  }

  const annual = await db.obligationDeadline.findFirst({
    where: { organizationId: as("alex").organizationId, kind: "RECURRING", obligationDetail: { requirement: { identifier: "S-K Item 106(b)" } } },
    select: { id: true, rowVersion: true },
  });
  if (annual) await setDeadlineDueDate(as("andre"), { deadlineId: annual.id, nextDueOn: isoDay(new Date(now.getTime() + 75 * 86_400_000)), rowVersion: annual.rowVersion });
  return counts;
}
