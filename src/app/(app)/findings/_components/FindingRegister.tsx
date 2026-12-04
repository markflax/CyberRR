import Link from "next/link";
import { FilterSelect } from "@/components/FilterSelect";
import { ColumnChooser } from "@/components/register/ColumnChooser";
import { ExportButton } from "@/components/register/ExportButton";
import { FilterPanel, type FilterChip } from "@/components/register/RegisterFilters";
import { RegisterTable } from "@/components/register/RegisterTable";
import { SavedViews } from "@/components/register/SavedViews";
import { Alert, Badge, EmptyState, PageHeader, StatusBadge } from "@/components/ui";
import { FINDING_KIND_OPTIONS, FINDING_SEVERITY_OPTIONS, FINDING_SOURCE_LABEL, FINDING_SOURCE_OPTIONS, FINDING_STATUS_OPTIONS } from "@/lib/findings";
import { fmtDate, label, qs, RATING_CLASS } from "@/lib/format";
import { canonicalColumns, columnsFromParam, columnsParam, COLUMNS_PARAM, flatParams, visibleColumns, type SearchParams } from "@/lib/register";
import { can, type RequestContext } from "@/server/authz/authorize";
import { AppError } from "@/server/errors";
import { FINDING_COLUMNS } from "@/server/domains/finding/schemas";
import { getFindingFormOptions, listFindings, type FindingListRow } from "@/server/domains/finding/service";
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
      {f.sourceReference && <p className="text-xs text-muted">{f.sourceReference}</p>}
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
  kind: (f) => <td className="td">{f.kind === "DEFICIENCY" ? "Control deficiency" : "Finding"}</td>,
  source: (f) => <td className="td">{FINDING_SOURCE_LABEL[f.source] ?? label(f.source)}</td>,
  owner: (f) => <td className="td whitespace-nowrap">{f.owner?.name ?? <span className={f.status === "PROPOSED" ? "text-muted" : "font-medium text-moderate"}>{f.status === "PROPOSED" ? "Named at triage" : "No owner"}</span>}</td>,
  targetDate: (f) => <td className="td whitespace-nowrap">{f.targetDate ? fmtDate(f.targetDate) : <span className="text-muted">Not set</span>}</td>,
  identifiedOn: (f) => <td className="td whitespace-nowrap">{fmtDate(f.identifiedOn)}</td>,
  actions: (f) => <td className="td tabular-nums">{f._count.remediation}</td>,
  risks: (f) => <td className="td tabular-nums">{f._count.links}</td>,
};

export interface FindingRegisterProps {
  ctx: RequestContext;
  searchParams: SearchParams;
  path: string;
  title: string;
  description: string;
  presets: readonly { name: string; query: Record<string, string> }[];
  /** Filters this register always applies, not shown as controls. */
  fixed?: Record<string, string>;
  /** Saved views are kept for the main register only. */
  savedViews: boolean;
  createLink: boolean;
  intro?: React.ReactNode;
}

