# Integrations

## Current state

**No integrations are implemented.** The platform does not connect to any external system other
than Microsoft Entra ID for sign-in, and that connection has not been tested against a real
tenant.

The system names in the demo data (Navigator, Oracle ERP, Polaris, Easyjob, Microsoft 365) are
labels on fictional risks. Nothing is read from or written to those systems.

The "Integrations" navigation item is disabled. The `integration.manage` permission exists in
the permission table for later use and guards nothing yet.

## What exists that integrations can build on

- `AuditEvent.sourceSystem` records where a change originated; it is `platform` for everything
  today.
- The read API in [API_DOCUMENTATION.md](API_DOCUMENTATION.md).
- CSV export.

## Planned (not started)

| Integration | Purpose | Phase |
|---|---|---|
| File import (CSV, Excel, JSON) | bulk load of risks with validation and rollback | 1, outstanding |
| Entra ID groups | role assignment from directory groups | 2 |
| Email or Teams notifications | approvals and overdue items | 2 |
| Ticketing | treatment actions as tickets | 3 |
| Vulnerability and asset sources | evidence for likelihood and control operation | 3 |

## Rules for any integration

- Credentials come from a secret store or environment, never from source or the database in
  clear text.
- Imported data is labelled with its source and time, and never overwrites an approved
  assessment.
- Simulated or sample data is labelled as such in the UI.
- Sending enterprise data to an external service, creating external tickets and sending external
  notifications each require explicit approval before being enabled.
