import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { FrameworkImportForm } from "@/components/FrameworkForms";
import { Panel, PageHeader } from "@/components/ui";
import { getContext } from "@/server/auth/session";
import { can } from "@/server/authz/authorize";
import { CSV_COLUMNS, csvTemplate, MAX_IMPORT_BYTES } from "@/server/domains/framework/catalog";

export const metadata: Metadata = { title: "Import a framework" };

export default async function FrameworkImportPage() {
  const ctx = await getContext();
  if (!can(ctx, "framework.import")) notFound();
  return (
    <>
      <Breadcrumbs items={[{ label: "Framework Library", href: "/frameworks" }, { label: "Import" }]} />
      <PageHeader
        title="Import a framework"
        description="Import a new framework, or a new version of one in the library, from an OSCAL catalog, the CyberRR catalog JSON or a CSV of requirements. The file is checked first and nothing is written until you import it. The formats are described in the Framework Library guide."
      />
      <FrameworkImportForm />
      <Panel title="CSV columns">
        <p className="px-3 pt-2 text-muted">
          One requirement per row, with a header naming any of: {CSV_COLUMNS.join(", ")}. Only identifier is required. A parent must be listed before its children; replaces lists the identifiers of the previous version this requirement replaces, separated by semicolons. Files up to {Math.round(MAX_IMPORT_BYTES / 1024)} KB.
        </p>
        <pre className="m-3 overflow-x-auto rounded border border-line bg-surface-2 p-2 text-xs" data-testid="csv-template">{csvTemplate()}</pre>
      </Panel>
    </>
  );
}
