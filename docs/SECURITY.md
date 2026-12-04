# Security

What is in place, and what is not. No penetration test or independent review has been
performed. A dependency audit runs in CI (see the gaps table).

## Authentication

- next-auth with JWT sessions, 8-hour lifetime.
- **Microsoft Entra ID** (OIDC) when tenant, client id and secret are configured. Users must
  already exist; no just-in-time provisioning. The Entra object id is bound on first sign-in and
  must match afterwards. MFA and conditional access are Entra policy, not application features.
  **This path has not been tested against a real tenant.**
- **Development sign-in** (pick a persona, no password) is offered only when
  `AUTH_DEV_LOGIN=true` and `NODE_ENV` is not `production`. Configuration checks refuse to build
  authentication options otherwise.
- Sessions carry only the user id. Roles and organization are read from the database on each
  request, so role changes and deactivation take effect without waiting for the token to expire.

## Authorization

- 22 roles, 85 permissions, composed into one table (`src/server/authz/permissions.ts`) from per-domain
  grant files (`src/server/authz/grants/`). The external auditor and vendor respondent roles hold no permission.
- Scope: a user can be limited to business units, legal entities and regions (`UserScopeAssignment`).
  A limited user reaches only risks, exceptions, assets and business processes inside that scope, plus records they are named on.
  The same filter applies to lists, counts, the dashboard and exports. Scope is set only by a
  `user.manage` holder, never on oneself, with a reason and an audit entry (`user.scope_changed`).
  The organization-wide audit history and position snapshots are refused to a limited user. A limited
  user cannot create or move a record outside their scope. ADR-022.
- Control library (G9, ADR-030): `control.view` for the same roles as `risk.view`, `control.manage`
  (CISO, Cyber Risk Manager, Control Owner), `control.classify` for key control and SOX
  designation (CISO, Cyber Risk Manager, Compliance Manager) and `control.export` (CISO, Cyber Risk
  Manager, Internal Auditor, Compliance Manager). Controls are organization-wide, with no
  classification or scope. Create and edit refuse the designation fields; designation needs a
  rationale. Bulk owner reassignment is all or nothing on row versions, up to 100 controls, audited
  per control. Triggers keep a control's code, organization and creator fixed and every person,
  applicability target and compensating control in its organization. The Change History tab is
  the audit viewer restricted to control, policy and evidence record types and needs `audit.view`.
- Framework library (G10, ADR-031): `framework.view` for the same roles as `control.view`;
  `framework.import` (System Administrator, CISO, Compliance Manager); `framework.manage` (CISO,
  Cyber Risk Manager, Compliance Manager) for version decisions, applicability and obligations;
  `framework.map` (those and Control Owner); `framework.approveMapping` (CISO, Cyber Risk Manager,
  Compliance Manager); `framework.export` (CISO, Cyber Risk Manager, Internal Auditor, Compliance
  Manager). Frameworks are organization-wide, with no classification or scope. The importer of a
  version cannot activate or reject it (service and CHECK). A mapping's submitter, author and the
  control's owner cannot decide its approval (service, engine and CHECK); a mapping is approved
  only by an approved run on the record version and hash the approver saw (trigger). Requirements
  and successions are append-only for the runtime role; the other framework tables cannot be
  deleted by it.
- Licensed content (G10): ISO/IEC, SIG, CAIQ and other licensed catalogs are never shipped. A
  customer-licensed import needs the importer's attestation, stored on the version and audited
  (`framework.licence_attested`); names of known licensed publications cannot be marked public
  domain or open; identifiers-only and titles-only scopes are enforced by a database trigger.
  Customer-licensed text is left out of requirement exports unless asked for (the choice is
  audited) and always out of the mapping export. The attestation is the importer's statement; the
  platform cannot verify a licence.
