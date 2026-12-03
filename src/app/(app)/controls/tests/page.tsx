import type { Metadata } from "next";
import Link from "next/link";
import { FilterSelect } from "@/components/FilterSelect";
import { ColumnChooser } from "@/components/register/ColumnChooser";
import { ExportButton } from "@/components/register/ExportButton";
import { FilterPanel } from "@/components/register/RegisterFilters";
import { RegisterTable } from "@/components/register/RegisterTable";
import { SavedViews } from "@/components/register/SavedViews";
import { Alert, Badge, EffectivenessBadge, EmptyState, PageHeader } from "@/components/ui";
import { ROLLUP_NOTE, TEST_PRESETS, TEST_STATUS_LABEL, TEST_STATUS_OPTIONS } from "@/lib/controltests";
import { fmtDate, qs } from "@/lib/format";
import { canonicalColumns, columnsFromParam, columnsParam, COLUMNS_PARAM, flatParams, visibleColumns, type SearchParams } from "@/lib/register";
import { getContext } from "@/server/auth/session";
import { can, type RequestContext } from "@/server/authz/authorize";
import { AppError } from "@/server/errors";
import { TEST_COLUMNS } from "@/server/domains/controltest/schemas";
import { getTestFormOptions, listControlTests, visibleDeficiency, type TestListRow } from "@/server/domains/controltest/service";
import { currentViewQuery, sameColumns, sameQuery } from "@/server/domains/savedview/rules";
import { listSavedViews } from "@/server/domains/savedview/service";

export const metadata: Metadata = { title: "Control testing" };

const PATH = "/controls/tests";

const cells = (ctx: RequestContext): Record<(typeof TEST_COLUMNS)[number]["key"], (t: TestListRow) => React.ReactNode> => ({
  testNumber: (t) => (
    <td className="td whitespace-nowrap font-mono text-xs">
      <Link className="link" href={`${PATH}/${t.testNumber}`}>
        {t.testNumber}
      </Link>
    </td>
  ),
  control: (t) => (
    <td className="td min-w-56">
      <Link className="link font-mono text-xs" href={`/controls/${t.control.controlCode}`}>
        {t.control.controlCode}
      </Link>{" "}
      {t.control.name}
    </td>
  ),
  status: (t) => (
    <td className="td">
      <Badge className="border-line bg-surface-2 text-fg">{TEST_STATUS_LABEL[t.status] ?? t.status}</Badge>
      {t.status === "DRAFT" && t.returnReason && <p className="text-xs text-moderate">Returned for changes</p>}
    </td>
  ),
  period: (t) => (
    <td className="td whitespace-nowrap">
      {fmtDate(t.periodStart)} to {fmtDate(t.periodEnd)}
    </td>
  ),
  design: (t) => (
    <td className="td">
      <EffectivenessBadge value={t.designConclusion} />
    </td>
  ),
  operating: (t) => (
    <td className="td">
      <EffectivenessBadge value={t.operatingConclusion} />
    </td>
  ),
  overall: (t) => <td className="td">{t.result ? <EffectivenessBadge value={t.result.overallResult} /> : <span className="text-muted">Not reviewed</span>}</td>,
  tester: (t) => <td className="td whitespace-nowrap">{t.tester.name}</td>,
  reviewer: (t) => <td className="td whitespace-nowrap">{t.reviewer?.name ?? <span className="text-muted">Not reviewed</span>}</td>,
  reviewedAt: (t) => <td className="td whitespace-nowrap">{t.reviewedAt ? fmtDate(t.reviewedAt) : <span className="text-muted">Not reviewed</span>}</td>,
  deficiency: (t) => {
    const number = visibleDeficiency(ctx, t.result);
    return (
      <td className="td whitespace-nowrap font-mono text-xs">
        {number ? (
          <Link className="link" href={`/findings/${number}`}>
            {number}
          </Link>
        ) : t.result?.deficiencyFinding ? (
          <span className="text-muted">Recorded</span>
        ) : (
          <span className="text-muted">None</span>
        )}
      </td>
    );
  },
});

