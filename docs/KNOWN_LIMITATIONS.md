# Known Limitations

Stated plainly so that nobody relies on something that is not there.

## Scope

- This is the risk register, workflow and exception core, not the full product. See
  [IMPLEMENTATION_STATUS.md](IMPLEMENTATION_STATUS.md) for what is built and what is missing, and
  [GRC_PLATFORM_PLAN.md](GRC_PLATFORM_PLAN.md) for what is planned.
- It has never been deployed or used with real data.

## Methodology

- Qualitative 5×5 only. No quantitative estimation of probability or loss.
- Scales, bands and appetite thresholds are project defaults, not framework requirements, and
  cannot be edited in the UI.
- Control effectiveness is the assessor's recorded judgment. There is no control testing.
- Evidence for an assessed control is a library document or a text reference; controls and exceptions hold documents (see Evidence library). Risks themselves and treatments have text references only, which are not checked.
- Selecting the Accept strategy marks the risk as requiring formal acceptance, but there is no
  acceptance record with approver, conditions or expiry. (Exceptions have acceptance records;
  risks do not yet.)
- Approval rules (who may approve what) are fixed in code.
- The lifecycle is fixed in code. Triage, Review and Treatment Planning are defined but no
  screen moves a risk into them.
- Validating a treatment records that someone independent checked the work. It does not test
  the control and does not change the rating: the risk stays at its last approved position, and
  in the breach counts, until a new assessment is approved. Nothing prompts for that
  reassessment.
- Closing a risk needs only the CISO's reason. There is no second approval and no check that
  the exposure has actually gone.
- A treatment has one owner and one action. There are no milestones, percentage complete, cost
  or attached evidence; evidence is a text reference.
- A treatment owner whose clearance is below the risk's classification cannot see the risk and
  so cannot update their treatment.
- No aggregation of related risks and no roll-up across business units.

## Data and reporting

- Import is CSV only, at most 500 risks per file, and only creates new risks. It cannot update
  existing risks, add controls or treatments, or import assessments. Excel and JSON are not
  supported. Columns are fixed; there is no mapping screen.
- A file that is fixed and re-imported must have different content, since the same file is
  refused. A small change of content (for example a trailing space) gets around that check; the
  check is a guard against accidents, not a control on what is imported.
- Export is CSV only, capped at 10,000 rows.
- The dashboard shows the current position only. Position snapshots are captured on demand by the
  CISO or a cyber risk manager; nothing captures them on a schedule, so a period comparison exists
  only between positions someone chose to record. Comparison covers two positions at a time, not
  a trend.
- A snapshot covers the whole register and holds every non-archived risk's title, whatever its
  classification, with no classification of its own. Capture and viewing are therefore refused to
  anyone not cleared for Restricted risks, and capture is refused if any risk is hidden from the
  caller. Today only the CISO and the cyber risk manager can capture or view.
- Snapshots hold the residual position, appetite status, lifecycle and treatment strategy of each
  risk, not its assessment inputs, controls or treatments. Reading or comparing snapshots is not
  audited (capture is).
- The runtime protection check (`db-protections.ts`) does not verify that the runtime role lacks
  UPDATE, DELETE and TRUNCATE on the snapshot tables; the migration revokes them and an
  integration test checks it.
- Several metrics called for in the specification are listed on the dashboard as unavailable
  because nothing produces their data yet.

## Metrics, global filters and charts (G8)

- Global filters take one value per dimension (one business unit, one owner). Control domain,
  framework, vendor tier, assessment type and remediation status are not in the filter bar
  because their modules do not exist yet.
- The executive dashboard's figures are all positions today, so it offers no date range; a date
  range in its address is reported as not applied. On the exception overview a date range applies
  only to the closure rate, the approval turnaround and the request trend.
- The exception overview counts only the exceptions the reader may see and, unlike the executive
  dashboard, does not say how many are hidden. Today every internal role sees every exception
  within its clearance and scope; restricted exceptions and business-unit scoping can make the
  figures smaller than the organization's.
- Figures are worked out from today's data. "Valid on a past date" and status trends need
  reporting snapshots (G27); the request trend counts requests by the date they were created,
  which does not change later.
- The approval turnaround uses each exception's latest approval (a renewal replaces the first)
  and counts calendar time, not working days. The average age counts from the first
  authorization start, across renewals.
- The exception overview's charts are read on every page view; there is no caching. Each chart
  value is one count query, so a large register makes the page slower (not measured beyond the
  demo data).
- Chart values with no register filter that can show them (exceptions with no business unit or
  no region) are shown without a link.
- Position snapshots record the risk figures without global filters, and do not record the
  exception figures.
- Treatments are created only by approving an assessment; one cannot be added to a risk
  directly, and its action text and owner cannot be edited afterwards.
- All demo records were created at seed time, so the demo shows no overdue reviews or treatments
  and no history spread over time.

## Saved views and My Work

