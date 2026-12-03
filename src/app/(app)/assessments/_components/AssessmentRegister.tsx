import Link from "next/link";
import type { ReactNode } from "react";
import { AssessmentStatusBadge, ScoreValue } from "@/components/AssessmentBadges";
import { FilterSelect } from "@/components/FilterSelect";
import { ColumnChooser } from "@/components/register/ColumnChooser";
import { ExportButton } from "@/components/register/ExportButton";
import { FilterPanel } from "@/components/register/RegisterFilters";
import { RegisterTable } from "@/components/register/RegisterTable";
import { SavedViews } from "@/components/register/SavedViews";
import { Alert, CrownJewelBadge, EmptyState, PageHeader } from "@/components/ui";
import { ASSESSMENT_PRESETS, ASSESSMENT_STATUS_OPTIONS, displayStatus } from "@/lib/assessment-records";
import { ASSESSMENT_TYPE_LABEL, ASSESSMENT_TYPE_OPTIONS } from "@/lib/assessment-templates";
import { fmtDate, label, qs } from "@/lib/format";
import { canonicalColumns, columnsFromParam, columnsParam, COLUMNS_PARAM, flatParams, visibleColumns, type SearchParams } from "@/lib/register";
import { getContext } from "@/server/auth/session";
import { can } from "@/server/authz/authorize";
import { AppError } from "@/server/errors";
import { ASSESSMENT_COLUMNS } from "@/server/domains/assessmentrecord/schemas";
import { getAssessmentFormOptions, listAssessments, type AssessmentListRow } from "@/server/domains/assessmentrecord/service";
import { currentViewQuery, sameColumns, sameQuery } from "@/server/domains/savedview/rules";
import { listSavedViews } from "@/server/domains/savedview/service";
import { todayUtc } from "@/server/validation";

export type { SearchParams };

function cells(today: Date): Record<(typeof ASSESSMENT_COLUMNS)[number]["key"], (a: AssessmentListRow) => ReactNode> {
  const href = (a: AssessmentListRow) => `/assessments/${a.assessmentNumber}`;
  return {
    assessmentNumber: (a) => (
      <td className="td whitespace-nowrap font-mono text-xs">
        <Link className="link" href={href(a)}>{a.assessmentNumber}</Link>
      </td>
    ),
    title: (a) => (
      <td className="td min-w-64">
        <Link className="hover:underline" href={href(a)}>{a.title}</Link>
        {a.crownJewel && <span className="ml-1"><CrownJewelBadge /></span>}
        {a.businessUnit && <p className="text-xs text-muted">{a.businessUnit.name}</p>}
      </td>
    ),
    status: (a) => (
      <td className="td">
        <AssessmentStatusBadge status={displayStatus(a, today)} />
      </td>
    ),
    assessmentType: (a) => <td className="td">{ASSESSMENT_TYPE_LABEL[a.assessmentType]}</td>,
    template: (a) => (
      <td className="td whitespace-nowrap">
        <span className="font-mono text-xs">{a.templateVersion.template.templateNumber}</span> v{a.templateVersion.version}
        <span className="text-muted">, scoring v{a.scoringModelVersion.version}</span>
      </td>
    ),
    owner: (a) => <td className="td whitespace-nowrap">{a.owner.name}</td>,
    assessor: (a) => <td className="td whitespace-nowrap">{a.assessor?.name ?? <span className="font-medium text-moderate">Not named</span>}</td>,
    dueDate: (a) => <td className="td whitespace-nowrap">{a.dueDate ? fmtDate(a.dueDate) : <span className="text-muted">Not set</span>}</td>,
    score: (a) => (
      <td className="td whitespace-nowrap">
        {a.approvedAt ? <ScoreValue score={a.score} /> : <span className="text-muted">Not approved</span>}
      </td>
    ),
    approvedAt: (a) => <td className="td whitespace-nowrap">{a.approvedAt ? fmtDate(a.approvedAt) : <span className="text-muted">—</span>}</td>,
    reassessmentDueOn: (a) => <td className="td whitespace-nowrap">{a.reassessmentDueOn ? fmtDate(a.reassessmentDueOn) : <span className="text-muted">Not set</span>}</td>,
    classification: (a) => <td className="td">{label(a.classification)}</td>,
  };
}

/**
 * The assessment register and its presets (All Assessments, and Control Assessments in Blade 3).
 * A preset fixes some filters; the service applies them like any other filter, so presets never
 * widen visibility. Saved views are offered on the full register only.
 */
