# Integrated Cyber GRC Platform: Phased Implementation Plan

Plan for [GRC_PLATFORM_SPEC.md](GRC_PLATFORM_SPEC.md) (Mark's specification, saved verbatim). Builds on the exception management work described in [EXCEPTION_MANAGEMENT.md](EXCEPTION_MANAGEMENT.md).

- **Status:** accepted. Mark accepted decisions M1 to M11 at their recommended defaults on 2 December 2026 (section 12). Progress by phase is tracked in [IMPLEMENTATION_STATUS.md](IMPLEMENTATION_STATUS.md). Where this plan and the code disagree, the code and the ADRs in [DECISION_LOG.md](DECISION_LOG.md) are right; correct the plan in the phase that finds the difference.
- **Assessed:** `markflax/CyberRR` `main` at `43c121e` (exception management Phases 1 and 2 merged, Saved Views and My Workspace merged), 2 December 2026. Exception Phase 3 ([PR #6](https://github.com/markflax/CyberRR/pull/6), ADR-020) merged afterwards and is the shared evidence layer this plan relies on (section 6.2).
- **Phase names:** platform phases are numbered **G0 to G41**. The exception plan's own phases keep their names, **E3 to E9**. The exception plan itself (a planning document, not part of the repository) is superseded for E4 to E9 by section 6.1.

---

## 1. One-page summary

**What we are building.** CyberRR today is a working cyber risk register with governed exception management. The goal is to add five areas, called "blades" in the menu:

1. Automated Risk Assessments
2. Third-Party Risk Management
3. Policy and Control Mapping
4. Compliance Dashboards and Reporting
5. AI and Advanced Analytics

Together they make one governance, risk and compliance platform for audits, IPO readiness, regulators and the board.

**How we will build it.** We will build **one platform, not five products**. Each blade is a set of screens over a shared set of records. A control, a piece of evidence, a finding, a remediation action, an approval or a vendor exists once and shows up wherever it is relevant. The shared services are built first:

- access by business unit, legal entity and geography
- evidence library
- approval workflow
- notifications and scheduled processing
- search
- "My Work" queue
- dashboard metrics

The blades are then built on top of them. The existing risk register, scoring engine, exception module and audit log stay the systems of record and are extended, not replaced. Every database change only adds structure, so existing records are untouched.

**Why this order.** The policy and control backbone (controls, frameworks, evidence, testing, findings) comes first because every other blade depends on it. Assessments come next, then third parties, then dashboards and reporting (which need data to report on), and AI last, because it has to sit on trustworthy, permissioned data.

| Stage | What it delivers | PRs |
|---|---|---|
| A. Foundations | CI. New roles and business-unit/geography access. Shared record screens. Asset and process inventory. Evidence library. Approval workflow with the Policy Library as its first user. Notifications and the My Work queue. Global search. Dashboard metric framework, starting with the exception overview | G0–G8 |
| B. Policy and Control Mapping | Control library. Framework library and mapping. Findings and remediation. Control testing and deficiencies. Statement of Applicability | G9–G13 |
| C. Automated Risk Assessments | Template builder. Assessments and workflow. Automatic findings that propose risks. Richer scoring. Campaigns and schedules. FAIR-aligned quantification | G14–G19 |
| D. Third-Party Risk | Integration framework. Vendor inventory and tiering. Intake. Due diligence and vendor assessments. Contracts and offboarding. Monitoring and fourth parties. Vendor portal | G20–G26 |
| E. Dashboards and Reporting | Historical reporting snapshots. Executive, compliance and audit dashboards. Board records. Report builder | G27–G32 |
| F. AI and Analytics | Rule-based alerts, correlation and prioritization. Scenario analysis. AI governance. AI analyst. AI drafting. Forecasting | G33–G39 |
| G. Connectors and hardening | One PR per verified connector. Tamper-evident audit, performance, accessibility and security review | G40–G41 |

Each PR is a complete, tested slice that leaves `main` working. A menu item appears only when the feature behind it works.

**What we cannot ship ourselves.** ISO, SIG, CAIQ, PCI DSS, COBIT, CIS Controls and SOC 2 criteria are copyrighted or licensed. The platform ships public material in full (NIST, GDPR, HIPAA, SEC rules). For licensed frameworks it ships the structure and identifiers only, and the customer imports the text under its own licence (section 10).

**What stays off until approved.**

- Commercial integrations (SecurityScorecard, BitSight, CrowdStrike, Wiz and the rest) are built one at a time, only after their APIs and licences are verified against a real account. Until then they are labelled "not built" or "not verified".
- AI features are off by default, with a kill switch. AI can only draft. It never approves, accepts, certifies or deletes. Every answer cites the records it used.

**Decisions needed from Mark.** Eleven decisions are in section 12, each with a recommended default. The five that shape the start of the work are:

- navigation structure
- folding the remaining exception phases into this plan
- new roles
- business-unit access for risks as well as exceptions
- configurable workflow as versioned data

**Biggest risks.**

- **Program size.** This is 42 PRs.
- **Leaking hidden records** through search, dashboards, AI or external portals.
- **Licensing of framework content.**

Mitigations are in section 13.

---

## 2. Discovery: CyberRR today

### 2.1 Stack and conventions (verified in the repository)

| Area | What exists | Consequence for the platform |
|---|---|---|
| Framework | Next.js 16.4.6 App Router, React 19.3. Pages are server components. Every UI mutation is in one server action file, `src/app/(app)/actions.ts`. `AGENTS.md` requires reading `node_modules/next/dist/docs/` before coding | No new framework. Each blade adds pages and a delimited section of the actions file (or split it by domain, as the file is already long) |
| Data | PostgreSQL 16 with Prisma 7.10 (`pg` adapter), 11 migrations, hand-written SQL for governance constraints, rollback SQL for the exception migrations | Additive migrations only. Enum values get their own migration first. Each migration ships a rollback SQL file |
| Roles | `crip_migrator` owns the schema. `crip_app` is the runtime role with UPDATE, DELETE and TRUNCATE revoked on append-only tables | Every immutable record (decisions, test results, evidence versions, published SoA, board snapshots, AI logs) uses the same revoke pattern |
| Protection check | `db-protections.ts` refuses to serve unless the named triggers, checks, unique indexes and append-only privileges exist | Every new constraint and append-only table is added there and to `security.test.ts` |
| Dependencies | 7 runtime dependencies (Prisma, next, next-auth, pg, react, zod, clsx, lucide). No chart, PDF, Excel, queue or search library | Charts stay in-house SVG. New dependencies only by decision (section 12) |
| CI | **None** (`.github/` absent; backlog item 11) | G0 adds it before platform work |

### 2.2 Modules on `main`

| Module | What it does | Reused by |
|---|---|---|
| Risk register (`domains/risk`) | Risks with standardized statement, ownership, filters, CSV import and export, `insertNewRisk` | Findings propose risks. Vendor risks are risks. Dashboards, correlation |
| Risk assessment (`domains/assessment`) | 13-step wizard scoring inherent, residual and target. Submission rules shared by wizard and server. `ApprovalRequest` with CISO tier and segregation of duties | Qualitative scoring for all blades. The submission-rule pattern for questionnaires |
| Scoring (`domains/scoring/engine.ts`) | Pure, versioned likelihood × impact with highest-dimension impact and explanations. The engine is generic over level counts, but methodology rules fix five levels | 3×3 and 4×4 models, factor ratings, explanations everywhere |
| Appetite (`appetite/evaluate.ts`) | Within appetite, outside appetite, outside tolerance, not evaluated. Accept never hides a breach | Every risk-bearing record and dashboard |
| Methodology governance (ADR-015) | Propose, have someone else approve, supersede | Workflow definitions, framework versions, policy configurations, tiering models, AI model inventory |
| Controls (`domains/control`) | Thin library: code, name, objective, owner, nature, automation, implementation status. Effectiveness is only asserted per assessment or exception | Becomes the master control library (G9) |
| Treatment (`domains/treatment`) | Self-reported completion, independent validation, original due date kept with change history | Pattern for shared remediation actions (G11) |
| Exceptions (`domains/exception`) | Phases 1 and 2: wizard, immutable versions with SHA-256, routed approvals, risk acceptance records, authorization periods, read-time expiry, renewal, suspension, revocation, closure validation, emergency path, reviews, reassessment flags | Policy and vendor exceptions are exceptions. Its version-bound approval is the model for the shared approval engine |
| Snapshots (ADR-016) | On-demand, append-only register and metric snapshots with `metricsVersion` | Generalized into reporting snapshots (G27) |
| Saved views and My Workspace (ADR-017) | Personal register views validated on read. Workspace composes each domain's `listMy*` | Saved views for every register (G2). My Work (G6) |
| Dashboard (`dashboard/metrics.ts`) | 15 metrics, each with a definition, calculation, source, period and drill-down through the register's own filter | The metric registry for all dashboards (G8) |
| Audit (`audit/audit.ts`) | `recordAudit` in the same transaction: actor, before and after values, rationale, `approvalReference`, `sourceSystem`, `correlationId`. Append-only by trigger and revoked privileges | The one audit log for every blade |
| UI (`components/ui.tsx`, `HeatMap`, `FilterSelect`, `SavedViews`, `Breadcrumbs`) | Badges with text labels, panels, alerts, empty states, heat map, filter chips, tab layouts on detail pages | The visual vocabulary for every blade |

### 2.3 Authentication, roles and permissions

- **Sign-in:** next-auth 4. `RequestContext` is rebuilt from the database on every request. Entra ID sign-in exists but has never been tested against a real tenant. Development sign-in is impossible in production.
- **Roles and permissions:** 16 roles and 42 permission entries when this plan was written (**85 permissions** after G16: G5 brought it to fifty-two, G6 to fifty-three, G9 to fifty-six, G10 to sixty-two, G11 to sixty-eight, G12 to seventy-two, G13 to seventy-six, G14 to seventy-nine, G15 to eighty-four) in a flat, exhaustively tested table (`permissions.ts`). `IMPLEMENTATION_STATUS.md` says 28, so the documentation has drifted. Scope is `any` or `party`, with a confidentiality clearance per role.
- **Records you cannot see:** reported as not found.
- **Not yet built:**
  - business-unit, legal entity and geographic scoping (exception plan D5, deferred)
  - service identities for jobs or integrations
  - external users (auditor, vendor)
- **Spec roles that already exist:** CISO, cyber risk manager, risk owner, internal audit, legal, executive, board member, read-only. Platform administrator is `SYSTEM_ADMINISTRATOR`. Risk analyst is `SECURITY_ANALYST` or `RISK_ASSESSOR`. Compliance is `COMPLIANCE_MANAGER`.
- **Spec roles that are missing:** control tester, vendor manager, procurement, privacy officer, external auditor, vendor respondent. Business owner can map to `BUSINESS_RISK_OWNER` (decision M3).

### 2.4 Navigation and design system

- `src/lib/navigation.ts` has groups → items → one level of children, each with a permission and an optional count. Unbuilt items are `enabled: false` and not rendered (ADR-011). The active item is matched by `pathname`, so every "tab" needs its own path.
- Existing groups:
  - Overview: Executive Dashboard, My Workspace, Position Snapshots, and the disabled Enterprise Risk Profile and Emerging Risks
  - Risk Management: Risk Register, Exception Management with 15 children, and four disabled items
  - Control Assurance: Controls Library, and the disabled Control Testing, Evidence Repository and Framework Mapping
  - Governance: Approvals, Audit History, and the disabled Incident Materiality and Board Reporting
  - Administration
- The disabled Control Assurance, Board Reporting and Emerging Risks items are exactly the territory of Blades 3, 4 and 5. They become blade tabs rather than separate items (section 7).
- Frontend rules are already in force: every metric drills down, rating colour is always paired with a text label, filters live in the URL, demo organizations are labelled.

### 2.5 API, audit, snapshots, saved views and My Workspace

- **API:** read-only, session-authenticated, wrapped in `apiHandler`. Routes: `health`, `risks`, `risks/export`, `exceptions`, `exceptions/export`. There are no write routes, tokens, Origin check or OpenAPI document. E3 adds the first write route (uploads).
- **Audit:** append-only and database-protected. Missing against spec section "Audit Trail":
  - an explicit actor *type* (user, system, integration, AI)
  - a service identity
  - historical reconstruction for record types other than exceptions, whose `ExceptionVersion` content snapshots already allow it
- **Snapshots:** on demand only. They cover the register only and are visible only to Restricted-cleared roles.
- **Saved views:** personal, risk register only, and they store no access.
- **My Workspace:** read-only composition of each domain's lists. It has no notifications and does not include exceptions.

### 2.6 What each blade can reuse

| Blade | Reuses directly | Extends | New |
|---|---|---|---|
| 1. Automated Risk Assessments | Scoring engine and explanations, appetite, submission-rule pattern, `insertNewRisk`, risk assessment wizard (for the risks a finding proposes), audit | Scoring models (3×3, 4×4), impact dimensions (all spec dimensions exist except threat capability and intent, velocity, persistence, proximity and confidence as *factors*) | Templates, question library, assessments, responses, campaigns, schedules, finding rules, quantitative engine |
| 2. Third-Party Risk | Exceptions (vendor exceptions are exceptions with a vendor in scope), risk acceptance records, risks, approval pattern, evidence (from E3) | `RiskAcceptanceRecord` subjects, `ExceptionScopeItem` (vendor link) | Vendors, services, tiering, intake, contracts, monitoring signals, dependencies, offboarding, vendor portal |
| 3. Policy and Control Mapping | Controls library, exceptions (the Policy Exceptions tab), ADR-015 proposals, audit | `Control` (all spec fields), evidence (from E3) | Policies, frameworks, requirements, mappings, obligations, SoA, control tests, deficiencies |
| 4. Dashboards and Reporting | Metric definitions with drill-down, heat map, snapshots, CSV export, saved views | Snapshots (multi-domain, scheduled, approved), metric registry, global filters | Audit engagements, request tracker, external auditor access, report builder, scheduled reports |
| 5. AI and Analytics | Every domain's read services and visibility filters (AI reads only through them), audit, snapshots (history for trends) | — | Rule-based alert engine, relationship graph, prioritization, scenarios, AI gateway, AI logs, recommendations, forecasts |

### 2.7 Gaps that shape the design

1. **No shared approval engine.**
   - `ApprovalRequest` is assessment-only, with NOT NULL `riskId` and `assessmentId`.
   - Exceptions have their own step and decision tables.
   - Neither can be overloaded without weakening its constraints.
2. **No scheduler or service identity** (ADR-016). Reminders, scheduled assessments, scheduled reports, monitoring feeds and evidence expiry all need one.
3. **No business-unit or geographic access scoping.**
4. **No asset, application, business process or vendor records.** Today these are free text on exception scope items and risk assessments.
5. **No file storage** until E3 lands.
6. **No framework or policy entities.** `FRAMEWORK_TRACEABILITY.md` is documentation, not data.
7. **The methodology fixes five levels.** The appetite schema caps scores at 25.
8. **Documentation drift** (permission count, "No commits have been made yet", `FRAMEWORK_TRACEABILITY.md` status column from Phase 1). Fix it in G0.

---

## 3. Platform principles (recorded as an ADR in G0)

1. **One system of record per concept.**
   - A control, evidence item, finding, remediation action, vendor, policy or framework requirement exists once.
   - Blade tabs that show "the same kind of thing in another context" are presets over one register. Examples: Control Deficiencies, Assessment Findings, and Vendor Findings and Remediation are all the Findings register with a fixed filter.
2. **Domains own their tables.** Cross-domain reads and writes go through exported service functions (as today). A shared service never reads another domain's tables directly. It asks the owning domain through a registered adapter (section 5.1).
3. **Pure rules, tested.**
   - Scoring, appetite, tiering, routing, conditional questions, finding rules, prioritization, concentration analysis, quantification, forecasting checks and effectiveness roll-ups are pure modules with unit tests.
   - Where a wizard previews a rule, the server enforces the same function.
4. **Judgments are never derived.**
   - Residual risk is assessed, never computed from inherent.
   - Mapping coverage is not compliance.
   - A tier recommendation is not a tier until someone confirms it.
   - An AI suggestion is a draft.
   - A rating-platform score is an external observation, not our assessment.
5. **Unknown is not zero.** Unassessed, untested, unmapped, unverified and unavailable each stay visible as their own state, in records and in metrics.
6. **Every approved record is reconstructable.**
   - Approvals bind to an immutable content snapshot with SHA-256 (the exception pattern, generalized as `RecordVersion`).
   - Reports come from append-only snapshots.
7. **Correctness never depends on a job.** Expiry, overdue and due status are derived when read, as exceptions do today. Jobs only send reminders, create review tasks and capture scheduled snapshots, under a named system identity.
8. **Provenance on every fact that did not come from a person in the app.** Imported, integration, simulated and AI-generated data carry their source, observation time and verification status. Simulated data can only exist in demo organizations.
9. **Nothing is enabled before it works.** ADR-011 applies to every blade tab, connector and AI feature.

---

## 4. Unified data model

### 4.1 Conventions

- **Tenancy and keys:**
  - every table has `organizationId` and an index starting with it
  - `cuid` primary keys, `timestamptz` timestamps, `@db.Date` in UTC for calendar dates
  - `rowVersion` on editable records
- **Permanent identifiers** come from `IdCounter`. New `CounterKind` values (each in an enum-only migration):

  | Prefix | Record |
  |---|---|
  | `ASM-` | assessment |
  | `TPL-` | template |
  | `FND-` | finding |
  | `RMA-` | remediation action |
  | `EVD-` | evidence |
  | `POL-` | policy document |
  | `TST-` | control test |
  | `VND-` | vendor |
  | `CTR-` | contract |
  | `AUD-` | audit engagement |
  | `REQ-` | audit request |
  | `AST-` | asset |
  | `BPR-` | business process |
  | `QNT-` | quantitative analysis |
  | `AIR-` | AI recommendation |

  Four-digit padding as for risks, except where volume suggests six (evidence, findings, remediation actions).
- **Many-to-many:** explicit join tables with their own audit, never arrays of ids.
- **Polymorphic attachments use an "exclusive arc".** A shared table (evidence link, comment, workflow instance, finding source, remediation subject, notification subject, AI recommendation target) has one nullable foreign key column per subject type, plus a CHECK that exactly one is set. This keeps real foreign keys and Prisma relations. Adding a subject type is an additive migration: a new nullable column and a replaced CHECK. **Generic `(recordType, recordId)` pairs are used only in `AuditEvent`** (as today) and in read-only projections such as search results.
- **`RecordVersion`** (append-only): `subject` (exclusive arc), `version`, `reason`, canonical `content` JSON, `contentSha256`, creator. It is the generalized `ExceptionVersion`: every approval decision and every published artifact (policy version, SoA version, template version, board snapshot) references one. `ExceptionVersion` stays as it is (section 4.3).
- **`Provenance`** columns on externally sourced facts:
  - `sourceSystem`, `sourceRecordId`, `observedAt`, `retrievedAt`
  - `verificationStatus`: `VERIFIED`, `UNVERIFIED`, `SIMULATED` or `AI_DRAFT`
  - `confidence`

  A trigger refuses `SIMULATED` outside `isDemo` organizations.

### 4.2 Entity map (spec "Unified Data Model" → CyberRR)

| Spec entity | Model | New or existing | Phase |
|---|---|---|---|
| Risks | `Risk` | Existing. Gains `RiskAsset`, `RiskVendor` and `RiskProcess` links and an origin reference (finding or exception) | G3, G11, G21 |
| Risk assessments | `RiskAssessment` (per-risk scoring) | Existing. Gains `AssessmentFactorRating` and optional `evidenceId` on `AssessmentControl` | G4, G17 |
| Assessment templates | `AssessmentTemplate`, `TemplateVersion` (published versions immutable), `TemplateSection`, `Question`, `QuestionLibraryItem`, `QuestionRule` (conditions), `ScoringRule`, `FindingRule`, `QuestionControlMapping` | New | G14 |
| Assessment responses | `Assessment` (engagement record `ASM-`), `AssessmentAssignment` (section or question level), `AssessmentResponse` (with `rowVersion`), `AssessmentReviewComment` (shared `Comment`) | New | G15 |
| Findings | `Finding` with `kind`: ASSESSMENT, CONTROL_DEFICIENCY, VENDOR, AUDIT, MONITORING, MANUAL. Kind-specific detail tables (`ControlDeficiencyDetail` holds the SOX classification). Status PROPOSED → OPEN → IN_REMEDIATION → PENDING_VALIDATION → CLOSED, or DISMISSED with reason | New | G11 |
| Remediation actions | `RemediationAction` (owner, original and current due dates with `RemediationDueDateChange`, dependencies, cost, self-reported completion, independent validation), subjects by exclusive arc (finding, exception, risk, vendor, audit request) | New, patterned on `RiskTreatment` | G11 |
| Assets, applications | `Asset` with `kind` (APPLICATION, SYSTEM, INFRASTRUCTURE, CLOUD_RESOURCE, DATA_STORE, ENDPOINT_GROUP, OTHER), crown-jewel flag, data classification, owners, business unit, legal entity, region, provenance | New | G3 |
| Business processes | `BusinessProcess` (criticality, RTO and RPO as stated values), `ProcessAsset` | New | G3 |
| Business units, legal entities | `BusinessUnit`, `LegalEntity`, `Region` | Existing. Gains administration screens and `UserScopeAssignment` | G1, G3 |
| Vendors, vendor services | `Vendor` (parent-child), `VendorService` (many per vendor), `VendorContact`, `VendorTierAssessment` (recommended and confirmed tier, override justification), `VendorDependency` (fourth parties) | New | G21, G25 |
| Vendor assessments | `Assessment` with a vendor subject (the same engine as Blade 1) | New (shared) | G23 |
| Contracts | `Contract` (`CTR-`), `ContractClauseReview` (requirement, status PRESENT, ABSENT, INSUFFICIENT, NOT_APPLICABLE or PENDING_LEGAL, reviewer) | New | G24 |
| Policies | `PolicyDocument` (`POL-`; type POLICY, STANDARD, PROCEDURE, GUIDELINE or TECHNICAL_BASELINE), `PolicyVersion` (body, effective and review dates, approval via `RecordVersion`), `PolicyAcknowledgement`, `PolicyControl` | New | G5, G6 |
| Controls | `Control` | Existing, extended (section 4.3) | G9 |
| Frameworks | `Framework` (kind FRAMEWORK, REGULATION, CONTRACTUAL or INTERNAL), `FrameworkVersion` (licence metadata, status per ADR-015), `FrameworkApplicability` (per organization, with justification and scope) | New | G10 |
| Framework requirements | `FrameworkRequirement` (identifier, title and description nullable by licence, parent, category, applicability criteria, source reference), `RequirementSuccession` (old → new on version change) | New | G10 |
| Control mappings | `ControlRequirementMapping` (coverage FULL, PARTIAL, SUPPORTING, NONE, NOT_APPLICABLE or PENDING_VALIDATION, rationale, reviewer, approval date, `RecordVersion`) | New | G10 |
| Control tests | `ControlTestPlan` (frequency, procedure, population and sampling method), `ControlTest` (`TST-`; period, sample, expected and actual results, tester, independent reviewer, separate design and operating conclusions), `ControlTestResult` (append-only) | New | G12 |
| Evidence | From E3 ([PR #6](https://github.com/markflax/CyberRR/pull/6)): `Evidence`, `EvidenceVersion` (append-only; exactly one of a file, a note or an external link; SHA-256; classification that cannot fall), `StoredFile`, `FileBlob`, `FileScanResult`, and `EvidenceLink` (`subjectType` plus one nullable foreign key per subject; `role` = purpose; `required`; `subjectVersion`). G4 adds: an `EVD-` number, catalog fields, review, expiry, and arcs to control, requirement, control test, assessment, response, vendor, audit request, finding, remediation action and policy version. G23 adds `EvidenceAttestationDetail` (issue and expiry dates, scope, limitations, for SOC reports and certificates) | E3 built the shared layer; extended later | E3, G4, G23 |
| Exceptions | `Exception` and its 15 related tables | Existing, unchanged lifecycle. Gains evidence links, comments, vendor and asset links on scope items, an optional `policyVersionId`, and remediation actions | G3, G4, G5, G11 |
| Audit engagements | `AuditEngagement` (`AUD-`), `AuditRequest` (`REQ-`, the provided-by-client tracker), `AuditorAccessGrant` (time-boxed, scoped), findings of kind AUDIT, `ManagementResponse` | New | G30 |
| Regulatory obligations | `FrameworkRequirement` of a REGULATION framework, plus `ObligationDetail` (regulator, jurisdiction, recurring deadlines) and `ObligationDeadline` | New | G10 |
| Threat intelligence | `MonitoringSignal` (source, observed at, subject by exclusive arc to vendor, asset or control, severity, confidence, verification status), `ThreatIndicatorRef` (CVE id, KEV flag) | New | G20, G25 |
| AI recommendations | `AiRecommendation` (`AIR-`; target by exclusive arc, proposed change as JSON, cited sources, model, status DRAFT, ACCEPTED, REJECTED or EXPIRED, decided by a human), `AiInteraction` (prompt and response log, append-only, retention), `ApprovedModel` | New | G36–G38 |
| Approval records | `WorkflowDefinitionVersion`, `WorkflowInstance`, `ApprovalStep`, `ApprovalDecision` (append-only, binds `RecordVersion` and hash, SoD CHECK), `ApprovalDelegation` | New. `ApprovalRequest` and the exception step tables stay | G5, G6 |
| Audit events | `AuditEvent` | Existing. Gains `actorType` (USER, SYSTEM, INTEGRATION; AI never acts) and `serviceIdentity` | G6 |
| Notifications | `NotificationRule`, `Notification` (in-app), `NotificationDelivery` (attempts, dedupe key), `UserNotificationPreference` | New | G6 |
| (Reporting) | `ReportSnapshot`, `ReportSnapshotSection` (append-only, `metricsVersion`), `ReportTemplate`, `ReportSchedule`, `ReportRun` | New. `PositionSnapshot` stays | G27, G32 |
| (Platform) | `Job`, `JobRun` (idempotency key, lock, outcome), `IntegrationConnection` (secret *reference* only), `SyncRun`, `ExternalRecordRef` (dedupe) | New | G6, G20 |

### 4.3 How existing code evolves without breaking records

| Existing | What changes | What never changes |
|---|---|---|
| `Risk` | New link tables (assets, processes, vendors), an origin link to the finding or exception that proposed it, and optional factor ratings through its assessments | Scores change only through an approved assessment (ADR-008). Unassessed stays null. Closing a finding or exception never closes a risk |
| `RiskAssessment` and `AssessmentControl` | `AssessmentFactorRating` (velocity, persistence, proximity, threat capability, threat intent, vulnerability exposure, confidence) is optional and additive. `AssessmentControl.evidenceId` is optional next to the existing `evidenceReference` text. From G12, the wizard shows a control's latest reviewed test result beside the assessor's assertion, and `assessment/rules.ts` adds a submission issue when an asserted EFFECTIVE contradicts a newer INEFFECTIVE test, unless an override rationale is given (unit tested, **new drafts only**) | Approved assessments are immutable and never recalculated. Residual is assessed, never derived |
| Scoring (`ScoringModelVersion`) | 3×3 and 4×4 become **separate scoring models**. The "five levels" rule in `methodology/rules.ts` becomes "same level count as the model's current version", so a model's shape never changes under it. The appetite score cap becomes the model's maximum score. One active model per organization for risks (decision M11). Prioritization is a separate versioned rule set; it never changes a score | `calculationRule = LIKELIHOOD_X_IMPACT` and `impactAggregation = MAX` stay the defaults. Every stored score keeps its version. No recalculation |
| `Control` | Additive nullable columns: domain, category, control type, operator, business owner, key control, SOX relevance, frequency, testing frequency, implementation description, maturity, evidence requirements. Applicability joins (business unit, asset, region, legal entity). `ControlCompensation`, `PolicyControl` and `ControlRequirementMapping`. `nature` and `automation` already match the spec's preventive/detective/corrective and manual/automated/hybrid | Existing columns and `controlCode` are kept. New fields start empty and are shown as "not recorded", never defaulted. Effectiveness asserted on past assessments and exceptions stays as recorded: those are judgments made at that time, and test results are separate facts |
| `ApprovalRequest` | Stays the approval table for risk assessments, with its constraints. My Work and the approvals inbox read it through an adapter. Moving risk-assessment approvals onto the engine (for multi-stage approval) is optional later, for new submissions only | No migration of decided rows. Constraints untouched |
| Exception tables | Keep their lifecycle (`exception-v2`), routing (`ExceptionPolicyVersion`), steps and decisions. They gain evidence through `EvidenceLink` and the shared `Comment` (both from E3). `ExceptionDocument` keeps the Phase 1 text references as part of approved-version content (ADR-020). They also gain vendor and asset references on `ExceptionScopeItem` (nullable, alongside the existing text), `policyVersionId` (nullable, alongside the existing policy reference text), remediation actions (G11), reminders (G6), and policy and category administration on the shared proposal service (later) | Version binding, read-time validity, append-only decisions, periods and acceptance records |
| `RiskAcceptanceRecord` | Generalized: `exceptionId`, `exceptionVersionId` and `policyVersionId` become nullable. New nullable `riskId`, `vendorId` and `recordVersionId`. CHECK `RiskAcceptanceRecord_subject_exactly_one`. Used for vendor approval with unresolved risks (G22) and for Accept-strategy risks (backlog) | Existing rows unchanged, still append-only. Dropping NOT NULL is metadata-only in PostgreSQL |
| `AuditEvent` | Adds `actorType` (default USER) and `serviceIdentity`. A metadata-only `ADD COLUMN` with a constant default does not rewrite rows or fire the update trigger | Append-only. No update or delete path. Not described as tamper-proof |
| `SavedView` | Adds `module` (default `risks`), validated per module by that register's filter schema, plus optional column selection | Personal views, validated on read, no stored access |
| `PositionSnapshot` | Stays readable and comparable within the same `metricsVersion`. New multi-domain snapshots are separate tables | Append-only. Never recalculated |
| `dashboard/metrics.ts` | Its definitions move into the metric registry (G8) under the risk domain, with the same keys, so existing snapshots still compare | The drill-down-through-the-same-filter rule |
| Navigation | Control Assurance items move into Blade 3 with the same URLs (`/controls`). The disabled Board Reporting and Emerging Risks items become Blade 4 and 5 tabs. `/dashboard` stays, as the Risk Posture tab | No dead links. Old URLs keep working (redirect where a page moved) |

### 4.4 Migration rules (every phase)

1. Additive only:
   - new tables
   - nullable columns, or columns with a constant default
   - new CHECKs added `NOT VALID` and then validated once existing rows comply
   - enum values in their own migration before use
2. No `DROP` of a table or column holding data without Mark's approval (destructive). A superseded table is kept read-only until then.
3. Backfills are idempotent and part of the migration, as the exception categories and policy backfills were.
4. Each migration ships `prisma/rollback/<migration>.sql`, applied and verified on `cyber_risk_test`.
5. Each phase adds a **record-preservation integration test**: seed, hash the existing tables' business columns, migrate, re-hash, compare. This is criterion 13.
6. New constraint names go into `db-protections.ts` and `security.test.ts`. New append-only tables are revoked for `crip_app` and listed in `APPEND_ONLY_TABLES`.
7. `scripts/remove-demo-data.ts` gets the new tables, in dependency order.

---

## 5. Shared services (built once)

Each service lives in `src/server/platform/<service>/` (cross-cutting) or `src/server/domains/<domain>/` (owning a record type). Pure parts are separate files.

### 5.1 Record registry and access dispatcher (G2)

`platform/records/registry.ts` maps each record type to its owning domain's adapter:

- `label`
- `href`
- `canView(ctx, id)`
- `visibilityWhere(ctx)`
- `search(ctx, q)`
- `listRelated(ctx, id)`

Shared services (evidence links, comments, approvals, notifications, search, My Work, AI retrieval) call the adapter, never the table. **This is the single place where "can this person see this record" is answered for cross-cutting features.** A missing adapter is a type error, so no record type can be attached without an access rule.

### 5.2 Scoped access (G1)

- `UserScopeAssignment` (user → business unit, legal entity or region, with a reason) narrows `any` grants to records in the assigned scope. Party access always remains.
- Organization-wide roles (CISO, cyber risk manager, internal auditor, platform administrator for configuration) are unscoped by default.
- Applied in `riskVisibilityWhere`, `exceptionVisibilityWhere` and every new domain's visibility function, and therefore in lists, exports, counts, metrics, search and AI retrieval.
- This replaces exception phase E5 and resolves D5 for risks (decision M4).

### 5.3 Workflow and approval engine (G5)

- **Fixed in code:** the lifecycle states and allowed transitions of each record type stay pure, versioned tables in code (as `exception-v2` and `workflow/lifecycle.ts` are today), because domain guards differ per type.
- **Configurable data:** a `WorkflowDefinitionVersion` holds a Zod-validated JSON document per record type with:
  - approval stages, sequential or parallel
  - conditional routing (rating, appetite status, tier, framework, amount, flags)
  - eligible roles or named-party approvers
  - approval-authority thresholds
  - required fields per state (keys checked by the domain's rules)
  - SLA days
  - escalation targets
  - segregation-of-duties rules (which parties may never decide)

  Definitions go through ADR-015 proposals: proposed, approved by someone else, superseded. This amends ADR-010.
- **Runtime records:**
  - `WorkflowInstance`: subject arc, definition version, state, `rowVersion`
  - `ApprovalStep`: bound to a `RecordVersion` and its hash, with status and `slaDueAt`
  - `ApprovalDecision`: append-only, with denormalized requester, submitter and assessor ids and a CHECK, as `ExceptionApprovalDecision` has
  - `ApprovalDelegation`: time-boxed, audited, and the delegate is checked for segregation of duties
- **Rules:** a material change creates a new `RecordVersion` and invalidates open steps, as exceptions do. There is no bulk approval anywhere.
- **Users:** policies (G5), framework mappings (G10), SoA (G13), templates (G14), assessments (G15), finding acceptance (G16), vendor lifecycle (G22), contract reviews (G24), board snapshots (G31) and AI recommendations (G37).

### 5.4 Evidence library (E3 → G4)

- One `Evidence` record can be linked to many controls, requirements, tests, assessments, vendors, exceptions and audit requests (criterion 5).
- **Purpose lives on the link.** `EvidenceLink.role` and `required` say what a document is for on that record. One evidence item can therefore be, for example, "control validation" on an exception and "operating evidence" on a control. Each subject adapter validates its own role values.
- **Access:**
  - you see evidence when no version is above your clearance and your scope allows it, or you uploaded it (ADR-020); G4 adds the evidence owner
  - linking needs view access to both sides
  - a subject page shows "N linked evidence items not visible to you" rather than hiding the fact (ADR-018 decision 8 pattern)
- **History:** versions are append-only. Review status and reviewer are on the version, and the reviewer is never the collector. Expiry, retention and legal hold are derived when read. There is no physical delete path.
- **Uploads:** E3's `FileStore`, scanner, type sniffing, `attachment` downloads and audit of every upload and download.

### 5.5 Findings and remediation actions (G11)

- **One `Finding` register** for every source: assessment, control test, vendor, audit, monitoring or manual. It records severity, root cause, affected assets, related controls, business impact, recommendation, owner and target date.
- A finding can **create or link** to:
  - a risk (a human-reviewed proposal that creates a Draft risk through `insertNewRisk`)
  - a deficiency (it is one, by kind)
  - remediation actions
  - an exception (opens the exception wizard pre-linked)
  - a vendor risk (a risk linked to the vendor)
- The same "propose a risk" service also delivers the exception plan's E2 remainder (draft risk from an exception).
- **`RemediationAction`** generalizes the treatment pattern: the original due date is kept, every change is recorded with a reason, completion is self-reported and then independently validated (service and database), dependencies cannot form a cycle (pure check), and cost and estimated risk reduction are labelled as estimates.

### 5.6 Control library and frameworks (G9, G10, G12, G13)

- Master controls are independent of frameworks.
- Mappings are many-to-many with coverage, rationale, reviewer and approval.
- **Effectiveness is shown in separate columns, never merged into one compliance figure:** coverage (mapped), implementation (status), testing (latest reviewed design and operating results), evidence completeness and conclusion.
- Overall effectiveness comes from a pure rule over the latest reviewed design and operating results (the worse of the two; NOT_TESTED if either is missing). It is labelled as a project default.

### 5.7 Scheduler, notifications and My Work (G6)

- **Scheduler:**
  - `npm run jobs:run` is an idempotent CLI with a PostgreSQL advisory lock, run by an external scheduler (cron or a container job), under a system actor (`actorType = SYSTEM`, `serviceIdentity = "scheduler"`)
  - `Job` and `JobRun` record each run
  - jobs record facts and create reminders and review tasks; they never decide (decision M6)
- **Notifications:**
  - in-app inbox, preferences and `dedupeKey` per rule, subject and window
  - email and Teams adapters exist but stay disabled until Mark approves sending data off the machine
- **My Work:** the existing `/workspace`, renamed and widened. It shows assigned assessments and questions, approvals (all three approval tables through adapters), findings, remediation actions, evidence requests, policy acknowledgements, tests due and upcoming deadlines, each list read from its owning service.

### 5.8 Global search (G7)

- PostgreSQL built-in full-text search: generated `tsvector` columns with GIN indexes on searchable tables. No extension and no new dependency.
- The search service fans out to each registry adapter's `search(ctx, q)`, so visibility, scope and clearance are applied by the owning domain.
- Results never include hidden records, or counts of them. A command palette (backlog item 10) is the entry point.
- Searches are not audited (consistent with reads), but the query text is never logged.

### 5.9 Metric registry and global filters (G8)

- Each domain registers metrics with key, label, kind (actual, estimate, target, unavailable), definition, calculation, source, period, last-updated time, and a **filter in that domain's own filter schema**. Every number therefore drills down to its register through the same query.
- A **generic reconciliation test** iterates the registry and asserts metric value = register row count for the demo organization (criterion 7).
- Global filters are one Zod schema mapped to each domain's filters:
  - date range and reporting period
  - business unit, legal entity and geography
  - risk category, severity and owner
  - control domain and framework
  - vendor tier
  - assessment type
  - remediation status

  A filter that does not apply to a widget is shown as "not applied", not silently ignored.
- The in-house chart kit is SVG with a table fallback, text labels and patterns, and never colour alone.

### 5.10 Integration framework (G20) and AI gateway (G36)

See section 11.

---

## 6. Overlap with the remaining exception management phases

### 6.1 Recommendation

| Exception phase | Recommendation | Where it goes |
|---|---|---|
| E2 remainder (draft risk from an exception; separate renewal draft) | **Fold** the draft-risk part into the shared "propose a risk" service. Keep the separate renewal draft in the exception track as a small follow-up | G11 |
| **E3 evidence ([PR #6](https://github.com/markflax/CyberRR/pull/6))** | **Merge as built.** It already is the shared file store, evidence library and comment table (6.2). G4 extends it additively | E3, then G4 |
| E4 control testing and remediation | **Fold.** Control testing is the Blade 3 feature for every control, and remediation actions are shared. The exception-specific rule (a failed *required* compensating control flags the exception and its linked risks for reassessment) ships with control testing | G11, G12 |
| E5 business-unit scoping | **Fold**, and widen to risks and every new module (M4) | G1 |
| E6 dashboard and reporting | **Fold.** The exception overview is the first consumer of the metric registry (G8). Exception saved views come with the shared record kit (G2). Exception snapshots and "valid on date D" come with reporting snapshots (G27). The printable exception report comes with the report builder's printable output (G32). The My Workspace widget comes with My Work (G6) | G2, G6, G8, G27, G32 |
| E7 notifications | **Fold** into the shared scheduler and notifications. Exception expiry, review and SLA reminders are the first notification rules | G6 |
| E8 administration | **Split.** Policy and category administration uses the shared proposal service and ships as a small exception PR after G5. The policy library and framework catalogs are Blade 3 (G5, G10). Custom fields are deferred | after G5, G10 |
| E9 connectors, AI and hardening | **Fold** into the integration framework, Blade 5 and final hardening | G20, G36–G38, G41 |

Result: after E3 merges, the exception track has only two small items of its own (the separate renewal draft, and policy and category administration). Everything else is delivered once for the whole platform.

### 6.2 Phase 3 as built ([PR #6](https://github.com/markflax/CyberRR/pull/6), ADR-020)

Guidance went to the coordinator on 2 December 2026, before this plan was written. Phase 3 took the preferred route and built the shared layer directly. **G4 is therefore purely additive: no data migration and no copy of exception documents.**

| Plan guidance | As built | Effect on the platform |
|---|---|---|
| Subject-agnostic, append-only `StoredFile`, with scan results as separate rows | `StoredFile`, `FileBlob` (bytes) and `FileScanResult`, all append-only. Random storage keys | Reused as is. A Blob backend later is a new `FileStore` implementation |
| Shared file module and one subject-agnostic upload | `src/server/files/` (store, scanner, sniffing, policy, multipart, upload). `uploadFile` returns a file id | Reused by every module |
| Origin check in `apiHandler`; shared Markdown | Done (`apiHandler`, `src/lib/markdown.ts`, `src/components/Markdown.tsx`) | Reused |
| Purpose and required flag on `ExceptionDocument` | **Deviation, accepted:** purpose (`role`, holding `ExceptionDocumentKind` values) and `required` are on `EvidenceLink`. `ExceptionDocument` keeps only the Phase 1 wizard's text references, which are part of approved-version content and stay as "Supporting references" | Better for the platform. Purpose belongs to the link, so one evidence item can serve different purposes on different records. `role` is a plain string that each subject adapter validates, so no exception enum leaks into other modules |
| File facts on the version | `EvidenceVersion`: exactly one of file, note or external link; SHA-256; classification (a trigger stops it falling); change note | Reused. G4 adds review fields |
| Shared append-only `Comment` with an exclusive arc | Done, with `exceptionId` as the only subject and a correction reference to a comment on the same subject | Each module adds one nullable column |
| Generic audit names; append-only tables in `db-protections.ts` | `file.uploaded`, `file.downloaded`, `file.upload_refused`. Protections registered | Reused |
| Reusable completeness check | Derived from a category's `doc:KIND` requirements: present, unscanned, reference only or missing | G4 generalizes it to "required roles on a subject" |

**Extension seam.** A new subject type takes one `EvidenceSubjectType` value (in an enum-only migration), one nullable foreign key on `EvidenceLink` with its own unique index (as `@@unique([evidenceId, exceptionId])` today), the CHECK extended, and one adapter in `src/server/domains/evidence/subjects.ts`.

**Points for G4 to settle:**

- **Classification floor.** A version may never be classified below a record it is linked to. Linking an existing item to a more sensitive record must either be refused with a clear message, or require a new version at the higher classification. Raising it silently is not allowed.
- **Two registries.** The registry in G2 should absorb or wrap `subjects.ts` rather than run alongside it.
- **The cost of separating upload from linking.** Upload and link run in separate transactions (ADR-020 decision 12). Unreferenced files therefore need an administrator report once volumes grow. Removing them would be a migrator-role procedure that needs Mark's approval, because files are append-only.

### 6.3 Changes to the exception plan

- The exception plan's section 7 Phases 4 to 9 are superseded by this plan's mapping (6.1).
- `EXCEPTION_MANAGEMENT.md` and `PRODUCT_BACKLOG.md` rows E4 to E9 are updated in G0 to point at the G phases.
- Exception decisions D7 to D10 are replaced by M6, M9 and M10. D11 is satisfied by generalizing `RiskAcceptanceRecord` in G22.

---

## 7. Navigation: the five blades

- Each blade is a navigation group with one parent item whose children are its tabs (the existing `NavItem.children`).
- Every tab has its own path, because the active state is matched by pathname.
- Tabs that show a shared register use a preset path, as `/exceptions/mine` does today.
- A tab appears only in the phase that makes it work.

| Blade (group) | Tab → path (phase) |
|---|---|
| **Automated Risk Assessments** | Overview `/assessments` (G18) · All Assessments `/assessments/all` (G15) · Assessment Templates `/assessments/templates` (G14) · Assessment Campaigns `/assessments/campaigns` (G18) · Assessment Builder `/assessments/builder` (G14) · Quantitative Analysis `/assessments/quantitative` (G19) · Scheduled Assessments `/assessments/scheduled` (G18) · Assessment Findings `/assessments/findings` (G16, Findings preset) · Assessment History `/assessments/history` (G15) · Configuration `/assessments/configuration` (G17) |
| **Third-Party Risk Management** | Overview `/vendors` (G25) · Vendor Inventory `/vendors/inventory` (G21) · Vendor Intake `/vendors/intake` (G22) · Due Diligence `/vendors/due-diligence` (G23) · Questionnaires `/vendors/questionnaires` (G23) · Vendor Assessments `/vendors/assessments` (G23) · Contract Reviews `/vendors/contracts` (G24) · Continuous Monitoring `/vendors/monitoring` (G25) · Fourth-Party Risk `/vendors/fourth-party` (G25) · Findings and Remediation `/vendors/findings` (G23, preset) · Vendor Exceptions `/vendors/exceptions` (G23, exception register preset) · Offboarding `/vendors/offboarding` (G24) · Reporting `/vendors/reporting` (G28) |
| **Policy and Control Mapping** (absorbs Control Assurance) | Overview `/controls/overview` (G12) · Policy Library `/policies` (G5) · Control Library `/controls` (existing; G9) · Framework Library `/frameworks` (G10) · Framework Mapping `/frameworks/mapping` (G10) · Statement of Applicability `/soa` (G13) · Control Assessments `/controls/assessments` (G15, Assessments preset for the control-effectiveness template) · Control Testing `/controls/tests` (G12) · Evidence Library `/evidence` (G4) · Control Deficiencies `/controls/deficiencies` (G12, Findings preset) · Policy Exceptions `/policies/exceptions` (G9, exception register preset) · Compliance Obligations `/obligations` (G10) · Change History `/controls/history` (G9, audit filtered to Blade 3 record types) |
| **Compliance Dashboards and Reporting** (absorbs Board Reporting) | Executive Overview `/reporting` (G28) · Board Dashboard `/reporting/board` (G31) · Risk Posture `/dashboard` (existing; G28 moves it into the blade) · Framework Compliance `/reporting/frameworks` (G29) · Audit Readiness `/reporting/audits` (G30) · Control Effectiveness `/reporting/controls` (G29) · Third-Party Risk `/reporting/vendors` (G28) · Exceptions `/exceptions/overview` (G8) · Remediation `/reporting/remediation` (G28) · Regulatory Obligations `/reporting/obligations` (G29) · Report Builder `/reporting/builder` (G32) · Scheduled Reports `/reporting/scheduled` (G32) |
| **AI and Advanced Analytics** (absorbs Emerging Risks) | Intelligence Overview `/intelligence` (G33) · AI Risk Analyst `/intelligence/analyst` (G37) · Emerging Risks `/intelligence/emerging` (G33) · Predictive Analytics `/intelligence/forecasts` (G39) · Risk Correlation `/intelligence/correlation` (G34) · Scenario Analysis `/intelligence/scenarios` (G35) · Threat Intelligence `/intelligence/threats` (G33) · Remediation Prioritization `/intelligence/prioritization` (G34) · Executive Insights `/intelligence/insights` (G33 rule-based; AI drafts from G38) · AI Recommendations `/intelligence/recommendations` (G38) · AI Governance `/intelligence/governance` (G36) · Model Configuration `/intelligence/models` (G36) |

Risk Management (the register and Exception Management) and Governance (Approvals, Audit History) stay. The Overview group keeps My Work, Position Snapshots and a link to the Executive Overview.

**Every blade gets the spec's user experience list through the shared record kit (G2):**

- overview dashboard
- searchable, filterable register with configurable columns, saved views and export
- create action
- standard detail tabs: Overview, Relationships, Evidence, Workflow, Remediation, History
- related records, activity, comments and evidence attachments
- bulk actions only where safe (reassign, remind; never approve)
- contextual help, and empty, loading and error states
- permission-aware actions

---

## 8. Phases

### 8.1 Exit criteria for every phase

These come from the repository rules:

- data persists, and migrations are additive with rollback SQL and the record-preservation test (section 4.4)
- authorization is on the server and tested on the allowed path and on refused paths: wrong role, wrong organization, out-of-scope business unit, clearance, self-approval and stale `rowVersion`
- every mutation and export is audited in the same transaction
- Zod validates at the service boundary, and errors show next to the field
- unit, integration and (for flows) Playwright tests pass; `npm run verify` and `PLAYWRIGHT_CHANNEL=chrome npm run test:e2e` are green, in CI from G0
- fictional demo data is seeded through the services in the demo organization, and the removal script is updated
- docs are updated: the domain doc, `DATABASE_SCHEMA.md`, `SECURITY.md`, `THREAT_MODEL.md`, `USER_GUIDE.md`, `IMPLEMENTATION_STATUS.md`, `KNOWN_LIMITATIONS.md`, `PRODUCT_BACKLOG.md`, and an ADR where a reader would ask why
- navigation is enabled only for what was built, and the milestone report states results as they are

**Criteria 11 (permissions on both frontend and backend), 12 (audit), 13 (migrations preserve records), 14 (tests) and 15 (demo labelled) are checked in every phase** and are not repeated below. Each phase names its blade criteria.

**Split rule:** if a phase grows beyond one reviewable PR, split it into an "a" PR (schema, service and read paths) and a "b" PR (editing UI and the remaining flows). Each half is still a vertical slice with tests.

### 8.2 Stage A: Foundations

**G0. CI, baseline docs and platform ADR**
- Scope:
  - GitHub Actions running lint, typecheck, unit tests, integration tests against a PostgreSQL 16 service container with both roles, a Playwright smoke run, and `npm audit` (backlog item 11)
  - fix the documentation drift listed in 2.7
  - ADR "Integrated GRC platform on shared services" (section 3)
  - update the exception plan and backlog mapping (6.3)
- Migrations: none.
- Tests: the existing suites, run in CI.
- Done when: a PR shows a green CI check and the docs match the code. Criteria: 14.

**G1. Roles and scoped access**
- Scope:
  - new `RoleKey` values: `CONTROL_TESTER`, `VENDOR_MANAGER`, `PROCUREMENT`, `PRIVACY_OFFICER`, `EXTERNAL_AUDITOR`, `VENDOR_RESPONDENT` (M3). Labels: "Platform administrator" for `SYSTEM_ADMINISTRATOR`, "Risk analyst" for `SECURITY_ANALYST`
  - permission grants split into per-domain files composed into the one table, still exhaustively tested
  - `UserScopeAssignment` with its administration on the user page (reason required, audited, no self-change)
  - scope applied to risk and exception visibility, exports, counts, dashboard metrics and My Workspace
  - external roles get no internal grants (they are wired in G26 and G30)
- Migrations: `…_platform_role_enums` (enum only), then `…_user_scope`.
- Tests:
  - unit: the permission table rows for new roles; scope evaluation
  - integration: an out-of-scope risk or exception returns not found; export and count match the list; party access survives scoping; scope changes are audited
  - e2e: a regional user sees only their region
- Done when: business-unit, legal entity and region boundaries hold everywhere risks and exceptions are read. Criteria: 11.
- **Delivered** (see ADR-022 in `DECISION_LOG.md`). Differences from this text: scope is applied inside `riskVisibilityWhere`, `exceptionVisibilityWhere`, `canViewRisk` and `canViewException`, so it reaches every caller; the organization-wide audit history and snapshots are refused to limited users rather than filtered; a limited user cannot create or move a record outside their scope; the grant files are `grants/{risk,exception,platform}.ts`.

**G2. Shared record kit**
- Scope:
  - record registry and access dispatcher (5.1), absorbing or wrapping E3's evidence subject adapters (`domains/evidence/subjects.ts`) so there is one seam
  - comments in the record kit, using E3's shared `Comment` table
  - `src/components/record/` (summary header, standard tabs, related-records panel, activity merged with comments) and `src/components/register/` (filter panel, chips, sort headers, paging, column chooser, bulk-action bar, export button), extracted from the risk and exception pages without changing their behaviour
  - `SavedView.module` and column selection, giving exception register saved views (from E6)
- Migrations: `SavedView.module` (default `risks`), `columns`.
- Tests:
  - unit: saved view validation per module
  - integration: a view never grants access; the registry refuses an unknown type; comments are append-only
  - e2e: the risk and exception registers behave exactly as before; save and apply an exception view
- Criteria: 1 (shared UX baseline), 11.
- **Delivered** (see ADR-023 in `DECISION_LOG.md`). Differences from this text: the evidence subject adapters are absorbed into the record adapters (`domains/<domain>/record.ts`) and `subjects.ts` dispatches through the registry; comments also apply to risks, which needed a `Comment.riskId` arc, a `risk.comment` permission and a same-organization trigger in the migration; saved view names are unique per user and register (the unique index was replaced); the exception Related Records tab now hides risks the viewer cannot see; the bulk-action bar is not built because no bulk action is safe yet (ADR-011); registry search and `listRelated` have no screen until G6 and G7; the migration is `20261206000000_record_kit` with a rollback and the record-preservation test in `tests/integration/record-kit.test.ts`.

**G3. Organization context and inventory**
- Scope:
  - administration screens for legal entities, regions and business units (a backlog gap)
  - `Asset` (including applications) and `BusinessProcess` with crown-jewel flag, data classification, owners, scope and provenance
  - CSV import using the risk import pattern
  - links: `RiskAsset`, `RiskProcess`, and `ExceptionScopeItem.assetId` (nullable, next to the text identifier)
  - asset detail page with related risks and exceptions
  - CMDB sync is G40, not here
- Migrations: `…_inventory`.
- Tests:
  - integration: scope and clearance on assets; import all-or-nothing; linking needs view access to both sides
  - e2e: create an asset and link it to a risk
- Criteria: 1, 11.
- **Delivered** (see ADR-024 in `DECISION_LOG.md` and `INVENTORY.md`). Differences from this text: there are two migrations, `20261207000000_inventory_enums` (new enum types and `CounterKind` values, which cannot be used in the transaction that adds them) and `20261207000100_inventory`, with a rollback and the record-preservation test in `tests/integration/inventory.test.ts`; the structure screens need `config.manage` and organization-wide access, create and rename only (no deletion) and carry no `rowVersion`; `BusinessProcess` adds stated criticality and recovery objectives and a `ProcessAsset` link; only assets have a CSV import (business processes do not); `ImportBatch` gains a `module` column; assets and processes are registered record types with comments, saved views (`assets`, `processes`) and CSV exports; risk links are audited on the risk and process to asset links on the process, so the asset's history does not show them; a retired record refuses new links; five `inventory.*` permissions; a new "Organization Context" navigation group holds Asset Inventory and Business Processes, because the blade table does not place them; `scripts/remove-demo-data.ts` also removes user scope assignments, which it previously failed on.

**G4. Shared evidence library: catalog, reuse and review**
- Depends on: E3 ([PR #6](https://github.com/markflax/CyberRR/pull/6)) merged. It extends E3's tables; nothing is copied or migrated.
- Scope:
  - new `EvidenceSubjectType` values with their `EvidenceLink` columns, unique indexes, CHECK and subject adapters: `CONTROL` and `ASSESSMENT_CONTROL` (risk assessment control). The policy version arc follows in G5, and each later subject adds its own arc in its phase
  - role values per subject in each adapter (for example design and operating evidence for controls). Exception roles stay the `ExceptionDocumentKind` values
  - catalog fields on `Evidence`, all nullable and shown as "not recorded" on existing rows: `EVD-` number (backfilled for existing rows in the migration), evidence type, source system, collection method, collected time, owner, reporting period, expiration date
  - review on the version: an append-only `EvidenceReview` row with status and reviewer, where the reviewer is never the uploader. Expiry is derived when read
  - the classification floor rule when linking existing evidence to a more sensitive record (6.2)
  - Evidence Library page (`/evidence`, the first Blade 3 tab): register with filters, saved views and export, and an evidence detail page listing every link the reader may see plus a count of hidden ones
  - reuse: link one existing item to several controls, or to a control and an exception
  - `AssessmentControl.evidenceId` (optional, next to the existing `evidenceReference` text)
  - completeness generalized to "required roles on a subject"
- Migrations: `…_evidence_subject_enums` (enum only), then `…_evidence_catalog` (columns, arcs, `EvidenceReview`, number backfill).
- Tests:
  - unit: the classification floor and completeness by role
  - integration:
    - E3's evidence rows and exception links are unchanged (record-preservation test)
    - reuse across two controls and an exception
    - linking refused without view access to either side
    - the hidden-count disclosure
    - reviewer separation of duties
    - expiry boundary
    - a link to a more sensitive record is refused or needs a re-classified version
    - IDOR (insecure direct object reference) attempts on download through the new subjects
  - e2e: upload once, then link the same item to a control and to an exception
- Criteria: 5, 12, 13.
- **Delivered** (see ADR-025 in `DECISION_LOG.md` and `EVIDENCE_LIBRARY.md`). Differences from this text: the migrations are `20261208000000_evidence_subject_enums` and `20261208000100_evidence_catalog`, with a rollback and the record-preservation test in `tests/integration/evidence-library.test.ts`; four `evidence.*` permissions (view, manage, review, export), and the control tester gains evidence review and party-scoped catalog editing; the review state on `Evidence` (`reviewStatus`, `reviewedVersion`) is a summary written only by triggers from `EvidenceReview`, null meaning not reviewed; the classification floor refuses the link (it never creates a version); a document is visible in the library to its uploader, its owner, or a person cleared for all versions who can see a record it supports; E3's frozen rule is extended so a document supporting a closed exception or a submitted assessment takes no new versions or supersession from any record; a control detail page (`/controls/<code>`) was built to hold control evidence, and controls have no comment thread (the registry's comment arc became optional); assessed controls are now saved in place so links to them survive draft saves, a control with linked evidence cannot be removed from the draft, and the chosen evidence is not carried into the next assessment; links to assessed controls are made only from the wizard, and the library page links to controls and exceptions; links cannot be removed; the navigation item is "Evidence Library" (section 2 called it "Evidence Repository"); the unreferenced-files report is not built and is in the backlog (removal would be a migration-role procedure needing Mark's approval); the "two registries" point was settled in G2.

**G5. Workflow and approval engine, with the Policy Library**
- Scope:
  - the engine (5.3) with `RecordVersion`, `WorkflowDefinitionVersion` (seeded defaults, proposal and approval per ADR-015), `WorkflowInstance`, `ApprovalStep`, `ApprovalDecision` and `ApprovalDelegation` (delegation used from G6)
  - first consumer: `PolicyDocument` and `PolicyVersion` with types, owner, classification, approval authority, audience, business units, geography, effective and review dates, publication status, and links to controls and exceptions
  - document versions bound to approval
  - a `POLICY_VERSION` evidence subject arc, so supporting documents attach to a policy version
  - change history
  - `Exception.policyVersionId` (nullable)
  - ADR amending ADR-010
- Migrations: `…_workflow_engine`, `…_policy_library`.
- Tests:
  - unit: routing for every condition; required fields per state; SoD rules; definition schema
  - integration: a stale version or hash is refused; self-approval is refused (service **and** database); a material change invalidates steps; definition proposer ≠ approver; decisions are append-only
  - e2e: draft, submit, approve and publish a policy, then link it to an exception
- Criteria: 11, 12.
- **Delivered** (see ADR-026 in `DECISION_LOG.md` and `POLICY_LIBRARY.md`). Differences from this text: three migrations, `20261209000000_policy_enums` (enum values must be committed before use), `20261209000100_workflow_engine` and `20261209000200_policy_library`, with rollbacks of the last two and a record-preservation test in `tests/integration/policy-library.test.ts`; the exception column is `deviatedPolicyVersionId`, because `Exception.policyVersionId` already holds the exception routing policy version; definitions support roles and a role taken from a fact (the version's approval authority), with conditions on facts, but not named individual approvers or numeric thresholds (a policy has no amounts); stages run in order and the steps of a stage in parallel; a material change to a version in review ends the run (withdrawn), invalidates its open steps and returns the version to draft, and an unchanged resubmission reuses the record version; one person decides at most one step of a run; escalation is shown, not sent, and `ApprovalDelegation` is recorded with its checks but not used until G6; decisions are made on the policy page, with waiting steps listed on the approvals page and no bulk approval; six permissions (`policy.view`, `policy.manage`, `policy.approve`, `policy.export`, `workflow.manage`, `workflow.approve`), 52 in total, and the executive gains `policy.approve` so a policy can name an executive approval authority; policies are organization-wide and not narrowed by G1 scope (a version's business units and geography describe applicability); evidence can be added to a version until it is approved and is not part of the hashed content; documents cannot be retired yet; the definition's SHA-256 is written by the service and checked for format, not recomputed, by the database; the navigation adds Policy Library under Control Assurance and Workflow Definitions under Administration; acknowledgement campaigns and review reminders stay in G6 as planned.

**G6. Scheduler, notifications and My Work**
- Scope:
  - `Job` and `JobRun`; `npm run jobs:run` (5.7); `AuditEvent.actorType` and `serviceIdentity`; `recordSystemAudit`
  - in-app notifications, preferences and the menu badge
  - first rules: exception expiry, review and approval SLA (from E7); workflow SLA and escalation; evidence expiry; policy review due
  - policy acknowledgement campaigns
  - My Work replaces My Workspace, keeping the URL, and adds exceptions and all approval sources
  - ADR amending ADR-016
  - email and Teams adapters behind disabled flags
- Migrations: `…_audit_actor_type`, `…_jobs_notifications`, `…_policy_acknowledgement`.
- Tests:
  - unit: dedupe keys and due-window calculations
  - integration: running the job twice creates nothing new; concurrent runs serialize; validity never depends on the job (exception expiry is still derived); delegation segregation of duties; the system actor cannot decide approvals
  - e2e: an approval appears in My Work with a notification
- Criteria: 12.
- **Delivered** (see ADR-027 in `DECISION_LOG.md` and `MY_WORK_AND_NOTIFICATIONS.md`). Differences from this text: a fourth migration, `20261210000300_approval_delegation_use` (who a decision was taken for, its CHECK, unique index and trigger change), kept separate so delegation rolls back on its own; delegation is used for policy approvals only, because risk and exception approvals keep their own routing (ADR-010, ADR-018); there is no `NotificationRule` table, the rules are code (`notification/rules.ts`) with a per-person preference per rule key; there is no `IntegrationConnection`, the email and Teams adapters read their settings from the environment, are off unless enabled and have not been run against Microsoft Graph; a run writes one `SYSTEM` audit event with its counts rather than one per notification; "review tasks" are reminders plus My Work lists, there is no task record; My Work has no findings, remediation actions, evidence requests, questions or tests due, because those modules do not exist yet; scheduled snapshot capture is not built (the ADR amends ADR-016 to say so); a new `job.view` permission (fifty-three permissions) for an administrator Scheduled Jobs page, and an actor-type filter and a System badge in the audit viewer; and a fix to the engine, which now refuses a person excluded from a step even when they would decide under a delegation.

**G7. Global search**
- Scope:
  - generated `tsvector` columns and GIN indexes on risks, exceptions, controls, policies, evidence and assets (further types join when built)
  - search service through the registry adapters
  - command palette (keyboard accessible)
  - result rows show only what the list would show
- Migrations: `…_search_vectors`.
- Tests:
  - integration: hidden, out-of-scope and other-organization records never appear and are never counted; injection-safe query parsing
  - e2e: search a risk number and open it
- Criteria: 11.
- **Delivered** (see ADR-028 in `DECISION_LOG.md` and `GLOBAL_SEARCH.md`). Differences from this text: one migration, `20261211000000_search_vectors`, with a rollback and a record-preservation test in `tests/integration/global-search.test.ts`; the generated columns call one IMMUTABLE function, `search_document`, which uses the `simple` configuration (no stemming or stop words) and treats punctuation as a word break so identifiers such as `CYB-2026-0001` split into searchable parts; business processes are indexed as well, because they were already a registry type; evidence documents became a registry record type (`EVIDENCE`, with find, view, related records, activity and search) so that search fans out through the registry for every listed type; policies are searched by number and title, not by policy text; a query is reduced to at most eight words of letters and digits, each matched as a word prefix, and the server builds the text-search query itself; each adapter reads ranked candidates in pages (up to 1,000 per type) through its own visibility filter until five visible ones are found, and nothing is counted; the palette fetches `POST /api/v1/search` rather than calling a server action (server actions run one at a time) or a GET (the query would be in URLs and logs); no new permission (still 53), since each type's own view permission and visibility decide; searches are not audited and the query is not logged; the palette also lists the pages of the person's menu, and it replaces the header box that searched only the risk register (each register keeps its own substring search).

**G8. Metric registry, global filters, chart kit and exception overview**
- Scope:
  - the registry (5.9), with the 15 risk metrics moved in unchanged (same keys and `METRICS_VERSION` behaviour)
  - global filter bar
  - SVG chart kit: bar, stacked bar, trend line, aging buckets, matrix with markers, accessible table fallback
  - the **exception overview** (`/exceptions/overview`, from E6): every metric with its definition and drill-down, numerator and denominator shown for ratios, unavailable metrics listed as unavailable, never zero
  - the exception Overview child is enabled
- Migrations: none.
- Tests:
  - unit: filter mapping per domain; chart scales
  - integration: **the generic reconciliation test** (every registered metric equals its drill-down count) runs from here on
  - e2e: click a metric and see the same number of rows
- Criteria: 7, 10 (definitions versioned).
- **Delivered** (see ADR-029 in `DECISION_LOG.md` and `METRICS_AND_DASHBOARDS.md`). Differences from this text: no migration; each domain registers its metrics in `domains/<domain>/metrics.ts` and `platform/metrics/registry.ts` lists the domains (risk, exception); every metric is a count, a ratio or an average of a filter in its register's own schema, counted through that register's query and visibility; the 15 risk metrics kept their keys, order, filters and calculations, and `METRICS_VERSION` stays `1fdc3e248840` (pinned by a unit test), while ratio, average and date-range metrics also include those fields in their domain's version; 19 exception metrics (14 counts, 3 ratios, 2 averages) and 4 listed as unavailable (compensating control failures, remediation completion, validity on a past date, a breakdown by policy); to make every drill-down a register view the exception register gained filters (legal entity, undecided requests, crown jewel, SOX, residual likelihood and impact, four date ranges, approved, ever authorized, minimum renewals, closure outcome) and the risk register a legal entity filter, all shown as chips; the global filters are date range (preset period or dates), business unit, legal entity, geography, risk category, severity and owner, while control domain, framework, vendor tier, assessment type and remediation status wait for their modules; a page offers only the controls its figures can use (the executive dashboard has no date range, since its figures are positions today) and every figure lists what it did not apply and why; the chart kit is server-rendered SVG with no library (bar, stacked bar with patterns, trend line, aging buckets, matrix with markers, each with a table fallback); the executive dashboard gained the filter bar, with its heat maps and category table filtered and linked accordingly and the hidden-by-access count kept organization-wide; the reconciliation test seeds a copy of the demo organization (the seed's body moved to `prisma/demo-organization.ts`) and checks every metric and every linked chart value as three kinds of user and with filters; no audit (reads) and no new permission (still 53).

### 8.3 Stage B: Policy and Control Mapping (Blade 3)

**G9. Control library v2 and Blade 3 navigation**
- Scope:
  - every spec control field (4.3), applicability joins, `ControlCompensation`, policy links
  - control detail page with the standard tabs: related risks, exceptions, evidence and policies
  - register with configurable columns, saved views, export and bulk owner reassignment
  - Blade 3 group created: Policy Library, Control Library, Evidence Library, Policy Exceptions preset, Change History
  - the Control Assurance group removed (its items moved)
- Migrations: `…_control_library_v2` (nullable columns, joins).
- Tests:
  - integration: existing controls unchanged (record-preservation test); `control.manage` versus view; key and SOX flags restricted to authorized roles
  - e2e: edit a control and see its relationships
- Criteria: 1, 13.
- **Delivered** (see ADR-030 in `DECISION_LOG.md` and `CONTROL_LIBRARY.md`). Differences from this text: one migration, `20261212000000_control_library_v2`, adds the twelve section 4.3 columns plus `createdById`, `updatedAt` and `rowVersion` (default 1, for stale-edit and bulk checks), `ControlApplicability` (one row per business unit, legal entity, region or asset, with a CHECK that the row names exactly the target its type says) and `ControlCompensation` (directional, with a rationale CHECK and a no-self CHECK), and a `control_integrity` trigger; key control and SOX relevance are nullable, so existing controls show "Not recorded", never "No"; three new permissions (56): `control.view` for exactly the roles that hold `risk.view` (which used to gate the library), `control.classify` for key control and SOX designation (CISO, risk manager, compliance manager, never a control owner), set only through a separate audited designation action with a rationale (create and edit refuse those fields), and `control.export`; `control.manage` keeps its holders; no applicability rows means "not recorded", not "applies everywhere"; compensation refuses self, duplicate, reciprocal and retired controls; policy links stay managed from the policy (`PolicyControl`, G5) and are shown read-only on the control, and `ControlRequirementMapping` waits for G10; the detail page's tabs are Overview, Relationships (risks, policies, exceptions, where it applies, compensating controls both ways), Evidence and History; bulk owner reassignment takes up to 100 controls, each with the row version on screen, and changes all or none with one audit event per changed control; the add-control form moved from the register to `/controls/new`; the blade is one group with one parent item whose 13 children are the section 7 tabs, five of them enabled (Policy Library, Control Library, Evidence Library, Policy Exceptions, Change History) and the rest disabled until their phases, with the shell treating the blade as open on any of its tabs' sections; Policy Exceptions is the exception register with a new `deviatesFromPolicy` filter fixed (exceptions naming a library policy version, not the free-text reference); Change History is the audit viewer restricted to the blade's record types and needs `audit.view`; the control domain global filter (G8) is not added yet, because no control metrics are registered; demo controls gained domains, types, frequencies, operators, designations, applicability and one compensating control.

**G10. Framework library, mapping and compliance obligations**
- Scope:
  - `Framework`, `FrameworkVersion` (licence metadata per section 10, ADR-015 status), `FrameworkRequirement` and `RequirementSuccession`
  - import: JSON or CSV in a documented format, and OSCAL catalogs for NIST, with a licence attestation step recorded in the audit
  - seeded public catalogs: NIST CSF 2.0 and NIST SP 800-53 Rev. 5 from NIST's published machine-readable sources (the source and version are verified during the phase)
  - `FrameworkApplicability` per organization (no hardcoded applicability)
  - `ControlRequirementMapping` with coverage classes, rationale, reviewer and approval through the engine; "Mapping is not evidence of compliance" on every display
  - REGULATION frameworks with `ObligationDetail` and deadlines (GDPR, HIPAA Security Rule and SEC disclosure references, as public text)
  - Framework Mapping matrix
- Migrations: `…_frameworks`.
- Tests:
  - unit: import validation; succession mapping; licence-content rules (licensed text never seeded)
  - integration: a control maps to several requirements of different frameworks; mapping approval segregation of duties; a superseded version keeps its mappings readable
  - e2e: map a control to a CSF and an 800-53 requirement
- Criteria: **4**.
- **Delivered** (see ADR-031 in `DECISION_LOG.md` and `FRAMEWORK_LIBRARY.md`). Differences from this text: two migrations, `20261213000000_framework_enums` (enum types and the `WorkflowRecordType` value `CONTROL_MAPPING`, kept on rollback like earlier enum migrations) and `20261213000100_frameworks` (eight tables, `mappingId` arcs on `RecordVersion` and `WorkflowInstance`, checks, triggers, partial unique indexes and revoked privileges, the default mapping approval definition backfilled for every organization, with a rollback that removes mapping runs and decisions with the mappings); five public catalogs are shipped as files built by `scripts/build-framework-catalogs.ts` and recorded with their source address, retrieval date and SHA-256: NIST CSF 2.0 (134 requirements) and SP 800-53 Rev. 5 (1,034, withdrawn controls left out) from NIST's OSCAL content pinned to a commit, the HIPAA Security Rule and the SEC cybersecurity disclosure rules (Form 8-K Item 1.05, Regulation S-K Item 106) from the eCFR, and the GDPR from the EU Publications Office (Official Journal text, open with attribution, corrigenda not included); they are not seeded into organizations by migration: an administrator adds one from the library and someone else activates it, as for any import (ADR-015); ISO, SIG, CAIQ and other licensed content is never shipped, and a fixed list of licensed publication names cannot be marked public domain or open; import accepts the documented CyberRR JSON format, CSV of requirements and OSCAL JSON catalogs, with a check, a preview with the succession and a file hash that the import must repeat, up to 900 KB and 5,000 requirements (the server action body limit is raised to 2 MB for this), so NIST's own 800-53 OSCAL file is too large for the page and the shipped catalog is used instead; customer-licensed content needs an attestation stored on the version (CHECK) and audited, and its text leaves only in a requirement export that asks for it; succession (unchanged, changed, replaced, withdrawn) is computed at import against the active version and mappings are never carried forward, so a superseded version's mappings stay readable and can only be retired; applicability is one decision per framework per organization with justification and scope; mappings use six coverage classes including "pending validation", which cannot be submitted; approval uses the engine with its own `CONTROL_MAPPING` definition (one review by a compliance manager, risk manager or CISO, 10-day target, CISO escalation), excluding the submitter, author and control owner in the service, engine and database, and refusing submission when no one could decide; "Mapping is not evidence of compliance" is on every page and panel showing a mapping, in the decision confirmation and in the export; obligations are allowed only on REGULATION requirements, with event-driven, recurring, fixed-date and retention deadlines whose due dates are set by a person and never computed; six permissions (62): `framework.view` (the holders of `control.view`), `framework.import`, `framework.manage`, `framework.map` (including control owners), `framework.approveMapping` and `framework.export`; Framework Library, Framework Mapping and Compliance Obligations are enabled in the blade and mapping steps appear on the Approvals page, in My Work and in reminders; frameworks and mappings are not yet record registry types (not in global search); the demo adds the five catalogs with applicability and seven mappings in different states.

**G11. Findings and remediation actions**
- Scope:
  - the shared `Finding` and `RemediationAction` (5.5); `RemediationDueDateChange`; dependencies
  - links to risks, controls, exceptions and assets
  - "propose a risk": a human creates a Draft risk from a finding or **exception** (E2 remainder), prefilled, linked, and starting unassessed
  - exception remediation plans are remediation actions linked to the exception
  - Findings and Remediation registers with presets
- Migrations: `…_findings_remediation`.
- Tests:
  - unit: dependency cycles; due-date rules; status transitions
  - integration: completion validation segregation of duties (service and database); the proposed risk is Draft and unassessed; linking needs access to both sides; the original due date is immutable (trigger)
  - e2e: create a finding, propose a risk, add an action, complete it and validate it
- Criteria: 2 (groundwork), 6 (groundwork).
- **Delivered** (see ADR-032 in `DECISION_LOG.md` and `FINDINGS_AND_REMEDIATION.md`). Differences from this text: two migrations, `20261214000000_findings_remediation_enums` (enum types, the `FINDING` and `REMEDIATION` identifier counters and the exception risk relationship `PROPOSED`, kept on rollback like earlier enum migrations) and `20261214000100_findings_remediation` (five tables with checks, triggers, partial unique indexes and revoked privileges; the rollback keeps every proposed risk and its exception link); the finding records a source (assessment, control test, vendor, audit, monitoring, manual) and a kind (finding or control deficiency) instead of the single kind of section 4.2, and the deficiency detail table waits for G12; finding statuses are Open, In Remediation and Closed only: Proposed waits for findings generated by assessments (G16), pending validation is shown per action, and Dismissed is not built; closing is manual, needs every action validated or cancelled and a reason, and never changes a linked risk; remediation subjects are findings and exceptions only (risk, vendor and audit request arrive with their phases) and risk treatments stay in `RiskTreatment`; an action is visible with its parent and to its owner; the owner cannot validate, cancel or move the due date of their own action and the person who reported completion cannot validate or reject it (service, CHECK and trigger); dependency cycles are refused by a pure check, under a per-organization advisory lock, and by a trigger; cost and risk reduction are labelled estimates and feed no score; proposing a risk needs `risk.create` plus `finding.manage` on the finding or `exception.edit` on the exception, writes the link on both records in one audited transaction, and the link cannot be removed; `PROPOSED` cannot be chosen when linking a risk by hand; a closed, rejected, revoked or withdrawn exception cannot get new actions or proposals; the Proposed exception link cannot be removed in the service and the finding one by the service and a trigger; six permissions (68): `finding.view`, `finding.create`, `finding.manage`, `finding.export`, `remediation.manage`, `remediation.validate`; control testers and auditors cannot record findings yet; Findings and Remediation Actions are enabled under Risk Management and Remediation Plans under Exception Management, with My Work lists; findings and actions are not yet record registry types (no global search or comments); no remediation reminders are sent; the server action body limit stays at 2 MB; the demo adds three findings, four actions and one exception plan action.

**G12. Control testing and deficiencies**
- Scope:
  - `ControlTestPlan`, `ControlTest` and `ControlTestResult`: design and operating results recorded separately; sample fields; tester; an independent reviewer who is never the tester or the control operator (service and database)
  - test due and overdue derived from frequency
  - a failed or ineffective result (after review) **creates** a CONTROL_DEFICIENCY finding with root cause, impact, affected frameworks (through mappings), compensating controls and a retest requirement, plus a remediation action
  - SOX deficiency classification (deficiency, significant deficiency, material weakness) can be *proposed* by testers and *finalized* only by roles granted `control.classifyDeficiency` (internal auditor or CISO; decision M3)
  - a failed **required compensating control** flags the exception and its linked risks for reassessment (from E4)
  - the risk wizard shows the latest test beside the assertion (4.3)
  - Control Testing, Control Deficiencies and Blade 3 Overview tabs
- Migrations: `…_control_testing`.
- Tests:
  - unit: effectiveness roll-up; due dates; the new assessment submission issue
  - integration: test → deficiency → remediation chain; reviewer segregation of duties; classification permission; exception reassessment flag; results append-only
  - e2e: record a failing test and see the deficiency and action
- Criteria: **6**, 8.
- **Delivered** (see ADR-033 in `DECISION_LOG.md` and `CONTROL_TESTING.md`). Differences from this text: two migrations, `20261215000000_control_testing_enums` (the test status and deficiency classification types and the `CONTROL_TEST` identifier counter, kept on rollback like earlier enum migrations) and `20261215000100_control_testing` (the plan, test, result and deficiency detail tables with checks, triggers, a partial unique index and revoked privileges, and four nullable or defaulted columns on assessed controls, assessments and exception controls); a control has at most one active plan, continuous and event-driven controls are not scheduled, and the next test is due one interval after the period end of the newest reviewed test under the plan (tests outside a plan do not move it); the overall result is a versioned project rule (`effectiveness-rollup-v1`, the worse of design and operation, Not tested when either is not tested) shown beside the two separate results, and a never-tested control counts as not tested; a test fails when either conclusion is Ineffective or Partially effective; the deficiency finding, its detail, the remediation action and the exception flags are created in the review transaction under `control.reviewTest` rather than `finding.create`, owned by the control owner or else the named remediation owner, classified Internal, with affected requirements and compensating controls stored as immutable snapshots; anyone with `control.test` may propose a classification and the tester who found the deficiency cannot finalize it; a required retest (the default) blocks closing the finding until a later reviewed test passes; the exception flag applies to exceptions that are not closed, rejected, revoked or withdrawn, and stays when a retest passes; the wizard's contradiction check applies to drafts started after G12 only (`controlTestCheck`), with a ten-character override rationale; four permissions (72): `control.planTests`, `control.test`, `control.reviewTest`, `control.classifyDeficiency`, which makes internal audit the first read-only role with change permissions; Overview, Control Testing and Control Deficiencies are enabled under Policy and Control Mapping, and controls gain Testing and Deficiencies tabs; tests and deficiencies are not yet record registry types (no global search or comments); no reminders are sent; the server action body limit stays at 2 MB; the demo adds the IT controls tester persona, three plans (one overdue with no test yet) and three tests (one passing, one failing with its deficiency and action, one awaiting review).

**G13. Statement of Applicability**
- Scope:
  - SoA built from an ISO/IEC 27001:2022 framework version: identifiers seeded, titles and text customer-supplied (section 10)
  - organization controls beyond Annex A can be added
  - entries record applicability, inclusion and exclusion justification, implementation status, linked evidence, owner, linked risks, review date and approval
  - published versions are `RecordVersion`s, immutable, with a diff between versions
  - CSV and printable export, audited
- Migrations: `…_statement_of_applicability`.
- Tests:
  - integration: a published SoA is immutable and reproducible byte-for-byte from its version; export authorization; licensed text excluded when the organization has not attested a licence
  - e2e: prepare, approve and export
- Criteria: 10.
- **Delivered** (see ADR-034 in `DECISION_LOG.md` and `STATEMENT_OF_APPLICABILITY.md`). Differences from this text: two migrations, `20261216000000_soa_enums` (the statement status, applicability and implementation status types and the `STATEMENT_OF_APPLICABILITY` workflow record type, kept on rollback like earlier enum migrations) and `20261216000100_statement_of_applicability` (statement, entry, risk link, evidence link and publication tables with checks, triggers, partial unique indexes and revoked privileges, nullable `soaId` on record versions and workflow runs with a third arc on their subject checks, and the default approval definition for existing organizations); the Annex A identifiers (93 controls under A.5 to A.8) ship as a separate identifiers-only catalog with a stricter loader rule than the public catalogs, which are unchanged; a statement is created only from an active ISO/IEC 27001 version, one per version, with an undecided entry per requirement without sub-requirements; a justification or implementation status that does not match the decision is refused rather than cleared; approval goes through the workflow engine with a default single CISO step excluding the submitter and everyone with an audited edit since the last publication, configurable to the compliance manager; submitting content identical to the latest published version is refused; each approval publishes `SoaPublication` version n+1 bound to the approved record version and hash, and exports and the version page read that stored content rather than rebuilding it; licensed titles, text and framework-entry descriptions are included only after a licence attestation on the framework version or on the statement (audited, immutable); exports count risks and evidence the reader may not see, so a version is byte-for-byte reproducible for the same reader; the working copy can be exported labelled "Draft, not approved"; evidence links use their own table rather than an `EvidenceLink` subject, so a statement link grants no visibility and the evidence page does not list statements; four permissions (76): `soa.view`, `soa.prepare`, `soa.approve`, `soa.export`; Statement of Applicability is enabled under Policy and Control Mapping and Control Assessments stays disabled; approval steps appear on Approvals, in My Work and in in-app reminders; not built: carrying decisions to a new framework version, other frameworks, review-date reminders, saved views and test results per entry; no notifications leave the machine and the server action body limit stays at 2 MB; the demo adds the identifiers, two mappings to them, and a statement prepared by the compliance manager, approved by the CISO as version 1, with a later draft change.

### 8.4 Stage C: Automated Risk Assessments (Blade 1)

**G14. Assessment templates and builder**
- Scope:
  - templates with versions: create, clone, edit, publish, archive; a published version is immutable
  - sections and questions of every spec type: yes/no, single or multiple choice, free text, numeric, percentage, date, file attachment, evidence requirement
  - mandatory and weighted questions, dependencies and conditional branching (pure evaluator with cycle detection; the same function runs in the builder preview and on the server), automated follow-up questions, scoring rules, control mappings, finding rules (authored here, evaluated in G16), question library
  - an accessible builder: form-based, with keyboard reordering. No drag-and-drop library; drag is an enhancement over buttons
  - **18 starter templates** written as original content, labelled "starter template, review before use"; none copies licensed questionnaires
  - Templates and Builder tabs; Blade 1 group created
- Migrations: `…_assessment_templates`.
- Tests:
  - unit: the condition evaluator; cycles; scoring rules; version immutability rules
  - integration: publish approval; editing a published version refused; clone history
  - e2e: build a conditional template and preview it
- Criteria: 1, 8.
- **Delivered** (see ADR-035 in `DECISION_LOG.md` and `ASSESSMENT_TEMPLATES.md`). Differences from this text: two migrations, `20261217000000_assessment_template_enums` (assessment type, template and version status, question type and rule kind, the `TEMPLATE` identifier counter and the `TEMPLATE_VERSION` workflow record type, kept on rollback like earlier enum migrations) and `20261217000100_assessment_templates` (template, version, section, question, condition, scoring rule, finding rule, control mapping and question library tables with checks, triggers, partial unique indexes and revoked privileges, nullable `templateVersionId` on record versions and workflow runs with a fourth arc on their subject checks, and the default publication definition for existing organizations); a published version's rows are its immutable content, enforced by triggers on every content table, and its page re-hashes them against the approved hash; publication goes through the workflow engine with a default single step for a CISO or cyber risk manager, excluding the submitter and everyone with an audited edit of that version; submitting content identical to the published version is refused; editing a published, superseded or in-review version is refused by the service and the database; starting a new version copies the latest published one; cloning works from a published or superseded version and records the source on the clone, and the source lists its clones; archiving is permanent and refused while a version is in review; the condition evaluator, cycle check and scoring rule (`weighted-average-v1`, null when nothing scored is answered) are one pure module in `src/lib/template-logic.ts` used by the preview in the browser and by the server; conditions are trees of all, any and not over clauses, at most four levels deep; follow-ups are questions with a condition on their parent, asked on "No" by default; removing a question that another refers to is refused; finding rules are authored and shown in the preview, and create nothing until G16; control mappings need `control.view` to see or make; the question library is copied into templates, so editing or retiring an item changes no template; the builder is form-based with Up and Down buttons for sections and questions, no drag; 18 starters, one per assessment type except third-party (G23) and threat scenario (G35), original writing labelled "Starter template, review before use" until a version is published; three permissions (79): `template.view`, `template.manage`, `template.approve`; the Automated Risk Assessments group is created with Assessment Templates and Assessment Builder enabled and its other eight tabs disabled; publication steps appear on Approvals, in My Work and in in-app reminders; no notifications leave the machine and the server action body limit stays at 2 MB; the demo adds the Enterprise cybersecurity starter mapped to two controls and published by the CISO, the Ransomware readiness starter in draft, and two library questions.

**G15. Assessment records, responses and workflow**
- Scope:
  - `Assessment` with every spec field: scope, business unit, legal entity, region, owners, assessor, reviewers, assets, processes, data classification, crown jewel, regulatory applicability (from G10), methodology (template version and scoring model version), dates, assumptions, executive summary
  - assignments at section and question level, with delegation
  - autosaved responses with `rowVersion`
  - evidence requests and attachments
  - workflow Draft → Assigned → In Progress → Submitted → Under Review → Approved → Remediation Required or Closed → Reassessment Due, through the engine, with multi-stage and role-based approvals, reviewer comments and "request more evidence"
  - submission rules shared by the form and the server
  - All Assessments, History, and the Control Assessments preset (Blade 3)
- Migrations: `…_assessments`.
- Tests:
  - unit: lifecycle table; submission rules
  - integration: assignee-only editing; reviewer ≠ assessor; stale response refused; approval binds the version; history reconstructs the submitted answers
  - e2e: assign, answer, request evidence, resubmit and approve
- Criteria: 1, 8, 10.
- **Delivered** (see ADR-036 in `DECISION_LOG.md` and `ASSESSMENTS.md`). Differences from this text: two migrations, `20261218000000_assessment_enums` (assessment, assignment and evidence request status types, the `ASSESSMENT` identifier counter, workflow record type and evidence subject, kept on rollback like earlier enum migrations) and `20261218000100_assessments` (assessment, reviewer, asset, process, framework, assignment, response and evidence request tables with checks, triggers, partial unique indexes and revoked privileges, nullable `assessmentId` on record versions, workflow runs, comments and evidence links with a fifth arc on their subject checks, a search vector, and the default assessment definition for existing organizations); the record is `Assessment` (`ASM-` numbers), separate from the existing `RiskAssessment`; "owners" is one business owner, as on risks, and the data classification is also the record's confidentiality; Cancelled is added for an assessment that will not be completed; Reassessment Due is shown for a closed assessment whose reassessment date has come rather than stored; the lifecycle is one table enforced by the service and a trigger, compared by a unit test; a question assignment wins over its section's and unassigned questions fall to the lead assessor, who alone answers them; reviewers are never assignees; each answer autosaves with its own row version and a stale save is refused; the submission rules are one function in `src/lib/assessment-records.ts` used by the questionnaire and the server, and by default the executive summary is required on submission; evidence is linked from the evidence library while the assessment is editable and frozen after submission; the default definition is a review by a cyber risk manager or compliance manager, then approval by a risk approver or the CISO, or the CISO alone when a crown jewel is in scope, excluding the submitter, every author (lead assessor, assignees, everyone who saved an answer or provided requested evidence) and the owner; "request more evidence" is a return with one to ten evidence requests that must be provided or cancelled before resubmission; a submitted assessment moves to Under Review when an eligible reviewer starts the review or decides; reviewer comments use the shared comments on History and comments; final approval stores the approved record version, hash and score read from it, and these never change; questions come from the record version the template version was approved as; reassessment copies the set-up, not the answers, onto the current published version, one at a time; submissions record the option labels shown with each answer, so a submission reads on its own; five permissions (84): `assessment.view`, `assessment.manage`, `assessment.respond`, `assessment.approve`, `assessment.export`, with `assessment.respond` party-scoped for the roles that answer; All Assessments, Assessment History and Control Assessments are enabled and the group's parent opens All Assessments; assessments appear on Approvals, in My Work, in in-app reminders and in global search; findings from answers are not created until G16; no notifications leave the machine and the server action body limit stays at 2 MB; the demo adds an approved enterprise assessment and an APAC one in progress.

**G16. Automated findings and proposed risks**
- Scope:
  - finding rules evaluated on submission and on approval against responses and scores
  - generated findings are **PROPOSED**, each citing the rule, question and answer
  - human triage: accept to OPEN, merge into an existing finding, or dismiss with a reason
  - accepted findings can create or link risks (Draft, through G11), deficiencies, remediation actions, exceptions and (after G21) vendor risks
  - nothing becomes an approved enterprise risk without the normal risk workflow
  - Assessment Findings tab
- Migrations: `…_finding_rules_runtime` (if needed).
- Tests:
  - unit: rule evaluation, including thresholds and conditional skips
  - integration: re-evaluation is idempotent; triage permission; the proposed risk is not approved and not scored; duplicates are not created on resubmission
  - e2e: submit an assessment, triage a finding and see the Draft risk linked
- Criteria: **2**.
- **Delivered** (see ADR-037 in `DECISION_LOG.md` and `ASSESSMENT_FINDINGS.md`). Differences from this text: two migrations, `20261219000000_finding_triage_enums` (Proposed, Dismissed and Merged finding statuses, kept on rollback like earlier enum migrations) and `20261219000100_finding_rules_runtime` (generation and triage columns on findings, one generated finding per assessment and rule by a partial unique index, three checks, the extended finding trigger and triggers keeping remediation and links off untriaged findings); rules are evaluated against responses only, as conditions on answers with numeric and percentage thresholds, because the G14 grammar has no operand for the overall score, so there are no score rules; a rule whose question was not asked is skipped; evaluation runs on every submission and on final approval in the same transaction and is idempotent, and the approval pass usually confirms the last submission because answers cannot change in review; a proposed finding is never withdrawn automatically: when its rule stops matching it is marked so for a person to dismiss, and dismissed and merged findings are final; the citation is a JSON snapshot (`cyberrr-generated-finding` version 1) with the rule, question, answer as shown and template version hash; proposed findings take the assessment's classification and scope and Related links to the controls mapped to the question; triage is a new permission, `finding.triage` (85), held by the CISO, cyber risk manager and compliance manager, and excludes the submitter, every author and the owner (and at approval those the review run excluded), stored on the finding and checked by the database; accept needs a named owner and may set the kind to control deficiency (without G12 test detail); merge needs an open or in-remediation finding the triager can see; exceptions are linked rather than created; vendor risks wait for G21; risks are proposed only from accepted findings, as G11 Draft, unassessed risks; Assessment Findings is the findings register fixed to assessment findings, without saved views, and assessments have a Findings tab, the finding page a citation and triage panel, the findings register an Awaiting triage preset and My Work a Findings to triage list; proposed, dismissed and merged findings are not counted as open; the rollback closes untriaged, dismissed and merged findings with a reason; the demo's annual assessment now answers the incident response question so it has one proposed finding; G15's assessment actions revalidated `/my-work` instead of `/workspace`, corrected here; no notifications leave the machine and the server action body limit stays at 2 MB.

**G17. Qualitative scoring depth and prioritization**
- Scope:
  - factor ratings (4.3) on assessments and risk assessments
  - configurable 3×3 and 4×4 scoring models (M11) with explanations
  - a versioned prioritization rule set (weights for velocity, appetite exceedance, crown jewel and so on) producing a treatment priority with an explanation; it never changes the score
  - risk trend from approved assessment history
  - scoring confidence shown
  - the Configuration tab: scoring models, prioritization rules, finding rule defaults, through proposals
- Migrations: `…_scoring_factors`, `…_prioritization_rules`.
- Tests:
  - unit: 3×3 and 4×4 band validation; prioritization reproducibility (same inputs and version give the same output); explanations list every input
  - integration: old assessments keep their version and score; proposer ≠ approver
  - e2e: change a factor and see priority, not score, change
- Criteria: **8**.

**G18. Campaigns, schedules and the Blade 1 overview**
- Scope:
  - campaigns that issue one template version to a population (business units, assets, processes, vendors after G21)
  - schedules (recurrence) and reassessment due dates, created by the job runner
  - reminders and escalations
  - Overview metrics (every spec metric):
    - total, in progress, completed, overdue
    - critical and high findings
    - awaiting approval, upcoming reassessments
    - average completion time, with its population shown
    - coverage by business unit and geography, with numerator and denominator
    - exposure identified
    - trends (from snapshots once G27 lands; until then shown as unavailable)
  - Campaigns, Scheduled and Overview tabs
- Migrations: `…_assessment_campaigns`.
- Tests:
  - unit: recurrence calculation (UTC)
  - integration: a campaign creates exactly one assessment per member, idempotently; reconciliation of every metric
  - e2e: launch a campaign and drill into overdue
- Criteria: 7.

**G19. Quantitative analysis (FAIR-aligned, optional)**
- Scope:
  - `QuantAnalysis` linked to a risk or scenario
  - inputs as min / most likely / max with a chosen distribution (PERT, lognormal or triangular): threat event frequency, vulnerability, primary and secondary loss magnitude
  - each input labelled *estimated* or *measured*, with a source
  - pure Monte Carlo engine with a **stored seed, iteration count and engine version**, so results are reproducible
  - outputs: ALE, SLE, ARO, mean, median, P90, P95, confidence intervals, a loss exceedance curve, and sensitivity (tornado)
  - current versus proposed mitigation scenarios with cost, estimated reduction and ROSI
  - results rounded to two or three significant figures, with ranges
  - the qualitative rating is untouched
  - the organization's base currency
- Migrations: `…_quantitative`.
- Tests:
  - unit: distribution sampling against known moments; seeded reproducibility; percentile and LEC correctness; rounding rules; ROSI arithmetic
  - integration: the analysis is read-only after approval; iteration limits are enforced
  - e2e: build a scenario and compare mitigation
- Criteria: **8**.

### 8.5 Stage D: Third-Party Risk Management (Blade 2)

**G20. Integration framework, first public feed and capability status**
- Scope:
  - connector interface and registry
  - `IntegrationConnection` (configuration plus a secret *reference*; secrets come from the environment or a secret store, never the database or logs)
  - scheduled sync through the job runner, with retry and backoff, rate limiting and health status
  - inbound webhooks with HMAC verification and replay protection
  - `ExternalRecordRef` for deduplication, and provenance on every imported fact
  - `actorType = INTEGRATION` audit
  - per-connector `INTEGRATION_<NAME>_ENABLED` flags, off by default
  - **first connector: CISA Known Exploited Vulnerabilities**, a public JSON feed with no account, stored as `ThreatIndicatorRef` (subject to M10's network approval)
  - the Admin → Integrations page lists **every spec integration** with its true status (not built, interface only, built and not verified, verified on a date); this is informational and has no action buttons for unbuilt connectors
- Migrations: `…_integrations`.
- Tests:
  - unit: backoff; dedupe keys; signature verification
  - integration: a sync is idempotent; a disabled flag blocks it; secrets never appear in audit, logs or errors; source attribution
  - e2e: the status page reflects the registry
- Criteria: **16**.

**G21. Vendor inventory, services and tiering**
- Scope:
  - `Vendor` with every spec field and parent-child relationships, `VendorService` (many per vendor), contacts, and the business, relationship, procurement, security and legal owners
  - data and access flags; contract summary; lifecycle status
  - tiering: a pure, versioned tiering model over the spec's eleven factors gives a **recommended** tier with an explanation; a person confirms it; an override needs a justification and (by policy) approval
  - risks link to vendors (`RiskVendor`)
  - Vendor Inventory tab; Blade 2 group created
- Migrations: `…_vendors`.
- Tests:
  - unit: tier calculation and explanation
  - integration: an override without justification is refused; scope and clearance on vendors; vendor managers versus procurement permissions
  - e2e: add a vendor, see the recommended tier and confirm it
- Criteria: 1, 8.

**G22. Vendor intake and lifecycle**
- Scope:
  - intake as an assessment template (G14) with the spec's twelve questions
  - pure routing rules decide the required reviews: security assessment, privacy impact assessment, legal review
  - lifecycle Requested → Intake Review → Due Diligence → Security Assessment → Contract Review → Approval → Active → Continuous Monitoring → Reassessment → Renewal or Offboarding → Archived, through the engine
  - **approval with unresolved risks requires a `RiskAcceptanceRecord`** (generalized in this phase, 4.3)
  - Vendor Intake tab
- Migrations: `…_vendor_lifecycle`, `…_risk_acceptance_subjects`.
- Tests:
  - unit: routing table
  - integration: approval is refused with open risks and no acceptance; the acceptor is not the requester; existing exception acceptance records are unchanged
  - e2e: intake through approval
- Criteria: 3 (groundwork), 13.

**G23. Due diligence and vendor assessments**
- Scope:
  - due-diligence document types (SOC 2 Type I and II, ISO 27001 certificate, penetration test summary, and the rest of the spec's list) as evidence with `EvidenceAttestationDetail` (issue and expiry dates, scope, review status, reviewer, limitations)
  - expiry notifications (G6)
  - vendor questionnaires: original templates for NIST CSF, privacy, AI security, continuity, supply chain and secure development; **SIG and CAIQ only as customer-imported templates under their licence**
  - staff record vendor answers and upload documents on the vendor's behalf until G26
  - vendor findings → **vendor risks** (Draft risks linked to the vendor) and **vendor exceptions** (exception wizard with the vendor in scope)
  - Due Diligence, Questionnaires, Vendor Assessments, Findings and Remediation, and Vendor Exceptions tabs
- Migrations: `…_vendor_due_diligence`.
- Tests:
  - integration: expiry derived when read; licence attestation required for a licensed template import; the vendor finding → risk and exception chain
  - e2e: assess a vendor, create a risk and an exception from its findings
- Criteria: **3**, 5.

**G24. Contract security reviews and offboarding**
- Scope:
  - `Contract` and a checklist of the spec's 21 requirements, each PRESENT, ABSENT, INSUFFICIENT, NOT_APPLICABLE or PENDING_LEGAL, with reviewer and notes
  - legal sign-off by `LEGAL_REVIEWER`
  - wording on every screen that a checklist is not legal approval
  - renewal and expiry dates feed reminders
  - offboarding checklist (access revocation through remaining obligations) with evidence, completed by named owners and validated independently
  - Contract Reviews and Offboarding tabs
- Migrations: `…_contracts_offboarding`.
- Tests:
  - integration: legal-only sign-off; offboarding validation segregation of duties; contract expiry derived when read
  - e2e: review a contract and offboard a vendor
- Criteria: 3.

**G25. Continuous monitoring and fourth-party risk**
- Scope:
  - `MonitoringSignal` from manual entry, file import and enabled connectors, with source, observation date, confidence and verification status
  - threshold rules create review tasks (findings of kind MONITORING) for: rating deterioration, breach and ransomware reports, KEV exposure (matched against vendor products only where a mapping exists), evidence, contract and remediation dates, ownership and service changes, and subprocessor changes
  - `VendorDependency` (subprocessors, hosting providers, shared infrastructure)
  - pure concentration analysis: shared critical providers, geographic concentration, single points of failure, no alternatives
  - accessible SVG dependency graph with a table view
  - Blade 2 Overview, Continuous Monitoring and Fourth-Party tabs
  - **commercial rating platforms are not built here** (G40)
- Migrations: `…_monitoring_dependencies`.
- Tests:
  - unit: threshold rules; concentration analysis on fixtures
  - integration: signals labelled unverified until verified by a person; review tasks are idempotent
  - e2e: a signal creates a task, and two critical vendors on one provider are flagged
- Criteria: 7, 16.

**G26. Vendor respondent portal (behind a flag; decision M8)**
- Scope:
  - a separate sign-in realm for `VENDOR_RESPONDENT` (invitation link, time-boxed, single vendor, no access to internal pages)
  - questionnaire completion, secure upload (E3 pipeline), follow-up requests
  - every response labelled "provided by vendor, not verified"
- Migrations: `…_vendor_portal`.
- Tests:
  - integration and e2e: a respondent cannot reach any other vendor, internal record or API; invitation expiry; upload scanning; rate limits
  - a security review before enabling
- Criteria: 3, 11.

### 8.6 Stage E: Compliance Dashboards and Reporting (Blade 4)

**G27. Reporting snapshots and period comparison**
- Scope:
  - `ReportSnapshot` and its sections: multi-domain, append-only, `metricsVersion`, with the definitions captured
  - scheduled capture (monthly and quarterly) by the job runner
  - month, quarter and year comparisons only between snapshots with the same definitions
  - **exact "as of date D"** for exception validity (authorization periods) and for approved records (`RecordVersion`), from E6
  - classification of snapshot rows, so lower-cleared roles can view a filtered snapshot (closes a known limitation)
- Migrations: `…_report_snapshots`.
- Tests:
  - integration: a snapshot is reconstructed identically later; a comparison across definition versions refuses to compare values; as-of queries at boundaries
- Criteria: **10**, 7.

**G28. Executive Overview, Risk Posture, Third-Party, Remediation and Exceptions dashboards**
- Scope:
  - every Executive Dashboard metric in the spec, from the registry
  - quantified exposure only from approved quantitative analyses, never summed across correlated risks (G34 adds correlation groups; until then shown per scenario)
  - "significant changes since the previous reporting period" from snapshots
  - visualizations: heat maps, appetite threshold charts, inherent versus residual, trends, vendor distribution and concentration, exception and remediation aging, velocity, geographic and business-unit comparisons
  - Blade 4 group created; `/dashboard` becomes Risk Posture; Blade 2 Reporting tab
- Migrations: none.
- Tests:
  - the reconciliation test for every new metric
  - e2e: drill-down from every widget type; filters behave consistently
- Criteria: **7**, 1.

**G29. Framework Compliance, Control Effectiveness and Regulatory Obligations dashboards**
- Scope:
  - per framework version, counted **separately**: applicable, mapped, validated coverage, effective controls, insufficient evidence, deficiencies, not assessed, not applicable, gaps, trends
  - no single compliance percentage; the wording "coverage is not certification" on every view
  - control effectiveness trends; upcoming obligation deadlines
- Migrations: none.
- Tests:
  - unit: the coverage classification of a requirement (pure, fixture-based)
  - integration: reconciliation
  - e2e: drill from "requirements with deficiencies" to the deficiencies
- Criteria: 4, 7.

**G30. Audit readiness and external auditor access**
- Scope:
  - `AuditEngagement` with every spec field
  - `AuditRequest` as the provided-by-client tracker (requested evidence, submission and review status, owner, due date), linking existing evidence rather than copying it
  - audit findings (kind AUDIT) and management responses; remediation commitments as remediation actions
  - **external auditor access:** the `EXTERNAL_AUDITOR` role with an `AuditorAccessGrant` (engagement, time box, record-type scope); read-only; sees only evidence linked to the engagement's requests and the records named in scope; every read by an auditor is audited
- Migrations: `…_audit_engagements`.
- Tests:
  - integration: the auditor cannot see unlinked evidence, other engagements or anything after the grant expires; no mutation path; reads are audited
  - e2e: a request is fulfilled with existing evidence and the auditor views it
- Criteria: 5, 11, 12.

**G31. Board Dashboard and approved board records**
- Scope:
  - a simplified board view (the spec's 13 topics), drawn from an **approved** report snapshot, never live data
  - board snapshots approved through the engine (CISO, plus an optional second approver)
  - published board records are immutable and reproducible
  - "Decisions requiring board attention" and "management actions" are entered by authorized people; they are not inferred
  - `BOARD_VIEWER` sees approved board records only
- Migrations: `…_board_records`.
- Tests:
  - integration: an unapproved snapshot is invisible to board viewers; a published record never changes
  - e2e: prepare, approve and view as a board member
- Criteria: **10**, 7.

**G32. Report builder, scheduled reports and exports**
- Scope:
  - approved **data sources**: each domain registers a dataset with typed columns and its visibility filter; no user-authored SQL
  - report templates: components, columns, grouping, sorting, filters; drag-and-drop over an accessible ordering control
  - saved templates; scheduled generation by the job runner, stored as `ReportRun` with an input snapshot reference
  - distribution lists in-app (email after M10)
  - exports: CSV (`toCsv`), Excel (if M9 approves `exceljs`), printable HTML for PDF, and a PowerPoint-compatible export later by decision
  - exports apply the reader's visibility and classification, are audited, and include the generation time and filters
  - the printable exception report (from E6)
  - Report Builder and Scheduled Reports tabs
- Migrations: `…_report_builder`.
- Tests:
  - integration: a scheduled report run as recipient A never includes rows A cannot see (reports run under the recipient, not the author); formula neutralization in Excel and CSV; export audit
  - e2e: build, schedule and download
- Criteria: 7, 10, 11.

### 8.7 Stage F: AI and Advanced Analytics (Blade 5)

**G33. Rule-based emerging risk alerts, threat intelligence and executive insights**
- Scope:
  - a pure alert rule set over existing data for the spec's eleven signals: increasing residual, deteriorating effectiveness, repeated failures, expiring exceptions, overdue remediation, vendor deterioration, KEV exposure, concentration, evidence gaps, repeated findings, upcoming obligations
  - each alert cites its records and rule version, and is labelled **rule-based**
  - Threat Intelligence tab over signals and KEV
  - Executive Insights as a deterministic "what changed" from snapshots
  - Blade 5 group created
- Migrations: `…_analytics_alerts`.
- Tests:
  - unit: every rule on fixtures
  - integration: alerts respect visibility; acknowledgement is audited
- Criteria: 1, 7.

**G34. Risk correlation, duplicate detection and remediation prioritization**
- Scope:
  - relationship graph built from the typed links (risks, assets, processes, vendors, controls, policies, exceptions, requirements, remediation, signals) through registry adapters, so it never shows hidden nodes
  - pure detection of common control dependencies, shared vendors, single points of failure and cascading paths
  - duplicate risk candidates by text similarity and shared links
  - `CorrelationGroup`, so aggregate quantified exposure is not double-counted (a group is quantified as one scenario or shown as a range, never summed)
  - prioritization over the spec's factors with configurable weights, an explanation per item, and an override with justification (audited)
- Migrations: `…_correlation_groups`.
- Tests:
  - unit: graph algorithms; aggregation without double counting; explanation completeness
  - integration: hidden nodes are never in the graph; override permission
  - e2e: open the graph and drill into a node
- Criteria: 8, 11.

**G35. Scenario analysis**
- Scope:
  - the spec's nine scenarios as templates over the quantitative engine (G19) and the dependency graph
  - users adjust assumptions and compare current versus projected exposure, loss, operational impact, recovery, mitigation and remaining residual
  - every figure labelled as a modelled estimate, with assumptions listed
  - scenarios are saved and versioned
- Migrations: `…_scenarios`.
- Tests:
  - unit: scenario composition; reproducibility
  - e2e: run and compare
- Criteria: 8.

**G36. AI governance foundation (off by default)**
- Scope:
  - the AI gateway (section 11.2) with kill switch, `ApprovedModel` inventory (proposal and approval), provider configuration by secret reference, role-based AI access permissions, data-classification ceilings per model, redaction, `AiInteraction` log (append-only, configurable retention, purge job), token and cost tracking, usage monitoring, hallucination reporting, an evaluation harness
  - AI Governance and Model Configuration tabs
  - **no provider is enabled** until M10. Tests use an in-process fake provider that exists only in the test build
- Migrations: `…_ai_governance`.
- Tests:
  - unit: redaction; classification ceilings; prompt-construction separation of untrusted content
  - integration: the kill switch stops every AI path; nothing is sent when disabled; logs are append-only; the cost cap is enforced
- Criteria: 9, 16.

**G37. AI Risk Analyst**
- Scope:
  - conversational Q&A where the model can call only **read** tools that wrap existing service functions under the caller's `RequestContext`
  - every answer includes record identifiers with links, data timestamps, assumptions, uncertainty and next actions
  - with no supporting records, the answer says so
  - a citation validator rejects answers that cite records not returned by a tool call in that session
  - board-summary drafts are saved as drafts
- Migrations: none, or `…_ai_sessions`.
- Tests:
  - an evaluation suite on the demo organization: citation precision, refusal on missing data, no hidden-record leakage across two users with different scope
  - prompt-injection fixtures in evidence text and vendor documents
- Criteria: **9**, 11.

**G38. AI-assisted drafting**
- Scope:
  - `AiRecommendation` drafts for the spec's twelve uses: risk statements, questions, control mappings, test procedures, treatment, questionnaire and contract summaries, evidence summaries, executive and board reports, remediation plans, duplicates
  - each draft cites its sources, and an authorized person must accept it, through the same service call a human edit uses, with the person as actor
  - rejection is recorded
  - AI Recommendations and Executive Insights (AI) tabs
- Migrations: `…_ai_recommendations`.
- Tests:
  - integration: a draft never changes a record until accepted; acceptance needs the normal permission; AI cannot approve, accept, certify, close, delete or modify approved records (no such tool exists, and the service refuses `actorType = AI`)
- Criteria: **9**.

**G39. Predictive analytics**
- Scope:
  - statistical forecasts (threshold breaches, remediation misses, exception expiry exposure, vendor deterioration, control failure, assessment delays, audit readiness), enabled per forecast only when the history is sufficient (a minimum number of periods from snapshots)
  - each forecast shows its period, the data used, model version, interval, limitations, last calculation and **back-tested validation performance**; without validation it is labelled "not validated" and not shown on executive views
  - clearly separated from rule-based alerts and AI text
- Migrations: `…_forecasts`.
- Tests:
  - unit: models on synthetic series with known answers; the back-test harness
  - integration: insufficient data gives "not available", never a number
- Criteria: 9, 16.

### 8.8 Stage G: Connectors and hardening

**G40. Connectors, one PR each, only after API and licence verification**
- Order, by the value to existing blades:
  1. Microsoft Entra ID directory sync (users and groups to roles; owner lookup)
  2. Freshservice (remediation ticket status, read-only first)
  3. a vulnerability management platform (findings and asset exposure)
  4. CMDB (assets)
  5. Microsoft Defender, Sentinel and Purview (control signals and incidents)
  6. CrowdStrike Falcon, Wiz, Zscaler, Abnormal Security, Mimecast (control-operation signals)
  7. procurement and ERP (vendor and spend)
  8. SecurityScorecard, BitSight, UpGuard, Black Kite, Recorded Future (vendor ratings and threat intelligence)
- Each PR includes:
  - least-privilege credentials
  - verification against a real tenant before it is marked verified
  - imported data labelled with its source
  - no write-back to security tools
  - a documented licence review of whether the vendor's terms allow storing and displaying its data
- Criteria: 16.

**G41. Hardening and release readiness**
- Scope:
  - tamper-evident audit: hash chain or shipping to external immutable storage (backlog 17), with wording kept as tamper-resistant until it is verified
  - row-level security as a second organization-isolation layer (backlog 14)
  - rate limiting (backlog 12)
  - Azure Blob file store adapter
  - performance test at 10,000 risks, 50,000 evidence items and 1,000 vendors
  - accessibility audit
  - threat model refresh and an independent security review of uploads, portals, AI and integrations
  - backup and restore procedure
  - final administrator and user documentation
- Criteria: 12, 14, 16.

---

## 9. Acceptance criteria coverage

| # | Criterion | Delivered in | How it is proven |
|---|---|---|---|
| 1 | Five blades functional and integrated | Blade 3: G9; Blade 1: G14; Blade 2: G21; Blade 4: G28; Blade 5: G33. Complete at G39 | e2e journeys that cross blades: assessment → finding → risk → exception → dashboard |
| 2 | Assessments generate findings and proposed risks | G11, G16 | Integration chain test and e2e |
| 3 | Vendor assessments create risks and exceptions | G22, G23 | Integration chain test and e2e |
| 4 | Controls map to multiple requirements | G10 (dashboards G29) | Integration test across two frameworks |
| 5 | Evidence reused across authorized controls and assessments | E3, G4, G23, G30 | Reuse and refused-link tests |
| 6 | Failed tests generate deficiencies and remediation | G11, G12 | Integration chain test |
| 7 | Dashboard metrics reconcile | G8 onward | Generic reconciliation test over the metric registry |
| 8 | Scores reproducible and explainable | Existing engine, G17, G19, G21, G34 | Seeded and versioned unit tests; explanation contents tested |
| 9 | AI recommendations cite sources and need human approval | G36–G39 | Citation validator, evaluation suite, refusal tests |
| 10 | Historical reports reconstructable | G5 (`RecordVersion`), G13, G27, G31, G32 | Reconstruct-and-compare tests |
| 11 | Permissions on frontend and backend | Every phase; G1, G7, G26, G30 | Allowed and refused-path tests; e2e hidden actions |
| 12 | Audit history preserved | Every phase; G6, G41 | Append-only protections in `db-protections.ts` |
| 13 | Migrations preserve records | Every phase | Record-preservation test |
| 14 | Automated tests | Every phase; CI from G0 | CI |
| 15 | Production versus demo distinguished | Every phase; provenance trigger (4.1) | Demo banner; `SIMULATED` refused outside demo organizations |
| 16 | Unfinished integrations and unsupported capabilities identified | G20 status page, G36, G39, `IMPLEMENTATION_STATUS.md`, `KNOWN_LIMITATIONS.md` | Status page tested against the registry |

---

## 10. Licensing of framework and questionnaire content

This is a product position, not legal advice. **Counsel should confirm it before any commercial distribution.** Licence terms were not re-verified at the source for this plan; each catalog's terms are checked again in the phase that imports it.

| Content | Position | What ships |
|---|---|---|
| NIST CSF 2.0, SP 800-30, 800-37, 800-53 Rev. 5 and 800-53A, 800-161, IR 8286 series, 800-221, AI RMF | Works of the US federal government, generally not subject to US copyright. NIST asks for attribution, and some documents contain third-party material | Full catalogs from NIST's machine-readable sources (OSCAL for 800-53), with attribution and the version recorded |
| GDPR | EU legislation. EUR-Lex permits reuse with acknowledgement of the source | Article references and text |
| HIPAA Security Rule, SEC cybersecurity disclosure rules (Form 8-K Item 1.05, Regulation S-K Item 106), SOX itself | US federal regulations and statutes, public | References and text. **Materiality is never determined by the platform** |
| ISO/IEC 27001, 27002, 27005, 27036, ISO 31000 | Copyrighted by ISO and IEC. Reproduction needs a licence | **Identifiers and structure only.** Titles and text are imported by the customer from their licensed copy, with an attestation. The SoA works with customer text |
| COBIT 2019 | ISACA copyright. Product inclusion needs an ISACA licence | Customer-supplied |
| CIS Controls v8.1 | Published by CIS under a Creative Commons non-commercial licence (exact terms to be verified). Commercial products need a CIS agreement | Customer-supplied, or licensed by agreement |
| SOC 2 Trust Services Criteria | AICPA copyright | Customer-supplied |
| PCI DSS 4.0.1 | PCI SSC licence. Use for one's own compliance is allowed, redistribution is not | Customer-supplied |
| Shared Assessments SIG | Licensed to members and licensees only | Customer imports its licensed SIG as a template |
| CSA CAIQ and CCM | Free to download under CSA's terms. Bundling in a commercial product must be confirmed with CSA | Customer import by default; bundle only with CSA's confirmation |
| Open FAIR | The Open Group standards are copyrighted, and "Open FAIR" is a trademark. The method's concepts can be implemented | Engine and labels described as "FAIR-aligned". No standard text. No certification claim |
| SOX IT general controls | No single public catalog. Common ITGC lists derive from COSO, PCAOB and firm methodologies (COSO is copyrighted) | An **original** starter ITGC control set written for the platform, labelled as a starter set |

**Built-in safeguards (G10):**

- `FrameworkVersion` records the licence type (public domain, open with attribution, customer licensed, identifiers only), attribution text and the content scope held.
- Importing licensed content requires an administrator's attestation, which is audited.
- Exports and reports can exclude licensed text.
- Seeding code has a unit test that no licensed catalog contains text.
- Starter templates and the ITGC set are original writing, not paraphrases of licensed questionnaires.

---

## 11. Integrations and AI

### 11.1 Integrations

| Category | Status and plan |
|---|---|
| **Buildable now, no account needed** | The connector framework, file imports (CSV, JSON, OSCAL), CISA KEV (public feed), NIST NVD (public API, rate-limited). These still need approval to reach the internet from the server (M10) |
| **Buildable now, unverified until a tenant is available** | Microsoft Entra ID (sign-in exists but is untested; directory sync through Microsoft Graph). Shown as "built, not verified" until tested |
| **Needs a customer account, API verification and a licence review first** | Sentinel, Defender, Purview, CrowdStrike Falcon, Wiz, Zscaler, Freshservice, Abnormal Security, Mimecast, vulnerability management, procurement, ERP, CMDB, SecurityScorecard, BitSight, UpGuard, Black Kite, Recorded Future. Several rating and threat-intelligence vendors restrict storing or redisplaying their data, so each needs a terms review |
| **Rules** | Off by default. Read-only first. No write-back to security controls. Secrets by reference only, never in code, logs, audit or exports. Every imported fact carries source, time and verification status. No simulated connector output outside demo organizations. The status page shows the truth (G20) |

### 11.2 AI

- **What is buildable now, without any AI provider:** rule-based alerts, the correlation graph, duplicate detection, prioritization, scenario analysis and forecasting (statistical, validated). These deliver most of Blade 5's value deterministically and are labelled as rule-based or statistical.
- **Off by default, and labelled when on:** the AI analyst and AI drafting. Every AI output is shown as "AI draft, not verified" until a person accepts it, and an accepted draft records the person as the actor.

**AI safety controls (G36–G38):**

1. **Kill switch.** It is global and per feature, and is checked on every call. It defaults to off.
2. **Approved models only.**
   - Provider and model come from the `ApprovedModel` inventory, approved through proposals.
   - Each model records its data-handling terms (retention, training, region) and a classification ceiling.
   - Network egress is allowed only to the approved endpoint.
3. **Permission-bound retrieval.**
   - The model reaches data only through read tools that call existing services under the user's own context, so scope, clearance and organization apply unchanged.
   - There is no bulk export tool.
   - Restricted records are never sent unless a model is approved for them.
4. **No action tools.** The model can only read and propose drafts. The services refuse any mutation whose actor type is AI. AI never accepts risks, approves exceptions or vendors, closes findings, certifies compliance, determines materiality, deletes evidence or edits approved records.
5. **Prompt-injection defences.**
   - Evidence, vendor documents, threat feeds and comments are wrapped as delimited untrusted data.
   - System instructions are never built from them.
   - Tool calls are validated against a schema and the user's permissions.
   - Output is rendered as text, never as HTML.
   - Injection fixtures run in the evaluation suite.
6. **Grounding.** Answers must cite records returned by tools in that session (the citation validator). Missing data is stated, not filled in.
7. **Redaction.** Secrets, credentials and configured personal-data patterns are removed before sending.
8. **Logging and retention.** Every prompt, retrieved record id, response, model version, token count and cost is logged append-only, with configurable retention and purge, and is visible to AI governance roles.
9. **Monitoring and evaluation.** Usage and cost dashboards, cost caps, hallucination reports from users, and a versioned evaluation suite that runs before any model change is approved.

---

## 12. Decisions for Mark

**Confirm before G1 starts:**

| # | Decision | Recommended default |
|---|---|---|
| M1 | Navigation | **Five new blade groups.** Control Assurance merges into Policy and Control Mapping. Board Reporting merges into Compliance Dashboards and Reporting. Emerging Risks moves into AI and Advanced Analytics. Risk Management, Governance and My Work stay. Existing URLs keep working |
| M2 | Remaining exception phases | **Merge E3 as built in [PR #6](https://github.com/markflax/CyberRR/pull/6), which already is the shared evidence layer (6.2). Fold E4 to E9 into this plan (6.1).** Only the separate renewal draft and exception policy and category administration remain exception-specific |
| M3 | Roles | **Add six roles:** control tester, vendor manager, procurement, privacy officer, external auditor and vendor respondent. Map the rest to existing roles (2.3). Final SOX deficiency classification is limited to internal audit and CISO |
| M4 | Business-unit, legal entity and geography access | **Apply to risks, exceptions and every new module in G1.** The CISO, cyber risk manager and internal auditor stay organization-wide |
| M5 | Workflow configurability | **Approval stages, routing, assignees, required fields, SLAs and escalation are configurable, versioned data,** changed by proposal and approval. Lifecycle states stay fixed in code per record type. Existing assessment and exception approvals stay on their own tables. Amends ADR-010 |

**Can wait until the named phase:**

| # | Decision | Recommended default |
|---|---|---|
| M6 | Scheduled processing (G6) | **An idempotent job CLI run by an external scheduler under a named system identity.** Correctness never depends on it, and jobs never decide. Amends ADR-016 |
| M7 | Licensed framework content (G10) | **Ship public content only. Licensed content is customer-imported with an attestation. Counsel reviews section 10** before external distribution |
| M8 | External users (G26, G30) | **Build read-only, time-boxed external auditor access. Build the vendor portal last, behind a flag, after a security review.** Until then staff enter vendor answers. The portal's invitation email depends on M10 |
| M9 | New dependencies (G32) | **Approve `exceljs` (MIT licence) for Excel. PDF via printable HTML. No chart library. Defer PowerPoint export** (or approve `pptxgenjs`, MIT, when G31 starts). No paid dependencies |
| M10 | Data leaving the machine (G6, G20, G36) | **All off until approved one at a time:** outbound email and Teams, public feeds (CISA KEV, NVD), each commercial connector, and an AI provider. Recommended AI posture when approved: a model in the company's own cloud tenant, with no training on data, no provider retention, and nothing above Confidential sent |
| M11 | Scoring matrices (G17) | **One active scoring model per organization for risks.** 3×3 and 4×4 are available as alternative models, not mixed within one register, so ratings stay comparable |

---

## 13. Technical risks and mitigations

| Risk | Mitigation |
|---|---|
| **Program size** (42 PRs) and drift from the plan | Dependency-ordered stages, the split rule (8.1), one milestone report per PR, and this plan's coverage table kept current in `IMPLEMENTATION_STATUS.md` |
| **Leaking hidden records** through shared features (search, graph, dashboards, AI, reports, portals) | One access dispatcher (5.1). Reports run as the reader. Search and graph results come only from adapters. Explicit refused-path tests in every cross-cutting phase. External realms are separated (G26, G30) |
| **Performance** of layered visibility filters (organization + scope + classification + party) across joins and search | Indexes starting with `organizationId` and the scope columns. Performance tests at G41 scale, with earlier spot checks at G7 and G28. Paging everywhere |
| **Exclusive-arc tables grow wide** as subject types are added | A limited, documented list of arcs per table. A CHECK maintained by migration. Unit tests generated from the registry |
| **Evidence reuse across subjects with different classifications**, after E3 built the shared shape ([PR #6](https://github.com/markflax/CyberRR/pull/6)) | A classification floor rule at link time (G4). Subject adapters live in one registry (G2). Unreferenced files are reported to administrators |
| **Enum and migration ordering** across parallel branches | Enum-only migrations first. Renumber on rebase. Apply to a fresh test database in CI |
| **Workflow engine becomes a second exception engine** | The engine is extracted from the exception routing patterns, and exceptions keep their tables. A later move is optional and only for new records |
| **File storage in PostgreSQL** grows the database and backups with due-diligence volume | 10 MB per file. Azure Blob adapter in G41, before production document volumes. Storage keys are already backend-neutral (6.2) |
| **Monte Carlo cost** in a request | Iteration caps, seeded runs, and large runs as jobs. Results stored, not recomputed |
| **Unsupported precision and double counting** in quantified exposure | Significant-figure rounding, ranges, estimate labels, and correlation groups (G34) before any aggregate |
| **Licensing** of framework and questionnaire content | Section 10 safeguards and counsel review (M7) |
| **AI risks:** prompt injection, data exfiltration, hallucination | Section 11.2 controls, evaluation suite, kill switch, and no action tools |
| **Commercial API terms** forbid storing or showing data | A licence review per connector (G40) before it is built |
| **No CI today** | G0 first |
| **Next.js 16 API drift** (route handlers, body limits, caching) | Read `node_modules/next/dist/docs/` at the start of each phase, as `AGENTS.md` requires |
| **Docs drift** across many PRs | Each PR updates the docs it touches. G0 fixes current drift |
