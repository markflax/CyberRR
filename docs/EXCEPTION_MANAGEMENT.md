# Exception Management

An exception is a formally approved, time-limited deviation from a security policy, standard or
control requirement. This module records the request, assesses the risk of the deviation with
the platform's methodology, routes it for separated approval, and treats it as valid only inside
its dated authorization.

Phases 1 and 2 of the plan are delivered. Phase 1: request, assessment, approval, validity and
risk links. Phase 2: renewal, suspension, revocation, closure validation, the emergency path,
periodic reviews and reassessment of linked risks. What is not built yet is listed at the end and
in [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md). The decisions behind the design are ADR-018
(Phase 1) and ADR-019 (Phase 2) in [DECISION_LOG.md](DECISION_LOG.md).

## Where it lives

| Part | Path |
|---|---|
| Pages | `src/app/(app)/exceptions/**` |
| Server actions | the exception section of `src/app/(app)/actions.ts` |
| API | `src/app/api/v1/exceptions` (list) and `exceptions/export` (CSV) |
| Service | `src/server/domains/exception/service.ts` |
| Pure rules | `lifecycle.ts`, `rules.ts`, `routing.ts`, `policy.ts`, `filters.ts`, `taxonomy.ts` in the same folder |
| Metrics and overview | `metrics.ts` (registered exception metrics and the overview charts, ADR-029) |
| Reassessment flags | `reassessment.ts` (cleared from the risk assessment service on approval) |
| Authorization | `canViewException`, `canOnException`, `requireOnException`, `exceptionVisibilityWhere`, `exceptionApprovalBlocker` in `src/server/authz/authorize.ts` |
| Demo data | `prisma/demo-exceptions.ts` |

Navigation: **Risk Management → Exception Management** expands to Exception Overview, Exception
Register, Create Exception, My Exceptions, My Approvals (with a count of steps waiting for the signed-in person),
Expiring Exceptions, Overdue Exceptions, Renewal Requests, Risk Acceptance Records and Audit
History, and Remediation Plans (G11): the remediation register limited to exception plan actions,
shown with `finding.view`. Compensating Controls, Reports and Analytics and Administration are
defined but hidden until built (ADR-011).

An exception's Remediation tab shows its **remediation plan**: remediation actions with owners,
due dates, dependencies and independent validation (see
[FINDINGS_AND_REMEDIATION.md](FINDINGS_AND_REMEDIATION.md)). Actions are added by the CISO, Cyber
Risk Manager or Compliance Manager while the exception is not closed, rejected, revoked or
withdrawn. On the Related Records tab, a person who can link risks and create risks can **propose a
risk** from the exception: the risk form opens prefilled from the exception and saving creates a
Draft, unassessed risk linked with the relationship Proposed, which cannot be removed (the E2
remainder, ADR-032).

## Lifecycle

Workflow version `exception-v2` (`lifecycle.ts`; Phase 1 was `exception-v1`). Audit events
record the workflow version they were written under.

```
DRAFT ──submit──▶ UNDER_REVIEW ──concurrence──▶ PENDING_APPROVAL ──all acceptances──▶ APPROVED or ACTIVE
  │                  │    ▲                          │                                      │
  │                  ▼    │ respond                  ▼                                      ▼ (date passes)
  │            INFORMATION_REQUIRED ◀────────── request information                       EXPIRED
  ▼                  │
WITHDRAWN ◀──────────┴── withdraw (from draft or any review state)
                         reject (any approver) ──▶ REJECTED

ACTIVE ──renewal submitted──▶ RENEWAL_PENDING ──approved──▶ ACTIVE (new period)
   │                              │  rejected or withdrawn ──▶ ACTIVE, or EXPIRED by date
   │                              ▼ (date passes)
   │                           EXPIRED ──renewal approved late──▶ ACTIVE (no backdating)
   ├──suspend──▶ SUSPENDED ──reinstate──▶ ACTIVE or RENEWAL_PENDING   (expires by date while suspended)
   ├──request closure──▶ PENDING_CLOSURE_VALIDATION ──close──▶ CLOSED
   │                              └──return──▶ the status it came from (or EXPIRED by date)
   └──revoke (also from APPROVED, RENEWAL_PENDING, SUSPENDED, EXPIRED, PENDING_CLOSURE_VALIDATION)──▶ REVOKED
```

