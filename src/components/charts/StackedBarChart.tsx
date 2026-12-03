import Link from "next/link";
import { scale, shorten, stack, valueAxis } from "@/lib/charts";
import { ChartFrame, ChartLink, EmptyChart, type ChartDatum } from "./ChartFrame";

export type PatternKind = "solid" | "diagonal" | "cross" | "dots" | "hollow";

export interface Series {
  key: string;
  label: string;
  /** Tailwind fill class of the series colour. */
  fill: string;
  /** Tailwind stroke class used for the hollow pattern's outline. */
  stroke: string;
  /** A second cue besides colour, so series can be told apart in greyscale and by colour-blind readers. */
  pattern: PatternKind;
}

export interface StackedDatum {
  label: string;
  total: number;
  segments: Record<string, ChartDatum>;
}

const WIDTH = 640;
const LABEL = 180;
const END = 44;
const ROW = 28;
const AXIS = 18;

function Pattern({ id, series }: { id: string; series: Series }) {
  const s = 6;
  return (
    <pattern id={id} width={s} height={s} patternUnits="userSpaceOnUse">
      <rect width={s} height={s} className={series.pattern === "hollow" ? "fill-surface" : series.fill} />
      {series.pattern === "diagonal" && <path d={`M0,${s} L${s},0`} className="stroke-surface" strokeWidth={1.5} />}
      {series.pattern === "cross" && <path d={`M0,${s} L${s},0 M0,0 L${s},${s}`} className="stroke-surface" strokeWidth={1.2} />}
      {series.pattern === "dots" && <circle cx={s / 2} cy={s / 2} r={1.2} className="fill-surface" />}
      {series.pattern === "hollow" && <path d={`M0,${s / 2} L${s},${s / 2}`} className={series.stroke} strokeWidth={1} />}
    </pattern>
  );
}

/** A legend swatch drawn with the series' own pattern. */
function Swatch({ id, series }: { id: string; series: Series }) {
  return (
    <svg width={14} height={14} aria-hidden className="inline-block align-middle">
      <defs>
        <Pattern id={`${id}-legend`} series={series} />
      </defs>
      <rect width={14} height={14} rx={2} fill={`url(#${id}-legend)`} className={series.stroke} strokeWidth={1} />
    </svg>
  );
}

/** Horizontal stacked bars: one row per category, one segment per series, each with a pattern, a legend and a link. */
export function StackedBarChart({
  id,
  title,
  description,
  noun,
  labelHeader,
  series,
  data,
  notes,
  empty,
}: {
  id: string;
  title: string;
  description: string;
  noun: string;
  labelHeader: string;
  series: Series[];
  data: StackedDatum[];
  notes?: string[];
  empty: string;
}) {
  const plot = WIDTH - LABEL - END;
  const axis = valueAxis(Math.max(0, ...data.map((d) => d.total)));
  const height = data.length * ROW;
  const patternId = (key: string) => `${id}-p-${key}`;
  const table = data.length > 0 && (
    <table className="w-full border-collapse">
      <caption className="sr-only">{title}</caption>
      <thead>
        <tr>
          <th scope="col" className="th">
            {labelHeader}
          </th>
          {series.map((s) => (
            <th key={s.key} scope="col" className="th text-right">
              {s.label}
            </th>
          ))}
          <th scope="col" className="th text-right">
            Total
          </th>
        </tr>
      </thead>
      <tbody>
        {data.map((d) => (
          <tr key={d.label}>
            <th scope="row" className="td text-left font-normal">
              {d.label}
            </th>
            {series.map((s) => {
              const seg = d.segments[s.key];
              return (
                <td key={s.key} className="td text-right tabular-nums">
                  {seg?.href && seg.value > 0 ? (
                    <Link className="link" href={seg.href}>
                      {seg.value}
                    </Link>
                  ) : (
                    (seg?.value ?? 0)
                  )}
                </td>
              );
            })}
            <td className="td text-right font-semibold tabular-nums">{d.total}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );

  return (
    <ChartFrame id={id} title={title} description={description} notes={notes} table={table}>
      {data.length === 0 ? (
        <EmptyChart text={empty} />
      ) : (
        <>
          <ul className="mb-2 flex flex-wrap gap-x-3 gap-y-1 text-[11px]" aria-label="Legend">
            {series.map((s) => (
              <li key={s.key} className="flex items-center gap-1">
                <Swatch id={patternId(s.key)} series={s} />
                {s.label}
              </li>
            ))}
          </ul>
          <svg viewBox={`0 0 ${WIDTH} ${height + AXIS}`} className="h-auto w-full" role="group" aria-label={`${title}, stacked bar chart`}>
            <defs>
              {series.map((s) => (
                <Pattern key={s.key} id={patternId(s.key)} series={s} />
              ))}
            </defs>
            {axis.ticks.map((t) => {
              const x = LABEL + scale(t, axis.max, plot);
              return (
                <g key={t} aria-hidden>
                  <line x1={x} x2={x} y1={0} y2={height} className="stroke-line" />
                  <text x={x} y={height + 13} textAnchor="middle" className="fill-muted text-[10px]">
                    {t}
                  </text>
                </g>
              );
            })}
            {data.map((d, i) => {
              const y = i * ROW + 4;
              const h = ROW - 8;
              const segments = stack(
                series.map((s) => d.segments[s.key]?.value ?? 0),
                axis.max,
                plot,
              );
              const end = LABEL + scale(d.total, axis.max, plot);
              return (
                <g key={d.label}>
                  <text x={LABEL - 6} y={y + h / 2} textAnchor="end" dominantBaseline="middle" className="fill-fg text-[11px]" aria-hidden>
                    {shorten(d.label, 28)}
                  </text>
                  {series.map((s, j) => {
                    const seg = d.segments[s.key];
                    const geo = segments[j];
                    if (!seg || !geo || seg.value === 0) return null;
                    return (
                      <ChartLink key={s.key} datum={{ ...seg, label: `${d.label}, ${s.label}` }} noun={noun}>
                        <rect x={LABEL + geo.start} y={y} width={geo.length} height={h} fill={`url(#${patternId(s.key)})`} className={s.stroke} strokeWidth={0.75} />
                        {geo.length >= 22 && (
                          <>
                            <rect x={LABEL + geo.start + geo.length / 2 - 9} y={y + h / 2 - 6} width={18} height={12} rx={2} className="fill-surface" />
                            <text x={LABEL + geo.start + geo.length / 2} y={y + h / 2} textAnchor="middle" dominantBaseline="middle" className="fill-fg text-[10px] font-semibold tabular-nums">
                              {seg.value}
                            </text>
                          </>
                        )}
                      </ChartLink>
                    );
                  })}
                  <text x={end + 4} y={y + h / 2} dominantBaseline="middle" className="fill-fg text-[11px] font-semibold tabular-nums" aria-hidden>
                    {d.total}
                  </text>
                </g>
              );
            })}
          </svg>
        </>
      )}
    </ChartFrame>
  );
}
