import type { Metadata } from "next";
import { AssetImportForm } from "@/components/AssetImportForm";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { Alert, PageHeader, Panel } from "@/components/ui";
import { getContext } from "@/server/auth/session";
import { can } from "@/server/authz/authorize";
import { ASSET_IMPORT_COLUMNS, assetImportTemplate, MAX_ASSET_IMPORT_ROWS } from "@/server/domains/inventory/import";
import { getInventoryFormOptions } from "@/server/domains/inventory/service";

export const metadata: Metadata = { title: "Import assets" };

export default async function ImportAssetsPage() {
  const ctx = await getContext();
  const crumbs = <Breadcrumbs items={[{ label: "Asset Inventory", href: "/inventory/assets" }, { label: "Import assets" }]} />;
  if (!can(ctx, "inventory.import") || !can(ctx, "inventory.manage")) {
    return (
      <>
        {crumbs}
        <Alert tone="error">Your role does not allow importing assets.</Alert>
      </>
    );
  }
  const options = await getInventoryFormOptions(ctx);
  const names = (items: { name: string }[]) => items.map((i) => i.name).join(", ") || "None";

  return (
    <>
      {crumbs}
      <PageHeader
        title="Import assets from CSV"
        description={`Each row becomes an active asset marked as a CSV import that has not been verified. Up to ${MAX_ASSET_IMPORT_ROWS} assets per file. Nothing is imported unless every row is valid.`}
      />
      <div className="space-y-6">
        <AssetImportForm template={assetImportTemplate()} />

        <Panel title="Columns">
          <p className="mb-3 px-3 pt-2 text-sm text-muted">
            The first line of the file must name the columns below. Column names are not case sensitive. Dates use YYYY-MM-DD. Names of business units, regions and legal entities must match exactly.
          </p>
          <table className="w-full text-sm">
            <thead className="text-left text-muted">
              <tr>
                <th className="px-3 py-1.5 font-medium">Column</th>
                <th className="px-3 py-1.5 font-medium">Required</th>
                <th className="px-3 py-1.5 font-medium">What goes in it</th>
              </tr>
            </thead>
            <tbody>
              {ASSET_IMPORT_COLUMNS.map((c) => (
                <tr key={c.column} className="border-t border-line align-top">
                  <td className="px-3 py-1.5 font-mono">{c.column}</td>
                  <td className="px-3 py-1.5">{c.required ? "Yes" : "No"}</td>
                  <td className="px-3 py-1.5">{c.help}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <details className="mt-4 px-3 pb-3 text-sm">
            <summary className="cursor-pointer text-accent">Names you can use</summary>
            <dl className="mt-2 grid gap-1 md:grid-cols-[10rem_1fr]">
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
