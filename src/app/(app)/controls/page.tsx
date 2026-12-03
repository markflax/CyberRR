import type { Metadata } from "next";
import Link from "next/link";
import { BulkOwnerForm } from "@/components/ControlForms";
import { FilterSelect } from "@/components/FilterSelect";
import { ColumnChooser } from "@/components/register/ColumnChooser";
import { ExportButton } from "@/components/register/ExportButton";
import { FilterPanel } from "@/components/register/RegisterFilters";
import { RegisterTable } from "@/components/register/RegisterTable";
import { SavedViews } from "@/components/register/SavedViews";
import { Alert, EmptyState, PageHeader, StatusBadge } from "@/components/ui";
import {
  BULK_FORM_ID,
  CONTROL_AUTOMATION_OPTIONS,
  CONTROL_DOMAIN_OPTIONS,
  CONTROL_FREQUENCY_OPTIONS,
  CONTROL_IMPLEMENTATION_OPTIONS,
  CONTROL_NATURE_OPTIONS,
  CONTROL_TYPE_OPTIONS,
  DESIGNATION_OPTIONS,
  designationLabel,
} from "@/lib/controls";
import { label, qs } from "@/lib/format";
import { canonicalColumns, columnsFromParam, columnsParam, COLUMNS_PARAM, flatParams, visibleColumns, type SearchParams } from "@/lib/register";
import { getContext } from "@/server/auth/session";
import { can } from "@/server/authz/authorize";
import { AppError } from "@/server/errors";
import { CONTROL_COLUMNS, MAX_BULK_CONTROLS } from "@/server/domains/control/schemas";
import { getControlFormOptions, listControls, type ControlListRow } from "@/server/domains/control/service";
import { currentViewQuery, sameColumns, sameQuery } from "@/server/domains/savedview/rules";
import { listSavedViews } from "@/server/domains/savedview/service";

export const metadata: Metadata = { title: "Control Library" };

const PATH = "/controls";
const NOT_RECORDED = <span className="text-muted">Not recorded</span>;

const CELLS: Record<(typeof CONTROL_COLUMNS)[number]["key"], (c: ControlListRow) => React.ReactNode> = {
  controlCode: (c) => (
    <td className="td whitespace-nowrap font-mono text-xs">
      <Link className="link" href={`${PATH}/${c.controlCode}`}>
        {c.controlCode}
      </Link>
    </td>
  ),
  name: (c) => (
    <td className="td min-w-64">
      <Link className="hover:underline" href={`${PATH}/${c.controlCode}`}>
        {c.name}
      </Link>
      {c.objective && <p className="text-xs text-muted">{c.objective}</p>}
    </td>
  ),
  domain: (c) => <td className="td">{c.domain ? label(c.domain) : NOT_RECORDED}</td>,
  nature: (c) => <td className="td">{label(c.nature)}</td>,
  automation: (c) => <td className="td">{label(c.automation)}</td>,
  implementationStatus: (c) => (
    <td className="td">
      <StatusBadge value={c.implementationStatus} />
    </td>
  ),
  owner: (c) => <td className="td whitespace-nowrap">{c.owner?.name ?? <span className="font-medium text-moderate">No owner</span>}</td>,
  operator: (c) => <td className="td whitespace-nowrap">{c.operator?.name ?? <span className="text-muted">Not assigned</span>}</td>,
  keyControl: (c) => <td className="td">{c.keyControl === null ? NOT_RECORDED : designationLabel(c.keyControl)}</td>,
  soxRelevant: (c) => <td className="td">{c.soxRelevant === null ? NOT_RECORDED : designationLabel(c.soxRelevant)}</td>,
  frequency: (c) => <td className="td">{c.frequency ? label(c.frequency) : NOT_RECORDED}</td>,
  risks: (c) => <td className="td tabular-nums">{c._count.risks}</td>,
};

const withNotRecorded = (options: { id: string; name: string }[]): [string, string][] => [...options.map((o): [string, string] => [o.id, o.name]), ["NOT_RECORDED", "Not recorded"]];

