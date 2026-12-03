import type { Metadata } from "next";
import { WorkflowDecisionForm, WorkflowProposalForm } from "@/components/WorkflowForms";
import { Alert, EmptyState, PageHeader, Panel, Prose, StatusBadge } from "@/components/ui";
import { fmtDateTime } from "@/lib/format";
import { getContext } from "@/server/auth/session";
import { can } from "@/server/authz/authorize";
import { canViewWorkflowDefinitions, listWorkflowDefinitions } from "@/server/platform/workflow/definitions";

export const metadata: Metadata = { title: "Workflow Definitions" };

export default async function WorkflowDefinitionsPage({ searchParams }: { searchParams: Promise<{ proposed?: string }> }) {
  const ctx = await getContext();
  if (!canViewWorkflowDefinitions(ctx)) return <Alert tone="error">Your role does not include viewing approval workflows.</Alert>;
  const { proposed } = await searchParams;
  const rows = await listWorkflowDefinitions(ctx);
  const types = [...new Set(rows.map((r) => r.recordType))];
  return (
    <>
      <PageHeader
        title="Workflow Definitions"
        description="The approval routing for each governed record type: stages, who decides each step, conditions, required fields, response targets and escalation. A change is proposed as a new version and takes effect only when a different person approves it. Runs in progress keep the version they started with."
      />
      {proposed && (
        <div className="mb-3">
          <Alert tone="success">Proposal recorded. It takes effect when someone else approves it.</Alert>
        </div>
      )}
      {types.length === 0 && (
        <div className="panel">
          <EmptyState title="No approval workflows are defined" />
        </div>
      )}
      <div className="space-y-4">
        {types.map((type) => {
          const versions = rows.filter((r) => r.recordType === type);
          const active = versions.find((v) => v.status === "ACTIVE");
          const pending = versions.find((v) => v.status === "PENDING_APPROVAL");
          const typeLabel = versions[0]?.recordTypeLabel ?? type;
          return (
            <section key={type} className="space-y-3" aria-label={`${typeLabel} approval workflow`}>
              <h2 className="text-base font-semibold">{typeLabel}</h2>
              {active ? (
                <Panel title={`Version ${active.version} in effect`} actions={`${active._count.instances} run(s) started with it`}>
                  <p className="px-3 pt-2 text-muted">
                    {active.createdBy ? `Proposed by ${active.createdBy.name}` : "Installed as the default"}
                    {active.approvedBy && `, approved by ${active.approvedBy.name} on ${fmtDateTime(active.approvedAt)}`}. <Prose>{active.changeSummary}</Prose>
                  </p>
                  <pre className="m-3 max-h-96 overflow-auto rounded border border-line bg-surface-2 p-2 text-xs">{active.definitionText}</pre>
                </Panel>
              ) : (
                <Alert tone="warning">No version is in effect, so nothing of this type can be submitted.</Alert>
              )}
              {pending && (
                <Panel title={`Version ${pending.version} proposed`} actions={<StatusBadge value={pending.status} />}>
                  <p className="px-3 pt-2">
                    Proposed by {pending.createdBy?.name ?? "unknown"} on {fmtDateTime(pending.createdAt)}. <Prose>{pending.changeSummary}</Prose>
                  </p>
                  <pre className="m-3 max-h-96 overflow-auto rounded border border-line bg-surface-2 p-2 text-xs">{pending.definitionText}</pre>
                  {can(ctx, "workflow.approve") &&
                    (pending.createdById === ctx.userId ? (
                      <p className="px-3 pb-3 text-muted">You proposed this change, so someone else must decide it.</p>
                    ) : (
                      <WorkflowDecisionForm versionId={pending.id} version={pending.version} />
                    ))}
                </Panel>
              )}
              {!pending && can(ctx, "workflow.manage") && (
                <details className="panel">
                  <summary className="panel-title cursor-pointer">Propose a change</summary>
                  <WorkflowProposalForm recordType={type} initialDefinition={active?.definitionText ?? ""} />
                </details>
              )}
              <Panel title="Versions">
                <table className="w-full border-collapse">
                  <thead>
                    <tr>{["Version", "Status", "Proposed", "Decided", "Rationale", "Fingerprint"].map((h) => <th key={h} scope="col" className="th">{h}</th>)}</tr>
                  </thead>
                  <tbody>
                    {versions.map((v) => (
                      <tr key={v.id}>
                        <td className="td">{v.version}</td>
                        <td className="td"><StatusBadge value={v.status} /></td>
                        <td className="td">{v.createdBy ? `${v.createdBy.name}, ${fmtDateTime(v.createdAt)}` : "Default"}</td>
                        <td className="td">
                          {v.approvedBy ? `Approved by ${v.approvedBy.name}, ${fmtDateTime(v.approvedAt)}` : v.rejectedBy ? `Rejected by ${v.rejectedBy.name}, ${fmtDateTime(v.rejectedAt)}` : "—"}
                        </td>
                        <td className="td"><Prose>{v.decisionRationale}</Prose></td>
                        <td className="td font-mono text-xs">{v.definitionSha256.slice(0, 12)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Panel>
            </section>
          );
        })}
      </div>
    </>
  );
}
