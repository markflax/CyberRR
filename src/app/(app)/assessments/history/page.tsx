import type { Metadata } from "next";
import Link from "next/link";
import { Alert, Badge, EmptyState, PageHeader, Panel, StatusBadge } from "@/components/ui";
import { ASSESSMENT_STATUS_LABEL } from "@/lib/assessment-records";
import { ASSESSMENT_TYPE_LABEL } from "@/lib/assessment-templates";
import { fmtDateTime } from "@/lib/format";
import { getContext } from "@/server/auth/session";
import { can } from "@/server/authz/authorize";
import { listAssessmentHistory } from "@/server/domains/assessmentrecord/service";

export const metadata: Metadata = { title: "Assessment History" };

export default async function AssessmentHistoryPage() {
  const ctx = await getContext();
  if (!can(ctx, "assessment.view")) return <Alert tone="error">Your role does not include viewing assessments.</Alert>;
  const rows = await listAssessmentHistory(ctx);
  return (
    <>
      <PageHeader
        title="Assessment History"
        description="Every submission of the assessments you may see, newest first. Each is kept exactly as submitted, with a content fingerprint, and opens as it was reviewed."
        actions={<Link className="btn" href="/assessments/all">All Assessments</Link>}
      />
      <Panel title="Submissions" actions={rows.length === 200 ? "The 200 most recent" : undefined}>
        {rows.length === 0 ? (
          <EmptyState title="No assessment has been submitted yet" />
        ) : (
          <table className="w-full border-collapse" data-testid="assessment-history">
            <thead>
              <tr>{["Assessment", "Type", "Submission", "Submitted", "Review", "Now", "Fingerprint"].map((h) => <th key={h} scope="col" className="th">{h}</th>)}</tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} data-history={`${r.assessment.assessmentNumber}-${r.version}`}>
                  <td className="td min-w-56">
                    <Link className="link font-mono text-xs" href={`/assessments/${r.assessment.assessmentNumber}`}>{r.assessment.assessmentNumber}</Link> {r.assessment.title}
                  </td>
                  <td className="td">{ASSESSMENT_TYPE_LABEL[r.assessment.assessmentType]}</td>
                  <td className="td whitespace-nowrap">
                    <Link className="link" href={`/assessments/${r.assessment.assessmentNumber}/submissions/${r.version}`}>Submission {r.version}</Link>
                    {r.approved && <Badge className="ml-1 border-low/40 bg-low-bg text-low">Approved</Badge>}
                  </td>
                  <td className="td">{fmtDateTime(r.createdAt)} by {r.createdBy.name}</td>
                  <td className="td">{r.run ? <StatusBadge value={r.run.status} /> : <span className="text-muted">No run</span>}</td>
                  <td className="td">{ASSESSMENT_STATUS_LABEL[r.assessment.status]}</td>
                  <td className="td font-mono text-xs">{r.contentSha256.slice(0, 12)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
    </>
  );
}
