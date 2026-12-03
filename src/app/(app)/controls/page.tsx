import type { Metadata } from "next";
import Link from "next/link";
import { ControlForm } from "@/components/ControlForm";
import { EmptyState, PageHeader, Panel, StatusBadge } from "@/components/ui";
import { label } from "@/lib/format";
import { getContext } from "@/server/auth/session";
import { can } from "@/server/authz/authorize";
import { listControls } from "@/server/domains/control/service";
import { getRiskFormOptions } from "@/server/domains/risk/service";

export const metadata: Metadata = { title: "Controls Library" };

export default async function ControlsPage() {
  const ctx = await getContext();
  const controls = await listControls(ctx);
  const canManage = can(ctx, "control.manage");
  const people = canManage ? (await getRiskFormOptions(ctx)).people : [];

  return (
    <>
      <PageHeader
        title="Controls Library"
        description="Catalogue of controls that assessments draw from. Effectiveness is not stored here: it is asserted per assessment with supporting evidence, because a deployed control is not assumed to be an effective one."
      />
      {canManage && (
        <Panel title="Add a control" className="mb-3">
          <ControlForm people={people} />
        </Panel>
      )}
      <div className="panel">
        {controls.length === 0 ? (
          <EmptyState title="No controls have been recorded">{canManage ? "Add the first control above." : "A risk manager or control owner can add controls."}</EmptyState>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse">
              <thead>
                <tr>{["Control ID", "Name", "Nature", "Automation", "Implementation", "Owner", "Linked risks"].map((h) => <th key={h} scope="col" className="th">{h}</th>)}</tr>
              </thead>
              <tbody>
                {controls.map((c) => (
                  <tr key={c.id} className="hover:bg-surface-2">
                    <td className="td whitespace-nowrap font-mono text-xs"><Link className="link" href={`/controls/${c.controlCode}`}>{c.controlCode}</Link></td>
                    <td className="td min-w-64">
                      {c.name}
                      {c.objective && <p className="text-xs text-muted">{c.objective}</p>}
                    </td>
                    <td className="td">{label(c.nature)}</td>
                    <td className="td">{label(c.automation)}</td>
                    <td className="td"><StatusBadge value={c.implementationStatus} /></td>
                    <td className="td whitespace-nowrap">{c.owner?.name ?? <span className="font-medium text-moderate">No owner</span>}</td>
                    <td className="td tabular-nums">{c._count.risks}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