- Saved views are personal. There are no shared or team views, no default view, no renaming
  (delete and save again), and at most 25 per person per register. They exist for the risk
  register, the full exception register and the asset and business process registers only, not the exception preset lists, the dashboard,
  approvals or audit pages, and there is no API for them.
- A view stores filters and columns, not a result, so it shows the register as it is when
  opened. If a filter or column the view uses is later retired, the view is listed as not usable
  and must be deleted.
- Column choice changes what the register shows, not the CSV export, which always has every
  column. Columns cannot be reordered or resized.

## Shared record kit (G2)

- The record registry covers risks, exceptions, assets, business processes, controls, assessed
  controls, policies and policy versions, and evidence documents (G7). Treatments, assessments and
  the later modules are not registered yet, so they have no shared comments or related-record
  panels.
- Related-record listing has no screen of its own; the detail pages use the related records of
  their own domain. Registry search is used by global search (G7).
- Comments are plain text. There are no mentions, notifications, attachments on comments,
  threads or reactions. A correction is shown as a new comment marked as a correction; the
  original stays.
- Comment text is not in the audit event (its length is), so the comment table is the only copy;
  it is append-only for the runtime role, not tamper-proof against the schema owner.
- No bulk actions on registers: none is safe yet (reassign and remind need My Work and
  notifications).
- Risks have no Evidence tab; evidence attaches to the risk's assessed controls (G4), shown on
  the Controls tab, not to the risk.
- The audit event for a saved view includes the filters, including any search text.
- My Work shows 25 rows per list (deadline lists 100) with complete counts, and no way yet to page further or
  to open the full list as a pre-filtered register. The approvals list reads at most the 500
  oldest pending requests and says so when there are more; the assessments list scans at most
  the 200 most recently changed.
- "My risks" covers owner, executive sponsor and risk manager. A risk the person only assessed
  or created appears under assessments or not at all.
- A person cannot see, in the workspace, work on a risk above their clearance, even if the work
  is theirs (for example a treatment they own). This matches what they can open.
- Reminders arrive only when the scheduled job runs (below); My Work itself is always current.
- Demo data removal (`db:remove-demo`) deletes saved views, position snapshots, exception records,
  inventory records, evidence reviews and links, and access scope assignments of the demo organization.

## Organization context and inventory (G3)

- The inventory is what people enter or import. Nothing discovers assets or checks them against a
  source system; CMDB sync is G40. Imported assets are marked unverified and stay so: there is no
  verification step yet.
- Crown-jewel flags, data classification, criticality and recovery objectives are stated by an
  editor, not derived or tested. They do not feed risk scoring or appetite.
- Only assets can be imported; business processes are entered one by one. An import only adds
  assets: a file cannot update existing ones, and a `source_record_id` already imported is refused.
- A link made from a risk is audited on the risk, and a process to asset link on the process. The
  asset's History does not show them; its Relationships tab shows the current links.
- An exception scope item may point at an asset, but nothing requires it, and the demo exceptions
  do not. A scope item pointing at an asset that later becomes hidden or retired keeps it.
- The free-text "affected asset or process" on a risk is separate from its links and is not
  checked against them.
- Assets and processes cannot be deleted (retire instead), merged or transferred to another
  organization. There is no API for them beyond the CSV exports.
- The demo inventory (10 assets, 4 processes) is simulated and labelled so; the demo business
  units have no legal entity or region set.
- Organization structure entries cannot be deleted, retired or merged, and the screen needs
  organization-wide access. A change to where a business unit sits applies to scoped users from
  their next request; open pages are not refreshed.

## Evidence library (G4)

- Links cannot be removed. A document linked to the wrong record stays linked; the link records
  who made it and for what role.
- Replacing or clearing the library evidence chosen for an assessed control leaves the earlier
  link in place; the assessed control then shows the new choice and the evidence tab of neither
  record changes.
- The classification floor is checked when linking. Raising a record's classification later does
  not re-check documents already linked to it.
- A document supporting a submitted or approved assessment, or a closed exception, takes no new
  versions or supersession from any record. To change the content, add a new document.
- Versions added from the library page are audited on the document only, not on each record it
  supports.
- An administrator report of stored files that no document uses (left by a failure between
  upload and link) is not built; removing such files would need a migration-role procedure and
  the owner's approval. Backlog.
- Coverage says whether a current, unrejected document is held for each expected role. It does
  not judge adequacy, and on an exception a typed supporting reference still counts as covering
  a kind even when the only document of that kind is expired.
- Expiry is a stated valid-until date; nothing checks it against the document's content. A
  review records a person's judgment; the platform does not verify the document.
- Library evidence is offered in the assessment wizard only for controls that have documents
  linked in the library; exception compensating controls still use a text reference.
- Rolling back the catalog migration removes control and assessed-control links and the numbers;
  documents linked only to controls stay in the database unlinked and are then unreachable in the
  application. Re-applying numbers documents again by creation time.
