import type { Metadata } from "next";
import Link from "next/link";
import { FilterSelect } from "@/components/FilterSelect";
import { ColumnChooser } from "@/components/register/ColumnChooser";
import { ExportButton } from "@/components/register/ExportButton";
import { FilterPanel } from "@/components/register/RegisterFilters";
import { RegisterTable } from "@/components/register/RegisterTable";
import { SavedViews } from "@/components/register/SavedViews";
import { Alert, Badge, EmptyState, PageHeader, StatusBadge } from "@/components/ui";
import { Classification, PolicyDocumentType } from "@/generated/prisma/enums";
import { fmtDate, label, qs } from "@/lib/format";
import { canonicalColumns, columnsFromParam, columnsParam, COLUMNS_PARAM, flatParams, visibleColumns, type SearchParams } from "@/lib/register";
import { getContext } from "@/server/auth/session";
import { can } from "@/server/authz/authorize";
import { AppError } from "@/server/errors";
import { POLICY_COLUMNS, POLICY_STATE_FILTERS } from "@/server/domains/policy/schemas";
import { getPolicyFormOptions, listPolicies, type PolicyRegisterRow } from "@/server/domains/policy/service";
import { currentViewQuery, sameColumns, sameQuery } from "@/server/domains/savedview/rules";
import { listSavedViews } from "@/server/domains/savedview/service";

export const metadata: Metadata = { title: "Policy Library" };

const PATH = "/policies";

const STATE_LABEL: Record<(typeof POLICY_STATE_FILTERS)[number], string> = {
  PUBLISHED: "In force",
  NOT_PUBLISHED: "Not yet in force",
  IN_REVIEW: "In review",
  REVIEW_OVERDUE: "Review overdue",
};

const CELLS: Record<(typeof POLICY_COLUMNS)[number]["key"], (p: PolicyRegisterRow) => React.ReactNode> = {
  policyNumber: (p) => (
    <td className="td whitespace-nowrap font-mono text-xs">
      <Link className="link" href={`${PATH}/${p.policyNumber}`}>
        {p.policyNumber}
      </Link>
    </td>
  ),
  title: (p) => (
    <td className="td min-w-56">
      <Link className="hover:underline" href={`${PATH}/${p.policyNumber}`}>
        {p.title}
      </Link>
    </td>
  ),
  documentType: (p) => <td className="td">{label(p.documentType)}</td>,
  owner: (p) => <td className="td whitespace-nowrap">{p.owner.name}</td>,
  classification: (p) => <td className="td">{label(p.classification)}</td>,
  published: (p) => (
    <td className="td whitespace-nowrap">
      {p.published ? `Version ${p.published.versionNumber} from ${p.published.effectiveDate ? fmtDate(p.published.effectiveDate) : "an unrecorded date"}` : <span className="text-muted">Not yet in force</span>}
    </td>
  ),
  reviewDate: (p) => (
    <td className="td whitespace-nowrap">
      {p.published?.reviewDate ? fmtDate(p.published.reviewDate) : <span className="text-muted">Not in force</span>}
      {p.reviewOverdue && <Badge className="ml-1 border-high/40 bg-high-bg text-high">Overdue</Badge>}
    </td>
  ),
  open: (p) => <td className="td whitespace-nowrap">{p.open ? <>Version {p.open.versionNumber} <StatusBadge value={p.open.status} /></> : <span className="text-muted">None</span>}</td>,
  updatedAt: (p) => <td className="td whitespace-nowrap">{fmtDate(p.updatedAt)}</td>,
};

export default async function PolicyLibraryPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const ctx = await getContext();
  if (!can(ctx, "policy.view")) return <Alert tone="error">Your role does not include viewing the Policy Library.</Alert>;
  const raw = await searchParams;
  const params = flatParams(raw);
  const columns = visibleColumns(POLICY_COLUMNS, columnsFromParam(raw[COLUMNS_PARAM]));
  const currentColumns = canonicalColumns(POLICY_COLUMNS, columns.map((c) => c.key)) ?? [];
  const columnsValue = columnsParam(currentColumns);

  let result: Awaited<ReturnType<typeof listPolicies>> | null = null;
  let error: string | null = null;
  try {
    result = await listPolicies(ctx, params);
  } catch (e) {
    if (e instanceof AppError && e.code === "VALIDATION") error = "One of the filters in the address is not valid. Showing no results; clear the filters to continue.";
    else throw e;
  }
  const [options, savedViews] = await Promise.all([getPolicyFormOptions(ctx), listSavedViews(ctx, "policies")]);

  const { page: _p, pageSize: _ps, sort: _s, dir: _d, ...filterParams } = params;
  const href = (overrides: Record<string, string | number | undefined>) => `${PATH}${qs({ ...params, columns: columnsValue, ...overrides })}`;

  const { page: _vp, pageSize: _vps, ...viewParams } = params;
  const current = currentViewQuery(viewParams, "policies");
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
        title="Policy Library"
        description="Policies, standards, procedures, guidelines and technical baselines. Each version is approved through the organization's approval workflow before it is published into force. You see a document if you own or wrote it, or if you are cleared for its classification."
        actions={
          <div className="flex gap-2">
            {can(ctx, "policy.export") && <ExportButton href="/api/v1/policies/export" params={filterParams} />}
            {can(ctx, "policy.manage") && (
              <Link className="btn btn-primary" href={`${PATH}/new`}>
                New policy document
              </Link>
            )}
          </div>
        }
      />

      <SavedViews module="policies" views={viewItems} currentQuery={viewParams} currentColumns={currentColumns} canSave={!error} />

      <FilterPanel
        action={PATH}
        label="Filter policies"
        search={{ value: params.q, placeholder: "Policy ID or title" }}
        hidden={{ sort: params.sort, dir: params.dir, [COLUMNS_PARAM]: columnsValue }}
        chips={[]}
      >
        <FilterSelect name="documentType" labelText="Type" value={params.documentType} options={Object.values(PolicyDocumentType).map((t) => [t, label(t)])} />
        <FilterSelect name="state" labelText="State" value={params.state} options={POLICY_STATE_FILTERS.map((s) => [s, STATE_LABEL[s]])} />
        <FilterSelect name="classification" labelText="Classification" value={params.classification} options={Object.values(Classification).map((c) => [c, label(c)])} />
        <FilterSelect name="ownerId" labelText="Owner" value={params.ownerId} options={options.people.map((p) => [p.id, p.name])} />
      </FilterPanel>

      <ColumnChooser action={PATH} columns={POLICY_COLUMNS} visible={columns.map((c) => c.key)} params={params} />

      {error && <Alert tone="error">{error}</Alert>}

      {result && (
        <RegisterTable
          noun={["policy document", "policy documents"]}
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
            <EmptyState title="No policy documents match these filters">
              {Object.keys(filterParams).length > 0 ? (
                <Link className="link" href={PATH}>
                  Clear the filters
                </Link>
              ) : (
                "Create a policy document to start its first draft."
              )}
            </EmptyState>
          }
        />
      )}
    </>
  );
}