Closure can also be requested from SUSPENDED or EXPIRED.

- **APPROVED** means approved but not yet effective. It is shown as "Approved, not yet
  effective".
- **ACTIVE and EXPIRED are derived from dates** whenever a record is read (`effectiveStatus`). An
  approved exception is active from its effective date. An authorized exception is expired from
  the day after its expiration date; the day of expiry is still inside the authorization. No job
  is needed: the register, the API, the CSV export and the detail page all show an exception as
  expired and not valid on the next day. The next mutation of the record writes the derived
  status with an `exception.status_derived` audit event.
- **Valid authorization** (`isValidAuthorization`) is true only for an active exception (or one
  whose renewal is pending) whose approved effective date is on or before today and whose
  current expiration date is on or after today. An exception awaiting closure validation keeps
  the validity it had: valid only if it was active when closure was requested. A suspended,
  revoked or closed exception is never valid. Validity is shown as a separate "Valid" or "Not
  valid" badge, and is a register filter.
- SUSPENDED also expires by date: a suspension never adds time back.

## The request

`/exceptions/new` (or **Request exception** on a risk's Exceptions tab, which links the risk as
"Created From") takes a title and category and creates a draft. The guided form at
`/exceptions/EXC-…/edit` has seven steps. **Save and continue** stores the step; the draft can be
left and resumed at the step reached.

1. Identification and justification: description, business purpose, alternatives considered,
   impact if denied, request source, tags.
2. Policy deviation, scope and ownership: policy reference, optionally the published Policy
   Library version deviated from (G5, ADR-026; only published versions of the organization, in
   the service and by a trigger), requirement, expected and actual state, reason, obligations; the exception owner and the accountable risk owner; scope items
   (assets, applications, services, identities and so on, with explicit exclusions); data
   classifications, privacy, SOX, internet exposure and crown-jewel flags.
3. Risk assessment: threat scenario and four positions (below).
4. Compensating controls: existing controls from the library, each planned or in place, with
   asserted design and operating effectiveness and an evidence reference; the monitoring
   approach.
5. Remediation and exit: exit strategy, remediation target date, requested effective and
   expiration dates.
6. Supporting documentation: references (kind, title, URL or location). Files are not uploaded.
7. Review and submit.

Category requirements add conditions (for example, a category may require a data
classification, a scope item of a given kind, obligations, or a document kind). The review step
lists every missing item with a link to its step. **The list is produced by the same function
the server runs at submission** (`submissionIssues` in `rules.ts`), returned to the form after
each save.

The risk assessment step is editable only by people with `exception.assess` on the record (CISO,
Cyber Risk Manager and Risk Assessor for any exception; Security Analyst and Business Risk Owner
for their own). Others see it read-only with a note that the cyber risk team completes it.

## Risk assessment

The exception is scored under the active scoring model version, which is stored with the
assessment. See [RISK_METHODOLOGY.md](RISK_METHODOLOGY.md) section 12.

| Position | Meaning |
|---|---|
| Inherent | the deviation with no compensating controls |
| Current residual | with the compensating controls in place today |
| Projected residual | an estimate once planned controls are in place |
| Target | an estimate after remediation ends the exception |

Each is rated separately with the same rule: likelihood × impact, where impact is the highest
rated dimension. Nothing is derived by percentage. Current residual may not exceed inherent;
projected and target may not exceed current residual. Current residual below inherent requires
at least one control in place and asserted effective or partially effective in both design and
operation (with an evidence reference), or a written override rationale. Planned controls
never lower current residual.

