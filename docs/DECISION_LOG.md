# Decision Log

Architecture decision records. Add a new entry rather than rewriting an old one; mark a
superseded entry and link its replacement.

---

## ADR-001: Standalone repository

**Status:** accepted (owner's decision)

**Decision.** Build in a new repository at `/Users/mflax/cyber-risk-platform`, ignoring the
earlier MVP and leaving its database (`risk_register`) untouched.

**Consequence.** Nothing is migrated from the MVP. No shared code or data.

---

## ADR-002: Modular monolith on Next.js

**Status:** accepted

**Context.** One team, one deployable, strong need for consistent authorization and audit.

**Decision.** A single Next.js App Router application with domain modules under
`src/server/domains`, server components for reads and server actions for writes.

**Alternatives.** Separate API service and SPA; microservices. Both add deployment and
consistency cost with no Phase 1 benefit.

**Consequence.** Domain services are plain functions taking a `RequestContext`, so they could be
moved behind a separate API later.

---

## ADR-003: PostgreSQL with Prisma, two database roles

**Status:** accepted

**Decision.** PostgreSQL 16 via Prisma 7 and the `pg` adapter. A schema-owning migration role and
a DML-only runtime role.

**Reason.** Relational integrity, check constraints, partial unique indexes and triggers are all
needed for governance rules. Separating roles lets the database refuse changes to audit history
even if application code is wrong.

**Consequence.** Some rules live in hand-written SQL in a migration, outside the Prisma schema.

---

## ADR-004: next-auth with Entra ID, and a guarded development sign-in

**Status:** accepted

**Decision.** JWT sessions holding only the user id. Entra ID for real sign-in, with users
pre-provisioned. A development provider that selects a persona, available only when explicitly
enabled and not in production.

**Reason.** Testing role behaviour needs many personas without a directory tenant. Reading roles
from the database on each request makes revocation immediate.

**Consequence.** The Entra path is untested until a tenant is available. One extra query per
request.

---

## ADR-005: Authorization as a flat permission table with scope and clearance

**Status:** accepted

**Decision.** Roles map to permissions with scope `any` or `party`, plus a classification
clearance per role, all in one file. Record-level checks in domain services; unseen records are
reported as not found.

**Alternatives.** A policy engine; database row-level security. Deferred as heavier than needed.
Row-level security remains a candidate for defence in depth.

**Consequence.** The whole policy can be unit tested exhaustively. Role changes are code changes
until an administration feature exists.

---

## ADR-006: Residual risk is assessed, not derived

**Status:** accepted (specification requirement)

**Decision.** Inherent, residual and target are separate human assessments scored by the same
rule. The engine has no function that reduces inherent by control strength. Lower residual
requires an effective control with evidence, or a recorded override.

**Reason.** A percentage reduction gives false precision and lets a control's mere existence
lower reported risk.

---

## ADR-007: Versioned methodology with no recalculation

**Status:** accepted (specification requirement)

**Decision.** Each assessment stores its scoring model version. Approved assessments are
immutable. A new version affects only new assessments.

**Consequence.** The register can hold risks scored under different versions; the version is
shown with the score.

---

## ADR-008: Approved position snapshotted onto the risk

**Status:** accepted

**Decision.** On approval, copy scores, ratings, appetite status and strategy to the `Risk` row.

**Reason.** The register and dashboard filter and count on one table using one filter
definition, which keeps dashboard numbers and drill-down lists identical.

**Consequence.** Denormalized data that must only be written in the approval transaction.

---

## ADR-009: Append-only audit enforced in the database

**Status:** accepted

**Decision.** Audit events are written in the same transaction as the change. Triggers block
update, delete and truncate; the runtime role has those privileges revoked.

**Limit.** The schema owner or a superuser can bypass this. It is described as tamper-resistant,
not tamper-proof. A hash chain or external log shipping is backlog.

**Consequence.** Removing demo data needs the migration role and a deliberate, transactional
trigger bypass, confined to `scripts/remove-demo-data.ts`.

---

## ADR-010: Workflow and approval tiers defined in code for Phase 1

**Status:** accepted, to be revisited in Phase 2

**Decision.** Lifecycle transitions (`default-v1`) and the approval rule (CISO for Critical or
outside tolerance) are code, with the workflow version recorded in audit events.

**Reason.** A configurable workflow engine is a large feature; fixing the first version in code
allows the slice to be completed and tested. The current version is `default-v2`; see ADR-013.

---

## ADR-011: Unbuilt modules hidden by navigation flags

**Status:** accepted (specification requirement)

**Decision.** The full navigation is declared once with an `enabled` flag per item. Only enabled
items are rendered. Missing metrics are shown as unavailable with a reason.

---

## ADR-012: Treatment of the research proposal

**Status:** accepted

**Context.** Section 6 of `RESEARCH_AND_BENCHMARKS.md` proposes a full-product data model,
workflow rules and reports. It was written before implementation by an automated research pass,
and its citations have not been individually verified.

**Decision.** Treat it as input to the backlog, not as the design.

*Adopted in Phase 1*

- Owner separated from the security risk manager on the risk record.
- No "ignore" response: a treatment strategy is required to submit an assessment.
- Segregation of duties on approval.
- Design and operating effectiveness recorded separately for each control.
- Append-only audit with before and after values.
- Tenant-held scale configuration, stated as a project default and not a NIST threshold.
- Breaches without an open treatment surfaced as a dashboard metric (a simpler form of the
  proposed implicit-acceptance flag).

*Adopted in a different form*

- Organization hierarchy as legal entity, region and business unit rather than a single
  `OrgUnit` tree.
- Assessment stages held as columns on one `RiskAssessment` per assessment, rather than one
  snapshot row per stage.

*Deferred to the backlog*

- Quantitative fields (likelihood percentage, monetary impact, three-point estimates, Open FAIR
  factors).
- The 34-field risk detail record and CSRR/RDR export formats.
- Business impact analysis register; system and asset records.
- Formal acceptance records, POA&M, exceptions.
- Control tests with method and deficiency severity; evidence artifacts with hashes.
- Framework catalogs loaded into the product.
- Incident records, materiality assessment and disclosure deadline tracking.
- Enterprise roll-up with correlation groups; positive (opportunity) risks.
- Blocking closure without a response, and automatic escalation states.

*Not adopted*

- Nothing has been rejected outright. Regulatory deadline calculations and SOX-specific rules
  will need verification against primary sources and legal review before being built.

**Consequence.** Table and field names in the research proposal do not match the code. The
implemented design is in `ARCHITECTURE.md` and `DATABASE_SCHEMA.md`.

---

## ADR-013: Treatment completion, closure and what counts as open risk

**Status:** accepted

**Decisions.**

1. Treatment completion is self-reported and separately validated. Validation needs
   `risk.review` and cannot be done by the treatment owner or the person who reported
   completion (service rule and database constraint). The treatment owner cannot change their
   own due date or cancel their own treatment.
2. Treatment progress never changes a rating or appetite status. Only an approved assessment
   does. A risk whose treatment is validated therefore still counts as a breach until it is
   reassessed.
3. The original due date is never overwritten. Changes go to `currentDueDate` with a row in
   `TreatmentDueDateChange`; "overdue" is measured against the current date.
4. Closed risks are excluded from all open-risk figures and from the default register view
   through one filter rule (`riskFilterWhere`), so the dashboard and register cannot disagree.
   The "Total open risks" metric keeps its key `activeRisks`.
5. Closing is limited to the CISO, from Monitoring, with a reason, and not by the risk owner.
6. Workflow version becomes `default-v2` (adds Treatment In Progress → Monitoring).

**Alternatives not taken.** Letting completion reduce the residual rating automatically
(contradicts the rule that residual is assessed, not derived). Counting closed risks in totals
(would overstate current exposure). Requiring a second approver for closure (deferred; listed
as a limitation).

**Consequence.** Before this change the totals included any risk in Closed; none existed, so no
reported figure changed.

---

## ADR-014: CSV import: check first, all or nothing, one file once

**Status:** accepted

**Decisions.**

1. Import is two steps on the server. The check parses and validates every row, reports every
   problem with its line and column, and writes nothing. The import repeats the same checks and
   creates every risk in one transaction, or none.
2. The import is identified by the SHA-256 of the file. Import is refused if the file differs
   from the one that was checked, and a file that has been imported cannot be imported again
   (unique hash per organization, in the database as well as the application).
3. Imported risks use the ordinary creation path and so start as Draft with no assessment. An
   owner, if given, is recorded only. Import cannot set a rating, approval or treatment.
4. Permission: `risk.import`, granted to the CISO and Cyber Risk Manager, plus the `risk.create`
   and `risk.assignOwner` rights it depends on. Owner lookups are by email within the
   organization.
5. Limits: 512 KB, 500 risks, `.csv` only. Columns are fixed and names are matched without regard
   to case or spacing. Unknown or duplicate columns are refused rather than ignored.
6. Each risk is audited as `risk.created` with `sourceSystem` `csv-import` and the batch id; the
   batch itself is audited as `import.committed` with the file name, hash and risk numbers.

**Alternatives not taken.** Importing valid rows and reporting the rest (rejected: the register
would then depend on which rows a person happened to fix). Matching categories by identifier
(rejected for now: names are what people have in a spreadsheet; exact names are listed on the
page). Allowing re-import of an edited file under the same name (rejected: the hash, not the
name, identifies a file, and an edited file is a different file).

**Consequence.** A file is a batch, and the batch is the unit that can be reviewed in audit
history. The hash check is a guard against accidents and retries, not a control on what is
imported; that is the role's responsibility.

## ADR-015: Methodology and appetite change by proposal, approval and supersession

**Status:** accepted

**Decisions.**

1. Editing is proposing. A change to the scoring methodology or to an appetite statement is stored
   as a new version in `PENDING_APPROVAL`. Nothing in force changes until it is approved. The
   content of a version or statement is never edited, because approved assessments refer to it;
   only its status moves, from pending to active or rejected, and from active to superseded.
2. Approval belongs to a different person with `methodology.approve`, which only the CISO holds.
   The proposer cannot approve or reject their own change. The service enforces this, and the
   database refuses an approval or rejection recorded against the proposer.
3. Activation supersedes the version or statement in force for the same scope in the same
   transaction. The database allows one active version per scoring model, one active statement per
   scope (enterprise, or each category) and one pending proposal per scope. A status and the
   active flag must agree.
4. Scoring changes are limited to level labels and definitions and the three rating thresholds.
   The five levels keep their values, and the top band always ends at the maximum score. This keeps
   the matrix shape fixed, so a rating means the same thing across the versions an organization
   compares.
5. The appetite preview is a simulation. It evaluates each scored, open risk the caller can see
   under the statements in force and again under the proposal, and lists those whose appetite
   status would change. It writes nothing. The result is labelled as simulated and says that
   risks the caller cannot see are not counted, and that approved positions keep their recorded
   status until they are reassessed.
6. Permissions: `methodology.edit` for the CISO and the Cyber Risk Manager; `methodology.approve`
   for the CISO. The System Administrator has no methodology rights. Configuring how the
   organization judges risk is a governance decision, not an administration task.
7. The change summary is kept on the version or statement. The proposal's rationale and the
   decision's rationale are kept in the audit trail, with the actor and time.

**Alternatives not taken.** Editing a version in place (rejected: approved assessments refer to
it). A saved draft before proposal (rejected for now: a pending proposal already supports review).
Approval tiers by impact (deferred to Phase 2; the existing tiers in code are unchanged). Changing
the number of levels or the top score (rejected: it would make ratings incomparable across
versions). The `DRAFT` value exists in the enumeration but the current code does not use it.

**Consequence.** A scoring change applies to assessments started after it takes effect; an
assessment in progress keeps the version it started with. An appetite change applies to
assessments submitted after it takes effect, and the statement is recorded at submission.
Existing positions show what they were approved with until they are reassessed, which
keeps the register honest about history. A pending proposal blocks another proposal for the same
scope until someone decides it. The proposer cannot withdraw it, so a second approver must reject
it.

## ADR-016: Point-in-time position snapshots

**Status:** accepted

**Decisions.**

1. A snapshot is captured on demand by a person with `snapshot.capture` (the CISO and the Cyber
   Risk Manager). Scheduled capture is not built: it needs a job runner and a service identity
   that the platform does not have, and an unattended capture would have no accountable person
   for the audit event. It is a follow-up.
2. Capture reads the dashboard figures and every non-archived risk through one transaction at
   repeatable-read isolation, and writes the snapshot, its rows and the `snapshot.captured` audit
   event in that transaction. The figures and the rows therefore describe the same moment. To
   run the dashboard inside that transaction, `computeDashboard` takes a client; with a
   transaction client its queries run one at a time, as one connection allows.
3. A snapshot is a record, not a view. Figures are stored as computed; rows are copied. Nothing
   recalculates a snapshot, and the runtime role cannot update or delete one.
4. The metric definitions are fingerprinted (`METRICS_VERSION`, a hash of each metric's key,
   calculation and filter). Two snapshots are subtracted only when their fingerprints match;
   otherwise the values are shown side by side. A metric absent from a snapshot is shown as not
   captured, never as zero.
5. Rows hold no classification, and they carry every risk's title. To avoid exposing a Restricted
   title to a lower-cleared reader, capture is refused when any risk is hidden from the caller,
   and viewing and comparing require Restricted clearance as well as `snapshot.view`. Adding a
   classification column so lower-cleared roles could view filtered snapshots is a follow-up.
6. In comparison, a risk that was unassessed and is now rated is "newly assessed"; one that was
   rated and is no longer assessed is "no longer assessed". Neither is an improvement or a
   deterioration, and the second is not treated as low.
7. The comparison with the current register reads the register at that moment and writes
   nothing. Reading and comparing snapshots is not audited, as with the dashboard.

**Alternatives not taken.** Recomputing a past position from audit history (rejected: the audit
trail does not hold every field that feeds a figure, and a recomputation could silently differ
from what was reported). Storing a snapshot as one JSON document (rejected: per-risk rows allow
comparison and later reporting by field).

**Consequence.** Snapshots exist only where someone captured them. Period comparison between
two moments is possible only if both were recorded.

## ADR-017: Personal saved views and My Workspace

**Status:** accepted

**Decisions.**

1. Saved views are personal. A view belongs to one user, and only that user can list or delete
   it; another person's view, or one in another organization, is reported as not found. There
   are no shared or team views and no administrator access. A shared view would need its own
   permission, a rule for who may edit it, and a decision about whether sharing a filter is
   sharing a risk list. The backlog scope (my risks, my assessments, my approvals, my
   treatments) is personal, so shared views are a follow-up, not a gap in this item.
2. A view stores the register's filters, sort and direction as canonical URL parameter strings,
   validated by the register's own filter schema when saved and again when read. It stores no
   record identifiers and grants no access: applying it runs the register query under the
   caller's own organization, visibility and clearance. A stored query that stops validating
   (for example after a filter is retired) is shown as not usable and can be deleted; it is not
   applied.
3. Any role that can view the register can keep views. No new permission was added, because a
   view reads nothing the register would not already show that person.
4. Creating and deleting a view are audited in the same transaction. The audit event holds the
   view's name and filters, including any search text the person typed. Renaming is not built;
   delete and save again.
5. A person may keep 25 views. The limit and the case-insensitive name check run under a row
   lock on the user, so simultaneous saves cannot pass both; the database backs the name rule
   with a unique index on `(userId, lower(name))` and the shape rules with check constraints.
6. My Workspace is a read-only composition. It calls `listMyRisks`, `listMyAssessments`,
   `listMyApprovals` and `listMyTreatments`, one in each owning domain's service, so each
   list applies that domain's organization scoping, record visibility and permission rules. The
   workspace module adds only pure grouping and labelling (`workspace/rules.ts`). It writes
   nothing and is not audited, as with the register and the dashboard.
7. "Mine" is defined from named relationships, not from roles:
   - Risks: the person is accountable owner, executive sponsor or risk manager, and the risk is
     open (not closed or archived).
   - Assessments: the person is the assessor of a draft, of one awaiting approval, or of the
     latest assessment of a risk that was returned.
   - Approvals: pending requests the person may decide now, using `approvalBlocker`, the same
     function the approvals page and the decision use, so a request the person assessed,
     submitted or owns is never offered; and pending requests the person submitted.
   - Treatments: unfinished treatments the person owns, and completed treatments awaiting
     validation that the person may validate under the treatment rules (not their own, not
     reported by them).
8. Counts are complete; each list shows 25 rows. Unassessed risks are counted separately and
   shown as unassessed; risks outside appetite are counted whatever their strategy, including
   Accept.

**Alternatives not taken.** Storing the view's result (rejected: it would go stale and could
outlive a change of access). Putting the workspace queries in one new module that reads the
other domains' tables (rejected: it would duplicate each domain's visibility rules; the
architecture has domains call each other through exported service functions). A separate
`workspace.view` permission (rejected: it would grant nothing the register does not).

**Consequence.** A treatment owner whose clearance is below a risk's classification does not
see that treatment in the workspace, consistent with the existing refusal to let them act on it.
The workspace reads at most 500 pending approvals, 200 assessments and 25 rows of each other
list per request.

