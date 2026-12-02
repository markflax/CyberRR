import type { Metadata } from "next";
import Link from "next/link";
import { SavedViews } from "@/components/SavedViews";
import { Alert, AppetiteBadge, EmptyState, PageHeader, RatingBadge, StatusBadge } from "@/components/ui";
import { fmtDate, label, qs } from "@/lib/format";
import { getContext } from "@/server/auth/session";
import { can } from "@/server/authz/authorize";
import { AppError } from "@/server/errors";
import { RATING_FILTERS, SORT_FIELDS } from "@/server/domains/risk/schemas";
import { getRiskFormOptions, listRisks } from "@/server/domains/risk/service";
import { currentViewQuery, sameQuery } from "@/server/domains/savedview/rules";
import { listSavedViews } from "@/server/domains/savedview/service";
import { LIFECYCLE_ORDER } from "@/server/domains/workflow/lifecycle";

export const metadata: Metadata = { title: "Cyber Risk Register" };

type Params = Record<string, string | string[] | undefined>;

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

const COLUMNS: { key: (typeof SORT_FIELDS)[number] | null; label: string; align?: "right" }[] = [
  { key: "riskNumber", label: "Risk ID" },
  { key: "title", label: "Title" },
  { key: null, label: "Category" },
  { key: null, label: "Owner" },
  { key: "inherentScore", label: "Inherent" },
  { key: "residualScore", label: "Residual" },
  { key: "targetScore", label: "Target" },
  { key: null, label: "Appetite" },
  { key: "lifecycleStatus", label: "Lifecycle" },
  { key: "nextReviewDate", label: "Next review" },
];

/** Filters that have no form control (they arrive from dashboard drill-downs) and are shown as removable chips. */
const CHIP_LABELS: Record<string, (v: string) => string> = {
  stage: () => "",
  likelihood: () => "",
  impact: () => "",
  noOwner: () => "Without an owner",
  reviewOverdue: () => "Assessment overdue",
  treatmentOverdue: () => "Treatment overdue",
  treatmentAwaitingValidation: () => "Treatment awaiting validation",
  breachWithoutTreatment: () => "Appetite breach without treatment",
  identifiedWithinDays: (v) => `Identified in last ${v} days`,
  assessmentState: (v) => `Assessment: ${label(v)}`,
  treatmentStrategy: (v) => `Strategy: ${label(v)}`,
  inherentRating: (v) => `Inherent: ${label(v)}`,
  targetRating: (v) => `Target: ${label(v)}`,
  archived: () => "Archived",
};