- The demo assessments do not point at library evidence; the demo evidence is on controls and one
  exception only.
- The navigation item is "Evidence Library"; the plan's blade text called it "Evidence
  Repository".

## Policy Library and workflow engine (G5)

- The engine routes policy versions only. Risk assessment approval (ADR-010, ADR-013) and
  exception approval (ADR-018) keep their own routing in code; they can move onto the engine in
  later phases.
- Definitions support roles and a role taken from a fact of the record. Named individual
  approvers and numeric thresholds are not supported; a policy has no amounts.
- Escalation reassigns nothing: an overdue step is shown as overdue with its escalation roles, on
  the policy page and on those roles' approvals page, and those roles receive an "approval
  overdue" reminder when the scheduled job runs. Only the step's own roles can decide it.
- Decisions are made one at a time on the policy page; there is no approval inbox beyond the list
  on the approvals page, and no bulk approval (by design).
- Policies are not narrowed by business unit, legal entity or region scope; a version's business
  units and geography describe applicability only (ADR-026).
- Policy documents cannot be retired or deleted. A review date that has passed is shown as overdue
  and the owner is reminded; nothing starts a new version automatically.
- Evidence can be attached while a version is in review. It is not part of the approved content's
  hash, so approvers may decide before late evidence is added; it is frozen once the version is
  approved.
- The definition's SHA-256 is computed by the service from a canonical JSON form defined in
  TypeScript; the database checks its format, not its value.
- Editing a definition is done as JSON in a text area, validated on submission; there is no
  visual editor.
- The policy text is Markdown, shown with the existing safe Markdown renderer; there is no rich
  text editor, no comparison between versions and no file upload of the policy itself (attach a
  file as evidence instead).
- An exception names a published version. When the document publishes a new version, the
  exception keeps the version it named and its page says the version is no longer in force;
  nothing asks the exception owner to review it.
- Rolling back the policy migration removes every policy, its versions, approval runs for
  policies, policy evidence links and the exception link; exceptions keep their free-text policy
  reference. Rolling back the engine migration removes every definition, run, step and decision.

## Scheduler, notifications, delegation and acknowledgement (G6)

- Reminders depend on an operator scheduling `npm run jobs:run` outside the application. Until
  then nobody is reminded. Only one job exists (`reminders`); jobs cannot be started, paused or
  configured from the interface, and a job can be disabled only in the database.
- The job reads each person's work person by person; it has not been measured on large
  organizations. Risk approvals are read for the 100 oldest pending requests per person.
- Notifications are in-app. Email and Teams adapters exist but are off and have never been run
  against Microsoft Graph or a real tenant; Teams also needs a Teams app installed for each person
  and their Entra object id (people who sign in only through development sign-in have none).
- Notification text is fixed in code and in English. There is no digest, no snooze, no "remind
  me later" and no deletion; read notifications stay in the inbox.
- A reminder is created once per due date and phase. If a person turns a rule off and on again,
  reminders already skipped are not created retroactively unless the job finds the item again in
  a new phase.
- Delegation covers policy approvals only. Risk assessment approvals (ADR-010) and exception
  approvals (ADR-018) have their own routing and are not delegated. A delegation is not ended
  automatically when either person loses the role or leaves; it becomes unusable but stays listed
  until it ends or is revoked.
- An acknowledgement campaign asks the people in its audience at launch; people who join later or
  gain access later are not added. An acknowledgement records that the person pressed the button,
  not that they read or understood the policy. There is no quiz, attestation text or reminder
  beyond the in-app one, and campaigns cannot be edited after launch (close and launch again).
- Scheduled snapshot capture is not built (ADR-027 amending ADR-016).
- Rolling back the delegation migration keeps decisions taken under a delegation but drops who
  they were taken for; the audit events still record it. Rolling back the jobs migration removes
  every notification and run.

## Global search (G7)

- Each word must start a word in the record. There is no stemming (`backups` does not find
  "backup"), no spelling tolerance, no phrase or OR search and no search inside a word (`ware`
  does not find "ransomware"). The configuration is `simple`, so this holds in every language.
- Searched text: identifiers, titles or names and the descriptive fields listed in
  [GLOBAL_SEARCH.md](GLOBAL_SEARCH.md). Policy text, evidence version labels and file contents,
  comments, treatments, assessments, assessed controls and policy versions are not searched;
  types built later join when they are built.
- At most five results per type, with no "show more" and no link to the register filtered by the
  same words (each register's own search box uses a substring match, so it can list different
  records). At most 1,000 candidates per type are examined; when more than that match and most
  are hidden from the person, a visible match can be missed.
- Ranking is by exact identifier, then PostgreSQL's `ts_rank` with title words weighted above
  description words, then newest identifier. It does not consider status, recency of change or
  how often a record is opened.
- Response time is not padded, so it can differ when hidden records match; results and counts
  never show them.
