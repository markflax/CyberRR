# Control Library and the Policy and Control Mapping blade

Platform phase G9 ([GRC_PLATFORM_PLAN.md](GRC_PLATFORM_PLAN.md), sections 4.3, 7 and 8.3 "G9");
decisions in ADR-030 of [DECISION_LOG.md](DECISION_LOG.md). This document describes what is
built. Limitations are in [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md).

## What it is for

The Control Library is the organization's catalogue of controls: what each control is for, who
owns, operates and is accountable for it, how often it runs and is tested, where it applies, which
other controls compensate for it, and which policies, risks and exceptions rely on it.
Effectiveness is not stored on a control. It is asserted per risk, in each assessment, with
evidence (see [RISK_METHODOLOGY.md](RISK_METHODOLOGY.md)), because a deployed control is not
assumed to be an effective one. Nothing on this page changes a score.

## Fields

| Field | Values | Empty means |
| --- | --- | --- |
| Name, objective, description | Text | Objective and description: not recorded |
| Domain | Governance, Risk Management, Asset Management, Identity and Access, Data Protection, Cryptography, Network Security, Endpoint Security, Cloud Security, Secure Development, Vulnerability Management, Change Management, Logging and Monitoring, Incident Response, Business Continuity, Third Party, Awareness and Training, Physical Security, Privacy, Other. A project list, not taken from any framework | Not recorded |
| Category | Free text, up to 100 characters | Not recorded |
| Control type | Administrative, technical, physical | Not recorded |
| Nature | Preventive, detective, corrective (required) | — |
| Automation | Manual, automated, hybrid | — |
| Implementation status | Planned, partially implemented, implemented, retired | — |
| Control owner, control operator, business owner | Active people in the organization | Not assigned |
| Operating frequency, testing frequency | Continuous, daily, weekly, monthly, quarterly, semi-annually, annually, event driven | Not recorded |
| Maturity | Initial, developing, defined, managed, optimizing: the owner's view of how established the control is, not an effectiveness rating | Not recorded |
| How it is implemented, evidence expected | Text | Not recorded |
| Key control, SOX relevant | Yes, no, not recorded. Set only with **Change designation** | Not recorded, never "no" |

Controls that existed before G9 keep their code, fields and links, and show every new field as not
recorded. Nothing is filled in for them.

## Where a control applies

A control can be recorded as applying to business units, legal entities, geographies (regions)
and assets, any number of each. **No entries means where it applies is not recorded, not that it
applies everywhere.** An asset must be active and visible to the person recording it; an asset
the reader may not see is counted on the control, never named. Adding and removing applicability
are audited.

## Compensating controls

"B compensates for A" records that control B is relied on where A is weak or not operating, with
a rationale of 10 to 1,000 characters. A control cannot compensate for itself, a pair is recorded
once, two controls cannot compensate for each other, and a retired control cannot compensate. The
relationship shows on both controls: "Compensating controls" on A and "Controls it compensates
for" on B. Recording one does not change any assessment.

## Policies, risks and exceptions

- **Policies it implements:** the policy documents linked to the control. Links are made from the
  policy, on its Relationships tab in the Policy Library (`policy.manage`), and shown here
  read-only.
- **Risks that rely on it:** set in each risk's assessment.
- **Exceptions that name it:** set in the exception's controls step, with the control's status in
  that exception.

Each list shows only the records the reader may see and counts the rest.

## Visibility and permissions

| Permission | Roles | Scope |
| --- | --- | --- |
| `control.view` | Every internal role (the same roles as `risk.view`) | The whole library of the organization |
| `control.manage` | CISO, Cyber Risk Manager, Control Owner | Any control: create, edit, applicability, compensation, bulk owner reassignment |
| `control.classify` | CISO, Cyber Risk Manager, Compliance Manager | Key control and SOX designation |
| `control.export` | CISO, Cyber Risk Manager, Internal Auditor, Compliance Manager | The register's filter |

External roles (external auditor, vendor respondent) hold none of them. Controls carry no
classification and no business unit, legal entity or region scope: anyone with `control.view`
sees the whole library. A control in another organization, or for a caller without
`control.view`, is reported as not found. A create or edit that sends `keyControl` or
`soxRelevant` is refused with a validation error, so a control owner cannot designate their own
control.

## Register, pages and export

- `/controls`: the Control Library register with search (code, name, objective, description),
  filters (domain, control type, nature, automation, implementation, frequency, key control, SOX
  relevant, owner, and where it applies: business unit, legal entity, geography), with "not
  recorded" as a filter value of its own, column chooser, saved views and CSV export. Default sort
  is control ID ascending.
