import { getDb } from "@/server/db";

/**
 * Verifies that the governance protections created by the `integrity_and_audit_protection`
 * and `treatment_progress` migrations are really present in the connected database.
 *
 * Migration history alone is not proof: a database was once found recorded as migrated while
 * holding none of these objects. The application therefore checks for them itself and refuses
 * to serve when any is missing.
 *
 * When a migration adds a protection, add its name here and to the tests.
 */
export const REQUIRED_TRIGGERS = ["audit_event_no_update_delete", "audit_event_no_truncate"] as const;

export const REQUIRED_CHECK_CONSTRAINTS = [
  "Risk_active_requires_owner",
  "RiskAssessment_approved_requires_rationale",
  "RiskAssessment_approved_segregation_of_duties",
  "ApprovalRequest_decision_integrity",
  "RatingBand_range",
  "AppetiteStatement_tolerance_not_below_appetite",
  "ScoringLevel_positive",
  "IdCounter_non_negative",
  "RiskTreatment_completion_recorded",
  "RiskTreatment_validation_segregation_of_duties",
  "RiskTreatment_cancellation_requires_reason",
  "TreatmentDueDateChange_real_change_with_reason",
  "ScoringModelVersion_active_matches_status",
  "AppetiteStatement_active_matches_status",
  "ScoringModelVersion_approval_segregation_of_duties",
  "AppetiteStatement_approval_segregation_of_duties",
  "ScoringModelVersion_rejection_recorded",
  "AppetiteStatement_rejection_recorded",
  "PositionSnapshot_risk_count_non_negative",
  "PositionSnapshot_label_not_blank",
  "SavedView_name_not_blank",
  "SavedView_query_is_object",
] as const;

export const REQUIRED_UNIQUE_INDEXES = [
  "ApprovalRequest_one_pending_per_assessment",
  "ScoringModelVersion_one_active_per_model",
  "ScoringModelVersion_one_pending_per_model",
  "AppetiteStatement_one_active_per_scope",
  "AppetiteStatement_one_pending_per_scope",
  "RiskAssessment_one_open_per_risk",
  "PositionSnapshot_organizationId_label_key",
  "PositionSnapshotRisk_snapshotId_riskNumber_key",
  "SavedView_userId_lower_name_key",
] as const;

export const FORBIDDEN_AUDIT_PRIVILEGES = ["UPDATE", "DELETE", "TRUNCATE"] as const;

export interface ProtectionState {
  /** Enabled, user-defined triggers on the audit table. */
  enabledAuditTriggers: string[];
  /** Validated check constraints in the schema. */
  checkConstraints: string[];
  /** Unique indexes in the schema. */
  uniqueIndexes: string[];
  /** Privileges on the audit table held by the connected role, from FORBIDDEN_AUDIT_PRIVILEGES. */
  auditPrivileges: string[];
}

/** Pure comparison of what exists with what is required. An empty list means fully protected. */
export function protectionProblems(state: ProtectionState): string[] {
  const problems: string[] = [];
  for (const t of REQUIRED_TRIGGERS) {
    if (!state.enabledAuditTriggers.includes(t)) problems.push(`Audit trigger ${t} is missing or disabled.`);
  }
  for (const c of REQUIRED_CHECK_CONSTRAINTS) {
    if (!state.checkConstraints.includes(c)) problems.push(`Check constraint ${c} is missing or not validated.`);
  }
  for (const i of REQUIRED_UNIQUE_INDEXES) {
    if (!state.uniqueIndexes.includes(i)) problems.push(`Unique index ${i} is missing.`);
  }
  for (const p of FORBIDDEN_AUDIT_PRIVILEGES) {
    if (state.auditPrivileges.includes(p)) problems.push(`The connected database role holds ${p} on the audit table.`);
  }
  return problems;
}

type Row = Record<string, unknown>;
/** Runs a fixed catalog query. The SQL below is constant; no caller input reaches it. */
export type CatalogQuery = (sql: string) => Promise<Row[]>;

const names = (rows: Row[]) => rows.map((r) => String(r.name));

export async function readProtectionState(run: CatalogQuery): Promise<ProtectionState> {
  const triggers = await run(
    `SELECT t.tgname::text AS name
       FROM pg_trigger t
       JOIN pg_class c ON c.oid = t.tgrelid
       JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = current_schema() AND c.relname = 'AuditEvent'
        AND NOT t.tgisinternal AND t.tgenabled IN ('O', 'A')`,
  );
  const constraints = await run(
    `SELECT con.conname::text AS name
       FROM pg_constraint con
       JOIN pg_namespace n ON n.oid = con.connamespace
      WHERE n.nspname = current_schema() AND con.contype = 'c' AND con.convalidated`,
  );
  const indexes = await run(
    `SELECT ic.relname::text AS name
       FROM pg_index i
       JOIN pg_class ic ON ic.oid = i.indexrelid
       JOIN pg_namespace n ON n.oid = ic.relnamespace
      WHERE n.nspname = current_schema() AND i.indisunique AND i.indisvalid`,
  );
  const privileges = await run(
    `SELECT p AS name
       FROM unnest(ARRAY['UPDATE', 'DELETE', 'TRUNCATE']) AS p
      WHERE has_table_privilege(current_user, '"AuditEvent"', p)`,
  );
  return {
    enabledAuditTriggers: names(triggers),
    checkConstraints: names(constraints),
    uniqueIndexes: names(indexes),
    auditPrivileges: names(privileges),
  };
}

export class DatabaseProtectionError extends Error {
  constructor(public readonly problems: string[]) {
    super("The database is missing required governance protections. The application will not serve requests until they are restored.");
    this.name = "DatabaseProtectionError";
  }
}

const globalForCheck = globalThis as unknown as { __cripProtectionsVerified?: boolean };

/**
 * Throws unless the connected database has every required protection.
 * A passing result is remembered for the life of the process; a failing one is rechecked on
 * the next request so that a repaired database is picked up without a restart.
 */
export async function assertDatabaseProtections(): Promise<void> {
  if (globalForCheck.__cripProtectionsVerified) return;
  const db = getDb();
  const problems = protectionProblems(await readProtectionState((sql) => db.$queryRawUnsafe<Row[]>(sql)));
  if (problems.length > 0) {
    // Detail goes to the server log only; it is never returned to a client.
    console.error(JSON.stringify({ level: "error", event: "db.protections_missing", problems }));
    throw new DatabaseProtectionError(problems);
  }
  globalForCheck.__cripProtectionsVerified = true;
}