Appetite status is evaluated on current residual, with the category's statement if it has one,
and stored at submission. **Approving or accepting the exception never changes it**, and an
accepted exception outside appetite is still shown as outside appetite.

## Approval

At submission the service builds the material content of the request (justification, deviation,
owners, scope, assessment, controls, dates, documents), writes it as an immutable
`ExceptionVersion` with its SHA-256, and routes approval steps for that version
(`routeApprovals` in `routing.ts`) under the active policy version (`exception-default-v2`; the
Phase 2 migration added version 2 to every organization and superseded version 1, which stays
attached to the exceptions approved under it).

| Step | Who | When |
|---|---|---|
| 1. Security concurrence | Cyber Risk Manager or CISO | always |
| 2. Business risk acceptance | the named accountable risk owner | always |
| 2. Tier approval (in parallel with acceptance) | Risk Approver or CISO | current residual High |
| | CISO | current residual Critical, or outside tolerance |

If the accountable risk owner also requested or submitted the exception, they cannot accept
their own request: the acceptance step goes to the tier's roles (or Risk Approver or CISO when no
tier applies) and no separate tier step is added.

An emergency exception has a single step instead (see below). A renewal is routed like the
original request; from the third renewal the CISO must also approve (policy
`renewalEscalation`).

**Non-waivable requirements.** The policy can list requirements no exception may waive
(`nonWaivableRequirements`, matched against the policy or clause reference, ignoring case and
spacing). A request that names one cannot be submitted. The default list is empty: which
requirements are non-waivable is an organization's decision, and policy administration is not
built yet.

Rules enforced by the service, and where noted by the database:

- The requester, submitter and assessor decide no step (service; database check
  `ExceptionApprovalDecision_segregation_of_duties`).
- One decision per person per version, so concurrence and acceptance come from different
  people (service; unique index `ExceptionApprovalDecision_one_per_person_per_version`).
- The decision names the version and its SHA-256 and the record's `rowVersion`; a decision on a
  superseded version or a changed record is refused. Two people deciding at once: one wins, the
  other is told to reload.
- A rationale of at least 10 characters is required (service; database check).
- An approver may attach conditions and may shorten the expiration date, never extend it.
- Rejection by any approver ends the request.
- Any approver may ask for information. The requester edits and resubmits. If nothing material
  changed, review continues on the same version; if anything changed, a new version is created,
  the old version's steps are invalidated, and approval starts again.

When the last step is approved, in the same transaction:

- the exception becomes APPROVED, or ACTIVE if its effective date is today; the approved
  effective date is the requested date or the decision date, whichever is later (no
  backdating);
- the expiration date is the earliest of the requested date, the effective date plus the
  maximum duration, and any shorter date an approver set;
- an `ExceptionAuthorizationPeriod` is written (effective from, expires on, granting version);
- a `RiskAcceptanceRecord` is written: who accepted, under which authority (each step, its
  decider and role), the accepted residual score and rating, the appetite status at acceptance,
  the scoring model, exception and policy versions, conditions and the validity period.

Versions, decisions, authorization periods and acceptance records are append-only for the
runtime database role.

