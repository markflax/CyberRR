import Link from "next/link";
import { EngagementCreatePanel } from "@/components/EngagementAssessmentForms";
import { ColumnChooser } from "@/components/register/ColumnChooser";
import { ExportButton } from "@/components/register/ExportButton";
import { FilterPanel } from "@/components/register/RegisterFilters";
import { RegisterTable } from "@/components/register/RegisterTable";
import { SavedViews } from "@/components/register/SavedViews";
import { Alert, EmptyState, PageHeader, StatusBadge } from "@/components/ui";
import { assessmentTypeLabel, ENGAGEMENT_STATUS_LABEL } from "@/lib/engagement";
import { fmtDate, qs } from "@/lib/format";
import { canonicalColumns, columnsFromParam, columnsParam, COLUMNS_PARAM, flatParams, visibleColumns, type SearchParams } from "@/lib/register";
import { getContext } from "@/server/auth/session";
import { can } from "@/server/authz/authorize";
import { AppError } from "@/server/errors";
import { ENGAGEMENT_COLUMNS } from "@/server/domains/engagement/schemas";
import { listEngagementAssessments, type EngagementListRow } from "@/server/domains/engagement/service";
import { listTemplates } from "@/server/domains/template/service";
import { currentViewQuery, sameColumns, sameQuery } from "@/server/domains/savedview/rules";
import { listSavedViews } from "@/server/domains/savedview/service";

const CELLS: Record<(typeof ENGAGEMENT_COLUMNS)[number]["key"], (r: EngagementListRow) => React.ReactNode> = {
  assessmentNumber: (r) => (
    <td className="td whitespace-nowrap font-mono text-xs">
      <Link className="link" href={`/assessments/${r.assessmentNumber}`}>
        {r.assessmentNumber}
      </Link>
    </td>
  ),
  title: (r) => (
    <td className="td min-w-64">
      <Link className="hover:underline" href={`/assessments/${r.assessmentNumber}`}>
        {r.title}
      </Link>
    </td>
  ),
  status: (r) => (
    <td className="td">
      <StatusBadge value={ENGAGEMENT_STATUS_LABEL[r.status]} />
    </td>
  ),
  assessmentType: (r) => <td className="td">{assessmentTypeLabel(r.assessmentType)}</td>,
  template: (r) => <td className="td font-mono text-xs">{r.template.templateNumber}</td>,
  assessor: (r) => <td className="td">{r.assessor?.name ?? <span className="text-muted">Not set</span>}</td>,
  owner: (r) => <td className="td">{r.owner?.name ?? <span className="text-muted">Not set</span>}</td>,
  dueOn: (r) => <td className="td">{r.dueOn ? fmtDate(r.dueOn) : <span className="text-muted">Not set</span>}</td>,
  updatedAt: (r) => <td className="td">{fmtDate(r.updatedAt)}</td>,
};

type Props = {
  basePath: string;
  title: string;
  description: string;
  preset?: Record<string, string>;
  searchParams: Promise<SearchParams>;
  savedViewModule?: "engagements";
};

export { type SearchParams };

export async function EngagementRegister({ basePath, title, description, preset = {}, searchParams, savedViewModule = "engagements" }: Props) {
  const ctx = await getContext();
  if (!can(ctx, "engagement.view")) return <Alert tone="error">Your role does not include viewing assessments.</Alert>;
  const raw = await searchParams;
  const params = { ...preset, ...flatParams(raw) };
  const columns = visibleColumns(ENGAGEMENT_COLUMNS, columnsFromParam(raw[COLUMNS_PARAM]));
  const currentColumns = canonicalColumns(ENGAGEMENT_COLUMNS, columns.map((c) => c.key)) ?? [];
  const columnsValue = columnsParam(currentColumns);
  let result: Awaited<ReturnType<typeof listEngagementAssessments>> | null = null;
  let error: string | null = null;
  try {
    result = await listEngagementAssessments(ctx, params);
  } catch (e) {
    if (e instanceof AppError && e.code === "VALIDATION") error = "One of the filters in the address is not valid.";
    else throw e;
  }
  const [{ templates }, savedViews] = await Promise.all([listTemplates(ctx), listSavedViews(ctx, savedViewModule)]);
  const published = templates.filter((t) => t.latest && t.assessmentType !== "VENDOR_INTAKE");
  const { page: _vp, pageSize: _vps, ...viewParams } = params;
  const current = currentViewQuery(viewParams, savedViewModule);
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
        actions={result?.can.export ? <ExportButton href="/api/v1/engagements/export" params={filterParams} /> : undefined}
      />
      <SavedViews module={savedViewModule} views={viewItems} currentQuery={viewParams} currentColumns={currentColumns} canSave={!error} />
      <FilterPanel action={basePath} label="Filter assessments" search={{ value: params.q, placeholder: "ID, title or scope" }} hidden={{ sort: params.sort, dir: params.dir, [COLUMNS_PARAM]: columnsValue }} chips={[]}>
        <span className="hidden" />
      </FilterPanel>
      <ColumnChooser action={basePath} columns={ENGAGEMENT_COLUMNS} visible={columns.map((c) => c.key)} params={params} />
      {error && <Alert tone="error">{error}</Alert>}
      {result && (
        <RegisterTable
          noun={["assessment", "assessments"]}
          total={result.total}
          page={result.page}
          totalPages={totalPages}
          columns={columns}
          sort={params.sort ?? "assessmentNumber"}
          dir={(params.dir as "asc" | "desc") ?? "desc"}
          hrefFor={href}
          rows={result.rows}
          rowKey={(r) => r.id}
          cell={(r, key) => CELLS[key as keyof typeof CELLS](r)}
          empty={<EmptyState title="No assessments yet">{result.can.manage ? "Start one from a published template." : "An assessor or vendor manager starts assessments."}</EmptyState>}
        />
      )}
      {result?.can.manage && published.length > 0 && <EngagementCreatePanel templates={published.map((t) => ({ id: t.id, label: `${t.templateNumber} · ${t.name}`, assessmentType: t.assessmentType }))} />}
    </>
  );
}