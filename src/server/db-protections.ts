import { getDb } from "@/server/db";

/**
 * Verifies that the governance protections created by the migrations (audit protection, treatment
 * progress, methodology governance, snapshots, saved views, exception management, evidence, evidence
 * reviews, comments, the workflow engine, the Policy Library, job runs, notifications, policy acknowledgement, the Control Library, the Framework Library, findings and remediation actions) are really present in the connected database.
 *
 * Migration history alone is not proof: a database was once found recorded as migrated while
 * holding none of these objects. The application therefore checks for them itself and refuses
 * to serve when any is missing.
 *
 * When a migration adds a protection, add its name here and to the tests.
 */
export const REQUIRED_TRIGGERS = ["analytics_alert_integrity", "analytics_alert_source_integrity", "report_template_same_organization", "report_schedule_same_organization", "report_schedule_recipient_same_organization", "report_run_integrity", "report_distribution_list_same_organization", "report_distribution_list_member_same_organization", "assessment_factor_rating_integrity", "audit_event_no_update_delete", "audit_event_no_truncate", "exception_original_dates_immutable", "evidence_integrity", "evidence_link_integrity", "evidence_version_classification", "comment_corrects_same_subject", "comment_subject_same_organization", "asset_integrity", "business_process_integrity", "risk_asset_same_organization", "risk_process_same_organization", "process_asset_same_organization", "exception_scope_asset_same_organization", "vendor_reference_same_organization", "vendor_service_same_organization", "vendor_contact_same_organization", "vendor_business_unit_same_organization", "vendor_tier_same_organization", "risk_vendor_same_organization", "evidence_link_same_organization", "evidence_catalog_integrity", "evidence_review_integrity", "evidence_review_applied", "evidence_version_resets_review", "assessment_control_evidence_same_organization", "workflow_definition_integrity", "record_version_same_organization", "workflow_instance_integrity", "approval_step_integrity", "approval_decision_integrity", "approval_delegation_integrity", "policy_document_integrity", "policy_version_integrity", "policy_version_business_unit_integrity", "policy_version_region_integrity", "policy_control_same_organization", "workflow_instance_policy_version", "exception_deviated_policy_version", "integration_connection_row_version", "integration_sync_run_integrity", "job_run_integrity", "notification_integrity", "notification_delivery_same_organization", "user_notification_preference_same_organization", "policy_acknowledgement_campaign_integrity", "policy_acknowledgement_integrity", "control_integrity", "control_applicability_same_organization", "control_compensation_same_organization", "framework_integrity", "framework_version_integrity", "framework_requirement_integrity", "requirement_succession_integrity", "framework_applicability_integrity", "control_mapping_integrity", "workflow_instance_control_mapping", "obligation_detail_integrity", "obligation_deadline_integrity", "finding_integrity", "finding_link_integrity", "engagement_assessment_finding_integrity", "remediation_action_integrity", "remediation_due_date_change_integrity", "remediation_dependency_integrity", "control_test_plan_integrity", "control_test_integrity", "control_test_result_integrity", "control_deficiency_integrity", "exception_control_failed_test", "finding_deficiency_kept", "finding_link_deficiency_control", "soa_integrity", "soa_entry_integrity", "soa_entry_risk_integrity", "soa_entry_evidence_integrity", "soa_publication_integrity", "workflow_instance_soa", "assessment_template_integrity", "template_section_integrity", "template_question_integrity", "template_question_rule_integrity", "template_scoring_rule_integrity", "template_finding_rule_integrity", "template_mapping_integrity", "template_publication_integrity", "workflow_instance_template", "engagement_assessment_integrity", "engagement_assessment_assignment_integrity", "engagement_assessment_response_integrity", "engagement_assessment_reviewer_integrity", "engagement_assessment_asset_same_organization", "engagement_assessment_process_same_organization", "workflow_instance_engagement_assessment", "assessment_campaign_integrity", "assessment_campaign_target_integrity", "assessment_campaign_issuance_integrity", "assessment_schedule_integrity", "assessment_schedule_target_integrity", "assessment_schedule_issuance_integrity", "quant_analysis_integrity", "quant_scenario_integrity", "quant_input_integrity", "quant_mitigation_scenario_org", "quant_analysis_input_org", "quant_simulation_result_integrity", "evidence_attestation_integrity", "vendor_contract_integrity", "vendor_contract_clause_integrity", "vendor_offboarding_integrity", "vendor_offboarding_item_integrity", "monitoring_signal_integrity", "vendor_dependency_integrity", "vendor_product_mapping_integrity", "monitoring_review_link_integrity", "vendor_portal_invitation_integrity", "vendor_portal_follow_up_integrity", "audit_engagement_integrity", "audit_request_integrity", "auditor_access_grant_integrity", "auditor_access_scope_integrity", "board_record_same_organization", "board_record_publication_integrity", "workflow_instance_board_record", "board_record_immutable_when_published"] as const;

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
  "ReportSnapshot_label_not_blank",
  "ReportSnapshot_risk_count_non_negative",
  "ReportSnapshot_exception_count_non_negative",
  "ReportSnapshotSection_domain_key_known",
  "BoardRecord_title_not_blank",
  "BoardRecordPublication_version_positive",
  "ReportTemplate_name_not_blank",
  "ReportTemplate_definition_is_object",
  "ReportTemplate_dataset_key_known",
  "ReportSchedule_title_not_blank",
  "ReportSchedule_next_run_not_before_first",
  "ReportDistributionList_name_not_blank",
  "ReportRun_outcome_recorded",
  "AnalyticsAlert_alertNumber_format",
  "AnalyticsAlert_title_not_blank",
  "AnalyticsAlert_summary_not_blank",
  "AnalyticsAlert_methodology_rule_based",
  "AnalyticsAlert_acknowledgment_recorded",
  "AnalyticsAlert_cleared_recorded",
  "AnalyticsAlertSource_label_not_blank",
  "AnalyticsAlertSource_kind_known",
  "SavedView_name_not_blank",
  "SavedView_query_is_object",
  "SavedView_module_format",
  "SavedView_columns_valid",
  "Exception_title_not_blank",
  "Exception_authorized_requires_dates",
  "Exception_expiry_after_effective",
  "Exception_original_expiry_preserved",
  "Exception_renewal_count_non_negative",
  "Exception_submitted_requires_owners",
  "ExceptionVersion_sha256_format",
  "ExceptionApprovalStep_has_approver",
  "ExceptionApprovalDecision_segregation_of_duties",
  "ExceptionApprovalDecision_rationale_required",
  "RiskAcceptanceRecord_validity_range",
  "RiskAcceptanceRecord_subject_exactly_one",
  "ExceptionAuthorizationPeriod_range",
  "ExceptionPolicyVersion_active_matches_status",
  "Exception_suspension_recorded",
  "Exception_revocation_recorded",
  "Exception_closure_request_recorded",
  "Exception_closure_validation_segregation_of_duties",
  "Exception_emergency_not_renewed",
  "Exception_emergency_duration",
  "ExceptionRenewal_text_required",
  "ExceptionRenewal_submission_recorded",
  "ExceptionRenewal_decision_recorded",
  "ExceptionPeriodTermination_note_required",
  "ExceptionReview_notes_required",
  "ExceptionRiskLink_reassessment_recorded",
  "StoredFile_size_and_hash",
  "FileBlob_size",
  "FileScanResult_clean_names_engine",
  "Evidence_title_not_blank",
  "Evidence_legal_hold_reason",
  "Evidence_supersession_recorded",
  "EvidenceLink_subject_matches_type",
  "EvidenceVersion_exactly_one_content",
  "EvidenceVersion_change_note_required",
  "Comment_exactly_one_subject",
  "Comment_body_length",
  "ImportBatch_module_format",
  "Asset_name_not_blank",
  "Asset_number_format",
  "Asset_retirement_recorded",
  "Asset_provenance_complete",
  "BusinessProcess_name_not_blank",
  "BusinessProcess_number_format",
  "BusinessProcess_retirement_recorded",
  "BusinessProcess_recovery_objectives_valid",
  "BusinessProcess_provenance_complete",
  "Vendor_vendorNumber_format",
  "Vendor_legal_name_not_blank",
  "Vendor_retirement_recorded",
  "Vendor_not_own_parent",
  "VendorContract_contractNumber_format",
  "VendorContract_legal_signoff_recorded",
  "VendorContractClause_review_recorded",
  "VendorOffboardingItem_completion_recorded",
  "VendorOffboardingItem_validation_recorded",
  "VendorOffboardingItem_validation_segregation_of_duties",
  "MonitoringSignal_signalNumber_format",
  "MonitoringSignal_title_not_blank",
  "MonitoringSignal_subject_exactly_one",
  "MonitoringSignal_verification_recorded",
  "VendorDependency_providerName_not_blank",
  "VendorProductMapping_vendorProjectPattern_not_blank",
  "VendorPortalInvitation_invitee_email_not_blank",
  "VendorPortalInvitation_token_hash_format",
  "VendorPortalInvitation_expires_after_created",
  "VendorPortalInvitation_revocation_recorded",
  "VendorPortalInvitation_acceptance_recorded",
  "VendorPortalFollowUp_message_not_blank",
  "VendorPortalFollowUp_response_when_answered",
  "VendorTierAssessment_override_justified",
  "Evidence_number_format",
  "Evidence_reporting_period_valid",
  "Evidence_source_system_not_blank",
  "Evidence_review_state_consistent",
  "EvidenceReview_reviewer_not_uploader",
  "EvidenceReview_rejection_explained",
  "EvidenceReview_note_length",
  "WorkflowDefinitionVersion_active_matches_status",
  "WorkflowDefinitionVersion_sha256_format",
  "WorkflowDefinitionVersion_version_positive",
  "WorkflowDefinitionVersion_summary_not_blank",
  "WorkflowDefinitionVersion_decider_not_proposer",
  "WorkflowDefinitionVersion_decision_recorded",
  "RecordVersion_sha256_format",
  "RecordVersion_reason_known",
  "RecordVersion_version_positive",
  "RecordVersion_subject_matches_type",
  "WorkflowInstance_submitter_excluded",
  "WorkflowInstance_completion_matches_status",
  "WorkflowInstance_subject_matches_type",
  "ApprovalStep_has_approver",
  "ApprovalStep_sla_valid",
  "ApprovalStep_sha256_format",
  "ApprovalStep_times_match_status",
  "ApprovalDecision_segregation_of_duties",
  "ApprovalDecision_rationale_required",
  "ApprovalDecision_sha256_format",
  "ApprovalDelegation_valid",
  "PolicyDocument_number_format",
  "PolicyDocument_title_valid",
  "PolicyVersion_number_positive",
  "PolicyVersion_review_after_effective",
  "PolicyVersion_text_bounded",
  "PolicyVersion_lifecycle_recorded",
  "AuditEvent_actor_consistent",
  "IntegrationConnection_connector_key_valid",
  "IntegrationConnection_secret_ref_valid",
  "IntegrationSyncRun_outcome_recorded",
  "ExternalRecordRef_external_id_valid",
  "ThreatIndicatorRef_cve_valid",
  "JobRun_outcome_recorded",
  "Notification_content_valid",
  "NotificationDelivery_outcome_recorded",
  "UserNotificationPreference_rule_format",
  "PolicyAcknowledgementCampaign_closure_recorded",
  "ApprovalDecision_delegation_segregation_of_duties",
  "ControlApplicability_target_matches_type",
  "ControlCompensation_not_self",
  "ControlCompensation_rationale_valid",
  "Framework_key_format",
  "FrameworkVersion_status_valid",
  "FrameworkVersion_sha256_format",
  "FrameworkVersion_licence_content",
  "FrameworkVersion_decider_not_importer",
  "FrameworkVersion_decision_matches_status",
  "FrameworkRequirement_identifier_valid",
  "RequirementSuccession_target_matches_relation",
  "FrameworkApplicability_justification_valid",
  "ControlRequirementMapping_rationale_valid",
  "ControlRequirementMapping_submitted_complete",
  "ControlRequirementMapping_approval_matches_status",
  "ControlRequirementMapping_retirement_matches_status",
  "ControlRequirementMapping_approver_independent",
  "ObligationDetail_text_valid",
  "ObligationDeadline_shape",
  "Finding_number_format",
  "Finding_text_valid",
  "Finding_target_not_before_identified",
  "Finding_closure_matches_status",
  "EngagementAssessmentFinding_rule_name_valid",
  "FindingLink_target_matches_type",
  "EvidenceAttestationDetail_reviewer_not_uploader",
  "EvidenceAttestationDetail_rejection_explained",
  "FindingLink_proposal_is_risk",
  "RemediationAction_number_format",
  "RemediationAction_one_parent",
  "RemediationAction_title_valid",
  "RemediationAction_estimates_valid",
  "RemediationAction_completion_recorded",
  "RemediationAction_validation_segregation_of_duties",
  "RemediationAction_cancellation_requires_reason",
  "RemediationDueDateChange_real_change_with_reason",
  "RemediationDependency_not_self",
  "ControlTestPlan_tests_an_aspect",
  "ControlTestPlan_frequency_schedulable",
  "ControlTestPlan_text_valid",
  "ControlTestPlan_retirement_matches_status",
  "ControlTest_number_format",
  "ControlTest_period_valid",
  "ControlTest_sample_valid",
  "ControlTest_conclusions_valid",
  "ControlTest_submission_complete",
  "ControlTest_deficiency_documented",
  "ControlTest_reviewer_independent",
  "ControlTest_review_matches_status",
  "ControlTest_cancellation_requires_reason",
  "ControlTestResult_reviewer_independent",
  "StatementOfApplicability_text_valid",
  "StatementOfApplicability_attestation_valid",
  "SoaEntry_one_source",
  "SoaEntry_text_valid",
  "SoaEntry_justification_matches_decision",
  "SoaEntry_removal_valid",
  "SoaEntryRisk_removal_valid",
  "SoaEntryEvidence_removal_valid",
  "SoaPublication_version_positive",
  "AssessmentTemplate_text_valid",
  "TemplatePublication_version_positive",
  "EngagementAssessment_number_format",
  "EngagementAssessment_text_valid",
  "EngagementAssessment_template_publication_consistent",
  "EngagementAssessment_dates_valid",
  "EngagementAssessment_approved_version_matches_status",
  "AssessmentFactorRating_level_range",
  "AssessmentFactorRating_exactly_one_parent",
  "PrioritizationRuleVersion_active_matches_status",
  "PrioritizationRuleVersion_approval_segregation_of_duties",
  "PrioritizationRuleVersion_rejection_recorded",
  "FindingRuleDefaultVersion_active_matches_status",
  "FindingRuleDefaultVersion_approval_segregation_of_duties",
  "FindingRuleDefaultVersion_rejection_recorded",
  "RiskScoringModelSelection_approval_segregation_of_duties",
  "RiskScoringModelSelection_rejection_recorded",
  "EngagementAssessmentAssignment_scope_valid",
  "ControlDeficiencyDetail_final_complete",
  "ControlDeficiencyDetail_proposal_complete",
  "ControlDeficiencyDetail_retest_matches",
  "ControlDeficiencyDetail_snapshots_are_arrays",
  "QuantAnalysis_title_not_blank",
  "QuantAnalysis_iteration_bounds",
  "QuantAnalysis_return_recorded",
  "QuantAnalysis_approval_segregation",
  "QuantAnalysisInput_triple_order",
  "QuantAnalysisInput_vulnerability_range",
] as const;

