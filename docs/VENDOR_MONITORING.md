# Vendor continuous monitoring and fourth-party risk (G25)

## Monitoring signals

- Identifiers: `SIG-YYYY-NNNN`.
- Sources: manual entry, CSV import when `VENDOR_MONITORING_SIGNAL_IMPORT_ENABLED=true` (off by default), and the CISA KEV connector when `INTEGRATION_CISA_KEV_ENABLED=true` and product mappings exist on the vendor.
- Each signal is tied to exactly one vendor, asset or control.
- `verificationStatus` starts `UNVERIFIED` for manual and connector-created vendor signals until a holder of `vendor.manage` verifies or disputes the signal.
- Verified signals that meet threshold rules create or refresh a **PROPOSED** finding with source `MONITORING`, idempotent per `MonitoringReviewLink.ruleKey`.

## Fourth-party dependencies

- `VendorDependency` records subprocessors, hosting providers and shared infrastructure per vendor.
- Concentration analysis (pure functions) flags shared critical providers, geographic concentration, single points of failure and providers without viable alternatives.
- The Fourth-Party Risk page shows flags, a dependency table and an accessible SVG graph.

## Jobs

After each successful `integration_sync` run, the scheduler matches KEV indicators to vendor product mappings and creates unverified `KEV_EXPOSURE` signals, and may create concentration review findings when flags apply.

## Permissions

No new permissions. Use existing `vendor.view` and `vendor.manage`.