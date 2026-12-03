import type { Metadata } from "next";
import Link from "next/link";
import { FilterSelect } from "@/components/FilterSelect";
import { ColumnChooser } from "@/components/register/ColumnChooser";
import { ExportButton } from "@/components/register/ExportButton";
import { FilterPanel, type FilterChip } from "@/components/register/RegisterFilters";
import { RegisterTable } from "@/components/register/RegisterTable";
import { SavedViews } from "@/components/register/SavedViews";
import { Alert, AppetiteBadge, EmptyState, PageHeader, RatingBadge, StatusBadge } from "@/components/ui";
import { fmtDate, label, qs } from "@/lib/format";
import { canonicalColumns, columnsFromParam, columnsParam, COLUMNS_PARAM, flatParams, visibleColumns, type SearchParams } from "@/lib/register";
import { getContext } from "@/server/auth/session";
import { can } from "@/server/authz/authorize";
import { AppError } from "@/server/errors";
import { RATING_FILTERS, RISK_COLUMNS } from "@/server/domains/risk/schemas";
import { getRiskFormOptions, listRisks } from "@/server/domains/risk/service";
import { currentViewQuery, sameColumns, sameQuery } from "@/server/domains/savedview/rules";
import { listSavedViews } from "@/server/domains/savedview/service";
import { LIFECYCLE_ORDER } from "@/server/domains/workflow/lifecycle";

export const metadata: Metadata = { title: "Cyber Risk Register" };

/** Filters that have no form control (they arrive from dashboard drill-downs) and are shown as removable chips. */
const CHIP_LABELS: Record<string, (v: string) => string> = {
  stage: () => "",
  likelihood: () => "",
  impact: () => "",
  noOwner: () => "Without an owner",
  reviewOverdue: () => "Assessment overdue",
  treatmentOverdue: () => "Treatment overdue",
  treatmentAwaitingValidation: () => "Treatment awaiting validation",
  breachWithoutTreatment: () => "Appetite breach without treatment",
  identifiedWithinDays: (v) => `Identified in last ${v} days`,
  assessmentState: (v) => `Assessment: ${label(v)}`,
  treatmentStrategy: (v) => `Strategy: ${label(v)}`,
  inherentRating: (v) => `Inherent: ${label(v)}`,
  targetRating: (v) => `Target: ${label(v)}`,
  archived: () => "Archived",
  regionId: () => "",
  legalEntityId: () => "",
};

type RiskRow = Awaited<ReturnType<typeof listRisks>>["rows"][number];

const CELLS: Record<(typeof RISK_COLUMNS)[number]["key"], (r: RiskRow) => React.ReactNode> = {
  riskNumber: (r) => (
    <td className="td whitespace-nowrap font-mono text-xs">
      <Link className="link" href={`/risks/${r.riskNumber}`}>
        {r.riskNumber}
      </Link>
    </td>
  ),
  title: (r) => (
    <td className="td min-w-64">
      <Link className="hover:underline" href={`/risks/${r.riskNumber}`}>
        {r.title}
      </Link>
      {r.classification === "RESTRICTED" && <span className="ml-1 text-[10px] font-semibold uppercase text-critical">Restricted</span>}
    </td>
  ),
  category: (r) => <td className="td">{r.category.name}</td>,
  owner: (r) => <td className="td whitespace-nowrap">{r.owner?.name ?? <span className="font-medium text-moderate">No owner</span>}</td>,
  inherent: (r) => (
    <td className="td">
      <RatingBadge rating={r.inherentRating} score={r.inherentScore} />
    </td>
  ),
  residual: (r) => (
    <td className="td">
      <RatingBadge rating={r.residualRating} score={r.residualScore} />
    </td>
  ),
  target: (r) => <td className="td">{r.targetRating ? <RatingBadge rating={r.targetRating} score={r.targetScore} /> : <span className="text-muted">—</span>}</td>,
  appetite: (r) => (
    <td className="td">
      <AppetiteBadge status={r.appetiteStatus} />
    </td>
  ),
  lifecycle: (r) => (
    <td className="td">
      <StatusBadge value={r.lifecycleStatus} />
    </td>
  ),
  nextReview: (r) => <td className="td whitespace-nowrap">{fmtDate(r.nextReviewDate)}</td>,
};