- Findings and remediation (G11, ADR-032): `finding.view` for every internal role, `finding.create`
  (CISO, Cyber Risk Manager, Compliance Manager, Security Analyst, Risk Assessor), `finding.manage`
  (the first three on any finding; analysts and assessors on findings they own or recorded),
  `finding.export` (the first three and Internal Auditor), `remediation.manage` and
  `remediation.validate` (CISO, Cyber Risk Manager, Compliance Manager). Findings follow the risk
  visibility pattern (organization, clearance, scope; owner and creator as parties); a remediation
  action is visible with its finding or exception and to its owner. Linking needs authority on the
  finding and visibility of the target. The owner of an action cannot validate it, cancel it or
  move its deadline, and whoever reported completion cannot validate or reject it (service, CHECK
  and transition trigger). The original due date is immutable and due-date changes are
  append-only for the runtime role; findings and actions cannot be deleted by it. Proposing a risk
  needs `risk.create` and authority on the source, and creates a Draft with no score.
- Control testing (G12, ADR-033): `control.planTests` and `control.reviewTest` (CISO, Cyber Risk
  Manager, Compliance Manager, Internal Auditor), `control.test` (the same and Control Tester) and
  `control.classifyDeficiency` (CISO, Internal Auditor). The control's operator never tests it, and
  the reviewer is never the tester or the operator (service, CHECK constraints and trigger). Test
  results are append-only for the runtime role, reviewed and cancelled tests are frozen by trigger,
  and plans, tests and deficiency details cannot be deleted by it. A failing review creates the
  deficiency finding and its remediation action under `control.reviewTest`; the finding is
  Internal and follows the finding visibility rules, and a test whose deficiency the caller cannot
  see says only that one exists. The tester cannot finalize the classification of a deficiency they
  found (service and trigger), and a final classification cannot change. The deficiency keeps its
  kind, source and control link (service and triggers).