/** The findings register: the Findings page, and the Assessment Findings page with its source fixed. */
export async function FindingRegister({ ctx, searchParams: raw, path, title, description, presets, fixed = {}, savedViews: withViews, createLink, intro }: FindingRegisterProps) {
  if (!can(ctx, "finding.view")) return <Alert tone="error">Your role does not include viewing findings.</Alert>;
  const params = flatParams(raw);
  const columns = visibleColumns(FINDING_COLUMNS, columnsFromParam(raw[COLUMNS_PARAM]));
  const currentColumns = canonicalColumns(FINDING_COLUMNS, columns.map((c) => c.key)) ?? [];
  const columnsValue = columnsParam(currentColumns);

  let result: Awaited<ReturnType<typeof listFindings>> | null = null;
  let error: string | null = null;
  try {
    result = await listFindings(ctx, { ...params, ...fixed });
  } catch (e) {
    if (e instanceof AppError && e.code === "VALIDATION") error = "One of the filters in the address is not valid. Showing no results; clear the filters to continue.";
    else throw e;
  }
  const [options, savedViews] = await Promise.all([getFindingFormOptions(ctx), withViews ? listSavedViews(ctx, "findings") : Promise.resolve([])]);
  const canCreate = createLink && can(ctx, "finding.create");

  const { page: _p, pageSize: _ps, sort: _s, dir: _d, ...filterParams } = params;
  const href = (overrides: Record<string, string | number | undefined>) => `${path}${qs({ ...params, columns: columnsValue, ...overrides })}`;
  const { page: _vp, pageSize: _vps, ...viewParams } = params;
  const current = currentViewQuery(viewParams, "findings");
  const viewItems = savedViews.map((v) => ({
    id: v.id,
    name: v.name,
    href: v.query ? `${path}${qs({ ...v.query, columns: columnsParam(v.columns) })}` : null,
    active: !!(v.query && current && sameQuery(v.query, current) && sameColumns(v.columns, currentColumns)),
  }));
  const totalPages = result ? Math.max(1, Math.ceil(result.total / result.pageSize)) : 1;
  const chips: FilterChip[] = params.assessment ? [{ text: `Assessment ${params.assessment}`, remove: href({ assessment: undefined, page: undefined }) }] : [];

  return (
    <>
      <PageHeader
        title={title}
        description={description}
        actions={
          <>
            {can(ctx, "finding.export") && <ExportButton href="/api/v1/findings/export" params={{ ...filterParams, ...fixed }} />}
            {canCreate && (
              <Link className="btn btn-primary" href="/findings/new">
                New finding
              </Link>
            )}
          </>
        }
      />
      {intro}

      <nav aria-label="Finding presets" className="mb-3 flex flex-wrap gap-2">
        {presets.map((p) => (
          <Link key={p.name} className="btn h-7" href={`${path}${qs(p.query)}`}>
            {p.name}
          </Link>
        ))}
      </nav>

      {withViews && <SavedViews module="findings" views={viewItems} currentQuery={viewParams} currentColumns={currentColumns} canSave={!error} />}

      <FilterPanel
        action={path}
        label="Filter findings"
        search={{ value: params.q, placeholder: "ID, title, description or source reference" }}
        hidden={{ sort: params.sort, dir: params.dir, [COLUMNS_PARAM]: columnsValue, notClosed: params.notClosed, mine: params.mine, overdue: params.overdue, assessment: params.assessment }}
        chips={chips}
      >
        <FilterSelect name="status" labelText="Status" value={params.status} options={FINDING_STATUS_OPTIONS.map((o) => [o.id, o.name])} />
        <FilterSelect name="severity" labelText="Severity" value={params.severity} options={FINDING_SEVERITY_OPTIONS.map((o) => [o.id, o.name])} />
        {!fixed.source && <FilterSelect name="source" labelText="Source" value={params.source} options={FINDING_SOURCE_OPTIONS.map((o) => [o.id, o.name])} />}
        <FilterSelect name="kind" labelText="Kind" value={params.kind} options={FINDING_KIND_OPTIONS.map((o) => [o.id, o.name])} />
        <FilterSelect name="ownerId" labelText="Owner" value={params.ownerId} options={options.people.map((p) => [p.id, p.name])} />
        <FilterSelect name="businessUnitId" labelText="Business unit" value={params.businessUnitId} options={options.businessUnits.map((b) => [b.id, b.name])} />
      </FilterPanel>

      <ColumnChooser action={path} columns={FINDING_COLUMNS} visible={columns.map((c) => c.key)} params={params} />

      {error && <Alert tone="error">{error}</Alert>}

      {result && (
        <RegisterTable
          noun={["finding", "findings"]}
          total={result.total}
          page={result.page}
          totalPages={totalPages}
          columns={columns}
          sort={result.sort}
          dir={result.dir}
          hrefFor={href}
          rows={result.rows}
          rowKey={(f) => f.id}
          cell={(f, key) => CELLS[key as keyof typeof CELLS](f)}
          empty={
            <EmptyState title="No findings match these filters">
              {Object.keys(filterParams).length > 0 ? (
                <Link className="link" href={path}>
                  Clear the filters
                </Link>
              ) : canCreate ? (
                <Link className="link" href="/findings/new">
                  Record the first finding
                </Link>
              ) : (
                "No findings have been recorded yet."
              )}
            </EmptyState>
          }
        />
      )}
    </>
  );
}