## ADR-018: Exception management on existing primitives, with version-bound approval and read-time expiry

**Status:** accepted

**Context.** The exception management specification asks for its own workflow engine, audit
tables, roles and background processing. The platform already has a scoring engine, appetite
evaluation, a controls library, an append-only audit log, a permission table with record scope
and classification, and a rule that nothing depends on a job (ADR-016). Mark accepted decisions
D1 to D6 of the plan: Exception Management as an expandable item under Risk Management; security
concurrence then business risk acceptance with a tier approver; no new roles; Confidential by
default; business-unit scoping deferred; the specification's durations and a shared Privacy
impact dimension.

**Decisions.**

1. **One domain on existing primitives.** Exceptions are a new domain
   (`src/server/domains/exception`) that calls the scoring engine, appetite evaluation, the
   controls library and the risk service through their exported functions. It reuses `Control`
   for compensating controls, `AuditEvent` for history and `RoleKey` for roles. There is no
   separate exception audit table and no generic workflow engine: the lifecycle is a versioned
   pure table (`exception-v1`), and the configurable parts (durations, approver roles, target
   days) are a policy document in `ExceptionPolicyVersion`, validated by Zod, whose version is
   stored on every step and acceptance record. Policy v1 is fixed until the administration phase.
2. **Approval is bound to an immutable version.** Submission writes the material content as an
   `ExceptionVersion` with its SHA-256, and every step and decision references that version.
   A decision on a superseded version, or on a record changed since the approver opened it, is
   refused. A resubmission that changes anything material creates a new version, invalidates
   the old version's steps and routes again; a resubmission with no material change continues
   on the same version. Versions, decisions, authorization periods and acceptance records are
   append-only for the runtime role (privileges revoked; no trigger, so the migration role can
   still remove demo data).
3. **Separated concurrence and acceptance.** Security concurrence (Cyber Risk Manager or CISO)
   comes first; the named accountable risk owner accepts, with a tier approver in parallel
   (High: Risk Approver or CISO; Critical or outside tolerance: CISO). Nobody who requested,
   submitted or assessed the exception decides any step, and one person decides at most one
   step per version. Both rules are enforced in the service and in the database. An owner who
   requested or submitted the exception is replaced by the tier's roles rather than skipped.
4. **Expiry is enforced when read.** `effectiveStatus` and `isValidAuthorization` derive active
   and expired from the approved dates and today's date (UTC). The register filters express the
   same rules as SQL date predicates, so lists, counts, the API and exports are correct even if
   no process has updated the stored status. The day of expiry is inside the authorization. The
   next mutation of a record writes the derived status with an audit event. No scheduled job is
   introduced; ADR-016 stands.
5. **No backdating and no extension by approvers.** The authorization starts on the requested
   date or the decision date, whichever is later, and ends on the earliest of the requested
   date, the policy maximum for the current residual rating (and the category's limit), and any
   shorter date an approver set.
6. **An exception never changes a risk.** Linked risks keep their approved scores and appetite
   status. Accepting an exception does not change the exception's own appetite status either;
   an accepted exception outside appetite stays outside appetite.
7. **Navigation children.** `NavItem` gained `children`, a per-item permission and a count key.
   Children are rendered only when built and only when the person holds the permission. The
   parent shows the waiting-approval count while collapsed.
8. **A linked-but-hidden count on risk pages.** A risk's Exceptions tab says how many linked
   exceptions the person cannot see. This discloses that such exceptions exist, but only to
   someone who can already see the risk, and reveals nothing about them; it avoids a risk owner
   concluding that no exception touches their risk.
9. **Demo records in the past.** The demo seed calls the services with an earlier "now" so it
   can show exceptions that were approved months ago or have expired. The business dates are
   therefore in the past while audit events carry the real seed time. This applies only to the
   seed; the server actions always use the real time.

**Alternatives not taken.** A generic workflow engine (rejected: framework-level, needs its own
ADR, and the lifecycle is not configurable in the specification's own terms beyond what the
policy document covers). A separate exception audit table (rejected: two logs, two protection
checks). Computing residual risk from inherent and control effectiveness (rejected: residual is
assessed, never derived). A nightly expiry job (rejected: validity would be wrong between runs,
and ADR-016 has no service identity to run it as). New roles for security reviewer and approver
(rejected by D3: existing roles cover them).

**Consequence.** The stored status of an exception can lag its effective status until the record
is next changed; anything that reads the stored column directly, rather than through the
service or `exceptionFilterWhere`, would be wrong. The demo removal script must clear an
exception's version references before deleting versions, and sets the status to Withdrawn to
satisfy `Exception_authorized_requires_dates` while doing so; it runs as the migration role on
demo organizations only.

---

## ADR-019: Exception lifecycle after authorization (Phase 2)

**Status:** accepted

**Context.** Phase 2 of the exception plan adds renewal, suspension, revocation, closure
validation, the emergency path, periodic reviews and reassessment of linked risks. ADR-018's
principles stand: approval is bound to a version, expiry is derived when read, no job runs, and
an exception never changes a risk's scores.

**Decisions.**

1. **A renewal is a new approved version, not an extension.** Starting a renewal records the
   justification and progress in `ExceptionRenewal` and makes the working copy editable; the
   authorization is unchanged. Submission freezes a version with reason RENEWAL and routes it
   like the original. Approval writes a new authorization period and a new acceptance record and
   increments the renewal count; the first effective date, original expiration date and first
   authorization time are kept. The renewed period starts the day after the previous expiry or,
   after a lapse, on the approval date: a lapse is never backdated and the gap is audited.
   `ExceptionPeriodTermination` records early ends instead of editing periods, so periods stay
   append-only.
2. **The working copy is edited in place during a renewal.** The exception row holds the content
   being renewed, while the authorized content remains in the approved version (shown on the
   Approvals tab and flagged on the detail page). The alternative, a separate renewal draft
   table mirroring every exception field, doubles the schema and the wizard for little benefit.
   A rejected or withdrawn renewal therefore leaves its edits in the working copy; this is listed
   in KNOWN_LIMITATIONS.md.
3. **Renewal escalation from the third renewal.** The policy's `renewalEscalation` narrows the
   tier approver to the CISO, or adds a CISO tier step when none applies. Information requests
   are refused on a renewal: an approver rejects with questions and a new renewal can be raised,
   which keeps the renewal state machine small.
4. **Emergency path.** An `emergency` flag set at creation routes to a single
   EMERGENCY_APPROVAL step (CISO), limits the period to the policy's emergency hours (72 by
   default, counted as the effective day plus `ceil(hours/24) − 1` days) and creates a
   RETROSPECTIVE_REVIEW step on authorization. Rejecting the retrospective review revokes the
   exception. The one-decision-per-person-per-version rule means the approver cannot review
   their own emergency approval. Emergency exceptions cannot be renewed (service and database
   check), and the flag is immutable once authorized (trigger).
5. **Suspension keeps the expiry date.** A suspended exception is not valid and still expires by
   date; reinstatement does not add time back. Revocation is CISO-only and terminates running or
   future periods.
6. **Closure needs independent validation.** The closure requester, the exception requester and
   the exception owner cannot validate it, in the service and in a database check. While closure
   is pending the exception keeps the validity it had; the previous status is stored so a
   returned closure can restore it.
7. **Reassessment is a flag, not a rescore.** When an exception is authorized, or a valid
   exception is linked to a risk, a link whose risk is unassessed or has a lower approved
   residual is flagged with a reason. Approving a new risk assessment clears the risk's flags.
   The count shown on the risk page covers all links, including restricted exceptions, without
   disclosing anything about them (as ADR-018 decision 8). Creating a draft risk from an
   exception is deferred to the backlog.
8. **Policy version 2 by migration.** The new policy fields (emergency approver and
   retrospective roles, renewal escalation, non-waivable requirements) are optional in the
   schema and required by `requirePhase2` where used. The migration supersedes each
   organization's active version 1 and inserts version 2 as version 1 plus the new fields, so
   decisions already taken stay attached to the version they were made under. The non-waivable
   list is empty by default: which requirements are non-waivable is the organization's call.
9. **Workflow version `exception-v2`.** New transitions are added to the pure table, including
   EXPIRED → ACTIVE for a renewal approved after a lapse. Earlier audit events keep
   `exception-v1`.

**Alternatives not taken.** Automatic renewal or extension by an approver (rejected: the
specification requires reassessment). Pausing the expiry clock during suspension (rejected: it
would let an exception outlive its approved period without approval). Writing a provisional
rating to linked risks (rejected: risk scores change only through approved assessment). A
scheduled job for review reminders (rejected as in ADR-016; review overdue is derived when read).

**Consequence.** More states read their validity from dates and stored fields together, so code
must go through `effectiveStatus`, `isValidAuthorization` and the filter helpers. The demo
removal script deletes renewals, reviews and period terminations before periods and versions.


---

## ADR-020: Shared evidence library and file store (exception Phase 3)

**Status:** accepted

**Context.** Phase 3 of the exception plan adds evidence uploads. The product is expected to
grow into a wider governance platform where controls, assessments, vendors and audits share one
evidence library, so the storage and evidence records are built without exception-specific
names, and the exception domain only attaches to them. The storage backend itself was not
chosen by the owner; the plan's default (Postgres behind an interface) was kept, and nothing
blocked it.

**Decisions.**

1. **A subject-agnostic file layer in `src/server/files/`.** `StoredFile` (organization, SHA-256,
   size, sniffed media type, sanitized name, backend, key, creator) is append-only. The bytes
   are in `FileBlob` (append-only, Postgres backend) and scan results in `FileScanResult`
   (append-only, never an update of `StoredFile`). `FileStore`, the malware scanner, magic-byte
   sniffing, filename sanitizing and the size policy live there. `uploadFile` takes a context
   and a file and returns a file id; it knows nothing about exceptions. Storage keys are random
   and carry no business identifiers. Audit actions are `file.uploaded`, `file.downloaded` and
   `file.upload_refused`.
2. **An evidence library in `src/server/domains/evidence/`.** `Evidence` (a titled document with
   description, labels, legal hold and retention), `EvidenceVersion` (append-only; exactly one
   of a stored file, a note or an external link; SHA-256, classification, author, change note)
   and `EvidenceLink` (attaches a document to a subject with a role, a required flag and the
   subject's version). The subject is a typed nullable foreign key per module with a check that
   exactly the column named by `subjectType` is set; exceptions are the only subject now.
   A new module adds one enum value, one nullable column and one adapter in `subjects.ts`, with
   no data migration of existing evidence.
3. **Purpose and "required" live on the link, not on `ExceptionDocument`.** The planner's
   guidance asked for purpose and the required flag to stay on `ExceptionDocument`. That table
   holds the Phase 1 wizard's reference rows (a title and a text reference, no file) and is part
   of the approved-version content. Reusing it would have mixed two meanings, so the Phase 1
   references stay unchanged and visible as "Supporting references", and the document purpose
   (`role`, the `ExceptionDocumentKind` values) and `required` are on `EvidenceLink`. File
   metadata is on the version, as asked. The supersede reason is the version's change note and
   the document's supersede reason.
4. **Classification is per version and cannot fall.** A person sees a document when no version
   is above their clearance, or when they uploaded it. A database trigger refuses a version
   classified below the previous one. Documents hidden by clearance still count toward the
   completeness of required documentation, and the page says how many are hidden.
5. **Completeness is derived from the category's required document kinds** (`doc:KIND`
   requirements). A kind is PRESENT, UNSCANNED (present, stored without a scan), REFERENCE_ONLY
   (only a Phase 1 text reference) or MISSING. The requirement list is evidence of presence,
   not of adequacy.
6. **Files are inspected by content.** Magic bytes decide the media type; the extension must
   match; the server picks the media type served. Macro-enabled Office files, HTML, SVG and
   executables are refused. The limit is 10 MiB. Downloads are attachments with `nosniff`, a
   sandboxing CSP and the stored hash; the hash is verified on every download and a mismatch is
   refused and audited.
7. **Malware scanning is optional and off by default.** With `CLAMAV_HOST` set (and optionally
   `CLAMAV_PORT`, `CLAMAV_TIMEOUT_MS`) every upload is streamed to clamd; an infection, a
   timeout or an unreachable scanner refuses the upload (fail closed). With no scanner the file
   is stored with scan status NOT_SCANNED and the interface says so.
8. **Comments are one append-only table with an exclusive-arc subject.** `Comment` has
   `exceptionId` as its only subject for now (check: exactly one set) and an optional reference
   to the comment it corrects, which a trigger requires to have the same subject. There is no
   `ExceptionComment` table and no edit or delete.
9. **Cross-site check for every mutating API route, in `apiHandler`.** A non-GET request that
   the browser marks cross-site (`Sec-Fetch-Site`) or whose `Origin` is not one of the
   application's origins is refused with 403 before authentication. `apiMutationHandler` was
   removed; there is one wrapper.
10. **Request body size.** The Next.js proxy buffers request bodies and silently truncates them
    at 10 MB by default. `experimental.proxyClientMaxBodySize` is set to 11 MB so a 10 MiB file
    with multipart overhead is not cut off, and the upload route reads the stream with its own
    bound and refuses anything larger.
11. **Notes are rendered from a small Markdown subset** (`src/lib/markdown.ts`,
    `src/components/Markdown.tsx`) into React elements, never HTML. Only `https` links are
    linked, with `rel="noopener noreferrer nofollow"`.
12. **Upload and link are separate transactions.** The file is stored, scanned and audited in its
    own transaction; the evidence record and its link are then created in another. A failure in
    between leaves a file that nothing refers to. It is harmless (append-only, never shown) and
    listed in KNOWN_LIMITATIONS.md; one transaction would hold a database connection open during
    a network scan.
13. **Evidence is frozen on a terminal exception** (rejected, withdrawn, revoked, closed): no new
    documents or versions and no supersede. Legal hold and retention can still be changed.

**Alternatives not taken.** Object storage (S3 or Azure Blob) now: the owner has not chosen one,
and the `FileStore` interface makes it an additive backend. A table per module for evidence
(rejected: the library is meant to be shared). A polymorphic `subjectId` string with no foreign
key (rejected: it loses referential integrity and organization isolation checks). Storing
purpose on `ExceptionDocument` (see decision 3).

**Consequence.** `StoredFile`, `FileBlob`, `FileScanResult`, `EvidenceVersion` and `Comment`
are append-only for the runtime role, and `Evidence` and `EvidenceLink` cannot be deleted from;
all are listed in `src/server/db-protections.ts` and checked at start-up. Nothing in the file
layer is deleted, so retention enforcement and removal are a later, deliberate feature. The
development database needs `npm run db:deploy` for migration `20261204000000_evidence_library`.

## ADR-021: Integrated GRC platform on shared services

**Status:** accepted by the product owner on 2 December 2026, decisions M1 to M11 at the
recommended defaults. Detail is in [GRC_PLATFORM_PLAN.md](GRC_PLATFORM_PLAN.md); the requirement
is in [GRC_PLATFORM_SPEC.md](GRC_PLATFORM_SPEC.md).

**Context.** The owner asked for five further areas (automated risk assessments, third-party
risk, policy and control mapping, compliance dashboards and reporting, AI and analytics) that
use the existing register, controls, evidence and approvals rather than sitting beside them.

**Decision.** The new areas are built as one platform on shared services, in phases G0 to G41,
each phase one pull request that leaves `main` green. Nine principles apply to every phase:

1. One system of record per concept (a control, evidence item, finding, remediation action,
   vendor, policy or framework requirement exists once); tabs are presets over one register.
2. Domains own their tables and are reached through exported service functions.
3. Rules are pure and unit tested; a wizard preview and the server use the same function.
4. Judgments are never derived (residual is assessed; mapping coverage is not compliance; a
   tier recommendation is not a tier; an AI suggestion is a draft; an external rating is an
   observation).
5. Unknown is not zero: unassessed, untested, unmapped, unverified and unavailable stay visible.
6. Every approved record is reconstructable from an immutable snapshot with a hash.
7. Correctness never depends on a job; jobs only remind, create tasks and capture snapshots.
8. Provenance on every fact that did not come from a person in the app; simulated data cannot
   be mistaken for real data.
9. Nothing is enabled before it works (ADR-011 applies to every tab, connector and AI feature).

The exception plan's phases E4 to E9 are folded into the matching G phases (plan 6.1; the
mapping is in PRODUCT_BACKLOG.md and EXCEPTION_MANAGEMENT.md). Exception Phase 3 (ADR-020) is
the shared evidence layer and is not rebuilt.

**Amendments to earlier decisions, made in the phases named, each with its own entry then.**
ADR-010 (workflow and approval tiers defined in code) is amended by configurable, versioned
workflow definitions changed by proposal and approval (M5). ADR-016 (no scheduler) is amended by
an idempotent job CLI under a named system identity (M6, G6). Neither changes today.

**Alternatives not taken.** A separate application per area (duplicates controls, evidence and
approvals, and breaks one audit trail). A generic workflow engine (a bounded configurable
approval model is enough). Enabling placeholder navigation before a module works (ADR-011).

