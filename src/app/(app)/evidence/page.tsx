import type { Metadata } from "next";
import Link from "next/link";
import { FilterSelect } from "@/components/FilterSelect";
import { ExpiryBadge, ReviewBadge } from "@/components/evidence/badges";
import { ColumnChooser } from "@/components/register/ColumnChooser";
import { ExportButton } from "@/components/register/ExportButton";
import { FilterPanel } from "@/components/register/RegisterFilters";
import { RegisterTable } from "@/components/register/RegisterTable";
import { SavedViews } from "@/components/register/SavedViews";
import { Alert, EmptyState, PageHeader } from "@/components/ui";
import { EvidenceType } from "@/generated/prisma/enums";
import { fmtDate, label, qs } from "@/lib/format";
import { canonicalColumns, columnsFromParam, columnsParam, COLUMNS_PARAM, flatParams, visibleColumns, type SearchParams } from "@/lib/register";
import { getContext } from "@/server/auth/session";
import { can } from "@/server/authz/authorize";
import { AppError } from "@/server/errors";
import { EVIDENCE_COLUMNS, LIBRARY_EXPIRY_FILTERS, LIBRARY_REVIEW_FILTERS } from "@/server/domains/evidence/schemas";
import { getEvidenceFormOptions, listEvidenceLibrary, type EvidenceLibraryRow } from "@/server/domains/evidence/service";
import { currentViewQuery, sameColumns, sameQuery } from "@/server/domains/savedview/rules";
import { listSavedViews } from "@/server/domains/savedview/service";

export const metadata: Metadata = { title: "Evidence Library" };

const PATH = "/evidence";

const notRecorded = <span className="text-muted">Not recorded</span>;

const CELLS: Record<(typeof EVIDENCE_COLUMNS)[number]["key"], (e: EvidenceLibraryRow) => React.ReactNode> = {
  evidenceNumber: (e) => (
    <td className="td whitespace-nowrap font-mono text-xs">
      <Link className="link" href={`${PATH}/${e.evidenceNumber}`}>
        {e.evidenceNumber}
      </Link>
    </td>
  ),
  title: (e) => (
    <td className="td min-w-56">
      <Link className="hover:underline" href={`${PATH}/${e.evidenceNumber}`}>
        {e.title}
      </Link>
    </td>
  ),
  evidenceType: (e) => <td className="td">{e.evidenceType ? label(e.evidenceType) : notRecorded}</td>,
  owner: (e) => <td className="td whitespace-nowrap">{e.owner?.name ?? <span className="text-muted">Not assigned</span>}</td>,
  classification: (e) => <td className="td">{label(e.classification)}</td>,
  review: (e) => (
    <td className="td whitespace-nowrap">
      <ReviewBadge status={e.reviewStatus} version={e.reviewedVersion} />
    </td>
  ),
  expiry: (e) => (
    <td className="td whitespace-nowrap">{e.expiry === "NO_EXPIRY" ? <span className="text-muted">No expiry recorded</span> : <ExpiryBadge state={e.expiry} expiresOn={e.expiresOn} />}</td>
  ),
  links: (e) => <td className="td text-right tabular-nums">{e.visibleLinks}</td>,
  collectedAt: (e) => <td className="td whitespace-nowrap">{e.collectedAt ? fmtDate(e.collectedAt) : notRecorded}</td>,
  sourceSystem: (e) => <td className="td">{e.sourceSystem ?? notRecorded}</td>,
  status: (e) => <td className="td">{e.supersededAt ? <span className="text-muted">Superseded</span> : "Current"}</td>,
  createdAt: (e) => <td className="td whitespace-nowrap">{fmtDate(e.createdAt)}</td>,
};

