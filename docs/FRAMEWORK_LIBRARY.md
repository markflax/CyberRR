# Framework Library, control mapping and compliance obligations

Platform phase G10 ([GRC_PLATFORM_PLAN.md](GRC_PLATFORM_PLAN.md), sections 4.4, 7, 8.3 "G10" and
10); decisions in ADR-031 of [DECISION_LOG.md](DECISION_LOG.md). This document describes what is
built. Limitations are in [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md).

## What it is for

The Framework Library holds the frameworks, regulations and contractual requirement sets the
organization works with, each as versions of requirements. Control owners and compliance staff map
library controls to requirements, saying how far each control covers each requirement and why,
and someone independent approves each mapping. Regulations also carry obligations: who regulates,
where, and the deadlines the text sets.

**Mapping is not evidence of compliance.** A mapping records a judgment that a control is designed
to address a requirement. Whether the control operates, and whether the organization complies, is
shown by evidence, testing and assessment, which a mapping does not replace. The statement appears
wherever a mapping is shown, in the approval confirmation and in the mapping export.

## Pages

| Page | Address | Needs |
| --- | --- | --- |
| Framework Library | `/frameworks` | `framework.view` |
| Import a framework | `/frameworks/import` | `framework.import` |
| Framework (requirements, applicability, versions, history) | `/frameworks/{key}` | `framework.view` |
| Requirement (text, succession, mapped controls, obligation) | `/frameworks/{key}/requirements/{id}` | `framework.view` |
| Framework Mapping (matrix and register) | `/frameworks/mapping` | `framework.view` |
| Mapping (overview, approval, history) | `/frameworks/mapping/{id}` | `framework.view` |
| Compliance Obligations | `/obligations` | `framework.view` |

A control's Relationships tab lists its framework mappings. Mapping approvals appear on the
Approvals page and in My Work, and their reminders come from the scheduled reminders job.

## Permissions

| Permission | Holders | Allows |
| --- | --- | --- |
| `framework.view` | the holders of `control.view` | reading the library, mappings and obligations |
| `framework.import` | System Administrator, CISO, Compliance Manager | adding a shipped catalog, importing a file |
| `framework.manage` | CISO, Cyber Risk Manager, Compliance Manager | activating or rejecting a version, recording applicability, maintaining obligations and deadlines |
| `framework.map` | CISO, Cyber Risk Manager, Compliance Manager, Control Owner | drafting, submitting, revising and retiring mappings |
| `framework.approveMapping` | CISO, Cyber Risk Manager, Compliance Manager | deciding mapping approval steps |
| `framework.export` | CISO, Cyber Risk Manager, Internal Auditor, Compliance Manager | requirement and mapping CSV exports |

All checks are made in the service; the pages only hide what the server would refuse.

## Versions and licences

Every version records its licence type and content scope, with its source and attribution:

| Licence type | Meaning | Rule |
| --- | --- | --- |
| Public domain | no copyright restriction (NIST, US federal regulations) | known licensed publications cannot be marked public domain |
| Open with attribution | open licence that asks for attribution (EU legislation) | attribution required |
| Customer licensed | the organization holds a licence for the content | the importer attests to it; recorded on the version and audited |
| Identifiers only | only the identifiers are held, no titles or text | content scope must be identifiers only |

| Content scope | Holds |
| --- | --- |
| Full text | identifiers, titles and requirement text |
| Titles only | identifiers and titles, no text |
| Identifiers only | identifiers only |

The scope rules are enforced at import and again by a database trigger on each requirement.

**ISO/IEC, SIG, CAIQ and other licensed catalogs are never shipped.** The product refuses to label
content whose name, key or publisher matches a known licensed publication (ISO/IEC standards,
Shared Assessments SIG, CSA CAIQ and CCM, COBIT, CIS Controls, PCI DSS, SOC 2 Trust Services
Criteria) as public domain or open. Import it as customer licensed, with your attestation, or as
identifiers only. The match is a guard against mistakes, not a licence check: the attestation is
the importer's statement and the organization's responsibility.

