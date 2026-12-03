import type { Metadata } from "next";
import Link from "next/link";
import { FilterSelect } from "@/components/FilterSelect";
import { ColumnChooser } from "@/components/register/ColumnChooser";
import { ExportButton } from "@/components/register/ExportButton";
import { FilterPanel, type FilterChip } from "@/components/register/RegisterFilters";
import { RegisterTable } from "@/components/register/RegisterTable";
import { SavedViews } from "@/components/register/SavedViews";
import { Alert, CrownJewelBadge, EmptyState, PageHeader, StatusBadge } from "@/components/ui";
import { label, qs } from "@/lib/format";
import { ASSET_KIND_OPTIONS } from "@/lib/inventory";
import { canonicalColumns, columnsFromParam, columnsParam, COLUMNS_PARAM, flatParams, visibleColumns, type SearchParams } from "@/lib/register";
import { getContext } from "@/server/auth/session";
import { can } from "@/server/authz/authorize";
import { AppError } from "@/server/errors";
import { ASSET_COLUMNS, DATA_CLASSIFICATION_FILTERS } from "@/server/domains/inventory/schemas";
import { getInventoryFormOptions, listAssets, type AssetListRow } from "@/server/domains/inventory/service";
import { currentViewQuery, sameColumns, sameQuery } from "@/server/domains/savedview/rules";
import { listSavedViews } from "@/server/domains/savedview/service";

export const metadata: Metadata = { title: "Asset Inventory" };

const PATH = "/inventory/assets";

const CELLS: Record<(typeof ASSET_COLUMNS)[number]["key"], (a: AssetListRow) => React.ReactNode> = {
  assetNumber: (a) => (
    <td className="td whitespace-nowrap font-mono text-xs">
      <Link className="link" href={`${PATH}/${a.assetNumber}`}>
        {a.assetNumber}
      </Link>
    </td>
  ),
  name: (a) => (
    <td className="td min-w-56">
      <Link className="hover:underline" href={`${PATH}/${a.assetNumber}`}>
        {a.name}
      </Link>
      {a.classification === "RESTRICTED" && <span className="ml-1 text-[10px] font-semibold uppercase text-critical">Restricted</span>}
    </td>
  ),
  kind: (a) => <td className="td whitespace-nowrap">{label(a.kind)}</td>,
  crownJewel: (a) => <td className="td">{a.crownJewel ? <CrownJewelBadge /> : <span className="text-muted">No</span>}</td>,
  dataClassification: (a) => <td className="td">{a.dataClassification ? label(a.dataClassification) : <span className="text-muted">Not recorded</span>}</td>,
  businessOwner: (a) => <td className="td whitespace-nowrap">{a.businessOwner?.name ?? <span className="font-medium text-moderate">Not assigned</span>}</td>,
  technicalOwner: (a) => <td className="td whitespace-nowrap">{a.technicalOwner?.name ?? <span className="text-muted">Not assigned</span>}</td>,
  businessUnit: (a) => <td className="td">{a.businessUnit?.name ?? <span className="text-muted">Not set</span>}</td>,
  status: (a) => (
    <td className="td">
      <StatusBadge value={a.status} />
    </td>
  ),
  source: (a) => <td className="td text-xs">{a.sourceSystem ? `${a.sourceSystem === "csv-import" ? "CSV import" : a.sourceSystem}${a.verificationStatus ? ` (${label(a.verificationStatus).toLowerCase()})` : ""}` : "Entered here"}</td>,
};

