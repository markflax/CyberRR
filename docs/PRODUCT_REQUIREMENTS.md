# Product Requirements

Status of each requirement is tracked in [IMPLEMENTATION_STATUS.md](IMPLEMENTATION_STATUS.md).
This document states what the product is for and what "done" means.

## 1. Purpose

Give an enterprise one authoritative, auditable record of its cyber risks: what each risk is,
who is accountable, how exposed the organization is before and after controls, whether that
exposure is within approved appetite, what is being done about it, and who approved the position.

It is a system of record with governance built in, not a reporting dashboard over spreadsheets.

## 2. Users

| User | Needs |
|---|---|
| Cyber risk manager | maintain the register, drive assessments, assign owners, report |
| Security analyst | raise and assess risks in their area |
| Business risk owner | understand and own their risks, decide treatment |
| Risk assessor | perform structured, repeatable assessments |
| Risk approver, CISO | review and approve positions with clear accountability |
| Executive, board viewer | see exposure and breaches, and trust the numbers |
| Internal auditor, compliance | verify who did what, when and why |
| System administrator | configure the platform without being able to approve risk |

## 3. Principles

1. Data persists; nothing material lives only in the browser.
2. Authorization is enforced on the server for every record.
3. Every change is attributable and kept.
4. Scores are explainable and tied to a methodology version.
5. Residual risk is a judgment supported by control evidence, not arithmetic on inherent risk.
6. Unassessed is unknown, not low.
7. Accepting a risk does not make an appetite breach disappear.
8. Accountability sits with named business owners; approval is separated from assessment.
9. The product never shows a feature, number or source that is not real.

## 4. Phase 1 requirements (first vertical slice)

| ID | Requirement |
|---|---|
| P1-01 | Sign in with Entra ID; development sign-in available only outside production |
| P1-02 | Role-based permissions with record scope and confidentiality clearance |
| P1-03 | Organization hierarchy: legal entities, regions, business units |
| P1-04 | Create and edit risks with a standardized risk statement and unique identifier |
| P1-05 | Assign an accountable owner; a risk cannot leave Draft without one |
| P1-06 | Register with search, filters, sorting, paging and shareable URLs |
| P1-07 | Risk detail workspace: overview, assessment, controls, treatment, approvals, activity |
| P1-08 | 13-step assessment wizard with saved drafts |
| P1-09 | Versioned scoring engine with explanations |
| P1-10 | Link controls with separate design and operating effectiveness and evidence reference |
| P1-11 | Appetite and tolerance evaluation |
| P1-12 | Treatment strategy, action, owner, due date and target risk |
| P1-13 | Submission checks, approval with segregation of duties, return with reason |
| P1-14 | Executive dashboard with drill-down metrics and inherent, residual and target heat maps |
| P1-15 | Assessment history retained; prior approved assessments superseded, not overwritten |
| P1-16 | Append-only audit history with viewer |
| P1-17 | CSV export, authorized and audited |
| P1-18 | Read API for the register |
| P1-19 | Removable demo data for a fictional enterprise with at least 50 risks |
| P1-20 | Import (CSV, Excel, JSON) with validation and rollback |
| P1-21 | Saved views, My Workspace, command palette |
| P1-22 | Point-in-time snapshots and period comparison |
| P1-23 | Editing of methodology and appetite through the UI, with versioning |

P1-01 to P1-19 are delivered. P1-20 is delivered for CSV only. P1-21 is delivered except the command
palette: saved views and My Workspace are personal (no shared views). P1-22 and P1-23 are delivered;
see the backlog for follow-ups.

## 5. Later phases (summary)

- **Phase 2, governance depth:** formal risk acceptance with expiry, exceptions, POA&M, control
  testing, evidence repository, framework mapping, configurable workflow and approval tiers,
  notifications, user administration.
- **Phase 3, intelligence:** key risk indicators, integrations (vulnerability, asset, identity,
  ticketing), emerging risks, incident linkage and materiality support.
- **Phase 4, quantification and reporting:** loss estimation, scenario analysis, board
  reporting packs, enterprise roll-up.

The research pass proposed a broader data model for these phases; see
[RESEARCH_AND_BENCHMARKS.md](RESEARCH_AND_BENCHMARKS.md) section 6 and ADR-012.

## 6. Non-functional requirements

| Area | Requirement | Phase 1 position |
|---|---|---|
| Security | See [SECURITY.md](SECURITY.md) | baseline in place, gaps listed |
| Auditability | Every mutation and export recorded with actor, time, before and after | met |
| Integrity | Governance rules enforced in the database as well as the application | met for the rules listed in [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md) |
| Concurrency | No silent overwrite of concurrent edits | met for risk edits (row version) |
| Accessibility | Keyboard operable, labelled inputs, colour not the only signal | applied in build; no formal audit performed |
| Performance | Register and dashboard responsive at enterprise scale | not measured; tested only with about 60 risks |
| Availability, backup | Defined for production | not defined; no production deployment exists |

## 7. Definition of done

A feature is done when it persists, is authorized on the server, is audited, validates input,
handles errors, has passing tests at the appropriate layers, is documented, and has its
limitations recorded.
