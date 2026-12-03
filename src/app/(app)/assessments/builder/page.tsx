import type { Metadata } from "next";
import Link from "next/link";
import { Badge, EmptyState, PageHeader, Panel, StatusBadge } from "@/components/ui";
import { ASSESSMENT_TYPE_LABEL, TEMPLATE_VERSION_STATUS_LABEL } from "@/lib/assessment-templates";
import { fmtDateTime } from "@/lib/format";
import { getContext } from "@/server/auth/session";
import { listBuilderVersions } from "@/server/domains/assessmenttemplate/service";

export const metadata: Metadata = { title: "Assessment Builder" };

export default async function BuilderPage() {
  const ctx = await getContext();
  const versions = await listBuilderVersions(ctx);
  return (
    <>
      <PageHeader
        title="Assessment Builder"
        description="Draft versions of assessment templates, and versions waiting for publication approval. Create a template or add a starter from the Assessment Templates register; start a new version from a published template's page."
        actions={
          <>
            <Link className="btn" href="/assessments/builder/library">Question library</Link>
            <Link className="btn" href="/assessments/templates">Assessment Templates</Link>
          </>
        }
      />
      <Panel title="Open versions">
        {versions.length === 0 ? (
          <EmptyState title="No draft or version in review">
            <Link className="link" href="/assessments/templates">Create a template or add a starter template.</Link>
          </EmptyState>
        ) : (
          <table className="w-full border-collapse" data-testid="builder-versions">
            <thead>
              <tr>{["Template", "Name", "Type", "Version", "Status", "Sections", "Questions", "Last changed", "Started by"].map((h) => <th key={h} scope="col" className="th">{h}</th>)}</tr>
            </thead>
            <tbody>
              {versions.map((v) => (
                <tr key={v.id} data-template={v.template.templateNumber}>
                  <td className="td whitespace-nowrap font-mono"><Link className="link" href={`/assessments/templates/${v.template.templateNumber}`}>{v.template.templateNumber}</Link></td>
                  <td className="td min-w-56">
                    <Link className="link" href={`/assessments/builder/${v.id}`}>{v.template.name}</Link>
                    {v.template.starterKey && <Badge className="ml-1 border-line">Starter</Badge>}
                  </td>
                  <td className="td">{ASSESSMENT_TYPE_LABEL[v.template.assessmentType]}</td>
                  <td className="td tabular-nums">{v.version}</td>
                  <td className="td"><StatusBadge value={TEMPLATE_VERSION_STATUS_LABEL[v.status]} /></td>
                  <td className="td tabular-nums">{v.sections}</td>
                  <td className="td tabular-nums">{v.questions}</td>
                  <td className="td whitespace-nowrap">{fmtDateTime(v.updatedAt)}</td>
                  <td className="td">{v.createdBy.name}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
    </>
  );
}
