# API Documentation

Base path: `/api/v1`. The API is small: one public health check, read and export endpoints, file
uploads and global search. All record changes go through the web application.

## Authentication

Session cookie from the web sign-in. There are no API keys or bearer tokens yet, so the API is
usable from a signed-in browser session only.

## Conventions

- JSON responses, except the CSV export.
- Every response carries `x-correlation-id`.
- Authorization is identical to the UI: results are limited to the caller's organization and to
  the risks their roles and clearance allow.

Error shape:

```json
{ "error": { "code": "FORBIDDEN", "message": "…", "issues": [] } }
```

`issues` lists field-level problems for validation errors. A request with no session is refused
by the proxy before it reaches a handler; that 401 body carries `correlationId` instead of
`issues`. Unexpected failures return 500 with code `INTERNAL` and no internal detail.

| Status | Meaning |
|---|---|
| 401 | not signed in |
| 403 | signed in, not permitted |
| 404 | not found, or not visible to the caller |
| 409 | conflict, for example a stale record version |
| 422 | validation failed; field issues included |

## GET /api/v1/health

Public. Returns 200 `{"status":"ok"}` when the database is reachable and holds its governance
protections; otherwise 503 `{"status":"unavailable"}`, with the reason in the server log only.

## GET /api/v1/risks

Requires `risk.view`. Returns one page of the register.

Paging and sorting:

| Parameter | Values | Default |
|---|---|---|
| `page` | 1 and up | 1 |
| `pageSize` | 1–100 | 25 |
| `sort` | `riskNumber`, `title`, `residualScore`, `inherentScore`, `targetScore`, `lifecycleStatus`, `nextReviewDate`, `createdAt`, `updatedAt` | `residualScore` |
| `dir` | `asc`, `desc` | `desc` |

Filters (all optional, combined with AND):

| Parameter | Meaning |
|---|---|
| `q` | text search |
| `categoryId`, `ownerId`, `businessUnitId`, `regionId` | by reference |
| `lifecycleStatus` | lifecycle state. Closed risks are returned only when this is `CLOSED` |
| `assessmentState` | for example `PENDING_APPROVAL` |
| `appetiteStatus` | `WITHIN_APPETITE`, `OUTSIDE_APPETITE`, `OUTSIDE_TOLERANCE`, `NOT_EVALUATED` |
| `treatmentStrategy` | for example `ACCEPT` |
| `residualRating` | `LOW`, `MODERATE`, `HIGH`, `CRITICAL`, or `UNASSESSED` |
| `inherentRating`, `targetRating` | rating |
| `stage` + `likelihood` + `impact` | a heat map cell; stage is `inherent`, `residual` or `target` |
| `noOwner`, `reviewOverdue`, `treatmentOverdue`, `treatmentAwaitingValidation`, `breachWithoutTreatment`, `archived` | flags; pass `1` or `true` |
| `identifiedWithinDays` | 1–3650 |

Response: `{ "data": [ …rows ], "meta": { "total", "page", "pageSize", "sort", "dir" } }`.

## GET /api/v1/risks/export

Requires `risk.export`. Accepts the same filters as the list (no paging). Returns
`text/csv` as a download, UTF-8 with a byte order mark, up to 10,000 rows. Cells that could be
read as formulas are neutralised. Each export writes a `risk.exported` audit event.

## GET /api/v1/exceptions

Requires `exception.view`. Returns one page of the exception register, limited to exceptions the
caller may see (organization, classification clearance, or being a party to the exception).

| Parameter | Values | Default |
|---|---|---|
| `page` | 1 and up | 1 |
| `pageSize` | 1–100 | 25 |
| `sort` | `exceptionNumber`, `title`, `status`, `residualScore`, `currentExpirationDate`, `createdAt` | `exceptionNumber` |
| `dir` | `asc`, `desc` | `desc` |

