# Administrator Guide

Phase 1 has very little administration built into the application. Most administrative tasks
are done with commands or directly in the database. This guide says which.

## Setup and operation

See the [README](../README.md) for local setup and [DEPLOYMENT.md](DEPLOYMENT.md) for what a
production deployment needs.

## Authentication

- Entra ID is enabled by setting `ENTRA_TENANT_ID`, `ENTRA_CLIENT_ID` and `ENTRA_CLIENT_SECRET`.
- A person can sign in only if a `User` row with their email already exists and is active. Their
  Entra object id is stored at first sign-in and must match afterwards.
- Development sign-in is controlled by `AUTH_DEV_LOGIN` and is refused in production.

## Users and roles

**Creating an organization.** A real organization and its first System Administrator are
created from the command line, in one transaction:

```bash
npm run org:bootstrap -- --name "Example Corp" --slug example-corp \
  --admin-name "Jane Doe" --admin-email jane.doe@example.com            # preview
npm run org:bootstrap -- ... --confirm                                   # create
```

The command prints which database it is connected to and creates nothing without `--confirm`.
It creates no password; the administrator signs in through Entra ID with that email address.

**Users and Permissions** (System Administrator only) is where everyone else is managed:

- Add a user with a name, email address and at least one role.
- Change roles, or deactivate and reactivate an account. Each needs a written reason, and is
  recorded in audit history with the previous and new values.
- Set a person's **access scope**: the business units, legal entities and regions their roles reach. Nothing selected means organization-wide. The change needs a reason and takes effect on their next request. See "Access scope" below.
- You cannot change your own roles, scope or status. A second administrator has to, so nobody can give
  themselves approval authority. A sole administrator should add a second one early.
- Users are never deleted, so that history stays attributable.
- The list shows how many open risks each person owns. Reassign those before deactivating
  someone; the page warns you, but does not stop you.

Changes take effect on the person's next request. Editing a user's name, title or email address
is not available yet.

Roles and what they grant are defined in `src/server/authz/permissions.ts` and summarized here. Every internal role can read the Evidence Library within its clearance; CISO's evidence rights match the Cyber Risk Manager's, and the risk analyst, business risk owner, control owner, treatment owner, risk assessor and control tester catalog documents they uploaded or own:

| Role | Summary |
|---|---|
| System Administrator | configuration, users, integrations, audit, export; cannot assess or approve |
| CISO | everything on risks including approval and import; required approver for Critical or outside tolerance; the only role that closes a risk; proposes and approves methodology and appetite changes |
| Cyber Risk Manager | create, import from CSV, edit, assign owner, assess, review, escalate, close, reopen, export, manage controls, audit; proposes methodology and appetite changes (cannot approve them); manages, reviews and exports evidence |
| Security Analyst | create; edit and assess risks they are party to; export |
| Business Risk Owner | create; edit, assess, accept and escalate risks they are party to; export |
| Risk Assessor | create, assess, export; reviews evidence |
| Risk Approver | review, approve, export, audit |
| Control Owner | manage controls |
| Internal Auditor, Compliance Manager | view, export, audit; export the evidence library. The Compliance Manager also manages and reviews evidence |
| Executive | view, export |
| Treatment Owner, Legal Reviewer, Finance Reviewer, Board Viewer, Read-only User | view |
| Control Tester | view, up to Confidential; reviews evidence and catalogs documents they uploaded or own. Control testing arrives in a later phase |
| Privacy Officer | view, up to Confidential. Their own functions arrive in later phases |
| Vendor Manager, Procurement | view, up to Internal. Their own functions arrive in later phases |
| External Auditor, Vendor Respondent | nothing. They read no internal record; their limited surfaces arrive in later phases |

Findings and remediation (ADR-032): every internal role can read findings and remediation
actions within its clearance and scope. The CISO, Cyber Risk Manager and Compliance Manager record,
edit, link, close and export findings and add, manage and validate remediation actions; Security
Analysts and Risk Assessors record findings and change the ones they own or recorded; the Internal
Auditor exports. An action's owner can start it and report it complete, whatever their role.
Control Testers and auditors cannot record findings by hand.

Control testing (ADR-033): `control.planTests` (CISO, Cyber Risk Manager, Compliance Manager,
Internal Auditor) sets test plans; `control.test` (the same and the Control Tester) records and
submits tests; `control.reviewTest` (CISO, Cyber Risk Manager, Compliance Manager, Internal
Auditor) reviews them and so creates deficiency findings; `control.classifyDeficiency` (CISO,
Internal Auditor) finalizes a deficiency's classification. Nobody tests or reviews a control they
operate, and nobody reviews their own test or finalizes a deficiency they found. See
[CONTROL_TESTING.md](CONTROL_TESTING.md).

