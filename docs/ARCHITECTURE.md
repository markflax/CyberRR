# Architecture

## Overview

A single Next.js 16 application (App Router) backed by PostgreSQL 16, structured as a modular
monolith. There are no separate services, queues or caches in Phase 1.

```
Browser
  │
  ▼
src/proxy.ts                 correlation id, nonce CSP, sign-in gate
  │
  ├── src/app/(app)/**       server-rendered pages
  ├── src/app/(app)/actions.ts   server actions (all UI mutations)
  └── src/app/api/v1/**      REST handlers wrapped by apiHandler
  │
  ▼
src/server/auth/session.ts   session → RequestContext (user, organization, roles)
  │
  ▼
src/server/domains/*/service.ts
     validate (Zod) → authorize → apply rules → persist + audit in one transaction
  │                         │
  ▼                         ▼
pure rule modules        src/server/db.ts → Prisma → PostgreSQL (role crip_app)
```

## Source layout

| Path | Responsibility |
|---|---|
| `src/proxy.ts` | per-request correlation id, Content Security Policy, redirect to sign-in |
| `src/app/login`, `src/app/api/auth` | sign-in page and next-auth handler |
| `src/app/(app)` | authenticated pages: dashboard, My Work (`workspace`), notifications, risks, exceptions, inventory (assets, business processes), controls (Control Library register, new and edit pages, control detail, the Policy and Control Mapping change history), evidence library, policy library (with the Policy Exceptions preset), control testing (overview, tests register, record and edit pages, test detail, test plan, deficiencies register), the Statement of Applicability (`soa`: register, statement, entry, organization control, published version), assessment templates and builder (`assessments/templates`: register, template, version, preview; `assessments/builder`: drafts, builder, question library), assessments (`assessments/all`, `assessments/new`, `assessments/{number}` with its tabs and submissions, `assessments/history`, Assessment Findings at `assessments/findings`, and the Control Assessments preset at `controls/assessments`), findings (the register shared with Assessment Findings in `findings/_components`), remediation actions (and the exceptions Remediation Plans tab), approvals, snapshots, audit, admin (methodology, users, organization structure, workflow definitions, scheduled jobs) |
| `src/app/(app)/actions.ts` | server actions; thin wrappers over domain services |
| `src/app/(print)` | pages laid out for browser printing outside the application shell, still behind sign-in and the same authorization: the Statement of Applicability print view |
| `src/app/api/v1` | `health`, `risks`, `risks/export`, `exceptions`, `exceptions/export`, `assets/export`, `processes/export`, the exception evidence routes (list, add, new version, download), and the evidence library routes (`evidence/upload`, `evidence/{id}/versions`, `evidence/{id}/versions/{version}`, `evidence/export`), `policies/export`, `findings/export`, `remediation/export`, `controls/tests/export`, `controls/deficiencies/export`, `soa/{id}/export` and `assessments/export` |
| `src/components` | UI components; `shell/` for the application frame; `record/` for the shared record detail kit (header, tabs, related records, activity with comments) and `register/` for the shared register kit (filter panel, results table, column chooser, export, saved views); `charts/` for the SVG chart kit (bar, stacked bar, trend line, aging buckets, matrix, each with a table fallback), and `GlobalFilterBar` and `MetricTile` for dashboards (ADR-029) |
| `src/lib` | navigation definition, formatting helpers, inventory option lists (`inventory.ts`), register column helpers (`register.ts`), the standard record tabs (`record-tabs.ts`), chart scales (`charts.ts`), the assessment template evaluator (`template-logic.ts`: conditions, cycles, required questions, scoring, shared by the builder preview and the server) template labels (`assessment-templates.ts`), and the assessment lifecycle table, answerer rule and submission rules shared by the questionnaire and the server (`assessment-records.ts`); pure, usable on client and server |
| `src/server/auth` | next-auth options, configuration checks, session to context |
| `src/server/authz` | permission table (composed from `grants/`, one file per domain), record-level authorization, and `scope.ts` (business unit, legal entity and region scope; pure) |
| `src/server/domains/user` | user, role and scope administration; `loadUserScope` builds the scope for each request context |
| `src/server/audit` | audit writer and reader |
| `src/server/bootstrap` | creates an organization with default methodology, appetite and categories |
| `src/server/domains/scoring` | scoring engine (pure), repository, methodology overview |
| `src/server/domains/appetite` | appetite evaluation (pure) |
| `src/server/domains/workflow` | lifecycle states and transitions (pure) |
| `src/server/domains/risk` | risk schemas and service, register filters, export |
| `src/server/domains/assessment` | submission rules (pure), assessment and approval service; the assessed-control record adapter (`record.ts`) |
| `src/server/domains/control` | control library service (register, create and edit, designation, applicability, compensation, bulk owner reassignment, export), its schemas and pure rules (`schemas.ts`, `rules.ts`), the control record adapter (`record.ts`) and its evidence roles (`evidence-rules.ts`) |
| `src/server/domains/dashboard` | the executive dashboard: the risk domain's registered metrics, heat maps, category breakdown and the hidden-by-access count |
| `src/server/platform/metrics` | metric registry (ADR-029): metric types and versioning (`types.ts`), global filters and their mapping to each domain (`global-filters.ts`, pure), month and age buckets (`buckets.ts`, pure), `defineMetricDomain` (`domain.ts`) and the list of domains (`registry.ts`). Each domain's metrics live in `domains/<domain>/metrics.ts` (risk, exception). See [METRICS_AND_DASHBOARDS.md](METRICS_AND_DASHBOARDS.md) |
| `src/server/platform/records` | record registry and access dispatcher (ADR-023): one adapter per record type, supplied by the owning domain (`domains/<domain>/record.ts`); activity merging (pure) |
| `src/server/platform/search` | global search (ADR-028): query parsing, rank order and grouping (pure, `query.ts`), ranked candidate matching against each table's generated `searchVector` (`match.ts`), and the service that fans out through the record registry (`service.ts`), served by `POST /api/v1/search`. See [GLOBAL_SEARCH.md](GLOBAL_SEARCH.md) |
| `src/server/platform/comments` | shared append-only comments on any registered record, and a record's merged timeline |
| `src/server/domains/organization` | legal entity, region and business unit administration (ADR-024) |
| `src/server/domains/inventory` | assets and business processes: rules (pure), input schemas and register filters, service (records, retirement, links to risks and between processes and assets, exports), asset CSV import, record adapters. See [INVENTORY.md](INVENTORY.md) |
| `src/server/domains/savedview` | personal saved register views per register (`risks`, `exceptions`, `assets`, `processes`, `evidence`, `policies`, `controls`, `findings`, `remediation` and others): query and column canonicalization per register (pure) and service |
| `src/server/domains/exception` | exception management: lifecycle and validity, submission rules, approval routing, policy document, register filters and default taxonomy (pure); service. See [EXCEPTION_MANAGEMENT.md](EXCEPTION_MANAGEMENT.md) |
| `src/server/domains/workspace` | My Work: due state, party roles and assessment grouping (pure, `rules.ts`); composes the `listMy*` functions of the risk, assessment, treatment, exception, evidence, policy, notification and delegation services. It reads no other domain's tables |
| `src/server/domains/notification` | notification rules, dedupe keys and text (pure, `rules.ts`), the person's inbox and preferences (`service.ts`), and the email and Teams adapters through Microsoft Graph, off by default (`channels.ts`). See [MY_WORK_AND_NOTIFICATIONS.md](MY_WORK_AND_NOTIFICATIONS.md) |
| `src/server/domains/delegation` | approval delegation: period, overlap and state rules (pure), schemas, service (create, revoke, list) |
| `src/server/domains/job` | the Scheduled Jobs page's read of jobs and runs (`job.view`) |
| `src/server/jobs` | the job runner (`runner.ts`: one run per organization, a PostgreSQL session advisory lock per job, the read-only per-person context, one `SYSTEM` audit event per run) and the reminders job (`reminders.ts`), started by `scripts/run-jobs.ts` (ADR-027) |
| `src/server/files` | subject-agnostic file layer: store (PostgreSQL), malware scanner, content sniffing, size policy, upload (ADR-020) |
| `src/server/domains/evidence` | evidence library: documents, versions, catalog, reviews, links to subjects through the evidence part of the record registry's adapters (`subjects.ts` dispatches through the registry), reuse across records, library register and export; rules (pure: classification floor, expiry, review blocker, completeness by role); the evidence document record adapter (`record.ts`). See [EVIDENCE_LIBRARY.md](EVIDENCE_LIBRARY.md) |
| `src/server/platform/workflow` | workflow and approval engine (ADR-026): definition schema, validation against a record type's descriptor and routing (pure, `definition.ts`), the record type registry (`registry.ts`), definition proposals and decisions (`definitions.ts`), and the runtime (`engine.ts`: record versions, runs, steps, decisions, ending runs) that runs inside the calling domain's transaction. Record types: policy versions (G5) and control mappings (G10) |
| `src/server/domains/policy` | Policy Library: material content, routing facts, submission rules, evidence freeze and review due (pure, `rules.ts`), the policy record type descriptor and default definition (`workflow.ts`), input schemas, service, record adapters for documents and versions (`record.ts`). See [POLICY_LIBRARY.md](POLICY_LIBRARY.md) |
| `src/server/domains/framework` | framework library (ADR-031): catalog formats, parsing of JSON, CSV and OSCAL, structure and licence-content rules (pure, `catalog.ts`); the shipped public catalogs and the identifiers-only ISO/IEC 27001 catalog (`builtin.ts`, files in `catalogs/`); succession, version decision, mapping submission, coverage and deadline rules (pure, `rules.ts`); the mapping record type descriptor and default definition (`workflow.ts`); input schemas; the library, import, applicability, obligation and export service (`service.ts`) and the mapping service on the workflow engine (`mapping.ts`). See [FRAMEWORK_LIBRARY.md](FRAMEWORK_LIBRARY.md) |
| `src/server/domains/finding` | findings (ADR-032): lifecycle and closure rules, prefill of a proposed risk (pure, `rules.ts`), input schemas, the register, record, link, close, export and My Work service (`service.ts`), and "propose a risk" from a finding or an exception (`proposal.ts`, which creates the risk through the risk domain's `insertNewRisk` and links it through the exception domain's exported function); since G16 (ADR-037) the finding rules of a submitted or approved assessment and the citation (pure, `evaluate.ts`), proposing findings from them inside the assessment's transaction (`generated.ts`, called by the assessment domain, with control links through the control domain's `controlsMappedByCode`) and triage (`triage.ts`). See [FINDINGS_AND_REMEDIATION.md](FINDINGS_AND_REMEDIATION.md) and [ASSESSMENT_FINDINGS.md](ASSESSMENT_FINDINGS.md) |
| `src/server/domains/controltest` | control testing (ADR-033): the roll-up rule, schedule, due state, transitions and independence and submission rules (pure, `rules.ts`), input schemas, and the service (plans, tests, submit, return, cancel, review, register, export, overview, My Work). A failing review creates the deficiency through the finding domain's `recordControlDeficiency` (`finding/deficiency.ts`), the remediation action through the remediation domain, and flags exceptions and risks through their domains' exported functions. See [CONTROL_TESTING.md](CONTROL_TESTING.md) |
| `src/server/domains/assessmenttemplate` | assessment templates (ADR-035): lifecycle, edit, new-version and archive refusals, publication checklist, keys, ordering, content and its hash (pure, `rules.ts`), the 18 starter templates (`starters.ts`), the record type descriptor and default publication definition (`workflow.ts`), input schemas, and the service (templates, versions, builder edits, question library, submit, withdraw, decide, clone, archive, preview data, My Work), and the published content an assessment is answered against |
| `src/server/domains/assessmentrecord` | assessments (ADR-036): the submitted content, its option labels and score explanation, and reading it back (pure, `rules.ts`), the record type descriptor and default review and approval definition (`workflow.ts`), the record registry adapter for comments, evidence and search (`record.ts`), input schemas, and the service (set-up, assignments and delegation, answers, evidence requests, submit, review, decide, withdraw, outcome, reassessment, register, export, My Work, approvals); submission and final approval evaluate the template's finding rules through the finding domain (G16) |
| `src/server/domains/soa` | Statement of Applicability (ADR-034): ISO recognition, licensed-text rule, submission rules, content building, hashing, the difference between versions and the CSV (pure, `rules.ts`), the record type descriptor and default definition (`workflow.ts`), input schemas, and the service (create, edit, attest, entries, links, organization controls, submit, decide and publish, withdraw, register, detail, versions, export, print, approvals). Published content is read from the approved record version, never rebuilt |
| `src/server/domains/remediation` | remediation actions of findings and exception plans: status transitions with segregation of duties, due-date and dependency rules and the cycle check (pure, `rules.ts`), input schemas, and the service (create, edit, progress, due dates, dependencies, register, export, My Work) |
| `src/server/canonical.ts` | canonical JSON and SHA-256 of record content (sorted keys) |
| `src/server/domains/snapshot` | on-demand position snapshots and comparison (ADR-016) |
| `src/server/domains/methodology` | proposal and approval of scoring and appetite changes (ADR-015) |
| `src/server/domains/treatment` | treatment progress, validation and due-date history rules and service |
| `src/server/domains/user` | user and role administration |
| `src/server/{api,csv,db,errors,request-origin,validation}.ts` | cross-cutting helpers; `request-origin.ts` is the cross-site check used by `apiHandler` |
| `prisma` | schema, migrations, seed and demo data |
| `scripts` | database setup, demo data removal, the scheduled job command (`run-jobs.ts`, `npm run jobs:run`), the developer build of the shipped framework catalogs (`build-framework-catalogs.ts`) |
| `tests` | unit, integration, end-to-end |

