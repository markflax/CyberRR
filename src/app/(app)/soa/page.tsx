import type { Metadata } from "next";
import Link from "next/link";
import { SoaCreateForm } from "@/components/SoaForms";
import { EmptyState, PageHeader, Panel, StatusBadge } from "@/components/ui";
import { fmtDate } from "@/lib/format";
import { LICENCE_LABEL } from "@/lib/frameworks";
import { SOA_DISCLAIMER } from "@/lib/soa";
import { getContext } from "@/server/auth/session";
import { listSoas } from "@/server/domains/soa/service";

export const metadata: Metadata = { title: "Statement of Applicability" };

export default async function SoaRegisterPage() {
  const ctx = await getContext();
  const { soas, candidates, can } = await listSoas(ctx);
  return (
    <>
      <PageHeader
        title="Statement of Applicability"
        description="For each ISO/IEC 27001 control, and each organization control added beyond them: whether it applies, why, how far it is implemented, the evidence, the owner, the risks it treats and when it is next reviewed. Approval publishes an immutable numbered version."
      />
      <div className="space-y-3">
        <Panel title="Statements" actions={<span className="text-muted">{SOA_DISCLAIMER}</span>}>
          {soas.length === 0 ? (
            <EmptyState title="No Statement of Applicability yet">
              {can.prepare ? "Create one below from an active ISO/IEC 27001 version." : "A CISO, cyber risk manager or compliance manager prepares it."}
            </EmptyState>
          ) : (
            <table className="w-full border-collapse" data-testid="soa-list">
              <thead>
                <tr>{["Statement", "Framework", "Status", "Entries", "Not decided", "Applicable", "Not applicable", "Latest published version"].map((h) => <th key={h} scope="col" className="th">{h}</th>)}</tr>
              </thead>
              <tbody>
                {soas.map((s) => (
                  <tr key={s.id}>
                    <td className="td min-w-56"><Link className="link" href={`/soa/${s.id}`}>{s.title}</Link></td>
                    <td className="td">{s.frameworkVersion.framework.name} {s.frameworkVersion.label}<p className="text-xs text-muted">{LICENCE_LABEL[s.frameworkVersion.licenceType]}</p></td>
                    <td className="td"><StatusBadge value={s.status} /></td>
                    <td className="td tabular-nums">{s.counts.total}</td>
                    <td className="td tabular-nums">{s.counts.undecided}</td>
                    <td className="td tabular-nums">{s.counts.applicable}</td>
                    <td className="td tabular-nums">{s.counts.notApplicable}</td>
                    <td className="td">{s.latest ? `Version ${s.latest.version}, approved ${fmtDate(s.latest.publishedAt)}` : <span className="text-muted">Not yet published</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Panel>
        {can.prepare && (
          <Panel title="Create a statement">
            {candidates.length === 0 ? (
              <EmptyState title="No ISO/IEC 27001 version is available">
                Add the ISO/IEC 27001:2022 identifiers (or import your licensed catalog) in the <Link className="link" href="/frameworks">Framework Library</Link> and have someone else activate it. Each version has one statement.
              </EmptyState>
            ) : (
              <SoaCreateForm candidates={candidates.map((c) => ({ id: c.id, name: `${c.framework.name} ${c.label} (${c.requirementCount} requirements, ${LICENCE_LABEL[c.licenceType].toLowerCase()})` }))} />
            )}
          </Panel>
        )}
      </div>
    </>
  );
}