Statement of Applicability (ADR-034): every role that can read the Framework Library holds
`soa.view`; `soa.prepare` (CISO, Cyber Risk Manager, Compliance Manager) creates and edits
statements and submits them; `soa.approve` (CISO, Compliance Manager) decides approval steps, by
default the CISO alone; `soa.export` (CISO, Cyber Risk Manager, Compliance Manager, Internal
Auditor) downloads and prints versions. Nobody approves a statement they submitted or edited since
it was last published. Attesting an ISO licence on a statement also needs `framework.import`. See
[STATEMENT_OF_APPLICABILITY.md](STATEMENT_OF_APPLICABILITY.md).

Assessment templates (ADR-035): every internal role holds `template.view` and can read templates,
their versions and the preview; `template.manage` (CISO, Cyber Risk Manager, Compliance Manager)
creates, clones, builds, submits and archives templates and keeps the question library;
`template.approve` (CISO, Cyber Risk Manager) decides publication steps. Nobody approves a version
they submitted or edited. Seeing or changing a question's control mappings also needs
`control.view`. See [ASSESSMENT_TEMPLATES.md](ASSESSMENT_TEMPLATES.md).

Assessments (ADR-036): every role that holds `risk.view` holds `assessment.view`, and then sees
the assessments its clearance and scope allow, plus those it is named on. `assessment.manage`
sets assessments up, assigns, launches, closes, cancels and reassesses them: any assessment for
the CISO, Cyber Risk Manager and Compliance Manager, only those they are named on for the Risk
Assessor. `assessment.respond` is always limited to the questions assigned to the person (or, for
the lead assessor, the unassigned ones); it is held by the roles that answer questionnaires,
including the Legal and Finance Reviewers. `assessment.approve` (CISO, Cyber Risk Manager,
Compliance Manager, Risk Approver) decides review and approval steps; nobody decides an
assessment they submitted, answered or own. `assessment.export` (CISO, Cyber Risk Manager,
Compliance Manager, Internal Auditor) exports the register. The default review and approval
definition (a cyber risk manager or compliance manager reviews; a risk approver or the CISO
approves, the CISO alone when a crown jewel is in scope) can be changed on
`/admin/workflows` like the others. See [ASSESSMENTS.md](ASSESSMENTS.md).

Assessment findings (ADR-037): `finding.triage` (CISO, Cyber Risk Manager, Compliance Manager)
accepts, merges or dismisses the findings an assessment's finding rules propose. Nobody triages a
finding of an assessment they submitted, answered or own; the people excluded are fixed on the
finding when it is proposed. Accepting needs a named owner; nothing defaults to the CISO. See
[ASSESSMENT_FINDINGS.md](ASSESSMENT_FINDINGS.md).

In the interface System Administrator is shown as "Platform administrator" and Security Analyst as "Risk analyst". The role keys, and so audit history, are unchanged.

### Access scope

By default a person is organization-wide: their roles reach every risk and exception their clearance allows. An
administrator can instead limit a person to chosen business units, legal entities and regions on the user's page.

- A legal entity or region also covers the business units under it. A record is inside the scope when its own
  business unit, legal entity or region matches. A record that names none of the three is outside every scope.
- Scope narrows; it never widens. Roles and clearance still apply inside the scope.
- A person always keeps access to records they are named on (owner, sponsor, risk manager, assessor, creator;
  for exceptions the requester, named owners and assessor), even outside the scope.
- Lists, counts, the dashboard and CSV exports all follow the scope. The dashboard says how many risks are excluded.
- A limited person cannot create a risk or exception outside their scope, or move one outside it.
- The organization-wide audit history and position snapshots are not available to a limited person, because they
  cannot be filtered per record. A risk's own activity tab is.
- Limit people who work in one area. The CISO, Cyber Risk Manager and Internal Auditor are normally left organization-wide.
- Every change is audited as `user.scope_changed` with the previous and new scope and your reason. Nobody can set
  their own scope.
- Business units, legal entities and regions are maintained under **Administration → Organization Structure**
  (below). Moving a business unit into a legal entity or region changes who reaches its records.

### Organization structure

**Administration → Organization Structure** (`/admin/organization`) needs `config.manage` (System Administrator)
and organization-wide access; a limited administrator is refused, because a structure change alters what
scoped people reach.

