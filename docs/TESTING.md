# Testing

## Layers

| Layer | Location | Runs against | Command |
|---|---|---|---|
| Unit | `tests/unit` | nothing external | `npm test` |
| Integration | `tests/integration` | `cyber_risk_test`, as the runtime role | `npm run test:integration` |
| End-to-end | `tests/e2e` | `next dev` on port 3100 using `cyber_risk_test` | `PLAYWRIGHT_CHANNEL=chrome npm run test:e2e` |

`npm run verify` runs lint, typecheck and both Vitest projects.

Integration and end-to-end global setup apply migrations to the test database. The end-to-end
setup also seeds the demo organization there if it is absent. Tests never use the development
database.

## What is covered

**Unit**

- `scoring.test.ts`: score and rating for the whole matrix, band boundaries, invalid input,
  impact aggregation, definition validation, unassessed handling.
- `governance.test.ts`: appetite evaluation and statement precedence, submission rules, lifecycle
  transitions.
- `authz.test.ts`: the permission table, scope, clearance, approver requirements, segregation of
  duties.
- `csv.test.ts`: quoting and formula neutralisation.
- `db-protections.test.ts`: each required trigger, constraint, index and privilege restriction
  is reported when absent. The integration suite also confirms the check passes on the migrated
  database and detects protections removed inside a rolled-back transaction.

**Integration**

- `workflow.test.ts`: the full slice through the domain services, from creating a draft to an
  approved position on the dashboard, including the owner rule (service and database), draft
  concurrency, locking while pending, approval authority, segregation of duties (service and
  database), double-decision refusal, dashboard and register reconciliation, audit completeness,
  methodology change without recalculation, return to assessor, and accepted risks staying in
  the breach count.
- `security.test.ts`: organization isolation for reads, mutations, references, lists, exports,
  approvals, dashboard and audit; read-only users; export permission and audit; audit access;
  classification clearance; party scope; input validation; audit immutability for the runtime
  role and for the schema owner; rollback when the audit write fails; identifier allocation
  under concurrency.

- `users.test.ts`: organization bootstrap with a first administrator (atomic, audited); adding
  users; input validation; refusal for non-administrators including the CISO; role changes with
  reason and audit; no self-change; organization isolation; deactivation and reactivation;
  authority re-checked when an administrator's role has just been removed.
- `treatments.test.ts`: each treatment action and who may take it; refusals for the treatment
  owner (deadline, cancel, validate) and for the completer (validate); stale version refused;
  due date history kept and append-only for the runtime role; overdue measured against the
  current date; database constraints on completion, validation and cancellation; lifecycle
  follows treatments; rating and breach count unchanged by completion; closing (authority,
  reason, state, unfinished treatments, owner cannot close), closed risks leaving the open
  counts and the default register, no edits or assessments while closed; reopening.

Unit tests in `treatment.test.ts` cover the pure treatment rules and that every lifecycle
change they propose is a permitted transition.

- `import.test.ts` (integration): permission by role; every problem reported with line and
  column and nothing written; a file with any problem refused whole; a changed file refused; a
  non-CSV, empty or unparseable file refused; the row and size limits; owners matched only among
  this organization's active users with owner roles; a clean import creating Draft, unassessed
  risks with the batch, audit events and dashboard effect; the same file refused twice, and
  once more by the database; imported risks taking the ordinary path once they have an owner.
- `csv-import.test.ts` (unit): the CSV reader (line endings, quoting, line numbers, byte order
  mark, unclosed quotes) and the row validator, including that the downloadable template imports
  cleanly.

- `workspace.test.ts` (integration, saved views): save with a canonical query, audit event,
  any role with register view can save and a role without it cannot; privacy (another person
  and another organization cannot list, see or delete a view); duplicate names ignoring case
  and simultaneous saves; invalid names and queries refused with nothing written; organization
  or user in the input ignored; the 25-view limit; delete with audit and repeat delete refused;
  a stored query that no longer validates listed as unusable; a view grants no access (a
  Restricted risk stays hidden from a lower-cleared reader); a view gives the same register
  result as the same address; database checks and the case-insensitive unique index.
- `workspace.test.ts` (integration, My Workspace): permission; empty workspace; my risks by
  owner, sponsor and risk manager, unassessed counted separately, outside appetite counted
  under Accept, closed and archived left out, other organizations left out, limit with full
  count; my assessments by state, the latest returned assessment only, other assessors and
  organizations excluded; my approvals with segregation of duties (the CISO who assessed a risk
  is not offered it), no offer to roles without approval authority, decided approvals dropped;
  my treatments with due state against a supplied date, completed work offered only to someone
  who may validate it and not to its owner or reporter, a Restricted risk hiding the treatment
  from an owner below clearance, validated work dropped.
- `saved-view.test.ts` (unit): name rules, canonical query (paging and unknown keys dropped,
  default sort omitted, flags, stability, refusal of values the register refuses), comparison
  of queries. `workspace.test.ts` (unit): due-state boundaries, party roles, assessment
  grouping, and that every role that can view the register can use both features.

**End-to-end** (`workspace.spec.ts`): a risk manager saves the register's filters and sort
order, a duplicate name is refused, the view restores the same result from the unfiltered
register, another user does not see it, it is deleted after confirmation, and the audit history
shows both events; a risk owner's workspace lists their risks and opens one; a read-only user
sees honest empty states; an approver's workspace shows the approvals section.

**Exception management.** `exception-rules.test.ts` (unit): the lifecycle table; effective
status and validity at the boundaries (the day of expiry is valid, the next day is not; an
approved exception becomes active on its effective date); routing for every tier, tolerance and
the owner who requested the exception; duration limits by rating and category; every submission
rule including the residual-below-inherent rule, planned controls and privacy; the content
fingerprint's stability; the policy document's validation. `exception-authz.test.ts` (unit): the
permission grants for every role, record access by party and clearance, and the approval
blocker for each segregation-of-duties case. `format.test.ts` (unit): enum labels, including
acronyms such as CISO. `exception.test.ts` (integration, 35 tests against `cyber_risk_test`):
bootstrap taxonomy and policy; draft numbering, classification, persistence, resume, stale
`rowVersion`, assessment rights and cross-organization references; submission refused while
incomplete; routing for Moderate, High, Critical and outside tolerance; self-approval refused
in the service and the database; concurrence and acceptance by one person refused; only the
named owner accepts; stale version and row version refused; two concurrent decisions, one
wins; rejection; shortening but not lengthening; no backdating; approved but not yet effective;
the decision queue; resubmission with and without material change; withdrawal; expiry shown in
the register, export and detail with no job run, and recorded on the next change; risk links,
audit on both records, a hidden risk reported as not found, the hidden-exception count, and the
risk's scores unchanged; another organization and an uncleared role get not found; export
permission and audit; acceptance records filtered by visibility; append-only privileges and the
database checks and trigger; the Privacy dimension in a risk assessment.

**End-to-end** (`exceptions.spec.ts`): a risk manager requests an exception from a risk's
Exceptions tab, completes the seven steps, leaves and resumes the draft, and submits; the
requester is shown the segregation-of-duties refusal and no decision form; the CISO concurs from
My Approvals; the named risk owner sees the waiting count in the menu and accepts; the exception
is Active and Valid in its header and in the register; the risk lists it and its position is
unchanged; the audit history shows creation, submission, concurrence, acceptance and approval.
A read-only user sees the register but no Create, My Approvals or Audit History entry, and is
refused the request page.

**Exception lifecycle (Phase 2).** `exception-lifecycle.test.ts` (unit): the `exception-v2`
transitions; validity while suspended, renewal-pending and awaiting closure; renewal period
start and gap; next review date and review overdue; the returned-closure status; emergency
duration (72 hours as the effective day plus two); renewal escalation from the third renewal;
emergency routing and the retrospective step; non-waivable matching; the reassessment reason;
policy version 2. `exception-rules.test.ts` gained the renewal and emergency submission rules,
and its assertion that EXPIRED → ACTIVE is refused was replaced by EXPIRED → SUSPENDED, because a
renewal approved after a lapse now legitimately moves EXPIRED to ACTIVE.
`exception-authz.test.ts` gained the four new permissions and the emergency and retrospective
blockers; `db-protections.test.ts` the new checks, indexes and append-only tables.
`exception-lifecycle.test.ts` (integration, 14 tests against `cyber_risk_test`): policy version
2 at bootstrap; renewal through a new version with history, periods, acceptance records and
dates kept; the effective date fixed during a renewal; information requests refused; a renewal
approved after a lapse starts on the approval date with the gap audited; withdrawn and rejected
renewals leave the authorization unchanged; CISO escalation at the third renewal and the
submitter refused as approver; another organization, a stale row version and a lapsed exception
refused; the emergency duration limit, CISO-only approval, retrospective review by someone other
than the approver, closure blocked while it is pending, revocation on rejection, and the
database check and trigger; suspension and reinstatement without extension, wrong role and
organization, and reinstatement refused after expiry; CISO-only revocation that terminates
periods and cancels a pending renewal; closure segregation of duties in the service and the
database; reviews (permission, date limits, overdue filter, append-only); reassessment flags at
authorization and on linking, never writing the risk's scores, visible to a reader of the risk
but not to another organization, and cleared when a new risk assessment is approved.

