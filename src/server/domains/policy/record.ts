import { can, canOnPolicy, policyVisibilityWhere, requireOnPolicy, type RequestContext } from "@/server/authz/authorize";
import { getDb } from "@/server/db";
import { AppError, notFound } from "@/server/errors";
import type { EvidenceSubject, EvidenceSubjectAdapter } from "@/server/domains/evidence/subjects";
import type { RecordAdapter, RecordHandle, RelatedRecords } from "@/server/platform/records/types";
import { searchVisible } from "@/server/platform/search/match";
import { MAX_EVIDENCE_PER_POLICY_VERSION, POLICY_EVIDENCE_FROZEN_STATUSES, POLICY_EVIDENCE_ROLES, POLICY_FROZEN_MESSAGE, policyEvidenceFrozen } from "./rules";
import {
  findPolicyDocumentRecord,
  findPolicyVersionForEvidence,
  getPolicyDetail,
  listPolicyActivity,
  lockPolicyVersionForEvidence,
  type EvidencePolicyVersionRecord,
} from "./service";

/**
 * The Policy Library's adapters in the record registry. A policy document is the record people
 * find, search and relate to; a policy version is what evidence attaches to, because approval binds
 * to one version. Neither takes comments. Visibility is the library's own rule: organization,
 * `policy.view`, then owner, creator or clearance (ADR-026).
 */

const href = (policyNumber: string) => `/policies/${policyNumber}`;
const DOCUMENT_AUDIT = { prefix: "policy", recordType: "PolicyDocument" } as const;
const VERSION_AUDIT = { prefix: "policy_version", recordType: "PolicyVersion" } as const;
const ROLES: readonly string[] = POLICY_EVIDENCE_ROLES;

function evidenceSubject(v: EvidencePolicyVersionRecord): EvidenceSubject {
  return {
    type: "POLICY_VERSION",
    id: v.id,
    label: `${v.document.policyNumber} v${v.versionNumber}`,
    title: v.document.title,
    href: `${href(v.document.policyNumber)}?tab=evidence`,
    classification: v.document.classification,
    frozen: policyEvidenceFrozen(v.status),
    frozenMessage: POLICY_FROZEN_MESSAGE,
    version: v.versionNumber,
    audit: VERSION_AUDIT,
    can: (ctx) => canOnPolicy(ctx, "policy.manage", v.document),
    require: (ctx) => requireOnPolicy(ctx, "policy.manage", v.document),
    maxDocuments: MAX_EVIDENCE_PER_POLICY_VERSION,
    record: v,
  };
}

const evidence: EvidenceSubjectAdapter = {
  async find(db, ctx, where) {
    if (!("id" in where)) throw notFound("Policy version");
    return evidenceSubject(await findPolicyVersionForEvidence(db, ctx, where.id));
  },
  async lock(tx, ctx, id) {
    return evidenceSubject(await lockPolicyVersionForEvidence(tx, ctx, id));
  },
  link: (id) => ({ subjectType: "POLICY_VERSION", policyVersionId: id }),
  idOfLink: (link) => link.policyVersionId,
  validRole: (role) => ROLES.includes(role),
  roles: ROLES,
  linkVisibilityWhere: (ctx) => ({ subjectType: "POLICY_VERSION", policyVersion: { policyDocument: policyVisibilityWhere(ctx) } }),
  frozenLinkWhere: () => ({ subjectType: "POLICY_VERSION", policyVersion: { status: { in: [...POLICY_EVIDENCE_FROZEN_STATUSES] } } }),
};

function noComments(type: "POLICY_DOCUMENT" | "POLICY_VERSION", id: string, labelText: string, title: string, policyNumber: string, classification: RecordHandle["classification"]): RecordHandle {
  return {
    type,
    id,
    label: labelText,
    title,
    href: href(policyNumber),
    classification,
    audit: type === "POLICY_DOCUMENT" ? DOCUMENT_AUDIT : VERSION_AUDIT,
    can: () => false,
    require: () => {
      throw notFound("Policy");
    },
  };
}