| Filter | Meaning |
|---|---|
| `q` | text search on number, title, description and policy reference |
| `status` | status as of today: an authorized exception past its expiration date is `EXPIRED`, and an approved one past its effective date is `ACTIVE`, whatever is stored |
| `validity` | `valid` or `not_valid` (a valid authorization today) |
| `residualRating` | `LOW`, `MODERATE`, `HIGH`, `CRITICAL`, or `UNASSESSED` |
| `appetiteStatus` | as for risks |
| `categoryId`, `businessUnitId`, `regionId` | by reference |
| `ownerId` | the requester or any named owner |
| `riskNumber` | linked to this risk |
| `expiringWithinDays` | valid and expiring within this many days (0–3650) |
| `mine` | `1`: requested, owned or assessed by the caller |

Response: `{ "data": [ …rows ], "meta": { "total", "page", "pageSize", "sort", "dir" } }`. Each
row has `effectiveStatus` and `valid` computed for today.

## GET /api/v1/exceptions/export

Requires `exception.export`. Same filters as the list (no paging). CSV as a download, UTF-8 with
a byte order mark, up to 10,000 rows, formula-safe, named `exception-register-YYYY-MM-DD.csv`.
Columns include the status as of today, whether the authorization is valid, owners, scores,
appetite status, all requested, approved, original and current dates, renewals and the number of
linked risks. Each export writes an `exception.exported` audit event with the filters and row
count.

## GET /api/v1/assets/export

Requires `inventory.export`. The asset register's filters (`q`, `kind`, `dataClassification`,
`status`, `ownerId`, `businessUnitId`, `regionId`, `crownJewel`), applied under the caller's
visibility (party, clearance and scope). CSV as a download, UTF-8 with a byte order mark, up to
10,000 rows, formula-safe, named `asset-inventory-YYYY-MM-DD.csv`. Columns: identifier, name,
kind, status, crown jewel, data classification (`NOT_RECORDED` when not recorded), record
confidentiality, description, owners, business unit, legal entity, region and the provenance
fields. Each export writes an `asset.exported` audit event with the filters and row count.

## GET /api/v1/processes/export

Requires `inventory.export`. The business process register's filters (`q`, `criticality`,
`status`, `ownerId`, `businessUnitId`, `regionId`, `crownJewel`), applied the same way. Named
`business-processes-YYYY-MM-DD.csv`; includes stated criticality and recovery objectives and the
number of linked assets. Audited as `business_process.exported`.

## Exception evidence

All four require a session. Mutating requests (`POST`) are refused with 403 when the browser
marks them cross-site or their `Origin` is not the application's; this applies to every
non-GET route.

- `GET /api/v1/exceptions/{number}/evidence`: the documents the caller may see, with versions,
  completeness and the number of hidden documents. Requires viewing the exception.
- `POST /api/v1/exceptions/{number}/evidence`: multipart form with `role` (document type),
  `title`, optional `description`, `labels`, `classification`, `required`, `retainUntil`, and
  exactly one of `file`, or `body` (a note), or `url` (a link). Files are limited to 10 MiB and
  inspected by content. Returns the evidence id. Requires `exception.edit`; `required` and
  `retainUntil` need `exception.evidenceManage`.
- `POST /api/v1/exceptions/{number}/evidence/{evidenceId}/versions`: multipart form with
  `rowVersion`, `changeNote` and one of `file`, `body` or `url`. Stale `rowVersion` returns 409.
- `GET /api/v1/exceptions/{number}/evidence/{evidenceId}/versions/{version}`: the file as an
  attachment, with `X-Content-Type-Options: nosniff`, a sandboxing Content-Security-Policy,
  `X-Evidence-Sha256` and `X-Evidence-Scan-Status`. The stored hash is verified first. Audited.

An exception the caller cannot see is reported as 404. Errors use the shape above; 413 is not
used: an oversized body is a 422 validation error.

## Evidence library

