import Link from "next/link";
import { FilterSelect } from "@/components/FilterSelect";
import { ColumnChooser } from "@/components/register/ColumnChooser";
import { ExportButton } from "@/components/register/ExportButton";
import { FilterPanel, type FilterChip } from "@/components/register/RegisterFilters";
import { RegisterTable } from "@/components/register/RegisterTable";
import { SavedViews } from "@/components/register/SavedViews";
import { Alert, AppetiteBadge, EmptyState, ExceptionStatusBadge, PageHeader, RatingBadge, ValidityBadge } from "@/components/ui";
import { fmtDate, label, qs } from "@/lib/format";
import { canonicalColumns, columnsFromParam, columnsParam, COLUMNS_PARAM, flatParams, visibleColumns, type SearchParams } from "@/lib/register";
import { getContext } from "@/server/auth/session";
import { can } from "@/server/authz/authorize";
import { AppError } from "@/server/errors";
import { daysRemaining, TERMINAL } from "@/server/domains/exception/lifecycle";
import { EXCEPTION_COLUMNS } from "@/server/domains/exception/schemas";
import { getExceptionFormOptions, listExceptions } from "@/server/domains/exception/service";
import { currentViewQuery, sameColumns, sameQuery } from "@/server/domains/savedview/rules";
import { listSavedViews } from "@/server/domains/savedview/service";
import { todayUtc } from "@/server/validation";

export type { SearchParams };

export const STATUS_ORDER = [
  "DRAFT",
  "SUBMITTED",
  "UNDER_REVIEW",
  "INFORMATION_REQUIRED",
  "PENDING_APPROVAL",
  "APPROVED",
  "ACTIVE",
  "RENEWAL_PENDING",
  "SUSPENDED",
  "PENDING_CLOSURE_VALIDATION",
  "EXPIRED",
  "REVOKED",
  "CLOSED",
  "REJECTED",
  "WITHDRAWN",
] as const;

/** Filters that have no form control (they arrive from links) and are shown as removable chips. */
const CHIP_LABELS: Record<string, (v: string) => string> = {
  riskNumber: (v) => `Linked to ${v}`,
  regionId: () => "Geography",
  legalEntityId: () => "Legal entity",
  expiringWithinDays: (v) => `Expiring within ${v} days`,
  mine: () => "Mine",
  overdue: () => "Expired or review overdue",
  reassessment: () => "Linked risk needs reassessment",
  pending: () => "Awaiting a decision",
  crownJewel: () => "Crown jewel scope",
  sox: () => "SOX relevant",
  likelihood: (v) => `Residual likelihood ${v}`,
  impact: (v) => `Residual impact ${v}`,
  createdFrom: (v) => `Requested from ${v}`,
  createdTo: (v) => `Requested up to ${v}`,
  effectiveFrom: (v) => `Authorized from ${v}`,
  effectiveTo: (v) => `Authorized up to ${v}`,
  approvedFrom: (v) => `Approved from ${v}`,
  approvedTo: (v) => `Approved up to ${v}`,
  closedFrom: (v) => `Closed from ${v}`,
  closedTo: (v) => `Closed up to ${v}`,
  approved: () => "Approved at least once",
  everAuthorized: () => "Ever authorized",
  minRenewals: (v) => `Renewed ${v} or more times`,
  closure: (v) => (v === "on_time" ? "Closed on time" : v === "late" ? "Closed after expiry" : "Closed after validation"),
  deviatesFromPolicy: () => "Deviates from a library policy",
};

type ExceptionRow = Awaited<ReturnType<typeof listExceptions>>["rows"][number];