- If the database fails unexpectedly during a search, the error message is logged as for any API
  failure. The query sent to the database is built from letters and digits only, but such a
  message could contain part of it.
- The palette lists pages from the person's menu by name only. It has no actions (for example
  "create a risk") and no recent searches; searches are not stored anywhere.
- The header search that searched only the risk register is replaced by the palette.

## Control library and Blade 3 (G9)

- Controls are organization-wide: anyone with `control.view` sees every control. There is no
  confidentiality classification on a control and business unit, legal entity or region scope
  does not narrow the library. "Where it applies" describes the control, not who may read it.
- Where a control applies is recorded by hand. No entries means not recorded; nothing infers it
  from linked risks, assets or policies, and the SoA (G13) does not exist yet.
- Compensating controls are a recorded relationship only. They do not change any assessment and
  are not used in the exception compensating controls step, which still names library controls on
  its own. A control deficiency records them as a snapshot when it is found (G12).
- Policy links are made only from the policy. The control shows them read-only.
- Bulk owner reassignment is the only bulk action. Selections are per page (no "select all
  matching"), up to 100 controls, and the operator or business owner cannot be reassigned in bulk.
- A control cannot be deleted or archived other than by setting its implementation status to
  Retired; retired controls stay in the register and in every link.
- Domain is a fixed project list of 20 values. The control domain global filter waits for control
  metrics.
- Policy Exceptions lists exceptions that name a library policy version. Exceptions that refer to
  a policy only in the free-text reference are not included.
- Change History lists audit events of the blade's record types. Evidence uploaded to exceptions
  or assessed controls also has record type `Evidence`, so it appears here too; events recorded
  on a risk or an exception about a control (for example an assessment naming it) do not.
- The blade's Control Assessments tab is disabled until its phase (G15). Overview, Control Testing
  and Control Deficiencies were enabled in G12 and Statement of Applicability in G13.

## Framework library, mapping and obligations (G10)

- **Mapping is not evidence of compliance.** No figure in the product turns mappings into a
  compliance percentage or status, and none should be read into the matrix.
- Frameworks, requirements and mappings are not record registry types yet: they are not in global
  search, have no comments, and are not offered in the shared related-records panels. A control
  lists its mappings on its own Relationships tab.
- Mappings are not carried forward to a new version. When a version is superseded its mappings
  stay readable and can only be retired; each control must be mapped again to the new version and
  approved again. There is no bulk re-mapping.
- Succession is computed once, at import, against the version active at that moment. A version
  imported while another import is still awaiting activation is compared with the active one, not
  with the pending one, and the succession is not recomputed later.
- Activating a version that is not the newest (for example after rejecting a later one) is
  allowed; the library shows labels and dates and does not order versions semantically.
- Imports are limited to 900 KB and 5,000 requirements. NIST's own SP 800-53 Rev. 5 OSCAL catalog
  is larger, so it cannot be imported through the page; the shipped catalog (built from the same
  source) is added from the library page instead. Only OSCAL catalogs in JSON are read (not XML or
  YAML, not profiles or baselines such as the 800-53B low, moderate and high baselines).
- The CSV import carries no obligations or deadlines; add them on each requirement's page, or use
  the JSON format.
- The licence attestation is the importer's statement and is not verified. The licensed-name guard
  recognizes a fixed list of publications by name and does not detect licensed text under another
  name.
- The shipped GDPR text is the Official Journal publication of 4 May 2016 without later corrigenda;
  the HIPAA Security Rule and SEC rules are the eCFR text as of 1 December 2026. Rebuilding the
  catalogs (`scripts/build-framework-catalogs.ts`) needs network access to the publishers and is a
  developer task, not a product feature. A newer publisher release is not detected.
- Obligations record what the text requires; the product does not determine whether an event has
  occurred. In particular the SEC Form 8-K Item 1.05 deadline runs from the determination that an
  incident is material, and incident materiality is not built (it is a later phase).
- Recurring and fixed-date deadlines have no due date until a person sets one; nothing is computed
  from the organization's fiscal year or filing calendar. Deadlines are not yet included in
  reminders or My Work; the obligations page shows overdue and due-soon counts.
- Approval delegation applies to mapping steps only if a delegation exists for mappings, and
  delegations can still be created for policy approvals only, so in practice mapping steps are
  decided in person.
- Applicability is one decision per framework for the whole organization; there is no
  applicability per business unit or legal entity. Per-requirement applicability is recorded only
  in a Statement of Applicability, for ISO/IEC 27001 (G13).
- The framework page lists the first 400 requirements of a version matching the search and says
  how many there are. The mapping register and the obligations page show the first 500 rows and
  say "first 500" without a total; filter to narrow them. The mapping export takes up to 10,000
  rows.

## Findings and remediation (G11)

- Findings and remediation actions are not record registry types yet: they are not in global
  search, have no comments, and are not offered in the shared related-records panels. The finding
  page lists its own links, and each page has its own history.
- A finding recorded by hand is Open, In Remediation or Closed, and has no Dismissed status: a
  finding raised in error is closed with a reason. Proposed, Dismissed and Merged apply only to
  findings an assessment proposed (G16, below). Pending validation is shown on each action, not on the finding.
- A finding moves to In Remediation when its first action is added; it does not move back on its
  own, and closing is always a person's decision once every action is validated or cancelled.
- Control Testers and auditors cannot record findings by hand; control test deficiencies are
  created by a reviewed failing test (G12) and audit findings arrive with G30. A control deficiency
  recorded by hand (G11) has no deficiency detail; only those created by a reviewed test do.
- Remediation actions belong to a finding or an exception. Risk treatments stay on their risks and
  are not listed in the Remediation register; vendor and audit-request remediation arrives with
  their phases.
- Only the CISO, Cyber Risk Manager and Compliance Manager add, manage and validate actions; a
  security analyst who owns a finding can record and edit it but not add actions to it.
- No reminders are sent for remediation due dates or findings past their target date; they are
  listed in My Work and the registers' overdue presets.
- Severity, estimated cost and estimated risk reduction are what a person states; nothing checks
  them, and none of them changes a risk score.
- An exception's Proposed risk link is protected by the service only; a finding's proposed-risk
  link is also protected by a database trigger.
- The registers show 25 rows a page; exports take up to 10,000 rows.

## Exception management

Phases 1 to 3 of the plan are built. See [EXCEPTION_MANAGEMENT.md](EXCEPTION_MANAGEMENT.md).

- A renewal edits the exception's working copy in place. The authorized content stays in the
  approved version, but if the renewal is rejected or withdrawn its edits remain in the working
  copy (the detail page then says the content shown is the latest proposed version). Starting a
  renewal also clears the requested expiration date of the working copy.
- Information requests are not available on a renewal; an approver rejects it with questions
  and the requester raises a new renewal.
- An expired exception cannot be renewed; a new request is needed. A renewal that is pending
  when the authorization lapses can still be approved, and its period then starts on the
  approval date.
- Evidence storage is Postgres only (`FileStore` has one backend); object storage is an additive
  backend that has not been built. Files are limited to 10 MiB and a fixed list of types.
- Malware scanning is off unless `CLAMAV_HOST` is set. Files stored without a scan are marked
  NOT_SCANNED, and the page says so. The platform does not rescan stored files.
- An upload and its link to an exception are separate transactions; a failure between them
  leaves a stored file that nothing refers to. It is never shown and cannot be removed
  (append-only).
- Nothing deletes evidence, files or comments. Retention dates and legal hold are recorded but
  no process enforces or purges on them.
- At most 100 documents per exception and 25 versions per document. A comment can correct an
  earlier one (the service supports it), but the page has no control for that yet.
- The completeness view checks that a required kind of document is present, not that it is
  adequate or current. Links are recorded, not fetched or checked.
- Evidence files are not part of CSV exports or position snapshots.
- The development database `cyber_risk` may not have the evidence migrations
  (`20261204000000_evidence_library`, and G4's `20261208000000_evidence_subject_enums` and
  `20261208000100_evidence_catalog`) applied; run `npm run db:deploy` (with the owner's approval)
  before using evidence there.
- A Draft risk can be proposed from an exception (G11, ADR-032); it starts unassessed and the
  reassessment flag is not raised for it. The separate renewal draft (the other half of the E2
  remainder) is not built.
- Reassessment flags are raised when an exception is authorized or a valid exception is linked.
  They are not re-evaluated when the exception's or the risk's ratings change by other routes,
  and they are cleared by any approved assessment of the risk, whatever its result.
- Closure is validated by the Cyber Risk Manager or CISO only; the Internal Auditor cannot
  validate. Closure evidence is a text reference that the platform does not verify.
- The non-waivable requirement list is empty by default and cannot be edited without policy
  administration (a new policy version through a migration).
- Revocation and suspension take effect for the whole exception; there is no partial
  revocation of individual scope items.
- Review-overdue status is derived when read. The requester, owner and assessor are reminded when
  the scheduled job runs.
- The Phase 1 supporting references on an exception are unverified text. Evidence files, notes
  and links are versioned, hashed and, when a scanner is configured, scanned; comments exist.
- Compensating controls are library controls with an asserted effectiveness and an evidence
  reference. There is no control testing, and a failing control does not flag the exception.
- The remediation plan is the exit strategy text and a target date, plus remediation actions
  (G11) with owners, due dates, dependencies and independent validation. Finishing the plan does
  not close the exception; closure is still validated separately.
- Policy v1 and the categories are fixed; there is no administration screen. Approval routing
  has no privacy, legal, compliance, finance or committee steps.
- Access is by role, clearance and party. Business-unit and regional scoping is not built (D5).
- The exception overview (G8) shows today's position; there are no reports, snapshots or
  "valid on date D" history view. Expiring and overdue lists reflect today only.
- Approvers are reminded of waiting and overdue steps in-app when the scheduled job runs. Target
  dates for approval steps are shown, not enforced.
- The stored status can lag the status shown (derived from dates) until the record is next
  changed. Every screen, list, count and export uses the derived status.
- The register and the export are capped (100 per page, 10,000 rows); My Approvals reads at most
  500 steps; the acceptance records page shows the latest 200.
- A person who decided one step of a version cannot decide another, so in a small organization
  a CISO who gave security concurrence cannot also be the Critical tier approver of the same
  version; another eligible person must.
- Changing the requested dates or any other material content after an information request
  starts approval again from the first step.
- The Privacy impact dimension is shared with risk assessments, where it is optional.
- Demo exceptions have business dates in the past but audit events at the seed time, so their
  audit history does not match their timeline.
- The development database has the Phase 1 demo exceptions; it gets the Phase 2 demo states
  (renewed, suspended, closed, revoked, emergency and so on) only when its demo organization is
  re-seeded after the Phase 2 migrations are applied.

## Security

See the gaps table in [SECURITY.md](SECURITY.md). The main ones: no rate limiting, no database
row-level security, reads are not audited, audit history can be altered by a database
administrator, Entra ID sign-in is untested, no security scanning, no independent review.

## Administration

- Users and roles can be managed in the application, but a user's name, title and email address
  cannot be edited, and role grants do not need a second person's approval.
- Deactivating a user does not reassign the risks they own.
- No screen for the risk category list. Organization structure has a screen (G3) without delete.
- One organization per user. No cross-organization administration.
- **Access scope (G1)** covers risks, exceptions, assets and business processes (G3). The controls library, evidence documents
  (which follow the records they support) and the methodology are not scoped.
- A person with no scope assignment is organization-wide, so a new user reaches everything their roles
  allow until an administrator limits them. Scope is opt-in per person; there is no "scoped by default" mode.
- A record is in scope when any one of its business unit, legal entity or region matches (a unit also
  matches through its legal entity or region). A record with none of the three set is outside every
  scope, and is visible to a limited person only as a named party.
- The organization-wide audit history and position snapshots are refused to limited people. There is
  no scoped audit view yet.
- The dashboard still tells a limited person how many risks it excludes, and the risk's Exceptions tab
  shows how many linked exceptions are hidden, so counts (not content) reveal that records exist.
- A scoped CSV import fails as a whole if a row places a risk outside the importer's scope.
- The six new roles (control tester, vendor manager, procurement, privacy officer, external auditor,
  vendor respondent) are view-only or empty until their modules arrive. The demonstration data has no
  persona for them.
- Scope assignments are replaced as a set and removed rows are not kept in a table; history is in the audit trail.

## Methodology change

- A proposer cannot withdraw a pending change; another approver must reject it. Until then, no
  other change for that scope can be proposed.
- The change summary is on the version or statement. The proposal's rationale is only in the
  audit trail.
- The appetite preview loads every scored, open risk the caller can see in one query. Large
  registers will need paging or a background job.
- Changes are one approval, with no tiers. Approval tiers by impact are a Phase 2 item.
- A scoring change cannot alter the number of levels, their values or the top score.
- Appetite statements are free text. Nothing links the statement wording to the thresholds, so
  a proposal can say one thing and set another (the bootstrap statement is generated from them).
- Only the enterprise and per-category appetite scopes exist. There are no capacity, limit or
  financial thresholds.

## Platform

- No integrations. Background work is one scheduled job run from outside the application
  (`npm run jobs:run`); notifications are in-app only. Files are stored in PostgreSQL; there is no
  object storage backend.
- The API is session-authenticated; there are no API tokens. It is read-only except for the
  exception evidence upload routes. There is no single-exception read endpoint.
- Performance is unmeasured beyond about 60 risks.
- Accessibility has had no formal audit.
- Tested in Chrome on a desktop only.
- No container image and no backup procedure.
- CI runs on GitHub (`.github/workflows/ci.yml`; see TESTING.md).
- **Accepted risk (product owner, 3 December 2026):** `npm audit` reports three high-severity
  advisories in the Prisma toolchain (`prisma` and `@prisma/config`, through `effect`
  <= 3.22.0, advisory GHSA-7589-6fvf-x4pw, a ReDoS in the compiled regex of
  `Schema.TemplateLiteral`). They are accepted for now. The only fix npm offers is a breaking
  downgrade to Prisma 6.12.0, which has not been taken and is a separate decision. Whether the
  advisory is reachable through this application's use of Prisma has not been assessed. CI fails
  on critical advisories in production dependencies and reports the highs without failing.
  Revisit when a Prisma 7 release depends on a fixed `effect`, or when the downgrade is decided.

## Research

- [RESEARCH_AND_BENCHMARKS.md](RESEARCH_AND_BENCHMARKS.md) and
  [FRAMEWORK_TRACEABILITY.md](FRAMEWORK_TRACEABILITY.md) were produced by an automated research
  pass. Their individual citations, clause numbers and vendor claims have not been checked one by
  one against the sources. Verify before quoting them externally.
- Several sources could not be retrieved in full (paywalled or unavailable); the research
  document lists them.
- Framework mapping is documentation only. The product does not claim conformance with any
  framework.

## Tooling

- Browser tests need an installed Chrome or Edge (`PLAYWRIGHT_CHANNEL`).
- The `pg` driver emits a deprecation warning about concurrent queries during tests; not
  investigated.
- ESLint 9 is reported as deprecated by npm.
- TLS interception on the build machine required `NODE_USE_SYSTEM_CA=1`.

## Control testing and deficiencies (G12)

- No reminders are sent for due or overdue tests, tests awaiting review or deficiencies awaiting
  classification; My Work and the overview show them. `NOTIFY_EMAIL_ENABLED` and
  `NOTIFY_TEAMS_ENABLED` stay off.
- Working papers are a text reference. Evidence library items cannot be attached to a test yet,
  and nothing checks that the reference exists.
- A reviewed test cannot be reopened or corrected; a mistaken conclusion is answered by a new test.
  A cancelled test stays in the register.
- Independence is checked against the control's operator at the time of recording and of review.
  A control's operator who changes later does not invalidate earlier tests.
- Continuous and event-driven controls cannot have a test plan; they can be tested outside a plan,
  which never moves a schedule. A plan has a single planned tester and no sampling helper.
- The overall result is a project default rule (`effectiveness-rollup-v1`); it is not configurable
  yet. Partially effective counts as a failure and creates a deficiency.
- Affected requirements and compensating controls are snapshots taken when the deficiency is
  found; mappings approved later are not added to it.
- The exception flag from a failed required compensating control stays after a passing retest;
  whether the exception remains acceptable is a person's decision. Exceptions that are closed,
  rejected, revoked or withdrawn are not flagged.
- The risk wizard's contradiction check applies to drafts started after G12 only, and only to an
  assertion of Effective against a newer Ineffective conclusion (not Partially effective). Older
  drafts show the newest test but are not checked.
- Control tests and deficiencies are not record registry types yet: they are not in global search,
  have no comments and are not in the shared related-records panels.
- The demo test data appears only after the demo organization is removed and re-seeded.

## Statement of Applicability (G13)

- **A Statement of Applicability is not evidence of certification.** It records the organization's
  decisions; nothing in it is checked against the standard.
- Statements are built only from ISO/IEC 27001 framework versions (recognized by key or name), one
  statement per version. Other frameworks and several statements for different scopes of one
  version are not supported.
- The platform ships the 2022 Annex A identifiers only. Titles and text are available only from a
  customer-licensed import; the licence attestation is the organization's statement and is not
  verified.
- Decisions are not carried forward when a new framework version is activated: a statement for the
  new version starts with every entry undecided. Entries for requirements that a later version
  supersedes are not flagged.
- No reminders are sent for entry review dates; approval steps are reminded in the application
  only. `NOTIFY_EMAIL_ENABLED` and `NOTIFY_TEAMS_ENABLED` stay off.
- Exports are per reader: risks and evidence the reader cannot see are counted, not named, so two
  readers may hold different files for the same version. Each file is reproducible for its reader.
- The printable page relies on the browser's print or "save as PDF"; no PDF is generated on the
  server.
- Authors excluded from approval are read from the audit history since the last publication. A
  change made outside the application, by the migration role, would not be counted.
- An entry shows the controls mapped to its requirement but not their test results; those are on
  the control. The evidence document page does not list the statements that link it.
- Statements have no saved views, register filters, register export, identifier prefix, comments
  or global search, and are not in the shared related-records panels.
- A statement cannot be deleted or archived. An organization control can be removed from the
  working copy with a reason; Annex A entries cannot.
- The demo statement appears only after the demo organization is removed and re-seeded.

## Assessment templates and builder (G14)

- The preview answers questions in the browser and stores nothing; answers are stored only in
  assessments (G15, below).
- Finding rules are conditions on answers. There are no rules on the overall template score
  (G16, below).
- The template score (`weighted-average-v1`) is a questionnaire score from 0 to 100, not a risk
  rating, and is not linked to the risk scoring model until G17.
- Conditions decide whether a single question is asked or required. Whole sections cannot be
  shown or hidden, and there is no skip logic beyond question conditions.
- Starter templates are original content written for the platform and have not been reviewed
  against any standard or by a regulator. They are labelled "Starter template, review before use"
  until published. No third-party (G23) or threat scenario (G35) starter is shipped.
- Templates cannot be imported or exported, translated, or given guidance per role. Templates have
  no saved views, register filters, register export, comments or global search, and are not in the
  shared related-records panels.
- Archiving is permanent; an archived template can only be cloned.
- File attachment and evidence requirement questions record nothing in the preview, which treats
  them as provided. Assessments answer them with linked documents (G15).
- Authors excluded from approval are read from the audit history. A change made outside the
  application, by the migration role, would not be counted.
- Reordering uses Up and Down buttons; there is no drag and drop.
- Library questions are copied into templates, so improving a library question does not update
  templates that already use it.
- No reminders leave the machine: publication steps are reminded in the application only, and
  `NOTIFY_EMAIL_ENABLED` and `NOTIFY_TEAMS_ENABLED` stay off.
- The Automated Risk Assessments group shows five disabled tabs (Overview, Assessment Campaigns,
  Quantitative Analysis, Scheduled Assessments, Configuration) until their phases; All
  Assessments and Assessment History are enabled since G15 and Assessment Findings since G16.
- The demo templates appear only after the demo organization is removed and re-seeded.

## Assessment records, responses and workflow (G15)

- Assessments propose findings since G16 (below); risks come only from accepted findings, through
  "Propose a risk". Assessments are not linked to the risk scoring model until G17.
- The score is the template's weighted average from 0 to 100, not a risk rating. A missing score
  is shown as "Not scored".
- An assessment has one business owner. Several owners, owner groups and assignment to a role or
  group are not supported; assignments name one person each.
- Reassessment Due is shown from the reassessment date of a closed assessment; it is not a stored
  status, and nothing starts a reassessment automatically (campaigns and schedules are G18).
- Reassessment copies the set-up, not the answers. Answers of the previous assessment are read on
  its own submissions.
- Evidence can be linked or unlinked only while the assessment is Draft, Assigned or In progress;
  after submission its documents stay as submitted until the assessment is returned.
- Autosave saves one answer at a time about 0.7 seconds after it changes. A stale save is refused
  and the questionnaire asks for a reload; there is no merge of concurrent edits, and the page
  does not show other people's saves until it is reloaded.
- Authors excluded from review and approval are read from the audit history. A change made
  outside the application, by the migration role, would not be counted.
- Submission is refused when a review or approval step would have no eligible person left after
  segregation of duties; the organization must add someone with the role first.
- Answers cannot be imported, exported or bulk-edited, and there is no offline questionnaire. The
  register export lists assessments, not answers.
- Reviewer comments are general comments on the assessment, not comments on a single answer.
- Questions to answer and evidence requests are listed in My Work but have no reminder yet; review
  and approval steps have in-app reminders only. No reminders leave the machine:
  `NOTIFY_EMAIL_ENABLED` and `NOTIFY_TEAMS_ENABLED` stay off.
- The demo assessments appear only after the demo organization is removed and re-seeded.

## Automated findings and proposed risks (G16)

- Finding rules are conditions on answers, including numeric and percentage thresholds. There is
  no rule on the overall assessment score: the G14 condition grammar has no score operand, and
  adding one would change the published template content format.
- Rules are evaluated on submission and on final approval only, against the assessment's own
  template version. Changing a template's rules does not re-evaluate assessments already
  submitted, and assessments submitted before G16 are evaluated only when next submitted or
  approved.
- The approval pass evaluates the approved record version, which is the last submission, so it
  normally confirms what submission found.
- A proposed finding is never withdrawn automatically. If a resubmission no longer matches its
  rule, it stays Proposed, marked as no longer matching, until a person dismisses or accepts it.
  Dismissed and merged findings are not reopened when the rule matches again.
- Triage is open to the CISO, cyber risk managers and compliance managers only. If every holder
  submitted, answered or owns the assessment, nobody can triage its findings until someone else is
  given the role. The excluded people are read from the audit history at evaluation time; a
  change made outside the application, by the migration role, would not be counted.
- Accepting a proposed finding as a control deficiency gives it the kind only: there is no control
  test, so no deficiency detail, retest requirement or SOX classification (those come from a
  reviewed failing control test, G12).
- Exceptions are linked to an accepted finding, not created from it; vendor risks wait for G21.
- Merging needs the finding number of an open or in-remediation finding; there is no search or
  suggestion of likely duplicates.
- Assessment Findings has no saved views (the main Findings register keeps them), and the
  assessment filter is reached from an assessment's Findings tab rather than chosen in the filter
  panel.
- Findings waiting for triage are listed in My Work and counted on Assessment Findings but have no
  reminder. No reminders leave the machine: `NOTIFY_EMAIL_ENABLED` and `NOTIFY_TEAMS_ENABLED` stay
  off.
- A proposed finding's citation quotes the answer that matched; the finding takes the
  assessment's classification and scope, so it can be read by people who may see findings of that
  classification and scope but are not named on the assessment.
- Rolling back `20261219000100_finding_rules_runtime` closes proposed, dismissed and merged
  findings with a closure reason; re-applying the migration does not restore their triage state.
- The demo's proposed finding appears only after the demo organization is removed and re-seeded.
