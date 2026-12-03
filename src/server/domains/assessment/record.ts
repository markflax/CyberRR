import { canOnRisk, canViewRisk, requireOnRisk, RISK_ACCESS_SELECT, riskVisibilityWhere, type RequestContext } from "@/server/authz/authorize";
import { getDb, type Db, type Tx } from "@/server/db";
import { AppError, notFound } from "@/server/errors";
import { ASSESSMENT_CONTROL_EVIDENCE_ROLES, ASSESSMENT_FROZEN_MESSAGE, MAX_EVIDENCE_PER_ASSESSMENT_CONTROL } from "@/server/domains/control/evidence-rules";
import type { EvidenceSubject, EvidenceSubjectAdapter } from "@/server/domains/evidence/subjects";
import type { RecordAdapter, RecordHandle } from "@/server/platform/records/types";

/**
 * A control as assessed within one risk assessment, in the record registry. It is visible exactly
 * when its risk is, carries the risk's classification, and accepts evidence only while the
 * assessment is a draft and from someone who may assess the risk. Once submitted, the evidence it
 * relies on is fixed, like the rest of the assessment. It has no register of its own: it is not
 * searched and takes no comments.
 */

const SELECT = {
  id: true,
  control: { select: { controlCode: true, name: true } },
  assessment: { select: { id: true, version: true, status: true, risk: { select: { ...RISK_ACCESS_SELECT, id: true, riskNumber: true, title: true } } } },
} as const;

async function findVisible(db: Db | Tx, ctx: RequestContext, id: string) {
  if (typeof id !== "string" || id.length === 0 || id.length > 64) throw notFound("Assessed control");
  const row = await db.assessmentControl.findFirst({ where: { id, assessment: { organizationId: ctx.organizationId } }, select: SELECT });
  if (!row || !canViewRisk(ctx, row.assessment.risk)) throw notFound("Assessed control");
  return row;
}

type Row = Awaited<ReturnType<typeof findVisible>>;

const labelOf = (row: Row) => `${row.assessment.risk.riskNumber} v${row.assessment.version} · ${row.control.controlCode}`;
const hrefOf = (row: Row) => `/risks/${row.assessment.risk.riskNumber}?tab=assessment`;
const AUDIT = { prefix: "assessment_control", recordType: "AssessmentControl" } as const;
const ROLES: readonly string[] = ASSESSMENT_CONTROL_EVIDENCE_ROLES;

function evidenceSubject(row: Row): EvidenceSubject {
  const risk = row.assessment.risk;
  return {
    type: "ASSESSMENT_CONTROL",
    id: row.id,
    label: labelOf(row),
    title: `${row.control.name}, as assessed for ${risk.title}`,
    href: hrefOf(row),
    classification: risk.classification,
    frozen: row.assessment.status !== "DRAFT",
    frozenMessage: ASSESSMENT_FROZEN_MESSAGE,
    version: row.assessment.version,
    audit: AUDIT,
    can: (ctx) => canOnRisk(ctx, "risk.assess", risk),
    require: (ctx) => requireOnRisk(ctx, "risk.assess", risk),
    maxDocuments: MAX_EVIDENCE_PER_ASSESSMENT_CONTROL,
    record: row,
  };
}

const evidence: EvidenceSubjectAdapter = {
  async find(db, ctx, where) {
    if (!("id" in where)) throw notFound("Assessed control");
    return evidenceSubject(await findVisible(db, ctx, where.id));
  },
  async lock(tx, ctx, id) {
    await tx.$queryRaw`SELECT a."id" FROM "RiskAssessment" a JOIN "AssessmentControl" ac ON ac."assessmentId" = a."id"
                        WHERE ac."id" = ${id} AND a."organizationId" = ${ctx.organizationId} FOR UPDATE OF a`;
    return evidenceSubject(await findVisible(tx, ctx, id));
  },
  link: (id) => ({ subjectType: "ASSESSMENT_CONTROL", assessmentControlId: id }),
  idOfLink: (link) => link.assessmentControlId,
  validRole: (role) => ROLES.includes(role),
  roles: ROLES,
  linkVisibilityWhere: (ctx) => ({ subjectType: "ASSESSMENT_CONTROL", assessmentControl: { assessment: { risk: riskVisibilityWhere(ctx) } } }),
  frozenLinkWhere: () => ({ subjectType: "ASSESSMENT_CONTROL", assessmentControl: { assessment: { status: { not: "DRAFT" } } } }),
};

function handle(row: Row): RecordHandle {
  return {
    type: "ASSESSMENT_CONTROL",
    id: row.id,
    label: labelOf(row),
    title: row.control.name,
    href: hrefOf(row),
    classification: row.assessment.risk.classification,
    audit: AUDIT,
    can: () => false,
    require: () => {
      throw notFound("Assessed control");
    },
  };
}

export const assessmentControlRecords: RecordAdapter<"ASSESSMENT_CONTROL"> & { evidence: EvidenceSubjectAdapter } = {
  type: "ASSESSMENT_CONTROL",
  noun: "Assessed control",
  href: () => "/risks",
  async find(db, ctx, id) {
    return handle(await findVisible(db, ctx, id));
  },
  async canView(ctx, id) {
    try {
      await findVisible(getDb(), ctx, id);
      return true;
    } catch (e) {
      if (e instanceof AppError && e.code === "NOT_FOUND") return false;
      throw e;
    }
  },
  visibilityWhere: (ctx) => ({ assessment: { risk: riskVisibilityWhere(ctx) } }),
  search: async () => [],
  async listRelated(ctx, id) {
    const row = await findVisible(getDb(), ctx, id);
    const risk = row.assessment.risk;
    return {
      rows: [{ type: "RISK" as const, id: risk.id, label: risk.riskNumber, title: risk.title, href: `/risks/${risk.riskNumber}`, classification: risk.classification, relationship: `Assessed in version ${row.assessment.version}` }],
      hidden: 0,
    };
  },
  async activity(ctx, id, take) {
    await findVisible(getDb(), ctx, id);
    return getDb().auditEvent.findMany({
      where: { organizationId: ctx.organizationId, recordType: AUDIT.recordType, recordId: id },
      orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
      take,
    });
  },
  evidence,
};