export const REQUIRED_UNIQUE_INDEXES = [
  "ApprovalRequest_one_pending_per_assessment",
  "ScoringModelVersion_one_active_per_model",
  "ScoringModelVersion_one_pending_per_model",
  "PrioritizationRuleVersion_one_active_per_org",
  "PrioritizationRuleVersion_one_pending_per_org",
  "FindingRuleDefaultVersion_one_active_per_org",
  "FindingRuleDefaultVersion_one_pending_per_org",
  "QuantMitigationScenario_one_baseline",
  "RiskScoringModelSelection_one_pending_per_org",
  "AppetiteStatement_one_active_per_scope",
  "AppetiteStatement_one_pending_per_scope",
  "RiskAssessment_one_open_per_risk",
  "PositionSnapshot_organizationId_label_key",
  "PositionSnapshotRisk_snapshotId_riskNumber_key",
  "ReportSnapshot_organizationId_label_key",
  "ReportSnapshot_organizationId_period_periodEnd_scheduled_key",
  "ReportSnapshotSection_snapshotId_domainKey_key",
  "ReportSnapshotRiskRow_snapshotId_riskNumber_key",
  "ReportSnapshotExceptionRow_snapshotId_exceptionNumber_key",
  "SavedView_userId_module_lower_name_key",
  "Exception_organizationId_exceptionNumber_key",
  "ExceptionVersion_exceptionId_version_key",
  "ExceptionApprovalStep_exceptionVersionId_kind_key",
  "ExceptionApprovalDecision_stepId_key",
  "ExceptionApprovalDecision_one_per_person_per_version",
  "ExceptionPolicyVersion_one_active_per_org",
  "ExceptionRenewal_one_open_per_exception",
  "ExceptionRenewal_exceptionId_sequence_key",
  "ExceptionPeriodTermination_periodId_key",
  "Asset_organizationId_assetNumber_key",
  "BusinessProcess_organizationId_processNumber_key",
  "RiskAsset_riskId_assetId_key",
  "RiskProcess_riskId_processId_key",
  "RiskVendor_riskId_vendorId_key",
  "ProcessAsset_processId_assetId_key",
  "Vendor_organizationId_vendorNumber_key",
  "VendorService_vendorId_name_key",
  "Evidence_organizationId_evidenceNumber_key",
  "EvidenceLink_evidenceId_controlId_key",
  "EvidenceLink_evidenceId_assessmentControlId_key",
  "EvidenceLink_evidenceId_policyVersionId_key",
  "WorkflowDefinitionVersion_one_active",
  "WorkflowDefinitionVersion_one_pending",
  "WorkflowDefinitionVersion_organizationId_recordType_version_key",
  "RecordVersion_policyVersionId_version_key",
  "WorkflowInstance_one_in_progress_per_policy_version",
  "ApprovalStep_instanceId_key_key",
  "ApprovalDecision_stepId_key",
  "ApprovalDecision_instanceId_decidedById_key",
  "PolicyDocument_organizationId_policyNumber_key",
  "PolicyVersion_policyDocumentId_versionNumber_key",
  "PolicyVersion_one_open_per_document",
  "PolicyVersion_one_published_per_document",
  "IntegrationConnection_organizationId_connectorKey_key",
  "IntegrationSyncRun_org_conn_idempotency_key",
  "ExternalRecordRef_organizationId_connectorKey_externalId_key",
  "ThreatIndicatorRef_organizationId_cveId_sourceConnectorKey_key",
  "IntegrationWebhookNonce_organizationId_connectorKey_nonce_key",
  "Notification_recipientId_dedupeKey_key",
  "NotificationDelivery_notificationId_channel_key",
  "PolicyAcknowledgement_campaignId_userId_key",
  "ApprovalDecision_one_per_authority_per_run",
  "ControlApplicability_controlId_businessUnitId_key",
  "ControlApplicability_controlId_legalEntityId_key",
  "ControlApplicability_controlId_regionId_key",
  "ControlApplicability_controlId_assetId_key",
  "ControlCompensation_controlId_compensatingControlId_key",
  "Framework_organizationId_key_key",
  "FrameworkVersion_frameworkId_label_key",
  "FrameworkVersion_one_active_per_framework",
  "FrameworkRequirement_frameworkVersionId_identifier_key",
  "RequirementSuccession_fromRequirementId_toRequirementId_key",
  "RequirementSuccession_one_withdrawal",
  "FrameworkApplicability_frameworkId_key",
  "ControlRequirementMapping_one_open_per_pair",
  "ObligationDetail_requirementId_key",
  "RecordVersion_mappingId_version_key",
  "WorkflowInstance_one_in_progress_per_mapping",
  "Finding_organizationId_findingNumber_key",
  "FindingLink_findingId_riskId_key",
  "FindingLink_findingId_controlId_key",
  "FindingLink_findingId_exceptionId_key",
  "FindingLink_findingId_assetId_key",
  "FindingLink_one_proposal_per_risk",
  "EngagementAssessmentFinding_engagementAssessmentId_ruleName_key",
  "RemediationAction_organizationId_actionNumber_key",
  "RemediationDependency_actionId_dependsOnId_key",
  "ControlTestPlan_one_active_per_control",
  "ControlTest_organizationId_testNumber_key",
  "ControlTestResult_testId_key",
  "StatementOfApplicability_organizationId_frameworkVersionId_key",
  "SoaEntry_soaId_requirementId_key",
  "SoaEntry_one_active_per_control",
  "SoaEntryRisk_one_active",
  "SoaEntryEvidence_one_active",
  "SoaPublication_recordVersionId_key",
  "SoaPublication_soaId_version_key",
  "RecordVersion_soaId_version_key",
  "WorkflowInstance_one_in_progress_per_soa",
  "WorkflowInstance_one_in_progress_per_template",
  "TemplatePublication_recordVersionId_key",
  "TemplatePublication_templateId_version_key",
  "AssessmentTemplate_organizationId_templateNumber_key",
  "TemplateQuestion_templateId_questionKey_key",
  "EngagementAssessment_organizationId_assessmentNumber_key",
  "EngagementAssessment_submittedRecordVersionId_key",
  "EngagementAssessment_approvedRecordVersionId_key",
  "EngagementAssessmentAssignment_scope_unique",
  "EngagementAssessmentResponse_assessmentId_questionKey_key",
  "EngagementAssessmentReviewer_assessmentId_userId_key",
  "EngagementAssessmentAsset_assessmentId_assetId_key",
  "EngagementAssessmentProcess_assessmentId_processId_key",
  "RecordVersion_engagementAssessmentId_version_key",
  "WorkflowInstance_one_in_progress_per_engagement_assessment",
  "EvidenceLink_evidenceId_engagementAssessmentId_key",
  "ControlDeficiencyDetail_findingId_key",
  "ControlDeficiencyDetail_testId_key",
] as const;