Requirement exports leave out the titles, text and categories of a customer-licensed version
unless the exporter asks for them ("include licensed text"), and the mapping export always leaves
out customer-licensed requirement titles. Each export is audited with that choice.

A version is imported **awaiting activation**. Someone holding `framework.manage` who did not
import it activates it (it becomes the active version and the previous active version is
superseded) or rejects it, with a rationale. The importer is refused by the service and by a
database check. A version's content, licence and provenance never change.

## Shipped public catalogs

| Catalog | Source | Requirements | Licence |
| --- | --- | --- | --- |
| NIST Cybersecurity Framework 2.0 | NIST OSCAL content, `usnistgov/oscal-content` pinned to commit `f0de6d8` | 134 (functions, categories, subcategories) | public domain |
| NIST SP 800-53 Rev. 5 | NIST OSCAL content, same commit | 1,034 (families, controls and enhancements; withdrawn controls left out) | public domain |
| GDPR (Regulation (EU) 2016/679) | EU Publications Office (CELEX 32016R0679), as published in OJ L 119 | 110 (chapters and articles), 11 with obligations | open with attribution (© European Union) |
| HIPAA Security Rule (45 CFR Part 164 Subpart C) | eCFR as of 2026-12-01 | 66 sections and paragraphs, 21 with obligations | public domain |
| SEC cybersecurity disclosure (Form 8-K Item 1.05, Regulation S-K Item 106) | eCFR as of 2026-12-01 | 5, 3 with obligations | public domain |

The files are in `src/server/domains/framework/catalogs/` and are rebuilt from their sources with
`npx tsx scripts/build-framework-catalogs.ts`, which records each source's address, retrieval date
and SHA-256. Nothing is added to an organization automatically: an administrator adds a shipped
catalog from the library page (audited), and it then needs activation by someone else, like any
import. The demonstration data adds all five.

### ISO/IEC 27001 identifiers (G13)

`iso-iec-27001-2022.json` holds the ISO/IEC 27001:2022 Annex A **identifiers only**: the themes
A.5 to A.8 and their 93 controls (37, 8, 14 and 34), with no titles, text, categories or source
references. It is offered under the shipped catalogs so an organization can build a Statement of
Applicability ([STATEMENT_OF_APPLICABILITY.md](STATEMENT_OF_APPLICABILITY.md)), but it is not one
of the public catalogs: its licence and content scope are identifiers only, it is not built by the
catalog script, and the loader refuses it if any row carries content or if it does not name the
licensed publication it numbers. It is added and activated like any shipped catalog. An
organization that holds a licence imports its own ISO catalog as customer licensed instead, which
brings titles and text. The demonstration data adds and activates it, maps two controls to it and
builds a statement on it.

## Import formats

Files up to 900 KB and 5,000 requirements. The import page checks the file first and shows the
problems, or a preview with the requirement count, the succession from the active version and the
file's SHA-256. Importing sends the same hash; a file changed between check and import is refused.
The SP 800-53 OSCAL file published by NIST is larger than the limit; its shipped catalog is added
from the library page instead.

### CyberRR catalog JSON

```json
{
  "format": "cyberrr-framework-catalog",
  "formatVersion": 1,
  "framework": { "key": "acme-supplier-terms", "name": "ACME supplier security terms", "kind": "CONTRACTUAL", "publisher": "ACME Ltd", "description": null },
  "version": {
    "label": "2026",
    "licenceType": "CUSTOMER_LICENSED",
    "contentScope": "FULL_TEXT",
    "attribution": null,
    "sourceName": "ACME contract schedule 4",
    "sourceUrl": null,
    "sourceVersion": "2026-01",
    "publishedOn": "2026-01-15"
  },
  "requirements": [
    { "identifier": "S4", "title": "Security", "category": "Schedule 4" },
    { "identifier": "S4.1", "parent": "S4", "title": "Encrypt data at rest", "description": "The supplier encrypts ...", "replaces": ["S3.7"] }
  ]
}
```

