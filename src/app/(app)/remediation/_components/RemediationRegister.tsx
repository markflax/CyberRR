import Link from "next/link";
import { FilterSelect } from "@/components/FilterSelect";
import { ColumnChooser } from "@/components/register/ColumnChooser";
import { ExportButton } from "@/components/register/ExportButton";
import { FilterPanel } from "@/components/register/RegisterFilters";
import { RegisterTable } from "@/components/register/RegisterTable";
import { SavedViews } from "@/components/register/SavedViews";
import { Alert, EmptyState, PageHeader } from "@/components/ui";
import { ESTIMATE_NOTE, REMEDIATION_PRESETS, REMEDIATION_STATUS_OPTIONS } from "@/lib/findings";
import { qs } from "@/lib/format";
import { canonicalColumns, columnsFromParam, columnsParam, COLUMNS_PARAM, flatParams, visibleColumns, type SearchParams } from "@/lib/register";
import type { RequestContext } from "@/server/authz/authorize";
import { can } from "@/server/authz/authorize";
import { AppError } from "@/server/errors";
import { REMEDIATION_COLUMNS } from "@/server/domains/finding/schemas";
import { getFindingFormOptions } from "@/server/domains/finding/service";
import { listRemediation, parentRef, parentVisible, type RemediationListRow } from "@/server/domains/remediation/service";
import { currentViewQuery, sameColumns, sameQuery } from "@/server/domains/savedview/rules";
import { listSavedViews } from "@/server/domains/savedview/service";
import { DueDate, RemediationStatusBadge } from "./RemediationPanel";

function cells(ctx: RequestContext): Record<(typeof REMEDIATION_COLUMNS)[number]["key"], (a: RemediationListRow) => React.ReactNode> {
  return {
    actionNumber: (a) => (
      <td className="td whitespace-nowrap font-mono text-xs">
        <Link className="link" href={`/remediation/${a.actionNumber}`}>
          {a.actionNumber}
        </Link>
      </td>
    ),
    title: (a) => (
      <td className="td min-w-64">
        <Link className="hover:underline" href={`/remediation/${a.actionNumber}`}>
          {a.title}
        </Link>
      </td>
    ),
    parent: (a) => {
      const p = parentRef(a);
      if (!p) return <td className="td" />;
      if (!parentVisible(ctx, a)) return <td className="td text-muted">A {p.kind} you cannot see</td>;
      return (
        <td className="td">
          <Link className="link font-mono text-xs" href={p.kind === "finding" ? `/findings/${p.number}` : `/exceptions/${p.number}?tab=remediation`}>
            {p.number}
          </Link>
          <p className="text-xs text-muted">{p.title}</p>
        </td>
      );
    },
    status: (a) => (
      <td className="td">
        <RemediationStatusBadge status={a.status} />
      </td>
    ),
    owner: (a) => <td className="td whitespace-nowrap">{a.owner.name}</td>,
    currentDueDate: (a) => (
      <td className="td">
        <DueDate status={a.status} original={a.originalDueDate} current={a.currentDueDate} />
      </td>
    ),
    originalDueDate: (a) => <td className="td whitespace-nowrap">{a.originalDueDate.toISOString().slice(0, 10)}</td>,
    estimatedCost: (a) => <td className="td tabular-nums">{a.estimatedCost === null ? <span className="text-muted">Not estimated</span> : a.estimatedCost.toFixed(2)}</td>,
  };
}

/**
 * The remediation register. `/exceptions/remediation` shows the same register limited to exception
 * remediation plans, and `/remediation` shows every action the caller can see.
 */
