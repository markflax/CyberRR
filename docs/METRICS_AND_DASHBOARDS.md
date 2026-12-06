# Metrics and dashboards

The metric registry, global filters, chart kit and the exception overview (GRC platform plan
section 5.9 and phase G8; [ADR-029](DECISION_LOG.md)). This is the base every later dashboard
(G27 to G32) builds on.

## The rule every figure follows

A figure on a dashboard is a count of rows in a register view, a ratio of two such counts, or an
average over one. It is calculated through the register's own filter schema, query and visibility
rules, and it links to that register view. Clicking a figure therefore shows the same number of
rows, for the same person, at the same moment. The reconciliation test checks this for every
registered metric and every linked chart value.

A figure the platform cannot calculate is listed as unavailable with the reason. It is never shown
as zero. A ratio with an empty denominator shows "—" and says why; it is not 0%.

## The registry

Each domain registers its metrics in one module, `src/server/domains/<domain>/metrics.ts`, through
`defineMetricDomain` (`src/server/platform/metrics/domain.ts`). Every domain is listed in
`src/server/platform/metrics/registry.ts`.

| Field | Meaning |
|---|---|
| `key` | Stable identifier, unique in the domain. Snapshots store values by key. |
| `label`, `definition` | What the figure means, in words a reader can check. |
| `kind` | Actual, estimate, target or unavailable. Every registered metric so far is actual. |
| `calculation` | The rule in words. It is part of the version, so rewording it is a new version. |
| `source`, `period` | Where the data comes from, and whether it is a position today or a period. |
| `filters` | The register filter, in that register's own filter schema. |
| `measure` | Count (default), ratio (a numerator filter added to the population) or average (a per-record quantity over the population). |
| `dateRange` | For figures about events in a period: the register filters a global date range maps to. |

A domain also gives the register path, the view permission, the register schema, a mapping of
every global dimension (to a register filter, or a reason it does not apply) and the list of
unavailable metrics.

**Last updated** is the time the page calculated the figures, shown on each tile.

**Versioning.** Each domain's definitions have a version: the first 12 hex characters of a
SHA-256 over each count metric's key, calculation and filters (and, when present, its measure and
date range keys). Changing the calculation or a filter changes the version; changing a label or
the wording of a definition does not. The version is shown on each page and on each tile.

### Risk metrics

The executive dashboard's 15 metrics moved into the registry unchanged
(`src/server/domains/risk/metrics.ts`): the same keys, order, filters and calculations. The
version stays `1fdc3e248840`, so existing position snapshots still compare with the dashboard. A
unit test pins both. Snapshot capture records the figures without global filters.

### Exception metrics

From the exception dashboard specification (exception phase E6), in
`src/server/domains/exception/metrics.ts`. "Active" means the authorization is valid today.

| Key | Measure | Population |
|---|---|---|
| `activeExceptions` | count | authorization valid today |
| `pendingRequests` | count | submitted, under review, information required or pending approval |
| `renewalsPending` | count | renewal pending, not yet expired |
| `criticalResidual`, `highResidual` | count | active with that current residual rating |
| `outsideAppetite`, `outsideTolerance` | count | active with that appetite status |
| `expiredUnresolved` | count | effective status Expired |
| `expiringSoon` | count | active and expiring within 30 days |
| `reviewOverdue` | count | periodic review date passed |
| `emergencyActive`, `crownJewel`, `soxRelevant` | count | active with that flag |
| `reassessmentRequired` | count | a linked risk flagged for reassessment |
| `onTimeClosureRate` | ratio | closed through validation; numerator: closure requested before expiry |
| `renewalRate`, `repeatRenewalRate` | ratio | ever authorized; numerator: renewed at least once, or twice |
| `averageAge` | average, days | active; today minus the authorization start (kept across renewals) |
| `approvalTurnaround` | average, days | approved; approval time minus submission of the approved version |

Active authorizations are counted apart from requests, expired, closed and rejected exceptions,
as the specification asks. Unavailable: compensating control failures (G12), remediation
completion (G11), validity on a past date and status trends over time (G27), and a breakdown by
policy (most exceptions name their policy as text).

To support these figures the exception register gained filters: legal entity, undecided requests,
crown jewel and SOX scope, residual likelihood and impact, request, authorization start, approval
and closure date ranges, approved at least once, ever authorized, minimum renewals and closure
outcome. Each appears as a removable chip when it arrives from a link. The risk register gained a
legal entity filter, and chips for legal entity and geography.

## Global filters

One schema (`src/server/platform/metrics/global-filters.ts`) for the filter bar of every
dashboard:

