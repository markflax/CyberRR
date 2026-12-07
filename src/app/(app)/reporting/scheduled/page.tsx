import type { Metadata } from "next";
import Link from "next/link";
import { createReportScheduleAction } from "@/app/(app)/actions";
import { ReportScheduleForm } from "@/components/ReportScheduleForm";
import { Alert, EmptyState, PageHeader, Panel } from "@/components/ui";
import { fmtDate, fmtDateTime } from "@/lib/format";
import { getContext } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { AppError } from "@/server/errors";
import { listReportRunsForUser, listReportSchedules, listReportTemplates } from "@/server/domains/report-builder/service";

export const metadata: Metadata = { title: "Scheduled Reports" };

type Props = { searchParams: Promise<{ template?: string }> };

export default async function ScheduledReportsPage({ searchParams }: Props) {
  const ctx = await getContext();
  const { template: templatePrefill } = await searchParams;
  let schedules;
  let runs;
  let templates;
  try {
    schedules = await listReportSchedules(ctx);
    runs = await listReportRunsForUser(ctx);
    templates = await listReportTemplates(ctx);
  } catch (e) {
    if (e instanceof AppError && e.code === "FORBIDDEN") {
      return <Alert tone="error">You are not authorized to view scheduled reports.</Alert>;
    }
    throw e;
  }

  const people = await getDb().user.findMany({
    where: { organizationId: ctx.organizationId, isActive: true },
    select: { id: true, name: true, email: true },
    orderBy: { name: "asc" },
  });

  return (
    <>
      <PageHeader
        title="Scheduled Reports"
        description="Reports generated in-app for distribution list recipients. Each run uses the recipient's access, not the author's. Email delivery stays off until approved."
      />
      {schedules.canManage && (
        <Panel title="New schedule" className="mb-3">
          <ReportScheduleForm
            action={createReportScheduleAction}
            templates={templates.templates.map((t) => ({ id: t.id, label: `${t.templateNumber} · ${t.name}` }))}
            people={people}
            defaultTemplateId={templatePrefill}
          />
        </Panel>
      )}
      <Panel title="Schedules" className="mb-3">
        {schedules.schedules.length === 0 ? (
          <EmptyState title="No schedules">Saved templates can be delivered on a daily, weekly or monthly rhythm.</EmptyState>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th scope="col">ID</th>
                <th scope="col">Title</th>
                <th scope="col">Template</th>
                <th scope="col">Next run</th>
                <th scope="col">Recipients</th>
              </tr>
            </thead>
            <tbody>
              {schedules.schedules.map((s) => (
                <tr key={s.id}>
                  <td className="font-mono">{s.scheduleNumber}</td>
                  <td>{s.title}</td>
                  <td>{s.template.templateNumber}</td>
                  <td>{fmtDate(s.nextRunOn)}</td>
                  <td>{s.recipients.map((r) => r.recipient.name).join(", ")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
      <Panel title="My generated reports">
        {runs.runs.length === 0 ? (
          <p className="text-muted px-3 py-3">Completed runs addressed to you appear here for download.</p>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th scope="col">Template</th>
                <th scope="col">Generated</th>
                <th scope="col">Rows</th>
                <th scope="col">Download</th>
              </tr>
            </thead>
            <tbody>
              {runs.runs.map((r) => (
                <tr key={r.id}>
                  <td>{r.template.name}</td>
                  <td>{r.generatedAt ? fmtDateTime(r.generatedAt) : "—"}</td>
                  <td>{r.rowCount ?? "—"}</td>
                  <td>
                    <Link className="link" href={`/api/v1/reporting/runs/${r.id}/download?format=csv`}>
                      CSV
                    </Link>
                    {" · "}
                    <Link className="link" href={`/api/v1/reporting/runs/${r.id}/download?format=xlsx`}>
                      Excel
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
    </>
  );
}