- `framework.key`: 2 to 48 lower-case letters, digits or hyphens, starting with a letter; not
  `import`, `mapping` or `new`. A key already in the library adds a version to that framework; its
  kind must match and the version label must be new.
- `framework.kind`: `FRAMEWORK`, `REGULATION`, `CONTRACTUAL` or `INTERNAL`.
- `version.licenceType`: `PUBLIC_DOMAIN`, `OPEN_WITH_ATTRIBUTION`, `CUSTOMER_LICENSED` or
  `IDENTIFIERS_ONLY`; `version.contentScope`: `FULL_TEXT`, `TITLES_ONLY` or `IDENTIFIERS_ONLY`.
- Each requirement: `identifier` (required, up to 64 characters, unique ignoring case), `title`,
  `description`, `parent` (an identifier listed earlier), `category`, `sourceReference`,
  `replaces` (identifiers of the active version this requirement replaces) and, for regulations
  only, `obligation`:

```json
{
  "regulator": "EU and EEA data protection supervisory authorities",
  "jurisdiction": "European Union and EEA",
  "obligationType": "NOTIFICATION",
  "note": null,
  "deadlines": [
    { "label": "Notify the supervisory authority", "kind": "EVENT_DRIVEN", "periodValue": 72, "periodUnit": "HOURS", "trigger": "Becoming aware of a personal data breach" }
  ]
}
```

Obligation types: `NOTIFICATION`, `DISCLOSURE`, `RECORD_KEEPING`, `SAFEGUARD`, `GOVERNANCE`,
`ASSESSMENT`, `RIGHTS_REQUEST`. Deadline kinds and their fields:

| Kind | Fields | Example |
| --- | --- | --- |
| `EVENT_DRIVEN` | a period (`periodValue`, `periodUnit`: `HOURS`, `DAYS`, `BUSINESS_DAYS`, `MONTHS`, `YEARS`) and a trigger | 72 hours after becoming aware of a breach |
| `RECURRING` | `recurrenceMonths`; the next due date is set by a person in the product | annual disclosure |
| `FIXED_DATE` | a due date, set in the product | a contractual date |
| `RETENTION` | a period | keep documentation for six years |

### CSV

One requirement per row, with a header naming any of `identifier`, `title`, `description`,
`parent`, `category`, `source_reference`, `replaces` (only `identifier` is required; `replaces`
separates identifiers with `;`). The framework and version details are entered on the form. The
import page shows a template. CSV carries no obligations; add them on the requirement page.

### OSCAL catalog

An OSCAL catalog in JSON (NIST publishes SP 800-53 and CSF 2.0 this way). Groups and controls
become requirements with nested controls under their parent, identifiers are the published labels
(such as `AC-2(1)`), text is the rendered statement with parameters shown as "[Assignment: …]",
and withdrawn controls are left out and counted. The version label, source version and
publication date are taken from the catalog's metadata when the form leaves them blank.

## Succession between versions

When a new version is imported, each requirement of the active version is classified: **unchanged**
(same identifier, title and text), **changed** (same identifier, different title or text),
**replaced** (a new requirement names it in `replaces`) or **withdrawn**. The succession is shown on
both requirements' pages. Mappings are not carried forward: a mapping stays on the requirement it
was made for and is readable after its version is superseded, with a warning that names the
successors. It can then be retired, but not edited, submitted or approved; map the control to the
current version and have that mapping approved.

## Applicability

For each framework the organization records whether it applies (applicable, not applicable, under
review), a justification of at least 10 characters, an optional scope, and who decided. **A
framework applies only once someone records that it does**; nothing is assumed. Changes are
checked against the row version on screen and audited with the previous value.