**Consequence.** G0 adds CI, this record and corrected documentation, with no application code
or migration. Later phases add tables only through additive migrations that keep existing
records valid. Each phase's acceptance criteria are tracked in the plan against the spec's 16
criteria.

## ADR-022: Business unit, legal entity and region scope; six new roles (platform phase G1)

**Status:** accepted (decisions M3 and M4 of the platform plan)

**Context.** Exception plan decision D5 deferred business-unit and regional access. The platform
plan applies it to risks, exceptions and every later module, and adds six roles.

**Decisions.**

1. **Scope narrows, it never widens.** `UserScopeAssignment` limits a user to business units,
   legal entities or regions. A user with no rows is organization-wide, so nothing changes for
   existing users. This default is opt-in per person; it was chosen so that G1 changes no
   existing user's access and so that the CISO, cyber risk manager and internal auditor stay
   organization-wide (M4) without a special case. A "scoped unless exempt" mode would be a
   different decision.
2. **One rule, applied in both places.** Visibility is `organization and (named party or
   (clearance and in scope))`, in `canViewRisk` and `riskVisibilityWhere`, and the same for
   exceptions. Every list, count, export, dashboard metric, detail page, approval queue and
   linked-record lookup already went through those two functions, so the scope reaches them
   without a change to each caller. A record outside the scope is reported as not found.
3. **Matching.** A record is in scope when any one of its business unit, legal entity or region is
   assigned. Assigned legal entities and regions are expanded, when the request context is built,
   to the business units under them, so a record that names only its business unit is still
   reached. A record that names none of the three is outside every scope. The expansion happens
   once per request; changing an organizational unit mid-request cannot change the answer.
4. **Named parties keep their records.** Being made an owner, sponsor, risk manager, assessor,
   creator or (for exceptions) requester or named owner never removes access to the record.
5. **Writes stay inside the scope.** Creating a risk or exception draft, importing risks, or moving
   a record to a unit, entity or region outside the caller's scope is refused, so a limited person
   cannot create a record they then cannot see or hand records outside their area.
6. **Whole-organization views are refused to limited people.** The organization-wide audit history
   and position snapshots are the same for everyone and cannot be filtered per record without a
   separate design, so `requireOrganizationWide` refuses them. A risk's own activity tab stays.
7. **Administration.** `setUserScope` follows the role administration rules: `user.manage` only,
   not on oneself (service and a database check), a reason of at least ten characters, an audit
   entry `user.scope_changed` with previous and new scope, the caller's authority re-read under a
   lock on the organization. A trigger refuses a user or unit from another organization. The set is
   replaced whole; removed rows are not kept (the audit trail is the history).
8. **Roles.** `CONTROL_TESTER`, `VENDOR_MANAGER`, `PROCUREMENT` and `PRIVACY_OFFICER` hold the
   three view permissions and no more (clearance Confidential, Internal, Internal, Confidential).
   `EXTERNAL_AUDITOR` and `VENDOR_RESPONDENT` hold nothing and Public clearance; they are wired to
   their own limited surfaces in G26 and G30. The two enum migrations and the table migration are
   separate and additive. The interface shows `SYSTEM_ADMINISTRATOR` as "Platform administrator"
   and `SECURITY_ANALYST` as "Risk analyst"; keys and audit history are unchanged.
9. **Permission grants in per-domain files** (`authz/grants/`), composed into the one table. The
   composed result for the sixteen existing roles was compared to the previous table before the
   change and is identical.

**Alternatives not taken.** Row-level security in PostgreSQL for scope (not adopted; the existing
isolation is in the application and tests, see SECURITY.md). A scope column per role (a person with
two roles would then have two scopes to reason about). Scoping the audit history by record type
and unit now (deferred; refused instead of leaking).

**Consequence.** Every later module's visibility function must apply `scopeWhere` the same way, and
the plan's G2 record registry carries the scope dimensions. Controls and evidence are not scoped
yet. `RequestContext` has a required `scope` field, so a context built anywhere else fails to
compile.

## ADR-023: Shared record kit: one record registry, shared comments, record and register components, saved views per register (platform phase G2)

**Status:** accepted

**Context.** Cross-cutting features (evidence, comments, search, My Work, approvals,
notifications, AI retrieval) all need to ask "can this person see this record" for record types
they do not own. Exception phase E3 answered it for evidence with subject adapters in
`domains/evidence/subjects.ts`; the plan (section 5.1) asks for one registry, not two. The risk and
exception pages each carried their own copy of the header, tab bar, activity table, filter form,
sort headers and paging, and saved views existed for the risk register only.

**Decisions.**

1. **One registry.** `src/server/platform/records/registry.ts` maps each `RecordType` (`RISK`,
   `EXCEPTION`) to the adapter of the domain that owns it (`domains/risk/record.ts`,
   `domains/exception/record.ts`). An adapter answers `find` (a handle with label, title, href,
   classification, audit naming and `can`/`require` for record actions), `canView`,
   `visibilityWhere`, `search`, `listRelated`, `activity` and `commentArc`, always through the
   owning domain's own visibility functions, so scope, clearance and party access apply unchanged.
   A reference with an unknown type is refused by validation; a record the caller cannot see is not
   found.
2. **Evidence subjects are absorbed, not wrapped.** The evidence subject adapter is part of the
   record adapter (`evidence`), and `subjects.ts` keeps its exported functions but dispatches
   through the registry. A type map ties every `EvidenceSubjectType` value to a record type whose
   adapter must have an `evidence` part, so an evidence subject without an access rule is a type
   error.
3. **Comments are a shared service.** `platform/comments/service.ts` adds and lists comments on
   any registered record and merges them with the record's audit events. Who may comment is the
   adapter's answer: `exception.comment` as before, and a new permission **`risk.comment`** (any
   for the CISO, cyber risk manager and risk approver; named parties for the risk analyst, business
   risk owner and risk assessor; nobody else). Comments stay append-only and audited
   (`risk.comment_added`, `exception.comment_added`); the audit entry records the length, not the
   text. A correction must point at a comment on the same record (service, and the extended
   `comment_corrects_same_subject` trigger), and a new trigger refuses a subject in another
   organization. `domains/exception/comments.ts` is removed; its callers use the shared service.
4. **Standard detail tabs as a checked contract.** `src/lib/record-tabs.ts` names the six
   standard headings (Overview, Relationships, Evidence, Workflow, Remediation, History).
   `defineRecordTabs` refuses a tab list that does not open on the Overview, end with the History,
   or repeats a key. Existing tab labels and addresses (`?tab=`) are unchanged; each tab declares
   the standard heading it belongs to. A heading that does not apply yet (evidence on risks) is
   left out rather than shown empty (ADR-011).
5. **Shared components.** `src/components/record/` (header with summary, tab bar, related-records
   panel, activity with comments, comment form) and `src/components/register/` (filter panel and
   chips, results table with sort headers and paging, column chooser, export button, saved views)
   replace the copies in the risk and exception pages. The pages keep their filters, labels,
   default sort orders and test ids.
6. **Related records never disclose.** A related-records panel lists only records the caller may
   see and counts the rest as restricted. The exception's Related Records tab previously listed
   every linked risk; it now filters with `canViewRisk`, the same rule the risk's Exceptions tab
   already used.
7. **Saved views per register.** `SavedView.module` (`risks` or `exceptions`; existing views
   become `risks`) and `SavedView.columns`. Each register validates its views with its own filter
   schema, default sort and column list; names are unique per user and register; the limit of 25
   is per register; the permission is the register's view permission. A view still stores no
   record identifiers and grants nothing. Exception views are offered on the full exception
   register only: a view saved on a preset page (mine, expiring, overdue) would silently lose the
   preset's fixed filters when applied.
8. **Columns live in the address.** The column selection is the `columns` URL parameter, kept by
   sorting, paging and filtering, and stored canonically (identifier column always included,
   register order, empty for the default set). Hiding a column filters nothing; the CSV export
   keeps every column.

**Alternatives not taken.** Wrapping `subjects.ts` beside a new registry (two seams to keep in
step). A polymorphic `subjectType, subjectId` pair on `Comment` (no foreign key, no cascade
protection; the exclusive arc keeps both). Storing columns in a per-user preference table (the
address would no longer be the whole register state). A bulk-action bar: no bulk action is safe
yet (reassign and remind need My Work and notifications), so it is not built (ADR-011).

**Consequence.** A new record type (assets, controls, vendors and the rest) becomes visible to
comments, evidence, search and related-record panels by adding one adapter; the registry's type
fails to compile until it does. Registry search and `listRelated` have no screen of their own yet:
the global search (G7) and My Work (G6) are their first consumers.

## ADR-024: Organization context and inventory: structure administration, assets and business processes, risk and exception links (platform phase G3)

**Status:** accepted

**Context.** Risks name what they affect in free text (`affectedAssetOrProcess`) and exceptions name
their scope in free text (`ExceptionScopeItem.identifier`). Nothing in the platform said which
applications, systems and processes the organization has, who owns them or how critical they are,
and legal entities, regions and business units could only be created by the seed. Later phases
(evidence on controls, vendors, assessments, CMDB sync in G40) need inventory records to point at.

**Decisions.**

1. **Organization structure is administered, not deleted.** `/admin/organization` creates and
   renames legal entities, regions and business units and sets a business unit's legal entity and
   region. It needs `config.manage` and organization-wide access: placing a business unit in a
   region changes which records every user scoped to that region reaches. Changes need a written
   rationale and are audited (`organization.*`); names are unique per organization ignoring case;
   the caller's authority is re-read after locking the organization row, as in user
   administration. These rows have no `rowVersion`: the organization lock serializes changes and
   every update states the full new values. Nothing is deleted, because records and scope
   assignments refer to them.
2. **Two inventory record types.** `Asset` (kind: application, system, infrastructure, cloud
   resource, data store, endpoint group, other) and `BusinessProcess` (stated criticality and
   recovery time and point objectives in minutes). Both carry a crown-jewel flag, the
   classification of the data they hold (`dataClassification`, nullable: not recorded is shown as
   such, never as low), the record's own confidentiality (`classification`), named owners,
   business unit, legal entity and region, and provenance. Numbers are `AST-YYYY-NNNN` and
   `BPR-YYYY-NNNN` from the existing counter. Recovery objectives are what the business states;
   they are labelled as stated and are not measured.
3. **Access follows the risk pattern.** New permissions `inventory.view`, `inventory.manage`,
   `inventory.import`, `inventory.export` and `inventory.comment` (`grants/inventory.ts`). Every
   internal role can read the inventory, because risks and exceptions name inventory records;
   external roles cannot. The CISO, cyber risk manager and platform administrator maintain it; the
   risk analyst and business risk owner maintain records they own or created (party scope).
   Visibility is the same rule as risks: a named party, or clearance and business unit scope. A
   record the caller cannot see is not found.
4. **Retire, never delete.** Assets and processes are retired and reactivated with a rationale and
   the version on screen. The runtime role has no DELETE on either table. A retired record keeps
   its links; new links to it are refused, and it cannot be edited until reactivated.
5. **Linking is an edit of the record that gains the link.** Linking an asset or process to a risk
   needs `risk.edit` on the risk (not closed or archived) and view access to the asset or process,
   and is audited on the risk (`risk.asset_linked`, `risk.process_linked`). Linking an asset to a
   process needs `inventory.manage` on the process and view access to the asset, and is audited on
   the process. An exception scope item may point at an asset (`ExceptionScopeItem.assetId`, next
   to the text identifier) when the requester can see it and it is active; an asset already
   pointed at is not re-checked on later saves, so a hidden or retired asset does not block an
   unrelated change. Audit values hold only the other record's id, so a reader of one record's
   history does not learn the other's name.
6. **Provenance is set by the system, not the form.** Records entered on screen have none. The CSV
   import sets source `csv-import`, the row's source record id, observation date and confidence,
   the import time and verification status `UNVERIFIED`. The demo seed sets `demo-seed` and
   `SIMULATED`, which a database trigger allows only in a demonstration organization (plan
   principle 8). The service refuses `AI_DRAFT`: an AI output is a draft until a person accepts it
   (plan section 12), so it is not an inventory record. A CHECK constraint makes provenance all or
   nothing: a source system and a verification status together, or no provenance fields at all.
7. **CSV import on the risk import pattern.** Check then import, by file hash, all rows in one
   transaction, the same file refused twice, a source record id already imported refused, every
   row checked against the importer's scope. Batches share `ImportBatch` with a new `module`
   column (`risks` for existing rows).
8. **Registry, saved views and comments.** `ASSET` and `BUSINESS_PROCESS` are record types with
   adapters (`domains/inventory/record.ts`), so comments, related records and history work through
   the shared kit. The comment table gains two arcs; the exactly-one-subject check and both comment
   triggers cover them. The asset and process registers have saved views (`assets`, `processes`).
9. **Database rules mirror the service.** Same-organization triggers on every inventory reference
   (business unit, legal entity, region, owners, link rows, exception scope items); CHECKs for
   identifier format, non-blank names, recorded retirement, complete provenance and non-negative
   recovery objectives (the service also caps them at a year).
10. **Navigation.** A new "Organization Context" group with Asset Inventory and Business Processes,
    and Organization Structure under Administration. The plan's blade table does not place the
    inventory; this keeps it out of the five blades until a blade that owns it is built.

**Alternatives not taken.** A single polymorphic `InventoryItem` table (the two types have
different fields and permissions will diverge with vendors). Replacing `affectedAssetOrProcess`
with links (it is part of the approved risk statement and of assessment history; it stays as
written and the links name the inventory records it refers to). Auditing links on both records
(the second record's history would name a record its reader may not see; the risk's history is
the record of what the risk is about). Optimistic versions on structure rows (two concurrent
renames are serialized by the organization lock).

**Consequence.** An asset's history shows changes to the asset and its comments, not risk links
made from the risk side; the asset's Relationships tab shows the current links. Exceptions do not
yet require an inventory asset; the text identifier remains the scope of record. CMDB sync (G40)
can set provenance through the same `Provenance` parameter the import uses.

## ADR-025: Shared evidence library: catalog, reuse across records, and review (platform phase G4)

**Status:** accepted

**Context.** E3 (ADR-020) built evidence as a shared layer with one subject, the exception. Control
owners kept "evidence" as a text reference on each risk assessment, so the same report was typed
again for every risk, nothing said when it went out of date, and nobody but the uploader had
looked at it. G4 makes evidence a library: held once, catalogued, linked to every record it
supports, and reviewed.

**Decisions.**

1. **Two new subjects.** `CONTROL` (a library control) and `ASSESSMENT_CONTROL` (a control as
   assessed in one risk assessment), each a record adapter with its own roles: design, operating,
   implementation and other supporting evidence for controls; effectiveness and supporting
   evidence for assessed controls. Exception roles stay the `ExceptionDocumentKind` values. Each
   subject adds a nullable foreign key on `EvidenceLink`, a unique index per document and record,
   and a case in the subject CHECK. A control is classified Internal; an assessed control takes its
   risk's classification. Attaching to a control needs `control.manage`; to an assessed control,
   `risk.assess` on the risk while the assessment is a draft. Controls have no comment thread: the
   registry's `commentArc` is now optional, and comments are refused on a record type without one.
2. **Catalog on the document.** `EVD-YYYY-NNNN` numbers from the existing counter (existing rows
   are numbered in the migration, by creation time within each organization and year) and
   nullable catalog fields: evidence type, source system, collection method, collected time,
   owner, reporting period and valid-until date. A field not recorded is shown as "Not recorded",
   never as a default. The owner must be an active person in the organization cleared for the
   document's classification, checked again when a version raises it.
3. **Review is append-only and never by the uploader.** `EvidenceReview` rows (accepted or
   rejected, reviewer, note; a rejection says why) are insert-only for the runtime role. The
   reviewer differs from the person who uploaded the version, in the service, in a CHECK
   (`EvidenceReview_reviewer_not_uploader`) and in a trigger that copies the uploader from the
   version. Only the latest version of a current document is reviewed. `Evidence.reviewStatus`
   and `reviewedVersion` are a summary kept by triggers: set when a review is inserted, cleared
   when a version is added, and refused when the application writes them directly. Null means not
   reviewed; there is no "not reviewed" value to forget to set. New permission `evidence.review`:
   CISO, cyber risk manager, compliance manager, risk assessor and control tester.
4. **Expiry is derived when read.** The valid-until date is the last UTC calendar day on which the
   document is valid; within 30 days it is "expiring soon". Nothing changes in the database on the
   day, so there is no job to fail.