function cells(today: Date): Record<(typeof EXCEPTION_COLUMNS)[number]["key"], (r: ExceptionRow) => React.ReactNode> {
  return {
    exceptionNumber: (r) => (
      <td className="td whitespace-nowrap font-mono text-xs">
        <Link className="link" href={`/exceptions/${r.exceptionNumber}`}>
          {r.exceptionNumber}
        </Link>
      </td>
    ),
    title: (r) => (
      <td className="td min-w-64">
        <Link className="hover:underline" href={`/exceptions/${r.exceptionNumber}`}>
          {r.title}
        </Link>
        {r.classification === "RESTRICTED" && <span className="ml-1 text-[10px] font-semibold uppercase text-critical">Restricted</span>}
        {r.emergency && <span className="ml-1 text-[10px] font-semibold uppercase text-high">Emergency</span>}
      </td>
    ),
    category: (r) => <td className="td">{r.category.name}</td>,
    owner: (r) => <td className="td whitespace-nowrap">{r.exceptionOwner?.name ?? <span className="font-medium text-moderate">No owner</span>}</td>,
    residual: (r) => (
      <td className="td">
        <RatingBadge rating={r.assessment?.residualRating} score={r.assessment?.residualScore} />
      </td>
    ),
    appetite: (r) => (
      <td className="td">
        <AppetiteBadge status={r.assessment?.appetiteStatus ?? "NOT_EVALUATED"} />
      </td>
    ),
    status: (r) => (
      <td className="td">
        <ExceptionStatusBadge status={r.effectiveStatus} />
      </td>
    ),
    authorization: (r) => (
      <td className="td">
        <ValidityBadge valid={r.valid} />
      </td>
    ),
    expires: (r) => {
      const remaining = r.valid ? daysRemaining(r.currentExpirationDate, today) : null;
      return (
        <td className="td whitespace-nowrap">
          {r.currentExpirationDate ? fmtDate(r.currentExpirationDate) : TERMINAL.includes(r.status) ? "—" : fmtDate(r.requestedExpirationDate)}
          {!r.currentExpirationDate && r.requestedExpirationDate && !TERMINAL.includes(r.status) && <span className="ml-1 text-xs text-muted">(requested)</span>}
          {remaining != null && <span className="ml-1 text-xs text-muted">({remaining} d)</span>}
          {r.reviewOverdue && <div className="text-xs font-medium text-high">Review overdue</div>}
        </td>
      );
    },
    risks: (r) => <td className="td text-right tabular-nums">{r._count.riskLinks}</td>,
  };
}

/**
 * The exception register and its preset views (mine, expiring, overdue). A preset fixes some
 * filters; the service applies them like any other filter, so presets never widen visibility.
 * Saved views are offered on the full register only: a view of a preset would silently drop the
 * preset's fixed filters when applied.
 */
