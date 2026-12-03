import Link from "next/link";
import { FilterSelect } from "@/components/FilterSelect";
import { Alert, AppetiteBadge, EmptyState, ExceptionStatusBadge, PageHeader, RatingBadge, ValidityBadge } from "@/components/ui";
import { fmtDate, label, qs } from "@/lib/format";
import { getContext } from "@/server/auth/session";
import { can } from "@/server/authz/authorize";
import { AppError } from "@/server/errors";
import { daysRemaining, TERMINAL } from "@/server/domains/exception/lifecycle";
import { EXCEPTION_SORT_FIELDS } from "@/server/domains/exception/schemas";
import { getExceptionFormOptions, listExceptions } from "@/server/domains/exception/service";
import { todayUtc } from "@/server/validation";

export type SearchParams = Record<string, string | string[] | undefined>;

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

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

const COLUMNS: { key: (typeof EXCEPTION_SORT_FIELDS)[number] | null; label: string }[] = [
  { key: "exceptionNumber", label: "Exception ID" },
  { key: "title", label: "Title" },
  { key: null, label: "Category" },
  { key: null, label: "Exception owner" },
  { key: "residualScore", label: "Residual" },
  { key: null, label: "Appetite" },
  { key: "status", label: "Status" },
  { key: null, label: "Authorization" },
  { key: "currentExpirationDate", label: "Expires" },
  { key: null, label: "Risks" },
];

/** Filters that have no form control (they arrive from links) and are shown as removable chips. */
const CHIP_LABELS: Record<string, (v: string) => string> = {
  riskNumber: (v) => `Linked to ${v}`,
  regionId: () => "Region",
  expiringWithinDays: (v) => `Expiring within ${v} days`,
  mine: () => "Mine",
  overdue: () => "Expired or review overdue",
  reassessment: () => "Linked risk needs reassessment",
};

/**
 * The exception register and its preset views (mine, expiring, overdue). A preset fixes some
 * filters; the service applies them like any other filter, so presets never widen visibility.
 */
