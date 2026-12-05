import clsx from "clsx";
import { Info } from "lucide-react";
import Link from "next/link";
import type { EvaluatedMetric } from "@/server/platform/metrics/domain";
import { DIMENSION_LABELS } from "@/server/platform/metrics/global-filters";
import type { MetricTone } from "@/server/platform/metrics/types";

const TONE: Record<MetricTone, string> = {
  neutral: "text-fg",
  critical: "text-critical",
  high: "text-high",
  warning: "text-moderate",
  good: "text-low",
};

const KIND: Record<EvaluatedMetric["kind"], string> = { actual: "Actual value", estimate: "Estimate", target: "Target", unavailable: "Unavailable" };

function headline(m: EvaluatedMetric): { text: string; emphasis: boolean } {
  if (m.measure === "count") return { text: String(m.value), emphasis: m.value > 0 };
  if (m.value === null) return { text: "—", emphasis: false };
  if (m.measure === "ratio") return { text: `${Math.round(m.value * 100)}%`, emphasis: true };
  return { text: `${m.value.toFixed(1)} ${m.unit}`, emphasis: true };
}

/**
 * One registered metric (ADR-029): the value, a link to exactly the records behind it, numerator
 * and denominator for a ratio, the population of an average, every global filter it could not
 * apply, and its definition, calculation, source, period and version.
 */
function MetricDetails({ m, noun, updated, version }: { m: EvaluatedMetric; noun: string; updated: string; version: string }) {
  return (
    <dl className="space-y-1 pb-1 text-[11px] text-muted">
      <div>
        <dt className="inline font-semibold">Definition: </dt>
        <dd className="inline">{m.definition}</dd>
      </div>
      <div>
        <dt className="inline font-semibold">Calculation: </dt>
        <dd className="inline">{m.calculation}</dd>
      </div>
      <div>
        <dt className="inline font-semibold">Source: </dt>
        <dd className="inline">{m.source}</dd>
      </div>
      <div>
        <dt className="inline font-semibold">Period: </dt>
        <dd className="inline">{m.period}</dd>
      </div>
      {m.applied.length > 0 && (
        <div>
          <dt className="inline font-semibold">Filters applied: </dt>
          <dd className="inline">{m.applied.map((d) => DIMENSION_LABELS[d]).join(", ")}</dd>
        </div>
      )}
      <div>
        <dt className="inline font-semibold">Type: </dt>
        <dd className="inline">
          {KIND[m.kind]} · {noun} · updated {updated} · definitions {version}
        </dd>
      </div>
    </dl>
  );
}

export function MetricTile({
  metric: m,
  noun,
  updated,
  version,
  compact = false,
}: {
  metric: EvaluatedMetric;
  noun: string;
  updated: string;
  version: string;
  /** Smaller headline tiles; calculation help opens in a popover. */
  compact?: boolean;
}) {
  const head = headline(m);
  const main = m.measure === "ratio" ? m.numerator.href : m.href;
  return (
    <div className="panel flex flex-col" data-metric-tile={m.key}>
      <Link href={main} className="block flex-1 px-3 pt-2 hover:bg-surface-2" data-metric={m.key}>
        <div
          className={clsx(
            "font-semibold tabular-nums leading-tight",
            compact ? "text-xl" : "text-2xl",
            head.emphasis ? TONE[m.tone] : "text-fg",
          )}
          data-metric-value
        >
          {head.text}
        </div>
        <div className={clsx("pb-1 text-muted", compact ? "text-[11px]" : "text-xs")}>{m.label}</div>
      </Link>
      {m.measure === "ratio" && (
        <p className="px-3 pb-1 text-[11px] text-muted">
          <Link className="link" href={m.numerator.href} data-metric-part="numerator" data-count={m.numerator.value}>
            {m.numerator.value} {m.numerator.label}
          </Link>{" "}
          of{" "}
          <Link className="link" href={m.denominator.href} data-metric-part="denominator" data-count={m.denominator.value}>
            {m.denominator.value} {m.denominator.label}
          </Link>
          {m.value === null && <span className="block">No records to rate yet; a rate of nothing is not 0%.</span>}
        </p>
      )}
      {m.measure === "average" && (
        <p className="px-3 pb-1 text-[11px] text-muted">
          Over{" "}
          <Link className="link" href={m.population.href} data-metric-part="population" data-count={m.population.value}>
            {m.population.value} {m.population.label}
          </Link>
          {m.value === null && <span className="block">No records to average yet; not zero.</span>}
        </p>
      )}
      {m.notApplied.length > 0 && (
        <ul className="px-3 pb-1 text-[11px] text-moderate" data-metric-not-applied>
          {m.notApplied.map((n) => (
            <li key={n.dimension} title={n.reason}>
              {DIMENSION_LABELS[n.dimension]} not applied: {n.reason}
            </li>
          ))}
        </ul>
      )}
      {compact ? (
        <div className="relative border-t border-line px-2 py-1">
          <details className="group text-[11px] text-muted">
            <summary className="flex cursor-pointer list-none items-center gap-1 select-none [&::-webkit-details-marker]:hidden">
              <Info size={12} aria-hidden />
              <span className="sr-only">How {m.label} is calculated</span>
            </summary>
            <div className="absolute bottom-full left-0 z-20 mb-1 hidden max-w-xs rounded border border-line bg-surface p-2 shadow-md group-open:block">
              <MetricDetails m={m} noun={noun} updated={updated} version={version} />
            </div>
          </details>
        </div>
      ) : (
        <details className="border-t border-line px-3 py-1 text-[11px] text-muted">
          <summary className="cursor-pointer select-none">How this is calculated</summary>
          <MetricDetails m={m} noun={noun} updated={updated} version={version} />
        </details>
      )}
    </div>
  );
}