| Dimension | Values |
|---|---|
| Date range | a preset period (last 30, 90 or 365 days, this quarter, this year) or from and to dates, inclusive UTC days; dates take precedence |
| Business unit, legal entity, geography | one of each, from the organization structure |
| Risk category | one risk category |
| Severity | a residual rating, or unassessed |
| Owner | one person |

Each domain maps each dimension to a register filter or says why it does not apply. Applying the
filters to a figure follows three rules:

1. A dimension the domain does not map is **not applied**, with the domain's reason
   (exceptions have their own categories, so risk category does not apply to them).
2. A dimension the figure already fixes to another value is **not applied** ("Critical residual"
   stays critical when the filter is High).
3. A date range applies only to a figure about events in a period. A figure that is a position
   today says the date range is not applied.

Each tile lists the dimensions it did not apply and why. The filter bar lists the ones no figure
on the page applies. A dashboard offers only the controls its figures can use: the executive
dashboard has no date controls, because all its figures are positions today. Filters are GET
parameters, so a filtered dashboard is a link, and invalid values show a message and fall back to
no filters.

**Vendor tier** (`vendorTier`) maps to the vendor register. **Remediation status**, control domain,
framework and assessment type filters are not global dimensions yet; obligations and deficiencies use
their own registers through the new metric domains below.

### Additional domains (G28)

| Domain | Register | Permission |
|---|---|---|
| `remediation` | `/remediation` | `finding.view` |
| `finding` | `/findings` | `finding.view` |
| `vendor` | `/vendors/inventory` | `vendor.view` |
| `controltest` | `/controls/tests` | `control.view` |
| `deficiency` | `/controls/deficiencies` | `control.view` |
| `obligation` | `/obligations` | `framework.view` |
| `frameworkCompliance` | `/reporting/frameworks` | `framework.view` |
| `quant` | `/assessments/quantitative` | `quant.view` |

## Chart kit

Server-rendered SVG in `src/components/charts/`, with the scales in `src/lib/charts.ts`:

| Component | Use |
|---|---|
| `BarChart` | categories, horizontal bars |
| `StackedBarChart` | categories split by a series, with a pattern per series and a legend |
| `TrendLine` | ordered periods |
| `AgingBuckets` | ordered age bands |
| `MatrixChart` | likelihood by impact with a marker per cell, sized and labelled by count |

Every chart has a title and a description of what it counts, value labels as text, and links
from each value to its register rows. Colour is never the only cue: series also differ by
pattern, and matrix cells carry the band's initial. Each has a "Show as a table" fallback with the
same figures and links, and the SVG is a labelled group whose links name the value and what it
counts. Theme colours come from Tailwind classes, so no inline styles are needed under the
Content Security Policy.

## Exception overview

`/exceptions/overview`, in the Exception Management menu for anyone with `exception.view`. It
shows the exception metrics in three groups (authorization position, exposure of active
exceptions, rates and timing), then: exceptions by status; requests by month (the date range, or
the last 12 months, at most 24 months); active exceptions by business unit and residual rating;
age of active exceptions; risk concentration by residual likelihood and impact; active exceptions
by geography and by category; and the unavailable metrics. Chart values without a register filter
(no business unit, no region) are shown without a link.

Every figure counts only the exceptions the reader may see. When active authorizations exist that
your clearance or scope hides, the page warns how many are omitted (G28).

## Risk posture and executive reporting

**Risk Posture** (`/dashboard`) keeps the slim headline risk view: filter bar, six metrics, one heat
map, needs-attention list. The hidden-by-access warning is counted across the whole register.

**Executive Overview** (`/reporting`, G28) shows six cross-domain headline counts and a short
needs-attention list (zero rows hidden). Deeper figures live on reporting sub-tabs: Risk Posture
`/dashboard`, Third-Party `/reporting/vendors`, Remediation `/reporting/remediation`, Exceptions
overview, Framework Compliance `/reporting/frameworks` (G29), Control Effectiveness `/reporting/controls`
(G29), Regulatory Obligations `/reporting/obligations` (G29), and Reporting Snapshots for period
comparison.

### Framework compliance postures (G29)

On `/reporting/frameworks`, each figure counts requirements on active framework versions where the
posture applies. Postures overlap by design (a mapped requirement with an open deficiency appears in
both figures). The page shows **Mapping is not evidence of compliance** and never shows a compliance
percentage. Historical trends for gaps and deficiencies use reporting snapshots when definitions match.

## Adding a metric

1. Add the definition to the domain's `metrics.ts`. Use only filters the register already has; add
   a register filter (schema, where clause, chip) if needed.
2. Run the unit tests: the version test shows whether the change is a new version.
3. The reconciliation test picks it up automatically.

A new domain: implement `defineMetricDomain`, add it to `registry.ts`, and add its register list
function to the map in `tests/integration/metric-registry.test.ts` (the map's type requires it).