- Add a legal entity, region or business unit; rename one; set or clear a business unit's legal entity and region.
- Every change needs a reason and is audited (`organization.*_created`, `organization.*_updated`) with the
  previous and new values. Names are unique ignoring capitals; an unchanged entry is refused.
- Entries cannot be deleted: risks, exceptions, assets, processes and scope assignments refer to them.
- People limited to a region or legal entity reach a business unit moved under it from their next request.

Exceptions (see [EXCEPTION_MANAGEMENT.md](EXCEPTION_MANAGEMENT.md)): every role can view
exceptions within its clearance. CISO and Cyber Risk Manager create, edit, assess and give
security concurrence; the CISO also accepts. Risk Approver accepts (tier approval). Business
Risk Owner creates, edits and assesses their own, and accepts as the named risk owner. Security
Analyst creates and edits and assesses their own. Risk Assessor creates, assesses any and edits
their own. Control Owner and Treatment Owner create and edit their own. Export follows risk
export. System Administrator can view and export exceptions, nothing more.

Clearance: CISO, Cyber Risk Manager, Risk Approver, Internal Auditor and Legal Reviewer can see
Restricted risks. Board Viewer and Read-only User see Public and Internal only. Others see up to
Confidential. Named parties always see their own risks.

Some permissions in the table (`risk.accept`, `risk.close`, `risk.escalate`, `risk.reopen`,
`integration.manage`) are defined for later features and have no
screens yet. `config.manage` is used by Organization Structure.

Inventory (see [INVENTORY.md](INVENTORY.md)): every internal role can view assets and business
processes within its clearance and scope. The CISO, Cyber Risk Manager and System Administrator
create, edit, retire, import and export them; Security Analyst and Business Risk Owner edit
those they own or created. Internal Auditor and Compliance Manager can also export.

## Methodology and appetite

A new organization receives the default 5×5 methodology (version 1), an enterprise-wide appetite
statement (appetite 9, tolerance 14) and a default category list from
`src/server/bootstrap/organization.ts`. The **Risk Methodology** page displays them.

They change through proposals on the same page:

1. A Cyber Risk Manager or the CISO proposes a change. A scoring change edits level labels and
   definitions and the three rating thresholds; the five levels and the top score stay fixed. An
   appetite change sets the statement, appetite and tolerance for the enterprise or one category.
2. For an appetite change, **Preview impact (simulated)** shows which scored, open risks the
   proposer can see would move to a different appetite status. It changes nothing.
3. A different person, the CISO, approves or rejects with a rationale of at least 20 characters.
   The proposer cannot decide their own change.
4. On approval the change takes effect for new assessments, and the one it replaces is kept as
   superseded. Approved assessments keep what they were scored with.

Only one change per scope can await a decision. A proposer cannot withdraw a change; another
approver rejects it. Rationales are recorded in the audit history.

## Approval workflows

A new organization receives the default policy approval definition (version 1) from
`src/server/bootstrap/organization.ts`; existing organizations received it from the
`20261209000100_workflow_engine` migration. **Administration → Workflow Definitions**
(`/admin/workflows`) shows the definition in force for each record type, any pending proposal
and the history, with the SHA-256 of each version and how many approval runs used it.

1. The CISO, a Cyber Risk Manager or a Compliance Manager (`workflow.manage`) proposes a new
   version: the definition as JSON and a change summary. The page validates it and lists every
   problem (unknown facts or roles, a role that may not approve policies, duplicate keys, no step
   without a condition, the submitter not excluded).
2. The CISO (`workflow.approve`), who did not propose it, approves or rejects it with a rationale.
3. On approval the proposal is in force for new submissions; the previous version is superseded.
   Runs already in progress keep the version they were routed with.

Only one proposal per record type can await a decision. The definition format and the default are
described in [POLICY_LIBRARY.md](POLICY_LIBRARY.md).

Control mappings (G10) are a second record type, `CONTROL_MAPPING`, with their own definition:
one review by a Compliance Manager, Cyber Risk Manager or the CISO who did not write or submit the
mapping and does not own the control. Existing organizations received it from the
`20261213000100_frameworks` migration and new ones from bootstrap. It is changed the same way; a
proposal may route only to roles holding `framework.approveMapping`. See
[FRAMEWORK_LIBRARY.md](FRAMEWORK_LIBRARY.md).

