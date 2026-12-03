import { bands, scale, shorten, valueAxis } from "@/lib/charts";
import { ChartFrame, ChartLink, DataTable, EmptyChart, type ChartDatum } from "./ChartFrame";

const WIDTH = 640;
const LABEL = 180;
const END = 44;
const ROW = 26;
const AXIS = 18;

/** Horizontal bar chart for categories. Every bar carries its value as text and links to its records. */
export function BarChart({
  id,
  title,
  description,
  noun,
  labelHeader,
  data,
  notes,
  empty,
}: {
  id: string;
  title: string;
  description: string;
  noun: string;
  labelHeader: string;
  data: ChartDatum[];
  notes?: string[];
  empty: string;
}) {
  const plot = WIDTH - LABEL - END;
  const axis = valueAxis(Math.max(0, ...data.map((d) => d.value)));
  const height = data.length * ROW;
  const rows = bands(data.length, height, 0.3);
  return (
    <ChartFrame
      id={id}
      title={title}
      description={description}
      notes={notes}
      table={data.length > 0 && <DataTable caption={title} labelHeader={labelHeader} valueHeader={noun} data={data} />}
    >
      {data.length === 0 ? (
        <EmptyChart text={empty} />
      ) : (
        <svg viewBox={`0 0 ${WIDTH} ${height + AXIS}`} className="h-auto w-full" role="group" aria-label={`${title}, bar chart`}>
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
            const y = rows.offsets[i] ?? 0;
            const w = d.value > 0 ? Math.max(2, scale(d.value, axis.max, plot)) : 0;
            return (
              <g key={d.label}>
                <text x={LABEL - 6} y={y + rows.size / 2} textAnchor="end" dominantBaseline="middle" className="fill-fg text-[11px]" aria-hidden>
                  {shorten(d.label, 28)}
                </text>
                <ChartLink datum={d} noun={noun}>
                  <rect x={LABEL} y={y} width={w} height={rows.size} rx={2} className="fill-accent" />
                  <text x={LABEL + w + 4} y={y + rows.size / 2} dominantBaseline="middle" className="fill-fg text-[11px] font-semibold tabular-nums">
                    {d.value}
                  </text>
                </ChartLink>
              </g>
            );
          })}
        </svg>
      )}
    </ChartFrame>
  );
}