export default async function EvidenceLibraryPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const ctx = await getContext();
  if (!can(ctx, "evidence.view")) return <Alert tone="error">Your role does not include viewing the evidence library.</Alert>;
  const raw = await searchParams;
  const params = flatParams(raw);
  const columns = visibleColumns(EVIDENCE_COLUMNS, columnsFromParam(raw[COLUMNS_PARAM]));
  const currentColumns = canonicalColumns(EVIDENCE_COLUMNS, columns.map((c) => c.key)) ?? [];
  const columnsValue = columnsParam(currentColumns);

  let result: Awaited<ReturnType<typeof listEvidenceLibrary>> | null = null;
  let error: string | null = null;
  try {
    result = await listEvidenceLibrary(ctx, params);
  } catch (e) {
    if (e instanceof AppError && e.code === "VALIDATION") error = "One of the filters in the address is not valid. Showing no results; clear the filters to continue.";
    else throw e;
  }
  const [options, savedViews] = await Promise.all([getEvidenceFormOptions(ctx), listSavedViews(ctx, "evidence")]);

  const { page: _p, pageSize: _ps, sort: _s, dir: _d, ...filterParams } = params;
  const href = (overrides: Record<string, string | number | undefined>) => `${PATH}${qs({ ...params, columns: columnsValue, ...overrides })}`;

  const { page: _vp, pageSize: _vps, ...viewParams } = params;
  const current = currentViewQuery(viewParams, "evidence");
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
        title="Evidence Library"
        description="Documents, notes and links that support controls, assessments and exceptions. Each item is held once and linked to every record it supports. A document appears here if you uploaded or own it, or if you can see at least one record it supports and are cleared for it."
        actions={can(ctx, "evidence.export") && <ExportButton href="/api/v1/evidence/export" params={filterParams} />}
      />

      <SavedViews module="evidence" views={viewItems} currentQuery={viewParams} currentColumns={currentColumns} canSave={!error} />

      <FilterPanel
        action={PATH}
        label="Filter evidence"
        search={{ value: params.q, placeholder: "ID, title, source system or label" }}
        hidden={{ sort: params.sort, dir: params.dir, [COLUMNS_PARAM]: columnsValue }}
        chips={[]}
      >
        <FilterSelect name="evidenceType" labelText="Type" value={params.evidenceType} options={Object.values(EvidenceType).map((t) => [t, label(t)])} />
        <FilterSelect name="review" labelText="Review" value={params.review} options={LIBRARY_REVIEW_FILTERS.map((r) => [r, label(r)])} />
        <FilterSelect name="expiry" labelText="Expiry" value={params.expiry} options={LIBRARY_EXPIRY_FILTERS.map((x) => [x, x === "NO_EXPIRY" ? "No expiry recorded" : label(x)])} />
        <FilterSelect name="subjectType" labelText="Supports" value={params.subjectType} options={[["CONTROL", "Controls"], ["ASSESSMENT_CONTROL", "Assessed controls"], ["EXCEPTION", "Exceptions"], ["POLICY_VERSION", "Policy versions"]]} />
        <FilterSelect name="ownerId" labelText="Owner" value={params.ownerId} options={options.people.map((p) => [p.id, p.name])} />
        <FilterSelect name="status" labelText="Status" value={params.status} options={[["CURRENT", "Current"], ["SUPERSEDED", "Superseded"]]} />
      </FilterPanel>

      <ColumnChooser action={PATH} columns={EVIDENCE_COLUMNS} visible={columns.map((c) => c.key)} params={params} />

      {error && <Alert tone="error">{error}</Alert>}

      {result && (
        <RegisterTable
          noun={["document", "documents"]}
          total={result.total}
          page={result.page}
          totalPages={totalPages}
          columns={columns}
          sort={result.sort}
          dir={result.dir}
          hrefFor={href}
          rows={result.rows}
          rowKey={(e) => e.id}
          cell={(e, key) => CELLS[key as keyof typeof CELLS](e)}
          empty={
            <EmptyState title="No documents match these filters">
              {Object.keys(filterParams).length > 0 ? (
                <Link className="link" href={PATH}>
                  Clear the filters
                </Link>
              ) : (
                "Evidence is added from a control, an assessment or an exception, and then appears here."
              )}
            </EmptyState>
          }
        />
      )}
    </>
  );
}
