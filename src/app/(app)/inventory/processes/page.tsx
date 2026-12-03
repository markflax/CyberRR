import type { Metadata } from "next";
import Link from "next/link";
import { FilterSelect } from "@/components/FilterSelect";
import { ColumnChooser } from "@/components/register/ColumnChooser";
import { ExportButton } from "@/components/register/ExportButton";
import { FilterPanel, type FilterChip } from "@/components/register/RegisterFilters";
import { RegisterTable } from "@/components/register/RegisterTable";
import { SavedViews } from "@/components/register/SavedViews";
import { Alert, CrownJewelBadge, EmptyState, PageHeader, StatusBadge } from "@/components/ui";
import { fmtMinutes, label, qs } from "@/lib/format";
import { canonicalColumns, columnsFromParam, columnsParam, COLUMNS_PARAM, flatParams, visibleColumns, type SearchParams } from "@/lib/register";
import { getContext } from "@/server/auth/session";
import { can } from "@/server/authz/authorize";
import { AppError } from "@/server/errors";
import { CRITICALITY_FILTERS, PROCESS_COLUMNS } from "@/server/domains/inventory/schemas";
import { getInventoryFormOptions, listProcesses, type ProcessListRow } from "@/server/domains/inventory/service";
import { currentViewQuery, sameColumns, sameQuery } from "@/server/domains/savedview/rules";
import { listSavedViews } from "@/server/domains/savedview/service";

export const metadata: Metadata = { title: "Business Processes" };

const PATH = "/inventory/processes";

const CELLS: Record<(typeof PROCESS_COLUMNS)[number]["key"], (p: ProcessListRow) => React.ReactNode> = {
  processNumber: (p) => (
    <td className="td whitespace-nowrap font-mono text-xs">
      <Link className="link" href={`${PATH}/${p.processNumber}`}>
        {p.processNumber}
      </Link>
    </td>
  ),
  name: (p) => (
    <td className="td min-w-56">
      <Link className="hover:underline" href={`${PATH}/${p.processNumber}`}>
        {p.name}
      </Link>
      {p.classification === "RESTRICTED" && <span className="ml-1 text-[10px] font-semibold uppercase text-critical">Restricted</span>}
    </td>
  ),
  criticality: (p) => <td className="td">{p.criticality ? label(p.criticality) : <span className="text-muted">Not recorded</span>}</td>,
  rto: (p) => <td className="td whitespace-nowrap">{p.rtoMinutes == null ? <span className="text-muted">Not recorded</span> : fmtMinutes(p.rtoMinutes)}</td>,
  rpo: (p) => <td className="td whitespace-nowrap">{p.rpoMinutes == null ? <span className="text-muted">Not recorded</span> : fmtMinutes(p.rpoMinutes)}</td>,
  crownJewel: (p) => <td className="td">{p.crownJewel ? <CrownJewelBadge /> : <span className="text-muted">No</span>}</td>,
  owner: (p) => <td className="td whitespace-nowrap">{p.owner?.name ?? <span className="font-medium text-moderate">Not assigned</span>}</td>,
  businessUnit: (p) => <td className="td">{p.businessUnit?.name ?? <span className="text-muted">Not set</span>}</td>,
  assets: (p) => <td className="td tabular-nums">{p._count.assets}</td>,
  status: (p) => (
    <td className="td">
      <StatusBadge value={p.status} />
    </td>
  ),
};

export default async function ProcessRegisterPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const ctx = await getContext();
  if (!can(ctx, "inventory.view")) return <Alert tone="error">Your role does not include viewing business processes.</Alert>;
  const raw = await searchParams;
  const params = flatParams(raw);
  const columns = visibleColumns(PROCESS_COLUMNS, columnsFromParam(raw[COLUMNS_PARAM]));
  const currentColumns = canonicalColumns(PROCESS_COLUMNS, columns.map((c) => c.key)) ?? [];
  const columnsValue = columnsParam(currentColumns);

  let result: Awaited<ReturnType<typeof listProcesses>> | null = null;
  let error: string | null = null;
  try {
    result = await listProcesses(ctx, params);
  } catch (e) {
    if (e instanceof AppError && e.code === "VALIDATION") error = "One of the filters in the address is not valid. Showing no results; clear the filters to continue.";
    else throw e;
  }
  const [options, savedViews] = await Promise.all([getInventoryFormOptions(ctx), listSavedViews(ctx, "processes")]);

  const { page: _p, pageSize: _ps, sort: _s, dir: _d, ...filterParams } = params;
  const href = (overrides: Record<string, string | number | undefined>) => `${PATH}${qs({ ...params, columns: columnsValue, ...overrides })}`;
  const chips: FilterChip[] = [];
  if (params.crownJewel) {
    const { crownJewel: _c, page: _pg, ...rest } = params;
    chips.push({ text: "Crown jewels only", remove: `${PATH}${qs({ ...rest, columns: columnsValue })}` });
  }

  const { page: _vp, pageSize: _vps, ...viewParams } = params;
  const current = currentViewQuery(viewParams, "processes");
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
        title="Business Processes"
        description="The business processes the organization runs, their stated criticality and recovery objectives, and the assets they depend on. A missing value is shown as not recorded, never as low."
        actions={
          <>
            {can(ctx, "inventory.export") && <ExportButton href="/api/v1/processes/export" params={filterParams} />}
            {can(ctx, "inventory.manage") && (
              <Link className="btn btn-primary" href={`${PATH}/new`}>
                New business process
              </Link>
            )}
          </>
        }
      />

      <SavedViews module="processes" views={viewItems} currentQuery={viewParams} currentColumns={currentColumns} canSave={!error} />

      <FilterPanel
        action={PATH}
        label="Filter business processes"
        search={{ value: params.q, placeholder: "ID, name or description" }}
        hidden={{ sort: params.sort, dir: params.dir, crownJewel: params.crownJewel, [COLUMNS_PARAM]: columnsValue }}
        chips={chips}
      >
        <FilterSelect name="criticality" labelText="Criticality" value={params.criticality} options={CRITICALITY_FILTERS.map((c) => [c, label(c)])} />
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

      <ColumnChooser action={PATH} columns={PROCESS_COLUMNS} visible={columns.map((c) => c.key)} params={params} />

      {error && <Alert tone="error">{error}</Alert>}

      {result && (
        <RegisterTable
          noun={["business process", "business processes"]}
          total={result.total}
          page={result.page}
          totalPages={totalPages}
          columns={columns}
          sort={result.sort}
          dir={result.dir}
          hrefFor={href}
          rows={result.rows}
          rowKey={(p) => p.id}
          cell={(p, key) => CELLS[key as keyof typeof CELLS](p)}
          empty={
            <EmptyState title="No business processes match these filters">
              {Object.keys(filterParams).length > 0 ? (
                <Link className="link" href={PATH}>
                  Clear the filters
                </Link>
              ) : can(ctx, "inventory.manage") ? (
                <Link className="link" href={`${PATH}/new`}>
                  Record the first business process
                </Link>
              ) : (
                "No business processes have been recorded yet."
              )}
            </EmptyState>
          }
        />
      )}
    </>
  );
}