- Statement of Applicability (G13, ADR-034): `soa.view` for the roles holding `framework.view`,
  `soa.prepare` (CISO, Cyber Risk Manager, Compliance Manager), `soa.approve` (CISO, Compliance
  Manager) and `soa.export` (the preparers and Internal Auditor); no external role. Approval goes
  through the workflow engine and excludes the submitter and everyone with an audited edit since
  the last publication (service, engine and the run's excluded parties). Nothing in a statement in
  review can change (service and triggers on the statement, entries and links). Published versions
  and their record versions cannot be updated or deleted by the runtime role, and statements,
  entries and links cannot be deleted by it. Licensed titles and text enter published content and
  exports only after an audited, immutable licence attestation (needs `soa.prepare` and
  `framework.import`). Exports and printed pages apply the risk register's and the Evidence
  Library's visibility to linked risks and evidence and count, without naming, what the reader
  cannot see; each is audited. A statement link does not make a document visible to anyone.
- Assessment templates (G14, ADR-035): `template.view` for every internal role, `template.manage`
  (CISO, Cyber Risk Manager, Compliance Manager) and `template.approve` (CISO, Cyber Risk Manager);
  no external role. Publication goes through the workflow engine and excludes the submitter and
  every author of the version (its creator and everyone with an audited content edit of it). Only
  a draft of an active template can change (service and a trigger on every content table); a
  published version's content is immutable, and its page recomputes the hash of its rows against
  the approved hash. Every builder edit carries the version's row version. Questions can only be
  mapped to controls and copied from library questions of the same organization (service and
  trigger); seeing or changing control mappings needs `control.view`. The runtime role cannot
  delete or truncate templates, versions or library questions. Template conditions are data
  evaluated by a pure function with a depth and size limit, never code.
- Assessments (G15, ADR-036): `assessment.view` for every role holding `risk.view`, then per record
  clearance, scope and named-party access like a risk (parties: owner, lead assessor, creator,
  reviewers, anyone ever assigned); `assessment.manage` (any for the CISO, Cyber Risk Manager and
  Compliance Manager, party-scoped for the Risk Assessor); `assessment.respond`, always
  party-scoped, and on top of it only the person a question falls to (its assignee, or the lead
  assessor when unassigned) saves its answer; `assessment.approve` (CISO, Cyber Risk Manager,
  Compliance Manager, Risk Approver); `assessment.export` (CISO, Cyber Risk Manager, Compliance
  Manager, Internal Auditor); no external role. Review and approval go through the workflow engine
  and exclude the submitter, every author (lead assessor, assignees, and everyone with an audited
  answer or evidence provision) and the owner; reviewers cannot be assigned and assignees cannot be
  named reviewers. Each decision is bound to the submitted record version and its hash. Answers are
  accepted only while the assessment is Assigned or In progress (service and trigger) and each
  carries its own row version. Approval fields and the approved score never change (check and
  trigger). Assignments, reviewers, assets, processes, frameworks and evidence requests must belong
  to the same organization and template version (triggers). The runtime role cannot delete or
  truncate assessments, assignments, answers or evidence requests.
- Assessment findings (G16, ADR-037): findings proposed by an assessment's finding rules are
  created by the submission or approval transaction, start Proposed (trigger) and cite the rule,
  question and answer; what generated them never changes (trigger). `finding.triage` (CISO, Cyber
  Risk Manager, Compliance Manager) accepts, merges or dismisses them, never by the submitter, an
  author or the owner of the assessment, whose ids are stored on the finding and checked by the
  database (`Finding_triager_not_excluded`); each decision checks the row version. Until accepted a
  finding cannot be edited, linked, remediated, closed or used to propose a risk (service and
  triggers). Accepting never creates, scores or approves a risk; a risk is proposed only by a
  person, from an accepted finding, as a Draft. Merge targets must be visible to the triager and in
  the same organization (service and trigger).
- Methodology and appetite: `methodology.edit` (CISO, Cyber Risk Manager) proposes; `methodology.approve`
  (CISO) decides. A proposer cannot decide their own change, in the service or in the database.
- Each grant has a scope: any record, or only records where the user is a named party (owner,
  sponsor, risk manager, assessor, creator).
- Each role has a confidentiality clearance. Records above it are visible only to named parties.
- Every query is restricted to the caller's organization.
- A record the caller may not see is reported as not found.
- Segregation of duties on approval: not the assessor, submitter or risk owner.
- CSV import needs `risk.import`, `risk.create` and `risk.assignOwner` (CISO and Cyber Risk
  Manager). Each row is checked against the same rules as the risk form. Owners are matched by
  email only among active users of the same organization, and must hold an owner role.
- Import limits: 512 KB, 500 risks, `.csv` only. The file is parsed as data; nothing in it is
  evaluated. A file is refused if it differs from the one checked, and the same file cannot be
  imported twice (unique file hash per organization, enforced by the database).
- Segregation of duties on treatments: the treatment owner cannot move their own deadline,
  cancel their own treatment or validate it; whoever reported completion cannot validate it.
  Independent validation is also a database constraint.
- Closing a risk: CISO only, with a reason, and not by the risk's accountable owner. Reopening:
  CISO or Cyber Risk Manager, with a reason.
- System Administrator cannot assess or approve risk.
- Saved views are private to their owner. Every query is restricted to the caller's organization
  and user id, another person's view is reported as not found, and creating or deleting one is
  audited. A view holds filters and a column selection only and carries no access: the register
  query it triggers runs under the caller's own visibility and clearance. Each view belongs to one
  register (risks, exceptions, assets, business processes or evidence), needs that register's view permission and is validated with that
  register's filters (ADR-023).
- Record registry (ADR-023): shared features (evidence, comments, related records, search) ask
  `platform/records/registry.ts` whether a person may see a record, and the registry answers with
  the owning domain's own visibility function, so scope, clearance, party access and organization
  isolation are applied the same way everywhere. An unknown record type is refused at validation;
  an unseen record is not found. Related-record panels list only visible records and count the
  rest; the exception's Related Records tab now hides linked risks the viewer cannot see (it
  previously listed them).
