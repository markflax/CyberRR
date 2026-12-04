import type { Metadata } from "next";
import Link from "next/link";
import { CreateCampaignForm, LaunchCampaignForm } from "@/components/AssessmentCampaignForms";
import { Alert, EmptyState, PageHeader, Panel, StatusBadge } from "@/components/ui";
import { fmtDate } from "@/lib/format";
import { getContext } from "@/server/auth/session";
import { can } from "@/server/authz/authorize";
import { getCampaignFormOptions, listCampaigns } from "@/server/domains/campaign/service";
import { getDb } from "@/server/db";

export const metadata: Metadata = { title: "Assessment campaigns" };

export default async function AssessmentCampaignsPage({ searchParams }: { searchParams: Promise<{ draft?: string }> }) {
  const ctx = await getContext();
  if (!can(ctx, "engagement.view")) return <Alert tone="error">Your role does not include viewing assessment campaigns.</Alert>;
  const { draft } = await searchParams;
  const [{ rows, can: caps }, options] = await Promise.all([listCampaigns(ctx), can(ctx, "engagement.manage") ? getCampaignFormOptions(ctx) : Promise.resolve(null)]);
  const draftRow = draft ? rows.find((r) => r.id === draft && !r.launchedAt) : null;
  let draftTargets = null;
  if (draftRow) {
    draftTargets = await getDb().assessmentCampaignTarget.findMany({
      where: { campaignId: draftRow.id },
      select: { targetKind: true, targetId: true },
    });
  }
  const templateForDraft = draftRow && options?.templates.find((t) => t.id === draftRow.templateId);

  return (
    <>
      <PageHeader title="Assessment campaigns" description="Issue one published template to a population of business units, assets or processes." />
      {caps.manage && options ? (
        <Panel title="New campaign" className="mb-8">
          <CreateCampaignForm templates={options.templates} />
        </Panel>
      ) : null}
      {draftRow && caps.manage && options ? (
        <Panel title={`Launch ${draftRow.campaignNumber}`} className="mb-8">
          <p className="text-sm text-muted mb-4">
            {draftTargets?.length ? `${draftTargets.length} target(s) saved.` : "Choose population and due date, then launch."}
          </p>
          <LaunchCampaignForm campaignId={draftRow.id} rowVersion={draftRow.rowVersion} template={templateForDraft ?? undefined} targets={options} />
        </Panel>
      ) : null}
      {rows.length === 0 ? (
        <EmptyState title="No campaigns yet">Create a draft campaign to distribute a template.</EmptyState>
      ) : (
        <div className="overflow-x-auto">
          <table className="table">
            <thead>
              <tr>
                <th className="th">Campaign</th>
                <th className="th">Template</th>
                <th className="th">Status</th>
                <th className="th">Targets</th>
                <th className="th">Issued</th>
                <th className="th">Due</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="td font-mono text-xs">{r.campaignNumber}</td>
                  <td className="td">{r.template.templateNumber}</td>
                  <td className="td">
                    <StatusBadge value={r.closedAt ? "Closed" : r.launchedAt ? "Launched" : "Draft"} />
                  </td>
                  <td className="td">{r._count.targets}</td>
                  <td className="td">{r._count.issuances}</td>
                  <td className="td">{r.assessmentDueOn ? fmtDate(r.assessmentDueOn) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="mt-4 text-sm">
        <Link className="link" href="/assessments/all?overdue=1">
          View overdue assessments
        </Link>
      </p>
    </>
  );
}