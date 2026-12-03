# Global Search

Platform phase G7 ([GRC_PLATFORM_PLAN.md](GRC_PLATFORM_PLAN.md), section 5.8); decisions in ADR-028
of [DECISION_LOG.md](DECISION_LOG.md), building on the record registry (ADR-023). This document
describes what is built. Limitations are in [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md).

## What it is for

One search box finds a record of any built type by its identifier, its title or name, or words in
its description, and opens it. It is reached from the command palette in the header, which also
lists the pages the person's menu offers.

## Command palette

- Open it with **Ctrl+K** (Cmd+K on a Mac) anywhere in the application, or with the
  "Search records and pages…" button in the header. Press the shortcut again or **Escape** to
  close it; focus returns to where it was.
- With no text, the palette lists the first pages of the person's menu. Typing filters the pages
  by name.
- From two characters it also searches records. Results appear grouped by type (Risks,
  Exceptions, Policies, Controls, Evidence, Assets, Business processes), at most five per type,
  best match first.
- **Up** and **Down** move through the results, **Enter** opens the selected one. A click opens a
  result too.
- A line under the box says what is happening: searching, how many records are shown, that no
  record the person can see matches, or that search is not available.
- The palette is a modal dialog with a labelled combobox and a listbox of grouped options, so
  screen readers announce the selected result and the status line.

The palette replaces the header box that only searched the risk register. Each register keeps its
own search box and filters.

## What is searched

| Record | Identifier and title (ranked higher) | Other text |
| --- | --- | --- |
| Risk | Risk number, title | Executive summary, risk statement, description |
| Exception | Exception number, title | Description |
| Policy | Policy number, title | None |
| Control | Control code, name | Description, objective |
| Evidence document | Evidence number, title | Description, source system |
| Asset | Asset number, name | Description |
| Business process | Process number, name | Description |
| Assessment (since G15) | Assessment number, title | Scope, executive summary |

Each word typed must appear in the record, as a whole word or the start of one (`ransom` finds
"ransomware"). Case does not matter. Punctuation separates words, so `CYB-2026-0001`, `cyb 2026
0001` and `2026-0001` all find that risk, and a record whose identifier is exactly what was typed
comes first. Words are not reduced to a stem (`backups` does not find "backup") and no word is
ignored as too common.

Policy text, evidence version labels, risk assessments, controls as assessed in a risk, policy
versions, assessment answers and other attached records are not searched.

## Who sees what

Search adds no permission. Each type is searched only for people who hold its view permission and
returns only records its own register would show them:

| Record | Permission | Also limited by |
| --- | --- | --- |
| Risk | `risk.view` | Scope, classification clearance, or being named on the risk |
| Exception | `exception.view` | Scope, classification clearance, or being named on the exception |
| Policy | `policy.view` | Classification clearance, or owning or having created the policy |
| Control | `control.view` (since G9; held by the same roles as `risk.view`) | Controls are internal to the organization |
| Evidence document | `evidence.view` | The evidence library's rule: documents the person added or owns, or ones linked to a record they can see and cleared for their classification |
| Asset, business process | `inventory.view` | Scope and classification clearance, or being named on the record |
| Assessment | `assessment.view` (since G15; held by the same roles as `risk.view`) | Scope and classification clearance, or being named on the assessment (owner, lead assessor, creator, reviewer, anyone ever assigned) |

A result row shows only the identifier, the title and the classification, which the register
shows as well. Records in other organizations are never searched. Results never include a record
the person cannot see and never say how many such records matched. An external auditor or vendor
respondent, who holds none of these permissions, gets no results.

## How it works

- Each searched table has a `searchVector` column that PostgreSQL generates from the record's
  text (`search_document`, `simple` configuration) and a GIN index on it. The application never
  writes it, and it changes when the record changes.
- The palette sends `POST /api/v1/search` with `{ "q": "..." }` (see
  [API_DOCUMENTATION.md](API_DOCUMENTATION.md)). The query is in the request body, not the URL.
- The server keeps only letters and digits from the query (at most eight words) and builds the
  text-search query itself, so search operators, quotes and SQL in the text are treated as plain
  words or ignored.
- Each record type's adapter in the record registry ranks matches in its table for the person's
  organization and keeps only those its visibility rule allows, reading more candidates (up to
  1,000 per type) until five visible ones are found.

## Audit and logging

Searches are not audited (plan section 5.8) and change nothing. The query text is not written to
application logs or audit values. Opening a result is an ordinary page view.

## Database

Migration `20261211000000_search_vectors` adds the function `search_document(text, text)`, a
generated `searchVector` column and a GIN index `<Table>_searchVector_idx` on `Risk`,
`Exception`, `Control`, `PolicyDocument`, `Evidence`, `Asset` and `BusinessProcess`. Existing
records are indexed when it runs; no reseed is needed. The rollback script
`prisma/rollback/20261211000000_search_vectors.sql` drops them and keeps every record; global
search then fails until the migration is applied again. Migration `20261218000100_assessments`
(G15) adds the same column and index to `Assessment`; its rollback drops them with the table.