- Comments: append-only for the runtime role, audited (length only, not the text), on exactly one
  record of the comment's organization (database check and trigger), corrections only of a
  comment on the same record. `risk.comment`: any for the CISO, cyber risk manager and risk
  approver; named parties for the risk analyst, business risk owner and risk assessor; nobody else.
  `exception.comment` is unchanged. Reading comments follows the record's visibility.
- My Work reads through the domain services, so it shows no record, assessment, approval,
  treatment, exception, evidence document or policy that the register, the approvals page or the
  record's page would not show to the same person. Approvals offered for decision use the same segregation-of-duties function as the
  decision itself.
- Evidence library (ADR-025): `evidence.view` for every internal role, `evidence.manage` (any
  document for the CISO, cyber risk manager and compliance manager; documents they uploaded or own
  for practitioners), `evidence.review` (CISO, cyber risk manager, compliance manager, risk
  assessor, control tester) and `evidence.export` (CISO, cyber risk manager, compliance manager,
  internal auditor). A document is visible to its uploader, its owner, or a person cleared for
  every version who can see a record it supports; otherwise it and its files are not found. Its
  page counts the linked records the reader cannot see without naming them, and evidence-level
  audit events hold record ids, not labels. Linking an existing document needs edit rights on the
  record, view access to the document, and a document classified at or above the record (refused,
  never raised). A review is never by the person who uploaded the version (service, CHECK and
  trigger) and is append-only for the runtime role. Review state on the document is written only
  by database triggers. A document relied on by a closed exception or a submitted assessment takes
  no new versions.
- Inventory (ADR-024): five `inventory.*` permissions. Every internal role reads assets and
  business processes within its clearance and scope (a named owner or creator always sees their
  own record); external roles do not. The CISO, cyber risk manager and platform administrator
  maintain the inventory; the risk analyst and business risk owner maintain records they own or
  created. Edits carry the record's `rowVersion`. Assets and processes are retired with a reason,
  never deleted: the runtime role has no DELETE on either table. Linking needs edit rights on the
  record that gains the link (`risk.edit` on an open risk, or `inventory.manage` on the process)
  and view access to the other record; a hidden record is not found and a retired one cannot be
  linked. Exception scope items may name only an asset the requester can see. Audit values of a
  link hold the other record's id, not its name. Related-record panels on an asset list visible
  risks, processes and exceptions and count the hidden ones.
- Inventory provenance is set by the server: none for screen entry, `csv-import` and
  `UNVERIFIED` for imports, `demo-seed` and `SIMULATED` only in a demonstration organization
  (service and database trigger). `AI_DRAFT` is refused for inventory records by the service.
- Asset CSV import needs `inventory.import` and `inventory.manage`; every row is checked against
  the importer's scope, owners must be active users of the organization, a source record id
  already imported is refused, and the file limits, file hash guard and all-or-nothing transaction
  are those of the risk import.
- Organization structure (`/admin/organization`): `config.manage` (System Administrator) with
  organization-wide access, because placing a business unit in a region widens or narrows what
  region-scoped users reach. Reason required, audited (`organization.*`), authority re-read after
  locking the organization row, no deletion. A scope change applies from the user's next request.
- User administration: only System Administrators; nobody can change their own roles or status;
  role and status changes need a reason and are audited; the administrator's authority is
  re-read under a lock inside the transaction. An administrator can still grant another person
  any role, including CISO; that is visible in audit history but not subject to a second approval.
- Exceptions (see [EXCEPTION_MANAGEMENT.md](EXCEPTION_MANAGEMENT.md)): eleven `exception.*`
  permissions with record scope. Exceptions are Confidential by default; a person below that
  clearance sees only exceptions they are a party to (requester, a named owner, assessor). An
  exception the person may not see is reported as not found, including through risk links and
  the API. The requester, submitter and assessor cannot decide any approval step, and one person
  decides at most one step per version (service and database). Decisions are bound to the
  version's SHA-256 and the record's row version, so an approver cannot approve content other
  than what they reviewed. Approvers can only shorten the period. Validity is derived from dates
  when read, so an expired exception is never shown as valid. Versions, decisions,
  authorization periods and acceptance records are append-only for the runtime role.