**End-to-end** (`exception-lifecycle.spec.ts`): a security analyst requests an exception and it
is approved; she records a periodic review and starts a renewal, whose effective date is fixed
in the wizard, and submits it; the exception shows Renewal Pending and still Valid and appears
under Renewal Requests; the CISO and the owner approve version 2 and it shows one renewal; the
cyber risk manager (who has no Revoke action) suspends it, making it Not valid, and reinstates
it; the owner requests closure and has no Validate action; the cyber risk manager closes it; the
audit history shows each step. An emergency exception is approved by the CISO alone, offers no
renewal, and is revoked when the cyber risk manager rejects its retrospective review.

**End-to-end** (`risk-workflow.spec.ts`)

1. A risk manager creates a risk, assigns an owner and identifies it; an assessor completes the
   13-step wizard and submits; an approver approves; the risk appears on the dashboard and its
   audit history is shown. The treatment owner then starts and reports the work complete (and
   is offered no deadline, cancel or validate action); the approver validates it and the rating
   is unchanged; the CISO closes the risk and it leaves the open count and the default register;
   the risk manager reopens it and it is counted again.
   Import: a risk manager uploads a file with a bad category and sees it named with the import
   disabled; a clean file imports two risks as Draft and unassessed; the same file is refused.
2. A risk manager edits an unowned draft (which cannot be identified or assessed), adds a
   control, exports the register as CSV with formula text neutralised, uses the list API, and
   the export and control creation appear in audit history.
3. A read-only user cannot create risks, reach audit history or export.
4. An administrator adds a user, changes their roles and deactivates them, with each step in
   audit history; cannot change their own roles; a risk manager cannot reach user administration.
5. Unauthenticated requests are redirected or refused; the health check answers.

## Scope and roles (platform phase G1)

- `tests/unit/scope.test.ts`: building a scope from assignments, matching a record, the database filter
  equivalent, write refusal, the visibility rules for risks and exceptions with a scope (including
  named parties, clearance and other organizations), and the whole-organization guard.
- `tests/unit/authz.test.ts`: the 22-role table, the empty external roles and the view-only new roles.
- `tests/integration/scope.test.ts`: scope administration (allowed, audited, refused for other roles,
  oneself, missing reason, unchanged and foreign units), database constraints, and risks and
  exceptions under a scope (list, detail, export, dashboard, party access, writes, legal entity
  expansion, clearance, organization isolation, audit and snapshot refusal, external roles).
- `tests/e2e/scope.spec.ts`: an administrator limits a new user to a region; that user sees fewer
  risks, an export that matches, and a 404 for a risk outside the region.

## Shared record kit (platform phase G2)

- `tests/unit/record-kit.test.ts`: the `risk.comment` grants (who, at what scope, nobody read-only,
  board or external, and the risk's visibility applied), the standard record tabs and their checks
  for the risk and exception pages, and the register column helpers (reading the parameter,
  canonical selection, visible columns, the identifier column always present).
- `tests/unit/saved-view.test.ts`: views per register (each register's filters, default sort and
  columns; unknown registers and columns refused; canonical column selection).
- `tests/integration/record-kit.test.ts`: the registry (find and canView for every type; not found
  for another organization, a lower clearance or an unknown type; search under each type's own
  visibility; related records with restricted ones counted, never named), risk comments (named
  owner and manager allowed, audited without the text, merged timeline; refused for read-only,
  board, a non-party owner, another organization and a hidden risk; empty, oversized and
  cross-record corrections refused), saved views per register (separate names, permissions,
  limits, columns and audit; a view grants nothing; a damaged stored view is shown as not usable),
  the database rules (exactly one subject, same organization, same-record corrections, view
  module and columns checks, runtime role cannot change or delete a risk comment), and the
  migration's rollback and re-apply inside a rolled-back transaction, keeping exception comments
  and risk views.
- `tests/integration/evidence.test.ts`: exception comments now go through the shared service.
- `tests/e2e/record-kit.spec.ts`: a risk manager comments on a risk (empty comment refused, audit
  entry shown) and a read-only user sees it without a comment form; the column chooser hides
  columns, survives sorting, and a saved exception view restores its sort and columns on the
  exception register only. The existing register and detail specs run unchanged against the
  refactored pages.

## Organization context and inventory (platform phase G3)

- `tests/unit/inventory.test.ts`: the inventory rules (links to retired records and to closed or
  archived risks refused, edits and retirement by status, `SIMULATED` only in demonstration
  organizations, `AI_DRAFT` never stored, provenance wording), the asset and process input schemas
  (unrecorded values stay unrecorded, checkboxes, recovery objectives in whole minutes up to a year,
  unknown kinds and filter values refused), asset CSV validation (template, unknown and missing
  columns, references to owners and units, line and column of each error, repeated source record
  ids, the importer's scope, the row cap), the `inventory.*` grants (who maintains, who reads, no
  external role), `fmtMinutes`, and the inventory detail tabs.
- `tests/unit/saved-view.test.ts`: the asset and process registers' views (filters, default sort,
  columns and paths).
- `tests/unit/authz.test.ts` and `tests/unit/db-protections.test.ts`: the new permissions in the
  view-only lists, and the new triggers, checks, unique indexes and no-delete tables.
- `tests/integration/inventory.test.ts`: asset and process creation with audit; wrong role,
  foreign references, another organization (not found); party editing by an owner, a stranger
  refused, a stale `rowVersion` refused; retire and reactivate with no delete for the runtime role;
  clearance and business unit scope on read, create and move; export permission; process to asset
  links; risk links needing edit rights on the risk and view access to the inventory record, with
  hidden ones counted, retired records and closed risks refused; exception scope items pointing at
  visible, hidden and retired assets; comments and the merged timeline; asset import
  (all-or-nothing, changed file refused, repeated file refused, source record id already imported
  refused, permissions, rows outside the importer's scope); database rules (`SIMULATED` outside a
  demonstration organization, check constraints, cross-organization triggers); and the migration's
  rollback and re-apply inside a rolled-back transaction, keeping risks, exceptions and their
  scope item text.
- `tests/integration/organization.test.ts`: creating and renaming legal entities, regions and
  business units with audit; names unique ignoring case; wrong role and a scoped administrator
  refused; authority re-read in the transaction; reason required, an unchanged entry refused,
  previous values audited, a region cleared; another organization's rows not found or refused; a
  region-scoped user reaching a business unit moved into that region.
- `tests/integration/migrations.ts`: shared helpers that roll back every migration from a given
  one, newest first, and re-apply them. The G2 rollback test in `record-kit.test.ts` now rolls back
  G3 first, because the G2 rollback restores a two-arc comment check that inventory comments would
  violate.
- `tests/e2e/inventory.spec.ts`: a risk manager creates an asset (an empty form shows field
  errors), links it to a risk from the risk's Assets and Processes tab, sees the audit entry and
  the risk on the asset's Relationships tab; a read-only user sees the links without edit, retire
  or link controls; the crown-jewel filter; retiring an asset with a reason and the history entry;
  an administrator adds a region (a duplicate differing in case is refused) and a risk manager has
  no Organization Structure item and is refused on the page.

The record-kit and saved-view tests used `ASSET` and `assets` as examples of an unregistered record
type and register. G3 registers both, so those tests now use `VENDOR` and `vendors` (vendors arrive
in G21); what they check is unchanged.

## Policy Library and workflow engine (platform phase G5)

- `tests/unit/workflow-definition.test.ts`: the default policy definition parses and matches the
  hash the migration installed; the schema refuses unknown and malformed keys, empty and too many
  stages; validation reports facts, values, roles and fields the record type does not have, and
  requires an unconditional step, unique keys, bounded nesting and the submitter excluded; routing
  for a policy with and without the CISO step, a role fact naming no approving role, dropped
  conditional stages and a route with no step, and every kind of condition; required fields on
  entering a state; excluded parties; why a person may not decide a step; SLA due times.
- `tests/unit/policy-library.test.ts`: the six policy permissions and the holders of each `policy.*` and
  `workflow.*` permission, approval authorities equal to the `policy.approve` holders, the
  navigation items shown only to holders; policy visibility (clearance, owner and author, same
  organization), party-scoped management and the equivalent query filter; submission rules
  (missing fields, change summary from the second version, date order, the definition's required
  fields); a stable hash of the material content that changes when anything an approver sees
  changes; routing facts; the evidence and content freeze at approval and review due.
