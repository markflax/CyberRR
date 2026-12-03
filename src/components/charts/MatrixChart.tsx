import Link from "next/link";
import { label, type RatingKey } from "@/lib/format";
import { ChartFrame, ChartLink, type ChartDatum } from "./ChartFrame";

interface Level {
  value: number;
  label: string;
}

const CELL_FILL: Record<RatingKey, string> = { LOW: "fill-low-bg", MODERATE: "fill-moderate-bg", HIGH: "fill-high-bg", CRITICAL: "fill-critical-bg" };
const MARKER_FILL: Record<RatingKey, string> = { LOW: "fill-low", MODERATE: "fill-moderate", HIGH: "fill-high", CRITICAL: "fill-critical" };

const LABEL = 96;
const HEAD = 30;
const CELL_W = 96;
const CELL_H = 46;

/**
 * Likelihood × impact matrix with a marker per occupied cell, sized by count and labelled with it.
 * Each cell carries its rating band's initial, so colour is not the only cue.
 */
export function MatrixChart({
  id,
  title,
  description,
  noun,
  cells,
  likelihoodLevels,
  impactLevels,
  ratingFor,
  notes,
}: {
  id: string;
  title: string;
  description: string;
  noun: string;
  cells: Record<number, Record<number, ChartDatum>>;
  likelihoodLevels: Level[];
  impactLevels: Level[];
  ratingFor: (likelihood: number, impact: number) => RatingKey;
  notes?: string[];
}) {
  const rows = [...likelihoodLevels].sort((a, b) => b.value - a.value);
  const max = Math.max(1, ...Object.values(cells).flatMap((r) => Object.values(r).map((c) => c.value)));
  const width = LABEL + impactLevels.length * CELL_W;
  const height = HEAD + rows.length * CELL_H + 18;
  const table = (
    <table className="w-full border-collapse">
      <caption className="sr-only">{title}: count by likelihood (rows) and impact (columns).</caption>
      <thead>
        <tr>
          <td />
          {impactLevels.map((i) => (
            <th key={i.value} scope="col" className="th text-right">
              Impact {i.value} {i.label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((l) => (
          <tr key={l.value}>
            <th scope="row" className="td text-left font-normal">
              Likelihood {l.value} {l.label}
            </th>
            {impactLevels.map((i) => {
              const c = cells[l.value]?.[i.value];
              return (
                <td key={i.value} className="td text-right tabular-nums">
                  {c?.href && c.value > 0 ? (
                    <Link className="link" href={c.href}>
                      {c.value}
                    </Link>
                  ) : (
                    (c?.value ?? 0)
                  )}
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
  return (
    <ChartFrame id={id} title={title} description={description} notes={notes} table={table}>
      <svg viewBox={`0 0 ${width} ${height}`} className="h-auto w-full" role="group" aria-label={`${title}, likelihood by impact matrix`}>
        {impactLevels.map((i, c) => (
          <text key={i.value} x={LABEL + c * CELL_W + CELL_W / 2} y={HEAD - 10} textAnchor="middle" className="fill-muted text-[10px]" aria-hidden>
            {i.value} {i.label}
          </text>
        ))}
        {rows.map((l, r) => (
          <g key={l.value}>
            <text x={LABEL - 6} y={HEAD + r * CELL_H + CELL_H / 2} textAnchor="end" dominantBaseline="middle" className="fill-muted text-[10px]" aria-hidden>
              {l.value} {l.label}
            </text>
            {impactLevels.map((i, c) => {
              const rating = ratingFor(l.value, i.value);
              const x = LABEL + c * CELL_W;
              const y = HEAD + r * CELL_H;
              const datum = cells[l.value]?.[i.value] ?? { label: "", value: 0 };
              const radius = datum.value > 0 ? 7 + 11 * Math.sqrt(datum.value / max) : 0;
              return (
                <g key={i.value}>
                  <rect x={x + 1} y={y + 1} width={CELL_W - 2} height={CELL_H - 2} rx={3} className={`${CELL_FILL[rating]} stroke-line`} />
                  <text x={x + 6} y={y + 12} className="fill-muted text-[9px]" aria-hidden>
                    {rating.charAt(0)}
                  </text>
                  {datum.value > 0 && (
                    <ChartLink datum={{ ...datum, label: `Likelihood ${l.label}, impact ${i.label}, rated ${label(rating)}` }} noun={noun}>
                      <circle cx={x + CELL_W / 2} cy={y + CELL_H / 2} r={radius} className={`${MARKER_FILL[rating]} stroke-surface`} strokeWidth={1.5} />
                      <text x={x + CELL_W / 2} y={y + CELL_H / 2} textAnchor="middle" dominantBaseline="central" className="fill-surface text-[11px] font-semibold tabular-nums">
                        {datum.value}
                      </text>
                    </ChartLink>
                  )}
                </g>
              );
            })}
          </g>
        ))}
        <text x={LABEL} y={height - 4} className="fill-muted text-[10px]" aria-hidden>
          Likelihood ↑ · Impact → · L Low, M Moderate, H High, C Critical
        </text>
      </svg>
    </ChartFrame>
  );
}