Statements of Applicability (G13) are a third record type, `STATEMENT_OF_APPLICABILITY`: one step
approved by the CISO, excluding the submitter and everyone who edited the statement since it was
last published. Existing organizations received it from the
`20261216000100_statement_of_applicability` migration and new ones from bootstrap. A proposal may
route only to roles holding `soa.approve` (CISO, Compliance Manager).

Assessment template versions (G14) are a fourth record type, `TEMPLATE_VERSION`: one step
approved by a CISO or cyber risk manager, excluding the submitter and everyone who edited the
version. Existing organizations received it from the `20261217000100_assessment_templates`
migration and new ones from bootstrap. A proposal may route only to roles holding
`template.approve` (CISO, Cyber Risk Manager).

## Framework catalogs

The public catalogs offered on **Framework Library** (NIST CSF 2.0, NIST SP 800-53 Rev. 5, GDPR,
HIPAA Security Rule, SEC cybersecurity disclosure) are files in
`src/server/domains/framework/catalogs/`, built by a developer with
`npx tsx scripts/build-framework-catalogs.ts`, which downloads from NIST, the eCFR and the EU
Publications Office and records each source's address, retrieval date and SHA-256. Rebuilding
changes the shipped files; organizations that already added a catalog keep the version they
activated, and a new release is added as a new version and activated by a second person. Do not
add licensed catalogs (ISO/IEC, SIG, CAIQ and others) to that folder: customers import them under
their own licence.

The one exception is `iso-iec-27001-2022.json`, the ISO/IEC 27001:2022 Annex A **identifiers
only** (themes A.5 to A.8 and their 93 control numbers, no titles or text), offered on the same
page so organizations can build a Statement of Applicability. The loader refuses that file if any
row carries a title, text or other content. Add it with **Add** and have a second person activate
it; organizations holding an ISO licence import their own catalog with text instead.

## Scheduled jobs and notifications

Reminders are created by `npm run jobs:run`, which runs the scheduled jobs once and exits. The
application has no timer of its own: schedule the command with cron, a systemd timer, Windows Task
Scheduler or a container job, from the application directory with the same environment as the
server (it uses `DATABASE_URL`, the runtime role). Every 15 minutes is a reasonable interval; for
example, in a crontab:

```
*/15 * * * * cd /opt/cyber-risk && npm run jobs:run >> /var/log/cyber-risk/jobs.log 2>&1
```

| Option | Effect |
|---|---|
| `--job reminders` | Run one job (only `reminders` exists) |
| `--org <slug>` | Run for one organization; repeat for more |

Exit code 0 means every organization's run succeeded, 1 that at least one failed (the reason is in
the output and on the Scheduled Jobs page), 2 that the command could not run (for example a missing
database protection). Running it more often, or twice at once, is safe: runs wait for each other
and a repeated run creates no duplicate notifications. A run interrupted by a crash is recorded as
failed by the next run.

**Administration → Scheduled Jobs** (`/admin/jobs`, `job.view`: CISO, Cyber Risk Manager, System
Administrator) shows each job and the organization's recent runs with their outcome and counts.
Jobs cannot be started from the page. The audit history records each run as the system actor
`System (scheduler)`; filter the audit history by Actor to see them.

The job never approves, expires or changes a record. If it does not run, nobody is reminded, but
My Work, expiry and overdue states are still correct, because they are worked out from dates when
shown.

**Email and Teams** are off. They are turned on per channel with `NOTIFY_EMAIL_ENABLED=true` or
`NOTIFY_TEAMS_ENABLED=true` and every setting the channel needs (names in `.env.example`: an
Entra application with the Graph `Mail.Send` or `TeamsActivity.Send` application permission, its
tenant, client id and secret, the sending mailbox or Teams app id, and `APP_BASE_URL` for links).
Turning a channel on sends notification titles and links off the machine and needs the owner's
approval. The adapters have not been tested against a live tenant. Details:
[MY_WORK_AND_NOTIFICATIONS.md](MY_WORK_AND_NOTIFICATIONS.md).

## Demo data

| Task | Command |
|---|---|
| Load | `npm run db:seed` (refuses in production, or if the demo organization exists) |
| Preview removal | `npm run db:remove-demo` |
| Remove | `npm run db:remove-demo -- --confirm` |

