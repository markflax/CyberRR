# Implementation Status

What is built on `main`. "Verified" means covered by automated tests that passed on the last
run recorded in [TESTING.md](TESTING.md). The platform expansion is planned phase by phase in
[GRC_PLATFORM_PLAN.md](GRC_PLATFORM_PLAN.md); progress is in the next section.

**Product scope (ADR-056):** unless `ENABLED_MODULES=all`, the running application exposes only
the Risk Register, the Exception Register, My Work (risk and exception items), `/home`, and
trimmed admin settings. Other modules below remain in the repository and in tests when
`ENABLED_MODULES` includes them; they are not visible in the default configuration. Phases G34–G41
are paused.

## Platform expansion progress

| Phase | Status |
|---|---|
| G0: CI, baseline documentation, platform ADR (ADR-021) | delivered: GitHub Actions workflow, documentation corrected, plan and specification saved in `docs/` |
| G1: new roles and business-unit, legal entity and region access | delivered: six roles, `UserScopeAssignment`, scope on risks, exceptions, exports, counts and the dashboard (ADR-022) |
| G2: shared record kit | delivered: one record registry absorbing the evidence subject adapters, shared comments (now also on risks, `risk.comment`), standard detail tabs, shared record and register components, column chooser, saved views per register with exception register views (ADR-023) |
| G3: organization context and inventory | delivered: organization structure administration, asset and business process inventory with crown jewels, data classification, owners, scope and provenance, asset CSV import, risk to asset and process links, process to asset links, exception scope items pointing at assets (ADR-024) |
| G4: shared evidence library | delivered: evidence on library controls and on assessed controls next to exception evidence, EVD numbers and catalog fields, review by someone other than the uploader (append-only), expiry derived when read, classification floor on linking, Evidence Library register and document page with hidden-link count, reuse across records, library evidence in the assessment wizard, completeness by required role, control detail page (ADR-025, [EVIDENCE_LIBRARY.md](EVIDENCE_LIBRARY.md)) |
| G5: workflow and approval engine, with the Policy Library | delivered: approval definitions as versioned data changed by proposal and approval (`/admin/workflows`), immutable record versions with SHA-256, approval runs and steps with SLA and escalation shown, append-only decisions bound to the record version and hash, segregation of duties in the service, engine and database, material change invalidating open steps; the Policy Library (`/policies`) with documents, versions, approval, publication, control links, evidence on a version, and exceptions naming the published version they deviate from (ADR-026, [POLICY_LIBRARY.md](POLICY_LIBRARY.md)) |
| G6: scheduler, notifications and My Work | delivered: `npm run jobs:run` run by an external scheduler under the service identity `scheduler` (actor type System in the audit history), advisory-locked and idempotent, with `Job` and `JobRun` and a Scheduled Jobs page; read-only job context that cannot change records or decide; in-app notifications with dedupe keys, inbox, preferences and the menu badge; reminders for approvals waiting and past SLA (risk, exception and policy, including escalation), exception expiry and reviews, evidence expiry, policy reviews and acknowledgements; policy acknowledgement campaigns; approval delegation used for policy approvals with segregation of duties in the service and database; My Work replacing My Workspace at `/workspace`; email and Teams adapters behind flags that are off (ADR-027) |
| G7: global search | delivered: generated full-text search vectors with GIN indexes on risks, exceptions, controls, policies, evidence, assets and business processes; injection-safe query parsing; search through each record registry adapter with that type's own visibility (hidden and other-organization records never returned or counted); evidence documents as a registry record type; `POST /api/v1/search`; a keyboard-accessible command palette (Ctrl+K) for pages and records, replacing the risk-only header search; not audited and the query not logged (ADR-028) |
| G8: metric registry, global filters, chart kit and exception overview | delivered: metrics registered per domain with definition, calculation, source, period and a drill-down in the register's own filter schema; the 15 risk metrics moved unchanged (version `1fdc3e248840`); 19 exception metrics including ratios with numerator and denominator and averages with their population; global filter bar (date range, business unit, legal entity, geography, risk category, severity, owner) mapped per domain with "not applied" shown; SVG chart kit with table fallbacks; `/exceptions/overview` in the menu; generic reconciliation test over a copy of the demo data (ADR-029, [METRICS_AND_DASHBOARDS.md](METRICS_AND_DASHBOARDS.md)) |
| G9: control library v2 and Blade 3 navigation | delivered: every section 4.3 control field (shown as "Not recorded" when empty, never defaulted), where a control applies (business units, legal entities, geographies, assets), compensating controls with a rationale, policy links shown on the control, `control.view`, `control.classify` and `control.export` (fifty-six permissions then), key control and SOX designation by authorized roles only, register with filters, columns, saved views, export and all-or-nothing bulk owner reassignment, the Policy and Control Mapping blade replacing Control Assurance, the Policy Exceptions preset and the blade's Change History; see [CONTROL_LIBRARY.md](CONTROL_LIBRARY.md) and ADR-030 |
| G10: framework library, mapping and compliance obligations | delivered: frameworks as versioned catalogs with licence type, content scope, source and attribution; import of the CyberRR JSON format, CSV and OSCAL catalogs with a check, a file hash guard and an audited licence attestation for customer-licensed content; NIST CSF 2.0, NIST SP 800-53 Rev. 5, GDPR, the HIPAA Security Rule and the SEC cybersecurity disclosure rules shipped as public catalogs built from their publishers' sources (ISO, SIG, CAIQ and other licensed content is never shipped); versions activated by someone other than the importer; requirement succession between versions; applicability recorded per organization; control-to-requirement mappings with coverage classes and a rationale, approved through the workflow engine with segregation of duties in the service, engine and database; "Mapping is not evidence of compliance" wherever a mapping is shown; obligations and deadlines on regulations; Framework Mapping matrix and register; six `framework.*` permissions (sixty-two permissions then); see [FRAMEWORK_LIBRARY.md](FRAMEWORK_LIBRARY.md) and ADR-031 |
| G11: findings and remediation actions | delivered: one findings register for every source (assessment, control test, vendor, audit, monitoring, manual) with severity that is not a risk rating, kind (finding or control deficiency), root cause, business impact, recommendation, owner and target date; links to risks, controls, exceptions and assets needing access to both sides; "propose a risk" from a finding or an exception (the exception plan's E2 remainder) creating a Draft, unassessed risk linked back and audited on both records; remediation actions shared by findings and exception remediation plans with the original due date kept (trigger), every due-date change recorded with a reason, self-reported completion validated by someone else (service and CHECK), dependencies that cannot form a cycle (pure check, lock and trigger) and labelled cost and risk-reduction estimates; Findings, Remediation Actions and Remediation Plans registers with presets, saved views and audited exports; My Work lists; six permissions (68 in total after G11); see [FINDINGS_AND_REMEDIATION.md](FINDINGS_AND_REMEDIATION.md) and ADR-032 |
| G12: control testing and deficiencies | delivered: one active test plan per control (frequency, procedure, population, sampling, tests design and/or operation, first due date, planned tester) with the next test due derived from the frequency and the newest reviewed test; control tests (`TST-`) with period, sample, expected and actual results, separate design and operating conclusions and working papers, recorded by someone who does not operate the control; an independent review by someone who is neither the tester nor the operator (service, CHECK and trigger) that writes an append-only result with a versioned roll-up rule; a failing review creating the control deficiency finding (root cause, impact, affected requirements from approved mappings, compensating controls, retest requirement), its remediation action, and flags on exceptions that rely on the control as a required compensating control and on their risks (E4); SOX classification proposed by testers and finalized by internal audit or the CISO only; a pending retest blocking closure; the risk wizard showing the newest reviewed test beside each assertion, with a contradiction check for new drafts only; Overview, Control Testing and Control Deficiencies pages with presets, saved views and audited exports; My Work list; four permissions (seventy-two then); see [CONTROL_TESTING.md](CONTROL_TESTING.md) and ADR-033 |
| G13: Statement of Applicability | delivered: the ISO/IEC 27001:2022 Annex A identifiers shipped without titles or text (identifiers-only catalog with a stricter loader rule); one statement per active ISO/IEC 27001 version with an undecided entry per Annex A control; organization controls beyond Annex A added and removed with a reason; per entry applicability, the matching justification (a mismatch is refused), implementation status, linked evidence, responsible owner, linked risks, review date and mapped controls; a submission checklist shared by page and server; approval through the workflow engine by the CISO by default, excluding the submitter and everyone who edited since the last publication, with nothing editable in review; immutable numbered published versions bound to the approved record version and hash, with the difference from the previous version; licensed titles and text only after an audited, immutable licence attestation; CSV and printable exports of a version or the labelled draft, audited, counting risks and evidence the reader may not see; Approvals, My Work and reminders; four permissions (76 total at the time); see [STATEMENT_OF_APPLICABILITY.md](STATEMENT_OF_APPLICABILITY.md) and ADR-034 |
| G14: assessment templates and builder | delivered: sections and questions of every spec type; conditional visibility and follow-up rules with cycle detection; scoring and finding rules; control mappings; question library; eighteen starter templates; approval through the workflow engine with immutable published versions; Templates and Builder tabs under Automated Risk Assessments; four template permissions (permission table at eighty after G14); see [ASSESSMENT_TEMPLATES.md](ASSESSMENT_TEMPLATES.md) and ADR-035 |
| G15: assessment records, responses and workflow | delivered: engagement assessments from published templates with frozen methodology, scoped assignments, autosaved responses, workflow approval, All Assessments, History and Control Assessments registers; five `engagement.*` permissions (85 total); see [ENGAGEMENT_ASSESSMENTS.md](ENGAGEMENT_ASSESSMENTS.md) and ADR-036 |
| G16: automated findings and proposed risks | delivered: template finding rules evaluated on engagement submit and approval against frozen answers; generated findings start Proposed with rule, question and answer citations; triage accept to Open, merge into an existing finding or dismiss with a reason; propose a risk unchanged (manual, Draft and unassessed); Assessment Findings tab; `EngagementAssessmentFinding` links; PROPOSED and DISMISSED finding statuses; no new permissions (85); see [FINDINGS_AND_REMEDIATION.md](FINDINGS_AND_REMEDIATION.md) and ADR-037 |
| G17: qualitative scoring depth and prioritization | delivered: factor ratings on risk assessments, 3×3/4×4/5×5 scoring models, versioned prioritization weights, risk trend and treatment priority on the risk, Assessment Configuration tab; see ADR-038 |
| G18: campaigns, schedules and Blade 1 overview | delivered: assessment campaigns that issue a published template to business units, assets or processes; recurring schedules materialized by the `assessment_schedules` job; reassessment due dates and reminders; Overview, Campaigns and Scheduled tabs with registered overview metrics; trends across periods use reporting snapshots (G27); no new permissions (85); see [ENGAGEMENT_ASSESSMENTS.md](ENGAGEMENT_ASSESSMENTS.md) and ADR-039 |
| G19: quantitative analysis | delivered: FAIR-aligned Monte Carlo analyses with reproducible seed, iteration count and engine version; current-state and mitigation scenarios; ALE, SLE, ARO, percentiles, loss exceedance curve and tornado sensitivity; ROSI comparison; optional risk link; submit and approve with segregation of duties; read-only when approved; `/assessments/quantitative`; four `quant.*` permissions; see [QUANTITATIVE_ANALYSIS.md](QUANTITATIVE_ANALYSIS.md) and ADR-040 |
| G20: integration framework | delivered: connector registry, `IntegrationConnection`, `IntegrationSyncRun`, `ExternalRecordRef`, CISA KEV → `ThreatIndicatorRef`, `integration_sync` job, HMAC webhooks with replay protection, `INTEGRATION_*_ENABLED` flags off by default, Admin → Integrations catalog (criterion 16); one `integration.view` permission (90 total); see [INTEGRATIONS.md](INTEGRATIONS.md) and ADR-041 |
| G21: vendor inventory and tiering | delivered: vendor register with tiering model `g21-tier-v1`, services and contacts schema, risk links, Third-Party Risk Management blade (inventory tab only), five `vendor.*` permissions (95 total); see [VENDOR_INVENTORY.md](VENDOR_INVENTORY.md) and ADR-042 |
| G22: vendor intake and lifecycle | delivered: twelve-question intake template, routing for security/privacy/legal reviews, onboarding lifecycle `vendor-lifecycle-v1`, generalized `RiskAcceptanceRecord` for vendor approval with open linked risks, Vendor Intake tab; no new permissions; see [VENDOR_INTAKE.md](VENDOR_INTAKE.md) and ADR-043 |
| G23: due diligence and vendor assessments | delivered: vendor evidence with due-diligence roles, `EvidenceAttestationDetail`, six original questionnaire starters plus licensed-template attestation on publish; vendor-linked engagement assessments; finding and exception presets; Due Diligence through Vendor Exceptions tabs; no new permissions (95); see [VENDOR_DUE_DILIGENCE.md](VENDOR_DUE_DILIGENCE.md) and ADR-044 |
| G24: contract security reviews and offboarding | delivered: `VendorContract` (CTR-) with the spec's 21-requirement checklist, legal sign-off by `LEGAL_REVIEWER`, expiry derived when read and contract reminders for named vendor owners; offboarding checklist with evidence, independent validation and archive on completion; Contract Reviews and Offboarding tabs; no new permissions (95); see [VENDOR_CONTRACTS.md](VENDOR_CONTRACTS.md) and ADR-045 |
| G25: continuous monitoring and fourth-party risk | delivered: monitoring signals (`SIG-`), vendor dependencies, KEV product mappings, concentration analysis, idempotent monitoring review findings, Third-Party Overview/Monitoring/Fourth-Party tabs; no new permissions (95); see [VENDOR_MONITORING.md](VENDOR_MONITORING.md) and ADR-046 |
| UX1: navigation and executive dashboard simplification | delivered: six sidebar sections, in-page tabs, Settings pinned, role-based landing, slim Executive Overview and `/dashboard/metrics`, approvals nav badges, updated unavailable-metric copy (ADR-047) |
| G26: vendor respondent portal | delivered: `VENDOR_PORTAL_ENABLED` off by default; time-boxed `VendorPortalInvitation`, follow-up requests, separate `/vendor-portal` realm, `EngagementAssessmentResponse.responseSource`, E3 uploads; three `vendorPortal.*` permissions (98 total); see [VENDOR_PORTAL.md](VENDOR_PORTAL.md) and ADR-048 |
| G27: reporting snapshots and period comparison | delivered: `ReportSnapshot` with per-domain sections and combined `metricsVersion`, classification-filtered rows, on-demand and scheduled capture (`report_snapshots` job, `REPORT_SNAPSHOT_SCHEDULE_ENABLED` off by default), period comparison, as-of exception validity from authorization periods and record-version listing; `/reporting/snapshots`; two `reporting.snapshot.*` permissions (100 total); see [REPORTING_SNAPSHOTS.md](REPORTING_SNAPSHOTS.md) and ADR-049 |
| G28: executive and compliance dashboards | delivered: Blade 4 Reporting tabs (Executive Overview `/reporting` with six headline KPIs and needs-attention list, Risk Posture `/dashboard`, Third-Party `/reporting/vendors`, Remediation `/reporting/remediation`, Exceptions overview tab, Reporting Snapshots for period comparison); vendor Reporting tab; metric domains for remediation, findings, vendors, control tests, deficiencies, obligations and quantitative analysis; global vendor-tier filter; hidden-by-access disclosure on exception overview; no new permissions (100); see [METRICS_AND_DASHBOARDS.md](METRICS_AND_DASHBOARDS.md) and ADR-050 |
| G29: framework compliance, control effectiveness and regulatory obligation dashboards | delivered: `frameworkCompliance` metric domain with independent requirement postures (no compliance percentage; "coverage is not certification" on every view); `/reporting/frameworks`, `/reporting/controls`, `/reporting/obligations` under Blade 4 Reporting; snapshot trends for gaps, failed tests and deficiencies when comparable snapshots exist; migration extends `ReportSnapshotSection_domain_key_known` for `frameworkCompliance`; no new permissions (100); see [METRICS_AND_DASHBOARDS.md](METRICS_AND_DASHBOARDS.md) and ADR-051 |
| G30: audit readiness and external auditor access | delivered: `AuditEngagement`, PBC requests, audit findings and management responses, readiness dashboard `/reporting/audits`, engagement register `/audits`, `AUDITOR_ACCESS_ENABLED` off by default, `/auditor-portal` realm with time-boxed grants, `auditor.read` auditing; three `audit.engagement.*` and `auditorPortal.view` (104 at delivery); see [AUDIT_ENGAGEMENT.md](AUDIT_ENGAGEMENT.md) and ADR-052 |
| G31: board dashboard and approved board records | delivered: `/reporting/board` with spec board topics from approved snapshots only; `BoardRecord` workflow (CISO plus optional executive stage); immutable publications; three `reporting.board.*` permissions (107 at delivery); `BOARD_VIEWER` sees published records only; see ADR-053 |
| G32: report builder, scheduled reports and exports | delivered: approved dataset registry (risks, exceptions, findings, vendors, controls) with visibility filters; saved templates and schedules; `report_schedules` job (`REPORT_SCHEDULE_ENABLED` off by default); in-app distribution lists; CSV and Excel (`exceljs`, MIT) exports and printable HTML; printable exception report; `/reporting/builder` and `/reporting/scheduled`; two `reporting.template.*` permissions (109 at delivery); see ADR-054 |
| G33: rule-based emerging risk alerts, threat intelligence and executive insights | delivered: versioned eleven-signal rule set over existing data; `AnalyticsAlert` with citations and acknowledgement; Threat Intelligence and Executive Insights tabs; Blade 5 navigation; `intelligence` snapshot domain; `analytics_alerts` job (`ANALYTICS_ALERTS_JOB_ENABLED` off by default); three `intelligence.alert.*` permissions (112 total); see ADR-055 |
| G34 to G41 | paused (ADR-056); code plan unchanged, not exposed in default product scope |

Exception management Phases 1 to 3 are delivered (below). Their remaining phases (E4 to E9) are
folded into the platform plan.

## Delivered and verified

| Area | What exists |
|---|---|
| Application shell | authenticated layout, UX1 navigation (six sections, in-page tabs, Settings pinned, collapsible groups, command palette listing every page and tab URL), command palette (Ctrl+K) for pages and global search |
| Global search | across risks, exceptions, policies, controls, evidence documents, assets, business processes and vendors by identifier, title and description, with PostgreSQL full-text search; each type only with its view permission and visibility; at most five results per type; see [GLOBAL_SEARCH.md](GLOBAL_SEARCH.md) |
| Authentication | next-auth sessions; development sign-in outside production |
| Integrations | `/admin/integrations` (`integration.view`): catalog status for every spec-named connector; CISA KEV sync when `INTEGRATION_CISA_KEV_ENABLED` is true; threat indicators with source and verification status; `npm run jobs:run -- --job integration_sync`; inbound webhooks at `/api/v1/integrations/webhooks/{org}/{connector}` |
| Intelligence (G33) | `/intelligence`, `/intelligence/emerging`, `/intelligence/threats`, `/intelligence/insights` (`intelligence.alert.*`): rule-based emerging risk alerts with source citations and audited acknowledgement; threat view over monitoring signals and stored KEV indicators only; executive insights from reporting snapshot comparison |
| Authorization | 22 roles, 112 permissions, record scope, classification clearance, organization isolation, business unit, legal entity and region scope for risks, exceptions, assets, business processes and vendors |
| Organization hierarchy | legal entities, regions, business units as risk, exception and inventory attributes and filters; administered at `/admin/organization` (create, rename, place a business unit in a legal entity and region; reason required; names unique ignoring case; audited; no deletion) |
| Asset inventory | `/inventory/assets`: register with filters (kind, data classification, status, owner, business unit, region, crown jewels only), saved views, column chooser and CSV export; create, edit with concurrency check, retire and reactivate with reason (no deletion); detail page with related risks, business processes and exceptions (hidden ones counted), comments and history; CSV import with check, all-or-nothing import and provenance |
| Business processes | `/inventory/processes`: register, saved views, export; create, edit, retire and reactivate; stated criticality and recovery time and point objectives; link and unlink the assets a process depends on |
| Vendor inventory | `/vendors/inventory` (`vendor.*`): register with filters, saved views, column chooser and audited CSV export; create, edit, retire and reactivate; tiering factors, recommended tier with explanation, confirm or override; risk links from the risk register; see [VENDOR_INVENTORY.md](VENDOR_INVENTORY.md) |
| Vendor intake | `/vendors/intake` (`vendor.*`): start intake, twelve-question assessment, routing for security/privacy/legal reviews, onboarding lifecycle stages and approval with vendor risk acceptance when linked risks remain open; see [VENDOR_INTAKE.md](VENDOR_INTAKE.md) |
| Vendor due diligence | `/vendors/due-diligence`, questionnaires and assessments (`vendor.*`, `template.view`, `engagement.view`); see [VENDOR_DUE_DILIGENCE.md](VENDOR_DUE_DILIGENCE.md) |
| Contract reviews | `/vendors/contracts` (`vendor.*`): CTR- records, 21-item security checklist (not legal approval), legal sign-off by Legal Reviewer, end and renewal reminders; see [VENDOR_CONTRACTS.md](VENDOR_CONTRACTS.md) |
| Vendor offboarding | `/vendors/offboarding` (`vendor.*`): ten-step checklist with optional evidence, owner completion and independent validation; see [VENDOR_CONTRACTS.md](VENDOR_CONTRACTS.md) |
| Vendor monitoring | `/vendors`, `/vendors/monitoring`, `/vendors/fourth-party` (`vendor.*`): monitoring signals, KEV exposure via product mappings, concentration analysis and proposed monitoring findings; see [VENDOR_MONITORING.md](VENDOR_MONITORING.md) |
| Reporting snapshots | `/reporting/snapshots` (`reporting.snapshot.*`): multi-domain capture, period comparison, classification-filtered rows, scheduled job behind `REPORT_SNAPSHOT_SCHEDULE_ENABLED`; as-of APIs under `/api/v1/reporting/as-of/`; see [REPORTING_SNAPSHOTS.md](REPORTING_SNAPSHOTS.md) |
| Vendor respondent portal | `/vendor-portal` (`vendorPortal.*`, `VENDOR_PORTAL_ENABLED`): invitation accept link, questionnaire, follow-ups and E3 uploads labelled not verified; staff invitations on vendor-linked assessments; see [VENDOR_PORTAL.md](VENDOR_PORTAL.md) |
| Inventory links | Assets and Processes tab on a risk: link and unlink assets, processes and vendors (needs risk edit on the risk and view access to the target record; audited on the risk); an exception scope item may point at an asset the requester can see |
| Risk register | create, edit (with concurrency check), standardized statement, identifiers, search, filters, sort, paging |
| Ownership | explicit owner assignment; owner required to leave Draft (service and database) |
| Risk detail | overview, assessment, controls, treatment, approvals, assets and processes, exceptions and activity tabs; append-only comments merged into the activity history |
| Assessment wizard | 13 steps, saved drafts, live submission checks shared with the server |
| Scoring engine | versioned 5×5, explanations, independent inherent, residual and target |
| Controls | `/controls` (`control.view`): Control Library register with filters (domain, type, nature, automation, implementation, frequency, key control, SOX, owner, where it applies), column chooser, saved views, export and bulk owner reassignment; create and edit with every library field and a row version check; key control and SOX designation (`control.classify`) with a rationale; where it applies and compensating controls; a detail page per control (overview, relationships with risks, policies, exceptions, applicability and compensations, evidence with design and operating coverage, history); per-assessment design and operating effectiveness with a library evidence item or an evidence reference |
| Engagement assessments | `/assessments/all`, `/assessments/history`, `/controls/assessments` (`engagement.*`): runs from published template versions with assignments, responses, evidence, comments and workflow approval; see [ENGAGEMENT_ASSESSMENTS.md](ENGAGEMENT_ASSESSMENTS.md) |
| Quantitative analysis | `/assessments/quantitative` (`quant.*`): FAIR-aligned min/mode/max inputs, seeded Monte Carlo, mitigation scenarios with ROSI, approval and immutable approved results; amounts in the organization base currency; see [QUANTITATIVE_ANALYSIS.md](QUANTITATIVE_ANALYSIS.md) |
| Policy and Control Mapping | sidebar blade with Policy Library, Control Library, Framework Library, Framework Mapping, Statement of Applicability, Control Assessments, Control Testing, Control Deficiencies, Evidence Library, Policy Exceptions (`/policies/exceptions`), Compliance Obligations and Change History (`/controls/history`); see rows above for each tab |
| Framework Library | `/frameworks` (`framework.view`): frameworks with their active version, versions awaiting activation and applicability; add a shipped public catalog or import JSON, CSV or OSCAL (`framework.import`) with a check, preview, succession summary and licence attestation; activate or reject a version (`framework.manage`, not the importer); requirements with search, succession and mapped controls; applicability with justification and scope; requirement CSV export without licensed text unless asked for. See [FRAMEWORK_LIBRARY.md](FRAMEWORK_LIBRARY.md) |
| Framework Mapping | `/frameworks/mapping`: matrix of controls against frameworks (strongest approved coverage, open drafts and reviews) and a register with filters and audited export; mappings drafted from the requirement page (`framework.map`), submitted, approved by an independent compliance manager, risk manager or CISO (`framework.approveMapping`), revised, withdrawn and retired with reasons; superseded versions keep their mappings readable; the mappings listed on each control; mapping steps on the Approvals page and in My Work |
| Compliance Obligations | `/obligations`: obligations of regulations (regulator, jurisdiction, type, owner) with event-driven, recurring, fixed-date and retention deadlines, counts of overdue, due within 30 days and unscheduled recurring deadlines; next due dates set by a person, never computed from a guess |
| Statement of Applicability | `/soa` (`soa.view`): statements built from active ISO/IEC 27001 versions with entry counts and the latest published version; per statement the entries table, scope and licence attestation, the submission checklist, submit and withdraw, approval runs with decisions bound to the record version and hash, published versions with their difference from the previous one, and history; per entry the decision form, mapped controls and risk and evidence links; organization controls beyond Annex A; audited CSV and printable exports of a version or the draft (`soa.export`); see [STATEMENT_OF_APPLICABILITY.md](STATEMENT_OF_APPLICABILITY.md) |
| Findings | `/findings` (`finding.view`): register with presets (open, past target date, mine, control deficiencies), filters, column chooser, saved views and audited CSV export; record and edit findings (`finding.create`, `finding.manage`); link risks, controls, exceptions and assets the user can see (hidden links counted); close once every action is settled and reopen, with reasons; propose a Draft, unassessed risk prefilled from the finding. See [FINDINGS_AND_REMEDIATION.md](FINDINGS_AND_REMEDIATION.md) |
| Remediation actions | `/remediation` and `/exceptions/remediation`: actions of findings and exception remediation plans with presets (unfinished, overdue, mine, awaiting validation), saved views and audited export; owner starts and reports completion; validation or rejection by someone who neither owns nor reported it; due-date changes with reason by someone other than the owner, original due date kept; dependencies without cycles blocking completion; estimates labelled; listed in My Work |
| Evidence library | `/evidence`: register of documents the reader may see with filters (type, review, expiry, records supported, owner, status), saved views, column chooser and audited CSV export; document page with catalog (edited with a concurrency check), review history and accept or reject by someone other than the uploader, versions and downloads, records supported (hidden ones counted, not named) and history; one document linked to several controls, assessed controls and exceptions with a role on each; linking refused below the record's classification; documents relied on by a closed record take no new versions |
| Policy Library | `/policies`: register of the documents the reader may see with search, filters (type, state, classification, owner), saved views, column chooser and audited CSV export (without the text); create a document with its first draft; edit the draft (text, dates, approval authority, audience, business units, geography); submit, withdraw with reason, publish, start a new version; document page with overview, relationships (controls that implement it, exceptions that deviate from it), evidence on the open version, versions and approval runs, history. See [POLICY_LIBRARY.md](POLICY_LIBRARY.md) |
| Workflow engine | approval definitions per record type validated by schema and record type, proposed and approved by different people (`/admin/workflows`); runs routed by condition with sequential stages and parallel steps; decisions on the policy page bound to an immutable record version and its hash; policy steps listed on the approvals page; overdue steps shown with their escalation roles; delegation recorded but unused (G6) |
| Appetite | enterprise and per-category statements; evaluation; Accept does not hide a breach |
| Treatment | strategy, action, owner, due date, target risk; treatment record created on approval |
| Treatment progress | start, report complete with evidence reference, independent validation or rejection, cancel with reason, change due date with reason (original kept); segregation of duties (service and database); risk lifecycle follows its treatments; rating never changed |
| Close and reopen | CISO closes from Monitoring with a reason (not the owner, no unfinished treatments); CISO or risk manager reopens into Assessment; closed risks kept and excluded from open-risk counts |
| Approval | submit, approve, return; CISO required for Critical or outside tolerance; segregation of duties (service and database) |
| Dashboard | Risk Posture (`/dashboard`): six headline risk metrics, one heat map with stage toggle, top-five category table, needs-attention list; full 15-metric analyst view at `/dashboard/metrics`; Executive Overview (`/reporting`) shows six cross-domain headline metrics and a needs-attention list with detail on reporting sub-tabs; global filters including vendor tier where mapped; hidden-by-access disclosure on risk and exception dashboards |
| Exception overview | `/exceptions/overview` (`exception.view`): 19 registered exception metrics (position, exposure, rates and timing; ratios with numerator and denominator, averages with their population), charts by status, by month requested, by business unit and residual rating, by age, by residual likelihood and impact, by geography and by category, each with links and a table fallback; global filters including a date range; unavailable metrics listed as such. See [METRICS_AND_DASHBOARDS.md](METRICS_AND_DASHBOARDS.md) |
| Assessment history | prior approved assessments superseded and retained; no recalculation on methodology change |
| Audit history | append-only events for every mutation and export; actor type (person, system or integration) and service identity; viewer with an actor filter; database protection |
| Scheduler and notifications | `npm run jobs:run` (reminders job), Scheduled Jobs page (`job.view`), in-app inbox at `/notifications` with preferences, bell badge; email and Teams adapters off by default (see [MY_WORK_AND_NOTIFICATIONS.md](MY_WORK_AND_NOTIFICATIONS.md)) |
| Approval delegation | policy approvals only; at most 90 days; revocable by either person; both recorded on the decision; excluded parties and earlier deciders refused on both sides, in the service and the database |
| Policy acknowledgement | campaigns on the version in force by audience role and due date; one-time acknowledgement from My Work or the policy page; progress and outstanding names for managers; closed with a reason or by publishing a new version |
| Import | CSV of risks and of assets: template, line-by-line check of every row, all-or-nothing import, file hash guard against changed or repeated files, imported risks Draft and unassessed, batch record and audit events |
| Methodology and appetite change | propose a scoring change (labels, definitions, three thresholds) or an appetite statement (enterprise or per category); a different person approves or rejects (CISO only); activation supersedes the one in force; the preview of an appetite change is simulated and writes nothing; database checks on status, separation of duties and one active or pending per scope |
| Position snapshots | on-demand capture of the dashboard figures and every non-archived risk, in one repeatable-read transaction with its audit event; append-only for the runtime role; list, detail, comparison of two snapshots or a snapshot with the current register; metrics compared only when computed with the same definitions; capture refused when the caller cannot see the whole register |
| Saved views | on the risk, exception, asset, business process, vendor, evidence, policy and control registers: a person saves the register's filters, sort order and columns under a name (up to 25 per register, unique per register ignoring case), applies it with one click, and deletes it; private to its owner; creating and deleting are audited; a stored view is validated again with its register's rules when read and applying it runs the register query under the caller's own access |
| Shared record kit | record registry and access dispatcher for risks, exceptions, assets, business processes, vendors, controls, assessed controls, policies and evidence documents (evidence, comments and related records go through it); shared comments with corrections; standard detail tabs checked in code; shared header, tabs, related-records and activity panels; shared filter panel, results table, column chooser (columns kept in the address and in saved views) and export button; the exception Related Records tab hides risks the viewer cannot see and counts them |
| My Work | `/workspace` (My Workspace before G6), open to everyone signed in: notification summary; my approvals from every source (risk assessments, exception steps with their SLA, policy steps including escalated and delegated ones); policy acknowledgements; exception deadlines (expiring, expired, review due); evidence expiring; policy reviews due; approval delegations; and, with `risk.view`, the earlier lists: my risks (owner, sponsor or risk manager; open risks only; unassessed and outside-appetite counts), my assessments (in progress, awaiting approval, returned), my approvals (waiting for my decision, using the approval rule including segregation of duties; submitted by me), my treatments (owned and unfinished with overdue and due-soon marking; completed work waiting for my validation, excluding work I own or reported); each list shows 25 rows and the full count; reads only through domain services |
| Exception management (Phase 1) | see [EXCEPTION_MANAGEMENT.md](EXCEPTION_MANAGEMENT.md): request from scratch or from a risk; seven-step guided form with saved drafts and live submission checks shared with the server; four independently assessed positions scored by the engine; compensating controls from the library; immutable versions with SHA-256; routed approval (security concurrence, then acceptance by the named risk owner with a tier approver by rating or tolerance); segregation of duties and one decision per person per version (service and database); information requests and resubmission; rejection and withdrawal; no backdating; validity and expiry derived from dates when read; authorization periods and risk acceptance records (append-only); register with filters, sort, paging and CSV export; My Exceptions, My Approvals with a navigation count, Expiring, Overdue, Risk Acceptance Records and exception audit history; Exceptions tab and Request exception action on risks; 19 default categories with 4 subcategories and policy v1 for every organization |
| Exception management (Phase 2) | renewal as a new approved version (no automatic extension, no backdating after a lapse, history and cumulative age kept, CISO escalation from the third renewal) with a Renewal Requests list; suspension and reinstatement (expiry unchanged); revocation by the CISO with period termination; closure with independent validation (service and database); emergency path (CISO-only approval, 72-hour limit, mandatory retrospective review that revokes on rejection, no renewal); periodic reviews with review-overdue status and filters; reassessment flags on linked risks, cleared by an approved risk assessment; non-waivable requirements in the policy (empty by default); policy v2 and workflow `exception-v2` |
| Exception management (Phase 3) | evidence on exceptions in a shared, subject-agnostic library (see [ADR-020](DECISION_LOG.md)): upload of PDF, PNG, JPEG, Word, Excel, PowerPoint and text files up to 10 MiB checked by content, SHA-256 on every file and verified on download, optional ClamAV scanning (off by default, fail closed), notes in a safe Markdown subset and external links, immutable versions with a change note, classification per version that cannot fall, required flag, legal hold and retention date, supersede with reason, completeness of the category's required documentation, evidence frozen on terminal exceptions, append-only comments; every mutation and download audited; cross-site check on every mutating API route |
| Export | CSV of the filtered risk, exception, asset, business process, evidence, policy, control and framework mapping registers, and of a framework version's requirements; authorized, audited, formula-safe |
| API | `GET /api/v1/health`, `/risks`, `/risks/export`, `/exceptions`, `/exceptions/export`, `/assets/export`, `/processes/export`, `/vendors/export`; exception evidence: `GET` and `POST /exceptions/{number}/evidence`, `POST .../{evidenceId}/versions`, `GET .../versions/{version}` (download); evidence library: `POST /evidence/upload`, `POST /evidence/{evidenceId}/versions`, `GET /evidence/{evidenceId}/versions/{version}`, `GET /evidence/export`; policy library: `GET /policies/export`; control library: `GET /controls/export`; framework library: `GET /frameworks/mappings/export`, `GET /frameworks/versions/{versionId}/requirements/export` |
| User administration | add users, change roles, deactivate and reactivate; reason required; no self-change; authority re-checked inside the transaction; audited |
| Organization bootstrap | `npm run org:bootstrap` creates a real organization and its first administrator in one transaction |
| Database protection check | the application refuses to serve if audit triggers, integrity constraints or audit privilege restrictions are missing |
| Demo data | fictional enterprise, 54 risks and 26 exceptions (including renewed, renewal pending, suspended, closure pending, closed, revoked and emergency examples), 10 assets and 4 business processes marked as simulated, with 17 links to risks, 5 control evidence documents (3 reviewed, 1 expired, 1 also supporting an exception), 4 policy documents (2 in force, 1 waiting for the CISO's approval, 1 draft), an acknowledgement campaign on the policy in force and a planned delegation of the risk approver's policy approvals, created through domain services; removal script |

## Delivered, not verified

| Item | Why |
|---|---|
| Microsoft Entra ID sign-in | no tenant available to test against |
| `docker-compose.yml` | Docker not available |
| `org:bootstrap` with `--confirm` | the function it calls is integration tested; the command itself was run only as a dry run and with bad input |
| Production build under test | `next build` succeeds; browser tests run against the dev server |

## Phase 1 items not delivered

| Item |
|---|
| Import from Excel or JSON |
| Kanban and other register layouts; shared or team views; a default view |
| Scheduled snapshot capture; trend charts across more than two snapshots; snapshot figures on the executive dashboard |
| Excel or PDF export |
| Editing a user's name, title or email; managing categories; deleting or merging organization structure entries |
| Formal acceptance records for risks (approver, expiry); exceptions have them |

## Later phases

The remaining exception management phases are folded into the platform plan (section 6.1 of
[GRC_PLATFORM_PLAN.md](GRC_PLATFORM_PLAN.md)): remediation to G11 (delivered) and control testing to G12 (delivered),
business-unit scoping to G1, overview dashboard to G8 (delivered) and reports to G27 to G32,
notifications and scheduled processing to G6 (delivered), integrations and AI to G20 and G36 to G38.

Not started: evidence on modules other than controls, assessed controls and
exceptions (each later module adds its own subject), POA&M,
configurable workflow for records other than policies, control mappings and Statements of Applicability, outbound email and Teams (built, off until approved), indicators, integrations, incident materiality,
quantification, board reporting, and the five platform blades (assessments, third-party risk,
policy and control mapping, dashboards and reporting, AI and analytics).

## State of the development database

With the owner's approval, the demo organization was removed and re-seeded on 2 December 2026,
so the development database now has the corrected wording (54 risks, 602 audit events).

During that work the development database was found to be missing every effect of the
`integrity_and_audit_protection` migration (triggers, check constraints, partial unique indexes,
revoked audit privileges) although `_prisma_migrations` recorded it as applied. The test
database was complete, so the tests had not exposed it. The migration SQL was re-applied to the
development database in one transaction and verified against the test database. The cause was
not established. `prisma migrate status` does not detect this kind of drift, so the application
now checks for the protections itself (`src/server/db-protections.ts`): every authenticated
request and the health check fail until all triggers, constraints and indexes are present and
the connected role cannot modify audit history. A passing check is remembered for the life of
the process.

The `treatment_progress` migration was applied to the development database with
`prisma migrate deploy` on 2 December 2026 (additive; existing treatments had their current due
date set to the original). The protections check passes there as the runtime role. Browser
tests run against this database and leave their risks in it.

The exception migrations (`20261202220000_exception_enums`, `20261202230000_exception_core`)
are applied to the development database. With the owner's approval, after Phase 1 was merged the
demo organization was removed and re-seeded on 2 December 2026: 54 risks, 26 exceptions, 19
risk acceptance records and 793 audit events.

The Phase 2 migrations (`20261203000000_exception_lifecycle_enums`,
`20261203010000_exception_lifecycle`) and the Phase 3 migration
(`20261204000000_evidence_library`) were not applied to that development database when this
section was last written. They are additive. Run `npm run db:deploy` before starting the
application, because the protections check refuses requests until the new constraints and
privileges are present. Whether the development demo organization has the Phase 2 and Phase 3
demo states depends on whether it was removed and re-seeded after the migrations; doing that
needs the owner's approval. The test database is migrated and seeded by the test setup.

The G2 migration (`20261206000000_record_kit`) is additive: existing saved views become risk
register views with the default columns, and existing comments keep their exception. Apply it
with `npm run db:deploy` and regenerate the client with `npm run db:generate`; the protections
check refuses requests until its trigger, checks and unique index are present. No re-seed is
needed; the demo data has no comments.

The G3 migrations (`20261207000000_inventory_enums`, `20261207000100_inventory`) are additive:
existing import batches become risk imports and existing exception scope items keep their text
identifier with no asset. Apply them with `npm run db:deploy` and regenerate the client with
`npm run db:generate`; the protections check refuses requests until the new triggers, checks,
unique indexes and the revoked DELETE on `Asset` and `BusinessProcess` are present. The demo
inventory appears only after the demo organization is removed and re-seeded, which needs the
owner's approval; without it the inventory registers are empty.

The G4 migrations (`20261208000000_evidence_subject_enums`, `20261208000100_evidence_catalog`) are
additive: existing evidence keeps its versions and exception links and is numbered `EVD-YYYY-NNNN`
in creation order; catalog fields start as not recorded and no document starts reviewed. Apply
them with `npm run db:deploy` and regenerate the client with `npm run db:generate`; the
protections check refuses requests until the new triggers, checks and the revoked UPDATE, DELETE
and TRUNCATE on `EvidenceReview` are present. The demo control evidence appears only after the
demo organization is removed and re-seeded, which needs the owner's approval; without it the
library holds only existing exception evidence.

The G5 migrations (`20261209000000_policy_enums`, `20261209000100_workflow_engine`,
`20261209000200_policy_library`) are additive: every existing organization receives the default
policy approval definition, existing exceptions keep their free-text policy reference and start
with no Policy Library link. Apply them with `npm run db:deploy` and regenerate the client with
`npm run db:generate`; the protections check refuses requests until the new triggers, checks,
unique indexes and revoked privileges are present. The demo policies appear only after the demo
organization is removed and re-seeded, which needs the owner's approval; without it the Policy
Library is empty.

The G6 migrations (`20261210000000_audit_actor_type`, `20261210000100_jobs_notifications`,
`20261210000200_policy_acknowledgement`, `20261210000300_approval_delegation_use`) are additive:
existing audit events become person events (`USER`), existing decisions were taken on the
decider's own authority, and the `reminders` job is installed enabled. Apply them with
`npm run db:deploy` and regenerate the client with `npm run db:generate`; the protections check
refuses requests until the new triggers, checks, unique indexes and revoked privileges are
present. Nobody receives reminders until an operator schedules `npm run jobs:run`
([ADMIN_GUIDE.md](ADMIN_GUIDE.md)). The demo acknowledgement campaign and delegation appear only
after the demo organization is removed and re-seeded, which needs the owner's approval.

The G10 migrations (`20261213000000_framework_enums`, `20261213000100_frameworks`) are additive:
every existing organization receives the default control mapping approval definition, existing
policy record versions and runs are unchanged, and no framework is added to any organization.
Apply them with `npm run db:deploy` and regenerate the client with `npm run db:generate`; the
protections check refuses requests until the new triggers, checks, unique indexes and revoked
privileges are present. The demo frameworks, applicability, mappings and obligations appear only
after the demo organization is removed and re-seeded, which needs the owner's approval; without
it the library is empty and an administrator can add the shipped catalogs from `/frameworks`.

The G11 migrations (`20261214000000_findings_remediation_enums`,
`20261214000100_findings_remediation`) are additive: they add the findings and remediation tables,
two identifier counters and the exception risk relationship Proposed; no existing row changes.
Apply them with `npm run db:deploy` and regenerate the client with `npm run db:generate`; the
protections check refuses requests until the new triggers, checks, unique indexes and revoked
privileges are present. The demo findings and remediation actions appear only after the demo
organization is removed and re-seeded, which needs the owner's approval; without it the registers
are empty.

The G12 migrations (`20261215000000_control_testing_enums`, `20261215000100_control_testing`) are
additive: they add the test plan, test, result and deficiency detail tables, the `CONTROL_TEST`
identifier counter and four nullable or defaulted columns (`AssessmentControl.testOverrideRationale`,
`RiskAssessment.controlTestCheck` defaulting to false so existing drafts keep their rules,
`ExceptionControl.failedTestId` and `testFailureFlaggedAt`); no existing row changes meaning.
Apply them with `npm run db:deploy` and regenerate the client with `npm run db:generate`; the
protections check refuses requests until the new triggers, checks, unique index and revoked
privileges are present. The demo test plans, tests and deficiency, and the IT controls tester
persona (Noor Haddad), appear only after the demo organization is removed and re-seeded, which
needs the owner's approval; without it the pages are empty and every control shows as not tested.

The G13 migrations (`20261216000000_soa_enums`, `20261216000100_statement_of_applicability`) are
additive: they add the statement, entry, link and publication tables, nullable `soaId` columns on
record versions and workflow runs, and the default Statement of Applicability approval definition
for every existing organization; no existing row changes meaning and no framework is added. Apply
them with `npm run db:deploy` and regenerate the client with `npm run db:generate`; the protections
check refuses requests until the new triggers, checks, unique indexes and revoked privileges are
present. The ISO/IEC 27001:2022 identifiers can then be added from `/frameworks` by an
administrator and activated by someone else. The demo statement (decisions on the identifiers, one
published version and a later draft change) appears only after the demo organization is removed
and re-seeded, which needs the owner's approval.

The G19 migrations (`20261222000000_g19_enums`, `20261222000100_quantitative`) are additive: they
add quantitative analysis tables and enums plus the `QUANT_ANALYSIS` counter kind; no existing row
changes. Apply them with `npm run db:deploy` and regenerate the client with `npm run db:generate`;
the protections check refuses requests until the new triggers, checks, unique indexes and revoked
DELETE privileges are present.

The G20 migrations (`20261223000000_g20_enums`, `20261223000100_integrations`) are additive: they
add integration connections, sync runs, external references, threat indicators and webhook nonces,
install the `integration_sync` job, and revoke DELETE on `IntegrationSyncRun` and
`IntegrationWebhookNonce`. Apply them with `npm run db:deploy` and regenerate the client with
`npm run db:generate`; the protections check refuses requests until the new triggers, checks, unique
indexes and revoked privileges are present. CISA KEV sync stays off until
`INTEGRATION_CISA_KEV_ENABLED` is set to `true` with M10 approval.

The G21 migrations (`20261224000000_g21_enums`, `20261224000100_vendors`) are additive: they add
vendor inventory tables and enums; no existing row changes. Apply them with `npm run db:deploy` and
`npm run db:generate`.

The G22 migrations (`20261225000000_g22_enums`, `20261225000100_vendor_lifecycle`,
`20261225000200_risk_acceptance_subjects`) are additive: they extend lifecycle enums, add
`VendorIntake`, generalize `RiskAcceptanceRecord` subjects and add vendor arcs on record versions;
existing exception acceptance rows are unchanged. Apply them with `npm run db:deploy` and
`npm run db:generate`; the protections check refuses requests until
`RiskAcceptanceRecord_subject_exactly_one` is present.

The G24 migrations (`20261227000000_g24_enums`, `20261227000100_contracts_offboarding`) are additive: they
add contract and offboarding tables, the `CONTRACT` counter kind and notification rule `contract.expiring`;
no existing row changes. Apply them with `npm run db:deploy` and regenerate the client with
`npm run db:generate`; the protections check refuses requests until the new triggers, checks and revoked
DELETE privileges are present.

The G25 migrations (`20261228000000_g25_enums`, `20261228000100_monitoring_dependencies`) are additive: they
add monitoring signals, vendor dependencies, product mappings and monitoring review links plus the
`MONITORING_SIGNAL` counter kind; no existing row changes. Apply them with `npm run db:deploy` and
`npm run db:generate`; the protections check refuses requests until the new triggers, checks and revoked
DELETE privileges are present.

The G28 migration (`20261231000000_g28_report_snapshot_domains`) is additive: it widens the
`ReportSnapshotSection_domain_key_known` check to every metric domain registered in G28. Apply
with `npm run db:deploy`.

The G30 migrations (`20261231000000_g30_enums`, `20261231010100_audit_engagements`,
`20261231010200_g30_snapshot_domain_protections`) add audit readiness tables, revoke UPDATE on
`AuditFindingDetail` and `AuditorAccessScopeEntry`, and allow `auditEngagement` in reporting
snapshot sections. Apply with `npm run db:deploy` and `npm run db:generate`.

The G26 migrations (`20261229000000_g26_enums`, `20261229000100_vendor_portal`) are additive: they add
`EngagementResponseSource` on responses (default `INTERNAL`), vendor portal invitation and follow-up tables,
integrity triggers and revoked DELETE for the application role; no existing row changes meaning. Apply them
with `npm run db:deploy` and `npm run db:generate`. The portal UI and APIs stay off until
`VENDOR_PORTAL_ENABLED` is `true`.

The G27 migrations (`20261230000000_g27_enums`, `20261230000100_report_snapshots`) are additive: they add
reporting snapshot tables, the `report_snapshots` job and append-only privileges for `crip_app`. Apply them
with `npm run db:deploy` and `npm run db:generate`. Scheduled capture stays off until
`REPORT_SNAPSHOT_SCHEDULE_ENABLED` is `true`.

## Repository

Source: `github.com/markflax/CyberRR`, branch `main`. Changes arrive by pull request, and
GitHub Actions (`.github/workflows/ci.yml`) runs the checks listed in [TESTING.md](TESTING.md) on every pull
request and on every push to `main`.