export const FORBIDDEN_AUDIT_PRIVILEGES = ["UPDATE", "DELETE", "TRUNCATE"] as const;

/** Tables other than AuditEvent that the runtime role may only append to. */
export const APPEND_ONLY_TABLES = [
  "TreatmentDueDateChange",
  "PositionSnapshot",
  "PositionSnapshotRisk",
  "ReportSnapshot",
  "ReportSnapshotSection",
  "ReportSnapshotRiskRow",
  "ReportSnapshotExceptionRow",
  "ExceptionVersion",
  "ExceptionApprovalDecision",
  "RiskAcceptanceRecord",
  "ExceptionAuthorizationPeriod",
  "ExceptionPeriodTermination",
  "ExceptionReview",
  "StoredFile",
  "FileBlob",
  "FileScanResult",
  "EvidenceVersion",
  "EvidenceReview",
  "Comment",
  "RecordVersion",
  "ApprovalDecision",
  "FrameworkRequirement",
  "RequirementSuccession",
  "RemediationDueDateChange",
  "ControlTestResult",
  "SoaPublication",
  "TemplatePublication",
  "AuditorAccessScopeEntry",
  "AuditFindingDetail",
] as const;

/** Tables the runtime role may update but never delete from or truncate. */
export const NO_DELETE_TABLES = [
  "Evidence",
  "EvidenceLink",
  "Asset",
  "BusinessProcess",
  "WorkflowDefinitionVersion",
  "WorkflowInstance",
  "ApprovalStep",
  "ApprovalDelegation",
  "PolicyDocument",
  "PolicyVersion",
  "Job",
  "JobRun",
  "IntegrationSyncRun",
  "IntegrationWebhookNonce",
  "Notification",
  "NotificationDelivery",
  "UserNotificationPreference",
  "PolicyAcknowledgementCampaign",
  "PolicyAcknowledgement",
  "Framework",
  "FrameworkVersion",
  "FrameworkApplicability",
  "ControlRequirementMapping",
  "ObligationDetail",
  "ObligationDeadline",
  "Finding",
  "RemediationAction",
  "AnalyticsAlert",
  "AnalyticsAlertSource",
  "ControlTestPlan",
  "ControlTest",
  "StatementOfApplicability",
  "AssessmentTemplate",
  "TemplateSection",
  "TemplateQuestion",
  "TemplateQuestionRule",
  "TemplateScoringRule",
  "TemplateFindingRule",
  "TemplateQuestionControlMapping",
  "QuestionLibraryItem",
  "EngagementAssessment",
  "EngagementAssessmentFinding",
  "EngagementAssessmentReviewer",
  "SoaEntry",
  "SoaEntryRisk",
  "SoaEntryEvidence",
  "ControlDeficiencyDetail",
  "QuantAnalysis",
  "QuantMitigationScenario",
  "QuantAnalysisInput",
  "QuantSimulationResult",
  "VendorContract",
  "VendorContractClauseReview",
  "VendorOffboarding",
  "VendorOffboardingItem",
  "MonitoringSignal",
  "VendorDependency",
  "VendorProductMapping",
  "MonitoringReviewLink",
] as const;

