import { bands, scale, valueAxis } from "@/lib/charts";
import { ChartFrame, ChartLink, DataTable, EmptyChart, type ChartDatum } from "./ChartFrame";

const WIDTH = 640;
const HEIGHT = 190;
const LEFT = 36;
const RIGHT = 8;
const TOP = 18;
const BOTTOM = 24;

/** Columns over ordered age bands, youngest first. Every column carries its value and links to its records. */
export function AgingBuckets({
  id,
  title,
  description,
  noun,
  data,
  notes,
  empty,
}: {
  id: string;
  title: string;
  description: string;
  noun: string;
  data: ChartDatum[];
  notes?: string[];
  empty: string;
}) {
  const plotW = WIDTH - LEFT - RIGHT;
  const plotH = HEIGHT - TOP - BOTTOM;
  const total = data.reduce((n, d) => n + d.value, 0);
  const axis = valueAxis(Math.max(0, ...data.map((d) => d.value)));
  const cols = bands(data.length, plotW, 0.35);
  const y = (v: number) => TOP + plotH - scale(v, axis.max, plotH);
  return (
    <ChartFrame
      id={id}
      title={title}
      description={description}
      notes={notes}
      table={total > 0 && <DataTable caption={title} labelHeader="Age" valueHeader={noun} data={data} />}
    >
      {total === 0 ? (
        <EmptyChart text={empty} />
      ) : (
        <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} className="h-auto w-full" role="group" aria-label={`${title}, column chart by age`}>
          {axis.ticks.map((t) => (
            <g key={t} aria-hidden>
              <line x1={LEFT} x2={WIDTH - RIGHT} y1={y(t)} y2={y(t)} className="stroke-line" />
              <text x={LEFT - 6} y={y(t)} textAnchor="end" dominantBaseline="middle" className="fill-muted text-[10px]">
                {t}
              </text>
            </g>
          ))}
          {data.map((d, i) => {
            const x = LEFT + (cols.offsets[i] ?? 0);
            const top = d.value > 0 ? Math.min(y(d.value), TOP + plotH - 2) : TOP + plotH;
            return (
              <g key={d.label}>
                <text x={x + cols.size / 2} y={HEIGHT - 8} textAnchor="middle" className="fill-muted text-[10px]" aria-hidden>
                  {d.label}
                </text>
                <ChartLink datum={d} noun={noun}>
                  <rect x={x} y={top} width={cols.size} height={TOP + plotH - top} rx={2} className="fill-accent" />
                  <text x={x + cols.size / 2} y={top - 5} textAnchor="middle" className="fill-fg text-[11px] font-semibold tabular-nums">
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
