import Link from "next/link";
import { FilterSelect } from "@/components/FilterSelect";
import { ColumnChooser } from "@/components/register/ColumnChooser";
import { ExportButton } from "@/components/register/ExportButton";
import { FilterPanel } from "@/components/register/RegisterFilters";
import { RegisterTable } from "@/components/register/RegisterTable";
import { SavedViews } from "@/components/register/SavedViews";
import { Alert, Badge, EmptyState, PageHeader, StatusBadge } from "@/components/ui";
import { FINDING_KIND_OPTIONS, FINDING_PRESETS, FINDING_SEVERITY_OPTIONS, FINDING_SOURCE_LABEL, FINDING_SOURCE_OPTIONS, FINDING_STATUS_OPTIONS } from "@/lib/findings";
import { fmtDate, label, qs, RATING_CLASS } from "@/lib/format";
import { canonicalColumns, columnsFromParam, columnsParam, COLUMNS_PARAM, flatParams, visibleColumns, type SearchParams } from "@/lib/register";
import { getContext } from "@/server/auth/session";
import { can } from "@/server/authz/authorize";
import { AppError } from "@/server/errors";
import { FINDING_COLUMNS } from "@/server/domains/finding/schemas";
import { listFindings, type FindingListRow } from "@/server/domains/finding/service";
import { currentViewQuery, sameColumns, sameQuery } from "@/server/domains/savedview/rules";
import { listSavedViews } from "@/server/domains/savedview/service";

const CELLS: Record<(typeof FINDING_COLUMNS)[number]["key"], (f: FindingListRow) => React.ReactNode> = {
  findingNumber: (f) => (
    <td className="td whitespace-nowrap font-mono text-xs">
      <Link className="link" href={`/findings/${f.findingNumber}`}>
        {f.findingNumber}
      </Link>
    </td>
  ),
  title: (f) => (
    <td className="td min-w-64">
      <Link className="hover:underline" href={`/findings/${f.findingNumber}`}>
        {f.title}
      </Link>
    </td>
  ),
  severity: (f) => (
    <td className="td">
      <Badge className={RATING_CLASS[f.severity]}>{label(f.severity)}</Badge>
    </td>
  ),
  status: (f) => (
    <td className="td">
      <StatusBadge value={f.status} />
    </td>
  ),
  kind: (f) => <td className="td">{label(f.kind)}</td>,
  source: (f) => <td className="td">{FINDING_SOURCE_LABEL[f.source] ?? label(f.source)}</td>,
  owner: (f) => <td className="td">{f.owner?.name ?? <span className="text-muted">Not set</span>}</td>,
  targetDate: (f) => <td className="td whitespace-nowrap">{f.targetDate ? fmtDate(f.targetDate) : <span className="text-muted">Not set</span>}</td>,
  identifiedOn: (f) => <td className="td whitespace-nowrap">{fmtDate(f.identifiedOn)}</td>,
  actions: (f) => <td className="td tabular-nums">{f._count.remediation}</td>,
  risks: (f) => <td className="td tabular-nums">{f._count.links}</td>,
};

type Props = {
  basePath: string;
  title: string;
  description: string;
  preset?: Record<string, string>;
  searchParams: Promise<SearchParams>;
  showPresets?: boolean;
};

export { type SearchParams };

export async function FindingRegister({ basePath, title, description, preset = {}, searchParams, showPresets = true }: Props) {
  const ctx = await getContext();
  if (!can(ctx, "finding.view")) return <Alert tone="error">Your role does not include viewing findings.</Alert>;
  const raw = await searchParams;
  const params = { ...preset, ...flatParams(raw) };
  const columns = visibleColumns(FINDING_COLUMNS, columnsFromParam(raw[COLUMNS_PARAM]));
  const currentColumns = canonicalColumns(FINDING_COLUMNS, columns.map((c) => c.key)) ?? [];
  const columnsValue = columnsParam(currentColumns);
  let result: Awaited<ReturnType<typeof listFindings>> | null = null;
  let error: string | null = null;
  try {
    result = await listFindings(ctx, params);
  } catch (e) {
    if (e instanceof AppError && e.code === "VALIDATION") error = "One of the filters in the address is not valid.";
    else throw e;
  }
  const savedViews = await listSavedViews(ctx, "findings");
  const canCreate = can(ctx, "finding.create");
  const { page: _vp, pageSize: _vps, ...viewParams } = params;
  const current = currentViewQuery(viewParams, "findings");
  const viewItems = savedViews.map((v) => ({
    id: v.id,
    name: v.name,
    href: v.query ? `${basePath}${qs({ ...v.query, columns: columnsParam(v.columns) })}` : null,
    active: !!(v.query && current && sameQuery(v.query, current) && sameColumns(v.columns, currentColumns)),
  }));
  const { page: _p, pageSize: _ps, sort: _s, dir: _d, ...filterParams } = params;
  const href = (overrides: Record<string, string | number | undefined>) => `${basePath}${qs({ ...params, columns: columnsValue, ...overrides })}`;
  const totalPages = result ? Math.max(1, Math.ceil(result.total / result.pageSize)) : 1;

  return (
    <>
      <PageHeader
        title={title}
        description={description}
        actions={
          <div className="flex flex-wrap gap-2">
            {canCreate && (
              <Link className="btn btn-primary" href="/findings/new">
                Record finding
              </Link>
            )}
            {can(ctx, "finding.export") && <ExportButton href="/api/v1/findings/export" params={filterParams} />}
          </div>
        }
      />
      {showPresets && (
        <nav aria-label="Finding presets" className="mb-3 flex flex-wrap gap-2">
          {FINDING_PRESETS.map((p) => (
            <Link key={p.name} className="btn h-7" href={`${basePath}${qs(p.query)}`}>
              {p.name}
            </Link>
          ))}
        </nav>
      )}
      <SavedViews module="findings" views={viewItems} currentQuery={viewParams} currentColumns={currentColumns} canSave={!error} />
      <FilterPanel
        action={basePath}
        label="Filter findings"
        search={{ value: params.q, placeholder: "ID, title or reference" }}
        hidden={{ sort: params.sort, dir: params.dir, [COLUMNS_PARAM]: columnsValue }}
        chips={[]}
      >
        <FilterSelect name="status" labelText="Status" value={params.status} options={FINDING_STATUS_OPTIONS.map((c) => [c.id, c.name])} />
        <FilterSelect name="severity" labelText="Severity" value={params.severity} options={FINDING_SEVERITY_OPTIONS.map((c) => [c.id, c.name])} />
        <FilterSelect name="source" labelText="Source" value={params.source} options={FINDING_SOURCE_OPTIONS.map((c) => [c.id, c.name])} />
        <FilterSelect name="kind" labelText="Kind" value={params.kind} options={FINDING_KIND_OPTIONS.map((c) => [c.id, c.name])} />
      </FilterPanel>
      <ColumnChooser action={basePath} columns={FINDING_COLUMNS} visible={columns.map((c) => c.key)} params={params} />
      {error && <Alert tone="error">{error}</Alert>}
      {result && (
        <RegisterTable
          noun={["finding", "findings"]}
          total={result.total}
          page={result.page}
          totalPages={totalPages}
          columns={columns}
          sort={params.sort ?? "findingNumber"}
          dir={(params.dir as "asc" | "desc") ?? "desc"}
          hrefFor={href}
          rows={result.rows}
          rowKey={(f) => f.id}
          cell={(f, key) => CELLS[key as keyof typeof CELLS](f)}
          empty={<EmptyState title="No findings match">Adjust the filters or record a new finding.</EmptyState>}
        />
      )}
    </>
  );
}