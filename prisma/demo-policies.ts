/**
 * FICTIONAL DEMONSTRATION POLICIES for the Policy Library (G5).
 *
 * Every document below is invented and labelled as demo. Documents are written and submitted by
 * the demo cyber risk manager, owned by named business people (never the CISO by default), and
 * approved through the default approval workflow by people who neither wrote, submitted nor own
 * them, so the library shows a policy in force, a standard in force with linked controls, a
 * standard waiting on its approval authority and a guideline in draft. The policy in force has an
 * open acknowledgement campaign (G6), and the risk approver has a planned, not yet active,
 * delegation of her policy approvals to the CISO.
 */
import type { Db } from "@/server/db";
import type { RequestContext } from "@/server/authz/authorize";
import { createDelegation } from "@/server/domains/delegation/service";
import {
  createPolicy,
  decidePolicyStep,
  launchAcknowledgementCampaign,
  linkPolicyControl,
  publishPolicyVersion,
  savePolicyDraft,
  submitPolicyVersion,
} from "@/server/domains/policy/service";
import { isoDay } from "@/server/validation";

interface DemoPolicy {
  title: string;
  documentType: "POLICY" | "STANDARD" | "GUIDELINE";
  owner: string;
  authority: "CISO" | "RISK_APPROVER";
  audience: string;
  body: string;
  controls?: string[];
  /** How far through approval the demo takes it. */
  state: "draft" | "awaiting_authority" | "published";
}

const POLICIES: DemoPolicy[] = [
  {
    title: "Information Security Policy (demo)",
    documentType: "POLICY",
    owner: "margaret",
    authority: "CISO",
    audience: "All employees, contractors and temporary staff (demo)",
    state: "published",
    body: [
      "# Information Security Policy (demonstration)",
      "",
      "This is fictional demonstration text.",
      "",
      "1. Information is classified and handled according to its classification.",
      "2. Access is granted on least privilege and reviewed each quarter.",
      "3. Security incidents are reported to the security operations team without delay.",
    ].join("\n"),
  },
  {
    title: "Access Control Standard (demo)",
    documentType: "STANDARD",
    owner: "sam",
    authority: "RISK_APPROVER",
    audience: "Identity administrators and system owners (demo)",
    state: "published",
    controls: ["C1", "C2", "C10"],
    body: [
      "# Access Control Standard (demonstration)",
      "",
      "This is fictional demonstration text.",
      "",
      "- Workforce sign-in requires multi-factor authentication.",
      "- Administrative credentials are vaulted and their use is recorded.",
      "- Access is reviewed every quarter by the system owner.",
    ].join("\n"),
  },
  {
    title: "Vulnerability Management Standard (demo)",
    documentType: "STANDARD",
    owner: "lucia",
    authority: "CISO",
    audience: "Infrastructure and application teams (demo)",
    state: "awaiting_authority",
    controls: ["C6"],
    body: [
      "# Vulnerability Management Standard (demonstration)",
      "",
      "This is fictional demonstration text.",
      "",
      "- Critical vulnerabilities on internet-facing systems are remediated within 14 days.",
      "- High vulnerabilities are remediated within 30 days.",
    ].join("\n"),
  },
  {
    title: "Acceptable Use Guideline (demo)",
    documentType: "GUIDELINE",
    owner: "aisha",
    authority: "RISK_APPROVER",
    audience: "All employees (demo)",
    state: "draft",
    body: "# Acceptable Use Guideline (demonstration)\n\nThis is fictional demonstration text, still in draft.",
  },
];

const daysFrom = (now: Date, days: number) => isoDay(new Date(now.getTime() + days * 86_400_000));

export async function seedDemoPolicies(db: Db, as: (key: string) => RequestContext, refs: { controls: Map<string, string> }) {
  const now = new Date();
  const author = as("marcus");
  const counts = { documents: 0, published: 0, inReview: 0, drafts: 0, campaigns: 0, delegations: 0 };

  const openVersion = async (policyDocumentId: string) => {
    const v = await db.policyVersion.findFirst({ where: { policyDocumentId, status: { in: ["DRAFT", "IN_REVIEW", "APPROVED"] } }, select: { rowVersion: true } });
    if (!v) throw new Error("demo policy has no open version");
    return v.rowVersion;
  };
  const decidePending = async (policyDocumentId: string, by: RequestContext, rationale: string) => {
    const step = await db.approvalStep.findFirst({
      where: { status: "PENDING", eligibleRoles: { hasSome: [...by.roles] }, instance: { status: "IN_PROGRESS", policyVersion: { policyDocumentId } } },
      select: { id: true, recordVersionId: true, contentSha256: true },
    });
    if (!step) throw new Error("demo policy has no pending step for this approver");
    await decidePolicyStep(by, { stepId: step.id, recordVersionId: step.recordVersionId, contentSha256: step.contentSha256, decision: "APPROVE", rationale });
  };

  for (const p of POLICIES) {
    const created = await createPolicy(author, { title: p.title, documentType: p.documentType, ownerId: as(p.owner).userId, classification: "INTERNAL", audience: p.audience });
    counts.documents += 1;
    await savePolicyDraft(author, created.policyNumber, {
      rowVersion: await openVersion(created.id),
      body: p.body,
      effectiveDate: daysFrom(now, 0),
      reviewDate: daysFrom(now, 365),
      approvalAuthority: p.authority,
      audience: p.audience,
    });
    for (const code of p.controls ?? []) {
      const controlId = refs.controls.get(code);
      if (!controlId) throw new Error(`unknown control "${code}"`);
      await linkPolicyControl(author, created.policyNumber, { controlId });
    }
    if (p.state === "draft") {
      counts.drafts += 1;
      continue;
    }
    await submitPolicyVersion(author, created.policyNumber, { rowVersion: await openVersion(created.id) });
    await decidePending(created.id, as("andre"), "Compliance review complete: consistent with the policy framework (demo).");
    if (p.state === "awaiting_authority") {
      counts.inReview += 1;
      continue;
    }
    const authority = as(p.authority === "CISO" ? "dana" : "helen");
    await decidePending(created.id, authority, "Approved as the approval authority for this document (demo).");
    await publishPolicyVersion(author, created.policyNumber, { rowVersion: await openVersion(created.id) });
    counts.published += 1;
    if (p.documentType === "POLICY") {
      await launchAcknowledgementCampaign(author, created.policyNumber, {
        audienceRoles: [],
        dueOn: daysFrom(now, 21),
        message: "Please read the policy in force and confirm you have done so (demo).",
      });
      counts.campaigns += 1;
    }
  }
  await createDelegation(as("helen"), {
    delegateId: as("dana").userId,
    startsOn: daysFrom(now, 30),
    endsOn: daysFrom(now, 44),
    reason: "Planned leave: policy approvals go to the CISO for two weeks (demo).",
  });
  counts.delegations += 1;
  return counts;
}
