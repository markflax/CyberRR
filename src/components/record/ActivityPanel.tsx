import { ChangeSummary } from "@/components/ChangeSummary";
import { CommentForm } from "@/components/record/CommentForm";
import { Panel } from "@/components/ui";
import { fmtDateTime } from "@/lib/format";
import type { RecordTimeline } from "@/server/platform/comments/service";
import type { RecordRef } from "@/server/platform/records/types";

/**
 * The standard History tab: the record's append-only audit events merged with its comments,
 * newest first, and the comment form for callers allowed to comment. The timeline comes from
 * `listRecordTimeline`, which has already checked that the caller may see the record.
 */
export function ActivityPanel({ record, timeline, title = "Activity", showRecord }: { record: RecordRef; timeline: RecordTimeline; title?: string; showRecord?: boolean }) {
  const headings = ["When", "Who", "Action", ...(showRecord ? ["Record"] : []), "Change", "Rationale"];
  return (
    <div className="space-y-4">
      {timeline.canComment && (
        <Panel title="Comments" actions="Part of the record; they cannot be edited or removed">
          <CommentForm record={record} />
        </Panel>
      )}
      <Panel title={title} actions="Audit events and comments, newest first. The audit record is append-only.">
        <table className="w-full border-collapse">
          <thead>
            <tr>{headings.map((h) => <th key={h} scope="col" className="th">{h}</th>)}</tr>
          </thead>
          <tbody>
            {timeline.entries.map((entry) =>
              entry.kind === "event" ? (
                <tr key={entry.id}>
                  <td className="td whitespace-nowrap">{fmtDateTime(entry.event.occurredAt)}</td>
                  <td className="td whitespace-nowrap">{entry.event.actorLabel.replace(/ <.*>$/, "")}</td>
                  <td className="td whitespace-nowrap font-mono text-xs">{entry.event.action}</td>
                  {showRecord && <td className="td whitespace-nowrap">{entry.event.recordLabel ?? entry.event.recordType}</td>}
                  <td className="td"><ChangeSummary previous={entry.event.previousValues} next={entry.event.newValues} /></td>
                  <td className="td">{entry.event.rationale ?? "—"}</td>
                </tr>
              ) : (
                <tr key={entry.id} data-comment>
                  <td className="td whitespace-nowrap">{fmtDateTime(entry.comment.createdAt)}</td>
                  <td className="td whitespace-nowrap">{entry.comment.author.name}</td>
                  <td className="td whitespace-nowrap text-xs">Comment</td>
                  <td className="td whitespace-pre-wrap" colSpan={showRecord ? 3 : 2}>
                    {entry.comment.correctsId && <span className="text-xs text-muted">Correction of an earlier comment. </span>}
                    {entry.comment.body}
                  </td>
                </tr>
              ),
            )}
          </tbody>
        </table>
      </Panel>
    </div>
  );
}