My Approvals (`/exceptions/approvals`) lists steps the signed-in person can decide now, with the
target date (five days after the step became pending, shown, not enforced). The Governance
Approvals page links to it when exception steps are waiting. On the exception's Approvals tab,
a step the person cannot decide shows the reason (for example "Segregation of duties: you
requested this exception.").

## Renewal

There is no automatic renewal. A renewal is a new request for a further period, reviewed and
approved like the original.

- **Request renewal** (the requester, an owner or the cyber risk team, on an active exception
  that is not an emergency exception) records why more time is needed and the remediation
  progress, as an `ExceptionRenewal` in DRAFT. Nothing about the authorization changes.
- The requester then updates the request in the wizard, which shows it as "Renew EXC-…". The
  renewal period starts the day after the current expiration date; that date is fixed. They
  propose a new expiration date (within the maximum duration for the current residual rating,
  counted from the renewal start) and update the assessment, controls and plan as needed.
- **Submit renewal** freezes a new version (reason RENEWAL), routes it and sets the status to
  RENEWAL_PENDING. The current authorization continues unchanged and is still valid until its
  own expiration date. Information requests are not available on a renewal: an approver rejects
  it with their questions and the requester can submit another.
- On approval: a new authorization period and a new risk acceptance record are written; the
  renewal count increases; the first effective date, the original expiration date and the first
  authorization time are kept, so cumulative age stays visible. The period starts the day after
  the previous expiry, or on the approval date if the authorization had already lapsed: a lapse
  is never backdated, and the audit event records the gap in days.
- Rejection or withdrawal leaves the authorization as it was (ACTIVE, or EXPIRED once its date
  has passed). One renewal can be open at a time (database index).
- **Renewal Requests** (`/exceptions/renewals`) lists renewals the person can see, open ones
  first, with the exception's status, validity, current expiry, renewed period and cumulative
  span. The **Renewals and Reviews** tab of an exception shows its renewals, authorization
  periods (with any early termination) and periodic reviews.

## Emergency exceptions

Ticking **Emergency exception** when creating a request puts it on the emergency path:

- A single EMERGENCY_APPROVAL step for the CISO (`emergencyApproverRoles`). The same
  segregation of duties applies. The CISO's decision is the risk acceptance.
- The period is at most the policy's emergency hours (72 by default), counted as the effective
  day plus `ceil(hours / 24) − 1` days, so 72 hours allows an expiry two days after the
  effective date. The database also refuses an emergency exception longer than seven days.
- When it is authorized, a RETROSPECTIVE_REVIEW step is created for the Cyber Risk Manager or
  CISO. The person who approved it cannot review it (one decision per person per version).
  Confirming leaves it in force; rejecting revokes it immediately. Closure cannot be validated
  while the review is pending.
- Emergency exceptions cannot be renewed; a longer need is a new, standard request. The
  emergency flag cannot be changed once the exception has been authorized (database trigger).

## Suspension and revocation

- **Suspend** (Cyber Risk Manager or CISO) an active exception, or one with a renewal pending,
  with a reason. It is not a valid authorization while suspended and its expiration date does
  not move. **Reinstate** returns it to ACTIVE (or RENEWAL_PENDING); it is refused once the
  exception has expired while suspended. A pending renewal cannot be decided while suspended.
- **Revoke** (CISO only) is final. The authorization ends today: each running or future
  authorization period gets an `ExceptionPeriodTermination` (reason, date, by whom, note), open
  approval steps are invalidated and an open renewal is cancelled. Periods themselves are not
  edited.

## Closure

- **Request closure** (anyone who may edit the exception) on an active, suspended or expired
  exception with no open renewal, with a summary of the remediation and an evidence reference.
  The status becomes PENDING_CLOSURE_VALIDATION and the previous status is kept.
- **Validate closure** (Cyber Risk Manager or CISO) by someone who is not the person who asked
  for closure, the requester or the exception owner (service; database check
  `Exception_closure_validation_segregation_of_duties`). **Close** ends the exception and
  terminates its running periods; **Return** sends it back to its previous status (or EXPIRED
  if its date has passed meanwhile) and clears the closure request.
- Closure does not change linked risks.

## Periodic review

Each authorized exception has a next review date: the category's review frequency (90 days by
default) from authorization, never after the expiration date. **Record review** (Cyber Risk
Manager or CISO for any exception; Security Analyst, Business Risk Owner or Control Owner for
their own) on an active, suspended or renewal-pending exception records an outcome (continue,
action required, recommend closure, recommend revocation), notes and the next review date,
which must fall after today and on or before expiry. Reviews are append-only. An exception whose
review date has passed is "Review overdue": shown on the exception and in the register, and
counted by the Overdue Exceptions list.

