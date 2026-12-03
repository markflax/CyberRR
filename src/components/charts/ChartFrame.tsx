import Link from "next/link";

/** One value of a chart. `href` opens the register filtered to exactly the records counted. */
export interface ChartDatum {
  label: string;
  value: number;
  href?: string;
}

/**
 * The frame every chart of the kit shares (ADR-029): a title, what the chart counts, notes such as
 * global filters that do not apply, the chart, and the same figures as a table for screen readers
 * and for anyone who prefers numbers.
 */
export function ChartFrame({
  id,
  title,
  description,
  notes = [],
  table,
  children,
  className,
}: {
  id: string;
  title: string;
  description: string;
  notes?: string[];
  table?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={`panel ${className ?? ""}`} aria-labelledby={`${id}-title`} data-chart={id}>
      <h2 id={`${id}-title`} className="panel-title">
        {title}
      </h2>
      <div className="p-3">
        <p className="mb-2 text-xs text-muted">{description}</p>
        {children}
        {notes.map((n) => (
          <p key={n} className="mt-1 text-[11px] text-muted">
            {n}
          </p>
        ))}
        {table && (
          <details className="mt-2 text-xs">
            <summary className="cursor-pointer select-none text-muted">Show as a table</summary>
            <div className="mt-1 overflow-x-auto">{table}</div>
          </details>
        )}
      </div>
    </section>
  );
}

/** Two-column table fallback for a single series. */
export function DataTable({ caption, labelHeader, valueHeader, data }: { caption: string; labelHeader: string; valueHeader: string; data: ChartDatum[] }) {
  return (
    <table className="w-full border-collapse">
      <caption className="sr-only">{caption}</caption>
      <thead>
        <tr>
          <th scope="col" className="th">
            {labelHeader}
          </th>
          <th scope="col" className="th text-right">
            {valueHeader}
          </th>
        </tr>
      </thead>
      <tbody>
        {data.map((d) => (
          <tr key={d.label}>
            <th scope="row" className="td text-left font-normal">
              {d.label}
            </th>
            <td className="td text-right tabular-nums">{d.href && d.value > 0 ? <Link className="link" href={d.href}>{d.value}</Link> : d.value}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function EmptyChart({ text }: { text: string }) {
  return <p className="py-6 text-center text-sm text-muted">{text}</p>;
}

/** A link inside an SVG chart. Plain `<a>`: SVG anchors are not Next links, so navigation is a full page load. */
export function ChartLink({ datum, noun, children }: { datum: ChartDatum; noun: string; children: React.ReactNode }) {
  const text = `${datum.label}: ${datum.value} ${noun}`;
  if (!datum.href || datum.value === 0)
    return (
      <g aria-label={text} role="img">
        <title>{text}</title>
        {children}
      </g>
    );
  return (
    <a href={datum.href} aria-label={text} data-chart-point={datum.label} data-chart-value={datum.value} className="hover:opacity-80 focus:outline-none [&:focus>*]:stroke-fg">
      <title>{text}</title>
      {children}
    </a>
  );
}