## Request flow for a mutation

1. The proxy assigns a correlation id and checks that a session exists.
2. The server action obtains a `RequestContext` from the session. The context is built from the
   database (user, organization, active role assignments), not from client input.
3. The domain service validates input, loads the record, and authorizes against it.
4. Business rules run (pure functions).
5. One database transaction writes the change and the audit event.
6. The page is revalidated.

Typed errors (`src/server/errors.ts`) carry a code. Server actions return them as form state;
API handlers map them to 401, 403, 404, 409 and 422.

## Key design points

- **One filter definition.** `riskFilterSchema` drives the register, the CSV export, the API and
  every dashboard drill-down, so a dashboard number and the list behind it come from the same
  query definition. `exceptionFilterSchema` and `exceptionFilterWhere` do the same for
  exceptions.
- **Snapshot on the risk.** When an assessment is approved, its scores, ratings, appetite status
  and treatment strategy are copied onto the `Risk` row. Lists and dashboards read the snapshot;
  the assessments remain the history.
- **Pure rule modules.** Scoring, appetite, lifecycle, submission rules and the permission table
  have no database access and are unit tested directly.
- **Defence in depth for governance rules.** Owner required outside Draft, segregation of
  duties, rationale on approval, one open assessment per risk and audit immutability are enforced
  in services and again in the database.
