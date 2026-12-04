import type { Metadata } from "next";
import Link from "next/link";
import { Alert, EmptyState, PageHeader, Panel, StatusBadge } from "@/components/ui";
import { getContext } from "@/server/auth/session";
import { can } from "@/server/authz/authorize";
import { listTemplates } from "@/server/domains/template/service";

export const metadata: Metadata = { title: "Vendor Questionnaires" };

export default async function VendorQuestionnairesPage() {
  const ctx = await getContext();
  if (!can(ctx, "template.view")) return <Alert tone="error">Your role does not include viewing assessment templates.</Alert>;
  const { templates } = await listTemplates(ctx);
  const rows = templates.filter((t) => t.name.startsWith("Vendor questionnaire:"));
  return (
    <>
      <PageHeader
        title="Vendor Questionnaires"
        description="Original starter questionnaires for vendor due diligence. Staff record answers on the vendor's behalf until the vendor respondent portal is enabled (G26). SIG and CAIQ are not shipped; import them under licence with an attestation."
      />
      <Panel>
        {rows.length === 0 ? (
          <EmptyState title="No vendor questionnaires">Starter templates are created when the organization is seeded.</EmptyState>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr>
                {["Template", "Status", "Type"].map((h) => (
                  <th key={h} scope="col" className="th text-left">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((t) => (
                <tr key={t.id} className="tr">
                  <td className="td">
                    <Link className="link" href={`/assessments/templates/${t.templateNumber}`}>
                      {t.name}
                    </Link>
                    {t.requiresLicenceAttestation && <p className="text-xs text-moderate">Licensed content: attestation required to publish</p>}
                  </td>
                  <td className="td">
                    <StatusBadge value={t.status} />
                  </td>
                  <td className="td font-mono text-xs">{t.templateNumber}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
    </>
  );
}