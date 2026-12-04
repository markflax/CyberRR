import type { Metadata } from "next";
import { CreateScheduleForm } from "@/components/AssessmentCampaignForms";
import { Alert, EmptyState, PageHeader, Panel, StatusBadge } from "@/components/ui";
import { fmtDate } from "@/lib/format";
import { getContext } from "@/server/auth/session";
import { can } from "@/server/authz/authorize";
import { getCampaignFormOptions, listSchedules } from "@/server/domains/campaign/service";

export const metadata: Metadata = { title: "Scheduled assessments" };

export default async function ScheduledAssessmentsPage() {
  const ctx = await getContext();
  if (!can(ctx, "engagement.view")) return <Alert tone="error">Your role does not include viewing schedules.</Alert>;
  const [{ rows, can: caps }, options] = await Promise.all([listSchedules(ctx), can(ctx, "engagement.manage") ? getCampaignFormOptions(ctx) : Promise.resolve(null)]);

  return (
    <>
      <PageHeader
        title="Scheduled assessments"
        description="Recurring schedules materialize draft assessments when the job runner executes (npm run jobs:run -- --job assessment_schedules)."
      />
      {caps.manage && options ? (
        <Panel title="New schedule" className="mb-8">
          <CreateScheduleForm templates={options.templates} targets={options} />
        </Panel>
      ) : null}
      {rows.length === 0 ? (
        <EmptyState title="No schedules">An administrator can create a recurring schedule here.</EmptyState>
      ) : (
        <table className="table">
          <thead>
            <tr>
              <th className="th">Schedule</th>
              <th className="th">Template</th>
              <th className="th">Frequency</th>
              <th className="th">Next run</th>
              <th className="th">Enabled</th>
              <th className="th">Runs</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td className="td font-mono text-xs">{r.scheduleNumber}</td>
                <td className="td">{r.template.templateNumber}</td>
                <td className="td">{r.frequency.replaceAll("_", " ")}</td>
                <td className="td">{fmtDate(r.nextRunOn)}</td>
                <td className="td">
                  <StatusBadge value={r.enabled ? "Yes" : "No"} />
                </td>
                <td className="td">{r._count.issuances}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}