export async function RemediationRegister({ ctx, searchParams, path, title, description, fixedParent }: { ctx: RequestContext; searchParams: SearchParams; path: string; title: string; description: string; fixedParent?: "EXCEPTION" }) {
  const params: Record<string, string> = flatParams(searchParams);
  if (fixedParent) params.parent = fixedParent;
  const columns = visibleColumns(REMEDIATION_COLUMNS, columnsFromParam(searchParams[COLUMNS_PARAM]));
  const currentColumns = canonicalColumns(REMEDIATION_COLUMNS, columns.map((c) => c.key)) ?? [];
  const columnsValue = columnsParam(currentColumns);

  let result: Awaited<ReturnType<typeof listRemediation>> | null = null;
  let error: string | null = null;
  try {
    result = await listRemediation(ctx, params);
  } catch (e) {
    if (e instanceof AppError && e.code === "VALIDATION") error = "One of the filters in the address is not valid. Showing no results; clear the filters to continue.";
    else throw e;
  }
  const [options, savedViews] = await Promise.all([getFindingFormOptions(ctx), listSavedViews(ctx, "remediation")]);
  const { page: _p, pageSize: _ps, sort: _s, dir: _d, ...filterParams } = params;
  const href = (overrides: Record<string, string | number | undefined>) => `${path}${qs({ ...params, ...(fixedParent ? { parent: undefined } : {}), columns: columnsValue, ...overrides })}`;
  const { page: _vp, pageSize: _vps, ...viewParams } = params;
  const current = currentViewQuery(viewParams, "remediation");
  const viewItems = savedViews.map((v) => ({
    id: v.id,
    name: v.name,
    href: v.query ? `/remediation${qs({ ...v.query, columns: columnsParam(v.columns) })}` : null,
    active: !!(v.query && current && sameQuery(v.query, current) && sameColumns(v.columns, currentColumns)),
  }));
  const totalPages = result ? Math.max(1, Math.ceil(result.total / result.pageSize)) : 1;
  const cell = cells(ctx);

  return (
    <>
      <PageHeader title={title} description={description} actions={can(ctx, "finding.export") && <ExportButton href="/api/v1/remediation/export" params={filterParams} />} />
      <nav aria-label="Remediation presets" className="mb-3 flex flex-wrap gap-2">
        {REMEDIATION_PRESETS.map((p) => (
          <Link key={p.name} className="btn h-7" href={`${path}${qs(p.query)}`}>
            {p.name}
          </Link>
        ))}
      </nav>
      <SavedViews module="remediation" views={viewItems} currentQuery={viewParams} currentColumns={currentColumns} canSave={!error} />
      <FilterPanel
        action={path}
        label="Filter remediation actions"
        search={{ value: params.q, placeholder: "ID, action or description" }}
        hidden={{ sort: params.sort, dir: params.dir, [COLUMNS_PARAM]: columnsValue, unfinished: params.unfinished, mine: params.mine, overdue: params.overdue, awaitingValidation: params.awaitingValidation }}
        chips={[]}
      >
        <FilterSelect name="status" labelText="Status" value={params.status} options={REMEDIATION_STATUS_OPTIONS.map((o) => [o.id, o.name])} />
        {!fixedParent && <FilterSelect name="parent" labelText="For" value={params.parent} options={[["FINDING", "Findings"], ["EXCEPTION", "Exception remediation plans"]]} />}
        <FilterSelect name="ownerId" labelText="Owner" value={params.ownerId} options={options.people.map((p) => [p.id, p.name])} />
      </FilterPanel>
      <ColumnChooser action={path} columns={REMEDIATION_COLUMNS} visible={columns.map((c) => c.key)} params={params} />
      {error && <Alert tone="error">{error}</Alert>}
      {result && (
        <RegisterTable
          noun={["remediation action", "remediation actions"]}
          total={result.total}
          page={result.page}
          totalPages={totalPages}
          columns={columns}
          sort={result.sort}
          dir={result.dir}
          hrefFor={href}
          rows={result.rows}
          rowKey={(a) => a.id}
          cell={(a, key) => cell[key as keyof typeof cell](a)}
          empty={
            <EmptyState title="No remediation actions match these filters">
              <Link className="link" href={path}>
                Clear the filters
              </Link>
            </EmptyState>
          }
        />
      )}
      <p className="mt-2 text-xs text-muted">{ESTIMATE_NOTE}</p>
    </>
  );
}
