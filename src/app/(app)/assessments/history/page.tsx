import type { Metadata } from "next";
import Link from "next/link";
import { ColumnChooser } from "@/components/register/ColumnChooser";
import { ExportButton } from "@/components/register/ExportButton";
import { FilterPanel } from "@/components/register/RegisterFilters";
import { RegisterTable } from "@/components/register/RegisterTable";
import { Alert, EmptyState, PageHeader, StatusBadge } from "@/components/ui";
import { assessmentTypeLabel, ENGAGEMENT_STATUS_LABEL } from "@/lib/engagement";
import { fmtDate, qs } from "@/lib/format";
import { columnsFromParam, columnsParam, COLUMNS_PARAM, flatParams, visibleColumns, type SearchParams } from "@/lib/register";
import { getContext } from "@/server/auth/session";
import { can } from "@/server/authz/authorize";
import { ENGAGEMENT_COLUMNS } from "@/server/domains/engagement/schemas";
import { listHistory, type EngagementListRow } from "@/server/domains/engagement/service";

export const metadata: Metadata = { title: "Assessment history" };
const PATH = "/assessments/history";

const CELLS: Record<(typeof ENGAGEMENT_COLUMNS)[number]["key"], (r: EngagementListRow) => React.ReactNode> = {
  assessmentNumber: (r) => (
    <td className="td font-mono text-xs"><Link className="link" href={`/assessments/${r.assessmentNumber}`}>{r.assessmentNumber}</Link></td>
  ),
  title: (r) => <td className="td"><Link className="hover:underline" href={`/assessments/${r.assessmentNumber}`}>{r.title}</Link></td>,
  status: (r) => <td className="td"><StatusBadge value={ENGAGEMENT_STATUS_LABEL[r.status]} /></td>,
  assessmentType: (r) => <td className="td">{assessmentTypeLabel(r.assessmentType)}</td>,
  template: (r) => <td className="td font-mono text-xs">{r.template.templateNumber}</td>,
  assessor: (r) => <td className="td">{r.assessor?.name ?? "—"}</td>,
  owner: (r) => <td className="td">{r.owner?.name ?? "—"}</td>,
  dueOn: (r) => <td className="td">{r.dueOn ? fmtDate(r.dueOn) : "—"}</td>,
  updatedAt: (r) => <td className="td">{fmtDate(r.updatedAt)}</td>,
};

export default async function AssessmentHistoryPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const ctx = await getContext();
  if (!can(ctx, "engagement.view")) return <Alert tone="error">Your role does not include viewing assessments.</Alert>;
  const raw = await searchParams;
  const params = flatParams(raw);
  const query = { ...params, history: "1" };
  const columns = visibleColumns(ENGAGEMENT_COLUMNS, columnsFromParam(raw[COLUMNS_PARAM]));
  const result = await listHistory(ctx, query);
  const { history: _h, ...filterParams } = query;
  const href = (overrides: Record<string, string | number | undefined>) => `${PATH}${qs({ ...query, columns: columnsParam(columns.map((c) => c.key)), ...overrides })}`;
  const totalPages = Math.max(1, Math.ceil(result.total / result.pageSize));

  return (
    <>
      <PageHeader title="Assessment history" description="Approved and closed engagement assessments." actions={result.can.export ? <ExportButton href="/api/v1/engagements/export" params={{ ...filterParams, history: "1" }} /> : undefined} />
      <FilterPanel action={PATH} label="Search history" search={{ value: params.q, placeholder: "ID or title" }} hidden={{ history: "1", sort: params.sort, dir: params.dir, [COLUMNS_PARAM]: columnsParam(columns.map((c) => c.key)) }} chips={[]}>
        <span className="hidden" />
      </FilterPanel>
      <ColumnChooser action={PATH} columns={ENGAGEMENT_COLUMNS} visible={columns.map((c) => c.key)} params={query} />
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
        empty={<EmptyState title="No completed assessments">Approved assessments appear here.</EmptyState>}
      />
    </>
  );
}