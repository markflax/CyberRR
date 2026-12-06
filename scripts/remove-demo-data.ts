/**
 * Removes demonstration organizations (Organization.isDemo = true) and everything they own.
 *
 * This is a destructive operation. It only ever touches organizations flagged as demo, runs
 * in a single transaction, and does nothing without --confirm (it prints what it would delete).
 *
 * Audit history is append-only for the application role. Removing a demo organization's audit
 * rows therefore requires the migration role (MIGRATION_DATABASE_URL), which owns the table and
 * disables the row trigger inside this transaction only (likewise for policy scope rows and the kept
 * link from a finding to the risk proposed from it). Audit history of non-demo
 * organizations is never touched. The removal is logged to the console, not to the audit table,
 * because the organization that would own the entry no longer exists.
 */
import "dotenv/config";
import { Client } from "pg";

const confirm = process.argv.includes("--confirm");

/**
 * Row triggers that refuse these deletions to the application, suspended inside the transaction
 * only: the audit history, and a published policy version's business units and regions.
 */
const SUSPENDED_TRIGGERS: [table: string, trigger: string][] = [
  ["AuditEvent", "audit_event_no_update_delete"],
  ["PolicyVersionBusinessUnit", "policy_version_business_unit_integrity"],
  ["PolicyVersionRegion", "policy_version_region_integrity"],
  ["FindingLink", "finding_link_integrity"],
];