export default async function ControlTestsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const ctx = await getContext();
  if (!can(ctx, "control.view")) return <Alert tone="error">Your role does not include viewing the control library.</Alert>;
  const raw = await searchParams;
  const params = flatParams(raw);
  const columns = visibleColumns(TEST_COLUMNS, columnsFromParam(raw[COLUMNS_PARAM]));
  const currentColumns = canonicalColumns(TEST_COLUMNS, columns.map((c) => c.key)) ?? [];
  const columnsValue = columnsParam(currentColumns);

  let result: Awaited<ReturnType<typeof listControlTests>> | null = null;
  let error: string | null = null;
  try {
    result = await listControlTests(ctx, params);
  } catch (e) {
    if (e instanceof AppError && e.code === "VALIDATION") error = "One of the filters in the address is not valid. Showing no results; clear the filters to continue.";
    else throw e;
  }
  const [options, savedViews] = await Promise.all([getTestFormOptions(ctx), listSavedViews(ctx, "controltests")]);
  const canTest = can(ctx, "control.test");
  const CELLS = cells(ctx);

  const { page: _p, pageSize: _ps, sort: _s, dir: _d, ...filterParams } = params;
  const href = (overrides: Record<string, string | number | undefined>) => `${PATH}${qs({ ...params, columns: columnsValue, ...overrides })}`;
  const { page: _vp, pageSize: _vps, ...viewParams } = params;
  const current = currentViewQuery(viewParams, "controltests");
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
        title="Control testing"
        description="Tests of controls in the library. Design and operation are concluded separately by the tester and confirmed by an independent reviewer, who is never the tester or the control's operator. A reviewed test never changes."
        actions={
          <>
            {can(ctx, "control.export") && <ExportButton href="/api/v1/controls/tests/export" params={filterParams} />}
            {canTest && (
              <Link className="btn btn-primary" href={`${PATH}/new`}>
                Record a test
              </Link>
            )}
          </>
        }
      />
      <p className="mb-3 text-xs text-muted">{ROLLUP_NOTE}</p>

      <nav aria-label="Control test presets" className="mb-3 flex flex-wrap gap-2">
        {TEST_PRESETS.map((p) => (
          <Link key={p.name} className="btn h-7" href={`${PATH}${qs(p.query)}`}>
            {p.name}
          </Link>
        ))}
      </nav>

      <SavedViews module="controltests" views={viewItems} currentQuery={viewParams} currentColumns={currentColumns} canSave={!error} />

      <FilterPanel
        action={PATH}
        label="Filter control tests"
        search={{ value: params.q, placeholder: "Test ID, control or procedure" }}
        hidden={{ sort: params.sort, dir: params.dir, [COLUMNS_PARAM]: columnsValue, mine: params.mine, awaitingMyReview: params.awaitingMyReview, failed: params.failed }}
        chips={[]}
      >
        <FilterSelect name="status" labelText="Status" value={params.status} options={TEST_STATUS_OPTIONS.map((o) => [o.id, o.name])} />
        <FilterSelect name="controlCode" labelText="Control" value={params.controlCode} options={options.controls.map((c) => [c.controlCode, `${c.controlCode} ${c.name}`])} />
        <FilterSelect name="testerId" labelText="Tester" value={params.testerId} options={options.people.map((p) => [p.id, p.name])} />
      </FilterPanel>

      <ColumnChooser action={PATH} columns={TEST_COLUMNS} visible={columns.map((c) => c.key)} params={params} />

      {error && <Alert tone="error">{error}</Alert>}

      {result && (
        <RegisterTable
          noun={["test", "tests"]}
          total={result.total}
          page={result.page}
          totalPages={totalPages}
          columns={columns}
          sort={result.sort}
          dir={result.dir}
          hrefFor={href}
          rows={result.rows}
          rowKey={(t) => t.id}
          cell={(t, key) => CELLS[key as keyof typeof CELLS](t)}
          empty={
            <EmptyState title="No control tests match these filters">
              {Object.keys(filterParams).length > 0 ? (
                <Link className="link" href={PATH}>
                  Clear the filters
                </Link>
              ) : canTest ? (
                <Link className="link" href={`${PATH}/new`}>
                  Record the first test
                </Link>
              ) : (
                "No control tests have been recorded yet."
              )}
            </EmptyState>
          }
        />
      )}
    </>
  );
}
