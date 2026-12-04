# Integrations

## Current state (G20)

An **integration framework** connects inbound data sources read-only. Connectors are **off by default**
(`INTEGRATION_<NAME>_ENABLED` must be `true` in the environment). Secrets are stored by **reference**
(an environment variable name on `IntegrationConnection.secretRef`), never in the database, logs,
audit values or exports.

### Built connectors

| Connector | Key | What it does |
|---|---|---|
| CISA Known Exploited Vulnerabilities | `cisa_kev` | Pulls the public JSON feed into `ThreatIndicatorRef` with source attribution and deduplication |

Scheduled sync runs under the service identity `integration` (`actorType = INTEGRATION` in audit
history) via `npm run jobs:run -- --job integration_sync`.

### Administration

**Administration → Integrations** (`/admin/integrations`, permission `integration.view`) lists
**every integration named in the platform specification** with its true catalog status (not built,
interface only, built and not verified, or verified on a date). Unbuilt connectors have no action
buttons.

### Webhooks

`POST /api/v1/integrations/webhooks/{organizationSlug}/{connectorKey}` accepts signed payloads when
the connector is enabled and a webhook secret is configured. Requests must include
`X-CyberRR-Signature`, `X-CyberRR-Timestamp` and `X-CyberRR-Nonce`. Replayed nonces are refused.

### Other integration-related behaviour

- **Microsoft Entra ID** sign-in exists but has not been verified against a tenant (`entra_directory`
  in the catalog).
- **CSV / JSON / OSCAL import** and **framework catalogs** are in-product file workflows, not outbound
  connectors (`file_import` is marked verified in the catalog).
- **Email and Teams** notification adapters (G6) are listed in the catalog and remain off unless
  explicitly enabled.

## Rules

- Credentials come from a secret store or environment, never from source or the database in clear text.
- Imported data is labelled with its source, observation time and verification status.
- Simulated or sample connector output outside demo organizations is forbidden.
- Sending enterprise data off the machine requires explicit approval (M10) per connector or channel.

## Planned (G40 and later)

Commercial connectors (Sentinel, Defender, vulnerability platforms, CMDB, ticketing, ratings vendors)
ship one at a time after API and licence verification. See section 8.8 of
[GRC_PLATFORM_PLAN.md](GRC_PLATFORM_PLAN.md).