- **Bulk owner reassignment** (`control.manage`): select up to 100 controls, choose the new owner
  and give a reason. Each checkbox carries the row version on screen; if any selected control was
  changed by someone else since the page loaded, nothing is saved. Controls already owned by the
  new owner are left unchanged and reported.
- `/controls/new` and `/controls/<CTL-…>/edit`: the full form. An edit needs the row version on
  screen; a stale one is refused.
- `/controls/<CTL-…>`: tabs Overview (every field, people, designation, record), Relationships
  (risks, policies, exceptions, where it applies, compensating controls both ways), Evidence and
  History.
- `GET /api/v1/controls/export`: CSV of the register under the same filter, audited as
  `control.exported` (record type `ControlLibrary`). Built with `toCsv`, which neutralises
  formula injection.

## Navigation: Policy and Control Mapping (Blade 3)

The sidebar group **Policy and Control Mapping** replaces Control Assurance. It has one parent
item whose children are the blade's tabs (plan section 7). Enabled now:

| Tab | Address | Permission |
| --- | --- | --- |
| Policy Library | `/policies` | `policy.view` |
| Control Library | `/controls` | `control.view` |
| Evidence Library | `/evidence` | `evidence.view` |
| Policy Exceptions | `/policies/exceptions` | `exception.view` |
| Change History | `/controls/history` | `audit.view` |
| Overview | `/controls/overview` | `control.view` (G12) |
| Statement of Applicability | `/soa` | `soa.view` (G13) |
| Control Testing | `/controls/tests` | `control.view` (G12) |
| Control Deficiencies | `/controls/deficiencies` | `finding.view` (G12) |

Framework Library, Framework Mapping and Compliance Obligations arrived with G10, and Statement of
Applicability with G13 ([STATEMENT_OF_APPLICABILITY.md](STATEMENT_OF_APPLICABILITY.md)). Control
Assessments stays disabled until G15 builds it, following ADR-011. Addresses did not change. A control's detail page gains **Testing** and
**Deficiencies** tabs (G12); see [CONTROL_TESTING.md](CONTROL_TESTING.md).

- **Policy Exceptions** is the exception register with one filter fixed: exceptions that name a
  library policy version they deviate from (`deviatesFromPolicy`). Exceptions that only mention a
  policy in their free-text reference are not included.
- **Change History** is the audit viewer restricted to the blade's record types: `Control`,
  `ControlLibrary`, `PolicyDocument`, `PolicyVersion`, `PolicyLibrary`, `Evidence` and
  `EvidenceLibrary`, joined by `Framework`, `ControlRequirementMapping`, `FrameworkMapping` and
  `ObligationDetail` (G10), `ControlTest` and `ControlTestRegister` (G12) and
  `StatementOfApplicability` (G13). A record type filter outside these matches nothing. It is append-only and
  tamper-resistant against the application database role; it is not tamper-proof.

## Audit

Every mutation writes an audit event in its transaction, on record type `Control`:
`control.created`, `control.updated` (previous and new values of the changed fields),
`control.designated` (with the rationale), `control.owner_reassigned` (one per changed control,
with the reason and the batch size), `control.applicability_added`,
`control.applicability_removed`, `control.compensation_added` (with the rationale) and
`control.compensation_removed`; and `control.exported` on record type `ControlLibrary`. Evidence
events on a control stay on record type `Evidence`.

## Database

Migration `20261212000000_control_library_v2`, with rollback SQL in
`prisma/rollback/20261212000000_control_library_v2.sql`. Details in
[DATABASE_SCHEMA.md](DATABASE_SCHEMA.md).

- `Control` gains nullable columns for the fields above, `createdById`, `updatedAt` and
  `rowVersion` (default 1).
- `ControlApplicability`: one row per control and target. CHECK
  `ControlApplicability_target_matches_type` (exactly the target its type names), a unique index
  per control and target column, and the trigger `control_applicability_same_organization`.
- `ControlCompensation`: CHECKs `ControlCompensation_not_self` and
  `ControlCompensation_rationale_valid`, a unique index per pair, and the trigger
  `control_compensation_same_organization`.
- Trigger `control_integrity`: the control code, organization and creation time cannot change,
  the creator cannot change once set, and every person named on a control belongs to its
  organization.

## Demo data

The demo seed records a domain, control type and operating frequency on most demo controls (C16
is left with none, to show "not recorded"), operators on five, key control designations by the
CISO on five (two also SOX relevant, one recorded as not SOX relevant), applicability for four
(Finance for the ERP change and payment call-back controls, Venue Operations for network
segmentation, the US legal entity for MFA) and one compensating control (monthly vulnerability
scanning for the partially implemented pipeline checks). All demo content is labelled as
demonstration data.
