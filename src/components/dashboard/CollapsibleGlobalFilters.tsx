"use client";

import clsx from "clsx";
import { ChevronDown } from "lucide-react";
import { useState } from "react";
import { GlobalFilterBar, type GlobalFilterOptions } from "@/components/GlobalFilterBar";
import type { DateRange, GlobalDimension, GlobalFilters, NotApplied } from "@/server/platform/metrics/global-filters";

/**
 * Dashboard filters behind a toggle. Opens when filters are active, when the page reports invalid
 * filters, or when the person expands it.
 */
export function CollapsibleGlobalFilters({
  action,
  global,
  dimensions,
  options,
  range,
  notApplied,
  filterError,
}: {
  action: string;
  global: GlobalFilters;
  dimensions: readonly GlobalDimension[];
  options: GlobalFilterOptions;
  range: DateRange | null;
  notApplied: NotApplied[];
  filterError: string | null;
}) {
  const hasActive =
    global.businessUnitId != null ||
    global.legalEntityId != null ||
    global.regionId != null ||
    global.riskCategoryId != null ||
    global.severity != null ||
    global.ownerId != null ||
    global.vendorTier != null ||
    global.period != null ||
    global.from != null ||
    global.to != null;
  const [open, setOpen] = useState(hasActive || !!filterError);
  const showFilters = open || hasActive || !!filterError;

  const chips: string[] = [];
  if (global.businessUnitId) chips.push("Business unit");
  if (global.legalEntityId) chips.push("Legal entity");
  if (global.regionId) chips.push("Geography");
  if (global.riskCategoryId) chips.push("Risk category");
  if (global.severity) chips.push("Severity");
  if (global.ownerId) chips.push("Owner");
  if (global.period || global.from || global.to) chips.push("Date range");

  return (
    <div className="mb-3">
      <button
        type="button"
        className="btn mb-2 h-8 gap-1"
        aria-expanded={showFilters}
        aria-controls="dashboard-filters"
        onClick={() => setOpen(!open)}
      >
        Filters
        {chips.length > 0 && (
          <span className="text-[11px] font-normal text-muted">
            ({chips.length} active)
          </span>
        )}
        <ChevronDown size={14} className={clsx("transition-transform", showFilters && "rotate-180")} aria-hidden />
      </button>
      {!showFilters && chips.length > 0 && (
        <ul className="mb-2 flex flex-wrap gap-1 text-[11px] text-muted" aria-label="Active filters">
          {chips.map((c) => (
            <li key={c} className="rounded border border-line bg-surface-2 px-2 py-0.5">
              {c}
            </li>
          ))}
        </ul>
      )}
      {showFilters && (
        <div id="dashboard-filters">
          <GlobalFilterBar action={action} global={global} dimensions={dimensions} options={options} range={range} notApplied={notApplied} />
        </div>
      )}
    </div>
  );
}