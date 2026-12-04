# Database Schema

PostgreSQL 16. The source of truth is `prisma/schema.prisma` and `prisma/migrations/`. This
document explains the model; it does not repeat every column.

## Migrations

| Migration | Contents |
|---|---|
| `20261202143742_init` | all tables, enums, indexes and foreign keys |
| `20261202143758_integrity_and_audit_protection` | triggers, check constraints and partial unique indexes listed below |
| `20261202170000_treatment_progress` | treatment progress columns, `TreatmentDueDateChange`, their check constraints and privilege restriction. Hand-written; apply with `prisma migrate deploy` |
| `20261202180000_csv_import` | `ImportBatch` table with a unique file hash per organization. Generated from the schema diff |
| `20261202190000_methodology_governance` | `ChangeStatus` on `ScoringModelVersion` and `AppetiteStatement`, proposer, approver and rejecter columns, backfill of existing rows to ACTIVE or SUPERSEDED, consistency and separation-of-duties checks, one active and one pending per scope. DDL generated from the schema diff; checks and indexes written by hand |
| `20261202200000_position_snapshots` | `PositionSnapshot` and `PositionSnapshotRisk`, two checks, privilege restriction for the runtime role |
| `20261202210000_saved_views` | `SavedView` table. DDL generated from the schema diff; the name and query checks and the case-insensitive unique index are written by hand |
| `20261202220000_exception_enums` | `CounterKind` value `EXCEPTION` and `ImpactDimension` value `PRIVACY`. Separate because PostgreSQL cannot use a new enum value in the transaction that adds it |
| `20261202230000_exception_core` | exception tables and enums, the checks, indexes and trigger listed below, privilege restriction on the append-only exception tables, and a backfill of the default categories and policy v1 for existing organizations (idempotent). DDL generated from the schema diff; rules and backfill written by hand. Rollback SQL: `prisma/rollback/20261202230000_exception_core.sql` |
| `20261203000000_exception_lifecycle_enums` | `ExceptionApprovalStepKind` values `EMERGENCY_APPROVAL` and `RETROSPECTIVE_REVIEW`. Separate for the same reason as above |
| `20261203010000_exception_lifecycle` | renewal, review and period termination tables; suspension, revocation, closure and emergency columns on `Exception`; reassessment columns on `ExceptionRiskLink`; the checks, index and trigger change listed below; privilege restriction on the new append-only tables; exception policy version 2 for every organization (version 1 superseded). DDL generated from the schema diff; rules and policy upgrade written by hand. Rollback SQL: `prisma/rollback/20261203010000_exception_lifecycle.sql` |
| `20261204000000_evidence_library` | shared file store and evidence library: `StoredFile`, `FileBlob`, `FileScanResult`, `Evidence`, `EvidenceVersion`, `EvidenceLink` (typed nullable subject keys, `exceptionId` the only one now) and `Comment` (exclusive-arc subject), their checks, triggers and privilege restrictions. DDL generated from the schema diff; rules written by hand. Rollback SQL: `prisma/rollback/20261204000000_evidence_library.sql` |
| `20261205000000_platform_role_enums` | six `RoleKey` values for the platform roles (G1). Enum only, separate for the same reason as above |
| `20261205000100_user_scope` | `UserScopeAssignment`, its exactly-one-unit and no-self-change checks and same-organization trigger (G1) |
| `20261206000000_record_kit` | shared record kit (G2, ADR-023): `SavedView.module` (default `risks`, so existing views become risk register views) and `SavedView.columns` (default empty, meaning the register's default columns); `Comment.riskId` as a second arc of the comment subject; the checks, trigger and unique index listed below; the comment subject check widened to two arcs and the correction trigger extended to risks. DDL generated from the schema diff; rules written by hand. Rollback SQL: `prisma/rollback/20261206000000_record_kit.sql` (it deletes risk comments and non-risk views) |
| `20261207000000_inventory_enums` | `AssetKind`, `InventoryStatus`, `ProcessCriticality` and `VerificationStatus` types and the `CounterKind` values `ASSET` and `BUSINESS_PROCESS` (G3). Enum only, separate for the same reason as above; not rolled back |
| `20261207000100_inventory` | organization context and inventory (G3, ADR-024): `Asset`, `BusinessProcess`, `ProcessAsset`, `RiskAsset`, `RiskProcess`; `ExceptionScopeItem.assetId` (nullable, next to the text identifier); `Comment.assetId` and `Comment.businessProcessId` as third and fourth arcs of the comment subject; `ImportBatch.module` (default `risks`, so existing batches become risk imports); the checks, triggers and unique indexes listed below; DELETE and TRUNCATE on `Asset` and `BusinessProcess` revoked from the runtime role. DDL generated from the schema diff; rules written by hand. Rollback SQL: `prisma/rollback/20261207000100_inventory.sql` (it deletes every asset, process, inventory link, inventory comment and asset import batch; exception scope items keep their text) |
| `20261208000000_evidence_subject_enums` | `EvidenceType`, `EvidenceCollectionMethod` and `EvidenceReviewStatus` types, `CounterKind` value `EVIDENCE` and `EvidenceSubjectType` values `CONTROL` and `ASSESSMENT_CONTROL` (G4). Enum only, separate for the same reason as above; not rolled back |
| `20261208000100_evidence_catalog` | shared evidence library (G4, ADR-025): catalog columns, `evidenceNumber` (backfilled per organization and year in creation order, counters moved past them), review summary columns and `ownerId` on `Evidence`; `EvidenceLink.controlId` and `assessmentControlId` with one unique index each; `EvidenceReview`; `AssessmentControl.evidenceId`; the checks, triggers and privilege restriction listed below. Rollback SQL: `prisma/rollback/20261208000100_evidence_catalog.sql` |
| `20261209000000_policy_enums` | `WorkflowRecordType` (`POLICY_VERSION`), `WorkflowInstanceStatus`, `ApprovalStepStatus`, `ApprovalDecisionKind`, `PolicyDocumentType` and `PolicyVersionStatus` types; `CounterKind` value `POLICY` and `EvidenceSubjectType` value `POLICY_VERSION`. Separate because new enum values cannot be used in the transaction that adds them. Rollback: none (enum values are left in place; unused) |
| `20261209000100_workflow_engine` | workflow and approval engine (G5, ADR-026): `WorkflowDefinitionVersion`, `RecordVersion`, `WorkflowInstance`, `ApprovalStep`, `ApprovalDecision`, `ApprovalDelegation`, with the checks, triggers and privilege restrictions listed below; every existing organization receives the default policy approval definition (version 1, active). Rollback SQL: `prisma/rollback/20261209000100_workflow_engine.sql` |
| `20261209000200_policy_library` | Policy Library (G5, ADR-026): `PolicyDocument`, `PolicyVersion`, `PolicyVersionBusinessUnit`, `PolicyVersionRegion`, `PolicyControl`; `policyVersionId` arcs on `RecordVersion`, `WorkflowInstance` and `EvidenceLink`; `Exception.deviatedPolicyVersionId` (nullable, starts empty); the checks and triggers listed below. Rollback SQL: `prisma/rollback/20261209000200_policy_library.sql` |
| `20261210000000_audit_actor_type` | `ActorType` (`USER`, `SYSTEM`, `INTEGRATION`); `AuditEvent.actorType` (default `USER`, so existing events are person events) and `serviceIdentity`; check `AuditEvent_actor_consistent` (G6, ADR-027) |
| `20261210000100_jobs_notifications` | scheduler and notifications (G6, ADR-027): `Job` (with the `reminders` job installed), `JobRun`, `Notification`, `NotificationDelivery`, `UserNotificationPreference`, the enums `JobRunStatus`, `NotificationChannel` and `NotificationDeliveryStatus`, the checks, triggers and unique indexes listed below, and privilege restriction (no INSERT, UPDATE or DELETE on `Job`; no DELETE or TRUNCATE on the others) |
| `20261210000200_policy_acknowledgement` | `PolicyAcknowledgementCampaign` and `PolicyAcknowledgement` with their check, triggers, unique index and privilege restriction (G6) |
| `20261210000300_approval_delegation_use` | `ApprovalDecision.onBehalfOfId` and `delegationId`, check `ApprovalDecision_delegation_segregation_of_duties`, partial unique index `ApprovalDecision_one_per_authority_per_run`, and the decision trigger extended for delegation (G6) |
| `20261211000000_search_vectors` | global search (G7, ADR-028): the IMMUTABLE function `search_document(text, text)` (punctuation to spaces, `simple` configuration, weight A for the identifier and title, B for the descriptive text); a `searchVector tsvector GENERATED ALWAYS ... STORED` column and a GIN index `<Table>_searchVector_idx` on `Risk`, `Exception`, `Control`, `PolicyDocument`, `Evidence`, `Asset` and `BusinessProcess`. Existing rows are indexed by the migration; nothing to backfill. Rollback drops the indexes, columns and function and keeps every row |
| `20261212000000_control_library_v2` | control library v2 (G9, ADR-030): enums `ControlDomain`, `ControlType`, `ControlFrequency`, `ControlMaturity`, `ControlScopeType`; nullable `Control` columns `domain`, `category`, `controlType`, `operatorId`, `businessOwnerId`, `keyControl`, `soxRelevant`, `frequency`, `testingFrequency`, `implementationDescription`, `maturity`, `evidenceRequirements`, `createdById`, `updatedAt`, and `rowVersion` (constant default 1); `ControlApplicability` and `ControlCompensation`; the checks, unique indexes and triggers listed below. Existing controls keep every column and link and start with the new fields empty. Rollback SQL: `prisma/rollback/20261212000000_control_library_v2.sql` |
| `20261213000000_framework_enums` | `FrameworkKind`, `FrameworkLicence`, `FrameworkContentScope`, `FrameworkImportFormat`, `FrameworkApplicabilityStatus`, `RequirementSuccessionRelation`, `MappingCoverage`, `MappingStatus`, `ObligationType`, `DeadlineKind`, `DeadlinePeriodUnit` and the `WorkflowRecordType` value `CONTROL_MAPPING` (G10). Enum only, separate for the same reason as above; not rolled back |
| `20261213000100_frameworks` | framework library (G10, ADR-031): `Framework`, `FrameworkVersion`, `FrameworkRequirement`, `RequirementSuccession`, `FrameworkApplicability`, `ControlRequirementMapping`, `ObligationDetail`, `ObligationDeadline`; `mappingId` arcs on `RecordVersion` and `WorkflowInstance` (the G5 subject checks replaced by ones naming both subjects); the checks, triggers, unique indexes and privilege restrictions listed below; the default `CONTROL_MAPPING` approval definition for every existing organization. Rollback: `prisma/rollback/20261213000100_frameworks.sql` (removes mapping runs, record versions and decisions with the mappings) |
| `20261214000000_findings_remediation_enums` | `FindingSource`, `FindingKind`, `FindingSeverity`, `FindingStatus`, `FindingLinkTarget`, `FindingLinkRelation`, `RemediationStatus`, the `CounterKind` values `FINDING` and `REMEDIATION` and the `ExceptionRiskRelationship` value `PROPOSED` (G11). Enum only, separate for the same reason as above; not rolled back |
| `20261214000100_findings_remediation` | findings and remediation (G11, ADR-032): `Finding`, `FindingLink`, `RemediationAction`, `RemediationDueDateChange`, `RemediationDependency`; the checks, triggers, unique indexes and privilege restrictions listed below. No existing row changes. Rollback: `prisma/rollback/20261214000100_findings_remediation.sql` (drops the five tables; risks proposed from findings or exceptions, and the exception links of those risks, are kept) |
| `20261215000000_control_testing_enums` | `ControlTestStatus`, `DeficiencyClassification` and the `CounterKind` value `CONTROL_TEST` (G12). Enum only, separate for the same reason as above; not rolled back |
| `20261215000100_control_testing` | control testing (G12, ADR-033): `ControlTestPlan`, `ControlTest`, `ControlTestResult`, `ControlDeficiencyDetail`; nullable or defaulted columns `AssessmentControl.testOverrideRationale`, `RiskAssessment.controlTestCheck` (false for existing rows, true for drafts started after G12), `ExceptionControl.failedTestId` and `ExceptionControl.testFailureFlaggedAt`; the checks, triggers, partial unique index and privilege restrictions listed below. No existing row changes meaning. Rollback: `prisma/rollback/20261215000100_control_testing.sql` (drops the four tables, the four columns, the triggers and their functions; identifier counters are kept) |
| `20261216000000_soa_enums` | `SoaStatus`, `SoaApplicability`, `SoaImplementationStatus` and the `WorkflowRecordType` value `STATEMENT_OF_APPLICABILITY` (G13). Enum only, separate for the same reason as above; not rolled back |
| `20261216000100_statement_of_applicability` | Statement of Applicability (G13, ADR-034): `StatementOfApplicability`, `SoaEntry`, `SoaEntryRisk`, `SoaEntryEvidence`, `SoaPublication`; nullable `soaId` arcs on `RecordVersion` and `WorkflowInstance` (the subject checks replaced by ones naming three subjects); the checks, triggers, unique indexes and privilege restrictions listed below; the default `STATEMENT_OF_APPLICABILITY` approval definition for every existing organization. No existing row changes meaning. Rollback: `prisma/rollback/20261216000100_statement_of_applicability.sql` (drops the five tables, the statement workflow runs, record versions and definitions, the `soaId` columns, triggers and functions, and restores the G10 subject checks) |
| `20261217000000_assessment_template_enums` | `AssessmentType`, `TemplateStatus`, `TemplateVersionStatus`, `QuestionType`, `QuestionRuleKind`, the `CounterKind` value `TEMPLATE` and the `WorkflowRecordType` value `TEMPLATE_VERSION` (G14). Enum only, separate for the same reason as above; not rolled back |
| `20261217000100_assessment_templates` | assessment templates (G14, ADR-035): `AssessmentTemplate`, `TemplateVersion`, `TemplateSection`, `Question`, `QuestionRule`, `ScoringRule`, `FindingRule`, `QuestionControlMapping`, `QuestionLibraryItem`; nullable `templateVersionId` arcs on `RecordVersion` and `WorkflowInstance` (the subject checks replaced by ones naming four subjects); the default template publication definition for every organization; the checks, triggers, unique indexes and privilege restrictions listed below. No existing row changes. Rollback: `prisma/rollback/20261217000100_assessment_templates.sql` |
| `20261218000000_assessment_enums` | `AssessmentRecordStatus`, `AssessmentAssignmentStatus`, `AssessmentEvidenceRequestStatus`, the `CounterKind` value `ASSESSMENT`, the `WorkflowRecordType` value `ASSESSMENT` and the `EvidenceSubjectType` value `ASSESSMENT` (G15). Enum only, separate for the same reason as the earlier enum migrations; kept on rollback |
| `20261218000100_assessments` | assessments (G15, ADR-036): `Assessment`, `AssessmentReviewer`, `AssessmentAsset`, `AssessmentProcess`, `AssessmentFramework`, `AssessmentAssignment`, `AssessmentResponse`, `AssessmentEvidenceRequest`; nullable `assessmentId` arcs on `RecordVersion`, `WorkflowInstance`, `Comment` and `EvidenceLink` (the subject checks replaced by ones naming five subjects); a generated `searchVector` with a GIN index; the default assessment review and approval definition for every organization; the checks, triggers, unique indexes and privilege restrictions listed below. No existing row changes. Rollback: `prisma/rollback/20261218000100_assessments.sql` |
| `20261219000000_finding_triage_enums` | the `FindingStatus` values `PROPOSED`, `DISMISSED` and `MERGED` (G16). Enum only, separate for the same reason as the earlier enum migrations; kept on rollback |
| `20261219000100_finding_rules_runtime` | automated findings (G16, ADR-037): on `Finding`, nullable `assessmentId` (set null if the assessment goes), `assessmentRuleKey`, `assessmentQuestionKey`, `generation` (the citation), `generatedFromVersion`, `lastEvaluatedVersion`, `ruleStillMatches`, `triageExcludedIds`, `triagedAt`, `triagedById`, `triageReason` and `mergedIntoId`; the partial unique index `Finding_one_per_assessment_rule`; checks `Finding_generation_complete`, `Finding_triage_matches_status` and `Finding_triager_not_excluded`; the extended `finding_integrity` trigger and triggers `remediation_finding_triaged` and `finding_link_triaged`. Existing findings keep their status and meaning. Rollback: `prisma/rollback/20261219000100_finding_rules_runtime.sql` (restores the G11 trigger, closes proposed, dismissed and merged findings with a closure reason naming the rule or the triage decision, and drops the columns) |

## Entities

```
Organization ─┬─ LegalEntity
              ├─ Region
              ├─ BusinessUnit ── LegalEntity?, Region?
              ├─ User ─┬─ RoleAssignment
              │        └─ UserScopeAssignment ── BusinessUnit | LegalEntity | Region (exactly one)
              ├─ RiskCategory
              ├─ IdCounter
              ├─ ScoringModel ── ScoringModelVersion ─┬─ ScoringLevel
              │                                       └─ RatingBand
              ├─ AppetiteStatement
              ├─ Control ─┬─ ControlApplicability ── BusinessUnit | LegalEntity | Region | Asset
              │           └─ ControlCompensation ── Control (the compensating control)
              ├─ SavedView (one user's private views of one register)
              ├─ StoredFile ─┬─ FileBlob
              │              └─ FileScanResult
              ├─ Evidence ─┬─ EvidenceVersion ── StoredFile
              │            ├─ EvidenceReview (of one version)
              │            └─ EvidenceLink ── Exception | Control | AssessmentControl | PolicyVersion | Assessment
              ├─ WorkflowDefinitionVersion (per record type; one active, one pending)
              ├─ PolicyDocument ─┬─ PolicyVersion ─┬─ PolicyVersionBusinessUnit · PolicyVersionRegion
              │                  │                 └─ RecordVersion ── WorkflowInstance ── ApprovalStep ── ApprovalDecision
              │                  └─ PolicyControl ── Control
              ├─ ApprovalDelegation ── ApprovalDecision (decided on the delegator's behalf)
              ├─ PolicyAcknowledgementCampaign (of a published PolicyVersion) ── PolicyAcknowledgement ── User
              ├─ Job (global) ── JobRun ── Notification ── NotificationDelivery
              ├─ UserNotificationPreference
              ├─ Comment (exclusive-arc subject: Risk, Exception, Asset, BusinessProcess or Assessment)
              ├─ Asset (owners, business unit, legal entity, region, provenance)
              ├─ BusinessProcess ── ProcessAsset ── Asset
              ├─ ExceptionCategory (tree) · ExceptionPolicyVersion
              ├─ Exception ─┬─ ExceptionRiskAssessment ── ExceptionImpactRating
              │             ├─ ExceptionScopeItem (── Asset?) · ExceptionControl ── Control · ExceptionDocument
              │             ├─ ExceptionRiskLink ── Risk
              │             ├─ ExceptionVersion ─┬─ ExceptionApprovalStep ── ExceptionApprovalDecision
              │             │                    └─ ExceptionAuthorizationPeriod ── ExceptionPeriodTermination
              │             ├─ ExceptionRenewal (version, period) · ExceptionReview
              │             └─ RiskAcceptanceRecord
              ├─ Risk ─┬─ RiskAssessment ─┬─ AssessmentImpactRating
              │        │                  ├─ AssessmentControl ── Control
              │        │                  └─ ApprovalRequest
              │        ├─ RiskControl ── Control
              │        ├─ RiskAsset ── Asset · RiskProcess ── BusinessProcess
              │        └─ RiskTreatment ── TreatmentDueDateChange
              ├─ Assessment (of a TemplateVersion and ScoringModelVersion) ─┬─ AssessmentReviewer · AssessmentAsset · AssessmentProcess · AssessmentFramework
              │                                                              ├─ AssessmentAssignment (section or question; delegated from another)
              │                                                              ├─ AssessmentResponse · AssessmentEvidenceRequest
              │                                                              └─ RecordVersion ── WorkflowInstance (review and approval)
              └─ AuditEvent
```

| Table | Purpose |
|---|---|
| `Organization` | tenant; `isDemo` marks removable demo data |
| `LegalEntity`, `Region`, `BusinessUnit` | organizational hierarchy used to classify and scope risks, exceptions and inventory records; a business unit may name its legal entity and region. Administered through `domains/organization/service.ts`; never deleted |
| `Asset` | an inventory record: number (`AST-YYYY-NNNN`), name, description, `kind`, `status` (active or retired, with who, when and why), crown-jewel flag, `dataClassification` (the data it holds; null is not recorded), `classification` (the record's own confidentiality), business and technical owner, business unit, legal entity, region, provenance (`sourceSystem`, `sourceRecordId`, `observedAt`, `retrievedAt`, `verificationStatus`, `confidence`), creator, `rowVersion`. Never deleted by the runtime role |
| `BusinessProcess` | a business process: number (`BPR-YYYY-NNNN`), name, description, status, stated `criticality`, stated recovery time and point objectives in minutes (`rtoMinutes`, `rpoMinutes`), crown-jewel flag, data classification, classification, owner, business unit, legal entity, region, provenance, creator, `rowVersion`. Never deleted by the runtime role |
| `ProcessAsset` | an asset a process depends on; who linked it and when. Unique per process and asset |
| `RiskAsset`, `RiskProcess` | an asset or process a risk affects; who linked it and when. Unique per risk and asset or process. Removed on unlink (the audit event on the risk keeps the history) |
| `User` | person; optional `entraObjectId` bound on first Entra sign-in |
| `RoleAssignment` | a role held by a user |
| `RiskCategory` | taxonomy of cyber risk categories |
| `IdCounter` | per-organization counters for human-readable identifiers |
| `ScoringModel`, `ScoringModelVersion` | methodology and its versions; `status` (`ChangeStatus`), proposer, approver and rejecter with times and decision rationale; one active version per model and one pending |
| `ScoringLevel` | likelihood and impact levels with definitions |
| `RatingBand` | score ranges for Low, Moderate, High, Critical |
| `AppetiteStatement` | appetite and tolerance maximum scores, enterprise-wide or per category, versioned; `status`, change summary, proposer, approver and rejecter with times and decision rationale |
| `Risk` | the risk record, parties, classification, lifecycle, and a snapshot of the current approved position |
| `RiskAssessment` | one assessment: inherent, residual and target inputs and scores, rationale, methodology version, status |
| `AssessmentImpactRating` | impact level per dimension and stage |
| `Control` | control library entry: name, objective, description, nature, automation, implementation status, owner, and (G9, all nullable) domain, category, control type, operator, business owner, key control, SOX relevance, operating and testing frequency, implementation description, maturity, evidence expected; `rowVersion` for concurrent edits |
| `ControlApplicability` | where a control applies: exactly one business unit, legal entity, region or asset per row; no rows means not recorded |
| `ControlCompensation` | control B relied on where control A is weak, with the rationale and who recorded it; directional, one row per pair |
| `Framework` | a framework, regulation, contractual or internal requirement set in one organization: key (unique, fixed), name, kind (fixed), publisher, description, creator |
| `FrameworkVersion` | one version of a framework: label, status (`ChangeStatus`: pending approval, active, superseded, rejected) with `isActive`, licence type, content scope, attribution, source name, address and version, publication date, import format (built-in, OSCAL, JSON, CSV), SHA-256 of the imported file, requirement count, licence attestation, importer, decider and rationale. Content and provenance fixed after import |
| `FrameworkRequirement` | one requirement of a version: identifier (unique per version; the import also refuses duplicates that differ only in case), title, text, parent in the same version, category, source reference, order. Append-only for the runtime role |
| `RequirementSuccession` | what became of a previous version's requirement in the next: unchanged, changed, replaced (one row per successor) or withdrawn (no successor). Append-only for the runtime role |
| `FrameworkApplicability` | the organization's decision on whether a framework applies (applicable, not applicable, under review), justification, scope, who and when, `rowVersion`. One per framework |
| `ControlRequirementMapping` | a library control mapped to a requirement: coverage, rationale, status (draft, in review, approved, retired), author, last editor, approver with the approved record version, retirement with reason, `rowVersion`. One open per control and requirement |
| `ObligationDetail` | the obligation a regulation's requirement places: regulator, jurisdiction, type, owner, note, creator, `rowVersion`. One per requirement |
| `ObligationDeadline` | a deadline of an obligation: label, kind (event driven, recurring, fixed date, retention), period and unit, trigger, recurrence in months, next due day, creator, retirement, `rowVersion` |
| `Finding` | a finding or control deficiency (`FND-YYYY-NNNN`): source, kind, severity (not a risk rating), status (open, in remediation, closed; since G16 also proposed, dismissed in triage and merged in triage), title, description, root cause, business impact, recommendation, identified and target dates, owner, classification, business unit, legal entity and region, closure (who, when, reason), creator, `rowVersion`; since G16, for a finding an assessment's rule proposed, the assessment, rule and question keys, the citation, the record versions it was generated from and last evaluated at, whether the rule still matches, the people excluded from triage, and the triage decision (who, when, reason, merge target) |
| `FindingLink` | a finding linked to one risk, control, exception or asset (exclusive arc), relation (related, or the risk proposed from it), rationale, who and when. One per finding and target |
| `RemediationAction` | an action (`RMD-YYYY-NNNN`) of exactly one finding or exception: title, description, owner, original and current due dates, status (planned, in progress, completed self-reported, validated, cancelled), start, completion (who, summary, evidence reference), validation (who, note), cancellation reason, estimated cost and estimated risk reduction (labelled estimates), creator, `rowVersion` |
| `RemediationDueDateChange` | one row per due-date change: previous and new date, reason, who, when. Append-only for the runtime role |
| `RemediationDependency` | an action that cannot be completed before another of the same organization, who and when. No cycles |
| `ControlTestPlan` | a control's test plan: frequency (schedulable only), procedure, population, sampling method and size, whether design and/or operation are tested, first due date, planned tester, active or retired with a reason. At most one active per control |
| `ControlTest` | a test (`TST-YYYY-NNNN`) of one control, optionally under its plan: period, procedure performed, population, sample size and selection, exceptions found, expected and actual results, design and operating conclusions, working papers reference, deficiency severity, root cause, impact and proposed classification, tester, status (draft, pending review, reviewed, cancelled), reviewer, review notes, return and cancellation reasons |
| `ControlTestResult` | the result of a reviewed test: design, operating and overall results, the roll-up rule version, period end, tester, reviewer, when, and the deficiency finding it created. Append-only for the runtime role |
| `ControlDeficiencyDetail` | the detail of a control deficiency finding: control, test, affected requirements and compensating controls (JSON snapshots), retest required and the test that satisfied it, proposed and final classification with who, when and the final rationale |
| `StatementOfApplicability` | a Statement of Applicability of one ISO/IEC 27001 framework version (one per version): title, scope, optional immutable licence attestation with who and when, status draft or in review, creator, `rowVersion` |
| `SoaEntry` | one entry: either a framework requirement or an organization control (exactly one), reference, order, applicability, the justification matching it, implementation status, owner, review date, description, removal with a reason (organization controls only), who created and last changed it, `rowVersion` |
| `SoaEntryRisk`, `SoaEntryEvidence` | a risk or evidence document linked to an entry, who linked it, and when and by whom it was removed. At most one active link per pair |
| `SoaPublication` | a published version: number (1, 2, 3…), the approved record version and its hash, who approved it and when. Append-only |
| `AssessmentTemplate` | a template (`TPL-YYYY-NNNN`): name, assessment type, description, status active or archived with reason, who and when, the starter it was added from, the version it was cloned from, creator, `rowVersion` |
| `TemplateVersion` | a numbered version of a template: status draft, in review, published or superseded; introduction, change summary, the version it was based on, the approved record version and its hash, who published it and when, `rowVersion`. Its sections, questions and rules are its content |
| `TemplateSection`, `Question` | sections (S1…) and questions (Q1…) of a version: order, title or prompt, guidance, type, options, mandatory, weight, the question followed up, the library item copied |
| `QuestionRule`, `ScoringRule` | a question's conditions (when it is asked, when it is required; JSON condition trees) and its scoring configuration |
| `FindingRule`, `QuestionControlMapping` | finding rules (F1…) on a question's answers with severity, title and recommendation; controls of the organization a question asks about |
| `QuestionLibraryItem` | a reusable question with options and scoring, copied into templates; retired with who, when and why |
| `Assessment` | an assessment (`ASM-YYYY-NNNN`, not a `RiskAssessment`): title, type, template version and scoring model version fixed at set-up, scope, business unit, legal entity, region, data classification, crown jewel, owner, lead assessor, creator, dates (start, due, reassessment), assumptions, executive summary, status; launch, submission, approval (record version, hash, approver, time, score and rule), remediation, closure and cancellation fields; the assessment it reassesses; `rowVersion`, `searchVector` |
| `AssessmentReviewer`, `AssessmentAsset`, `AssessmentProcess`, `AssessmentFramework` | the named reviewers, assessed assets and processes, and applicable frameworks of an assessment |
| `AssessmentAssignment` | a section or question assigned to one person: active, delegated or revoked, with who assigned, ended and why, and the assignment it was delegated from |
| `AssessmentResponse` | one answer per question (JSON value, null when cleared), note, who saved it and when, `rowVersion` |
| `AssessmentEvidenceRequest` | what evidence is needed, for which question, due when, raised by whom and when (with the submission a reviewer was reading, for "request more evidence"), and how it ended: provided with a response and optional evidence, or cancelled with a reason |
| `RiskControl` | current link between a risk and a control |
| `AssessmentControl` | the control as assessed in a specific assessment: design and operating effectiveness, evidence reference and optionally the library evidence item relied on (`evidenceId`); saved in place, so its id is stable while the assessment is a draft |
| `RiskTreatment` | treatment action, owner, original and current due date, status, who reported completion (summary, evidence reference), who validated it, cancellation reason, `rowVersion` |
| `TreatmentDueDateChange` | one row per due date change: previous date, new date, reason, who, when |
| `ImportBatch` | one accepted CSV import: `module` (`risks` or `assets`), file name, SHA-256 of the file, row count, who and when. Unique per organization and file hash |
| `PositionSnapshot` | one captured position: label (unique per organization), time, who, `metricsVersion` (identifies the metric definitions), `metrics` (key to value) and risk count. Append-only for the runtime role |
| `PositionSnapshotRisk` | one non-archived risk as it stood at capture: number, title, category name, lifecycle, residual score and rating, appetite status, treatment strategy. Unique per snapshot and risk number; append-only for the runtime role |
| `SavedView` | a user's private saved register view: `module` (the register: `risks`, `exceptions`, `assets` or `processes`), name (unique per user and register ignoring case), `query` (canonical register filters, sort and direction as strings, validated with that register's filters), `columns` (canonical column selection; empty for the default columns). Read and deleted only by its owner through the service; validated again on every read |
| `StoredFile`, `FileBlob`, `FileScanResult` | an uploaded file's metadata (SHA-256, size, sniffed type, sanitized name, backend, random key), its bytes (PostgreSQL backend) and scan results. Subject-agnostic and append-only for the runtime role |
| `Evidence`, `EvidenceVersion`, `EvidenceLink` | a titled evidence document with labels, legal hold and retention date; append-only versions holding exactly one of a file, a note or a link, with SHA-256 and classification; links to a subject (`subjectType` plus one nullable key per subject: `exceptionId`, `controlId`, `assessmentControlId`) with a role (the document purpose) and a required flag. Catalog on `Evidence`: `evidenceNumber` (`EVD-YYYY-NNNN`), evidence type, source system, collection method, collected time, owner, reporting period, `expiresOn` (last valid UTC day), and `reviewStatus` and `reviewedVersion` (null until reviewed; written only by triggers) |
| `EvidenceReview` | an append-only review of one evidence version: accepted or rejected, reviewer, the version's uploader (copied and checked), note (required on rejection) |
| `Comment` | append-only discussion with an exclusive-arc subject (`riskId`, `exceptionId`, `assetId` or `businessProcessId`) and an optional reference to the comment it corrects. Written and read through the record registry (`platform/comments/service.ts`) |
| `UserScopeAssignment` | one row per business unit, legal entity or region a user is limited to (exactly one set, checked); no rows means organization-wide. Replaced as a set by the scope service; a trigger refuses units or users from another organization and a check refuses a person setting their own scope |
| `ApprovalRequest` | request to approve an assessment and its decision |
| `ExceptionCategory` | exception taxonomy; `parentId` for subcategories; linked risk category (for appetite), review frequency, optional maximum duration, required fields and document kinds; retired, never deleted |
| `ExceptionPolicyVersion` | the exception governance policy (`policy` JSON validated by `exception/policy.ts`): durations by rating, approver roles, target days; `status` and one active per organization |
| `Exception` | the request: number (`EXC-YYYY-NNNNNN`), category, classification (default Confidential), requester and five owners, organization attributes, policy deviation, justification, scope flags, exit strategy, requested and approved dates, original and current expiration, `firstAuthorizedAt`, renewal count, `currentVersionId`, `approvedVersionId`, `policyVersionId`, wizard step, information request, next review date, `emergency`, suspension (when, by whom, reason), revocation (when, by whom, reason), closure request (when, by whom, summary, evidence, `statusBeforeClosure`) and validation (when, by whom, note), `rowVersion` |
| `ExceptionScopeItem` | an asset, application, service, identity or other item in scope (or explicitly excluded); free text, optionally pointing at an inventory asset (`assetId`) |
| `ExceptionRiskAssessment` | one per exception: scenario, inherent, current residual, projected residual and target inputs, scores and ratings, rationales, override rationale, confidence, appetite status and statement at submission, scoring model version, assessor |
| `ExceptionImpactRating` | impact level per dimension for the inherent position |
| `ExceptionControl` | a library control used as a compensating control: planned or in place, asserted design and operating effectiveness, evidence reference, mitigation rationale |
| `ExceptionDocument` | a supporting document reference: kind, title, URL or location, classification. No file |
| `ExceptionRiskLink` | exception to risk: relationship (created from, affects, introduces), rationale, who; reassessment flag with reason and time |
| `ExceptionVersion` | immutable submitted content (`content` JSON) and its SHA-256, version number, reason. Append-only for the runtime role |
| `ExceptionApprovalStep` | one routed step of a version: kind, sequence, eligible roles or named approver, status, target date, policy version |
| `ExceptionApprovalDecision` | the decision on a step: approve or reject, rationale, conditions, shortened expiry, the version hash approved, and the requester, submitter and assessor copied for the database check. Append-only for the runtime role |
| `ExceptionAuthorizationPeriod` | the dated authorization granted by a version. Append-only for the runtime role |
| `ExceptionPeriodTermination` | the early end of one period on revocation or closure: reason, date, who, note. At most one per period; append-only for the runtime role |
| `ExceptionRenewal` | one renewal request: sequence, status (draft, pending, approved, rejected, withdrawn, cancelled), justification, progress, previous expiry, who and when, the submitted version, the decision time and note, and the period it granted |
| `ExceptionReview` | one periodic review: who, when, outcome, notes, the date it was due and the next review date. Append-only for the runtime role |
| `RiskAcceptanceRecord` | formal acceptance of an exception's residual risk: who, under which authority, accepted score and rating, appetite status, scoring, exception and policy versions, conditions, validity. Append-only for the runtime role |
| `WorkflowDefinitionVersion` | an approval definition for one record type: version, status (pending approval, active, superseded, rejected), `isActive`, the JSON definition and its SHA-256, change summary, proposer, approver or rejecter and rationale. One active and one pending per organization and record type |
| `RecordVersion` | the immutable material content of a record as submitted (`content` JSON and its SHA-256), version number, reason (submission or resubmission), who; an exclusive arc to the subject (`policyVersionId`). Insert-only for the runtime role |
| `WorkflowInstance` | one approval run: the definition version and record version it was routed with, status (in progress, approved, returned, withdrawn), submitter, excluded party ids, completion time; subject arc `policyVersionId`, one run in progress per policy version |
| `ApprovalStep` | one routed step of a run: stage and key, labels, eligible roles, escalation roles, record version and hash, status (waiting, pending, approved, returned, invalidated), SLA due time, decision time |
| `ApprovalDecision` | the decision on a step: approve or return, rationale, the record version and hash decided, the decider, and the run's submitter and excluded parties copied for the database check. One per step and one per person per run; insert-only for the runtime role |
| `ApprovalDelegation` | a time-boxed delegation of policy approvals from one person to another, with reason and revocation. A decision taken under it names the delegator (`onBehalfOfId`) and the delegation |
| `PolicyDocument` | a governed document: number (`POL-YYYY-NNNN`), title, type, owner, classification, creator, `rowVersion` |
| `PolicyVersion` | one version of a document: number, status (draft, in review, approved, published, superseded), text, change summary, effective and review dates, approval authority (a role), audience, the approved record version, approval, publication and supersession times, creator and last editor, `rowVersion`. One open and one published per document |
| `PolicyVersionBusinessUnit`, `PolicyVersionRegion` | the business units and regions a version applies to; none means all. Fixed once the version leaves draft |
| `PolicyControl` | a library control that implements a document: who linked it and when |
| `PolicyAcknowledgementCampaign` | a request to acknowledge a published version: audience roles (none means everyone who can see it), due day, message, who launched and closed it and why, `rowVersion` |
| `PolicyAcknowledgement` | one person asked in a campaign: when asked and when acknowledged |
| `Job` | an installed scheduled job (`reminders`): label, description, enabled. Installed by migration |
| `JobRun` | one run of a job for one organization: status (running, succeeded, failed), start, finish, the as-of time, counts (`summary`), error, correlation id |
| `Notification` | an in-app reminder for one person: rule, dedupe key (unique per recipient), title and text (identifiers and dates only), link, subject, due day, the run that created it, read time |
| `NotificationDelivery` | an email or Teams copy of a notification: status, attempts, last attempt, error (HTTP status only) |
| `UserNotificationPreference` | a person's choice per rule: in-app, email, Teams |
| `AuditEvent` | append-only history; the actor is a person (`actorId`) or a named service (`actorType` `SYSTEM` or `INTEGRATION` with `serviceIdentity`) |

## Enumerations

`RoleKey` (22 roles), `LifecycleStatus` (11 states), `RiskAssessmentState`, `AssessmentStatus`,
`ApprovalStatus`, `ApprovalType`, `TreatmentStrategy`, `TreatmentStatus`, `AcceptanceStatus`,
`MonitoringStatus`, `AppetiteStatus`, `RiskRating`, `EffectivenessState`, `ControlNature`,
`ControlAutomation`, `ControlImplementationStatus`, `Confidence`, `ImpactDimension`,
`AssessmentStage`, `Classification`, `CategoryStatus`, `ScoringLevelKind`, `CounterKind`, `ChangeStatus` (DRAFT, PENDING_APPROVAL, ACTIVE, SUPERSEDED,
REJECTED; the current code does not use DRAFT). Exceptions add `ExceptionStatus` (15 states;
SUBMITTED is defined but not used as a resting state), `ExceptionRequestSource`,
`ExceptionScopeKind`, `ExceptionControlStatus`, `ExceptionApprovalStepKind`,
`ExceptionStepStatus`, `ExceptionDecision`, `ExceptionRiskRelationship`,
`ExceptionDocumentKind`, `FundingStatus`, `ExceptionRenewalStatus`, `ExceptionReviewOutcome`
and `ExceptionTerminationReason`. The evidence layer adds `EvidenceContentKind`,
`FileStorageBackend`, `FileScanStatus` and `EvidenceSubjectType` (`EXCEPTION`, `CONTROL`, `ASSESSMENT_CONTROL`); the library adds `EvidenceType`, `EvidenceCollectionMethod` and `EvidenceReviewStatus` (`ACCEPTED`, `REJECTED`). The inventory adds `AssetKind`,
`InventoryStatus`, `ProcessCriticality` and `VerificationStatus` (`VERIFIED`, `UNVERIFIED`,
`SIMULATED`, `AI_DRAFT`; the service refuses `AI_DRAFT` on inventory records). The workflow engine adds `WorkflowRecordType`,
`WorkflowInstanceStatus`, `ApprovalStepStatus` and `ApprovalDecisionKind`; the Policy Library adds
`PolicyDocumentType` and `PolicyVersionStatus`, the `CounterKind` value `POLICY` and the
`EvidenceSubjectType` value `POLICY_VERSION`. The scheduler adds `ActorType`, `JobRunStatus`,
`NotificationChannel` (`EMAIL`, `TEAMS`) and `NotificationDeliveryStatus`. The control library adds
`ControlDomain` (20 values, a project list), `ControlType`, `ControlFrequency`, `ControlMaturity`
and `ControlScopeType`. The framework library adds `FrameworkKind`, `FrameworkLicence`,
`FrameworkContentScope`, `FrameworkImportFormat`, `FrameworkApplicabilityStatus`,
`RequirementSuccessionRelation`, `MappingCoverage`, `MappingStatus`, `ObligationType`,
`DeadlineKind` and `DeadlinePeriodUnit`, and the `WorkflowRecordType` value `CONTROL_MAPPING`;
framework versions use `ChangeStatus` Findings and remediation add `FindingSource`, `FindingKind`,
`FindingSeverity`, `FindingStatus`, `FindingLinkTarget`, `FindingLinkRelation` and
`RemediationStatus`, the `CounterKind` values `FINDING` and `REMEDIATION` and the
`ExceptionRiskRelationship` value `PROPOSED` (a risk proposed from the exception, set only by the
service). Control testing adds `ControlTestStatus` (draft, pending review, reviewed, cancelled),
`DeficiencyClassification` (deficiency, significant deficiency, material weakness) and the
`CounterKind` value `CONTROL_TEST`. The Statement of Applicability adds `SoaStatus` (draft, in
review), `SoaApplicability` (applicable, not applicable), `SoaImplementationStatus` (not
implemented, planned, partially implemented, implemented) and the `WorkflowRecordType` value
`STATEMENT_OF_APPLICABILITY`.
Assessment templates add `AssessmentType` (twenty assessment types and other), `TemplateStatus`
(active, archived), `TemplateVersionStatus` (draft, in review, published, superseded),
`QuestionType` (nine question types), `QuestionRuleKind` (show when, require when), the
`CounterKind` value `TEMPLATE` and the `WorkflowRecordType` value `TEMPLATE_VERSION`.
Assessments add `AssessmentRecordStatus` (draft, assigned, in progress, submitted, under review,
approved, remediation required, closed, cancelled; reassessment due is derived, not stored),
`AssessmentAssignmentStatus` (active, delegated, revoked), `AssessmentEvidenceRequestStatus`
(open, provided, cancelled) and the value `ASSESSMENT` of `CounterKind`, `WorkflowRecordType` and
`EvidenceSubjectType`.

`AcceptanceStatus` and `MonitoringStatus` are set on approval (an Accept strategy marks the risk
as requiring formal acceptance) but have no workflow of their own yet; formal acceptance
records arrive in Phase 2.

## Rules enforced by the database

| Rule | Mechanism |
|---|---|
| Audit events cannot be updated or deleted | row trigger `audit_event_no_update_delete` |
| Audit events cannot be truncated | statement trigger `audit_event_no_truncate` |
| Runtime role cannot UPDATE, DELETE or TRUNCATE audit events | privileges revoked from `crip_app` |
| Stored files, their bytes, scan results, evidence versions, evidence reviews and comments cannot be updated, deleted or truncated | privileges revoked from `crip_app`; checked at start-up (`APPEND_ONLY_TABLES`) |
| Evidence, evidence links, assets and business processes cannot be deleted or truncated | privileges revoked from `crip_app` (`NO_DELETE_TABLES`) |
| A stored file has a 64-hex SHA-256 and a positive size within 10 MiB; its blob has the same size; a clean scan names its engine | checks `StoredFile_size_and_hash`, `FileBlob_size`, `FileScanResult_clean_names_engine` |
| An evidence version has exactly one of a stored file, a note or a link; versions after the first have a change note | checks `EvidenceVersion_exactly_one_content`, `EvidenceVersion_change_note_required` |
| An evidence version's classification cannot fall below the previous version's | trigger `evidence_version_classification` |
| An evidence link names the subject its `subjectType` says, and exactly that one; evidence and links keep the evidence's organization | check `EvidenceLink_subject_matches_type`, triggers `evidence_integrity`, `evidence_link_integrity` |
| An evidence document has a number in its published form, unique in its organization, that never changes; its owner is in its organization; a reporting period ends on or after it starts; a source system is not blank | checks `Evidence_number_format`, `Evidence_reporting_period_valid`, `Evidence_source_system_not_blank`, unique index `Evidence_organizationId_evidenceNumber_key`, trigger `evidence_catalog_integrity` |
| The review state on a document is either empty or names a status and version, starts empty, is written only by recording a review and is cleared by a new version | check `Evidence_review_state_consistent`, triggers `evidence_catalog_integrity`, `evidence_review_applied`, `evidence_version_resets_review` |
| A review names the latest version of its document, records that version's uploader, is by a different person in the same organization, and explains a rejection | checks `EvidenceReview_reviewer_not_uploader`, `EvidenceReview_rejection_explained`, `EvidenceReview_note_length`, trigger `evidence_review_integrity` |
| A document is linked at most once to each control and each assessed control; link subjects and an assessed control's library item are in the evidence's organization | unique indexes `EvidenceLink_evidenceId_controlId_key`, `EvidenceLink_evidenceId_assessmentControlId_key`, triggers `evidence_link_same_organization`, `assessment_control_evidence_same_organization` |
| A legal hold has a reason; a superseded document records who and why | checks `Evidence_legal_hold_reason`, `Evidence_supersession_recorded` |
| A comment has exactly one subject (a risk, an exception, an asset or a business process) and may only correct a comment on the same subject | check `Comment_exactly_one_subject`, trigger `comment_corrects_same_subject` |
| A comment's risk, exception, asset or business process is in the comment's organization | trigger `comment_subject_same_organization` |
| An asset or process has a real name and a number in its published form | checks `Asset_name_not_blank`, `Asset_number_format`, `BusinessProcess_name_not_blank`, `BusinessProcess_number_format` |
| A retired asset or process records when, by whom and why; an active one records none of it | checks `Asset_retirement_recorded`, `BusinessProcess_retirement_recorded` |
| Provenance is all or nothing: a source system and a verification status together, or no provenance fields | checks `Asset_provenance_complete`, `BusinessProcess_provenance_complete` |
| Stated recovery objectives are not negative | check `BusinessProcess_recovery_objectives_valid` |
| An asset's or process's owners, creator, business unit, legal entity and region are in its organization; `SIMULATED` provenance only in a demonstration organization | triggers `asset_integrity`, `business_process_integrity` |
| Both ends of a risk to asset, risk to process and process to asset link are in the link's organization | triggers `risk_asset_same_organization`, `risk_process_same_organization`, `process_asset_same_organization` |
| An exception scope item points only at an asset of the exception's organization | trigger `exception_scope_asset_same_organization` |
| Asset and process numbers are unique per organization; a link exists once | unique indexes `Asset_organizationId_assetNumber_key`, `BusinessProcess_organizationId_processNumber_key`, `RiskAsset_riskId_assetId_key`, `RiskProcess_riskId_processId_key`, `ProcessAsset_processId_assetId_key` |
| An import batch names its register as a lower-case key | check `ImportBatch_module_format` |
| A risk outside Draft has an owner | check `Risk_active_requires_owner` |
| An approved or superseded assessment has a rationale | check `RiskAssessment_approved_requires_rationale` |
| The approver is not the assessor or the submitter | check `RiskAssessment_approved_segregation_of_duties` |
| A decided approval names a decider who is not the requester | check `ApprovalRequest_decision_integrity` |
| A treatment reported complete or validated records who, when, a summary and evidence | check `RiskTreatment_completion_recorded` |
| A validated treatment was validated by someone other than its owner and its completer | check `RiskTreatment_validation_segregation_of_duties` |
| A cancelled treatment has a reason | check `RiskTreatment_cancellation_requires_reason` |
| A due date change is a real change with a reason | check `TreatmentDueDateChange_real_change_with_reason` |
| Runtime role cannot UPDATE, DELETE or TRUNCATE due date changes | privileges revoked from `crip_app` (no trigger; the owner role can) |
| One import per file per organization | unique index on `ImportBatch (organizationId, fileSha256)` |
| One pending approval per assessment | partial unique index |
| One active scoring version per model | partial unique index |
| One pending scoring version per model | partial unique index `ScoringModelVersion_one_pending_per_model` |
| One active appetite statement per scope (enterprise, or each category) | partial unique index `AppetiteStatement_one_active_per_scope` |
| One pending appetite statement per scope | partial unique index `AppetiteStatement_one_pending_per_scope` |
| A version or statement is in force exactly when its status is ACTIVE | checks `ScoringModelVersion_active_matches_status`, `AppetiteStatement_active_matches_status` |
| An activated change, when proposed by a person, was approved by someone else | checks `ScoringModelVersion_approval_segregation_of_duties`, `AppetiteStatement_approval_segregation_of_duties` |
| A rejected change records who rejected it, when, and that it was not the proposer | checks `ScoringModelVersion_rejection_recorded`, `AppetiteStatement_rejection_recorded` |
| One open (draft or submitted) assessment per risk | partial unique index |
| A saved view has a real name (1 to 80 characters after trimming) and an object as its query | checks `SavedView_name_not_blank`, `SavedView_query_is_object` |
| A user's saved view names are unique per register ignoring case | unique index `SavedView_userId_module_lower_name_key` on `(userId, module, lower(name))` (replaced `SavedView_userId_lower_name_key` in G2) |
| A saved view's register is a lower-case key; its columns are a list of at most 40 non-null keys | checks `SavedView_module_format`, `SavedView_columns_valid` |
| An authorized exception (approved and later states) carries its approved version, approval time, effective date, original and current expiration and first authorization time | check `Exception_authorized_requires_dates` |
| Exception expiry is not before its effective date (requested and approved) | check `Exception_expiry_after_effective` |
| Without a renewal, the current expiration is not later than the original | check `Exception_original_expiry_preserved` |
| A submitted exception names its exception owner, risk owner, submitter and current version | check `Exception_submitted_requires_owners` |
| Original expiration, first authorization time and exception number never change once set | trigger `exception_original_dates_immutable` |
| Nobody decides a step of an exception they requested, submitted or assessed | check `ExceptionApprovalDecision_segregation_of_duties` |
| One decision per person per exception version | unique index `ExceptionApprovalDecision_one_per_person_per_version` |
| A decision has a rationale of at least 10 characters | check `ExceptionApprovalDecision_rationale_required` |
| A step has a named approver or eligible roles; one step of each kind per version | check `ExceptionApprovalStep_has_approver`; unique index |
| A version hash is a SHA-256 hex digest | check `ExceptionVersion_sha256_format` |
| Authorization periods and acceptance records have valid ranges | checks `ExceptionAuthorizationPeriod_range`, `RiskAcceptanceRecord_validity_range` |
| One active exception policy per organization | check `ExceptionPolicyVersion_active_matches_status`; partial unique index `ExceptionPolicyVersion_one_active_per_org` |
| Runtime role cannot UPDATE, DELETE or TRUNCATE exception versions, decisions, authorization periods or acceptance records | privileges revoked from `crip_app` (no trigger; the owner role can) |
| A suspended or revoked exception records when, by whom and a reason of at least 10 characters | checks `Exception_suspension_recorded`, `Exception_revocation_recorded` |
| An exception awaiting closure validation or closed records the closure request, its summary, evidence and previous status | check `Exception_closure_request_recorded` |
| A closed exception was validated by someone other than the closure requester, the requester and the exception owner | check `Exception_closure_validation_segregation_of_duties` |
| An emergency exception is never renewed and lasts at most seven days | checks `Exception_emergency_not_renewed`, `Exception_emergency_duration` |
| The renewal count never goes down; the emergency flag never changes once authorized | trigger `exception_original_dates_immutable` (extended) |
| A renewal has a justification and progress summary of at least 20 characters; a submitted renewal names its version; a decided one its time, and an approved one its period | checks `ExceptionRenewal_text_required`, `ExceptionRenewal_submission_recorded`, `ExceptionRenewal_decision_recorded` |
| One open (draft or pending) renewal per exception; one termination per period | partial unique index `ExceptionRenewal_one_open_per_exception`; unique index `ExceptionPeriodTermination_periodId_key` |
| Terminations and reviews have a note of at least 10 characters; a reassessment flag has a reason and time | checks `ExceptionPeriodTermination_note_required`, `ExceptionReview_notes_required`, `ExceptionRiskLink_reassessment_recorded` |
| Runtime role cannot UPDATE, DELETE or TRUNCATE period terminations or reviews | privileges revoked from `crip_app` (no trigger; the owner role can) |
| Record versions and approval decisions cannot be updated, deleted or truncated; definitions, runs, steps, delegations, policy documents and policy versions cannot be deleted or truncated | privileges revoked from `crip_app`; checked at start-up |
| A definition's decider is not its proposer; a decision records who and when; active matches status; one active and one pending per record type; the stored definition and its hash do not change after proposal | checks `WorkflowDefinitionVersion_decider_not_proposer`, `_decision_recorded`, `_active_matches_status`, partial unique indexes `_one_active`, `_one_pending`, trigger `workflow_definition_integrity` |
| A run excludes its submitter; its completion matches its status; its subject is the one its type names, in its organization, with only allowed status changes | checks `WorkflowInstance_submitter_excluded`, `WorkflowInstance_completion_matches_status`, `WorkflowInstance_subject_matches_type`, triggers `workflow_instance_integrity`, `workflow_instance_policy_version` |
| A step has an approver role, a valid SLA, times that match its status and only allowed status changes; it moves to approved or returned only with a decision | checks `ApprovalStep_has_approver`, `ApprovalStep_sla_valid`, `ApprovalStep_times_match_status`, trigger `approval_step_integrity` |
| A decision is by someone other than the submitter and the excluded parties, for a pending step of a run in progress, on the step's record version and hash, by an active member holding an eligible role; one per step and one per person per run | check `ApprovalDecision_segregation_of_duties`, trigger `approval_decision_integrity`, unique indexes `ApprovalDecision_stepId_key`, `ApprovalDecision_instanceId_decidedById_key` |
| A policy number has its published form; a version's review date is after its effective date; text is bounded; approval, publication and supersession are recorded with their status; one open and one published version per document; only allowed status changes; content cannot change once approved; applicability rows change only while the version is a draft | checks `PolicyDocument_number_format`, `PolicyVersion_review_after_effective`, `PolicyVersion_text_bounded`, `PolicyVersion_lifecycle_recorded`, partial unique indexes `PolicyVersion_one_open_per_document`, `PolicyVersion_one_published_per_document`, triggers `policy_version_integrity`, `policy_version_business_unit_integrity`, `policy_version_region_integrity` |
| An exception names only a published policy version of its organization; policy controls, record versions and evidence links stay in their organization | triggers `exception_deviated_policy_version`, `policy_control_same_organization`, `record_version_same_organization`, `evidence_link_same_organization` |
| Evidence is attached to a policy version only before it is approved | trigger `evidence_link_same_organization` |
| A person's audit event names no service; a service's names no person and has a short identity | check `AuditEvent_actor_consistent` |
| A job run gets an outcome once, from running, with its finish time (and an error when failed) | check `JobRun_outcome_recorded`, trigger `job_run_integrity` |
| A notification has a title, text, a relative link and a dedupe key; it stays in its recipient's organization; only its read time can be set, once; one per recipient and dedupe key | check `Notification_content_valid`, trigger `notification_integrity`, unique index `Notification_recipientId_dedupeKey_key` |
| A delivery records its outcome and stays with its notification's organization; one per notification and channel | check `NotificationDelivery_outcome_recorded`, trigger `notification_delivery_same_organization`, unique index `NotificationDelivery_notificationId_channel_key` |
| A preference names a rule key in the expected form, for a person of its organization | check `UserNotificationPreference_rule_format`, trigger `user_notification_preference_same_organization` |
| A campaign is launched only on a published version, open, and afterwards can only be closed, once, with a reason; an acknowledgement is created unacknowledged while its campaign is open, and set once while it is open; one per person per campaign | check `PolicyAcknowledgementCampaign_closure_recorded`, triggers `policy_acknowledgement_campaign_integrity`, `policy_acknowledgement_integrity`, unique index `PolicyAcknowledgement_campaignId_userId_key` |
| A decision under a delegation names both the delegator and the delegation; the delegator is not the decider, the submitter or an excluded party; the delegator holds an eligible role, the delegation is in force at the decision time and names the decider; nobody's authority decides two steps of a run | check `ApprovalDecision_delegation_segregation_of_duties`, unique index `ApprovalDecision_one_per_authority_per_run`, trigger `approval_decision_integrity` |
| The runtime role cannot add, change or delete jobs, or delete job runs, notifications, deliveries, preferences, campaigns or acknowledgements | privileges revoked from `crip_app`; checked at start-up |
| Search vectors are derived from the record's own text and cannot be written by the application | `searchVector` columns `GENERATED ALWAYS ... STORED` |
| A control's code, organization and creation time do not change, nor its creator once set; every person named on it is in its organization | trigger `control_integrity` |
| An applicability row names exactly the target its type says, in the control's organization, once per control | check `ControlApplicability_target_matches_type`, trigger `control_applicability_same_organization`, unique indexes `ControlApplicability_controlId_<target>_key` |
| A control does not compensate for itself; a compensation has a rationale of 10 to 1,000 characters, stays in its organization and is recorded once per pair | checks `ControlCompensation_not_self`, `ControlCompensation_rationale_valid`, trigger `control_compensation_same_organization`, unique index `ControlCompensation_controlId_compensatingControlId_key` |
| A framework keeps its organization, key, kind and creator; its key has the published form | trigger `framework_integrity`, check `Framework_key_format`, unique index on organization and key |
| A version is imported awaiting activation, keeps its content, licence and provenance, moves only pending to active or rejected and active to superseded, keeps its decision, and is decided by someone other than its importer; one active version per framework | trigger `framework_version_integrity`, checks `FrameworkVersion_status_valid`, `FrameworkVersion_sha256_format`, `FrameworkVersion_decider_not_importer`, `FrameworkVersion_decision_matches_status`, unique index `FrameworkVersion_one_active_per_framework` |
| Identifiers-only content holds identifiers only; open content has an attribution; customer-licensed content has an attestation | check `FrameworkVersion_licence_content`; trigger `framework_requirement_integrity` refuses titles or text beyond the version's content scope |
| Requirements are added only to a version awaiting activation, under a parent of the same version, and never change; successions lead to another version of the same framework and never change; one withdrawal per requirement | triggers `framework_requirement_integrity`, `requirement_succession_integrity`, checks `FrameworkRequirement_identifier_valid`, `RequirementSuccession_target_matches_relation`, unique index `RequirementSuccession_one_withdrawal`; UPDATE, DELETE and TRUNCATE revoked from `crip_app` |
| An applicability decision has a justification of 10 to 4,000 characters, about a framework of its organization, by a person of it | check `FrameworkApplicability_justification_valid`, trigger `framework_applicability_integrity` |
| A mapping starts as a draft, to a requirement of an active version, keeps its control, requirement and author, changes coverage and rationale only as a draft, follows the allowed status changes, goes to review only with a run in progress and is approved only by an approved run on the record version it names; it is submitted and approved only with a judged coverage and a rationale; its approver is neither its author nor its last editor; one open mapping per control and requirement | trigger `control_mapping_integrity`, checks `ControlRequirementMapping_rationale_valid`, `ControlRequirementMapping_submitted_complete`, `ControlRequirementMapping_approval_matches_status`, `ControlRequirementMapping_retirement_matches_status`, `ControlRequirementMapping_approver_independent`, unique index `ControlRequirementMapping_one_open_per_pair` |
| Record versions and runs point at exactly the subject their type names; one run in progress per mapping; a mapping's run is for the mapping its record version snapshots and starts from draft | checks `RecordVersion_subject_matches_type`, `WorkflowInstance_subject_matches_type`, unique index `WorkflowInstance_one_in_progress_per_mapping`, triggers `record_version_same_organization`, `workflow_instance_control_mapping` |
| Obligations are on requirements of regulations, in their organization; a deadline has exactly the fields its kind needs and cannot change once retired | triggers `obligation_detail_integrity`, `obligation_deadline_integrity`, checks `ObligationDetail_text_valid`, `ObligationDeadline_shape` |
| Frameworks, versions, applicability, mappings, obligations and deadlines cannot be deleted or truncated by the runtime role | privileges revoked from `crip_app`; checked at start-up (`NO_DELETE_TABLES`) |
| A finding has a valid number, title and description, a target date not before it was identified, and a closure exactly when closed; it keeps its organization, number and creator, and every person on it is of its organization | checks `Finding_number_format`, `Finding_text_valid`, `Finding_target_not_before_identified`, `Finding_closure_matches_status`, trigger `finding_integrity` |
| A finding link names exactly the target its type says, of the finding's organization; a proposed-risk link is to a risk, one per risk, and cannot be removed; links do not change | checks `FindingLink_target_matches_type`, `FindingLink_proposal_is_risk`, unique index `FindingLink_one_proposal_per_risk` and one per finding and target, trigger `finding_link_integrity`; UPDATE and TRUNCATE revoked from `crip_app` |
| An action has one parent, a valid number and title, non-negative estimates, a completion record when reported complete, a validation by neither its owner nor the person who reported completion, and a reason when cancelled; it keeps its parent, organization, number, creator and original due date, follows the allowed status changes, and its current due date changes only with a matching change row | checks `RemediationAction_number_format`, `RemediationAction_one_parent`, `RemediationAction_title_valid`, `RemediationAction_estimates_valid`, `RemediationAction_completion_recorded`, `RemediationAction_validation_segregation_of_duties`, `RemediationAction_cancellation_requires_reason`, trigger `remediation_action_integrity` |
| A due-date change is a real change with a reason, from the action's current date, and never changes | check `RemediationDueDateChange_real_change_with_reason`, trigger `remediation_due_date_change_integrity`; UPDATE, DELETE and TRUNCATE revoked from `crip_app` |
| A dependency joins two different actions of one organization, once, and never closes a cycle | check `RemediationDependency_not_self`, unique index on the pair, trigger `remediation_dependency_integrity` (recursive check); UPDATE and TRUNCATE revoked from `crip_app` |
| Findings and remediation actions cannot be deleted or truncated by the runtime role | privileges revoked from `crip_app`; checked at start-up (`NO_DELETE_TABLES`, `APPEND_ONLY_TABLES` for due-date changes) |
| A test plan tests design or operation, has a schedulable frequency and valid text, is retired exactly with a reason, and is the only active plan of its control; it keeps its control and organization, and its people are of its organization | checks `ControlTestPlan_tests_an_aspect`, `ControlTestPlan_frequency_schedulable`, `ControlTestPlan_text_valid`, `ControlTestPlan_retirement_matches_status`, partial unique index `ControlTestPlan_one_active_per_control`, trigger `control_test_plan_integrity` |
| A test has a valid number and period, a valid sample, conclusions from the allowed values, a complete record when submitted, a documented deficiency when failing, a reviewer who is neither the tester nor (trigger) the control's operator, a review exactly when reviewed and a reason when cancelled; it starts as a draft by someone who does not operate the control, keeps its number, control and tester, moves only draft to pending review or cancelled and pending review to draft or reviewed, is not edited while pending review, and is frozen once reviewed or cancelled | checks `ControlTest_number_format`, `ControlTest_period_valid`, `ControlTest_sample_valid`, `ControlTest_conclusions_valid`, `ControlTest_submission_complete`, `ControlTest_deficiency_documented`, `ControlTest_reviewer_independent`, `ControlTest_review_matches_status`, `ControlTest_cancellation_requires_reason`, trigger `control_test_integrity` |
| A result is written once, for a reviewed test, matching its conclusions, tester and reviewer, with a reviewer other than the tester; the runtime role cannot change or delete it | check `ControlTestResult_reviewer_independent`, trigger `control_test_result_integrity`, privileges revoked (`APPEND_ONLY_TABLES`) |
| A deficiency detail belongs to a finding of kind control deficiency, starts unclassified with no retest, keeps its snapshots and its final classification, is finalized with a rationale by someone other than the tester, and a satisfied retest stays satisfied | checks `ControlDeficiencyDetail_final_complete`, `ControlDeficiencyDetail_proposal_complete`, `ControlDeficiencyDetail_retest_matches`, `ControlDeficiencyDetail_snapshots_are_arrays`, trigger `control_deficiency_integrity` |
| A deficiency finding keeps its kind, source and reference and its link to the deficient control; an exception control's failed test is a reviewed test of that control | triggers `finding_deficiency_kept`, `finding_link_deficiency_control`, `exception_control_failed_test` |
| Test plans, tests and deficiency details cannot be deleted or truncated by the runtime role | privileges revoked from `crip_app`; checked at start-up (`NO_DELETE_TABLES`) |
| A statement is of a framework version and creator of its organization, starts as a draft, keeps its organization, version, creator and creation time, is in review only with a run in progress, cannot be edited in review, and its licence attestation is complete, of valid length, by a person of its organization and never changed or removed | checks `StatementOfApplicability_text_valid`, `StatementOfApplicability_attestation_valid`, unique index `StatementOfApplicability_organizationId_frameworkVersionId_key`, trigger `soa_integrity` |
| An entry is either a requirement of the statement's framework version or a control of its organization, keeps its statement, source, reference and creator, has the justification its decision needs and no other, is removed only as an organization control with a reason and then never changes, cannot change while the statement is in review, and names people of its organization | checks `SoaEntry_one_source`, `SoaEntry_text_valid`, `SoaEntry_justification_matches_decision`, `SoaEntry_removal_valid`, unique index `SoaEntry_soaId_requirementId_key`, partial unique index `SoaEntry_one_active_per_control`, trigger `soa_entry_integrity` |
| A risk or evidence link joins an active entry to a record of the same organization, once while active, keeps its ends, is removed once with who removed it, and cannot change while the statement is in review | checks `SoaEntryRisk_removal_valid`, `SoaEntryEvidence_removal_valid`, partial unique indexes `SoaEntryRisk_one_active`, `SoaEntryEvidence_one_active`, triggers `soa_entry_risk_integrity`, `soa_entry_evidence_integrity` |
| A published version is the next number, points at a record version of the same statement with the same hash whose run for the statement was approved, is published by a person of its organization, and never changes | check `SoaPublication_version_positive`, unique indexes `SoaPublication_soaId_version_key`, `SoaPublication_recordVersionId_key`, `RecordVersion_soaId_version_key`, trigger `soa_publication_integrity`; UPDATE, DELETE and TRUNCATE revoked from `crip_app` (`APPEND_ONLY_TABLES`) |
| A statement has at most one run in progress; a run starts on a draft statement with a record version of that statement and keeps its statement | partial unique index `WorkflowInstance_one_in_progress_per_soa`, trigger `workflow_instance_soa`, checks `RecordVersion_subject_matches_type`, `WorkflowInstance_subject_matches_type` |
| A template is created active by a person of its organization, keeps its number, creator and origin, is cloned only from a published version of its organization, and is archived once, never while a version is in review | trigger `template_integrity` |
| A version is created as a draft of an active template, keeps its template, number, origin and creator, is edited only as a draft, moves only draft → in review → draft or published → superseded, goes into review only with a run in progress, and is published only from review as an approved record version of itself with its hash, which then never changes | trigger `template_version_integrity`, `workflow_instance_template_version` |
| Sections, questions, conditions, scoring rules, finding rules and control mappings change only while their version is a draft of an active template, stay in their version, refer only to questions of that version, and map only controls and library questions of the same organization | function `template_content_draft_only` in the triggers `template_section_content`, `question_content`, `question_rule_content`, `scoring_rule_content`, `finding_rule_content` and `question_control_mapping_content`; checks `AssessmentTemplate_archive_valid`, `TemplateVersion_publication_valid` |
| One open (draft or in review) and one published version per template; one run in progress per version | partial unique indexes `TemplateVersion_one_open_per_template`, `TemplateVersion_one_published_per_template`, `WorkflowInstance_one_in_progress_per_template_version` |
| A library question is created in use by a person of its organization, keeps its organization and creator, and never changes once retired | trigger `question_library_item_integrity` |
| Templates, versions and library questions cannot be deleted or truncated by the runtime role, and template content cannot be truncated | privileges revoked from `crip_app`; checked at start-up |
| Statements, entries and their links cannot be deleted or truncated by the runtime role | privileges revoked from `crip_app`; checked at start-up (`NO_DELETE_TABLES`) |
| An assessment is created as a draft on a published template version and scoring model version of its organization, keeps its organization, number, versions, type, origin and creator, moves only along the lifecycle, changes scope, people and dates only before submission, records launch, approval and outcome consistently, and once approved keeps its approved record version, hash and score | checks `Assessment_text_valid`, `Assessment_launch_valid`, `Assessment_approval_valid`, `Assessment_outcome_valid`, trigger `assessment_integrity` |
| Reviewers, assets, processes and frameworks are of the assessment's organization and change only before submission; a reviewer is never the lead assessor | triggers `assessment_reviewer_link`, `assessment_asset_link`, `assessment_process_link`, `assessment_framework_link` |
| An assignment is of a section or question of the assessment's template version, to a person of its organization, made before submission, and ends once; one active assignment per section and per question | check `AssessmentAssignment_valid`, partial unique indexes `AssessmentAssignment_one_active_per_section`, `AssessmentAssignment_one_active_per_question`, trigger `assessment_assignment_integrity` |
| An answer is of a question of the template version, saved only while the assessment is assigned or in progress, keeps its question and moves one row version per save | check `AssessmentResponse_valid`, unique index `AssessmentResponse_assessmentId_questionKey_key`, trigger `assessment_response_integrity` |
| An evidence request is on a question of the template version, raised while the assessment is open or in review, and ends once, provided only while the assessment is open again | check `AssessmentEvidenceRequest_valid`, trigger `assessment_evidence_request_integrity` |
| An assessment has at most one run in progress and one reassessment that is not cancelled; its run is for the assessment its record version snapshots | partial unique indexes `WorkflowInstance_one_in_progress_per_assessment`, `Assessment_one_reassessment`, trigger `workflow_instance_assessment`, checks `RecordVersion_subject_matches_type`, `WorkflowInstance_subject_matches_type` |
| Assessments, assignments, answers and evidence requests cannot be deleted or truncated by the runtime role; the reviewer, asset, process and framework links cannot be truncated | privileges revoked from `crip_app`; checked at start-up |
| A finding an assessment's rule proposed is of the assessment's organization, starts proposed, keeps what generated it (assessment, rule, question, citation, generated-from version), is one per assessment and rule, and leaves proposed only for open, dismissed or merged; dismissed and merged are final and carry a reason; a merge target is another open or in-remediation finding of the organization; the triager is never one of the excluded people; a finding recorded by hand carries none of this and starts open | partial unique index `Finding_one_per_assessment_rule`, checks `Finding_generation_complete`, `Finding_triage_matches_status`, `Finding_triager_not_excluded`, trigger `finding_integrity` |
| A proposed, dismissed or merged finding takes no remediation action; a dismissed or merged finding takes no link; a risk is proposed only from an accepted finding | triggers `remediation_finding_triaged`, `finding_link_triaged` |
| Band ranges valid; tolerance not below appetite; levels positive; counters non-negative | check constraints |

Limitation: the table owner or a superuser can disable triggers. Audit history is
tamper-resistant against the application role, not tamper-proof. The demo removal script uses
exactly this to delete a demo organization's audit events, inside a transaction.

## Roles

| Role | Used by | Privileges |
|---|---|---|
| `crip_migrator` | migrations, seed bootstrap of roles, demo removal | owns the schema |
| `crip_app` | the running application and tests | SELECT, INSERT, UPDATE, DELETE on tables except no UPDATE, DELETE, TRUNCATE on `AuditEvent` |

## Databases

| Database | Use |
|---|---|
| `cyber_risk` | development |
| `cyber_risk_test` | integration and end-to-end tests |

## Conventions

- Identifiers are opaque strings; human-readable numbers such as `CYB-2026-0001` are separate
  unique columns.
- Editable records carry `rowVersion` for optimistic concurrency.
- Risks are archived or closed, not deleted. Assessments are superseded, not overwritten.
- Calendar dates are stored and compared in UTC.
- `searchVector` columns are generated by the database. Prisma declares them as
  `Unsupported("tsvector")` with a `dbgenerated` default that repeats the generation expression only
  so schema diffs stay clean; the application never selects or writes them except in the search
  query's `WHERE` and `ORDER BY`.
