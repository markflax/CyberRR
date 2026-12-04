# Product Backlog

In dependency order within each group. Sizes are rough: S (a day or less), M (a few days),
L (a week or more). Nothing here has been started unless noted.

## Next: complete Phase 1

| # | Item | Size | Notes |
|---|---|---|---|
| 1 | Done: user and role administration; organization structure administration (legal entities, regions, business units; platform phase G3, ADR-024) | | follow-ups: retire or merge a legal entity, region or business unit (records and scope assignments refer to them); edit name, title and email; reassign risks when deactivating an owner; "owner inactive" dashboard metric; optional second approval for granting CISO or Risk Approver |
| 2 | Done: organization bootstrap command | | |
| 3 | Done: treatment progress | | follow-ups: add a treatment outside an assessment; edit action and owner; prompt for reassessment after validation; let a treatment owner below the risk's clearance see their own treatment |
| 4 | Done: close and reopen a risk | | follow-up: optional second approval for closure |
| 5 | Done (CSV): risk import; asset import (platform phase G3) | | follow-ups: business process import; update existing assets by source record id instead of refusing a repeat; Excel and JSON; update existing risks by risk number; column mapping screen; larger files as background jobs |
| 6 | Done: methodology and appetite change by proposal | | follow-ups: withdraw a pending proposal by its proposer; structured appetite statements linked to thresholds; approval tiers by impact; paged appetite preview for large registers |
| 7 | Done (on demand): point-in-time snapshots | | follow-ups: scheduled capture (a job runner exists since G6, ADR-027; the capture job is not built); trends across many snapshots; show change since the last snapshot on the dashboard; snapshot API endpoints; export a comparison; restrict snapshot rows by classification so a lower-cleared role can view them |
| 8 | Done (personal): saved views and My Work (renamed in G6, with notifications, delegations, acknowledgements and deadlines); saved views per register with columns, including the exception register (platform phase G2, ADR-023) | | follow-ups: views on the exception preset lists; shared or team views with their own permission; rename a view; a default view; saved views and workspace data through the API; workspace counts in the navigation; link the workspace lists to pre-filtered register views; notifications when work arrives (Phase 2) |
| 9 | Excel export; printable risk report | S | same authorization and audit as CSV |
| 10 | Done: command palette with global search (platform phase G7, ADR-028). Remaining: additional register layouts | S | follow-ups: palette actions (create a record), a "show all" link to registers filtered by the same words, stemming or a language configuration per organization, searching policy text and attachments |

## Hardening (can run alongside)

| # | Item | Size |
|---|---|---|
| 11 | Done (platform phase G0): CI with lint, typecheck, unit and integration tests, production build, browser tests and dependency audit. Follow-ups: pin actions by commit SHA; code scanning; resolve the Prisma toolchain advisories | S |
| 12 | Rate limiting on sign-in, API and export | S |
| 13 | Test Entra ID against a real tenant; map directory groups to roles | M |
| 14 | Database row-level security as a second layer for organization isolation | M |
| 15 | Freeze approved assessments with a database trigger | S |
| 16 | Audit of read access to Restricted risks | S |
| 17 | Audit hash chain or shipping to external immutable storage | M |
| 18 | Accessibility audit with an automated checker and a screen reader | M |
| 19 | Performance test with 10,000 risks; add indexes as needed | M |
| 20 | Run browser tests against a production build | S |
| 21 | Investigate the `pg` concurrent-query warning; upgrade ESLint | S |
| 22 | Container image, deployment definition, backup and restore procedure | L |
| 23 | Verify research citations against primary sources | M |

## Phase 2: governance depth

