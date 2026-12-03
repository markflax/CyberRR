import type { Metadata } from "next";
import { Badge, EmptyState, PageHeader, Panel, StatusBadge } from "@/components/ui";
import { RATING_CLASS, fmtDateTime } from "@/lib/format";
import { getContext } from "@/server/auth/session";
import { listJobRuns } from "@/server/domains/job/service";

export const metadata: Metadata = { title: "Scheduled Jobs" };

export default async function JobsPage() {
  const ctx = await getContext();
  const { jobs, runs } = await listJobRuns(ctx);
  return (
    <>
      <PageHeader
        title="Scheduled Jobs"
        description="Jobs run when an external scheduler starts `npm run jobs:run` on the server; they cannot be started from here. They act as the service identity “scheduler”, record what they found and create reminders. They never approve, expire or change a record: validity and overdue states are worked out from dates whether or not a job has run."
      />
      <div className="space-y-3">
        <Panel title="Jobs">
          <table className="w-full border-collapse">
            <thead>
              <tr>
                <th scope="col" className="th">Job</th>
                <th scope="col" className="th">What it does</th>
                <th scope="col" className="th">State</th>
                <th scope="col" className="th">Last successful run here</th>
              </tr>
            </thead>
            <tbody>
              {jobs.map((j) => (
                <tr key={j.key} data-job={j.key}>
                  <td className="td font-medium">{j.label}</td>
                  <td className="td">{j.description}</td>
                  <td className="td">{j.enabled ? "Enabled" : "Disabled"}</td>
                  <td className="td whitespace-nowrap">{j.lastSucceededAt ? fmtDateTime(j.lastSucceededAt) : <Badge className={RATING_CLASS.MODERATE}>Not run yet</Badge>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
        <Panel title="Recent runs for this organization">
          <div data-testid="job-runs">
            {runs.length === 0 ? (
              <EmptyState title="No job has run for this organization yet">Until the scheduler is set up, nobody receives reminders. See the administration guide.</EmptyState>
            ) : (
              <table className="w-full border-collapse">
                <thead>
                  <tr>
                    <th scope="col" className="th">Started</th>
                    <th scope="col" className="th">Job</th>
                    <th scope="col" className="th">Outcome</th>
                    <th scope="col" className="th">Finished</th>
                    <th scope="col" className="th">People checked</th>
                    <th scope="col" className="th">Notifications created</th>
                  </tr>
                </thead>
                <tbody>
                  {runs.map((r) => (
                    <tr key={r.id} data-job-run={r.status}>
                      <td className="td whitespace-nowrap">{fmtDateTime(r.startedAt)}</td>
                      <td className="td">{r.jobKey}</td>
                      <td className="td">
                        <StatusBadge value={r.status} />
                        {r.errorMessage && <span className="ml-2 text-critical">{r.errorMessage}</span>}
                      </td>
                      <td className="td whitespace-nowrap">{fmtDateTime(r.finishedAt)}</td>
                      <td className="td">{r.people ?? <span className="text-muted">—</span>}</td>
                      <td className="td">{r.created ?? <span className="text-muted">—</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </Panel>
      </div>
    </>
  );
}