- **Feature flags in navigation.** Unbuilt modules are listed in `src/lib/navigation.ts` with
  `enabled: false` and are not rendered. An item can have one level of children (Exception
  Management) and a permission; the layout drops items the person lacks the permission for.
  Counts (exception approvals waiting) come from the owning service.
- **Validity derived when read.** An exception's active or expired status and whether its
  authorization is valid are computed from its dates and today's date, in the service and as
  SQL date predicates in its filters, so nothing depends on a scheduled job (ADR-018).
- **Shared file and evidence layer.** `src/server/files/` (file store, malware scanner, content
  sniffing, size policy, upload and download) knows nothing about subjects. `domains/evidence`
  owns evidence records and links to subjects through the record registry; the exception
  domain supplies its adapter, rules and permissions. Controls and assessed controls attach the
  same way (G4). Other modules can attach by adding an enum value, a nullable foreign key and
  an adapter (ADR-020, ADR-023, ADR-025). The library itself (`evidence.*` permissions) reads a
  document through its links: a document is visible when the reader can see a record it
  supports, or uploaded or owns it.
- **One record registry.** Shared services (evidence, comments, related records, search) never
  read another domain's table. They ask `platform/records/registry.ts`, which dispatches to the
  owning domain's adapter, so "can this person see this record" has one answer per record type
  and scope, clearance and party access apply everywhere. A record type without an adapter does
  not compile (ADR-023). Global search asks each adapter for matches; the adapter ranks them with
  PostgreSQL full-text search and keeps only what its own visibility filter allows (ADR-028).