/** Deletion order respects foreign keys. Each statement is scoped to the demo organization ids. */
const STEPS: [label: string, sql: string][] = [
  ["audit events", `DELETE FROM "AuditEvent" WHERE "organizationId" = ANY($1)`],
  ["approval requests", `DELETE FROM "ApprovalRequest" WHERE "organizationId" = ANY($1)`],
  ["control test results", `DELETE FROM "ControlTestResult" WHERE "organizationId" = ANY($1)`],
  ["control deficiency details", `DELETE FROM "ControlDeficiencyDetail" WHERE "organizationId" = ANY($1)`],
  ["remediation dependencies", `DELETE FROM "RemediationDependency" WHERE "organizationId" = ANY($1)`],
  ["remediation due date changes", `DELETE FROM "RemediationDueDateChange" WHERE "organizationId" = ANY($1)`],
  ["remediation actions", `DELETE FROM "RemediationAction" WHERE "organizationId" = ANY($1)`],
  ["management responses", `DELETE FROM "ManagementResponse" WHERE "organizationId" = ANY($1)`],
  ["audit finding details", `DELETE FROM "AuditFindingDetail" WHERE "organizationId" = ANY($1)`],
  ["auditor access scope entries", `DELETE FROM "AuditorAccessScopeEntry" WHERE "organizationId" = ANY($1)`],
  ["auditor access grants", `DELETE FROM "AuditorAccessGrant" WHERE "organizationId" = ANY($1)`],
  ["audit requests", `DELETE FROM "AuditRequest" WHERE "organizationId" = ANY($1)`],
  ["audit engagements", `DELETE FROM "AuditEngagement" WHERE "organizationId" = ANY($1)`],
  ["engagement assessment findings", `DELETE FROM "EngagementAssessmentFinding" WHERE "organizationId" = ANY($1)`],
  ["finding links", `DELETE FROM "FindingLink" WHERE "organizationId" = ANY($1)`],
  ["findings", `DELETE FROM "Finding" WHERE "organizationId" = ANY($1)`],
  ["notification deliveries", `DELETE FROM "NotificationDelivery" WHERE "organizationId" = ANY($1)`],
  ["notifications", `DELETE FROM "Notification" WHERE "organizationId" = ANY($1)`],
  ["notification preferences", `DELETE FROM "UserNotificationPreference" WHERE "organizationId" = ANY($1)`],
  ["job runs", `DELETE FROM "JobRun" WHERE "organizationId" = ANY($1)`],
  ["policy acknowledgements", `DELETE FROM "PolicyAcknowledgement" WHERE "organizationId" = ANY($1)`],
  ["policy acknowledgement campaigns", `DELETE FROM "PolicyAcknowledgementCampaign" WHERE "organizationId" = ANY($1)`],
  ["saved views", `DELETE FROM "SavedView" WHERE "organizationId" = ANY($1)`],
  ["reporting snapshot exception rows", `DELETE FROM "ReportSnapshotExceptionRow" WHERE "organizationId" = ANY($1)`],
  ["reporting snapshot risk rows", `DELETE FROM "ReportSnapshotRiskRow" WHERE "organizationId" = ANY($1)`],
  ["reporting snapshot sections", `DELETE FROM "ReportSnapshotSection" WHERE "organizationId" = ANY($1)`],
  ["board record publications", `DELETE FROM "BoardRecordPublication" WHERE "organizationId" = ANY($1)`],
  ["board records", `DELETE FROM "BoardRecord" WHERE "organizationId" = ANY($1)`],
  ["reporting snapshots", `DELETE FROM "ReportSnapshot" WHERE "organizationId" = ANY($1)`],
  ["position snapshot rows", `DELETE FROM "PositionSnapshotRisk" WHERE "organizationId" = ANY($1)`],
  ["position snapshots", `DELETE FROM "PositionSnapshot" WHERE "organizationId" = ANY($1)`],
  ["comments", `DELETE FROM "Comment" WHERE "organizationId" = ANY($1)`],
  ["statement publications", `DELETE FROM "SoaPublication" WHERE "organizationId" = ANY($1)`],
  ["statement evidence links", `DELETE FROM "SoaEntryEvidence" WHERE "organizationId" = ANY($1)`],
  ["statement risk links", `DELETE FROM "SoaEntryRisk" WHERE "organizationId" = ANY($1)`],
  ["statement entries", `DELETE FROM "SoaEntry" WHERE "organizationId" = ANY($1)`],
  ["evidence links", `DELETE FROM "EvidenceLink" WHERE "organizationId" = ANY($1)`],
  ["evidence reviews", `DELETE FROM "EvidenceReview" WHERE "organizationId" = ANY($1)`],
  ["assessed control evidence", `UPDATE "AssessmentControl" SET "evidenceId" = NULL WHERE "evidenceId" IN (SELECT "id" FROM "Evidence" WHERE "organizationId" = ANY($1))`],
  ["evidence versions", `DELETE FROM "EvidenceVersion" WHERE "organizationId" = ANY($1)`],
  ["evidence documents", `DELETE FROM "Evidence" WHERE "organizationId" = ANY($1)`],
  ["file scan results", `DELETE FROM "FileScanResult" WHERE "organizationId" = ANY($1)`],
  ["stored files", `DELETE FROM "StoredFile" WHERE "organizationId" = ANY($1)`],
  ["file contents", `DELETE FROM "FileBlob" WHERE "organizationId" = ANY($1)`],
  ["exception approval decisions", `DELETE FROM "ExceptionApprovalDecision" WHERE "organizationId" = ANY($1)`],
  ["risk acceptance records", `DELETE FROM "RiskAcceptanceRecord" WHERE "organizationId" = ANY($1)`],
  ["exception renewals", `DELETE FROM "ExceptionRenewal" WHERE "organizationId" = ANY($1)`],
  ["exception reviews", `DELETE FROM "ExceptionReview" WHERE "organizationId" = ANY($1)`],
  ["exception period terminations", `DELETE FROM "ExceptionPeriodTermination" WHERE "organizationId" = ANY($1)`],
  ["exception authorization periods", `DELETE FROM "ExceptionAuthorizationPeriod" WHERE "organizationId" = ANY($1)`],
  ["exception approval steps", `DELETE FROM "ExceptionApprovalStep" WHERE "organizationId" = ANY($1)`],
  // Authorized exceptions must reference their approved version, so the version links are cleared
  // together with the status; the rows themselves are deleted a few steps below in this transaction.
  ["exception version links", `UPDATE "Exception" SET "currentVersionId" = NULL, "approvedVersionId" = NULL, "status" = 'WITHDRAWN' WHERE "organizationId" = ANY($1)`],
  ["exception versions", `DELETE FROM "ExceptionVersion" WHERE "organizationId" = ANY($1)`],
  ["exception risk links", `DELETE FROM "ExceptionRiskLink" WHERE "organizationId" = ANY($1)`],
  ["exception controls", `DELETE FROM "ExceptionControl" WHERE "exceptionId" IN (SELECT "id" FROM "Exception" WHERE "organizationId" = ANY($1))`],
  ["exception documents", `DELETE FROM "ExceptionDocument" WHERE "exceptionId" IN (SELECT "id" FROM "Exception" WHERE "organizationId" = ANY($1))`],
  ["exception scope items", `DELETE FROM "ExceptionScopeItem" WHERE "exceptionId" IN (SELECT "id" FROM "Exception" WHERE "organizationId" = ANY($1))`],
  ["exception impact ratings", `DELETE FROM "ExceptionImpactRating" WHERE "assessmentId" IN (SELECT a."id" FROM "ExceptionRiskAssessment" a JOIN "Exception" e ON e."id" = a."exceptionId" WHERE e."organizationId" = ANY($1))`],
  ["exception assessments", `DELETE FROM "ExceptionRiskAssessment" WHERE "exceptionId" IN (SELECT "id" FROM "Exception" WHERE "organizationId" = ANY($1))`],
  ["exceptions", `DELETE FROM "Exception" WHERE "organizationId" = ANY($1)`],
  ["approval decisions", `DELETE FROM "ApprovalDecision" WHERE "organizationId" = ANY($1)`],
  ["approval steps", `DELETE FROM "ApprovalStep" WHERE "organizationId" = ANY($1)`],
  ["workflow runs", `DELETE FROM "WorkflowInstance" WHERE "organizationId" = ANY($1)`],
  [
    "engagement assessments",
    `UPDATE "EngagementAssessment" SET "submittedRecordVersionId" = NULL, "approvedRecordVersionId" = NULL WHERE "organizationId" = ANY($1);
     DELETE FROM "EngagementAssessmentResponse" WHERE "organizationId" = ANY($1);
     DELETE FROM "EngagementAssessmentAssignment" WHERE "organizationId" = ANY($1);
     DELETE FROM "EngagementAssessmentReviewer" WHERE "organizationId" = ANY($1);
     DELETE FROM "EngagementAssessmentAsset" WHERE "organizationId" = ANY($1);
     DELETE FROM "EngagementAssessmentProcess" WHERE "organizationId" = ANY($1);
     DELETE FROM "EngagementAssessment" WHERE "organizationId" = ANY($1);
     DELETE FROM "RecordVersion" WHERE "organizationId" = ANY($1) AND "subjectType" = 'ENGAGEMENT_ASSESSMENT'`,
  ],
  ["approval delegations", `DELETE FROM "ApprovalDelegation" WHERE "organizationId" = ANY($1)`],
  ["policy business units", `DELETE FROM "PolicyVersionBusinessUnit" WHERE "organizationId" = ANY($1)`],
  ["policy regions", `DELETE FROM "PolicyVersionRegion" WHERE "organizationId" = ANY($1)`],
  ["policy control links", `DELETE FROM "PolicyControl" WHERE "organizationId" = ANY($1)`],
  ["obligation deadlines", `DELETE FROM "ObligationDeadline" WHERE "organizationId" = ANY($1)`],
  ["obligation details", `DELETE FROM "ObligationDetail" WHERE "organizationId" = ANY($1)`],
  // Policy versions and control mappings reference their record versions and are referenced by
  // them, so they go in one statement.
  [
    "record versions (with their policy versions and control mappings)",
    `WITH removed_policies AS (DELETE FROM "PolicyVersion" WHERE "organizationId" = ANY($1) RETURNING "id"),
          removed_mappings AS (DELETE FROM "ControlRequirementMapping" WHERE "organizationId" = ANY($1) RETURNING "id")
     DELETE FROM "RecordVersion" WHERE "organizationId" = ANY($1)`,
  ],
  [
    "assessment template workflow",
    `WITH runs AS (DELETE FROM "WorkflowInstance" WHERE "organizationId" = ANY($1) AND "subjectType" = 'ASSESSMENT_TEMPLATE' RETURNING "id", "recordVersionId")
     DELETE FROM "RecordVersion" WHERE "organizationId" = ANY($1) AND "subjectType" = 'ASSESSMENT_TEMPLATE'`,
  ],
  ["template publications", `DELETE FROM "TemplatePublication" WHERE "organizationId" = ANY($1)`],
  ["template control mappings", `DELETE FROM "TemplateQuestionControlMapping" WHERE "organizationId" = ANY($1)`],
  ["template finding rules", `DELETE FROM "TemplateFindingRule" WHERE "organizationId" = ANY($1)`],
  ["template scoring rules", `DELETE FROM "TemplateScoringRule" WHERE "organizationId" = ANY($1)`],
  ["template question rules", `DELETE FROM "TemplateQuestionRule" WHERE "organizationId" = ANY($1)`],
  ["template questions", `DELETE FROM "TemplateQuestion" WHERE "organizationId" = ANY($1)`],
  ["template sections", `DELETE FROM "TemplateSection" WHERE "organizationId" = ANY($1)`],
  ["question library items", `DELETE FROM "QuestionLibraryItem" WHERE "organizationId" = ANY($1)`],
  ["assessment templates", `DELETE FROM "AssessmentTemplate" WHERE "organizationId" = ANY($1)`],
  ["statements of applicability", `DELETE FROM "StatementOfApplicability" WHERE "organizationId" = ANY($1)`],
  ["framework applicability", `DELETE FROM "FrameworkApplicability" WHERE "organizationId" = ANY($1)`],
  ["requirement succession", `DELETE FROM "RequirementSuccession" WHERE "organizationId" = ANY($1)`],
  ["framework requirements", `DELETE FROM "FrameworkRequirement" WHERE "organizationId" = ANY($1)`],
  ["framework versions", `DELETE FROM "FrameworkVersion" WHERE "organizationId" = ANY($1)`],
  ["frameworks", `DELETE FROM "Framework" WHERE "organizationId" = ANY($1)`],
  ["policy documents", `DELETE FROM "PolicyDocument" WHERE "organizationId" = ANY($1)`],
  ["workflow definitions", `DELETE FROM "WorkflowDefinitionVersion" WHERE "organizationId" = ANY($1)`],
  ["exception policy versions", `DELETE FROM "ExceptionPolicyVersion" WHERE "organizationId" = ANY($1)`],
  ["exception category links", `UPDATE "ExceptionCategory" SET "parentId" = NULL WHERE "organizationId" = ANY($1)`],
  ["exception categories", `DELETE FROM "ExceptionCategory" WHERE "organizationId" = ANY($1)`],
  ["import batches", `DELETE FROM "ImportBatch" WHERE "organizationId" = ANY($1)`],
  ["control tests", `DELETE FROM "ControlTest" WHERE "organizationId" = ANY($1)`],
  ["control test plans", `DELETE FROM "ControlTestPlan" WHERE "organizationId" = ANY($1)`],
  ["treatment due date changes", `DELETE FROM "TreatmentDueDateChange" WHERE "organizationId" = ANY($1)`],
  ["treatments", `DELETE FROM "RiskTreatment" WHERE "organizationId" = ANY($1)`],
  ["assessment controls", `DELETE FROM "AssessmentControl" WHERE "assessmentId" IN (SELECT "id" FROM "RiskAssessment" WHERE "organizationId" = ANY($1))`],
  ["assessment impact ratings", `DELETE FROM "AssessmentImpactRating" WHERE "assessmentId" IN (SELECT "id" FROM "RiskAssessment" WHERE "organizationId" = ANY($1))`],
  ["assessment factor ratings", `DELETE FROM "AssessmentFactorRating" WHERE "organizationId" = ANY($1)`],
  ["current assessment links", `UPDATE "Risk" SET "currentAssessmentId" = NULL, "parentRiskId" = NULL WHERE "organizationId" = ANY($1)`],
  ["assessments", `DELETE FROM "RiskAssessment" WHERE "organizationId" = ANY($1)`],
  ["risk asset links", `DELETE FROM "RiskAsset" WHERE "organizationId" = ANY($1)`],
  ["risk process links", `DELETE FROM "RiskProcess" WHERE "organizationId" = ANY($1)`],
  ["process asset links", `DELETE FROM "ProcessAsset" WHERE "organizationId" = ANY($1)`],
  ["control applicability", `DELETE FROM "ControlApplicability" WHERE "organizationId" = ANY($1)`],
  ["control compensations", `DELETE FROM "ControlCompensation" WHERE "organizationId" = ANY($1)`],
  ["assets", `DELETE FROM "Asset" WHERE "organizationId" = ANY($1)`],
  ["business processes", `DELETE FROM "BusinessProcess" WHERE "organizationId" = ANY($1)`],
  ["risk control links", `DELETE FROM "RiskControl" WHERE "organizationId" = ANY($1)`],
  ["risks", `DELETE FROM "Risk" WHERE "organizationId" = ANY($1)`],
  ["controls", `DELETE FROM "Control" WHERE "organizationId" = ANY($1)`],
  ["appetite statements", `DELETE FROM "AppetiteStatement" WHERE "organizationId" = ANY($1)`],
  ["risk scoring model selections", `DELETE FROM "RiskScoringModelSelection" WHERE "organizationId" = ANY($1)`],
  ["prioritization rule versions", `DELETE FROM "PrioritizationRuleVersion" WHERE "organizationId" = ANY($1)`],
  ["finding rule default versions", `DELETE FROM "FindingRuleDefaultVersion" WHERE "organizationId" = ANY($1)`],
  ["active scoring model pointer", `UPDATE "Organization" SET "activeRiskScoringModelId" = NULL WHERE "id" = ANY($1)`],
  ["rating bands", `DELETE FROM "RatingBand" WHERE "scoringModelVersionId" IN (SELECT "id" FROM "ScoringModelVersion" WHERE "organizationId" = ANY($1))`],
  ["scoring levels", `DELETE FROM "ScoringLevel" WHERE "scoringModelVersionId" IN (SELECT "id" FROM "ScoringModelVersion" WHERE "organizationId" = ANY($1))`],
  ["scoring versions", `DELETE FROM "ScoringModelVersion" WHERE "organizationId" = ANY($1)`],
  ["scoring models", `DELETE FROM "ScoringModel" WHERE "organizationId" = ANY($1)`],
  ["identifier counters", `DELETE FROM "IdCounter" WHERE "organizationId" = ANY($1)`],
  ["category links", `UPDATE "RiskCategory" SET "parentId" = NULL, "mergedIntoId" = NULL WHERE "organizationId" = ANY($1)`],
  ["categories", `DELETE FROM "RiskCategory" WHERE "organizationId" = ANY($1)`],
  ["user scope assignments", `DELETE FROM "UserScopeAssignment" WHERE "organizationId" = ANY($1)`],
  ["role assignments", `DELETE FROM "RoleAssignment" WHERE "organizationId" = ANY($1)`],
  ["users", `DELETE FROM "User" WHERE "organizationId" = ANY($1)`],
  ["business units", `DELETE FROM "BusinessUnit" WHERE "organizationId" = ANY($1)`],
  ["regions", `DELETE FROM "Region" WHERE "organizationId" = ANY($1)`],
  ["legal entities", `DELETE FROM "LegalEntity" WHERE "organizationId" = ANY($1)`],
  ["organizations", `DELETE FROM "Organization" WHERE "id" = ANY($1) AND "isDemo" = true`],
];