export async function ExceptionRegister({
  basePath,
  title,
  description,
  preset = {},
  defaults = {},
  savedViews: offerViews = false,
  searchParams,
}: {
  basePath: string;
  title: string;
  description: string;
  preset?: Record<string, string>;
  /** Applied when the address does not set them, e.g. a default sort. */
  defaults?: Record<string, string>;
  /** Show the caller's saved views of the exception register. */
  savedViews?: boolean;
  searchParams: Promise<SearchParams>;
}) {
  const ctx = await getContext();
  const raw = await searchParams;
  const params = flatParams(raw, Object.keys(preset));
  const effective = { ...defaults, ...params, ...preset };
  const columns = visibleColumns(EXCEPTION_COLUMNS, columnsFromParam(raw[COLUMNS_PARAM]));
  const currentColumns = canonicalColumns(EXCEPTION_COLUMNS, columns.map((c) => c.key)) ?? [];
  const columnsValue = columnsParam(currentColumns);

  let result: Awaited<ReturnType<typeof listExceptions>> | null = null;
  let error: string | null = null;
  try {
    result = await listExceptions(ctx, effective);
  } catch (e) {
    if (e instanceof AppError && e.code === "VALIDATION") error = "One of the filters in the address is not valid. Showing no results; clear the filters to continue.";
    else throw e;
  }
  const [options, views] = await Promise.all([getExceptionFormOptions(ctx), offerViews ? listSavedViews(ctx, "exceptions") : null]);
  const today = todayUtc();

  const { page: _p, pageSize: _ps, sort: _s, dir: _d, ...filterParams } = params;
  const href = (overrides: Record<string, string | number | undefined>) => `${basePath}${qs({ ...params, columns: columnsValue, ...overrides })}`;
  const chips: FilterChip[] = [];
  for (const [key, make] of Object.entries(CHIP_LABELS)) {
    if (!params[key]) continue;
    const text =
      key === "regionId"
        ? `Geography: ${options.regions.find((r) => r.id === params[key])?.name ?? "unknown"}`
        : key === "legalEntityId"
          ? `Legal entity: ${options.legalEntities.find((l) => l.id === params[key])?.name ?? "unknown"}`
          : make(params[key]);
    const { [key]: _removed, page: _pg, ...rest } = params;
    chips.push({ text, remove: `${basePath}${qs({ ...rest, columns: columnsValue })}` });
  }
  const totalPages = result ? Math.max(1, Math.ceil(result.total / result.pageSize)) : 1;
  const control = (key: string) => !(key in preset);
  const cell = cells(today);

  const { page: _vp, pageSize: _vps, ...viewParams } = params;
  const current = currentViewQuery(viewParams, "exceptions");
  const viewItems = (views ?? []).map((v) => ({
    id: v.id,
    name: v.name,
    href: v.query ? `${basePath}${qs({ ...v.query, columns: columnsParam(v.columns) })}` : null,
    active: !!(v.query && current && sameQuery(v.query, current) && sameColumns(v.columns, currentColumns)),
  }));

  return (
    <>
      <PageHeader
        title={title}
        description={description}
        actions={
          <>
            {can(ctx, "exception.export") && <ExportButton href="/api/v1/exceptions/export" params={{ ...filterParams, ...preset }} />}
            {can(ctx, "exception.create") && (
              <Link className="btn btn-primary" href="/exceptions/new">
                New exception
              </Link>
            )}
          </>
        }
      />

      {views && <SavedViews module="exceptions" views={viewItems} currentQuery={viewParams} currentColumns={currentColumns} canSave={!error} />}

      <FilterPanel
        action={basePath}
        label="Filter exceptions"
        search={{ value: params.q, placeholder: "ID, title, policy or requirement" }}
        hidden={Object.fromEntries(["sort", "dir", ...Object.keys(CHIP_LABELS)].map((k) => [k, params[k]]).concat([[COLUMNS_PARAM, columnsValue]]))}
        chips={chips}
      >
        {control("status") && <FilterSelect name="status" labelText="Status" value={params.status} options={STATUS_ORDER.map((s) => [s, s === "APPROVED" ? "Approved, not yet effective" : label(s)])} />}
        <FilterSelect
          name="validity"
          labelText="Authorization"
          value={params.validity}
          options={[
            ["valid", "Valid today"],
            ["not_valid", "Not valid today"],
          ]}
        />
        <FilterSelect name="residualRating" labelText="Residual rating" value={params.residualRating} options={["CRITICAL", "HIGH", "MODERATE", "LOW", "UNASSESSED"].map((r) => [r, label(r)])} />
        <FilterSelect
          name="appetiteStatus"
          labelText="Appetite"
          value={params.appetiteStatus}
          options={[
            ["WITHIN_APPETITE", "Within appetite"],
            ["OUTSIDE_APPETITE", "Outside appetite"],
            ["OUTSIDE_TOLERANCE", "Outside tolerance"],
            ["NOT_EVALUATED", "Not evaluated"],
          ]}
        />
        <FilterSelect name="categoryId" labelText="Category" value={params.categoryId} options={options.categories.map((c) => [c.id, c.name])} />
        <FilterSelect name="ownerId" labelText="Owner or requester" value={params.ownerId} options={options.people.map((p) => [p.id, p.name])} />
        <FilterSelect name="businessUnitId" labelText="Business unit" value={params.businessUnitId} options={options.businessUnits.map((b) => [b.id, b.name])} />
        <FilterSelect name="emergency" labelText="Emergency" value={params.emergency} options={[["true", "Emergency only"]]} />
        <FilterSelect name="reviewOverdue" labelText="Periodic review" value={params.reviewOverdue} options={[["true", "Review overdue"]]} />
      </FilterPanel>

      <ColumnChooser action={basePath} columns={EXCEPTION_COLUMNS} visible={columns.map((c) => c.key)} params={params} />

      {error && <Alert tone="error">{error}</Alert>}

      {result && (
        <RegisterTable
          noun={["exception", "exceptions"]}
          total={result.total}
          page={result.page}
          totalPages={totalPages}
          columns={columns}
          sort={result.sort}
          dir={result.dir}
          hrefFor={href}
          rows={result.rows}
          rowKey={(r) => r.id}
          cell={(r, key) => cell[key as keyof typeof cell](r)}
          empty={
            <EmptyState title="No exceptions match these filters">
              {Object.keys(filterParams).length > 0 ? (
                <Link className="link" href={basePath}>
                  Clear the filters
                </Link>
              ) : can(ctx, "exception.create") ? (
                <Link className="link" href="/exceptions/new">
                  Request an exception
                </Link>
              ) : (
                "There are no exceptions in this view."
              )}
            </EmptyState>
          }
        />
      )}
    </>
  );
}