export async function AssessmentRegister({
  basePath,
  title,
  description,
  preset = {},
  savedViews: offerViews = false,
  searchParams,
}: {
  basePath: string;
  title: string;
  description: string;
  preset?: Record<string, string>;
  savedViews?: boolean;
  searchParams: Promise<SearchParams>;
}) {
  const ctx = await getContext();
  if (!can(ctx, "assessment.view")) return <Alert tone="error">Your role does not include viewing assessments.</Alert>;
  const raw = await searchParams;
  const params = flatParams(raw, Object.keys(preset));
  const effective = { ...params, ...preset };
  const columns = visibleColumns(ASSESSMENT_COLUMNS, columnsFromParam(raw[COLUMNS_PARAM]));
  const currentColumns = canonicalColumns(ASSESSMENT_COLUMNS, columns.map((c) => c.key)) ?? [];
  const columnsValue = columnsParam(currentColumns);

  let result: Awaited<ReturnType<typeof listAssessments>> | null = null;
  let error: string | null = null;
  try {
    result = await listAssessments(ctx, effective);
  } catch (e) {
    if (e instanceof AppError && e.code === "VALIDATION") error = "One of the filters in the address is not valid. Showing no results; clear the filters to continue.";
    else throw e;
  }
  const [options, views] = await Promise.all([getAssessmentFormOptions(ctx), offerViews ? listSavedViews(ctx, "assessments") : null]);
  const today = todayUtc();
  const cell = cells(today);
  const control = (key: string) => !(key in preset);

  const { page: _p, pageSize: _ps, sort: _s, dir: _d, ...filterParams } = params;
  const href = (overrides: Record<string, string | number | undefined>) => `${basePath}${qs({ ...params, columns: columnsValue, ...overrides })}`;
  const { page: _vp, pageSize: _vps, ...viewParams } = params;
  const current = currentViewQuery(viewParams, "assessments");
  const viewItems = (views ?? []).map((v) => ({
    id: v.id,
    name: v.name,
    href: v.query ? `${basePath}${qs({ ...v.query, columns: columnsParam(v.columns) })}` : null,
    active: !!(v.query && current && sameQuery(v.query, current) && sameColumns(v.columns, currentColumns)),
  }));
  const totalPages = result ? Math.max(1, Math.ceil(result.total / result.pageSize)) : 1;
  const canCreate = can(ctx, "assessment.manage") && options.templates.length > 0;

  return (
    <>
      <PageHeader
        title={title}
        description={description}
        actions={
          <>
            {can(ctx, "assessment.export") && <ExportButton href="/api/v1/assessments/export" params={{ ...filterParams, ...preset }} />}
            {can(ctx, "assessment.view") && <Link className="btn" href="/assessments/history">History</Link>}
            {canCreate && <Link className="btn btn-primary" href="/assessments/new">New assessment</Link>}
          </>
        }
      />

      <nav aria-label="Assessment presets" className="mb-3 flex flex-wrap gap-2">
        {ASSESSMENT_PRESETS.map((p) => (
          <Link key={p.name} className="btn h-7" href={`${basePath}${qs(p.query)}`}>
            {p.name}
          </Link>
        ))}
      </nav>

      {offerViews && <SavedViews module="assessments" views={viewItems} currentQuery={viewParams} currentColumns={currentColumns} canSave={!error} />}

      <FilterPanel
        action={basePath}
        label="Filter assessments"
        search={{ value: params.q, placeholder: "ID, title or scope" }}
        hidden={{ sort: params.sort, dir: params.dir, [COLUMNS_PARAM]: columnsValue, open: params.open, mine: params.mine, overdue: params.overdue, reassessmentDue: params.reassessmentDue }}
        chips={[]}
      >
        <FilterSelect name="status" labelText="Status" value={params.status} options={ASSESSMENT_STATUS_OPTIONS.map((o) => [o.id, o.name])} />
        {control("type") && <FilterSelect name="type" labelText="Type" value={params.type} options={ASSESSMENT_TYPE_OPTIONS.map((o) => [o.value, o.label])} />}
        <FilterSelect name="ownerId" labelText="Owner" value={params.ownerId} options={options.people.map((p) => [p.id, p.name])} />
        <FilterSelect name="businessUnitId" labelText="Business unit" value={params.businessUnitId} options={options.businessUnits.map((b) => [b.id, b.name])} />
      </FilterPanel>

      <ColumnChooser action={basePath} columns={ASSESSMENT_COLUMNS} visible={columns.map((c) => c.key)} params={params} />

      {error && <Alert tone="error">{error}</Alert>}

      {result && (
        <RegisterTable
          noun={["assessment", "assessments"]}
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
            <EmptyState title="No assessments match these filters">
              {Object.keys(filterParams).length > 0 ? (
                <Link className="link" href={basePath}>Clear the filters</Link>
              ) : canCreate ? (
                <Link className="link" href="/assessments/new">Set up the first assessment</Link>
              ) : (
                "No assessments have been set up yet."
              )}
            </EmptyState>
          }
        />
      )}
    </>
  );
}