- Exception lifecycle (ADR-019): a renewal is a new version approved like the original and never
  extends the current authorization early or backdates a lapse; suspension and revocation make
  an exception invalid immediately (revocation is CISO-only and terminates periods without
  editing them); closure is validated by someone other than the closure requester, the
  requester and the owner (service and database); an emergency exception is approved by the
  CISO alone for at most 72 hours, cannot be renewed, and is revoked if its retrospective review
  is rejected; the approver cannot also review it. Renewal escalation adds the CISO from the
  third renewal. Period terminations and reviews are append-only for the runtime role.
- A risk's Exceptions tab shows how many linked exceptions the person cannot see (ADR-018). It
  reveals that they exist, not what they are, and only to someone who can see the risk. The
  reassessment banner on a risk counts flags from all linked exceptions on the same basis.
- Policy Library and workflow engine (ADR-026): `policy.view` for every internal role;
  `policy.manage` (any document for the CISO, cyber risk manager and compliance manager; documents
  they own or created for the security analyst, business risk owner and control owner);
  `policy.approve` (CISO, cyber risk manager, compliance manager, risk approver, executive);
  `policy.export` (CISO, cyber risk manager, compliance manager, internal auditor);
  `workflow.manage` (CISO, cyber risk manager, compliance manager) and `workflow.approve` (CISO).
  A policy is visible to its owner, its creator and anyone cleared for its classification; G1
  scope does not narrow policies. An approval decision is refused unless the decider holds a role
  the step names, is not the submitter, an author or the owner, has not decided another step of
  the run, and names the record version and hash the step was routed with (service, engine, CHECK
  `ApprovalDecision_segregation_of_duties`, a trigger and a unique index). Record versions and
  decisions are insert-only for the runtime role. A definition is activated only by a different
  person from its proposer (service and CHECK). An exception may name only a published policy
  version of its organization (service and trigger).
- Scheduler, notifications and delegation (ADR-027): `job.view` (CISO, cyber risk manager, system
  administrator) shows the Scheduled Jobs page; jobs cannot be started from the interface. The
  reminders job reads each person's work through the services with a read-only context for that
  person, so it sees only what they may see, and `recordAudit` and the approval engine refuse that
  context: a job cannot change a record or decide an approval. Notifications belong to their
  recipient only; another person's is reported as not found. They carry identifiers and dates,
  not record content, and the record page re-checks access when opened. A delegation lends the
  delegator's role for policy approvals only, never an exemption: the delegate must be able to
  approve policies, and neither person may be an excluded party of the run or have decided another
  of its steps (service, engine, CHECK `ApprovalDecision_delegation_segregation_of_duties`, a unique
  index on run and delegator, and the decision trigger, which also requires the delegation to be
  in force and to name the decider). A policy acknowledgement is recorded only by the person
  asked, once, while the request is open; outstanding names are shown only to people who manage
  the document.
- Dashboards and the metric registry (ADR-029) add no permission. Every figure is counted through
  its register's own query and visibility filter for the caller, after the domain's view
  permission (`dashboard.view` with `risk.view` scope for the executive dashboard,
  `exception.view` for the exception overview); a link from a figure opens that same register
  view, so a figure never counts a record the person could not list. Global filter values are
  validated (ids as length-limited strings, enumerations, ISO dates with from not after to) and only ever become register filters, which are validated again by the register's schema;
  the organization always comes from the session. The executive dashboard's hidden-by-access count
  is taken across the whole organization regardless of filters, so filtering cannot be used to
  make it disappear. The exception overview does not disclose a hidden count. Reading figures is
  not audited, as before.
