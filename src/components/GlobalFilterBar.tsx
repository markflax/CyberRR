import Link from "next/link";
import { FilterSelect } from "@/components/FilterSelect";
import { label } from "@/lib/format";
import { VendorTier } from "@/generated/prisma/enums";
import {
  DIMENSION_LABELS,
  GLOBAL_PERIODS,
  PERIOD_LABELS,
  SEVERITY_FILTERS,
  activeDimensions,
  type DateRange,
  type GlobalDimension,
  type GlobalFilters,
  type NotApplied,
} from "@/server/platform/metrics/global-filters";

interface Named {
  id: string;
  name: string;
}

export interface GlobalFilterOptions {
  businessUnits: Named[];
  legalEntities: Named[];
  regions: Named[];
  riskCategories?: Named[];
  owners: Named[];
}

/**
 * The dashboard filter bar (plan section 5.9; ADR-029). A plain GET form, so a filtered view is a
 * link. It offers only the dimensions the page's figures can use, says what is applied, and lists
 * every selected dimension the page cannot apply, with the reason.
 */
export function GlobalFilterBar({
  action,
  global,
  dimensions,
  options,
  range,
  notApplied,
}: {
  action: string;
  global: GlobalFilters;
  dimensions: readonly GlobalDimension[];
  options: GlobalFilterOptions;
  range: DateRange | null;
  /** Selected dimensions that apply to no figure on the page. */
  notApplied: NotApplied[];
}) {
  const shows = (d: GlobalDimension) => dimensions.includes(d);
  const name = (list: Named[] | undefined, id: string | undefined) => list?.find((x) => x.id === id)?.name ?? "unknown";
  const valueText: Record<Exclude<GlobalDimension, "dateRange">, () => string> = {
    businessUnitId: () => name(options.businessUnits, global.businessUnitId),
    legalEntityId: () => name(options.legalEntities, global.legalEntityId),
    regionId: () => name(options.regions, global.regionId),
    riskCategoryId: () => name(options.riskCategories, global.riskCategoryId),
    severity: () => label(global.severity),
    ownerId: () => name(options.owners, global.ownerId),
    vendorTier: () => label(global.vendorTier),
  };
  const active = activeDimensions(global);
  const selected = active.map((d) => `${DIMENSION_LABELS[d]}: ${d === "dateRange" ? (range?.label ?? "") : valueText[d]()}`);

  return (
    <form method="get" action={action} className="panel mb-3 px-3 py-2" aria-label="Dashboard filters" data-global-filters>
      <div className="flex flex-wrap items-end gap-2">
        {shows("dateRange") && (
          <>
            <FilterSelect name="period" labelText="Period" value={global.period} options={GLOBAL_PERIODS.map((p) => [p, PERIOD_LABELS[p]])} />
            <div>
              <label className="label" htmlFor="f-from">
                From
              </label>
              <input id="f-from" name="from" type="date" defaultValue={global.from ?? ""} className="input" />
            </div>
            <div>
              <label className="label" htmlFor="f-to">
                To
              </label>
              <input id="f-to" name="to" type="date" defaultValue={global.to ?? ""} className="input" />
            </div>
          </>
        )}
        {shows("businessUnitId") && <FilterSelect name="businessUnitId" labelText="Business unit" value={global.businessUnitId} options={options.businessUnits.map((b) => [b.id, b.name])} />}
        {shows("legalEntityId") && <FilterSelect name="legalEntityId" labelText="Legal entity" value={global.legalEntityId} options={options.legalEntities.map((b) => [b.id, b.name])} />}
        {shows("regionId") && <FilterSelect name="regionId" labelText="Geography" value={global.regionId} options={options.regions.map((b) => [b.id, b.name])} />}
        {shows("riskCategoryId") && options.riskCategories && (
          <FilterSelect name="riskCategoryId" labelText="Risk category" value={global.riskCategoryId} options={options.riskCategories.map((b) => [b.id, b.name])} />
        )}
        {shows("severity") && <FilterSelect name="severity" labelText="Severity (residual)" value={global.severity} options={SEVERITY_FILTERS.map((s) => [s, label(s)])} />}
        {shows("ownerId") && <FilterSelect name="ownerId" labelText="Owner" value={global.ownerId} options={options.owners.map((b) => [b.id, b.name])} />}
        {shows("vendorTier") && (
          <FilterSelect name="vendorTier" labelText="Vendor tier" value={global.vendorTier} options={Object.values(VendorTier).map((t) => [t, label(t)])} />
        )}
        <button type="submit" className="btn btn-primary">
          Apply filters
        </button>
        {active.length > 0 && (
          <Link className="btn" href={action}>
            Clear
          </Link>
        )}
      </div>
      {shows("dateRange") && <p className="mt-1 text-[11px] text-muted">Dates you enter take precedence over the period.</p>}
      <div className="mt-1 text-xs" aria-live="polite">
        {active.length === 0 ? (
          <span className="text-muted">No filters: every figure covers everything you are allowed to see.</span>
        ) : (
          <span data-filters-selected>
            <span className="font-semibold">Filtered by </span>
            {selected.join(" · ")}. Figures that cannot use a filter say so.
          </span>
        )}
        {notApplied.length > 0 && (
          <ul className="mt-1 space-y-0.5 text-moderate" data-filters-not-applied>
            {notApplied
              .filter((n, i, all) => all.findIndex((m) => m.dimension === n.dimension) === i)
              .map((n) => (
                <li key={n.dimension}>
                  <span className="font-semibold">{DIMENSION_LABELS[n.dimension]} not applied</span> on this page: {n.reason}
                </li>
              ))}
          </ul>
        )}
      </div>
    </form>
  );
}
