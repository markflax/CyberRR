import type { CounterKind } from "@/generated/prisma/enums";
import type { Tx } from "@/server/db";

const PREFIX: Record<CounterKind, string> = {
  RISK: "CYB",
  TREATMENT: "TRT",
  CONTROL: "CTL",
  EXCEPTION: "EXC",
  ASSET: "AST",
  BUSINESS_PROCESS: "BPR",
  EVIDENCE: "EVD",
  POLICY: "POL",
  FINDING: "FND",
  REMEDIATION: "RMD",
  CONTROL_TEST: "TST",
  ASSESSMENT_TEMPLATE: "TPL",
  ENGAGEMENT_ASSESSMENT: "ASM",
  ASSESSMENT_CAMPAIGN: "CMP",
  ASSESSMENT_SCHEDULE: "SCH",
  QUANT_ANALYSIS: "QNT",
  VENDOR: "VND",
  CONTRACT: "CTR",
  MONITORING_SIGNAL: "SIG",
  BOARD_RECORD: "BRD",
  AUDIT_ENGAGEMENT: "AUD",
  AUDIT_REQUEST: "REQ",
  REPORT_TEMPLATE: "RPT",
  REPORT_SCHEDULE: "RSC",
  REPORT_DISTRIBUTION_LIST: "RDL",
  ANALYTICS_ALERT: "ALT",
};
/** Exceptions use six digits (EXC-2026-000001), as the exception specification requires. */
const DIGITS: Record<CounterKind, number> = {
  RISK: 4,
  TREATMENT: 4,
  CONTROL: 4,
  EXCEPTION: 6,
  ASSET: 4,
  BUSINESS_PROCESS: 4,
  EVIDENCE: 4,
  POLICY: 4,
  FINDING: 4,
  REMEDIATION: 4,
  CONTROL_TEST: 4,
  ASSESSMENT_TEMPLATE: 4,
  ENGAGEMENT_ASSESSMENT: 4,
  ASSESSMENT_CAMPAIGN: 4,
  ASSESSMENT_SCHEDULE: 4,
  QUANT_ANALYSIS: 4,
  VENDOR: 4,
  CONTRACT: 4,
  MONITORING_SIGNAL: 4,
  BOARD_RECORD: 4,
  AUDIT_ENGAGEMENT: 4,
  AUDIT_REQUEST: 4,
  REPORT_TEMPLATE: 4,
  REPORT_SCHEDULE: 4,
  REPORT_DISTRIBUTION_LIST: 4,
  ANALYTICS_ALERT: 4,
};

/**
 * Allocates the next permanent identifier, for example CYB-2026-0001 or EXC-2026-000001.
 *
 * The counter row is incremented atomically inside the caller's transaction, so concurrent
 * creators never receive the same number. Counters only move forward and records are never
 * deleted, so an identifier that has been assigned to a persisted record is never reused.
 */
export async function allocateIdentifier(
  tx: Tx,
  organizationId: string,
  kind: CounterKind,
  now: Date = new Date(),
): Promise<string> {
  const year = now.getUTCFullYear();
  const rows = await tx.$queryRaw<{ lastValue: number }[]>`
    INSERT INTO "IdCounter" ("organizationId", "kind", "year", "lastValue")
    VALUES (${organizationId}, ${kind}::"CounterKind", ${year}, 1)
    ON CONFLICT ("organizationId", "kind", "year")
    DO UPDATE SET "lastValue" = "IdCounter"."lastValue" + 1
    RETURNING "lastValue"`;
  const value = rows[0]?.lastValue;
  if (value == null) throw new Error("Identifier allocation failed.");
  return `${PREFIX[kind]}-${year}-${String(value).padStart(DIGITS[kind], "0")}`;
}