- Global search (ADR-028) adds no permission. Each record type is searched only for people with
  its view permission and through its own visibility filter (the one its register uses), in the
  caller's organization only. Hidden records are never returned and never counted; candidates are
  read in pages until enough visible ones are found, so hidden matches cannot crowd out visible
  ones. Result rows hold only the identifier, title, classification and link the register shows.
- Enforced in domain services for pages, server actions and API alike. The proxy only checks
  that a session exists.

## Audit

- Every mutation and every export writes an `AuditEvent` in the same transaction: actor, action,
  record, previous and new values, rationale, correlation id, time.
- The actor is a person (`USER`) or a named service (`SYSTEM`, with a `serviceIdentity`; the
  scheduler is `scheduler`). A CHECK refuses a service event that names a person and a person's
  event that names a service. The scheduler writes one event per organization run, not one per
  notification; marking notifications read and changing preferences are audited per person.
- Append-only: triggers block update, delete and truncate, and the runtime role lacks those
  privileges.
- Not tamper-proof: the schema owner or a superuser can bypass the triggers. There is no hash
  chain and no export to external immutable storage.
- Read access (viewing a risk) is not audited. Searches are not audited, and the search text is
  sent in a POST body so it does not appear in URLs or access logs; the application does not log it.

## Input and output

- All input validated with Zod at the service boundary.
- Database access through Prisma; no string-built SQL in application code. Global search runs a
  parameterized raw query: the text-search query is built by the server from letters and digits
  only (no operators, quotes or backslashes reach `to_tsquery`) and bound as a parameter, and table
  and column names come from a fixed map in code.
- React escapes output; no use of raw HTML injection.
- CSV export prefixes cells that begin with `=`, `+`, `-`, `@`, tab or carriage return so
  spreadsheet applications do not evaluate them.

## Transport and browser

- Content Security Policy with a per-request nonce and `strict-dynamic`; `frame-ancestors 'none'`;
  `object-src 'none'`. Styles allow inline. In development, `unsafe-eval` and WebSocket
  connections are allowed for the dev server.
- `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`,
  `Cross-Origin-Opener-Policy`; HSTS in production builds.
- CSRF: server actions and next-auth use the framework's built-in protections. API routes that
  change data also refuse cross-site requests by `Sec-Fetch-Site` and `Origin` (unit and browser
  tested). No token scheme has been added.

## Files and evidence

- Uploads are inspected by content (magic bytes), the extension must match, the server picks the
  served media type, and macro Office files, HTML, SVG and executables are refused. Maximum 10
  MiB, enforced while the body is streamed.
- Stored files are append-only and addressed by a random key; a SHA-256 is recorded and verified
  on every download, and a mismatch is refused and audited.
- Downloads are attachments with `nosniff` and a sandboxing CSP, so a stored file cannot run in
  the application's origin.
- Optional ClamAV scanning (`CLAMAV_HOST`) fails closed. Without it files are marked NOT_SCANNED.
- Notes are rendered to React elements from a small Markdown subset; HTML is shown as text and
  only `https` links are linked.
- Every non-GET API route refuses cross-site requests (`Sec-Fetch-Site`, `Origin`) before
  authenticating. This is in addition to the framework's protections for server actions.
- Library downloads (`/api/v1/evidence/{id}/versions/{n}`) apply the library visibility rule;
  a document or version the caller cannot see, or a version that is not a file, is reported as
  not found. Uploading to a control or assessed control goes through the same record registry
  check as an exception, so the subject's own permission and classification apply.
- The Next.js proxy buffers request bodies and truncates them silently at its limit;
  `proxyClientMaxBodySize` is set above the upload limit and the route bounds the stream itself.
- Framework imports are sent to a server action as text. The service refuses files over 900 KB
  and 5,000 requirements, and parses CSV, JSON and OSCAL without evaluating anything. The server
  action body limit is 2 MB (`next.config.ts`) so that a file at the limit fits after JSON escaping;
  every other action's input is bounded far below that by its schema. An import must send the
  SHA-256 of the file that was checked, so a file changed after the check is refused.

## Secrets

