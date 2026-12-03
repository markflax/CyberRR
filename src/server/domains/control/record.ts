import { can, requirePermission, type RequestContext } from "@/server/authz/authorize";
import { getDb } from "@/server/db";
import { AppError, notFound } from "@/server/errors";
import type { EvidenceSubject, EvidenceSubjectAdapter } from "@/server/domains/evidence/subjects";
import type { RecordAdapter, RecordHandle } from "@/server/platform/records/types";
import { searchVisible } from "@/server/platform/search/match";
import { CONTROL_EVIDENCE_ROLES, MAX_EVIDENCE_PER_CONTROL } from "./evidence-rules";
import { findControlForEvidence, getControlDetail, listControlActivity, lockControlForEvidence, type EvidenceControlRecord } from "./service";

/**
 * The controls library's adapter in the record registry. Controls carry no classification of their
 * own and are visible to everyone who can read the library (`control.view`); evidence on a control is
 * attached and managed by holders of `control.manage`. Controls take no comments.
 */

const href = (controlCode: string) => `/controls/${controlCode}`;
const AUDIT = { prefix: "control", recordType: "Control" } as const;
const ROLES: readonly string[] = CONTROL_EVIDENCE_ROLES;

function evidenceSubject(control: EvidenceControlRecord): EvidenceSubject {
  return {
    type: "CONTROL",
    id: control.id,
    label: control.controlCode,
    title: control.name,
    href: href(control.controlCode),
    classification: "INTERNAL",
    frozen: false,
    frozenMessage: "",
    version: null,
    audit: AUDIT,
    can: (ctx) => can(ctx, "control.manage"),
    require: (ctx) => requirePermission(ctx, "control.manage"),
    maxDocuments: MAX_EVIDENCE_PER_CONTROL,
    record: control,
  };
}

const evidence: EvidenceSubjectAdapter = {
  async find(db, ctx, where) {
    return evidenceSubject(await findControlForEvidence(db, ctx, "label" in where ? { controlCode: where.label } : where));
  },
  async lock(tx, ctx, id) {
    return evidenceSubject(await lockControlForEvidence(tx, ctx, id));
  },
  link: (id) => ({ subjectType: "CONTROL", controlId: id }),
  idOfLink: (link) => link.controlId,
  validRole: (role) => ROLES.includes(role),
  roles: ROLES,
  linkVisibilityWhere: (ctx) => (can(ctx, "control.view") ? { subjectType: "CONTROL", control: { organizationId: ctx.organizationId } } : { id: "__none__" }),
  frozenLinkWhere: () => ({ id: "__none__" }),
};

function handle(control: EvidenceControlRecord): RecordHandle {
  return {
    type: "CONTROL",
    id: control.id,
    label: control.controlCode,
    title: control.name,
    href: href(control.controlCode),
    classification: "INTERNAL",
    audit: AUDIT,
    can: () => false,
    require: () => {
      throw notFound("Control");
    },
  };
}

export const controlRecords: RecordAdapter<"CONTROL"> & { evidence: EvidenceSubjectAdapter } = {
  type: "CONTROL",
  noun: "Control",
  href,
  async find(db, ctx, id) {
    return handle(await findControlForEvidence(db, ctx, { id }));
  },
  async canView(ctx, id) {
    try {
      await findControlForEvidence(getDb(), ctx, { id });
      return true;
    } catch (e) {
      if (e instanceof AppError && e.code === "NOT_FOUND") return false;
      throw e;
    }
  },
  visibilityWhere: (ctx: RequestContext) => (can(ctx, "control.view") ? { organizationId: ctx.organizationId } : { id: "__none__" }),
  async search(ctx, query, limit) {
    if (!can(ctx, "control.view")) return [];
    const rows = await searchVisible("Control", ctx.organizationId, query, limit, (ids) =>
      getDb().control.findMany({ where: { organizationId: ctx.organizationId, id: { in: ids } }, select: { id: true, controlCode: true, name: true } }),
    );
    return rows.map((r) => ({ type: "CONTROL", id: r.id, label: r.controlCode, title: r.name, href: href(r.controlCode), classification: "INTERNAL" }));
  },
  async listRelated(ctx, id) {
    const found = await findControlForEvidence(getDb(), ctx, { id });
    const detail = await getControlDetail(ctx, found.controlCode);
    return {
      rows: [
        ...detail.risks.rows.map((r) => ({
          type: "RISK" as const,
          id: r.id,
          label: r.riskNumber,
          title: r.title,
          href: `/risks/${r.riskNumber}`,
          classification: r.classification,
          relationship: "Mitigated by this control",
        })),
        ...detail.exceptions.rows.map((e) => ({
          type: "EXCEPTION" as const,
          id: e.id,
          label: e.exceptionNumber,
          title: e.title,
          href: `/exceptions/${e.exceptionNumber}`,
          classification: e.classification,
          relationship: "Names this control",
        })),
        ...detail.policies.rows.map((p) => ({
          type: "POLICY_DOCUMENT" as const,
          id: p.id,
          label: p.policyNumber,
          title: p.title,
          href: `/policies/${p.policyNumber}`,
          classification: p.classification,
          relationship: "Implements this policy",
        })),
        ...detail.compensatedBy.map((c) => ({
          type: "CONTROL" as const,
          id: c.compensatingControl.id,
          label: c.compensatingControl.controlCode,
          title: c.compensatingControl.name,
          href: href(c.compensatingControl.controlCode),
          classification: "INTERNAL" as const,
          relationship: "Compensates for this control",
        })),
        ...detail.compensates.map((c) => ({
          type: "CONTROL" as const,
          id: c.control.id,
          label: c.control.controlCode,
          title: c.control.name,
          href: href(c.control.controlCode),
          classification: "INTERNAL" as const,
          relationship: "Compensated for by this control",
        })),
      ],
      hidden: detail.risks.hidden + detail.exceptions.hidden + detail.policies.hidden,
    };
  },
  activity: listControlActivity,
  evidence,
};