5. **The classification floor refuses, it never raises.** Linking an existing document to a
   record classified above its latest version is refused with a message naming both
   classifications and the fix (add a version at the record's classification first). It is checked
   again under lock. This settles the plan's first "point for G4".
6. **Library visibility.** A document appears in the library to someone with `evidence.view` who
   uploaded it, owns it, or is cleared for every version and can see at least one record it
   supports. The detail page lists the linked records the reader can see and a count of the rest,
   without their labels. Evidence-level audit events (`recordType` "Evidence") hold record ids,
   never other records' labels; each record's own history keeps its `<record>.evidence_*` events.
   The register's "supports" filter uses only links the reader can see, so it does not disclose
   the type of a hidden record.
7. **A document relied on by a closed record is frozen everywhere.** If any linked exception is
   closed to changes (E3's frozen statuses) or any linked assessment is no longer a draft, the
   document takes no new versions and cannot be superseded, from any record. This keeps E3's
   guarantee that a closed exception's evidence does not change, and keeps approved assessments
   immutable. A current document can still be linked to further records; to change its content,
   add a new document.
8. **Assessed controls point at library evidence.** `AssessmentControl.evidenceId` is optional,
   next to `evidenceReference`; either satisfies the submission rule for an asserted control. The
   item is checked (visible, current, at or above the risk's classification) and linked to the
   assessed control as effectiveness evidence in the save's transaction. Assessed controls are now
   saved in place instead of deleted and re-created, so their ids, and the links to them, are
   stable; removing a control that has linked evidence is refused. The selection is not carried
   into the next assessment.
9. **Completeness by role.** `roleCompleteness` generalizes the exception's kind completeness: a
   role is present, present but unscanned, covered by a typed reference, expired, rejected or
   missing; expired and rejected do not cover it. A control expects design and operating evidence.
   Coverage is not a conclusion that the control is effective, and the page says so.
10. **Permissions.** `evidence.view` (every internal role), `evidence.manage` (catalog and new
    versions from the library: any document for the CISO, cyber risk manager and compliance
    manager; documents they uploaded or own for practitioners), `evidence.review` and
    `evidence.export` (CISO, cyber risk manager, compliance manager, internal auditor). Holds,
    the required flag and superseding stay on the record pages under each record's permission.
11. **Unreferenced files are not reported yet.** Upload and link stay in separate transactions
    (ADR-020 decision 12). The administrator report of unreferenced files is in the backlog;
    removing such files would be a migration-role procedure needing Mark's approval, because files
    are append-only. This settles the plan's third point; the second was settled in G2 (ADR-023).

**Alternatives not taken.** Raising the document's classification automatically when linking
(the plan forbids it). A `NOT_REVIEWED` status value (a missing review would look like a status).
Copying evidence per record (the purpose of the library is one item, many links). Removing links
(links are evidence of what a decision relied on; unlinking is in the backlog with its own audit
rules). Letting a closed record's document change for open records (the closed record would then
show content it did not rely on).

**Consequence.** Existing exception evidence is unchanged and gains a number. A rollback of the
catalog migration removes control and assessed-control links (documents linked only to controls
stay, unlinked) and the numbers; re-applying numbers the documents again by creation time.

---

## ADR-026: Workflow and approval engine, with the Policy Library as its first user (platform phase G5)

**Status:** accepted. Amends ADR-010.

**Context.** ADR-010 fixed approval routing in code for Phase 1, and the exception module has its
own step tables (ADR-018). Most later blades (framework mappings, the Statement of Applicability,
templates, assessments, vendor reviews) need the same thing: a record version that someone else
approves, routed by rules that governance can change without a release. G5 builds that engine
once and uses it first for a Policy Library, which until now existed only as a free-text policy
reference on exceptions.

**Decisions.**

1. **Lifecycle in code, routing in data.** Each record type's states and transitions stay in
   code. A `WorkflowDefinitionVersion` holds, per organization and record type, a JSON document
   validated by Zod and by checks against the record type's descriptor: stages run in order, the
   steps of a stage run in parallel, a step may carry a condition on facts of the record (`in`,
   `notIn`, `equals`, `all`, `any`, `not`, nested at most 4 deep), and its approvers are roles or a
   role taken from a fact (`roleFromFact`, used for a policy's approval authority). A stage has
   SLA days and escalation roles. Required fields per state and the excluded parties are part of
   the definition. Every definition must keep at least one unconditional step and must exclude
   the submitter. Named individual approvers and numeric thresholds are not supported: a policy
   has no amounts, and naming people in configuration would bypass role and clearance checks.
   Both can be added with a record type that needs them.
2. **Definitions change by proposal (ADR-015).** `workflow.manage` proposes a new version
   (validated; the JSON and a change summary are stored with their SHA-256), `workflow.approve`
   activates or rejects it with a rationale. The decider is never the proposer, in the service and
   in a CHECK (`WorkflowDefinitionVersion_decider_not_proposer`). Activation supersedes the
   version in force in the same transaction; one active version per organization and record type
   is a partial unique index. Every organization gets the default policy definition from the
   migration (existing organizations) or from bootstrap (new ones). Runs in progress keep the
   definition version and the steps they were routed with.
3. **Approval binds to an immutable record version and its hash.** Submitting writes a
   `RecordVersion` (insert-only for the runtime role) holding the canonical JSON of the material
   content and its SHA-256 (`src/server/canonical.ts`: sorted keys, arrays as given, dates as
   ISO strings; the services sort id lists before hashing). A `WorkflowInstance` records the
   definition version, the record version, the submitter and the excluded party ids; its
   `ApprovalStep` rows carry the record version, the hash, the eligible roles, the status
   (waiting, pending, approved, returned, invalidated; a step whose condition does not apply is not created) and the SLA due time. A decision
   names the record version and hash the decider saw; a mismatch is refused as stale. Decisions
   (`ApprovalDecision`) are insert-only for the runtime role.
4. **Segregation of duties in three places.** The engine refuses a decider who is excluded or who
   does not hold an eligible role. The database refuses the same: a CHECK
   (`ApprovalDecision_segregation_of_duties`) against the submitter and excluded party ids
   recorded on the decision, and a trigger that refuses the insert unless those ids equal the
   run's, the step is pending, the record version and hash are the step's, and the decider is an
   active member holding one of the step's eligible roles. For a policy the excluded parties are
   the submitter, the version's authors (the person who created it and the last editor) and the
   document owner. One person decides at most one step of a run (a unique index on run and
   decider). A submission with a step that no
   eligible, non-excluded active person can decide is refused, naming the step.
5. **A material change invalidates.** Saving a change to a version in review ends the run
   (withdrawn), invalidates its open steps and returns the version to draft; resubmission creates a
   new record version. A save that changes nothing material is reported as unchanged and leaves the
   run alone. Resubmitting unchanged content after a withdrawal reuses the existing record version.
   Withdrawing a version in review or approved needs a reason and ends the run the same way.
   Returning a step ends the run and returns the version to draft.
6. **Policy Library.** `PolicyDocument` (`POL-YYYY-NNNN`; policy, standard, procedure,
   guideline or technical baseline; a named business owner; classification) and `PolicyVersion`
   (text, change summary, effective and review dates, approval authority, audience, business units
   and regions; status draft, in review, approved, published or superseded). One version at a time
   is open and one is published; publishing an approved version supersedes the previous one. The
   default definition routes a compliance review (compliance manager or cyber risk manager), then
   the version's approval authority, plus the CISO for a document of type Policy whose authority
   is someone else. Database triggers allow only the lifecycle transitions above and keep a
   version's content unchanged once it is approved. Documents link to library controls (they
   implement it) and exceptions may name the published version they deviate from.
7. **Visibility.** Policies are organization-wide: visible with `policy.view` to the owner, the
   creator and anyone cleared for the classification. G1 scope (business unit, legal entity,
   region) does not narrow them; a version's business units and regions describe applicability,
   not access. `policy.manage` is `any` for the CISO, cyber risk manager and compliance manager and
   `party` (owned or created) for the security analyst, business risk owner and control owner.
   `policy.approve` goes to the roles that can be a version's approval authority (CISO, cyber risk
   manager, compliance manager, risk approver, executive); the executive gains it so a policy can
   name an executive authority, and holds nothing else new. `policy.export`: CISO, cyber risk
   manager, compliance manager, internal auditor. The permission count rises from 46 to 52.
8. **Evidence on a policy version.** `POLICY_VERSION` is an evidence subject (supporting
   document, consultation record, approval record, other). Evidence can be added while the version
   is a draft or in review and is frozen once it is approved; evidence is not part of the hashed
   content, so adding it during review does not invalidate decisions.
9. **Exceptions.** `Exception.deviatedPolicyVersionId` (nullable) names a published policy
   version. It is not called `policyVersionId` because that column already holds the exception
   routing policy version (ADR-018). A trigger refuses a version that is not published or belongs
   to another organization; the link becomes part of the exception's material content only when
   set, so existing exception hashes are unchanged.
10. **Escalation and delegation.** An overdue step is shown as overdue with its escalation roles,
    and listed for those roles on the approvals page; nothing is sent (notifications are G6).
    `ApprovalDelegation` is recorded with its checks (time-boxed, delegate differs from delegator)
    but the engine does not use it until G6.

**Alternatives not taken.** A general BPMN engine or library (large, and the lifecycle guards
differ per record type; no new framework without need). Reusing the exception step tables (they
are specific to the exception's routing policy and stay as they are). Bulk approval (forbidden by
the plan). Recomputing the definition hash in SQL (the canonical form is defined in TypeScript;
the stored hash is written by the service and checked for format only). Narrowing policies by G1
scope (a policy applies across the organization even when its applicability is narrower).

**Consequence.** ADR-010's routing for risks and ADR-018's for exceptions are unchanged; they can
move onto the engine in later phases. A rollback of the policy migration removes the policy
tables, the exception link and policy evidence links; a rollback of the engine migration removes
definitions and runs. Re-applying gives every organization the default definition again.

## ADR-027: Scheduler, notifications, approval delegation and My Work (platform phase G6)

**Status:** accepted. Amends ADR-016 and ADR-017; completes point 10 of ADR-026.

**Context.** ADR-016 left scheduled processing out because the platform had no job runner and no
identity other than a person to attribute its work to. Decision M6 of the platform plan settles
how scheduled work runs, and M10 keeps every outbound channel off until it is approved. G6 adds
the scheduler, in-app notifications, the first reminder rules, policy acknowledgement campaigns,
the use of approval delegations, and widens My Workspace into My Work.

**Decisions.**

1. **An external scheduler runs an idempotent CLI.** `npm run jobs:run` (`scripts/run-jobs.ts`)
   runs every enabled `Job` (only `reminders` exists) for every organization, or for the ones
   named with `--org`. Cron, a systemd timer or a container job starts it; the application has no
   in-process timer, so a web server restart or a second instance never runs or skips a job.
   Each run holds a PostgreSQL session advisory lock per job, so concurrent runs wait for each
   other. A run left `RUNNING` by a stopped process is closed as failed (audited) by the next run.
2. **A named system actor, never a person.** `AuditEvent` gains `actorType` (`USER`, `SYSTEM`,
   `INTEGRATION`) and `serviceIdentity`. A CHECK (`AuditEvent_actor_consistent`) requires a
   person's event to name no service and a service's event to name no person and a short
   identity. `recordSystemAudit` writes the scheduler's events as `System (scheduler)`. Each run
   records one `JobRun` per organization and one audit event for it (`job.run_completed`,
   `job.run_failed`, `job.run_abandoned`) with its counts, not one event per notification.
3. **Jobs never decide and correctness never depends on them.** The job reads each person's work
   through the owning services with a read-only context for that person (`readOnly: true`), so
   it sees only what the person may see. `recordAudit`, and so every audited change, refuses a
   read-only context, and the approval engine refuses it before deciding. Validity, expiry,
   overdue and escalation are still derived from dates wherever they are shown; the job changes
   no record's state. If the scheduler never runs, nobody is reminded, but nothing is wrong.
4. **Notifications are reminders that carry identifiers only.** A rule turns a work item into a
   notification with a dedupe key (rule, subject, due day, phase), unique per recipient, so a
   repeated run creates nothing new and a changed due date or a move from due soon to overdue is
   a new reminder. Titles and bodies hold the record identifier, the step label and the date,
   never record content, because a notification outlives changes to the record and to the
   person's access, and may leave the machine once a channel is enabled. Opening one goes to the
   record page, which applies the person's access at that time. Notifications are insert-only
   apart from being marked read once; the runtime role cannot delete them.
5. **First rules.** Approvals waiting for a decision (risk assessments, exception steps, policy
   steps) and approvals past their SLA target, including policy steps escalated to a role;
   exceptions expiring within the exception policy's window, expired in the last 30 days, and
   reviews due within 14 days or overdue; current evidence expiring within 30 days or expired in
   the last 30; policy documents due for review within 30 days or overdue; and policy
   acknowledgements requested. Each person can turn each rule off. Review tasks are not separate
   records: the reminder and the My Work list are the task.
6. **Email and Teams stay off (M10).** Adapters exist for Microsoft Graph `sendMail` and Teams
   activity notifications with an application token, and send a copy of an in-app notification
   only (title, the one-line text, a link). A channel is on only when its flag is exactly
   `"true"` and every setting is present; the defaults are off and nothing in this phase turns them
   on. A person can choose a channel only when it is on and only together with the in-app
   notification. Deliveries are recorded per notification and channel, with at most three
   attempts and the HTTP status of a failure, never a response body or a secret. They have not
   been tested against a live tenant.
7. **Approval delegation is used, for policy approvals only.** A person who holds
   `policy.approve` can delegate their policy approvals to another active person who can approve
   policies themselves, for whole UTC days, starting today or later and lasting at most 90 days.
   One delegator has at most one delegation covering any day (checked under a per-delegator
   lock). The delegator or the delegate can revoke it. A delegation lends the delegator's role,
   never their exemption: it is used only when the delegate lacks the step's role, and neither
   person may be an excluded party of the run or have decided another step of it, directly or
   through someone else. The decision records both people (`onBehalfOfId`, `delegationId`). The
   database enforces the same: a CHECK against the run's excluded parties
   (`ApprovalDecision_delegation_segregation_of_duties`), a unique index on run and delegator, and
   the decision trigger now requires the authority (the delegator when delegated) to hold an
   eligible role, the delegation to be in force at the decision time and to name the decider, and
   nobody's authority to decide two steps of a run. Risk assessment and exception approvals are not
   delegated; they keep their own routing (ADR-010, ADR-018). This needed a fourth migration,
   `…_approval_delegation_use`, not named in the plan.
8. **Policy acknowledgement campaigns.** A person who manages a policy asks the people in an
   audience (roles; none means everyone) who can see it to acknowledge the version in force, by a
   due date after today and within a year. Recipients are fixed when the campaign is launched.
   One campaign per version is open at a time; it can be closed with a reason, and publishing a
   new version closes the old version's open campaigns. An acknowledgement is recorded once, and
   only while the campaign is open; managers see who is outstanding, others only their own.
   Triggers allow a campaign only on a published version and allow only the closing change.
9. **My Work.** `/workspace` keeps its URL and becomes My Work for every signed-in person. It adds
   the notification summary, exception and policy approval steps, policy acknowledgements,
   exception deadlines, evidence expiry, policy reviews due and delegations to the existing risk
   lists (still shown only with `risk.view`). Each list is read from its owning service. Findings,
   remediation actions, evidence requests, questionnaires and tests due join when those modules
   exist. One permission is added, `job.view` (CISO, cyber risk manager, system administrator),
   for the Scheduled Jobs page: 53 permissions.
10. **Amendment to ADR-016.** Scheduled processing now has a runner and an accountable service
    identity. Scheduled snapshot capture is still not built: ADR-016 refuses capture when any risk
    is hidden from the person capturing, and a service has no clearance of its own. It can be
    added as a job once a snapshot records its classification or a capture identity with
    Restricted clearance is approved.

**Alternatives not taken.** An in-process timer or a queue library (runs would depend on which
web instance is up; a new dependency without need). Running jobs as a named person (an
unattended action would be attributed to someone who did not take it). Creating notifications in
the same transaction as each mutation (every service would need to know every rule; the scheduler
finds work from dates the same way for all of them). Per-notification audit events (the job's
counts and the notification rows are the record; marking read is audited per person). Delegating
risk and exception approvals in this phase (their routing is separate and their approval
tables have their own segregation-of-duties constraints).

**Consequence.** Until an operator schedules `npm run jobs:run`, nobody receives reminders; My
Work shows the same work live regardless. Rolling back the delegation migration keeps decisions
taken under a delegation but drops the record of whose authority was used; the audit events keep
it.

## ADR-028: Global search with PostgreSQL full-text search through the record registry (platform phase G7)

**Status:** accepted. Builds on ADR-023 (record registry); extends ADR-025 (evidence library).

**Context.** Section 5.8 of the platform plan asks for one search across every built record type,
using PostgreSQL's built-in full-text search with no extension and no new dependency, fanned out
through each registry adapter, never returning hidden records or counts of them, entered from a
keyboard-accessible command palette, and not audited but never logging the query. Until G7 the
header held a form that only searched the risk register.

**Decisions.**

1. **Generated search vectors.** Risks, exceptions, controls, policies, evidence, assets and
   business processes each gain `searchVector tsvector GENERATED ALWAYS AS (...) STORED` and a
   GIN index (migration `20261211000000_search_vectors`). The expression calls one IMMUTABLE SQL
   function, `search_document(primary, secondary)`: the identifier and title get weight A, the
   descriptive text weight B. No trigger, and the application never writes the column; the
   runtime role is refused if it tries. Processes are indexed too, because they were already a
   registry type.
2. **The `simple` configuration, with punctuation as a word break.** Identifiers, names and
   product terms matter more than English stemming, and stemming or stop words would make a
   search for an identifier unpredictable. `search_document` turns every run of characters that
   is not a letter or digit into a space before `to_tsvector('simple', ...)`, so `CYB-2026-0001`
   is the words `cyb`, `2026`, `0001` rather than a hyphenated word with a signed number.
3. **Queries are words, never operators.** `parseSearchQuery` (pure, unit tested) keeps only
   runs of letters and digits after NFKC normalization, at most 8 distinct words of 64
   characters from 200 characters of input, and builds `word:* & word:*` itself. Text-search
   operators, quotes and backslashes cannot reach `to_tsquery`, and the result is passed as a
   bound parameter. Table and column names come from a fixed map, never from input.
4. **Matching in SQL, visibility in each domain.** Each adapter ranks candidates in its table for
   the caller's organization (an exact identifier first, then `ts_rank`, then newest identifier)
   and keeps only the ones its own visibility rule, the same Prisma filter its list uses, lets
   the caller see. Candidates are read 200 at a time, up to 1,000 per type, until five visible
   rows are found, so hidden records cannot crowd out visible ones. Nothing is counted, so a
   result never reveals how many hidden records matched.
5. **Evidence becomes a registry record type.** `EVIDENCE` gains an adapter (find, view, related
   records, activity, search) over the evidence library's own visibility rule, so search fans out
   through the registry for every type the plan names, rather than a side path for evidence.
6. **A POST route, not a server action or GET.** The palette fetches `POST /api/v1/search`
   through `apiHandler` (session, cross-site check, typed errors). Server actions run one at a
   time per client, which would queue keystrokes behind each other; a GET would put the query in
   URLs, history and access logs. The body is limited to 2 KB.
7. **No permission, no audit.** What a search returns is decided by each type's own view
   permission and visibility; a person who may see nothing gets no groups. No `search.*`
   permission is added (still 53). Searches are not audited, as the plan specifies, and the
   query is not written to logs or audit values.
8. **The palette replaces the header risk search.** The header button and Ctrl+K or Cmd+K open
   a modal dialog with a combobox. It lists the pages the person's menu already offers, and from
   two characters the records search finds, grouped by type, showing only the identifier, title
   and classification the register would show. The risk register's own search box still uses its
   existing substring filter; only global and registry search use full-text search.

**Alternatives not taken.** `pg_trgm` or another extension (the plan rules out extensions, and
substring matching over long text would need its own indexes). An external search engine (a
second copy of confidential data outside the database's access rules). A trigger-maintained
vector (more moving parts than a generated column for the same result). Counting hidden matches
to show "more results you cannot see" (discloses existence). Filtering candidates in SQL by
joining each domain's visibility rule into one query (each rule already exists as a Prisma
filter in its owning service; duplicating it in SQL would let the two drift).

**Consequence.** Rolling back the migration drops the columns, indexes and function and keeps
every record; global search then fails, so the application must be rolled back with it. A new
record type joins search by adding the column in a migration and implementing its adapter's
`search`.

## ADR-029: Metric registry, global filters and an SVG chart kit (platform phase G8)

**Status:** accepted. Implements section 5.9 of the platform plan; folds exception phase E6 (the
exception dashboard) into the platform. Details in [METRICS_AND_DASHBOARDS.md](METRICS_AND_DASHBOARDS.md).

**Context.** Until G8 the executive dashboard's 15 figures were defined in the dashboard module,
each as a risk register filter, and position snapshots compared figures only when a version over
those definitions matched. The plan asks every domain to register its metrics with a definition,
a calculation and a drill-down filter in its own register's schema, a generic test that every
metric equals its drill-down count, one schema of global filters mapped to each domain with
filters that cannot apply reported as "not applied", an SVG chart kit with table fallbacks that
never relies on colour alone, and the exception overview at `/exceptions/overview`.

**Decisions.**

1. **A figure is a register view.** Every registered metric is a count, a ratio of two counts or
   an average over one, of a register filter applied through that register's own schema, query
   and visibility (`riskScopeWhere`, `exceptionScopeWhere`). No metric has its own query. This
   makes reconciliation true by construction and lets one generic test check it.
2. **Domain modules, one registry.** Each domain defines its metrics in `domains/<domain>/metrics.ts`
   with `defineMetricDomain`, typed by its own filter schema, and `platform/metrics/registry.ts`
   lists the domains. The platform code knows nothing about risks or exceptions.
3. **The risk metrics move unchanged.** Same keys, order, filters and calculation text, so the
   version stays `1fdc3e248840` and existing snapshots still compare. The version formula is
   unchanged for count metrics; ratio, average and date-range metrics also include those fields.
   Labels and definitions stay outside the version, as before.
4. **Ratios and averages show their parts.** A ratio carries its numerator and denominator, each
   a register link; a ratio of an empty population is null and shown as "—", not 0%. An average
   carries its population, counted by the same read that sums the quantity.
5. **Global filters map per domain, explicitly.** Each domain answers every dimension: a register
   filter, or a reason it does not apply. A dimension is not applied when the domain cannot use
   it, when the figure fixes the same filter to another value, or (for the date range) when the
   figure is a position today. Tiles and the filter bar show what was not applied and why. Pages
   offer only the controls their figures can use. Dimensions for modules not yet built (control
   domain, framework, vendor tier, assessment type, remediation status) are left out of the schema
   until those modules exist.
6. **Register filters added, not metric-only predicates.** The exception metrics needed filters
   the register lacked (closure outcome, renewals, date ranges, crown jewel, SOX and others). They
   were added to the register's schema, where clause and chips, so every drill-down is a register
   view a person can open, save and export.
7. **Server-rendered SVG, no chart library.** Five components (bar, stacked bar, trend line, aging
   buckets, matrix) with pure scale functions. Value labels as text, a pattern per series and
   band initials in the matrix, links on every value, and a table fallback. Tailwind fill and
   stroke classes, so no inline styles. No client JavaScript.
8. **Reconciliation against a copy of the demo data.** The demo seed's body moved to
   `prisma/demo-organization.ts` (`seedDemoOrganization`), which the integration test calls with
   its own slug and e-mail domain. The test walks every registered domain and metric, and every
   linked chart value and dashboard heat-map and category figure, as three kinds of user and with
   global filters. The copy's personas are deactivated after seeding so the development sign-in
   used by the browser tests lists only the real demo.
9. **No audit, no new permission.** Dashboards read; reads of figures are not audited, as for
   the existing dashboard. The overview needs `exception.view` (permissions stay at 53).

**Alternatives not taken.** A chart library such as Recharts or Chart.js (a client bundle, inline
styles under the CSP, and an ADR-level dependency for five simple charts). Metric-specific SQL
(fast, but each figure could drift from its drill-down). A single global filter applied
regardless of domain (a filter silently ignored by some figures). Counting hidden exceptions on
the overview (left for G28, where every dashboard gets the same disclosure).

**Consequence.** A new domain joins every dashboard by registering metrics; the reconciliation
test covers it once its register is added to the test's map, which the type requires. A new global
dimension must be answered by every domain before it compiles.

## ADR-030: Control library v2 and the Policy and Control Mapping blade (platform phase G9)

**Status:** accepted. Implements G9 of the platform plan (sections 4.3, 7 and 8.3). Details in
[CONTROL_LIBRARY.md](CONTROL_LIBRARY.md).

**Context.** Until G9 a control had a name, objective, description, nature, automation,
implementation status and owner, was read with `risk.view` and changed with `control.manage`
(held by the CISO, the risk manager and control owners). The plan adds the spec's control fields,
where a control applies, compensating controls and the policy links on the control, a register
with the shared kit, and the first sidebar blade (Policy and Control Mapping), replacing the
Control Assurance group.

**Decisions.**

1. **Additive migration, nothing defaulted.** `20261212000000_control_library_v2` adds nullable
   columns (domain, category, control type, operator, business owner, key control, SOX relevance,
   frequency, testing frequency, implementation description, maturity, evidence requirements,
   creator, last changed) plus `rowVersion` with the constant default 1, and two tables:
   `ControlApplicability` and `ControlCompensation`. Existing controls keep their code, columns
   and links and show every new field as "Not recorded". Key control and SOX relevance are
   nullable booleans: null is "not recorded", never "no".
2. **Three new permissions.** `control.view` is granted to exactly the roles that hold
   `risk.view` (a unit test pins this), so no one's visibility changes. `control.classify`
   (designating key controls and SOX relevance) goes to the CISO, the risk manager and the
   compliance manager; a control owner cannot designate their own control. `control.export` goes
   to the CISO, the risk manager, internal audit and compliance. `control.manage` keeps its
   holders, including control owners with `any` scope, so evidence linking is unchanged.
   Permissions: 56.
3. **Designation is its own action.** Create and edit refuse `keyControl` and `soxRelevant`
   outright (a validation error, not a silent drop), so a field the caller may not set is never
   accepted. Designation needs a rationale and the current row version, and is audited as
   `control.designated`.
4. **Controls stay organization-wide.** Controls carry no classification and no scope narrowing:
   anyone with `control.view` sees the whole library. Related risks, exceptions, policies and
   assets on the detail page are filtered by their own visibility and the rest counted.
5. **No applicability rows means "not recorded".** It does not mean "applies everywhere". A row
   names exactly one business unit, legal entity, region or asset (CHECK
   `ControlApplicability_target_matches_type`, unique per control and target, and a trigger that
   keeps every reference in the control's organization). An asset must be active and visible to
   the person recording it.
6. **Compensation is directional and justified.** "B compensates for A" needs a rationale of 10 to
   1,000 characters (CHECK). A control cannot compensate for itself (CHECK), a pair is recorded
   once, a reciprocal pair is refused (each would be the other's fallback, so neither is a real
   one), and a retired control cannot compensate. Recording one changes no assessment:
   effectiveness is still asserted per risk, with evidence.
7. **Policy links are managed from the policy.** `PolicyControl` (G5) stays the only link; the
   control shows "Policies it implements" read-only, and the record registry lists the policies
   and compensations as related records.
8. **Bulk owner reassignment is all or nothing.** Each selected row submits `id:rowVersion`; if
   any is stale or missing, nothing changes. Up to 100 controls, one reason, one audit event per
   changed control with the reason and the batch size. Controls already owned by the new owner
   are left unchanged and reported.
9. **The blade is one group with one parent.** The Control Assurance group is gone. The parent
   item "Policy and Control Mapping" has the 13 tabs of section 7 as children; five are enabled
   (Policy Library, Control Library, Evidence Library, Policy Exceptions, Change History) and the
   others stay disabled until their phases. URLs are unchanged. The shell treats the blade as "in
   section" on any of its tabs' sections (`/controls`, `/policies`, `/evidence`).
10. **Policy Exceptions is a preset, not a new register.** `/policies/exceptions` is the exception
    register with the new `deviatesFromPolicy` filter fixed: exceptions that name a library policy
    version they deviate from. The free-text policy reference on older exceptions is not matched.
11. **Change History is the audit viewer, restricted.** `/controls/history` shows audit events of
    the Blade 3 record types only (Control, ControlLibrary, PolicyDocument, PolicyVersion,
    PolicyLibrary, Evidence, EvidenceLibrary); a record type filter outside the set matches
    nothing. It needs `audit.view`, as the organization audit viewer does.
12. **Database protections.** A `control_integrity` trigger keeps the control code, organization
    and creation time fixed, the creator fixed once set, and every person reference in the
    control's organization. The new triggers, CHECKs and unique indexes are in `db-protections.ts`.
    The two new tables are not append-only: removing applicability or a compensation is a normal,
    audited edit.

**Alternatives not taken.** Granting `control.view` more widely than `risk.view` (a visibility
change nobody asked for). A `boolean` with a default for key control and SOX (would show
existing controls as "no"). Treating no applicability as "applies everywhere" (an assumption
presented as data). Allowing designation through the edit form for classify holders (two paths
to the same audited change). Matching the free-text policy reference in the preset (unreliable).

**Consequence.** Later Blade 3 phases (G10 frameworks, G12 testing and deficiencies, G13 SoA, G15
assessments) enable their tabs and add their record types to `CHANGE_HISTORY_RECORD_TYPES`. A
control's applicability is available for the SoA and for framework scoping.

## ADR-031: Framework library, control mapping and compliance obligations (platform phase G10)

**Status:** accepted. Implements G10 of the platform plan (sections 4.4, 7 and 10). Details in
[FRAMEWORK_LIBRARY.md](FRAMEWORK_LIBRARY.md).

**Context.** Until G10 nothing in the product held frameworks or regulations as data: control
library entries had no link to the requirements they address, and the framework references in the
documentation were prose. The plan adds versioned framework catalogs with licence metadata,
per-organization applicability, control-to-requirement mappings approved through the workflow
engine (G5), regulatory obligations with deadlines, and the Framework Mapping matrix. Section 10
of the plan constrains what may be shipped: ISO/IEC, SIG, CAIQ and other licensed catalogs are
imported by the customer under their own licence, never bundled.

**Decisions.**

1. **Two additive migrations.** `20261213000000_framework_enums` adds the enum types and the
   `CONTROL_MAPPING` value of `WorkflowRecordType` (an enum value must be committed before it is
   used). `20261213000100_frameworks` adds eight tables (`Framework`, `FrameworkVersion`,
   `FrameworkRequirement`, `RequirementSuccession`, `FrameworkApplicability`,
   `ControlRequirementMapping`, `ObligationDetail`, `ObligationDeadline`), a nullable `mappingId`
   on `RecordVersion` and `WorkflowInstance`, their checks and triggers, and the default mapping
   approval definition for every existing organization. No existing row changes. The rollback
   (`prisma/rollback/20261213000100_frameworks.sql`) removes the mapping runs, record versions and
   decisions with the mappings and restores the G5 subject checks; the enum migration stays on
   rollback, as earlier enum migrations do.
2. **Only public content is shipped.** Five catalogs are built by
   `scripts/build-framework-catalogs.ts` from the publishers' sources and shipped as files: NIST
   CSF 2.0 and SP 800-53 Rev. 5 from NIST's OSCAL content (pinned to a commit), the HIPAA Security
   Rule and the SEC cybersecurity disclosure rules (Regulation S-K Item 106, Form 8-K Item 1.05)
   from the eCFR, and the GDPR from the EU Publications Office. Each file records its source
   address, retrieval date and the SHA-256 of what was retrieved. A built-in catalog is loaded
   only if it passes the licence-content rules and is public domain or open with attribution; a
   unit test checks every shipped file. Nothing is seeded into an organization by a migration or by
   bootstrap: an administrator adds a shipped catalog from the library page.
3. **Licence-content rules (section 10), in code and in the database.** A version carries its
   licence type (public domain, open with attribution, customer licensed, identifiers only) and
   content scope (full text, titles only, identifiers only). Identifiers-only content holds no
   titles or text, titles-only content no text (pure rule and a database trigger). Open content
   needs an attribution (rule and CHECK). Customer-licensed content needs the importer's
   attestation that the organization holds a licence; the attestation is stored on the version
   (CHECK) and audited as `framework.licence_attested`. Names, keys or publishers matching known
   licensed publications (ISO/IEC, SIG, CAIQ and CCM, COBIT, CIS Controls, PCI DSS, SOC 2) are
   refused as public domain or open. The pattern list is a guard against mistakes, not a licence
   check: the attestation is the importer's statement.
4. **Licensed text leaves only on request.** Requirement exports omit titles, text and categories
   of customer-licensed versions unless the caller asks for them, and the mapping export always
   blanks customer-licensed titles. The request is recorded in the export's audit event.
5. **Import is checked, then confirmed.** JSON (the documented CyberRR format), CSV of requirements
   and OSCAL catalogs are normalized into one shape by pure functions (`catalog.ts`). The check
   returns the problems or a preview with a SHA-256 of the file; the import must send the same
   hash, so a file changed between check and import is refused (CONFLICT). Files are limited to
   900 KB and 5,000 requirements; the server action body limit is raised to 2 MB to carry that
   file as text (`next.config.ts`).
6. **Versions follow ADR-015.** A version is imported awaiting activation and activated or rejected
   by someone holding `framework.manage` who did not import it (service, CHECK
   `FrameworkVersion_decider_not_importer`). Activating supersedes the active version. Content,
   licence and provenance never change after import (trigger), and requirements are append-only
   for the runtime role.
7. **Succession is computed at import, never applied.** Against the version active at import, each
   previous requirement is unchanged, changed, replaced (by requirements naming it in `replaces`)
   or withdrawn. Mappings are not carried forward: a mapping stays on the requirement it was made
   for, readable when its version is superseded, and the succession tells the mapper where to map
   again. A mapping on a superseded version can be retired but not edited, submitted or approved.
8. **Applicability is a decision per organization.** `FrameworkApplicability` (applicable, not
   applicable, under review) with a justification, scope and the person who recorded it. No
   framework applies until someone records that it does; nothing is hardcoded.
9. **Mappings are approved through the engine.** `CONTROL_MAPPING` is the engine's second record
   type, with its own versioned definition (`DEFAULT_MAPPING_WORKFLOW`, one review step by a
   compliance manager, risk manager or the CISO, 10-day target, CISO escalation). Submission
   snapshots the mapping as an immutable record version with its SHA-256; the decision is bound to
   that version and hash. The submitter, the author and the control's owner are excluded (service,
   engine and CHECK `ControlRequirementMapping_approver_independent`), and submission is refused
   when no one could decide. A mapping changes coverage and rationale only as a draft (trigger);
   revising an approved mapping returns it to draft and its approval ends.
10. **"Mapping is not evidence of compliance."** The statement (`MAPPING_DISCLAIMER`) is shown on
    every page and panel that shows a mapping, in the decision confirmation and in the mapping
    export's Note column. A mapping records a judgment of coverage; evidence and testing are
    separate.
11. **Obligations only on regulations.** `ObligationDetail` (regulator, jurisdiction, type, owner,
    note) is allowed only on requirements of REGULATION frameworks (rule and trigger), with
    deadlines of four kinds: event driven (a period after a trigger, such as 72 hours), recurring
    (every N months, with a next due date set by a person), fixed date, and retention. Each kind
    has exactly its fields (CHECK). The shipped GDPR, HIPAA and SEC catalogs carry the obligations
    and deadlines stated in their public text; due dates are never invented, so recurring
    deadlines start "not scheduled".
12. **Six permissions (62).** `framework.view` for exactly the holders of `control.view`;
    `framework.import` (administrator, CISO, compliance manager); `framework.manage` (CISO, risk
    manager, compliance manager: activation, applicability, obligations); `framework.map` (those
    and control owners); `framework.approveMapping` (CISO, risk manager, compliance manager, the
    only roles a mapping definition may route to); `framework.export` (CISO, risk manager,
    internal audit, compliance manager).
13. **Navigation.** Framework Library (`/frameworks`), Framework Mapping (`/frameworks/mapping`)
    and Compliance Obligations (`/obligations`) are enabled in the Policy and Control Mapping blade
    with `framework.view`, and Approvals is shown to holders of `framework.approveMapping`.
    Framework, mapping and obligation record types are added to the blade's Change History.

**Alternatives not taken.** Seeding the catalogs into every organization by migration (a
framework would appear to apply, and an import would bypass the activation by a second person).
Shipping ISO or CIS identifiers with titles (licensed). Carrying mappings forward to the
successor requirement automatically (a judgment made for one text would be presented as made for
another). Using the policy approval definition for mappings (different approvers and exclusions).
Storing obligation due dates computed from a guess of the organization's fiscal calendar.

**Consequence.** G13 (Statement of Applicability) builds on applicability and mappings; G12
(testing) and G15 (assessments) add evidence of operation, which mappings deliberately do not
claim. Frameworks and mappings are not yet record registry types, so they are not in global
search or the shared related-records panels.

## ADR-032: Findings and remediation actions (platform phase G11)

**Status:** accepted. Implements G11 of the platform plan (sections 4.2, 5.5 and G11). Details in
[FINDINGS_AND_REMEDIATION.md](FINDINGS_AND_REMEDIATION.md).

**Context.** Findings from audits, tests, monitoring and reviews had nowhere to live, the exception
plan's E2 remainder (a draft risk from an exception) was outstanding, and an exception's
remediation plan was a single exit-strategy text. The plan asks for one findings register, one
remediation action model generalizing the treatment pattern, and a human "propose a risk".

**Decisions.**

1. **Two additive migrations.** `20261214000000_findings_remediation_enums` adds the enum types,
   the `FINDING` and `REMEDIATION` identifier counters and the exception risk relationship
   `PROPOSED` (enum values must be committed before use; kept on rollback).
   `20261214000100_findings_remediation` adds `Finding`, `FindingLink`, `RemediationAction`,
   `RemediationDueDateChange` and `RemediationDependency` with checks, triggers and revoked
   privileges. No existing row changes. The rollback drops the five tables and keeps every risk
   proposed from a finding or an exception, and the exception links of those risks.
2. **Source and kind instead of one kind.** The plan's entity map gives `Finding` one `kind`
   (assessment, control deficiency, vendor, audit, monitoring, manual). A control deficiency can
   come from a control test or an audit, so G11 records the **source** (assessment, control test,
   vendor, audit, monitoring, manual) and the **kind** (finding or control deficiency) separately.
   The Control deficiencies preset filters on kind; G12 adds the deficiency detail table.
3. **Three finding statuses for now.** Open, In Remediation and Closed. The plan's Proposed status
   belongs to findings generated by assessments (G16) and is added then; nothing in G11 creates a
   finding automatically. Pending Validation is shown per action (Awaiting validation) rather than
   stored on the finding, and Dismissed is not built: a finding closed without remediation is
   closed with its reason. Both are listed in the backlog. Closing is manual, needs every action
   validated or cancelled, and never touches a linked risk.
4. **Treatments stay where they are.** `RemediationAction` is patterned on `RiskTreatment` (original
   and current due dates with recorded changes, self-reported completion, independent validation)
   but treatments are not migrated into it: they are tied to risk assessments, approvals and the
   risk lifecycle, which G11 does not change. The plan's other remediation subjects (risk, vendor,
   audit request) arrive with their phases; the exclusive arc has two arms now (finding,
   exception).