- Read from environment only. `.env` is gitignored and written with owner-only permissions by
  the setup script, using randomly generated local credentials.
- No secrets in client code. Audit values and exports contain business data only.
- The Microsoft Graph client secret for email and Teams is read from the environment only. It is
  never stored, logged or put in a delivery record; a failed delivery records the HTTP status, not
  the response body.

## Database

- Separate migration and runtime roles.
- Governance rules enforced by constraints and triggers; see [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md).
- The application verifies those protections in the connected database and refuses to serve
  authenticated requests if any is missing or if its own role can modify audit history. It
  checks that the objects exist by name and are enabled, not that their definitions are
  unaltered, and it does not recheck after a first pass until the process restarts.

## Gaps

| Gap | Consequence |
|---|---|
| No upload quota or rate limit | a signed-in editor can fill the database with files up to 100 documents per exception |
| Stored files are not rescanned and may be unscanned | an infected file stored before a scanner was enabled stays available |
| No rate limiting or lockout | brute force and scraping are not throttled |
| No row-level security in the database | organization isolation depends on application queries |
| No audit of read access | cannot show who viewed a restricted risk |
| Search response time is not padded | a person might infer from timing that hidden records match a query (the search reads more candidates when matches are hidden); results and counts never disclose them |
| No audit hash chain or external log shipping | a database administrator could alter history |
| No session revocation list | a session lasts until expiry, though role and active checks apply on each request |
| No field-level encryption | relies on database and disk encryption, which are not configured here |
| Dependency scanning is limited, and there is no static security scanning | CI runs `npm audit`: critical advisories in production dependencies fail the build; high advisories are reported without failing. Three high advisories exist today in the Prisma toolchain (`effect` <= 3.22.0, GHSA-7589-6fvf-x4pw, through `@prisma/config` and `prisma`); **accepted for now by the product owner (3 December 2026)** pending a separate decision on a downgrade to Prisma 6; not assessed for reachability. No code scanning is configured |
| No structured application logging or alerting | limited detection |
| Entra ID path untested | may need adjustment on first real use |
| Deactivating a user does not reassign their risks | risks can be left with an owner who cannot act; shown to the administrator, not prevented |
| ESLint 9 is flagged as deprecated upstream | tooling upgrade pending |
| Exception document references are unverified text | a reference can name any location; it is shown as plain text, never as a link, and nothing is fetched or checked |
| Exception audit events hold justification and scope text | audit viewers (`audit.view`) see the content of exceptions above their clearance through event values, as with risk titles |
| Evidence links cannot be removed | a document linked by mistake stays linked; its role says what it was linked for and the link event records who linked it |
| Raising a record's classification after linking is not re-checked | a document linked when the record was Internal stays linked if the record later becomes Confidential; the floor applies only when linking |
| Evidence titles are visible to audit viewers | evidence-level events carry the EVD number as label and catalog values, as with risk titles; they never carry another record's label |
| Unreferenced files are not reported | an upload whose link failed leaves a stored file with no document; it is unreachable through the application, but nothing lists such files yet |
| Inventory audit events hold names and descriptions | audit viewers (`audit.view`) see the names of assets and processes above their clearance through event values, as with risk titles; link events hold only ids |
| Asset history does not show links made from a risk | a link is audited on the risk; the asset's Relationships tab shows current links, and the risk's history holds the link event |
| Inventory data is self-declared | crown-jewel flags, data classification and recovery objectives are what an editor states; imported rows are marked unverified and nothing is checked against a source system |
| Demo exceptions carry backdated business dates | demo only; audit events record the real seed time; the demo banner labels the organization |
| Closure evidence is an unverified reference | the validator is independent and must write what they checked, but the platform cannot confirm the remediation |
| The emergency path concentrates approval in the CISO | limited to 72 hours, never renewed, audited, and followed by a retrospective review by a different person; a CISO who is also the requester cannot use it (segregation of duties) |
| Policy audit events hold changed field values | audit viewers (`audit.view`) see a restricted policy's changed fields through event values, as with risk titles; the policy text itself is recorded only as its length |
| Workflow definition hashes are not recomputed by the database | the service writes the SHA-256 of the canonical JSON; the database checks its format only, so the migration role could store a definition whose hash does not match |
| Statement of Applicability audit events hold entry values | audit viewers (`audit.view`) see the justifications, descriptions and owner ids entered on entries and the ids of linked risks and evidence; requirement titles and text from a framework catalog are never written to audit values |
| A statement export differs between readers | linked risks and evidence the reader cannot see are counted rather than named, so two readers may hold different files for the same version; each export is audited with the version and content hash |
| Template authors are read from the audit history | the approver exclusion covers the creator and everyone with an audited content edit of the version; a change made outside the application, by the migration role, would not be counted |
| Assessment authors are read from the audit history | the approver exclusion covers the lead assessor, active assignees and everyone with an audited answer or evidence provision; a change made outside the application, by the migration role, would not be counted |
| Proposed findings reveal answers | a proposed finding's citation quotes the answer that matched the rule; the finding takes the assessment's classification and scope, so it is seen by the people who may see findings of that classification and scope, who may not all be named on the assessment |
| Triage exclusions are read from the audit history | the submitter, authors and owner are excluded from triage as listed at evaluation time; an answer changed outside the application, by the migration role, would not be counted |
| Assessment answers are not encrypted separately | answers and notes are stored like other record text and protected by the record's classification and party rules; there is no field-level encryption |
| Starter templates are reviewed only by the adopting organization | the 18 starters are original writing labelled "Starter template, review before use" until published; the platform does not claim they meet any standard |
| Reminders depend on an external schedule | if `npm run jobs:run` is not scheduled or fails, nobody is reminded of approvals, expiries or reviews; My Work and the derived states stay correct, and the Scheduled Jobs page shows when it last ran |
| Control test independence is checked against the current operator | a control whose operator changes after a test was recorded keeps that test; the reviewer check uses the operator at review time, and the result records tester and reviewer |
| Test working papers are an unverified reference | the reviewer must write what they checked, but the platform cannot confirm the papers exist; evidence library items are not attached to tests yet |
| Control test audit events hold test text | audit viewers (`audit.view`) see procedures and results through event values, as with risk titles |
| Email and Teams adapters are untested against Microsoft Graph | they are off by default; turning one on sends notification titles and links (identifiers and dates) to Microsoft 365, which needs the owner's approval (plan decision M10) |
| Notification titles name record identifiers | an identifier stays in a person's inbox after they lose access to the record; it reveals that the record exists, not its content, and the link re-checks access |
| A delegation is not revoked when either person loses the role or is deactivated | the decision trigger and the engine still require the delegator to hold an eligible role and the decider to be active at the time of the decision, so it cannot be used, but it stays listed as in force until it ends or is revoked |
| A licence attestation cannot be verified | an importer can attest to a licence the organization does not hold; the attestation, the importer and the file hash are recorded and audited, and the licensed-name guard only catches known publications |
| Mapping audit events hold the rationale | audit viewers (`audit.view`) see each mapping's coverage and rationale through event values; events name requirements by identifier only, never by a licensed title |
| Finding and remediation audit events hold field values | audit viewers (`audit.view`) see a restricted finding's title, description and analysis through event values, as with risk titles |
| A finding's severity is the recorder's statement | it is not checked against any source; it is labelled as not a risk rating and feeds no score |
| Completion evidence on a remediation action is an unverified reference | the validator is independent and writes what they checked, but the platform cannot confirm the work |
| The 2 MB server action body limit applies to every action | an authenticated caller can send up to 2 MB to any action before its schema rejects it; there is no per-action limit |
| A rejected renewal leaves its edits in the working copy | the authorized content is kept in the approved version and the detail page says the working copy differs; decisions and acceptance records always reference the version |

Report a suspected vulnerability to the repository owner. Do not put details in a public issue.
