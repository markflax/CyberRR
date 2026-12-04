# Vendor intake (G22)

Onboarding workflow from a standard twelve-question intake through optional reviews to approval.

## What exists

- **Register** at `/vendors/intake`: vendors with an intake record and derived review requirements.
- **Start intake** creates a vendor in `REQUESTED` status and a linked `EngagementAssessment` using the published **Vendor intake** template (`VENDOR_INTAKE` assessment type).
- **Routing** (`g22-routing-v1`) derives whether security assessment, privacy impact assessment and legal review are required; explanations are shown on the intake page.
- **Lifecycle** (`vendor-lifecycle-v1`): Requested → Intake review → Due diligence → (optional) Security assessment → Contract review → Pending approval → Active. Stages are advanced manually by authorized users.
- **Approval** requires the CISO or cyber risk manager, excludes the intake requester, and refuses approval when linked risks remain open and assessed without a vendor-subject `RiskAcceptanceRecord` on an immutable vendor `RecordVersion`.
- **Inventory** manual create at `/vendors/inventory` still records vendors as `ACTIVE` without an intake record.

## Permissions

Uses existing G21 vendor permissions only (`vendor.view`, `vendor.manage`). No new grants were added in this phase.