async function related(ctx: RequestContext, policyNumber: string): Promise<RelatedRecords> {
  const detail = await getPolicyDetail(ctx, policyNumber);
  return {
    rows: [
      ...detail.controls.map((c) => ({
        type: "CONTROL" as const,
        id: c.control.id,
        label: c.control.controlCode,
        title: c.control.name,
        href: `/controls/${c.control.controlCode}`,
        classification: "INTERNAL" as const,
        relationship: "Implements this policy",
      })),
      ...detail.exceptions.rows.map((x) => ({
        type: "EXCEPTION" as const,
        id: x.id,
        label: x.exceptionNumber,
        title: x.title,
        href: `/exceptions/${x.exceptionNumber}`,
        classification: x.classification,
        relationship: `Deviates from version ${x.deviatedPolicyVersion?.versionNumber ?? ""}`.trim(),
      })),
    ],
    hidden: detail.exceptions.hidden,
  };
}

async function visible(find: () => Promise<unknown>): Promise<boolean> {
  try {
    await find();
    return true;
  } catch (e) {
    if (e instanceof AppError && e.code === "NOT_FOUND") return false;
    throw e;
  }
}

export const policyRecords: RecordAdapter<"POLICY_DOCUMENT"> = {
  type: "POLICY_DOCUMENT",
  noun: "Policy",
  href,
  async find(db, ctx, id) {
    const doc = await findPolicyDocumentRecord(db, ctx, id);
    return noComments("POLICY_DOCUMENT", doc.id, doc.policyNumber, doc.title, doc.policyNumber, doc.classification);
  },
  canView: (ctx, id) => visible(() => findPolicyDocumentRecord(getDb(), ctx, id)),
  visibilityWhere: policyVisibilityWhere,
  async search(ctx, query, limit) {
    if (!can(ctx, "policy.view")) return [];
    const rows = await searchVisible("PolicyDocument", ctx.organizationId, query, limit, (ids) =>
      getDb().policyDocument.findMany({
        where: { AND: [policyVisibilityWhere(ctx), { id: { in: ids } }] },
        select: { id: true, policyNumber: true, title: true, classification: true },
      }),
    );
    return rows.map((r) => ({ type: "POLICY_DOCUMENT", id: r.id, label: r.policyNumber, title: r.title, href: href(r.policyNumber), classification: r.classification }));
  },
  async listRelated(ctx, id) {
    const doc = await findPolicyDocumentRecord(getDb(), ctx, id);
    return related(ctx, doc.policyNumber);
  },
  activity: listPolicyActivity,
};

export const policyVersionRecords: RecordAdapter<"POLICY_VERSION"> & { evidence: EvidenceSubjectAdapter } = {
  type: "POLICY_VERSION",
  noun: "Policy version",
  href: (labelText) => href(labelText.split(" ")[0] ?? labelText),
  async find(db, ctx, id) {
    const v = await findPolicyVersionForEvidence(db, ctx, id);
    return noComments("POLICY_VERSION", v.id, `${v.document.policyNumber} v${v.versionNumber}`, v.document.title, v.document.policyNumber, v.document.classification);
  },
  canView: (ctx, id) => visible(() => findPolicyVersionForEvidence(getDb(), ctx, id)),
  visibilityWhere: (ctx) => ({ policyDocument: policyVisibilityWhere(ctx) }),
  // Versions are found through their document.
  search: async () => [],
  async listRelated(ctx, id) {
    const v = await findPolicyVersionForEvidence(getDb(), ctx, id);
    return related(ctx, v.document.policyNumber);
  },
  async activity(ctx, id, take) {
    const v = await findPolicyVersionForEvidence(getDb(), ctx, id);
    return listPolicyActivity(ctx, v.document.id, take);
  },
  evidence,
};