The seed creates 54 risks, 26 exceptions, 10 assets and 4 business processes marked as
simulated, 5 fictional control evidence documents (3 reviewed, 1 expired, 1 also supporting an exception), and 4 fictional policy documents (2 in force, 1 waiting for the CISO's approval, 1 draft), an
acknowledgement campaign asking everyone to acknowledge the policy in force, a planned
(not yet active) delegation of the risk approver's policy approvals to the CISO, and the five
shipped framework catalogs with applicability recorded, seven control mappings (five approved,
one in review, one draft) and a scheduled SEC disclosure deadline, three findings (one with two
dependent actions in progress, a control deficiency whose action is validated and which is closed,
one open) and a remediation plan action on an active exception, and fictional control testing:
three test plans (one overdue), three tests by the IT controls tester Noor Haddad (one passing and
reviewed, one failing and reviewed, which recorded a control deficiency with its remediation
action and a proposed classification, and one awaiting review), and a fictional Statement of
Applicability on the shipped ISO/IEC 27001:2022 identifiers (all 93 entries decided, one
organization control added, two risks linked, version 1 approved by the CISO, and one later draft
change), and fictional assessment templates: the Enterprise cybersecurity starter with two
questions mapped to controls, published as version 1 after approval by the CISO, the Ransomware
readiness starter as a draft, and two question library items, and two fictional assessments on
that template: an approved enterprise assessment, whose incident response answer made the
template's finding rule propose one finding awaiting triage, and an APAC one in progress. The seed creates no
notifications; run `npm run jobs:run` after seeding to create them. Demo exceptions are created through the services
with an earlier date passed as "now", so their submitted, approved, effective and expiry dates
can be in the past; their audit events carry the real seed time.

Removal deletes only organizations flagged `isDemo = true`, in one transaction, using the
migration role. It deletes notifications with their deliveries, preferences, job runs and policy
acknowledgement campaigns first; Statement of Applicability publications, entry evidence and risk
links and entries before evidence links, and statements before framework applicability; template content (control mappings, finding and scoring rules, conditions, questions, sections, with their content triggers suspended inside the transaction) and library questions before evidence links, and template versions and templates together with the record versions; control test results and deficiency details after the approval
requests, and tests and test plans before treatment due-date changes; remediation dependencies, due-date changes and actions, then
finding links and findings, after the approval requests; then evidence reviews and links, and clears assessed controls' library evidence, before the evidence itself; obligation deadlines and details; approval decisions, steps, runs and delegations, then policy applicability, control links, versions with their record versions together with control mappings (they reference each other's record versions), framework applicability, successions, requirements, versions and frameworks, policy documents and workflow definitions, after the exceptions that may name a policy version; exception records and inventory records before risks, controls and users, and access
scope assignments before role assignments; to remove
exception versions it first clears each exception's version references and sets its status to
Withdrawn, which the database requires once those references are gone. Because audit events are protected by a trigger, the script disables that
trigger for the duration of the transaction and re-enables it before committing. Run it only
when no one else is using the database.

## Audit history

Viewable in the application by roles with `audit.view`. It cannot be changed through the
application or by the runtime database role. A database superuser or the schema owner can still
alter it; restrict and monitor those credentials. There is no archival or retention process yet.

## Backups

None are configured. Use standard PostgreSQL backup for the `cyber_risk` database.

## Troubleshooting

| Symptom | Likely cause |
|---|---|
| "Authentication is misconfigured" at sign-in | no provider is available, the secret is missing, or development sign-in is enabled in production |
| Sign-in page shows no personas | no demo organization is loaded, or `AUTH_DEV_LOGIN` is not `true` |
| npm or npx fails with a certificate error | set `NODE_USE_SYSTEM_CA=1` |
| Browser tests cannot launch a browser | set `PLAYWRIGHT_CHANNEL=chrome` or `msedge` |
| Every page fails and the health check returns 503 | the database is missing a governance protection, or the application is connected as a role that can modify audit history; the server log entry `db.protections_missing` lists what is wrong |
| Seed refuses to run | the demo organization already exists; remove it first |
| Nobody receives reminders | `npm run jobs:run` is not scheduled, or its runs fail; see Administration → Scheduled Jobs |

## Exception policy and categories

Every organization has 19 default exception categories (4 with subcategories) and exception
policy v1 (`exception-default-v1`): maximum periods of 365, 180, 90 and 30 days for Low,
Moderate, High and Critical current residual; security concurrence by a Cyber Risk Manager or
the CISO; tier approvers Risk Approver or CISO for High and CISO for Critical or outside
tolerance; a five-day target per approval step; a 30-day expiring window. New organizations get
them from `npm run org:bootstrap`; the `exception_core` migration backfilled existing ones.
There is no screen to change the policy or the categories yet; a change needs a migration that
inserts a new policy version, and existing exceptions keep the version that governed them.