- `tests/unit/authz.test.ts`: `policy.view` in the view-only lists; the read-only role reads and
  exports what it did before plus `policy.view` (the export check now lists `policy.export` among
  the permissions it must not hold); the executive gains exactly `policy.approve` (ADR-026).
  These are behaviour changes, not loosened tests.
- `tests/unit/saved-view.test.ts` and `tests/unit/db-protections.test.ts`: the policies register's
  views, and the new triggers, checks, unique indexes, append-only and no-delete tables.
- `tests/integration/policy-library.test.ts`: the default definition for every organization;
  create with audit, refusals for the wrong role, a foreign owner and another organization (not
  found), visibility by clearance and party, party-scoped management; the full standard flow
  (compliance review, authority, publish) with audit order; a policy with the CISO step and one
  decider per run; self-approval refused for the submitter, an author and the owner (service);
  no eligible approver refused; incomplete submission, stale `rowVersion`, stale record version or
  hash, an outsider deciding; a material change in review ending the run and invalidating its
  steps, then resubmission as a new record version; an unchanged resubmission reusing the record
  version; return to draft; a new version with change summary and supersession on publish; the
  document locked while in review; in the database, a decision by the submitter or an excluded
  party refused by the CHECK, a decider without an eligible role refused by the trigger, decisions
  and record versions append-only, status and content triggers; definition proposals (validation,
  self-decision refused, rejection, approval with runs keeping their version); control links;
  evidence frozen after approval; the exception link (published versions only, service and
  trigger); export permission and audit; and the rollback of both migrations with record
  preservation and the default definition restored on re-apply.
- `tests/e2e/policy-library.spec.ts`: a risk manager creates a standard owned by someone else and
  submits it and cannot decide it; a read-only user sees it with no controls; the compliance
  manager reviews it from the approvals page; the risk approver approves it as approval
  authority; the risk manager publishes it; an exception names the published version in wizard
  step 2, and the policy lists the exception; the history shows each step.

## Scheduler, notifications and My Work (platform phase G6)

- `tests/unit/my-work.test.ts`: due windows (upcoming, due, overdue) and dedupe keys per rule,
  subject and window; unique items; notification text holding identifiers and dates only;
  preference defaults and overrides; delegation period, overlap and state rules; `stepAuthority`
  for an own role, a delegated role, an excluded delegate or delegator and an earlier decider on
  either side; campaign due dates and audiences; 53 permissions and the holders of `job.view`; the
  navigation shown only to holders; the email and Teams adapters with a fake `fetch` (off by
  default, incomplete settings, token caching, payloads, errors that carry no secret).
- `tests/integration/my-work.test.ts`: the reminders job creates one notification per item as the
  `SYSTEM` actor and nothing new when run again; two concurrent runs serialize; organization
  isolation; a rule turned off creates nothing; an abandoned run is closed as failed; the job's
  read-only context cannot decide or mark anything, and an outsider gets none; exception expiry is
  derived with no job run, and the job then reminds; delegation (a decision on behalf of the
  delegator with both recorded and audited, an excluded delegator refused in the service and by
  the CHECK, revoked and future delegations unused, refusals for overlaps, length, self and wrong
  role, and the decision trigger); acknowledgement campaigns (launch, acknowledge once, refusals,
  what managers and readers see, the reminder, close with a stale `rowVersion` refused, nothing
  after close, closed when a new version is published, database protections); notification
  privacy, read once with audit, mark all, preference refusal, the runtime role unable to change
  or delete notifications or jobs, and the actor CHECK on `AuditEvent`; who may see My Work and the
  Scheduled Jobs page; rollback of the four G6 migrations and re-apply.
- `tests/e2e/my-work.spec.ts`: a policy submitted for approval appears in the approver's My Work
  before the job runs; the job creates the notification once (a second run creates none); the bell
  badge, opening the notification marks it read; the Scheduled Jobs page for an administrator and
  not for a read-only user; the job's run in the audit viewer filtered by actor type; a policy manager asks read-only users to acknowledge the demo policy, a reader
  acknowledges it, and the manager sees progress (each run first closes the open campaign the seed or an earlier run left, because the test database persists); a delegation created (invalid dates shown as
  an error first), listed and revoked from My Work.
- `tests/unit/policy-library.test.ts` no longer asserts the total of 52 permissions; G6 adds
  `job.view`, and the total is asserted in `my-work.test.ts`. `tests/e2e/workspace.spec.ts` looks
  for "My Work" instead of "My Workspace" because the page was renamed. Neither change loosens what
  is checked.

## Global search (platform phase G7)

- `tests/unit/global-search.test.ts`: query parsing (identifiers split into prefix terms, the
  exact identifier kept for ranking, letters in any script, compatibility forms folded, repeated
  words dropped regardless of case, the limits of eight terms and 64 characters, nothing to search
  for); hostile input (quotes, SQL, text-search operators, backslashes, control characters,
  emoji) producing only letters, digits, `:*` and `&`; rank ordering; grouping in a fixed order
  with empty groups left out and no counts; every searchable registry type has a group; no new
  permission (53).
- `tests/integration/global-search.test.ts`: finding records by full, partial and lowercase
  identifier, word prefix and description, with the exact identifier first; extra words narrow
  the result; all seven types grouped in order, with row fields limited to what the register
  shows; five per type; a changed title found by its new words only. Clearance in every type
  (hidden records neither returned nor reflected in any field), a search that reads past hidden
  candidates so they cannot crowd out visible ones, business-unit scope with named parties still
  seeing their records, other organizations never returned (also by exact identifier), an
  external auditor getting nothing; hostile queries treated as plain words, punctuation-only
  queries, validation refusals; the runtime role unable to write `searchVector`; rollback and
  re-apply of the migration keeping every record and rebuilding the vectors and indexes.
- `tests/e2e/global-search.spec.ts`: a risk manager opens the palette with Ctrl+K, types a
  Restricted demo risk's number, sees it selected with its title and classification, presses
  Enter and lands on the risk; words find several types and the arrow keys move the selection;
  Escape closes. A read-only user opening the palette from the header gets "No records you can
  see match this search" for the same number and title, sees only the pages their menu offers,
  and the API returns nothing for the number, refuses invalid, oversized, cross-site and
  header-less requests, and sends `no-store`.
- No existing test was changed.

## Metric registry, global filters and charts (platform phase G8)

- `tests/unit/metric-registry.test.ts`: the 15 risk metric keys in order and the pinned metrics
  version `1fdc3e248840`; what changes a version (calculation, filters, measure, date range) and
  what does not (label, definition); unique keys and every metric filter, ratio numerator and
  date range parsing with its register's schema; the exception metric set, its groups and its
  unavailable list; the filter bar controls per domain; the exception overview navigation item
  with `exception.view`. Global filters: preset periods and explicit dates as UTC days, refusals
  (inverted range, unknown period or severity, oversized id), the mapping of every dimension to
  the risk and exception registers, "not applied" when a domain cannot use a dimension, when a
  figure fixes it to another value and when a figure is a position today or has its own period,
  and the page-level summary. The new exception register filters as where clauses (undecided
  requests, crown jewel, SOX, residual cells, UTC day ranges, closure outcomes, approvals,
  authorizations, renewals) and their refusals. Month and age buckets, and the chart scales
  (steps, axes, clamping, bands, stacks, label thinning).
