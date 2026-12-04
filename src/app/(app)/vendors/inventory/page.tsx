import type { Metadata } from "next";
import Link from "next/link";
import { FilterSelect } from "@/components/FilterSelect";
import { ColumnChooser } from "@/components/register/ColumnChooser";
import { ExportButton } from "@/components/register/ExportButton";
import { FilterPanel, type FilterChip } from "@/components/register/RegisterFilters";
import { RegisterTable } from "@/components/register/RegisterTable";
import { SavedViews } from "@/components/register/SavedViews";
import { Alert, EmptyState, PageHeader, StatusBadge } from "@/components/ui";
import { fmtDateTime, label, qs } from "@/lib/format";
import { vendorTierLabel, VENDOR_CATEGORY_OPTIONS, VENDOR_LIFECYCLE_OPTIONS, VENDOR_TIER_OPTIONS } from "@/lib/vendors";
import { canonicalColumns, columnsFromParam, columnsParam, COLUMNS_PARAM, flatParams, visibleColumns, type SearchParams } from "@/lib/register";
import { getContext } from "@/server/auth/session";
import { can } from "@/server/authz/authorize";
import { AppError } from "@/server/errors";
import { VENDOR_COLUMNS } from "@/server/domains/vendor/schemas";
import { getVendorFormOptions, listVendors, type VendorListRow } from "@/server/domains/vendor/service";
import { currentViewQuery, sameColumns, sameQuery } from "@/server/domains/savedview/rules";
import { listSavedViews } from "@/server/domains/savedview/service";

export const metadata: Metadata = { title: "Vendor Inventory" };

const PATH = "/vendors/inventory";

const CELLS: Record<(typeof VENDOR_COLUMNS)[number]["key"], (v: VendorListRow) => React.ReactNode> = {
  vendorNumber: (v) => (
    <td className="td whitespace-nowrap font-mono text-xs">
      <Link className="link" href={`${PATH}/${v.vendorNumber}`}>
        {v.vendorNumber}
      </Link>
    </td>
  ),
  legalName: (v) => (
    <td className="td min-w-56">
      <Link className="hover:underline" href={`${PATH}/${v.vendorNumber}`}>
        {v.legalName}
      </Link>
      {v.classification === "RESTRICTED" && <span className="ml-1 text-[10px] font-semibold uppercase text-critical">Restricted</span>}
    </td>
  ),
  lifecycleStatus: (v) => (
    <td className="td whitespace-nowrap">
      <StatusBadge value={v.lifecycleStatus} />
    </td>
  ),
  category: (v) => <td className="td">{v.category ? label(v.category) : <span className="text-muted">Not recorded</span>}</td>,
  confirmedTier: (v) => <td className="td">{vendorTierLabel(v.confirmedTier)}</td>,
  recommendedTier: (v) => <td className="td">{vendorTierLabel(v.recommendedTier)}</td>,
  businessOwner: (v) => <td className="td whitespace-nowrap">{v.businessOwner?.name ?? <span className="font-medium text-moderate">Not assigned</span>}</td>,
  relationshipManager: (v) => <td className="td whitespace-nowrap">{v.relationshipManager?.name ?? <span className="text-muted">Not assigned</span>}</td>,
  vendorCriticality: (v) => <td className="td">{v.vendorCriticality ? label(v.vendorCriticality) : <span className="text-muted">Not recorded</span>}</td>,
  dataClassification: (v) => <td className="td">{v.dataClassification ? label(v.dataClassification) : <span className="text-muted">Not recorded</span>}</td>,
  assessmentStatus: (v) => <td className="td">{v.assessmentStatus ? label(v.assessmentStatus) : <span className="text-muted">Not recorded</span>}</td>,
  updatedAt: (v) => <td className="td whitespace-nowrap text-xs">{fmtDateTime(v.updatedAt)}</td>,
};

