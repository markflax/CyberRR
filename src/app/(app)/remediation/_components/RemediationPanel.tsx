import Link from "next/link";
import { AddRemediationForm, RemediationProgress } from "@/components/RemediationForms";
import { Badge, EmptyState, Panel } from "@/components/ui";
import { ESTIMATE_NOTE, REMEDIATION_STATUS_LABEL } from "@/lib/findings";
import type { NamedOption } from "@/lib/inventory";
import { fmtDate, RATING_CLASS } from "@/lib/format";
import { allowedRemediationActions, isRemediationOverdue, slippageDays } from "@/server/domains/remediation/rules";
import type { listRemediationFor } from "@/server/domains/remediation/service";
import { todayUtc } from "@/server/validation";

type Rows = Awaited<ReturnType<typeof listRemediationFor>>;

export function RemediationStatusBadge({ status }: { status: string }) {
  const tone = status === "VALIDATED" ? RATING_CLASS.LOW : status === "COMPLETED_SELF_REPORTED" ? RATING_CLASS.MODERATE : "border-line bg-surface-2 text-fg";
  return <Badge className={tone}>{REMEDIATION_STATUS_LABEL[status] ?? status}</Badge>;
}

export function DueDate({ status, original, current }: { status: string; original: Date; current: Date }) {
  const slipped = slippageDays(original, current);
  const overdue = isRemediationOverdue(status as Parameters<typeof isRemediationOverdue>[0], current, todayUtc());
  return (
    <span className="whitespace-nowrap">
      {fmtDate(current)}
      {overdue && <span className="ml-1 font-medium text-critical">overdue</span>}
      {slipped !== 0 && (
        <span className="block text-xs text-muted">
          Originally {fmtDate(original)} ({slipped > 0 ? `${slipped} days later` : `${-slipped} days earlier`})
        </span>
      )}
    </span>
  );
}

/** The remediation actions of a finding or an exception, with the progress actions each person may take. */
export function RemediationPanel({ title, rows, parent, people, canAdd, emptyText }: { title: string; rows: Rows; parent: { findingId: string } | { exceptionId: string }; people: NamedOption[]; canAdd: boolean; emptyText: string }) {
  return (
    <Panel title={title} actions={`${rows.length} action${rows.length === 1 ? "" : "s"}`}>
      {rows.length === 0 ? (
        <EmptyState title="No remediation actions">{emptyText}</EmptyState>
      ) : (
        <table className="w-full border-collapse">
          <thead>
            <tr>
              {["Action", "Owner", "Status", "Due", "Estimated cost", "Progress"].map((h) => (
                <th key={h} scope="col" className="th">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((a) => (
              <tr key={a.id}>
                <td className="td min-w-56">
                  <Link className="link font-mono text-xs" href={`/remediation/${a.actionNumber}`}>
                    {a.actionNumber}
                  </Link>
                  <p>{a.title}</p>
                  {a.dependsOn.length > 0 && <p className="text-xs text-muted">Depends on {a.dependsOn.map((d) => d.dependsOn.actionNumber).join(", ")}</p>}
                </td>
                <td className="td whitespace-nowrap">{a.owner.name}</td>
                <td className="td">
                  <RemediationStatusBadge status={a.status} />
                </td>
                <td className="td">
                  <DueDate status={a.status} original={a.originalDueDate} current={a.currentDueDate} />
                </td>
                <td className="td whitespace-nowrap tabular-nums">{a.estimatedCost === null ? <span className="text-muted">Not estimated</span> : `${a.estimatedCost.toFixed(2)} (estimate)`}</td>
                <td className="td">
                  <RemediationProgress actionId={a.id} actionNumber={a.actionNumber} rowVersion={a.rowVersion} allowed={allowedRemediationActions(a.facts)} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="px-3 py-2 text-xs text-muted">Completion is reported by the owner and validated by someone else. {ESTIMATE_NOTE}</p>
      {canAdd && (
        <div className="px-3 pb-3">
          <AddRemediationForm parent={parent} people={people} />
        </div>
      )}
    </Panel>
  );
}
