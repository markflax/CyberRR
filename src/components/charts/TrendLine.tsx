import { labelEvery, scale, valueAxis } from "@/lib/charts";
import { ChartFrame, ChartLink, DataTable, EmptyChart, type ChartDatum } from "./ChartFrame";

const WIDTH = 640;
const HEIGHT = 200;
const LEFT = 36;
const RIGHT = 16;
const TOP = 18;
const BOTTOM = 26;

/** A line over ordered periods. Every point carries its value as text and links to its records. */
export function TrendLine({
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
  const plotW = WIDTH - LEFT - RIGHT;
  const plotH = HEIGHT - TOP - BOTTOM;
  const axis = valueAxis(Math.max(0, ...data.map((d) => d.value)));
  const x = (i: number) => LEFT + (data.length === 1 ? plotW / 2 : (i * plotW) / (data.length - 1));
  const y = (v: number) => TOP + plotH - scale(v, axis.max, plotH);
  const every = labelEvery(data.length, plotW, 60);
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
        <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} className="h-auto w-full" role="group" aria-label={`${title}, line chart`}>
          {axis.ticks.map((t) => (
            <g key={t} aria-hidden>
              <line x1={LEFT} x2={WIDTH - RIGHT} y1={y(t)} y2={y(t)} className="stroke-line" />
              <text x={LEFT - 6} y={y(t)} textAnchor="end" dominantBaseline="middle" className="fill-muted text-[10px]">
                {t}
              </text>
            </g>
          ))}
          <polyline points={data.map((d, i) => `${x(i)},${y(d.value)}`).join(" ")} className="fill-none stroke-accent" strokeWidth={2} aria-hidden />
          {data.map((d, i) => (
            <g key={d.label}>
              {(i % every === 0 || i === data.length - 1) && (
                <text x={x(i)} y={HEIGHT - 8} textAnchor="middle" className="fill-muted text-[10px]" aria-hidden>
                  {d.label}
                </text>
              )}
              <ChartLink datum={d} noun={noun}>
                <circle cx={x(i)} cy={y(d.value)} r={4.5} className="fill-accent stroke-surface" strokeWidth={1.5} />
                <text x={x(i)} y={y(d.value) - 9} textAnchor="middle" className="fill-fg text-[10px] font-semibold tabular-nums">
                  {d.value}
                </text>
              </ChartLink>
            </g>
          ))}
        </svg>
      )}
    </ChartFrame>
  );
}
