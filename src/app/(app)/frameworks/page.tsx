import type { Metadata } from "next";
import Link from "next/link";
import { BuiltInCatalogButton } from "@/components/FrameworkForms";
import { EmptyState, PageHeader, Panel, StatusBadge } from "@/components/ui";
import { label } from "@/lib/format";
import { LICENCE_LABEL, MAPPING_DISCLAIMER } from "@/lib/frameworks";
import { getContext } from "@/server/auth/session";
import { listFrameworks } from "@/server/domains/framework/service";

export const metadata: Metadata = { title: "Framework Library" };

export default async function FrameworkLibraryPage() {
  const ctx = await getContext();
  const { frameworks, builtIns, can } = await listFrameworks(ctx);
  return (
    <>
      <PageHeader
        title="Framework Library"
        description="Frameworks, regulations and contractual requirement sets, each held as versions. A version is imported awaiting activation and activated by someone other than the importer. Nothing applies until the organization records that it does."
        actions={can.import && <Link className="btn btn-primary" href="/frameworks/import">Import a framework</Link>}
      />
      <div className="space-y-3">
        <Panel title="Frameworks" actions={<span className="text-muted">{MAPPING_DISCLAIMER}</span>}>
          {frameworks.length === 0 ? (
            <EmptyState title="No frameworks yet">{can.import ? "Add a public catalog below, or import one." : "Someone with framework import rights adds them."}</EmptyState>
          ) : (
            <table className="w-full border-collapse" data-testid="framework-list">
              <thead>
                <tr>{["Framework", "Kind", "Active version", "Licence", "Requirements", "Approved requirements mapped", "Applies", "Awaiting activation"].map((h) => <th key={h} scope="col" className="th">{h}</th>)}</tr>
              </thead>
              <tbody>
                {frameworks.map((f) => (
                  <tr key={f.id} data-framework={f.key}>
                    <td className="td min-w-56">
                      <Link className="link" href={`/frameworks/${f.key}`}>{f.name}</Link>
                      {f.publisher && <p className="text-xs text-muted">{f.publisher}</p>}
                    </td>
                    <td className="td">{label(f.kind)}</td>
                    <td className="td">{f.active ? f.active.label : <span className="text-muted">None active</span>}</td>
                    <td className="td">{f.active ? LICENCE_LABEL[f.active.licenceType] : <span className="text-muted">—</span>}</td>
                    <td className="td tabular-nums">{f.active ? f.active.requirementCount : <span className="text-muted">—</span>}</td>
                    <td className="td tabular-nums">{f.approvedRequirementsMapped === null ? <span className="text-muted">Not available: no active version</span> : f.approvedRequirementsMapped}</td>
                    <td className="td">{f.applicability ? <StatusBadge value={f.applicability.status} /> : <span className="text-muted">Not decided</span>}</td>
                    <td className="td">{f.pending > 0 ? <span className="font-medium text-moderate">{f.pending} awaiting activation</span> : <span className="text-muted">None</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Panel>

        {can.import && (
          <Panel title="Catalogs shipped with the platform" actions="Public text, or identifiers only">
            <p className="px-3 pt-2 text-muted">
              Public catalogs are built from the publisher&apos;s machine-readable or official text, with the source and version recorded. The text of ISO, SIG, CAIQ and other licensed catalogs is not shipped: import it under your own licence, with an attestation. For ISO/IEC 27001:2022 the Annex A identifiers are shipped, without titles or text, so that a Statement of Applicability can be prepared.
            </p>
            {builtIns.length === 0 ? (
              <EmptyState title="Every shipped catalog is in the library" />
            ) : (
              <table className="w-full border-collapse" data-testid="builtin-catalogs">
                <thead>
                  <tr>{["Catalog", "Version", "Licence", "Requirements", "Source", ""].map((h, i) => <th key={h || i} scope="col" className="th">{h}</th>)}</tr>
                </thead>
                <tbody>
                  {builtIns.map((b) => (
                    <tr key={b.file}>
                      <td className="td">{b.name}<p className="text-xs text-muted">{label(b.kind)}{b.publisher ? ` · ${b.publisher}` : ""}</p></td>
                      <td className="td">{b.label}</td>
                      <td className="td">{LICENCE_LABEL[b.licenceType]}{b.contentScope === "IDENTIFIERS_ONLY" && <p className="text-xs text-muted">No titles or text</p>}</td>
                      <td className="td tabular-nums">{b.requirementCount}</td>
                      <td className="td max-w-72 break-all text-xs">{b.sourceUrl ?? <span className="text-muted">Not recorded</span>}</td>
                      <td className="td"><BuiltInCatalogButton file={b.file} name={b.name} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Panel>
        )}
      </div>
    </>
  );
}