Same session and cross-site rules as exception evidence. A document the caller cannot see in the
library (ADR-025: uploader, owner, or cleared for every version and able to see a record it
supports), or a record they cannot see, is reported as 404.

- `POST /api/v1/evidence/upload`: multipart form with `file`, `subjectType` (`CONTROL`,
  `ASSESSMENT_CONTROL`, `EXCEPTION` or `POLICY_VERSION`), `subjectId`, `role` (one of the subject's roles), `title`,
  optional `description`, `labels`, `classification` (not below the record's), `required`,
  `retainUntil`, and the catalog fields `evidenceType`, `sourceSystem`, `collectionMethod`,
  `collectedAt`, `ownerId`, `reportingPeriodStart`, `reportingPeriodEnd`, `expiresOn`. Creates the
  document, numbers it and links it to the record. Returns 201 with the evidence id and number.
  Requires the record's own permission (`control.manage`, `risk.assess` on a draft assessment,
  `exception.edit`, or `policy.manage` on the document while the version is a draft or in review).
- `POST /api/v1/evidence/{evidenceId}/versions`: multipart form with `file`, `rowVersion`,
  `changeNote`, optional `classification`, and optionally `subjectType` and `subjectId` to add it
  through a linked record; without them the caller needs `evidence.manage` on the document.
  Refused (409) when any record the document supports is closed to changes; stale `rowVersion`
  returns 409.
- `GET /api/v1/evidence/{evidenceId}/versions/{version}`: the file, with the same headers and hash
  check as the exception download. Audited on the document.
- `GET /api/v1/evidence/export`: CSV of the filtered library (query parameters `q`,
  `evidenceType`, `review`, `expiry`, `ownerId`, `subjectType`, `status`), named
  `evidence-library-YYYY-MM-DD.csv`. Catalog fields, review state, expiry and the number of linked
  records the caller can see; never file contents. Requires `evidence.export`. Audited as
  `evidence.exported`.

## Policy library

- `GET /api/v1/policies/export`: CSV of the filtered Policy Library (query parameters `q`,
  `documentType`, `classification`, `ownerId`, `state` = `PUBLISHED`, `NOT_PUBLISHED`,
  `IN_REVIEW` or `REVIEW_OVERDUE`), named `policy-library-YYYY-MM-DD.csv`: policy ID, title,
  type, classification, owner, version in force with its effective and review dates, whether the
  review is overdue, the open version and its status, and the last update. The policy text is not
  exported. Rows are the documents the caller may see (owner, creator, or cleared for the
  classification). Requires `policy.view` and `policy.export`. Audited as `policy.exported`.

Policy changes, approval decisions and workflow definition proposals are made through the
application's pages and server actions only; there is no API for them.

## Framework library

See [FRAMEWORK_LIBRARY.md](FRAMEWORK_LIBRARY.md).

- `GET /api/v1/frameworks/mappings/export`: CSV of the mapping register (query parameters
  `framework` (key), `status`, `coverage`, `controlId`, `q`, `current` = `yes` (default, active
  versions only) or `all`), named `framework-mappings-YYYY-MM-DD.csv`: control, framework, version
  and its status, requirement identifier and title, coverage, status, rationale, approval date and
  approver, and a Note column reading "Mapping is not evidence of compliance." Requirement titles
  of customer-licensed versions are left blank. Requires `framework.view`, `control.view` and
  `framework.export`.
  Audited as `mapping.exported`.
- `GET /api/v1/frameworks/versions/{versionId}/requirements/export`: CSV of one version's
  requirements in the import CSV columns (`identifier`, `title`, `description`, `parent`,
  `category`, `source_reference`). For a customer-licensed version only identifiers, parents and
  source references are exported unless `licensedText=include` is given; the file name then ends
  in `-identifiers`. Requires `framework.view` and `framework.export`. Audited as
  `framework.requirements_exported` with the licensed-text choice.

Imports, version decisions, applicability, mappings and obligations are changed through the
application's pages and server actions only.

## Findings and remediation

See [FINDINGS_AND_REMEDIATION.md](FINDINGS_AND_REMEDIATION.md).

- `GET /api/v1/findings/export`: CSV of the filtered findings register (query parameters `q`,
  `status`, `notClosed`, `severity`, `source`, `kind`, `ownerId`, `mine`, `overdue`,
  `businessUnitId`, `assessment` (an `ASM-` number, since G16), `sort`, `dir`), named `findings-register-YYYY-MM-DD.csv`: finding ID, title,
  severity, status, kind, source and reference, classification, owner, identified and target
  dates, the number of remediation actions and links, description, root cause, business impact
  and recommendation. Rows are the findings the caller may see. Requires `finding.export`.
  Audited as `finding.exported`. Since G16 `status` also takes `PROPOSED`, `DISMISSED` and
  `MERGED`, and `notClosed` and `overdue` count only open and in-remediation findings. The
  Assessment Findings page exports through the same route with `source=ASSESSMENT`. Triage has no
  API; it is a server action (see [ASSESSMENT_FINDINGS.md](ASSESSMENT_FINDINGS.md)).
- `GET /api/v1/remediation/export`: CSV of the filtered remediation register (query parameters
  `q`, `status`, `unfinished`, `parent` = `FINDING` or `EXCEPTION`, `ownerId`, `mine`, `overdue`,
  `awaitingValidation`, `sort`, `dir`), named `remediation-register-YYYY-MM-DD.csv`: action ID,
  title, parent type and ID, status, owner, original and current due dates, completion and
  validation dates, and the two estimates, labelled as estimates. An action listed because the
  caller owns it, whose parent the caller cannot see, has no parent ID. Requires
  `finding.export`. Audited as `remediation.exported`.

## Control testing and deficiencies

See [CONTROL_TESTING.md](CONTROL_TESTING.md).

- `GET /api/v1/controls/tests/export`: CSV of the filtered control test register (query
  parameters `q`, `status`, `controlCode`, `testerId`, `mine`, `awaitingMyReview`, `failed`,
  `sort`, `dir`), named `control-tests-YYYY-MM-DD.csv`: test ID, control ID and name, status,
  period, design and operating conclusions, the overall result under the project rule (or
  `NOT_REVIEWED`), sample size, exceptions found, working papers reference, tester, reviewer,
  review date and the deficiency ID (`RECORDED` when the caller cannot see that finding). Requires
  `control.export`. Audited as `control_test.exported`.
- `GET /api/v1/controls/deficiencies/export`: CSV of the filtered control deficiency register
  (query parameters `q`, `status`, `notClosed`, `severity`, `classification`, `unclassified`,
  `retestPending`, `controlCode`, `sort`, `dir`), named `control-deficiencies-YYYY-MM-DD.csv`:
  deficiency ID, title, control and test IDs, severity, status, proposed and final classification
  (`NOT_FINALIZED` until finalized), whether a retest is required and the test that passed it,
  owner, identified and target dates, root cause and impact. Rows are the deficiency findings the
  caller may see. Requires `finding.view` and `finding.export`. Audited as
  `finding.deficiencies_exported`.

Tests, plans, reviews and classifications are made through the application's pages and server
actions only.

## Statement of Applicability

See [STATEMENT_OF_APPLICABILITY.md](STATEMENT_OF_APPLICABILITY.md).

- `GET /api/v1/soa/{id}/export?version={n}`: CSV of published version `n`, named
  `statement-of-applicability-{framework key}-v{n}.csv`, read from the approved record version
  (never rebuilt from the live entries; refused if its hash does not match). Without `version`,
  the working copy, named `...-draft.csv` and labelled "Draft, not approved" in every row.
  Columns: reference, source (Annex A or organization control), title, description,
  applicability, both justifications, implementation status, evidence, controls, responsible
  owner, associated risks, review date, approval status ("Approved by ... on YYYY-MM-DD") and
  version. Titles, requirement text and entry descriptions are left out unless a licence has been
  attested. Risks and evidence the caller may not see are counted ("N not visible to you"), not
  named. The response starts with a UTF-8 byte order mark and is sent with `Cache-Control:
  no-store`. For the same caller and version the bytes are identical on every request. Requires
  `soa.view` and `soa.export`; a statement the caller may not see, or a version that does not
  exist, is reported as not found (404). An invalid `version` is a 400. Audited as
  `soa.exported` with the version, row count, content hash and whether licensed text was
  included.

Statements, entries, links, submissions and decisions are made through the application's pages and
server actions only. The printable page `/soa/{id}/print?version={n}` is a page, not an API
route, with the same permission check; it is audited as `soa.printed`.

Findings, links, proposed risks and remediation changes are made through the application's pages
and server actions only; there is no API for them.

## Assessments

See [ASSESSMENTS.md](ASSESSMENTS.md).

- `GET /api/v1/assessments/export`: CSV of the filtered All Assessments register (query
  parameters `q`, `status`, `open`, `reassessmentDue`, `type`, `ownerId`, `mine`, `overdue`,
  `businessUnitId`, as on the register), named `assessment-register-YYYY-MM-DD.csv`. Columns:
  assessment ID, title, status, type, template and template version, scoring model version,
  classification, crown jewel, owner, lead assessor, business unit, start and due dates, approval
  date, approved score (blank when not scored, never zero), score rule, reassessment date and
  scope. Answers are not exported. Rows are the assessments the caller may see. Cells are built
  with `toCsv`, which neutralises formula injection; the response starts with a UTF-8 byte order
  mark and is sent with `Cache-Control: no-store`. Requires `assessment.view` and
  `assessment.export` (403 otherwise); invalid filters are a 422. Audited as
  `assessment.exported` (record type `AssessmentRegister`) with the filters and row count.

Set-up, assignments, answers, evidence requests, submissions and decisions are made through the
application's pages and server actions only.

## POST /api/v1/search

Global search across the record types the caller may see (G7, ADR-028; see
[GLOBAL_SEARCH.md](GLOBAL_SEARCH.md)). The query is sent in the body so that it never appears in
a URL or an access log.

Request body (JSON, at most 2 KB):

```json
{ "q": "CYB-2026-0001" }
```

`q` is 2 to 200 characters after trimming. Only its letters and digits are used, as up to eight
words that must each start a word in the record.

Response 200, `Cache-Control: no-store`:

```json
{ "data": { "groups": [ { "type": "RISK", "heading": "Risks", "rows": [
  { "type": "RISK", "id": "…", "label": "CYB-2026-0001", "title": "…", "href": "/risks/CYB-2026-0001", "classification": "INTERNAL" }
] } ] } }
```

Groups come in a fixed order (risks, exceptions, policies, controls, evidence, assets, business
processes), hold at most five rows each, and are left out when empty. Each type is searched only
with its view permission and returns only the records its register would show the caller; no
count of other matches is returned. A body that is not JSON, or a `q` that is missing, too short
or too long, returns 422; a body over 2 KB returns 422 as well. A cross-site request is refused
with 403. Searches are not audited, and the query is not logged.

## My Work, notifications and delegation

There are no API endpoints for My Work, notifications, notification preferences, approval
delegations, policy acknowledgements or scheduled jobs (G6). They are used through the
application's pages and server actions only; the scheduled job runs from the command line
(`npm run jobs:run`, see [ADMIN_GUIDE.md](ADMIN_GUIDE.md)).

## Not available

Create, update, assessment and approval endpoints (for risks and exceptions); a single
exception by number; API tokens; webhooks; an OpenAPI document;
rate limiting. See the backlog.
