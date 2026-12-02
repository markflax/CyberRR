# API Documentation

Base path: `/api/v1`. The API is small in Phase 1: one public health check and two read
endpoints. All writes go through the web application.

## Authentication

Session cookie from the web sign-in. There are no API keys or bearer tokens yet, so the API is
usable from a signed-in browser session only.

## Conventions

- JSON responses, except the CSV export.
- Every response carries `x-correlation-id`.
- Authorization is identical to the UI: results are limited to the caller's organization and to
  the risks their roles and clearance allow.

Error shape:

```json
{ "error": { "code": "FORBIDDEN", "message": "…", "issues": [] } }
```

`issues` lists field-level problems for validation errors. A request with no session is refused
by the proxy before it reaches a handler; that 401 body carries `correlationId` instead of
`issues`. Unexpected failures return 500 with code `INTERNAL` and no internal detail.

| Status | Meaning |
|---|---|
| 401 | not signed in |
| 403 | signed in, not permitted |
| 404 | not found, or not visible to the caller |
| 409 | conflict, for example a stale record version |
| 422 | validation failed; field issues included |

## GET /api/v1/health

Public. Returns 200 `{"status":"ok"}` when the database is reachable and holds its governance
protections; otherwise 503 `{"status":"unavailable"}`, with the reason in the server log only.

## GET /api/v1/risks

Requires `risk.view`. Returns one page of the register.

Paging and sorting:

| Parameter | Values | Default |
|---|---|---|
| `page` | 1 and up | 1 |
| `pageSize` | 1–100 | 25 |
| `sort` | `riskNumber`, `title`, `residualScore`, `inherentScore`, `targetScore`, `lifecycleStatus`, `nextReviewDate`, `createdAt`, `updatedAt` | `residualScore` |
| `dir` | `asc`, `desc` | `desc` |

Filters (all optional, combined with AND):

| Parameter | Meaning |
|---|---|
| `q` | text search |
| `categoryId`, `ownerId`, `businessUnitId`, `regionId` | by reference |
| `lifecycleStatus` | lifecycle state. Closed risks are returned only when this is `CLOSED` |
| `assessmentState` | for example `PENDING_APPROVAL` |
| `appetiteStatus` | `WITHIN_APPETITE`, `OUTSIDE_APPETITE`, `OUTSIDE_TOLERANCE`, `NOT_EVALUATED` |
| `treatmentStrategy` | for example `ACCEPT` |
| `residualRating` | `LOW`, `MODERATE`, `HIGH`, `CRITICAL`, or `UNASSESSED` |
| `inherentRating`, `targetRating` | rating |
| `stage` + `likelihood` + `impact` | a heat map cell; stage is `inherent`, `residual` or `target` |
| `noOwner`, `reviewOverdue`, `treatmentOverdue`, `treatmentAwaitingValidation`, `breachWithoutTreatment`, `archived` | flags; pass `1` or `true` |
| `identifiedWithinDays` | 1–3650 |

Response: `{ "data": [ …rows ], "meta": { "total", "page", "pageSize", "sort", "dir" } }`.

## GET /api/v1/risks/export

Requires `risk.export`. Accepts the same filters as the list (no paging). Returns
`text/csv` as a download, UTF-8 with a byte order mark, up to 10,000 rows. Cells that could be
read as formulas are neutralised. Each export writes a `risk.exported` audit event.

## Not available

Create, update, assessment and approval endpoints; API tokens; webhooks; an OpenAPI document;
rate limiting. See the backlog.