export default async function RiskRegisterPage({ searchParams }: { searchParams: Promise<Params> }) {
  const ctx = await getContext();
  const raw = await searchParams;
  const params: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) {
    const value = first(v);
    if (value) params[k] = value;
  }

  let result: Awaited<ReturnType<typeof listRisks>> | null = null;
  let error: string | null = null;
  try {
    result = await listRisks(ctx, params);
  } catch (e) {
    if (e instanceof AppError && e.code === "VALIDATION") error = "One of the filters in the address is not valid. Showing no results; clear the filters to continue.";
    else throw e;
  }
  const [options, savedViews] = await Promise.all([getRiskFormOptions(ctx), listSavedViews(ctx)]);

  const { page: _p, pageSize: _ps, sort: _s, dir: _d, ...filterParams } = params;
  const href = (overrides: Record<string, string | number | undefined>) => `/risks${qs({ ...params, ...overrides })}`;
  const chips: { text: string; remove: string }[] = [];
  if (params.stage && params.likelihood && params.impact) {
    const { stage: _a, likelihood: _b, impact: _c, page: _pg, ...rest } = params;
    chips.push({ text: `${label(params.stage)} likelihood ${params.likelihood} × impact ${params.impact}`, remove: `/risks${qs(rest)}` });
  }
  for (const [key, make] of Object.entries(CHIP_LABELS)) {
    const text = params[key] ? make(params[key]) : "";
    if (!text) continue;
    const { [key]: _removed, page: _pg, ...rest } = params;
    chips.push({ text, remove: `/risks${qs(rest)}` });
  }

  const { page: _vp, pageSize: _vps, ...viewParams } = params;
  const current = currentViewQuery(viewParams);
  const viewItems = savedViews.map((v) => ({
    id: v.id,
    name: v.name,
    href: v.query ? `/risks${qs(v.query)}` : null,
    active: !!(v.query && current && sameQuery(v.query, current)),
  }));

  const totalPages = result ? Math.max(1, Math.ceil(result.total / result.pageSize)) : 1;

  return (
    <>
      <PageHeader
        title="Cyber Risk Register"
        description="Ratings shown are from each risk's latest approved assessment. A risk without an approved assessment is unassessed, not low."
        actions={
          <>
            {can(ctx, "risk.import") && (
              <Link className="btn" href="/risks/import">
                Import CSV
              </Link>
            )}
            {can(ctx, "risk.export") && (
              <a className="btn" href={`/api/v1/risks/export${qs(filterParams)}`}>
                Export CSV
              </a>
            )}
            {can(ctx, "risk.create") && (
              <Link className="btn btn-primary" href="/risks/new">
                New risk
              </Link>
            )}
          </>
        }
      />

      <SavedViews views={viewItems} currentQuery={viewParams} canSave={!error} />

      <form method="get" action="/risks" className="panel mb-3 grid grid-cols-2 gap-2 p-3 md:grid-cols-4 xl:grid-cols-8" aria-label="Filter risks">
        <div className="col-span-2">
          <label className="label" htmlFor="q">
            Search
          </label>
          <input id="q" name="q" type="search" defaultValue={params.q ?? ""} placeholder="ID, title or statement" className="input" />
        </div>
        <FilterSelect name="residualRating" labelText="Residual rating" value={params.residualRating} options={RATING_FILTERS.map((r) => [r, label(r)])} />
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
        <FilterSelect name="lifecycleStatus" labelText="Lifecycle" value={params.lifecycleStatus} options={LIFECYCLE_ORDER.map((s) => [s, label(s)])} />
        <FilterSelect name="categoryId" labelText="Category" value={params.categoryId} options={options.categories.map((c) => [c.id, c.name])} />
        <FilterSelect name="ownerId" labelText="Owner" value={params.ownerId} options={options.ownerCandidates.map((p) => [p.id, p.name])} />
        <FilterSelect name="businessUnitId" labelText="Business unit" value={params.businessUnitId} options={options.businessUnits.map((b) => [b.id, b.name])} />
        {/* Drill-down filters and sort order survive a change to the visible filters. */}
        {["stage", "likelihood", "impact", "sort", "dir", ...Object.keys(CHIP_LABELS)].map((k) =>
          params[k] ? <input key={k} type="hidden" name={k} value={params[k]} /> : null,
        )}
        <div className="col-span-2 flex items-end gap-2 md:col-span-4 xl:col-span-8">
          <button type="submit" className="btn btn-primary">
            Apply filters
          </button>
          <Link href="/risks" className="btn">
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
              {result.total} {result.total === 1 ? "risk" : "risks"}
            </span>
            <span>
              Page {result.page} of {totalPages}
            </span>
          </div>
          {result.total === 0 ? (
            <EmptyState title="No risks match these filters">
              {Object.keys(filterParams).length > 0 ? (
                <Link className="link" href="/risks">
                  Clear the filters
                </Link>
              ) : can(ctx, "risk.create") ? (
                <Link className="link" href="/risks/new">
                  Record the first risk
                </Link>
              ) : (
                "No risks have been recorded yet."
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
                            <Link href={href({ sort: c.key, dir: active ? nextDir : c.key === "riskNumber" || c.key === "title" ? "asc" : "desc", page: undefined })} className="hover:text-fg">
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
                  {result.rows.map((r) => (
                    <tr key={r.id} className="hover:bg-surface-2">
                      <td className="td whitespace-nowrap font-mono text-xs">
                        <Link className="link" href={`/risks/${r.riskNumber}`}>
                          {r.riskNumber}
                        </Link>
                      </td>
                      <td className="td min-w-64">
                        <Link className="hover:underline" href={`/risks/${r.riskNumber}`}>
                          {r.title}
                        </Link>
                        {r.classification === "RESTRICTED" && <span className="ml-1 text-[10px] font-semibold uppercase text-critical">Restricted</span>}
                      </td>
                      <td className="td">{r.category.name}</td>
                      <td className="td whitespace-nowrap">{r.owner?.name ?? <span className="font-medium text-moderate">No owner</span>}</td>
                      <td className="td">
                        <RatingBadge rating={r.inherentRating} score={r.inherentScore} />
                      </td>
                      <td className="td">
                        <RatingBadge rating={r.residualRating} score={r.residualScore} />
                      </td>
                      <td className="td">{r.targetRating ? <RatingBadge rating={r.targetRating} score={r.targetScore} /> : <span className="text-muted">—</span>}</td>
                      <td className="td">
                        <AppetiteBadge status={r.appetiteStatus} />
                      </td>
                      <td className="td">
                        <StatusBadge value={r.lifecycleStatus} />
                      </td>
                      <td className="td whitespace-nowrap">{fmtDate(r.nextReviewDate)}</td>
                    </tr>
                  ))}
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

function FilterSelect({ name, labelText, value, options }: { name: string; labelText: string; value: string | undefined; options: (readonly [string, string] | string[])[] }) {
  return (
    <div>
      <label className="label" htmlFor={`f-${name}`}>
        {labelText}
      </label>
      <select id={`f-${name}`} name={name} defaultValue={value ?? ""} className="input">
        <option value="">Any</option>
        {options.map(([v, text]) => (
          <option key={v} value={v}>
            {text}
          </option>
        ))}
      </select>
    </div>
  );
}
