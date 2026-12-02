import type { Metadata } from "next";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { RiskImportForm } from "@/components/RiskImportForm";
import { Alert, PageHeader, Panel } from "@/components/ui";
import { getContext } from "@/server/auth/session";
import { can } from "@/server/authz/authorize";
import { IMPORT_COLUMNS, MAX_IMPORT_ROWS, importTemplate } from "@/server/domains/risk/import";
import { getRiskFormOptions } from "@/server/domains/risk/service";

export const metadata: Metadata = { title: "Import risks" };

export default async function ImportRisksPage() {
  const ctx = await getContext();
  const crumbs = <Breadcrumbs items={[{ label: "Cyber Risk Register", href: "/risks" }, { label: "Import risks" }]} />;
  if (!can(ctx, "risk.import") || !can(ctx, "risk.create") || !can(ctx, "risk.assignOwner")) {
    return (
      <>
        {crumbs}
        <Alert tone="error">Your role does not allow importing risks.</Alert>
      </>
    );
  }
  const options = await getRiskFormOptions(ctx);
  const names = (items: { name: string }[]) => items.map((i) => i.name).join(", ") || "None";

  return (
    <>
      {crumbs}
      <PageHeader
        title="Import risks from CSV"
        description={`Each row becomes a Draft risk with no assessment, so it has no rating until it is assessed. Up to ${MAX_IMPORT_ROWS} risks per file. Nothing is imported unless every row is valid.`}
      />
      <div className="space-y-6">
        <RiskImportForm template={importTemplate()} />

        <Panel title="Columns">
          <p className="mb-3 text-sm text-muted">
            The first line of the file must name the columns below. Column names are not case sensitive. Dates use YYYY-MM-DD. Names for categories,
            business units, regions and legal entities must match exactly, as shown here.
          </p>
          <table className="w-full text-sm">
            <thead className="text-left text-muted">
              <tr>
                <th className="py-1.5 pr-4 font-medium">Column</th>
                <th className="py-1.5 pr-4 font-medium">Required</th>
                <th className="py-1.5 font-medium">What goes in it</th>
              </tr>
            </thead>
            <tbody>
              {IMPORT_COLUMNS.map((c) => (
                <tr key={c.column} className="border-t border-line align-top">
                  <td className="py-1.5 pr-4 font-mono">{c.column}</td>
                  <td className="py-1.5 pr-4">{c.required ? "Yes" : "No"}</td>
                  <td className="py-1.5">{c.help}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <details className="mt-4 text-sm">
            <summary className="cursor-pointer text-accent">Names you can use</summary>
            <dl className="mt-2 grid gap-1 md:grid-cols-[10rem_1fr]">
              <dt className="text-muted">category</dt>
              <dd>{names(options.categories)}</dd>
              <dt className="text-muted">business_unit</dt>
              <dd>{names(options.businessUnits)}</dd>
              <dt className="text-muted">region</dt>
              <dd>{names(options.regions)}</dd>
              <dt className="text-muted">legal_entity</dt>
              <dd>{names(options.legalEntities)}</dd>
            </dl>
          </details>
        </Panel>
      </div>
    </>
  );
}
