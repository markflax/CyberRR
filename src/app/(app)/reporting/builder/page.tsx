import type { Metadata } from "next";
import Link from "next/link";
import { ReportBuilderForm } from "@/components/ReportBuilderForm";
import { ReportExportButton } from "@/components/ReportExportButton";
import { Alert, EmptyState, PageHeader, Panel } from "@/components/ui";
import { fmtDateTime } from "@/lib/format";
import { getContext } from "@/server/auth/session";
import { AppError } from "@/server/errors";
import { listReportBuilderCatalog, listReportTemplates } from "@/server/domains/report-builder/service";

export const metadata: Metadata = { title: "Report Builder" };

export default async function ReportBuilderPage() {
  const ctx = await getContext();
  let catalog;
  let templates;
  try {
    catalog = await listReportBuilderCatalog(ctx);
    templates = await listReportTemplates(ctx);
  } catch (e) {
    if (e instanceof AppError && e.code === "FORBIDDEN") {
      return <Alert tone="error">You are not authorized to use the report builder.</Alert>;
    }
    throw e;
  }

  return (
    <>
      <PageHeader
        title="Report Builder"
        description="Build saved reports from approved data sources. Exports use your visibility and classification rules, include generation time and filters, and are audited."
      />
      {catalog.canManage && (
        <Panel title="New template" className="mb-3">
          <ReportBuilderForm datasets={catalog.datasets} />
        </Panel>
      )}
      {templates.templates.length === 0 ? (
        <EmptyState title="No saved templates yet">
          {catalog.canManage ? "Save a template above, then export or schedule it." : "A cyber risk manager or the CISO can create report templates."}
        </EmptyState>
      ) : (
        <Panel title="Saved templates">
          <table className="table">
            <thead>
              <tr>
                <th scope="col">ID</th>
                <th scope="col">Name</th>
                <th scope="col">Source</th>
                <th scope="col">Updated</th>
                <th scope="col">Actions</th>
              </tr>
            </thead>
            <tbody>
              {templates.templates.map((t) => (
                <tr key={t.id}>
                  <td className="font-mono">{t.templateNumber}</td>
                  <td>{t.name}</td>
                  <td>{t.datasetKey}</td>
                  <td>{fmtDateTime(t.updatedAt)}</td>
                  <td className="space-x-2">
                    <ReportExportButton templateId={t.id} />
                    {catalog.canManage && (
                      <Link className="link" href={`/reporting/scheduled?template=${t.id}`}>
                        Schedule
                      </Link>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      )}
    </>
  );
}