export async function ExceptionRegister({
  basePath,
  title,
  description,
  preset = {},
  defaults = {},
  searchParams,
}: {
  basePath: string;
  title: string;
  description: string;
  preset?: Record<string, string>;
  /** Applied when the address does not set them, e.g. a default sort. */
  defaults?: Record<string, string>;
  searchParams: Promise<SearchParams>;
}) {
  const ctx = await getContext();
  const raw = await searchParams;
  const params: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) {
    const value = first(v);
    if (value && !(k in preset)) params[k] = value;
  }
  const effective = { ...defaults, ...params, ...preset };

  let result: Awaited<ReturnType<typeof listExceptions>> | null = null;
  let error: string | null = null;
  try {
    result = await listExceptions(ctx, effective);
  } catch (e) {
    if (e instanceof AppError && e.code === "VALIDATION") error = "One of the filters in the address is not valid. Showing no results; clear the filters to continue.";
    else throw e;
  }
  const options = await getExceptionFormOptions(ctx);
  const today = todayUtc();

  const { page: _p, pageSize: _ps, sort: _s, dir: _d, ...filterParams } = params;
  const href = (overrides: Record<string, string | number | undefined>) => `${basePath}${qs({ ...params, ...overrides })}`;
  const chips: { text: string; remove: string }[] = [];
  for (const [key, make] of Object.entries(CHIP_LABELS)) {
    if (!params[key]) continue;
    const text = key === "regionId" ? `Region: ${options.regions.find((r) => r.id === params[key])?.name ?? "unknown"}` : make(params[key]);
    const { [key]: _removed, page: _pg, ...rest } = params;
    chips.push({ text, remove: `${basePath}${qs(rest)}` });
  }
  const totalPages = result ? Math.max(1, Math.ceil(result.total / result.pageSize)) : 1;
  const control = (key: string) => !(key in preset);

  return (
    <>
      <PageHeader
        title={title}
        description={description}
        actions={
          <>
            {can(ctx, "exception.export") && (
              <a className="btn" href={`/api/v1/exceptions/export${qs({ ...filterParams, ...preset })}`}>
                Export CSV
              </a>
            )}
            {can(ctx, "exception.create") && (
              <Link className="btn btn-primary" href="/exceptions/new">
                New exception
              </Link>
            )}
          </>
        }
      />

      <form method="get" action={basePath} className="panel mb-3 grid grid-cols-2 gap-2 p-3 md:grid-cols-4 xl:grid-cols-8" aria-label="Filter exceptions">
        <div className="col-span-2">
          <label className="label" htmlFor="q">
            Search
          </label>
          <input id="q" name="q" type="search" defaultValue={params.q ?? ""} placeholder="ID, title, policy or requirement" className="input" />
        </div>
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
        {["sort", "dir", ...Object.keys(CHIP_LABELS)].map((k) => (params[k] ? <input key={k} type="hidden" name={k} value={params[k]} /> : null))}
        <div className="col-span-2 flex flex-wrap items-end gap-2 md:col-span-4 xl:col-span-8">
          <button type="submit" className="btn btn-primary">
            Apply filters
          </button>
          <Link href={basePath} className="btn">
            Clear all
          </Link>
          {chips.map((chip) => (
            <Link key={chip.text} href={chip.remove} className="btn h-7 border-accent text-accent" aria-label={`Remove filter: ${chip.text}`}>
              {chip.text} ×
            </Link>
          ))}
        </div>
      </form>

      {error && <Alert tone="error">{error}</Alert>}

      {result && (
        <div className="panel">
          <div className="flex items-center justify-between border-b border-line px-3 py-1.5 text-muted">
            <span data-testid="result-count">
              {result.total} {result.total === 1 ? "exception" : "exceptions"}
            </span>
            <span>
              Page {result.page} of {totalPages}
            </span>
          </div>
          {result.total === 0 ? (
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
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse">
                <thead>
                  <tr>
                    {COLUMNS.map((c) => {
                      const active = c.key && result.sort === c.key;
                      const nextDir = active && result.dir === "desc" ? "asc" : "desc";
                      return (
                        <th key={c.label} scope="col" className="th" aria-sort={active ? (result.dir === "asc" ? "ascending" : "descending") : undefined}>
                          {c.key ? (
                            <Link
                              href={href({ sort: c.key, dir: active ? nextDir : c.key === "title" || c.key === "currentExpirationDate" ? "asc" : "desc", page: undefined })}
                              className="hover:text-fg"
                            >
                              {c.label}
                              {active && <span aria-hidden> {result.dir === "asc" ? "▲" : "▼"}</span>}
                            </Link>
                          ) : (
                            c.label
                          )}
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody>
                  {result.rows.map((r) => {
                    const remaining = r.valid ? daysRemaining(r.currentExpirationDate, today) : null;
                    return (
                      <tr key={r.id} className="hover:bg-surface-2">
                        <td className="td whitespace-nowrap font-mono text-xs">
                          <Link className="link" href={`/exceptions/${r.exceptionNumber}`}>
                            {r.exceptionNumber}
                          </Link>
                        </td>
                        <td className="td min-w-64">
                          <Link className="hover:underline" href={`/exceptions/${r.exceptionNumber}`}>
                            {r.title}
                          </Link>
                          {r.classification === "RESTRICTED" && <span className="ml-1 text-[10px] font-semibold uppercase text-critical">Restricted</span>}
                          {r.emergency && <span className="ml-1 text-[10px] font-semibold uppercase text-high">Emergency</span>}
                        </td>
                        <td className="td">{r.category.name}</td>
                        <td className="td whitespace-nowrap">{r.exceptionOwner?.name ?? <span className="font-medium text-moderate">No owner</span>}</td>
                        <td className="td">
                          <RatingBadge rating={r.assessment?.residualRating} score={r.assessment?.residualScore} />
                        </td>
                        <td className="td">
                          <AppetiteBadge status={r.assessment?.appetiteStatus ?? "NOT_EVALUATED"} />
                        </td>
                        <td className="td">
                          <ExceptionStatusBadge status={r.effectiveStatus} />
                        </td>
                        <td className="td">
                          <ValidityBadge valid={r.valid} />
                        </td>
                        <td className="td whitespace-nowrap">
                          {r.currentExpirationDate ? fmtDate(r.currentExpirationDate) : TERMINAL.includes(r.status) ? "—" : fmtDate(r.requestedExpirationDate)}
                          {!r.currentExpirationDate && r.requestedExpirationDate && !TERMINAL.includes(r.status) && <span className="ml-1 text-xs text-muted">(requested)</span>}
                          {remaining != null && <span className="ml-1 text-xs text-muted">({remaining} d)</span>}
                          {r.reviewOverdue && <div className="text-xs font-medium text-high">Review overdue</div>}
                        </td>
                        <td className="td text-right tabular-nums">{r._count.riskLinks}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {totalPages > 1 && (
            <nav aria-label="Pagination" className="flex items-center justify-end gap-2 px-3 py-2">
              {result.page > 1 ? (
                <Link className="btn h-7" href={href({ page: result.page - 1 })}>
                  Previous
                </Link>
              ) : (
                <span className="btn h-7 opacity-50" aria-disabled>
                  Previous
                </span>
              )}
              {result.page < totalPages ? (
                <Link className="btn h-7" href={href({ page: result.page + 1 })}>
                  Next
                </Link>
              ) : (
                <span className="btn h-7 opacity-50" aria-disabled>
                  Next
                </span>
              )}
            </nav>
          )}
        </div>
      )}
    </>
  );
}
