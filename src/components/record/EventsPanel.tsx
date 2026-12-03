import { ChangeSummary } from "@/components/ChangeSummary";
import { EmptyState, Panel } from "@/components/ui";
import { fmtDateTime } from "@/lib/format";

interface EventRow {
  id: string;
  occurredAt: Date;
  actorLabel: string;
  action: string;
  recordLabel: string | null;
  previousValues: unknown;
  newValues: unknown;
  rationale: string | null;
}

/** A record's audit events, newest first, for records outside the comment-enabled record registry. */
export function EventsPanel({ title = "History", events }: { title?: string; events: EventRow[] }) {
  return (
    <Panel title={title} actions="Audit events, newest first. The audit record is append-only.">
      {events.length === 0 ? (
        <EmptyState title="No events recorded" />
      ) : (
        <table className="w-full border-collapse">
          <thead>
            <tr>{["When", "Who", "Action", "Record", "Change", "Rationale"].map((h) => <th key={h} scope="col" className="th">{h}</th>)}</tr>
          </thead>
          <tbody>
            {events.map((e) => (
              <tr key={e.id}>
                <td className="td whitespace-nowrap">{fmtDateTime(e.occurredAt)}</td>
                <td className="td whitespace-nowrap">{e.actorLabel.replace(/ <.*>$/, "")}</td>
                <td className="td whitespace-nowrap font-mono text-xs">{e.action}</td>
                <td className="td">{e.recordLabel ?? "—"}</td>
                <td className="td"><ChangeSummary previous={e.previousValues} next={e.newValues} /></td>
                <td className="td whitespace-pre-wrap">{e.rationale ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Panel>
  );
}