| Item | Size |
|---|---|
| Formal risk acceptance: approver by level, conditions, expiry, renewal, expiring-acceptance metric | L |
| Exceptions: Phases 1 and 2 done (request, assessment, separated approval, validity, acceptance records, register, risk links; renewal, suspension, revocation, closure validation, emergency path, non-waivable requirements, periodic reviews, reassessment flags; see [EXCEPTION_MANAGEMENT.md](EXCEPTION_MANAGEMENT.md)). Remaining, in order. **Superseded by the platform plan:** E4 to E9 are folded into the phases named below (see [GRC_PLATFORM_PLAN.md](GRC_PLATFORM_PLAN.md) section 6.1). | |
| — E2 remainder: the Draft risk from an exception is done in platform phase G11 (ADR-032). Remaining: a separate renewal draft so a rejected renewal leaves the working copy untouched | S |
| — E3 evidence: done in Phase 3 (versions, upload with type and size checks, hashing, optional malware scanning, append-only comments). Remaining: object storage backend, retention enforcement, comment-correction control | S |
| — E4 compensating control testing history and remediation plans with tasks: done in platform phases G11 (remediation plans, ADR-032) and G12 (control testing, ADR-033) | L |
| — G11 findings and remediation follow-ups: findings and remediation actions as record registry types (global search, comments, related records); a Dismissed status for findings recorded by hand if a customer needs one apart from closing (generated findings have it since G16); remediation due-date and target-date reminders through the G6 job; adding actions by finding owners who are not remediation managers; remediation of risks, vendors and audit requests as their phases arrive; a database trigger for the exception Proposed risk link; remediation status as a global filter | M |
| — G12 control testing follow-ups: reminders for due and overdue tests, reviews and unclassified deficiencies through the G6 job; attaching evidence library items to a test; control tests and deficiencies as record registry types (global search, comments, related records); a configurable roll-up rule; plans for continuous and event-driven controls; correcting a reviewed test; adding mappings approved after a deficiency to it; checking older assessment drafts | M |
| — G13 Statement of Applicability follow-ups: carrying decisions forward to a statement for a new framework version, with superseded requirements flagged; statements for other frameworks and several scopes per version; review-date reminders through the G6 job; saved views, filters, a register export and an identifier prefix for statements; statements as record registry types (global search, comments, related records); control test results per entry; statement links on the evidence document page; server-generated PDF | M |
| — G14 assessment template follow-ups: conditions on whole sections; guidance per role; import and export of templates (a documented JSON format with the same validation); translation; saved views, filters, register export, comments and global search for templates; drag and drop as an enhancement over the Up and Down buttons; library usage reports; third-party (G23) and threat scenario (G35) starters | M |
| — G15 assessment follow-ups: several owners and assignment to a role or group; comments on a single answer; showing other people's saves without a reload; import and export of answers; an answers export; carrying selected answers into a reassessment; reassessment started automatically from the reassessment date (with G18 schedules); notifications by email and Teams once approved | M |
| — G16 assessment findings follow-ups: rules on the overall assessment score (a score operand in the condition grammar, versioned with the template content format); re-evaluating open assessments when a template version's rules are corrected; suggested duplicates when merging; creating an exception from an accepted finding; vendor risks from findings (G21); saved views and an assessment filter field on Assessment Findings; triage reminders through the G6 job; triage by a named reviewer group | M |
| — E5 business-unit and regional scoping of exception access (D5): done in platform phase G1 for risks and exceptions (ADR-022); every new module applies it as it is built | M |
| — E6 exception overview dashboard and charts: done in platform phase G8 (ADR-029). Remaining: snapshots and as-of validity, reports, printable exception report: platform phases G27 and G32; exception deadlines and approvals in My Work: done in G6. Saved views for the exception register: done in G2 (ADR-023) | L |
| — G8 metric registry follow-ups: a hidden-by-access count on the exception overview (the same disclosure as the executive dashboard, for every dashboard in G28); several values per global filter; control domain, framework, vendor tier, assessment type and remediation status filters as their modules arrive; exception figures in position snapshots; caching or one grouped query per chart for large registers; a working-day turnaround; registering metrics for the inventory, evidence and policy registers | M |
| — G9 control library follow-ups: classification or scope on controls if a customer needs restricted controls; "select all matching" and bulk operator or business owner reassignment; archiving a control; linking policies from the control page; applicability suggested from linked risks and assets; compensating controls in the exception controls step; the control domain global filter and control metrics once controls have registered figures | M |
| — G10 framework library follow-ups: frameworks, requirements and mappings as record registry types (global search, comments, related records); assisted re-mapping to a successor version (proposed, never automatic, approved again); succession against a pending version; OSCAL XML and profiles (800-53B baselines); a streamed import above 900 KB; obligations and deadlines in the CSV import; obligation deadlines in reminders and My Work; delegation for mapping approvals; applicability per business unit or legal entity; a framework domain global filter and framework metrics; totals and paging on the mapping register and obligations list; notifying mappers when a version they mapped is superseded | L |
| — G2 shared record kit follow-ups: a correction control for comments in the interface (the service and database support corrections); register more record types as their modules are built; bulk actions on other registers (the control register has owner reassignment since G9); column reordering; a column choice for the CSV export | M |
| — G3 inventory follow-ups: business process CSV import; asset and process history showing links made from a risk; demo exception scope items pointing at assets; require an inventory asset for selected exception scope kinds; asset and process detail on the risk register as a filter; criticality and data classification as inputs to impact scoring (needs an ADR under the risk methodology rules); asset and process API endpoints; CMDB sync is G40 | M |
| — G4 evidence library follow-ups: an administrator report of stored files no document uses (removing them would be a migration-role procedure and needs Mark's approval, because files are append-only); removing a link with its own audit and rules; re-checking linked documents when a record's classification is raised; removing the link left when an assessed control's library evidence is replaced or cleared; library evidence in the exception compensating controls; versions added from the library audited on each linked record; bulk review; demo assessments pointing at library evidence | M |
| — G5 policy library and workflow follow-ups: retiring a policy document; comparison between policy versions; named individual approvers and numeric thresholds in workflow definitions when a record type needs them; moving risk assessment and exception approval onto the engine; a visual definition editor; prompting exception owners when the policy version they deviate from is superseded | L |
| — G6 My Work follow-ups: run and test the email and Teams adapters against a real tenant (needs Mark's approval to send off the machine); delegation for risk and exception approvals once they move onto the engine; end delegations automatically when a person loses the role; add people who join later to an open acknowledgement campaign; scheduled snapshot capture as a second job; paging and "open in register" from My Work; findings, remediation and review tasks in My Work as those modules arrive; notification digests | M |
| — E7 notifications, expiry and review reminders, delegation and escalation: done in platform phase G6 (in-app; ADR-027). No sweep is needed because status is derived | |
| — E8 policy and category administration (propose and approve, as ADR-015): a small exception PR after G5; the policy library and framework catalogs are G5 and G10 | M |
| — E9 integrations, AI assistance behind a flag, audit hash chain, performance and accessibility review: platform phases G20, G36 to G38 and G41 | L |
| POA&M with milestones | L |
| Control testing: method, result, deficiency severity, test history | L |
| Evidence repository: upload, hash and expiry done (E3, platform phase G4: catalog, reuse, review, expiry derived when read). Remaining: automated collectors (platform phase G20 and later) | L |
| Framework catalogs and control mapping in the product: done in platform phase G10 (ADR-031, [FRAMEWORK_LIBRARY.md](FRAMEWORK_LIBRARY.md)). Remaining: the Statement of Applicability (G13) | L |
| Configurable workflow and approval tiers: engine and definitions by proposal done for policies (platform phase G5, ADR-026). Remaining: risk assessments and exceptions on the engine | L |
| Notifications: in-app done in platform phase G6 (ADR-027). Remaining: email and Teams enabled and tested (external channels need approval) | S |
| API write endpoints and tokens; OpenAPI document | L |

## Phase 3: intelligence

| Item | Size |
|---|---|
| Key risk indicators with thresholds and breach metrics | L |
| System and asset records (done in platform phase G3: assets, applications and business processes with owners, crown jewels, data classification and stated recovery objectives); business impact analysis | L |
| Integrations: vulnerability, asset, identity, ticketing | L each |
| Emerging risks; incident linkage and reassessment tasks | L |
| Incident materiality support (needs legal review of requirements first) | L |

## Phase 4: quantification and reporting

| Item | Size |
|---|---|
| Quantitative estimates alongside qualitative ratings; three-point and loss-exposure models | L |
| Enterprise roll-up with correlation groups | L |
| Board and executive reporting packs | L |
| Register and detail-record exports in NIST IR 8286 formats | M |

The deferred items from the research proposal are listed in ADR-012 of
[DECISION_LOG.md](DECISION_LOG.md).

The platform expansion (five new blades: Automated Risk Assessments, Third-Party Risk Management, Policy and Control Mapping, Compliance Dashboards and Reporting, AI and Advanced Analytics) is sequenced as phases G0 to G41 in
[GRC_PLATFORM_PLAN.md](GRC_PLATFORM_PLAN.md). Where an item above overlaps a G phase, the G phase
governs the order; this backlog keeps the item for traceability.
