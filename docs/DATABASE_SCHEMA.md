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

## Entities

```
Organization ─┬─ LegalEntity
              ├─ Region
              ├─ BusinessUnit
              ├─ User ── RoleAssignment
              ├─ RiskCategory
              ├─ IdCounter
              ├─ ScoringModel ── ScoringModelVersion ─┬─ ScoringLevel
              │                                       └─ RatingBand
              ├─ AppetiteStatement
              ├─ Control
              ├─ SavedView (one user's private views)
              ├─ Risk ─┬─ RiskAssessment ─┬─ AssessmentImpactRating
              │        │                  ├─ AssessmentControl ── Control
              │        │                  └─ ApprovalRequest
              │        ├─ RiskControl ── Control
              │        └─ RiskTreatment ── TreatmentDueDateChange
              └─ AuditEvent
```

| Table | Purpose |
|---|---|
| `Organization` | tenant; `isDemo` marks removable demo data |
| `LegalEntity`, `Region`, `BusinessUnit` | organizational hierarchy used to classify risks |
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
| `Control` | controls library entry |
| `RiskControl` | current link between a risk and a control |
| `AssessmentControl` | the control as assessed in a specific assessment: design and operating effectiveness, evidence reference |
| `RiskTreatment` | treatment action, owner, original and current due date, status, who reported completion (summary, evidence reference), who validated it, cancellation reason, `rowVersion` |
| `TreatmentDueDateChange` | one row per due date change: previous date, new date, reason, who, when |
| `ImportBatch` | one accepted CSV import: file name, SHA-256 of the file, row count, who and when. Unique per organization and file hash |
| `PositionSnapshot` | one captured position: label (unique per organization), time, who, `metricsVersion` (identifies the metric definitions), `metrics` (key to value) and risk count. Append-only for the runtime role |
| `PositionSnapshotRisk` | one non-archived risk as it stood at capture: number, title, category name, lifecycle, residual score and rating, appetite status, treatment strategy. Unique per snapshot and risk number; append-only for the runtime role |
| `SavedView` | a user's private saved register view: name (unique per user ignoring case), `query` (canonical register filters, sort and direction as strings). Read and deleted only by its owner through the service |
| `ApprovalRequest` | request to approve an assessment and its decision |
| `AuditEvent` | append-only history |

## Enumerations

`RoleKey` (16 roles), `LifecycleStatus` (11 states), `RiskAssessmentState`, `AssessmentStatus`,
`ApprovalStatus`, `ApprovalType`, `TreatmentStrategy`, `TreatmentStatus`, `AcceptanceStatus`,
`MonitoringStatus`, `AppetiteStatus`, `RiskRating`, `EffectivenessState`, `ControlNature`,
`ControlAutomation`, `ControlImplementationStatus`, `Confidence`, `ImpactDimension`,
`AssessmentStage`, `Classification`, `CategoryStatus`, `ScoringLevelKind`, `CounterKind`, `ChangeStatus` (DRAFT, PENDING_APPROVAL, ACTIVE, SUPERSEDED,
REJECTED; the current code does not use DRAFT).

`AcceptanceStatus` and `MonitoringStatus` are set on approval (an Accept strategy marks the risk
as requiring formal acceptance) but have no workflow of their own yet; formal acceptance
records arrive in Phase 2.

## Rules enforced by the database

| Rule | Mechanism |
|---|---|
| Audit events cannot be updated or deleted | row trigger `audit_event_no_update_delete` |
| Audit events cannot be truncated | statement trigger `audit_event_no_truncate` |
| Runtime role cannot UPDATE, DELETE or TRUNCATE audit events | privileges revoked from `crip_app` |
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
| A user's saved view names are unique ignoring case | unique index `SavedView_userId_lower_name_key` on `(userId, lower(name))` |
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