## Mappings

A mapping links one library control to one requirement of an active version, with a coverage
class and a rationale:

| Coverage | Meaning |
| --- | --- |
| Full | the control is designed to meet the whole requirement |
| Partial | the control meets part of it; other controls or work are needed |
| Supporting | the control contributes without meeting any part on its own |
| None | the control was considered and does not address the requirement |
| Not applicable | the requirement does not apply where this control operates |
| Pending validation | coverage has not been judged yet |

A control has at most one open (not retired) mapping per requirement.

**Lifecycle.** Draft → In review → Approved, and Retired from any of them. A draft is edited freely
(coverage and rationale change only as a draft, also in the database). Submitting needs a judged
coverage (not pending validation), a rationale of at least 10 characters and an active version;
the mapping page lists what is missing and the server refuses on the same list. Submitting
snapshots the mapping as an immutable record version with its SHA-256 and starts an approval run.
Revising (with a reason) returns an in-review or approved mapping to draft and ends its run or
approval; retiring (with a reason) ends it. Retired mappings and their history stay.

**Approval.** Through the workflow engine with the organization's `CONTROL_MAPPING` definition,
changed only by proposal and approval at `/admin/workflows`. The default is one "Mapping review"
step by a Compliance Manager, Cyber Risk Manager or the CISO, with a 10-day target and escalation
to the CISO. The person who submitted the mapping, the person who wrote it and the control's owner
cannot decide (service, engine and a database check), and submission is refused when no one else
holds an approver role. A decision is bound to the record version and hash on screen, needs a
rationale and the confirmation that a mapping is not evidence of compliance.

**Matrix and register.** `/frameworks/mapping` shows controls against the frameworks with an active
version, with the strongest approved coverage in each cell and the count of drafts and mappings in
review beside it; a cell with no approved mapping shows "not mapped", never "not covered", and the register of
mappings with filters for framework, status, coverage, current versions only and text. The export
(`framework.export`) carries the same filters and a Note column with the statement above.

## Obligations

Requirements of REGULATION frameworks can carry an obligation (regulator, jurisdiction, type, owner,
note) and its deadlines; other kinds cannot, in the service and in the database. `/obligations`
lists them with counts of overdue deadlines, deadlines due within 30 days and recurring deadlines
with no due date, and filters for framework, type, due state and text. A person holding
`framework.manage` records the next due date of a recurring or fixed deadline; nothing is
computed from a guess of the organization's calendar, so a recurring deadline shows "not
scheduled" until then. Deadlines are retired, not deleted. Every change is audited.

## Audit events

| Action | When |
| --- | --- |
| `framework.created`, `framework.version_imported`, `framework.licence_attested` | a framework or version enters the library; the attestation for customer-licensed content |
| `framework.version_activated`, `framework.version_rejected`, `framework.version_superseded` | a version decision |
| `framework.applicability_set` | applicability recorded or changed |
| `framework.requirements_exported`, `mapping.exported` | exports, with the row count and the licensed-text choice |
| `mapping.created`, `mapping.updated`, `mapping.submitted`, `mapping.withdrawn`, `mapping.revised`, `mapping.retired` | the mapping lifecycle, with the reason for withdrawing, revising and retiring |
| `mapping.step_approved`, `mapping.step_returned`, `mapping.approved` | each step decision with its rationale and record version, and the approval of the mapping when the run completes |
| `obligation.created`, `obligation.updated`, `obligation.deadline_added`, `obligation.deadline_due_set`, `obligation.deadline_retired` | obligations |

## Database

See [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md). Requirements and successions are append-only for the
runtime role; frameworks, versions, applicability, mappings, obligations and deadlines cannot be
deleted by it. Triggers keep every reference within one organization, fix a version's content and
provenance, enforce the version and mapping state machines and the content scope, and allow a
mapping to be approved only by an approved run on the record version it names.
