import type { Metadata } from "next";
import Link from "next/link";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { Alert, PageHeader, Panel, RatingBadge } from "@/components/ui";
import { fmtDateTime, label, type RatingKey } from "@/lib/format";
import { getContext } from "@/server/auth/session";
import { AppError } from "@/server/errors";
import type { FieldChange } from "@/server/domains/snapshot/rules";
import { comparePositionsOf } from "@/server/domains/snapshot/service";

export const metadata: Metadata = { title: "Compare positions" };

const FIELD_LABEL: Record<FieldChange["field"], string> = {
  title: "Title",
  categoryName: "Category",
  lifecycleStatus: "Lifecycle",
  residualScore: "Residual score",
  residualRating: "Residual rating",
  appetiteStatus: "Appetite status",
  treatmentStrategy: "Treatment strategy",
};

function show(field: FieldChange["field"], value: string | number | null): string {
  if (value === null) return field === "residualScore" || field === "residualRating" ? "Unassessed" : "None";
  if (field === "title" || field === "categoryName" || field === "residualScore") return String(value);
  return label(String(value));
}

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

export default async function ComparePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const query = await searchParams;
  const ctx = await getContext();
  let result;
  try {
    result = await comparePositionsOf(ctx, { from: first(query.from), to: first(query.to) });
  } catch (error) {
    if (error instanceof AppError) {
      return (
        <>
          <Breadcrumbs items={[{ label: "Position Snapshots", href: "/snapshots" }, { label: "Compare" }]} />
          <Alert tone="error">
            <p>{error.message}</p>
            {error.issues.length > 0 && (
              <ul className="mt-1 list-disc pl-5">
                {error.issues.map((i, n) => (
                  <li key={`${i.message}-${n}`}>{i.message}</li>
                ))}
              </ul>
            )}
          </Alert>
          <p className="mt-2">
            <Link href="/snapshots" className="text-accent">
              Back to position snapshots
            </Link>
          </p>
        </>
      );
    }
    throw error;
  }
  const { from, to, comparison: c } = result;
  const m = c.ratingMovement;

  return (
    <>
      <Breadcrumbs items={[{ label: "Position Snapshots", href: "/snapshots" }, { label: "Compare" }]} />
      <PageHeader
        title="Compare positions"
        description={`${from.label} (${fmtDateTime(from.capturedAt)}) to ${to.label} (${fmtDateTime(to.capturedAt)}).${to.id === null ? " The current register is read now and is not recorded." : ""}`}
      />
      {c.metricsNote && (
        <div className="mb-3">
          <Alert tone="warning">{c.metricsNote}</Alert>
        </div>
      )}

      <Panel title="Dashboard figures" className="mb-3">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse" aria-label="Dashboard figures compared">
            <thead>
              <tr>
                {["Figure", from.label, to.label, "Change"].map((h) => (
                  <th key={h} scope="col" className="th">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {c.metrics.map((row) => (
                <tr key={row.key} data-metric={row.key}>
                  <td className="td">{row.label}</td>
                  <td className="td tabular-nums">{row.from ?? "Not captured"}</td>
                  <td className="td tabular-nums">{row.to ?? "Not captured"}</td>
                  <td className="td tabular-nums" data-metric-delta>
                    {row.delta === null ? "—" : row.delta > 0 ? `+${row.delta}` : String(row.delta)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>

      <Panel title="Residual rating movement for risks in both positions" className="mb-3">
        <ul className="grid gap-px bg-line md:grid-cols-5">
          {(
            [
              ["Worsened", m.worsened],
              ["Improved", m.improved],
              ["Unchanged", m.unchanged],
              ["Newly assessed", m.newlyAssessed],
              ["No longer assessed", m.noLongerAssessed],
            ] as const
          ).map(([name, count]) => (
            <li key={name} className="bg-surface px-3 py-2">
              <div className="text-xl font-semibold tabular-nums">{count}</div>
              <div className="text-xs text-muted">{name}</div>
            </li>
          ))}
        </ul>
        <p className="px-3 py-2 text-xs text-muted">
          A risk that was not assessed and now has a rating is shown as newly assessed, not as a change in exposure. A risk that is no longer assessed is not counted as low.
        </p>
      </Panel>

      <div className="grid gap-3 md:grid-cols-2">
        <Panel title={`Added to the register (${c.added.length})`}>
          {c.added.length === 0 ? (
            <p className="px-3 py-2 text-muted">None.</p>
          ) : (
            <ul className="divide-y divide-line">
              {c.added.map((r) => (
                <li key={r.riskNumber} className="px-3 py-1.5">
                  <span className="font-mono text-xs">{r.riskNumber}</span> {r.title} <RatingBadge rating={r.residualRating as RatingKey | null} score={r.residualScore} />
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel title={`No longer in the register (${c.removed.length})`}>
          {c.removed.length === 0 ? (
            <p className="px-3 py-2 text-muted">None.</p>
          ) : (
            <ul className="divide-y divide-line">
              {c.removed.map((r) => (
                <li key={r.riskNumber} className="px-3 py-1.5">
                  <span className="font-mono text-xs">{r.riskNumber}</span> {r.title} <RatingBadge rating={r.residualRating as RatingKey | null} score={r.residualScore} />
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      <div className="mt-3">
        <Panel title={`Changed risks (${c.changed.length}); ${c.unchangedCount} unchanged`}>
          {c.changed.length === 0 ? (
            <p className="px-3 py-2 text-muted">No risk present in both positions changed in any compared field.</p>
          ) : (
            <ul className="divide-y divide-line">
              {c.changed.map((r) => (
                <li key={r.riskNumber} className="px-3 py-1.5" data-changed-risk={r.riskNumber}>
                  <span className="font-mono text-xs">{r.riskNumber}</span> {r.title}
                  <ul className="mt-0.5 text-xs text-muted">
                    {r.changes.map((ch) => (
                      <li key={ch.field}>
                        {FIELD_LABEL[ch.field]}: {show(ch.field, ch.from)} to {show(ch.field, ch.to)}
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </>
  );
}
