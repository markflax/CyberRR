# Reporting snapshots (G27)

Multi-domain, append-only reporting snapshots for month, quarter and year comparisons. Position
snapshots (`/snapshots`) remain risk-only; reporting snapshots record risk, exception and
engagement metrics together.

## Capture

- On demand at **Governance and Reporting → Reporting Snapshots** (`reporting.snapshot.capture`).
- Scheduled monthly and quarterly via `npm run jobs:run -- --job report_snapshots` when
  `REPORT_SNAPSHOT_SCHEDULE_ENABLED=true`.
- Each snapshot stores every domain's metric values, definition fingerprint, and risk and
  exception rows (with classification).

## Comparison

- Choose two snapshots with the same combined `metricsVersion` to subtract metric values.
- Different definition versions show side-by-side values without deltas.

## As-of queries

- `GET /api/v1/reporting/as-of/exceptions?date=YYYY-MM-DD` counts exceptions whose authorization
  periods covered that day (`exception.view`).
- `GET /api/v1/reporting/as-of/record-versions?date=YYYY-MM-DD` lists `RecordVersion` rows created
  on or before that day (`audit.view`).