export default async function AssetRegisterPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const ctx = await getContext();
  if (!can(ctx, "inventory.view")) return <Alert tone="error">Your role does not include viewing the asset inventory.</Alert>;
  const raw = await searchParams;
  const params = flatParams(raw);
  const columns = visibleColumns(ASSET_COLUMNS, columnsFromParam(raw[COLUMNS_PARAM]));
  const currentColumns = canonicalColumns(ASSET_COLUMNS, columns.map((c) => c.key)) ?? [];
  const columnsValue = columnsParam(currentColumns);

  let result: Awaited<ReturnType<typeof listAssets>> | null = null;
  let error: string | null = null;
  try {
    result = await listAssets(ctx, params);
  } catch (e) {
    if (e instanceof AppError && e.code === "VALIDATION") error = "One of the filters in the address is not valid. Showing no results; clear the filters to continue.";
    else throw e;
  }
  const [options, savedViews] = await Promise.all([getInventoryFormOptions(ctx), listSavedViews(ctx, "assets")]);

  const { page: _p, pageSize: _ps, sort: _s, dir: _d, ...filterParams } = params;
  const href = (overrides: Record<string, string | number | undefined>) => `${PATH}${qs({ ...params, columns: columnsValue, ...overrides })}`;
  const chips: FilterChip[] = [];
  if (params.crownJewel) {
    const { crownJewel: _c, page: _pg, ...rest } = params;
    chips.push({ text: "Crown jewels only", remove: `${PATH}${qs({ ...rest, columns: columnsValue })}` });
  }

  const { page: _vp, pageSize: _vps, ...viewParams } = params;
  const current = currentViewQuery(viewParams, "assets");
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
        title="Asset Inventory"
        description="Applications, systems and other assets the organization depends on, with their owners, scope and where each record came from. A missing value is shown as not recorded, never as low."
        actions={
          <>
            {can(ctx, "inventory.import") && can(ctx, "inventory.manage") && (
              <Link className="btn" href={`${PATH}/import`}>
                Import CSV
              </Link>
            )}
            {can(ctx, "inventory.export") && <ExportButton href="/api/v1/assets/export" params={filterParams} />}
            {can(ctx, "inventory.manage") && (
              <Link className="btn btn-primary" href={`${PATH}/new`}>
                New asset
              </Link>
            )}
          </>
        }
      />

      <SavedViews module="assets" views={viewItems} currentQuery={viewParams} currentColumns={currentColumns} canSave={!error} />

      <FilterPanel
        action={PATH}
        label="Filter assets"
        search={{ value: params.q, placeholder: "ID, name or description" }}
        hidden={{ sort: params.sort, dir: params.dir, crownJewel: params.crownJewel, [COLUMNS_PARAM]: columnsValue }}
        chips={chips}
      >
        <FilterSelect name="kind" labelText="Kind" value={params.kind} options={ASSET_KIND_OPTIONS.map((k) => [k.id, k.name])} />
        <FilterSelect name="dataClassification" labelText="Data classification" value={params.dataClassification} options={DATA_CLASSIFICATION_FILTERS.map((c) => [c, label(c)])} />
        <FilterSelect name="status" labelText="Status" value={params.status} options={[["ACTIVE", "Active"], ["RETIRED", "Retired"]]} />
        <FilterSelect name="ownerId" labelText="Owner" value={params.ownerId} options={options.people.map((p) => [p.id, p.name])} />
        <FilterSelect name="businessUnitId" labelText="Business unit" value={params.businessUnitId} options={options.businessUnits.map((b) => [b.id, b.name])} />
        <FilterSelect name="regionId" labelText="Region" value={params.regionId} options={options.regions.map((r) => [r.id, r.name])} />
      </FilterPanel>
      {!params.crownJewel && (
        <p className="mb-2 text-xs">
          <Link className="link" href={href({ crownJewel: "1", page: undefined })}>
            Show crown jewels only
          </Link>
        </p>
      )}

      <ColumnChooser action={PATH} columns={ASSET_COLUMNS} visible={columns.map((c) => c.key)} params={params} />

      {error && <Alert tone="error">{error}</Alert>}

      {result && (
        <RegisterTable
          noun={["asset", "assets"]}
          total={result.total}
          page={result.page}
          totalPages={totalPages}
          columns={columns}
          sort={result.sort}
          dir={result.dir}
          hrefFor={href}
          rows={result.rows}
          rowKey={(a) => a.id}
          cell={(a, key) => CELLS[key as keyof typeof CELLS](a)}
          empty={
            <EmptyState title="No assets match these filters">
              {Object.keys(filterParams).length > 0 ? (
                <Link className="link" href={PATH}>
                  Clear the filters
                </Link>
              ) : can(ctx, "inventory.manage") ? (
                <Link className="link" href={`${PATH}/new`}>
                  Record the first asset
                </Link>
              ) : (
                "No assets have been recorded yet."
              )}
            </EmptyState>
          }
        />
      )}
    </>
  );
}