async function main() {
  const connectionString = process.env.MIGRATION_DATABASE_URL;
  if (!connectionString) throw new Error("MIGRATION_DATABASE_URL is not set. Run `npm run db:setup`.");
  const client = new Client({ connectionString });
  await client.connect();
  try {
    const orgs = await client.query<{ id: string; name: string; risks: string }>(
      `SELECT o."id", o."name", (SELECT count(*) FROM "Risk" r WHERE r."organizationId" = o."id") AS risks FROM "Organization" o WHERE o."isDemo" = true`,
    );
    if (orgs.rowCount === 0) {
      console.log("No demonstration organizations found. Nothing to remove.");
      return;
    }
    for (const o of orgs.rows) console.log(`Demonstration organization: ${o.name} (${o.risks} risks)`);
    if (!confirm) {
      console.log("Dry run. Re-run with --confirm to permanently delete the organizations listed above and all of their data.");
      return;
    }
    const ids = orgs.rows.map((o) => o.id);
    await client.query("BEGIN");
    try {
      for (const [table, trigger] of SUSPENDED_TRIGGERS) await client.query(`ALTER TABLE "${table}" DISABLE TRIGGER ${trigger}`);
      for (const [label, sql] of STEPS) {
        const result = await client.query(sql, [ids]);
        console.log(`  ${label}: ${result.rowCount ?? 0}`);
      }
      for (const [table, trigger] of SUSPENDED_TRIGGERS) await client.query(`ALTER TABLE "${table}" ENABLE TRIGGER ${trigger}`);
      await client.query("COMMIT");
      console.log("Demonstration data removed.");
    } catch (error) {
      // Rolling back also restores the audit trigger, since the ALTER TABLE is transactional.
      await client.query("ROLLBACK");
      throw error;
    }
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