## Reassessment of linked risks

When an exception is authorized (including by renewal), and when a risk is linked to an exception
that is currently valid, each linked risk whose approved residual is lower than the exception's
current residual, or which has no approved assessment, is flagged for reassessment on the link,
with the reason. The flag is shown on the risk page (above the tabs, and on its Exceptions tab,
counted across all links so the risk owner learns of it even when the exception is restricted),
on the exception's Related Records tab, and as a register filter. The risk's scores are never
written by an exception. Approving a new assessment of the risk clears its flags; flagging and
clearing are audited on both records.

## Risk register integration

- **Request exception** on a risk's Exceptions tab starts a request linked to that risk.
- An exception can be linked to further risks (affects, or introduces) with a rationale, and
  unlinked, from its Related Records tab. Linking requires being able to see the risk; a risk the
  person cannot see is reported as not found. Link and unlink are audited. The Related Records
  tab lists only the linked risks the person can see and says how many more are linked (G2,
  ADR-023).
- A risk's **Exceptions** tab lists the linked exceptions the person can see, with status,
  validity, residual rating and expiry, and says how many linked exceptions are not visible to
  them.
- An exception never changes a risk's scores, ratings, appetite status or lifecycle. A risk's
  position changes only through an approved risk assessment.

## Register and lists

The register (`/exceptions/register`) follows the risk register: search on number, title,
policy reference and description; filters for status (as of today), validity, residual rating
(including Unassessed), appetite status, category, owner and business unit; sort; paging; and
the filters in the URL. **Export CSV** exports the filtered list (requires `exception.export`,
audited, formula-safe). The other lists are the register with a fixed filter:

| List | Filter |
|---|---|
| My Exceptions | requested, owned (any owner field) or assessed by me |
| Expiring Exceptions | valid and expiring within the policy's window (30 days) |
| Overdue Exceptions | expired, or with a periodic review overdue |
| Renewal Requests | renewals of exceptions the person can see, open first |
| Risk Acceptance Records | every acceptance record the person can see |

The register also filters on Emergency and Periodic review (overdue), and from links on
"expired or review overdue" and "linked risk needs reassessment". Links from the overview add
filters shown as removable chips: legal entity, geography, awaiting a decision, crown jewel
scope, SOX relevant, residual likelihood and impact, request, authorization start, approval and
closure date ranges (whole UTC days), approved at least once, ever authorized, renewed at least
n times, and closure outcome (after validation, on time, after expiry). The CSV export adds Emergency,
Next review and Review overdue columns.
| Audit History | audit events for exception records (requires `audit.view`) |

## Overview

`/exceptions/overview` (requires `exception.view`) shows 19 registered metrics and the charts the
exception dashboard specification calls for, each linked to the register rows it counts, with
global filters. Active authorizations are counted apart from requests, expired, closed and
rejected exceptions; ratios show their numerator and denominator; figures without a data source
yet are listed as unavailable. Definitions and the reconciliation rule are in
[METRICS_AND_DASHBOARDS.md](METRICS_AND_DASHBOARDS.md).

## Access

| Permission | Granted to (scope) |
|---|---|
| `exception.view` | every role; limited by classification clearance, except that the parties to an exception always see it |
| `exception.create` | CISO, Cyber Risk Manager, Security Analyst, Business Risk Owner, Risk Assessor, Control Owner, Treatment Owner |
| `exception.edit` | CISO, Cyber Risk Manager (any); Security Analyst, Business Risk Owner, Risk Assessor, Control Owner, Treatment Owner (their own) |
| `exception.assess` | CISO, Cyber Risk Manager, Risk Assessor (any); Security Analyst, Business Risk Owner (their own) |
| `exception.securityReview` | CISO, Cyber Risk Manager |
| `exception.accept` | CISO, Risk Approver (any); Business Risk Owner (as the named owner) |
| `exception.export` | the roles that hold `risk.export` |
| `exception.suspend` | CISO, Cyber Risk Manager (suspend and reinstate) |
| `exception.revoke` | CISO |
| `exception.validateClosure` | CISO, Cyber Risk Manager |
| `exception.review` | CISO, Cyber Risk Manager (any); Security Analyst, Business Risk Owner, Control Owner (their own) |