5. **Segregation of duties in three places.** The pure rules decide what the page offers and what
   the service accepts (one function). The owner cannot move their own deadline, cancel or validate;
   whoever reported completion cannot validate or reject it. CHECK
   `RemediationAction_validation_segregation_of_duties` and the transition trigger refuse the same
   in the database.
6. **The original due date is immutable.** Trigger-enforced. A current due date change must have a
   matching `RemediationDueDateChange` row written first in the same transaction, which is
   append-only for the runtime role.
7. **Dependencies cannot form a cycle.** Checked by the pure `wouldCreateCycle`, serialized per
   organization with a transaction advisory lock, and checked again by the trigger with a recursive
   query, so concurrent additions cannot close a cycle between them.
8. **Visibility follows the parent.** An action is visible with its finding or exception, and to
   its owner, who may not see the parent (then shown as "a finding you cannot see"). Findings use
   the risk pattern: organization, clearance and scope, with the owner and the creator as parties.
9. **Propose a risk is a person's act.** The risk form is prefilled from the source and saved by
   the person through `insertNewRisk`, so the risk is a Draft with no assessment and no score. The
   link back (`PROPOSED_RISK` on the finding, `PROPOSED` on the exception) is written and audited
   in the same transaction and cannot be removed (the finding link by the service and a trigger,
   the exception link by the service). Proposing needs
   `risk.create` plus `finding.manage` on the finding or `exception.edit` on the exception.
   `PROPOSED` cannot be chosen when linking a risk to an exception by hand.
