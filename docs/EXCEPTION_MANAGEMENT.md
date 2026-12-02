# Exception Management

An exception is a formally approved, time-limited deviation from a security policy, standard or
control requirement. This module records the request, assesses the risk of the deviation with
the platform's methodology, routes it for separated approval, and treats it as valid only inside
its dated authorization.

Phase 1 of the plan is delivered: request, assessment, approval, validity and risk links. What
is not built yet is listed at the end and in [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md). The
decisions behind the design are ADR-018 in [DECISION_LOG.md](DECISION_LOG.md).

## Where it lives

| Part | Path |
|---|---|
| Pages | `src/app/(app)/exceptions/**` |
| Server actions | the exception section of `src/app/(app)/actions.ts` |
| API | `src/app/api/v1/exceptions` (list) and `exceptions/export` (CSV) |
| Service | `src/server/domains/exception/service.ts` |
| Pure rules | `lifecycle.ts`, `rules.ts`, `routing.ts`, `policy.ts`, `filters.ts`, `taxonomy.ts` in the same folder |
| Authorization | `canViewException`, `canOnException`, `requireOnException`, `exceptionVisibilityWhere`, `exceptionApprovalBlocker` in `src/server/authz/authorize.ts` |
| Demo data | `prisma/demo-exceptions.ts` |

Navigation: **Risk Management → Exception Management** expands to Exception Register, Create
Exception, My Exceptions, My Approvals (with a count of steps waiting for the signed-in person),
Expiring Exceptions, Overdue Exceptions, Risk Acceptance Records and Audit History. Overview,
Compensating Controls, Remediation Plans, Renewal Requests, Reports and Analytics and
Administration are defined but hidden until built (ADR-011).

## Lifecycle

Workflow version `exception-v1` (`lifecycle.ts`). The transition table lists every state the
specification needs; Phase 1 enables these:

```
DRAFT ──submit──▶ UNDER_REVIEW ──concurrence──▶ PENDING_APPROVAL ──all acceptances──▶ APPROVED or ACTIVE
  │                  │    ▲                          │                                      │
  │                  ▼    │ respond                  ▼                                      ▼ (date passes)
  │            INFORMATION_REQUIRED ◀────────── request information                       EXPIRED
  ▼                  │
WITHDRAWN ◀──────────┴── withdraw (from draft or any review state)
                         reject (any approver) ──▶ REJECTED
```

- **APPROVED** means approved but not yet effective. It is shown as "Approved, not yet
  effective".
- **ACTIVE and EXPIRED are derived from dates** whenever a record is read (`effectiveStatus`). An
  approved exception is active from its effective date. An authorized exception is expired from
  the day after its expiration date; the day of expiry is still inside the authorization. No job
  is needed: the register, the API, the CSV export and the detail page all show an exception as
  expired and not valid on the next day. The next mutation of the record writes the derived
  status with an `exception.status_derived` audit event.
- **Valid authorization** (`isValidAuthorization`) is true only for an active exception whose
  approved effective date is on or before today and whose current expiration date is on or
  after today. It is shown as a separate "Valid" or "Not valid" badge, and is a register filter.
- Renewal, suspension, revocation, closure and the emergency path are Phase 2.

## The request

`/exceptions/new` (or **Request exception** on a risk's Exceptions tab, which links the risk as
"Created From") takes a title and category and creates a draft. The guided form at
`/exceptions/EXC-…/edit` has seven steps. **Save and continue** stores the step; the draft can be
left and resumed at the step reached.

1. Identification and justification: description, business purpose, alternatives considered,
   impact if denied, request source, tags.
2. Policy deviation, scope and ownership: policy reference, requirement, expected and actual
   state, reason, obligations; the exception owner and the accountable risk owner; scope items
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
(`routeApprovals` in `routing.ts`) under the active policy version (`exception-default-v1`).

| Step | Who | When |
|---|---|---|
| 1. Security concurrence | Cyber Risk Manager or CISO | always |
| 2. Business risk acceptance | the named accountable risk owner | always |
| 2. Tier approval (in parallel with acceptance) | Risk Approver or CISO | current residual High |
| | CISO | current residual Critical, or outside tolerance |

If the accountable risk owner also requested or submitted the exception, they cannot accept
their own request: the acceptance step goes to the tier's roles (or Risk Approver or CISO when no
tier applies) and no separate tier step is added.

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

## Risk register integration

- **Request exception** on a risk's Exceptions tab starts a request linked to that risk.
- An exception can be linked to further risks (affects, or introduces) with a rationale, and
  unlinked, from its Related Records tab. Linking requires being able to see the risk; a risk the
  person cannot see is reported as not found. Link and unlink are audited.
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
| Overdue Exceptions | expired (Phase 1 has no renewal, review or remediation dates yet) |
| Risk Acceptance Records | every acceptance record the person can see |
| Audit History | audit events for exception records (requires `audit.view`) |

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
`exception.risk_unlinked` and `exception.exported`. The exception's Audit History tab shows events for the exception and
its child records.

## Demo data

`npm run db:seed` creates 26 fictional exceptions for the demo organization through the domain
services: active (some expiring within 14 days), approved but not yet effective, at each review
stage, information required, draft, expired, rejected and withdrawn, some linked to demo risks.
To place records in the past, the seed passes an earlier date to the services as "now"; the
business dates (submitted, approved, effective, expiry) are therefore in the past, while the
audit events record the real seed time. `npm run db:remove-demo` removes them.

## Not built in Phase 1

Renewal, suspension, revocation, closure and the emergency path; periodic reviews; file upload
and rich text; control testing; remediation plans and tasks; the overview dashboard and charts;
notifications and scheduled processing; policy and category administration (policy v1 is fixed);
business-unit and regional scoping; framework mapping; integrations; AI assistance; PDF and
Excel export; saved views for the exception register.