The retrospective review of an emergency exception uses `exception.securityReview` and the
policy's retrospective review roles. Withdrawing a renewal is open to the requester, the
exception owner, the person who started the renewal and holders of `exception.suspend`.

The parties to an exception are the requester, the five named owners (exception, business,
accountable risk, technical and control owner) and the assessor.
Exceptions are Confidential by default. An exception the person may not see is reported as not
found, including through the API and on risk pages.

## Audit

Every mutation writes an audit event in its transaction: `exception.created`,
`exception.draft_saved`, `exception.submitted`, `exception.resubmitted`,
`exception.information_requested`, `exception.information_provided`, `exception.withdrawn`,
`exception.step_decided`, `exception.concurrence_given`, `exception.risk_accepted`,
`exception.rejected`, `exception.approved`, `exception.status_derived`, `exception.risk_linked`,
`exception.risk_unlinked`, `exception.exported`, and from Phase 2 `exception.renewal_started`,
`exception.renewal_submitted`, `exception.renewal_rejected`, `exception.renewal_withdrawn`,
`exception.renewed` (with the gap and cumulative age), `exception.suspended`,
`exception.reinstated`, `exception.revoked`, `exception.closure_requested`,
`exception.closure_returned`, `exception.closed`, `exception.retrospective_review_completed`,
`exception.reviewed`, `exception.reassessment_flagged` and `exception.reassessment_resolved`
(with `risk.reassessment_flagged` and `risk.reassessment_resolved` on the risk). The exception's Audit History tab shows events for the exception and
its child records.

## Evidence

The Documentation and Evidence tab holds the evidence for an exception, in the shared library
described in ADR-020 and, since G4, the Evidence Library ([EVIDENCE_LIBRARY.md](EVIDENCE_LIBRARY.md),
ADR-025). Phase 1 text references stay on the tab as "Supporting references".

- **Add:** a file, a note (Markdown subset, never HTML) or an external link, with a document
  type (the `ExceptionDocumentKind` values), a title, optional description and labels, and a
  classification that is never lower than the exception's. A cyber risk manager or the CISO can
  mark a document required and set a retention date. Anyone who can edit the exception can add.
  Each document has an `EVD-` number and optional catalog details (type, source, owner, period,
  valid-until date).
- **Link existing:** a document already in the library (for example a control's operating
  evidence) can be linked to the exception with a document type, if it is classified at or above
  the exception. The card says how many records it supports.
- **Files:** PDF, PNG, JPEG, Word, Excel, PowerPoint, text, CSV, Markdown, JSON and log files up
  to 10 MiB. The type is decided from the content and must match the name; macro-enabled Office
  files, HTML, SVG and executables are refused. The SHA-256 is stored and checked on download.
  With `CLAMAV_HOST` set, files are scanned and infected or unscannable files are refused;
  otherwise they are stored NOT_SCANNED and marked as such.
- **Versions:** a document changes only by adding a version, with a required change note.
  Earlier versions stay available. A version's classification cannot be lower than the previous.
- **Supersede:** the cyber risk manager or CISO can supersede a document with a reason unless it
  is required or under legal hold. Nothing is deleted.
- **Completeness:** each category can require kinds of document; the tab shows each as present,
  present but unscanned, reference only, expired, rejected in review, or missing. Expired and
  rejected documents do not count. This does not gate approval.
- **Visibility:** a person sees a document if no version is above their clearance, or if they
  uploaded or own it. Hidden documents still count toward completeness and the page shows how many are
  hidden.