export default async function ControlLibraryPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const ctx = await getContext();
  if (!can(ctx, "control.view")) return <Alert tone="error">Your role does not include viewing the control library.</Alert>;
  const raw = await searchParams;
  const params = flatParams(raw);
  const columns = visibleColumns(CONTROL_COLUMNS, columnsFromParam(raw[COLUMNS_PARAM]));
  const currentColumns = canonicalColumns(CONTROL_COLUMNS, columns.map((c) => c.key)) ?? [];
  const columnsValue = columnsParam(currentColumns);

  let result: Awaited<ReturnType<typeof listControls>> | null = null;
  let error: string | null = null;
  try {
    result = await listControls(ctx, params);
  } catch (e) {
    if (e instanceof AppError && e.code === "VALIDATION") error = "One of the filters in the address is not valid. Showing no results; clear the filters to continue.";
    else throw e;
  }
  const [options, savedViews] = await Promise.all([getControlFormOptions(ctx), listSavedViews(ctx, "controls")]);
  const canManage = can(ctx, "control.manage");

  const { page: _p, pageSize: _ps, sort: _s, dir: _d, ...filterParams } = params;
  const href = (overrides: Record<string, string | number | undefined>) => `${PATH}${qs({ ...params, columns: columnsValue, ...overrides })}`;

  const { page: _vp, pageSize: _vps, ...viewParams } = params;
  const current = currentViewQuery(viewParams, "controls");
  const viewItems = savedViews.map((v) => ({
    id: v.id,
    name: v.name,
    href: v.query ? `${PATH}${qs({ ...v.query, columns: columnsParam(v.columns) })}` : null,
    active: !!(v.query && current && sameQuery(v.query, current) && sameColumns(v.columns, currentColumns)),
  }));
  const totalPages = result ? Math.max(1, Math.ceil(result.total / result.pageSize)) : 1;
  const people = options.people.map((p) => ({ id: p.id, name: p.title ? `${p.name} — ${p.title}` : p.name }));

  return (
    <>
      <PageHeader
        title="Control Library"
        description="The organization's controls: what each is for, who owns and operates it, how often it runs and where it applies. Effectiveness is not stored here: it is asserted per risk, in each assessment, with supporting evidence, because a deployed control is not assumed to be an effective one. A missing value is shown as not recorded."
        actions={
          <>
            {can(ctx, "control.export") && <ExportButton href="/api/v1/controls/export" params={filterParams} />}
            {canManage && (
              <Link className="btn btn-primary" href={`${PATH}/new`}>
                New control
              </Link>
            )}
          </>
        }
      />

      <SavedViews module="controls" views={viewItems} currentQuery={viewParams} currentColumns={currentColumns} canSave={!error} />

      <FilterPanel
        action={PATH}
        label="Filter controls"
        search={{ value: params.q, placeholder: "ID, name, objective or description" }}
        hidden={{ sort: params.sort, dir: params.dir, [COLUMNS_PARAM]: columnsValue }}
        chips={[]}
      >
        <FilterSelect name="domain" labelText="Domain" value={params.domain} options={withNotRecorded(CONTROL_DOMAIN_OPTIONS)} />
        <FilterSelect name="controlType" labelText="Control type" value={params.controlType} options={withNotRecorded(CONTROL_TYPE_OPTIONS)} />
        <FilterSelect name="nature" labelText="Nature" value={params.nature} options={CONTROL_NATURE_OPTIONS.map((o) => [o.id, o.name])} />
        <FilterSelect name="automation" labelText="Automation" value={params.automation} options={CONTROL_AUTOMATION_OPTIONS.map((o) => [o.id, o.name])} />
        <FilterSelect name="implementationStatus" labelText="Implementation" value={params.implementationStatus} options={CONTROL_IMPLEMENTATION_OPTIONS.map((o) => [o.id, o.name])} />
        <FilterSelect name="frequency" labelText="Frequency" value={params.frequency} options={withNotRecorded(CONTROL_FREQUENCY_OPTIONS)} />
        <FilterSelect name="keyControl" labelText="Key control" value={params.keyControl} options={DESIGNATION_OPTIONS.map((o) => [o.id, o.name])} />
        <FilterSelect name="soxRelevant" labelText="SOX relevant" value={params.soxRelevant} options={DESIGNATION_OPTIONS.map((o) => [o.id, o.name])} />
        <FilterSelect name="ownerId" labelText="Owner" value={params.ownerId} options={options.people.map((p) => [p.id, p.name])} />
        <FilterSelect name="businessUnitId" labelText="Applies to business unit" value={params.businessUnitId} options={options.businessUnits.map((b) => [b.id, b.name])} />
        <FilterSelect name="legalEntityId" labelText="Applies to legal entity" value={params.legalEntityId} options={options.legalEntities.map((l) => [l.id, l.name])} />
        <FilterSelect name="regionId" labelText="Applies to geography" value={params.regionId} options={options.regions.map((r) => [r.id, r.name])} />
      </FilterPanel>

      <ColumnChooser action={PATH} columns={CONTROL_COLUMNS} visible={columns.map((c) => c.key)} params={params} />

      {canManage && result && result.total > 0 && <BulkOwnerForm people={people} max={MAX_BULK_CONTROLS} />}

      {error && <Alert tone="error">{error}</Alert>}

      {result && (
        <RegisterTable
          noun={["control", "controls"]}
          total={result.total}
          page={result.page}
          totalPages={totalPages}
          columns={columns}
          sort={result.sort}
          dir={result.dir}
          hrefFor={href}
          rows={result.rows}
          rowKey={(c) => c.id}
          cell={(c, key) => CELLS[key as keyof typeof CELLS](c)}
          select={canManage ? { form: BULK_FORM_ID, name: "selected", value: (c) => `${c.id}:${c.rowVersion}`, label: (c) => `Select ${c.controlCode}` } : undefined}
          empty={
            <EmptyState title="No controls match these filters">
              {Object.keys(filterParams).length > 0 ? (
                <Link className="link" href={PATH}>
                  Clear the filters
                </Link>
              ) : canManage ? (
                <Link className="link" href={`${PATH}/new`}>
                  Record the first control
                </Link>
              ) : (
                "No controls have been recorded yet."
              )}
            </EmptyState>
          }
        />
      )}
    </>
  );
}