- **One record and register kit.** Detail pages use the shared header, tab bar (checked against
  the standard tabs by `defineRecordTabs`), related-records panel and activity panel; registers use
  the shared filter panel, results table, column chooser and saved views. Filters, sort, page and
  column selection all live in the address.
- **Links belong to the record that gains them.** The inventory domain owns `RiskAsset`,
  `RiskProcess` and `ProcessAsset`; it reads risks only through `loadRiskAccess` from the risk
  service and applies the risk's edit rule. The exception domain checks a scope item's asset with
  `findVisibleAsset` from the inventory service, and reads the asset joined to its own scope items
  only to show it, filtered with `canViewAsset` (ADR-024).
- **One API wrapper.** Every route handler uses `apiHandler(request, fn)`, which refuses
  cross-site mutating requests before resolving the session.
- **Approval bound to content.** An exception's approval steps and decisions reference an
  immutable version of its content and that content's SHA-256.
- **One approval engine for new record types.** A record type supplies a descriptor (the facts
  routing may test, the parties it names, the roles that may approve it, the fields a state may
  require) and calls the engine inside its own transaction. The definition (stages, conditional
  steps, approvers, SLA, escalation, required fields, excluded parties) is data, changed by
  proposal and approval; the record's lifecycle stays in its domain. Policies are the first user
  (ADR-026).

