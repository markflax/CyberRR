import type { Metadata } from "next";
import Link from "next/link";
import { retestText } from "@/app/(app)/controls/_components/TestingTabs";
import { FilterSelect } from "@/components/FilterSelect";
import { ColumnChooser } from "@/components/register/ColumnChooser";
import { ExportButton } from "@/components/register/ExportButton";
import { FilterPanel } from "@/components/register/RegisterFilters";
import { RegisterTable } from "@/components/register/RegisterTable";
import { SavedViews } from "@/components/register/SavedViews";
import { Alert, Badge, EmptyState, PageHeader, StatusBadge } from "@/components/ui";
import { CLASSIFICATION_LABEL, DEFICIENCY_CLASSIFICATION_OPTIONS, DEFICIENCY_PRESETS } from "@/lib/controltests";
import { FINDING_SEVERITY_OPTIONS, FINDING_STATUS_OPTIONS } from "@/lib/findings";
import { fmtDate, label, qs, RATING_CLASS } from "@/lib/format";
import { canonicalColumns, columnsFromParam, columnsParam, COLUMNS_PARAM, flatParams, visibleColumns, type SearchParams } from "@/lib/register";
import { getContext } from "@/server/auth/session";
import { can } from "@/server/authz/authorize";
import { AppError } from "@/server/errors";
import { DEFICIENCY_COLUMNS } from "@/server/domains/controltest/schemas";
import { listDeficiencies, type DeficiencyListRow } from "@/server/domains/finding/deficiency";
import { currentViewQuery, sameColumns, sameQuery } from "@/server/domains/savedview/rules";
import { listSavedViews } from "@/server/domains/savedview/service";

export const metadata: Metadata = { title: "Control deficiencies" };

const PATH = "/controls/deficiencies";

const CELLS: Record<(typeof DEFICIENCY_COLUMNS)[number]["key"], (d: DeficiencyListRow) => React.ReactNode> = {
  findingNumber: (d) => (
    <td className="td whitespace-nowrap font-mono text-xs">
      <Link className="link" href={`/findings/${d.findingNumber}`}>
        {d.findingNumber}
      </Link>
    </td>
  ),
  title: (d) => <td className="td min-w-56">{d.title}</td>,
  control: (d) => (
    <td className="td whitespace-nowrap font-mono text-xs">
      {d.deficiency && (
        <Link className="link" href={`/controls/${d.deficiency.control.controlCode}?tab=deficiencies`}>
          {d.deficiency.control.controlCode}
        </Link>
      )}
    </td>
  ),
  test: (d) => (
    <td className="td whitespace-nowrap font-mono text-xs">
      {d.deficiency && (
        <Link className="link" href={`/controls/tests/${d.deficiency.test.testNumber}`}>
          {d.deficiency.test.testNumber}
        </Link>
      )}
    </td>
  ),
  severity: (d) => (
    <td className="td">
      <Badge className={RATING_CLASS[d.severity]}>{label(d.severity)}</Badge>
    </td>
  ),
  status: (d) => (
    <td className="td">
      <StatusBadge value={d.status} />
    </td>
  ),
  proposed: (d) => <td className="td">{d.deficiency?.proposedClassification ? CLASSIFICATION_LABEL[d.deficiency.proposedClassification] : <span className="text-muted">None</span>}</td>,
  final: (d) => <td className="td">{d.deficiency?.finalClassification ? CLASSIFICATION_LABEL[d.deficiency.finalClassification] : <span className="font-medium text-moderate">Not finalized</span>}</td>,
  retest: (d) => <td className="td whitespace-nowrap">{retestText(d.deficiency)}</td>,
  owner: (d) => <td className="td whitespace-nowrap">{d.owner?.name ?? <span className="font-medium text-moderate">No owner</span>}</td>,
  identifiedOn: (d) => <td className="td whitespace-nowrap">{fmtDate(d.identifiedOn)}</td>,
};

