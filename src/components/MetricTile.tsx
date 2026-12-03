import clsx from "clsx";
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
export function MetricTile({ metric: m, noun, updated, version }: { metric: EvaluatedMetric; noun: string; updated: string; version: string }) {
  const head = headline(m);
  const main = m.measure === "ratio" ? m.numerator.href : m.href;
  return (
    <div className="panel flex flex-col" data-metric-tile={m.key}>
      <Link href={main} className="block flex-1 px-3 pt-2 hover:bg-surface-2" data-metric={m.key}>
        <div className={clsx("text-2xl font-semibold tabular-nums leading-tight", head.emphasis ? TONE[m.tone] : "text-fg")} data-metric-value>
          {head.text}
        </div>
        <div className="pb-1 text-xs text-muted">{m.label}</div>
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
      <details className="border-t border-line px-3 py-1 text-[11px] text-muted">
        <summary className="cursor-pointer select-none">How this is calculated</summary>
        <dl className="mt-1 space-y-1 pb-1">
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
      </details>
    </div>
  );
}
