import { describe, expect, it } from "vitest";
import {
  APPEND_ONLY_TABLES,
  NO_DELETE_TABLES,
  REQUIRED_CHECK_CONSTRAINTS,
  REQUIRED_TRIGGERS,
  REQUIRED_UNIQUE_INDEXES,
  protectionProblems,
  type ProtectionState,
} from "@/server/db-protections";

const complete = (): ProtectionState => ({
  enabledTriggers: [...REQUIRED_TRIGGERS],
  checkConstraints: [...REQUIRED_CHECK_CONSTRAINTS, "Some_other_constraint"],
  uniqueIndexes: [...REQUIRED_UNIQUE_INDEXES, "Risk_pkey"],
  auditPrivileges: [],
  appendOnlyPrivileges: [],
  noDeletePrivileges: [],
});

describe("database protection check", () => {
  it("reports nothing when every protection is present", () => {
    expect(protectionProblems(complete())).toEqual([]);
  });

  it("reports every protection when the database has none of them", () => {
    const problems = protectionProblems({
      enabledTriggers: [],
      checkConstraints: [],
      uniqueIndexes: [],
      auditPrivileges: ["UPDATE", "DELETE", "TRUNCATE"],
      appendOnlyPrivileges: APPEND_ONLY_TABLES.flatMap((t) => [`${t}:UPDATE`, `${t}:DELETE`, `${t}:TRUNCATE`]),
      noDeletePrivileges: NO_DELETE_TABLES.flatMap((t) => [`${t}:DELETE`, `${t}:TRUNCATE`]),
    });
    expect(problems).toHaveLength(
      REQUIRED_TRIGGERS.length + REQUIRED_CHECK_CONSTRAINTS.length + REQUIRED_UNIQUE_INDEXES.length + 3 + APPEND_ONLY_TABLES.length * 3 + NO_DELETE_TABLES.length * 2,
    );
  });

  it.each([...REQUIRED_TRIGGERS])("reports the missing trigger %s", (name) => {
    const state = complete();
    state.enabledTriggers = state.enabledTriggers.filter((t) => t !== name);
    expect(protectionProblems(state)).toEqual([`Trigger ${name} is missing or disabled.`]);
  });

  it.each([...REQUIRED_CHECK_CONSTRAINTS])("reports the missing constraint %s", (name) => {
    const state = complete();
    state.checkConstraints = state.checkConstraints.filter((c) => c !== name);
    expect(protectionProblems(state)).toEqual([`Check constraint ${name} is missing or not validated.`]);
  });

  it.each([...REQUIRED_UNIQUE_INDEXES])("reports the missing index %s", (name) => {
    const state = complete();
    state.uniqueIndexes = state.uniqueIndexes.filter((i) => i !== name);
    expect(protectionProblems(state)).toEqual([`Unique index ${name} is missing.`]);
  });

  it("reports a runtime role that can modify audit history", () => {
    expect(protectionProblems({ ...complete(), auditPrivileges: ["DELETE"] })).toEqual([
      "The connected database role holds DELETE on the audit table.",
    ]);
  });

  it("reports a runtime role that can modify an append-only exception table", () => {
    expect(protectionProblems({ ...complete(), appendOnlyPrivileges: ["ExceptionApprovalDecision:UPDATE"] })).toEqual([
      "The connected database role holds UPDATE on ExceptionApprovalDecision, which must be append-only.",
    ]);
  });

  it("covers the exception tables that hold approvals, acceptances and authorization history", () => {
    expect(APPEND_ONLY_TABLES).toEqual(
      expect.arrayContaining(["ExceptionVersion", "ExceptionApprovalDecision", "RiskAcceptanceRecord", "ExceptionAuthorizationPeriod"]),
    );
  });

  it("covers period terminations and periodic reviews, and the phase 2 lifecycle rules", () => {
    expect(APPEND_ONLY_TABLES).toEqual(expect.arrayContaining(["ExceptionPeriodTermination", "ExceptionReview"]));
    expect(REQUIRED_CHECK_CONSTRAINTS).toEqual(
      expect.arrayContaining(["Exception_closure_validation_segregation_of_duties", "Exception_emergency_not_renewed", "ExceptionRenewal_decision_recorded"]),
    );
    expect(REQUIRED_UNIQUE_INDEXES).toEqual(expect.arrayContaining(["ExceptionRenewal_one_open_per_exception"]));
  });

  it("covers the evidence workspace: append-only files, versions and comments, and evidence that is never deleted", () => {
    expect(APPEND_ONLY_TABLES).toEqual(expect.arrayContaining(["StoredFile", "FileBlob", "FileScanResult", "EvidenceVersion", "Comment"]));
    expect(NO_DELETE_TABLES).toEqual(expect.arrayContaining(["Evidence", "EvidenceLink"]));
    expect(REQUIRED_TRIGGERS).toEqual(expect.arrayContaining(["evidence_integrity", "evidence_link_integrity", "evidence_version_classification", "comment_corrects_same_subject"]));
    expect(REQUIRED_CHECK_CONSTRAINTS).toEqual(
      expect.arrayContaining(["StoredFile_size_and_hash", "Evidence_supersession_recorded", "EvidenceVersion_exactly_one_content", "EvidenceLink_subject_matches_type", "Comment_exactly_one_subject"]),
    );
  });

  it("covers the inventory: retire-only assets and processes, provenance, and same-organization links", () => {
    expect(NO_DELETE_TABLES).toEqual(expect.arrayContaining(["Asset", "BusinessProcess"]));
    expect(REQUIRED_TRIGGERS).toEqual(
      expect.arrayContaining(["asset_integrity", "business_process_integrity", "risk_asset_same_organization", "risk_process_same_organization", "process_asset_same_organization", "exception_scope_asset_same_organization"]),
    );
    expect(REQUIRED_CHECK_CONSTRAINTS).toEqual(
      expect.arrayContaining(["Asset_provenance_complete", "Asset_retirement_recorded", "BusinessProcess_recovery_objectives_valid", "ImportBatch_module_format"]),
    );
    expect(REQUIRED_UNIQUE_INDEXES).toEqual(expect.arrayContaining(["Asset_organizationId_assetNumber_key", "RiskAsset_riskId_assetId_key", "ProcessAsset_processId_assetId_key"]));
  });

  it("covers the evidence library: append-only reviews, reviewer segregation, catalog integrity and one link per record", () => {
    expect(APPEND_ONLY_TABLES).toEqual(expect.arrayContaining(["EvidenceReview"]));
    expect(REQUIRED_TRIGGERS).toEqual(
      expect.arrayContaining([
        "evidence_link_same_organization",
        "evidence_catalog_integrity",
        "evidence_review_integrity",
        "evidence_review_applied",
        "evidence_version_resets_review",
        "assessment_control_evidence_same_organization",
      ]),
    );
    expect(REQUIRED_CHECK_CONSTRAINTS).toEqual(
      expect.arrayContaining(["Evidence_number_format", "Evidence_reporting_period_valid", "Evidence_review_state_consistent", "EvidenceReview_reviewer_not_uploader", "EvidenceReview_rejection_explained"]),
    );
    expect(REQUIRED_UNIQUE_INDEXES).toEqual(
      expect.arrayContaining(["Evidence_organizationId_evidenceNumber_key", "EvidenceLink_evidenceId_controlId_key", "EvidenceLink_evidenceId_assessmentControlId_key"]),
    );
  });

  it("covers the workflow engine and the Policy Library: append-only record versions and decisions, database segregation of duties, and bound approvals", () => {
    expect(APPEND_ONLY_TABLES).toEqual(expect.arrayContaining(["RecordVersion", "ApprovalDecision"]));
    expect(NO_DELETE_TABLES).toEqual(
      expect.arrayContaining(["WorkflowDefinitionVersion", "WorkflowInstance", "ApprovalStep", "ApprovalDelegation", "PolicyDocument", "PolicyVersion"]),
    );
    expect(REQUIRED_TRIGGERS).toEqual(
      expect.arrayContaining([
        "workflow_definition_integrity",
        "workflow_instance_integrity",
        "approval_step_integrity",
        "approval_decision_integrity",
        "policy_version_integrity",
        "exception_deviated_policy_version",
      ]),
    );
    expect(REQUIRED_CHECK_CONSTRAINTS).toEqual(
      expect.arrayContaining([
        "ApprovalDecision_segregation_of_duties",
        "WorkflowDefinitionVersion_decider_not_proposer",
        "WorkflowInstance_submitter_excluded",
        "PolicyVersion_lifecycle_recorded",
      ]),
    );
    expect(REQUIRED_UNIQUE_INDEXES).toEqual(
      expect.arrayContaining(["WorkflowDefinitionVersion_one_active", "ApprovalDecision_instanceId_decidedById_key", "PolicyVersion_one_published_per_document"]),
    );
  });

  it("covers the G16 generated finding rules: one finding per assessment rule, triage recorded, no self-triage", () => {
    expect(REQUIRED_TRIGGERS).toEqual(expect.arrayContaining(["finding_integrity", "remediation_finding_triaged", "finding_link_triaged"]));
    expect(REQUIRED_CHECK_CONSTRAINTS).toEqual(expect.arrayContaining(["Finding_generation_complete", "Finding_triage_matches_status", "Finding_triager_not_excluded"]));
    expect(REQUIRED_UNIQUE_INDEXES).toEqual(expect.arrayContaining(["Finding_one_per_assessment_rule"]));
  });

  it("reports a runtime role that can delete or truncate evidence documents", () => {
    expect(protectionProblems({ ...complete(), noDeletePrivileges: ["Evidence:DELETE"] })).toEqual([
      "The connected database role holds DELETE on Evidence, which must never be deleted from.",
    ]);
  });
});