export default async function DeficienciesPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const ctx = await getContext();
  if (!can(ctx, "finding.view")) return <Alert tone="error">Your role does not include viewing findings.</Alert>;
  const raw = await searchParams;
  const params = flatParams(raw);
  const columns = visibleColumns(DEFICIENCY_COLUMNS, columnsFromParam(raw[COLUMNS_PARAM]));
  const currentColumns = canonicalColumns(DEFICIENCY_COLUMNS, columns.map((c) => c.key)) ?? [];
  const columnsValue = columnsParam(currentColumns);

  let result: Awaited<ReturnType<typeof listDeficiencies>> | null = null;
  let error: string | null = null;
  try {
    result = await listDeficiencies(ctx, params);
  } catch (e) {
    if (e instanceof AppError && e.code === "VALIDATION") error = "One of the filters in the address is not valid. Showing no results; clear the filters to continue.";
    else throw e;
  }
  const savedViews = await listSavedViews(ctx, "deficiencies");
  const { page: _p, pageSize: _ps, sort: _s, dir: _d, ...filterParams } = params;
  const href = (overrides: Record<string, string | number | undefined>) => `${PATH}${qs({ ...params, columns: columnsValue, ...overrides })}`;
  const { page: _vp, pageSize: _vps, ...viewParams } = params;
  const current = currentViewQuery(viewParams, "deficiencies");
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
        title="Control deficiencies"
        description="Findings recorded when an independent reviewer concludes a control test that found the control not effective. The tester proposes a SOX classification; internal audit or the CISO finalizes it. A deficiency that requires a retest stays open until a later reviewed test passes."
        actions={can(ctx, "finding.export") && <ExportButton href="/api/v1/controls/deficiencies/export" params={filterParams} />}
      />

      <nav aria-label="Deficiency presets" className="mb-3 flex flex-wrap gap-2">
        {DEFICIENCY_PRESETS.map((p) => (
          <Link key={p.name} className="btn h-7" href={`${PATH}${qs(p.query)}`}>
            {p.name}
          </Link>
        ))}
      </nav>

      <SavedViews module="deficiencies" views={viewItems} currentQuery={viewParams} currentColumns={currentColumns} canSave={!error} />

      <FilterPanel
        action={PATH}
        label="Filter deficiencies"
        search={{ value: params.q, placeholder: "ID, title or test" }}
        hidden={{ sort: params.sort, dir: params.dir, [COLUMNS_PARAM]: columnsValue, notClosed: params.notClosed, unclassified: params.unclassified, retestPending: params.retestPending, controlCode: params.controlCode }}
        chips={[]}
      >
        <FilterSelect name="status" labelText="Status" value={params.status} options={FINDING_STATUS_OPTIONS.map((o) => [o.id, o.name])} />
        <FilterSelect name="severity" labelText="Severity" value={params.severity} options={FINDING_SEVERITY_OPTIONS.map((o) => [o.id, o.name])} />
        <FilterSelect name="classification" labelText="Final classification" value={params.classification} options={DEFICIENCY_CLASSIFICATION_OPTIONS.map((o) => [o.id, o.name])} />
      </FilterPanel>

      <ColumnChooser action={PATH} columns={DEFICIENCY_COLUMNS} visible={columns.map((c) => c.key)} params={params} />

      {error && <Alert tone="error">{error}</Alert>}

      {result && (
        <RegisterTable
          noun={["deficiency", "deficiencies"]}
          total={result.total}
          page={result.page}
          totalPages={totalPages}
          columns={columns}
          sort={result.sort}
          dir={result.dir}
          hrefFor={href}
          rows={result.rows}
          rowKey={(d) => d.id}
          cell={(d, key) => CELLS[key as keyof typeof CELLS](d)}
          empty={
            <EmptyState title="No deficiencies match these filters">
              {Object.keys(filterParams).length > 0 ? (
                <Link className="link" href={PATH}>
                  Clear the filters
                </Link>
              ) : (
                "No control deficiencies have been recorded. They are created when a reviewed control test fails."
              )}
            </EmptyState>
          }
        />
      )}
    </>
  );
}