- **Jobs act through the services, as nobody.** A scheduled job never reads another domain's
  tables or takes decisions. For each person it builds a read-only `RequestContext` from that
  person's current roles and scope and calls the same `listMy*` service functions My Work uses, so
  a reminder can only point at work the person can see. `recordAudit` and the approval engine
  refuse a read-only context. The job writes only notifications and its own run, and one audit
  event per run with actor type `SYSTEM` (ADR-027).
- **A proposed risk is an ordinary risk.** "Propose a risk" prefills the normal risk form; saving
  creates the risk through the risk domain's own creation function, so it is a Draft with no
  assessment, and the link back to the finding or exception is written in the same transaction.
  Nothing creates a risk without a person saving it (ADR-032).
- **Delegation lends a role, not an identity.** The engine checks the decider and, under a
  delegation, the delegator against the run's excluded parties and earlier deciders; the
  database checks the same with a CHECK, a unique index and the decision trigger.

## Multi-organization

Every tenant-owned row carries `organizationId` and every query filters on the caller's
organization. A user belongs to one organization. This has integration test coverage for risks.
There is no cross-organization administration and no row-level security in the database.

## What is deliberately absent

An in-process scheduler (jobs are started by the operator's scheduler, ADR-027), external
notification delivery in use (adapters exist and are off), caching, rate limiting, object storage
(files are in PostgreSQL), business-unit access scoping, a configurable workflow engine for risks and exceptions, and any
external integration. The platform expansion plan builds these as shared services
([GRC_PLATFORM_PLAN.md](GRC_PLATFORM_PLAN.md), section 5). See
[KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md).
