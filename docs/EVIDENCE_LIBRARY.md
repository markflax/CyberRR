# Evidence Library

Platform phase G4 ([GRC_PLATFORM_PLAN.md](GRC_PLATFORM_PLAN.md)); decisions in ADR-025 of
[DECISION_LOG.md](DECISION_LOG.md), building on E3 (ADR-020). This document describes what is
built. Limitations are in [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md).

## What it is for

A document (a file, a note or a link) is held once and linked to every record it supports: a
control in the Control Library, a control as assessed in a risk assessment, or an exception. Each
link says what the document is for on that record (its role). The library catalogs each document,
records who reviewed it and whether it was accepted, and shows when it expires.

## Records it supports

| Record | Roles | Who can add or link | Classification of the record |
| --- | --- | --- | --- |
| Control (`/controls/<code>`, Evidence tab) | Design, operating, implementation, other supporting | `control.manage` (CISO, cyber risk manager, control owner) | Internal |
| Assessed control (risk assessment wizard, step 7) | Effectiveness, supporting | `risk.assess` on the risk, while the assessment is a draft | The risk's |
| Exception (Documentation and Evidence tab) | The exception document kinds (E3) | `exception.edit` on the exception, while it is open to changes | The exception's |

A control expects design and operating evidence. Its Evidence tab shows, for each, whether a
current document is present, present but not scanned, expired, rejected in review, or missing.
Coverage is not a conclusion that the control is effective.

## Catalog

Every document has an `EVD-YYYY-NNNN` number. Documents from before G4 were numbered when the
migration ran, in the order they were created. The other catalog fields are optional and shown as
"Not recorded" until someone records them:

- evidence type (policy or standard, procedure, configuration, screenshot, report, log extract,
  ticket or record, attestation, certification, test result, contract, other)
- source system, collection method and when it was collected
- evidence owner: an active person in the organization, cleared for the document's
  classification
- reporting period (from, to)
- valid until: the last calendar day (UTC) on which the document is valid

Catalog fields are set when the document is added ("Catalog details") or changed on the
document's page ("Edit catalog"), which needs `evidence.manage` and the version read when the form
was opened. Description and labels are edited there too; the title never changes.

## Expiry

Derived when the page is read, never stored: valid, expiring soon (within 30 days), expired (from
the day after the valid-until date), or no expiry recorded. An expired document does not cover a
required role.

## Review

The latest version of a current document can be accepted or rejected by someone with
`evidence.review` (CISO, cyber risk manager, compliance manager, risk assessor, control tester)
who did not upload that version. A rejection needs a note of at least 10 characters. Reviews
cannot be changed or removed. Adding a version clears the review, so the new version shows "Not
reviewed" until someone reviews it. A rejected document does not cover a required role.

## Reuse

- From a record's evidence tab, "Link existing evidence" lists current documents the user can see
  that are classified at or above the record, and links one with a role.
- From the document's page, "Supported records" links it to a control or an open exception.
- In the assessment wizard, each control row offers the documents linked to that control in the
  library. Choosing one links it to the assessed control as effectiveness evidence when the draft
  is saved; either it or a written reference satisfies the rule that an asserted control names its
  evidence.

A document classified below the record is refused with a message: add a version at the record's
classification first, then link it. Nothing is reclassified automatically. Links are not
removed.

## Visibility

A document is in the library for a user with `evidence.view` who uploaded it, owns it, or is
cleared for all its versions and can see at least one record it supports. Otherwise it is "not
found", including its files. The document's page lists the linked records the user can see and
says how many others exist, without naming them. The register's "Supports" filter uses only links
the user can see.

## Closed records

When any record a document supports is closed to changes (a rejected, withdrawn, revoked or closed
exception, or an assessment that has been submitted), the document takes no new versions and
cannot be superseded, from any record. It can still be linked to other records. To change its
content, add a new document.

## Register, page and export

- `/evidence` (Policy and Control Mapping → Evidence Library): search, filters (type, review, expiry,
  supports, owner, status), column choice, saved views (`evidence`), and CSV export for
  `evidence.export` (CISO, cyber risk manager, compliance manager, internal auditor). The export
  holds catalog fields and counts, never file contents, and is audited.
- `/evidence/<number>`: catalog, review history and form, versions with downloads, add a version,
  supported records, and history.
- Downloads from the library (`/api/v1/evidence/<id>/versions/<n>`) apply the library visibility
  rule and are audited on the document (`evidence.downloaded`) as well as by the file module.

## Audit

Document events have record type `Evidence` and the EVD number as label: `evidence.created`,
`evidence.version_added`, `evidence.linked`, `evidence.catalog_updated`, `evidence.reviewed`,
`evidence.superseded`, `evidence.downloaded`. They hold the ids of linked records, never their
labels. Each record keeps its own events (`control.evidence_added`,
`assessment_control.evidence_linked`, `exception.evidence_linked` and so on). Exports are
`evidence.exported` on record type `EvidenceLibrary`.

## Database

Migrations `20261208000000_evidence_subject_enums` (enum types and values) and
`20261208000100_evidence_catalog` (catalog columns, numbering, link columns, `EvidenceReview`,
`AssessmentControl.evidenceId`, constraints and triggers), with a rollback in
`prisma/rollback/20261208000100_evidence_catalog.sql`. Rules enforced in the database as well as
the service: one link per document and record, links within one organization and immutable,
number format and immutability, review state written only by the review triggers, reviewer never
the uploader, rejection explained, only the latest version reviewed, reviews append-only for the
runtime role, owner in the organization, reporting period in order. Details in
[DATABASE_SCHEMA.md](DATABASE_SCHEMA.md).

## Demo data

The seed adds five fictional, labelled control documents through the services: catalogued,
three reviewed by the demo risk assessor (two accepted, one rejected), one expired, and one also
linked to an open exception.
