# Statement of Applicability

Platform phase G13 (plan sections 10 and G13; ADR-034). A Statement of Applicability (SoA) built
from an ISO/IEC 27001 framework version: for each Annex A control, and for each organization
control added beyond them, whether it applies, why, how far it is implemented, the evidence, the
responsible owner, the risks it treats and when it is next reviewed. Approval publishes an
immutable numbered version that can be exported as CSV or printed.

A Statement of Applicability records the organization's decisions. It is not evidence of
certification, and the pages, exports and printed versions say so.

## ISO/IEC 27001 identifiers

The platform ships the ISO/IEC 27001:2022 Annex A identifiers (`iso-iec-27001-2022.json`): the
four themes A.5 to A.8 and their 93 controls (37, 8, 14 and 34), with **no titles and no text**.
The catalog is identifiers-only (licence type and content scope `IDENTIFIERS_ONLY`), and the
loader refuses the file if any row holds a title, description, category, source reference or
obligation, or if it does not name the licensed publication it numbers. The public catalogs keep
their own, unchanged rule (public domain or open, naming no licensed publication).

An administrator adds the identifiers from the Framework Library ("Catalogs shipped with the
platform") and someone other than the importer activates the version, as for every framework
(ADR-031). Titles and text are customer-supplied: a customer who holds a licence imports their own
ISO catalog as customer-licensed content, with the licence attestation G10 already records, and
builds the statement from that version instead.

## Statements

| Field | Notes |
|---|---|
| Framework version | an **active** ISO/IEC 27001 version (recognized by key or name); one statement per version |
| Title | 3 to 200 characters |
| Scope | the scope of the information security management system, 10 to 4000 characters |
| Licence attestation | optional, 20 to 2000 characters, see below; never changed or withdrawn once recorded |
| Status | Draft or In review |

Creating a statement adds one undecided entry for every requirement of the version that has no
sub-requirements (93 for the shipped 2022 identifiers). Undecided is shown and counted as
undecided, never as not applicable.

## Entries

| Field | Notes |
|---|---|
| Reference | the Annex A identifier, or the control's identifier for an organization control |
| Applicability | Applicable, Not applicable, or not decided |
| Justification for inclusion | applicable entries only, 10 to 2000 characters |
| Justification for exclusion | not-applicable entries only, 10 to 2000 characters |
| Implementation status | applicable entries only: Not implemented, Planned, Partially implemented or Implemented |
| Implementation evidence | evidence documents from the Evidence Library |
| Controls | the controls with an approved mapping to the requirement (Framework Mapping), or the organization control itself |
| Responsible owner | a named person in the organization (the CISO is not a default) |
| Associated risks | risks from the register |
| Review date | a calendar day (UTC) |
| Control description | the organization's own description |

A justification or implementation status that does not match the decision is refused, not
silently dropped (schema and CHECK constraint). **Organization controls** beyond Annex A are added
from the Control Library and can be removed again with a reason; Annex A entries cannot be removed
(service and CHECK). A removed organization control stays in the statement's history and in
earlier published versions.

**Before submission** every entry needs a decision and its justification; every applicable entry
needs an implementation status and an owner, and one recorded as implemented needs linked
evidence. The workflow definition may also require the scope (the default) and a licence
attestation. A statement whose content is the same as its latest published version cannot be
submitted again. The checklist on the statement's page and the server use the same function
(`soaSubmissionIssues`).

## Approval and published versions

Submitting binds the approval run to a record version of the statement's content with its
SHA-256 (ADR-026). While it is in review nothing in the statement can change (service and
trigger); the preparer may withdraw it with a reason. The default definition has one step
approved by the **CISO**, who did not submit the statement and did not edit it since it was last
published. The authors are read from the audit history. The definition can be changed by proposal
and approval at `/admin/workflows`, to route to the CISO or the compliance manager (the roles that
hold `soa.approve`).

Approval publishes the next version (`SoaPublication`, numbered 1, 2, 3…), which points at the
approved record version and has the same hash (trigger). A published version is immutable: the
runtime database role cannot update or delete it or its record version, and the content is never
rebuilt from the live entries. Its page shows what changed from the version before it: statement
fields, entries added and removed, and per entry the fields that changed (applicability,
justifications, implementation status, evidence, controls, owner, risks, review date, title and
description). Risks and evidence are compared by identifier, so a renamed risk does not count as a
change. After approval the statement returns to Draft for the next round.

## Licensed text

Requirement titles and text, and the descriptions entered for framework entries (which may
paraphrase licensed text), are written into published versions and exports **only** when the
organization has attested that it holds a licence for the framework's text: on the framework
version when it was imported (G10), or on the statement. The attestation on the statement needs
`soa.prepare` and `framework.import`, is audited (`soa.licence_attested`) and cannot be changed or
withdrawn. Organization controls are the organization's own text and are always included. A
version published before an attestation stays exactly as it was published.

## Exports

| Export | Where | Permission |
|---|---|---|
| CSV of a published version | `GET /api/v1/soa/{id}/export?version={n}` | `soa.view` and `soa.export` |
| CSV of the working copy, labelled "Draft, not approved" | `GET /api/v1/soa/{id}/export` | `soa.view` and `soa.export` |
| Printable page (browser print or save as PDF) | `/soa/{id}/print?version={n}` | `soa.view` and `soa.export` |

Columns: Reference, Source, Title, Description, Applicability, Justification for inclusion,
Justification for exclusion, Implementation status, Implementation evidence, Controls, Responsible
owner, Associated risks, Review date, Approval status ("Approved by … on …" or "Draft, not
approved"), Version. CSV is built with `toCsv`, which neutralises formula injection. Each export
and each printed page is audited (`soa.exported`, `soa.printed`) with the version, row count, hash
and whether licensed text was included.

Risks and evidence the reader may not see are **counted, not named** ("2 not visible to you"),
with the same visibility rules as the risk register and the Evidence Library. For the same reader,
the same version gives the same bytes every time; two readers with different access may receive
different files.

## Pages

| Page | What it shows |
|---|---|
| `/soa` | statements with framework, status, entry counts and latest published version; the create form |
| `/soa/{id}` | Entries (scope, attestation, checklist, edit, submit or withdraw, entry table), Approval (runs, steps and decisions), Published versions, History |
| `/soa/{id}/entries/{entryId}` | the entry's decision, the requirement or control, mapped controls, linked risks and evidence |
| `/soa/{id}/controls/new` | add an organization control |
| `/soa/{id}/versions/{n}` | a published version with the difference from the version before it |
| `/soa/{id}/print` | printable layout outside the application shell |

Statement of Applicability is enabled under Policy and Control Mapping with `soa.view`. Control
Assessments stays disabled (G15). Approval steps waiting for a person appear on Approvals, in My
Work and in the in-app approval reminders.

## Permissions

| Permission | Roles |
|---|---|
| `soa.view` | every role holding `framework.view` (no external roles) |
| `soa.prepare` | CISO, cyber risk manager, compliance manager |
| `soa.approve` | CISO, compliance manager |
| `soa.export` | CISO, cyber risk manager, compliance manager, internal auditor |

## Audit

Every change is audited on the statement (record type `StatementOfApplicability`):
`soa.created`, `soa.updated`, `soa.licence_attested`, `soa.entry_updated`, `soa.entry_added`,
`soa.entry_removed`, `soa.risk_linked`, `soa.risk_unlinked`, `soa.evidence_linked`,
`soa.evidence_unlinked`, `soa.submitted`, `soa.step_approved`, `soa.step_returned`,
`soa.published`, `soa.withdrawn`, `soa.exported` and `soa.printed`. The statement's History tab,
the blade's Change History and the audit history show them.

## Database

Migrations `20261216000000_soa_enums` (enums and the `STATEMENT_OF_APPLICABILITY` workflow record
type, kept on rollback) and `20261216000100_statement_of_applicability` (tables, constraints,
triggers, grants and the default approval definition for existing organizations). Rollback:
`prisma/rollback/20261216000100_statement_of_applicability.sql`. Tables:
`StatementOfApplicability`, `SoaEntry`, `SoaEntryRisk`, `SoaEntryEvidence` and `SoaPublication`;
`RecordVersion.soaId` and `WorkflowInstance.soaId`. See [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md).

## Not yet built

- Carrying decisions forward to a statement for a new framework version.
- Statements for frameworks other than ISO/IEC 27001.
- Reminders for entry review dates.
- Saved views, filters and a register export for statements; a statement identifier prefix.
- Showing control test results per entry (the mapped controls are shown; their tests are on the
  control).
- Showing statement links on the evidence document page.