10. **Six permissions (68).** `finding.view` for every internal role; `finding.create` for the
    remediation leads (CISO, cyber risk manager, compliance manager), security analysts and risk
    assessors; `finding.manage` for the leads on any finding and for analysts and assessors on
    findings they own or recorded; `finding.export` for the leads and internal audit;
    `remediation.manage` and `remediation.validate` for the leads. Control testers and auditors
    cannot record findings yet (G12 and G30 decide how their findings are recorded).
11. **Estimates are labelled.** Estimated cost and estimated risk reduction are shown as estimates
    and read by no scoring function.
12. **Not registry types yet.** Findings and actions are not record registry types, so they are not
    in global search, comments or the shared related-records panels; their pages show their own
    links and history. Recorded in the known limitations.
13. **Navigation.** Findings (`/findings`) and Remediation Actions (`/remediation`) are enabled
    under Risk Management with `finding.view`, and the Exception Management Remediation Plans tab
    (`/exceptions/remediation`) is enabled as the same register fixed to exceptions.

**Alternatives not taken.** Migrating `RiskTreatment` rows into `RemediationAction` (would change
approved assessments' treatment history). Creating a risk automatically when a high-severity
finding is recorded (the plan requires a human-reviewed proposal; an automatic risk would also
appear scored or unowned). Deriving residual reduction from validated actions (residual risk is
assessed, never derived). A finding status driven automatically by action progress beyond the
first action (closure is a judgment).

**Consequence.** G12 builds control testing on findings of kind control deficiency and on
remediation actions; G16 adds assessment findings with the Proposed status; G23 adds vendor
findings. The server action body limit stays at 2 MB from G10; G11 does not need more.

## ADR-033: Control testing and deficiencies (platform phase G12)

**Status:** accepted. Implements G12 of the platform plan (sections 4.3, 5.6 and G12) and the
exception rule E4. Details in [CONTROL_TESTING.md](CONTROL_TESTING.md).

**Context.** Control effectiveness was only ever asserted: by assessors in the risk wizard and by
requesters on exceptions. Nothing recorded how a control was tested, by whom, or whether someone
independent agreed. G11 left the control deficiency kind of finding without its detail table, and
the exception rule "a failed required compensating control flags the exception" waited for tests.

**Decisions.**

1. **Two additive migrations.** `20261215000000_control_testing_enums` adds the
   `ControlTestStatus` and `DeficiencyClassification` types and the `CONTROL_TEST` identifier
   counter (kept on rollback, like earlier enum migrations). `20261215000100_control_testing` adds
   `ControlTestPlan`, `ControlTest`, `ControlTestResult` and `ControlDeficiencyDetail`, and four
   nullable or defaulted columns: `AssessmentControl.testOverrideRationale`,
   `RiskAssessment.controlTestCheck`, `ExceptionControl.failedTestId` and
   `ExceptionControl.testFailureFlaggedAt`. No existing row changes meaning. The rollback drops the
   tables, columns, triggers and functions and keeps the identifier counters.
2. **Design and operation are separate.** A test concludes on each separately (Effective,
   Partially effective, Ineffective or Not tested). The overall result is a project default rule,
   versioned `effectiveness-rollup-v1` and stored on each result: the worse of the two, and Not
   tested when either side is not tested. Pages show the two columns, and the overall only labelled
   as the project rule. A control that has never been tested is counted as not tested, never as
   effective and never as zero.
3. **Independence in three places.** The control's operator never tests it; the reviewer is never
   the tester or the operator. The pure rules (`testerBlocker`, `reviewerBlocker`) decide what the
   page offers and what the service accepts; check constraints (`ControlTest_reviewer_independent`,
   `ControlTestResult_reviewer_independent`) and the `control_test_integrity` trigger refuse the
   same in the database. The trigger compares with the control's operator at the time of writing.
4. **Results are append-only.** Concluding a review writes one `ControlTestResult` row, which the
   runtime role cannot update, delete or truncate. Reviewed and cancelled tests are frozen by the
   trigger. Plans, tests and deficiency details are never deleted by the runtime role.
5. **A failing review creates the deficiency, under the reviewer's authority.** A test fails when
   either conclusion is Ineffective or Partially effective. Concluding it creates, in the same
   transaction: a finding of kind control deficiency with source control test, linked to the
   control; its `ControlDeficiencyDetail` (root cause and impact from the test, affected framework
   requirements from the control's approved mappings on active versions, compensating controls
   from the library, retest requirement, proposed classification); a remediation action; and the
   exception flags. These are created under `control.reviewTest`, not `finding.create` or
   `remediation.manage`: the review is the decision, and requiring the reviewer to also hold
   finding permissions would block internal audit, who may not record findings by hand. The
   finding owner is the control owner, or the remediation owner when the control has none (the
   CISO is never a default owner). The finding is Internal.
6. **Snapshots, not live links.** Affected requirements and compensating controls are stored as
   JSON snapshots at the moment the deficiency is found, immutable by trigger, because the
   classification and the remediation are judged against what was true then. Live mappings remain
   on the control.
7. **Classification follows decision M3.** Anyone with `control.test` may propose deficiency,
   significant deficiency or material weakness; only `control.classifyDeficiency` (internal audit
   and the CISO) finalizes it, with a rationale, never the person who performed the test (service
   and trigger). A final classification never changes.
8. **Retest before closure.** A deficiency requires a retest unless the reviewer unticks it. While
   one is pending, the finding cannot be closed even with every action validated. The next
   reviewed test of the control that passes (every tested aspect Effective) satisfies the retest,
   audited on the finding.
9. **Required compensating controls flag exceptions (E4).** When a failing review concerns a
   control that is a required compensating control on an exception that is not closed, rejected,
   revoked or withdrawn (drafts and expired exceptions included), the exception control records the failed test
   and every linked risk not already flagged is flagged for reassessment, audited on the
   exception and the risk. The flag stays as history; a later passing test does not clear it,
   because whether the exception remains acceptable is a person's decision.
10. **Due dates come from the plan.** The next test is due one frequency interval after the end of
    the period of the newest reviewed test under the active plan, or on the plan's first due date
    before there is one; continuous and event-driven controls are not scheduled. Tests outside a
    plan do not move the schedule. Overdue is past the due day; due soon is within 30 days.
11. **The assessment check applies to new drafts only.** The wizard shows each control's newest
    reviewed test beside the assertion. `assessment/rules.ts` refuses submission when an assertion
    of Effective contradicts a newer Ineffective conclusion, unless a rationale of at least ten
    characters is given. Only drafts started after G12 (`controlTestCheck = true`) are checked, so
    no draft or approved assessment changes meaning; approved assessments are never recalculated.
12. **Four permissions (72).** `control.planTests`, `control.test`, `control.reviewTest` and
    `control.classifyDeficiency`. The CISO holds all four; the cyber risk manager and the
    compliance manager plan, test and review; internal audit plans, tests, reviews and classifies
    (internal audit was a read-only role until now: the authz test records the exception); the
    control tester tests. Control owners and external roles get none. `control.export` covers the
    test register and `finding.export` the deficiency register.
13. **Navigation.** Overview (`/controls/overview`) and Control Testing (`/controls/tests`) are
    enabled under Policy and Control Mapping with `control.view`, and Control Deficiencies
    (`/controls/deficiencies`) with `finding.view`. Controls gain Testing and Deficiencies tabs;
    a test has Overview, Review and History (ADR-011).

**Alternatives not taken.** Deriving control effectiveness on the control record from the latest
test (assertions and tests are different evidence; the wizard shows both). Recalculating open or
approved assessments when a test fails (the plan forbids it; the exception and risk flags ask a
person to reassess). Requiring `finding.create` from reviewers. Clearing the exception flag on a
passing retest. One merged effectiveness percentage.

**Consequence.** G13 (Statement of Applicability) can show tested status per requirement through
mappings; G15 (control assessments) reuses the plan and review pattern. No reminders are sent for
due tests (`NOTIFY_EMAIL_ENABLED` and `NOTIFY_TEAMS_ENABLED` stay off) and the server action body
limit stays at 2 MB.

## ADR-034: Statement of Applicability (platform phase G13)

**Status:** accepted. Implements G13 of the platform plan (sections 10 and G13). Details in
[STATEMENT_OF_APPLICABILITY.md](STATEMENT_OF_APPLICABILITY.md).

**Context.** G10 added frameworks, licence handling and mappings, but shipped no ISO content, and
nothing recorded which ISO/IEC 27001 controls an organization applies and why. Certification
bodies expect a Statement of Applicability that is approved, versioned and reproducible.

**Decisions.**

1. **Two additive migrations.** `20261216000000_soa_enums` adds `SoaStatus`, `SoaApplicability`,
   `SoaImplementationStatus` and the `STATEMENT_OF_APPLICABILITY` workflow record type (kept on
   rollback, like earlier enum migrations). `20261216000100_statement_of_applicability` adds
   `StatementOfApplicability`, `SoaEntry`, `SoaEntryRisk`, `SoaEntryEvidence` and
   `SoaPublication`, the nullable `RecordVersion.soaId` and `WorkflowInstance.soaId`, a third arc
   on the record version and workflow instance subject checks, triggers, revoked privileges, and
   the default approval definition for every existing organization. No existing row changes
   meaning. The rollback drops all of it and restores the G10 subject checks.
2. **ISO identifiers ship as identifiers only.** The Annex A identifiers of ISO/IEC 27001:2022
   (93 controls under A.5 to A.8) ship in a separate list of identifier catalogs with a stricter
   loader rule than the public catalogs: licence and content scope `IDENTIFIERS_ONLY`, the file
   must name the licensed publication, and no row may hold a title, text, category, source
   reference or obligation. The public catalogs keep their unchanged rule and tests. Titles and
   text are customer-supplied, by importing a customer-licensed catalog with G10's attestation.
3. **Only from an active ISO/IEC 27001 version, one statement per version.** The framework is
   recognized by key or name (`isIso27001`). Entries are created for every requirement without
   sub-requirements and start undecided; undecided is never counted as not applicable.
   Organization controls from the Control Library can be added beyond Annex A and removed with a
   reason; Annex A entries cannot be removed (service and CHECK).
4. **A mismatched decision is refused, not cleaned up.** A justification for inclusion on a
   not-applicable entry, a justification for exclusion on an applicable one, or an implementation
   status on a not-applicable one is a validation error and a CHECK violation. The form sends only
   the fields the decision uses.
5. **Approval through the workflow engine; authors from the audit history.** Submission binds the
   run to a record version and its hash (ADR-026). The default definition is one step for the CISO,
   excluding the submitter and the authors: everyone with an audited edit since the last
   publication, or since creation before the first. Routing may be changed by proposal to the CISO
   or the compliance manager (`soa.approve`). In review, nothing in the statement can change
   (service and trigger). Submitting content identical to the latest published version is refused,
   so every version records a change.
6. **Published versions are immutable and reproducible.** Approval creates `SoaPublication`
   version n+1 pointing at the approved record version, with the same hash (trigger); the runtime
   role cannot update or delete publications or record versions. Exports and the version page read
   the stored content and check its hash; they never rebuild it from live entries. The difference
   between consecutive versions is computed from the two stored contents.
7. **Licensed text needs an attestation.** Requirement titles and text, and the descriptions
   entered on framework entries, are written into the content only when a licence is attested on
   the framework version (G10) or on the statement. The statement attestation needs `soa.prepare`
   and `framework.import`, is audited and immutable (trigger). Organization controls are always
   included. Earlier published versions are not changed by a later attestation.
8. **Exports are per reader.** CSV and print include risks and evidence the reader may see and
   count the rest ("n not visible to you"), using the risk register's and the Evidence Library's
   visibility rules. For one reader a version gives identical bytes every time; two readers may get
   different files. The working copy can be exported, labelled "Draft, not approved". Every export
   and printed page is audited.
9. **Evidence links have their own table.** `SoaEntryEvidence` joins entries to library evidence
   rather than adding a subject type to `EvidenceLink`. A statement link therefore does not make a
   document visible to anyone (the library rule is unchanged), and the evidence document page does
   not list statements that use it. Links are removed, never deleted, with who removed them.
10. **Four permissions (76).** `soa.view` for every role holding `framework.view`; `soa.prepare`
    for the CISO, cyber risk manager and compliance manager; `soa.approve` for the CISO and
    compliance manager; `soa.export` for those three and internal audit. External roles get none.
11. **Navigation.** Statement of Applicability (`/soa`) is enabled under Policy and Control
    Mapping with `soa.view`; Control Assessments stays disabled until G15. A statement has Entries,
    Approval, Published versions and History tabs (ADR-011). Approval steps appear on Approvals,
    in My Work and in the in-app reminders.

**Alternatives not taken.** Shipping ISO titles (licensed). Computing the statement live from
mappings instead of recording decisions. Re-publishing unchanged content. A shared evidence
subject type, which would have made statement links grant visibility. Clearing mismatched
justifications silently. Rebuilding published versions on export.

**Consequence.** A certification audit can be given an approved, numbered version with its
difference from the last one. Not built: carrying decisions forward to a new framework version,
statements for other frameworks, review-date reminders, saved views for statements and test
results per entry. No notifications leave the machine (`NOTIFY_EMAIL_ENABLED` and
`NOTIFY_TEAMS_ENABLED` stay off) and the server action body limit stays at 2 MB.

## ADR-035: Assessment templates and builder (platform phase G14)

**Status:** accepted. Implements G14 of the platform plan (Blade 1). Details in
[ASSESSMENT_TEMPLATES.md](ASSESSMENT_TEMPLATES.md).

**Context.** G13 delivered governance artefacts through the workflow engine. Blade 1 needs reusable
questionnaires before assessments (G15) can run.

**Decisions.**

1. **Two additive migrations.** `20261217000000_assessment_template_enums` and
   `20261217000100_assessment_templates` add template tables, workflow subject arc, triggers,
   revoked privileges and the default CISO approval definition (hash pinned in unit tests).
2. **Working copy in relational tables; published content in `RecordVersion`.** Approval publishes
   `TemplatePublication` bound to the record version and hash; the runtime role cannot update
   publications.
3. **Pure rules module** for conditions, cycle detection, scoring, submission issues and preview.
4. **Eighteen starter templates** as original content, `isStarter = true`.
5. **Four permissions (80).** `template.view`, `template.manage`, `template.approve`, `template.export`.
6. **Navigation.** Blade 1 group *Automated Risk Assessments* with Templates and Builder enabled.

**Consequence.** G15 can reference published template versions. Finding rules are stored; execution
waits for G16.

## ADR-036: G15 engagement assessment records

**Date:** 2025-12-03 **Status:** Accepted

**Context.** G14 published immutable template versions. G15 runs assessments against a frozen
publication and scoring model, with scoped assignees, workflow approval and segregation between
assessor and reviewer.

**Decisions.**

1. **`EngagementAssessment`** rows reference `templatePublicationId` and `scoringModelVersionId` at
   create time (immutable for the run).
2. **Workflow subject** `ENGAGEMENT_ASSESSMENT` with parties SUBMITTER and ASSESSOR; default
   definition hash pinned in unit tests (`c3267a710e…`).
3. **Submission content** stores answers keyed by template question keys; assignees edit only
   scoped questions; submit starts workflow with status UNDER_REVIEW.
4. **Five permissions (85 total).** `engagement.view`, `engagement.manage`, `engagement.respond`,
   `engagement.approve`, `engagement.export`.
5. **Record kit** comments and evidence on `ENGAGEMENT_ASSESSMENT`; global search excludes the type
   until a dedicated search adapter is needed.

**Consequence.** G16 can evaluate finding rules against stored responses. Control-effectiveness
preset filters `AssessmentType.SECURITY_ARCHITECTURE` starter templates.

## ADR-037: Assessment finding rule runtime (platform phase G16)

**Status:** accepted. Implements G16 of the platform plan (Blade 1).

**Context.** G14 stored finding rules on templates; G15 runs engagements with frozen template
publications and autosaved responses. Findings from assessments must be proposed for human triage
before they enter the register or feed risk workflow.

**Decisions.**

1. **Two additive migrations.** `20261219000000_finding_proposed_enums` adds `PROPOSED` and
   `DISMISSED` to `FindingStatus`. `20261219000100_finding_rules_runtime` adds
   `EngagementAssessmentFinding` (one row per assessment and rule name), updates
   `Finding_closure_matches_status` and `finding_integrity`, and revokes DELETE on the citation
   table.
2. **Pure `evaluateFindingRules`** in `template/rules.ts`, sharing `evaluateCondition` and
   skipping rules that depend on hidden questions (same visibility as submission).
3. **Sync on submit and on final approval** via `syncEngagementGeneratedFindings`: upsert at most one
   PROPOSED finding per rule; auto-dismiss PROPOSED rows when a re-evaluation no longer matches.
   Default generated severity is Moderate (not a risk rating).
4. **Triage** uses existing `finding.manage`: accept to Open, merge (dismiss proposal with target
   noted in the reason) or dismiss. No new permission.
5. **Assessment Findings** tab enabled at `/assessments/findings` (register preset). Citation panel
   on the finding detail page.

**Assumption.** Merge records the target finding number in the dismissal reason only; it does not
copy remediation or links onto the target in this phase.

**Consequence.** G17 can add scoring factors and prioritization without changing this runtime.

## ADR-038: Qualitative scoring depth and prioritization (platform phase G17)

**Status:** accepted. Implements G17 of the platform plan (section 4.3, M11).

**Decisions.**

1. **Two additive migrations.** `20261220000000_g17_enums` adds matrix size, factor kinds, trend and
   treatment priority enums. `20261220000100_g17_scoring_factors_prioritization` adds
   `AssessmentFactorRating`, `RiskScoringModelSelection`, `PrioritizationRuleVersion`,
   `FindingRuleDefaultVersion`, organization `activeRiskScoringModelId` and risk priority snapshot
   fields.
2. **One active scoring model per organization** for new risk assessments (M11). Methodology proposals
   apply to the active model’s versions only; 3×3 and 4×4 are separate models.
3. **Prioritization is a pure module** (`prioritization/engine.ts`) versioned in
   `PrioritizationRuleVersion.weights`. It never changes inherent or residual scores.
4. **Treatment priority and trend** are copied onto `Risk` when an assessment is approved, from factor
   ratings, appetite, crown-jewel links and approved residual history.
5. **Assessment Configuration** at `/assessments/configuration` uses existing `methodology.edit` and
   `methodology.approve` for proposals (scoring model selection, prioritization weights, finding
   default severity).

**Consequence.** G34 remediation prioritization can extend the same weight schema; quantitative models
remain G19.

## ADR-039: Assessment campaigns, schedules and overview (platform phase G18)

**Status:** accepted. Implements G18 of the platform plan (Blade 1).

**Context.** G15–G17 delivered engagement assessments, generated findings and configuration. The blade
still needed population-based distribution, recurrence, reassessment discipline and an overview
dashboard.

**Decisions.**

1. **Two additive migrations.** `20261221000000_g18_enums` adds campaign target kind, schedule
   frequency and counter kinds. `20261221000100_assessment_campaigns` adds campaign and schedule
   tables, issuance links, engagement reassessment fields, the `assessment_schedules` job,
   integrity triggers and revoked DELETE on campaign tables.
2. **Campaigns use existing `engagement.manage`.** Launch pins a `TemplatePublication`, resolves
   targets (business unit, asset or process) and materializes at most one draft engagement per
   target through `AssessmentCampaignIssuance` uniqueness.
3. **Schedules run under the service identity** through `npm run jobs:run -- --job assessment_schedules`,
   using the schedule owner as `createdById` on generated assessments and `recordSystemAudit` for
   materialization and reassessment-due transitions (person `recordAudit` remains for UI launches).
4. **Reassessment months** copy onto engagements at creation; on approval, `nextReassessmentOn` is set
   and the job moves approved engagements to `REASSESSMENT_DUE` when the date passes.
5. **Overview metrics** register under `engagement` in the metric registry; assessment trends stay
   listed as unavailable until G27 snapshots.
6. **Reminders** add `engagement.overdue` and `engagement.reassessment_due` notification rules.

**Assumption.** Vendor targets wait for G21; merge of campaign assessments with prior runs is out of
scope (one issuance row per campaign and target forever).

**Consequence.** G19 quantification and G21 vendors extend populations without changing issuance rules.

## ADR-040: Quantitative analysis (platform phase G19)

**Status:** accepted. Implements G19 of the platform plan (Blade 1, criterion 8).

**Decisions.**

1. **Two additive migrations.** `20261222000000_g19_enums` adds distribution, input, basis and status
   enums plus the `QUANT_ANALYSIS` counter kind. `20261222000100_quantitative` adds analysis, scenario,
   input and result tables with integrity triggers and revoked DELETE on all four tables.
2. **Pure Monte Carlo engine** (`quant/engine.ts`) version `1`, Mulberry32 seed, iteration cap
   50,000; LEF = TEF × vulnerability; SLE = primary + secondary loss; annual loss = LEF × SLE per
   iteration. Qualitative risk scores are never updated from this module.
3. **Baseline + mitigation scenarios** — one `isBaseline` row per analysis; mitigation copies inputs
   and may override them; ROSI uses `(baseline ALE − scenario ALE − cost) / cost`.
4. **Lightweight approval** — draft → submitted → approved/returned with segregation in service and
   `QuantAnalysis_approval_segregation`; approved rows and child inputs are locked by triggers (not
   the shared workflow engine).
5. **Four permissions (89 total).** `quant.view`, `quant.manage`, `quant.approve`, `quant.export`.

**Assumption.** Correlation across risks and portfolio summing remain G34; this phase stores
per-scenario results only.

**Consequence.** G33 scenario templates can reference approved quantitative analyses; G34 can extend
ROSI and correlation without changing stored engine version 1 runs.

## ADR-041: Integration framework (platform phase G20)

**Status:** accepted. Implements G20 of the platform plan (criterion 16).

**Decisions.**

1. **Two additive migrations.** `20261223000000_g20_enums` and `20261223000100_integrations` add
   connections, sync runs, external dedupe references, threat indicators, webhook nonces, the
   `integration_sync` job, integrity triggers and revoked DELETE on sync runs and webhook nonces.
2. **Connector registry in code** lists every spec-named integration with a catalog status; only
   `cisa_kev` is implemented in this phase. NIST NVD is interface-only; commercial connectors stay
   `NOT_BUILT` until G40.
3. **Environment kill switches** (`INTEGRATION_CISA_KEV_ENABLED`, etc.) gate network egress (M10).
   Database `IntegrationConnection.enabled` reflects successful sync health, not operator intent alone.
4. **Inbound webhooks** use HMAC-SHA256 with timestamp skew and a unique nonce table for replay
   protection. Webhook routes are unauthenticated; organization is resolved from the URL slug.
5. **Audit** uses `actorType = INTEGRATION` and `serviceIdentity = integration`. Audit JSON is passed
   through a redaction helper so secret material never persists.
6. **One permission added (90 total).** `integration.view` (system administrator, CISO, cyber risk
   manager, internal auditor). `integration.manage` is unchanged (system administrator only).

**Consequence.** G25 continuous monitoring and G40 commercial connectors extend the registry and add
implementations without changing dedupe or provenance rules.

## ADR-042: Vendor inventory and tiering (platform phase G21)

**Status:** accepted. Implements G21 of the platform plan (Blade 2, Vendor Inventory).

**Decisions.**

1. **Two additive migrations.** `20261224000000_g21_enums` and `20261224000100_vendors` add vendor
   lifecycle, category, tier and factor enums; `Vendor`, services, contacts, business-unit scope,
   `VendorTierAssessment` (append-only assessments; the newest row is current), `RiskVendor`, GIN
   search on vendors, integrity triggers and checks including override justification.
2. **Tiering in pure functions** (`domains/vendor/tiering`) with version `g21-tier-v1` stored on each
   assessment. Recommended tier uses weighted factors; incomplete factors keep a conservative
   recommendation until every factor is recorded. Confirming accepts the recommendation; overriding
   requires a justification audited in the same transaction.
3. **Visibility** follows organization, `vendor.view`, record confidentiality, named-party access and
   business-unit scope on `VendorBusinessUnit`. Linking vendors to risks uses existing risk-edit rules.
4. **Five permissions added (95 total).** `vendor.view`, `vendor.manage`, `vendor.tier`, `vendor.export`,
   `vendor.comment`. Vendor managers hold manage/tier on party-scoped vendors; procurement holds manage
   but not tier.
5. **UI** under a Third-Party Risk Management blade with only Vendor Inventory enabled until later G21–G26
   tabs are delivered.

**Consequence.** G22 intake and lifecycle, G23 assessments and G25 monitoring extend this inventory without
changing identifier or tier-history rules.

## ADR-043: Vendor intake and lifecycle (platform phase G22)

**Status:** accepted. Implements G22 of the platform plan (Blade 2, Vendor Intake).

**Decisions.**

1. **Three additive migrations.** `20261225000000_g22_enums` extends lifecycle, assessment and workflow
   enums; `20261225000100_vendor_lifecycle` adds `VendorIntake`, engagement and record-version links;
   `20261225000200_risk_acceptance_subjects` generalizes `RiskAcceptanceRecord` with a subject check.
2. **Intake as a published vendor-intake template** (twelve questions in `lib/vendor-intake.ts`) backed by
   an `EngagementAssessment` on the vendor. Routing version `g22-routing-v1` derives security, privacy and
   legal review requirements in pure functions (`intake/routing.ts`).
3. **Onboarding lifecycle** in code (`vendor/lifecycle.ts`, version `vendor-lifecycle-v1`) with manual stage
   advances; optional security assessment is skipped when routing does not require it.
4. **Vendor approval** requires CISO or cyber risk manager, excludes the intake requester, and refuses
   approval when linked open assessed risks exist without a vendor-subject `RiskAcceptanceRecord` bound to a
   vendor `RecordVersion`. Exception acceptance rows are unchanged.
5. **No new permissions** (95 total). Intake uses existing `vendor.manage` and `vendor.view`; inventory
   manual create remains `ACTIVE`, intake creates `REQUESTED`.

**Consequence.** G23 due diligence attaches evidence and assessments to vendors already in the inventory;
G24 contract reviews advance lifecycle beyond onboarding.

## ADR-044: Vendor due diligence and assessments (platform phase G23)

**Status:** accepted. Implements G23 of the platform plan (Blade 2).

**Decisions.**

1. **Two additive migrations.** `20261226000000_g23_enums` adds `EvidenceSubjectType.VENDOR`,
   `FindingLinkTarget.VENDOR`, and `VendorDueDiligenceKind`; `20261226000100_vendor_due_diligence` adds
   `EvidenceAttestationDetail`, `vendorId` on `EvidenceLink` and `FindingLink`, and
   `requiresLicenceAttestation` on `AssessmentTemplate`.
2. **Vendor evidence** uses the shared library with due-diligence roles on `EvidenceLink` and an evidence
   adapter on the vendor record registry entry. Attestation metadata is optional per document; expiry on
   `Evidence` is updated when attestation expiry is saved so G6 reminders reuse the evidence job.
3. **Questionnaires:** six original starter templates seeded per organization; licensed templates require
   `licenceAttestation` on submit (audited), matching the framework import pattern.
4. **Vendor assessments** are `EngagementAssessment` rows with `vendorId` set (intake excluded from the
   vendor assessments register). Staff record responses until G26.
5. **Findings and exceptions:** vendor preset registers filter by source and scope; proposing a risk from a
   vendor-linked finding creates `RiskVendor` in the same transaction.
6. **No new permissions** (95 total). Tabs use existing `vendor.*`, `template.view`, `engagement.view`,
   `finding.view` and `exception.view`.

**Consequence.** G24 adds contract security reviews; G26 adds the vendor respondent portal behind a flag.

## ADR-045: Contract security reviews and offboarding (platform phase G24)

**Status:** accepted. Implements G24 of the platform plan (Blade 2).

**Decisions.**

1. **Two additive migrations.** `20261227000000_g24_enums` adds contract and offboarding enums plus
   `CounterKind.CONTRACT`; `20261227000100_contracts_offboarding` adds `VendorContract`, clause reviews,
   `VendorOffboarding` and items, with segregation-of-duties checks on validation.
2. **Contracts** use `CTR-` identifiers, 21 fixed `VendorContractClauseRequirement` values, and statuses
   including `PENDING_LEGAL`. Legal sign-off is a separate field recorded only by users with the
   `LEGAL_REVIEWER` role. Onboarding cannot leave `CONTRACT_REVIEW` until the checklist is complete and
   legal sign-off is recorded. Every UI shows that the checklist is not legal approval.
3. **Reminders** reuse the G6 job with rule `contract.expiring` for named vendor owners when end or renewal
   dates are within 30 days or past.
4. **Offboarding** creates ten checklist items with default assignees from vendor owners; completion is
   self-reported with optional evidence; validation refuses the completer and assigned owner (service and CHECK).
   When every item is validated the vendor moves to `ARCHIVED`.
5. **No new permissions** (95 total). Existing `vendor.view` and `vendor.manage` apply; legal sign-off is
   role-gated only.

**Consequence.** G25 adds continuous monitoring and fourth-party dependencies.

## ADR-046: Continuous monitoring and fourth-party risk (platform phase G25)

**Status:** accepted. Implements G25 of the platform plan (Blade 2).

**Decisions.**

1. **Two additive migrations.** `20261228000000_g25_enums` and `20261228000100_monitoring_dependencies` add
   monitoring signal, vendor dependency, product mapping and monitoring review link tables with `SIG-` identifiers,
   subject exclusive arcs, integrity triggers and revoked DELETE for the application role.
2. **Signals** are recorded from manual entry, file import (behind `VENDOR_MONITORING_SIGNAL_IMPORT_ENABLED`, off
   by default) and connectors (CISA KEV exposure via product mappings after `integration_sync`). Manual and
   connector-created signals start `UNVERIFIED`; verification by `vendor.manage` may create a PROPOSED finding with
   source `MONITORING`, idempotent per `MonitoringReviewLink` rule key.
3. **Fourth-party risk** uses `VendorDependency` rows and pure concentration analysis (shared critical providers,
   geography, single points of failure, no alternatives). An SVG graph and table are shown on the Fourth-Party tab.
4. **Overview, Continuous Monitoring and Fourth-Party** navigation items are enabled; commercial rating platforms
   remain interface-only in the integration catalog (G40).
5. **No new permissions** (95 total). Existing `vendor.view` and `vendor.manage` apply.

**Consequence.** G26 adds the vendor respondent portal behind a flag.

## ADR-047: UX1 navigation and executive dashboard simplification

**Status:** accepted.

**Context.** After G25 the sidebar exposed dozens of links across eight groups; executives saw a
full analyst dashboard with fifteen tiles and three heat maps on one page.

**Decisions.**

1. **Navigation** in `src/lib/navigation.ts`: six primary sections plus Settings (methodology and
   assessment configuration visible only with `methodology.edit`, `methodology.approve` or
   `template.manage`). Blade children move to in-page `SectionTabs`; URLs unchanged. Notifications
   removed from the menu; the bell remains. Command palette entries include every enabled tab URL.
2. **Landing:** Executive, Board viewer and CISO → `/dashboard`; all other roles → `/workspace`.
3. **Executive Overview:** six headline risk metrics, one heat map (`?stage=`, default residual),
   top-five category table with link to `/dashboard/metrics`, needs-attention rows, collapsible
   global filters, definitions and unavailable reasons in a disclosure (not a stale side panel).
4. **No permission or schema changes;** page-level authorization unchanged. Nav filtering is
   convenience only.
5. **`RISK_METRICS` and `METRICS_VERSION` unchanged** for position snapshot compatibility.

**Consequence.** G26 proceeds on `main` without navigation rework.

## ADR-048: Vendor respondent portal (platform phase G26)

**Status:** accepted. Implements G26 of the platform plan (decision M8).

**Decisions.**

1. **Two additive migrations.** `20261229000000_g26_enums` and `20261229000100_vendor_portal` add
   `EngagementResponseSource`, `VendorPortalInvitation`, `VendorPortalFollowUp`, integrity triggers and
   revoked DELETE for the application role.
2. **Feature flag.** `VENDOR_PORTAL_ENABLED` defaults to false; staff workflows are unchanged when off.
   Invitation email delivery stays behind `NOTIFY_EMAIL_ENABLED` (M10).
3. **Separate realm.** `VENDOR_RESPONDENT` receives only `vendorPortal.view`, `vendorPortal.respond` and
   `vendorPortal.upload`. The application layout and generic API handler refuse external-only sessions on
   internal routes. Portal routes live under `/vendor-portal` with a minimal shell (no product navigation).
4. **Scope.** One invitation binds one email to one vendor-linked `EngagementAssessment`. Token is stored
   as SHA-256; accept provisions or reuses a respondent user without internal roles.
5. **Provenance.** Portal saves set `responseSource` to `VENDOR_PORTAL` and the UI labels them
   **provided by vendor, not verified**. Staff saves remain `INTERNAL`.
6. **Rate limits.** In-process per-user limits on portal mutations (documented limitation; no shared store).

**Consequence.** G27 adds reporting snapshots and period comparison.

## ADR-049: Reporting snapshots and period comparison (platform phase G27)

**Status:** accepted.

**Decisions.**

1. **Two additive migrations.** `20261230000000_g27_enums` and `20261230000100_report_snapshots` add
   `ReportSnapshot`, sections and classification-aware risk and exception rows; append-only privileges for
   `crip_app`; partial unique index for scheduled period captures.
2. **Position snapshots stay separate.** Risk-only snapshots (`PositionSnapshot`) are unchanged. Multi-domain
   reporting uses `ReportSnapshot` with one section per metric domain and a combined `metricsVersion`.
3. **Permissions.** `reporting.snapshot.capture` (CISO and cyber risk manager) and `reporting.snapshot.view`
   (executive, board, compliance, internal audit, read-only, security analyst, risk approver, plus capture roles).
   Rows below the reader's clearance are counted but not named on the detail page.
4. **As-of validity.** Exceptions valid on calendar day D use `ExceptionAuthorizationPeriod` and
   `periodCovers`; API routes under `/api/v1/reporting/as-of/*`. Approved `RecordVersion` rows on or before D
   are listed read-only for auditors.
5. **Scheduled capture.** `report_snapshots` job installs enabled; actual captures run only when
   `REPORT_SNAPSHOT_SCHEDULE_ENABLED` is `true`, impersonating the first CISO or cyber risk manager in the org.

**Consequence.** G28 builds executive and compliance dashboards from snapshots and the metric registry.

## ADR-050: Executive and compliance dashboards (platform phase G28)

**Status:** accepted.

**Decisions.**

1. **Blade 4 navigation** under Governance and Reporting: in-page tabs for Executive Overview (`/reporting`),
   Risk Posture (`/dashboard`, unchanged URL), Third-Party Risk (`/reporting/vendors`), Remediation
   (`/reporting/remediation`), Exceptions Overview (existing `/exceptions/overview`), and Reporting Snapshots.
   Home and CISO landing move to `/reporting`; the vendor blade Reporting tab redirects to `/reporting/vendors`.
2. **Metric domains** registered for remediation, findings, vendors, control tests, control deficiencies,
   regulatory obligations and quantitative analyses. Risk domain definitions and `METRICS_VERSION` are unchanged
   for position snapshots.
3. **Global vendor-tier filter** joins the filter bar and maps only on the vendor register.
4. **Executive Overview** shows six cross-domain headline metrics and a needs-attention list aligned with UX1;
   domain detail stays on reporting sub-tabs. Period-over-period comparison remains on Reporting Snapshots.
   Audit readiness and summed financial exposure stay listed as unavailable (G30 and G34).
5. **Hidden-by-access disclosure** on the exception overview matches the risk dashboard pattern.
6. **No schema or permission changes.**

**Consequence.** G29 adds framework compliance, control effectiveness and regulatory obligation dashboards.

## ADR-051: Framework compliance, control effectiveness and obligation dashboards (platform phase G29)

**Status:** accepted.

**Decisions.**

1. **Reporting tabs** under Blade 4: Framework Compliance (`/reporting/frameworks`), Control Effectiveness
   (`/reporting/controls`) and Regulatory Obligations (`/reporting/obligations`), each behind the same permissions as
   their source registers (`framework.view` or `control.view`).
2. **Requirement postures** are pure functions (`src/server/domains/framework/compliance.ts`): applicable, not
   applicable, mapped, validated coverage, effective control, insufficient evidence, deficiency, not assessed and
   compliance gap are counted **separately** per requirement on active framework versions; mapping coverage, evidence,
   testing and deficiencies never merge into one figure or a certification percentage.
3. **Metric domain** `frameworkCompliance` registers one count metric per posture; drill-down is the compliance
   register on the Framework Compliance page (`posture`, optional `framework` and search). Obligation and control
   test/deficiency metrics from G28 power the other two dashboards.
4. **Trends** read selected metrics from reporting snapshots when the reader has `reporting.snapshot.view` and at least
   two snapshots share the domain's current `metricsVersion`; otherwise the UI explains that snapshots are needed.
5. **No schema or permission changes.**

**Consequence.** G30 adds audit engagements, external auditor access and the Audit Readiness dashboard.

## ADR-052: Audit readiness and external auditor access (platform phase G30)

**Status:** accepted.

**Decisions.**

1. **Engagements and PBC requests** are first-class records (`AUD-`, `REQ-`) with independent submission
   and review status. Evidence is linked from the shared library; auditors see only evidence attached to
   requests on their engagement (plus explicit scope entries and engagement findings).
2. **`AUDITOR_ACCESS_ENABLED`** gates grant issuance and the `/auditor-portal` realm, mirroring G26. Accept
   links are shared manually until M10 email delivery is approved.
3. **Permissions.** `audit.engagement.view` for CISO, cyber risk manager, internal auditor, compliance
   manager, business risk owner, control owner, treatment owner, executive and system administrator
   (view only). `audit.engagement.manage` and `audit.engagement.grant` for CISO, cyber risk manager,
   internal auditor and compliance manager. `auditorPortal.view` for `EXTERNAL_AUDITOR` only.
4. **Metric domain** `auditEngagement` on `/reporting/audits` drills down to `/audits` (requests) and
   `/findings` (audit finding posture).
5. **Auditor reads** are audited as `auditor.read` separately from staff `audit_engagement.*` mutations.

**Consequence.** G31 board reporting can reuse the engagement register; external access remains read-only and
time-boxed.

## ADR-053: Board Dashboard and approved board records (platform phase G31)

**Status:** accepted.

**Decisions.**

1. **Two additive migrations.** `20270102000000_g31_enums` and `20270102000100_g31_board_records` add `BoardRecord`,
   `BoardRecordPublication`, workflow arcs on `RecordVersion` and `WorkflowInstance`, immutability for published records,
   and revoked UPDATE on publications for `crip_app`.
2. **Snapshot-only figures.** The board view composes the specification's topics from a single `ReportSnapshot` at
   submit time; the published `RecordVersion` stores the composed JSON and hash. Live dashboards are not used on the
   board page.
3. **Narrative topics.** Management actions and decisions requiring board attention are entered by preparers; they are
   never inferred from metrics.
4. **Workflow.** Default approval is CISO then executive confirmation; organizations may replace the definition. New
   permissions: `reporting.board.view`, `reporting.board.prepare`, `reporting.board.approve` (107 total with G30).
5. **BOARD_VIEWER least privilege.** Board viewers receive only `reporting.board.view` (not `dashboard.view`,
   `reporting.snapshot.view`, register reads or `audit.engagement.*`) and land on `/reporting/board`.
6. **Reporting snapshot domain CHECK.** `20270102000200_snapshot_domain_g29_g30_g31` reaffirms `frameworkCompliance`
   (G29) and `auditEngagement` (G30) after G31 migrations; G31 does not add a snapshot section domain.

**Consequence.** G32 adds the report builder and scheduled exports.

## ADR-054: Report builder, scheduled reports and exports (platform phase G32)

**Status:** accepted.

**Decisions.**

1. **Two additive migrations.** `20270103000000_g32_enums` and `20270103000100_report_builder` add `ReportTemplate`, `ReportSchedule`, `ReportScheduleRecipient`, `ReportRun`, and in-app `ReportDistributionList` tables, dataset key CHECK constraints, run integrity triggers, and the `report_schedules` job.
2. **Approved data sources only.** Each register exposes a dataset through `src/server/platform/reporting/datasets/registry.ts` with typed columns and the same visibility filters as list/export. Users cannot author SQL.
3. **Recipient context for scheduled runs.** The job runner calls `readContextFor` per recipient and generates rows under that person's access rules, storing an input snapshot and row JSON on `ReportRun`.
4. **Exports.** CSV uses `toCsv`; Excel uses `exceljs` (MIT, decision M9); PDF uses printable HTML in the browser. PowerPoint is deferred. Every export records generation time and filters in `reporting.exported` audit events.
5. **Distribution.** Recipients are in-app users only. `REPORT_EMAIL_ENABLED` stays off (M10). No email is sent from the report job.
6. **Permissions.** `reporting.template.view` and `reporting.template.manage` for CISO and cyber risk manager; view-only for internal audit, compliance, executives, read-only and analysts where they already hold the underlying export permissions. `BOARD_VIEWER`, `EXTERNAL_AUDITOR` and `VENDOR_RESPONDENT` receive neither permission.
7. **Exception printable report (E6 remainder).** `/exceptions/{number}/print` lays out a single exception for browser print/PDF, audited as `exception.printed`.

**Consequence.** G33 rule-based alerts can reuse the dataset registry pattern for read-only rollups.

## ADR-055: Rule-based emerging risk alerts, threat intelligence and executive insights (platform phase G33)

**Status:** accepted.

**Decisions.**

1. **Three additive migrations.** `20270104000000_g33_enums`, `20270104000100_analytics_alerts`, and `20270104000200_snapshot_domain_intelligence` add `AnalyticsAlert` and `AnalyticsAlertSource`, the versioned eleven-signal rule set (`g33-alerts-v1`), `analytics_alerts` job (`ANALYTICS_ALERTS_JOB_ENABLED` off by default), and `intelligence` as a reporting snapshot section domain.
2. **Rule-based only.** Alerts are labelled `rule-based`, cite source records and `ruleSetVersion`, and are produced by pure functions over existing data. No AI, ML, or outbound threat fetch on intelligence pages.
3. **Visibility.** Listing and API responses omit any alert when the caller cannot see every cited source (record registry and domain permissions). Acknowledgement requires `intelligence.alert.acknowledge` and is audited.
4. **Permissions.** `intelligence.alert.view`, `intelligence.alert.acknowledge`, and `intelligence.alert.manage` for the cyber risk office and selected readers. `BOARD_VIEWER`, `EXTERNAL_AUDITOR` and `VENDOR_RESPONDENT` receive none. Executives and read-only users may view only.
5. **Blade 5 navigation.** `/intelligence` with Overview, Emerging Risks, Threat Intelligence and Executive Insights tabs; future G34–G39 tabs stay `enabled: false`. Reporting blade unchanged.
6. **Executive insights.** Deterministic snapshot comparison reuses `compareReportSnapshots`; not generative AI.

**Consequence.** G34 builds the correlation graph on the same visibility rules.

## ADR-056: Product scope limited to Risk and Exception registers

**Status:** accepted.

**Context.** The owner paused platform expansion phases G34–G41 and asked to hide every other module without deleting code, so modules can be switched back on later.

**Decisions.**

1. **`ENABLED_MODULES` in `src/lib/modules.ts`.** Lists product module ids (risk, exception, control, inventory, policy, frameworks, evidence, findings, remediation, engagement, vendor, reporting, audit, intelligence, integrations, portals, and admin job/workflow surfaces). When unset, only `risk` and `exception` are enabled. `all` or `*` enables every module. Permissions and grants are unchanged; the switch only gates exposure.
2. **Server enforcement.** `src/proxy.ts` and `apiHandler` return 404 for pages and `/api/v1` routes whose module is disabled, including auditor and vendor portals. Navigation, search groups, metric domains, My Work, scheduled jobs (except reminders), record lookup and cross-module links respect the same switch.
3. **Reduced shell.** `/home` replaces executive dashboards when the scope is reduced; navigation shows Risk Register, Exception register tabs, My Work and trimmed Settings (users, organization structure, risk methodology).
4. **No data or permission changes.** No migrations, no seed removal, no dependency changes.

**Consequence.** Re-enabling a module in `ENABLED_MODULES` restores the prior behaviour for roles that already hold that module's permissions. G34–G41 remain in the codebase and plan but are paused (see `docs/GRC_PLATFORM_PLAN.md`).
