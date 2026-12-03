# Organization Context and Inventory

Platform phase G3 ([GRC_PLATFORM_PLAN.md](GRC_PLATFORM_PLAN.md)); decisions in ADR-024 of
[DECISION_LOG.md](DECISION_LOG.md). This document describes what is built. Limitations are in
[KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md).

## What it is for

Risks and exceptions name what they affect. The inventory gives those names a record: which
applications, systems and processes the organization has, who owns them, how important they are
and what data they hold. Later phases (control evidence, vendors, assessments, CMDB sync in G40)
point at the same records.

## Organization structure

`/admin/organization` (Administration → Organization Structure) maintains legal entities, regions
and business units.

- Needs `config.manage` (Platform Administrator) and organization-wide access. Placing a business
  unit in a region or legal entity changes which records every user limited to that region or
  entity reaches, so a scoped administrator is refused.
- Create, rename, and set a business unit's legal entity and region (or clear them). Every change
  needs a reason and is audited (`organization.legal_entity_created`, `…_updated`,
  `organization.region_created`, `…_updated`, `organization.business_unit_created`, `…_updated`)
  with previous and new values.
- Names are unique per organization ignoring case. An unchanged entry is refused.
- The administrator's roles and scope are re-read after locking the organization row, so a change
  made with authority that was just removed is refused. The rows have no `rowVersion`; the lock
  serializes changes.
- Nothing is deleted. Service: `src/server/domains/organization/service.ts`.

## Records

| | Asset | Business process |
|---|---|---|
| Number | `AST-YYYY-NNNN` | `BPR-YYYY-NNNN` |
| Register | `/inventory/assets` | `/inventory/processes` |
| Type-specific fields | `kind`: application, system, infrastructure, cloud resource, data store, endpoint group, other; business owner and technical owner | stated `criticality` (low to critical), stated recovery time and recovery point objectives in minutes; process owner |
| Shared fields | name, description, crown-jewel flag, data classification, record classification, business unit, legal entity, region, status, provenance, `rowVersion` | the same |

- **Data classification** is the classification of the data the record holds or processes. It is
  nullable: not recorded is shown as "Not recorded", never as Public or low.
- **Record classification** is who may see the inventory record (Internal by default), with the
  same clearance rule as risks.
- **Recovery objectives** are what the business states. They are labelled as stated and are not
  tested or measured. Shown as days, hours and minutes; missing values are "Not recorded".
- **Status**: active or retired. Retiring and reactivating need a reason and the record's version;
  a retired record keeps its links, cannot be edited, and cannot be newly linked. Records are never
  deleted; the runtime database role has no DELETE on either table.

## Access

| Permission | Who |
|---|---|
| `inventory.view` | every internal role, within clearance and business unit, legal entity and region scope; a named owner or the creator always sees their record. External roles: none |
| `inventory.manage` | CISO, cyber risk manager, platform administrator (any); risk analyst and business risk owner (records they own or created) |
| `inventory.import` | CISO, cyber risk manager, platform administrator (import also needs `inventory.manage`) |
| `inventory.export` | CISO, cyber risk manager, platform administrator, risk analyst, internal auditor, compliance manager |
| `inventory.comment` | CISO, cyber risk manager, platform administrator (any); risk analyst and business risk owner (party) |

Grants: `src/server/authz/grants/inventory.ts`. Record checks: `canViewAsset`, `canOnAsset`,
`assetVisibilityWhere` and the process equivalents in `src/server/authz/authorize.ts`. A record the
caller may not see is reported as not found. A limited user cannot create a record outside their
scope or move one out of it.

## Links

| Link | Needs | Audited on |
|---|---|---|
| Risk to asset, risk to process (`RiskAsset`, `RiskProcess`) | `risk.edit` on the risk, which must not be closed or archived; view access to the asset or process, which must be active | the risk (`risk.asset_linked`, `risk.asset_unlinked`, `risk.process_linked`, `risk.process_unlinked`) |
| Process to asset (`ProcessAsset`) | `inventory.manage` on the process; view access to the asset; both active | the process (`business_process.asset_linked`, `…_unlinked`) |
| Exception scope item to asset (`ExceptionScopeItem.assetId`) | editing the exception draft; a newly named asset must be visible and active; an asset already named is kept without a re-check | the exception, as part of the draft change |

Audit values of a link hold the other record's id only. Each side lists the linked records the
viewer can see and counts the rest. The risk's **Assets and Processes** tab manages risk links;
the asset's **Relationships** tab shows risks, processes and exceptions; the process's
**Relationships** tab shows risks and manages its assets. The risk's free-text "affected asset or
process" is unchanged.

An approved exception version's content hash covers `assetId` only when a scope item has one, so
versions approved before G3 keep their hash.

## Provenance

| Origin | `sourceSystem` | `verificationStatus` |
|---|---|---|
| Entered on screen | none | none |
| CSV import | `csv-import`, with the row's `source_record_id`, `observed_at`, `confidence` and the import time | `UNVERIFIED` |
| Demo seed | `demo-seed` | `SIMULATED`, allowed only in a demonstration organization (service and trigger) |

`AI_DRAFT` is refused by the service. A check constraint makes provenance all or nothing.

## Asset CSV import

`/inventory/assets/import`, on the risk import pattern (`src/server/domains/inventory/import.ts`):

1. Download the template (one row that imports cleanly in the demo organization).
2. Choose a `.csv` file of at most 512 KB and 500 assets. The check lists every problem with its
   line and column and saves nothing.
3. **Import** sends the file again with the hash of the checked file. A different file is refused.
   All rows are created in one transaction with one `ImportBatch` (`module` `assets`) and an
   `import.committed` audit event, or none are.

Owners are matched by email among active users of the organization; units by exact name. Every row
must be inside a limited importer's scope. The same file cannot be imported twice, and a
`source_record_id` already imported (or repeated in the file) is refused.

## Registers and exports

Both registers have filters (kind, data classification, status, owner, business unit and region
for assets; criticality and the same scope filters for processes), a crown-jewel filter, sorting,
paging, saved views (`assets`, `processes`), the column chooser and CSV export
(`/api/v1/assets/export`, `/api/v1/processes/export`). Exports apply the register's visibility
filter, are formula-safe (`toCsv`) and are audited (`asset.exported`, `business_process.exported`).

## Record kit

`ASSET` and `BUSINESS_PROCESS` are registered record types (`src/server/domains/inventory/record.ts`),
so comments, related records and history go through the shared kit. Detail tabs: Overview,
Relationships, History.

## Database

Migrations `20261207000000_inventory_enums` and `20261207000100_inventory`; rollback
`prisma/rollback/20261207000100_inventory.sql`. Checks, triggers and unique indexes are listed in
[DATABASE_SCHEMA.md](DATABASE_SCHEMA.md) and verified at start-up by `src/server/db-protections.ts`.

## Demo data

`prisma/demo-inventory.ts`, called from the seed through the inventory service as the cyber risk
manager: 10 assets (4 crown jewels; one Restricted record; one without a data classification) and
4 processes (one without stated criticality or recovery objectives), all `SIMULATED`, with 17
risk links and process to asset links. `scripts/remove-demo-data.ts` removes them before risks.