export default async function RiskRegisterPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const ctx = await getContext();
  const raw = await searchParams;
  const params = flatParams(raw);
  const selected = columnsFromParam(raw[COLUMNS_PARAM]);
  const columns = visibleColumns(RISK_COLUMNS, selected);
  const currentColumns = canonicalColumns(RISK_COLUMNS, columns.map((c) => c.key)) ?? [];
  const columnsValue = columnsParam(currentColumns);

  let result: Awaited<ReturnType<typeof listRisks>> | null = null;
  let error: string | null = null;
  try {
    result = await listRisks(ctx, params);
  } catch (e) {
    if (e instanceof AppError && e.code === "VALIDATION") error = "One of the filters in the address is not valid. Showing no results; clear the filters to continue.";
    else throw e;
  }
  const [options, savedViews] = await Promise.all([getRiskFormOptions(ctx), listSavedViews(ctx, "risks")]);

  const { page: _p, pageSize: _ps, sort: _s, dir: _d, ...filterParams } = params;
  const href = (overrides: Record<string, string | number | undefined>) => `/risks${qs({ ...params, columns: columnsValue, ...overrides })}`;
  const chips: FilterChip[] = [];
  if (params.stage && params.likelihood && params.impact) {
    const { stage: _a, likelihood: _b, impact: _c, page: _pg, ...rest } = params;
    chips.push({ text: `${label(params.stage)} likelihood ${params.likelihood} × impact ${params.impact}`, remove: `/risks${qs({ ...rest, columns: columnsValue })}` });
  }
  const named: Record<string, (v: string) => string> = {
    regionId: (v) => `Geography: ${options.regions.find((r) => r.id === v)?.name ?? "unknown"}`,
    legalEntityId: (v) => `Legal entity: ${options.legalEntities.find((l) => l.id === v)?.name ?? "unknown"}`,
  };
  for (const [key, make] of Object.entries(CHIP_LABELS)) {
    const text = params[key] ? (named[key] ?? make)(params[key]) : "";
    if (!text) continue;
    const { [key]: _removed, page: _pg, ...rest } = params;
    chips.push({ text, remove: `/risks${qs({ ...rest, columns: columnsValue })}` });
  }

  const { page: _vp, pageSize: _vps, ...viewParams } = params;
  const current = currentViewQuery(viewParams, "risks");
  const viewItems = savedViews.map((v) => ({
    id: v.id,
    name: v.name,
    href: v.query ? `/risks${qs({ ...v.query, columns: columnsParam(v.columns) })}` : null,
    active: !!(v.query && current && sameQuery(v.query, current) && sameColumns(v.columns, currentColumns)),
  }));

  const totalPages = result ? Math.max(1, Math.ceil(result.total / result.pageSize)) : 1;

  return (
    <>
      <PageHeader
        title="Cyber Risk Register"
        description="Ratings shown are from each risk's latest approved assessment. A risk without an approved assessment is unassessed, not low."
        actions={
          <>
            {can(ctx, "risk.import") && (
              <Link className="btn" href="/risks/import">
                Import CSV
              </Link>
            )}
            {can(ctx, "risk.export") && <ExportButton href="/api/v1/risks/export" params={filterParams} />}
            {can(ctx, "risk.create") && (
              <Link className="btn btn-primary" href="/risks/new">
                New risk
              </Link>
            )}
          </>
        }
      />

      <SavedViews module="risks" views={viewItems} currentQuery={viewParams} currentColumns={currentColumns} canSave={!error} />

      <FilterPanel
        action="/risks"
        label="Filter risks"
        search={{ value: params.q, placeholder: "ID, title or statement" }}
        hidden={Object.fromEntries(["stage", "likelihood", "impact", "sort", "dir", ...Object.keys(CHIP_LABELS)].map((k) => [k, params[k]]).concat([[COLUMNS_PARAM, columnsValue]]))}
        chips={chips}
      >
        <FilterSelect name="residualRating" labelText="Residual rating" value={params.residualRating} options={RATING_FILTERS.map((r) => [r, label(r)])} />
        <FilterSelect
          name="appetiteStatus"
          labelText="Appetite"
          value={params.appetiteStatus}
          options={[
            ["WITHIN_APPETITE", "Within appetite"],
            ["OUTSIDE_APPETITE", "Outside appetite"],
            ["OUTSIDE_TOLERANCE", "Outside tolerance"],
            ["NOT_EVALUATED", "Not evaluated"],
          ]}
        />
        <FilterSelect name="lifecycleStatus" labelText="Lifecycle" value={params.lifecycleStatus} options={LIFECYCLE_ORDER.map((s) => [s, label(s)])} />
        <FilterSelect name="categoryId" labelText="Category" value={params.categoryId} options={options.categories.map((c) => [c.id, c.name])} />
        <FilterSelect name="ownerId" labelText="Owner" value={params.ownerId} options={options.ownerCandidates.map((p) => [p.id, p.name])} />
        <FilterSelect name="businessUnitId" labelText="Business unit" value={params.businessUnitId} options={options.businessUnits.map((b) => [b.id, b.name])} />
      </FilterPanel>

      <ColumnChooser action="/risks" columns={RISK_COLUMNS} visible={columns.map((c) => c.key)} params={params} />

      {error && <Alert tone="error">{error}</Alert>}

      {result && (
        <RegisterTable
          noun={["risk", "risks"]}
          total={result.total}
          page={result.page}
          totalPages={totalPages}
          columns={columns}
          sort={result.sort}
          dir={result.dir}
          hrefFor={href}
          rows={result.rows}
          rowKey={(r) => r.id}
          cell={(r, key) => CELLS[key as keyof typeof CELLS](r)}
          empty={
            <EmptyState title="No risks match these filters">
              {Object.keys(filterParams).length > 0 ? (
                <Link className="link" href="/risks">
                  Clear the filters
                </Link>
              ) : can(ctx, "risk.create") ? (
                <Link className="link" href="/risks/new">
                  Record the first risk
                </Link>
              ) : (
                "No risks have been recorded yet."
              )}
            </EmptyState>
          }
        />
      )}
    </>
  );
}
