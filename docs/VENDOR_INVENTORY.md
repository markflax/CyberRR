# Vendor inventory (G21)

Third-party organizations the enterprise relies on, recorded as `VND-` identifiers with services, contacts, business scope and inherent tiering.

## What exists

- **Register** at `/vendors/inventory`: filters (status, category, effective tier, owner, business unit), column chooser, saved views, CSV export (`vendor.export`), paging and sort in the URL.
- **Record**: legal and trading names, parent vendor, category, confidentiality, contract summary, data-access flags, five owner roles, many-to-many business units, retire/reactivate with reason (never deleted).
- **Tiering**: eleven weighted factors under model version `g21-tier-v1`; recommended tier with a line-by-line explanation; confirm recommended tier or override with justification (`vendor.tier`). Procurement may maintain records but not tier.
- **Risk links**: linking a vendor to a risk is a risk edit (`risk.edit`), audited on the risk, shown on the risk's Assets and Processes tab and on the vendor Relationships tab.
- **Comments and history** through the shared record kit (`VENDOR` record type).
- **Global search** includes vendors the caller may see (`vendor.view`).

## Permissions

| Permission | Purpose |
|---|---|
| `vendor.view` | See the register and a vendor the visibility rules allow |
| `vendor.manage` | Create and edit vendors (`any` or `party` on named owners) |
| `vendor.tier` | Confirm or override tier (`any` or `party`; not granted to procurement) |
| `vendor.export` | Filtered CSV export, audited |
| `vendor.comment` | Append-only comments on vendors the caller may comment on |

## Methodology note

Tier bands are organization defaults from a weighted factor model, not a framework mandate. An incomplete factor set keeps the recommendation conservative until every factor is recorded. Confirmed tier is explicit; it is not implied from inherent risk ratings on linked risks.