export default async function VendorRegisterPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const ctx = await getContext();
  if (!can(ctx, "vendor.view")) return <Alert tone="error">Your role does not include viewing the vendor inventory.</Alert>;
  const raw = await searchParams;
  const params = flatParams(raw);
  const columns = visibleColumns(VENDOR_COLUMNS, columnsFromParam(raw[COLUMNS_PARAM]));
  const currentColumns = canonicalColumns(VENDOR_COLUMNS, columns.map((c) => c.key)) ?? [];
  const columnsValue = columnsParam(currentColumns);

  let result: Awaited<ReturnType<typeof listVendors>> | null = null;
  let error: string | null = null;
  try {
    result = await listVendors(ctx, params);
  } catch (e) {
    if (e instanceof AppError && e.code === "VALIDATION") error = "One of the filters in the address is not valid. Showing no results; clear the filters to continue.";
    else throw e;
  }
  const [options, savedViews] = await Promise.all([getVendorFormOptions(ctx), listSavedViews(ctx, "vendors")]);

  const { page: _p, pageSize: _ps, sort: _s, dir: _d, ...filterParams } = params;
  const chips: FilterChip[] = [];
  const href = (overrides: Record<string, string | number | undefined>) => `${PATH}${qs({ ...params, columns: columnsValue, ...overrides })}`;

  const { page: _vp, pageSize: _vps, ...viewParams } = params;
  const current = currentViewQuery(viewParams, "vendors");
  const viewItems = savedViews.map((v) => ({
    id: v.id,
    name: v.name,
    href: v.query ? `${PATH}${qs({ ...v.query, columns: columnsParam(v.columns) })}` : null,
    active: !!(v.query && current && sameQuery(v.query, current) && sameColumns(v.columns, currentColumns)),
  }));
  const totalPages = result ? Math.max(1, Math.ceil(result.total / result.pageSize)) : 1;

  return (
    <>
      <PageHeader
        title="Vendor Inventory"
        description="Third parties the organization relies on, with services, owners, business scope and inherent tiering. A missing value is shown as not recorded, never as low."
        actions={
          <>
            {can(ctx, "vendor.export") && <ExportButton href="/api/v1/vendors/export" params={filterParams} />}
            {can(ctx, "vendor.manage") && (
              <Link className="btn btn-primary" href={`${PATH}/new`}>
                New vendor
              </Link>
            )}
          </>
        }
      />

      <SavedViews module="vendors" views={viewItems} currentQuery={viewParams} currentColumns={currentColumns} canSave={!error} />

      <FilterPanel
        action={PATH}
        label="Filter vendors"
        search={{ value: params.q, placeholder: "ID, legal name or trading name" }}
        hidden={{ sort: params.sort, dir: params.dir, [COLUMNS_PARAM]: columnsValue }}
        chips={chips}
      >
        <FilterSelect name="lifecycleStatus" labelText="Status" value={params.lifecycleStatus} options={VENDOR_LIFECYCLE_OPTIONS.map((c) => [c.id, c.name])} />
        <FilterSelect name="category" labelText="Category" value={params.category} options={VENDOR_CATEGORY_OPTIONS.map((c) => [c.id, c.name])} />
        <FilterSelect name="tier" labelText="Effective tier" value={params.tier} options={VENDOR_TIER_OPTIONS.map((c) => [c.id, c.name])} />
        <FilterSelect name="ownerId" labelText="Owner" value={params.ownerId} options={options.people.map((p) => [p.id, p.name])} />
        <FilterSelect name="businessUnitId" labelText="Business unit" value={params.businessUnitId} options={options.businessUnits.map((b) => [b.id, b.name])} />
      </FilterPanel>

      <ColumnChooser action={PATH} columns={VENDOR_COLUMNS} visible={columns.map((c) => c.key)} params={params} />

      {error && <Alert tone="error">{error}</Alert>}

      {result && (
        <RegisterTable
          noun={["vendor", "vendors"]}
          total={result.total}
          page={result.page}
          totalPages={totalPages}
          columns={columns}
          sort={result.sort}
          dir={result.dir}
          hrefFor={href}
          rows={result.rows}
          rowKey={(v) => v.id}
          cell={(v, key) => CELLS[key as keyof typeof CELLS](v)}
          empty={
            <EmptyState title="No vendors match these filters">
              {can(ctx, "vendor.manage") ? (
                <Link className="link" href={`${PATH}/new`}>
                  Record a vendor
                </Link>
              ) : (
                "No vendors have been recorded yet."
              )}
            </EmptyState>
          }
        />
      )}
    </>
  );
}