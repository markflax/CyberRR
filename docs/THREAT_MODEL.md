# Threat Model

A first-pass model for the Phase 1 system, organized by STRIDE. It was written by the builder,
not produced by an independent review, and should be revisited before any production use.

## Assets

1. Risk records, including Restricted ones that describe unremediated weaknesses.
1a. Exception records, which describe known deviations from policy and the compensating
    controls that stand in for them, and their acceptance records.
2. Assessment and approval decisions, which carry accountability.
3. Audit history.
4. Credentials: session secret, Entra client secret, database passwords.

## Trust boundaries

- Browser to application (untrusted input, session cookie).
- Application to database (runtime role).
- Application to Entra ID (OIDC).
- Operator to database (migration role, superuser).

## Actors

Outsider without an account; authenticated user acting beyond their role; a user in one
organization targeting another; a privileged insider (approver, administrator); an operator
with database access.

## Threats and treatment

| # | Category | Threat | Treatment in place | Residual gap |
|---|---|---|---|---|
| 1 | Spoofing | Development sign-in used in production | refused when `NODE_ENV=production`; off by default in `.env.example` | depends on `NODE_ENV` being set correctly |
| 2 | Spoofing | Entra account takes over an existing user by email | object id bound on first sign-in and required to match after | first sign-in matches on email |
| 3 | Spoofing | Stolen session cookie | 8-hour lifetime; roles re-read each request | no revocation |
| 4 | Tampering | User edits a risk they have no rights to | per-record authorization in services; tested | none known |
| 5 | Tampering | Concurrent edits overwrite each other | row version check on risk update and assessment draft save; approval decisions claim the pending row atomically | none known |
| 6 | Tampering | Approved assessment altered afterwards | service refuses; status transitions constrained | no database trigger freezing approved rows |
| 7 | Tampering | Audit history altered | triggers and revoked privileges | schema owner and superuser can bypass |
| 8 | Repudiation | User denies an action | audit event with actor, time and correlation id in the same transaction | reads not audited |
| 9 | Repudiation | Self-approval | service rule plus database check constraints | owner-as-approver is enforced only in the service |
| 10 | Information disclosure | Cross-organization access by guessing identifiers | all queries scoped by organization; unseen records reported as not found; tested | no row-level security |
| 11 | Information disclosure | Restricted risk visible to low-clearance role | classification clearance in list, detail, export and dashboard queries; tested | titles in audit labels are visible to audit viewers |
| 12 | Information disclosure | Bulk exfiltration by export | export permission required; same visibility filter; audited | no volume alerting or rate limit |
| 13 | Information disclosure | Secrets leak via client or logs | secrets server-side only | no automated secret scanning |
| 14 | Information disclosure | Formula injection in exported CSV | cell prefixing; unit and browser tested | none known |
| 15 | Denial of service | Expensive list or export requests | page size capped at 100; export capped at 10,000 rows | no rate limiting |
| 16 | Elevation of privilege | Administrator approves risk | role has no assess or approve permission; cannot change own roles; role changes need a reason and are audited; tested | two colluding administrators, or one administrator and a second account, could grant approval authority; no second approval on role grants |
| 16a | Tampering | Database running without its safeguards | application verifies triggers, constraints and audit privileges and refuses to serve; tested | verifies presence by name, once per process |
| 17 | Elevation of privilege | Cross-site scripting | React escaping; nonce-based CSP | inline styles permitted |
| 18 | Elevation of privilege | Cross-site request forgery | framework protections for server actions and next-auth | not independently tested |
| 19 | Elevation of privilege | SQL injection | Prisma parameterization; Zod validation | none known |
| 19a | Information disclosure | A saved view or the workspace used to reach risks above the caller's clearance, or another person's views | a view stores filters only and its query is authorized at run time; views are scoped to organization and owner and another person's view is not found; the workspace composes the domain services' own visibility rules; tested, including a Restricted risk and another organization | search text saved in a view appears in audit events; no audit of workspace reads |
| 19b | Information disclosure | Exception above the caller's clearance reached through a risk link, the API, the register or the export | one visibility rule (`exceptionVisibilityWhere` and `canViewException`) used by every read; unseen exceptions reported as not found; tested with a Restricted exception and another organization | a risk's Exceptions tab shows the number of linked exceptions hidden from the caller; audit event values can show exception content to audit viewers |
| 19c | Tampering | Approving content that changed after review, or deciding on a stale page | decisions carry the version id, its SHA-256 and the row version; a superseded version or changed record is refused; a material change creates a new version and invalidates earlier steps; tested | none known |
| 19d | Tampering | A malicious or disguised file is uploaded as evidence and later opened | content sniffing with extension match; dangerous types refused; attachment download with `nosniff` and sandboxing CSP; optional ClamAV scan, fail closed; SHA-256 verified on download | scanning is off by default; no rescan; allowed Office files may carry content a scanner would not flag |
| 19e | Tampering | Stored evidence altered after the fact | append-only file, blob, scan and version tables for the runtime role; hash verified on download; supersede instead of edit | the schema owner can bypass; hash and bytes are in the same database |
| 19f | Information disclosure | A document above a person's clearance read through the list, the download route or the hidden count | one visibility rule for lists and downloads; an unseen document or exception is reported as not found; classification cannot fall between versions; tested | the count of hidden documents is shown |
| 19g | Elevation of privilege | Cross-site request posts an upload or changes data through the API | `apiHandler` refuses cross-site mutating requests by `Sec-Fetch-Site` and `Origin` | requests without those headers (non-browser clients) rely on the session cookie's SameSite setting |
| 19h | Information disclosure | A person limited to one region or business unit reads records elsewhere through a list, count, export, dashboard, detail page, the whole-organization audit history or a snapshot | one filter (`riskVisibilityWhere`, `exceptionVisibilityWhere`) and one record check (`canViewRisk`, `canViewException`) apply scope and clearance together; named parties keep their own records; out-of-scope records are reported as not found; audit history and snapshots are refused to limited people; tested in unit, integration and browser tests | counts of hidden records are shown; controls and evidence outside exceptions are not scoped; scope is opt-in per person |
| 19i | Elevation of privilege | An administrator widens their own scope, or a scope row points at another organization's unit | a person cannot set their own scope (service and database check); a database trigger refuses a user or unit from another organization; changes need a reason and are audited | two administrators can still set each other's scope |
| 19j | Information disclosure | A shared feature (comments, related records, search, evidence) reveals a record the caller cannot see, or a new module attaches records without an access rule | one record registry dispatching to each domain's own visibility functions; unknown types refused; unseen records not found; related records counted, never named; a record type without an adapter does not compile; tested for organization, clearance and type | counts of hidden related records are shown (search shows no counts, see 19x) |
| 19k | Tampering | A comment is edited, deleted, attached to two records, to a record in another organization, or used to "correct" a comment elsewhere | no UPDATE or DELETE for the runtime role; exactly-one-subject check; same-organization trigger; same-record correction in the service and a trigger; every comment audited | comment text is visible to anyone who can see the record; the schema owner can bypass |
| 19l | Information disclosure | A person reads an asset or process above their clearance or outside their scope, directly, through a register, export, risk tab, exception scope item or the process's asset list | `assetVisibilityWhere`, `processVisibilityWhere`, `canViewAsset` and `canViewProcess` apply party, clearance and scope like risks; hidden records are not found; related lists count hidden records; link audit values hold ids only; tested for clearance, scope, organization and links | counts of hidden linked records are shown; audit viewers see inventory names through event values |
| 19m | Tampering | An editor links a risk to an asset they cannot see, links to a retired record, deletes an asset to hide what a risk depended on, or imports rows outside their scope or with forged provenance | linking needs edit rights on one side and view access to the other; retired records refuse new links; no DELETE for the runtime role (retire with a reason); import rows checked against the importer's scope; provenance set by the server, `SIMULATED` refused outside demo organizations by a trigger, `AI_DRAFT` refused | an editor can still record false facts about an asset they may edit; imported data is marked unverified, not verified |
| 19n | Elevation of privilege | A scoped administrator moves a business unit into their region to widen their own reach, or changes structure in another organization | structure changes need `config.manage` and organization-wide access (re-read after locking the organization row); foreign rows are not found; every change needs a reason and is audited | an organization-wide administrator can still move units and so change any scoped user's reach; this is visible in audit history only |
| 19o | Information disclosure | A library document, its files or the records it supports reached by a person who should not see them: by guessing an evidence id, through the register's "supports" filter, the export, the hidden-link count, or audit values naming another record | one library visibility rule (uploader, owner, or cleared for every version and able to see a supported record) for the register, the page, the export and downloads; unseen is not found; the hidden count has no labels; the filter uses visible links only; evidence-level audit events hold record ids; integration tested | evidence titles and catalog values are visible to audit viewers |
| 19p | Tampering | Evidence relied on by a decision is changed or reclassified to fit a more sensitive record, or a person accepts their own upload | classification floor refuses links below the record (checked again under lock); a document relied on by a closed exception or a submitted assessment takes no new versions; reviewer never the uploader (service, CHECK and trigger); reviews append-only; review state written only by triggers; tested | a record's classification raised after linking is not re-checked; links cannot be removed |
| 19q | Elevation of privilege | A person approves their own policy, a policy they wrote or own, two steps of one run, or a step for a role they do not hold, including by a direct insert | the engine and the service refuse it; a CHECK on the decision against the run's excluded parties, a trigger that requires the decision to match the run and step and the decider to hold an eligible role, and a unique index per run and decider; tested in the service and against the database | an approver who is not excluded can still approve content they did not read; the confirmation and the hash prove only what was shown |
| 19r | Tampering | Policy text changed after approval, or an approver's decision applied to different text | decisions name a record version and its SHA-256; a stale version or hash is refused; record versions and decisions are insert-only; a trigger keeps an approved version's content unchanged; a material change in review ends the run and invalidates its steps | the migration role can bypass the triggers |
| 19s | Elevation of privilege | Someone weakens approval routing (removes a step, drops segregation) to push a policy through | definitions change only by proposal and approval by a different person (service and CHECK); every definition must exclude the submitter and keep an unconditional step; runs in progress keep their routing; proposals and decisions are audited | a CISO holding both permissions can still approve a weaker definition proposed by another person |
| 19t | Elevation of privilege | A scheduled job is used to change records or decide approvals with no accountable person, or its events are made to look like a person's | jobs read through the services with a read-only context that `recordAudit` and the approval engine refuse; their events are written as `SYSTEM` with a service identity and no person, and a CHECK keeps the two apart; jobs are started only by the operator's scheduler, not from the interface | an operator who can run the CLI with the runtime role's credentials can run it at will (it only creates reminders) |
| 19u | Elevation of privilege | A delegation is used to approve something the delegator could not (their own policy, a second step of a run) or by someone who could not approve at all | a delegation lends the role only; both people are checked against the run's excluded parties and earlier deciders in the engine, by a CHECK, a unique index and the decision trigger; the delegate must be able to approve policies; at most 90 days, one per delegator per day, revocable by either person, audited, and both people are recorded on the decision | policy approvals only; a delegation is not revoked automatically when a person changes role (it stops being usable) |
| 19v | Information disclosure | Notifications leak record content, reach the wrong person, or are sent off the machine without approval | notifications carry identifiers and dates only; the inbox is scoped to the recipient (another person's is not found); the job reads each person's work under their own access; email and Teams are off unless explicitly enabled with every setting present, and failures record the HTTP status only | an identifier stays in the inbox after access is lost; adapters untested against Microsoft Graph |
| 19w | Repudiation | A person denies being asked to read a policy, or denies acknowledging it | the request, the people asked and each acknowledgement are recorded with times and audited; acknowledgements cannot be changed or deleted by the runtime role | an acknowledgement records a click, not comprehension |
| 19x | Information disclosure | Global search reveals a record the caller cannot see, its title, or how many hidden records match, or returns another organization's records | each adapter searches its own table for the caller's organization and keeps only rows its register's visibility filter allows; no counts are returned; rows hold only register fields; external roles get nothing; tested for clearance, scope, named parties, organization and every type | response time may differ when hidden records match; at most 1,000 candidates per type are examined |
| 19y | Tampering | Search text used for SQL or text-search query injection, or an oversized query used to load the database | the server keeps letters and digits only and builds the query itself, bound as a parameter; at most eight words of 64 characters from 200; body limited to 2 KB; five results per type from GIN-indexed columns; unit and integration tested with hostile input | no rate limiting |
| 20 | Supply chain | Compromised dependency | versions pinned for core packages; lockfile | no scanning |

## Abuse cases specific to risk governance

| Abuse | Treatment |
|---|---|
| Understating residual risk without justification | residual below inherent needs an effective control with evidence, or a recorded override rationale |
| Hiding a breach by selecting Accept | appetite status is independent of strategy; accepted risks stay in breach metrics |
| Leaving a risk unassessed so it looks benign | unassessed is counted and displayed separately, never as Low |
| Assigning every risk to the CISO | no default owner; owner must be chosen explicitly |
| Quietly changing the scoring scale to improve ratings | assessments keep their methodology version; no recalculation; no editing screen yet |
| Approving one's own work | segregation of duties in the service and the database |
| Approving one's own exception, or one person giving both concurrence and acceptance | requester, submitter and assessor cannot decide; one decision per person per version; both enforced in the service and the database; a risk owner who requested the exception is replaced by the tier approver |
| Keeping an exception alive past its expiry | validity derived from dates on every read; expired exceptions shown as expired and not valid with no job; approvers cannot extend; a renewal is a new approved version, does not extend the authorization while pending, cannot be started once expired, and starts on the approval date after a lapse (the gap is audited) |
| Renewing indefinitely | renewal count kept and never decreasing (trigger); CISO approval required from the third renewal; original dates and cumulative age shown and audited |
| Using an emergency exception to bypass review | CISO-only approval, 72-hour limit (service and a 7-day database ceiling), no renewal (service and database), immutable flag once authorized, mandatory retrospective review by someone other than the approver; rejection revokes |
| Closing an exception without remediation | closure needs a summary and evidence and is validated by someone independent of the closure request, the requester and the owner (service and database); a returned closure restores the previous status |
| Suspending to pause the clock | the expiration date never moves; an exception that expires while suspended cannot be reinstated |
| Hiding that an exception carries more risk than its linked risk | reassessment flag with reason on the link, shown on the risk page even for restricted exceptions, cleared only by an approved assessment of the risk |
| Backdating an exception to cover a past deviation | authorization starts no earlier than the approval date; the requested effective date cannot be in the past at submission (the demo seed alone uses an earlier clock) |
| Understating an exception's residual risk to get a longer period or a lighter approval | the same residual rule as risks (in-place effective control with evidence, or an override rationale); planned controls never count; period and approvers follow current residual; projected and target cannot exceed current residual |
| Using an accepted exception to hide an appetite breach | appetite status stored at submission and never changed by acceptance; a linked risk's position is never changed by an exception |
| Claiming a control is effective on stale or unreviewed evidence | expiry derived on every read; expired and rejected documents do not cover a required role; review state shown on every card and in the register; coverage is labelled as not a conclusion of effectiveness |
| Publishing a policy nobody independent approved | the submitter, authors and owner are excluded from every step; a submission with no eligible independent approver is refused; publishing needs an approved version |
| Editing a policy after approvers have seen it | a change to a version in review ends its run and invalidates open steps; approved versions cannot change; decisions are bound to the content hash |
| Letting reminders lapse so expiries go unnoticed | validity and overdue states are derived from dates when shown, never set by the job; My Work lists deadlines live; the Scheduled Jobs page shows the last successful run |
| Pointing several risk assessments at a weak document so it looks widely relied on | each link is audited with who made it and for what role; the document's page shows its review state and every record it supports that the reader can see |

## Not yet modelled

Integrations, production infrastructure, backup and recovery, which do not exist yet; outbound
email and Teams delivery, which exists but is off and has not been exercised against Microsoft
Graph.
