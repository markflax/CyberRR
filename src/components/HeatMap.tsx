import clsx from "clsx";
import Link from "next/link";
import { RATING_CLASS, label, qs, type RatingKey } from "@/lib/format";

interface Level {
  value: number;
  label: string;
}

/**
 * Likelihood × impact heat map. Each cell shows the number of risks and links to the
 * register filtered to exactly those risks. Cells are coloured by the rating band of the
 * active methodology and also carry the band's initial, so colour is not the only cue.
 * A data table alternative is provided for assistive technology via row and column headers.
 */
export function HeatMap({
  stage,
  title,
  note,
  cells,
  assessed,
  likelihoodLevels,
  impactLevels,
  ratingFor,
  baseQuery = {},
}: {
  stage: "inherent" | "residual" | "target";
  title: string;
  note: string;
  cells: Record<number, Record<number, number>>;
  assessed: number;
  likelihoodLevels: Level[];
  impactLevels: Level[];
  ratingFor: (likelihood: number, impact: number) => RatingKey;
  /** Register filters every cell's link carries, such as the dashboard's global filters. */
  baseQuery?: Record<string, string | number | true>;
}) {
  const rows = [...likelihoodLevels].sort((a, b) => b.value - a.value);
  return (
    <section className="panel" aria-label={`${title} heat map`}>
      <div className="panel-title flex items-baseline justify-between">
        <span>{title}</span>
        <span className="normal-case tracking-normal">{assessed} assessed</span>
      </div>
      <div className="p-3">
        <table className="w-full table-fixed border-separate border-spacing-0.5">
          <caption className="sr-only">
            {title}: count of risks by likelihood (rows) and impact (columns). {note}
          </caption>
          <thead>
            <tr>
              <td className="w-20" />
              {impactLevels.map((i) => (
                <th key={i.value} scope="col" className="pb-0.5 text-center text-[10px] font-medium text-muted">
                  {i.value} {i.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((l) => (
              <tr key={l.value}>
                <th scope="row" className="pr-1 text-right text-[10px] font-medium text-muted">
                  {l.value} {l.label}
                </th>
                {impactLevels.map((i) => {
                  const count = cells[l.value]?.[i.value] ?? 0;
                  const rating = ratingFor(l.value, i.value);
                  const description = `${count} ${count === 1 ? "risk" : "risks"}, ${stage} likelihood ${l.label}, impact ${i.label}, rated ${label(rating)}`;
                  const cellClass = clsx("flex h-10 items-center justify-center rounded-sm border text-sm font-semibold", RATING_CLASS[rating]);
                  return (
                    <td key={i.value} className="p-0">
                      {count > 0 ? (
                        <Link href={`/risks${qs({ ...baseQuery, stage, likelihood: l.value, impact: i.value })}`} className={clsx(cellClass, "hover:ring-2 hover:ring-accent")} aria-label={description}>
                          {count}
                          <span className="ml-1 text-[9px] font-normal opacity-80" aria-hidden>
                            {rating.charAt(0)}
                          </span>
                        </Link>
                      ) : (
                        <span className={clsx(cellClass, "opacity-35")} aria-label={description}>
                          <span aria-hidden className="text-[9px] font-normal">
                            {rating.charAt(0)}
                          </span>
                        </span>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-2 text-[11px] text-muted">
          Likelihood ↑ · Impact → · L Low, M Moderate, H High, C Critical. {note}
        </p>
      </div>
    </section>
  );
}