export interface ProtectionState {
  /** Enabled, user-defined triggers in the schema. */
  enabledTriggers: string[];
  /** Validated check constraints in the schema. */
  checkConstraints: string[];
  /** Unique indexes in the schema. */
  uniqueIndexes: string[];
  /** Privileges on the audit table held by the connected role, from FORBIDDEN_AUDIT_PRIVILEGES. */
  auditPrivileges: string[];
  /** Forbidden privileges on APPEND_ONLY_TABLES held by the connected role, as "Table:PRIVILEGE". */
  appendOnlyPrivileges: string[];
  /** DELETE or TRUNCATE held on NO_DELETE_TABLES by the connected role, as "Table:PRIVILEGE". */
  noDeletePrivileges: string[];
}

/** Pure comparison of what exists with what is required. An empty list means fully protected. */
export function protectionProblems(state: ProtectionState): string[] {
  const problems: string[] = [];
  for (const t of REQUIRED_TRIGGERS) {
    if (!state.enabledTriggers.includes(t)) problems.push(`Trigger ${t} is missing or disabled.`);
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
  for (const entry of state.appendOnlyPrivileges) {
    const [table, p] = entry.split(":");
    problems.push(`The connected database role holds ${p} on ${table}, which must be append-only.`);
  }
  for (const entry of state.noDeletePrivileges) {
    const [table, p] = entry.split(":");
    problems.push(`The connected database role holds ${p} on ${table}, which must never be deleted from.`);
  }
  return problems;
}

type Row = Record<string, unknown>;
/** Runs a fixed catalog query. The SQL below is built only from constants in this file; no caller input reaches it. */
export type CatalogQuery = (sql: string) => Promise<Row[]>;

const names = (rows: Row[]) => rows.map((r) => String(r.name));

export async function readProtectionState(run: CatalogQuery): Promise<ProtectionState> {
  const triggers = await run(
    `SELECT t.tgname::text AS name
       FROM pg_trigger t
       JOIN pg_class c ON c.oid = t.tgrelid
       JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = current_schema()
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
  const appendOnly = await run(
    `SELECT t || ':' || p AS name
       FROM unnest(ARRAY[${APPEND_ONLY_TABLES.map((t) => `'${t}'`).join(", ")}]) AS t
      CROSS JOIN unnest(ARRAY['UPDATE', 'DELETE', 'TRUNCATE']) AS p
      WHERE has_table_privilege(current_user, quote_ident(t), p)
      ORDER BY 1`,
  );
  const noDelete = await run(
    `SELECT t || ':' || p AS name
       FROM unnest(ARRAY[${NO_DELETE_TABLES.map((t) => `'${t}'`).join(", ")}]) AS t
      CROSS JOIN unnest(ARRAY['DELETE', 'TRUNCATE']) AS p
      WHERE has_table_privilege(current_user, quote_ident(t), p)
      ORDER BY 1`,
  );
  return {
    enabledTriggers: names(triggers),
    checkConstraints: names(constraints),
    uniqueIndexes: names(indexes),
    auditPrivileges: names(privileges),
    appendOnlyPrivileges: names(appendOnly),
    noDeletePrivileges: names(noDelete),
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