- `tests/integration/metric-registry.test.ts`: the generic reconciliation. It seeds a copy of
  the demo organization with `seedDemoOrganization` under its own slug and e-mail domain, then for
  every registered domain and metric checks that the value (or a ratio's numerator and
  denominator, or an average's population) equals the row count of the register view its link
  opens, read through the register's list service: as the risk manager, a read-only user and a
  user limited to one business unit, and with severity, business unit with a period, owner, and a
  date range with severity applied. Ratios and averages equal their parts. Every linked chart
  value on the exception overview, and every heat map cell and category figure on the executive
  dashboard, also equals its drill-down. The hidden-by-access count stays organization-wide under
  filters. Refusals: a user without the view permission (overview, evaluation, counting,
  dashboard), invalid global and register filters, and another organization (all figures empty,
  and an id from the demo copy selecting nothing).
- `tests/e2e/metric-registry.spec.ts`: a risk manager opens the exception overview from the menu,
  clicks four count tiles, a ratio's numerator and denominator, and a status bar, and each time the
  register shows the same number of rows; opens a chart's table fallback; sees unavailable metrics
  listed as unavailable. With severity and a period applied, a figure defined by its own severity
  and a point-in-time figure say what they did not apply, and the drill-down carries the filters.
  On the executive dashboard there is no date control, a business-unit filter carries into the
  drill-down with the same count, and a date range in the address is reported as not applied.
  Reads only, so it can be rerun. There is no browser test of a person without `exception.view`,
  because every demo persona has it; the integration and unit tests cover the refusal and the
  menu entry.
- The demo seed's body moved from `prisma/seed.ts` to `prisma/demo-organization.ts` unchanged,
  with the organization name, slug and e-mail domain as parameters. No existing test was changed.

## Control library and Blade 3 (platform phase G9)

- `tests/unit/control-library.test.ts`: the four control permissions exist; `control.view` is held
  by exactly the roles that hold `risk.view` and by no external role; the holders of
  `control.manage`, `control.classify` and `control.export`. The input schema leaves every new
  field empty when not given, refuses values outside the lists and has no designation fields;
  designation needs a rationale and a row version. Yes, no and not recorded mapping (a missing
  designation is never "no"); the applicability target per scope type; compensation blockers
  (self, duplicate, reciprocal, retired); bulk selections with row versions, the 100 limit, the
  reason, duplicates, an inactive owner and missing controls. The register's default sort and
  "not recorded" filters, the required ID column and the `controls` saved-view module. The
  Policy and Control Mapping group: one parent with the 13 section 7 tabs in order, exactly five
  enabled with their permissions, none offered to external roles, and the change history record
  types.
- `tests/integration/control-library.test.ts`: record preservation through the
  `20261212000000_control_library_v2` rollback and re-apply (an existing control's columns, the
  control and link counts, the new tables and columns gone and back, every new field null and
  `rowVersion` 1 afterwards, and the risk still linked). Readers view but cannot create, edit or
  add applicability; external roles and other organizations get forbidden or not found. Control
  owners create and edit every field, audited with previous values; stale row version, a person
  from another organization and an unknown domain are refused. Key control and SOX: refused on
  create and edit, refused to control owners and internal audit, rationale required, stale and
  no-op designations refused, the audit trail, and filtering by "not recorded" and "no". The
  database keeps the code and creator fixed and people in the organization. Bulk reassignment:
  changes and reports unchanged controls with one audited event each; a stale selection changes
  nothing; readers, duplicates, a foreign owner, a foreign control and a short reason are
  refused. Applicability: add, duplicate, foreign target, wrong type, register filter, remove
  and audit; a retired asset is refused and an asset above the reader's clearance is counted,
  not shown; the database refuses a foreign target and a row naming the wrong target.
  Compensation: shown on both controls, duplicate, reciprocal, self and reader refused, removal
  audited; retired and foreign controls refused; the database refuses self, foreign and short
  rationales. Export through the register filter, audited as `control.exported`, refused to
  control owners and readers. The change history is limited to the blade's record types, a
  `Risk` filter matches nothing there (but does in the full viewer), and `audit.view` is needed.
- `tests/e2e/control-library.spec.ts`: the blade lists its five working tabs and none of the
  later ones, stays open with the right tab marked on Policy Exceptions and Change History; a risk
  manager creates a control, edits its domain, frequency and operator, designates it a key control,
  adds and removes where it applies, adds a compensating control and sees it from both sides, and
  finds the changes in Change History; bulk owner reassignment of two controls from the register
  and the CSV export; a read-only user sees the library without New control, export, checkboxes,
  edit or designation, is refused `/controls/new` and the export, and has no Change History tab;
  a control owner can edit but not designate.
- Changed tests, none loosened: `tests/unit/authz.test.ts` counts `control.view` among the view
  permissions of the view-only roles and `control.view` and `control.export` among the read
  permissions of the read-only roles, so every other permission is still refused to them;
  `tests/unit/global-search.test.ts` and `tests/unit/my-work.test.ts` pin the new total of 56
  permissions; `tests/unit/saved-view.test.ts` lists the `controls` module and its path, and uses
  `frameworks` as the name that is not a module. `tests/unit/policy-library.test.ts` looks for the Policy Library
  navigation item among the blade's children as well as top-level items, because it moved under
  the blade's parent item. `tests/integration/policy-library.test.ts` gained assertions that the
  Policy Exceptions filter lists the deviating exception and not an unrelated draft.
  `tests/e2e/evidence-library.spec.ts` opens the blade before looking for the Evidence Library
  link, because the blade is collapsed on the dashboard. `tests/e2e/risk-workflow.spec.ts` adds
  its control on `/controls/new` and checks the new control's page, because the add form moved
  off the register.

## Framework library, mapping and obligations (platform phase G10)

- `tests/unit/framework-library.test.ts`: the six framework permissions and their holders,
  `framework.view` held by exactly the roles that hold `control.view`, and the mapping approver
  roles equal to the `framework.approveMapping` holders; the default mapping definition passes
  definition validation and its SHA-256 is the one the migration backfills. Import validation:
  the CyberRR JSON format (format, version, keys, reserved keys, identifiers, duplicate and
  forward parents), CSV (header, unknown columns, cell count, line numbers, `replaces`) and OSCAL
  (labels, nesting, parameters, withdrawn controls), and `normalizeImport` with form details.
  Obligations only on regulations, and the shape of each deadline kind. Licence rules: ISO, SIG
  and CAIQ names refused as public domain or open, identifiers-only and titles-only scopes,
  attribution for open content, and the attestation requirement. Every shipped catalog is public
  domain or open with attribution, has no licensed name, passes the rules, cites an https source
  (or the EU Publications Office CELLAR identifier) and has the expected requirement counts (CSF
  134, SP 800-53 1,034). Requirement exports exclude licensed text by default. Succession
  (unchanged, changed, replaced, withdrawn, case-insensitive identifiers, unknown replacements and
  the summary), the version decision blocker, mapping submission problems, the strongest approved
  coverage, deadline states and month arithmetic in UTC, and the navigation items with their
  permissions.
- `tests/integration/framework-library.test.ts`: record preservation through the
  `20261213000100_frameworks` rollback and re-apply (existing policy runs and records kept, the
  new tables gone and back, every organization given the mapping definition again with the
  expected hash). Built-in catalogs added awaiting activation; the importer refused as decider in
  the service and by the database check, and an active version's decision fixed by the trigger.
  A customer-licensed import: refused without an attestation, refused when the file changed since
  the check (CONFLICT), attestation audited, export without and with licensed text; an
  identifiers-only version refuses a title in the database. Applicability: nothing assumed, stale
  row version refused, another organization's framework not found. One control mapped to CSF 2.0
  `PR.AA-03` and SP 800-53 `IA-2(1)`, both approved through the workflow, shown in the matrix and
  the export with the audit sequence. Segregation of duties: submission refused while no
  independent approver exists; the submitter, the author and the control owner refused; another
  organization's approver gets not found; the database refuses a direct approval and the runtime
  role cannot delete or rewrite. Roles, organizations, draft-only edits, stale row versions,
  withdraw to draft, return and retire with the exact audit trail. Succession from a second
  version: the superseded version's mappings stay readable with successors linked, can only be
  retired, and a mapping in review on it cannot be approved; unknown replacements refused.
  Obligations from the shipped GDPR, HIPAA and SEC text (GDPR Article 33 is 72 hours from the
  event; SEC Item 106(b) is not scheduled, never shown as met); scheduling, adding, retiring and
  updating deadlines with permissions, audit and row versions; obligations refused on a
  framework that is not a regulation.
- `tests/e2e/framework-library.spec.ts`: an administrator adds NIST CSF 2.0 and SP 800-53 Rev. 5
  when missing and cannot activate them, a compliance manager activates them; a risk manager
  creates a control and maps it to CSF `PR.AA-05` and SP 800-53 `IA-2(2)` from the requirement
  pages, with the disclaimer on each page, submits both and cannot approve them; the compliance
  manager finds them on the Approvals page and approves both; the control's Relationships tab, the
  matrix and the register show them with the disclaimer. A read-only user reads the library,
  mappings and obligations without import, add, export, map, submit or retire controls and is
  refused the import page. The spec works whether or not the database already holds the demo
  frameworks.
- Changed tests, none loosened: `tests/unit/authz.test.ts` counts `framework.view` among the view
  permissions of the view-only roles and `framework.view` and `framework.export` among the read
  permissions of the read-only roles; `tests/unit/global-search.test.ts` and
  `tests/unit/my-work.test.ts` pin the new total of sixty-two permissions then;
  `tests/unit/control-library.test.ts` expects the three newly enabled blade tabs with
  `framework.view` and the four new Change History record types;
  `tests/e2e/control-library.spec.ts` expects Framework Library, Framework Mapping and Compliance
  Obligations in the blade. `tests/integration/policy-library.test.ts` now expects two default
  definitions for a new organization (policy and control mapping) and checks the policy one as
  before. `tests/integration/my-work.test.ts` counts the policy approval decisions kept through the
  G6 rollback, because rolling back to G6 also rolls back G10, whose rollback removes mapping
  decisions with the mappings. `tests/integration/migrations.ts` keeps the
  `20261213000000_framework_enums` migration on rollback, like the earlier enum migrations.

### Findings and remediation (G11)

- `tests/unit/findings-remediation.test.ts`: the six permissions by role and scope; the
  remediation status transitions for owner, manager and validator, including that the owner cannot
  validate, cancel or move the due date and that the reporter cannot validate or reject; due-date
  rules (reason required, no change once settled, the original kept); dependency rules and
  `wouldCreateCycle` (self, direct and longer cycles, unrelated graphs); the finding lifecycle
  (closing needs every action settled, reopening needs a reason); the prefill built from a
  finding and from an exception; `riskLinkSchema` refusing `PROPOSED`; presets and navigation.
- `tests/integration/findings-remediation.test.ts` (32 tests): migration rollback and re-apply
  keeping proposed risks; who may record and edit, validation, the party edit scope and a stale
  `rowVersion`; another organization and a restricted finding reported as not found; the audited
  export; DELETE refused to the runtime role; links to all four target types, refused without
  access to both sides, hidden links counted, a cross-organization link refused by the trigger;
  a risk proposed from a finding and from an exception is Draft with no assessment or score and
  its link cannot be removed (service and trigger); remediation creation and every status change;
  exception plan actions; validation segregation of duties in the service and by the CHECK; the
  original due date immutable (trigger) and due-date changes append-only; dependency cycles refused
  by the service and the trigger; closing and reopening; an action visible to its owner when the
  parent is not.
- `tests/e2e/findings-remediation.spec.ts`: a risk manager records a finding and proposes a risk
  from it, which opens as Draft and unassessed with the link shown and no Remove control; an action
  owned by another person is reported complete by its owner from My Work, who is offered no
  Validate control, and validated by the risk manager, who then closes the finding; a read-only
  user sees both registers and the Remediation Plans tab with no edit, propose or close controls.
- Changed tests, none loosened: `tests/unit/authz.test.ts` counts `finding.view` among the view
  permissions of the view-only roles and `finding.view` and `finding.export` among the read
  permissions of the read-only roles, because both are read permissions;
  `tests/unit/framework-library.test.ts`, `tests/unit/global-search.test.ts` and
  `tests/unit/my-work.test.ts` pin the new total of 68 permissions; `tests/unit/saved-view.test.ts`
  lists the findings and remediation modules and their register paths.

### Control testing and deficiencies (G12)

- `tests/unit/control-testing.test.ts`: the effectiveness roll-up (worse of design and operation,
  Not tested when either side is missing, not tested, insufficient evidence or not applicable; the
  rule version); failing and passing tests; newest result per control; due dates (one interval in
  UTC with month-end clamping, the first due date before any reviewed test, continuous controls
  unscheduled; overdue, due within 30 days, scheduled); plans that test nothing or cannot be
  scheduled; status transitions; tester and reviewer independence; the retest default; test
  submission rules; a pending retest blocking closure; the assessment contradiction (which aspects,
  the ten-character override, and no check for drafts started before G12); the four permissions and
  who holds them; the control and test tabs.
- `tests/integration/control-testing.test.ts`: the rollback keeps controls, findings, actions,
  exceptions and audit history and drops the four tables and four columns; one active plan per
  control, plan audit, due and overdue, a stale `rowVersion`, retirement; plan refusals by role,
  operator as tester and other organization; draft, edit, submit and the submission rules, other
  testers refused; the operator never tests (service and database); roles without `control.test`,
  external roles and other organizations refused; cancelling; the tester and the operator never
  review (service and database), wrong role, wrong organization and stale `rowVersion`; return to
  the tester; append-only results and frozen tests for the runtime role; the full chain from a
  failing review to the deficiency finding (snapshot of an approved mapping and a compensating
  control), its action, the exception flag and the risk reassessment flag, with audit events; the
  deficiency's kind, source and control link kept (service and database); retest before closure;
  no retest when the reviewer says so; classification proposed by testers and finalized by internal
  audit only, never by the tester (service and database), never changed; the assessment check on a
  new draft and not on an older one; My Work and the review queue; exports with audit events; a
  never-tested control counted as not tested.
- `tests/e2e/control-testing.spec.ts`: the IT controls tester sees the new navigation, records a
  failing test and submits it, and is not offered the review; internal audit finds it in My Work,
  concludes it, follows the deficiency link, sees the deficiency panel and finalizes the
  classification; the compliance manager finds it in the Control Deficiencies register and the
  control's Testing tab, and the overview shows never-tested controls.
- Changed tests, none loosened: `tests/unit/authz.test.ts` adds `control.test` to the control
  tester's grants and allows internal audit's four control testing permissions in the read-only
  roles check, because plan decision M3 gives internal audit the deficiency classification and
  ADR-033 testing and review; `tests/unit/findings-remediation.test.ts`,
  `tests/unit/framework-library.test.ts`, `tests/unit/global-search.test.ts` and
  `tests/unit/my-work.test.ts` pin the new total of 72 permissions;
  `tests/unit/saved-view.test.ts` lists the control test and deficiency modules;
  `tests/unit/control-library.test.ts` and `tests/e2e/control-library.spec.ts` expect the Overview,
  Control Testing and Control Deficiencies tabs to be enabled and the change history to include
  control test record types; `tests/integration/migrations.ts` keeps the G12 enum migration on
  rollback.

### Statement of Applicability (G13)

- `tests/unit/soa.test.ts`: who holds the four `soa.*` permissions and that external roles hold
  none; approval routing only to `soa.approve` holders; the default definition and its hash in the
  migration backfill, single CISO step, submitter and authors excluded, and refusal of a definition
  routing to another role; the shipped ISO/IEC 27001:2022 identifiers (97 rows, 37, 8, 14 and 34
  controls under the four themes, no titles or text) and that they are not listed as a public
  catalog; ISO recognition by key or name; which frameworks are licensed and when licensed text is
  included; the submission rules (decision, matching justification, owner, implementation status,
  evidence when implemented, required fields, empty and unchanged statements); refusal of a
  mismatched justification or status; export version parsing; content with licensed text left out
  or included, determinism and its hash, reading stored content back, counts with undecided kept
  apart; the difference between versions, ignoring renamed risks; CSV columns, the draft label,
  identical bytes, hidden risks and evidence counted, formula neutralisation; the navigation item.
- `tests/integration/soa.test.ts`: the identifiers catalog loaded with no text; creation only from
  an active ISO version, one per version, refused for readers, external roles and other
  organizations; entry validation, a stale `rowVersion`, an owner from another organization, a
  wrong role and audit values; risk and evidence links with hidden counts; organization controls
  added, removed and re-added, Annex A entries never removed (service and database); submission
  issues, a stale content hash, edits in review refused by the service and the database, an author
  CISO and a compliance manager refused as approvers, My Work approvals, publication of version 1;
  a published version immutable for the runtime role and its CSV identical before and after the
  working copy changes and when rebuilt from the stored record version; unchanged content refused;
  return, withdraw and a second version with the expected difference; export authorization and
  audit with a restricted risk counted, not named; licensed text excluded until attested and the
  attestation immutable; title and scope edits; database rules; the migration rollback and
  re-apply.
- `tests/e2e/soa.spec.ts`: the compliance manager opens the statement from the navigation, changes
  an entry and adds an organization control, submits, and is not offered the approval; the CISO
  approves from Approvals and the next version appears with its difference; internal audit exports
  the version as CSV (identical on repeat) and prints it; a read-only user sees the statement
  without export links and is refused the export.
- Changed tests, none loosened: `tests/unit/authz.test.ts` counts `soa.view` among the view
  permissions of the view-only roles and `soa.view` and `soa.export` among the read permissions of
  the read-only roles, because both are read permissions; `tests/unit/control-testing.test.ts`,
  `tests/unit/findings-remediation.test.ts`, `tests/unit/framework-library.test.ts`,
  `tests/unit/global-search.test.ts` and `tests/unit/my-work.test.ts` pin the new total of 76
  permissions; `tests/unit/control-library.test.ts` expects the Statement of Applicability tab to
  be enabled and the change history to include its record type, with Control Assessments still
  disabled, and `tests/e2e/control-library.spec.ts` expects the Statement of Applicability tab to
  be visible and open the register, with Control Assessments still hidden; `tests/integration/policy-library.test.ts` expects three workflow record types;
  `tests/integration/migrations.ts` keeps the G13 enum migration on rollback.

### Assessment templates and builder (G14)

- `tests/unit/assessment-templates.test.ts`: the condition evaluator for every operator and
  question type, all, any and not, unanswered questions, hidden answers dropped down a chain,
  required-when and mandatory questions, and answers of the wrong shape; condition problems (self
  reference, unknown questions and options, operators the type does not support, depth and clause
  limits) and the schema's strictness; dependency cycles, including across follow-ups and finding
  rules, and the dependency order; scoring for yes/no, choice and band rules, the weighted average,
  weights of zero, not scored instead of zero, and scoring problems; finding rule matching; the
  lifecycle (allowed transitions, edit, new-version and archive refusals, the starter label); the
  publication checklist, including unchanged content; the content and its hash (stable, sensitive
  to every field); keys, moves and follow-up conditions; the 18 starters (valid, ready to publish,
  conditional and scored, no licensed names, no third-party or threat scenario starter); who holds
  the three `template.*` permissions and that external roles hold none; the default definition and
  its hash in the migration backfill; the navigation items.
- `tests/integration/assessment-templates.test.ts`: creation, a reader, an external role and
  another organization refused; sections, questions and a follow-up; a stale `rowVersion`, a
  cycle, a self reference, removal of a referenced question, an invalid scoring and finding rule
  refused; control mapping refused across organizations, by the service and the trigger; submission
  issues, the submitter, an author and a compliance manager refused as approvers, publication
  bound to the record version and hash, and the integrity check; edits of a published version
  refused by the service and by the database triggers, and DELETE and TRUNCATE refused to the
  runtime role; a second version refused while unchanged, then published and superseding the
  first; return and withdraw; clone history on both templates; archive refused in review, then
  permanent; starters and the question library (copy, retire, retired items refused); audit
  events; the migration rollback and re-apply.
- `tests/e2e/assessment-templates.spec.ts`: the cyber risk manager opens Assessment Templates from
  the Automated Risk Assessments group, creates a template, writes the version details, adds a
  section, a yes/no question and its follow-up, sets scoring, moves a question with the keyboard,
  previews it (the follow-up appears only for "No", the score and missing questions change) and
  submits it, and is not offered the approval; the CISO approves from Approvals, the version is
  published with its integrity intact and the builder refuses edits; a read-only user sees
  Assessment Templates but not Assessment Builder.
- Changed tests, none loosened: `tests/unit/authz.test.ts` counts `template.view` among the view
  permissions of the view-only roles and among the read permissions of the read-only roles,
  because it is a read permission; `tests/unit/control-testing.test.ts`,
  `tests/unit/findings-remediation.test.ts`, `tests/unit/framework-library.test.ts`,
  `tests/unit/global-search.test.ts` and `tests/unit/my-work.test.ts` pin the new total of 79
  permissions; `tests/integration/policy-library.test.ts` expects four workflow record types;
  `tests/integration/migrations.ts` keeps the G14 enum migration on rollback.

### Assessment records, responses and workflow (G15)

- `tests/unit/assessment-records.test.ts`: the lifecycle table (every allowed move from every
  status, refused moves, the status groups), compared with the transition check parsed from the
  migration; Reassessment Due derived from the date; who answers a question (question assignee,
  section assignee, lead assessor, no one); the shared submission rules (a complete assessment,
  visible mandatory questions only, answers the template refuses, attachments no longer linked,
  open evidence requests, fields required by the definition and the fields a definition may
  name); the submitted content (every question in order with what was asked, the answer, the
  option labels and the score, the explained score, unscored left unscored, stable hashes, the
  reader); who holds the five `assessment.*` permissions, party-scoped answering and nothing for
  external roles; the default definition, its hash in the migration backfill, segregation of
  duties and crown jewel routing, and a definition routing to a role without `assessment.approve`
  refused.
- `tests/integration/assessment-records.test.ts`: set-up numbered and audited under the active
  scoring model version; refused without `assessment.manage`, for a risk assessor not named on it,
  for a draft template version, for a reviewer who is the lead assessor or cannot review; edits
  audited with only the changed fields and a stale `rowVersion` refused; launch refused without a
  lead assessor; another organization's assessment and one above the caller's clearance reported
  as not found; **assignee-only editing** (another assignee, the reviewer and a reader refused);
  question over section, delegation and revocation; reviewers refused as assignees and assignees as
  reviewers; **a stale answer refused**; answers, assignments and approval fields refused by the
  database triggers to the runtime role; submission refused by the shared rules with their issue
  paths, then bound to a record version; **reviewer ≠ assessor** (a reviewing-role lead assessor
  and an answerer excluded); **approval binds the version** (a decision on another hash refused,
  the score read from the record version, the integrity check, a later score change refused by the
  database); crown jewels to the CISO alone; request more evidence, provision and resubmission;
  **history reconstructs the submitted answers** of version 1 and version 2; withdraw; My Work and
  approvals lists; remediation, close, one reassessment and a second refused; cancel refused to an
  answerer and with a stale row version; the register's visibility and the audited export;
  comments and the timeline; global search under the same visibility; the migration rollback and
  re-apply.
- `tests/e2e/assessments.spec.ts`: the cyber risk manager opens All Assessments, sets an assessment
  up on the published demo template with an owner, lead assessor and reviewer, assigns a section
  to the security analyst and launches it; the analyst answers her section; the lead assessor sees
  a missing follow-up, answers the rest, writes the executive summary and submits, and is excluded
  from review; the compliance manager requests more evidence; the analyst provides it and the lead
  assessor resubmits; the compliance manager approves the review, the risk approver approves from
  Approvals, and the assessment is Approved with its score; the Submissions tab lists both
  submissions and the first one shows its original answers with their option labels; Assessment
  History lists the assessment.
- Changed tests, none loosened: `tests/unit/authz.test.ts` counts `assessment.view` among the view
  permissions of the view-only roles and lets the new internal roles and the legal and finance
  reviewers hold party-scoped `assessment.respond`, because they answer the questions assigned to
  them; `tests/unit/assessment-templates.test.ts`, `tests/unit/control-library.test.ts` and
  `tests/unit/soa.test.ts` expect All Assessments, Assessment History and Control Assessments to be
  enabled; `tests/unit/control-testing.test.ts`, `tests/unit/findings-remediation.test.ts`,
  `tests/unit/framework-library.test.ts`, `tests/unit/global-search.test.ts` and
  `tests/unit/my-work.test.ts` pin the new total of eighty-four permissions;
  `tests/unit/saved-view.test.ts` adds the assessments register; `tests/integration/global-search.test.ts`
  expects the assessment search index after the rollback test re-applies migrations;
  `tests/integration/policy-library.test.ts` expects five workflow record types;
  `tests/e2e/assessment-templates.spec.ts`, `tests/e2e/control-library.spec.ts` and
  `tests/e2e/soa.spec.ts` expect the newly enabled navigation items;
  `tests/e2e/global-search.spec.ts` no longer expects a read-only user's search for the Restricted
  risk's number to find nothing at all, because its words (`cyb`, `2026`, `0002`) now also match
  the Internal demo assessment ASM-2026-0002 ("Enterprise cybersecurity…"), which that user may
  see; it waits for the search to finish and checks that no risk, and nothing with the risk's
  number or title, is listed, and the API response still must not contain the number;
  `tests/integration/migrations.ts` keeps the G15 enum migration on rollback.

### Automated findings and proposed risks (G16)

- `tests/unit/automated-findings.test.ts`: rule evaluation with **numeric and percentage
  thresholds** (below, at and above the limit, and an unanswered number), **conditional skips** (a
  rule on a question that was not asked, also with an answer still stored from before it was
  hidden), a rule reading several questions and citing each, the generated description at
  submission and at approval, the controls mapped to the question, determinism, the starter
  template's incident response rule (matching "Occasionally, when prompted", not "At least
  yearly"), reading a citation back and refusing an unreadable one, the shared
  `matchingFindingRules` skip; the finding transitions compared with the migration's trigger, the
  statuses counted as open, what an untriaged finding refuses, who may triage, merge targets, and
  who holds `finding.triage`.
- `tests/integration/automated-findings.test.ts`: submission proposes one finding per matching
  rule, citing the rule, question and answer, unowned and with no risk; nothing when no rule
  matches; **re-evaluation is idempotent** (the approval pass against the approved version creates
  nothing new); **duplicates are not created on resubmission** (a rule that stops matching marks
  its finding, and matching again clears the mark), and the database refuses a second finding for
  the same rule; **triage permission** (refused without `finding.triage`, not found in another
  organization, refused to a triager who submitted or answered the assessment in the service and
  in the database); an untriaged finding refused for editing, linking, remediation, closure and
  risk proposals; acceptance with an owner (a stale `rowVersion` refused), after which **the
  proposed risk is a Draft, unassessed, unscored and not approved**; merge into a visible open
  finding (the same finding, a short reason, a missing finding and a closed target refused) and
  dismissal, both final; the database
  checks and triggers on generation and triage; the open counts and the triage list; the migration
  rollback keeping every finding and closing untriaged, dismissed and merged ones with a reason,
  then re-applying.
- `tests/e2e/automated-findings.spec.ts`: the cyber risk manager launches an assessment on the
  enterprise template; the lead assessor answers that tabletop exercises run "Occasionally, when
  prompted" and submits; the assessment's Findings tab shows the proposed finding with its rule,
  question and answer; Assessment Findings and My Work list it for triage; the finding page shows
  the citation and offers no risk proposal; the cyber risk manager accepts it with a named owner,
  proposes a risk, and sees the **Draft, unassessed risk linked** to the finding and the
  assessment's Findings tab show the acceptance and the proposed risk.
- Changed tests, none loosened: `tests/unit/control-testing.test.ts`,
  `tests/unit/findings-remediation.test.ts` (which also lists `finding.triage` among the finding
  permissions), `tests/unit/framework-library.test.ts`, `tests/unit/global-search.test.ts`,
  `tests/unit/assessment-records.test.ts` and `tests/unit/my-work.test.ts` pin the new total of 85
  permissions; `tests/unit/assessment-templates.test.ts` and `tests/e2e/assessment-templates.spec.ts`
  expect Assessment Findings to be enabled; `tests/unit/db-protections.test.ts` lists the new
  triggers, checks and index; `tests/integration/migrations.ts` keeps the G16 enum migration on
  rollback.

## Continuous integration

`.github/workflows/ci.yml` runs on every pull request and every push to `main`:

- Job `verify`: PostgreSQL 16 service container, `scripts/dev-db-setup.sh` to create both roles
  and both databases (it writes a `.env` with random credentials inside the runner; the
  workflow holds no application secrets), `npm ci`, `npm run db:generate`, `npm run verify`,
  `npm run build`, then `npm audit`.
- Job `e2e`: the same database setup, a `prisma migrate deploy` of the test database (Playwright
  waits for `/api/v1/health`, which needs the schema, before its global setup would migrate), then `PLAYWRIGHT_CHANNEL=chrome npm run test:e2e` with the
  Chrome on the runner image. Test results and the Playwright report are uploaded when it fails.
- `npm audit --omit=dev --audit-level=critical` fails the job. `npm audit --audit-level=high`
  is reported and does not fail it, because three high advisories in the Prisma toolchain have
  no non-breaking fix (see KNOWN_LIMITATIONS.md).
- Actions are pinned by major version tag, not commit SHA.
- The workflow's first run on GitHub is the first evidence that it works there; it was
  validated only by the same commands run on a development machine.

The repository must make `verify` and `e2e` required status checks in branch protection for
them to block a merge; that is a repository setting, not part of the workflow.

## Last recorded run

On the development machine, after the final code change of this milestone:

| Check | Result |
|---|---|
| `tsc --noEmit` | no errors |
| `eslint .` | no errors |
| Vitest, unit | 1121 passed, 0 failed, 38 files |
| Vitest, integration | 535 passed, 0 failed, 28 files |
| Playwright with installed Chrome | 63 passed, 0 failed |
| `next build` | succeeded |

Counts are from platform phase G16 (automated findings and proposed risks, ADR-037), which added `tests/unit/automated-findings.test.ts`, `tests/integration/automated-findings.test.ts` and `tests/e2e/automated-findings.spec.ts` and changed `assessment-records.test.ts`, `assessment-templates.test.ts`, `control-testing.test.ts`, `db-protections.test.ts`, `findings-remediation.test.ts`, `framework-library.test.ts`, `global-search.test.ts`, `my-work.test.ts` (unit), `assessment-templates.spec.ts` (e2e) and `tests/integration/migrations.ts`, as described in the G16 section above; none was loosened. The test database's demo organization had been removed with `npm run db:remove-demo` and seeded again with the demo's proposed finding before the runs (which also checks the removal order with generated findings present). The prisma schema matches the migrations apart from the index `ExceptionApprovalDecision_one_per_person_per_version`. Platform phase G15 (assessment records, responses and workflow, ADR-036) added `tests/unit/assessment-records.test.ts`, `tests/integration/assessment-records.test.ts` and `tests/e2e/assessments.spec.ts` and changed `authz.test.ts`, `assessment-templates.test.ts`, `control-library.test.ts`, `control-testing.test.ts`, `findings-remediation.test.ts`, `framework-library.test.ts`, `global-search.test.ts`, `my-work.test.ts`, `saved-view.test.ts`, `soa.test.ts` (unit), `global-search.test.ts`, `policy-library.test.ts` (integration), `assessment-templates.spec.ts`, `control-library.spec.ts`, `global-search.spec.ts`, `soa.spec.ts` (e2e) and `tests/integration/migrations.ts`, as described in the G15 section above; none was loosened (the `global-search.spec.ts` change is explained there). The test database's demo organization had been removed with `npm run db:remove-demo` and seeded again with the demo assessments before the runs (which also checks the removal order with assessments present). The prisma schema matches the migrations apart from the index `ExceptionApprovalDecision_one_per_person_per_version`. Platform phase G14 (assessment templates and builder, ADR-035) added `tests/unit/assessment-templates.test.ts`, `tests/integration/assessment-templates.test.ts` and `tests/e2e/assessment-templates.spec.ts` and changed `authz.test.ts`, `control-testing.test.ts`, `findings-remediation.test.ts`, `framework-library.test.ts`, `global-search.test.ts`, `my-work.test.ts` (unit), `policy-library.test.ts` (integration) and `tests/integration/migrations.ts`, as described in the G14 section above; none was loosened. The test database's demo organization had been removed with `npm run db:remove-demo` and seeded again with the demo templates before the runs (which also checks the removal order with published template content present). The prisma schema matches the migrations apart from the index `ExceptionApprovalDecision_one_per_person_per_version`. Platform phase G13 (Statement of Applicability, ADR-034) added `tests/unit/soa.test.ts`, `tests/integration/soa.test.ts` and `tests/e2e/soa.spec.ts` and changed `authz.test.ts`, `control-testing.test.ts`, `findings-remediation.test.ts`, `framework-library.test.ts`, `global-search.test.ts`, `my-work.test.ts`, `control-library.test.ts` (unit), `policy-library.test.ts` (integration), `control-library.spec.ts` and `tests/integration/migrations.ts`, as described in the G13 section above; none was loosened. The test database's demo organization had been removed with `npm run db:remove-demo` and seeded again with the demo statement before the runs (which also checks the removal order with statement data present). The prisma schema matches the migrations apart from the index `ExceptionApprovalDecision_one_per_person_per_version`. Platform phase G12 (control testing and deficiencies, ADR-033) added `tests/unit/control-testing.test.ts`, `tests/integration/control-testing.test.ts` and `tests/e2e/control-testing.spec.ts` and changed `authz.test.ts`, `findings-remediation.test.ts`, `framework-library.test.ts`, `global-search.test.ts`, `my-work.test.ts`, `saved-view.test.ts`, `control-library.test.ts` (unit), `control-library.spec.ts` and `tests/integration/migrations.ts`, as described in the G12 section above; none was loosened. The test database's demo organization had been removed with `npm run db:remove-demo` and seeded again with the demo control tests before the runs (which also checks the removal order with control tests present). The prisma schema matches the migrations apart from the index `ExceptionApprovalDecision_one_per_person_per_version`. Platform phase G11 (findings and remediation actions, ADR-032) added `tests/unit/findings-remediation.test.ts`, `tests/integration/findings-remediation.test.ts` and `tests/e2e/findings-remediation.spec.ts` and changed `authz.test.ts`, `framework-library.test.ts`, `global-search.test.ts`, `my-work.test.ts` and `saved-view.test.ts` (unit), as described in the G11 section above; none was loosened. The test database's demo organization had been removed with `npm run db:remove-demo` and seeded again with the demo findings before the runs (which also checks the removal order with findings present). The prisma schema matches the migrations apart from the index `ExceptionApprovalDecision_one_per_person_per_version`, which a migration creates with SQL that Prisma does not model. Platform phase G10 (framework library, mapping and obligations, ADR-031) added `tests/unit/framework-library.test.ts`, `tests/integration/framework-library.test.ts` and `tests/e2e/framework-library.spec.ts` and changed `authz.test.ts`, `global-search.test.ts`, `my-work.test.ts` (unit and integration), `control-library.test.ts`, `policy-library.test.ts` (integration), `control-library.spec.ts` and `tests/integration/migrations.ts`, as described in the G10 section above; none was loosened. The Playwright run started from a test database whose demo organization had been removed with `npm run db:remove-demo` (which also checks the removal order with framework data present), so the global setup seeded it again with the demo frameworks, as in CI. Platform phase G9 (control library v2 and the Policy and Control Mapping blade, ADR-030) added `tests/unit/control-library.test.ts`, `tests/integration/control-library.test.ts` and `tests/e2e/control-library.spec.ts` and changed `authz.test.ts`, `global-search.test.ts`, `my-work.test.ts`, `saved-view.test.ts`, `policy-library.test.ts` (unit and integration), `evidence-library.spec.ts` and `risk-workflow.spec.ts` for the new permissions, register and navigation, as described in the G9 section above; none was loosened. Platform phase G8 (metric registry, global filters and charts, ADR-029) added `tests/unit/metric-registry.test.ts`, `tests/integration/metric-registry.test.ts` and `tests/e2e/metric-registry.spec.ts` and changed no existing test. Platform phase G7 (global search, ADR-028) added `tests/unit/global-search.test.ts`, `tests/integration/global-search.test.ts` and `tests/e2e/global-search.spec.ts` and changed no existing test. Platform phase G6 (scheduler, notifications and My Work, ADR-027) added `tests/unit/my-work.test.ts`, `tests/integration/my-work.test.ts` and `tests/e2e/my-work.spec.ts`. Platform phase G5 (workflow and approval engine with the Policy Library, ADR-026) added `tests/unit/workflow-definition.test.ts`, `tests/unit/policy-library.test.ts`, `tests/integration/policy-library.test.ts` and `tests/e2e/policy-library.spec.ts` (described in the G5 section above) and changed `authz.test.ts`, `saved-view.test.ts` and `db-protections.test.ts` for the new permissions, register and protections; none was loosened. Platform phase G4 (shared evidence library, ADR-025) added `tests/unit/evidence-library.test.ts` (classification floor, expiry boundaries, review blocker, completeness by role, library filters and saved views), `tests/integration/evidence-library.test.ts` (catalog and numbering, reuse across two controls and an exception, refused links without access to either side, wrong organization, scope and clearance, stale `rowVersion`, the hidden-link count, export, download IDOR, reviewer separation of duties in the service and the database, append-only reviews, the expiry boundary, library evidence on assessed controls, the classification floor, frozen documents, and the rollback with record preservation) and `tests/e2e/evidence-library.spec.ts` (upload once, link to a second control and an exception, review by someone else; a read-only user without export). It changed `authz.test.ts` to state the new evidence grants exactly, `exception-authz.test.ts` for the owner clause in the evidence filter, and `saved-view.test.ts` and `governance.test.ts` for the evidence register and library evidence on assessed controls; none was loosened. Platform phase G3 (organization context and inventory, ADR-024) added `tests/unit/inventory.test.ts`, `tests/integration/inventory.test.ts`, `tests/integration/organization.test.ts` and `tests/e2e/inventory.spec.ts`. Platform phase G2 (shared record kit, ADR-023) added `tests/unit/record-kit.test.ts`, `tests/integration/record-kit.test.ts` and `tests/e2e/record-kit.spec.ts` and extended `saved-view.test.ts`. Platform phase G0 added `docs-consistency.test.ts` with 6 tests and no application code. The paragraphs below describe the exception management Phase 3 change (evidence, 3 December 2026), whose test files they list. It added
unit tests for the file policy, scanner protocol, Markdown renderer, cross-site check and
evidence rules (and evidence cases in `exception-authz.test.ts` and `db-protections.test.ts`),
the integration file `evidence.test.ts` (files, refused files, scanner stubs, hash tamper
detection, versions and concurrency, clearance, isolation, controls, frozen exceptions,
comments, and the database constraints through both the runtime and the schema-owner role), and
the browser file `exception-evidence.spec.ts` (upload, download headers, refused disguised file,
Markdown note without script execution, link, new version, comment, legal hold, clearance, and a
cross-site upload). `security.test.ts` now expects the extra problems the schema owner shows
for the tables that may never be deleted from (`NO_DELETE_TABLES`), a change that follows the new
protections and does not loosen the test.

The exception management Phase 2 change (3 December 2026) added the unit and
integration `exception-lifecycle.test.ts` files and `exception-lifecycle.spec.ts` (2 browser
tests), and extended `exception-rules.test.ts`, `exception-authz.test.ts` and
`db-protections.test.ts`.

The exception management Phase 1 change (2 December 2026) added
`exception-rules.test.ts`, `exception-authz.test.ts` and `format.test.ts` (unit),
`exception.test.ts` (integration, 35 tests) and `exceptions.spec.ts` (2 browser tests), and
extended the database protection tests.

The methodology change added `tests/unit/methodology.test.ts` (18 tests: band construction,
change description, separation of duties, simulated impact), `tests/integration/methodology.test.ts`
(19 tests: who may propose and decide, pending and rejected states, activation and supersession,
the appetite preview, category precedence, and database checks for status, separation of duties
and one active or pending per scope), and `tests/e2e/methodology.spec.ts` (a risk manager proposes
a Physical security appetite statement, previews it, and the CISO approves it). The workflow
integration test now installs its second methodology version through the proposal and approval
services rather than by setting flags directly.

Position snapshots added `tests/unit/snapshot.test.ts` (17 tests: label rules, metric
comparison including different definitions and missing values, row and rating comparison,
the policy that snapshot roles are cleared for Restricted risks),
`tests/integration/snapshots.test.ts` (20 tests: the dashboard through a transaction client;
capture, consistency of figures and rows, audit, immutability against later changes; comparison;
who may capture, view and compare; hidden-risk refusal; duplicate and simultaneous labels;
organization isolation; runtime-role privileges and migration-role constraints) and
`tests/e2e/snapshots.spec.ts` (capture, read back, duplicate label refused, compare with the
current register, audit entry; a read-only user is refused). The refusal tests for lower
clearance temporarily grant a permission in the in-memory policy table and restore it.

Saved views and My Workspace added `tests/unit/saved-view.test.ts` and `tests/unit/workspace.test.ts`
(31 tests), `tests/integration/workspace.test.ts` (33 tests) and `tests/e2e/workspace.spec.ts`
(4 tests); the counts above are from the run after the final code change, with `next build`
also succeeding. During that work a browser run again stalled at sign-in (see below) until
`.next` was deleted.

Rerun these yourself; a recorded result is not a substitute.

## Not tested

- Microsoft Entra ID sign-in
- A production build served with `next start` under the browser tests (they run against the
  development server)
- Browsers other than Chrome; mobile layouts
- Accessibility with assistive technology or an automated checker
- Performance and load
- `docker-compose.yml`
- Code coverage is not measured
- The exception migration's effect on existing risk data is not checked by an automated test
  (the migration is additive; the plan's row-count and hash comparison was not written)
- Exception pages at narrow widths

## Known test environment issues

- Playwright's bundled Chromium download stalled in the build environment. Use
  `PLAYWRIGHT_CHANNEL=chrome` or `msedge`.
- The `pg` driver prints a deprecation warning about concurrent queries on one client during
  tests. It has not been investigated.
- End-to-end tests leave their created risks in the database the development server uses.
- Sign-in redirected back to the login page, so the first test of a run timed out after two
  minutes. This happened in the CSV, methodology and saved-views milestones, and each time
  deleting `.next` fixed it. In the exception milestone it was reproduced in two of three cold
  runs: the `[WebServer]` output showed the login page loading, Turbopack logging "Compiled in
  1ms", and the page reloading, in a loop. With `.next` deleted before each run, four of four
  passed. The evidence points to the Turbopack development cache in `.next/dev` left by an
  earlier server; the mechanism inside Turbopack was not traced.
  The Playwright web server command now deletes `.next/dev` before starting `next dev`; five of
  five cold runs passed after the change. Running another `next dev` from the same directory
  during a browser run also breaks sign-in, since both use `.next/dev`.
- Once, the appetite proposal form showed "already awaiting approval" after a proposal had saved,
  which implies a second submission. The server refused the duplicate correctly. It did not recur
  in the runs that followed, and the cause has not been established.
- The methodology browser test approves a Physical security appetite statement in the test
  database. A run that fails before its approval step leaves a pending proposal there, and the next
  run cannot propose for that scope until that proposal is rejected or the test database is reset.
- The first run of the extended browser test failed: the dashboard was read before the reopen had
  been saved, most likely because the wait matched text already on the page (not confirmed from
  the trace). The wait was changed to one that only the finished
  action satisfies. No application code changed for it.

## Rules

Negative paths are tested alongside positive ones. Tests are not skipped, removed or loosened to
obtain a passing run, and errors are not swallowed to that end.