- **Frozen:** rejected, withdrawn, revoked and closed exceptions accept no new documents or
  versions. A document linked to such an exception also takes no new versions from any other
  record (G4). Legal hold and retention can still be changed.
- **Review:** documents are reviewed in the Evidence Library by someone other than the uploader;
  the card shows the review state and expiry.
- **Comments:** the Activity tab merges audit events and comments. Comments are append-only; a
  comment can reference the one it corrects. Since G2 they go through the shared comment service
  and the record registry (ADR-023), which risks use as well.
- **API:** `GET` and `POST /api/v1/exceptions/{number}/evidence`, `POST
  /api/v1/exceptions/{number}/evidence/{id}/versions` and `GET
  /api/v1/exceptions/{number}/evidence/{id}/versions/{version}` for downloads (see
  [API_DOCUMENTATION.md](API_DOCUMENTATION.md)).
- **Audit:** `exception.evidence_added`, `exception.evidence_version_added`,
  `exception.evidence_controls_changed`, `exception.evidence_superseded`,
  `exception.evidence_downloaded`, `exception.comment_added`, and, for the file itself,
  `file.uploaded`, `file.downloaded` and `file.upload_refused`.
- **Permissions:** `exception.evidenceManage` (CISO and cyber risk manager, any scope) and
  `exception.comment`; adding evidence uses `exception.edit`.

## Demo data

`npm run db:seed` creates 26 fictional exceptions for the demo organization through the domain
services: active (some expiring within 14 days), approved but not yet effective, at each review
stage, information required, draft, expired, rejected and withdrawn, some linked to demo risks.
After authorization, some go further, as of the seed run: one renewed, one with a renewal
awaiting the owner's acceptance, one suspended, one awaiting closure validation, one closed, one
revoked, two with a recorded review, and one emergency exception with its retrospective review
pending. To place records in the past, the seed passes an earlier date to the services as "now";
the business dates (submitted, approved, effective, expiry) are therefore in the past, while the
audit events record the real seed time. `npm run db:remove-demo` removes them.

## Not built yet

Control testing; reports and figures as of a past date; email and Teams reminders (in-app
reminders for expiry, reviews and approval targets arrived with G6; statuses are still derived when
read); administration of the exception routing policy and
categories (the exception policy versions are fixed; the Policy Library of G5 holds the governed
documents an exception deviates from, not the exception routing policy); framework mapping; integrations; AI
assistance; PDF and Excel export. Saved views and a column choice for the exception register
came with the shared record kit (G2, ADR-023).

These are no longer scheduled as exception phases E4 to E9. They are built as shared platform
phases, and the exception module is their first consumer (see
[GRC_PLATFORM_PLAN.md](GRC_PLATFORM_PLAN.md) section 6.1):

| Exception phase | Platform phase |
|---|---|
| E4 control testing, remediation plans | G11 (findings and remediation actions, delivered, ADR-032), G12 (control testing, delivered, ADR-033) |
| E5 business-unit and regional scoping | G1 (delivered, ADR-022) |
| E6 overview, saved views, snapshots and as-of validity, reports, My Work widget | G2 (saved views, delivered), G6 (My Work, delivered), G8 (overview, delivered, ADR-029), G27, G32 |
| E7 notifications, reminders, scheduled sweep | G6 (delivered: in-app reminders; there is no sweep, because statuses are derived) |
| E8 policy and category administration | after G5 (delivered: the Policy Library and the approval engine, ADR-026) and G10 |
| E9 integrations, AI, audit hash chain, hardening | G20, G36 to G38, G41 |

## Failed compensating control tests (G12)

When a reviewed test of a control fails, every exception that requires that control as a
compensating control and is not closed, rejected, revoked or withdrawn is flagged: the
exception's Controls tab names the failed test. The flag stays after a passing retest; whether
the exception is still acceptable is decided by the people reviewing it. The flag is audited on
the exception. See [CONTROL_TESTING.md](CONTROL_TESTING.md).
